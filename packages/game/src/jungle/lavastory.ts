// The lava world's story up to Fenris's hall (Trigger_Lava.tcl, Lavawelt.tcl Amboss, drache.tcl's dragon mother, and
// the lines of the lava scenes that change the world): the dragon mother's cave and the hammer in its stone, given
// free by her fire for her baby or her egg (lav_175, 175b), or knocked out of it once she is dead (lav_175c); the
// Vampires met (lav_177); the hammer's room seen (lav_183); the fourth ring taken from its cave (lav_300, Fenris told
// of it: fenris_300a); the six rings and the hammer at the anvil, Gleipnir forged (lav_190, 195, 200; Fenris told:
// fenris_200a); and the door to Fenris's hall, which lets none pass without Gleipnir (lav_250 to 253). Fenris himself
// and the end are fenris.ts.
import { BUILDINGS, TICKS_PER_S, invSlots, type ItemKind } from "./data.ts";
import { declareWar } from "./clan.ts";
import { nearestOf, openDoor } from "./doors.ts";
import { spotNear } from "./fenris.ts";
import { storyFog } from "./fog.ts";
import { type Building, type Event, type Gnome, type State, CLAN0, addGnome, addItem, at, clanOf } from "./state.ts";

type Trigger = State["story"]["triggers"][number];

export const LAVA_STORY = {
  /** Trigger_Lava_170: a gnome within 8; its fog (fog.ts STORY_FOG). The hammer's stone at the cave's gnome place
   * (Info_Pos_ZwergTmp) + {-18.17 0 6.05} (lav_170: `sq_object summon Lava_Hammer_Stein HammerPos`). */
  cave: { near: 8, stone: { dx: -18.17, dz: 6.05 } },
  /** Trigger_Lava_175_220_Drachenbaby: every 4 s the colony's gnomes within 5; the mother within 15 of it; the baby
   * given put 7 to her right (lav_175: BabyPlusPos = the dragon + {7 0 4}). */
  baby: { every: 4, near: 5, mother: 15, beside: 7 },
  /** Trigger_Lava_175c: every 3 s (from 20 s on), a gnome within 3 with no dragon within 100. */
  freed: { every: 3, near: 3, dragon: 100 },
  /** Trigger_lav_177: a gnome within 4. The Vampires' doors (Tuer_kaserne) within 100 of it + {50 100}, three at most;
   * their fog lifters within 200; the elf's two looks (elfenarbeit1, 2: its two fog removers, fog.ts STORY_FOG). (Its
   * music, mauls, is the sequence's: music.ts.) */
  vampires: { near: 4, doors: { dx: 50, dy: 100, r: 100, most: 3 }, lifts: 200 },
  /** Trigger_lav_183: a gnome within 3; its two fog removers (fog.ts STORY_FOG). */
  room: { near: 3 },
  /** Trigger_Lava_250 (the door to Fenris's hall): every second a gnome within 6 (an unseen one too); with Gleipnir among
   * those within 12 they may pass (lav_253), else those within 10 are put back 11 to its left within 3 (the first 10:
   * lav_250's WigglePos2), and it warns again 3 s on (lav_251, then lav_252). */
  door: { near: 6, look: 12, back: 10, to: -11, first: -10, spread: 3, again: 3 },
  /** Trigger_Lava_300_Feuerring: the fire ring within 10 of it at its start; moved more than 5 from it, every 4 s. */
  ring: { near: 10, moved: 5, every: 4 },
  /** The anvil (Amboss check_rings): the six rings and the hammer within 8 of it, lying or with a gnome of the colony
   * there; Gleipnir to the colony's gnome within 20 (Trigger_Lava_Amboss_200 obj_exit); the trolls' door within 100
   * opened for good (its destroy_overload). The gnome works it from 2 to its left (get_standoff_dist 3). */
  anvil: { rings: 8, need: 7, near: 20, door: 100, from: -2 },
};

/** The anvil's seven (Amboss ALLRINGS). */
export const ALLRINGS: readonly ItemKind[] = ["Ring_Des_Lebens", "Ring_Der_Magie", "Ring_Des_Wassers", "Ring_Des_Feuers", "Ring_Der_Erde", "Ring_Der_Luft", "GleipnirHammer"];

const near = (s: State, tile: number, x: number, y: number, r: number) => Math.hypot((tile % s.w) + 0.5 - x, Math.floor(tile / s.w) + 0.5 - y) <= r;
/** The colony's living gnomes within r (an unseen one too: the triggers' `-cloaked 1`). */
const mine = (s: State, x: number, y: number, r: number) => s.gnomes.filter((g) => g.owner === 0 && g.hp > 0 && g.onFenris === undefined && near(s, g.at, x, y, r));
const happened = (s: State, e: string) => !!s.story.events?.includes(e);
const drop = (s: State, t: Trigger) => void (s.story.triggers = s.story.triggers.filter((x) => x !== t));
const play = (s: State, seq: string, g: Gnome | undefined, tile: number, uses = seq): Extract<Event, { e: "story" }> => {
  s.story.played.push(seq);
  return { e: "story", seq, quest: null, ...(g ? { gnome: g.id } : {}), at: tile, seat: 0, uses: [`story:${uses}`] };
};
const tileOf = (s: State, x: number, y: number) => at(s, Math.max(0, Math.min(s.w - 1, Math.floor(x))), Math.max(0, Math.min(s.h - 1, Math.floor(y - 0.01))));
const lavaOf = (s: State) => (s.story.lava ??= {});
/** Whether any of a kind is anywhere: lying, in a barrel, in a gnome's pockets or hands. */
const anywhere = (s: State, kind: ItemKind) => s.items.some((i) => i.kind === kind) || s.gnomes.some((g) => g.what?.kind === kind || g.inv.some((h) => h.kind === kind)) || s.barrels.some((b) => b.contents.some((c) => c.kind === kind));
/** The dragon mother, if she lives. */
const motherOf = (s: State) => s.creatures.find((c) => c.kind === "Drache" && c.mama && c.hp > 0);

// ---- the dragon mother -----------------------------------------------------------------------------------------------

/** Whether the dragon mother bars this tile (her four collision boxes at her place, Info_Coll_d, across the cave's
 * whole depth): her column, her row and the two over it, while she lives and is no friend of the colony
 * (delete_collisionboxes: dead, or her baby or egg given). */
export function lavaBars(s: State, i: number): boolean {
  const L = s.story.lava;
  if (L?.motherAt === undefined || L.mother === "ally" || i % s.w !== L.motherAt % s.w) return false;
  const dy = Math.floor(i / s.w) - Math.floor(L.motherAt / s.w);
  return dy >= -2 && dy <= 0 && !!motherOf(s);
}

/** The hammer out of its stone (lav_175, 175b: her fire melts it; lav_175c: knocked out): GleipnirHammer where the
 * stone was, the stone gone. */
function hammerFree(s: State) {
  const L = lavaOf(s);
  const st = L.stone;
  if (!st) return;
  delete L.stone;
  Object.assign(addItem(s, "GleipnirHammer", tileOf(s, st.x, st.y), st.x - Math.floor(st.x)), { z: st.z });
}

// ---- the triggers ----------------------------------------------------------------------------------------------------

/**
 * The lava world's triggers (rules.ts storyTrigger): true when the trigger was one of them. `stop` breaks a gnome's
 * job off (the door's push back: `action $item wait 2`).
 */
export function lavaTrigger(s: State, t: Trigger, tx: number, ty: number, ev: Event[], stop: (g: Gnome) => void): boolean {
  const T = LAVA_STORY;
  const L = lavaOf(s);
  const every = (sec: number) => void (t.next = s.tick + Math.round(sec * TICKS_PER_S));
  const cx = tx + (t.dx ?? 0.5);
  switch (t.kind as string) {
    case "Trigger_Lava_170": {
      const g = mine(s, cx, ty + 0.5, T.cave.near)[0];
      if (!g) return true;
      drop(s, t);
      storyFog(s, t.kind, cx, ty + 0.5);
      // (Attacked in the metal world, or no baby nor egg any more: the mother's other telling.)
      const seq = happened(s, "Drache_angegriffen") || (!s.creatures.some((c) => c.kind === "Drachenbaby") && !anywhere(s, "Drachen_Ei")) ? "lav_170b" : "lav_170";
      const pos = (s.story.infos ?? []).filter((i) => i.cls === "Info_Pos_ZwergTmp").sort((a, b) => Math.hypot(a.x - cx, a.y - ty) - Math.hypot(b.x - cx, b.y - ty))[0];
      if (pos) L.stone = { x: pos.x + T.cave.stone.dx, y: pos.y, z: pos.z + T.cave.stone.dz };
      ev.push(play(s, seq, g, t.at, "lav_170"));
      return true;
    }
    case "Trigger_Lava_175_220_Drachenbaby": {
      every(T.baby.every);
      const gs = mine(s, cx, ty + 0.5, T.baby.near);
      if (!gs.length) return true;
      const m = motherOf(s);
      // (Her ally from now on: her collision boxes gone, set_diplomacy 0 7 ally both ways.)
      const befriend = () => void (m && near(s, m.at, cx, ty + 0.5, T.baby.mother) && (L.mother = "ally"));
      const baby = s.creatures.find((c) => c.kind === "Drachenbaby" && !c.given);
      if (baby && m) {
        // Given back (set_owner 7, unselectable): by her side from now on.
        drop(s, t);
        befriend();
        baby.given = true;
        baby.path = [];
        const bx = (m.at % s.w) + m.dx + T.baby.beside;
        baby.at = spotNear(s, bx, Math.floor(m.at / s.w) + 0.5);
        baby.dx = 0.5;
        hammerFree(s);
        ev.push(play(s, "lav_175", gs[0], t.at, "lav_175"));
        return true;
      }
      const carrier = gs.find((g) => g.inv.some((h) => h.kind === "Drachen_Ei"));
      if (carrier && m) {
        drop(s, t);
        carrier.inv.splice(carrier.inv.findIndex((h) => h.kind === "Drachen_Ei"), 1);
        befriend();
        // (lav_175b: `+del [obj_query 0 -class Drachen_Ei]`.)
        s.items = s.items.filter((i) => i.kind !== "Drachen_Ei");
        hammerFree(s);
        ev.push(play(s, "lav_175b", carrier, t.at, "lav_175"));
        return true;
      }
      // Her baby dead, the metal world's dragon attacked, no egg left, or she herself dead: no telling, a foe.
      if (!m || happened(s, "Drachenbaby_tot") || happened(s, "Drache_angegriffen") || (!baby && !anywhere(s, "Drachen_Ei"))) {
        drop(s, t);
        if (m) L.mother = "foe";
      }
      return true;
    }
    case "Trigger_Lava_175c": {
      // Her dead (no dragon within 100): the hammer knocked out of its stone (only while it is in there). (Its 20 s
      // before the first look: rules.ts STORY.)
      every(T.freed.every);
      const g = mine(s, cx, ty + 0.5, T.freed.near)[0];
      if (!g || !L.stone || s.creatures.some((c) => c.kind === "Drache" && near(s, c.at, cx, ty + 0.5, T.freed.dragon))) return true;
      drop(s, t);
      hammerFree(s);
      ev.push(play(s, "lav_175c", g, t.at, "lav_175"));
      return true;
    }
    case "Trigger_lav_177": {
      const g = mine(s, cx, ty + 0.5, T.vampires.near)[0];
      if (!g) return true;
      drop(s, t);
      storyFog(s, t.kind, cx, ty + 0.5);
      ev.push(play(s, "lav_177", g, t.at, "lav_177"));
      meetVampires(s, cx, ty + 0.5, t.at, ev);
      return true;
    }
    case "Trigger_lav_183": {
      const g = mine(s, cx, ty + 0.5, T.room.near)[0];
      if (!g) return true;
      drop(s, t);
      storyFog(s, t.kind, cx, ty + 0.5);
      ev.push(play(s, "lav_183", g, t.at, "lav_183"));
      return true;
    }
    case "Trigger_Lava_250":
      return hallDoor(s, t, cx, ty + 0.5, ev, stop), true;
    // The fourth ring's cathedral (lava_unq_4thring): any gnome within 6, whoever's (no target owner), and its fog
    // lifts for good, the trigger gone (remove_fow: `del this`).
    case "Trigger_Fog_Remover_Kathedrale": {
      if (!s.gnomes.some((g) => near(s, g.at, cx, ty + 0.5, 6))) return true;
      drop(s, t);
      storyFog(s, t.kind, cx, ty + 0.5);
      return true;
    }
    case "Trigger_Lava_300_Feuerring": {
      every(T.ring.every);
      // (Its ring: the one within 10 of it when it began.)
      if (t.item === undefined) {
        const r = s.items.find((i) => i.kind === "Ring_Des_Feuers" && near(s, i.at, cx, ty + 0.5, T.ring.near));
        if (r) t.item = r.id;
        return true;
      }
      const where = placeOf(s, t.item);
      if (where && Math.hypot(where[0] - cx, where[1] - (ty + 0.5)) <= T.ring.moved) return true;
      drop(s, t);
      const g = mine(s, cx, ty + 0.5, 30)[0] ?? s.gnomes.find((x) => x.owner === 0 && x.hp > 0);
      ev.push(play(s, "lav_300", g, t.at, "lav_300"));
      // (Its destroy_overload: Trigger_Fenris_300a told, the scene of Fenris at once; none in the world, no telling.)
      fenrisTold(s, "Trigger_Fenris_300a", "fenris_300a", ev);
      return true;
    }
  }
  return false;
}

/** Where a thing is now: lying, or with the gnome that has it (its pockets or its hands). */
function placeOf(s: State, id: number): [number, number] | null {
  const it = s.items.find((i) => i.id === id);
  if (it) return [(it.at % s.w) + it.dx, Math.floor(it.at / s.w) + 0.5];
  const g = s.gnomes.find((x) => x.what?.id === id || x.inv.some((h) => h.id === id));
  return g ? [(g.at % s.w) + g.dx, Math.floor(g.at / s.w) + 0.5] : null;
}

/** A Fenris scene told at its trigger in his hall (Trigger_Fenris_200a, 300a activate: Fenris within 200 at once),
 * its fog lifted for good (fog.ts STORY_FOG). */
function fenrisTold(s: State, mark: "Trigger_Fenris_200a" | "Trigger_Fenris_300a", seq: string, ev: Event[]) {
  const m = s.story.lava?.marks?.[mark];
  if (!m || !s.creatures.some((c) => c.kind === "Fenris" && Math.hypot((c.at % s.w) + c.dx - m.x, Math.floor(c.at / s.w) + 0.5 - m.y) <= 200)) return;
  storyFog(s, mark, m.x, m.y);
  ev.push({ ...play(s, seq, undefined, tileOf(s, m.x, m.y), seq), dx: m.x - Math.floor(m.x) });
}

/** Trigger_Lava_250's check_gleipnir: with Gleipnir along they may pass, else they are put back and warned. */
function hallDoor(s: State, t: Trigger, x: number, y: number, ev: Event[], stop: (g: Gnome) => void) {
  const D = LAVA_STORY.door;
  t.next = s.tick + TICKS_PER_S;
  if (!mine(s, x, y, D.near).length) return;
  const there = mine(s, x, y, D.look);
  // (The script looks at the first of them only; any of them carrying it lets them pass here.)
  const keeper = there.find((g) => g.inv.some((h) => h.kind === "Gleipnir") || g.what?.kind === "Gleipnir");
  if (keeper) {
    drop(s, t);
    ev.push(play(s, "lav_253", keeper, t.at, "lav_250"));
    return;
  }
  const back = mine(s, x, y, D.back).sort((a, b) => Math.abs((a.at % s.w) - x) - Math.abs((b.at % s.w) - x));
  back.forEach((g, k) => {
    stop(g);
    const to = x + (k ? D.to + (k % 2 ? 1 : -1) * Math.min(D.spread, Math.ceil(k / 2)) : D.first);
    g.at = spotNear(s, to, y);
    g.dx = 0.5;
    g.path = [];
  });
  const n = (t.n = (t.n ?? 0) + 1);
  t.next = s.tick + D.again * TICKS_PER_S;
  ev.push(play(s, n === 1 ? "lav_250" : n === 2 ? "lav_251" : "lav_252", back[0], t.at, "lav_250"));
}

/**
 * lav_177's end (Trigger_lav_177 destroy_overload): the Vampires (owner 4) come out of their stand-ins, a man first and
 * then turn about; their three doors open for good; their laboratory is a farm (the script's `string map {ix ab} Lixor`);
 * their fog lifters within 200 wake; their clan plays (ai init 4 std_ai.tcl) and is at war with the colony.
 */
function meetVampires(s: State, x: number, y: number, tile: number, ev: Event[]) {
  const V = LAVA_STORY.vampires;
  const seat = clanOf(s, 4);
  const theirs = (s.story.waiting ?? []).filter((w) => w.owner === seat);
  theirs.forEach((w, n) => addGnome(s, seat, w.at, w.dx, n % 2 === 1));
  s.story.waiting = (s.story.waiting ?? []).filter((w) => w.owner !== seat);
  const [dx, dy] = [x + V.doors.dx, y + V.doors.dy];
  const doors = (s.doors ?? [])
    .filter((d) => d.cls === "Tuer_kaserne" && near(s, d.at, dx, dy, V.doors.r))
    .sort((a, b) => Math.hypot((a.at % s.w) - dx, Math.floor(a.at / s.w) - dy) - Math.hypot((b.at % s.w) - dx, Math.floor(b.at / s.w) - dy))
    .slice(0, V.doors.most);
  // (Each opened by the clan's fireplace nearest it: `oeffnen [obj_query $dr -class Feuerstelle -owner 4 -limit 1] -1`.)
  for (const d of doors) openDoor(s, d, -1, nearestOf(s, d, (b) => b.owner === seat && b.kind === "Feuerstelle"));
  for (const b of s.buildings.filter((b) => b.owner === seat && b.kind === "Labor")) toFarm(s, b);
  for (const l of s.story.lifts ?? []) if (l.asleep && Math.hypot(l.x - x, l.y - y) <= V.lifts) delete l.asleep;
  const c = s.clans[seat - CLAN0];
  if (c) c.active = true;
  declareWar(s, seat, 0, tile, ev);
}

/** A building of theirs made a farm where it stood (`new Farm "" [get_pos $lb]`, owner 4, the old one gone). */
function toFarm(s: State, b: Building) {
  const mid = b.x + b.w / 2;
  const w = BUILDINGS.Farm.w;
  Object.assign(b, { kind: "Farm" as const, x: Math.max(0, Math.round(mid - w / 2)), w, slots: {}, order: null, have: {}, work: 0, worker: 0 });
}

// ---- the anvil ---------------------------------------------------------------------------------------------------------

/**
 * The anvil worked (Amboss objaction): not all seven there (check_rings: within 8, lying or with the colony's gnomes
 * there), lav_190; no lava yet (LavaReady), lav_195; else the rings and the hammer are gone wherever they are, Gleipnir is
 * forged (lav_200), the trolls' door within 100 stands open for good, Fenris is told (fenris_200a) and Gleipnir is the
 * nearest gnome's of the colony within 20.
 */
export function anvilUse(s: State, g: Gnome, ev: Event[]) {
  const A = LAVA_STORY.anvil;
  const L = s.story.lava;
  const a = L?.anvil;
  if (!L || !a || a.done) return;
  const tile = tileOf(s, a.x, a.y);
  const lying = s.items.filter((i) => ALLRINGS.includes(i.kind) && near(s, i.at, a.x, a.y, A.rings)).length;
  const carried = s.gnomes.filter((x) => x.owner === 0 && near(s, x.at, a.x, a.y, A.rings)).reduce((n, x) => n + x.inv.filter((h) => ALLRINGS.includes(h.kind)).length + (x.what && ALLRINGS.includes(x.what.kind) ? 1 : 0), 0);
  if (lying + carried < A.need) return void ev.push(play(s, "lav_190", g, tile, "lav_190"));
  // (No lava yet: the fog over where it would come from lifts a while, Amboss objaction's two removers.)
  if (!a.ready) return storyFog(s, "Amboss.objaction", a.x, a.y), void ev.push(play(s, "lav_195", g, tile, "lav_190"));
  a.done = true;
  s.items = s.items.filter((i) => !ALLRINGS.includes(i.kind));
  for (const x of s.gnomes) {
    x.inv = x.inv.filter((h) => !ALLRINGS.includes(h.kind));
    if (x.what && ALLRINGS.includes(x.what.kind)) (x.what = undefined), (x.carry = null);
  }
  for (const b of s.barrels) b.contents = b.contents.filter((c) => !ALLRINGS.includes(c.kind));
  ev.push(play(s, "lav_200", g, tile, "lav_200"));
  const door = (s.doors ?? []).filter((d) => d.cls === "Tuer_kaserne" && near(s, d.at, a.x, a.y, A.door)).sort((p, q) => Math.hypot((p.at % s.w) - a.x, Math.floor(p.at / s.w) - a.y) - Math.hypot((q.at % s.w) - a.x, Math.floor(q.at / s.w) - a.y))[0];
  if (door) openDoor(s, door, -1, a.x);
  fenrisTold(s, "Trigger_Fenris_200a", "fenris_200a", ev);
  const to = s.gnomes.filter((x) => x.owner === 0 && x.hp > 0 && near(s, x.at, a.x, a.y, A.near)).sort((p, q) => Math.abs((p.at % s.w) - a.x) - Math.abs((q.at % s.w) - a.x))[0];
  if (to && to.inv.length < invSlots(to.inv)) to.inv.push({ id: s.nextId++, kind: "Gleipnir" });
  else if (to) addItem(s, "Gleipnir", to.at, to.dx);
  else addItem(s, "Gleipnir", tile, a.x - Math.floor(a.x));
}

/** The anvil's place to work it from (2 to its left, on the floor nearest). */
export const anvilSpot = (s: State, x: number, y: number) => spotNear(s, x + LAVA_STORY.anvil.from, y);
