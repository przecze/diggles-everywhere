import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { dressDug, dressTick } from "../src/jungle/dress.ts";
import { type State } from "../src/jungle/state.ts";
import { type Catalog } from "../src/world/growth.ts";

// Dug tunnels dressed as the original's small tunnel pieces (dress.ts). With the catalog made from the original
// files only (game-assets/world): skipped where absent.
const C = new URL("../../../game-assets/world/urwald.json", import.meta.url).pathname;
const have = existsSync(C);

/** As much of a state as the dressing reads: 40 × 40 tiles of earth, one player. */
function ground(): State {
  const w = 40;
  const h = 40;
  return { catalog: JSON.parse(readFileSync(C, "utf8")) as Catalog, w, h, tick: 0, rng: 7, level: { x0: 0, y0: 0, w, h, source: "files" }, tiles: new Array(w * h).fill(1), floor: new Array(w * h).fill(8), deep: [], players: [{ marks: [] }], clans: [] } as unknown as State;
}
/** A tunnel two tiles high planned from (x0, y) to x1, then dug tile by tile from the left as a gnome digs it. */
function tunnel(s: State, x0: number, x1: number, y: number, deep = false) {
  const p = s.players[0];
  for (let x = x0; x <= x1; x++) p.marks.push(y * s.w + x, (y + 1) * s.w + x);
  for (let x = x0; x <= x1; x++)
    for (const yy of [y, y + 1]) {
      const i = yy * s.w + x;
      dressDug(s, 0, i);
      s.tiles[i] = 0;
      if (deep) s.deep.push(i);
      p.marks = p.marks.filter((m) => m !== i);
      s.tick++;
      dressTick(s);
    }
  for (let k = 0; k < 50; k++) s.tick++, dressTick(s);
}

test("a tunnel dug on the 4-tile grid is dressed piece by piece behind the digger", { skip: !have && "no game-assets" }, () => {
  const s = ground();
  // Rows 9 and 10 (a piece's middle rows), 28 tiles long.
  tunnel(s, 8, 35, 9);
  const got = s.level.dressed ?? [];
  assert.ok(got.length >= 1, `dressed ${JSON.stringify(got)}`);
  for (const d of got) {
    assert.equal(d.y, 8, "the rect's row: the tunnel is the piece's middle rows");
    assert.equal(d.x % 4, 0, "on the 4-tile grid");
    assert.match(d.name, /^urw_gng_001_/, "a straight piece");
  }
  // Never the same piece twice running while others fit.
  for (let k = 1; k < got.length; k++) assert.notEqual(got[k].name, got[k - 1].name);
  // Every rect is done with.
  assert.ok(s.dress!.rects.every((r) => r.done));
});

test("a tunnel off the grid, or dug on into a cave, gets nothing", { skip: !have && "no game-assets" }, () => {
  const off = ground();
  tunnel(off, 8, 19, 11);
  assert.equal(off.level.dressed, undefined);
  assert.ok(off.dress!.rects.length > 0, "rects were picked, beside the tunnel");
  const cave = ground();
  tunnel(cave, 8, 19, 9, true);
  assert.equal(cave.level.dressed, undefined);
});

test("a shaft on the grid is dressed as the upright piece", { skip: !have && "no game-assets" }, () => {
  const s = ground();
  const p = s.players[0];
  for (let y = 8; y <= 19; y++) p.marks.push(y * s.w + 9, y * s.w + 10);
  for (let y = 8; y <= 19; y++)
    for (const x of [9, 10]) {
      const i = y * s.w + x;
      dressDug(s, 0, i);
      s.tiles[i] = 0;
      p.marks = p.marks.filter((m) => m !== i);
      s.tick++;
      dressTick(s);
    }
  for (let k = 0; k < 50; k++) s.tick++, dressTick(s);
  const got = s.level.dressed ?? [];
  assert.ok(got.some((d) => /^urw_gng_007_/.test(d.name) && d.x === 8), `dressed ${JSON.stringify(got)}`);
});
