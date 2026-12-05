import assert from "node:assert/strict";
import { test } from "node:test";
import { diff, patch } from "../src/delta.ts";

test("a change between two values, applied to the first, gives the second and leaves the first alone", () => {
  const a = { tick: 1, tiles: [1, 2, 3, 4], gnomes: [{ id: 1, at: 5, bag: ["x"] }, { id: 2, at: 6 }], gone: true, deep: { same: [1, 2] } };
  const b = { tick: 2, tiles: [1, 9, 3], gnomes: [{ id: 1, at: 7, bag: ["x", "y"] }, { id: 2, at: 6 }, { id: 3, at: 0 }], fresh: null, deep: { same: [1, 2] } };
  const before = JSON.stringify(a);
  const d = diff(a, b);
  const out = patch(a, JSON.parse(JSON.stringify(d))) as typeof b;
  assert.deepEqual(out, b);
  assert.equal(JSON.stringify(a), before);
  // What didn't change is shared, not copied.
  assert.equal(out.deep, a.deep);
  assert.equal(out.gnomes[1], a.gnomes[1]);
  assert.equal(diff(b, JSON.parse(JSON.stringify(b))), undefined);
  assert.deepEqual(patch(a, diff(a, [1])), [1]);
  assert.deepEqual(patch([1, 2], diff([1, 2], { k: 1 })), { k: 1 });
});
