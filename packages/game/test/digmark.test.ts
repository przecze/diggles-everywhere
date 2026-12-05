// The dig marks' mesh as the engine builds it (view/digmark.ts): the pieces each cell gets from its corners.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMarks } from "../src/view/digmark.ts";

const W = 20;
const field = (...tiles: [number, number, number?][]) => new Map(tiles.map(([x, y, v]) => [y * W + x, v ?? 1]));
const tris = (m: { index: number[] }) => m.index.length / 3;

test("one marked tile: four rounded quarters, each four steps of fill and rim", () => {
  const m = buildMarks(field([5, 5]), W, false);
  // (A quarter: 4 fan triangles and 8 rim triangles.)
  assert.equal(tris(m), 4 * 12);
  // Every point lies within 0.49 of the tile's centre.
  for (let i = 0; i < m.xy.length; i += 2) assert.ok(Math.hypot(m.xy[i] - 5, m.xy[i + 1] - 5) <= 0.49 + 1e-6);
  // The hover's outline: the rims alone.
  assert.equal(tris(buildMarks(field([5, 5]), W, true)), 4 * 8);
});

test("a 2 x 2 block: the inner cell whole, the side cells strips, the corners quarters squared off", () => {
  const m = buildMarks(field([5, 5], [6, 5], [5, 6], [6, 6]), W, false);
  // 1 whole cell (2), 4 strips (4 each), 4 corner quarters of one corner each, rounded (12 each).
  assert.equal(tris(m), 2 + 4 * 4 + 4 * 12);
  // The whole cell has no outline.
  assert.equal(tris(buildMarks(field([5, 5], [6, 5], [5, 6], [6, 6]), W, true)), 4 * 2 + 4 * 8);
});

test("an L of three: the cell between them gets the notch, its points out to the three marked tiles", () => {
  const m = buildMarks(field([5, 5], [6, 5], [5, 6]), W, false);
  assert.ok(m.xy.some((v, i) => i % 2 === 0 && v === 6 && m.xy[i + 1] === 5));
  assert.ok(m.pass.every((p) => p === 0));
});

test("bit 8 puts a tile in the second pass", () => {
  const m = buildMarks(field([5, 5, 9], [6, 5]), W, false);
  assert.ok(m.pass.includes(0) && m.pass.includes(1));
});
