// Families as the original's (classes/zwerg/z_spare_reprod.tcl, z_spare_main.tcl, baby.tcl): gnomes of either gender
// at leisure together near each other grow fond of each other, the more the closer their working hours are (shared
// leisure: the clock's arcs lined up), and fond enough both ways they become partners. A woman at leisure with her
// partner near, both in health, now and then wants a child: the chance the original rolls (the parents' health,
// nutrition and mood, each one's desire grown since their last time, and the colony's need of children, which
// follows how civilised it is and how long since the last birth), then the two go off together and she may be
// pregnant. After 1000 seconds she sits down and a baby is born beside her (a twin now and then); after 1200 more the
// baby grows up into a gnome of the colony. A baby (baby.tcl) never stops: it crawls about two or three tiles, or
// cries, throws a tantrum, wriggles, rolls, waves or naps, and now and then crawls back near a gnome of its own; sent
// somewhere, it toddles there, or falls over and cries.
import { CLOCK, DUMMY, EXP_BRED, expMax, FIGHT_PARTS, fightParts, learn, learnFight, MOOD, SCHOOL, SKILLS, type Skill, TICKS_PER_S } from "./data.ts";
import { barTile } from "./bar.ts";
import { seen } from "./fog.ts";
import { type Building, type Event, type Gnome, type Job, type State, addGnome, at, inside, oldOf, random, working, xyOf } from "./state.ts";
import { grounded, route, stand, walkStep } from "./world.ts";

export const FAMILY = {
  /** Gnomes within this (tiles) are looked at for a partner (sparetime_reprod_find_partner: -range 15). */
  range: 15,
  /** A preference this high, both ways, makes partners; counts stop growing at the cap. */
  partner: 5000,
  cap: 8000,
  /** What a love potion makes the two's fondness at once (become_lovecrazed: 6000, over `partner`). */
  potion: 6000,
  /** Checks a woman makes before the first chance (reprod_timer < 30), one a second. */
  timer: 30,
  /** Seconds from conception to birth (pregntime), from birth to growing up (evt_baby_growup). */
  pregnancy: 1000,
  forced: 500,
  growUp: 1200,
  /** The act's ticks: the floor clips (sparetime_reprod_loop 4: sex_boden_a or _b, start 6, loop 12 × 4, end 4), then
   * she rocks on her heels (teeter_w: wippen 5) and he looks shy (teeter_t: verlegen 11). */
  act: 6 + 12 * 4 + 4,
  after: { female: 5, male: 11 },
  /** The birth: sitting down and getting up (hinsetzen, aufstehen: 10 frames each). */
  birth: 20,
  /** reprod_hitrate: the checks the chance is spread over. */
  hitrate: 60,
};

/**
 * baby.tcl: ticks a tile walking, crawling and climbing (the root motion of laufen_loop 12.7, krabbeln_loop 6.5,
 * kletter_*_loop 3.9, at 10 frames a second); the idle's back-to-a-gnome check every sixth time (more than 10 away:
 * walk_near_pos ... 5); a walk order where no gnome of its own is within 20 of the spot, or one time in five each, is
 * a fall instead (evt_task_walk: auf_po_fallen or nach_vorn_fallen, then a cry of 6 to 18).
 */
export const BABY = { walk: 16, crawl: 31, climb: 51, near: 10, nearTo: 5, sent: 20, crawlP: 0.7 };

/** The moods (loop_anim: the start, `reps` of the loop, the end; frames = ticks) and the one-offs. */
type Clip = [string, number];
export type BabyAct = "cry" | "tantrum" | "wriggle" | "roll" | "wave" | "sleep" | "grow";
export const BABY_ACTS: Record<BabyAct, { start: Clip; loop?: Clip; end?: Clip; reps?: [number, number] }> = {
  cry: { start: ["weinen_start", 3], loop: ["weinen_loop", 10], end: ["weinen_end", 4], reps: [10, 30] },
  tantrum: { start: ["wutanfall_start", 4], loop: ["wutanfall_loop", 7], end: ["wutanfall_end", 6], reps: [4, 14] },
  wriggle: { start: ["zappeln_start", 4], loop: ["zappeln_loop", 5], end: ["zappeln_end", 4], reps: [4, 9] },
  roll: { start: ["rolle_vorwaerts", 17] },
  wave: { start: ["sitzen_winken_start", 4], loop: ["sitzen_winken_loop", 6], end: ["sitzen_winken_end", 3], reps: [5, 20] },
  sleep: { start: ["einschlafen", 9], loop: ["schlafen_loop", 7], end: ["aufwachen", 11], reps: [10, 30] },
  grow: { start: ["erwachsen_werden", 27] },
};
export const BABY_FALLS = { auf_po_fallen: 21, nach_vorn_fallen: 17 } as const;
type Fuss = Extract<Job, { j: "fuss" }>;

/** The clip a mood plays at its tick, null once it is over. */
export function fussClip(j: Fuss): string | null {
  let t = j.t;
  if (j.fall) {
    if (t < BABY_FALLS[j.fall]) return j.fall;
    t -= BABY_FALLS[j.fall];
  }
  const a = BABY_ACTS[j.act];
  if (t < a.start[1]) return a.start[0];
  t -= a.start[1];
  if (a.loop) {
    if (t < j.reps * a.loop[1]) return a.loop[0];
    t -= j.reps * a.loop[1];
  }
  if (a.end && t < a.end[1]) return a.end[0];
  return null;
}

/** loop_anim's repetitions: min + hf2i(random(max - min)). */
function reps(s: State, act: BabyAct): number {
  const a = BABY_ACTS[act];
  return a.reps ? a.reps[0] + Math.floor(random(s) * (a.reps[1] - a.reps[0])) : 0;
}

/** Ticks of a baby's step from a to its neighbour b: walking or crawling along a floor, else climbing. */
export function babyStep(s: State, g: Gnome, a: number, b: number): number {
  if (walkStep(s, a, b)) return g.crawl ? BABY.crawl : BABY.walk;
  return BABY.climb;
}

/**
 * baby.tcl state idle, each time it has nothing to do: every sixth time back near a gnome of its own if the nearest is
 * far; else seven times in ten a crawl of two or three tiles along the floor (crawl_random: -canclimb 0), or one of
 * its moods.
 */
export function babyIdle(s: State, g: Gnome) {
  g.crawl = false;
  // School first (baby.tcl state idle: find_free_school before anything else, asked every 200 s).
  if (s.tick - (g.schoolAsked ?? -SCHOOL.ask) >= SCHOOL.ask) {
    g.schoolAsked = s.tick;
    for (const b of s.buildings) {
      if (b.kind !== "Schule" || b.owner !== g.owner || !b.built || b.pack || !b.slots._Unterricht || dist(s, at(s, b.x + Math.floor(b.w / 2), b.y), g.at) > SCHOOL.range) continue;
      pupils(s, b);
      const k = SCHOOL.links.findIndex((_, i) => !b.guests![i]);
      if (k < 0) continue;
      b.guests![k] = g.id;
      g.job = { j: "school", building: b.id, seat: k, to: barTile(s, b, DUMMY.Schule![SCHOOL.links[k]][0]), t: 0 };
      return;
    }
  }
  if (g.idle > 5) {
    g.idle = 0;
    const near = s.gnomes.filter((o) => o.owner === g.owner && !o.baby && o.hp > 0).sort((a, b) => dist(s, a.at, g.at) - dist(s, b.at, g.at))[0];
    if (near && dist(s, near.at, g.at) > BABY.near) {
      const path = route(s, g.at, (i) => grounded(s, i) && dist(s, i, near.at) <= BABY.nearTo && dist(s, i, near.at) >= 2, 600);
      if (path) return void (g.path = path);
    }
  }
  g.idle++;
  if (random(s) < BABY.crawlP) {
    if (!grounded(s, g.at)) return;
    const [x, y] = xyOf(s, g.at);
    const n = 2 + Math.floor(random(s) * 2);
    const dir = random(s) < 0.5 ? -1 : 1;
    const path: number[] = [];
    for (let k = 1; k <= n; k++) {
      const t = at(s, x + dir * k, y);
      if (!inside(s, x + dir * k, y) || !stand(s, t) || !grounded(s, t) || !seen(s, g.owner, t)) break;
      path.push(t);
    }
    if (path.length) (g.path = path), (g.crawl = true), (g.dx = 0.25 + 0.5 * random(s));
    return;
  }
  const act = (["cry", "tantrum", "wriggle", "roll", "wave", "sleep"] as const)[Math.floor(random(s) * 6)];
  g.job = { j: "fuss", act, reps: reps(s, act), t: 0 };
}

/** A school's pupils on their seats now; seats kept by babies that went elsewhere (or grew up) are freed on the way
 * (schule.tcl evt_timer0: "Entfernen ungueltiger Schueler"). */
export function pupils(s: State, b: Building): Gnome[] {
  b.guests ??= SCHOOL.links.map(() => 0);
  const out: Gnome[] = [];
  b.guests = b.guests.map((id) => {
    const g = id ? s.gnomes.find((x) => x.id === id) : undefined;
    if (!g || !g.baby || g.job?.j !== "school" || g.job.building !== b.id) return 0;
    if (g.job.t > 0) out.push(g);
    return id;
  });
  return out;
}

/** school_knowledge_transfer: a fifth of what the teacher knows, shared out by what the pupil knows already. */
export function teach(teacher: Gnome, baby: Gnome) {
  let sum = 0;
  for (const k of SKILLS) sum += baby.xp[k] ?? 0;
  if (sum < 0.01) sum = 0.8;
  const share = Object.fromEntries(SKILLS.map((k) => [k, Math.max(SCHOOL.least, (baby.xp[k] ?? 0) / sum)])) as Record<Skill, number>;
  const all = SKILLS.reduce((n, k) => n + share[k], 0);
  const parts = fightParts(teacher.xp);
  for (const p of FIGHT_PARTS) if (parts[p] > 0) learnFight(baby.xp, p, (parts[p] * SCHOOL.part * share.Kampf) / all);
  for (const k of SKILLS) if (k !== "Kampf" && (teacher.xp[k] ?? 0) > 0) learn(baby.xp, k, (teacher.xp[k] * SCHOOL.part * share[k]) / all);
}

/** evt_task_walk: where it is sent it toddles, three times in five (always off a wall), unless no gnome of its own is
 * within 20 of the spot; else it falls over (on its bottom or its front) and cries. */
export function babySent(s: State, g: Gnome, to: number): Job {
  g.crawl = false;
  let r = Math.floor(random(s) * 5);
  if (r > 2 || !grounded(s, g.at)) r = 0;
  if (r === 0 && !s.gnomes.some((o) => o.owner === g.owner && !o.baby && dist(s, o.at, to) <= BABY.sent)) r = 1;
  if (r === 0) return { j: "walk", to };
  return { j: "fuss", act: "cry", reps: 6 + Math.floor(random(s) * 12), t: 0, fall: r === 1 ? "auf_po_fallen" : "nach_vorn_fallen" };
}

/** A mood's tick: over when its clips are; growing up turns it into a gnome of its colony (grow_up). */
export function fussTick(s: State, g: Gnome, j: Fuss): { over: boolean; ev: Event[] } {
  j.t++;
  g.busy = 1;
  if (fussClip(j) !== null) return { over: false, ev: [] };
  if (j.act !== "grow") return { over: true, ev: [] };
  g.baby = undefined;
  g.crawl = false;
  return { over: true, ev: [{ e: "grewup", gnome: g.id, seat: g.owner, uses: ["action:family"] }] };
}

const dist = (s: State, a: number, b: number) => {
  const [ax, ay] = xyOf(s, a);
  const [bx, by] = xyOf(s, b);
  return Math.hypot(ax - bx, ay - by);
};

/** At leisure and free for it: not working, not asleep, no job but a stroll or a chat. */
const free = (s: State, g: Gnome) => !g.baby && !g.out && !working(s, g) && !g.sleeping && (!g.job || g.job.j === "stroll" || g.job.j === "talk" || g.job.j === "fun");

/** How civilised a colony is (civ_state: its gnomes' experience and its kinds of workshops, a hundredth each). */
function civ(s: State, owner: number): number {
  let sum = 0;
  for (const g of s.gnomes) if (g.owner === owner) for (const k of SKILLS) sum += g.xp[k] ?? 0;
  sum += new Set(s.buildings.filter((b) => b.owner === owner && b.built).map((b) => b.kind)).size;
  return Math.max(sum * 0.01, 0.05);
}

/** sparetime_get_popsoll: the gnomes a colony this civilised wants. */
function popWanted(c: number): number {
  return c < 0.15 ? 7 + c * 20 : c < 0.4 ? 5.2 + c * 32 : Math.min(10 + c * 20, 22);
}

/** The colony's need of children (event_sparewish_update's kidneed) and the chance a check is a hit (sparetime_calc_sexwish). */
export function kidNeed(s: State, owner: number): { need: number; chance: number } {
  const c = civ(s, owner);
  const own = s.gnomes.filter((g) => g.owner === owner);
  const babies = own.filter((g) => g.baby).length;
  const pregnant = own.filter((g) => g.pregnant).length;
  const grown = own.length - babies;
  const females = Math.max(own.filter((g) => g.female && !g.baby).length, 1);
  const males = own.filter((g) => !g.female && !g.baby).length;
  const pop = grown + babies + pregnant;
  const asym = Math.max((Math.abs(males - females) - 2) / Math.max(pop, 1), 0);
  const secs = s.tick / TICKS_PER_S;
  const delay = Math.atan(secs * 0.001 - (s.lastBirth?.[owner] ?? 0) - 0.2) * 0.5;
  const need = popWanted(c) - pop + delay + asym;
  const n = FAMILY.hitrate;
  if (need < 0) return { need, chance: Math.pow(10, need - 3) / n };
  const goal = Math.min(need, 0.999);
  const factor = need > 0.999 ? need : 1;
  return { need, chance: (1 - Math.pow(1 - goal, 1 / n)) * factor };
}

/** Desire grown since the last time (event_sparewish_update's desval for "sex", halved, by civilisation). */
export function desire(s: State, g: Gnome): number {
  const t = (s.tick - (g.lastSex ?? 0)) / TICKS_PER_S;
  const v = t < 100 ? 0 : t < 300 ? (t - 100) * 0.15 : t < 1000 ? 30 : t < 1700 ? (t - 700) * 0.1 : 100;
  return v * 0.5 * (1 + civ(s, g.owner));
}

/** Its mood (atr_Mood, mood.ts). */
const mood = (g: Gnome) => g.mood ?? MOOD.start;

/** How far apart two gnomes' working hours are (the clock's hours, start and end; 0 when the same). */
function shiftGap(a: Gnome, b: Gnome): number {
  const d = (x: number, y: number) => {
    const r = Math.abs(x - y) % CLOCK.hours;
    return Math.min(r, CLOCK.hours - r);
  };
  return d(a.shift.start, b.shift.start) + d(a.shift.start + a.shift.len, b.shift.start + b.shift.len);
}

/**
 * How fast fondness grows between two (sparetime_reprod_find_partner): 16 between strangers, 4 between half brothers
 * and sisters, 2 between full ones, 1 between a parent and a child. The script reads the father twice where it means
 * the mother (`set mo1 [partner_info getfather this]`), so a mother and her son counted as strangers and siblings were
 * told apart only by their father; here the mother is read as meant (2026-11-17 09:57: "keep original logic but
 * with the bug fix").
 */
export function fondStep(g: Pick<Gnome, "id" | "mother" | "father">, o: Pick<Gnome, "id" | "mother" | "father">): number {
  let r = 0;
  if (g.father !== undefined && g.father === o.father) r |= 1;
  if (g.mother !== undefined && g.mother === o.mother) r |= 2;
  if (g.father === o.id) r |= 4;
  if (g.mother === o.id) r |= 8;
  if (o.father === g.id) r |= 16;
  if (o.mother === g.id) r |= 32;
  return r === 0 ? 16 : r < 3 ? 4 : r === 3 ? 2 : 1;
}

/** sparetime_reprod_find_partner, once a second at leisure: fondness grows with the gnomes of the other gender near. */
function findPartner(s: State, g: Gnome) {
  // Love-crazed (a love potion drunk): the first gnome of the other gender near with no partner is the only one, and it
  // is as fond back (`set partner_preference_list [list [list $gnome 6000]]`, set_partner_preference on the other):
  // over the partners' mark both ways, so the two are partners at once below. "First" is the nearest: the scripts
  // read obj_query's list nearest first. Nobody free near, the potion keeps working until someone is.
  if (g.love) {
    let o: Gnome | undefined;
    for (const x of s.gnomes) {
      if (x === g || x.owner !== g.owner || x.female === g.female || x.baby || x.out || x.partner || dist(s, g.at, x.at) > FAMILY.range) continue;
      if (!o || dist(s, g.at, x.at) < dist(s, g.at, o.at)) o = x;
    }
    if (o) {
      g.prefs = { [o.id]: FAMILY.potion };
      o.prefs = { [g.id]: FAMILY.potion };
      g.love = undefined;
    }
  }
  const prefs = (g.prefs ??= {});
  for (const o of s.gnomes) {
    if (o === g || o.owner !== g.owner || o.female === g.female || o.baby || o.partner || !free(s, o) || dist(s, g.at, o.at) > FAMILY.range) continue;
    const count = prefs[o.id] ?? 0;
    if (count >= FAMILY.cap) continue;
    const step = fondStep(g, o);
    prefs[o.id] = Math.min(FAMILY.cap, count + step * Math.max(0, 12 - Math.floor(shiftGap(g, o))));
  }
  // Fond enough both ways: partners.
  for (const [id, n] of Object.entries(prefs)) {
    if (n <= FAMILY.partner) continue;
    const o = s.gnomes.find((x) => x.id === Number(id));
    if (!o || o.partner || (o.prefs?.[g.id] ?? 0) <= FAMILY.partner) continue;
    g.partner = o.id;
    o.partner = g.id;
    return;
  }
}

/**
 * Where the two go (z_spare_reprod.tcl, the woman's choice of sparetime_popplace): where she stands when a fireplace
 * or a tent of the clan is within 2 of her; else a free place by one within 7 (three tiles to either side of it);
 * else where she stands.
 */
function popPlace(s: State, g: Gnome, p: Gnome): number {
  const [x, y] = xyOf(s, g.at);
  const homes = s.buildings.filter((b) => b.owner === g.owner && b.built && !b.pack && (b.kind === "Feuerstelle" || b.kind === "Zelt"));
  const far = (b: (typeof homes)[number]) => Math.hypot(b.x + b.w / 2 - (x + 0.5), b.y - y);
  if (homes.some((b) => far(b) <= 2)) return g.at;
  for (const b of homes.filter((b) => far(b) <= 7).sort((a, c) => far(a) - far(c))) {
    const mid = b.x + Math.floor(b.w / 2);
    for (const d of [2, -2, 3, -3, 1, -1]) {
      if (!inside(s, mid + d, b.y)) continue;
      const i = at(s, mid + d, b.y);
      const taken = s.gnomes.some((o) => o !== g && o !== p && o.at === i);
      if (stand(s, i) && grounded(s, i) && !taken && route(s, g.at, (k) => k === i) && route(s, p.at, (k) => k === i)) return i;
    }
  }
  return g.at;
}

/**
 * Once a second for each gnome at leisure (sparetime_reprod_check): a partner looked for, or, for a woman with hers
 * near and both free, the chance rolled; a hit sends the two off together (the "love" job).
 */
export function familyTick(s: State, stop: (g: Gnome) => void): Event[] {
  const ev: Event[] = [];
  for (const g of s.gnomes) {
    if ((s.tick + g.id) % TICKS_PER_S) continue;
    // Born: grows up when its time is come (baby.tcl evt_baby_growup: whatever it does, erwachsen_werden, then a gnome).
    if (g.baby) {
      if (s.tick >= g.baby && g.job?.j !== "fuss") (g.job = { j: "fuss", act: "grow", reps: 0, t: 0 }), (g.path = []);
      else if (s.tick >= g.baby && g.job?.j === "fuss" && g.job.act !== "grow") (g.job = { j: "fuss", act: "grow", reps: 0, t: 0 }), (g.path = []);
      continue;
    }
    // A birth due: when it has nothing to do (evt_zwerg_birth: the idle actions), whatever it does 500 s later
    // (evt_zwerg_birth_forced); off a wall first (bear_child: walk_down_from_wall).
    const forced = g.pregnant !== undefined && s.tick >= g.pregnant + FAMILY.forced * TICKS_PER_S && g.job?.j !== "birth";
    if (g.pregnant && s.tick >= g.pregnant && (!g.job || g.job.j === "stroll" || forced) && grounded(s, g.at) && !g.path.length) {
      if (g.job) stop(g);
      g.pregnant = undefined;
      g.job = { j: "birth", t: 0, twins: g.twins ?? 1 };
      continue;
    }
    if (!free(s, g)) continue;
    // No children of its own (disable_reprod: sparetime_reprod_check returns false before it looks for a partner).
    if (g.barren) continue;
    const p = g.partner ? s.gnomes.find((x) => x.id === g.partner) : undefined;
    if (g.partner && !p) g.partner = undefined;
    if (!p) {
      findPartner(s, g);
      continue;
    }
    if (!g.female || g.pregnant || p.barren || !free(s, p) || dist(s, g.at, p.at) > 10) continue;
    // An old woman has no more children, unless she drank a fertility potion (reprod_check: `if
    // {!$fertility_potion_taken&&$is_old} {return false}`; is_old from 22 days on, data.ts AGE.grey).
    if (oldOf(s, g) && !g.fertile) continue;
    if (g.hp < 0.3 || p.hp < 0.3) continue;
    g.checks = (g.checks ?? 0) + 1;
    if (g.checks < FAMILY.timer) continue;
    const { chance } = kidNeed(s, g.owner);
    // (With the fertility potion the roll always hits: `set val 1.1`.)
    const val = g.fertile ? 1.1 : Math.pow(g.hp * p.hp * g.nutrition * p.nutrition * mood(g) * mood(p), 2) * chance * desire(s, g) * desire(s, p) * 0.0001;
    if (random(s) >= val) continue;
    // Off together, the clips' set as she picks it (sexfloor a or b), to the place she picks (popPlace).
    const set = random(s) < 0.5 ? "a" : "b";
    const place = popPlace(s, g, p);
    for (const x of [g, p]) (x.job = { j: "love", with: x === g ? p.id : g.id, at: place, t: 0, set }), (x.path = []);
  }
  return ev;
}

/** The act done (rac 5): desire spent; for her, pregnant as the colony needs (rand < kidneed), twins now and then, the
 * child's experience a third of the two parents' together (store_parents_attribs: (mother + father) × 0.3) and its
 * budget for learning the abler parent's and 0.2 more. */
export function loveDone(s: State, g: Gnome, partner?: Gnome) {
  g.lastSex = s.tick;
  g.checks = 0;
  if (!g.female || g.pregnant) return;
  // With the fertility potion she is sure to conceive (kidneed 1.0), one child, and the potion is spent.
  const { need } = g.fertile ? { need: 1 } : kidNeed(s, g.owner);
  if (random(s) >= need) return;
  g.pregnant = s.tick + FAMILY.pregnancy * TICKS_PER_S;
  g.twins = !g.fertile && random(s) < need * 0.1 - 0.1 ? 2 : 1;
  g.fertile = undefined;
  g.inherit = Object.fromEntries(SKILLS.map((k) => [k, Math.min(1, ((g.xp[k] ?? 0) + (partner?.xp[k] ?? 0)) * 0.3)]));
  // What it can ever learn: more than the abler parent (hmax + 0.2), so families grow geniuses.
  g.bred = Math.min(EXP_BRED.most, Math.max(expMax(g.xp), partner ? expMax(partner.xp) : 0) + EXP_BRED.more);
}

/** bear_child: the baby (or twins) beside its mother, its gender as the colony needs (auto_choose_gender), its working
 * hours as hers, a child of the two; the colony's last birth now. */
export function bearChild(s: State, mother: Gnome): Event[] {
  const ev: Event[] = [];
  for (let k = 0; k < (mother.job?.j === "birth" ? mother.job.twins : 1); k++) {
    const baby = addGnome(s, mother.owner, mother.at, Math.min(0.9, mother.dx + 0.3 * (k + 1)));
    baby.baby = s.tick + FAMILY.growUp * TICKS_PER_S;
    baby.born = s.tick;
    baby.mother = mother.id;
    baby.father = mother.partner;
    if (mother.inherit) for (const k of SKILLS) baby.xp[k] = mother.inherit[k] ?? 0;
    if (mother.bred) (baby.xp as unknown as Record<string, number>).Max = mother.bred;
    // Its working hours (init): the later shift if more of the colony start near midnight, else the early one.
    let early = 0;
    for (const o of s.gnomes) if (o !== baby && o.owner === mother.owner) early += o.shift.start < 3.5 || o.shift.start > 9.5 ? 1 : -1;
    baby.shift = { start: early > 0 ? 6 : 0, len: mother.shift.len };
    baby.auto = true;
    ev.push({ e: "born", gnome: baby.id, mother: mother.id, seat: mother.owner, uses: ["action:family"] });
  }
  mother.inherit = undefined;
  mother.bred = undefined;
  (s.lastBirth ??= {})[mother.owner] = (s.tick / TICKS_PER_S) * 0.001;
  return ev;
}
