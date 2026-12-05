// The thrown shadows' law (docs/engine-re.md "Thrown shadows": the engine) and their table
// (game-assets/models/shadows.json, written by re/tools/db3.py shadows).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { SHADOW, frameRect, lampStrengths, strengthByte, throwQuad } from "../src/view/shadows.ts";

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test("shadows: the sun's quad of a standing gnome (mann standard: x -82..95, z -46..275)", () => {
  // The sun stands one tile left, up and behind: flat = sqrt(2/3).
  const flat = Math.sqrt(2 / 3);
  const q = throwQuad([-82, 95, -46, 275], 1, 1, 1);
  assert.deepEqual(q.near, [-82, 95, -46]);
  near(q.far[0], (-82 * 1.5) / flat + 100);
  near(q.far[1], (95 * 1.5) / flat + 100);
  near(q.far[2], 275 * (flat + 0.5));
});

test("shadows: a light right overhead widens the far edge by 15 at most and halves its reach", () => {
  const q = throwQuad([-10, 10, -5, 100], 0, 3, 0);
  assert.deepEqual(q.far, [-150, 150, 50]);
  // And one at the object's own place throws the same (no direction at all).
  assert.deepEqual(throwQuad([-10, 10, -5, 100], 0, 0, 0).far, [-150, 150, 50]);
});

test("shadows: a light to the left leans the far edge to the right, 100 model units a tile", () => {
  const q = throwQuad([-10, 10, 0, 100], 2, 0, 0);
  assert.deepEqual(q.far, [-15 + 200, 15 + 200, 150]);
});

test("shadows: strengths as the engine's byte", () => {
  assert.equal(strengthByte(SHADOW.sun), 215);
  assert.equal(strengthByte(2), 254);
  assert.equal(strengthByte(1), 255);
  assert.equal(strengthByte(0.5), 127);
});

test("shadows: one light alone throws at 250, two as near at 253 each, none past 8 tiles or its own reach", () => {
  const lamp = (x: number, r = 6) => ({ x, y: 0, z: 12, r });
  const bytes = (l: { alpha: number }[]) => l.map((x) => Math.round(x.alpha * 255));
  assert.deepEqual(bytes(lampStrengths([lamp(2)], 0, 0, 12)), [250]);
  assert.deepEqual(bytes(lampStrengths([lamp(2), lamp(-2)], 0, 0, 12)), [253, 253]);
  assert.equal(lampStrengths([lamp(6.5)], 0, 0, 12).length, 0);
  assert.equal(lampStrengths([lamp(8.5, 20)], 0, 0, 12).length, 0);
  assert.equal(lampStrengths([lamp(7.5, 20)], 0, 0, 12).length, 1);
  // Three as near: two thirds each.
  assert.deepEqual(bytes(lampStrengths([lamp(2), lamp(-2), { x: 0, y: 2, z: 12, r: 6 }], 0, 0, 12)), [168, 168, 168]);
  // A near and a far one: the near one's strength passes 1 and its byte wraps to a faint shadow; the far one's shows.
  const [nearOne, farOne] = bytes(lampStrengths([lamp(1), lamp(-2.6)], 0, 0, 12));
  assert.ok(nearOne! < 80 && farOne! > 170, `${nearOne} ${farOne}`);
  // At the fog's edge they fade, and are gone at half fog.
  assert.deepEqual(bytes(lampStrengths([lamp(2)], 0, 0, 12, 128)), [0]);
});


test("shadows: a clip's frame by its time, 20 frames a second, looping", () => {
  const rows = [0, 1, 2, 3, 4, -1, 0, 0, 0, 0, 1, 5, 6, 7, 8];
  assert.deepEqual(frameRect(rows, 0), [0, 1, 2, 3, 4]);
  assert.equal(frameRect(rows, 0.05), null);
  assert.deepEqual(frameRect(rows, 0.1), [1, 5, 6, 7, 8]);
  assert.deepEqual(frameRect(rows, 0.15), [0, 1, 2, 3, 4]);
  assert.deepEqual(frameRect([3, 1, 2, 3, 4], 7.3), [3, 1, 2, 3, 4]);
});

test("shadows: the table has the gnomes, the hamster, the buildings and the mushroom, each picture 32 x 32", { skip: !existsSync(new URL("../../../game-assets/models/shadows.json", import.meta.url)) }, () => {
  const t = JSON.parse(readFileSync(new URL("../../../game-assets/models/shadows.json", import.meta.url), "utf8")) as { img: string[]; obj: Record<string, Record<string, number[]>> };
  for (const s of t.img) assert.equal(Buffer.from(s, "base64").length, 1024);
  for (const k of ["mann", "frau", "hamster", "wuker", "feuerstelle", "zelt_a", "pilz", "stein_00"]) assert.ok(t.obj[k]?.standard, k);
  assert.deepEqual(t.obj.mann.standard.slice(1), [-82, 95, -46, 275]);
  for (const clips of Object.values(t.obj))
    for (const rows of Object.values(clips)) {
      assert.equal(rows.length % 5, 0);
      for (let i = 0; i < rows.length; i += 5) assert.ok(rows[i] >= -1 && rows[i] < t.img.length);
    }
});
