// The engine's beam path (view/beams.ts beamPath, the engine).
import { test } from "node:test";
import assert from "node:assert/strict";
import { beamPath } from "../src/view/beams.ts";

const points = (v: Float32Array) => {
  const out: number[][] = [];
  for (let i = 0; i < v.length / 3; i += 2) out.push([v[i * 3], v[i * 3 + 1], v[i * 3 + 2]]);
  return out;
};

test("a beam's path: an eighth of a tile at a time to within an eighth of its end, then the end three times; its sides an eighth across", () => {
  const v = beamPath([0, 0, 0], [3, 0, 0], [1, 0, 0]);
  const p = points(v);
  // Along its own way (straight on here): steps of an eighth, 0 .. 2.875, then the end three times.
  assert.equal(p.length, 24 + 3);
  assert.deepEqual(p[1], [0.125, 0, 0]);
  assert.ok(Math.abs(p[23][0] - 2.875) < 1e-6);
  assert.deepEqual(p.slice(-3), [[3, 0, 0], [3, 0, 0], [3, 0, 0]]);
  // A side is the step turned a quarter (y down: to the right going right is up), the first an eighth of an eighth.
  assert.ok(Math.abs(v[4] + 0.015625) < 1e-9 && Math.abs(v[3]) < 1e-9);
  assert.ok(Math.abs(v[10] + 0.125) < 1e-9);
});

test("a beam leaves along its own way for eight steps, then turns to its end (the way weighs 8/n); with none it starts in place", () => {
  const p = points(beamPath([0, 0, 0], [0, 4, 0], [1, 0, 0]));
  // Eight steps of an eighth to the right (to x 1), then it bends down to its end.
  assert.ok(Math.abs(p[8][0] - 1) < 1e-6 && Math.abs(p[8][1]) < 1e-6);
  assert.ok(p[12][1] > 0 && p[12][0] > 1);
  const end = p[p.length - 1];
  assert.deepEqual(end, [0, 4, 0]);
  // No way of its own: the first eight points are its start.
  const q = points(beamPath([0, 0, 0], [2, 0, 0], [0, 0, 0]));
  assert.deepEqual(q.slice(0, 9), Array(9).fill([0, 0, 0]));
  assert.ok(q[9][0] > 0 && q[9][0] < 0.125 / 8);
});
