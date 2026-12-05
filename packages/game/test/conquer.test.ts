// Taking a building by its flag (z_work_common.tcl conquer, conquer_callback; prod_autorepair): every gnome told pulls,
// each on its own, so the more the quicker; a taking left half done is finished by the next gnome of ours that mends
// the building (2026-12-03: "I cannot finish capture", the campfire's flag stuck at two thirds).
import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "../src/index.ts";
import type { State } from "../src/jungle/state.ts";

const scene = rules.scenes.find((x) => x.id === "action:conquer")!;
const ID = 9400;
type Step = { at: number; command: unknown };

/** The conquer scene's stage with these gnomes walked up and told to pull at 200. */
function staged(gnomes: number[]): { s: State; steps: Step[] } {
  const s = rules.create(scene.setup as never) as unknown as State;
  const walk = scene.steps[0].command as { x: number; y: number };
  return {
    s,
    steps: [
      { at: 1, command: { c: "tell", gnomes, act: "walk", x: walk.x, y: walk.y } },
      { at: 200, command: { c: "tell", gnomes, act: "conquer", x: 0, y: 0, target: ID } },
    ],
  };
}

/** Ticks until `done` holds (the steps given at their ticks), or -1. */
function run(s: State, steps: Step[], done: (s: State) => boolean, max = 6000): number {
  let k = 0;
  for (let t = 0; t < max; t++) {
    while (k < steps.length && steps[k].at <= s.tick) rules.apply(s as never, 0, steps[k++].command as never);
    if (done(s)) return s.tick;
    rules.tick(s as never);
  }
  return -1;
}

const ours = (s: State) => s.buildings.find((b) => b.id === ID)?.owner === 0;

test("three at the rope take it far sooner than one", () => {
  const one = staged([1]);
  const t1 = run(one.s, one.steps, ours);
  const three = staged([1, 2, 3]);
  const t3 = run(three.s, three.steps, ours);
  assert.ok(t1 > 0 && t3 > 0, `taken: ${t1}, ${t3}`);
  assert.ok(t3 - 200 < (t1 - 200) * 0.6, `one in ${t1 - 200} ticks, three in ${t3 - 200}`);
  // All three were at it, and they go on raising our flag after the taking.
  const pullers = three.s.gnomes.filter((g) => g.job?.j === "conquer");
  assert.ok(pullers.length >= 2, `${pullers.length} still pulling our flag up`);
});

test("a taking left half done is finished by the next of ours who mends it, and the building is whole", () => {
  const { s, steps } = staged([1, 2, 3]);
  assert.ok(run(s, steps, ours) > 0, "taken");
  const b = s.buildings.find((x) => x.id === ID)!;
  // Raised a little, then everyone called away (the owner's order to pick something up).
  run(s, [], () => (b.flag ?? 1) > 0.3, 400);
  const left = b.flag ?? 1;
  assert.ok(left > 0.3 && left < 0.9, `the flag left at ${left}`);
  rules.apply(s as never, 0, { c: "tell", gnomes: [1, 2, 3], act: "walk", x: (scene.steps[0].command as { x: number }).x - 6, y: (scene.steps[0].command as { y: number }).y } as never);
  assert.ok(!s.gnomes.some((g) => g.job?.j === "conquer"), "nobody at the rope");
  const firm = run(s, [], () => b.flag === undefined, 6000);
  assert.ok(firm > 0, `the flag still at ${(b.flag ?? 1).toFixed(2)}`);
  assert.equal(b.owner, 0);
  assert.equal(b.hp, undefined, "whole again with its flag up (over 0.85 of its life: all of it)");
});
