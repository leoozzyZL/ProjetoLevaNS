import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import ts from "typescript";
const compiled=ts.transpileModule(await readFile(new URL("./launchProtection.ts",import.meta.url),"utf8"),
  {compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}}).outputText;
const {recoveryListener,boundedFetch}=await import("data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));

test("recovery prompt requires a matching SDK event and is single use",()=>{
  const listener=recoveryListener();
  listener.observe("INITIAL_SESSION","one");
  assert.equal(listener.consume("one"),false);
  listener.observe("PASSWORD_RECOVERY","one");
  listener.observe("INITIAL_SESSION","one");
  assert.equal(listener.consume("two"),false);
  assert.equal(listener.consume("one"),true);
  assert.equal(listener.consume("one"),false);
});
test("a new login, logout or password change clears stale recovery state",()=>{
  for (const event of ["SIGNED_IN","SIGNED_OUT","USER_UPDATED"]) {
    const listener=recoveryListener();
    listener.observe("PASSWORD_RECOVERY","one");
    listener.observe(event,"one");
    assert.equal(listener.consume("one"),false);
  }
});
test("a stalled write times out once and is never replayed by the transport",async()=>{
  let calls=0;
  const api=boundedFetch((_,init)=>new Promise((resolve,reject)=>{
    calls++;
    assert.equal(init.method,"POST");
    const timer=setTimeout(resolve,500);
    init.signal.addEventListener("abort",()=>{clearTimeout(timer);reject(init.signal.reason)});
  }),10);
  await assert.rejects(api("https://example.invalid",{method:"POST"}),{name:"TimeoutError"});
  assert.equal(calls,1);
});
test("navigation can still cancel a pending request",async()=>{
  const controller=new AbortController();
  controller.abort();
  const api=boundedFetch(async (_,init)=>init.signal.throwIfAborted());
  await assert.rejects(api("https://example.invalid",{signal:controller.signal}),{name:"AbortError"});
});
test("remote logout rejects ambiguous denials without changing local sign-out",async()=>{
  for (const status of [401,403,404]) {
    const api=boundedFetch(async()=>new Response(null,{status}));
    await assert.rejects(api("https://example.invalid/auth/v1/logout?scope=others"),/not confirmed/);
    assert.equal((await api("https://example.invalid/auth/v1/logout?scope=local")).status,status);
  }
});
