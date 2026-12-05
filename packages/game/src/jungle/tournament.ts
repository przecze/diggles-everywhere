// Odin's tournament (classes/story/Trigger_Tournament.tcl): the Introduction's second half, after the elf's lessons, or
// New game → the tournament alone (GameScripts/single_Tournament.tcl: Trigger_Tutorial set_tournament). The same
// machine as the lessons (intro.ts: a list of possibilities checked once a second, each branch queueing its tasks and
// naming what it checks next), with this table: the four gnomes judged, the best two of each gender down the lanes
// against the Voodoos and the Knockers (the Brains fall asleep at their standard), the shaft that leads nowhere, the
// fireplace in the cave below, the mushrooms carried to the world's brewery and a keg brewed, the door the brewery's
// lever opens for a moment, the golden hamster the Knocker snatches, the chase up the crystal ladder and the sword
// fight on the tribune (tourn_2100 .. 2160, sequences/Oberwelt). Then the campaign.
//
// The template's things the trigger looks for (its standards, the tribune, the hamster, the fog removers, the lanes'
// ends, the colony's stand-ins) are noted from the level at the start (tourPlaces); the brewery, its fireplace and
// the crystal ladder are the world's buildings (state.ts: owner −1 → WORLD_OWNER) until the trigger hands them over.
import { TICKS_PER_S, invSlots, learn, learnFight } from "./data.ts";
import { type Building, type Gnome, type State, CLAN0, WORLD_OWNER, addGnome, at, hourOf, random, sceneryNear, side } from "./state.ts";
import { openDoor } from "./doors.ts";
import { fogRemover } from "./fog.ts";
import type { LevelObject } from "../world/level.ts";
import { type Branch, type Fx, type Intro, type P3, TASK_OF, buildingAt, clear, dist, elf, floorTile, gnome, openAt, placeAt, placeGnome, push, say, screen, ticker, within } from "./intro.ts";

/** The tournament's places and what its branches keep (the trigger's globals). */
export interface Tour {
  /** The five lane standards nearest the trigger (Dummy_Obw_standarte_a..e within 100, nearest first: standarte0..4):
   * the colony's lanes are the first two, then the Brains', the Voodoos', the Knockers'. */
  std: P3[];
  /** The tribune (Dummy_Obw_tribuene) and the king on it (Koenig): the fight's place. */
  tribune: P3;
  king: P3;
  /** The golden hamster (Dummy_Obw_goldhamster) in its trophy cave; null once the thief has it (tourn_2140), on the
   * tribune from tourn_2150 on (its endpos: the king's x, y 30.5, depth 9). */
  hamster: P3 | null;
  /** The crystal ladder up from the trophy cave (Leiter_Kristall within 5 of the hamster + 6.5 across). */
  ladder: P3 | null;
  /** The template's FogRemovers (the brewery's, the ladder's). */
  fogs: [number, number][];
  /** The clans' lanes' ends (Trigger_Tourn_digend): the clan, the place. */
  ends: { seat: number; x: number; y: number }[];
  /** The colony's stand-ins (PseudoZwerg of owner 0: Louise, Erik, Fiona), gnomes only for the tournament alone. */
  stand: { x: number; y: number; female: boolean; name?: string }[];
  /** The first lane's watch point (comp_val: standarte1 + 3.5 down) and the second's (othervar: standarte0 + 1.5). */
  comp?: [number, number];
  other?: [number, number];
  /** The place a gnome is to reach now (comp_val: the fireplace, then the hamster). */
  goal?: [number, number];
  /** What the branches found: the cave's fireplace, the world's brewery, its lever and the door behind it, the gnome
   * sent after the thief and the ladder's top it is to reach (walktarget), Knock. */
  fire?: number;
  brewery?: number;
  lever?: number;
  door1?: number;
  chaser?: number;
  top?: [number, number];
  knock?: number;
  /** When the lanes' ends looked last (Trigger_Tourn_digend: every 5 s). */
  endLook?: number;
  /** Where the golden hamster is once a scene that moves it is over (its own, summoned and carried, shows meanwhile;
   * tourn_2140's `del` takes the cave's from the picture where it says). */
  after?: { seq: string; hamster: P3 | null; at: number };
}

export const TOUR = {
  /** Trigger_Tutorial self_destroy: the tournament's trigger looks first 2 s after it is made (evt_timer0). */
  timer0: 2,
  /** evt_timer0: every gnome's working time from the hour now, 9 hours long. */
  shift: 9,
  /** park_gnomes: the third and fourth gnome by standarte1, asleep behind the stands (+{-18.42 0 -9}, each next 0.3
   * across and 1 nearer). */
  park: [-18.42, -9] as const,
  /** park_gnomes: the chance of the sunglasses on the first of the two to get them (`!$brille && rand() < 0.05`). */
  shades: 0.05,
  /** braintimer: the Brains fall asleep after this many looks with nothing else (wait_increase > 50). */
  braintimer: 50,
  /** The lanes' ends: a clan's gnome within 2 sets it off, every one of its own within 13 is gone (del_everything). */
  end: { look: 5, reach: 2, range: 13 },
  /** The Knocker's sword fight: both at 0.1 with the sword (tourn_2150 set_attrib exp_F_Sword 0.1); over below 0.66. */
  sword: 0.1,
  hurt: 0.66,
};

const T = (sec: number) => Math.round(sec * TICKS_PER_S);
/** The colony's gnomes and the clans' (the template's owners 1 Voodoo, 2 Knockers, 3 Brains: CLAN0 + owner − 1). */
const VOODOO = CLAN0;
const KNOCKERS = CLAN0 + 1;
const BRAINS = CLAN0 + 2;
const STANDARDS = /^Dummy_Obw_standarte_[a-e]$/;

// ---- the start --------------------------------------------------------------------------------------------------------

/** The template's things the trigger looks for, from the level's objects (in our tiles), round the trigger's place. */
export function tourPlaces(objects: LevelObject[], pos: P3): Tour {
  const p3 = (o: LevelObject): P3 => [o.x, o.y, o.z];
  const from = (o: { x: number; y: number }, p: { 0: number; 1: number }) => Math.hypot(o.x - p[0], o.y - p[1]);
  const std = objects
    .filter((o) => STANDARDS.test(o.cls) && from(o, pos) <= 100)
    .sort((a, b) => from(a, pos) - from(b, pos))
    .slice(0, 5)
    .map(p3);
  const one = (cls: string) => objects.find((o) => o.cls === cls);
  const tribune = one("Dummy_Obw_tribuene");
  const king = one("Koenig");
  const hamster = one("Dummy_Obw_goldhamster");
  // (`obj_query $hamster -class Leiter_Kristall -pos <hamster + {6.5 0 4}> -range 5`.)
  const foot = hamster ? [hamster.x + 6.5, hamster.y] : null;
  const ladder = foot ? objects.filter((o) => o.cls === "Leiter_Kristall" && from(o, foot as [number, number]) <= 5).sort((a, b) => from(a, foot as [number, number]) - from(b, foot as [number, number]))[0] : undefined;
  return {
    std,
    tribune: tribune ? p3(tribune) : king ? p3(king) : [pos[0], pos[1], pos[2]],
    king: king ? p3(king) : tribune ? p3(tribune) : [pos[0], pos[1], pos[2]],
    hamster: hamster ? p3(hamster) : null,
    ladder: ladder ? p3(ladder) : null,
    fogs: objects.filter((o) => o.cls === "FogRemover").map((o) => [o.x, o.y]),
    ends: objects.filter((o) => o.cls === "Trigger_Tourn_digend" && o.owner).map((o) => ({ seat: CLAN0 + o.owner! - 1, x: o.x, y: o.y })),
    stand: objects.filter((o) => o.cls === "PseudoZwerg" && !o.owner).map((o) => ({ x: o.x, y: o.y, female: !!o.female, ...(o.name ? { name: o.name } : {}) })),
  };
}

/**
 * The tournament begins (Trigger_Tutorial self_destroy: a Trigger_Tournament at the trigger's place, told whether the
 * lessons came first; a standing fireplace of the colony's 42 to the left where it has none at all). Its first look
 * comes 2 s on (evt_timer0), the tournament's lines from Tournament_<locale>.txt in the voice file Clip2125 (soundfile_open Clip2125).
 */
export function tourBegin(s: State, t: Intro, lessons: boolean) {
  t.stage = "tournament";
  t.check = [];
  t.ticker = [];
  t.waitLine = undefined;
  t.fixing = undefined;
  t.until = s.tick;
  t.voice = "Clip2125";
  t.elf = { ...t.elf, hidden: true, line: undefined, screen: null };
  t.q = [{ k: "wait", s: TOUR.timer0 }, { k: "do", fx: "timer0", a: lessons ? [1] : [] }];
  const fire = s.buildings.some((b) => b.owner === 0 && b.kind === "Feuerstelle") || s.items.some((i) => i.holds === "Feuerstelle" && (i.owner ?? 0) === 0) || s.gnomes.some((g) => g.owner === 0 && (g.inv.some((h) => h.holds === "Feuerstelle") || g.box?.holds === "Feuerstelle"));
  if (!fire) standing(s, "Feuerstelle", 0, t.pos[0] - 42, t.pos[1]);
}

/** A standing building put where a script puts it (new <class>, set_owner, set_boxed false): on the floor there. */
function standing(s: State, kind: "Feuerstelle", owner: number, x: number, y: number): Building | null {
  const tile = floorTile(s, x, y);
  if (tile < 0) return null;
  const w = 2;
  const b: Building = { id: s.nextId++, owner, kind, x: Math.max(0, Math.round(x - w / 2)), y: Math.floor(tile / s.w), w, built: true, progress: 0, box: 0, pack: false, have: {}, slots: {}, order: null, work: 0, worker: 0, sleeper: 0 };
  s.buildings.push(b);
  return b;
}

// ---- the game's things the tournament asks about ------------------------------------------------------------------------

const near = (s: State, g: { at: number; dx: number }, p: readonly [number, number] | P3) => dist(s, g, p[0], p[1]);
/** The gnomes of an owner within a range of a place, nearest first (obj_query -class Zwerg -owner -range, its order). */
const nearest = (s: State, owner: number | ((g: Gnome) => boolean), p: readonly [number, number] | P3, r: number) =>
  s.gnomes
    .filter((g) => (typeof owner === "number" ? g.owner === owner : owner(g)) && g.hp > 0 && near(s, g, p) <= r)
    .sort((a, b) => near(s, a, p) - near(s, b, p));
const building = (s: State, id: number | undefined) => (id ? s.buildings.find((b) => b.id === id) : undefined);
const placeOf = (s: State, g: Gnome): [number, number] => placeAt(s, g.at, g.dx);
/** A ticker line now (task_to_ticker called by the branch itself, not queued). */
const tick = (t: Intro, id: string) => void (t.ticker.includes(id) || t.ticker.push(id));
/** A fog remover of the template's near a place lifts the fog round itself for good (call_method $fr fog_remove 0 x y). */
function lift(s: State, tour: Tour, p: [number, number], r: number, sx: number, sy: number) {
  const fr = tour.fogs.filter((f) => Math.hypot(f[0] - p[0], f[1] - p[1]) <= r).sort((a, b) => Math.hypot(a[0] - p[0], a[1] - p[1]) - Math.hypot(b[0] - p[0], b[1] - p[1]))[0];
  if (fr) fogRemover(s, fr[0], fr[1], sx, sy);
}
/** Gone from the world (del): what they had claimed is free again. */
function remove(s: State, gone: Gnome[]) {
  if (!gone.length) return;
  const ids = new Set(gone.map((g) => g.id));
  s.gnomes = s.gnomes.filter((g) => !ids.has(g.id));
  for (const i of s.items) if (ids.has(i.claim)) i.claim = 0;
  for (const m of s.mushrooms) if (ids.has(m.claim)) m.claim = 0;
  for (const b of s.buildings) {
    if (ids.has(b.worker)) b.worker = 0;
    if (ids.has(b.sleeper)) b.sleeper = 0;
    if (b.guests) b.guests = b.guests.map((x) => (ids.has(x) ? 0 : x));
  }
  for (const g of s.gnomes) if (g.job && "gnome" in g.job && ids.has(g.job.gnome)) (g.job = null), (g.path = []), (g.busy = 0);
}
/** set_diplomacy a b enemy: war both ways, without a word (no declare_war). */
function enemies(s: State, a: number, b: number) {
  const x = side(s, a);
  const y = side(s, b);
  if (!x || !y) return;
  if (!x.war?.includes(b)) (x.war ??= []).push(b);
  if (!y.war?.includes(a)) (y.war ??= []).push(a);
}
/** The stems and caps carried (obj_query -class {Pilzstamm Pilzhut} -flagpos contained: in anyone's inventory). */
const carried = (s: State) => s.gnomes.reduce((n, g) => n + g.inv.filter((h) => h.kind === "Pilzstamm" || h.kind === "Pilzhut").length + (g.carry === "Pilzstamm" || g.carry === "Pilzhut" ? 1 : 0), 0);
/** A basket lying within 50 of the brewery (-class Holzkiepe -range 50 -flagneg contained). */
const basket = (s: State, t: Intro) => {
  const b = building(s, t.tour?.brewery);
  return !!b && s.items.some((i) => i.kind === "Holzkiepe" && within(s, i.at, i.dx, buildingAt(b), 50));
};
/** The things lying before the brewery (-boundingbox {-15 -1 -10 10 1 10}: 15 to its left, 10 to its right). */
const before = (s: State, t: Intro, kind: string) => {
  const b = building(s, t.tour?.brewery);
  if (!b) return 0;
  const [bx, by] = buildingAt(b);
  return s.items.filter((i) => {
    if (i.kind !== kind) return false;
    const [x, y] = placeAt(s, i.at, i.dx);
    return x - bx >= -15 && x - bx <= 10 && Math.abs(y - by) <= 1;
  }).length;
};
const scene = (t: Intro, seq: string, p: readonly [number, number] | P3, r: number, owner?: number, more: { any?: true; cast?: number[] } = {}) =>
  void t.scenes.push({ seq, x: p[0], y: p[1], r, ...(owner !== undefined ? { owner } : {}), ...more });

// ---- the changes to the game -------------------------------------------------------------------------------------------

export const TOUR_FX: Record<string, Fx> = {
  /** evt_timer0: every gnome works from the hour now for 9 hours and has no children (disable_reprod); the stand-ins
   * come to life: the clans' always, the colony's only without the lessons (after them they are deleted: the lessons'
   * own Louise, Erik and Fiona are there). */
  timer0: (s, t, a) => {
    const tour = t.tour;
    const shift = () => ({ start: Math.floor(hourOf(s)) % 12, len: TOUR.shift });
    for (const g of s.gnomes) Object.assign(g, { shift: shift(), barren: true });
    for (const w of s.story.waiting ?? []) Object.assign(addGnome(s, w.owner, w.at, w.dx, w.female), { shift: shift(), barren: true });
    s.story.waiting = [];
    if (!a[0] && tour) {
      for (const p of tour.stand) {
        const tile = floorTile(s, p.x, p.y);
        if (tile < 0) continue;
        const g = addGnome(s, 0, tile, Math.min(0.95, Math.max(0.05, p.x - Math.floor(p.x))), p.female);
        Object.assign(g, { female: p.female, ...(p.name ? { name: p.name } : {}), shift: shift(), barren: true });
      }
    }
    t.check = ["truereturn"];
  },
  /** park_gnomes: the third and fourth of the colony's by standarte1 out of play, asleep on the floor behind the stands
   * (worktime 0 0, set_activegameplay 0, schlafen_boden_loop, turned 1.3), a grilled mushroom in the pockets of each;
   * dressed for the night: the plain cap for whatever it wore (`link_obj $cmr; del $cmr`, then Dummy_Muetze_a for a
   * man, _b for a woman, on link point 4), the eyes shut (set_textureanimation $g 4 9) or, for at most one of the two
   * and one time in twenty, sunglasses (`!$brille && rand() < 0.05`: 11), and snoring (particle 4, the "Z"). */
  park: (s, t) => {
    const p = t.tour?.std[1];
    if (!p) return;
    const two = nearest(s, 0, p, 200).slice(2, 4);
    let x = p[0] + TOUR.park[0];
    let z = p[2] + TOUR.park[1];
    let shades = false;
    for (const g of two) {
      placeGnome(s, g, x, p[1]);
      const eyes = !shades && random(s) < TOUR.shades ? ((shades = true), 11) : 9;
      Object.assign(g, { shift: { start: 0, len: 0 }, out: { clip: "schlafen_boden_loop", rot: 1.3, z, eyes, snore: true }, hat: "", hatting: null });
      if (g.inv.length < invSlots(g.inv)) g.inv.push({ id: s.nextId++, kind: "Grillpilz" });
      x += 0.3;
      z += 1;
    }
  },
};

// ---- the tournament (Trigger_Tournament's branches) ----------------------------------------------------------------------

export const TOURNAMENT: Record<string, Branch> = {
  // truereturn: the four gnomes noted; the colony's brewery the world's (none should be the colony's here); the paddock
  // gates open for good; the tunnel and the first cave may be dug; the fireplace's every slot and packing held back.
  truereturn: {
    when: "always",
    then: (s, t) => {
      t.g = nearest(s, 0, t.pos, 200).slice(0, 4).map((g) => g.id);
      while (t.g.length < 4) t.g.push(0);
      for (const b of s.buildings) if (b.owner === 0 && b.kind === "Brauerei") b.owner = WORLD_OWNER;
      for (const d of s.doors ?? []) if (d.cls === "Zauntor_a" && within(s, d.at, d.dx, [t.pos[0], t.pos[1]], 30)) openDoor(s, d);
      t.noDig = t.noDig.filter((n) => n > 1);
      t.noSlot = [...new Set([...t.noSlot, 0, 1, 2, 3, 4, 5, 31])];
      t.check = ["truereturn."];
    },
  },
  "truereturn.": { when: "always", then: (_s, t) => void (t.check = [".truereturn."]) },
  // .truereturn.: the four judged (health² × nutrition × alertness × mood + 3 × the stone, wood, food and twice the
  // fight experience); the best two (of either gender: a second of the first's gender goes last) race, the others
  // watch (tourn_2100, its actors preset in that order); the two that watch are parked behind the stands; the lanes'
  // watch points; a fog lifter down the first lane's shaft (standarte0 + {1 22}: 2 by 18, no sight: its whole box).
  ".truereturn.": {
    when: "always",
    then: (s, t) => {
      const tour = t.tour;
      if (!tour || tour.std.length < 3) return void (t.check = ["gnomedied"]);
      const v = (g: Gnome) => g.hp * g.hp * g.nutrition * g.alertness * g.mood + 3 * ((g.xp.Stein ?? 0) + (g.xp.Holz ?? 0) + (g.xp.Nahrung ?? 0) + 2 * (g.xp.Kampf ?? 0));
      const cast = t.g
        .map((id) => gnome(s, id))
        .filter((g): g is Gnome => !!g)
        .sort((a, b) => v(b) - v(a));
      if (cast.length > 1 && cast[0].female === cast[1].female) cast.push(...cast.splice(1, 1));
      const [s0, s1] = tour.std;
      scene(t, "tourn_2100", s1, 0, undefined, { any: true, cast: cast.map((g) => g.id) });
      t.check = ["gnomedied", "braintimer", "tunneldigged1", "tunneldigged2"];
      push(t, { k: "wait", s: 2 }, ticker("2101a"), { k: "do", fx: "park" });
      tour.comp = [s1[0], s1[1] + 3.5];
      tour.other = [s0[0], s0[1] + 1.5];
      (s.story.lifts ??= []).push({ x: s0[0] + 1, y: s0[1] + 22, pre: 2, xr: 2, yr: 18, sight: 0, repeat: -1, owner: 0 });
    },
  },
  // gnomedied: one of the four is gone: the game is lost.
  gnomedied: {
    when: "died",
    then: (_s, t) => {
      push(t, clear, { k: "view", lock: true }, elf({ anim: "verzweifeln", wait: 5, exact: true }), { k: "do", fx: "slots" }, { k: "do", fx: "lost" });
      t.check = [];
    },
  },
  // braintimer: nothing happened for 50 looks: the Brains, idle at their standard, put their heads together and fall
  // over (tourn_2120: an air hammer goes off), out of the tournament, their eyes shut (tourStaged).
  braintimer: {
    when: (_s, t) => t.waits > TOUR.braintimer,
    then: (_s, t) => {
      scene(t, "tourn_2120", t.tour!.std[2], 5, BRAINS);
      t.check = ["gnomedied", "tunneldigged1", "tunneldigged2"];
      push(t, { k: "wait", s: 2 });
    },
  },
  // tunneldigged1: the first lane dug 3.5 down: the elf, at the lane, says it leads nowhere (tourn_2110); dig somewhere
  // else, and on to the fireplace in the cave below.
  tunneldigged1: {
    when: (s, t) => !!t.tour?.comp && openAt(s, t.tour.comp[0], t.tour.comp[1]),
    then: (_s, t) => {
      t.ticker = [];
      scene(t, "tourn_2110", t.tour!.std[1], 5, 0);
      t.check = ["gnomedied", "tunneldigged1.", "objectreached"];
    },
  },
  "tunneldigged1.": {
    when: (s, t) => !!t.tour?.comp && openAt(s, t.tour.comp[0], t.tour.comp[1]),
    then: (s, t) => {
      const tour = t.tour!;
      tick(t, "2101b");
      // (`elf move`, at once and not waited for; the scene she is in hides her at its end, so she stays out of sight.)
      const s0 = tour.std[0];
      t.elf.at = [s0[0] - 1, s0[1] - 1, s0[2] + 5];
      t.elf.screen = null;
      t.elf.go = { n: ++t.n, how: "move" };
      goalFire(s, t);
      t.check = ["gnomedied", "objectreached"];
    },
  },
  // tunneldigged2: the second lane dug 1.5 down (the shaft under it goes down to the cave): on to the fireplace.
  tunneldigged2: {
    when: (s, t) => !!t.tour?.other && openAt(s, t.tour.other[0], t.tour.other[1]),
    then: (s, t) => {
      goalFire(s, t);
      t.check = ["gnomedied", "objectreached"];
    },
  },
  // objectreached: a gnome of the colony within 10 of the cave's fireplace: it is the colony's; the clans have gone on
  // (their gnomes deleted); the world's brewery and its lever (a hold of none for now); the brewery's scene (tourn_2125:
  // the Voodoos show how the mushrooms go to the brewery), the fog over the brewery's cave lifted, the brewery the
  // colony's.
  objectreached: {
    when: (s, t) => !!t.tour?.goal && nearest(s, 0, t.tour.goal, 10).length > 0,
    then: (s, t) => {
      const tour = t.tour!;
      t.ticker = [];
      const fire = building(s, tour.fire);
      if (fire) fire.owner = 0;
      remove(
        s,
        s.gnomes.filter((g) => g.owner >= VOODOO && g.owner <= BRAINS),
      );
      const from = (b: Building) => Math.hypot(buildingAt(b)[0] - t.pos[0], buildingAt(b)[1] - t.pos[1]);
      const brewery = s.buildings.filter((b) => b.owner === WORLD_OWNER && b.kind === "Brauerei").sort((a, b) => from(a) - from(b))[0];
      tour.brewery = brewery?.id;
      const bp = brewery ? buildingAt(brewery) : null;
      const lever = bp ? (s.switches ?? []).filter((w) => w.cls === "Schalter_hebel_holz_up" && within(s, w.at, w.dx, bp, 15)).sort((a, b) => dist(s, a, bp[0], bp[1]) - dist(s, b, bp[0], bp[1]))[0] : undefined;
      if (lever) Object.assign(lever, { mode: "hold", hold: 0 }), (tour.lever = lever.id);
      const by = tour.goal ? nearest(s, 0, tour.goal, 100)[0] : undefined;
      if (by) scene(t, "tourn_2125", placeOf(s, by), 100, 0);
      if (bp) lift(s, tour, bp, 30, 30, 4);
      if (brewery) brewery.owner = 0;
      push(t, ticker("2101c"));
      t.check = ["gnomedied", "itemstransported", "takenpannier", "takewheelbarrow"];
    },
  },
  // takewheelbarrow: more than two stems and caps carried by hand while a basket lies near: the elf scolds.
  takewheelbarrow: {
    when: (s, t) => carried(s) > 2 && basket(s, t),
    then: (_s, t) => {
      push(t, { k: "voice", file: "Clip2125" }, screen(200, 200), elf({ wait: 1 }), say("2125c", "warnen"), say("2125d", "verzweifeln"));
      t.check = ["gnomedied", "itemstransported"];
    },
  },
  takenpannier: {
    when: (s, t) => carried(s) > 2 && !basket(s, t),
    then: (_s, t) => void (t.check = ["gnomedied", "itemstransported"]),
  },
  // itemstransported: more than 3 stems and 7 caps lying before the brewery: beer may be brewed (prodslot_override
  // normal 0); one keg is the task, then through the door.
  itemstransported: {
    when: (s, t) => before(s, t, "Pilzstamm") > 3 && before(s, t, "Pilzhut") > 7,
    then: (_s, t) => {
      t.ticker = [];
      t.noSlot = t.noSlot.filter((n) => n !== 0);
      push(t, screen(-200, 300), elf({ wait: 1 }), say("2130a", "verzweifeln"), say("2130b", "auffordern"), ticker("2101d"));
      t.check = ["gnomedied", "brewing"];
    },
  },
  // brewing: beer ordered at the brewery and a gnome of the colony at work within 30 of it: the scene of the brewing
  // (tourn_2135).
  brewing: {
    when: (s, t) => {
      const b = building(s, t.tour?.brewery);
      if (!b || !b.slots.Bier) return false;
      return nearest(s, 0, buildingAt(b), 30).some((g) => !!g.job && TASK_OF[g.job.j] === "work");
    },
    then: (s, t) => {
      const b = building(s, t.tour?.brewery)!;
      const by = nearest(s, 0, buildingAt(b), 100)[0];
      scene(t, "tourn_2135", by ? placeOf(s, by) : buildingAt(b), 100, 0);
      t.check = ["gnomedied", "brewedenough"];
    },
  },
  // brewedenough: two kegs lying by the brewery: its lever now opens the door behind it for half a second (and its
  // clips) and springs back after 2 (set_switchmode "hold 2", set_actiononpress oeffnen ... 0.5): one gnome on the
  // lever, another through the door (tourn_2138: the Voodoos show how, a Knocker runs into it); on to the hamster.
  brewedenough: {
    when: (s, t) => {
      const b = building(s, t.tour?.brewery);
      return !!b && s.items.filter((i) => i.kind === "Bier" && within(s, i.at, i.dx, buildingAt(b), 15)).length > 1;
    },
    then: (s, t) => {
      const tour = t.tour!;
      t.ticker = [];
      const lever = (s.switches ?? []).find((w) => w.id === tour.lever);
      if (lever) {
        const lp = placeAt(s, lever.at, lever.dx);
        const door1 = (s.doors ?? []).filter((d) => d.cls === "Tuer_kaserne" && within(s, d.at, d.dx, lp, 15)).sort((a, b) => dist(s, a, lp[0], lp[1]) - dist(s, b, lp[0], lp[1]))[0];
        tour.door1 = door1?.id;
        Object.assign(lever, { mode: "hold", hold: 2, ...(door1 ? { ops: [["open", door1.id, 0.5]] } : {}) });
      }
      const b = building(s, tour.brewery);
      if (b) scene(t, "tourn_2138", buildingAt(b), 15, 0);
      t.check = ["gnomedied", "objectreached."];
      push(t, ticker("2101e"));
      tour.goal = tour.hamster ? [tour.hamster[0], tour.hamster[1]] : undefined;
    },
  },
  // objectreached.: a gnome of the colony within 10 of the golden hamster: a Knocker snatches it and is off up the
  // crystal ladder (tourn_2140); the gnome nearest the ladder is to go after him, 6 up the ladder.
  "objectreached.": {
    when: (s, t) => !!t.tour?.goal && nearest(s, 0, t.tour.goal, 10).length > 0,
    then: (s, t) => {
      const tour = t.tour!;
      t.ticker = [];
      scene(t, "tourn_2140", tour.goal!, 15, 0);
      // (The two levers near get `set_var 2 5`, which nothing of switcher.tcl reads.)
      const foot = tour.ladder ?? [tour.goal![0] + 6.5, tour.goal![1], 0];
      tour.top = [foot[0], foot[1] - 6];
      const chaser = nearest(s, 0, foot, 50)[0] ?? nearest(s, (g) => g.owner === 0 && !g.out, foot, Infinity)[0];
      tour.chaser = chaser?.id;
      push(t, ticker("2101f"));
      t.check = ["gnomedied", "onladdertop"];
    },
  },
  // onladdertop: the chaser 6 up the ladder: the fog up the shaft lifted (5 by 40), the Knockers the colony's enemies,
  // and on the tribune the thief turns with a sword (tourn_2150).
  onladdertop: {
    when: (s, t) => {
      const g = gnome(s, t.tour?.chaser ?? 0);
      return !!g && !!t.tour?.top && near(s, g, t.tour.top) < 2;
    },
    then: (s, t) => {
      const tour = t.tour!;
      t.ticker = [];
      const g = gnome(s, tour.chaser!)!;
      const p = placeOf(s, g);
      lift(s, tour, p, 30, 5, 40);
      enemies(s, 0, KNOCKERS);
      push(t, ticker("2101g"));
      // (send_trigger "Trigger_Tournament_Thief_Fight": no such trigger.)
      scene(t, "tourn_2150", p, 15, 0);
      t.check = ["gnomedied", "gnomeneartodeath"];
    },
  },
  // gnomeneartodeath: one of the two nearest the tribune (the colony's or a Knocker) hurt below 0.66: the Knocker's
  // sword breaks, he is off (tourn_2160); then the campaign.
  gnomeneartodeath: {
    when: (s, t) => {
      const tr = t.tour?.tribune;
      return !!tr && nearest(s, (g) => g.owner === 0 || g.owner === KNOCKERS, tr, 30).slice(0, 2).some((g) => g.hp < TOUR.hurt);
    },
    then: (s, t) => {
      const tr = t.tour!.tribune;
      t.ticker = [];
      const by = nearest(s, 0, tr, 32)[0];
      scene(t, "tourn_2160", by ? placeOf(s, by) : tr, 20, 0);
      t.check = ["noseqexist"];
    },
  },
  // noseqexist: no tournament scene left to come or on show: the held slots back, and 5 s on the campaign.
  noseqexist: {
    when: (s, t) => !t.scenes.some((x) => x.seq.startsWith("tourn_")) && !s.scenes?.on.some((x) => x.seq.startsWith("tourn_")),
    then: (_s, t) => {
      t.noSlot = [];
      push(t, { k: "wait", s: 5 }, { k: "do", fx: "done" });
      t.check = [];
    },
  },
};

/** comp_val: the fireplace nearest standarte1 within 50 (the cave's: the world's), the place to reach. */
function goalFire(s: State, t: Intro) {
  const tour = t.tour!;
  const s1 = tour.std[1];
  const from = (b: Building) => Math.hypot(buildingAt(b)[0] - s1[0], buildingAt(b)[1] - s1[1]);
  const fire = s.buildings.filter((b) => b.kind === "Feuerstelle" && from(b) <= 50).sort((a, b) => from(a) - from(b))[0];
  tour.fire = fire?.id;
  tour.goal = fire ? buildingAt(fire) : undefined;
}

// ---- what the scenes leave (their `+` lines, which run skipped or not) ----------------------------------------------------

/**
 * A tournament scene set off at a place by these actors (its first who set it off, then the others there; tourn_2100's
 * preset): what it leaves in the game.
 */
export function tourStaged(s: State, t: Intro, seq: string, x: number, y: number, cast: number[] = []) {
  const tour = t.tour;
  if (!tour) return;
  const actor = (k: number) => gnome(s, cast[k] ?? 0);
  switch (seq) {
    case "tourn_2100": {
      // The clans' two each (sq_actor find Zwerg 100 2 <owner>), the Knockers learnt in stone (+0.5) and beamed beside
      // where they stood (−1 3 nearer, +1 2 nearer), their lanes marked (x 205..206, the Voodoos' 197..198, rows 31..41)
      // and dug; the Brains held where they stand (set_sequenceactive, no task).
      const two = (owner: number) => nearest(s, owner, [x, y], 100).slice(0, 2);
      const beside = (g: Gnome, k: number) => {
        const [gx, gy] = placeOf(s, g);
        placeGnome(s, g, gx + (k ? 1 : -1), gy);
      };
      two(KNOCKERS).forEach((g, k) => (learn(g.xp, "Stein", 0.5), beside(g, k)));
      two(VOODOO).forEach((g, k) => beside(g, k));
      for (const g of two(BRAINS)) g.out = { clip: "stand_anim_a" };
      const mark = (owner: number, x0: number) => {
        const p = side(s, owner);
        if (!p) return;
        for (let i = x0; i < x0 + 2; i++) for (let j = 31; j < 42; j++) if (i < s.w && j < s.h && !p.marks.includes(at(s, i, j))) p.marks.push(at(s, i, j));
      };
      mark(KNOCKERS, 205);
      mark(VOODOO, 197);
      // The colony's: the first two at the lane (Position ± 1), the others 33 on (the last 2 deeper).
      const place = [-1, 1, 33, 33];
      place.forEach((dx, k) => {
        const g = actor(k);
        if (g) placeGnome(s, g, x + dx, y);
      });
      // The two collision boxes nearest its first (Info_Coll_c, within 50: the arena's side wall at the front) keep
      // nothing out from then on (`foreach t [obj_query [Actor 0] -class Info_Coll_c -range 50 -limit 2]
      // {set_collision $t 0}`, a `+` line too).
      const first = actor(0);
      if (first) {
        const gone = sceneryNear(s, "Info_Coll_c", ...placeOf(s, first), tour.std[1]?.[2] ?? 10, 50).slice(0, 2);
        if (gone.length) s.scenery = s.scenery!.filter((b) => !gone.includes(b));
      }
      return;
    }
    case "tourn_2120": {
      // The Brains fallen (deadbrain2 = the trigger + {2 0 2} for who set it off, deadbrain1 + {1 0 1} for the other),
      // out of play as they fell (fallen_end_tot from its 10th frame, turned 1.8 and 3.2), their eyes shut (the scene's
      // `+set_textureanimation [Actor n] 4 9`, and the trigger's close_brains_eyes after it).
      const first = actor(0);
      const other = nearest(s, (g) => g.owner === BRAINS && g !== first, [x, y], 10)[0];
      const z = tour.std[2][2];
      if (first) placeGnome(s, first, x + 2, y), (first.out = { clip: "fallen_end_tot", from: 10, rot: 1.8, z: z + 2, eyes: 9 });
      if (other) placeGnome(s, other, x + 1, y), (other.out = { clip: "fallen_end_tot", from: 10, rot: 3.2, z: z + 1, eyes: 9 });
      return;
    }
    case "tourn_2125": {
      // Who set it off and the next of the colony's beside the fireplace (+{3 0 -3}, +{-3 0 -3}).
      const fire = building(s, tour.fire);
      const f = fire ? buildingAt(fire) : [x, y];
      const first = actor(0);
      const other = nearest(s, (g) => g.owner === 0 && g !== first && !g.out, [x, y], 1000)[0];
      if (first) placeGnome(s, first, f[0] + 3, f[1]);
      if (other) placeGnome(s, other, f[0] - 3, f[1]);
      t.elf.hidden = true;
      return;
    }
    case "tourn_2110":
    case "tourn_2135":
    case "tourn_2138":
      t.elf.hidden = true;
      return;
    case "tourn_2140":
      // The Knocker has the hamster (del [Getobjref Dummy_Obw_goldhamster]) and the scene's Knocker goes with it.
      tour.after = { seq, hamster: null, at: s.tick };
      t.elf.hidden = true;
      return;
    case "tourn_2150": {
      // On the tribune (the king's x, y 30.5): Knock, a Knocker with the hamster, beside the chaser; the chaser's
      // pockets emptied, a sword each, both at 0.1 with it; the hamster down on the tribune (endpos, depth 9); Knock
      // attacks (evt_task_attack).
      const tp: P3 = [tour.king[0], 30.5, tour.king[2]];
      const chaser = actor(0);
      const tile = floorTile(s, tp[0] + 2, tp[1]);
      if (tile < 0) return;
      const knock = addGnome(s, KNOCKERS, tile, 0.5, false);
      Object.assign(knock, { name: "Knock", female: false, barren: true });
      tour.knock = knock.id;
      placeGnome(s, knock, tp[0] + 2, tp[1]);
      tour.after = { seq, hamster: [tp[0], tp[1], 9], at: s.tick };
      for (const g of [chaser, knock]) {
        if (!g) continue;
        if (g === chaser) g.inv = [];
        g.inv.push({ id: s.nextId++, kind: "Schwert" });
        const part = (g.xp as unknown as Record<string, number>).F_Sword ?? 0;
        if (part < TOUR.sword) learnFight(g.xp, "F_Sword", TOUR.sword - part);
      }
      if (chaser) {
        placeGnome(s, chaser, tp[0] - 2, tp[1]);
        knock.job = { j: "brawl", gnome: chaser.id, told: true };
      }
      return;
    }
    case "tourn_2160":
      // The sword breaks, Knock walks off (and with the end of the tournament, out of the world).
      remove(
        s,
        s.gnomes.filter((g) => g.id === tour.knock),
      );
      return;
  }
}

/** Trigger_Tourn_digend: a clan's gnome at its lane's end (within 2, looked at every 5 s): every one of its own within 13
 * goes on to the next round, out of the world (the original walks them 3 up first). */
export function tourTick(s: State, t: Intro) {
  const tour = t.tour;
  // (Not the tick it starts: it is on show from the end of this one, rules.ts staged.)
  if (tour?.after && s.tick > tour.after.at && !s.scenes?.on?.some((x) => x.seq === tour.after!.seq)) (tour.hamster = tour.after.hamster), delete tour.after;
  if (!tour?.ends.length || (tour.endLook !== undefined && s.tick - tour.endLook < T(TOUR.end.look))) return;
  tour.endLook = s.tick;
  for (const e of tour.ends) {
    if (!nearest(s, e.seat, [e.x, e.y], TOUR.end.reach).length) continue;
    remove(s, nearest(s, e.seat, [e.x, e.y], TOUR.end.range));
  }
}

