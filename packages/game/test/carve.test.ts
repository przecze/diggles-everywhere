import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

// Dug rock is drawn as the original carves it (level3d.ts Terrain.carved; docs/engine-re.md "Cave walls while
// digging"). With the original files only (game-assets/data): skipped where absent.
const D = new URL("../../../game-assets/data/", import.meta.url).pathname;
const have = existsSync(D + "BlockDB1.BDB");
const index = new Map<string, string>();
const files = async (name: string) => {
  if (!index.size) for (const f of readdirSync(D, { recursive: true }) as string[]) index.set("data/" + f.toLowerCase(), D + f);
  return index.has(name.toLowerCase()) ? new Uint8Array(readFileSync(index.get(name.toLowerCase())!)) : null;
};

test("a dug shaft and a cave of mixed depths: the original's blocks, every shared corner at one level", { skip: !have && "no game-assets" }, async () => {
  const { composeLevel, jungleLayout, junglePlan, PAINTING, nodeGrid } = await import("../src/world/level.ts");
  const { Terrain } = await import("../src/view/level3d.ts");
  const [start, ...first] = jungleLayout((await junglePlan(files))!, 1);
  const c = await composeLevel(files, [start, PAINTING, ...first]);
  assert.ok(c);
  const { bdb, world } = c;
  const grid = nodeGrid(bdb, world);
  const t = new Terrain(bdb, world, grid.open, null as never);
  const { w, h } = world;
  // Plain rock, 24 × 14 tiles of it.
  let ox = -1;
  let oy = -1;
  find: for (let y = 20; y < h - 16; y++)
    for (let x = 10; x < w - 26; x++) {
      let ok = true;
      for (let dy = 0; dy < 14 && ok; dy++) for (let dx = 0; dx < 24; dx++) if (grid.open[(y + dy) * w + x + dx] || world.block[(y + dy) * w + x + dx] !== 0) ok = false;
      if (ok) {
        ox = x;
        oy = y;
        break find;
      }
    }
  assert.ok(ox >= 0, "plain rock to dig");
  const tiles = Array.from(grid.open, (o) => (o ? 0 : 1));
  const dig = (x: number, y: number) => (tiles[(oy + y) * w + ox + x] = 0);
  // A two-wide shaft.
  for (let y = 1; y <= 8; y++) for (const x of [3, 4]) dig(x, y);
  t.sync(tiles);
  const row = (y: number) => Array.from(world.block.subarray((oy + y) * w + ox + 2, (oy + y) * w + ox + 5));
  // The plain wall blocks, the same all the way down (not the level's notched variants 141 / 119: a saw's edge).
  for (let y = 2; y <= 6; y++) assert.deepEqual(row(y), [33, 80, 43], `shaft row ${y}`);
  // A middle cave at its foot, some of its corners only tunnel deep yet.
  const deep: number[] = [];
  const rows = [12, 12, 12, 10, 8];
  const cx = 14;
  const cy = 12;
  rows.forEach((n, k) => {
    const width = n + (k < 2 ? 2 : 0);
    for (let x = cx - width / 2; x < cx + width / 2; x++) {
      dig(x, cy - k);
      if (k < 3 || x % 3) deep.push((oy + cy - k) * w + ox + x);
    }
  });
  for (let x = 4; x < 8; x++) for (const y of [11, 12]) dig(x, y);
  t.caves([{ size: 1, x: ox + cx, y: oy + cy }], () => rows);
  t.sync(tiles);
  t.setDeep(deep);
  // Every tile's corner levels (the gate bytes) agree with its neighbours' on the corners they share: the blocks
  // then meet edge to edge (the 625 blocks from plain rock are watertight for equal levels).
  const gate = (x: number, y: number, corner: number) => bdb.aux[world.block[y * w + x] * 89 + 0x50 + corner];
  const levels = new Set<number>();
  for (let y = oy; y < oy + 14; y++)
    for (let x = ox; x < ox + 23; x++) {
      assert.equal(gate(x, y, 1), gate(x + 1, y, 0), `NE of ${x - ox},${y - oy}`);
      assert.equal(gate(x, y, 3), gate(x + 1, y, 2), `SE of ${x - ox},${y - oy}`);
      if (y + 1 < oy + 14) assert.equal(gate(x, y, 2), gate(x, y + 1, 0), `SW of ${x - ox},${y - oy}`);
      for (let k = 0; k < 4; k++) levels.add(gate(x, y, k));
    }
  // Rock, tunnel depth and the cave's back wall are all there.
  assert.deepEqual([...levels].sort((a, b) => a - b), [0, 11, 15]);
  // The cave's inside is the flat back wall.
  assert.equal(world.block[(oy + cy - 1) * w + ox + cx], 59);
});
