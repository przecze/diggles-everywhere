// The computer clans as std_ai.tcl runs them (Scripts/ai/std_ai.tcl, `ai init <owner>` in CampaignInit.tcl; its tick
// every 5 seconds, staggered per owner: Diggles-Unity AiSystem.cs): each tick it looks for thieves (check_for_thieves:
// a neutral gnome took something of the clan's: a warning, a second one, then war; a box counts twice, and while it
// ignores thieves only boxes count), fights (fight_ai: enemy gnomes in its base get the fighters it can spare,
// strongest first, until they outweigh them; aggressive clans at war raid the enemy every so often: a party of the
// best fighters gathers, goes, attacks, comes home; its gnomes away from home with an enemy near come back), and every
// fourth tick plans its economy (economy_ai: what to build and dig, the rules' ai()). The voodoo clan of the jungle is
// owner 1: defensive and aggressive but never starting a war, its base 25 tiles round, raids of two every two hours.
import { type DigMemory, CLAN_DIG, clanDig, digEvery } from "./clandig.ts";
import { BLOWS, CLOCK, INVENT, PRODUCTS, RAZE, type Skill, isDoor, isLadder, isLift, isTrap } from "./data.ts";
import { type Building, type Command, type Event, type Gnome, type Player, type State, CLAN0, cloaked, hourOf, inventNeed, stockOf, working, xyOf } from "./state.ts";
import type { Style } from "../world/multi.ts";

/** std_ai.tcl's settings by owner (its `switch $iMyOwner`), ours by the clan's name. */
export interface ClanStyle {
  defensive: boolean;
  aggressive: boolean;
  startWar: boolean;
  /** fBaseDefenseRange: tiles round its buildings it defends. */
  defense: number;
  /** iRaidingPartySize, iTimeBetweenRaids (seconds), fRetreatHP. */
  party: number;
  raidEvery: number;
  retreat: number;
  /** PreinventedList: known from the start (ours of them). */
  preinvented: string[];
  /** bExpandBase, fExpandSpeed: whether its digging reaches beyond its base, and how often it plans some (clandig.ts). */
  expand: boolean;
  speed: number;
}

export const CLAN_STYLE: Record<string, ClanStyle> = {
  Voodoo: { defensive: true, aggressive: true, startWar: false, defense: 25, party: 2, raidEvery: 120 * 60, retreat: 0.35, preinvented: ["Farm", "Hauklotz", "Steinmetz", "Grillhamster"], expand: true, speed: 0.2 },
  // std_ai.tcl "Knockers" (owner 2, the metal world's clan): best melee Streitaxt, ranged Steinschleuder, shield
  // Metallschild; DontBuildList {Dampfhammer Dampfmaschine Tischlerei Saegewerk}.
  Knockers: { defensive: true, aggressive: true, startWar: false, defense: 25, party: 2, raidEvery: 90 * 60, retreat: 0.35, preinvented: ["Hauklotz", "Grillhamster", "Farm", "Holzkiepe", "Steinmetz", "Keule", "Streitaxt", "Reithamster", "Schild"], expand: true, speed: 0.8 },
  // std_ai.tcl "Brains" (owner 3, the crystal world's): best melee Schwert, ranged PfeilUndBogen, shield Metallschild;
  // DontBuildList {Disco Fitnessstudio}, DontUseList {Tischlerei}.
  Brains: { defensive: true, aggressive: true, startWar: true, defense: 35, party: 3, raidEvery: 60 * 60, retreat: 0.35, preinvented: ["Hauklotz", "Grillhamster", "Farm", "Pilz", "Raupe", "Holzkiepe", "Steinmetz", "Keule", "Streitaxt", "PfeilUndBogen", "Reithamster", "Schild", "Hoverboard", "Labor", "Bowlingbahn", "Raupensuppe", "Raupenschleimkuchen", "Pilzbrot", "Grosser_Heiltrank", "Unverwundbarkeitstrank", "Gold", "Grosse_Holzkiepe", "Kettensaege"], expand: true, speed: 0.3 },
  // std_ai.tcl "Vampys" (owner 4, the lava world's Vampires, ai init 4 at lav_177): best melee Lichtschwerts, ranged
  // Buechse, shield Kristallschild; bOpenDoors 0, DontBuildList {Dreherei}.
  Vampires: { defensive: true, aggressive: true, startWar: true, defense: 35, party: 4, raidEvery: 45 * 60, retreat: 0.35, preinvented: ["Hauklotz", "Grillhamster", "Farm", "Pilz", "Raupe", "Holzkiepe", "Steinmetz", "Keule", "Streitaxt", "PfeilUndBogen", "Schild", "Buechse", "Kristallschild", "Hoverboard", "Labor", "Raupensuppe", "Grosser_Heiltrank", "Unverwundbarkeitstrank", "Unsichtbarkeitstrank", "Gold"], expand: true, speed: 0.5 },
};
const DEFAULT: ClanStyle = { defensive: true, aggressive: true, startWar: false, defense: 15, party: 2, raidEvery: 100 * 60, retreat: 0.35, preinvented: [], expand: false, speed: 0 };
/**
 * std_ai.tcl set_ai_style: a skirmish seat's computer by the style the window gave it (multiplayer.tcl `ai exec $i
 * "set_ai_style $style"`), best weapons Keule, Steinschleuder and Schild whatever the style. It digs and builds from the
 * start (bIsDigging, bIsBuilding, bExpandBase 1), knows nothing beforehand (PreinventedList ""), and expands at its
 * race's pace (`switch [get_ownerrace $iMyOwner]`: RACE_SPEED).
 */
const AI_STYLE: Record<Style, Omit<ClanStyle, "preinvented" | "expand" | "speed">> = {
  aggressive: { defensive: true, aggressive: true, startWar: true, defense: 35, party: 4, raidEvery: 40 * 60, retreat: 0.35 },
  normal: { defensive: true, aggressive: true, startWar: false, defense: 15, party: 2, raidEvery: 100 * 60, retreat: 0.6 },
  defensive: { defensive: true, aggressive: false, startWar: false, defense: 25, party: 2, raidEvery: 100 * 60, retreat: 0.6 },
};
const RACE_SPEED = [0.6, 0.4, 0.8, 0.5, 0.7];
/** A clan's computer: a skirmish seat's by its style, the campaign's clans' by their name (std_ai.tcl's owner switch). */
export const clanStyle = (p: Player): ClanStyle => (p.style ? { ...AI_STYLE[p.style], preinvented: [], expand: true, speed: RACE_SPEED[p.race ?? 0] ?? RACE_SPEED[0] } : (CLAN_STYLE[p.name] ?? DEFAULT));

/** The AI's own memory (std_ai.tcl's globals). */
export interface ClanAi {
  /** iTickCounter. */
  tick: number;
  /** ClansStoleCntList: thefts counted by the thief's seat. */
  stole: Record<number, number>;
  /** iNeutralGnomeStoleItem, rStolenItem (boxed?), vStolenPos: the theft to answer this tick. */
  theft?: { thief: number; boxed: boolean; at: number };
  /** bIgnoreThieves (Trigger_FirstContact: 1, the voodoo after meeting you). */
  ignoreThieves?: boolean;
  /** The raid under way (RaidingPartyList, iRaidingTarget, iRaidState 1 gather, 2 on the way, 3 there; the timeout). */
  raid?: { party: number[]; target: number; state: 1 | 2 | 3; timeout: number };
  /** iLastRaidTime (seconds). */
  lastRaid: number;
  /** Its digging (aDigField and the rest: clandig.ts). */
  dig?: DigMemory;
  /**
   * DontPlaceArea set (Trigger_Brains_139_Betreten's destroy_overload: `ai exec 3 "set DontPlaceArea {x-40 y-5 x+5
   * y+5}"`): get_best_buildup_place tests a place with `nx > xn || nx < xp || ny > yn || ny < yp`, true of every place,
   * so from then on the clan sets up no box anywhere, not only none in the Brains' machine room.
   */
  noPlace?: true;
}

/** The AI's tick (TickPeriod 50 logic ticks) and the share of it its economy runs (economy_ai: every fourth). */
export const CLAN_AI = { every: 50, economy: 4, shifts: 120, timeout: 60, gather: 3, near: 4, attack: 8, help: 70, safe: 20 };

export const clanAi = (p: Player): ClanAi => (p.ai ??= { tick: 0, stole: {}, lastRaid: 0 });

/** Seats at war with each other (set_diplomacy both ways "enemy"). */
export const atWar = (s: State, a: number, b: number) => a !== b && !!(seatOf(s, a)?.war?.includes(b) || seatOf(s, b)?.war?.includes(a));
/** Sides allied with each other (a skirmish's team): never at war, nothing of the other's a theft. */
export const allied = (s: State, a: number, b: number) => a !== b && !!(seatOf(s, a)?.allies?.includes(b) || seatOf(s, b)?.allies?.includes(a));
const seatOf = (s: State, seat: number): Player | undefined => (seat >= CLAN0 ? s.clans[seat - CLAN0] : s.players[seat]) ?? undefined;

/** A clan's box (or a thing of its own) taken by another's gnome (z_procs.tcl beamto_inv: `ai exec $owner set
 * iNeutralGnomeStoleItem ...`, when the two are neutral): its AI answers at its next tick. */
export function noteTheft(s: State, owner: number, thief: number, boxed: boolean, at: number) {
  if (owner < CLAN0 || owner === thief || atWar(s, owner, thief) || allied(s, owner, thief)) return;
  const c = s.clans[owner - CLAN0];
  if (!c) return;
  clanAi(c).theft = { thief, boxed, at };
}

/** War from now on between a clan and another seat (declare_war), the other told: its events. */
export function startWar(s: State, seat: number, other: number, at?: number): Event[] {
  const ev: Event[] = [];
  declareWar(s, seat, other, at, ev);
  return ev;
}

/** declare_war: both ways, and the other told (Clantoenemy). */
export function declareWar(s: State, seat: number, other: number, at: number | undefined, ev: Event[]) {
  if (atWar(s, seat, other) || allied(s, seat, other)) return;
  const me = seatOf(s, seat);
  const them = seatOf(s, other);
  if (!me || !them) return;
  (me.war ??= []).push(other);
  (them.war ??= []).push(seat);
  ev.push({ e: "clan", seat: other, clan: seat, msg: "Clantoenemy", ...(at !== undefined ? { at } : {}) });
}

const dist = (s: State, a: number, b: number) => {
  const [ax, ay] = xyOf(s, a);
  const [bx, by] = xyOf(s, b);
  return Math.hypot(ax - bx, ay - by);
};

/** fight_evaluation: (attack + defence of its best weapon, 0.5 each without) × its health. */
const strength = (g: Gnome) => (Math.sqrt(Math.max(BLOWS.weapon.none[0], ...[g.weapon ?? "none", ...g.inv.map((h) => h.kind)].map((k) => (BLOWS.weapon[k]?.[1] !== "ballist" ? BLOWS.weapon[k]?.[0] ?? 0 : 0))) / BLOWS.weapon.none[0]) * 0.5 + 0.5) * g.hp;

/** A raid's target: an enemy's gnome or building, where it is and how much is left of it. */
type Mark = { id: number; at: number; hp: number; building?: true };

/**
 * One AI tick of a clan (dotickhandler). `order` gives one of its gnomes a command as a player would (the rules' tell);
 * `economy` runs the building and digging plan (the rules' ai()).
 */
export function clanAiTick(s: State, seat: number, order: (g: Gnome, c: Command) => void, economy: () => void): Event[] {
  const c = s.clans[seat - CLAN0];
  if (!c) return [];
  const ai = clanAi(c);
  const st = clanStyle(c);
  const ev: Event[] = [];
  ai.tick++;
  // The things it knew from the start (PreinventedList: set_owner_attrib Bp<item> 1 on its first tick).
  if (ai.tick === 1) for (const k of st.preinvented) if (!c.known.includes(k) && (k in INVENT || k === "Grillhamster")) c.known.push(k);
  const mine = s.gnomes.filter((g) => g.owner === seat && !g.baby && g.hp > 0);
  if (!mine.length) return ev;
  // The Peacers before their village is found: their computer isn't running yet (Trigger_Urwald.tcl: `ai exec 1`
  // only with the second contact), so no warnings, no interceptors, no raids; a gnome set upon still fights for
  // itself (rules.ts brawl). The owner's game of 2026-11-21: the camp's two went to raze his buildings, the village asleep.
  if (!c.active && s.story.triggers.some((t) => t.kind === "Trigger_SecondContact")) return ev;
  // check_for_thieves.
  const t = ai.theft;
  if (t) {
    ai.theft = undefined;
    if (!(ai.ignoreThieves && !t.boxed)) {
      const n = ai.stole[t.thief] ?? 0;
      if (n > 1 || (t.boxed && n)) declareWar(s, seat, t.thief, t.at, ev);
      else {
        ev.push({ e: "clan", seat: t.thief, clan: seat, msg: n ? "Clanwarning1" : "Clanstealwarning", at: t.at });
        ai.stole[t.thief] = n + 1 + (t.boxed ? 1 : 0);
      }
    }
  }
  // Its base (get_core_base_pos): the middle of its buildings (else its gnomes), and how far round it reaches.
  const own = s.buildings.filter((b) => b.owner === seat);
  const spots = own.length ? own.map((b) => b.y * s.w + b.x) : mine.map((g) => g.at);
  const bx = spots.reduce((a, i) => a + (i % s.w), 0) / spots.length;
  const by = spots.reduce((a, i) => a + Math.floor(i / s.w), 0) / spots.length;
  const perimeter = (spots.reduce((a, i) => a + Math.hypot((i % s.w) - bx, Math.floor(i / s.w) - by), 0) / spots.length) * 0.6 + st.defense;
  const home = spots[0];
  const inBase = (i: number) => Math.hypot((i % s.w) - bx, Math.floor(i / s.w) - by) <= perimeter || own.some((b) => dist(s, b.y * s.w + b.x, i) <= st.defense);
  const busy = new Set<number>();
  // (filter_gnomes: an invisible one isn't among them, `![get_cloaked $obj]`.)
  const enemies = s.gnomes.filter((g) => g.hp > 0.01 && !g.baby && !cloaked(s, g) && atWar(s, seat, g.owner));
  // What a raid may go for (target_search: `-type {production energy store protection gnome}` of its enemies that can
  // still be hovered; a wreck can't): their gnomes and their standing buildings, not ladders and elevators.
  const marks: Mark[] = [...enemies, ...s.buildings.filter((b) => b.built && !isLadder(b.kind) && !isLift(b.kind) && b.kind !== "Abfluss" && atWar(s, seat, b.owner)).map((b) => ({ id: b.id, at: b.y * s.w + b.x + Math.floor(b.w / 2), hp: b.hp ?? 1, building: true as const }))];
  const attack = (g: Gnome, target: Mark) => {
    if (g.job?.j === "brawl") return;
    if (g.job?.j === "raze" && g.job.building === target.id) return;
    if (dist(s, g.at, target.at) < CLAN_AI.attack) order(g, { c: "tell", gnomes: [g.id], act: "building" in target ? "raze" : "attack", x: 0, y: 0, target: target.id });
    else order(g, { c: "tell", gnomes: [g.id], act: "walk", x: target.at % s.w, y: Math.floor(target.at / s.w) });
  };
  // dispatch_interceptors: its gnomes within 70, as many as outweigh the intruder.
  const intercept = (target: Gnome) => {
    let left = strength(target);
    for (const g of mine) {
      if (busy.has(g.id) || dist(s, g.at, target.at) > CLAN_AI.help) continue;
      busy.add(g.id);
      attack(g, target);
      left -= strength(g);
      if (left <= 0) break;
    }
  };
  // A raid under way: its party reviewed (the dead gone, the hurt home), on until it is there, then at them.
  const raid = ai.raid;
  if (raid && st.aggressive) {
    raid.party = raid.party.filter((id) => {
      const g = mine.find((x) => x.id === id);
      if (!g) return false;
      if (g.hp <= st.retreat) return order(g, { c: "tell", gnomes: [g.id], act: "walk", x: home % s.w, y: Math.floor(home / s.w) }), false;
      return true;
    });
    for (const id of raid.party) busy.add(id);
    let target = marks.find((m) => m.id === raid.target && m.hp > 0.01);
    if (!target) {
      const lead = mine.find((g) => g.id === raid.party[0]);
      target = lead ? marks.filter((e) => dist(s, e.at, lead.at) <= 20).sort((a, b) => dist(s, a.at, lead.at) - dist(s, b.at, lead.at))[0] : undefined;
      if (target) raid.target = target.id;
    }
    if (!raid.party.length || --raid.timeout <= 0 || !target) {
      for (const id of raid.party) {
        const g = mine.find((x) => x.id === id);
        if (g) order(g, { c: "tell", gnomes: [g.id], act: "walk", x: home % s.w, y: Math.floor(home / s.w) });
      }
      ai.raid = undefined;
    } else {
      const lead = mine.find((g) => g.id === raid.party[0])!;
      if (raid.state === 1) {
        // gather_raidingparty: all within 3 of the leader.
        let ready = true;
        for (const id of raid.party) {
          const g = mine.find((x) => x.id === id)!;
          if (dist(s, g.at, lead.at) > CLAN_AI.gather) (ready = false), order(g, { c: "tell", gnomes: [g.id], act: "walk", x: lead.at % s.w, y: Math.floor(lead.at / s.w) });
        }
        if (ready) raid.state = 2;
      }
      if (raid.state === 2) {
        // approach_raidingtarget: the nearer enemy within 10 of the leader instead; there within 4.
        const near = marks.filter((e) => dist(s, e.at, lead.at) <= 10).sort((a, b) => dist(s, a.at, lead.at) - dist(s, b.at, lead.at))[0];
        if (near && dist(s, near.at, lead.at) < dist(s, target.at, lead.at)) (target = near), (raid.target = near.id);
        if (dist(s, lead.at, target.at) < CLAN_AI.near) raid.state = 3;
        else for (const id of raid.party) order(mine.find((x) => x.id === id)!, { c: "tell", gnomes: [id], act: "walk", x: target.at % s.w, y: Math.floor(target.at / s.w) });
      }
      if (raid.state === 3) {
        raid.timeout = CLAN_AI.timeout;
        for (const id of raid.party) attack(mine.find((x) => x.id === id)!, target);
      }
    }
  }
  // Others' standing doors and buildings (filter_prods: not boxed, with life left), and gnomes sent at one as at an
  // intruder (dispatch_interceptors: declare_war, then its gnomes within 70 until they outweigh it; a thing without
  // a weapon weighs 0.5 + 0.5 times its hit points).
  const others = s.buildings.filter((b) => b.built && b.owner !== seat && b.owner >= 0 && (b.hp ?? 1) >= 0.01 && !isLadder(b.kind));
  const midOf = (b: Building) => b.y * s.w + b.x + Math.floor(b.w / 2);
  const strike = (b: Building) => {
    declareWar(s, seat, b.owner, midOf(b), ev);
    let left = (b.hp ?? 1) * (RAZE.life[b.kind] ?? 1);
    for (const g of mine) {
      if (busy.has(g.id) || dist(s, g.at, midOf(b)) > CLAN_AI.help) continue;
      busy.add(g.id);
      attack(g, { id: b.id, at: midOf(b), hp: b.hp ?? 1, building: true });
      left -= strength(g);
      if (left <= 0) break;
    }
  };
  // is_splitting_my_base: one of its buildings within 15 to the left and one within 15 to the right, 10 up or down.
  const splits = (b: Building) => {
    const side = (lo: number, hi: number) => own.some((o) => o.built && o.x - b.x >= lo && o.x - b.x <= hi && Math.abs(o.y - b.y) <= 10 && o.x !== b.x);
    return side(-15, 0) && side(0, 15);
  };
  // A neutral's door inside its base is a reason for war to a clan that starts wars; one that splits its base is to
  // any clan ("Notwehr: Basis spaltende Tueren als Affront werten").
  const doors = others.filter((b) => isDoor(b.kind) && !atWar(s, seat, b.owner) && !allied(s, seat, b.owner));
  let doorStruck = false;
  if (st.aggressive && st.startWar) for (const d of doors) if (inBase(midOf(d))) strike(d), (doorStruck = true);
  if (!doorStruck) for (const d of doors) if (splits(d)) strike(d);
  // Defence: enemy gnomes in its base, then the enemy's doors there, then its other buildings but an elevator.
  if (st.defensive) {
    for (const e of enemies) if (inBase(e.at)) intercept(e);
    const theirs = others.filter((b) => atWar(s, seat, b.owner) && inBase(midOf(b)));
    for (const d of theirs) if (isDoor(d.kind)) strike(d);
    for (const b of theirs) if (!isDoor(b.kind) && !isTrap(b.kind) && b.kind !== "Abfluss" && !isLift(b.kind)) strike(b);
  }
  // A raid, when it is time: a target within 250 of one of its gnomes, a party of its best fighters (over 1.0).
  if (st.aggressive && !ai.raid && marks.length && s.tick / 10 >= ai.lastRaid + st.raidEvery) {
    ai.lastRaid = s.tick / 10;
    const from = mine[Math.floor(((s.tick / CLAN_AI.every) * 7) % mine.length)];
    const target = marks.filter((e) => dist(s, e.at, from.at) <= 250).sort((a, b) => dist(s, a.at, from.at) - dist(s, b.at, from.at))[0];
    const party = mine.filter((g) => !busy.has(g.id) && strength(g) >= 1).sort((a, b) => strength(b) - strength(a)).slice(0, st.party);
    if (target && party.length) {
      ai.raid = { party: party.map((g) => g.id), target: target.id, state: 1, timeout: CLAN_AI.timeout };
      for (const g of party) busy.add(g.id);
    }
  }
  // Every sixth tick: its gnomes out of its base with an enemy within 20 come home.
  if (ai.tick % 6 === 0)
    for (const g of mine)
      if (!busy.has(g.id) && !inBase(g.at) && enemies.some((e) => dist(s, e.at, g.at) <= CLAN_AI.safe)) order(g, { c: "tell", gnomes: [g.id], act: "walk", x: home % s.w, y: Math.floor(home / s.w) });
  // The invention cheat (economy_ai: every 30 ticks the nearest invention by what its gnomes lack, every 8 a little
  // of the lacking experience, 0.001, for the gnome nearest to it).
  if (ai.tick % 8 === 0) inventCheat(c, mine);
  // Its working times laid out anew every 120 ticks (economy_ai: "Worktime-Verteilung erneuern").
  if (ai.tick % CLAN_AI.shifts === 4 && c.active) shifts(s, mine);
  // economy_ai, every fourth tick.
  if (ai.tick % CLAN_AI.economy === 0) economy();
  return ev;
}

/** The gaps in hours from one shift's start to the next, by how many shifts there are (economy_ai's `hours`; past
 * the list: 2). */
const SHIFT_GAPS: Record<number, number[]> = { 2: [6], 3: [6, 3], 4: [6, 3, 6], 5: [6, 3, 6, 3], 6: [4, 4, 2, 4, 4], 7: [4, 4, 2, 4, 4, 2] };
const SHIFT_GAPS_MANY = [4, 4, 2, 4, 4, 2, 4, 4, 2, 4, 4, 2, 4, 4, 2];

/**
 * A clan's working times, staggered (economy_ai, every 120 AI ticks): couples share one, singles are put together
 * man and woman, the neediest first (hungry, tired, sad, hurt: (4 − 2 nutrition − alertness − mood) × (2 − life));
 * the first shift begins seven hours from now, the others follow at the script's gaps, each six hours long. One
 * shift alone is left as it is. (The script adds half the leisure a gnome has queued; ours queues none.)
 */
function shifts(s: State, mine: Gnome[]) {
  const need = (g: Gnome) => (4 - 2 * g.nutrition - g.alertness - g.mood) * (2 - g.hp);
  type Group = { who: Gnome[]; need: number };
  const group = (...who: Gnome[]): Group => ({ who, need: who.reduce((a, g) => a + need(g), 0) / who.length });
  const neediest = (a: Group, b: Group) => b.need - a.need;
  const pairs: Group[] = [];
  const single: Gnome[] = [];
  for (const g of mine) {
    const p = g.partner === undefined ? undefined : mine.find((o) => o.id === g.partner);
    if (!p) single.push(g);
    else if (g.id < p.id) pairs.push(group(g, p));
  }
  const men = single.filter((g) => !g.female).sort((a, b) => need(b) - need(a));
  const women = single.filter((g) => g.female).sort((a, b) => need(b) - need(a));
  while (men.length && women.length) pairs.push(group(men.shift()!, women.shift()!));
  const order = [...pairs.sort(neediest), ...[...men, ...women].map((g) => group(g)).sort(neediest)];
  if (order.length < 2) return;
  const gaps = SHIFT_GAPS[order.length] ?? SHIFT_GAPS_MANY;
  let start = (Math.floor(hourOf(s)) % CLOCK.hours) + 7;
  order.forEach((e, i) => {
    for (const g of e.who) g.shift = { start: start % CLOCK.hours, len: CLOCK.shift };
    start += gaps[i] ?? 2;
  });
}

/** economy_ai's invention cheat: the invention it lacks least toward, a thousandth more of what it lacks for the gnome
 * nearest to it. */
function inventCheat(c: Player, mine: Gnome[]) {
  let best: { g: Gnome; skill: Skill; lack: number } | null = null;
  for (const item of [...Object.keys(INVENT), ...Object.keys(PRODUCTS)]) {
    if (c.known.includes(item)) continue;
    const need = inventNeed(item);
    if (!need) continue;
    for (const g of mine) {
      let lack = 0;
      let skill: Skill | null = null;
      let most = 0;
      for (const [k, v] of Object.entries(need) as [Skill, number][]) {
        const l = v - (g.xp[k] ?? 0) + 0.05;
        if (l > 0) lack += l;
        if (l > most) (most = l), (skill = k);
      }
      if (skill && (!best || lack < best.lack)) best = { g, skill, lack };
    }
  }
  if (best) best.g.xp[best.skill] = (best.g.xp[best.skill] ?? 0) + 0.001;
}

/**
 * The things a clan wants made (std_ai.tcl get_proditem_ratio, ours of them: clubs for two gnomes in five, slingshots
 * for three in ten), counted with those its gnomes have and those lying about: what to order next, or none.
 */
export function clanItemWish(s: State, seat: number): "Keule" | "Steinschleuder" | null {
  const mine = s.gnomes.filter((g) => g.owner === seat && !g.baby);
  if (mine.length < 3) return null;
  for (const [item, share] of [["Keule", 0.4], ["Steinschleuder", 0.3]] as const) {
    const have = mine.filter((g) => g.weapon === item || g.carry === item || g.inv.some((h) => h.kind === item)).length + stockOf(s, seat, [item]) - mine.filter((g) => g.carry === item).length;
    if (have < Math.round(mine.length * share)) return item;
  }
  return null;
}

/**
 * A clan's digging when its economy's tick is the one for it (economy_ai: `iTickCounter % DigFrequency == 20`): the
 * orders for the next field, from the box round its gnomes.
 */
export function clanDigOrders(s: State, seat: number): Command[] {
  const c = s.clans[seat - CLAN0];
  if (!c) return [];
  const ai = clanAi(c);
  const st = clanStyle(c);
  const mine = s.gnomes.filter((g) => g.owner === seat && !g.baby);
  if (!mine.length) return [];
  // A field laid and not begun: the nearest gnome at work with nothing to do goes there (vDigSendPoint: an idle one
  // gets evt_task_walk), and digs once it is near.
  const f = ai.dig?.field;
  if (f?.send !== undefined) {
    const to = f.send;
    if (f.tiles.some((t) => !c.marks.includes(t))) f.send = undefined;
    else {
      const idle = mine.filter((g) => !g.job && !g.told && working(s, g)).sort((a, b) => dist(s, a.at, to) - dist(s, b.at, to))[0];
      if (idle) {
        f.send = undefined;
        return [{ c: "tell", gnomes: [idle.id], act: "walk", x: to % s.w, y: Math.floor(to / s.w) }];
      }
    }
  }
  if (ai.tick % digEvery(st.speed) !== CLAN_DIG.first) return [];
  const xs = mine.map((g) => g.at % s.w);
  const ys = mine.map((g) => Math.floor(g.at / s.w));
  return clanDig(s, c, (ai.dig ??= {}), [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], st.expand, s.tick / 10);
}
