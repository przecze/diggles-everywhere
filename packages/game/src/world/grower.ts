// The cluster grower: from the pieces a run must have (the start piece, a story cave's), out door by door until every
// door is mated or capped, then the dead-end spurs trimmed. What happens and with which numbers is the original
// engine's CLevelGenerator (lg_start and its helpers, read from the decompile: docs/engine-re.md, Diggles-Unity's
// Docs/WORLDGEN_ORIGINAL_RE.md); the shape of this code is our own: a sheet of 4 × 4 blocks, a ring of open doors, the
// placing, the scoring of a candidate as a list of terms, the ways to a story cave and the trimming, each by itself.
// Pure: no files, no DOM. Coordinates are tiles of the run's area (its origin a multiple of 4).
import type { CatPiece } from "./growth.ts";

/** A pool piece as the grower keeps it: its value, how many objects it brings, the sides it has doors on, its uses. */
export interface Piece extends CatPiece {
  value: number;
  /** Objects of the filter classes it brings, together. */
  total: number;
  /** Bit per side with a door: 1 top, 2 right, 4 bottom, 8 left. */
  sides: number;
  /** Placed in this run. */
  placed: number;
}

/** An open door: where it is (area tiles) and the side it faces (0 left, 1 top, 2 right, 3 bottom). */
export interface Door {
  x: number;
  y: number;
  dir: number;
}

/** What a run must do: where, what is placed first, what is joined, what is kept free, how full it should get. */
export interface Job {
  /** The area, in map tiles. */
  area: { x0: number; y0: number; x1: number; y1: number };
  /** Pieces placed before anything grows: [name, x, y] in area tiles. */
  forced: [string, number, number][];
  /** Ways dug between two forced pieces (their indices among them). */
  ways: { src: number; dst: number }[];
  /** Courtyards nothing may grow into: [x0, y0, x1, y1] in area tiles. */
  courts: [number, number, number, number][];
  /** The share of the area the run aims at (opt), never passes (max), and keeps seeding below (least). */
  share: { least: number; opt: number; max: number };
}

/** How the grower draws its dice and asks the map. */
export interface Hooks {
  /** A 15-bit roll (rand × 32768, floored). */
  roll: () => number;
  /** Whether a piece may stand at map tiles (x, y): inside the map's margin, over no stamped template. */
  onMap: (p: Piece, x: number, y: number) => boolean;
  /** How often an object-bearing piece was emitted before, in this game. */
  emitted: (name: string) => number;
}

const NEVER = 2147483647;
/** A 4 × 4 piece mid-growth: only when nothing bigger will do (the higher, the fewer doors it closes). */
const LAST_RESORT = 0x7ffffff9;
/** A tunnel piece whose corridor runs into something already there. */
const TUNNEL_BLOCKED = 0x7ffffffe;
/** The margin kept free on the doorless sides of a grown piece. */
const MARGIN = 4;
/** Steps any loop of a run takes at most. */
const STEPS = 8192;
/** How a placement came about: grown, forced (or re-placed by the trimming), a way's. */
const GROWN = 0;
const FIXED = 1;
const WAY = 2;
/** A sheet cell: free, a courtyard, taken; a bit for "taken if the doors agree". */
const FREE = 0;
const COURT = 1;
const TAKEN = 2;
const TRIAL = 0x80;

/** The door count a piece should have while the area is this full: many early, a single cap (by far) at the end. */
const DOOR_BANDS: { below: number; doors: number; weight: number }[] = [
  { below: 0.3, doors: 3, weight: 1 },
  { below: 0.6, doors: 2.5, weight: 1 },
  { below: 0.8, doors: 2, weight: 1 },
  { below: Infinity, doors: 1, weight: 10 },
];

/** A side as a step on the sheet, and the side facing it. */
const STEP: Record<number, [number, number]> = { 0: [-4, 0], 1: [0, -4], 2: [4, 0], 3: [0, 4] };
const opposite = (dir: number) => (dir + 2) & 3;

interface Laid {
  p: Piece;
  x: number;
  y: number;
  how: number;
}

/** The area's cells: what stands where. */
class Sheet {
  readonly w: number;
  readonly h: number;
  readonly cells: Int32Array;
  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.cells = new Int32Array(w * h);
  }
  each(x0: number, y0: number, x1: number, y1: number, f: (i: number) => void) {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) f(y * this.w + x);
  }
  empty(x0: number, y0: number, x1: number, y1: number): boolean {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (this.cells[y * this.w + x]) return false;
    return true;
  }
  set(x0: number, y0: number, x1: number, y1: number, v: number) {
    this.each(x0, y0, x1, y1, (i) => (this.cells[i] = v));
  }
  at(x: number, y: number) {
    return this.cells[y * this.w + x];
  }
  /** A whole 4 × 4 block round a point free and inside. */
  blockFree(cx: number, cy: number): boolean {
    const x = cx - 2;
    const y = cy - 2;
    return x >= 0 && y >= 0 && x + 4 <= this.w && y + 4 <= this.h && this.empty(x, y, x + 4, y + 4);
  }
}

/**
 * The open doors. Laying a piece flips each of its doors: one meeting an open door closes both, any other opens. The
 * order matters (the head is grown from first; a closed door's place is taken by the last).
 */
class Ring {
  list: Door[] = [];
  flip(p: Piece, ox: number, oy: number) {
    for (const [dx, dy, dir] of p.d) {
      const x = ox + dx;
      const y = oy + dy;
      const k = this.list.findIndex((d) => d.x === x && d.y === y);
      if (k < 0) {
        this.list.push({ x, y, dir });
        continue;
      }
      this.list[k] = this.list[this.list.length - 1];
      this.list.pop();
    }
  }
  has(x: number, y: number) {
    return this.list.some((d) => d.x === x && d.y === y);
  }
  /** Every open door 2 inside the sheet and not walled in on all four cells round it. */
  sound(sheet: Sheet): boolean {
    return this.list.every(({ x, y }) => {
      if (x < 2 || y < 2 || x > sheet.w - 2 || y > sheet.h - 2) return false;
      return !(sheet.at(x - 1, y - 1) && sheet.at(x, y - 1) && sheet.at(x - 1, y) && sheet.at(x, y));
    });
  }
}

export class Grower {
  readonly pieces = new Map<string, Piece>();
  pool: Piece[];
  /** Object classes the zone wants more of: at most `max` more, spread one per `stride` (lg_set_objcount). */
  wants = new Map<string, { min: number; max: number; stride: number }>();
  fail = "";

  private sheet = new Sheet(0, 0);
  private ring = new Ring();
  private laid: Laid[] = [];
  private filled = 0;
  private objects = new Map<string, number>();
  private objectSpots: [number, number, number][] = [];
  private share = { least: 0, opt: 0.1, max: 1 };
  private branchDue = 0;
  private byDoors: Map<number, Piece[]> | null = null;

  private filter: string[];
  private hooks: Hooks;

  constructor(pieces: CatPiece[], filter: string[], holValue: number, prefix: string, hooks: Hooks) {
    this.filter = filter;
    this.hooks = hooks;
    for (const c of pieces) {
      let sides = 0;
      for (const [, , d] of c.d) sides |= [8, 1, 2, 4][d];
      let total = 0;
      for (const v of Object.values(c.oc ?? {})) total += v;
      this.pieces.set(c.n, { ...c, value: c.g === "Hol" ? holValue : 1, total, sides, placed: 0 });
    }
    this.pool = [...this.pieces.values()].filter((p) => p.g && p.n.startsWith(prefix));
  }

  piece(name: string): Piece | undefined {
    return this.pieces.get(name.replace(/\.tcl$/, ""));
  }

  /** One run: the placements in map tiles, or none (the reason in `fail`). */
  grow(job: Job): [string, number, number][] {
    const { area } = job;
    for (const p of this.pieces.values()) p.placed = 0;
    const w = Math.max(0, area.x1 - area.x0);
    const h = Math.max(0, area.y1 - area.y0);
    this.laid = [];
    this.ring = new Ring();
    this.objectSpots = [];
    this.objects.clear();
    this.byDoors = null;
    this.branchDue = 0;
    this.share = job.share;
    if (w < 4 || h < 4 || !this.pool.length) return (this.fail = `area ${w}x${h}`), [];
    this.sheet = new Sheet(w, h);
    this.filled = 0;
    const lost = (why: string) => ((this.fail = why), (this.laid = []), []);
    for (const [n, x, y] of job.forced) {
      const p = this.piece(n);
      if (!p || !this.force(p, x, y, area)) return lost(`forced ${n} unplaceable at ${x},${y}`);
    }
    for (const way of job.ways) this.join(way.src, way.dst);
    for (const [x0, y0, x1, y1] of job.courts) this.sheet.set(Math.max(0, x0), Math.max(0, y0), Math.min(w, x1), Math.min(h, y1), COURT);
    let seeded = job.forced.length > 0;
    let closed: boolean;
    do {
      if (!seeded && !this.seed()) return lost("no seed");
      seeded = false;
      closed = this.close();
    } while (closed && this.filled / (w * h) < this.share.least);
    if (!closed) return lost(`closure failed (${this.ring.list.length} open doors, ${this.laid.length} placed)`);
    this.trim();
    return this.laid.map(({ p, x, y }) => [p.n, area.x0 + x, area.y0 + y]);
  }

  /** Grow from the head door until none is open: the cheapest piece that fits it, each of its facing doors in turn. */
  private close(): boolean {
    for (let step = 0; step < STEPS && this.ring.list.length; step++) {
      const head = this.ring.list[0];
      const ranked = this.pool.map((p) => ({ p, c: this.cost(p, head) })).sort((a, b) => a.c - b.c);
      const fitted = ranked.some(({ p }) => p.d.some(([dx, dy, d]) => ((d - head.dir) & 3) === 2 && this.lay(p, head.x - dx, head.y - dy, MARGIN, GROWN)));
      if (!fitted) return false;
    }
    return true;
  }

  /** With nothing forced: the first two-door 4 × 4 of the pool, tried at up to 16 random block corners. */
  private seed(): boolean {
    const s = this.pool.find((p) => p.w === 4 && p.h === 4 && p.d.length === 2) ?? this.pool[0];
    if (!s) return false;
    const spanX = this.sheet.w - s.w - 4;
    const spanY = this.sheet.h - s.h - 4;
    if (spanX <= 0 || spanY <= 0) return false;
    const tries = Math.max(1, Math.min(16, ((spanX >> 2) * spanY) >> 2));
    for (let t = 0; t < tries; t++) {
      const x = 4 + ((this.hooks.roll() % spanX) & ~3);
      const y = 4 + ((this.hooks.roll() % spanY) & ~3);
      if (this.lay(s, x, y, 0, GROWN)) return true;
    }
    return false;
  }

  /** Where a piece's taken cells reach: its body, and the margin on each side it has no door on. */
  private reach(p: Piece, x: number, y: number, margin: number): [number, number, number, number] {
    const { w, h } = this.sheet;
    const s = p.sides;
    return [s & 8 ? x : Math.max(0, x - margin), s & 1 ? y : Math.max(0, y - margin), s & 2 ? x + p.w : Math.min(w, x + p.w + margin), s & 4 ? y + p.h : Math.min(h, y + p.h + margin)];
  }

  /**
   * Lay a piece at a block corner on free cells, its doors flipped; kept only if every open door is still sound.
   * `trusted` (a re-placement by the trimming) skips the flip and the soundness.
   */
  private lay(p: Piece, x: number, y: number, margin: number, how: number, trusted = false): boolean {
    const { sheet } = this;
    if ((x | y) & 3 || x < 0 || y < 0 || x + p.w > sheet.w || y + p.h > sheet.h) return false;
    if (!sheet.empty(x, y, x + p.w, y + p.h)) return false;
    const [x0, y0, x1, y1] = this.reach(p, x, y, margin & ~3);
    if (!trusted) this.ring.flip(p, x, y);
    sheet.each(x0, y0, x1, y1, (i) => (sheet.cells[i] |= TRIAL));
    if (!trusted && !this.ring.sound(sheet)) {
      sheet.each(x0, y0, x1, y1, (i) => (sheet.cells[i] &= ~TRIAL));
      this.ring.flip(p, x, y);
      return false;
    }
    sheet.set(x0, y0, x1, y1, TAKEN);
    this.filled += p.w * p.h;
    for (const [k, v] of Object.entries(p.oc ?? {})) this.objects.set(k, (this.objects.get(k) ?? 0) + v);
    p.placed++;
    this.laid.push({ p, x, y, how });
    if (p.total) this.objectSpots.push([x, y, p.w * p.h]);
    return true;
  }

  /** A forced piece: on the map, its overhang past the area cut off, on free cells, its doors sound. */
  private force(p: Piece, x: number, y: number, area: Job["area"]): boolean {
    const { sheet } = this;
    if ((x | y) & 3 || !this.hooks.onMap(p, area.x0 + x, area.y0 + y)) return false;
    const x0 = Math.max(0, x);
    const y0 = Math.max(0, y);
    const x1 = Math.min(sheet.w, x + p.w);
    const y1 = Math.min(sheet.h, y + p.h);
    if (!sheet.empty(x0, y0, x1, y1)) return false;
    this.ring.flip(p, x, y);
    sheet.set(x0, y0, x1, y1, TAKEN);
    if (!this.ring.sound(sheet)) {
      sheet.set(x0, y0, x1, y1, FREE);
      this.ring.flip(p, x, y);
      return false;
    }
    this.filled += (x1 - x0) * (y1 - y0);
    this.laid.push({ p, x, y, how: FIXED });
    return true;
  }

  // ---- what a candidate costs (lower is better) ----

  /**
   * A candidate for an open door, scored. Refused outright: past a wanted class's limit, an object cave emitted
   * before or too near another, past the area's max share, past its own level count, a tunnel piece facing wrong or
   * out of room. Else the sum of its pulls (its size toward 20 tiles round, its door count toward the band's, how
   * often it was used, its game cap, a little dice), times its value and how well it spreads the wanted objects.
   */
  private cost(p: Piece, at: Door): number {
    const wanted = (cls: string) => this.wants.get(cls);
    const has = (cls: string) => this.objects.get(cls) ?? 0;
    const brings = (cls: string) => p.oc?.[cls] ?? 0;
    if (this.filter.some((cls) => wanted(cls) && has(cls) + brings(cls) > wanted(cls)!.max)) return NEVER;
    if (p.total && (this.hooks.emitted(p.n) > 0 || this.objectSpots.some(([ox, oy, r]) => Math.abs(ox - at.x) * Math.abs(oy - at.y) < r * 1.5))) return NEVER;
    const area = this.sheet.w * this.sheet.h;
    const progress = this.share.opt === 0 ? 1 : this.filled / area / this.share.opt;
    if (p.w === 4 && p.h === 4) return LAST_RESORT + p.d.length;
    const after = p.w * p.h && this.share.max ? (this.filled + p.w * p.h) / area / this.share.max : 1;
    if (after > 1 || (p.lc ?? NEVER) <= p.placed) return NEVER;
    const spread = this.spread(p, progress, after);
    const tunnel = this.tunnelFit(p, at);
    if (tunnel !== undefined) return tunnel;
    const band = DOOR_BANDS.find((b) => progress < b.below)!;
    const terms = [
      2 * Math.abs(20 - p.h - p.w) * (2 - progress),
      Math.abs(band.doors - p.d.length) * band.weight * 100,
      (p.total ? Math.min(p.gc ?? NEVER, 5) : 5) * 200,
      p.placed * 250,
      this.hooks.roll() * (1 / 32768) * (1 - progress),
      0.5,
    ];
    const sum = terms.reduce((a, b) => a + b, 0);
    const cost = sum * p.value * 100 * spread;
    return cost >= NEVER ? NEVER - 8 : Math.round(cost);
  }

  /** How a piece moves the wanted classes toward one per stride, now against after it: 1 is neutral. */
  private spread(p: Piece, progress: number, after: number): number {
    let pull = 0;
    let counted = 0;
    for (const cls of this.filter) {
      const want = this.wants.get(cls);
      if (!want || want.stride === -1) continue;
      counted++;
      if (want.stride === 0) {
        pull += 1.3;
        continue;
      }
      const now = this.objects.get(cls) ?? 0;
      const off = (n: number, by: number) => Math.abs(want.stride - n / by);
      const before = progress ? off(now, progress) : 0;
      pull += (off(now + (p.oc?.[cls] ?? 0), after) - before) / want.stride;
    }
    return counted === 0 ? 1 : Math.abs(pull / counted + 1);
  }

  /** A tunnel piece (-tunnel 1 sideways, 2 up and down): refused facing the wrong way or off the sheet, poor if blocked. */
  private tunnelFit(p: Piece, at: Door): number | undefined {
    if (p.tu !== 1 && p.tu !== 2) return undefined;
    const sideways = p.tu === 1;
    if (sideways ? at.dir !== 0 && at.dir !== 2 : at.dir !== 1 && at.dir !== 3) return NEVER;
    const [ax, ay] = sideways ? [0, 4] : [4, 0];
    const { w, h } = this.sheet;
    const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h;
    if (!inside(at.x - ax, at.y - ay) || !inside(at.x + ax, at.y + ay)) return NEVER;
    if (this.sheet.at(at.x - ax, at.y - ay) || this.sheet.at(at.x + ax, at.y + ay)) return TUNNEL_BLOCKED;
    return undefined;
  }

  // ---- a way between two forced pieces (the start and a story cave) ----

  /** Their open doors paired nearest first; the first pair a way of 4 × 4 corridor blocks can join. */
  private join(src: number, dst: number) {
    const a = this.laid[src];
    const b = this.laid[dst];
    if (!a || !b) return;
    const openOf = (l: Laid) => l.p.d.map(([dx, dy, dir]) => ({ x: l.x + dx, y: l.y + dy, dir })).filter((d) => this.ring.has(d.x, d.y));
    const from = openOf(a);
    const to = openOf(b);
    if (!from.length || !to.length) return;
    const d2 = (u: Door, x: number, y: number) => (u.x - x) ** 2 + (u.y - y) ** 2;
    const mid = [b.x + b.p.w / 2, b.y + b.p.h / 2] as const;
    from.sort((u, v) => d2(u, ...mid) - d2(v, ...mid));
    for (const s of from) {
      to.sort((u, v) => d2(u, s.x, s.y) - d2(v, s.x, s.y));
      if (to.some((d) => this.dig(s, d))) return;
    }
  }

  /** A way from one door to another over free blocks, laid with corridor pieces (now and then a side branch). */
  private dig(s: Door, d: Door): boolean {
    const out = (o: Door): [number, number] => [o.x + STEP[o.dir][0] / 2, o.y + STEP[o.dir][1] / 2];
    const start = out(s);
    const goal = out(d);
    if (!this.sheet.blockFree(...start) || !this.sheet.blockFree(...goal)) return false;
    const path = this.walk(start, goal);
    if (!path) return false;
    const chain: [number, number][] = [[s.x, s.y], ...path, [d.x, d.y]];
    const towards = (f: [number, number], t: [number, number]) => (t[1] < f[1] ? 1 : t[1] > f[1] ? 3 : t[0] < f[0] ? 0 : 2);
    const needs = path.map((at, k) => (1 << towards(at, chain[k])) | (1 << towards(at, chain[k + 2])));
    const extra = needs.map((need, k) => this.branch(need, path[k]));
    const corridor = this.corridors();
    const pick = (mask: number) => {
      const c = corridor.get(mask);
      return c?.length ? c[this.hooks.roll() % c.length] : null;
    };
    const blocks: [number, number, Piece][] = [];
    for (let k = 0; k < path.length; k++) {
      const [bx, by] = [path[k][0] - 2, path[k][1] - 2];
      const also = this.facingInto(bx, by);
      const p = pick(needs[k] | extra[k] | also) ?? pick(needs[k] | also) ?? pick(needs[k] | extra[k]) ?? (extra[k] ? pick(needs[k]) : null);
      if (!p) return false;
      blocks.push([bx, by, p]);
    }
    for (const [bx, by, p] of blocks) {
      this.ring.flip(p, bx, by);
      this.sheet.set(bx, by, bx + 4, by + 4, TAKEN);
      this.filled += p.w * p.h;
      this.laid.push({ p, x: bx, y: by, how: WAY });
    }
    return true;
  }

  /** Block centres from start to goal, each a step nearer by a breadth-first distance from the goal (N, S, W, E). */
  private walk(start: [number, number], goal: [number, number]): [number, number][] | null {
    const id = (x: number, y: number) => y * 65536 + x;
    const far = new Map<number, number>([[id(...goal), 0]]);
    const queue: [number, number][] = [goal];
    for (let q = 0; q < queue.length; q++) {
      const [x, y] = queue[q];
      if (x === start[0] && y === start[1]) break;
      for (const [dx, dy] of [[4, 0], [-4, 0], [0, 4], [0, -4]]) {
        const n = id(x + dx, y + dy);
        if (far.has(n) || !this.sheet.blockFree(x + dx, y + dy)) continue;
        far.set(n, far.get(id(x, y))! + 1);
        queue.push([x + dx, y + dy]);
      }
    }
    if (!far.has(id(...start))) return null;
    const path: [number, number][] = [start];
    let at = start;
    for (let guard = 0; (at[0] !== goal[0] || at[1] !== goal[1]) && guard < 100000; guard++) {
      let best = far.get(id(...at))!;
      let next: [number, number] | null = null;
      for (const [dx, dy] of [[0, -4], [0, 4], [-4, 0], [4, 0]]) {
        const v = far.get(id(at[0] + dx, at[1] + dy));
        if (v !== undefined && v < best) (best = v), (next = [at[0] + dx, at[1] + dy]);
      }
      if (!next) return null;
      path.push((at = next));
    }
    return path;
  }

  /** Now and then (a quarter of a chance building up a step) a side door off a way's block into free rock. */
  private branch(need: number, at: [number, number]): number {
    this.branchDue += 0.25;
    if (this.branchDue * 32768 <= this.hooks.roll()) return 0;
    this.branchDue = 0;
    const twice = (this.hooks.roll() & 3) + (this.hooks.roll() & 3);
    const dir = [0, 1, 3, 2][twice >> 1];
    const bit = 1 << dir;
    if (need & bit) return 0;
    const x = at[0] + STEP[dir][0];
    const y = at[1] + STEP[dir][1];
    if (!this.sheet.blockFree(x, y)) return 0;
    if (this.ring.list.some((o) => (o.x & ~3) === (x & ~3) && (o.y & ~3) === (y & ~3))) return 0;
    return bit;
  }

  /** The pool's 4 × 4 pieces by the sides their doors are on (a bit a side). */
  private corridors(): Map<number, Piece[]> {
    if (this.byDoors) return this.byDoors;
    const m = new Map<number, Piece[]>();
    for (const p of this.pool) {
      if (p.w !== 4 || p.h !== 4 || !p.d.length) continue;
      const mask = p.d.reduce((a, [, , dir]) => a | (1 << dir), 0);
      m.set(mask, [...(m.get(mask) ?? []), p]);
    }
    return (this.byDoors = m);
  }

  /**
   * The sides of a way's block that other open doors open into, so it meets them too: a composite's two pieces may
   * open into one block (the dragon mother's cave), and a way that left one of them facing rock never closed.
   */
  private facingInto(bx: number, by: number): number {
    let mask = 0;
    for (const o of this.ring.list) {
      const ox = o.dir === 0 ? o.x - 4 : o.dir === 2 ? o.x : o.x - 2;
      const oy = o.dir === 1 ? o.y - 4 : o.dir === 3 ? o.y : o.y - 2;
      if (ox === bx && oy === by) mask |= 1 << opposite(o.dir);
    }
    return mask;
  }

  // ---- the dead ends trimmed ----

  /**
   * Grown one-door spurs taken away, back along their corridor to where it joins: a junction is swapped for its
   * variant without that door, a forced piece or an object cave gets a cap. If a spur can't be undone, the run stays
   * as it was.
   */
  private trim() {
    if (!this.laid.length) return;
    const before = { laid: [...this.laid], cells: this.sheet.cells.slice(), filled: this.filled };
    const spur = (l: Laid) => l.how === GROWN && l.p.d.length === 1 && (l.p.w === 4 || l.p.h === 4) && !l.p.total;
    for (let step = 0; step < STEPS; step++) {
      const k = this.laid.findIndex(spur);
      if (k < 0) return;
      if (this.unwind(k)) continue;
      this.laid = before.laid;
      this.sheet.cells.set(before.cells);
      this.filled = before.filled;
      return;
    }
  }

  /** One spur undone from the placement `k` on (through the door `door` of each). */
  private unwind(k: number): boolean {
    let door = 0;
    for (let step = 0; step < STEPS; step++) {
      const here = this.laid[k];
      if (door >= here.p.d.length) return false;
      const [dx, dy, dir] = here.p.d[door];
      const x = here.x + dx;
      const y = here.y + dy;
      this.lift(k);
      const next = this.doorAt(x, y);
      if (!next) return false;
      const [n, nd] = next;
      const there = this.laid[n];
      if (there.how !== GROWN || there.p.total) return this.cap(x, y, dir);
      if (there.p.d.length <= 2) {
        k = n;
        door = nd === 0 ? 1 : 0;
        continue;
      }
      const keep = there.p.d.filter((_, i) => i !== nd);
      const variant = this.pool.find((p) => p.d.length === keep.length && keep.every(([kx, ky]) => p.d.some(([px, py]) => px === kx && py === ky)));
      if (!variant) return this.cap(x, y, dir);
      if (!this.lift(n)) return false;
      return this.lay(variant, there.x, there.y, 0, FIXED, true);
    }
    return true;
  }

  /** The placement with a door at (x, y), and which of its doors. */
  private doorAt(x: number, y: number): [number, number] | null {
    for (let i = 0; i < this.laid.length; i++) {
      const l = this.laid[i];
      const d = l.p.d.findIndex(([dx, dy]) => l.x + dx === x && l.y + dy === y);
      if (d >= 0) return [i, d];
    }
    return null;
  }

  /** A placement taken off the sheet (its body only). */
  private lift(i: number): boolean {
    const l = this.laid[i];
    if (!l || l.x < 0 || l.y < 0 || l.x + l.p.w > this.sheet.w || l.y + l.p.h > this.sheet.h) return false;
    this.sheet.set(l.x, l.y, l.x + l.p.w, l.y + l.p.h, FREE);
    this.laid.splice(i, 1);
    return true;
  }

  /** A one-door 4 × 4 facing `dir` closing the door at (x, y). */
  private cap(x: number, y: number, dir: number): boolean {
    const caps = this.pool.filter((p) => p.w === 4 && p.h === 4 && p.d.length === 1 && p.d[0][2] === dir);
    if (!caps.length) return false;
    const c = caps[this.hooks.roll() % caps.length];
    return this.lay(c, x - c.d[0][0], y - c.d[0][1], 0, FIXED, true);
  }
}
