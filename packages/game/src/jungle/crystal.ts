// The crystal world's own story (the zone under the sulphur bridge: Trigger_Crystal.tcl, Kristallwelt.tcl, Lorelei.tcl,
// infoobjs.tcl Info_Pos_TrollSpeier): the old castle and its picture riddle, the siren who takes the colony's men and
// the mirror riddle that breaks her crystal, the Brains with their machine, its ring and their disco, the crystal gate.
// The move on through the gate is rules.ts `passage`; the world's creatures fight as the wuker does (creatures.ts).
import { BLOWS, CREATURE, type ItemKind, TICKS_PER_S } from "./data.ts";
import { type Event, type Gnome, type Item, type State, CLAN0, addCreature, addItem, at, clanOf, cloaked, inside, isOpen, laid, random, sceneryNear } from "./state.ts";
import { atWar, clanAi, declareWar } from "./clan.ts";
import { wakeInterlude } from "./interludes.ts";
import { openDoor } from "./doors.ts";
import { aggrOf, trollsSent } from "./aggr.ts";
import { storyFog } from "./fog.ts";

type Trigger = State["story"]["triggers"][number];
type Dir = "n" | "s" | "e" | "w";

export interface Reflector {
  x: number;
  y: number;
  z: number;
  /** Where a beam goes on that came from each side (Editor_Set_Info {n e} ...), with a crystal in it. */
  turn: Partial<Record<Dir, Dir>>;
  /** The class its lit crystal destroys (the riddle's door, the siren's crystal). */
  destroy?: string;
  first?: true;
  /** Lit by the beam at the last look (set_light). */
  lit?: boolean;
}

export interface Crystal {
  /** The gallery's eight hooks (Kristallwelt.tcl Bild_Positionsmarke), left to right; `pictures` once the riddle is solved. */
  hooks?: { x: number; y: number }[];
  pictures?: true;
  reflectors?: Reflector[];
  /** The laser collector (Lorelei.tcl Lasercollector); `mirror` once the Ring of Magic hangs in it. */
  collector?: { x: number; y: number; z: number; mirror?: true };
  /** The beams as the last look left them (laserbeam), for the view. */
  beams?: Beam[];
  /** The siren in her crystal (Lorelei): `from` the tick her singing began (kri_140), `next` her next call, `held`
   * the men she keeps, `gone` once the beam broke her crystal. */
  siren?: { x: number; y: number; z: number; from?: number; next?: number; calls?: number; held?: Gnome[]; gone?: true; told?: true };
  /** The crystal gate (Kristalltor): shut until the siren is gone, sealed behind the colony (kri_160). */
  gate?: { at: number; dx: number; z: number; open: boolean; sealed?: true };
  /** The Brains' machine (Brainmaschine) with the Ring of Magic on it, and its giant wheel (Riesenlaufrad). */
  machine?: { x: number; y: number; z: number; off?: true; stolen?: true; seen?: number[] };
  wheel?: { x: number; y: number; z: number; broken?: true; /** The giant hamster running in it (rh_methods.tcl put_in_wheel:
   * state_disable, set_hoverable 0: nobody's foe, no creature of its own until the wheel bursts). */ hamster?: true };
  /** The trolls the old castle sent (Info_Pos_TrollSpeier), once. */
  spawned?: true;
}

/**
 * A beam (laserbeam from to dir duration r g b): from one link point to the next (the emitter's, the collector's, a
 * reflector's: their models' link 0 over their places), in the templates' units (x, y in tiles, z the depth), and its
 * colour, an index into CRYSTAL.laser.colours.
 */
export type Beam = [x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, colour: number];

/** The crystal world's things the view draws from the rules' state (never also as the template's scenery). */
export const CRYSTAL_DRAWN = new Set(["Laseremitter", "Brainmaschine_Schalter", "Lorelei", "Kristalltor", "Brainmaschine", "Riesenlaufrad", "Riesenhamster", "Spinne_tot"]);

export const CRYSTAL = {
  /**
   * The mirror riddle (Lorelei.tcl): a crystal counts as a reflector's within 1.5 (class_objsnapclass Reflektor 1.5),
   * the ring as the collector's within 4; the next reflector is the nearest within 200 in the beam's direction, at
   * most 1.5 off its line (MAXRANGE, XTOLERANCE, YTOLERANCE); the first is lit from the west with 25 turns to go
   * (`laserhit w 25`). An emitter turns an eighth a push; all four must stand at 0.
   */
  laser: {
    snap: 1.5, ring: 4, range: 200, off: 1.5, ttl: 25, steps: 8,
    /** An emitter's eighth (rotate: `$rotationstep * 0.785`); one turned away shines 4 along its way, twice that in
     * depth (`vector_roty {0 0 4}`, its z doubled). */
    turn: 0.785, stray: 4,
    /** The link points the beams run between, in tiles over the thing's place (kris_laser_a, _b, _c link 0: 272.25,
     * 355, 263.5 of the models' units). */
    lift: { emitter: 1.36, collector: 1.775, reflector: 1.32 },
    /** The four emitters' colours in their order, then the chain's from the collector on (updateall). */
    colours: [[0, 0.1, 0.25], [0, 0.2, 0.1], [0.2, 0, 0], [0.15, 0.15, 0], [0, 0.15, 0.4]] as const,
  },
  /** The siren (Lorelei abduct_males: every 20 s; PseudoLorelei: at once from kri_140, then after 50 s hers). */
  siren: { near: 4, first: 50, every: 20 },
  /** Trigger_Crystal_Bilderraetsel: looked at every 3 s; the doors named Bilderraetseltuer within 50. */
  pictures: { every: 3, doors: 50, snap: 1 },
  /** Trigger_Crystal_Brains_Erfindung: every 5 s, a new workshop of the player's within 7. */
  invention: { every: 5, near: 7 },
  /** The machine (Kristallwelt.tcl Brainmaschine): its ring within 10; taken, cloaked gnomes within 20 show. */
  machine: { ring: 3, uncloak: 20 },
  /** Info_Pos_TrollSpeier `activate`: none where a player sees the place or fewer than 4 trolls stand within 32; those
   * it sends guard the old sand castle's round (`{name asb_01} {walkorder {1 2}}`). */
  trolls: { near: 32, least: 4, round: "asb_01", order: [1, 2] },
  /** The move on (story.tcl newsticker_spec Ueber_2: 1200 s). */
  time: 1200,
};

const near = (s: State, tile: number, x: number, y: number, r: number) => Math.hypot((tile % s.w) + 0.5 - x, Math.floor(tile / s.w) + 0.5 - y) <= r;
const mine = (s: State, x: number, y: number, r: number) => s.gnomes.filter((g) => g.owner === 0 && g.hp > 0 && near(s, g.at, x, y, r));
const happened = (s: State, e: string) => !!s.story.events?.includes(e);
const happen = (s: State, e: string) => void (happened(s, e) || (s.story.events ??= []).push(e));
const drop = (s: State, t: Trigger) => void (s.story.triggers = s.story.triggers.filter((x) => x !== t));
const play = (s: State, seq: string, g: Gnome | undefined, tile: number, uses: string): Event => {
  s.story.played.push(seq);
  return { e: "story", seq, quest: null, ...(g ? { gnome: g.id } : {}), at: tile, seat: 0, uses: [`story:${uses}`] };
};
/** A trigger's own place: where in its tile the template has it, half a row over its row's foot. */
const placeOf = (s: State, t: Trigger): [number, number] => [(t.at % s.w) + (t.dx ?? 0.5), Math.floor(t.at / s.w) + 0.5];
const tileOf = (s: State, x: number, y: number) => at(s, Math.max(0, Math.min(s.w - 1, Math.floor(x))), Math.max(0, Math.min(s.h - 1, Math.floor(y - 0.01))));
/** The Brains' side (the templates' owner 3), if the level has them. */
const brains = (s: State): number | undefined => (s.clans[2] ? clanOf(s, 3) : undefined);
const brainsFoe = (s: State) => {
  const b = brains(s);
  return b !== undefined && atWar(s, 0, b);
};

// ---- what a template's objects become ----------------------------------------------------------------------------

/** The crystal world's own things among a piece's objects (placeObjects): true when the object was one. */
export function placeCrystal(s: State, o: { cls: string; x: number; y: number; z?: number; turn?: Partial<Record<Dir, Dir>>; destroy?: string; first?: boolean }, tile: number): boolean {
  const C = (s.story.crystal ??= {});
  const z = o.z ?? 0;
  if (o.cls === "Bild_Positionsmarke") (C.hooks ??= []).push({ x: o.x, y: o.y }), C.hooks.sort((a, b) => a.x - b.x);
  else if (o.cls === "Reflektor") (C.reflectors ??= []).push({ x: o.x, y: o.y, z, turn: o.turn ?? {}, ...(o.destroy ? { destroy: o.destroy } : {}), ...(o.first ? { first: true as const } : {}) });
  // (Its turn at the start: `rotate [expr {[irandom 7]+1}]`, never the solved one.)
  else if (o.cls === "Laseremitter") (s.switches ??= []).push({ id: s.nextId++, cls: o.cls, at: tile, dx: o.x - Math.floor(o.x), z, on: false, step: 1 + Math.floor(random(s) * 7) });
  else if (o.cls === "Brainmaschine_Schalter") (s.switches ??= []).push({ id: s.nextId++, cls: o.cls, at: tile, dx: o.x - Math.floor(o.x), z, on: false });
  else if (o.cls === "Lasercollector") C.collector = { x: o.x, y: o.y, z };
  else if (o.cls === "Lorelei") C.siren = { ...C.siren, x: o.x, y: o.y, z };
  else if (o.cls === "Kristalltor") C.gate = { at: tile, dx: o.x - Math.floor(o.x), z, open: false };
  else if (o.cls === "Brainmaschine") C.machine = { x: o.x, y: o.y, z };
  else if (o.cls === "Riesenlaufrad") C.wheel = { ...C.wheel, x: o.x, y: o.y, z };
  // (Its giant hamster is put in it at once: Riesenlaufrad evt_timer_init, put_in_wheel.)
  else if (o.cls === "Riesenhamster") C.wheel = { x: o.x, y: o.y, z, ...C.wheel, hamster: true };
  // (The stand-in that sings until the siren's own piece exists: ours is there from the start.)
  else if (o.cls === "PseudoLorelei") return true;
  else {
    if (!Object.keys(C).length) delete s.story.crystal;
    return false;
  }
  return true;
}

// ---- the mirror riddle -------------------------------------------------------------------------------------------

const OPPOSITE: Record<Dir, Dir> = { n: "s", s: "n", e: "w", w: "e" };
const STEP: Record<Dir, [number, number]> = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };

/** The crystal in a reflector (snap_obj: a Kristall lying at it). */
const crystalOf = (s: State, r: Reflector): Item | undefined => s.items.find((i) => i.kind === "Kristall" && Math.hypot((i.at % s.w) + i.dx - r.x, Math.floor(i.at / s.w) + 0.5 - r.y) <= CRYSTAL.laser.snap);

/** Where rock stops a beam between two points (get_block_point: the first place whose rock stands, hmap over 11). */
function blocked(s: State, x0: number, y0: number, x1: number, y1: number): [number, number] | null {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
  for (let k = 1; k < n; k++) {
    const [x, y] = [x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n];
    if (!inside(s, Math.floor(x), Math.floor(y))) return [x, y];
    if (!isOpen(s, at(s, Math.floor(x), Math.floor(y)))) return [x, y];
  }
  return null;
}

/**
 * An emitter's turn as the engine's roty (Laseremitter evt_timer0: `get_anglexz` toward the collector, then an eighth a
 * push): 0 faces the front, a quarter faces left (cutscene.ts's get_anglexz).
 */
export function emitterTurn(s: State, w: NonNullable<State["switches"]>[number]): number {
  const col = s.story.crystal?.collector;
  const [x, z] = [(w.at % s.w) + w.dx, w.z ?? 0];
  const base = col ? Math.atan2(x - col.x, col.z - z) : 0;
  return base + (w.step ?? 0) * CRYSTAL.laser.turn;
}

/** The reflector a beam leaving `r` toward `dir` meets (find_next_reflector), or where the beam ends. */
function nextReflector(s: State, all: Reflector[], r: Reflector, dir: Dir): Reflector | [number, number] {
  const L = CRYSTAL.laser;
  let best: Reflector | undefined;
  let bd = L.range + 1;
  for (const o of all) {
    if (o === r) continue;
    const ok = dir === "n" ? o.y < r.y && Math.abs(o.x - r.x) <= L.off : dir === "s" ? o.y > r.y && Math.abs(o.x - r.x) <= L.off : dir === "w" ? o.x < r.x && Math.abs(o.y - r.y) <= L.off : o.x > r.x && Math.abs(o.y - r.y) <= L.off;
    const d = Math.hypot(o.x - r.x, o.y - r.y, (o.z - r.z) / 2);
    if (ok && d <= L.range && d < bd) (bd = d), (best = o);
  }
  if (best) return blocked(s, r.x, r.y, best.x, best.y) ?? best;
  const [dx, dy] = STEP[dir];
  return blocked(s, r.x, r.y, r.x + dx * L.range, r.y + dy * L.range) ?? [r.x + dx * L.range, r.y + dy * L.range];
}

/**
 * The lasers as they stand (Lasercollector updateall): the four emitters' beams meet in the collector only when each
 * stands at 0; with the ring hung there as a mirror the beam goes on to the first reflector and from crystal to
 * crystal (Reflektor laserhit). Returns the classes the lit crystals destroy.
 */
function lasers(s: State, C: Crystal): string[] {
  const L = CRYSTAL.laser;
  const all = C.reflectors ?? [];
  const col = C.collector;
  const destroyed: string[] = [];
  const H = L.lift;
  const beams: Beam[] = (C.beams = []);
  for (const r of all) r.lit = false;
  if (!col) return destroyed;
  const emitters = (s.switches ?? []).filter((w) => w.cls === "Laseremitter");
  let ok = emitters.length > 0;
  const [cx, cy, cz] = [col.x, col.y - H.collector, col.z];
  emitters.forEach((w, k) => {
    const [x, y, z] = [(w.at % s.w) + w.dx, Math.floor(w.at / s.w) + 0.5 - H.emitter, w.z ?? 0];
    const colour = Math.min(k, 3);
    // One turned away shines along its own way, the rest into the collector.
    if (!w.step) return void beams.push([x, y, z, cx, cy, cz, colour]);
    ok = false;
    const t = emitterTurn(s, w);
    beams.push([x, y, z, x - Math.sin(t) * L.stray, y, z + Math.cos(t) * L.stray * 2, colour]);
  });
  // The ring hung in the collector (snapping_action; not to be taken out again: set_hoverable 0). Once the siren is
  // gone it is a ring again for good (become_ring), never hung back.
  if (!col.mirror && !C.siren?.gone) {
    const ring = s.items.find((i) => i.kind === "Ring_Der_Magie" && !i.claim && Math.hypot((i.at % s.w) + i.dx - col.x, Math.floor(i.at / s.w) + 0.5 - col.y) <= L.ring);
    if (ring && !C.machine) (s.items = s.items.filter((i) => i !== ring)), (col.mirror = true);
    else if (ring && C.machine?.stolen) (s.items = s.items.filter((i) => i !== ring)), (col.mirror = true);
  }
  const first = all.find((r) => r.first);
  if (!ok || !col.mirror || !first || C.siren?.gone) return destroyed;
  const chain = L.colours.length - 1;
  const lit = (r: Reflector): [number, number, number] => [r.x, r.y - H.reflector, r.z];
  beams.push([cx, cy, cz, ...lit(first), chain]);
  const active = new Set<Reflector>();
  let [r, from, ttl]: [Reflector, Dir, number] = [first, "w", L.ttl];
  for (;;) {
    const crystal = crystalOf(s, r);
    const to: Dir = crystal ? r.turn[from] ?? OPPOSITE[from] : OPPOSITE[from];
    if (crystal) {
      r.lit = true;
      if (r.destroy) destroyed.push(r.destroy);
    }
    if (ttl <= 0) break;
    // Lit a second time while it shines on: its crystal bursts (destroy_crystal).
    if (active.has(r)) {
      if (crystal) s.items = s.items.filter((i) => i !== crystal);
      break;
    }
    ttl--;
    active.add(r);
    const next = nextReflector(s, all, r, to);
    if (Array.isArray(next)) {
      beams.push([...lit(r), next[0], next[1] - H.reflector, r.z, chain]);
      break;
    }
    beams.push([...lit(r), ...lit(next), chain]);
    [r, from] = [next, OPPOSITE[to]];
  }
  return destroyed;
}

/** An emitter pushed (Laseremitter objaction: `rotate 1`), or the machine's switch (Brainmaschine_Schalter objaction). */
export function crystalSwitch(s: State, sw: NonNullable<State["switches"]>[number], g: Gnome, ev: Event[]): void {
  const C = s.story.crystal;
  if (sw.cls === "Laseremitter") {
    sw.step = ((sw.step ?? 0) + 1) % CRYSTAL.laser.steps;
    sw.on = false;
    return;
  }
  if (sw.cls !== "Brainmaschine_Schalter" || !C?.machine) return;
  sw.on = false;
  // With the disco built, or the Brains enemies, the lever turns the machine off; with the ring already gone nobody
  // knows what for; else the Brains explain themselves (brains_hebel_a_147).
  if (C.machine.off) return;
  if (happened(s, "Brains_Disko_aufgebaut") || brainsFoe(s)) {
    sw.on = true;
    C.machine.off = true;
    happen(s, "Brains_Maschine_abgeschaltet");
  } else if (!happened(s, "Brains_Ring_gestohlen")) ev.push(play(s, "brains_hebel_a_147", g, sw.at, "brains"));
}

// ---- the siren ---------------------------------------------------------------------------------------------------

/** Every man of the colony is hers (abduct_males: each Zwerg of owner 0 that is male; what he had falls where he was),
 * but one invisible: her obj_query has no -cloaked 1, so he is taken at her first call after the potion wears off. */
function abduct(s: State, C: Crystal, stop: (g: Gnome) => void) {
  const L = C.siren!;
  for (const g of s.gnomes.filter((x) => x.owner === 0 && !x.female && !x.baby && x.hp > 0 && !cloaked(s, x))) {
    stop(g);
    for (const h of g.inv) s.items.push(laid(h, g.at, g.dx, g.owner));
    g.inv = [];
    g.cloak = g.immune = undefined;
    s.gnomes = s.gnomes.filter((x) => x !== g);
    (L.held ??= []).push(g);
  }
}

/** The siren's crystal broken (Lorelei destroy, then Trigger_Crystal_Lorelei_Vernichtung: kri_144). */
function sirenFalls(s: State, C: Crystal, ev: Event[]) {
  const L = C.siren!;
  L.gone = true;
  happen(s, "Lorelei_zerstoert");
  const home = tileOf(s, L.x, L.y);
  // The ring is a ring again (become_ring), every mirror crystal bursts (destroy_crystal), her men are free (free_males).
  if (C.collector?.mirror) {
    C.collector.mirror = undefined;
    addItem(s, "Ring_Der_Magie", tileOf(s, C.collector.x, C.collector.y), C.collector.x - Math.floor(C.collector.x));
  }
  for (const r of C.reflectors ?? []) {
    const c = crystalOf(s, r);
    if (c) s.items = s.items.filter((i) => i !== c);
    r.lit = false;
  }
  C.beams = [];
  for (const g of L.held ?? []) {
    g.at = home;
    g.dx = 0.5;
    g.path = [];
    g.job = null;
    s.gnomes.push(g);
  }
  L.held = [];
  if (C.gate) C.gate.open = true;
  storyFog(s, "Trigger_Crystal_Lorelei_Vernichtung", L.x, L.y);
  ev.push({ ...play(s, "kri_144", s.gnomes.find((g) => g.owner === 0), home, "kri_144"), minutes: CRYSTAL.time / 60 } as Event);
  // (CampaignInit.tcl newslist: Trigger_Crystal_Lorelei_Vernichtung → spec Ueber_2.)
  happen(s, "Umzug_2");
  s.story.move = { until: s.tick + CRYSTAL.time * TICKS_PER_S, warned: 0, to: "Lava" };
}

/** Whether the shut crystal gate bars this tile (Kristalltor set_closed: set_pf_influence -8 -60 +8 +16). */
export function crystalBars(s: State, i: number): boolean {
  const g = s.story.crystal?.gate;
  if (!g || g.open) return false;
  if (Math.abs((i % s.w) - (g.at % s.w)) > 1) return false;
  const dy = Math.floor(i / s.w) - Math.floor(g.at / s.w);
  return dy >= -8 && dy <= 2;
}

/** The way closed behind the clan (Trigger_Crystal_160_Hol_Einsturz: kris_tor.versperrt, set_closed; the siren's
 * crystal shows the same). Nobody comes back through it. */
export function crystalSealed(s: State) {
  const g = s.story.crystal?.gate;
  if (g) (g.open = false), (g.sealed = true);
}

// ---- the triggers ------------------------------------------------------------------------------------------------

/**
 * The old castle's guards (Info_Pos_TrollSpeier activate): as many and as well armed as the player's aggressivity has
 * it (aggr.ts trollsSent: none below 0.4, two at the start's 0.5, five past 0.8), each with its weapon, its shield,
 * a club in its pockets; guards of the old sand castle's round wherever its points are (find_info_obj_pos has no
 * range), else at the place they came from.
 */
function sendTrolls(s: State, C: Crystal) {
  if (C.spawned) return;
  C.spawned = true;
  const p = s.story.infos?.find((i) => i.cls === "Info_Pos_TrollSpeier");
  if (!p) return;
  const tile = tileOf(s, p.x, p.y);
  const T = CRYSTAL.trolls;
  if (s.players.some((pl) => pl.fog && pl.fog[tile] > 100)) return;
  if (s.creatures.filter((c) => c.kind === "Troll" && near(s, c.at, p.x, p.y, T.near)).length < T.least) return;
  const round = (s.story.infos ?? []).flatMap((i) => (i.guard?.name === T.round ? [i.guard] : [])).sort((a, b) => a.nr - b.nr);
  for (const t of trollsSent(aggrOf(s))) {
    const c = addCreature(s, "Troll", tile, 0.5);
    c.occ = "guard";
    if (t.weapon && BLOWS.weapon[t.weapon]) c.weapon = t.weapon;
    if (t.shield && BLOWS.shield[t.shield]) c.shield = t.shield;
    if (t.spare) c.pocket = [t.spare as ItemKind];
    if (round.length) {
      c.round = round.map(({ nr, at, reach, walk, acts }) => ({ nr, at, reach, walk, acts }));
      c.order = [...T.order];
      c.post = round[0].nr;
    }
  }
}

/** The pictures on the hooks, left to right (check_paintings: Bild1 .. Bild8 in the hooks' order). */
function picturesHang(s: State, C: Crystal): boolean {
  const hooks = C.hooks ?? [];
  if (hooks.length !== 8) return false;
  return hooks.every((h, k) => s.items.some((i) => i.kind === `Bild${k + 1}` && Math.abs((i.at % s.w) + i.dx - h.x) <= CRYSTAL.pictures.snap && Math.abs(Math.floor(i.at / s.w) + 0.5 - h.y) <= 1.5));
}

/**
 * The crystal world's triggers that are more than "a gnome steps near and a scene plays" (rules.ts storyTrigger): true
 * when the trigger was one of them.
 */
export function crystalTrigger(s: State, t: Trigger, tx: number, ty: number, ev: Event[]): boolean {
  const C = (s.story.crystal ??= {});
  switch (t.kind as string) {
    case "Trigger_Crystal_Burg_entdeckt": {
      const g = mine(s, tx, ty, 5)[0];
      if (!g) return true;
      drop(s, t);
      // The castle sends its guards if their spawner is out of the player's sight (Info_Pos_TrollSpeier activate:
      // get_max_fow over 100, none). The original asks once kri_135 is over (destroy_overload), when this trigger's own
      // remover (remove_fow: three sights of 100 by 100 up and to the left, gone after five seconds of a clock the scene
      // doesn't stop) has long faded; ours holds the clock under the scene, so it asks before the remover lifts.
      sendTrolls(s, C);
      storyFog(s, t.kind, ...placeOf(s, t));
      happen(s, "Burg_entdeckt");
      ev.push(play(s, "kri_135", g, t.at, "kri_137"));
      // (Its destroy_overload, kri_135 over: Trigger_Fenris_135a activated, Fenris in his lava bath.)
      wakeInterlude(s, "Trigger_Fenris_135a", tx, ty, "kri_135");
      return true;
    }
    case "Trigger_Crystal_Bilderraetsel": {
      t.next = s.tick + CRYSTAL.pictures.every * TICKS_PER_S;
      if (C.pictures || !picturesHang(s, C)) return true;
      drop(s, t);
      C.pictures = true;
      // Both doors open, the pictures stay where they hang (opendoor: set_hoverable 0, the hooks deleted).
      for (const d of s.doors ?? []) if (d.cls === "Tuer_kristall" && d.name === "Bilderraetseltuer" && near(s, d.at, tx, ty, CRYSTAL.pictures.doors)) openDoor(s, d, -1, tx);
      for (const i of s.items) if (/^Bild[1-8]$/.test(i.kind) && near(s, i.at, tx, ty, CRYSTAL.pictures.doors)) i.claim = -1;
      happen(s, "Bilderraetsel_geloest");
      ev.push(play(s, "kri_137", mine(s, tx, ty, 30)[0], t.at, "kri_137"));
      return true;
    }
    case "Trigger_Crystal_Lorelei_Entfuehrung": {
      const g = mine(s, tx, ty, CRYSTAL.siren.near)[0];
      if (!g) return true;
      drop(s, t);
      storyFog(s, t.kind, ...placeOf(s, t));
      if (C.siren && !C.siren.gone) (C.siren.from = s.tick), (C.siren.next = s.tick + 2 * TICKS_PER_S), (C.siren.calls = 0);
      ev.push(play(s, "kri_140", g, t.at, "kri_144"));
      return true;
    }
    case "Trigger_fog_remover_brains": {
      if (!mine(s, tx, ty, 6).length) return true;
      drop(s, t);
      storyFog(s, t.kind, ...placeOf(s, t));
      return true;
    }
    case "Trigger_Brains_139_Betreten": {
      t.next = s.tick + TICKS_PER_S;
      const g = mine(s, tx, ty, 10.5)[0];
      if (!g) return true;
      drop(s, t);
      if (brainsFoe(s)) return true;
      storyFog(s, t.kind, ...placeOf(s, t));
      ev.push(play(s, "Brains_139_Betreten", g, t.at, "brains"));
      // Gone with the trigger once its scene has run (destroy_overload): the machine room's collision boxes (the
      // Info_Coll_o within 10 of 34 to its left), so the player may build there; and the Brains' computer sets up no
      // box again (clan.ts ClanAi.noPlace: its DontPlaceArea, whose test refuses every place).
      const gone = sceneryNear(s, "Info_Coll_o", tx - 34, ty, t.z ?? 0, 10);
      if (gone.length) s.scenery = s.scenery!.filter((x) => !gone.includes(x));
      const owner = brains(s);
      const clan = owner !== undefined ? s.clans[owner - CLAN0] : undefined;
      if (clan) clanAi(clan).noPlace = true;
      return true;
    }
    case "Trigger_Crystal_Brains_Erfindung": {
      // A workshop of the player's set up before the Brains: any but a disco is waved off (brains_erfindung_a_145),
      // a disco is what they wanted: it is theirs, and they are friends for it (brains_erfindung_b_146).
      t.next = s.tick + CRYSTAL.invention.every * TICKS_PER_S;
      const M = (C.machine ??= { x: tx, y: ty, z: 0 });
      const b = s.buildings.find((x) => x.owner === 0 && x.built && !x.pack && Math.hypot(x.x + x.w / 2 - tx, x.y + 0.5 - ty) <= CRYSTAL.invention.near && !M.seen?.includes(x.id) && x.kind in WORKSHOPS);
      if (!b) return true;
      (M.seen ??= []).push(b.id);
      const g = mine(s, tx, ty, 20)[0];
      storyFog(s, t.kind, ...placeOf(s, t));
      if (b.kind !== "Disco") return ev.push(play(s, "brains_erfindung_a_145", g, t.at, "brains")), true;
      drop(s, t);
      happen(s, "Brains_Disko_aufgebaut");
      const owner = brains(s);
      if (owner !== undefined) b.owner = owner;
      ev.push(play(s, "brains_erfindung_b_146", g, t.at, "brains"));
      return true;
    }
  }
  return false;
}

/** What the Brains count as an invention shown to them (obj_query -type production). */
const WORKSHOPS: Record<string, true> = { Disco: true, Bowlingbahn: true, Fitnessstudio: true, Theater: true, Bar: true, Schleiferei: true, Kristallschmiede: true, Waffenfabrik: true, Labor: true, Krankenhaus: true, Tempel: true, Dreherei: true, Dampfhammer: true, Hochofen: true, Schmiede: true, Schmelze: true, Waffenschmiede: true, Tischlerei: true, Schreinerei: true, Saegewerk: true, Steinmetz: true, Hauklotz: true, Feuerstelle: true, Brauerei: true, Mittelalterkueche: true, Industriekueche: true, Luxuskueche: true, Farm: true, Pilzfarm: true, Schule: true };

/** The ring taken off the Brains' machine (Brainmaschine evt_timer_update). */
function ringTaken(s: State, C: Crystal, ev: Event[]) {
  const M = C.machine!;
  M.stolen = true;
  happen(s, "Brains_Ring_gestohlen");
  for (const g of s.gnomes) if (g.cloak && near(s, g.at, M.x, M.y, CRYSTAL.machine.uncloak)) g.cloak = undefined;
  // (loese_fenris_aus, whatever the machine did: Fenris at his map hears of it, after brains_hebel_b_148 where that plays.)
  wakeInterlude(s, "Trigger_Fenris_144a", M.x, M.y, M.off ? undefined : "brains_hebel_b_148");
  if (M.off) return;
  // The machine still ran: its wheel bursts, the giant hamster is loose and the Brains are enemies (brains_hebel_b_148:
  // `[Actor 2] destroy`, get_angry), disco or not; they show no more inventions.
  s.story.triggers = s.story.triggers.filter((t) => t.kind !== "Trigger_Crystal_Brains_Erfindung");
  const W = C.wheel;
  if (W) {
    W.broken = true;
    // Its giant hamster loose where it ran (Riesenlaufrad destroy → Riesenhamster free).
    if (W.hamster) {
      W.hamster = undefined;
      const at = tileOf(s, W.x, W.y);
      addCreature(s, "Riesenhamster", at, W.x - Math.floor(W.x));
    }
  }
  const tile = tileOf(s, M.x, M.y);
  storyFog(s, "Brainmaschine", M.x, M.y);
  ev.push(play(s, "brains_hebel_b_148", mine(s, M.x, M.y, 30)[0], tile, "brains"));
  const owner = brains(s);
  if (owner !== undefined && !atWar(s, 0, owner)) declareWar(s, owner, 0, tile, ev);
}

/** Once a second: the lasers, the siren's calls, the machine's ring. */
export function crystalTick(s: State, ev: Event[], stop: (g: Gnome) => void) {
  const C = s.story.crystal;
  if (!C || s.tick % TICKS_PER_S) return;
  // The machine's ring: lying on it until somebody takes it.
  const M = C.machine;
  if (M && !M.stolen && s.tick > TICKS_PER_S) {
    const there = s.items.some((i) => i.kind === "Ring_Der_Magie" && Math.hypot((i.at % s.w) + i.dx - M.x, Math.floor(i.at / s.w) + 0.5 - M.y) <= CRYSTAL.machine.ring);
    if (!there) ringTaken(s, C, ev);
  }
  const L = C.siren;
  if (C.reflectors?.length || C.collector) {
    const hit = lasers(s, C);
    if (hit.includes("Laserraetseltuer")) for (const d of s.doors ?? []) if (d.cls === "Laserraetseltuer" && !d.broken) (d.broken = true), (d.open = true);
    if (hit.includes("Lorelei") && L && !L.gone) sirenFalls(s, C, ev);
  }
  if (L && !L.gone && L.next !== undefined && s.tick >= L.next) {
    abduct(s, C, stop);
    const S = CRYSTAL.siren;
    L.next = s.tick + (L.calls ? S.every : S.first) * TICKS_PER_S;
    L.calls = (L.calls ?? 0) + 1;
  }
}

/** How far a crystal world's creature looks (CREATURE's scan), for the wuker's ways it shares (creatures.ts). */
export const scanOf = (kind: keyof typeof CREATURE) => CREATURE[kind].scan;
