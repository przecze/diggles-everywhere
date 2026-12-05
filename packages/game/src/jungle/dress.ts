// Dug tunnels get dressed behind the diggers: beams, wall boards and moss, as the original's map beautifier does it
// (CMapBeautifier's during-dig pass, the engine ScanAtPos and the engine; after Diggles-Unity
// DIGGING_MECHANIC.md §9 B and Runtime/World/MapDecoBeautifier.cs). The law: before each carve of a planned tunnel
// tile, outside any dressing rect, the planned tunnel tiles round it are held against the shapes of the level
// generator's small tunnel pieces (at most 16 blocks: the jungle's 4 × 4 urw_gng_*); a piece whose shape is exactly
// what is planned there is picked by chance among all that fit (not one of the last three while another fits), its
// rect snapped to the 4-tile grid, and its things appear once nothing is left to dig round them, if the tunnel is
// still a tunnel there. A tunnel off the 4-tile grid gets a rect beside itself and so nothing, as in the original.
//
// Ours: a rect's things come together (the original queues each thing by its own box), and whether they "fit" is
// asked of the rect's tiles (the piece's shape as dug: tunnel where it has tunnel, rock where it has rock), not of
// eight corners of each model's box.
import { type Seat } from "@app/kit";
import { nextRandom } from "@app/kit";
import { type CatPiece, pieceScenery } from "../world/growth.ts";
import { TILE } from "../world/level.ts";
import { CLAN0, type State, addScenery, side } from "./state.ts";
import { zoneName } from "./music.ts";

export const DRESS = {
  /** The last pieces picked that are passed over while another fits (the engine: the last three). */
  ring: 3,
  /** Tiles round a rect that must hold no plan before its things appear (the engine: the box ± 2). */
  clear: 2,
  /** Tiles round a rect that must hold no plan before the rect is forgotten (the engine). */
  forget: 4,
  /** Tiles from the map's edge no rect reaches into. */
  inset: 4,
};

/**
 * The things of a piece that come: its scenery only. The engine leaves out every class with an obj_init script
 * (class+0xca0, docs/engine-re.md "The tunnel beautifier's deco set"): barrels, loot, stones and animals have one, the
 * Dummy_ classes none. So digging never brings the pieces' barrels or Wukers, only beams, boards and moss.
 */
export const DRESS_SCENERY = /^Dummy_/;

/** A world's pieces by their names' prefix (the level generator's template sets: `lg_tp_addtemplatesets " $Zone.Std "`). */
const ZONE_PREFIX: Record<string, string> = { Urwald: "urw_", Metall: "swf_", Kristall: "kris_", Lava: "lava_" };
/** A piece a dug tunnel of that world can be dressed as: small (at most 16 tiles), a tunnel's (not a cave's, _hol_),
 * with things to bring. */
export const dressPiece = (p: CatPiece, prefix: string) => !!p.sh && !!p.nd && p.n.startsWith(prefix) && !p.n.includes("_hol_") && p.w * p.h <= 16;

/**
 * The pieces a dug tunnel can be dressed as, by shape (a shape's pieces share one search): the world's where it is dug,
 * the generator's template set there (story.tcl puts the next world's set in place at each gate, a skirmish's map has its
 * world's: multiplayer.tcl). Until 2026-12-03 the jungle's everywhere: the metal, crystal and lava worlds' tunnels got
 * the jungle's beams.
 */
const byShape = new WeakMap<object, Map<string, Map<string, CatPiece[]>>>();
function shapes(s: State, row: number): Map<string, CatPiece[]> {
  const cat = s.catalog!;
  const prefix = ZONE_PREFIX[zoneName(s, row)] ?? ZONE_PREFIX.Urwald;
  let zones = byShape.get(cat);
  if (!zones) byShape.set(cat, (zones = new Map()));
  let m = zones.get(prefix);
  if (!m) {
    m = new Map();
    for (const p of cat.pieces) if (dressPiece(p, prefix)) m.set(p.sh!, [...(m.get(p.sh!) ?? []), p]);
    zones.set(prefix, m);
  }
  return m;
}

/** Whether a tile (world tiles) is planned as a tunnel by this side: marked, not as a cave's. */
function planned(s: State, owner: number, x: number, y: number): boolean {
  const lx = x - s.level.x0;
  const ly = y - s.level.y0;
  if (lx < 0 || ly < 0 || lx >= s.w || ly >= s.h) return false;
  const p = side(s, owner);
  const i = ly * s.w + lx;
  return p.marks.includes(i) && !p.caves?.includes(i);
}

/** Whether this side plans anything within `r` tiles of a rect. */
function busy(s: State, owner: number, x: number, y: number, w: number, h: number, r: number): boolean {
  for (const m of side(s, owner)?.marks ?? []) {
    const mx = (m % s.w) + s.level.x0;
    const my = Math.floor(m / s.w) + s.level.y0;
    if (mx >= x - r && mx <= x + w + r && my >= y - r && my <= y + h + r) return true;
  }
  return false;
}

/** A tile about to be dug by `owner`'s gnome, its marks still on (the scan runs before the carve). */
export function dressDug(s: State, owner: Seat, tile: number) {
  // The players' digging only (the original runs it for the local view's player).
  if (!s.catalog || owner >= CLAN0) return;
  const d = (s.dress ??= { rects: [], last: [], rng: (s.rng ^ 0x5bd1e995) | 0 });
  const x = (tile % s.w) + s.level.x0;
  const y = Math.floor(tile / s.w) + s.level.y0;
  // One rect, any, is forgotten when nothing is planned round it any more: the ground is free to be dressed anew.
  if (d.rects.length) {
    const k = s.tick % d.rects.length;
    const r = d.rects[k];
    if (r.done && !busy(s, r.seat, r.x, r.y, r.w, r.h, DRESS.forget)) d.rects.splice(k, 1);
  }
  if (d.rects.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)) return;
  if (!planned(s, owner, x, y)) return;
  const fits: CatPiece[] = [];
  const where = new Map<CatPiece, [number, number]>();
  const x1 = s.level.x0 + s.w - DRESS.inset;
  const y1 = s.level.y0 + s.h - DRESS.inset;
  for (const [sh, pieces] of shapes(s, y - s.level.y0)) {
    const { w, h } = pieces[0];
    let hit: [number, number] | null = null;
    // The placements that cover the tile, left to right, each top to bottom: the first that fits is the shape's.
    for (let ox = x - w + 1; ox <= x && !hit; ox++)
      for (let oy = y - h + 1; oy <= y && !hit; oy++) {
        if (ox < s.level.x0 + DRESS.inset || oy < s.level.y0 + DRESS.inset || ox + w > x1 || oy + h > y1) continue;
        let same = true;
        for (let c = 0; c < w * h && same; c++) same = planned(s, owner, ox + (c % w), oy + Math.floor(c / w)) === (sh[c] === "1");
        if (same) hit = [ox, oy];
      }
    if (hit) for (const p of pieces) fits.push(p), where.set(p, hit);
  }
  if (!fits.length) return;
  // Not one of the last picked while another fits (newest first).
  for (let k = d.last.length - 1; k >= 0 && fits.length > 1; k--) {
    const at = fits.findIndex((p) => p.n === d.last[k]);
    if (at >= 0) fits.splice(at, 1);
  }
  const [v, next] = nextRandom(d.rng);
  d.rng = next;
  const p = fits[Math.floor(v * fits.length)];
  const [ox, oy] = where.get(p)!;
  d.rects.push({ n: p.n, x: (ox + 2) & ~3, y: (oy + 2) & ~3, w: p.w, h: p.h, seat: owner });
  d.last.push(p.n);
  if (d.last.length > DRESS.ring) d.last.shift();
}

/** Every tick one waiting rect is looked at: with nothing left to dig round it, its things appear or never will. */
export function dressTick(s: State) {
  const d = s.dress;
  if (!d || !s.catalog) return;
  const waiting = d.rects.filter((r) => !r.done);
  if (!waiting.length) return;
  const r = waiting[s.tick % waiting.length];
  if (busy(s, r.seat, r.x, r.y, r.w, r.h, DRESS.clear)) return;
  r.done = 1;
  const p = s.catalog.pieces.find((c) => c.n === r.n);
  if (!p?.sh) return;
  // The ground is the piece's shape now: a tunnel where it has one (dug, not dug on into a cave), rock where it has
  // rock. Else its things would hang in rock or in open air: a rect snapped beside its tunnel, a dead end's boards
  // across a tunnel that goes on.
  for (let c = 0; c < p.w * p.h; c++) {
    const lx = r.x + (c % p.w) - s.level.x0;
    const ly = r.y + Math.floor(c / p.w) - s.level.y0;
    const i = ly * s.w + lx;
    if (lx < 0 || ly < 0 || lx >= s.w || ly >= s.h) return;
    const tunnel = s.tiles[i] === TILE.OPEN && !s.deep.includes(i) && s.depth?.[i] === undefined;
    if (tunnel !== (p.sh[c] === "1")) return;
  }
  (s.level.dressed ??= []).push({ name: r.n, x: r.x, y: r.y });
  // Its things block a building's box as any scenery does (a beam with a collision box stands in the way).
  addScenery(s, pieceScenery(p, r.x, r.y).filter((o) => DRESS_SCENERY.test(o.cls)).map((o) => ({ ...o, x: o.x - s.level.x0 + 0.5, y: o.y - s.level.y0 + 0.5 })));
}
