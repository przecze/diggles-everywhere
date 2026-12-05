// Regression tests for the world's rules (cluster D4 of 2026-11-21): a plan under the black fog keeps its marks over a
// piece stamped there, and no shaft starts right under a colony's cave floor. (Water: water.test.ts.)
import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "../src/jungle/rules.ts";
import { type State, caveFaults, caveTiles, markable } from "../src/jungle/state.ts";
import { TILE } from "../src/world/level.ts";

const scene = (id = "item:Stein") => rules.create(rules.scenes!.find((x) => x.id === id)!.setup as never) as State;
const pillar = (x: number, y: number) => (((y - 1) >> 1) & ((x - 1) >> 1) & 1) !== 0;

test("no shaft starts right under a colony's cave, planned or dug; beside it one may (the owner 11-17 20:38)", () => {
  const s = scene();
  const p = s.players[0];
  p.fog = undefined;
  // A tiny cave in the rock, dug out: its tiles open and deep, its stamp kept.
  const cx = 30;
  const cy = s.h - 12;
  const tiles = caveTiles(s, 1, cx, cy)!;
  assert.ok(tiles?.length, "a cave fits");
  for (const t of tiles) (s.tiles[t] = TILE.OPEN), s.deep.push(t);
  p.caveStamps = [{ size: 1, x: cx, y: cy }];
  const xs = tiles.filter((t) => Math.floor(t / s.w) === cy).map((t) => t % s.w);
  // Under the mouth's middle (a column the lattice allows): refused.
  const under = xs.filter((x) => !pillar(x, cy + 1) && s.tiles[(cy + 1) * s.w + x] !== TILE.OPEN && s.deep.includes(cy * s.w + x));
  assert.ok(under.length, "a column under the floor to try");
  for (const x of under) assert.equal(markable(s, (cy + 1) * s.w + x, 0), false, `under the floor at ${x}`);
  // Two columns past the mouth's end: free.
  const past = Math.max(...xs) + 2;
  const free = [past, past + 1, past + 2].find((x) => !pillar(x, cy + 1) && s.tiles[(cy + 1) * s.w + x] !== TILE.OPEN);
  assert.ok(free !== undefined && markable(s, (cy + 1) * s.w + free, 0), "beside it a shaft may go down");
});

test("no cave is stamped over a shaft, dug or planned: the rock under its floor is untouched (the owner 11-21 20:52)", () => {
  const s = scene();
  const p = s.players[0];
  p.fog = undefined;
  p.marks = [];
  p.caves = [];
  const cx = 30;
  const cy = s.h - 12;
  const tiles = caveTiles(s, 1, cx, cy)!;
  // Rock all round, then the tunnel the mouth stands on: its two rows, dug.
  for (let y = cy - 12; y <= cy + 4; y++) for (let x = cx - 12; x <= cx + 12; x++) (s.tiles[y * s.w + x] = TILE.EARTH), (s.deep = s.deep.filter((t) => t !== y * s.w + x));
  for (const t of tiles) if (Math.floor(t / s.w) >= cy - 1) s.tiles[t] = TILE.OPEN;
  assert.deepEqual(caveFaults(s, 0, 1, cx, cy), [], "over a plain tunnel it may be");
  const xs = tiles.filter((t) => Math.floor(t / s.w) === cy).map((t) => t % s.w);
  const mid = xs[Math.floor(xs.length / 2)];
  const below = (cy + 1) * s.w + mid;
  s.tiles[below] = TILE.OPEN;
  assert.ok(caveFaults(s, 0, 1, cx, cy)!.length, "a shaft dug under the floor refuses it");
  s.tiles[below] = TILE.EARTH;
  p.marks = [below];
  assert.ok(caveFaults(s, 0, 1, cx, cy)!.length, "a shaft planned there too");
  p.marks = [];
  // Past the mouth's end a shaft goes down from the tunnel: no matter to the cave.
  const past = (cy + 1) * s.w + Math.max(...xs) + 2;
  s.tiles[past] = TILE.OPEN;
  assert.deepEqual(caveFaults(s, 0, 1, cx, cy), [], "a shaft beside the mouth leaves it be");
});
