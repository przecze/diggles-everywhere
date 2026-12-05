import assert from "node:assert/strict";
import test from "node:test";
import { entryIds, playableScene, proveScene } from "../src/checks.ts";
import { aiSetup, play, rules, seeded } from "../src/common.ts";

test("every content entry's scene is proven and playable from the screen", () => {
  for (const id of entryIds()) {
    assert.equal(proveScene(id), null, id);
    assert.equal(playableScene(id), null, id);
  }
});

test("a computer-only game ends without bugs, and random commands only ever get refused", () => {
  const r = play(aiSetup(3, 2), { ticks: 30000, afterTick: (s) => rules.invariant?.(s) ?? undefined });
  assert.deepEqual(r.bugs, []);
  assert.ok(r.over, rules.describe(r.state, 0));
  const random = seeded(9);
  const f = play(aiSetup(5, 2), { ticks: 1500, extra: (s) => [{ seat: 0, command: rules.randomCommand!(s, 0, random) }], afterTick: (s) => rules.invariant?.(s) ?? undefined });
  assert.deepEqual(f.bugs, []);
  assert.equal(f.failure, undefined);
});
