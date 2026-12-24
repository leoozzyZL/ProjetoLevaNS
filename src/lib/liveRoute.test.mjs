import { test } from "node:test";
import assert from "node:assert/strict";
import { currentStop, progress, interpolate, drivingPath } from "./liveRoute.ts";
const trip = { origin: "UFRN, Lagoa Nova", destination: "Midway Mall, Tirol" };
test("uses boarding stop before PIN and switches destination only underway", () => {
  for (const phase of ["accepted", "arrived"])
    assert.equal(currentStop({ ...trip, phase }).label, trip.origin);
  assert.equal(currentStop({ ...trip, phase: "underway" }).label, trip.destination);
  for (const phase of ["requested", "completed", "cancelled"])
    assert.equal(currentStop({ ...trip, phase }), undefined);
  assert.equal(currentStop({ ...trip, phase: "accepted", origin: "other" }), undefined);
});
test("GPS trims the road, updates ETA and rejects deviations", () => {
  const path = {
    line: [
      [-5.82, -35.21],
      [-5.81, -35.21],
      [-5.8, -35.21],
    ],
    distance: 2224,
    seconds: 240,
  };
  const mid = progress(path, [-5.81, -35.21]);
  assert.equal(Math.round(mid.distance), 1112);
  assert.equal(Math.round(mid.seconds), 120);
  assert.equal(Math.round(progress(path, [-5.805, -35.21]).seconds), 60);
  assert.equal(progress(path, [-5.8, -35.21]).distance, 0);
  assert.equal(progress(path, [-5.8, -35.25]), null);
  assert.equal(progress({ ...path, line: [path.line[0], path.line[0]] }, path.line[0]), null);
});
test("animation stays between real fixes", () => {
  assert.deepEqual(interpolate([1, 2], [3, 4], -1), [1, 2]);
  assert.deepEqual(interpolate([1, 2], [3, 4], 0.5), [2, 3]);
  assert.deepEqual(interpolate([1, 2], [3, 4], 2), [3, 4]);
});
test("router request rounds only the start and rejects invalid geometry", async (t) => {
  const a = [-5.837857, -35.20404],
    b = [-5.812073, -35.20491];
  const mock = t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.ok(url.includes("/-35.204,-5.838;-35.20491,-5.812073?"));
    assert.equal(opts.credentials, "omit");
    return {
      ok: true,
      json: async () => ({
        code: "Ok",
        routes: [
          {
            distance: 4400,
            duration: 420,
            geometry: { coordinates: [a.slice().reverse(), b.slice().reverse()] },
          },
        ],
      }),
    };
  });
  const signal = new AbortController().signal;
  await assert.rejects(drivingPath([0, 0], b, signal));
  assert.equal(mock.mock.callCount(), 0);
  assert.deepEqual((await drivingPath(a, b, signal)).line, [a, b]);
  mock.mock.mockImplementation(async () => ({
    ok: true,
    json: async () => ({
      code: "Ok",
      routes: [
        {
          distance: 5,
          duration: 3,
          geometry: {
            coordinates: [
              [0, 0],
              [0, 0],
            ],
          },
        },
      ],
    }),
  }));
  await assert.rejects(drivingPath(a, b, signal));
});
