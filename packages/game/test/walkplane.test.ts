import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { compose, parseBdb, parsePmp, pmpWalkPlane } from "../src/world/terrain.ts";
import { TILE, nodeGrid } from "../src/world/level.ts";

// The rules' tiles against the templates' own walk plane (terrain.ts pmpWalkPlane), which the engine keeps as authored:
// where a template has a floor, a gnome stands. With the original files only (game-assets/data): skipped where absent.
const D = new URL("../../../game-assets/data/", import.meta.url).pathname;
const have = existsSync(D + "BlockDB1.BDB");
const M = 2;

/** Of a template's authored floors (in blocks of `cls` when given), the share a gnome stands on in our tiles, and its tiles. */
function standing(name: string, cls?: number) {
  const bdb = parseBdb(new Uint8Array(readFileSync(D + "BlockDB1.BDB")));
  const bytes = new Uint8Array(readFileSync(D + "Templates/" + name));
  const pmp = parsePmp(bytes);
  const plane = pmpWalkPlane(bytes, pmp);
  assert.ok(plane, `${name} has no walk plane`);
  const world = compose([{ pmp, x: M, y: M }], 0, 0, pmp.w + 2 * M, pmp.h + 2 * M);
  const g = nodeGrid(bdb, world);
  const W = pmp.w * 8;
  let floors = 0;
  let stood = 0;
  for (let sy = 9; sy < pmp.h * 8 - 8; sy++)
    for (let sx = 8; sx < W - 8; sx++) {
      if (plane[sy * W + sx] !== 3) continue;
      if (cls !== undefined && (pmp.terrain[Math.floor(sy / 8) * pmp.w + Math.floor(sx / 8)] & 0x7f) !== cls) continue;
      // The tile holding the air over the floor (a tile is the corner at its block's top left: level.ts nodeGrid) stands
      // on it, or where that tile is rock whose upper half holds the floor, the open tile above it.
      const x = Math.floor((sx + 4) / 8) + M;
      const y = Math.floor((sy + 3) / 8) + M;
      const i = y * world.w + x;
      const upper = sy + 3 - 8 * (y - M) < 4;
      floors++;
      if ((g.open[i] && (g.floor[i] < 8 || !g.open[i + world.w])) || (!g.open[i] && upper && g.open[i - world.w])) stood++;
    }
  return { share: stood / floors, floors, g, world };
}

test("rock of the terrain class 5 is walked on, as the templates' own walk plane has it: the giant elf's bridges, the crystal brains' ledges, the sulphur bridge's deck", { skip: !have && "no game-assets" }, () => {
  for (const name of ["unq_ende.pmp", "unq_ende_seq.pmp", "unq_kris_brains_007.pmp", "unq_swf_bruecke.pmp"]) {
    const { share, floors } = standing(name, 5);
    assert.ok(floors > 100, `${name}: ${floors} floors`);
    // (Before 2026-12-02 our map read class 5 as the sky and opened it whatever stood there: 57 %, 97 %, 44 %, 86 %.)
    assert.ok(share >= 0.95, `${name}: a gnome stands on ${(share * 100).toFixed(1)} % of its class-5 floors`);
  }
});

test("class-5 rock is never dug (the engine: the class 'open'; the dig precondition takes sand and earth only)", { skip: !have && "no game-assets" }, () => {
  const { g, world } = standing("unq_ende.pmp");
  // The castle's left bridge: the template's row 59, x 53 to 65 (class-5 blocks), solid and of hard rock.
  for (let x = 53; x <= 65; x++) {
    const i = (59 + M) * world.w + x + M;
    assert.equal(g.open[i], 0, `bridge tile ${x} open`);
    assert.equal(g.material[i], TILE.GRANITE, `bridge tile ${x} diggable`);
  }
});

test("an older game's catalog (v 4) gets the solid rock for the pieces not yet in its world; the ones in it keep theirs", { skip: !have && "no game-assets" }, async () => {
  const { renew } = await import("../src/prepare.ts");
  const { withZone } = await import("../src/world/growth.ts");
  type Cat = import("../src/world/growth.ts").Catalog;
  const file = async (n: string) => {
    try {
      return new Uint8Array(readFileSync(new URL(`../../../game-assets/${n}`, import.meta.url)));
    } catch {
      return null;
    }
  };
  const json = async (n: string) => JSON.parse(new TextDecoder().decode((await file(n))!)) as Cat;
  const [jungle, metal, crystal, lava, ende] = await Promise.all(["urwald", "metall", "kristall", "lava", "ende"].map((n) => json(`world/${n}.json`)));
  const now = { ...withZone(withZone(withZone(jungle, "Metall", "swf_", metal), "Kristall", "kris_", crystal), "Lava", "lava_", lava), end: ende.pieces };
  // A game of v 4: the brains' ledges and the bridge's deck hollow (as our map had them), the bridge's cave in its world.
  const hollow = (n: string) => {
    const p = now.pieces.find((x) => x.n === n)!;
    return `i${p.w * p.h}`;
  };
  const old = structuredClone(now);
  old.v = 4;
  for (const p of old.pieces) if (p.n === "kris_unq_brains_007_a" || p.n === "swf_unq_bruecke") p.t = hollow(p.n);
  const up = await renew({ catalog: old, level: { stamps: [{ name: "swf_unq_bruecke", x: 0, y: 0 }] } }, file);
  // (Brought up to the files' own version, 5 or later: v 6 gives it Fenris's halls too, interludes.test.ts.)
  assert.equal(up.catalog.v, lava.v);
  const piece = (n: string) => up.catalog.pieces.find((x) => x.n === n)!;
  assert.equal(piece("kris_unq_brains_007_a").t, now.pieces.find((x) => x.n === "kris_unq_brains_007_a")!.t, "not yet grown: the files' tiles");
  assert.equal(piece("swf_unq_bruecke").t, hollow("swf_unq_bruecke"), "in the world: its own");
});
