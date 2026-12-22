import assert from "node:assert/strict";
import test from "node:test";
import { checkLaunch } from "../../scripts/check-launch.mjs";
const env = {
  VITE_OPERATOR_NAME: "Teste",
  VITE_PRIVACY_EMAIL: "qa@example.org",
  VITE_LAUNCH_SUPABASE_URL: "https://launch.supabase.co",
  VITE_LAUNCH_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
  VITE_WAITLIST_ENABLED: "true",
};
const status = (value) => async (url, opts) => {
  assert.equal(url, "https://launch.supabase.co/rest/v1/rpc/natal_launch_status");
  assert.equal(opts.redirect, "error");
  return Response.json(value);
};
test("demo credentials alone do not connect the public site", async () => {
  await checkLaunch({ VITE_SUPABASE_URL: env.VITE_LAUNCH_SUPABASE_URL }, assert.fail);
  await assert.rejects(
    checkLaunch({ ...env, VITE_SUPABASE_URL: env.VITE_LAUNCH_SUPABASE_URL + "/" }, assert.fail),
    /Separe/,
  );
});
test("invalid or missing launch credentials fail before the network", async () => {
  for (const key of ["", "private"])
    await assert.rejects(
      checkLaunch({ ...env, VITE_LAUNCH_SUPABASE_PUBLISHABLE_KEY: key }, assert.fail),
      /publishable/,
    );
});
test("open requires confirmed public backend", async () => {
  await checkLaunch(env, status("open"));
  for (const val of ["invalid", null, "paused"])
    await assert.rejects(checkLaunch(env, status(val)), /Banco|pausada/);
  await assert.rejects(
    checkLaunch(env, async () => new Response(null, { status: 404 })),
    /Banco/,
  );
});
test("paused backend still supports withdrawal builds", async () => {
  await checkLaunch({ ...env, VITE_WAITLIST_ENABLED: "false" }, status("paused"));
});
