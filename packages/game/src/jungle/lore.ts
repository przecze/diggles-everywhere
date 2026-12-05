// The Knockers' steam cart and its rails (classes/story/Lorenbahn.tcl: Dampflore, Lorenwaggon, Weichensignal_1..4;
// classes/items/Schalter.tcl Schalter_hebel_lore_*; the rails' points: classes/story/lorenbahn_waypoints.txt, in the
// catalog as `lore`). The cave is a riddle: the cart rides in circles through eight junctions, four points decide
// where it turns, and set right it leaves the circle, crashes at the end of its line and spills the coal it pulls,
// which the Knockers otherwise guard (Trigger_Swf_118).
import { type Event, type State, addItem, at, isOpen, random } from "./state.ts";
import { TICKS_PER_S } from "./data.ts";
import { fogRemover } from "./fog.ts";

/** The cart as the game keeps it. */
export interface Lore {
  /** The four pieces' Info_Lore_Waypoint in tiles (0: swf_unq_lore_001's), as each piece comes into the world. */
  origin: ([number, number] | null)[];
  /** Where the template set the cart: x, y in tiles, the template's depth. */
  home: [number, number, number];
  /** Its wagons (find_waggons: the Lorenwaggon near it, each 1.5 further behind). */
  wagons: number;
  /** The signs at the points (Weichensignal_n: x, y, depth). */
  signals: ([number, number, number] | null)[];
  /** Lorenbahn.tcl `position`: "" before its `init`, then the junction this ride ends at. */
  pos: string;
  /** trackswitch_1..4: 0 straight on, 1 turn off. */
  sw: number[];
  power: boolean;
  /** The stretches of the ride under way, the ride before it (the wagons are still on it), how far along and how fast. */
  legs: string[];
  prev: string[];
  d: number;
  v: number;
  moving: boolean;
  /** A lever was pulled (the cart's `activate`): its points are the player's to set. */
  known?: boolean;
  /** Burning on its last stretch; then wrecked, its wagons empty. */
  crashed?: boolean;
  wrecked?: boolean;
}

/** `set minspeed_default 2`, `set maxspeed_default 4`; `action this lore "... -gravity 1 -friction 0.05"`. */
export const LORE = { min: 2, max: 4, gravity: 1, friction: 0.05, trail: 1.5, coal: 40 } as const;

/**
 * Where a ride goes from each place it can stop or turn (the `go` method's switch): the point that decides (0: none),
 * then the stretches and the next place going straight on, and those turning off.
 */
const ROUTE: Record<string, [number, string, string, string?, string?]> = {
  init: [0, "init_start", "start"],
  start: [0, "start_x1 x1_x2", "x2"],
  x2: [1, "x2_x3 x3_d to_a a_x1 x1_x2", "x2", "x2_b to_e e_x4", "x4"],
  x3: [1, "x3_x2 x2_x1 x1_a to_q q_x9 x9_r to_n n_x7", "x7", "x3_c to_h h_x5 x5_i to_f f_j to_a a_x1 x1_x2", "x2"],
  x4: [2, "x4_x5 x5_i to_f f_j to_a a_x1 x1_x2", "x2", "x4_g to_b b_x2 x2_x1 x1_a to_q q_x9 x9_r to_n n_x7", "x7"],
  x5: [2, "x5_x4 x4_e to_k k_x6", "x6", "x5_h to_c c_x3 x3_d to_a a_x1 x1_x2", "x2"],
  x6: [3, "x6_x7 x7_n to_r r_x9", "x9", "x6_l to_o o_x8", "x8"],
  x7: [3, "x7_x6 x6_k to_p p_x8 x8_o to_d d_x3", "x3", "x7_m to_j j_f to_i i_x5", "x5"],
  x8: [4, "x8_x9 x9_r to_n n_x7", "x7", "x8_p to_l l_x6 x6_k to_p p_x8 x8_o to_d d_x3", "x3"],
  x9: [4, "x9_x8 x8_o to_d d_x3", "x3", "x9_q to_s s_final1", "final1"],
  final1: [0, "final1_end", "final2"],
};

/** The cart of this world, made when its first thing comes into it. */
export function loreOf(s: State): Lore {
  return (s.lore ??= { origin: [null, null, null, null], home: [0, 0, 0], wagons: 0, signals: [null, null, null, null], pos: "", sw: [0, 0, 0, 0], power: false, legs: [], prev: [], d: 0, v: 0, moving: false });
}

/** A point of the rails in the world: x, y in tiles, the template's depth, its turn about y and z, its least and most speed. */
type Pt = [number, number, number, number, number, number, number];
interface Path {
  pts: Pt[];
  /** The way to each point from the first. */
  cum: number[];
}
const paths = new Map<string, Path>();

/** The line through a ride's stretches, begun where the ride before it ended. */
function pathOf(s: State, legs: string[], prev: string[]): Path {
  const l = s.lore!;
  const key = `${l.origin.join(";")}|${prev[prev.length - 1] ?? ""}|${legs.join(" ")}`;
  let p = paths.get(key);
  if (p) return p;
  const pts: Pt[] = [];
  const add = (name: string, last = false) => {
    const leg = s.catalog?.lore?.[name];
    const o = leg && l.origin[leg[0] - 1];
    if (!leg || !o) return;
    const rows = leg.slice(1) as number[][];
    for (const r of last ? rows.slice(-1) : rows) pts.push([o[0] + r[0], o[1] + r[1], r[2], r[3], r[4], r[5] ? LORE.min + r[5] : LORE.min, r[6] ? LORE.max + r[6] : LORE.max]);
  };
  if (prev.length) add(prev[prev.length - 1], true);
  for (const n of legs) add(n);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
  paths.set(key, (p = { pts, cum }));
  if (paths.size > 64) paths.delete(paths.keys().next().value!);
  return p;
}

const turn = (a: number, b: number, t: number) => a + ((((b - a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) - Math.PI) * t;

function along(p: Path, d: number) {
  const n = p.pts.length;
  if (!n) return null;
  let i = 1;
  while (i < n - 1 && p.cum[i] < d) i++;
  const a = p.pts[Math.max(0, i - 1)];
  const b = p.pts[Math.min(n - 1, i)];
  const len = n > 1 ? p.cum[i] - p.cum[i - 1] : 0;
  const t = len > 0 ? Math.min(1, Math.max(0, (d - p.cum[i - 1]) / len)) : 1;
  return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, z: a[2] + (b[2] - a[2]) * t, ry: turn(a[3], b[3], t), rz: turn(a[4], b[4], t), i, slope: len > 0 ? (b[1] - a[1]) / len : 0, min: b[5], max: b[6] };
}

/**
 * Where the cart is (`back` 0) or what it pulls `back` behind it: x, y in tiles, the template's depth, its turns. A
 * wagon not yet on this ride's line is still on the one before. Before the rails are known: where the template put it.
 */
export function lorePlace(s: State, back = 0): { x: number; y: number; z: number; ry: number; rz: number } | null {
  const l = s.lore;
  if (!l) return null;
  const here = l.legs.length ? along(pathOf(s, l.legs, l.prev), Math.max(0, l.d - back)) : null;
  if (!here) return { x: l.home[0] - back, y: l.home[1], z: l.home[2], ry: Math.PI, rz: 0 };
  if (l.d - back >= 0 || !l.prev.length) return here;
  const before = pathOf(s, l.prev, []);
  return along(before, Math.max(0, before.cum[before.cum.length - 1] + l.d - back)) ?? here;
}

/** The next ride from where it is (the `go` method), or its halt there with the steam off. */
function go(s: State, l: Lore): Event[] {
  if (!l.power && l.pos !== "init") return (l.moving = false), [];
  if (l.pos === "final2") return wreck(s, l);
  const r = ROUTE[l.pos];
  if (!r) return (l.moving = false), [];
  const off = r[0] > 0 && l.sw[r[0] - 1] === 1;
  const first = l.pos === "init";
  l.prev = l.legs;
  l.legs = (off ? r[3]! : r[1]).split(" ");
  const to = off ? r[4]! : r[2];
  // On its last stretch it burns (change_particlesource this 1 3, `sound play lore_crash`).
  const ev: Event[] = l.pos === "final1" ? ((l.crashed = true), [{ e: "lore", what: "crash" }]) : [];
  l.pos = to;
  // Its first line begins behind it, so that its wagons have rails under them: it starts from where it stands.
  l.d = first ? Math.max(0, l.home[0] - (pathOf(s, l.legs, [])?.pts[0]?.[0] ?? l.home[0])) : 0;
  l.moving = true;
  return ev;
}

/** The end of the line (the `destroy` proc): the wagons empty, their coal on the ground beside, the riddle solved. */
function wreck(s: State, l: Lore): Event[] {
  const p = lorePlace(s)!;
  l.pos = "end";
  l.moving = false;
  l.power = false;
  l.wrecked = true;
  for (let i = 0; i < LORE.coal; i++) {
    // `set_pos [new Kohle] "[expr $posx + 1 + [random 6.0]] $posy [expr $posz + 0.5 + [random 4.0]]"`
    const x = p.x + 1 + random(s) * 6;
    const z = p.z + 0.5 + random(s) * 4;
    const tx = Math.min(s.w - 1, Math.max(0, Math.floor(x)));
    let ty = Math.min(s.h - 1, Math.max(0, Math.floor(p.y - 0.01)));
    while (ty > 0 && !isOpen(s, at(s, tx, ty))) ty--;
    while (ty + 1 < s.h && isOpen(s, at(s, tx, ty + 1))) ty++;
    if (!isOpen(s, at(s, tx, ty))) continue;
    addItem(s, "Kohle", at(s, tx, ty), x - tx).z = Math.max(9, Math.min(14, z));
  }
  const events = (s.story.events ??= []);
  if (!events.includes("Lorenbahn_geloest")) events.push("Lorenbahn_geloest");
  if (s.story.fog) s.story.fog = s.story.fog.filter((f) => f.tag !== "lore");
  return [{ e: "lore", what: "wreck" }];
}

/** The cart's tenth of a second. */
export function loreTick(s: State): Event[] {
  const l = s.lore;
  if (!l || l.wrecked) return [];
  if (l.pos === "") {
    // Its `init` waits for all four pieces (evt_timer0: "Could not find all 4 Templates ... will try again later"),
    // then rides up to its start by itself.
    if (l.origin.some((o) => !o) || !s.catalog?.lore || !l.home[0]) return [];
    l.pos = "init";
    return go(s, l);
  }
  if (!l.moving) return [];
  const p = pathOf(s, l.legs, l.prev);
  const end = p.cum[p.cum.length - 1] ?? 0;
  const here = along(p, l.d);
  if (here) {
    // Downhill it gains, friction takes, and each point of the rails has its least and most speed. (The engine's own
    // `lore` action isn't read yet: this is its parameters taken at their word.)
    const dt = 1 / TICKS_PER_S;
    l.v = Math.max(here.min, 0.2, Math.min(Math.max(here.min, here.max), l.v + (LORE.gravity * here.slope - LORE.friction * l.v) * dt));
    l.d += l.v * dt;
  }
  if (l.d < end) return [];
  l.d = end;
  // The action's end: `if {$position != "end" && $position != "start"} {call_method this go}`.
  if (l.pos === "start") return (l.moving = false), (l.v = 0), [];
  const ev = go(s, l);
  if (!l.moving) l.v = 0;
  return ev;
}

/** The steam on or off (set_power, from the power lever): on, a standing cart rides on; off, it halts at the next place. */
export function lorePower(s: State, on: boolean): Event[] {
  const l = s.lore;
  if (!l || l.wrecked || l.pos === "") return [];
  const was = l.power;
  l.power = on;
  return on && !was && !l.moving ? go(s, l) : [];
}

/**
 * A lever pulled (the cart's `activate`): the cart is the player's to look at and its points to set; once it has left
 * its shed, the fog lifts along its line (remove_fog: nine FogRemovers, one after the other).
 */
export function loreKnown(s: State) {
  const l = s.lore;
  if (!l || l.wrecked) return;
  const first = !l.known;
  l.known = true;
  if (!first && s.story.fog?.some((f) => f.tag === "lore")) return;
  if (l.pos === "" || l.pos === "init" || l.origin.some((o) => !o)) return;
  // [piece, x, y, wide, high, after seconds]: `new FogRemover "" "[expr $origin_x_001 + 24] [expr $origin_y_001 + 13] 10"`,
  // `fog_remove_timed 0 10 10 0`.
  const LIFT = [[1, 24, 13, 10, 10, 0], [1, 52, 18.5, 28, 12, 1], [3, 24, 8, 25, 18, 16], [3, 54, 18, 20, 10, 24], [3, 72.75, 21, 17, 10, 32], [2, 17, 10.5, 20, 10, 40], [2, 37, 12, 22, 5, 48], [2, 32, 8.5, 12, 5, 56], [4, 33, 10, 24, 10, 64]];
  for (const [n, x, y, sx, sy, after] of LIFT) {
    const o = l.origin[n - 1]!;
    fogRemover(s, o[0] + x, o[1] + y, sx, sy, -1, { from: s.tick + after * TICKS_PER_S, tag: "lore" });
  }
}

/** A point set by the player (the cart's own row: evt_btn_on reads `_Weiche_n`; its sign turns with it). */
export function loreSwitch(s: State, n: number, turn: boolean) {
  const l = s.lore;
  if (l) l.sw[n - 1] = turn ? 1 : 0;
}
