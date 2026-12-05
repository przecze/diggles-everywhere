import assert from "node:assert/strict";
import { test } from "node:test";
import { TILE } from "../src/world/level.ts";
import type { State } from "../src/jungle/state.ts";
import { FLUID, newWater, underwater, waterTick } from "../src/jungle/water.ts";

/** A box of rock w × h with the given tiles open. */
function box(w: number, h: number, open: [number, number][]): State {
  const tiles = new Array(w * h).fill(TILE.EARTH);
  for (const [x, y] of open) tiles[y * w + x] = TILE.OPEN;
  return { w, h, tiles, floor: new Array(w * h).fill(8), tick: 0, water: newWater() } as unknown as State;
}

test("the native flow law: same-row full → empty moves 22.5, north full → south empty 202.5 (block 59, no momentum)", () => {
  const s = box(4, 4, [[1, 1], [2, 1]]);
  const w = s.water!;
  w.cells[1 * 4 + 1] = 1;
  w.active = [1 * 4 + 2];
  waterTick(s);
  assert.ok(Math.abs(w.cells[1 * 4 + 2] * FLUID.open.capacity - 22.5) < 1e-6, `moved ${w.cells[6] * FLUID.open.capacity}`);
  const v = box(4, 4, [[1, 1], [1, 2]]);
  v.water!.cells[1 * 4 + 1] = 1;
  v.water!.active = [2 * 4 + 1];
  waterTick(v);
  assert.ok(Math.abs(v.water!.cells[2 * 4 + 1] * FLUID.open.capacity - 202.5) < 1e-6, `fell ${v.water!.cells[9] * FLUID.open.capacity}`);
});

test("water falls down a shaft, fills its bottom and levels out; rock holds it", () => {
  // A shaft at x 2 from row 1 to 6, a basin along row 6 from x 1 to 5.
  const open: [number, number][] = [];
  for (let y = 1; y <= 6; y++) open.push([2, y]);
  for (let x = 1; x <= 5; x++) open.push([x, 6]);
  const s = box(8, 8, open);
  s.water!.sources.push({ at: 1 * 8 + 2, vpf: 2, volume: 20, height: null });
  for (let t = 0; t < 2000; t++) (s.tick = t), waterTick(s);
  const total = Object.values(s.water!.cells).reduce((a, f) => a + f * FLUID.open.capacity, 0);
  // (A fill under 0.001 of a tile is dropped, as the original drops it: a little goes that way.)
  assert.ok(Math.abs(total - 20 * FLUID.unit) < 8, `all the source's volume is there: ${total}`);
  // Leveled along the basin's floor, nothing above it.
  const row = [1, 2, 3, 4, 5].map((x) => s.water!.cells[6 * 8 + x] ?? 0);
  assert.ok(Math.max(...row) - Math.min(...row) < 0.05, `level: ${row.map((f) => f.toFixed(3))}`);
  assert.ok((s.water!.cells[1 * 8 + 2] ?? 0) < 0.01, "the shaft drained");
  for (const k of Object.keys(s.water!.cells)) assert.equal(s.tiles[Number(k)], TILE.OPEN);
});

test("a drain empties its tile; a horizontal stopper holds the water above it", () => {
  const s = box(5, 6, [[2, 1], [2, 2], [2, 3], [2, 4]]);
  s.water!.cells[1 * 5 + 2] = 1;
  s.water!.active = [2 * 5 + 2];
  s.water!.stoppers.push({ x0: 1, y0: 2, x1: 4, y1: 2.5, perm: 0 });
  for (let t = 0; t < 300; t++) (s.tick = t), waterTick(s);
  assert.ok((s.water!.cells[1 * 5 + 2] ?? 0) > 0.99, "held by the stopper");
  s.water!.stoppers = [];
  s.water!.active = [2 * 5 + 2];
  s.water!.sources.push({ at: 4 * 5 + 2, vpf: -9999, volume: null, height: null });
  for (let t = 300; t < 900; t++) (s.tick = t), waterTick(s);
  const left = Object.values(s.water!.cells).reduce((a, f) => a + f, 0);
  assert.ok(left < 0.01, `drained: ${left}`);
});

test("under water: a point below its tile's surface", () => {
  const s = box(3, 3, [[1, 1]]);
  s.water!.cells[1 * 3 + 1] = 0.5;
  assert.ok(underwater(s, 1.5, 1.9));
  assert.ok(!underwater(s, 1.5, 1.2));
});

test("a wooden door the clan built holds water on its side (tueren.tcl set_fstopper)", () => {
  // A tunnel along row 2, x 1 to 6; water at its left end; a door standing on tile 3.
  const run = (door: boolean) => {
    const s = box(8, 4, [1, 2, 3, 4, 5, 6].map((x) => [x, 2] as [number, number]));
    (s as unknown as { buildings: unknown[] }).buildings = door ? [{ kind: "Holztuer", built: true, x: 3, y: 2 }] : [];
    const w = s.water!;
    w.cells[2 * 8 + 1] = 1;
    w.cells[2 * 8 + 2] = 1;
    w.active = [2 * 8 + 1, 2 * 8 + 2, 2 * 8 + 3];
    for (let t = 0; t < 400; t++) waterTick(s);
    return [4, 5, 6].reduce((n, x) => n + (w.cells[2 * 8 + x] ?? 0), 0);
  };
  assert.ok(run(false) > 0.2, `without a door the water spreads (${run(false)})`);
  assert.equal(run(true), 0, "past the door stays dry");
});

test("still water flows on when the rock under or beside it is dug open, whoever opens it (the owner 11-19 21:53)", () => {
  // A basin along row 3 (x 1 to 4), its water at rest; then a shaft dug down from x 2, then a side passage at x 5.
  const s = box(8, 9, [1, 2, 3, 4].map((x) => [x, 3] as [number, number]));
  for (const x of [1, 2, 3, 4]) s.water!.cells[3 * 8 + x] = 0.6;
  s.water!.active = [];
  for (let t = 0; t < 50; t++) (s.tick = t), waterTick(s);
  assert.equal(s.water!.active.length, 0, "at rest, nothing on the work list");
  for (let y = 4; y <= 7; y++) s.tiles[y * 8 + 2] = TILE.OPEN;
  for (let t = 50; t < 1500; t++) (s.tick = t), waterTick(s);
  assert.ok((s.water!.cells[7 * 8 + 2] ?? 0) > 0.5, `the shaft's foot filled: ${s.water!.cells[7 * 8 + 2]}`);
  // A tile beside the shaft's foot opened: the water there spreads into it.
  s.tiles[7 * 8 + 3] = TILE.OPEN;
  for (let t = 1500; t < 2500; t++) (s.tick = t), waterTick(s);
  assert.ok((s.water!.cells[7 * 8 + 3] ?? 0) > 0.1, `spread sideways: ${s.water!.cells[7 * 8 + 3]}`);
});

test("water held by a stopper stays at rest (the wake-up looks through stoppers)", () => {
  const s = box(5, 6, [[2, 1], [2, 2], [2, 3]]);
  s.water!.cells[1 * 5 + 2] = 1;
  s.water!.stoppers.push({ x0: 1, y0: 2, x1: 4, y1: 2.5, perm: 0 });
  for (let t = 0; t < 300; t++) (s.tick = t), waterTick(s);
  assert.ok((s.water!.cells[1 * 5 + 2] ?? 0) > 0.99, "held");
  assert.equal(s.water!.active.length, 0, "and asleep");
});
