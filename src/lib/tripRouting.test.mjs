import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const source = await readFile(new URL('./tripRouting.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext } }).outputText;
const { getMapRoute, estimateTrip } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const response = data => ({ ok: true, json: async () => data });
const place = { features: [{ geometry: { coordinates: [-35.21, -5.82] }, properties: { name: 'Exemplo', city: 'Natal', state: 'Rio Grande do Norte', countrycode: 'BR' } }] };
test('map failure can be retried; successful routes stay cached without changing the fare', async () => {
  const original = globalThis.fetch;
  let fail = true, calls = 0;
  const signals = [];
  globalThis.fetch = async (url, options) => {
    calls++; signals.push(options.signal);
    if (fail) throw new TypeError('Serviço indisponível');
    return response(String(url).includes('/route/v1/') ? { code: 'Ok', routes: [{ distance: 5100, duration: 780, geometry: { coordinates: [[-35.21, -5.82], [-35.20, -5.81]] } }] } : place);
  };
  try {
    await assert.rejects(getMapRoute('Origem de teste', 'Destino de teste'));
    fail = false;
    const route = await getMapRoute('Origem de teste', 'Destino de teste');
    assert.equal(route.distanceKm, 5.1); assert.equal(route.price, 11.2);
    assert.equal(signals[1], signals[2]); assert.equal(signals[2], signals[3]);
    const previousCalls = calls;
    assert.equal(await getMapRoute('Origem de teste', 'Destino de teste'), route);
    assert.equal(calls, previousCalls);
  } finally { globalThis.fetch = original; }
});
test('an aborted route request stops before returning any fabricated estimate', async () => {
  const original = globalThis.fetch;
  const controller = new AbortController(); controller.abort();
  globalThis.fetch = async (_url, options) => { options.signal.throwIfAborted(); throw new Error('Unexpected request'); };
  try { await assert.rejects(estimateTrip('Origem', 'Destino', controller.signal), { name: 'AbortError' }); }
  finally { globalThis.fetch = original; }
});
