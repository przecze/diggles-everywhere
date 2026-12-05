// The leisure places with guests past the bar: the theatre (classes/sparetime/theater.tcl), the brothel (bordell.tcl),
// the bowling alley, the gym, the disco, and the hospital's patients. As at the bar (bar.ts) the script hands each
// guest its next actions by a state it keeps per guest; ours keeps a guest's state in its own job, the building only
// who has which place (Building.guests).
import { BOWL, BROTHEL, type BuildingKind, CURE, DISCO, DUMMY, GYM, HOME_VISIT, THEATRE, TICKS_PER_S, VISIT } from "./data.ts";
import { CLIP_FRAMES } from "./tech.ts";
import { type Building, type Gnome, type Job, type State, random, xyOf } from "./state.ts";
import { addMood, issue, spare } from "./mood.ts";
import { barTile } from "./bar.ts";
import { moveAt, planOf } from "./workplan.ts";

type Show = Extract<Job, { j: "show" }>;
type Tryst = Extract<Job, { j: "tryst" }>;

const near = (s: State, g: Gnome, b: Building) => {
  const [x, y] = xyOf(s, g.at);
  return Math.abs(b.x + b.w / 2 - x) <= HOME_VISIT.range && Math.abs(b.y - y) <= HOME_VISIT.range / 2;
};
/** Its share of a place's cheer (spt_fun_portion, as at the bar). */
const portion = (g: Gnome) => {
  const sp = spare(g);
  return Math.max(0, sp.portion < 0 ? 1 - g.mood : sp.portion);
};
/** The gnome at work in a place now (current_worker): there, and at it. */
export const workerAt = (s: State, b: Building): Gnome | undefined => s.gnomes.find((g) => g.job?.j === "make" && g.job.building === b.id && g.busy > 0 && !g.path.length);
const linkTile = (s: State, b: Building, link: number) => barTile(s, b, DUMMY[b.kind]?.[link]?.[0] ?? 0);

// ---- the theatre -------------------------------------------------------------------------------------------------
const SEATS = THEATRE.seats.length;
const PLACES = SEATS + THEATRE.waits.length;
const placeLink = (place: number) => (place < SEATS ? THEATRE.seats[place] : THEATRE.waits[place - SEATS]);

/** The theatre plays: set up, not being packed, its show switched on (get_inactive). */
export const theatreOpen = (b: Building) => b.kind === "Theater" && b.built && !b.pack && !!b.slots._Theatervorstellung;

/**
 * How the show stands: an actor on (current_worker), still more than its last ten steps from the end (the audience
 * sits: get_remaining_prodsteps > 10, which is up to the last line of the play), and how good it is (the actor's
 * exp_infl when it began: `quality`). For ten seconds after a show it still counts as played (perform_finish).
 */
export function showNow(s: State, b: Building): { actor: boolean; playing: boolean; q: number; played: boolean } {
  const actor = !!workerAt(s, b) && !!b.plan && !!b.order;
  const played = !!b.performed && s.tick < b.performed.until;
  if (!actor) return { actor, playing: false, q: b.performed?.q ?? 0, played };
  const plan = planOf(b.kind, b.order!.item, {}, b.plan!);
  const bow = plan.moves.findIndex((m) => m.clip === "buehne_end");
  const now = moveAt(plan, b.work)?.index ?? 0;
  return { actor, playing: bow < 0 || now < bow, q: b.plan!.infl, played };
}

/**
 * A theatre to go to at leisure (z_spare_fun.tcl sparetime_place_find; theater.tcl ask_for_seat, reserve_seat): one of
 * its colony that plays, within the leisure's range: a seat when one is free and nobody stands waiting, else one of
 * the two places to stand.
 */
export function showVisit(s: State, g: Gnome, reachable: Set<number>): Job | null {
  for (const b of s.buildings) {
    if (b.owner !== g.owner || !theatreOpen(b) || !near(s, g, b)) continue;
    const guests = (b.guests ??= Array.from({ length: PLACES }, () => 0));
    const free = (from: number, to: number) => Array.from({ length: to - from }, (_, k) => from + k).filter((k) => !guests[k] && reachable.has(linkTile(s, b, placeLink(k))));
    const waiting = guests.slice(SEATS).some((x) => x);
    const places = waiting ? [] : free(0, SEATS);
    const place = places.length ? places[Math.floor(random(s) * places.length)] : free(SEATS, PLACES)[0];
    if (place === undefined) continue;
    guests[place] = g.id;
    return { j: "show", building: b.id, place, to: linkTile(s, b, placeLink(place)), st: 0, t: 0, n: 0, cheers: 0, clips: [] };
  }
  return null;
}

const clipsTicks = (clips: string[]) => clips.reduce((n, c) => n + (CLIP_FRAMES[c] ?? 10), 0);
/** The clip a guest of the theatre plays now. */
export function showClip(j: Show): string {
  let t = j.t;
  for (const c of j.clips) {
    const f = CLIP_FRAMES[c] ?? 10;
    if (t < f) return c;
    t -= f;
  }
  return j.st === 2 ? "sitzen_sofa_loop" : "stand_anim_a";
}

/**
 * A guest's tick at its place; true when its visit is over (theater.tcl get_next_action, remove_from_guestlist). When
 * its clips are through it is told the next: standing, it takes a seat that came free; on its seat it sits down while
 * the play runs, looks about when nobody plays, stands up for the play's end and boos, claps or cheers three times by
 * how good it was; after the third such end, or twenty turns of the same, it goes.
 */
export function showTick(s: State, g: Gnome, j: Show, b: Building): boolean {
  const over = () => {
    // A show cheered makes the theatre a fun place had this leisure (sparetime_place_finished).
    if (j.cheers > 0) spare(g).st |= 4;
    return true;
  };
  if (!theatreOpen(b)) return over();
  g.busy++;
  if (++j.t < clipsTicks(j.clips)) return false;
  if (j.cheers > THEATRE.cheers || j.n > THEATRE.patience) return over();
  const to = (st: Show["st"], clips: string[]) => Object.assign(j, { st, clips, t: 0, n: 0 });
  const show = showNow(s, b);
  j.t = 0;
  j.n++;
  switch (j.st) {
    case 0: {
      if (j.place < SEATS) return to(1, []), false;
      const free = THEATRE.seats.map((_, k) => k).filter((k) => !b.guests?.[k]);
      if (!free.length) return (j.clips = ["stand_anim_a", "stand_anim_a", "stand_anim_a"]), false;
      const k = free[Math.floor(random(s) * free.length)];
      b.guests![j.place] = 0;
      b.guests![k] = g.id;
      Object.assign(j, { place: k, to: linkTile(s, b, placeLink(k)), clips: [] });
      g.busy = 0;
      return false;
    }
    case 1:
      if (show.actor) return show.playing ? to(2, ["hinsetzen_sofa"]) : to(3, []), false;
      addMood(g, portion(g) * THEATRE.relief);
      j.clips = ["spaehen", "warten"];
      return false;
    case 2:
      if (show.actor && show.playing) j.clips = ["sitzen_sofa_loop", "sitzen_sofa_loop", "sitzen_sofa_loop"];
      else to(show.actor ? 3 : 1, ["aufstehen_sofa"]);
      return false;
    case 3: {
      if (!show.actor && !show.played) return to(1, []), false;
      const clip = THEATRE.verdict[Math.min(2, Math.floor(show.q * 2.6))];
      addMood(g, 3 * portion(g) * Math.max(show.q * 0.1 + 0.02, THEATRE.cheer));
      j.cheers++;
      to(1, [clip, clip, clip]);
      return false;
    }
  }
}

/** The share of a show's experience its actor gets (get_exp_fract, three times a show): the fuller the seats the more. */
export function showShare(b: Building): number {
  const empty = THEATRE.seats.filter((_, k) => !b.guests?.[k]).length;
  return 3 * (0.3 - empty * 0.05);
}

// ---- the brothel -------------------------------------------------------------------------------------------------
/** The brothel is open: set up, not being packed, its service switched on. */
export const brothelOpen = (b: Building) => b.kind === "Bordell" && b.built && !b.pack && !!b.slots._Liebesdienst;

/** The guest a brothel has now, and where the two of them are at. */
export function trystAt(s: State, b: Building): { g: Gnome; j: Tryst } | undefined {
  const id = b.guests?.[0];
  const g = id ? s.gnomes.find((x) => x.id === id) : undefined;
  return g?.job?.j === "tryst" && g.job.building === b.id ? { g, j: g.job } : undefined;
}

/**
 * A brothel to go to (z_spare_fun.tcl sparetime_sex_find): one of its colony within the leisure's range with the
 * service on, nobody else its guest, and the one at work there, if any, of the other sex; its door (link 0) to
 * walk to.
 */
export function trystVisit(s: State, g: Gnome, reachable: Set<number>): Job | null {
  for (const b of s.buildings) {
    if (b.owner !== g.owner || !brothelOpen(b) || !near(s, g, b) || b.guests?.[0]) continue;
    const w = workerAt(s, b);
    if (w && (w === g || w.female === g.female)) continue;
    const to = linkTile(s, b, BROTHEL.door);
    if (!reachable.has(to)) continue;
    (b.guests ??= [0])[0] = g.id;
    return { j: "tryst", building: b.id, to, st: "wait", t: 0, side: 0, len: 0, q: 0 };
  }
  return null;
}

/**
 * A guest's tick at the brothel (bordell.tcl guest_action); "relief" the tick the bed has done its work, "over" when
 * the visit ends. At the door it looks about until the one at work stands ready; then the two go to one side of the
 * bed (the man by its waiting place), the bed opens, they get in and it shuts and shakes, the longer the more the
 * worker knows (exper × 10 + 5 turns), and opens again.
 */
export function trystTick(s: State, g: Gnome, j: Tryst, b: Building): "over" | "relief" | null {
  if (!brothelOpen(b)) return "over";
  const w = workerAt(s, b);
  g.busy++;
  j.t++;
  if (j.st !== "wait" && j.st !== "out" && !w) return Object.assign(j, { st: "wait", t: 0 }), null;
  switch (j.st) {
    case "wait":
      if (!w) return null;
      if (w.female === g.female) return "over";
      Object.assign(j, { st: "go", t: 0, side: random(s) < 0.5 ? 0 : 1, q: b.plan?.infl ?? 0 });
      // (The worker is the bed's from here: its own round stops, bordell.tcl `progress`.)
      b.work = 0;
      return null;
    case "go":
      if (j.t >= BROTHEL.go) {
        Object.assign(j, { st: "start", t: 0 });
        // The bed opens as the two get in (guest_action 3: open_bed).
        b.bed = { open: s.tick, side: j.side };
      }
      return null;
    case "start":
      if (j.t >= BROTHEL.start) Object.assign(j, { st: "in", t: 0, len: Math.floor(j.q * 10 + 5) * BROTHEL.loop });
      return null;
    case "in":
      if (j.t < j.len) return null;
      Object.assign(j, { st: "out", t: 0 });
      // It opens again as they get out (5: open_bed), and the worker is tired after (brothelcstop, tired).
      b.bed = { open: s.tick, side: j.side, after: "tired" };
      // sparetime_sex_relief: the better the worker the more, never under a twentieth.
      addMood(g, Math.max(j.q - BROTHEL.off, BROTHEL.least));
      g.lastSex = s.tick;
      return "relief";
    case "out":
      return j.t >= BROTHEL.out ? "over" : null;
  }
}

/**
 * A guest gone from the brothel before its visit's end (bordell.tcl guest_break): gone from the bed while it shook
 * (progress 4), the bed opens and the worker comes out of it impatient (worker_break: brothelcstop, impatient). A
 * brothel that closed meanwhile has no next round to be impatient in.
 */
export function trystBroken(s: State, b: Building, j: Tryst) {
  if (j.st === "in" && brothelOpen(b)) b.bed = { open: s.tick, side: j.side, after: "impatient" };
}

/**
 * The brothel's worker's next round (workplan.ts): a woman breathes out where a man scratches himself; first, at the
 * bed's side, what the last pair left it doing (taken: once).
 */
export function brothelRound(g: Gnome, b: Building): string {
  const after = b.bed?.after;
  if (b.bed) b.bed.after = undefined;
  return `${g.female ? "f" : "m"}${after ? `@${after}@${b.bed!.side}` : ""}`;
}

/** How long after a show its audience may still cheer it. */
export const SHOW_AFTER = 10 * TICKS_PER_S;

// ---- places with guests acting by turns: the bowling alley, the gym, the disco, the hospital -------------------------
type Visit = Extract<Job, { j: "visit" }>;
/** Ticks a guest takes from one link of a place to another. */
export const VISIT_WALK = 8;

/** Such a place is open: set up and not being packed (get_inactive 0), the disco with its records on. */
export const visitOpen = (b: Building) => !!VISIT[b.kind] && b.built && !b.pack && (b.kind !== "Disco" || !!b.slots._Auflegen);
const visitors = (s: State, b: Building): { g: Gnome; j: Visit }[] =>
  (b.guests ?? []).flatMap((id) => {
    const g = id ? s.gnomes.find((x) => x.id === id) : undefined;
    return g?.job?.j === "visit" && g.job.building === b.id ? [{ g, j: g.job }] : [];
  });

/**
 * A bowling alley or a gym to go to at leisure (sparetime_place_find; ask_for_seat, reserve_seat): one of its colony
 * in the leisure's range with a seat free, or at the alley a place to stand and wait.
 */
export function visitFind(s: State, g: Gnome, reachable: Set<number>): Job | null {
  for (const b of s.buildings) {
    const v = VISIT[b.kind];
    // (The hospital is no fun place: its patients come by cureFind.)
    if (!v || b.kind === "Krankenhaus" || b.owner !== g.owner || !visitOpen(b) || !near(s, g, b)) continue;
    const links = [...v.seats, ...v.waits];
    const guests = (b.guests ??= links.map(() => 0));
    const free = links.map((_, k) => k).filter((k) => !guests[k] && reachable.has(linkTile(s, b, links[k])));
    const seats = guests.slice(v.seats.length).some((x) => x) ? [] : free.filter((k) => k < v.seats.length);
    const place = seats.length ? seats[Math.floor(random(s) * seats.length)] : free.find((k) => k >= v.seats.length);
    if (place === undefined) continue;
    guests[place] = g.id;
    return { j: "visit", building: b.id, place, to: linkTile(s, b, links[place]), st: 0, n: 0, done: 0, acts: [], clip: "stand_anim_a", left: 0, at: links[place] };
  }
  return null;
}

const times = (n: number, f: (i: number) => string[]) => Array.from({ length: Math.max(0, Math.ceil(n)) }, (_, i) => f(i)).flat();
const pick = <T>(s: State, l: readonly T[]) => l[Math.min(l.length - 1, Math.floor(random(s) * l.length))];

/** The bowling alley's next acts for a guest (bowlingbahn.tcl get_next_guest_action); true when it goes. */
function bowlNext(s: State, g: Gnome, j: Visit, b: Building): boolean {
  if (j.n > BOWL.patience || j.done > BOWL.hits) return true;
  const v = VISIT.Bowlingbahn!;
  const all = visitors(s, b);
  const to = (st: number) => ((j.st = st), (j.n = 0));
  if (j.st === 0) to(j.place >= v.seats.length ? 1 : 2);
  else if (j.st === 1) {
    const free = v.seats.map((_, k) => k).filter((k) => !b.guests?.[k]);
    if (free.length) {
      const k = pick(s, free);
      b.guests![j.place] = 0;
      b.guests![k] = g.id;
      j.place = k;
      j.acts.push(`>${v.seats[k]}`);
      to(2);
    } else j.acts.push("f=front", "spaehen", "stand_anim_a");
  } else {
    const bowler = all.find((x) => x.g.id === b.bowler);
    // (The script's guests are asked at their own moments, so two never wait the same; ours tick together, and of two
    // who waited alike (a turn apart at most) the one on the lower seat throws.)
    const seated = all.filter((x) => x.g !== g && x.j.place < v.seats.length);
    if (!bowler) b.bowler = 0;
    if (bowler?.g === g) {
      // Back from its throw: the next one's turn.
      b.bowler = 0;
      j.n = 0;
      j.acts.push("!", "f=back", "stand_anim_a", "blicken_rechts_links", "stand_anim_a");
    } else if (bowler) {
      // Watching: a boo for a miss about to show, clapping or a cheer for a hit, else a look about.
      const soon = [bowler.j.clip, ...bowler.j.acts.slice(0, 2)].join(" ");
      const clip = soon.includes("bowl_verlieren") ? `ausbuhen+${BOWL.watch}` : soon.includes("bowl_gewinnen") ? `${pick(s, ["applaudieren", "jubeln"])}+${BOWL.watch}` : "blicken_rechts_links";
      j.acts.push("f=back", "stand_anim_a", clip, "stand_anim_a");
    } else if (j.n > 0 && seated.every((x) => j.n > x.j.n + 1 || (Math.abs(j.n - x.j.n) <= 1 && j.place < x.j.place))) {
      // Its throw (the one who waited longest): to the lane, the ball swung and let go, the pins by how it went.
      b.bowler = g.id;
      const xp = g.xp as unknown as Record<string, number>;
      const hit = !(random(s) > (xp.Kampf ?? 0) + (xp.F_Ballistic ?? 0) + BOWL.base);
      if (hit) j.done++;
      j.acts.push(`>${BOWL.lane}`, "f=right", "bowlen_a", "!ohne_kugel", "bowlen_b", hit ? "!anim_strike" : "!anim_pudel", "bowlen_c", hit ? `bowl_gewinnen+${BOWL.hit}` : `bowl_verlieren+${BOWL.miss}`, `>${v.seats[j.place]}`);
    }
  }
  j.n++;
  return false;
}

/** fitnessstudio.tcl warmups: one of four rounds of warming up at its place. */
const WARMUPS: string[][] = [
  ["kniebeuge", "kniebeuge", "kniebeuge", "training_e", "liegestuetze_start", ...Array(6).fill("liegestuetze_loop"), "liegestuetze_end", "erschoepft"],
  ["recken", "training_e", "training_c_start", "training_c_loop", "training_c_loop", "training_c_loop", "training_c_end", "erschoepft", "handstand_start", "handstand_loop", "handstand_loop", "handstand_loop", "handstand_end", "kniebeuge"],
  ["kniebeuge", "training_c_start", "training_c_loop", "training_c_loop", "training_c_end", "stehend_joggen_start", ...Array(4).fill("stehend_joggen_loop"), "stehend_joggen_end"],
  ["training_e", ...Array(4).fill("seilspringen"), "erschoepft", "training_c_start", "training_c_loop", "training_c_loop", "training_c_end", "kniebeuge", "training_e", "recken"],
];

/** A station's acts (fitnessstudio.tcl station): the punchball (6), the dumbbell (4), kicks and punches at the air. */
function station(s: State, g: Gnome, nr: number): string[] {
  const strength = (g.xp.Kampf ?? 0) * 5 + 5;
  if (nr === 6) {
    const slip = Math.floor(random(s) * strength * 0.8 + 2);
    return ["f=left", "!1", "fitness_punchball_a", ...times(strength, (i) => ["fitness_punchball_a+0.05", ...(i === slip ? ["fitness_punchball_unfall"] : [])]), "fitness_punchball_a+0.05", "!"];
  }
  if (nr === 4) return ["f=left", "fitness_hantel_start_a", "!2", "fitness_hantel_start_b", ...times(strength, () => ["fitness_hantel_loop+0.05"]), "fitness_hantel_end_a", "!", "fitness_hantel_end_b"];
  const side = Math.floor(random(s) * strength * 1.2);
  return [
    "f=back",
    ...times(strength, (i) => {
      const r = Math.floor(random(s) * 6);
      return [`treten_${"abc"[r >> 1]}+0.02`, ...(i === side ? ["f=right", `${r & 1 ? "treten_d" : "schlagen_zur_seite"}+0.03`, "f=back"] : [])];
    }),
  ];
}

/** The gym's next acts for a guest (fitnessstudio.tcl get_next_guest_action); true when it goes. */
function gymNext(s: State, g: Gnome, j: Visit, b: Building): boolean {
  if (j.n > GYM.patience || j.st === 2) return true;
  if (j.st === 0) {
    j.acts.push("f=front", ...pick(s, WARMUPS).map((c) => `${c}+0.01`));
    j.st = 1;
    j.n = 0;
  } else {
    const users = visitors(s, b).filter((x) => x.g !== g && x.j.st === 2);
    if (users.length < GYM.users) {
      const used = users.flatMap((x) => x.j.aux ?? []);
      const usable = GYM.stations.filter((k) => !used.includes(k));
      const first = pick(s, usable.filter((k) => !GYM.last.includes(k)));
      const last = pick(s, usable.filter((k) => GYM.last.includes(k)));
      j.acts.push(`>${first}`, ...station(s, g, first), `>${last}`, ...station(s, g, last), "end");
      j.aux = [first, last];
      j.st = 2;
      j.done = 1;
      j.n = 0;
    } else j.acts.push("f=front", "spaehen", "stand_anim_a");
  }
  j.n++;
  return false;
}

/**
 * A guest's tick at such a place; true when its visit is over. It plays the acts told to it one by one (a clip, with
 * the cheer it gives; a walk to another link of the place; a turn; taking or letting go a thing of the place) and asks
 * for more when they are through.
 */
export function visitTick(s: State, g: Gnome, j: Visit, b: Building): boolean {
  const over = () => {
    // Something had there makes it a fun place had this leisure (sparetime_place_finished; the disco: more than one
    // dance, remove_from_guestlist).
    if (j.done > (b.kind === "Disco" ? 1 : 0)) spare(g).st |= 4;
    if (b.bowler === g.id) b.bowler = 0;
    if (b.cure?.patient === g.id) freeCure(b);
    return true;
  };
  if (!visitOpen(b)) return over();
  g.busy++;
  if (j.left > 1) return j.left--, false;
  for (let guard = 0; guard < 200; guard++) {
    if (!j.acts.length) {
      if (NEXT[b.kind]!(s, g, j, b)) return over();
      if (!j.acts.length) j.acts.push("stand_anim_a");
    }
    const a = j.acts.shift()!;
    if (a === "end") return over();
    // A step of the hospital's cure the patient takes (call_method ... set_current_todo, prod_ill_leicht).
    if (a[0] === "#") {
      cureStep(g, b, a.slice(1));
      continue;
    }
    if (a[0] === ">") {
      const to = Number(a.slice(1));
      if (to === j.at) continue;
      Object.assign(j, { from: j.at, at: to, clip: "gehen_loop", left: VISIT_WALK });
      return false;
    }
    if (a.startsWith("f=")) j.face = a.slice(2);
    else if (a[0] === "!") j.mach = a.slice(1) || undefined;
    else {
      const [clip, cheer] = a.split("+");
      if (cheer) addMood(g, portion(g) * Number(cheer));
      Object.assign(j, { clip, left: CLIP_FRAMES[clip] ?? 10, from: undefined });
      return false;
    }
  }
  return over();
}

/** The place's own clip for what its guests hold (bowlingbahn.tcl machanim, fitnessstudio.tcl studio_anim); none at
 * a place where one works (the disco, the hospital: the worker's plan has its machine). */
export function visitClip(s: State, b: Building): string | undefined {
  if (b.kind !== "Bowlingbahn" && b.kind !== "Fitnessstudio") return undefined;
  const held = visitors(s, b).map((x) => x.j.mach).filter((m): m is string => !!m);
  if (b.kind === "Fitnessstudio") return held.includes("1") ? (held.includes("2") ? "ohne_beides" : "ohne_punchball") : held.includes("2") ? "ohne_hantel" : "standard";
  const m = held[0];
  return !m ? "standard" : m === "ohne_kugel" ? m : `${m}!`;
}

// ---- the disco ------------------------------------------------------------------------------------------------------
/** A link of the place, from its middle (x across, toward the camera). */
const linkAt = (b: Building, link: number): [number, number] => DUMMY[b.kind]?.[link] ?? [0, 0];
/** The way from one point of a place to another as the engine's angle (rotate_toangle; the view's face is pi less it). */
const angleTo = (from: [number, number], to: [number, number]) => Math.PI - Math.atan2(from[0] - to[0], from[1] - to[1]);

/** The music (disco.tcl decide_music, as the records' round began): their player's experience at it × 3, a fifth of
 * the digits of a roll under a thousand added up, less 3; 0 to 2. */
export function discoMusic(b: Building): number {
  if (!b.plan) return 0;
  const digits = String(b.plan.seed % 1000)
    .split("")
    .reduce((n, c) => n + Number(c), 0);
  return Math.max(0, Math.min(2, Math.trunc(b.plan.infl * 3 + digits * 0.2 - 3)));
}

/**
 * What a guest of the disco does next (decide_dance): sit (2), lean at a free place (3), dance on a free spot (4) or,
 * leaning, where it leans (5); and the spot. (The script walks a new leaner to the lean place of its number among the
 * leaners, not the one it took, and picks a dance spot by the count of the free lean places: ours goes to the place
 * it took, any free dance spot.)
 */
function discoDecide(s: State, g: Gnome, j: Visit, b: Building, dj: boolean): { st: number; spot?: number } {
  const others = visitors(s, b).filter((x) => x.g !== g);
  const leaning = others.filter((x) => x.j.st === 3).map((x) => x.j.aux?.[0]);
  const dancing = others.filter((x) => x.j.st === 4 || x.j.st === 5).map((x) => x.j.aux?.[0]);
  const cur = j.st;
  const free = DISCO.lean.filter((d) => !leaning.includes(d));
  const own = cur === 3 || cur === 5;
  const ld = own ? j.aux?.[0] : free.length ? pick(s, free) : undefined;
  const music = discoMusic(b);
  let lc: number, dc: number;
  if (dj && random(s) < DISCO.sitDecide) lc = dc = 1.11;
  else if (own || free.length) (lc = DISCO.leanMark[music]), (dc = DISCO.danceMark[music]);
  else (lc = 1.11), (dc = DISCO.danceAlone[music]);
  if (cur === 2) dc += 0.1;
  if (cur === 3) (lc -= 0.1), (dc -= 0.1);
  if (cur > 3) lc += 0.1;
  const r = random(s);
  if (r > dc) {
    if (cur > 3) return { st: cur, spot: j.aux?.[0] };
    if (cur === 3) return { st: 5, spot: ld };
    return { st: 4, spot: pick(s, DISCO.dance.filter((d) => !dancing.includes(d))) };
  }
  if (r > lc) return { st: 3, spot: ld };
  return { st: 2 };
}

/** The disco's next acts for a guest (disco.tcl get_next_action); true when it goes. */
function discoNext(s: State, g: Gnome, j: Visit, b: Building): boolean {
  if (j.st === 9) return true;
  const dj = workerAt(s, b);
  // Its patience gone or danced enough: up from its chair or off the wall, and away (sparetime_place_end,
  // remove_from_guestlist: with nobody at the records it tells of it).
  if (j.n > DISCO.patience || j.done > DISCO.dances) {
    if (j.done <= 1 && j.n > DISCO.patience && !dj) issue(g, "dns", 5);
    j.acts.push(...(j.st === 2 ? ["aufstehen_stuhl"] : j.st === 3 ? ["anlehnen_end"] : []), "end");
    j.st = 9;
    return false;
  }
  const to = (st: number) => ((j.st = st), (j.n = 0));
  const middle: [number, number] = [0, 0];
  if (j.st === 0) {
    // In: turned to the one at the records (rotate_towards $current_worker).
    if (dj) j.acts.push(`f=@${angleTo(linkAt(b, j.at), linkAt(b, DISCO.desk))}`);
    to(1);
  } else {
    const next = j.st === 1 || (j.n > 3 && random(s) < 0.5) ? discoDecide(s, g, j, b, !!dj) : { st: j.st, spot: j.aux?.[0] };
    if (next.st !== j.st) {
      if (j.st === 2) j.acts.push("aufstehen_stuhl");
      if (j.st === 3) j.acts.push("anlehnen_end");
      if (next.st === 2) j.acts.push(`>${VISIT.Disco!.seats[j.place]}`, `f=@${DISCO.sit[j.place]}`, "hinsetzen_stuhl");
      else if (next.st === 3) {
        if (j.st !== 5) j.acts.push(`>${next.spot}`, `f=@${DISCO.leanAt[DISCO.lean.indexOf(next.spot!)]}`);
        j.acts.push("anlehnen_start");
      } else if (next.st === 4) j.acts.push(`>${next.spot}`, `f=@${angleTo(linkAt(b, next.spot!), middle)}`);
      else j.acts.push(`f=@${angleTo(linkAt(b, j.at), middle)}`);
      j.aux = next.spot === undefined ? undefined : [next.spot];
      to(next.st);
    } else if (j.st === 1) j.acts.push(`f=@${random(s) * 6.2}`);
    else if (j.st === 2) j.acts.push("sitzen_stuhl_loop+0.002", "sitzen_stuhl_loop+0.002", "sitzen_stuhl_loop+0.002", "sitzen_stuhl_langw");
    else if (j.st === 3) j.acts.push("anlehnen_loop+0.01", "anlehnen_loop+0.01");
    else {
      // A dance: turned step by step toward one near it (a chance in three, when it is nearly the way it faces), else
      // a little to the one side or the other; each step disco_c, the round worth a fifth of its fun's portion.
      const here = linkAt(b, j.at);
      const crot = j.face?.[0] === "@" ? Number(j.face.slice(1)) : angleTo(here, middle);
      const near = [...others(s, b, g).map((x) => linkAt(b, x.j.at)), ...(dj ? [linkAt(b, DISCO.desk)] : [])].filter((p) => Math.abs(p[0] - here[0]) <= 2);
      let diff: number | undefined;
      if (near.length && random(s) < DISCO.look) {
        let d = angleTo(here, pick(s, near)) - crot;
        d = d < -Math.PI ? d + 2 * Math.PI : d > Math.PI ? d - 2 * Math.PI : d;
        if (Math.abs(d) < DISCO.toward) diff = d;
      }
      if (diff === undefined) {
        diff = DISCO.turn[0] + random(s) * (DISCO.turn[1] - DISCO.turn[0]);
        if (random(s) < 0.5) diff = -diff;
      }
      const dir = diff < 0 ? -DISCO.step : DISCO.step;
      const steps = Math.trunc(diff / dir);
      for (let i = 0; i <= steps; i++) j.acts.push(`f=@${crot + i * dir}`, `disco_c+${DISCO.danceCheer / (steps + 1)}`);
      j.done++;
    }
  }
  j.n++;
  return false;
}
const others = (s: State, b: Building, g: Gnome) => visitors(s, b).filter((x) => x.g !== g);

// ---- the hospital ---------------------------------------------------------------------------------------------------
/**
 * A hospital for a hurt gnome at leisure (z_spare_procs.tcl sparetime_ill_check, sparetime_ill_start): one of its
 * colony within its range, set up, its healing switched on, with a place free (the first: prod_guest guestfree).
 */
export function cureFind(s: State, g: Gnome, reachable: Set<number>): Job | null {
  const [x, y] = xyOf(s, g.at);
  const v = VISIT.Krankenhaus!;
  for (const b of s.buildings) {
    if (b.kind !== "Krankenhaus" || b.owner !== g.owner || !visitOpen(b) || !b.slots._Heilen || Math.hypot(b.x + b.w / 2 - x, b.y - y) > CURE.range) continue;
    const guests = (b.guests ??= v.seats.map(() => 0));
    const place = v.seats.findIndex((l, k) => !guests[k] && reachable.has(linkTile(s, b, l)));
    if (place < 0) continue;
    guests[place] = g.id;
    return { j: "visit", building: b.id, place, to: linkTile(s, b, v.seats[place]), st: 0, n: 0, done: 0, acts: [], clip: "stand_anim_a", left: 0, at: v.seats[place] };
  }
  return null;
}

/**
 * A patient's next acts (sparetime_ill_loop): waiting at its place turned to the left, a round more waited each time
 * (prod_guest addorder); its part of the cure when it is the one treated, as far as the cure is; well, up and out
 * (sparetime_ill_end).
 */
function cureNext(s: State, g: Gnome, j: Visit, b: Building): boolean {
  if (j.st === 9) return true;
  const c = (b.cure ??= { patient: 0, todo: 0 });
  if (g.hp >= CURE.well) {
    if (c.patient === g.id) freeCure(b);
    j.acts.push("krank_end", `>${CURE.out}`, "end");
    j.st = 9;
    return false;
  }
  if (j.st === 0) j.acts.push("f=left"), (j.st = 1);
  j.n++;
  const todo = workerAt(s, b) && c.patient === g.id ? c.todo : -1;
  if (todo === 1) j.acts.push(`>${CURE.table}`, "f=back", "krank_start", "krank_loop", "#todo=2");
  else if (todo === 2) j.acts.push("krank_loop");
  else if (todo === 4) j.acts.push(`>${CURE.bench}`, "f=left", "#todo=5");
  else if (todo === 5) j.acts.push("aufatmen", "#breath");
  else if (todo === 6) j.acts.push("krank_leicht", "#todo=7");
  else j.acts.push("warten");
  return false;
}

/** A step of the cure taken by the patient: how far it is now (set_current_todo), or a breath on the bench, which
 * heals a little and past `shot` calls for the shot (prod_ill_leicht). */
function cureStep(g: Gnome, b: Building, a: string) {
  const c = b.cure;
  if (!c || c.patient !== g.id) return;
  if (a.startsWith("todo=")) c.todo = Number(a.slice(5));
  else if (a === "breath") {
    g.hp = Math.min(1, g.hp + CURE.breath);
    if (g.hp > CURE.shot) c.todo = 6;
  }
}

/**
 * The doctor's next round (krankenhaus.tcl prod_item_actions, prod_heilen): its patient (the one who has waited
 * longest for how ill it is, prod_get_patient: the waits over the health) and what it does now, as the variant of
 * the healing's workplan (workplan.ts CURE_PLAN): standing about with nobody to treat, the table raised, waiting on
 * the patient, the shocks (their count by its health and the doctor's service experience), to the bench, at it, the
 * last look, the shot.
 */
export function cureRound(s: State, doctor: Gnome, b: Building): string {
  let c = (b.cure ??= { patient: 0, todo: 0 });
  const all = visitors(s, b).filter((x) => x.j.st >= 1 && x.j.st !== 9);
  let p = c.patient ? all.find((x) => x.g.id === c.patient)?.g : undefined;
  if (c.patient && !p) c = freeCure(b);
  if (!p) {
    if (!all.length) return `idle@${c.at ?? 0}`;
    const due = (x: { g: Gnome; j: Visit }) => x.j.n / Math.max(0.01, x.g.hp);
    p = all.reduce((a, x) => (due(x) > due(a) ? x : a)).g;
    c.patient = p.id;
    c.todo = 0;
  }
  if (c.todo === 0 && p.hp > CURE.heavy) c.todo = 3;
  return `${cureWhat(c, p, doctor)}@${c.at ?? 0}`;
}
function cureWhat(c: NonNullable<Building["cure"]>, p: Gnome, doctor: Gnome): string {
  switch (c.todo) {
    case 0:
      return "lift";
    case 2: {
      const time = Math.round(10 + (1 - p.hp) * 5) - (doctor.xp.Service ?? 0) * 5;
      c.hp0 = p.hp;
      c.step = (1 - p.hp) / time;
      return `shock:${Math.ceil(time)}`;
    }
    case 3:
      return "light";
    case 5:
      return "heal-b";
    case 6:
      return "heal-a";
    case 7:
      return "shot";
    default:
      return c.todo === 1 ? "wait-up" : "wait";
  }
}
/** No patient now (the doctor's place kept: where its last round left it). */
const freeCure = (b: Building) => (b.cure = { patient: 0, todo: 0, at: b.cure?.at });

/** A tick of the doctor's round: during the shocks each one given so far a step of health to the patient on the table
 * (prod_elektoschok; none when it has gone). */
export function cureWork(s: State, b: Building): void {
  const c = b.cure;
  if (!c?.patient || !b.plan?.v?.startsWith("shock") || c.hp0 === undefined || !c.step) return;
  const p = s.gnomes.find((x) => x.id === c.patient && x.job?.j === "visit" && x.job.building === b.id);
  if (!p) return;
  let t = 0;
  let n = 0;
  for (const m of planOf(b.kind, "_Heilen", {}, b.plan).moves) {
    t += m.ticks;
    if (t > b.work) break;
    if (m.clip === "heilen_elektro") n++;
  }
  p.hp = Math.min(1, Math.max(p.hp, c.hp0 + n * c.step));
}

/** The doctor's round done: the table up (the patient's turn to lie down), at the patient for the light cure (its turn
 * to the bench), the shot given (whole again) or the shocks over: the next patient. Where the round left the doctor is
 * where the next one starts. */
export function cureDone(s: State, b: Building, plan: Building["plan"]): void {
  const c = (b.cure ??= { patient: 0, todo: 0 });
  if (!plan?.v) return;
  c.at = planOf(b.kind, "_Heilen", {}, plan).moves.at(-1)?.at ?? c.at;
  const v = plan.v.split("@")[0];
  if (v === "lift") c.todo = 1;
  else if (v === "light") c.todo = 4;
  else if (v === "shot" || v.startsWith("shock")) {
    const p = s.gnomes.find((x) => x.id === c.patient);
    if (v === "shot" && p && c.todo === 7) p.hp = 1;
    freeCure(b);
  }
}

const NEXT: Partial<Record<BuildingKind, (s: State, g: Gnome, j: Visit, b: Building) => boolean>> = { Bowlingbahn: bowlNext, Fitnessstudio: gymNext, Disco: discoNext, Krankenhaus: cureNext };
