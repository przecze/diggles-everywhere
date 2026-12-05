// A gnome's mood as the original keeps it (classes/zwerg: z_events.tcl evt_zwerg_attribupdate_proc once a second,
// z_spare_main.tcl event_sparewish_update and sparetime_update_disapp every ten, z_procs.tcl stop_prod, z_spare_fun.tcl
// sparetime_fun_loop and sparetime_fun_relief, z_spare_talk.tcl sparetime_talk_relief, z_spare_procs.tcl
// sparetime_consume and sparetime_slp_loop, z_work_strike.tcl; the numbers sparetimetunes.tcl's, data.ts MOOD and
// LEISURE_FUN): it sinks by itself, faster at work and when hungry or tired, and by what its leisure lacks for a colony as
// civilised as its own (variety and quality of meals and beds, the fun stations: a chat, its partner); an order that
// breaks in on it costs a little; a meal's taste, fun by itself and chats raise it. Low among a colony in better mood, a
// gnome idle at work goes on strike: it walks about with its sign until its mood is back at 0.35 or its leisure begins.
// It also makes work go better (genericprod.tcl prod_getgnomeexper: 0.3 of how well a gnome works is its mood).
import { BATH, CATEGORY, FOOD, FUN_ITEMS, ISSUES, INFLUENCE, type ItemKind, LEISURE_FUN, MOOD, NEED, SKILLS, type Skill, TALK, TICKS_PER_S } from "./data.ts";
import { CLAN0, type Gnome, type Spare, type State, working } from "./state.ts";

/** Its leisure's bookkeeping, made on first use (a gnome from an older save has none). */
export function spare(g: Gnome): Spare {
  return (g.spare ??= { st: 0, acts: 0, food: [], eatQ: 0.2, slpQ: 0.1, disapp: 0, disturbed: -1e9, strike: false, portion: -1 });
}

/** add_attrib atr_Mood: within 0..1. */
export function addMood(g: Gnome, d: number) {
  g.mood = Math.max(0, Math.min(1, (g.mood ?? MOOD.start) + d));
}

/** sparetime's civ_state: the colony's experience summed and its kinds of building standing, a hundredth each. */
export function civState(s: State, owner: number): number {
  let xp = 0;
  for (const g of s.gnomes) if (g.owner === owner && !g.baby) for (const k of SKILLS) xp += g.xp[k] ?? 0;
  const kinds = new Set(s.buildings.filter((b) => b.owner === owner && b.built).map((b) => b.kind));
  return (xp + kinds.size) * 0.01;
}

const bits = (n: number) => {
  let k = 0;
  for (let i = 1; i < 32; i <<= 1) if (n & i) k++;
  return k;
};

/**
 * A tick's hunger and tiredness (evt_zwerg_attribupdate_proc "allgemeine Verluste"): at work faster than otherwise,
 * asleep too (the script takes the tiredness every second whatever the gnome does; sleep's gain is on top of it), a
 * computer clan's gnome (is_human 0) half of both.
 */
export function needsDrain(g: Gnome, atWork: boolean) {
  const half = g.owner >= CLAN0 ? 0.5 : 1;
  g.nutrition = Math.max(0, g.nutrition - (atWork ? NEED.workNutrition : NEED.restNutrition) * half);
  g.alertness = Math.max(0, g.alertness - (atWork ? NEED.workAlertness : NEED.restAlertness) * half);
}

/** Once a second (evt_zwerg_attribupdate_proc's mood): hunger, tiredness, work or rest, and its leisure's losses. */
export function moodSecond(g: Gnome, atWork: boolean) {
  let d = 0;
  if (g.nutrition < 0.4) d += (Math.max(g.nutrition, 0.2) - 0.4) * MOOD.hungry;
  if (g.alertness < 0.4) d += (Math.max(g.alertness, 0.2) - 0.4) * MOOD.tired;
  d -= atWork ? MOOD.work : MOOD.rest;
  d += spare(g).disapp;
  // Gold or an amulet in its pockets half of it (spt_fun_items, sparetime_check_funitems), a computer clan's gnome
  // (is_human 0) half of it again.
  if (spare(g).funItems) d *= 0.5;
  if (g.owner >= CLAN0) d *= 0.5;
  addMood(g, d);
}

/**
 * Every ten seconds (event_sparewish_update): whether it may strike (work_strike: its mood less a tenth of the colony's
 * mean, five times over, against how many strike already: never more than all but two and a half), and what its leisure
 * lacks a second (sparetime_update_disapp; in the jungle no fun places, homes or baths: those at their start values).
 */
export function moodWish(s: State, g: Gnome) {
  const sp = spare(g);
  // Something to cheer it in its pockets (sparetime_check_funitems: gold, an amulet).
  sp.funItems = (g.inv ?? []).some((h) => FUN_ITEMS.includes(h.kind));
  const own = s.gnomes.filter((o) => o.owner === g.owner && !o.baby && o.hp > 0);
  const pop = Math.max(own.length, 1);
  const mean = own.reduce((n, o) => n + (o.mood ?? MOOD.start), 0) / pop;
  const strike = g.mood - mean * 0.1;
  const most = Math.min(pop - 2.5, pop * (1 - strike * 5));
  sp.strike = most > own.filter((o) => o.job?.j === "strike").length;
  const civ = Math.max(civState(s, g.owner), 0.05);
  const needs = Math.max(Math.floor(civ * 10), 2);
  const f = LEISURE_FUN.factor;
  let loss = 0;
  // The variety of its last ten meals (sparetime_eat_variety).
  let eat = (10 - sp.food.length) * 0.04 + 0.1;
  for (const k of FOOD) {
    const n = sp.food.filter((x) => x === k).length;
    if (n) eat += (15 - n) * 0.01;
  }
  // What it has of each comfort against what a colony this civilised expects, and how much each lack weighs: its
  // meals' variety, its fun places' (sparetime_place_variety: none had, none to have), its meals' quality at half, its
  // beds twice (sparetime_update_disapp counts them twice), its home at half (from 0.2), its baths (from 0.1).
  const comforts: [have: number, weight: number][] = [
    [eat, 1],
    [10 * 0.01 + 0.2, 1],
    [sp.eatQ, 0.5],
    [sp.slpQ, 2],
    [sp.homeQ ?? LEISURE_FUN.homeStart, 0.5],
    [sp.bthQ ?? LEISURE_FUN.bthStart, 1],
  ];
  for (const [have, weight] of comforts) loss += f * weight * Math.max(0, civ - have);
  // And each lack is a thing to tell (sparetime_update_disapp: `sparetime_talkissue_entry "eat" / "fun" / "slp" /
  // "bth"` with the lack itself, unweighed: one-sided meals, nowhere to go, a poor bed (counted twice, as the script
  // has its block twice), a poor home (at 0.2 of it, under "fun"), no proper bath; the meals' quality tells nothing).
  const lackOf = (have: number) => Math.max(0, civ - have);
  const tell: [string, number][] = [
    ["eat", lackOf(eat)],
    ["fun", lackOf(10 * 0.01 + 0.2) + lackOf(sp.homeQ ?? LEISURE_FUN.homeStart) * 0.5 * 0.4],
    ["slp", lackOf(sp.slpQ) * 2],
    ["bth", lackOf(sp.bthQ ?? LEISURE_FUN.bthStart)],
  ];
  for (const [name, n] of tell) if (n > 0) issue(g, name, n, true);
  // Dirt (spt_bath_desire) by what it works at.
  const dirt = BATH.dirt[dirtOf(s, g)] ?? BATH.dirt.none;
  sp.dirt = Math.min(BATH.most, (sp.dirt ?? 0) + dirt);
  // Clean work keeps it young, dirty work ages it (the same event moves its birth: data.ts AGE).
  if (g.born !== undefined) g.born += Math.round((Math.min(dirt, 0.1) - 0.05) * -10 * TICKS_PER_S);
  // Its fun stations (fewer than the colony asks for; more give a little back).
  const lack = needs - bits(sp.st);
  if (lack) loss += f * lack * 0.1;
  sp.disapp = loss * -0.1;
}

/**
 * An order breaks in on what it does (stop_prod, at most once in five seconds): at leisure (a chat too: the original's
 * "interaction" state is never entered) 0.01, making love 0.05, at a job of its own 0.005; idle, on strike or at an
 * earlier order nothing.
 */
export function disturb(s: State, g: Gnome) {
  if (g.baby) return;
  const sp = spare(g);
  if (s.tick - sp.disturbed <= MOOD.every * TICKS_PER_S) return;
  const D = MOOD.disturb;
  const j = g.job?.j;
  const d = g.told ? D.idle : j === "love" ? D.sex : !working(s, g) ? D.spare : j && j !== "stroll" && j !== "strike" ? D.work : D.idle;
  addMood(g, d);
  // And something to tell (stop_prod's sparetime_talkevents: "wis" at leisure, "ubw" at work; an event counts twice).
  if (d === D.spare) issue(g, "wis", 2);
  else if (d === D.work) issue(g, "ubw", 2);
  sp.disturbed = s.tick;
}

/** A meal (sparetime_eat, sparetime_consume): its fun (stt_fungain), kept among its last ten, where it ate. */
export function ateMeal(g: Gnome, kind: ItemKind, place = "ground") {
  const sp = spare(g);
  addMood(g, LEISURE_FUN.funGain[kind] ?? 0);
  sp.food.push(kind);
  if (sp.food.length > 10) sp.food.shift();
  sp.eatQ = sp.eatQ * 0.3 + ((LEISURE_FUN.eatCiv[place] ?? LEISURE_FUN.eatCiv.ground) + 0.2) * 0.7;
}

/** Fallen asleep (sparetime_start_sleep): where (sparetime_update_quality "slp": the ground, a tent, a bed). */
export function sleptAt(g: Gnome, place: string) {
  const sp = spare(g);
  sp.slpQ = sp.slpQ * 0.3 + ((LEISURE_FUN.slpCiv[place] ?? LEISURE_FUN.slpCiv.ground) + 0.2) * 0.7;
}

/** What a gnome's work now dirties it as (event_sparewish_update: its workplace's category, carrying, digging,
 * packing, a fight). */
function dirtOf(s: State, g: Gnome): string {
  const j = g.job;
  if (!j || !working(s, g)) return "none";
  if (j.j === "fight") return "fight";
  if (j.j === "dig") return "stone";
  if (j.j === "pack") return "wood";
  if (j.j === "make") return CATEGORY[s.buildings.find((b) => b.id === j.building)?.kind ?? ""] ?? "none";
  if (j.j === "fetch" || j.j === "haul" || j.j === "deliver") return "transport";
  return "none";
}

/** A bath taken or its face rubbed (sparetime_update_quality "bth"): where. */
export function bathedAt(g: Gnome, place: string) {
  const sp = spare(g);
  sp.bthQ = (sp.bthQ ?? LEISURE_FUN.bthStart) * 0.3 + ((LEISURE_FUN.bthCiv[place] ?? LEISURE_FUN.bthCiv.ground) + 0.2) * 0.7;
}

/** At home (sparetime_home_loop's first: sparetime_update_quality "home"). */
export function homeAt(g: Gnome, place: string) {
  const sp = spare(g);
  sp.homeQ = (sp.homeQ ?? LEISURE_FUN.homeStart) * 0.3 + ((LEISURE_FUN.homeCiv[place] ?? 0) + 0.2) * 0.7;
}

/** An activity at home done (sparetime_home_relief a loop: its fun's portion × 0.02 × 1.3). */
export function homeRelief(g: Gnome, loops: number) {
  const sp = spare(g);
  addMood(g, Math.max(0, sp.portion < 0 ? 1 - g.mood : sp.portion) * LEISURE_FUN.homeRelief * loops);
}

/** Its leisure begins (sparetime_future set): no fun stations had yet. */
export function leisureBegins(g: Gnome) {
  const sp = spare(g);
  sp.bathed = false;
  sp.st = 0;
  sp.acts = 0;
  sp.portion = -1;
}

/** Its leisure over, a day gone: every issue weighs less (z_spare_main.tcl: sparetime_talkissue_reduce stt_issue_reduce). */
export function leisureEnds(g: Gnome) {
  for (const k of Object.keys(g.talk ?? {})) {
    g.talk![k] *= ISSUES.keep;
    if (g.talk![k] < 0.01) delete g.talk![k];
  }
}

/**
 * Fun by itself (sparetime_fun_start's partner visit, a stub that always succeeds, then sparetime_fun_relief): the
 * fun's portion is set when its fun begins (spt_fun_portion: 1 - its mood), the more civilised the colony the less an
 * activity gives. Without a chat in 30 activities it gives up looking (spt_talkfind_counter: the chat counted as had).
 */
export function funStarts(s: State, g: Gnome) {
  const sp = spare(g);
  sp.st |= 16;
  if (sp.portion < 0 || g.mood >= 0.98) sp.portion = 1 - g.mood;
  addMood(g, -LEISURE_FUN.idleLoss);
  if (++sp.acts >= LEISURE_FUN.talkGiveUp) sp.st |= 1;
}

/** sparetime_fun_relief: `value` less the colony's civilisation, × 5 × its fun's portion. */
export function funRelief(s: State, g: Gnome, value: number) {
  const sp = spare(g);
  const civ = Math.max(civState(s, g.owner), 0.05);
  addMood(g, value * (1 - civ) * 5 * Math.max(0, sp.portion < 0 ? 1 - g.mood : sp.portion));
}

/**
 * A chat over (sparetime_talk_tell, _relief, _listen): the one who led told its issue (the mood's relief its weight in
 * its talk desire, 0.1 to 0.3, × its fun's portion; ours one issue a chat, a need's the heaviest), the one who listened
 * a little (sparetime_fun_relief 0.00n by its waits); a chat had for both.
 */
export function chatted(s: State, g: Gnome, lead: boolean, topic: string) {
  const sp = spare(g);
  const portion = sp.portion < 0 ? 1 - g.mood : sp.portion;
  if (lead) {
    // Its issue told: the mood's relief its share of all it has to tell (0.1 to 0.3), and the issue lighter by what
    // the others leave of it, at least ISSUES.relief (talk_issue_relief = −max((1 − v / all) v, 2)).
    const v = g.talk?.[topic];
    const all = Object.values(g.talk ?? {}).reduce((a, b) => a + b, 0);
    const share = v !== undefined && all > 0 ? Math.min(0.3, Math.max(0.1, v / all)) : TALK.needs.includes(topic) ? 0.3 : 0.1;
    addMood(g, Math.max(0.01, share * portion));
    if (v !== undefined && g.talk) {
      const left = v - Math.max((1 - v / all) * v, ISSUES.relief);
      if (left > 0) g.talk[topic] = left;
      else delete g.talk[topic];
    }
  }
  else funRelief(s, g, 0.003);
  sp.st |= 1;
  sp.acts = 0;
}

/** One more of an issue (talkissue add), `times` its weight. */
export function issue(g: Gnome, name: string, times = 1, raw = false) {
  const t = (g.talk ??= {});
  // (raw: the value as given, sparetime_talkissue_entry's `reduce 0`.)
  t[name] = Math.min(ISSUES.most, (t[name] ?? 0) + (raw ? 1 : (ISSUES.gain[name] ?? 1)) * times);
}

/** Every five seconds (data.ts ISSUES): what it does and how it is become things to tell. */
export function noteIssues(g: Gnome, atJob: boolean, fighting: boolean, old: number, at: { leisure?: boolean; workplace?: number; preferred?: number } = {}) {
  // The long ways since the last look (sparetime_judge_ways): the root of their sum, told of as ways at leisure or
  // ways at work.
  const ways = Math.floor(Math.sqrt(g.ways?.sum ?? 0));
  if (ways >= 2) {
    issue(g, at.leisure ? "tlw" : "wal", ways);
    g.ways!.sum = 0;
  }
  if (atJob) {
    issue(g, "wtm");
    // Its workplace: not the one it was given, the same as last time, or another one again.
    if (at.preferred && at.preferred !== (at.workplace ?? 0)) issue(g, "npw");
    if (at.workplace) issue(g, at.workplace === g.lastWork ? "asw" : "ocw");
    g.lastWork = at.workplace ?? 0;
    if (g.hp < 0.8) issue(g, "wil");
    if (g.nutrition < 0.4) issue(g, "whu");
    if (g.alertness < 0.5) issue(g, "wti");
    if (g.mood < 0.6) issue(g, "wmm");
  }
  if (fighting) issue(g, "fgt");
  if (g.pregnant) issue(g, "prgn");
  if (old) issue(g, "old", old);
}

/**
 * What is left of an issue's weight after `told` (its last ten tellings, oldest first) (sparetime_talk_next): every
 * telling of it spends its slot in a memory of ten, counted so that the newest slot is worth 10, out of a budget of
 * 50; with less than 0.9 of the budget left the issue counts that share squared, times 0.6, else in full.
 */
function freshness(told: string[], name: string): number {
  const offset = 10 - told.length;
  const spent = told.reduce((sum, t, i) => (t === name ? sum + offset + i : sum), 0);
  const left = 1 - spent / 50;
  return left < 0.9 ? 0.6 * left ** 2 : 1;
}

/**
 * The issue it would tell now (sparetime_talk_next): the heaviest of ISSUES.tell or more once weighed by its
 * freshness, never the oldest of its last ten told. Null: nothing weighs enough, small talk.
 */
export function heaviestIssue(g: Gnome): string | null {
  const told = g.issues ?? [];
  const weighed = Object.entries(g.talk ?? {})
    .filter(([name, val]) => val >= ISSUES.tell && name !== told[0])
    .map(([name, val]) => ({ name, weight: val * freshness(told, name) }))
    .filter((c) => c.weight >= ISSUES.tell);
  let best: { name: string; weight: number } | null = null;
  for (const c of weighed) if (!best || c.weight > best.weight) best = c;
  return best?.name ?? null;
}

/**
 * What it would tell next in a chat with `others` and what that counts (sparetime_talk_next): its heaviest issue, or
 * a small talk it hasn't had among its last ten (with only its own gender around "amng" too; its hunger, tiredness
 * or wounds beside them). Null: nothing left to say.
 */
export function chatTopic(g: Gnome, others: Gnome[], rnd: () => number): { topic: string; val: number } | null {
  const heavy = heaviestIssue(g);
  if (heavy) return { topic: heavy, val: g.talk?.[heavy] ?? ISSUES.tell };
  const said = g.issues ?? [];
  const pool = [...TALK.small, ...(others.every((o) => o.female === g.female) ? ["amng"] : [])].filter((t) => !said.includes(t));
  if (g.nutrition < 0.6) pool.push("hun");
  if (g.alertness < 0.5) pool.push("tir");
  if (g.hp < 0.8) pool.push("ill");
  return pool.length ? { topic: pool[Math.floor(rnd() * pool.length)], val: TALK.small4 } : null;
}

/** All it has to tell (spt_talk_desire: the issues' sum). */
export const talkDesire = (g: Gnome) => Object.values(g.talk ?? {}).reduce((a, b) => a + Math.max(0, b), 0);

/** How much it wants the word (sparetime_talk_urge): `next` from chatTopic, `since` the tellings since it last spoke. */
export function talkUrge(g: Gnome, next: { topic: string; val: number } | null, since: number): number {
  if (!next) return 0;
  // (A small talk is entered as an issue of 4 before the urge is taken: sparetime_talkissue_entry $issue 4.0 0.)
  const all = talkDesire(g) + (g.talk?.[next.topic] === undefined ? next.val : 0);
  return Math.sqrt(all) * next.val * 2 ** Math.min(5, Math.max(0, since));
}

/** How well it works a thing (prod_getgnomeexper): each asked experience up to its mark (× the clan's own factor), averaged, × 0.7, and its mood × 0.3. */
export function expInfl(g: Gnome, item: string, factor: Partial<Record<Skill, number>> = {}): number {
  const ask = Object.entries(INFLUENCE[item] ?? {}) as [Skill, number][];
  let e = 0;
  for (const [k, max] of ask) e += (factor[k] ?? 1) * Math.min(1, (g.xp[k] ?? 0) / max);
  if (ask.length) e /= ask.length;
  return e * 0.7 + (g.mood ?? MOOD.start) * 0.3;
}
