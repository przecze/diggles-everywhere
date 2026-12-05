// Diggles terrain from the original files: BlockDB*.BDB (the block meshes), .pmp (a level chunk: terrain type and
// block per tile) and .l2m (cell ids). Pure, no DOM: the view builds meshes from it, the rules will read the tiles.
//
// Format: re/FORMATS.md and re/tools/terrain.py (our Python twin), after Zimennik/Diggles-Unity's BdbParser.cs,
// PmpParser.cs, L2mParser.cs and Docs/RENDERING_PIPELINE_COMPLETE.md (MIT). Each block has three sub-meshes
// (top / mid / bottom); their vertices index a global x, y, z, u, v palette with x, y in tile units (0..1, y down)
// and z the depth toward the camera (7..14.5).

export interface Bdb {
  /** Blocks in the file. */
  count: number;
  /** Per block and sub-mesh (count × 3): vertex count, descriptor index, offset of its palette indices in `bytes`. */
  vc: Uint32Array;
  desc: Uint32Array;
  bulk: Uint32Array;
  /** Per block, 89 bytes: an 8 × 8 depth map (0..15, 15 = solid face) and neighbour links. */
  aux: Uint8Array;
  idx: Uint16Array;
  /** Descriptor table: (offset, count) into `idx`. */
  descs: Uint32Array;
  /** The vertex palette: x, y, z, u, v per entry. */
  pal: Float32Array;
  /** The sub-meshes' vertex lists (what `bulk` points into). */
  bytes: Uint8Array;
}

export interface Pmp {
  w: number;
  h: number;
  /** Terrain type per tile (0x84 / 0x04 stone, 0x85 grass, 0x02 dirt...; 0x80 = dug). */
  terrain: Uint8Array;
  /** Block index per tile into the BlockDB (59 = open air; 0xffffffff = sky after compose). */
  block: Uint32Array;
}

/** Open air, as a template marks it. */
export const AIR = 59;
/** Above the ground: nothing is drawn. */
export const SKY = 0xffffffff;

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** Little-endian typed copies (the file's offsets aren't aligned for typed-array views). */
function u16s(dv: DataView, o: number, n: number): Uint16Array {
  const a = new Uint16Array(n);
  for (let i = 0; i < n; i++) a[i] = dv.getUint16(o + 2 * i, true);
  return a;
}
function u32s(dv: DataView, o: number, n: number): Uint32Array {
  const a = new Uint32Array(n);
  for (let i = 0; i < n; i++) a[i] = dv.getUint32(o + 4 * i, true);
  return a;
}
function f32s(dv: DataView, o: number, n: number): Float32Array {
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = dv.getFloat32(o + 4 * i, true);
  return a;
}

export function parseBdb(bytes: Uint8Array): Bdb {
  const dv = view(bytes);
  const [ver, , nb, , ni, nd, npal] = Array.from({ length: 7 }, (_, i) => dv.getUint32(4 * i, true));
  if (ver !== 0x0b) throw new Error(`BlockDB version ${ver}`);
  let o = 0x1c;
  const vc = new Uint32Array(nb * 3);
  const desc = new Uint32Array(nb * 3);
  for (let i = 0; i < nb * 3; i++) {
    vc[i] = dv.getUint16(o + 6 * i, true);
    desc[i] = dv.getUint32(o + 6 * i + 2, true);
  }
  o += nb * 18;
  const aux = bytes.slice(o, o + nb * 89);
  o += nb * 89;
  const idx = u16s(dv, o, ni);
  o += ni * 2;
  const descs = u32s(dv, o, nd * 2);
  o += nd * 8;
  const pal = f32s(dv, o, npal * 5);
  o += npal * 20;
  // Each sub-mesh's vertices follow, in block order: vc palette indices (u16), then vc normal indices (u8, into
  // sphere.dat: buildMesh's `normals`).
  // Kept: only that last part, a copy (`bulk` counts from its start). The whole file is 37 MB, most of it the tables
  // copied out above; held whole it was a tenth of a small phone's memory.
  const start = o;
  const bulk = new Uint32Array(nb * 3);
  for (let i = 0; i < nb * 3; i++) bulk[i] = o - start, (o += vc[i] * 3);
  return { count: nb, vc, desc, bulk, aux, idx, descs, pal, bytes: bytes.slice(start, o) };
}

export function parsePmp(bytes: Uint8Array): Pmp {
  const dv = view(bytes);
  const w = dv.getUint32(0, true);
  const h = dv.getUint32(4, true);
  const n = w * h;
  const terrain = bytes.slice(8, 8 + n);
  const block = u32s(dv, 8 + n, n);
  return { w, h, terrain, block };
}

/**
 * A template's own walk plane, after its blocks (re/tools/terrain.py parse_pmp: a count, then that many u16 runs, value
 * in the low 2 bits, length in the rest, 0 meaning 0x4000): 8 × 8 sub-cells a block, row by row over the whole template
 * (8w wide), 0 closed, 1 walkable (a wall or the air: climbable), 3 a floor (docs/engine-re.md "Where a gnome can walk or
 * climb"). The engine keeps it as authored when it stamps a template; null when the file has none.
 */
export function pmpWalkPlane(bytes: Uint8Array, pmp: Pmp): Uint8Array | null {
  const dv = view(bytes);
  let o = 8 + 5 * pmp.w * pmp.h;
  if (o + 4 > bytes.length) return null;
  const runs = dv.getUint32(o, true);
  o += 4;
  if (o + 2 * runs > bytes.length) return null;
  const out = new Uint8Array(pmp.w * pmp.h * 64);
  let k = 0;
  for (let i = 0; i < runs && k < out.length; i++) {
    const v = dv.getUint16(o + 2 * i, true);
    const n = v >> 2 || 0x4000;
    out.fill(v & 3, k, k + n);
    k += n;
  }
  return k === out.length ? out : null;
}

export function parseL2m(bytes: Uint8Array): { w: number; h: number; cells: Uint16Array } | null {
  if (bytes.length < 12 || String.fromCharCode(...bytes.slice(0, 3)) !== "M2L") return null;
  const dv = view(bytes);
  const w = dv.getUint32(4, true);
  const h = dv.getUint32(8, true);
  return { w, h, cells: u16s(dv, 12, w * h) };
}

/** A window of the world: `w` × `h` tiles from (x0, y0), solid earth (block 0) where no template was stamped. */
export interface World {
  x0: number;
  y0: number;
  w: number;
  h: number;
  block: Uint32Array;
  terrain: Uint8Array;
  /** The second layer's cell ids (.l2m, `map_setlayer2`): bits 8..15 = moss per tile corner, bits 5..7 = the scape. */
  cells: Uint16Array;
}

/**
 * Stamps templates into a window of the world, as the engine's `map_template` does (later ones over earlier), and marks
 * the open air above the first ground in each column as sky. (re/tools/terrain.py `compose`.)
 */
export function compose(
  stamps: { pmp: Pmp; x: number; y: number; l2m?: { w: number; h: number; cells: Uint16Array } | null }[],
  x0: number,
  y0: number,
  w: number,
  h: number,
  stone?: (x: number, y: number) => boolean,
): World {
  const block = new Uint32Array(w * h);
  const terrain = new Uint8Array(w * h);
  const cells = new Uint16Array(w * h);
  // The stone bands first (sm_draw_stone: terrain 4, the undiggable class 0), the templates over them.
  if (stone) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (stone(x0 + x, y0 + y)) terrain[y * w + x] = 4;
  for (const st of stamps) stampInto({ x0, y0, w, h, block, terrain, cells }, st);
  // Sky: open air from the top of the world down to the first ground (only where the window starts at the top).
  if (y0 === 0)
    for (let x = 0; x < w; x++)
      for (let y = 0; y < h && block[y * w + x] === AIR; y++) block[y * w + x] = SKY;
  return { x0, y0, w, h, block, terrain, cells };
}

/**
 * One template stamped into a world (map_template, the engine): its blocks and terrain over what is there, but not
 * where its 2 × 2 terrain window is all 0 (the native transparency, :292-454: that tile keeps the world's); its moss
 * layer (map_setlayer2). Returns the rect it covered (clipped to the world).
 */
export function stampInto(world: World, { pmp, x, y, l2m }: { pmp: Pmp; x: number; y: number; l2m?: { w: number; h: number; cells: Uint16Array } | null }) {
  const { x0, y0, w, h, block, terrain, cells } = world;
  if (l2m)
    for (let ty = 0; ty < l2m.h; ty++)
      for (let tx = 0; tx < l2m.w; tx++) {
        const wx = x + tx - x0;
        const wy = y + ty - y0;
        if (wx >= 0 && wy >= 0 && wx < w && wy < h) cells[wy * w + wx] = l2m.cells[ty * l2m.w + tx];
      }
  const clear = (tx: number, ty: number) => {
    for (let dy = 0; dy <= 1; dy++)
      for (let dx = 0; dx <= 1; dx++) {
        const px = tx + dx;
        const py = ty + dy;
        if (px < pmp.w && py < pmp.h && (pmp.terrain[py * pmp.w + px] & 0x7f) !== 0) return false;
      }
    return true;
  };
  for (let ty = 0; ty < pmp.h; ty++)
    for (let tx = 0; tx < pmp.w; tx++) {
      const wx = x + tx - x0;
      const wy = y + ty - y0;
      if (wx < 0 || wy < 0 || wx >= w || wy >= h || clear(tx, ty)) continue;
      block[wy * w + wx] = pmp.block[ty * pmp.w + tx];
      terrain[wy * w + wx] = pmp.terrain[ty * pmp.w + tx];
    }
}

/** Which ground texture family a tile wears (Diggles-Unity GroundTextureBlender: template ground A, plain earth B). */
export const family = (terrain: number) => ((terrain & 0x7f) === 0 ? "B" : "A");

/**
 * The ground's texture layers, in this order (the view loads them into one array texture): Gnd_A01..15 (stone),
 * Gnd_B01..15 (earth), then the jungle's detail urw_0000..1111 and urw_1111_a..f. A detail texture is grey 128 with
 * moss drawn in; the original modulates the ground by it twice over (D3D MODULATE2X), so grey leaves it as it is.
 */
export const GROUND_LAYERS = [
  ...Array.from({ length: 15 }, (_, i) => `ground/gnd_a${String(i + 1).padStart(2, "0")}.png`),
  ...Array.from({ length: 15 }, (_, i) => `ground/gnd_b${String(i + 1).padStart(2, "0")}.png`),
  ...Array.from({ length: 16 }, (_, p) => `ground/detail/urw_${p.toString(2).padStart(4, "0")}.png`),
  ..."abcdef".split("").map((c) => `ground/detail/urw_1111_${c}.png`),
];
const DETAIL = 30;

/** Diggles-Unity's per-tile hash: 1..15, so neighbours wear different variants. */
export function variant(tx: number, ty: number, salt = 0): number {
  let h = Math.imul(tx, 73856093) ^ Math.imul(ty, 19349663) ^ salt;
  h ^= h >> 13;
  return ((h & 0x7fffffff) % 15) + 1;
}

/** A tile's moss corners from its cell id: nw, ne, sw, se as bits 3..0 (each corner a 2-bit value, moss when > 0). */
export const mossPattern = (cell: number) =>
  ((((cell >> 14) & 3) > 0 ? 8 : 0) | (((cell >> 12) & 3) > 0 ? 4 : 0) | (((cell >> 10) & 3) > 0 ? 2 : 0) | (((cell >> 8) & 3) > 0 ? 1 : 0));

/** The three layers a tile draws with: its stone variant, its earth variant, its moss detail. */
export function tileLayers(tx: number, ty: number, cell: number): [number, number, number] {
  const v = variant(tx, ty) - 1;
  const p = mossPattern(cell);
  // A full moss tile picks among urw_1111 and its six variants a..f, as the original does.
  const full = p === 15 ? (((Math.imul(tx, 73856093) ^ Math.imul(ty, 19349663) ^ 0x5bd1e995) & 0x7fffffff) % 7) : 0;
  return [v, 15 + v, full ? DETAIL + 15 + full : DETAIL + p];
}

export interface MeshPart {
  positions: Float32Array;
  uvs: Float32Array;
  /** Per vertex: how much plain earth (Gnd_B) shows against stone (Gnd_A), 0..1, blended between the tile corners. */
  earth: Float32Array;
  /** Per vertex: the tile's three texture layers (stone, earth, detail) into GROUND_LAYERS. */
  layers: Float32Array;
  /** Per vertex: its authored normal as an index into sphere.dat's 256 unit vectors (the block database's own byte:
   * The engine lights the ground with these, docs/engine-re.md "Fight follow-ups and the terrain light's normals"). */
  normals: Uint8Array;
}

/**
 * The world's triangles as one unindexed soup in scene units: x right, y up (= minus the tile row), z toward the
 * camera; one unit per tile.
 */
export function buildMesh(bdb: Bdb, world: World, rect = { x0: 0, y0: 0, x1: world.w, y1: world.h }): MeshPart {
  const P: number[] = [];
  const U: number[] = [];
  const E: number[] = [];
  const L: number[] = [];
  const N: number[] = [];
  const dv = view(bdb.bytes);
  // Earth weight at a tile corner: the share of plain-earth tiles among the four that meet there, so neighbours agree.
  const earthAt = (cx: number, cy: number) => {
    let e = 0;
    let n = 0;
    for (let y = cy - 1; y <= cy; y++)
      for (let x = cx - 1; x <= cx; x++) {
        if (x < 0 || y < 0 || x >= world.w || y >= world.h) continue;
        n++;
        if (family(world.terrain[y * world.w + x]) === "B") e++;
      }
    return n ? e / n : 1;
  };
  for (let ty = rect.y0; ty < rect.y1; ty++)
    for (let tx = rect.x0; tx < rect.x1; tx++) {
      const bi = world.block[ty * world.w + tx];
      if (bi >= bdb.count) continue;
      const wx = tx + world.x0;
      const wy = ty + world.y0;
      const [la, lb, ld] = tileLayers(wx, wy, world.cells[ty * world.w + tx]);
      const nw = earthAt(tx, ty);
      const ne = earthAt(tx + 1, ty);
      const sw = earthAt(tx, ty + 1);
      const se = earthAt(tx + 1, ty + 1);
      for (let sub = 0; sub < 3; sub++) {
        const k = bi * 3 + sub;
        const vc = bdb.vc[k];
        const di = bdb.desc[k];
        if (!vc || di * 2 >= bdb.descs.length) continue;
        const off = bdb.descs[di * 2];
        const cnt = bdb.descs[di * 2 + 1];
        if (!cnt || cnt % 3 || off + cnt > bdb.idx.length) continue;
        for (let t = 0; t < cnt; t += 3) {
          const a = bdb.idx[off + t];
          const b = bdb.idx[off + t + 1];
          const c = bdb.idx[off + t + 2];
          if (a >= vc || b >= vc || c >= vc) continue;
          for (const v of [a, b, c]) {
            const p = dv.getUint16(bdb.bulk[k] + 2 * v, true) * 5;
            const fx = Math.min(1, Math.max(0, bdb.pal[p]));
            const fy = Math.min(1, Math.max(0, bdb.pal[p + 1]));
            P.push(bdb.pal[p] + wx, -(bdb.pal[p + 1] + wy), bdb.pal[p + 2]);
            U.push(bdb.pal[p + 3], bdb.pal[p + 4]);
            E.push((nw * (1 - fx) + ne * fx) * (1 - fy) + (sw * (1 - fx) + se * fx) * fy);
            L.push(la, lb, ld);
            N.push(bdb.bytes[bdb.bulk[k] + 2 * vc + v]);
          }
        }
      }
    }
  return { positions: new Float32Array(P), uvs: new Float32Array(U), earth: new Float32Array(E), layers: new Float32Array(L), normals: new Uint8Array(N) };
}

/**
 * Floor spots: from each block's 8 × 8 depth map (0..15, 15 = solid face, low = open cave) a sub-cell that is open
 * with a solid one below is floor, with about a tile of headroom. One spot per tile column per floor, in scene units
 * (x, y of the floor surface). (re/tools/terrain.py `floor_spawns`.)
 */
export function floorSpots(bdb: Bdb, world: World): [number, number][] {
  const W = world.w * 8;
  const H = world.h * 8;
  const open = new Uint8Array(W * H);
  const valid = new Uint8Array(W * H);
  for (let ty = 0; ty < world.h; ty++)
    for (let tx = 0; tx < world.w; tx++) {
      const bi = world.block[ty * world.w + tx];
      if (bi >= bdb.count) continue;
      for (let r = 0; r < 8; r++)
        for (let c = 0; c < 8; c++) {
          const i = (ty * 8 + r) * W + tx * 8 + c;
          valid[i] = 1;
          open[i] = bdb.aux[bi * 89 + r * 8 + c] < 8 ? 1 : 0;
        }
    }
  const out: [number, number][] = [];
  for (let r = 8; r < H - 1; r++)
    for (let tx = 0; tx < world.w; tx++) {
      const c = tx * 8 + 4;
      const i = r * W + c;
      if (open[i] && valid[i] && !open[i + W] && valid[i + W] && open[i - 8 * W]) out.push([tx + world.x0 + 0.5, -((r + 1) / 8 + world.y0)]);
    }
  return out;
}

/** The objects a template places (`new Class "" "[expr X + $xoffset] [expr Y + $yoffset] Z" ...`), at its offset. */
export function templateObjects(tcl: string, ox: number, oy: number): { cls: string; x: number; y: number; z: number; rot: number; tilt?: [number, number] }[] {
  const out: { cls: string; x: number; y: number; z: number; rot: number; tilt?: [number, number] }[] = [];
  // Both spellings occur: `[expr 3.4 + $xoffset]` and `[expr {3.4 + $xoffset}]`; the rotation is "rx ry rz" (radians):
  // `rot` the turn about the upright axis (ry), `tilt` the other two (rx, rz) where either isn't 0 (the dungeon's
  // slanted walls, a pillar laid down as a beam: urw_unq_raetsel_001 Dummy_Wand_verlies_a "5.49744 0 0").
  const n = "\\[expr\\s+\\{?\\s*([-\\d.]+)\\s*\\+\\s*\\$[xy]offset\\s*\\}?\\]";
  const re = new RegExp(`new\\s+(\\w+)\\s+"[^"]*"\\s+"${n}\\s+${n}\\s+([-\\d.]+)"(?:\\s+"([-\\d.]+)\\s+([-\\d.]+)\\s+([-\\d.]+))?`, "g");
  for (const m of tcl.matchAll(re)) {
    const rx = Number(m[5] ?? 0);
    const rz = Number(m[7] ?? 0);
    out.push({ cls: m[1], x: Number(m[2]) + ox, y: Number(m[3]) + oy, z: Number(m[4]), rot: Number(m[6] ?? 0), ...(rx || rz ? { tilt: [rx, rz] as [number, number] } : {}) });
  }
  return out;
}

/** The pmp a template stamps (`map_template data/templates/X.pmp`). */
export const templatePmp = (tcl: string) => /map_template\s+(\S+\.pmp)/i.exec(tcl)?.[1].toLowerCase() ?? null;

/** The second layer a template lays (`map_setlayer2 $xoffset $yoffset data/templates/X.l2m`): the moss. */
export const templateLayer2 = (tcl: string) => /map_setlayer2\s+\S+\s+\S+\s+(\S+\.l2m)/i.exec(tcl)?.[1].toLowerCase() ?? null;

/** Open-corner bit per corner of a block's 8 × 8 height map: NW 8, NE 4, SW 2, SE 1 (Diggles-Unity DIGGING_MECHANIC.md §4). */
const CORNERS = [
  [0, 8],
  [7, 4],
  [56, 2],
  [63, 1],
] as const;

/**
 * The blocks a dug-out neighbourhood is drawn with: for each pattern of open corners (bit set = open, NW 8 NE 4 SW 2
 * SE 1), among the blocks whose four corners are exactly that, fully open (0) or fully solid (15), the one whose
 * open sub-cells are closest to the quarters of its open corners: a dug cell is the 4 × 4 sub-cells around its
 * corner, so a 2-cell tunnel comes out exactly as wide as the templates' (the engine carves sub-cells,
 * Diggles-Unity dig-edge.md). -1 where none is (only the two diagonals).
 */
export function cornerBlocks(bdb: Bdb): Int32Array {
  const out = new Int32Array(16).fill(-1);
  const best = new Array(16).fill(Infinity);
  for (let b = 0; b < bdb.count; b++) {
    const a = b * 89;
    let mask = 0;
    let pure = true;
    for (const [o, bit] of CORNERS) {
      const h = bdb.aux[a + o];
      if (h === 0) mask |= bit;
      else if (h !== 15) pure = false;
    }
    if (!pure) continue;
    let miss = 0;
    for (let r = 0; r < 8; r++)
      for (let c = 0; c < 8; c++) {
        const bit = r < 4 ? (c < 4 ? 8 : 4) : c < 4 ? 2 : 1;
        if (bdb.aux[a + r * 8 + c] < 13 !== ((mask & bit) !== 0)) miss++;
      }
    if (miss < best[mask]) (best[mask] = miss), (out[mask] = b);
  }
  return out;
}
