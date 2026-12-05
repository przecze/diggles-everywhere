// The jungle's creatures: hamsters run from gnomes and nibble caps lying about, caterpillars crawl, trolls attack a
// gnome they see and go home when it gets away (classes/characters/hamster.tcl, raupe.tcl, troll.tcl + t_procs.tcl),
// wukers wander, sniff at gnomes near by and run at one that comes close (wuker.tcl, w_procs.tcl).
// And the fight itself, both ways: a blow every so often while in reach, its damage from the weapon (data.ts FIGHT).
import { METAL, babyLives, babyRound, metalCreature, metalDeath } from "./metal.ts";
import { attackedByOrder, killed } from "./aggr.ts";
import { flyerInReach, isWing, wingStruck } from "./finale.ts";
import { BLOWS, BROOD, CATCH, CREATURE, PUPPETS, PUPPET, ENEMIES, FIGHT, FRESS, MONSTERS, MOVE, PLANT, SPIDER, TICKS_PER_S, WEAPON_PART, beat, bestShield, bestWeapon, blow, drawMove, fightParts, learnFight, trappedTicks, type Fighter } from "./data.ts";
import { CLAN0, type Creature, type Event, type Gnome, type Spider, type State, addItem, at, cloaked, random, spiderOf, spiderRemains, wound, xyOf } from "./state.ts";
import { grounded, moves, neighbours, onLadder, passable, reach, route, shut, solid, stand, walkable } from "./world.ts";

const dist = (s: State, a: number, b: number) => {
  const [ax, ay] = xyOf(s, a);
  const [bx, by] = xyOf(s, b);
  return Math.abs(ax - bx) + Math.abs(ay - by);
};

/** In reach for a blow: the same tile or one beside, above or below. */
export const nextTo = (s: State, a: number, b: number) => a === b || neighbours(s, a).includes(b);

/**
 * In reach for a shot: on the same row, open between, not further than the weapon carries (a slingshot shoots
 * straight across a tunnel).
 */
export function inShot(s: State, from: number, to: number, range: number): boolean {
  const [ax, ay] = xyOf(s, from);
  const [bx, by] = xyOf(s, to);
  if (ay !== by || Math.abs(ax - bx) > range) return false;
  for (let x = Math.min(ax, bx) + 1; x < Math.max(ax, bx); x++) if (s.tiles[ay * s.w + x] !== 0) return false;
  return true;
}

/** Where a creature can go: a climber anywhere a gnome can be, the others on floors; a closed door stops all but the
 * trolls at their own doors (TROLL_DOORS: openforclasses Troll). */
const can = (c: Creature) => {
  const base = CREATURE[c.kind].climbs ? stand : walkable;
  const troll = c.kind === "Troll";
  return (s: State, i: number) => base(s, i) && !shut(s, i, troll, "creature");
};

/** Damage done to a creature: it flinches, a hunted one is hunted, and at no hit points it dies and leaves its body. */
export function hurtCreature(s: State, c: Creature, damage: number, by: number): Event[] {
  // (Of Fenris only his feet take blows: FenrisFuss, fenris.ts; of the giant elf only her wings: finale.ts.)
  if (c.kind === "Fenris" || c.kind === "Riesenelfe") return [];
  // A training dummy is whole again at once and turns on the one that struck it (PUPPET).
  if (PUPPETS.includes(c.kind)) {
    c.hit = 0;
    c.hp = CREATURE[c.kind].hp;
    if (by) c.target = by;
    return [{ e: "hit", by, target: c.id, damage }];
  }
  c.hp -= damage;
  c.hit = 0;
  const ev: Event[] = [{ e: "hit", by, target: c.id, damage }];
  const sp = c.kind === "Spinne" && c.hp > 0 ? c.spider : undefined;
  // A spider struck on its ceiling lets go; one playing dead gets up to fight one that struck it from as near as 1.5
  // (evt_task_defend: end_deceiving), and lies on when the blow came from further off.
  if (sp?.way === "hang") letGo(s, c);
  if (sp?.way === "dead") {
    const striker = by ? foeById(s, by) : null;
    if (striker && far(s, striker.at, c.at) <= SPIDER.close) wake(s, c, striker);
    return ev;
  }
  // A monster hit fights back (evt_task_defend: attack_behaviour offensive), and so does the dragon baby, the colony's
  // own (drachenb.tcl evt_task_defend: fight_startfight, offensive); a plant only sprays.
  if ((MONSTERS.includes(c.kind) || c.kind === "Drachenbaby") && CREATURE[c.kind].walk > 0 && !c.target) c.target = by;
  if (c.hp > 0) return ev;
  // Dead in a fight (a blow, not a trap, a plant's spray or a stare: genericfight.tcl fight_checkhp), it counts toward
  // the player's aggressivity (aggr.ts).
  if (by && !c.trapped) killed(s, c);
  metalDeath(s, c);
  s.creatures = s.creatures.filter((x) => x !== c);
  const drop = CREATURE[c.kind].drops;
  if (drop) addItem(s, drop, c.at, c.dx);
  for (const k of c.pocket ?? []) addItem(s, k, c.at, c.dx);
  // A spider leaves its body (three times in ten falling apart by itself after its fall), or squashed to death its
  // crystal shell (SPIDER).
  if (c.kind === "Spinne") spiderRemains(s, c.at, c.dx, c.trapped?.how === "splat" ? "ore" : random(s) < SPIDER.shell ? SPIDER.clips.drohen_get_tot_a + SPIDER.apart : null);
  // (Its side's news when a gnome struck it: GameEvent.seat.)
  const killer = by ? s.gnomes.find((x) => x.id === by) : undefined;
  ev.push({ e: "killed", creature: c.id, kind: c.kind, by, ...(killer ? { seat: killer.owner } : {}), uses: [`creature:${c.kind}`] });
  // A wing of the giant elf broken (riesenelfe.tcl report_wing_status): all four, she falls.
  if (isWing(c.kind)) wingStruck(s, c);
  return ev;
}

/** Into a fight: the weapon drawn from its inventory for a foe at `at` (set_weapons), shown in its hand. */
export function drawWeapon(s: State, g: Gnome, at: number) {
  const parts = fightParts(g.xp);
  const [gx, gy] = xyOf(s, g.at);
  const [x, y] = xyOf(s, at);
  g.weapon = bestWeapon(g.inv.map((h) => h.kind), (p) => parts[p], Math.hypot(x - gx, y - gy) > FIGHT.far) as Gnome["weapon"];
  g.shield = bestShield(g.inv.map((h) => h.kind), parts.F_Defense, g.weapon) as Gnome["weapon"];
  // Who strikes is seen again (z_events.tcl: set_invisibility 0 0 before every fight_startfight).
  g.cloak = undefined;
}

/**
 * A fighter's beat, one tick (data.ts beat): a blow by hand every FIGHT.blow ticks, a weapon that shoots at each of its
 * clip's frames (the AK six times in its 29). True when a blow lands now. Its round over (busy back to 0), the next
 * begins: the weapon drawn and the move picked anew.
 */
export function beatTick(g: { busy: number; weapon?: string | null }): boolean {
  const b = beat(g.weapon);
  const t = ++g.busy;
  if (t >= b.len) g.busy = 0;
  return b.at.includes(t);
}
/** The reach of what a gnome holds: a weapon that shoots, its range (init/fight.tcl fight_weapon's rng); 0 by hand. */
export const shotRange = (g: Gnome) => (BLOWS.weapon[g.weapon ?? "none"]?.[1] === "ballist" ? (FIGHT.range[g.weapon!] ?? 0) : 0);

/** A gnome as one side of a blow: its weapon and its skill with it, or at defence when it is the one struck. */
export function gnomeFighter(g: Gnome, struck = false, wall = false): Fighter {
  const parts = fightParts(g.xp);
  // A weapon it hasn't the skill for stays in the belt: fists (get_best_weapon's least experience, fight.tcl).
  const able = g.weapon && parts[WEAPON_PART[g.weapon] ?? "F_Kungfu"] >= (BLOWS.weapon[g.weapon]?.[2] ?? 0) ? g.weapon : null;
  return { weapon: able, shield: g.shield, skill: struck ? parts.F_Defense : parts[WEAPON_PART[able ?? "none"] ?? "F_Kungfu"], life: g.owner >= CLAN0 ? (BLOWS.clans[g.owner - CLAN0 + 1] ?? BLOWS.life.gnome) : BLOWS.life.gnome, ...(struck ? { hp: g.hp } : {}), ...(wall ? { wall } : {}) };
}
/** Hanging on a wall or in a shaft, not standing on a floor or a ladder: there a fight goes by the wall's rows. */
export const hangs = (s: State, at: number) => !grounded(s, at) && !onLadder(s, at);
export const creatureFighter = (c: Creature, wall = false): Fighter => ({ table: c.kind, skill: 0, life: BLOWS.life[c.kind] ?? 1, hp: c.hp, ...(c.weapon ? { weapon: c.weapon } : {}), ...(c.shield ? { shield: c.shield } : {}), ...(wall ? { wall } : {}) });

/** A blow at a gnome: it flinches and wakes (rules.ts makes it stand and fight, or run), and learns to defend (the
 * engine: exp_F_Defense += the attacker's weapon's attrib-val, fists 2.5, × 0.0002). */
function hurtGnome(s: State, g: Gnome, c: Creature): Event[] {
  const { damage, clip } = blow(creatureFighter(c, hangs(s, c.at)), gnomeFighter(g, true, hangs(s, g.at)), () => random(s));
  c.swing = clip;
  learnFight(g.xp, "F_Defense", FIGHT.xp.none * FIGHT.xpStruck);
  const took = wound(s, g, damage);
  g.hit = 0;
  g.sleeping = false;
  // Struck while it climbs (on a wall, in a shaft, on a ladder) it comes off and drops to the floor below (the gnome's
  // own kletter_zu_fallen, bound to its fall cry and a cry of pain: z_soundinit.tcl; The owner 2026-11-15: "we definitely
  // had falling dwarfs", "you fall down on first hit"); the fall itself takes no life (CAct_Fall, docs/engine-re.md
  // "Falling"), the blow does.
  if (took > 0 && !grounded(s, g.at)) (g.falls = true), (g.path = []), (g.step = 0), (g.moving = false);
  return [{ e: "hit", by: c.id, target: g.id, damage: took }];
}

/** A training dummy: a blow back at the one that struck it while that one stands within its reach fighting it, at a
 * gnome's pace (fight_setactions_strikeback this 2.2; the attacker strikes first: check_first_strike). */
function dummyTick(s: State, c: Creature, ev: Event[]): Event[] {
  const g = c.target ? s.gnomes.find((x) => x.id === c.target) : undefined;
  if (!g || g.hp <= 0 || g.job?.j !== "fight" || g.job.creature !== c.id || far(s, g.at, c.at) > PUPPET.reach) {
    c.target = 0;
    return ev;
  }
  if (c.cool > 0) return ev;
  c.cool = FIGHT.blow;
  ev.push(...hurtGnome(s, g, c));
  return ev;
}

function stepAlong(s: State, c: Creature): boolean {
  if (!c.path.length) return false;
  const next = c.path[0];
  if (!can(c)(s, next)) {
    c.path = [];
    return false;
  }
  // Where on its last tile it will stop is settled as it sets off onto it, so the step ends there: picked on arrival,
  // it slid sideways to the new spot without a step (2026-11-11: "they move sideways sometimes").
  if (c.step === 0 && c.path.length === 1) c.dx = 0.3 + 0.4 * random(s);
  // A step no move makes is a lava brood's leap (leapRoute): turned to where it lands as it sets off.
  if (c.step === 0) {
    const leap = !moves(s, c.at).includes(next);
    if (leap) (c.gait = "leap"), (c.face = next % s.w > c.at % s.w ? 1 : -1);
    else if (c.gait === "leap") c.gait = "run";
  }
  if (c.stepLen === 0 || c.step === 0) c.stepLen = creatureStep(s, c, c.at, next);
  if (++c.step >= c.stepLen) {
    const [nx] = xyOf(s, next);
    const [cx] = xyOf(s, c.at);
    if (nx !== cx) c.face = nx > cx ? 1 : -1;
    c.at = next;
    c.path.shift();
    c.step = 0;
    // The next step's length now, so it walks on without a tick's halt at every tile (the view draws the step from it).
    c.stepLen = c.path.length ? creatureStep(s, c, c.at, c.path[0]) : 0;
    if (!c.path.length) c.gait = undefined;
  }
  return true;
}

/** Ticks a creature's step from a to b takes: up, down or along a wall its climb (a wuker's own clips; the others at
 * half their walk), else its walk, run or sniff. */
function creatureStep(s: State, c: Creature, a: number, b: number): number {
  const k = CREATURE[c.kind];
  if (!moves(s, a).includes(b)) return BROOD.leap.ticks;
  const wall = Math.abs(b - a) !== 1 || (k.climb !== undefined && !grounded(s, b) && !grounded(s, a));
  return wall ? (k.climb ?? k.walk * 2) : c.gait === "run" ? (k.run ?? k.walk) : c.gait === "sniff" ? (k.sniff ?? k.walk) : k.walk;
}

/** A few tiles about, where it can walk. */
function wander(s: State, c: Creature, around: number, far: number) {
  // Only to floors: a climber climbs on the way through a shaft, never to hang on a cave's or a tunnel's wall (the owner
  // 2026-11-10 21:48: "in the original it should never climb, only when crossing over a shaft or going up and down a
  // shaft"; the original's Calc1 prices every floor-to-wall step 266 against 1 along a floor, ORIGINAL_PATHFINDING_RE §2.3).
  const tiles = [...reach(s, c.at, 60, can(c))].filter((i) => i !== c.at && dist(s, i, around) <= far && walkable(s, i));
  if (!tiles.length) return;
  const t = tiles[Math.floor(random(s) * tiles.length)];
  c.path = route(s, c.at, (i) => i === t, 200, can(c)) ?? [];
}

/** Straight-line distance in tiles (vector_dist), for the wuker's ranges. */
const far = (s: State, a: number, b: number) => {
  const [ax, ay] = xyOf(s, a);
  const [bx, by] = xyOf(s, b);
  return Math.hypot(ax - bx, ay - by);
};

/** The most any player sees of a tile (get_max_fow without an owner: the max over the players). */
const fogAt = (s: State, tile: number) => Math.max(0, ...s.players.map((p) => (p.fog ? p.fog[tile] : 255)));

function nearestGnome(s: State, c: Creature, range: number): Gnome | null {
  let best: Gnome | null = null;
  let bd = range + 1;
  for (const g of s.gnomes) {
    // A baby is no Zwerg (baby.tcl's own class): the monsters' obj_query -class Zwerg never finds it. Nor do they see
    // one that drank an invisibility potion (set_invisibility: the engine's cloaked flag).
    if (g.baby || cloaked(s, g)) continue;
    const d = dist(s, g.at, c.at);
    if (d < bd) (bd = d), (best = g);
  }
  return best;
}

/** A monster's foe: a gnome, or a creature its script names (data.ts ENEMIES). */
export type Foe = Gnome | Creature;
const isGnome = (x: Foe): x is Gnome => "inv" in x;

/**
 * Whether a monster goes for this one (data.ts ENEMIES): never a baby (baby.tcl's own class, no Zwerg), one that
 * drank an invisibility potion (set_invisibility: the engine's cloaked flag), the dead, one squashed or turned to
 * stone, nor a spider up on its ceiling; the giant hamster only a player's gnome (`-owner 0`).
 */
function isFoe(s: State, c: Creature, x: Foe): boolean {
  if (x === c || x.hp <= 0 || x.trapped) return false;
  const kinds = ENEMIES[c.kind] ?? [];
  if (isGnome(x)) return kinds.includes("Zwerg") && !x.baby && !cloaked(s, x) && (c.kind !== "Riesenhamster" || x.owner < CLAN0);
  return kinds.includes(x.kind) && x.spider?.way !== "hang";
}

/** A monster's foes within `range` tiles straight (obj_query -range), nearest first. */
function foesNear(s: State, c: Creature, range: number): Foe[] {
  const out: [Foe, number][] = [];
  for (const x of [...s.gnomes, ...s.creatures]) {
    if (!isFoe(s, c, x)) continue;
    const d = far(s, x.at, c.at);
    if (d <= range) out.push([x, d]);
  }
  return out.sort((a, b) => a[1] - b[1]).map(([x]) => x);
}

/** The nearest foe within `range` tiles walked (a troll's eyes, as nearestGnome's). */
function nearestFoe(s: State, c: Creature, range: number): Foe | null {
  let best: Foe | null = null;
  let bd = range + 1;
  for (const x of [...s.gnomes, ...s.creatures]) {
    if (!isFoe(s, c, x)) continue;
    const d = dist(s, x.at, c.at);
    if (d < bd) (bd = d), (best = x);
  }
  return best;
}

/** A gnome or a creature by its id, while it lives. */
function foeById(s: State, id: number): Foe | null {
  return s.gnomes.find((x) => x.id === id && x.hp > 0) ?? s.creatures.find((x) => x.id === id && x.hp > 0) ?? null;
}

/** The foe a monster is after now: its target while that lives and, a gnome, it still sees it. */
function foeOf(s: State, c: Creature): Foe | null {
  if (!c.target) return null;
  const x = foeById(s, c.target);
  return x && isGnome(x) && cloaked(s, x) ? null : x;
}

/** A monster's blow at its foe: a gnome's as ever (hurtGnome); a creature's by the same tables both ways (fight.tcl). */
function strike(s: State, c: Creature, foe: Foe): Event[] {
  if (isGnome(foe)) return hurtGnome(s, foe, c);
  const { damage, clip } = blow(creatureFighter(c, hangs(s, c.at)), creatureFighter(foe, hangs(s, foe.at)), () => random(s));
  c.swing = clip;
  return hurtCreature(s, foe, damage, c.id);
}

/**
 * A monster at its foe, one tick: beside it, it turns to it and strikes when its blow is due (every `every` ticks);
 * else it goes for it at `gait`, to the floor beside it, not onto the wall above or below it (a wuker stood a tile up
 * once it fought), and not into it but where nothing else is in reach. A leap runs its course first. Its
 * way is found by `way` (its steps by default; a lava brood's with its leaps).
 */
function goFor(s: State, c: Creature, foe: Foe, ev: Event[], gait: Creature["gait"], every: number, way = (goal: (i: number) => boolean) => route(s, c.at, goal, 400, can(c))): Event[] {
  if (nextTo(s, c.at, foe.at)) {
    c.path = [];
    c.gait = undefined;
    const [fx] = xyOf(s, foe.at);
    const [cx] = xyOf(s, c.at);
    if (fx !== cx) c.face = fx > cx ? 1 : -1;
    if (c.cool <= 0) (c.cool = every), ev.push(...strike(s, c, foe));
    return ev;
  }
  if ((--c.wait <= 0 && c.gait !== "jump" && c.gait !== "leap") || !c.path.length) {
    c.wait = 5;
    const by = (i: number) => nextTo(s, i, foe.at) && (walkable(s, i) || !walkable(s, foe.at));
    c.path = way((i) => by(i) && i !== foe.at) ?? way(by) ?? [];
    if (c.path.length) c.gait = gait;
  }
  stepAlong(s, c);
  return ev;
}

/** How long a creature's clip sequence (its `act`) lasts, in ticks. */
const actTicks = (act: NonNullable<Creature["act"]>) => act.seq.reduce((n, [, f]) => n + f, 0);
/** Whether a creature's act plays on this tick: not yet played through, and no blow since it began broke it off (the
 * one that set it off, as a spider's getting up when struck, doesn't; the view's actNow the same). */
const acting = (s: State, c: Creature) => !!c.act && s.tick - c.act.t < actTicks(c.act) && !(c.hit === 1 && s.tick - c.act.t > 1);
/** Clips one after another, from now. */
const play = (s: State, c: Creature, clips: readonly string[], frames: Record<string, number>) => void (c.act = { seq: clips.map((k) => [k, frames[k] ?? 10] as [string, number]), t: s.tick });

/** One of a list by its chances of a hundred (t_procs.tcl get_next_action, get_next_pos); undefined past their sum. */
function byChance<T extends [number, ...unknown[]]>(s: State, list: T[]): T | undefined {
  const rnd = random(s) * 100;
  let ch = 0;
  for (const e of list) if (rnd < (ch += e[0])) return e;
  return undefined;
}

/** What a guard plays at a point (t_procs.tcl TR_sleep, TR_sleep_bed, TR_eatndrink, TR_gaehnen, TR_jucken, TR_scout...). */
function guardAct(s: State, name: string, args: (number | string)[]): NonNullable<Creature["act"]> | undefined {
  const F = FIGHT.guard.clips;
  const seq = (...clips: string[]): [string, number][] => clips.map((c) => [c, F[c] ?? 15]);
  const nums = args.filter((a): a is number => typeof a === "number");
  const dir = args.find((a): a is string => typeof a === "string");
  const times = (lo: number, hi: number) => lo + Math.floor(random(s) * (hi + 1 - lo));
  switch (name) {
    case "sleep": {
      const n = times(nums[0] ?? 4, nums[1] ?? 8);
      return { seq: seq("stehen_zu_liegen", ...Array<string>(n).fill("stehen_schlafen"), "liegen_zu_stehen"), t: s.tick, eyes: "lying" };
    }
    case "sleep_bed": {
      const bed = "abc"[Math.max(0, Math.min(2, (nums[0] ?? 1) - 1))];
      const n = times(nums[1] ?? 4, nums[2] ?? 8);
      return { seq: seq(`stehen_zu_bett_${bed}`, ...Array<string>(n).fill(`bett_${bed}_schlafen`), `bett_${bed}_zu_stehen`), t: s.tick, eyes: "bed", face: dir ?? "back" };
    }
    case "eatndrink": {
      const n = times(nums[0] ?? 4, nums[1] ?? 8);
      const meal: string[] = [];
      for (let k = 0; k < n; k++) meal.push(...(random(s) < 0.5 ? ["sitzen_fressen"] : ["sitzen_saufen_b", "sitzen_abwischen"]));
      return { seq: seq("stehen_zu_sitzen", ...meal, "sitzen_zu_stehen"), t: s.tick, eyes: "sitting", face: dir ?? "back" };
    }
    case "gaehnen":
      return { seq: seq("stehen_gaehnen"), t: s.tick };
    case "jucken":
      return { seq: seq("stehen_jucken"), t: s.tick };
    case "scout":
      return { seq: seq("stehen_spaehen"), t: s.tick };
    case "salutieren":
      return { seq: seq("stehen_salutieren"), t: s.tick };
    case "lookaround":
      return { seq: seq(`stehen_umschauen_${"abc"[Math.floor(random(s) * 3)]}`), t: s.tick };
    case "wait":
      return { seq: [["stehen_warten_a", Math.round((nums[0] ?? 2) * TICKS_PER_S)]], t: s.tick };
  }
  return undefined;
}

/**
 * A guard on its round, thinking at a point (t_procs.tcl handle_guard): first what it does there, by the point's
 * chances; then on to the next point: by the point's own chances, what is left of the hundred along its walkorder
 * (get_posinfo), near the point by its range; without a next one a few steps at random.
 */
function guardRound(s: State, c: Creature) {
  const here = c.round!.find((p) => p.nr === c.post);
  if (here && !c.acted) {
    c.acted = true;
    const pick = byChance(s, here.acts);
    const act = pick && guardAct(s, pick[1], pick.slice(2) as (number | string)[]);
    if (act) return void (c.act = act);
  }
  c.acted = false;
  let next = here && byChance(s, here.walk)?.[1];
  if (next === undefined && here && c.order?.length) {
    const k = c.order.indexOf(here.nr);
    if (k >= 0) next = c.order[(k + 1) % c.order.length];
  }
  const to = c.round!.find((p) => p.nr === next);
  if (!to) {
    wander(s, c, c.home, 6);
    c.wait = 20;
    return;
  }
  c.post = to.nr;
  const off = Math.round((random(s) * 2 - 1) * to.reach);
  c.path = route(s, c.at, (i) => i === to.at + off && walkable(s, i), 600, can(c)) ?? route(s, c.at, (i) => i === to.at, 600, can(c)) ?? [];
  c.wait = 5;
}

/**
 * A guard that sees a gnome (t_procs.tcl troll_alert): with an alarm point of its own and a troll lying or sitting
 * near that point it raises the alarm instead of going for the gnome alone. False: no alarm, it fights at once.
 */
function trollAlert(s: State, c: Creature, seen: Foe): boolean {
  const G = FIGHT.guard;
  const at = [...(c.alarms ?? [])].sort((a, b) => dist(s, a, c.at) - dist(s, b, c.at))[0];
  if (at === undefined) return false;
  const lying = (t: Creature) => (t.alert === undefined && !t.target && t.at === t.home && !!t.occ && t.occ !== "guard" && t.occ !== "salut") || !!t.act?.eyes;
  if (!s.creatures.some((t) => t !== c && t.kind === "Troll" && t.hp > 0 && dist(s, t.at, at) <= G.sleepers && lying(t))) return false;
  c.path = [];
  c.act = undefined;
  c.face = seen.at % s.w >= c.at % s.w ? 1 : -1;
  c.alarm = { foe: seen.id, at, step: "fright", until: s.tick + G.clips.stehen_erschrecken };
  return true;
}

/** The alarm, step by step: the fright, to the alarm point when it is far, the call, then every troll near comes. */
function trollAlarm(s: State, c: Creature) {
  const G = FIGHT.guard;
  const a = c.alarm!;
  const call = (clips: string[]) => {
    c.act = { seq: clips.map((k) => [k, G.clips[k]]), t: s.tick };
    a.step = "horn";
    a.until = s.tick + clips.reduce((n, k) => n + G.clips[k], 0);
  };
  if (a.step === "run") {
    if (stepAlong(s, c)) return;
    c.gait = undefined;
    return call(["stehen_quetschen"]);
  }
  if (s.tick < a.until) return;
  if (a.step === "fright") {
    if (dist(s, c.at, a.at) < G.near) return call(["stehen_alarm_start", `stehen_alarm_loop_${"abd"[Math.floor(random(s) * 3)]}`, "stehen_alarm_end", "stehen_quetschen"]);
    c.path = route(s, c.at, (i) => i === a.at, 600, can(c)) ?? [];
    c.gait = "run";
    a.step = "run";
    return;
  }
  // initiate_alarm: every troll within reach comes for the gnome (mstart_attack: up, at a run), the caller too.
  const E = FIGHT.trollEyes;
  const g = foeById(s, a.foe);
  c.alarm = undefined;
  c.act = undefined;
  if (!g) return void (c.alert = E.wake.guard);
  for (const t of s.creatures) {
    if (t.kind !== "Troll" || t.hp <= 0 || t.trapped !== undefined || dist(s, t.at, c.at) > G.wakes) continue;
    if (t !== c && !t.target && !t.alarm) {
      const rise = t.act?.eyes ? E.rise[t.act.eyes === "lying" ? "sleep" : t.act.eyes === "bed" ? "sleepbed" : "dicing"] : t.alert === undefined && t.occ && t.at === t.home ? E.rise[t.occ] : undefined;
      if (rise) t.rising = s.tick + rise;
      t.act = undefined;
    }
    if (t.alarm) continue;
    t.target = g.id;
    t.gait = "run";
    t.alert = E.wake[t.occ ?? "guard"] ?? 4;
    t.wait = 0;
  }
}

/** An alien plant, one tick (PLANT in data.ts; pflanzen.tcl search_for_victims, poison_victims, evt_attrib_update). */
function plantTick(s: State, c: Creature, ev: Event[]): Event[] {
  const p = (c.plant ??= { strength: 1, open: false, firing: false, close: 0, seen: [], old: [], rest: s.tick, pulses: 0 });
  const look = Math.round(PLANT.look * TICKS_PER_S);
  const beat = Math.round(PLANT.beat * TICKS_PER_S);
  const t = s.tick + c.id;
  const [cx, cy] = [(c.at % s.w) + c.dx, Math.floor(c.at / s.w)];
  const gap = (at: number, dx: number) => Math.hypot((at % s.w) + dx - cx, Math.floor(at / s.w) - cy);
  if (t % beat === 0) {
    if (p.strength > PLANT.least) p.strength -= PLANT.wane[p.firing ? 0 : 1];
    if (!p.open) {
      const loss = 1 - p.strength;
      if (p.pulses > 0) (p.strength += PLANT.pulse), p.pulses--, (p.rest = s.tick);
      else if (loss >= 0.05 && (s.tick - p.rest) / TICKS_PER_S > loss * PLANT.rest[0] + PLANT.rest[1] - c.hp * PLANT.rest[2]) p.pulses = Math.floor(loss * 9) + 1;
    }
    c.hp = Math.min(CREATURE.Alienpflanze.hp, c.hp + PLANT.heal);
  }
  // (Its queries, as every obj_query without -cloaked 1, don't find an invisible gnome: pflanzen.tcl.)
  const gnomes = () => s.gnomes.filter((g) => g.hp > 0 && !g.baby && !cloaked(s, g) && gap(g.at, g.dx) < PLANT.reach);
  const beasts = () => s.creatures.filter((x) => x !== c && PLANT.kinds.includes(x.kind) && gap(x.at, x.dx) < PLANT.reach);
  const poison = () => {
    for (const g of gnomes()) {
      wound(s, g, Math.min(1, PLANT.reach - gap(g.at, g.dx)) * PLANT.damage * p.strength * (g.shield ? PLANT.shield : 1));
      g.hit = 0;
      g.sleeping = false;
    }
    for (const x of beasts()) ev.push(...hurtCreature(s, x, Math.min(1, PLANT.reach - gap(x.at, x.dx)) * PLANT.damage * p.strength, 0));
  };
  if (t % look === 0) {
    const near = gnomes();
    const found = [...near.map((g) => g.id), ...beasts().map((x) => x.id)];
    const twice = found.filter((id) => p.seen.includes(id));
    // Found a third look running: it runs (cause_fleeing: its tasks cleared, run_away), unless it is fighting.
    for (const g of near) if (twice.includes(g.id) && p.old.includes(g.id) && g.job?.j !== "fight" && g.job?.j !== "brawl" && g.job?.j !== "flee") (g.path = []), (g.job = { j: "flee" });
    p.old = twice;
    p.seen = found;
    if (!found.length) {
      if (p.close > 0) p.close--;
      else if (p.firing) p.firing = false;
      else if (p.open) (p.open = false), (p.rest = s.tick);
    } else if (!p.open) p.open = true;
    else if (!p.firing) (p.close = PLANT.linger), (p.firing = true);
    else poison();
  } else if (p.firing && t % look === beat) poison();
  return ev;
}

/** The engine's angle from a plant to a point straight beside it (pflanzen.tcl find_victims, z equal: left 1.57,
 * right 4.71). Our gnomes walk one line of depth, so the side is all there is to aim by. */
const sideAngle = (dx: number) => (dx < 0 ? 1.57 : 4.71);
/** An angle's difference folded into -π..π (find_victims' anglediff). */
const fold = (d: number) => (d < -Math.PI ? d + 2 * Math.PI : d > Math.PI ? d - 2 * Math.PI : d);

/** A spitting plant, one tick (FRESS in data.ts; pflanzen.tcl Fresspflanze: evt_targetting find_victims, rotating). */
function fressTick(s: State, c: Creature, ev: Event[]): Event[] {
  const f = (c.fress ??= { aim: 1.57, open: false, cur: null, next: null, old: 0 });
  // Turning (state rotating: rotate_cont a step at a time, the engine's state steps taken as our ticks).
  if (f.want !== undefined) {
    const d = fold(f.want - f.aim);
    if (Math.abs(d) < 0.05) f.want = undefined;
    else f.aim = (f.aim + Math.sign(d) * FRESS.turn[f.open ? 1 : 0] + 2 * Math.PI) % (2 * Math.PI);
  }
  // evt_attrib_update, once a second: check_damage heals it.
  if ((s.tick + c.id) % TICKS_PER_S === 0) c.hp = Math.min(CREATURE.Fresspflanze.hp, c.hp + FRESS.heal);
  if ((s.tick + c.id) % Math.round(FRESS.look * TICKS_PER_S) !== 0) return ev;
  const [cx, cy] = [(c.at % s.w) + c.dx, Math.floor(c.at / s.w)];
  const spot = (at: number, dx: number): [number, number] => [(at % s.w) + dx, Math.floor(at / s.w)];
  // The shot of two looks before lands where it was aimed (current_victim; new_victim stays as it was when it doesn't
  // spit, so one standing where it was hit is hit again).
  const v = f.cur;
  if (v) {
    const g = s.gnomes.find((x) => x.id === v.id && x.hp > 0);
    const x = g ? null : s.creatures.find((y) => y.id === v.id);
    const at = g ? spot(g.at, g.dx) : x ? spot(x.at, x.dx) : null;
    if (at && Math.hypot(at[0] - v.x, at[1] - v.y) < FRESS.hit) {
      if (g) {
        wound(s, g, g.shield ? FRESS.shielded : FRESS.damage);
        g.hit = 0;
        g.sleeping = false;
        // Hit twice running: it runs (cause_fleeing), unless in a fight.
        if (f.old === g.id && g.job?.j !== "fight" && g.job?.j !== "brawl" && g.job?.j !== "flee") (g.path = []), (g.job = { j: "flee" });
      } else if (x) ev.push(...hurtCreature(s, x, FRESS.damage, c.id));
      f.old = v.id;
    }
  }
  f.cur = f.next;
  // Who is about (obj_query -class Zwerg Wuker Schwefelwuker Troll ...: a clan's gnomes too).
  const about = [
    ...s.gnomes.filter((g) => g.hp > 0 && !g.baby && !cloaked(s, g)).map((g) => ({ id: g.id, at: spot(g.at, g.dx) })),
    ...s.creatures.filter((x) => x !== c && FRESS.kinds.includes(x.kind)).map((x) => ({ id: x.id, at: spot(x.at, x.dx) })),
  ].map((o) => ({ ...o, d: Math.hypot(o.at[0] - cx, o.at[1] - cy) }));
  const near = about.filter((o) => o.d < FRESS.near);
  if (!near.length) {
    if (f.open) return (f.open = false), ev;
    const seen = about.filter((o) => o.d < FRESS.far).sort((a, b) => a.d - b.d)[0];
    f.want = seen ? sideAngle(seen.at[0] - cx) : undefined;
    return ev;
  }
  if (!f.open) return (f.open = true), ev;
  // The one its mouth points at most nearly; spat at when within half a radian.
  const best = near.map((o) => ({ o, angle: sideAngle(o.at[0] - cx), diff: Math.abs(fold(sideAngle(o.at[0] - cx) - f.aim)) })).sort((a, b) => a.diff - b.diff)[0];
  if (best.diff < FRESS.aim) {
    f.next = { id: best.o.id, x: best.o.at[0], y: best.o.at[1] };
    // The glob's way (create_particlesource 15: sideways by the distance, up a little).
    const d = best.o.d;
    const w = d < 3 ? Math.max(0, -0.01 + 0.03 * d) : 0.05 + 0.01 * d;
    const h = d < 3 ? -0.13 + 0.01 * d : -0.07 - 0.01 * d;
    f.spat = s.tick;
    f.dir = [w * -Math.sin(best.angle), h, w * 2 * Math.cos(best.angle)];
  }
  f.want = best.diff > FRESS.still ? best.angle : undefined;
  return ev;
}

export function creatureTick(s: State, c: Creature): Event[] {
  const ev: Event[] = [];
  c.hit++;
  if (c.cool > 0) c.cool--;
  // Fenris and his feet are his hall's (fenris.ts hallTick moves them), the giant elf and her wings the sky's
  // (finale.ts finaleTick flies them).
  if (c.kind === "Fenris" || c.kind === "FenrisFuss" || c.fly) return ev;
  if (PUPPETS.includes(c.kind)) return dummyTick(s, c, ev);
  if (c.kind === "Alienpflanze") return plantTick(s, c, ev);
  if (c.kind === "Fresspflanze") return fressTick(s, c, ev);
  // A spider on its ceiling holds on there, and lets go with its clip before it falls (spinne.tcl hanging, fall_down).
  if (c.kind === "Spinne" && spiderHolds(s, c)) return ev;
  // Nothing holds it here: it falls.
  if (c.falls && grounded(s, c.at)) c.falls = undefined;
  if (c.falls || (!stand(s, c.at) && !c.path.length)) {
    const below = c.at + s.w;
    if (below < s.tiles.length && s.tiles[below] === 0) {
      if (++c.step >= MOVE.fall) (c.step = 0), (c.at = below);
    } else c.falls = undefined;
    return ev;
  }
  // Squashed by a trap it lies there a while, turned to stone it stands so (its `state trapped`: down, held, up; data.ts
  // TRAPPED), then goes on.
  if (c.trapped) {
    if (++c.trapped.t < trappedTicks(c.kind, c.trapped.how)) return (c.path = []), ev;
    c.trapped = undefined;
  }
  if (c.paralyzed !== undefined) {
    if (c.paralyzed > s.tick) return (c.path = []), ev;
    c.paralyzed = undefined;
  }
  if (c.kind === "Krake" || c.kind === "Drache") return metalCreature(s, c, ev);
  if (c.kind === "Drachenbaby") return babyTick(s, c, ev);
  if (c.kind === "Spinne") return spiderTick(s, c, ev);
  if (c.kind === "Kristallbrut" || c.kind === "Lavabrut") return broodTick(s, c, ev);
  if (MONSTERS.includes(c.kind)) return monsterTick(s, c, ev);
  if (stepAlong(s, c)) return ev;
  if (--c.wait > 0) return ev;
  if (c.kind === "Hamster") {
    // A gnome near: away from it, as far as it can get in a few hops.
    const g = nearestGnome(s, c, CREATURE.Hamster.scan);
    if (g) {
      c.wait = 8;
      const tiles = [...reach(s, c.at, 40, walkable)];
      let best = c.at;
      for (const t of tiles) if (dist(s, t, g.at) > dist(s, best, g.at)) best = t;
      if (best !== c.at) c.path = route(s, c.at, (i) => i === best, 200, walkable) ?? [];
      return ev;
    }
    // A cap lying where it is: eaten.
    const cap = s.items.find((i) => i.kind === "Pilzhut" && i.at === c.at && !i.claim);
    if (cap) {
      s.items = s.items.filter((i) => i !== cap);
      c.wait = 40;
      return ev;
    }
    const near = reach(s, c.at, 80, walkable);
    const food = s.items.find((i) => i.kind === "Pilzhut" && !i.claim && near.has(i.at) && dist(s, i.at, c.at) <= 6);
    if (food && random(s) < 0.3) {
      c.path = route(s, c.at, (i) => i === food.at, 200, walkable) ?? [];
      c.wait = 10;
      return ev;
    }
    if (random(s) < 0.5) wander(s, c, c.at, 4);
    c.wait = 15 + Math.floor(random(s) * 40);
    return ev;
  }
  // A caterpillar crawls on and on (raupe.tcl crawl_free: two to four units to a place near, then at once the next;
  // only with no place found it waits three seconds). It was mostly still here, so its crawl was hardly seen (the owner
  // 2026-11-12 07:31 "raupe still has no anim").
  wander(s, c, c.at, 4);
  c.wait = c.path.length ? 1 : 30;
  return ev;
}

/**
 * The dragon baby, one tick (metal.ts has its ways): well again by and by, its flames burning on; struck, at whoever
 * struck it as a monster goes for its foe (fight_doapproach: walking, animset 0), biting as often as its bite's clip
 * lasts, and back to its round once that one is dead or more than 10 off; else its round, clip after clip.
 */
function babyTick(s: State, c: Creature, ev: Event[]): Event[] {
  const B = METAL.baby;
  babyLives(s, c, ev);
  const foe = foeOf(s, c);
  if (foe && far(s, foe.at, c.at) <= B.follow) {
    c.act = undefined;
    if (c.idle) c.idle.sits = undefined;
    return goFor(s, c, foe, ev, undefined, B.blow);
  }
  if (c.target) (c.target = 0), (c.path = []), (c.gait = undefined);
  if (acting(s, c) || stepAlong(s, c)) return ev;
  return babyRound(s, c, ev, {
    to: (x, tile) => void (x.path = route(s, x.at, (i) => nextTo(s, i, tile), 400, can(x)) ?? []),
    about: (x, n) => wander(s, x, x.at, n),
  });
}

/**
 * A monster, one tick: a troll (t_procs.tcl: attacks a gnome it sees, goes home when it gets away) or a wuker
 * (wuker.tcl state idle, w_procs.tcl find_enemy: wanders, sniffs at a gnome near by, runs at one close and fights it).
 * Beside its gnome it strikes every so often (fight.tcl's blows).
 */
function monsterTick(s: State, c: Creature, ev: Event[]): Event[] {
  const troll = c.kind === "Troll";
  const blows = troll ? FIGHT.troll : FIGHT.wuker;
  // (One that turned invisible meanwhile is lost to it, as one that got away.)
  const g = foeOf(s, c);
  // (Called by the alarm it runs to where the gnome is, however far that was, and looks 18 round there: start_attack.)
  const leash = c.gait === "run" ? FIGHT.guard.called : FIGHT.troll.leash;
  if (c.target && troll && (!g || dist(s, c.at, c.home) > leash || dist(s, g.at, c.at) > leash)) {
    // It got away (or is gone): home again.
    c.target = 0;
    c.gait = undefined;
    c.path = route(s, c.at, (i) => i === c.home, 600, can(c)) ?? [];
  } else if (c.target && !troll && (!g || g.hp <= 0 || far(s, g.at, c.at) > FIGHT.wuker.follow)) {
    // Too far off (fight_doapproach: "target has fled"): back to its own ways.
    c.target = 0;
    c.path = [];
    c.gait = undefined;
    c.wait = 10;
  }
  if (g && c.target) {
    c.fidget = undefined;
    // (Struck in the middle of its round's act or its alarm: it fights.)
    if (troll) (c.act = undefined), (c.alarm = undefined);
    // Up from its bed, the floor or its seat before it goes anywhere (get_up; a blow on it has it up at once).
    if (troll && c.rising !== undefined) {
      if (c.rising > s.tick && c.hit > 5 && !nextTo(s, c.at, g.at)) return ev;
      c.rising = undefined;
    }
    // A wuker runs at it (run_pos_obj: animset 1); a troll goes as it goes (at a run when the alarm called it).
    return goFor(s, c, g, ev, troll ? c.gait : "run", blows.blow);
  }
  if (troll && c.alarm) return trollAlarm(s, c), ev;
  // In the middle of what it does at a point of its round: it looks about now and then, by how it lies or sits.
  if (troll && c.act) {
    const G = FIGHT.guard;
    const E = FIGHT.trollEyes;
    const over = s.tick - c.act.t >= c.act.seq.reduce((n, [, f]) => n + f, 0);
    if (over) (c.act = undefined), (c.wait = 0);
    else if ((s.tick + c.id) % G.look === 0) {
      const scan = c.scan ?? CREATURE.Troll.scan;
      // (find_enemy looks only where some player's fog is lifted: get_max_fow < 10 returns at once.)
      const seen = fogAt(s, c.at) < FIGHT.wuker.fog ? null : nearestFoe(s, c, c.act.eyes === "lying" ? E.lying : c.act.eyes === "bed" ? E.bed : c.act.eyes === "sitting" ? scan * E.sitting : scan);
      if (seen && route(s, c.at, (i) => nextTo(s, i, seen.at), 300, can(c))) {
        // (Up first from where it lay or sat.)
        const rise = c.act.eyes === "lying" ? E.rise.sleep : c.act.eyes === "bed" ? E.rise.sleepbed : c.act.eyes === "sitting" ? E.rise.dicing : 0;
        c.act = undefined;
        if (rise) c.rising = s.tick + rise;
        c.target = seen.id;
        c.alert = E.wake.guard;
      }
      return ev;
    } else return ev;
  }
  if (stepAlong(s, c)) return ev;
  if (--c.wait > 0) return ev;
  c.fidget = undefined;
  if (troll) {
    // Getting up (from its bed, the floor, its seat) before it goes for anyone.
    if (c.rising !== undefined) {
      if (c.rising > s.tick) return ev;
      c.rising = undefined;
    }
    c.wait = 10;
    // Its eyes by what it does (get_act_scanrange): alert after a fight, else its occupation's.
    const E = FIGHT.trollEyes;
    const working = c.alert === undefined;
    const range = !working ? E.alert : c.occ === "sleep" ? E.lying : c.occ === "sleepbed" ? E.bed : c.occ === "dicing" || c.occ === "cards" ? (c.scan ?? CREATURE.Troll.scan) * E.sitting : (c.scan ?? CREATURE.Troll.scan);
    const seen = fogAt(s, c.at) < FIGHT.wuker.fog ? null : nearestFoe(s, c, range);
    if (seen && route(s, c.at, (i) => nextTo(s, i, seen.at), 300, can(c))) {
      // A guard at work that has an alarm point and someone there to wake raises the alarm first (scan_for_enemy:
      // troll_alert); another at work tells those about it, who look up (notify_gamblers).
      if (working && (c.occ === "guard" || c.occ === "salut") && trollAlert(s, c, seen)) return ev;
      if (working && c.occ && c.occ !== "guard" && c.occ !== "salut")
        for (const t of s.creatures) if (t !== c && t.kind === "Troll" && t.hp > 0 && !t.target && t.alert === undefined && !t.alarm && dist(s, t.at, c.at) <= 8) (t.alert = E.wake[t.occ ?? "guard"] ?? 4), (t.wait = 0);
      // Off its bed or its seat first.
      const rise = working && c.occ ? E.rise[c.occ] : undefined;
      if (rise && c.at === c.home) c.rising = s.tick + rise;
      c.target = seen.id;
      c.alert = E.wake[c.occ ?? "guard"] ?? 4;
      return ev;
    }
    // After a fight it waits about, looking hard (get_next_wait: 2 or 3 tiles at random a cycle), then back to work.
    if (c.alert !== undefined) {
      if (--c.alert <= 0) {
        c.alert = undefined;
        c.path = route(s, c.at, (i) => i === c.home, 600, can(c)) ?? [];
      } else wander(s, c, c.at, 2 + Math.floor(random(s) * 2));
      c.wait = E.cycle;
      return ev;
    }
    // At work: a guard walks its round; the others keep to their place (their bed, seat or post).
    if (c.occ && c.occ !== "guard") {
      if (c.at !== c.home) c.path = route(s, c.at, (i) => i === c.home, 600, can(c)) ?? [];
      c.wait = 40;
      return ev;
    }
    // A guard with a round from its template walks it (handle_guard); one without wanders about its place.
    if (c.round?.length) return guardRound(s, c), ev;
    if (random(s) < 0.3) wander(s, c, c.home, 5);
    c.wait = 20 + Math.floor(random(s) * 40);
    return ev;
  }
  // A wuker looks only where a player sees it; a foe near (a gnome, or a creature it goes for): at it, or sniff about.
  if (fogAt(s, c.at) >= FIGHT.wuker.fog) {
    const near = foesNear(s, c, FIGHT.wuker.sniff);
    for (const x of near) {
      if (far(s, x.at, c.at) > CREATURE[c.kind].scan) break;
      if (!route(s, c.at, (i) => nextTo(s, i, x.at), 300, can(c))) continue;
      c.target = x.id;
      c.wait = 0;
      return ev;
    }
    if (near.length) {
      c.gait = "sniff";
      wander(s, c, c.at, 3 + Math.floor(random(s) * 2));
      if (!c.path.length) c.gait = undefined;
      c.wait = 2;
      return ev;
    }
  }
  // Four times in five a few steps about; else a fidget, or three seconds' rest.
  if (random(s) < 0.8) {
    wander(s, c, c.at, 2 + Math.floor(random(s) * 2));
    c.wait = 2;
    return ev;
  }
  const f = Math.floor(random(s) * 8);
  if (f < 7) c.fidget = f;
  c.wait = f < 7 ? 20 + Math.floor(random(s) * 15) : 30;
  return ev;
}

/** A spider's place across, in tiles (its tile and where in it). */
const across = (s: State, x: Foe) => (x.at % s.w) + x.dx;

/**
 * A spider on its ceiling (spinne.tcl state hanging): every 2 s it looks at the ground under it and lets go when a
 * foe there sets it off (watch_passers); it holds on meanwhile. Letting go, its clip plays first (hangtofall), then it
 * falls (spiderTick has it land). True while it holds on.
 */
function spiderHolds(s: State, c: Creature): boolean {
  const sp = c.spider;
  if (!sp) return false;
  if (sp.way === "hang") {
    c.path = [];
    if ((s.tick + c.id) % SPIDER.look === 0 && passersBy(s, c, sp)) letGo(s, c);
    return true;
  }
  if (sp.drop && c.act && s.tick - c.act.t < actTicks(c.act)) return true;
  if (sp.drop && !c.falls && !grounded(s, c.at)) (c.falls = true), (c.step = 0), (c.act = undefined);
  return false;
}

/** A hanging spider lets go (fall_down: hangtofall, then the fall; it strays after). */
function letGo(s: State, c: Creature) {
  const sp = c.spider!;
  sp.way = "stray";
  sp.drop = true;
  c.path = [];
  play(s, c, ["haengen_zu_fallen"], SPIDER.clips);
}

/**
 * Whether a foe under a hanging spider has it let go (watch_passers): within its range down, and across within its
 * range (fallon approach), within 0.4 of that (under), or (passed) one it once saw on one side now on the other.
 */
function passersBy(s: State, c: Creature, sp: Spider): boolean {
  const x0 = across(s, c);
  const row = Math.floor(c.at / s.w);
  const close = sp.range * SPIDER.under;
  const under: [number, number][] = [];
  for (const x of [...s.gnomes, ...s.creatures]) {
    if (!isFoe(s, c, x)) continue;
    const down = Math.floor(x.at / s.w) - row;
    if (down >= 0 && down <= sp.range) under.push([x.id, across(s, x) - x0]);
  }
  if (sp.fallon === "under") return under.some(([, d]) => Math.abs(d) <= close);
  if (sp.fallon === "approach") return under.some(([, d]) => Math.abs(d) <= sp.range);
  const left = under.filter(([, d]) => d >= -sp.range && d <= -close).map(([id]) => id);
  const right = under.filter(([, d]) => d >= close && d <= sp.range).map(([id]) => id);
  const [wasLeft, wasRight] = sp.seen ?? [[], []];
  if (left.some((id) => wasRight.includes(id)) || right.some((id) => wasLeft.includes(id))) return true;
  sp.seen = [[...new Set([...wasLeft, ...left])], [...new Set([...wasRight, ...right])]];
  return false;
}

/** A spider playing dead gets up for a foe (end_deceiving): at it when it is in front (tot_a_zu_drohen), else up and
 * round (tot_a_zu_stehen); then it fights it. */
function wake(s: State, c: Creature, foe: Foe) {
  const sp = c.spider!;
  sp.way = "stray";
  const d = across(s, foe) - across(s, c);
  const ahead = d === 0 || d > 0 === c.face > 0;
  if (d !== 0) c.face = d > 0 ? 1 : -1;
  play(s, c, [ahead ? "tot_a_zu_drohen" : "tot_a_zu_stehen"], SPIDER.clips);
  c.target = foe.id;
  c.path = [];
}

/**
 * A spider, one tick (spinne.tcl; data.ts SPIDER): its clip plays out first (play_anim), unless a blow breaks it off;
 * landed from its ceiling it gets up; with a foe it fights (and, losing, may play dead); else by its way: lying as
 * dead, waiting still, exploring toward the colony, or straying.
 */
function spiderTick(s: State, c: Creature, ev: Event[]): Event[] {
  const sp = (c.spider ??= spiderOf());
  if (sp.drop && !c.falls) {
    sp.drop = undefined;
    play(s, c, ["fallen_zu_stehen"], SPIDER.clips);
  }
  if (acting(s, c)) return ev;
  c.act = undefined;
  const foe = foeOf(s, c);
  // One that got away (more than 10 off: fight_doapproach's "target has fled"), or is gone: back to its ways.
  if (c.target && (!foe || far(s, foe.at, c.at) > FIGHT.wuker.follow)) (c.target = 0), (c.path = []), (c.gait = undefined), (c.wait = SPIDER.idle);
  if (foe && c.target) {
    if (c.hit === 1 && feigns(s, c)) return ev;
    return goFor(s, c, foe, ev, c.gait === "jump" ? "jump" : "run", FIGHT.wuker.blow);
  }
  // Exploring, it keeps an eye out on its way (check_contact, every second).
  if (sp.way === "explore" && (s.tick + c.id) % SPIDER.contact === 0 && contact(s, c, sp)) return ev;
  if (stepAlong(s, c)) return ev;
  if (--c.wait > 0) return ev;
  if (sp.way === "dead") {
    // (Lying in its pose: deceiving, every 2 s a look for a foe right by it.)
    const row = Math.floor(c.at / s.w);
    const by = [...s.gnomes, ...s.creatures].find((x) => isFoe(s, c, x) && Math.floor(x.at / s.w) === row && Math.abs(across(s, x) - across(s, c)) <= SPIDER.close);
    if (by) wake(s, c, by);
    c.wait = SPIDER.look;
    return ev;
  }
  if (sp.way === "still") return seeAndLeap(s, c, sp), ev;
  if (sp.way === "explore") return exploreOn(s, c, sp), ev;
  // Straying (state straying): any foe within 6 it can get at is fought (find_enemy); else now and then a few steps
  // or spinning itself in three times, mostly its idle (stehen_warten_b) and a second's rest.
  for (const x of foesNear(s, c, SPIDER.scan)) {
    if (!route(s, c.at, (i) => nextTo(s, i, x.at), 300, can(c))) continue;
    c.target = x.id;
    c.wait = 0;
    return ev;
  }
  const r = Math.floor(random(s) * 8);
  if (r === 0) {
    wander(s, c, c.at, 2);
    c.wait = 1;
    if (c.path.length) return ev;
  }
  if (r === 1) return play(s, c, Array(SPIDER.spin).fill("stehen_einspinnen"), SPIDER.clips), ev;
  c.wait = SPIDER.idle;
  return ev;
}

/**
 * A still spider's look (state waiting, see_enemy, every 2 s): a foe within 6 on its floor or no more than 3 rows off
 * it goes for, more than 3 away with a long leap (jump_to: animset 2), nearer at a run; it strays after.
 */
function seeAndLeap(s: State, c: Creature, sp: Spider) {
  c.wait = SPIDER.look;
  const row = Math.floor(c.at / s.w);
  for (const x of foesNear(s, c, SPIDER.still.reach)) {
    if (Math.abs(Math.floor(x.at / s.w) - row) > SPIDER.still.rows) continue;
    const by = (i: number) => nextTo(s, i, x.at) && i !== x.at && walkable(s, i);
    const path = route(s, c.at, by, 300, can(c));
    if (!path) continue;
    c.path = path;
    c.gait = far(s, x.at, c.at) > SPIDER.still.leap ? "jump" : "run";
    c.target = x.id;
    c.wait = 5;
    sp.way = "stray";
    return;
  }
}

/**
 * An exploring spider's look on its way (check_contact): before it got there a foe within 5 (3 where no player sees
 * it) has it run home to its base and wait there as a still one (return_to_base); once
 * there, a foe within 1.5 on its floor has it stray (and fight). True when it changed its ways.
 */
function contact(s: State, c: Creature, sp: Spider): boolean {
  if (sp.base === undefined) return false;
  if (!sp.done) {
    const met = foesNear(s, c, fogAt(s, c.at) >= FIGHT.wuker.fog ? SPIDER.met.seen : SPIDER.met.dark)[0];
    if (!met) return false;
    sp.done = true;
    sp.way = "still";
    c.path = route(s, c.at, (i) => i === sp.base, 3000, can(c)) ?? [];
    c.gait = c.path.length ? "run" : undefined;
    c.wait = SPIDER.look;
    return true;
  }
  const row = Math.floor(c.at / s.w);
  if (![...s.gnomes, ...s.creatures].some((x) => isFoe(s, c, x) && Math.floor(x.at / s.w) === row && Math.abs(across(s, x) - across(s, c)) <= SPIDER.close)) return false;
  sp.way = "stray";
  c.wait = 0;
  return true;
}

/**
 * An exploring spider (initiate_exploring, search_for_player, explore_walk): its base first, an Info_Pos_Spinne within
 * its range (without one it is a still one); then the places to try, every 8 tiles within its explorerange of its
 * base where there is a floor within 10, the nearest to the middle of the players' gnomes and buildings first; it
 * walks to the first it can get to. Arrived (or with nowhere left to try), it idles there: now and then a few steps.
 */
function exploreOn(s: State, c: Creature, sp: Spider) {
  if (sp.base === undefined) {
    const x0 = across(s, c);
    const y0 = Math.floor(c.at / s.w) + 0.5;
    const mark = (s.story.infos ?? []).find((o) => o.cls === "Info_Pos_Spinne" && Math.hypot(o.x - x0, o.y - y0) <= sp.range);
    if (!mark) return void (sp.way = "still");
    const mx = Math.max(0, Math.min(s.w - 1, Math.floor(mark.x)));
    let my = Math.max(0, Math.min(s.h - 1, Math.floor(mark.y - 0.01)));
    while (my + 1 < s.h && !walkable(s, at(s, mx, my)) && s.tiles[at(s, mx, my + 1)] === 0) my++;
    sp.base = at(s, mx, my);
    sp.goals = exploreGoals(s, c, sp);
  }
  if (!sp.done && !c.path.length) {
    // Arrived where it set off for (walkresult 4); else (a way cut off, or none yet) on to the next it can get to.
    if (sp.to !== undefined && c.at === sp.to) sp.done = true;
    while (!sp.done && sp.goals?.length) {
      const goal = sp.goals.shift()!;
      const path = route(s, c.at, (i) => i === goal, 4000, can(c));
      if (!path) continue;
      sp.to = goal;
      if (!path.length) break;
      c.path = path;
      c.wait = 1;
      return;
    }
    sp.done = true;
  }
  // (Exploring there: its idle, and one time in ten a few steps on the floor: state exploring.)
  if (grounded(s, c.at) && random(s) < 0.1) wander(s, c, c.at, 2);
  c.wait = SPIDER.rest;
}

/** The places an exploring spider tries, nearest the colony's middle first (search_for_player). */
function exploreGoals(s: State, c: Creature, sp: Spider): number[] {
  const pts: [number, number][] = [];
  for (const g of s.gnomes) if (g.owner < CLAN0 && g.hp > 0) pts.push([across(s, g), Math.floor(g.at / s.w)]);
  for (const b of s.buildings) if (b.owner < CLAN0 && b.built) pts.push([b.x + b.w / 2, b.y]);
  if (!pts.length) return [];
  const mx = pts.reduce((n, p) => n + p[0], 0) / pts.length;
  const my = pts.reduce((n, p) => n + p[1], 0) / pts.length;
  const [bx, by] = xyOf(s, sp.base!);
  const r = SPIDER.grid * Math.floor(Math.abs(sp.explore) / SPIDER.grid);
  const out: [number, number][] = [];
  for (let i = -r; i <= r; i += SPIDER.grid)
    for (let j = -r; j <= r; j += SPIDER.grid) {
      if (Math.hypot(i, j) >= r + 1) continue;
      const spot = floorNear(s, bx + i, by + j, SPIDER.place);
      if (spot !== null && !out.some(([t]) => t === spot)) out.push([spot, Math.hypot(bx + i - mx, by + j - my)]);
    }
  return out.sort((a, b) => a[1] - b[1]).map(([t]) => t);
}

/** The floor tile nearest (x, y) within `r` (get_place_long), or null. */
function floorNear(s: State, x: number, y: number, r: number): number | null {
  let best: number | null = null;
  let bd = Infinity;
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      const tx = x + dx;
      const ty = y + dy;
      if (tx < 0 || ty < 0 || tx >= s.w || ty >= s.h) continue;
      const d = dx * dx + dy * dy;
      if (d > r * r || d >= bd) continue;
      const i = at(s, tx, ty);
      if (walkable(s, i)) (best = i), (bd = d);
    }
  return best;
}

/**
 * Hurt and losing, a spider plays dead (after_fight): under 0.8, the others of its kind fighting within 7 with fewer
 * hit points together than it has, and the gnomes fighting within 8 half again as many as those. It lets go of its
 * foe; the gnomes fighting it of their own accord let it be (rules.ts), and it lies until one comes by or strikes it.
 */
function feigns(s: State, c: Creature): boolean {
  if (c.hp >= SPIDER.hurt) return false;
  const kin = s.creatures.filter((x) => x !== c && x.kind === "Spinne" && x.target && far(s, x.at, c.at) <= SPIDER.friends).reduce((n, x) => n + x.hp, 0);
  const foes = s.gnomes.filter((g) => (g.job?.j === "fight" || g.job?.j === "brawl") && far(s, g.at, c.at) <= SPIDER.foes).reduce((n, g) => n + g.hp, 0);
  if (!kin || !foes || !(kin < c.hp && foes > kin * SPIDER.odds)) return false;
  c.target = 0;
  c.path = [];
  c.gait = undefined;
  c.spider!.way = "dead";
  play(s, c, ["stehen_zu_drohen", "drohen_get_tot_a"], SPIDER.clips);
  c.wait = SPIDER.look;
  return true;
}

/**
 * A crystal brood, one tick (brut.tcl; data.ts BROOD): its clip plays out first, unless a blow breaks it off; with a
 * foe it goes for it at a run and fights; else a foe beside it (find_enemy_near) or further off (find_enemy_far: across
 * its scan_range, 3 rows up to 2 down, or one another told it of within twice that), which it tells the broods of its
 * kind within 10 of and roars at first (call_others); else one of its eight idle things.
 */
function broodTick(s: State, c: Creature, ev: Event[]): Event[] {
  if (acting(s, c)) return ev;
  c.act = undefined;
  // A leap runs its course.
  if (c.gait === "leap" && c.step > 0 && stepAlong(s, c)) return ev;
  const scan = BROOD.scan[c.kind] ?? BROOD.scan.Kristallbrut;
  const foe = foeOf(s, c);
  const lava = c.kind === "Lavabrut";
  const way = (from: number, goal: (i: number) => boolean) => route(s, from, goal, 400, can(c)) ?? (lava ? leapRoute(s, c, from, goal) : null);
  // (try_reach_enemy gives it up once it is more than twice its scan_range away.)
  if (c.target && (!foe || far(s, foe.at, c.at) > scan * 2)) (c.target = 0), (c.path = []), (c.gait = undefined), (c.tries = undefined);
  if (foe && c.target) {
    // At where it leaps from, the lava brood waits for its tries to let it (try_reach_enemy: data.ts BROOD.leap).
    if (lava && c.step === 0 && c.path.length && !moves(s, c.at).includes(c.path[0]) && far(s, foe.at, c.at) - (c.tries ?? 0) >= BROOD.leap.near) {
      if ((s.tick + c.id) % BROOD.leap.every === 0) c.tries = (c.tries ?? 0) + 1;
      return ev;
    }
    if (c.gait === "leap" && c.step === 0) c.tries = undefined;
    return goFor(s, c, foe, ev, "run", FIGHT.wuker.blow, (goal) => way(c.at, goal));
  }
  if (stepAlong(s, c)) return ev;
  if (--c.wait > 0) return ev;
  const [cx, cy] = xyOf(s, c.at);
  const can_ = (x: Foe) => !!way(c.at, (i) => nextTo(s, i, x.at));
  const close = foesNear(s, c, BROOD.near).find((x) => Math.abs(Math.floor(x.at / s.w) - cy) <= BROOD.rows && can_(x));
  if (close) return (c.target = close.id), (c.wait = 0), ev;
  c.told = (c.told ?? []).filter((id) => {
    const x = foeById(s, id);
    return !!x && far(s, x.at, c.at) < scan * 2;
  });
  const told = c.told;
  const seen = foesNear(s, c, scan * 2).find((x) => {
    const [fx, fy] = xyOf(s, x.at);
    return ((Math.abs(fx - cx) <= scan && fy - cy >= -BROOD.up && fy - cy <= BROOD.down) || told.includes(x.id)) && can_(x);
  });
  if (seen) {
    for (const b of s.creatures) if (b !== c && b.kind === c.kind && far(s, b.at, c.at) <= BROOD.call && !b.told?.includes(seen.id)) (b.told ??= []).push(seen.id);
    play(s, c, BROOD.roar[Math.floor(random(s) * BROOD.roar.length)], BROOD.clips);
    const d = across(s, seen) - across(s, c);
    if (d !== 0) c.face = d > 0 ? 1 : -1;
    c.target = seen.id;
    return ev;
  }
  // Idle: one of eight, each played through before the next (state idle).
  const r = Math.floor(random(s) * 8);
  if (r === 0) {
    wander(s, c, c.at, BROOD.steps[0] + Math.floor(random(s) * (BROOD.steps[1] - BROOD.steps[0] + 1)));
    c.wait = 1;
    if (c.path.length) return ev;
  } else if (r <= BROOD.idle.length) return play(s, c, BROOD.idle[r - 1], BROOD.clips), ev;
  else if (random(s) * BROOD.pee < 1) return play(s, c, BROOD.peeing, BROOD.clips), ev;
  c.wait = 1;
  return ev;
}

/**
 * A lava brood's way with its leaps (brut.tcl try_reach_enemy, salto_forward; data.ts BROOD.leap): breadth first over
 * its steps and the saltos it could take from each floor, to a tile `goal` accepts; its tiles in order, a leap's
 * landing being one no step reaches from the tile before it (stepAlong). The original leaps only where its walk fails,
 * to the free place nearest itself in its box, again and again where that gains nothing; ours leaps where its way
 * needs it. The spin jump over a foe (fight_trick, spin_jump) is reached only in fight mode 5, which genericfight.tcl
 * never sets: the original never plays it, nor does ours.
 */
function leapRoute(s: State, c: Creature, from: number, goal: (i: number) => boolean, limit = 400): number[] | null {
  const ok = can(c);
  const prev = new Map<number, number>([[from, -1]]);
  const queue = [from];
  for (let q = 0; q < queue.length && q < limit; q++) {
    const i = queue[q];
    if (i !== from && goal(i)) {
      const path = [i];
      for (let p = prev.get(i)!; p !== from; p = prev.get(p)!) path.unshift(p);
      return path;
    }
    for (const n of [...moves(s, i).filter((t) => ok(s, t)), ...leaps(s, c, i)]) if (!prev.has(n)) prev.set(n, i), queue.push(n);
  }
  return null;
}

/**
 * Where a lava brood on tile `i` could land a salto (brut.tcl check_hmap, salto_forward; data.ts BROOD.leap): floors
 * 1 to `across` tiles to one side, `up` row up to `down` rows down, its own column and the next that way open in its
 * row and the one above (the hmap), nothing solid under an `arc` of a tile over the way. Only to a side it can't walk
 * on (try_reach_enemy jumps where no place that way is found to walk to): over a gap or a drop, never along a floor.
 */
function leaps(s: State, c: Creature, i: number): number[] {
  const L = BROOD.leap;
  const ok = can(c);
  const [cx, cy] = xyOf(s, i);
  const walks = moves(s, i).filter((t) => ok(s, t));
  const clear = (tx: number, ty: number) => {
    for (let k = 1; k < 10; k++) {
      const f = k / 10;
      if (solid(s, Math.floor(cx + 0.5 + (tx - cx) * f), Math.floor(cy + 0.5 + (ty - cy) * f - L.arc * 4 * f * (1 - f)))) return false;
    }
    return true;
  };
  const out: number[] = [];
  for (const dir of [-1, 1]) {
    if (walks.some((t) => (t % s.w) - cx === dir) || solid(s, cx, cy - 1) || solid(s, cx + dir, cy) || solid(s, cx + dir, cy - 1)) continue;
    for (let d = 1; d <= L.across; d++)
      for (let dy = -L.up; dy <= L.down; dy++) {
        const tx = cx + dir * d;
        const ty = cy + dy;
        if (tx < 0 || tx >= s.w || ty < 0 || ty >= s.h || (d === 1 && dy === 0)) continue;
        const t = ty * s.w + tx;
        if (ok(s, t) && clear(tx, ty)) out.push(t);
      }
  }
  return out;
}

/** Where a gnome can stand to strike (or shoot) at the creature. */
export function strikeSpot(s: State, g: Gnome, c: Creature) {
  const range = FIGHT.range[g.weapon ?? ""] ?? 0;
  // A flyer (a wing of the giant elf) from wherever it is within its class_fightdist or the weapon's shot, the air
  // between them clear (finale.ts flyerInReach).
  if (c.fly) return (i: number) => flyerInReach(s, i, c, range) && (stand(s, i) || grounded(s, i));
  return (i: number) => (nextTo(s, i, c.at) || (range > 0 && inShot(s, i, c.at, range))) && (stand(s, i) || grounded(s, i));
}

/**
 * A hamster or caterpillar caught, one tick (z_procs.tcl pickup): a gnome with a slingshot shoots a hamster first
 * (shoot, shoot_anim: the slingshot's ballistic blow; shoot_result: a hit paralyzes it, then pickup), then walks up to it
 * as to any thing; never a blow by hand (2026-11-17 "you can only pick them up", "no attacking on them"). Done when
 * it stands beside it on its floor (rules.ts takes it into the inventory). False walk: no way to it.
 */
export function catchTick(s: State, g: Gnome, c: Creature): { ev: Event[]; walk: boolean } {
  const [cx, cy] = xyOf(s, c.at);
  const [gx] = xyOf(s, g.at);
  if (c.kind === "Hamster" && c.paralyzed === undefined && g.inv.some((h) => h.kind === "Steinschleuder")) {
    g.weapon = "Steinschleuder";
    const range = FIGHT.range.Steinschleuder;
    const spot = (i: number) => inShot(s, i, c.at, range) && (stand(s, i) || grounded(s, i));
    if (!spot(g.at)) {
      if (g.path.length && spot(g.path[g.path.length - 1])) return { ev: [], walk: true };
      const path = route(s, g.at, spot, 800);
      g.busy = 0;
      return path ? ((g.path = path), { ev: [], walk: true }) : { ev: [], walk: false };
    }
    g.path = [];
    if (cx !== gx) g.face = cx > gx ? 1 : -1;
    if (g.busy === 0) g.swing = drawMove(gnomeFighter(g), () => random(s));
    if (!beatTick(g)) return { ev: [], walk: true };
    const { damage } = blow(gnomeFighter(g), creatureFighter(c), () => random(s), g.swing);
    if (g.busy === 0) g.swing = undefined;
    learnFight(g.xp, WEAPON_PART.Steinschleuder ?? "F_Ballistic", FIGHT.xp.Steinschleuder ?? FIGHT.xp.none);
    if (damage <= 0) return { ev: [], walk: true };
    // Hit: limp where it is, unhurt (do_paralyzed: tasklist_clear, play_anim gothit).
    c.paralyzed = s.tick + CATCH.paralyzed * TICKS_PER_S;
    c.path = [];
    c.hit = 0;
    return { ev: [{ e: "hit", by: g.id, target: c.id, damage: 0 }], walk: true };
  }
  g.weapon = null;
  g.busy = 0;
  const beside = (i: number) => Math.floor(i / s.w) === cy && Math.abs((i % s.w) - cx) <= 1 && walkable(s, i);
  if (g.path.length && beside(g.path[g.path.length - 1])) return { ev: [], walk: true };
  const path = route(s, g.at, beside, 800);
  return path ? ((g.path = path), { ev: [], walk: true }) : { ev: [], walk: false };
}

/** Standing where another fighter stood first (it steps aside: rules.ts lets that walk be). */
export const crowded = (s: State, g: Gnome) => standingBefore(s, g) >= FIGHT.perSpot;
/** How many fighters stood on this gnome's tile before it. */
const standingBefore = (s: State, g: Gnome) => s.gnomes.filter((o) => o !== g && o.id < g.id && o.at === g.at && !o.path.length && o.job?.j === "fight").length;

/** A gnome's fight, one tick: to the creature, then its blows (beatTick). */
export function fightTick(s: State, g: Gnome, c: Creature): { ev: Event[]; walk: boolean } {
  if (g.busy === 0) drawWeapon(s, g, c.at);
  // Sent at it by the player (fight_startfight with fight_user: im_attacking_you): its kill counts from the meeting.
  if (g.job?.j === "fight" && g.job.told && g.owner < CLAN0) attackedByOrder(c);
  const spot = strikeSpot(s, g, c);
  // A spot of its own where it can (the others fighting it stand on theirs), else beside one of them.
  // (Where another stands, or is on its way to: those set off in the same tick all took the one spot nearest, the owner's
  // three gnomes in one place at a troll.)
  // Several strike from one side, a step apart (FIGHT.perSpot; The owner 2026-11-21: "only two diggles attack the troll at
  // a time although i brought a big group"): the original fights whoever is within reach of it (genericfight.tcl
  // fight_doapproach: `realdist <= 1.16` is in position), the engine's get_attack_pos setting them round it.
  const taken = (i: number) => s.gnomes.filter((o) => o !== g && o.job?.j === "fight" && (o.path.length ? o.path[o.path.length - 1] === i : o.at === i)).length >= FIGHT.perSpot;
  const wait = (i: number) => i !== c.at && !taken(i) && walkable(s, i) && dist(s, i, c.at) <= 3;
  if (!spot(g.at)) {
    if (g.path.length && spot(g.path[g.path.length - 1])) return { ev: [], walk: true };
    // On the floor beside it first: gnomes climb only through shafts, not up a cave's wall to hit from above (the owner 11-10).
    const floor = (i: number) => spot(i) && (walkable(s, i) || !walkable(s, c.at));
    // Every spot taken by the others fighting it: it waits near by for one to come free (genericfight.tcl
    // fight_doapproach: no attack position found, to the wait position), never inside the creature (the owner 11-13 "now
    // they overlap while fighting"; with help called for the whole fight, more gnomes come than there are spots).
    if (!g.path.length && wait(g.at) && (s.tick + g.id) % 5) return { ev: [], walk: true };
    // A flyer out of every reach for now: it waits where it stands for her to come round again (her round brings her
    // low over the island), looking again now and then.
    if (c.fly && !g.path.length && (s.tick + g.id) % 5) return { ev: [], walk: true };
    const path = route(s, g.at, (i) => floor(i) && !taken(i) && i !== c.at, 800) ?? route(s, g.at, (i) => spot(i) && !taken(i) && i !== c.at, 800) ?? (wait(g.at) ? [] : route(s, g.at, wait, 800));
    if (!path) return { ev: [], walk: !!c.fly };
    g.path = path;
    return { ev: [], walk: true };
  }
  // In reach it stands: the rest of its way (planned to where the creature was) would take it past the creature and
  // back (the owner 11-13 "running back and forth before engaging"). Never inside it either: off its tile to a free one
  // beside, once the creature has stopped ("now they overlap while fighting").
  // Two on one spot (one came while the other stood): the later one steps to a free spot, or waits beside.
  if (!g.path.length && crowded(s, g) && g.at !== c.at) {
    // (Not through the creature, and only a few steps: else it stays.)
    const round = (q: State, i: number) => i !== c.at && passable(q, i);
    const free = route(s, g.at, (i) => i !== g.at && ((spot(i) && walkable(s, i) && !taken(i) && i !== c.at) || wait(i)), 60, round);
    if (free?.length && free.length <= 4) return (g.path = free), { ev: [], walk: true };
  }
  if (g.at !== c.at) g.path = [];
  else if (!g.path.length && !c.path.length) {
    const beside = neighbours(s, g.at).find((i) => spot(i) && walkable(s, i) && !taken(i));
    if (beside !== undefined) return (g.path = [beside]), { ev: [], walk: true };
  } else if (g.path.length) return { ev: [], walk: true };
  const [cx] = xyOf(s, c.at);
  const [gx] = xyOf(s, g.at);
  if (cx !== gx) g.face = cx > gx ? 1 : -1;
  // Those that share a side stand apart on it, the first nearest the creature.
  if (cx !== gx && !g.path.length && g.step === 0) g.dx = FIGHT.apart[Math.min(standingBefore(s, g), FIGHT.apart.length - 1)] * (cx > gx ? 1 : -1) + (cx > gx ? 0 : 1);
  const wall = hangs(s, g.at);
  if (g.busy === 0) g.swing = drawMove(gnomeFighter(g, false, wall), () => random(s));
  if (!beatTick(g)) return { ev: [], walk: true };
  // A wuker struck while it hangs on a wall comes off it (fight.tcl WHit13/14: kletter_runterfallen) and drops to the
  // floor below; the fall itself takes no life (CAct_Fall, docs/engine-re.md "Falling"), the doubled row does.
  const off = (c.kind === "Wuker" || c.kind === "Schwefelwuker") && hangs(s, c.at);
  const { damage } = blow(gnomeFighter(g, false, wall), creatureFighter(c, off), () => random(s), g.swing);
  if (off) (c.falls = true), (c.path = []), (c.step = 0);
  if (g.busy === 0) g.swing = undefined;
  learnFight(g.xp, WEAPON_PART[g.weapon ?? "none"] ?? "F_Kungfu", FIGHT.xp[g.weapon ?? "none"] ?? FIGHT.xp.none);
  return { ev: hurtCreature(s, c, damage, g.id), walk: true };
}
