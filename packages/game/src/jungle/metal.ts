// The metal world's own story and creatures (the zone under the jungle's gate: Trigger_Schwefel.tcl, Metallwelt.tcl,
// characters/Krake.tcl, drache.tcl, drachenb.tcl): the octopus on the sunken ship's stairs and the Ring of Water, the
// buried dragon who pumps the ship dry when it is dug out, its egg and the egg cup, the sulphur bridge and the move on.
// The rail cart is lore.ts; the pump started with coal, the pistons and the Knockers are in rules.ts.
import { CREATURE, DEPTH, type ItemKind, TICKS_PER_S, blow, invSlots } from "./data.ts";
import { creatureFighter, gnomeFighter, hangs, hurtCreature } from "./creatures.ts";
import { type Creature, type Event, type Gnome, type State, addCreature, addItem, at, burn, cloaked, diggable, inside, random, wound } from "./state.ts";
import { TILE } from "../world/level.ts";
import { wakeDrains } from "./water.ts";
import { questCancel } from "./questlog.ts";
import { wakeInterlude } from "./interludes.ts";
import { storyFog } from "./fog.ts";

type Trigger = State["story"]["triggers"][number];

export const METAL = {
  /**
   * The octopus (Krake.tcl Krake_): it looks for living gnomes within 15 once it has nothing to do; one within 3 of
   * the button gets the button's blow (hit_c: check_gnome_near_button), else one of its three free swings (hit_a, _b,
   * _e, their clips 5 s at the hits' ten frames a second). A swing's hits land within 2.9 of an arm's point: the one
   * the script gives by number is 4.06 to its left (item 99), the others are the model's link points; ours takes the
   * arms' reach as that far to either side. A blow is fight.tcl's KBeat1 (1.0).
   */
  krake: { scan: 15, button: 3, hit: 2.9, arm: 4.06, clips: { a: "schlag_fuchteln", b: "schlag_hinten", e: "schlag_vorne", c: "schlag_schalter" } as Record<string, string>, frames: 50, hits: { a: [3, 14, 28, 37], b: [10, 48], e: [12, 19, 35, 48], c: [14, 19] } as Record<string, number[]>, switch: 20 },
  /**
   * The dragon (drache.tcl): it sleeps buried; its foes are trolls, and gnomes once it was struck (evt_task_defend:
   * Drache_angegriffen, which ends its story: sequencer.tcl DracheAutoDestroy; the mother's own get_enemy_classes
   * below). With a foe within 20 (fight_dispatch, the first it finds) nearer than 7.6 it strikes back (strikeback 7.5:
   * a blow of DBeat1, 1.0, as it leans forward, sitzen_vorbeugen, 21 frames); farther and on the side it looks to
   * (sin of its roty: 1.57 left, 4.71 right) it breathes fire at the depth the foe is (burn_to: a more than 2 behind
   * it, c more than 2 before it, else b). Dug out in three scenes (Trigger_swf_unq_drache_graben: swf_090, swf_072,
   * swf_071 as the rock over its dig points goes; the original measures the mean height of the ground there against
   * 14, 12 and 10.1, ours the share of that rock dug: a third, two thirds, all).
   */
  dragon: { range: 20, reach: 7.6, swing: 21, depth: 2, dug: [1 / 3, 2 / 3, 1], seqs: ["swf_090", "swf_072", "swf_071"], near: 20, points: 35 },
  /**
   * Its fire (burn_to): from sitting into a breath, its loop (the flames from 0.1 s, burnend at 1 s: every gnome and
   * troll within 1.1 of where the foe stood when it looked is set alight; a troll's burn takes 1.2 at once,
   * t_methods.tcl), from one breath to another, back to sitting; its clips' frames (drache.3db, 10 a second; the a to
   * b turn has none). Struck while it looks right (roty 4.71, not fighting yet) it turns about first, to 1.57
   * (sitzen_umdrehen).
   */
  fire: { burnt: 10, around: 1.1, troll: 1.2, turn: 46, idle: 21 },
  /**
   * The dragon baby (drachenb.tcl): every sixth round of its idle state (idlecount > 5) with none of its gnomes within 5
   * it walks over to one; it gets well by itself, 0.01 every 10 s while below 1.0 (evt_drbaby_attribupdate); struck,
   * it bites back (evt_task_defend: fight_startfight, offensive) with its one bite (fight.tcl DBBeat1, stehen_beissen:
   * 21 frames, a blow as long as its clip), and lets go of a foe more than 10 off (fight_doapproach's maxfollowdist).
   * Once in a hundred rounds (`irandom 100 == 42`) it breathes fire at a stone or a mushroom within 4 (burn_sd): its
   * flames 5 s (burnstart's timer), the thing burnt away a second after they end (evt_delitem), every gnome and troll
   * within 1.1 of where it lay set alight (affect_enemies).
   */
  baby: { near: 5, rounds: 5, heal: 0.01, healEvery: 10 * TICKS_PER_S, blow: 21, follow: 10, fire: { odds: 100, range: 4, burns: 5 * TICKS_PER_S, gone: TICKS_PER_S, around: 1.1 } },
  /** Trigger_swf_unq_eierbecher: the egg and a gnome within 5 of the cup. */
  cup: 5,
  /**
   * The sulphur bridge (Trigger_Swf_unq_bruecke): a gnome within 7 starts it; counted within 12 (lying, or in the
   * pockets of gnomes there) are 15 stems, then 10 bars of iron. Broken it bars the way 60 by 10 eighths to either
   * side (Schwefelbruecke set_destroyed: set_pf_influence -60 -10 60 10). The move on has 1800 s (story.tcl Ueber_1).
   */
  bridge: { near: 7, around: 12, stems: 15, iron: 10, half: 7, time: 1800 },
};

const near = (s: State, tile: number, x: number, y: number, r: number) => Math.hypot((tile % s.w) + 0.5 - x, Math.floor(tile / s.w) + 0.5 - y) <= r;
const mine = (s: State, x: number, y: number, r: number) => s.gnomes.filter((g) => g.owner === 0 && g.hp > 0 && near(s, g.at, x, y, r));
const happened = (s: State, e: string) => !!s.story.events?.includes(e);
const happen = (s: State, e: string) => void (happened(s, e) || (s.story.events ??= []).push(e));
const gone = (s: State, kind: string) => !s.story.triggers.some((t) => t.kind === kind);
const drop = (s: State, t: Trigger) => void (s.story.triggers = s.story.triggers.filter((x) => x !== t));
const play = (s: State, seq: string, g: Gnome | undefined, tile: number, uses: string): Event => {
  s.story.played.push(seq);
  return { e: "story", seq, quest: null, ...(g ? { gnome: g.id } : {}), at: tile, seat: 0, uses: [`story:${uses}`] };
};

// ---- the creatures ---------------------------------------------------------------------------------------------

/** A blow of a creature at a gnome (the same sum as a troll's: creatures.ts hurtGnome, here without its fall). */
function strike(s: State, c: Creature, g: Gnome): Event {
  const { damage } = blow(creatureFighter(c), gnomeFighter(g, true, hangs(s, g.at)), () => random(s));
  const took = wound(s, g, damage);
  g.hit = 0;
  g.sleeping = false;
  return { e: "hit", by: c.id, target: g.id, damage: took };
}

/** The octopus: one swing after another while gnomes are about, its blows where its arms come down. */
function krakeTick(s: State, c: Creature, ev: Event[]): Event[] {
  const K = METAL.krake;
  const [cx, cy] = [(c.at % s.w) + c.dx, Math.floor(c.at / s.w) + 0.5];
  const frame = TICKS_PER_S / 10;
  if (c.act) {
    const kind = Object.keys(K.clips).find((k) => K.clips[k] === c.act!.seq[0][0]) ?? "a";
    const f = (s.tick - c.act.t) / frame;
    if (K.hits[kind].includes(f)) {
      const button = kind === "c" ? krakeButton(s, c) : undefined;
      for (const g of s.gnomes) {
        if (g.hp <= 0) continue;
        const [gx, gy] = [(g.at % s.w) + g.dx, Math.floor(g.at / s.w) + 0.5];
        const reached = button ? near(s, g.at, (button.at % s.w) + 0.5, Math.floor(button.at / s.w) + 0.5, K.button) : Math.abs(gy - cy) <= K.hit && Math.abs(gx - cx) <= K.arm + K.hit;
        if (reached) ev.push(strike(s, c, g));
      }
    }
    if (f >= K.frames) c.act = undefined;
    return ev;
  }
  if ((s.tick + c.id) % TICKS_PER_S) return ev;
  const about = s.gnomes.filter((g) => g.hp > 0 && !cloaked(s, g) && near(s, g.at, cx, cy, K.scan));
  if (!about.length) return ev;
  const button = krakeButton(s, c);
  const atButton = button && about.some((g) => near(s, g.at, (button.at % s.w) + 0.5, Math.floor(button.at / s.w) + 0.5, K.button));
  const kind = atButton ? "c" : ["a", "b", "e"][Math.floor(random(s) * 3)];
  c.act = { seq: [[K.clips[kind], Math.round(K.frames * frame)]], t: s.tick };
  return ev;
}

/** The button the octopus guards (check_gnome_near_button: the metal button within 20 of it). */
function krakeButton(s: State, c: Creature) {
  return s.switches?.find((w) => w.cls === "Schalter_knopf_metall" && near(s, w.at, (c.at % s.w) + 0.5, Math.floor(c.at / s.w) + 0.5, METAL.krake.switch));
}

/**
 * A metal button pressed: the one by the octopus drops the chandelier on it (the template's button calls
 * `Trigger_swf_121_Ex create`; swf_121: `kill_switch`, the clip tod_durch_kronleuchter).
 */
export function metalButton(s: State, sw: NonNullable<State["switches"]>[number]): void {
  const k = s.creatures.find((c) => c.kind === "Krake" && krakeButton(s, c) === sw);
  if (!k) return;
  s.creatures = s.creatures.filter((c) => c !== k);
  s.story.krake = { at: k.at, by: "chandelier" };
}

/** The dragon's breaths' clips (drache.tcl set_class_anim burnXs, burnXl, burnXe, burnX2Y), by where its breath is
 * (0 sitting) and where it goes, and their frames (drache.3db). (speien_a_zu_b has no frames of its own, a single
 * pose: the b loop's first stands for it.) */
const BREATH: Record<string, [string, number]> = {
  "0a": ["sitzen_zu_speien_a", 4], "0b": ["sitzen_zu_speien_b", 56], "0c": ["sitzen_zu_speien_c", 9],
  aa: ["speien_a_loop", 14], bb: ["speien_b_loop", 12], cc: ["speien_c_loop", 11],
  a0: ["speien_a_zu_sitzen", 5], b0: ["speien_b_zu_sitzen", 11], c0: ["speien_c_zu_sitzen", 9],
  ab: ["speien_b_loop", 1], ac: ["speien_a_zu_c", 4], ba: ["speien_b_zu_a", 4], bc: ["speien_b_zu_c", 7], ca: ["speien_c_zu_a", 4], cb: ["speien_c_zu_b", 7],
};

/** A dragon's foes (get_enemy_classes): trolls, and gnomes once it is angry (the mother: struck, her baby dead, or the
 * metal world's dragon struck), the nearest first; within 20 and not unseen (obj_query: never one cloaked). */
function dragonFoes(s: State, c: Creature, angry: boolean): (Gnome | Creature)[] {
  const [cx, cy] = [(c.at % s.w) + c.dx, Math.floor(c.at / s.w) + 0.5];
  const d = (x: Gnome | Creature) => Math.hypot((x.at % s.w) + x.dx - cx, Math.floor(x.at / s.w) + 0.5 - cy);
  const foes: (Gnome | Creature)[] = s.creatures.filter((x) => x.kind === "Troll" && x.hp > 0 && !x.trapped);
  if (angry) foes.push(...s.gnomes.filter((g) => g.hp >= 0.01 && !g.baby && !cloaked(s, g)));
  return foes.filter((x) => d(x) <= METAL.dragon.range).sort((a, b) => d(a) - d(b));
}

/** Its fire's end (burnend, affect_enemies): every gnome and troll within 1.1 of where its foe stood is alight. */
function breathEnd(s: State, c: Creature, ev: Event[]) {
  const b = c.breath;
  if (b?.x === undefined || b.y === undefined) return;
  const [x, y] = [b.x, b.y];
  delete b.x, delete b.y, delete b.end;
  const near = (o: Gnome | Creature) => Math.hypot((o.at % s.w) + o.dx - x, Math.floor(o.at / s.w) + 0.5 - y) <= METAL.fire.around;
  for (const g of s.gnomes) if (g.hp > 0 && !g.baby && !cloaked(s, g) && near(g)) burn(s, g);
  for (const tr of s.creatures.filter((o) => o.kind === "Troll" && o.hp > 0 && near(o))) ev.push(...hurtCreature(s, tr, METAL.fire.troll, c.id));
}

/**
 * The dragon (drache.tcl, both the metal world's and the lava world's mother: her own events, Drachenmama_angegriffen
 * and her get_enemy_classes): its state's look whenever the clip it plays is over (state_disable ... state_enable):
 * at its foe within 7.6 a blow, farther on the side it looks a breath of fire at the foe's depth, else it sits.
 */
function dragonTick(s: State, c: Creature, ev: Event[]): Event[] {
  const D = METAL.dragon;
  const F = METAL.fire;
  const d = c.mama ? undefined : s.story.dragon;
  const struck = c.mama ? "Drachenmama_angegriffen" : "Drache_angegriffen";
  const fighting = !!c.breath || c.act?.seq[0][0] === "sitzen_vorbeugen";
  if (c.hp < CREATURE.Drache.hp && !happened(s, struck)) {
    happen(s, struck);
    if (!c.mama) {
      questCancel(s, "Drache_angegriffen");
      if (d) d.state = "angry";
      // Its story is over (DracheAutoDestroy: every trigger of it destroys itself at its next check).
      s.story.triggers = s.story.triggers.filter((t) => !DRAGON_TRIGGERS.includes(t.kind));
    }
  }
  // evt_task_defend while it is not fighting yet and looks right (roty 4.6..4.8): it turns about (sitzen_umdrehen),
  // to 1.57, whatever it was doing.
  if (c.hit <= 1 && !fighting && c.rot !== undefined && c.rot > 4.6 && c.rot < 4.8 && c.act?.seq[0][0] !== "sitzen_umdrehen") c.act = { seq: [["sitzen_umdrehen", F.turn]], t: s.tick };
  if (c.act) {
    const k = s.tick - c.act.t;
    if (c.breath?.end !== undefined && s.tick >= c.breath.end) breathEnd(s, c, ev);
    if (k < c.act.seq.reduce((n, [, f]) => n + f, 0)) return ev;
    if (c.act.seq[0][0] === "sitzen_umdrehen") c.rot = 1.57;
    c.act = undefined;
  }
  const angry = c.mama ? happened(s, "Drachenmama_angegriffen") || happened(s, "Drachenbaby_tot") || happened(s, "Drache_angegriffen") : happened(s, "Drache_angegriffen");
  // (The buried dragon sleeps on until its story wakes it, the way its scenes have it; struck, it is awake.)
  if (d && (d.state === "asleep" || d.state === "asked") && !angry) return ev;
  const play = (clip: string, f: number) => void (c.act = { seq: [[clip, Math.max(1, f)]], t: s.tick });
  const to = (st: "0" | "a" | "b" | "c", foe?: Gnome | Creature) => {
    const from = c.breath?.st ?? "0";
    if (from === "0" && st === "0") return play("sitzen_warten_" + "ab"[Math.floor(random(s) * 2)], F.idle);
    const [clip, f] = BREATH[from + st];
    play(clip, f);
    if (st === "0") return void delete c.breath;
    c.breath = { st };
    // Its loop: the flames, and at 1 s their end where the foe stood when it looked.
    if (from === st && foe) Object.assign(c.breath, { x: (foe.at % s.w) + foe.dx, y: Math.floor(foe.at / s.w) + 0.5, end: s.tick + F.burnt });
  };
  const foe = dragonFoes(s, c, angry)[0];
  if (!foe) return to("0"), ev;
  const [cx, cy] = [(c.at % s.w) + c.dx, Math.floor(c.at / s.w) + 0.5];
  const [fx, fy] = [(foe.at % s.w) + foe.dx, Math.floor(foe.at / s.w) + 0.5];
  if (Math.hypot(fx - cx, fy - cy) < D.reach) {
    play("sitzen_vorbeugen", Math.round((D.swing * TICKS_PER_S) / 10));
    if ("inv" in foe) ev.push(strike(s, c, foe));
    else ev.push(...hurtCreature(s, foe, blow(creatureFighter(c), creatureFighter(foe), () => random(s)).damage, c.id));
    return ev;
  }
  // (On the side it looks to: sin(roty) > 0 is the left.)
  const left = Math.sin(c.rot ?? 0) > 0;
  if ((left && fx > cx) || (!left && fx < cx)) return play("sitzen_warten_" + "abc"[Math.floor(random(s) * 3)], F.idle), ev;
  const fz = "inv" in foe ? (foe.lane?.at === foe.at ? foe.lane.z : DEPTH.usual) : (foe.z ?? DEPTH.usual);
  const z = c.z ?? DEPTH.usual;
  to(fz > z + D.depth ? "c" : fz < z - D.depth ? "a" : "b", foe);
  return ev;
}

/** The dragon baby's clips its round plays (drachenb.tcl's anims; their frames in drache01.3db, ten a second). */
export const BABY_CLIPS: Record<string, number> = {
  sitzen_warten_a: 31, sitzen_warten_b: 31, sitzen_warten_c: 31, sitzen_nagen: 24, sitzen_umschauen_l: 33, sitzen_umschauen_r: 35,
  sitzen_wedeln: 30, stehen_trappeln: 23, sitzen_kratzen: 31, stehen_zu_sitzen: 23, sitzen_zu_stehen: 23,
  sitzen_speien_start: 11, sitzen_speien_loop: 14, stehen_speien_start: 4, stehen_speien_loop: 21,
};

/** The ways a creature's tick walks it (creatures.ts): to beside a tile, and a few steps about. */
export interface Ways {
  to: (c: Creature, tile: number) => void;
  about: (c: Creature, far: number) => void;
}

/**
 * What goes on with the dragon baby whatever it does: it gets well, 0.01 every 10 s while below 1.0; its flames burn
 * on to their end (they go on while it does other things: burnstart's timer), where every gnome and troll within 1.1
 * of the thing is set alight, and a second later the thing is gone (affect_enemies, evt_delitem).
 */
export function babyLives(s: State, c: Creature, ev: Event[]) {
  const B = METAL.baby;
  if ((s.tick + c.id) % B.healEvery === 0 && c.hp < CREATURE.Drachenbaby.hp) c.hp = Math.min(CREATURE.Drachenbaby.hp, c.hp + B.heal);
  const f = c.breath;
  if (f?.end === undefined || f.x === undefined || f.y === undefined) return;
  if (s.tick >= f.end && !f.burnt) {
    f.burnt = true;
    const by = (x: { at: number; dx: number }) => Math.hypot((x.at % s.w) + x.dx - f.x!, Math.floor(x.at / s.w) + 0.5 - f.y!) <= B.fire.around;
    for (const g of s.gnomes) if (g.hp > 0 && !g.baby && by(g)) burn(s, g);
    for (const t of s.creatures) if (t.kind === "Troll" && t.hp > 0 && by(t)) ev.push(...hurtCreature(s, t, METAL.fire.troll, c.id));
  }
  if (s.tick < f.end + B.fire.gone) return;
  s.items = s.items.filter((i) => i.id !== f.thing);
  s.mushrooms = s.mushrooms.filter((m) => m.id !== f.thing);
  delete c.breath;
}

/**
 * The dragon baby's idle round (drachenb.tcl state idle), one after another as each plays out: every sixth, with none
 * of its gnomes within 5, it walks over to the nearest (walk_near_zwerg); else one thing by chance (irandom 15, one
 * more when it drew the last round's number): a few steps about (0), gnawing (1), a look about (2), wagging its tail
 * (3), trampling (4), a scratch (5), or one of its three waits (the other nine); once in a hundred its fire at a stone
 * or a mushroom within 4 instead (burn_sd). Its si_ things are done sitting and its st_ ones (its walks too) standing,
 * the change of pose played first (change_pose). Given back to its mother (lav_175: set_owner 7) it has no gnomes of
 * its own to go to (get_next_zwerg: -owner own).
 */
export function babyRound(s: State, c: Creature, ev: Event[], ways: Ways): Event[] {
  const B = METAL.baby;
  const w = (c.idle ??= { n: 0, last: -1 });
  const pose = (sit: boolean, then: [string, number][] = []) => {
    const change = sit ? "stehen_zu_sitzen" : "sitzen_zu_stehen";
    const turn: [string, number][] = !!w.sits === sit ? [] : [[change, BABY_CLIPS[change]]];
    w.sits = sit || undefined;
    if (turn.length || then.length) c.act = { seq: [...turn, ...then], t: s.tick };
  };
  const play = (clip: string) => pose(clip.startsWith("sitzen"), [[clip, BABY_CLIPS[clip]]]);
  const [cx, cy] = [(c.at % s.w) + c.dx, Math.floor(c.at / s.w) + 0.5];
  if (w.n > B.rounds) {
    w.n = 0;
    const own = c.given ? [] : s.gnomes.filter((g) => g.owner === 0 && g.hp > 0 && !g.baby);
    if (own.length && !own.some((g) => near(s, g.at, cx, cy, B.near))) {
      const next = own.reduce((a, g) => (Math.hypot((g.at % s.w) - cx, Math.floor(g.at / s.w) - cy) < Math.hypot((a.at % s.w) - cx, Math.floor(a.at / s.w) - cy) ? g : a));
      pose(false);
      ways.to(c, next.at);
      return ev;
    }
  }
  w.n++;
  let pick = Math.floor(random(s) * 15);
  if (pick === w.last) pick++;
  if (Math.floor(random(s) * B.fire.odds) === 42 && babyFire(s, c, cx, cy, !!w.sits)) return ev;
  w.last = pick;
  if (pick === 0) {
    pose(false);
    ways.about(c, 3 + Math.floor(random(s) * 2));
  } else if (pick === 1) play("sitzen_nagen");
  else if (pick === 2) play(random(s) < 0.5 ? "sitzen_umschauen_r" : "sitzen_umschauen_l");
  else if (pick === 3) play("sitzen_wedeln");
  else if (pick === 4) play("stehen_trappeln");
  else if (pick === 5) play("sitzen_kratzen");
  else play("sitzen_warten_" + "abc"[Math.floor(random(s) * 3)]);
  return ev;
}

/** burn_sd: the nearest stone or mushroom within 4 (`-class {Stein Pilz Pilzstamm Pilzhut}`: a stone, a stem or a cap
 * lying, or a mushroom growing; ours never one on a store's shelf), turned to and breathed at; false when there is
 * none. From the pose it is in (its act_pose's si_ or st_ fire: start, then its loop, the flames from its loop's start). */
export function babyFire(s: State, c: Creature, cx: number, cy: number, sits: boolean): boolean {
  const F = METAL.baby.fire;
  const d = (x: { at: number; dx: number }) => Math.hypot((x.at % s.w) + x.dx - cx, Math.floor(x.at / s.w) + 0.5 - cy);
  const things = [...s.items.filter((i) => (i.kind === "Stein" || i.kind === "Pilzstamm" || i.kind === "Pilzhut") && i.store === undefined), ...s.mushrooms].filter((x) => d(x) <= F.range);
  if (!things.length) return false;
  const t = things.reduce((a, x) => (d(x) < d(a) ? x : a));
  const [tx, ty] = [(t.at % s.w) + t.dx, Math.floor(t.at / s.w) + 0.5];
  if (tx !== cx) c.face = tx > cx ? 1 : -1;
  const ap = sits ? "sitzen" : "stehen";
  const start = BABY_CLIPS[`${ap}_speien_start`];
  c.act = { seq: [[`${ap}_speien_start`, start], [`${ap}_speien_loop`, BABY_CLIPS[`${ap}_speien_loop`]]], t: s.tick };
  c.breath = { st: "b", x: tx, y: ty, end: s.tick + start + F.burns, from: s.tick + start, thing: t.id };
  return true;
}

/** The metal world's creatures' own part of a tick (creatures.ts creatureTick): the octopus and the dragon never move. */
export function metalCreature(s: State, c: Creature, ev: Event[]): Event[] {
  if (c.kind === "Krake") return krakeTick(s, c, ev);
  return dragonTick(s, c, ev);
}

// ---- what a template's objects become ----------------------------------------------------------------------------

/** The metal world's own things among a piece's objects (placeObjects): true when the object was one. */
export function placeMetal(s: State, o: { cls: string; x: number; y: number; z?: number }, tile: number): boolean {
  if (o.cls === "Krake_") addCreature(s, "Krake", tile, o.x - Math.floor(o.x));
  else if (o.cls === "Schwefelbruecke") s.story.bridge = { x: Math.floor(o.x), y: Math.floor(o.y), whole: false, phase: 0, place: [o.x, o.y, o.z ?? 15] };
  else if (o.cls === "Eierbecher") s.story.cup = { x: o.x, y: o.y, ...(o.z !== undefined ? { z: o.z } : {}) };
  else return false;
  return true;
}

// ---- the sulphur bridge ------------------------------------------------------------------------------------------

/**
 * A game's bridge from before 2026-12-02, whose deck our map had hollow (level.ts nodeGrid read its class-5 rock as
 * sky): the open tiles of its row with nothing under them. A deck of the template's rock (every game since) needs no
 * floor of its own; these get one while the bridge stands.
 */
function hollowDeck(s: State, b: NonNullable<State["story"]["bridge"]>): number[] {
  const tiles: number[] = [];
  for (let x = b.x - METAL.bridge.half - 1; x <= b.x + METAL.bridge.half + 1; x++) {
    if (!inside(s, x, b.y + 1)) continue;
    const i = at(s, x, b.y);
    if (s.tiles[i] === TILE.OPEN && s.tiles[i + s.w] === TILE.OPEN) tiles.push(i);
  }
  return tiles;
}

/**
 * The bridge mended or fallen (Schwefelbruecke set_repaired / set_destroyed). Its deck is the template's own rock, walked
 * on either way; fallen, the way over it is barred (bridgeBars), as the original's pathfinding box is.
 */
export function setBridge(s: State, whole: boolean) {
  const b = s.story.bridge;
  if (!b) return;
  // (Fallen once it was whole: swf_704's einsturz; never mended, it lies broken as the template has it.)
  b.fell = !whole && (b.whole || !!b.fell);
  b.whole = whole;
  for (const i of hollowDeck(s, b)) s.floor[i] = whole ? 7 : 8;
}

/**
 * Whether the broken bridge bars this tile (world.ts shut): set_destroyed's `set_pf_influence -60 -10 60 10 INT_MAX`,
 * a box 7.5 tiles to either side of it and 1.25 over and under (its rows round the deck's), where it spans the pit:
 * open air right under its deck. (Not the firm ground at its ends where the pit is narrower than the box.)
 */
export function bridgeBars(s: State, i: number): boolean {
  const b = s.story.bridge;
  if (!b || b.whole) return false;
  const x = i % s.w;
  const dy = Math.floor(i / s.w) - b.y;
  if (dy < -1 || dy > 1 || Math.abs(x - b.x) > METAL.bridge.half) return false;
  return [1, 2].some((k) => inside(s, x, b.y + k) && s.tiles[at(s, x, b.y + k)] === TILE.OPEN);
}

/** What of a kind lies within the bridge's range, and what the gnomes there carry (find_all). */
function gathered(s: State, kind: ItemKind, tx: number, ty: number, most: number) {
  const R = METAL.bridge.around;
  const lying = s.items.filter((i) => i.kind === kind && near(s, i.at, tx, ty, R)).slice(0, most);
  const carried: [Gnome, number][] = [];
  for (const g of s.gnomes) {
    if (g.owner !== 0 || !near(s, g.at, tx, ty, R)) continue;
    g.inv.forEach((h, k) => h.kind === kind && lying.length + carried.length < most && carried.push([g, k]));
  }
  return { lying, carried, n: lying.length + carried.length };
}

function bridgeTrigger(s: State, t: Trigger, tx: number, ty: number, ev: Event[]) {
  const B = METAL.bridge;
  const b = s.story.bridge;
  t.next = s.tick + 3 * TICKS_PER_S;
  const stepper = mine(s, tx, ty, B.near)[0];
  if (!b || !stepper) return;
  const wood = gathered(s, "Pilzstamm", tx, ty, B.stems);
  const iron = gathered(s, "Eisen", tx, ty, B.iron);
  const ch = iron.n >= B.iron && b.phase > 1 ? 3 : wood.n >= B.stems && b.phase > 0 ? 2 : 1;
  if (ch <= b.phase) return;
  b.phase = ch;
  // (remove_fow: 23 by 80 over the bridge, 20 to the right, one for a minute and one for good.)
  storyFog(s, t.kind, (t.at % s.w) + (t.dx ?? 0.5), ty + 0.5);
  // What was brought is the bridge's (lock_all: out of the pockets, locked; rem_material deletes it in swf_703).
  const take = (got: ReturnType<typeof gathered>) => {
    s.items = s.items.filter((i) => !got.lying.includes(i));
    for (const g of new Set(got.carried.map(([g]) => g))) {
      const slots = got.carried.filter(([x]) => x === g).map(([, k]) => k);
      g.inv = g.inv.filter((_, k) => !slots.includes(k));
    }
  };
  if (ch === 2) take(wood);
  if (ch === 3) {
    take(iron);
    setBridge(s, true);
    drop(s, t);
    happen(s, "Umzug");
    s.story.move = { until: s.tick + B.time * TICKS_PER_S, warned: 0, to: "Kristall" };
  }
  ev.push({ ...play(s, `swf_70${ch}`, stepper, t.at, "swf_703"), ...(ch === 3 ? { minutes: B.time / 60 } : {}) });
}

// ---- the triggers ------------------------------------------------------------------------------------------------

const DRAGON_TRIGGERS: string[] = ["Trigger_swf_unq_drache_schlafen", "Trigger_swf_unq_drache_auftrag", "Trigger_swf_unq_drache_graben", "Trigger_Swf_073", "Trigger_swf_unq_Pumpitup", "Trigger_Swf_065", "Trigger_Swf_116"];

/** The rock over the dragon: the box of its dig points (Info_Drache_Digpoint within 35 of the trigger). */
function dragonRock(s: State, tx: number, ty: number): number[] {
  const pts = (s.story.infos ?? []).filter((i) => i.cls === "Info_Drache_Digpoint" && Math.hypot(i.x - tx, i.y - ty) <= METAL.dragon.points);
  if (!pts.length) return [];
  const [x0, x1] = [Math.floor(Math.min(...pts.map((p) => p.x))), Math.floor(Math.max(...pts.map((p) => p.x)))];
  const [y0, y1] = [Math.floor(Math.min(...pts.map((p) => p.y))), Math.floor(Math.max(...pts.map((p) => p.y)))];
  const tiles: number[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inside(s, x, y)) tiles.push(at(s, x, y));
  return tiles;
}

/** The dragon pumps the ship dry (swf_068; Trigger_swf_unq_Pumpitup: every WasserabsaugTitanic `start -1`, the pump nobody's). */
function dragonPumps(s: State, t: Trigger) {
  const p = s.story.pump;
  if (p && !p.on) {
    p.on = true;
    wakeDrains(s);
    if (p.building) (s.buildings = s.buildings.filter((b) => b.id !== p.building)), delete p.building;
  }
  storyFog(s, t.kind, (t.at % s.w) + (t.dx ?? 0.5), Math.floor(t.at / s.w) + 0.5);
  happen(s, "Titanic_Pumpe_aktiviert");
  if (s.story.dragon) s.story.dragon.state = "pumped";
}

/**
 * The metal world's triggers that are more than "a gnome steps near and a scene plays" (rules.ts storyTrigger): true
 * when the trigger was one of them. `seq` is the scene the trigger's table names.
 */
export function metalTrigger(s: State, t: Trigger, tx: number, ty: number, ev: Event[]): boolean {
  const d = s.story.dragon;
  const each = () => void (t.next = s.tick + 3 * TICKS_PER_S);
  switch (t.kind as string) {
    case "Trigger_Swf_unq_bruecke":
      return bridgeTrigger(s, t, tx, ty, ev), true;
    case "Trigger_swf_131_exkrake": {
      // The chest's ring to whoever comes for it, once the octopus is out of the way (its Krake_Front box bars the
      // stairs while it lives; swf_131: release_content, ringuebergeben).
      each();
      const g = mine(s, tx, ty, 8)[0];
      if (!g || s.creatures.some((c) => c.kind === "Krake" && near(s, c.at, tx, ty, 20)) || (s.story.krake && !s.story.krake.told)) return true;
      drop(s, t);
      const chest = s.barrels.find((b) => near(s, b.at, tx, ty, 2) && b.contents.some((c) => c.kind === "Ring_Des_Wassers"));
      if (chest) chest.contents = chest.contents.filter((c) => c.kind !== "Ring_Des_Wassers");
      s.items = s.items.filter((i) => !(i.kind === "Ring_Des_Wassers" && near(s, i.at, tx, ty, 5)));
      if (g.inv.length < invSlots(g.inv)) g.inv.push({ id: s.nextId++, kind: "Ring_Des_Wassers" });
      else addItem(s, "Ring_Des_Wassers", g.at, g.dx);
      happen(s, "Ring_Des_Wassers_erhalten");
      ev.push(play(s, "swf_131", g, t.at, "swf_131"));
      // (swf_131's last lines: Trigger_Fenris_131a activated, Fenris on his throne in the water once it is over.)
      wakeInterlude(s, "Trigger_Fenris_131a", tx, ty, "swf_131");
      return true;
    }
    case "Trigger_swf_unq_drache_schlafen": {
      const g = mine(s, tx, ty, 3)[0];
      if (!g) return true;
      drop(s, t);
      const c = s.creatures.find((x) => x.id === d?.id);
      // (remove_fow: 20 by 10 at the dragon, for good.)
      if (c) storyFog(s, t.kind, (c.at % s.w) + c.dx, Math.floor(c.at / s.w) + 0.5);
      ev.push(play(s, "swf_092", g, t.at, "swf_071"));
      return true;
    }
    case "Trigger_swf_unq_drache_auftrag": {
      // Asked to dig it out, once the ship's machine was seen (check: Trigger_swf_unq_drache_maschine gone).
      each();
      const g = mine(s, tx, ty, 5)[0];
      if (!g || !gone(s, "Trigger_swf_unq_drache_maschine")) return true;
      drop(s, t);
      if (d) d.state = "asked";
      ev.push(play(s, "swf_085", g, t.at, "swf_071"));
      return true;
    }
    case "Trigger_swf_unq_drache_graben": {
      each();
      if (!d || d.state !== "asked") return true;
      const g = mine(s, tx, ty, METAL.dragon.near)[0];
      const rock = dragonRock(s, tx, ty);
      if (!g) return true;
      const dug = rock.length ? rock.filter((i) => !diggable(s, i)).length / rock.length : 1;
      if (dug < METAL.dragon.dug[d.dug]) return true;
      const seq = METAL.dragon.seqs[d.dug++];
      if (d.dug >= 3) {
        // Free (swf_071 `rausbuddel`: the rest round it is dug away); it goes to the ship (Info_Drache_Waypoint2).
        drop(s, t);
        d.state = "free";
        const to = s.story.infos?.find((i) => i.cls === "Info_Drache_Waypoint2");
        const c = s.creatures.find((x) => x.id === d.id);
        if (to && c) (c.at = at(s, Math.floor(to.x), Math.floor(to.y - 0.01))), (c.dx = to.x - Math.floor(to.x)), (c.path = []);
      }
      ev.push(play(s, seq, g, t.at, "swf_071"));
      return true;
    }
    case "Trigger_Swf_073": {
      each();
      const g = mine(s, tx, ty, 5)[0];
      if (!g || !gone(s, "Trigger_swf_unq_drache_graben") || d?.state !== "free") return true;
      drop(s, t);
      ev.push(play(s, "swf_073", g, t.at, "swf_071"));
      return true;
    }
    case "Trigger_swf_unq_Pumpitup": {
      each();
      const g = mine(s, tx, ty, 7)[0];
      if (!g || !gone(s, "Trigger_Swf_073") || d?.state !== "free") return true;
      drop(s, t);
      dragonPumps(s, t);
      ev.push(play(s, "swf_068", g, t.at, "swf_071"));
      return true;
    }
    case "Trigger_Swf_065": {
      // A gnome on the spot before the ship's pump while the dragon lives (swf_065: it is told about the pump).
      const g = mine(s, tx, ty, 1)[0];
      if (!g) return true;
      drop(s, t);
      ev.push(play(s, "swf_065", g, t.at, "swf_071"));
      return true;
    }
    case "Trigger_Swf_116": {
      // Back at its cave after the pumping the trolls come for it: it dies and leaves its egg (swf_116: `sq_object
      // summon Drachen_Ei EiPos`, `del [obj_query 0 -class Drache]`).
      each();
      const g = mine(s, tx, ty, 8)[0];
      if (!g || d?.state !== "pumped" || !gone(s, "Trigger_swf_unq_Pumpitup")) return true;
      drop(s, t);
      s.creatures = s.creatures.filter((c) => c.id !== d.id);
      d.state = "dead";
      addItem(s, "Drachen_Ei", t.at, 0.5);
      ev.push(play(s, "swf_116", g, t.at, "swf_050"));
      return true;
    }
    case "Trigger_swf_unq_eierbecher": {
      each();
      const g = mine(s, tx, ty, METAL.cup)[0];
      if (!g) return true;
      const lying = s.items.find((i) => i.kind === "Drachen_Ei" && near(s, i.at, tx, ty, METAL.cup));
      const carrier = mine(s, tx, ty, METAL.cup).find((x) => x.inv.some((h) => h.kind === "Drachen_Ei"));
      if (!lying && !carrier) return true;
      drop(s, t);
      if (lying) s.items = s.items.filter((i) => i !== lying);
      else carrier!.inv.splice(carrier!.inv.findIndex((h) => h.kind === "Drachen_Ei"), 1);
      // Hatched in the cup (swf_050: `sq_object summon Drachenbaby`, owner 0).
      addCreature(s, "Drachenbaby", t.at, 0.5);
      happen(s, "Drachenbaby_geschluepft");
      ev.push(play(s, "swf_050", g, t.at, "swf_050"));
      return true;
    }
  }
  return false;
}

/** Once a second: the octopus gone (beaten, or under the chandelier) plays its end (Trigger_swf_121_Ex: swf_121). */
export function metalTick(s: State, ev: Event[]) {
  if (s.tick % TICKS_PER_S) return;
  const k = s.story.krake;
  if (k && !k.told) {
    k.told = true;
    happen(s, "Krake_tot");
    ev.push(play(s, "swf_121", mine(s, (k.at % s.w) + 0.5, Math.floor(k.at / s.w) + 0.5, 30)[0], k.at, "swf_131"));
  }
}

/** A creature of the metal world died by blows (creatures.ts hurtCreature). */
export function metalDeath(s: State, c: Creature) {
  if (c.kind === "Krake") s.story.krake = { at: c.at, by: "blows" };
  // (evt_drache_die: the dragon mother's own event.)
  if (c.kind === "Drache" && c.mama) happen(s, "Drachenmama_tot");
  // (drachenb.tcl's death: Drachenbaby_tot, the mother's foes from then on are gnomes too.)
  else if (c.kind === "Drachenbaby") happen(s, "Drachenbaby_tot");
  else if (c.kind === "Drache") {
    happen(s, "Drache_tot");
    if (s.story.dragon) s.story.dragon.state = "dead";
  }
}

