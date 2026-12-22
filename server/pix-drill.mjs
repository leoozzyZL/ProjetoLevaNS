// Local, isolated PostgreSQL. Never accepts a remote database URL.
import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import { sandboxStore, sandboxPix } from "./sandbox.mjs";
import { checkSandbox } from "../scripts/check-asaas.mjs";

const root = new URL("../", import.meta.url);
const ride = "ac000000-0000-4000-8000-000000000070";
export async function openLedger(folder) {
  const pg = new PGlite(folder);
  try {
    const { rows } = await pg.query(
      "select to_regclass('public.drill_ready') is not null as ready",
    );
    if (!rows[0].ready) {
      const migrations = await readdir(new URL("supabase/migrations/", root));
      const files = [
        "scripts/test-db.sql",
        "scripts/review-test-db.sql",
        ...migrations
          .filter((f) => f.endsWith(".sql"))
          .sort()
          .map((f) => "supabase/migrations/" + f),
        "scripts/ride-fixture.sql",
      ];
      for (const f of files) await pg.exec(await readFile(new URL(f, root), "utf8"));
      await pg.exec(`begin;
        insert into leva_private.rides(id,quote,passenger,driver,phase)
        values(fixture_id(70),fixture_id(11),fixture_id(1),fixture_id(3),'underway');
        update leva_private.rides set phase='completed' where id=fixture_id(70);
        create table public.drill_ready(id boolean primary key check(id),confirmation_sent boolean default false);
        insert into public.drill_ready(id) values(true);
        update leva_private.payment_gate set accepting=true;
        commit;`);
    }
    await pg.exec(
      "alter table public.drill_ready add column if not exists rejected_reference text, add column if not exists rejected_customer text",
    );
    return pg;
  } catch (error) {
    await pg.close();
    throw error;
  }
}

export async function runDrill(pg, key, request = fetch, progress = () => {}) {
  let customer, documented;
  const check = await checkSandbox(key, request, (id, hasDocument) => {
    customer = id;
    documented = hasDocument;
  });
  if (check !== "verified") return { state: check };
  if (!documented) return { state: "document" };
  const db = sandboxStore(pg);
  const pix = sandboxPix({ apiKey: key, customer, db }, request);
  progress("reserve");
  let payment = await pix.create(ride);
  if (payment.status === "reconcile") {
    progress("lookup");
    payment = await pix.recover(ride, async (reference) => {
      // Only an operator can mark a proven refusal in the local ledger.
      // Consume before POST, even if the network subsequently times out.
      const claim = await pg.query(
        `update public.drill_ready set rejected_reference=null
         where rejected_reference=$1 and rejected_customer=$2 and not confirmation_sent
         and not exists(select 1 from leva_private.payment_ledger)
         returning id`,
        [reference, customer],
      );
      return claim.rows.length === 1;
    });
  }
  const { id, payload, encodedImage } = payment;
  if (
    !/^iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(encodedImage ?? "") ||
    encodedImage.length > 500000 ||
    !payload.startsWith("000201") ||
    payload.length > 2048
  )
    throw Error("Invalid QR");
  progress("qr");
  const qr = { payload, encodedImage };
  const { rows } = await pg.query(
    "update public.drill_ready set confirmation_sent=true where not confirmation_sent returning id",
  );
  if (rows.length) {
    try {
      await pix.simulateReceipt(ride, id);
    } catch {
      progress("checkReceipt");
    }
  }
  for (let i = 0; i < 5; i++) {
    if (i) await new Promise((resolve) => setTimeout(resolve, 1500));
    const result = await pix.reconcile(ride, id);
    if (result.status !== "received") continue;
    const repeated = await pix.reconcile(ride, id);
    if (repeated.status !== "received" || repeated.posted !== false)
      throw Error("Receipt mismatch");
    const {
      rows: [entry],
    } = await pg.query(
      `select count(*)::int as entries,
      sum(amount)::int as total,sum(driver_delta)::int as driver,sum(platform_delta)::int as platform
      from leva_private.payment_ledger where ride=$1`,
      [ride],
    );
    if (
      entry.entries !== 1 ||
      entry.total !== 1334 ||
      entry.driver !== 1189 ||
      entry.platform !== 145
    )
      throw Error("Ledger mismatch");
    return { state: "confirmed", qr, entry };
  }
  return { state: "pending", qr };
}
