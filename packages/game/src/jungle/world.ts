// Getting around the tile grid: where a gnome can be, the shortest way somewhere, and what a step costs.
//
// A gnome stands in an open tile with something to hold it: a floor inside the tile (the template's ground), solid
// ground below, a wall beside it to climb (or a corner of one, where a shaft crosses a tunnel), or a ladder. Moves go to the four neighbours; between two tiles that both
// have ground under them it walks, otherwise it climbs. A gnome whose tile stops holding it falls.
import { bridgeBars } from "./metal.ts";
import { crystalBars } from "./crystal.ts";
import { lavaBars } from "./lavastory.ts";
import { BASELIGHT, isDoor, ELEVATOR, LADDER, LADDERS, isLadder, MOVE, SKY_BEGIN, TROLL_DOORS } from "./data.ts";
import { type Building, CLAN0, type Elevator, type State, isOpen } from "./state.ts";

/** Solid, or off the map (the map's edge is a wall). */
export function solid(s: State, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= s.w || y >= s.h) return true;
  return !isOpen(s, y * s.w + x);
}

/** Ground to walk on in this tile: its own floor or solid ground right below. */
export function grounded(s: State, i: number): boolean {
  const x = i % s.w;
  const y = (i - x) / s.w;
  return s.floor[i] < 8 || solid(s, x, y + 1);
}

/**
 * The tile over or under a tile in its dig cell (a tunnel mark is a cell of two by two tiles on the map's lattice, the
 * view's cellOf): a tunnel goes forward both tiles of a column at a time, the same digger taking the second (the owner
 * 2026-11-14: "one diggle digs up a top tile and then continues forward, and then the bottom tile is left behind
 * undug. And other diggle comes to dig it", "never leaving one of them behind").
 */
export function digPartner(s: State, t: number): number {
  const y = Math.floor(t / s.w);
  const o = s.level?.y0 ?? 0;
  const top = (((y + o - 1) & ~1) + 1) - o;
  return y === top ? t + s.w : t - s.w;
}

/**
 * The four tiles of a tile's dig cell (two by two on the map's lattice, the view's cellOf): one digger's while it digs
 * there, so two gnomes going down a shaft side by side don't split it into a left half dug ahead and a right half
 * left behind (2026-11-15: "2 dwarf digging down together still weird, one moves ahead with left half other stays
 * behind with right hand tiles not dug yet"), as a tunnel's column already was (digPartner).
 */
export function digCell(s: State, t: number): number[] {
  const x = t % s.w;
  const ox = s.level?.x0 ?? 0;
  const left = (((x + ox - 1) & ~1) + 1) - ox;
  const p = digPartner(s, t);
  const out: number[] = [];
  for (const c of [t, p]) {
    const row = c - (c % s.w);
    for (const cx of [left, left + 1]) if (cx >= 0 && cx < s.w && row >= 0 && row < s.w * s.h) out.push(row + cx);
  }
  return out;
}

/** A wall beside, or a corner of one, to hold on to. */
const held = (s: State, x: number, y: number) =>
  solid(s, x - 1, y) || solid(s, x + 1, y) || solid(s, x - 1, y + 1) || solid(s, x + 1, y + 1) || solid(s, x - 1, y - 1) || solid(s, x + 1, y - 1);

/** The elevator whose track this tile is on (the shaft under its drive), if any. */
export function liftAt(s: State, i: number): Elevator | undefined {
  const lifts = s.elevators;
  if (!lifts?.length) return undefined;
  const x = i % s.w;
  const y = Math.floor(i / s.w);
  return lifts.find((e) => e.at % s.w === x && y > Math.floor(e.at / s.w) && y <= e.bottom);
}

/**
 * Under water as the walker sees it (docs/engine-re.md "Swimming, breath and drowning": CAct_WalkAnim tests the point
 * 0.8 above the feet): there is no swimming of its own, a gnome goes its usual way over floors and up walls, with the
 * swim gait's clips and paces (sideways the walk's, up and down faster than a dry climb, never running).
 */
export const submerged = (s: State, i: number) => !!s.water && (s.water.cells[i] ?? 0) > 0.8 && isOpen(s, i);

/** Open room of two tiles by two with this tile in it. */
export function roomy(s: State, i: number): boolean {
  const x = i % s.w;
  const y = (i - x) / s.w;
  const o = (dx: number, dy: number) => !solid(s, x + dx, y + dy);
  return (o(1, 0) && o(0, 1) && o(1, 1)) || (o(-1, 0) && o(0, 1) && o(-1, 1)) || (o(1, 0) && o(0, -1) && o(1, -1)) || (o(-1, 0) && o(0, -1) && o(-1, -1));
}

/**
 * A crack of a grown cave: open for water, too narrow for a gnome (docs/engine-re.md "Where a gnome can walk or
 * climb: the sub-cell clearance rule": a sub-cell is walkable only with rock-free room 15 sub-cells wide and high, about
 * two tiles by two; the riddle cave's slots are 7 to 9 wide). Marked when the piece is stamped (grow.ts); dug wider
 * it is a way like any other. What the colony digs itself is not held to this rule yet.
 */
export const tight = (s: State, i: number) => !!s.tight?.[i] && !roomy(s, i);

/**
 * The original's clearance for a walkable sub-cell (docs/engine-re.md "Where a gnome can walk or climb": rock-free
 * points up to 15 sub-cells over it and 7 to either side, the engine), on our tiles: the lowest sub-cell of the tile
 * passes when the tile over it is open and so are the two beside them on one side (a block of two by two with this
 * tile at its foot). Hanging under a cave's roof or against a lump of rock with rock over its head, it does not.
 */
export function headroom(s: State, x: number, y: number): boolean {
  const o = (dx: number, dy: number) => !solid(s, x + dx, y + dy);
  return o(0, -1) && ((o(-1, 0) && o(-1, -1)) || (o(1, 0) && o(1, -1)));
}

/** A gnome can be here. */
export function stand(s: State, i: number): boolean {
  if (i < 0 || i >= s.tiles.length || !isOpen(s, i)) return false;
  if (s.tight && tight(s, i)) return false;
  if (grounded(s, i)) return true;
  if (s.elevators?.length && liftAt(s, i)) return true;
  const x = i % s.w;
  const y = (i - x) / s.w;
  // A wall beside it, or a corner to hold on to where a shaft crosses a tunnel (Zimennik's test: the gnomes must
  // get through the crossing, not hang there). In a natural cave only with the original's headroom (the owner's note
  // 2026-11-17 06:14: hanging at a rock lump's side under the cave's roof, "shouldn't be allowed").
  if (s.ladders.includes(i)) return true;
  // (Where the colony's own shaft comes out through a cave's roof, it climbs on down out of it; under rock marked to be
  // dug it hangs there to dig it, as a shaft is begun up from a cave.)
  // Nothing at its side in a natural cave: only a piece of its back wall that is flat at a tunnel's depth holds it
  // (the catalog's `fl`; The owner 2026-11-21: "the treasure room template has exactly two diggable tiles on top ... and then
  // a visibly flat wall going all the way down", "in general ... you are not allowed to hold on to the back of the
  // cave"), with the original's clearance over its head.
  if (s.flat?.[i] && headroom(s, x, y)) return true;
  if (held(s, x, y)) return !s.wild?.[i] || headroom(s, x, y) || (y > 0 && (isOpen(s, i - s.w) ? !s.wild[i - s.w] : [...s.players, ...s.clans].some((p) => p?.marks.includes(i - s.w))));
  // Between a hold above and a floor below: a shaft opening into the top of a tall tunnel; a gnome hanging at the
  // shaft's foot reaches down to the floor (and up from it). Not in the open middle of a tunnel: it walks the floor.
  const below = i + s.w;
  return y > 0 && below < s.tiles.length && isOpen(s, below) && grounded(s, below) && isOpen(s, i - s.w) && held(s, x, y - 1);
}

/**
 * A closed door across the way (doors.tcl: a closed door with influence_pf 1 blocks the pathfinder, set_pf_influence;
 * the trolls' doors, TROLL_DOORS: create_doorlogic, open only for trolls; prison bars never: influence_pf 0): its column over
 * its height (the stopper's {0 -2} {0 1}: its tile and the two above). A smashed door is a gap.
 */
export function shut(s: State, i: number, troll = false, mover?: number | "creature"): boolean {
  const x = i % s.w;
  // A door the players built (Holztuer: its tile and the one above): locked for all; automatic for monsters and for
  // gnomes at war with its owner (set_doorproperties closed / openforfriends); packed or being packed it stands open.
  for (const b of s.buildings) {
    if (!isDoor(b.kind) || !b.built || b.pack || b.x !== x) continue;
    const dy = Math.floor(i / s.w) - b.y;
    if (dy < -1 || dy > 0) continue;
    const mode = b.door ?? "auto";
    if (mode === "closed") return true;
    if (mode === "auto" && mover !== undefined && (mover === "creature" || foes(s, mover, b.owner))) return true;
  }
  // The jungle's giant gate, shut (Metallwelt.tcl Riesentor set_closed: set_pf_influence -2 -60 +2 +16): nobody passes.
  const gate = s.story.gate;
  if (gate && !gate.open && Math.abs(x - (gate.at % s.w)) <= 1) {
    const dy = Math.floor(i / s.w) - Math.floor(gate.at / s.w);
    if (dy >= -30 && dy <= 8) return true;
  }
  if (s.story.bridge && bridgeBars(s, i)) return true;
  if (s.story.crystal?.gate && crystalBars(s, i)) return true;
  if (s.story.lava?.motherAt !== undefined && lavaBars(s, i)) return true;
  const doors = s.doors;
  if (!doors?.length) return false;
  for (const d of doors) {
    if (d.open || d.broken || d.at % s.w !== x || d.cls.startsWith("Gefaengnis") || (troll && TROLL_DOORS.has(d.cls))) continue;
    const dy = Math.floor(i / s.w) - Math.floor(d.at / s.w);
    if (dy >= -2 && dy <= 0) return true;
  }
  return false;
}

/** At war (clan.ts atWar, here without its import). */
const foes = (s: State, a: number, b: number) => {
  const of = (seat: number) => (seat >= CLAN0 ? s.clans[seat - CLAN0] : s.players[seat]);
  return a !== b && !!(of(a)?.war?.includes(b) || of(b)?.war?.includes(a));
};

/** Where a gnome can go: where it can be, and no closed door across it. */
export const passableFor = (seat: number) => (s: State, i: number) => stand(s, i) && !shut(s, i, false, seat);
export const passable = (s: State, i: number) => stand(s, i) && !shut(s, i);

export function neighbours(s: State, i: number): number[] {
  const x = i % s.w;
  const out: number[] = [];
  if (x > 0) out.push(i - 1);
  if (x < s.w - 1) out.push(i + 1);
  if (i >= s.w) out.push(i - s.w);
  if (i + s.w < s.tiles.length) out.push(i + s.w);
  return out;
}

/**
 * A stair: two floors on neighbouring columns a row apart whose grounds lie less than a tile apart (a template's steps,
 * the lower one's floor raised inside its tile), with room over the lower one: walked up or down as one step, not
 * climbed up the step's face and along under the roof (2026-11-19 21:58: "Diggle climbs over stairs instead of
 * walking them"; the original walks its sub-cell floor wherever the slope lets it, docs/engine-re.md "Where a gnome can
 * walk or climb").
 */
export function stair(s: State, a: number, b: number): boolean {
  const d = b - a;
  if (d !== s.w + 1 && d !== s.w - 1 && d !== -s.w + 1 && d !== -s.w - 1) return false;
  if (Math.abs((a % s.w) - (b % s.w)) !== 1) return false;
  if (!isOpen(s, a) || !isOpen(s, b) || !grounded(s, a) || !grounded(s, b)) return false;
  const lower = b > a ? b : a;
  if (!isOpen(s, lower - s.w) || onLadder(s, a) || onLadder(s, b)) return false;
  return Math.abs(surface(s, a) - surface(s, b)) < 1;
}

/** A step walked, not climbed: along a floor, or up or down a stair. */
export const walkStep = (s: State, a: number, b: number) => (Math.abs(a - b) === 1 && grounded(s, a) && grounded(s, b)) || stair(s, a, b);

/** Where a gnome can step from a tile: its four neighbours, and up or down a stair. */
export function moves(s: State, i: number): number[] {
  const out = neighbours(s, i);
  const x = i % s.w;
  for (const d of [-s.w - 1, -s.w + 1, s.w - 1, s.w + 1]) {
    const n = i + d;
    if (n < 0 || n >= s.tiles.length || Math.abs((n % s.w) - x) !== 1) continue;
    if (stair(s, i, n)) out.push(n);
  }
  return out;
}

/**
 * Where in depth a gnome walks or stands (world units; the floor spans 7..14.5 front to back of the tunnel's rock).
 * The original resolves each walk's depth from the floor's own depth nibble, z = nibble · 0.5 + 7, so gnomes on one
 * floor spread over its whole depth and pass each other by it (Diggles-Unity ORIGINAL_PATHFINDING_RE.md §1/§4,
 * re_parts/walkfloor.md §4; engine-re.md "Gnomes passing each other"). Our floors carry no nibbles, so the nibble is
 * drawn from who walks and to where: the same walk always gets the same depth, two gnomes going to one spot mostly
 * different ones, and no random number is spent.
 */
export function walkDepth(id: number, to: number): number {
  const mix = (a: number) => {
    let h = Math.imul(a, 0x9e3779b1);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
    return h >>> 0;
  };
  // Each gnome keeps to its own lane (one nibble of 2..13) and a walk moves it at most two nibbles off it, so a walk
  // doesn't swing it across the whole floor.
  const lane = 2 + (mix(id + 1) % 12);
  const off = (mix((id + 1) * 7919 + to) % 5) - 2;
  return 7 + Math.max(0, Math.min(15, lane + off)) * 0.5;
}

/** A gnome's depth now: where its walk goes, else where it stands. */
export const gnomeDepth = (g: { id: number; at: number; path: number[]; lane?: { at: number; z: number } }) => {
  const to = g.path.length ? g.path[g.path.length - 1] : g.at;
  // Where the player sent it (the original walks to the picked point, depth and all), else its own lane.
  return g.lane && g.lane.at === to ? 7 + g.lane.z * 0.5 : walkDepth(g.id, to);
};

/**
 * The row where the sky begins (Campaign.tcl `set_light_begin 33`, in the original map's rows; Diggles-Unity
 * TUNNEL_TORCH_LIGHTING_RE §6): above it the ground is lit by the sky, below it the base light is a fifth.
 */
// (Where the story set it otherwise, the end's set_light_begin: finale.ts.)
export const skyRow = (s: State) => (s.level.light ?? SKY_BEGIN) - s.level.y0;

/**
 * A tile's base light, 0..1 (BASELIGHT, the engine: 20 of 20 under the sky, about 4 in a tunnel or the rock around
 * it). Under the sky line a tile is sky-lit when an open tile lies within 6 rows above it (or it is open itself).
 */
export function baseLight(s: State, i: number): number {
  const y = Math.floor(i / s.w);
  if (y >= skyRow(s)) return BASELIGHT.under;
  for (let k = 0; k <= 6 && i - k * s.w >= 0; k++) if (isOpen(s, i - k * s.w)) return 1;
  return BASELIGHT.under;
}

/** Ticks a step from `a` to its neighbour `b` takes, walking or running (the run animset's clips). */
export function stepTicks(s: State, a: number, b: number, run = false): number {
  // Under water (ANIMSET_SWIM, no run): schwimmen_loop goes the walk's pace, schwimmen_hoch / _runter 7.6 a second
  // where the dry climb goes 4.4.
  if (submerged(s, a) && submerged(s, b)) return Math.abs(a - b) === 1 && grounded(s, a) && grounded(s, b) ? MOVE.walk : MOVE.swim;
  if (Math.abs(a - b) === 1 && grounded(s, a) && grounded(s, b)) return run ? MOVE.run : MOVE.walk;
  // Up or down a stair: walked.
  if (Math.abs(a - b) !== 1 && Math.abs(a - b) !== s.w && stair(s, a, b)) return run ? MOVE.run : MOVE.walk;
  // Up or down an elevator's shaft: in its cabin (ELEVATOR).
  if (Math.abs(a - b) === s.w && s.elevators?.length && liftAt(s, a) && liftAt(s, a) === liftAt(s, b)) return liftAt(s, a)!.fast ? ELEVATOR.steam.nominal : liftAt(s, a)!.beam ? 1 : ELEVATOR.tile;
  // Up or down a standing ladder: its rungs (CAct_Ladder; the rider's speeds, LADDER).
  if (Math.abs(a - b) === s.w && onLadder(s, a) && onLadder(s, b)) return b < a ? LADDER.up : LADDER.down;
  return run ? MOVE.climbRun : MOVE.climb;
}

/** How far up the shaft above a ladder's foot (x, y) the ladder reaches (the engine's up-scan, in whole tiles). */
export function ladderSpan(s: State, x: number, y: number, range = LADDERS[s.buildings.find((b) => b.x === x && b.y === y && isLadder(b.kind))?.kind ?? "Leiter"]): number {
  // The ladder leans on the rock behind it and goes up while its column is open, as far as it reaches (the scan follows
  // the wall's face, not the shaft's sides): a tunnel crossing the shaft doesn't end it (2026-11-13: a ladder at
  // the foot of a shaft a tunnel crossed two rows up stood two rows high, squashed). It ends one row over the last
  // row that has rock beside it: the top rung, where the gnome steps off into the tunnel, cave or meadow above (a
  // shaft usually opens into a tunnel at its foot too).
  let n = 0;
  let walled = 0;
  while (n < range && y - n - 1 >= 0 && isOpen(s, (y - n - 1) * s.w + x)) {
    n++;
    const i = (y - n) * s.w + x;
    const open = (x === 0 || isOpen(s, i - 1)) && (x === s.w - 1 || isOpen(s, i + 1));
    if (!open) walled = n;
  }
  if (!walled) return Math.min(n, 1);
  return Math.min(n, walled + 1);
}

/**
 * The middle of the shaft a ladder at (x, y) stands in, as an x in tiles: a ladder has one place across its shaft
 * (the original seats it on the shaft's own middle, the engine mode 4's x_c; The owner 11-11 "within a shaft ladder has one
 * correct position", "not centered in the shaft"). Measured on the first row up that has rock on both sides (the foot
 * usually opens into a tunnel); the tile's own middle where there is none.
 */
export function ladderMiddle(s: State, x: number, y: number): number {
  for (let n = 0; n <= LADDER.range && y - n >= 0 && isOpen(s, (y - n) * s.w + x); n++) {
    const row = (y - n) * s.w;
    let a = x;
    let b = x;
    while (a > 0 && x - a < 4 && isOpen(s, row + a - 1)) a--;
    while (b < s.w - 1 && b - x < 4 && isOpen(s, row + b + 1)) b++;
    const walled = (a === 0 || !isOpen(s, row + a - 1)) && (b === s.w - 1 || !isOpen(s, row + b + 1));
    if (walled && b - a < 4) return (a + b + 1) / 2;
  }
  return x + 0.5;
}

/** The one column a ladder stands in at a shaft's bottom row: the one left of (or on) the shaft's middle. */
export function ladderColumn(s: State, x: number, y: number): number {
  return Math.floor(ladderMiddle(s, x, y) - 0.5);
}

/** The standing ladder whose rungs a tile is on, if any. */
export function ladderAt(s: State, i: number): Building | undefined {
  const x = i % s.w;
  const y = Math.floor(i / s.w);
  return s.buildings.find((b) => isLadder(b.kind) && b.built && b.x === x && y <= b.y && b.y - y <= ladderSpan(s, b.x, b.y));
}

/** Whether a tile is on a standing ladder's rungs: its foot or the shaft above it, as far as it reaches. */
export function onLadder(s: State, i: number): boolean {
  const x = i % s.w;
  const y = Math.floor(i / s.w);
  for (const b of s.buildings) if (isLadder(b.kind) && b.built && b.x === x && y <= b.y && b.y - y <= ladderSpan(s, b.x, b.y)) return true;
  return false;
}

/**
 * The quickest way from `from` to the first tile `goal` accepts (by the ticks each step takes, `stepTicks`: walking a
 * floor is quicker than climbing, so a gnome keeps to a tunnel's floor rather than hanging along its ceiling, as the
 * original's Calc1 prices a floor tile 20 and any other walkable one 50, ORIGINAL_PATHFINDING_RE §3; The owner's note
 * 11-08 14:07 "walking one tile too high in the tunnel"), as the tiles after `from`; null when there is none.
 * `limit` caps the tiles looked at.
 */
export function route(s: State, from: number, goal: (i: number) => boolean, limit = 4000, can: (s: State, i: number) => boolean = passable): number[] | null {
  if (goal(from)) return [];
  const cost = new Map<number, number>([[from, 0]]);
  const prev = new Map<number, number>([[from, -1]]);
  const done = new Set<number>();
  // Dial's queue: the step costs are small whole numbers.
  const buckets: number[][] = [[from]];
  for (let d = 0, looked = 0; d < buckets.length && looked < limit; d++) {
    const bucket = buckets[d];
    if (!bucket) continue;
    for (let k = 0; k < bucket.length && looked < limit; k++) {
      const i = bucket[k];
      if (done.has(i) || cost.get(i) !== d) continue;
      done.add(i);
      looked++;
      if (i !== from && goal(i)) {
        const path = [i];
        for (let p = prev.get(i)!; p !== from; p = prev.get(p)!) path.unshift(p);
        return path;
      }
      for (const n of moves(s, i)) {
        if (done.has(n) || !can(s, n)) continue;
        const c = d + stepTicks(s, i, n);
        if (c >= (cost.get(n) ?? Infinity)) continue;
        cost.set(n, c);
        prev.set(n, i);
        (buckets[c] ??= []).push(n);
      }
    }
  }
  return null;
}

/** Every tile a gnome on `from` can get to (up to `limit` tiles, nearest first). */
export function reach(s: State, from: number, limit = Infinity, can: (s: State, i: number) => boolean = passable): Set<number> {
  const seen = new Set([from]);
  const queue = [from];
  for (let q = 0; q < queue.length && seen.size < limit; q++) for (const n of moves(s, queue[q])) if (!seen.has(n) && can(s, n)) seen.add(n), queue.push(n);
  return seen;
}

/** Every tile a gnome on `from` can get to in at most `steps` steps (reach's limit counts the tiles found instead). */
export function reachWithin(s: State, from: number, steps: number): Set<number> {
  const depth = new Map([[from, 0]]);
  const queue = [from];
  for (let q = 0; q < queue.length; q++) {
    const d = depth.get(queue[q])!;
    if (d < steps) for (const n of moves(s, queue[q])) if (!depth.has(n) && passable(s, n)) depth.set(n, d + 1), queue.push(n);
  }
  return new Set(depth.keys());
}

/** Where a creature that doesn't climb can be: open, with ground under it. */
export const walkable = (s: State, i: number) => i >= 0 && i < s.tiles.length && isOpen(s, i) && grounded(s, i);

/** The surface a gnome on this tile stands on, in tiles from the top of the map (y down). */
export function surface(s: State, i: number): number {
  const x = i % s.w;
  const y = (i - x) / s.w;
  if (s.floor[i] < 8) return y + s.floor[i] / 8;
  return solid(s, x, y + 1) ? y + 1 : y + 0.9;
}
