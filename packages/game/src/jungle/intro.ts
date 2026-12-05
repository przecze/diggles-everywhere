// The Introduction (New game → Introduction, the manual en-04; GameScripts/single_Starttut.tcl): the elf's lessons on
// the surface (oberwelt.tcl's map: templates obw_tutorial, obw_wettkampf, obw_szene; single_Tutorial.tcl starts
// Trigger_Tutorial, classes/story/Trigger_Tutorial.tcl), then Odin's tournament (Trigger_Tournament.tcl: tournament.ts,
// the same machine with its own table), then the campaign. Odin's two scenes before them (startseqs.tcl: odin_001 in the
// dwarf king's room, tourn_2170 in his hall) play on a map of their own first (prologue.ts).
//
// The original's trigger is a list of possibilities checked once a second in order (`tocheck`); the first that holds
// runs its branch, which queues the elf's lines and gestures, camera moves and changes to the game (`tasklist`), names
// the next possibilities, and the checks wait until the queue has run. This is that machine on our own terms: each
// lesson step is a branch of the table below with its check, its tasks and what it checks next; the checks read the
// game, and what only the screen knows (what is selected, the camera, a box in hand) comes from the screen's `look`
// command. The elf's lines are the screen's to play (the text in the page's language, the voice from the take the
// lesson opened: Tutmarker_<locale>.txt); a line waits until the screen says it was heard (`heard`), or by itself
// after INTRO.fallback where no screen plays it. The texts' ids are the original's (Tutorial_<locale>.txt).
import type { GameSetup } from "@app/kit";
import { BUILDINGS, TICKS_PER_S } from "./data.ts";
import { openDoor } from "./doors.ts";
import { fogRemover } from "./fog.ts";
import { type Command, type Event, type Gnome, type Item, type State, HELD, addGnome, at, markable, sceneOn, sceneryNear, working, xyOf } from "./state.ts";
import { type LevelObject, TILE } from "../world/level.ts";
import { TOURNAMENT, TOUR_FX, type Tour, tourBegin, tourPlaces, tourStaged, tourTick } from "./tournament.ts";

/** A place in our tiles (the original's world + ½: our tiles' middles are its cells): x across, y down (a standing
 * thing's feet at its row's bottom, row + 1), depth (0 the back, 15 the front). */
export type P3 = [number, number, number];
/** The camera as the original's `get_view` has it: x, y (the world's rows, down), zoom (1 near .. 2.5 far), tilt, turn. */
export type View = [number, number, number, number, number];

/** What the screen reports (the `look` command): what is selected, the open window's thing, the camera, a box in hand. */
export interface IntroLook {
  /** The selected gnomes. */
  sel: number[];
  /** The thing whose window is open (a building, a box lying about), or null. */
  open: { k: "building" | "item" | "gnome"; id: number } | null;
  /** The camera, in the original's terms (View), or null before the first report. */
  cam: View | null;
  /** A box in hand (get_place_info): [1, fits, put down as a box] while one is being placed, else null. */
  place: [number, number, number] | null;
}

/**
 * The elf's four asks to set a work time (Trigger_Tutorial.tcl "truereturn...", lines 1110d-g): whom she asks (the
 * first or the second lesson gnome) and whether the work starts late (9 to 3) or early (3 to 9).
 */
const CLOCK_ASKS: { who: 0 | 1; late: boolean; line: string }[] = [
  { who: 0, late: true, line: "1110e" },
  { who: 1, late: true, line: "1110g" },
  { who: 1, late: false, line: "1110f" },
  { who: 0, late: false, line: "1110d" },
];

/** A task of the queue (the original's tasklist entries). */
export type IntroTask =
  /** elf_action: put her at a place or fly her there (`set`/`move`: the place's depth 16 unless exact), sit her at a
   * point of the picture (800 × 600, negatives from the far edge; "none" stops her there), bring her to the picture's
   * edge (`near`), a line (`say`: the text id), a gesture (`anim`), and how long it takes at least (`wait`) or exactly
   * (`exact`). */
  | { k: "elf"; set?: P3; move?: P3; screen?: [number, number, number] | "none"; near?: "left" | "right"; say?: string; anim?: string; wait?: number; exact?: boolean }
  | { k: "hide" }
  | { k: "sleep" }
  /** The newsticker's task line (task_to_ticker), or all of them gone (clear_ticker). */
  | { k: "ticker"; id: string }
  | { k: "clear" }
  /** cameracorrection: back to the lesson's view (standardview) where the camera, as the screen last reported it,
   * strayed further than these (tiles, zoom, tilt / turn; 0: not looked at); `lock` (activate): the player's camera
   * held while it glides back. */
  | { k: "correct"; pos: number; zoom: number; pers: number; lock: boolean }
  /** set_view / set_viewpos: the camera to a view (with `z`, a place at its depth: set_viewpos centres the place
   * itself, set_view the front plane's point), or the view as it is at another zoom; `lock` on or off (viewlock). */
  | { k: "view"; v?: View; z?: number; zoom?: number; lock?: boolean }
  /** `set standardview` and `set releaseaftercorrection` as tasks of the queue (the lesson's view changes later on). */
  | { k: "std"; v: View }
  | { k: "release"; on: boolean }
  /** The voice take the next lines come from (soundfile_open: Tutmarker_<locale>.txt's sections). */
  | { k: "voice"; file: string }
  | { k: "wait"; s: number }
  /** A change to the game (FX below; the tournament's: tournament.ts TOUR_FX). */
  | { k: "do"; fx: string; a?: number[] };

/** The elf as the lessons have her. */
export interface IntroElf {
  /** Where she is in the world (her last set or move); null before she first comes. */
  at: P3 | null;
  /** Sitting at a point of the picture (movescreen), or flying in the world (null). */
  screen: [number, number, number] | null;
  hidden?: boolean;
  asleep?: boolean;
  /** Her gesture now and when it began (elf action). */
  anim?: string;
  animN?: number;
  /** Her line on now: its number, its text id. */
  line?: { n: number; id: string };
  /** Her last placing, numbered (the screen plays each new one once): put at `at` (set), flown there (move), flown to
   * the picture's point `screen` (movescreen: she stops on arrival), stopped where she is (`elf stop`), or put at the
   * picture's left or right edge where she is beyond it (nearscreen). */
  go?: { n: number; how: "set" | "move" | "screen" | "stop" | "left" | "right" };
}

export interface Intro {
  /** lessons: the elf's; tournament: Odin's (tournament.ts); over: the campaign comes next (the page starts it). */
  stage: "lessons" | "tournament" | "over";
  /** The tournament without the lessons (Trigger_Tutorial set_tournament: single_Tournament.tcl): the trigger's first
   * look hands over to it at once (truereturn: `if {!$tutorial} {self_destroy}`). */
  only?: true;
  /** The tournament's places and what it keeps (from the template's things at the start). */
  tour?: Tour;
  /** The trigger's place (mypos). */
  pos: P3;
  /** The original's two timers after the map is up: Tut_1100 at 13 s, the lessons at 18 s (single_Tutorial.tcl). */
  t0: number;
  /** The possibilities checked now, in order (branch names of LESSONS). */
  check: string[];
  /** The next check (once a second while the queue is empty). */
  next: number;
  /** The queue and the task running: until a tick, or until the screen heard the line. */
  q: IntroTask[];
  until: number;
  waitLine?: number;
  elf: IntroElf;
  /** The newsticker's task lines (their text ids). */
  ticker: string[];
  /** The view the lessons keep (standardview); the camera's orders, numbered (the screen plays each new one once): a
   * view to glide to (`z`: at a place's depth), or the zoom alone; lock: the player's camera held (viewlock). */
  view: { v: View; n: number; go?: View; z?: number; zoom?: number; lock?: boolean };
  /** releaseaftercorrection: the lock goes when a correction is done. */
  release: boolean;
  /** A correction on its way (the trigger's state `correction`): how often it looked at the camera (correctioncount). */
  fixing?: number;
  /** The lessons' last scene (tut_2500) on show: when it is over, so are the lessons. */
  ending?: boolean;
  /** The voice take the lines come from. */
  voice: string;
  /** The screen's last report. */
  look: IntroLook;
  /** The lessons' gnomes: Charly, Louise, Erik, Fiona (gnome_ref1..4; 0: not there yet). */
  g: number[];
  /** The gnome a task is about and its own times (gnomename5, begin, end). */
  who?: number;
  begin?: number;
  end?: number;
  /** The things the lessons point at (ids; 0 none): the left paddock gate, the coal, the two barracks doors (the first
   * opens to the dig lesson, the second to the shaft), the dummies (the one in the middle, the one beside it). */
  gate: number;
  coal: number;
  door: number;
  door2: number;
  dummy: number;
  /** The long collision box that keeps buildings off the ground beside the barracks until the fireplace is to be moved
   * there (Trigger_Tutorial collbox: the second Info_Coll_o nearest the first door): its middle, foot and depth. */
  collbox?: [number, number, number];
  stones: number[];
  /** The original's counters and scratch values (try_increase, wait_increase, comp_val, othervar), the walk's goal. */
  tries: number;
  waits: number;
  comp?: number[] | string;
  other?: number | boolean | string;
  goal?: [number, number];
  /** The dig lesson's watch points and their goals (digwatch1/2, digdest1/2). */
  dig?: { w1: [number, number]; d1: [number, number]; w2: [number, number]; d2: [number, number] };
  /** The slots and dig tools the lessons and the tournament hold back (prodslot_override disable, digenable 0): slot
   * numbers, at every building at once (slotOf: a building's things in its list's order; the fireplace's 0 grilled
   * mushroom, 1 grilled hamster, 2 tent, 3 chopping block, 4 stonemason, 5 fireplace; the brewery's 0 beer; 31 the pack
   * icon) and tools (0 the tunnel, 1..4 the caves). */
  noSlot: number[];
  noDig: number[];
  /** Grilled things eaten so far (get_eat_count), by gnome. */
  ate: Record<number, number>;
  /** The scene triggers waiting for a gnome (create_trigger): the scene, its place, how near; `any`: at once (a
   * callback trigger); `owner`: a gnome of that seat sets it off and is its first actor (the tournament's: of the colony,
   * the Brains' for tourn_2120); `cast`: its actors set before it (preset_actors). */
  scenes: { seq: string; x: number; y: number; r: number; any?: boolean; owner?: number; cast?: number[] }[];
  /** Lines and gestures numbered (each new one is played once). */
  n: number;
  /** Stones held where they lie (set_lock) until the cave lesson. */
  locked?: number[];
}

const T = (sec: number) => Math.round(sec * TICKS_PER_S);
/** The depth a thing lies at on the floor and the gnomes walk at (the lessons' new gnomes: `new Zwerg ... 12`). */
const FLOOR_Z = 12;

export const INTRO = {
  /** single_Tutorial.tcl: Tut_1100 13 s after the map is up, the lessons begin at 18 s. */
  timer0: 13,
  timer1: 18,
  /** The checks look once a second (`action this wait 1`). */
  every: 1,
  /** A line nobody's screen says it heard goes on by itself after this (the original: its take's length, else its
   * text's length × 0.1 s). */
  fallback: 30,
  /** A gesture takes at least 3 s (elf_action -anim); a move to a point of the picture is waited for (finishcode): ours
   * takes the screen about a second. */
  anim: 3,
  screen: 1.2,
  /** The places the lessons use, from the trigger's (mypos; world tiles): the dig lesson's ends and watch points, the
   * cave's, the shaft's, the elf's tree and her meeting place. */
  rightDig: [-63.7, -1] as [number, number],
  leftDig: [-78.9, -1.6] as [number, number],
  caveUp: -10,
  upperDig: [-101.7, 0.2] as [number, number],
  lowerDig: [-101.4, 3.5] as [number, number],
  watchUp: [-74.7, -8] as [number, number],
  caveDig: [-75, -1.3] as [number, number],
  tunnelWatch: [-75.1, 0.6] as [number, number],
  tree: [-30.1, -15.1, -2.5] as P3,
  meet: [-38.044, -2.04, 0.88] as P3,
  /** How near the mark dig_next finds must be to a goal (markedcorrect: `> 0.9` is wrong). */
  reach: 0.9,
};

// ---- the start --------------------------------------------------------------------------------------------------------

/**
 * The Introduction's start (single_Tutorial.tcl): the lessons at Trigger_Tutorial's place, the light down to row 33
 * (oberwelt.tcl set_light_begin 33), the sky over the surface shown (its FogRemovers: negative ranges a whole box; two
 * for 20 s about the paddock). The tournament's places noted for later (tournament.ts). Scenario "intro:tournament":
 * the tournament alone (single_Tournament.tcl: the trigger told set_tournament, its own two FogRemovers). A new
 * Introduction begins here after Odin's two scenes (prologue.ts), on the surface's map made then.
 */
export function introBegin(s: State, setup: GameSetup) {
  const level = setup.options?.level as { objects?: LevelObject[] } | undefined;
  const o = level?.objects?.find((x) => x.cls === "Trigger_Tutorial");
  // (The level's objects are in its tiles, half a block on: a standing thing's feet at the row's foot.)
  const pos: [number, number, number] = o ? [o.x, o.y, o.z] : [s.w / 2, 30, 8];
  const t = introStart(s, pos);
  t.tour = tourPlaces(level?.objects ?? [], pos);
  const only = s.scenario === "intro:tournament";
  if (only) t.only = true;
  s.level.light = INTRO_LIGHT;
  for (const [x, y, sx, sy, secs] of only ? TOUR_FOG : INTRO_FOG) fogRemover(s, x + 0.5 - s.level.x0, y + 0.5 - s.level.y0, sx, sy, secs);
}
/** oberwelt.tcl `set_light_begin 33`. */
const INTRO_LIGHT = 33;
/** single_Tournament.tcl's FogRemovers (the tournament alone): the surface's sky and the far right's breweries. */
const TOUR_FOG: [number, number, number, number, number][] = [
  [280, 20, -212, -15, -1],
  [380, 50, -80, -25, -1],
];
/** single_Tutorial.tcl's FogRemovers: x, y, fog_remove's ranges (negative: a box), timer_delete's seconds (−1 none). */
const INTRO_FOG: [number, number, number, number, number][] = [
  [172, 20, -120, -15, -1],
  [42, 12, -10, -12, -1],
  [26, 20, -10, -16, -1],
  [39, 25, -4, -4, -1],
  [365, 45, -40, -20, -1],
  [47, 28, 10, 10, 20],
  [38, 30, 4, 4, 20],
];


/** The lesson places from the trigger's. */
const rel = (t: Intro, d: [number, number]): [number, number] => [t.pos[0] + d[0], t.pos[1] + d[1]];

/** Trigger_Tutorial obj_init and single_Tutorial.tcl: the lessons' state at the trigger's place. */
export function introStart(s: State, pos: P3): Intro {
  const t: Intro = {
    stage: "lessons",
    pos,
    t0: s.tick,
    check: ["start"],
    next: s.tick + T(INTRO.timer1),
    q: [],
    until: 0,
    elf: { at: null, screen: null, hidden: true },
    ticker: [],
    view: { v: [pos[0], pos[1] - 1.1, 1.5, -0.2, 0], n: 0 },
    release: true,
    voice: "1010a1105m",
    look: { sel: [], open: null, cam: null, place: null },
    g: [0, 0, 0, 0],
    gate: 0,
    coal: 0,
    door: 0,
    door2: 0,
    dummy: 0,
    stones: [],
    tries: 0,
    waits: 0,
    noSlot: [],
    noDig: [],
    ate: {},
    scenes: [],
    n: 0,
  };
  s.intro = t;
  // The first gnome is Charly (the template's `Editor_Set_Info {{gender male} {name Charly}}`).
  const charly = s.gnomes.find((g) => g.owner === 0);
  if (charly) Object.assign(charly, { name: "Charly", female: false });
  // No grown cave's rules here: every open tile of the map is the templates' own.
  const wild: Record<number, 1> = {};
  s.tiles.forEach((v, i) => v === TILE.OPEN && (wild[i] = 1));
  s.wild = wild;
  return t;
}

// ---- the screen's reports ---------------------------------------------------------------------------------------------

/** The screen's `look`: kept for the checks. */
export function introLook(s: State, look: IntroLook) {
  if (s.intro) s.intro.look = look;
}

/** The screen heard the elf's line `n` out: the queue goes on. */
export function introHeard(s: State, n: number) {
  const t = s.intro;
  if (!t || t.waitLine !== n) return;
  t.waitLine = undefined;
  // (What else the task waits for, its gesture's 3 s, it still waits.)
  if (t.until < s.tick) t.until = s.tick;
}

// ---- the tick ---------------------------------------------------------------------------------------------------------

/** A tick of the lessons: the queue's next task, or a look at the possibilities; the scene triggers. */
export function introTick(s: State, ev: Event[]) {
  const t = s.intro;
  if (!t || (t.stage !== "lessons" && t.stage !== "tournament")) return;
  for (const e of ev) if (e.e === "ate" && (e.item === "Grillpilz" || e.item === "Grillhamster")) t.ate[e.gnome] = (t.ate[e.gnome] ?? 0) + 1;
  // evt_timer0: Tut_1100 (the elf crashes in, at the signpost: the trigger + {-0.13 -0.04 1.68}).
  if (s.tick === t.t0 + T(INTRO.timer0)) ev.push(play(s, "Tut_1100", t.pos[0] - 0.13, t.pos[1]));
  sceneTriggers(s, t, ev);
  if (t.stage === "tournament") tourTick(s, t);
  // The last scene played (or dismissed): on to the tournament (Trigger_Tutorial .truereturn......: self_destroy).
  if (t.ending && !sceneOn(s, "tut_2500")) return void ((t.ending = undefined), tourBegin(s, t, true));
  if (s.tick < t.t0 + T(INTRO.timer1)) return;
  // The queue first; the checks only once it is empty (state task → checking).
  if (t.waitLine !== undefined && s.tick >= t.until + T(INTRO.fallback)) t.waitLine = undefined;
  if (t.waitLine !== undefined || s.tick < t.until) return;
  // A correction on its way (state correction): it looks at the camera every half second until it is back, each look
  // a tile (and a zoom step, a radian) more lenient, at most 200 looks; then the lock goes if it is to.
  if (t.fixing !== undefined) {
    t.fixing++;
    const cam = t.look.cam;
    const v = t.view.v;
    if (t.fixing < 200 && cam && v.some((x, i) => Math.abs(x - cam[i]) > 0.2 - 0.05 * Math.floor(i / 2) + t.fixing! + 0.01)) return void (t.until = s.tick + T(0.5));
    t.fixing = undefined;
    if (t.release) t.view.lock = false;
  }
  while (t.q.length) {
    const task = t.q.shift()!;
    runTask(s, t, task, ev);
    if (t.waitLine !== undefined || t.until > s.tick || t.fixing !== undefined) return;
  }
  if (s.tick < t.next) return;
  t.next = s.tick + T(INTRO.every);
  const table = t.stage === "tournament" ? TOURNAMENT : LESSONS;
  for (const name of t.check) {
    const b = table[name];
    if (!b || !(typeof b.when === "function" ? b.when(s, t) : CHECKS[b.when](s, t))) continue;
    b.then(s, t, ev);
    // After a branch its queue runs and the wait counter starts again (state task, its list empty). markedhigh, the
    // dig lesson's last possibility, always holds: it counts the looks itself and looks again at once, the trigger
    // staying in its checking state.
    if (name === "high") t.next = s.tick + 1;
    else t.waits = 0;
    return;
  }
  t.waits++;
}

/** A story event for a scene of the lessons at a place (its tile: the one its feet stand in); its first actor (who set
 * it off) and its actors set before it, where the trigger has them. */
export function play(s: State, seq: string, x: number, y: number, gnome?: number, cast?: number[]): Event {
  s.story.played.push(seq);
  const tile = at(s, Math.max(0, Math.min(s.w - 1, Math.floor(x))), Math.max(0, Math.min(s.h - 1, Math.floor(y - 0.5))));
  return { e: "story", seq, quest: null, seat: 0, at: tile, dx: x - Math.floor(x), ...(gnome !== undefined ? { gnome } : {}), ...(cast ? { cast } : {}) };
}

/** create_trigger: a scene where a gnome of the player's (or the trigger's owner's) comes within its range of the place
 * (checked every second). Where the trigger names an owner (the tournament's), its actors are every gnome of that owner
 * within the range, nearest first (trigger get_actuators; sequencer.tcl adds them all): the first set it off. */
function sceneTriggers(s: State, t: Intro, ev: Event[]) {
  if (!t.scenes.length || s.tick % TICKS_PER_S) return;
  for (const sc of [...t.scenes]) {
    const owner = sc.owner ?? 0;
    const by = s.gnomes.filter((g) => g.owner === owner && dist(s, g, sc.x, sc.y) <= sc.r).sort((a, b) => dist(s, a, sc.x, sc.y) - dist(s, b, sc.x, sc.y));
    if (!by.length && !sc.any) continue;
    t.scenes = t.scenes.filter((x) => x !== sc);
    // (The lessons' scenes find their own actors: who set one off is named only where the trigger names an owner.)
    const cast = sc.cast ?? (sc.owner !== undefined ? by.map((g) => g.id) : undefined);
    ev.push(play(s, sc.seq, sc.x, sc.y, cast?.[0], cast));
    sceneStaged(s, t, sc.seq, sc.x, sc.y, cast);
  }
}

/** What the scenes leave in the game (their `+` lines, which run skipped or not): the lessons' here, the tournament's
 * in tournament.ts. */
function sceneStaged(s: State, t: Intro, seq: string, x: number, y: number, cast?: number[]) {
  if (seq.startsWith("tourn_")) return tourStaged(s, t, seq, x, y, cast);
  if (seq === "Tut_2010") {
    // Louise beams in beside Charly with the fireplace in its box, carries it to him and puts it down at his feet:
    // KistePos, Position + {0.8 0 0} + {0.7 0 -1.5} − {0.55 0 0} (Position: Charly's place).
    const louise = gnome(s, t.g[1]);
    const box = louise?.inv.find((h) => h.holds === "Feuerstelle");
    const charly = gnome(s, t.g[0]);
    if (louise && charly) {
      const [cx] = xyOf(s, charly.at);
      const lx = cx + charly.dx + 1.5;
      placeGnome(s, louise, lx, y);
      if (box) {
        louise.inv = louise.inv.filter((h) => h !== box);
        const bx = cx + charly.dx + 0.95;
        const tile = floorTile(s, bx, y);
        if (tile >= 0) s.items.push({ id: box.id, kind: "Kiste", holds: "Feuerstelle", owner: 0, at: tile, dx: bx - Math.floor(bx), claim: 0 });
      }
    }
  } else if (seq === "Tut_2021" || seq === "Tut_2022") {
    // The elf's boundary stone, packed, at the trigger + {2 0 1} (sq_object summon Grenzstein, packtobox, beam to Stein).
    const tile = floorTile(s, x + 2, y);
    if (tile >= 0) s.items.push({ id: s.nextId++, kind: "Kiste", holds: "Grenzstein", owner: 0, at: tile, dx: (x + 2) % 1, claim: 0 });
  } else if (seq === "tut_2500") {
    // The end of the lessons: the elf leads the colony off to the tournament, and once the scene is over the lessons are
    // too: on to Trigger_Tournament (introTick).
    t.ending = true;
  }
}

// ---- the tasks --------------------------------------------------------------------------------------------------------

function runTask(s: State, t: Intro, task: IntroTask, ev: Event[]) {
  switch (task.k) {
    case "elf": {
      // (elf_action's words in the order the lessons give them: stop, put or fly, the picture's point, its edge.)
      const e = t.elf;
      const go = (how: NonNullable<IntroElf["go"]>["how"]) => (e.go = { n: ++t.n, how });
      let wait = 0;
      e.hidden = false;
      e.asleep = false;
      if (task.screen === "none") (e.screen = null), go("stop");
      if (task.set) (e.at = task.set), (e.screen = null), go("set");
      if (task.move) {
        const from = e.at ?? task.move;
        wait = Math.max(wait, Math.hypot(task.move[0] - from[0], task.move[1] - from[1]));
        e.at = task.move;
        e.screen = null;
        go("move");
      }
      if (task.screen && task.screen !== "none") (e.screen = task.screen), (wait = Math.max(wait, INTRO.screen)), go("screen");
      if (task.near) go(task.near);
      if (task.anim) (e.anim = task.anim), (e.animN = ++t.n), (wait = Math.max(wait, INTRO.anim));
      if (task.say) {
        e.line = { n: ++t.n, id: task.say };
        t.waitLine = e.line.n;
      }
      if (task.wait !== undefined) wait = task.exact ? task.wait : Math.max(wait, task.wait);
      t.until = s.tick + T(wait);
      return;
    }
    case "hide":
      t.elf.hidden = true;
      t.elf.line = undefined;
      return;
    case "sleep":
      t.elf.asleep = true;
      return;
    case "ticker":
      if (!t.ticker.includes(task.id)) t.ticker.push(task.id);
      return;
    case "clear":
      t.ticker = [];
      return;
    case "correct": {
      // Only a camera that strayed is brought back (get_view against standardview); with no screen to report one
      // there is none to correct.
      const cam = t.look.cam;
      const v = t.view.v;
      const off = (i: number, tol: number) => tol > 0 && !!cam && Math.abs(v[i] - cam[i]) > tol;
      if (!(off(0, task.pos) || off(1, task.pos) || off(2, task.zoom) || off(3, task.pers) || off(4, task.pers))) return;
      if (task.lock) t.view.lock = true;
      t.view = { ...t.view, n: t.view.n + 1, go: v, z: undefined, zoom: undefined };
      t.fixing = 0;
      return;
    }
    case "view":
      if (task.v || task.zoom) t.view = { ...t.view, n: t.view.n + 1, go: task.v, z: task.z, zoom: task.zoom };
      if (task.lock !== undefined) t.view.lock = task.lock;
      return;
    case "std":
      t.view.v = task.v;
      return;
    case "release":
      t.release = task.on;
      return;
    case "voice":
      t.voice = task.file;
      return;
    case "wait":
      t.until = s.tick + T(task.s);
      return;
    case "do":
      ((FX as Record<string, Fx>)[task.fx] ?? TOUR_FX[task.fx])?.(s, t, task.a ?? [], ev);
      return;
  }
}

// ---- the game's things the lessons ask about ----------------------------------------------------------------------------

export const gnome = (s: State, id: number) => (id ? s.gnomes.find((g) => g.id === id) : undefined);
/** A thing's place as the original's get_pos has it, in our tiles (its cells' middles, so its world + ½): the column
 * and where in it, the feet at its row's bottom. */
export const placeAt = (s: State, i: number, dx: number): [number, number] => [(i % s.w) + dx, Math.floor(i / s.w) + 1];
export const dist = (s: State, g: { at: number; dx: number }, x: number, y: number) => {
  const [gx, gy] = placeAt(s, g.at, g.dx);
  return Math.hypot(gx - x, gy - y);
};
/** The floor tile under a place (the open tile with ground under it nearest its row), or −1. */
export function floorTile(s: State, x: number, y: number): number {
  const cx = Math.floor(x);
  const r0 = Math.floor(y - 0.5);
  for (const r of [r0, r0 + 1, r0 - 1, r0 + 2, r0 - 2]) {
    if (cx < 0 || r < 0 || cx >= s.w || r + 1 >= s.h) continue;
    const i = at(s, cx, r);
    if (s.tiles[i] === TILE.OPEN && s.tiles[i + s.w] !== TILE.OPEN) return i;
  }
  return -1;
}
export function placeGnome(s: State, g: Gnome, x: number, y: number) {
  const tile = floorTile(s, x, y);
  if (tile < 0) return;
  Object.assign(g, { at: tile, dx: Math.min(0.95, Math.max(0.05, x - Math.floor(x))), path: [], step: 0, job: null, busy: 0 });
}
/** The colony's fireplace: as a building, or in its box (lying or in someone's pockets). */
function fireBuilding(s: State) {
  return s.buildings.find((b) => b.owner === 0 && b.kind === "Feuerstelle");
}
function fireBox(s: State): Item | undefined {
  return s.items.find((i) => i.holds === "Feuerstelle" && (i.owner ?? 0) === 0 && i.store === undefined);
}
function fireHeld(s: State): Gnome | undefined {
  return s.gnomes.find((g) => g.owner === 0 && (g.inv.some((h) => h.holds === "Feuerstelle") || g.box?.holds === "Feuerstelle"));
}
/** A building's place: the middle of its floor. */
export const buildingAt = (b: { x: number; y: number; w: number }): [number, number] => [b.x + b.w / 2, b.y + 1];
/** Where the fireplace is, whatever its state. */
function firePlace(s: State): [number, number] | null {
  const b = fireBuilding(s);
  if (b) return buildingAt(b);
  const box = fireBox(s);
  if (box) return placeAt(s, box.at, box.dx);
  const g = fireHeld(s);
  if (g) return placeAt(s, g.at, g.dx);
  return null;
}
/** Its window open: the building's, or its box's. */
function fireSelected(s: State, t: Intro): boolean {
  const o = t.look.open;
  if (!o) return false;
  if (o.k === "building") return fireBuilding(s)?.id === o.id;
  if (o.k === "item") return fireBox(s)?.id === o.id;
  return false;
}
const lessonGnomes = (s: State, t: Intro) => t.g.map((id) => gnome(s, id)).filter((g): g is Gnome => !!g);
/** A slot's count at the fireplace (get_prod_slot_cnt). */
const slot = (s: State, item: string) => fireBuilding(s)?.slots[item] ?? 0;
/** A building's slots by prodslot_override's numbers: its things in its list's order (techtreetunes.tcl tttitems_<kind>:
 * the fireplace's 0 grilled mushroom, 1 grilled hamster, 2 tent, 3 chopping block, 4 stonemason, 5 fireplace; the
 * brewery's 0 beer). The override holds a number back at every building at once. */
export const slotOf = (kind: string, item: string) => (BUILDINGS as Record<string, { items: readonly string[] } | undefined>)[kind]?.items.indexOf(item) ?? -1;

/**
 * dig_next from a watch point (CTclGlobalMethods::DigNext → the engine, docs/engine-re.md "Which marked tile a
 * digger takes next"): the player's marked cell nearest to a point 0.75 over it, among the cells 16 to either side,
 * 17 above and 15 below; as the cell's middle, or null (the original's "-1 -1 1"). Our marks are rock still to dig
 * (a dug tile leaves the list), as the original's cells of earth or sand.
 */
function digNext(s: State, w: [number, number]): [number, number] | null {
  // The original's point: our tiles' middles are its cells, so its world is ours − ½.
  const wx = w[0] - 0.5;
  const wy = w[1] - 0.5;
  const [x0, x1, y0, y1] = [Math.trunc(wx) - 16, Math.trunc(wx) + 16, Math.trunc(wy) - 17, Math.trunc(wy) + 15];
  let best: [number, number] | null = null;
  let d = Infinity;
  for (const i of s.players[0]?.marks ?? []) {
    const [mx, my] = xyOf(s, i);
    if (mx < x0 || mx >= x1 || my < y0 || my >= y1) continue;
    const e = (mx - wx) ** 2 + (my - (wy - 0.75)) ** 2;
    if (e < d) (d = e), (best = [mx + 0.5, my + 0.5]);
  }
  return best;
}
/**
 * The marks reach a goal from a watch point (dig_next within 0.9 of the goal: markmoreright, markmoreleft,
 * markedcorrect). Where the original's cell at the goal is rock and ours already open (its face slopes: our tile is
 * open with half its sub-cells, docs/engine-re.md; the dig lesson's mound ends a tile and a half short of its goal),
 * the marks reach it too when nothing could be marked between their end and the goal.
 */
function reaches(s: State, w: [number, number], goal: [number, number]): boolean {
  const m = digNext(s, w);
  if (!m) return false;
  if (Math.hypot(m[0] - goal[0], m[1] - goal[1]) <= INTRO.reach) return true;
  const own = at(s, Math.floor(m[0]), Math.floor(m[1]));
  return !along(s, m, goal).some((i) => i !== own && markable(s, i, 0));
}
/** The tiles a straight line crosses, its end's included. */
function along(s: State, a: [number, number], b: [number, number]): number[] {
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 4) + 1;
  const out = new Set<number>();
  for (let k = 0; k <= n; k++) {
    const x = Math.floor(a[0] + ((b[0] - a[0]) * k) / n);
    const y = Math.floor(a[1] + ((b[1] - a[1]) * k) / n);
    if (x >= 0 && y >= 0 && x < s.w && y < s.h) out.add(at(s, x, y));
  }
  return [...out];
}
/** get_hmap under 12 at the far goal (tunneldigged): ours, the tunnel open from end to end (the far end's own tile
 * may have been open before, where the original's cell there was still rock: see `reaches`). */
const through = (s: State, a: [number, number], b: [number, number]) => along(s, a, b).every((i) => s.tiles[i] === TILE.OPEN);
export const openAt = (s: State, x: number, y: number) => {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  return cx >= 0 && cy >= 0 && cx < s.w && cy < s.h && s.tiles[at(s, cx, cy)] === TILE.OPEN;
};
/** get_hmap under 10: dug out to a cave's depth (state.ts `depth`: 7 or 3 on the way, 0 once deep). */
const deepAt = (s: State, x: number, y: number) => {
  const i = at(s, Math.floor(x), Math.floor(y));
  return openAt(s, x, y) && (s.depth?.[i] ?? (s.deep.includes(i) ? 0 : 11)) < 10;
};
/** Within a range of a place, by its tile's place. */
export const within = (s: State, i: number, dx: number, p: [number, number], r: number) => {
  const [x, y] = placeAt(s, i, dx);
  return Math.hypot(x - p[0], y - p[1]) <= r;
};
/** A grilled mushroom lying within 100 of the fireplace (obj_query -class Grillpilz -range 100). */
const grilledNear = (s: State) => {
  const f = firePlace(s);
  return f ? s.items.filter((i) => i.kind === "Grillpilz" && i.store === undefined && within(s, i.at, i.dx, f, 100)).length : 0;
};
/** A boundary stone of the player's: set up (built) or in its box, near a place. */
const stoneBuilt = (s: State) => s.buildings.filter((b) => b.owner === 0 && b.kind === "Grenzstein" && b.built);
const stoneBoxed = (s: State) => s.items.some((i) => i.holds === "Grenzstein") || s.gnomes.some((g) => g.owner === 0 && g.inv.some((h) => h.holds === "Grenzstein"));
// ---- the checks (check_callback) ---------------------------------------------------------------------------------------

export type Check = (s: State, t: Intro) => boolean;
export const CHECKS: Record<string, Check> = {
  always: () => true,
  died: (s, t) => t.g.some((id) => id && !s.gnomes.some((g) => g.id === id && g.hp > 0)),
  // gnomereached: the elf within 11 of Charly.
  reached: (s, t) => {
    const c = gnome(s, t.g[0]);
    return !!c && !!t.elf.at && dist(s, c, t.elf.at[0], t.elf.at[1]) < 11;
  },
  // perspective, zoom, viewtarget: the camera turned 3 times, zoomed twice, moved 4 times (a change at each look).
  tilted: (_s, t) => counted(t, 2, (a, b) => Math.abs(a[3] - b[3]) > 0.01 || Math.abs(a[4] - b[4]) > 0.01),
  zoomed: (_s, t) => counted(t, 1, (a, b) => Math.abs(a[2] - b[2]) > 0.1),
  scrolled: (_s, t) => counted(t, 3, (a, b) => Math.abs(a[0] - b[0]) > 0.1 || Math.abs(a[1] - b[1]) > 0.1),
  sel1: (_s, t) => t.look.sel.includes(t.g[0]),
  unsel1: (_s, t) => !t.look.sel.includes(t.g[0]),
  // wronglydeselected: Charly let go, and not for long yet.
  lost: (_s, t) => t.waits <= 5 && !t.look.sel.includes(t.g[0]),
  // gnomehaswalked: Charly moved more than half a tile six times.
  walked: (s, t) => {
    if (t.tries > 5) return true;
    const c = gnome(s, t.g[0]);
    if (!c) return false;
    const p = placeAt(s, c.at, c.dx);
    const was = Array.isArray(t.comp) ? (t.comp as number[]) : p;
    if (Math.hypot(p[0] - was[0], p[1] - was[1]) > 0.5) (t.comp = p), t.tries++;
    return false;
  },
  // gnomewalkedright: within 3 of the gate (his best so far kept, the wait counter set back as he comes nearer).
  atGoal: (s, t) => {
    const c = gnome(s, t.g[0]);
    if (!c || !t.goal) return false;
    const d = dist(s, c, t.goal[0], t.goal[1]);
    if (d < 3) return true;
    // (comp keeps the best distance so far.)
    const best = Array.isArray(t.comp) ? (t.comp as number[])[0] : Infinity;
    if (d < best) (t.comp = [d]), (t.waits = 0);
    return false;
  },
  // gnomewalkedwrong: 5 further from the gate than at the start.
  wrongWay: (s, t) => {
    const c = gnome(s, t.g[0]);
    return !!c && !!t.goal && Array.isArray(t.comp) && dist(s, c, t.goal[0], t.goal[1]) > (t.comp as number[])[0] + 5;
  },
  coalIn: (s, t) => !!gnome(s, t.g[0])?.inv.some((h) => h.kind === "Kohle"),
  coalOut: (s, t) => s.items.some((i) => i.id === t.coal && i.store === undefined),
  nearElf: (s, t) => {
    const c = gnome(s, t.g[0]);
    return !!c && !!t.elf.at && dist(s, c, t.elf.at[0], t.elf.at[1]) < 5;
  },
  fireIn: (s) => !!fireHeld(s),
  onMouse: (_s, t) => same(t.look.place, [1, 0, 0]),
  green: (_s, t) => same(t.look.place, [1, 1, 0]),
  boxOnly: (_s, t) => same(t.look.place, [1, 1, 1]),
  // fireplacewrong: put down as a box (lying, not in a gnome's pockets, no site of it).
  fireWrong: (s) => !!fireBox(s) && !fireBuilding(s) && !fireHeld(s),
  // fireplaceunbuilt: placed, not set up yet.
  unbuilt: (s) => {
    const b = fireBuilding(s);
    return !!b && !b.built;
  },
  // fireplaceunpacked: set up within 10 of a mushroom.
  fireUp: (s) => {
    const b = fireBuilding(s);
    if (!b?.built) return false;
    return s.mushrooms.some((m) => within(s, m.at, m.dx, buildingAt(b), 10));
  },
  // harvested1: a mushroom's stem lying within 100 of the fireplace.
  felled: (s) => {
    const f = firePlace(s);
    return !!f && s.items.some((i) => i.kind === "Pilzstamm" && i.store === undefined && within(s, i.at, i.dx, f, 100));
  },
  fireSel: (s, t) => fireSelected(s, t),
  fireUnsel: (s, t) => !fireSelected(s, t),
  // gnomegotwork: one of the lessons' gnomes at one of these tasks.
  gotWork: (s, t) => {
    const want = typeof t.comp === "string" ? t.comp.split(" ") : [];
    return lessonGnomes(s, t).some((g) => !!g.job && want.includes(TASK_OF[g.job.j] ?? ""));
  },
  packed: (s) => !fireBuilding(s) && (!!fireBox(s) || !!fireHeld(s)),
  anySel: (s, t) => {
    const k = t.g.findIndex((id) => id && t.look.sel.includes(id));
    if (k < 0) return false;
    t.comp = [k];
    return true;
  },
  otherSel: (_s, t) => {
    const was = Array.isArray(t.comp) ? (t.comp as number[])[0] : -1;
    const k = t.g.findIndex((id, i) => id && i !== was && t.look.sel.includes(id));
    if (k < 0) return false;
    t.comp = [k];
    return true;
  },
  // clockchanged: the gnome's work starts at `begin` for 6 hours.
  clock: (s, t) => {
    const g = gnome(s, t.who ?? 0);
    return !!g && t.begin !== undefined && Math.abs(g.shift.start - t.begin) < 0.1 && Math.abs(g.shift.len - 6) < 0.1;
  },
  unboxed: (s) => !!fireBuilding(s)?.built,
  clicked: (s) => ["Grillpilz", "Grillhamster", "Feuerstelle", "Hauklotz", "Steinmetz"].some((k) => slot(s, k) !== 0),
  // prodcntcorrect: the slot's count as the lesson asks (a tent: exactly one; grilled mushrooms: three or more).
  prodOk: (s, t) => {
    const [k, op, n] = Array.isArray(t.comp) ? (t.comp as number[]) : [2, 0, 1];
    const c = slot(s, ["Grillpilz", "Zelt", "Hauklotz", "Steinmetz", "Feuerstelle"][k]);
    return op === 0 ? c === n : c >= n;
  },
  // prodzeltcnttoohigh: more than one tent ordered, none made yet.
  tooMany: (s) => {
    if (slot(s, "Zelt") <= 1) return false;
    const f = firePlace(s);
    return !f || !tentNear(s, f, 20);
  },
  allSpare: (s, t) => lessonGnomes(s, t).every((g) => !working(s, g)),
  tentMade: (s) => {
    const f = firePlace(s);
    return !!f && tentNear(s, f, 15);
  },
  tentUp: (s) => {
    const f = firePlace(s);
    return !!f && s.buildings.some((b) => b.owner === 0 && b.kind === "Zelt" && b.built && Math.hypot(buildingAt(b)[0] - f[0], buildingAt(b)[1] - f[1]) <= 40);
  },
  // gnomehaseaten: the gnome ate two grilled things since.
  ate2: (_s, t) => {
    const [id, was] = Array.isArray(t.comp) ? (t.comp as number[]) : [0, 0];
    return (t.ate[id] ?? 0) - was > 1;
  },
  late: (_s, t) => t.waits > 50,
  // gnomeneartodeath: one of them under 0.8 hit points (who: kept for the warning).
  starving: (s, t) => {
    const g = lessonGnomes(s, t).find((x) => x.hp < 0.8);
    if (!g) return false;
    t.other = g.id;
    return true;
  },
  noneSel: (_s, t) => !t.look.sel.length && !t.look.open,
  notMarked: (s, t) => !!t.dig && !digNext(s, t.dig.w1),
  // markmoreright: after 10 looks the near end short of its goal; once it is right, the far end's turn comes next
  // (wait_increase 19).
  moreRight: (s, t) => {
    if (t.waits < 10 || !t.dig) return false;
    if (!reaches(s, t.dig.w1, t.dig.d1)) return true;
    t.waits = 19;
    return false;
  },
  moreLeft: (s, t) => t.waits >= 20 && !!t.dig && !reaches(s, t.dig.w2, t.dig.d2),
  marked: (s, t) => !!t.dig && reaches(s, t.dig.w1, t.dig.d1) && reaches(s, t.dig.w2, t.dig.d2),
  // tunneldigged: the far goal dug (get_hmap under 12) and nothing marked left about the far watch point.
  tunnel: (s, t) => !!t.dig && through(s, t.dig.d1, t.dig.d2) && !digNext(s, t.dig.w2),
  // cavemarked: the mark nearest over the tunnel's middle higher than 10 over the trigger's feet, and under row 10.
  // (The first cave tool's five rows over a tunnel there never reach so high, in the original as in ours: the lesson
  // goes on when the stones are free.)
  caveMarked: (s, t) => {
    const m = t.dig && digNext(s, t.dig.w1);
    return !!m && m[1] < (t.comp as number[])[0] && m[1] > 10.5;
  },
  // cavedeleted: the nearest mark there low again (none: dig_next's −1 is high, so not deleted).
  caveGone: (s, t) => {
    const m = t.dig && digNext(s, t.dig.w1);
    return !!m && m[1] >= (t.comp as number[])[0];
  },
  stonesFree: (s, t) => deepAt(s, ...rel(t, INTRO.caveDig)),
  stoneSet: (s, t) => {
    const d = doorPlace(s, t.door2);
    // (obj_query $door2 -boundingbox {1 -1 -16 9 1 1}: 1 to 9 right of the door, 1 up or down.)
    return !!d && stoneBuilt(s).some((b) => buildingAt(b)[0] >= d[0] + 1 && buildingAt(b)[0] <= d[0] + 9 && Math.abs(buildingAt(b)[1] - d[1]) <= 1);
  },
  stoneWrong: (s) => stoneBuilt(s).length > 0,
  stonePacked: (s) => stoneBoxed(s),
  nearPuppet: (s, t) => {
    const d = dummyPlace(s, t);
    return !!d && s.gnomes.some((g) => g.owner === 0 && dist(s, g, d[0], d[1]) <= 10);
  },
  // gnomehurt: one of them near the dummies struck below what it had.
  hurt: (s, t) => {
    const d = dummyPlace(s, t);
    const was = Array.isArray(t.comp) ? (t.comp as number[]) : [];
    return !!d && t.g.some((id, k) => {
      const g = gnome(s, id);
      return !!g && dist(s, g, d[0], d[1]) < 10 && g.hp < (was[k] ?? 1) - 0.02;
    });
  },
  exp: (s, t) => lessonGnomes(s, t).some((g) => (g.xp.Kampf ?? 0) > (typeof t.other === "number" ? t.other : 0.005)),
};

/** The jobs as the original's worktask names (current_worktask). */
export const TASK_OF: Record<string, string> = { pack: "pack", build: "unpack", fell: "harvest", fetch: "pickupitem", make: "work", deliver: "bringprod", haul: "bringprod" };

/** A change counted: the camera's report against the last counted one; `over` changes make it true. */
function counted(t: Intro, over: number, changed: (a: View, b: View) => boolean): boolean {
  if (t.tries > over) return (t.tries = 0), true;
  const cam = t.look.cam;
  if (!cam) return false;
  const was = Array.isArray(t.comp) && t.comp.length === 5 ? (t.comp as View) : null;
  if (!was) return (t.comp = [...cam]), false;
  if (changed(cam, was)) (t.comp = [...cam]), t.tries++;
  return false;
}
const same = (a: number[] | null, b: number[]) => !!a && a.length === b.length && a.every((v, i) => v === b[i]);
function tentNear(s: State, f: [number, number], r: number) {
  return s.items.some((i) => i.holds === "Zelt" && within(s, i.at, i.dx, f, r)) || s.buildings.some((b) => b.owner === 0 && b.kind === "Zelt" && Math.hypot(buildingAt(b)[0] - f[0], buildingAt(b)[1] - f[1]) <= r);
}
function doorPlace(s: State, id: number): [number, number] | null {
  const d = s.doors?.find((x) => x.id === id);
  return d ? placeAt(s, d.at, d.dx) : null;
}
function dummyPlace(s: State, t: Intro): [number, number] | null {
  const c = s.creatures.find((x) => x.id === t.dummy);
  return c ? placeAt(s, c.at, c.dx) : null;
}

// ---- the changes to the game -------------------------------------------------------------------------------------------

/** A change to the game a task `do` makes: the machine's state, the task's numbers, the tick's events. */
export type Fx = (s: State, t: Intro, a: number[], ev: Event[]) => void;
/** The lessons' changes to the game, by name (a task `do`). */
const FX = {
  /** The paddock gate opens for good (Zauntor_a oeffnen -1). */
  openGate: (s: State, t: Intro) => {
    const d = s.doors?.find((x) => x.id === t.gate);
    if (d) openDoor(s, d);
  },
  /** The first barracks door opens (`oeffnen $reference -1`, the trigger its opener): the way to the dig lesson. */
  openDoor: (s: State, t: Intro) => {
    const d = s.doors?.find((x) => x.id === t.door);
    if (d) openDoor(s, d, -1, t.pos[0]);
  },
  /** The second (`oeffnen [obj_query $door2 -class Grenzstein -range 30 -limit 1] -1`: the boundary stone its opener). */
  openDoor2: (s: State, t: Intro) => {
    const d = s.doors?.find((x) => x.id === t.door2);
    if (!d) return;
    const [x, y] = xyOf(s, d.at);
    const stone = s.buildings.filter((b) => b.kind === "Grenzstein" && Math.hypot(b.x - x, b.y - y) <= 30).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
    openDoor(s, d, -1, stone ? stone.x + stone.w / 2 : undefined);
  },
  /** digenable n on (a) or off (a[1] = 0). */
  dig: (_s: State, t: Intro, a: number[]) => {
    const [n, on] = a;
    t.noDig = on ? t.noDig.filter((x) => x !== n) : [...new Set([...t.noDig, n])];
  },
  /** prodslot_override disable n...; with none: reset (all open). */
  slots: (_s: State, t: Intro, a: number[]) => {
    t.noSlot = a.length ? [...new Set([...t.noSlot, ...a])] : [];
  },
  /** prodslot_override normal n. */
  slotOn: (_s: State, t: Intro, a: number[]) => {
    t.noSlot = t.noSlot.filter((x) => !a.includes(x));
  },
  /** set_prod_slot_cnt $fireplace <these> 0. */
  zero: (s: State, _t: Intro, a: number[]) => {
    const b = fireBuilding(s);
    if (!b) return;
    for (const n of a) {
      const k = BUILDINGS.Feuerstelle.items[n];
      if (!k) continue;
      if (!b.slots[k]) continue;
      delete b.slots[k];
      if (b.order?.item === k) (b.order = null), (b.work = 0);
    }
    if (!b.order) {
      const first = Object.entries(b.slots)[0];
      if (first) b.order = { item: first[0] as never, left: first[1] };
    }
  },
  /** Louise with the fireplace's box in her pockets (gnome1deselected...: new Zwerg, `{gender female} {name Louise}`,
   * working 6 to 12, disable_reprod; Feuerstelle packtobox, inv_add). */
  louise: (s: State, t: Intro) => {
    const c = gnome(s, t.g[0]);
    if (!c) return;
    const [cx, cy] = xyOf(s, c.at);
    const g = addGnome(s, 0, c.at, c.dx, true);
    Object.assign(g, { name: "Louise", female: true, shift: { start: 6, len: 6 }, barren: true });
    placeGnome(s, g, cx + c.dx + 4, cy + 1);
    g.inv.push({ id: s.nextId++, kind: "Kiste", holds: "Feuerstelle", owner: 0 });
    t.g[1] = g.id;
  },
  /** Erik and Fiona (zeltunboxed.: at the trigger ± 1, well or a little worse off than the two before them, neither
   * to have children: disable_reprod). */
  newcomers: (s: State, t: Intro) => {
    const two = lessonGnomes(s, t);
    const off = two.reduce((n, g) => n + g.nutrition, 0) > 1 ? 0.1 : -0.1;
    for (const [k, name, female, dx] of [[2, "Erik", false, 1], [3, "Fiona", true, -1]] as const) {
      const tile = floorTile(s, t.pos[0] + dx, t.pos[1]);
      if (tile < 0) continue;
      const g = addGnome(s, 0, tile, 0.5, female);
      Object.assign(g, { name, female, nutrition: 0.8 - off, alertness: 0.8 - off, mood: 0.8 - off, barren: true });
      t.g[k] = g.id;
    }
    // Their work six hours after the two before them, the man's after the man's (truereturn....).
    const [charly, louise, erik, fiona] = t.g.map((id) => gnome(s, id));
    const sameSex = !!erik && !!charly && erik.female === charly.female;
    const later = (g: Gnome | undefined) => (g ? (Math.floor(g.shift.start) + 6) % 12 : 0);
    if (erik) erik.shift = { start: later(sameSex ? charly : louise), len: 6 };
    if (fiona) fiona.shift = { start: later(sameSex ? louise : charly), len: 6 };
  },
  /** The stones within 200 held where they lie until the tunnel is dug (set_lock: no gnome takes them), or let go. */
  lockStones: (s: State, t: Intro) => {
    const stones = s.items.filter((i) => i.kind === "Stein" && i.store === undefined && !i.claim && within(s, i.at, i.dx, [t.pos[0], t.pos[1]], 200));
    for (const i of stones) i.claim = HELD;
    t.locked = stones.map((i) => i.id);
  },
  freeStones: (s: State, t: Intro) => {
    for (const i of s.items) if (i.claim === HELD && t.locked?.includes(i.id)) i.claim = 0;
    t.locked = undefined;
  },
  /** delete_wrong_mark: the marks above the tunnel's line taken away (14 across, 7 up from under its middle). */
  unmark: (s: State, t: Intro) => {
    const [x, y] = rel(t, INTRO.tunnelWatch);
    const x1 = Math.floor(x) + 7;
    const y1 = Math.floor(y) - 2;
    const pl = s.players[0];
    if (!pl) return;
    const gone = new Set<number>();
    for (const i of pl.marks) {
      const [mx, my] = xyOf(s, i);
      if (mx >= x1 - 14 && mx < x1 && my >= y1 - 7 && my < y1) gone.add(i);
    }
    if (!gone.size) return;
    pl.marks = pl.marks.filter((i) => !gone.has(i));
    if (pl.caves) pl.caves = pl.caves.filter((i) => !gone.has(i));
  },
  /** The best stone worker knows enough for the cave tools (exp_Stein at least 0.031). */
  stoneXp: (s: State, t: Intro) => {
    const best = lessonGnomes(s, t).sort((a, b) => (b.xp.Stein ?? 0) - (a.xp.Stein ?? 0))[0];
    if (best && (best.xp.Stein ?? 0) < 0.025) best.xp.Stein = 0.031;
  },
  /** A scene where a gnome comes near a place: [scene index, x, y, range] (create_trigger). */
  scene: (_s: State, t: Intro, a: number[]) => {
    const [k, x, y, r, any] = a;
    t.scenes.push({ seq: SCENES[k], x, y, r, ...(any ? { any: true } : {}) });
  },
  /** The lesson's end: on to what comes after. */
  done: (_s: State, t: Intro) => {
    t.stage = "over";
  },
  /** gnomedied: the game is lost (game_over: the original's grave). */
  lost: (s: State, _t: Intro, _a: number[], ev: Event[]) => {
    s.winners = [];
    ev.push({ e: "won", winners: [] });
  },
} satisfies Record<string, Fx>;

/** The lessons' scenes (the `scene` task's first number). */
const SCENES = ["Tut_2010", "Tut_2015", "Tut_2020", "Tut_2021", "Tut_2022", "tut_2500"];

// ---- the lessons (Trigger_Tutorial's branches) ---------------------------------------------------------------------------

/** A possibility: its check (a name of CHECKS, or its own) and its branch. */
export type Branch = { when: keyof typeof CHECKS | Check; then: (s: State, t: Intro, ev: Event[]) => void };
export const elf = (o: Omit<Extract<IntroTask, { k: "elf" }>, "k">): IntroTask => ({ k: "elf", ...o });
export const say = (id: string, anim?: string, more: { wait?: number; exact?: boolean; screen?: [number, number, number] | "none" } = {}): IntroTask => elf({ say: id, ...(anim ? { anim } : {}), ...more });
export const screen = (x: number, y: number, z = 16): IntroTask => elf({ screen: [x, y, z] });
export const ticker = (id: string): IntroTask => ({ k: "ticker", id });
export const clear: IntroTask = { k: "clear" };
const fx = (f: keyof typeof FX, ...a: number[]): IntroTask => ({ k: "do", fx: f, a });
const correct = (pos: number, zoom: number, pers: number, lock = true): IntroTask => ({ k: "correct", pos, zoom, pers, lock });
export const push = (t: Intro, ...tasks: IntroTask[]) => void t.q.push(...tasks);
/** The camera's place at a point (set_view x y zoom tilt turn). */
const view = (x: number, y: number, zoom: number, tilt: number, turn: number, lock?: boolean): IntroTask => ({ k: "view", v: [x, y, zoom, tilt, turn], ...(lock !== undefined ? { lock } : {}) });
/** A place of the lessons' gnomes, the elf's depth (16) unless given. */
const by = (s: State, id: number, dx: number, dy: number, z = 16): P3 | undefined => {
  const g = gnome(s, id);
  if (!g) return undefined;
  const [x, y] = xyOf(s, g.at);
  return [x + g.dx + dx, y + 1 + dy, z];
};

export const LESSONS: Record<string, Branch> = {
  // truereturn: Charly is found, the elf comes to him; the gates, the doors, the coal, the dummies and the dig places
  // noted; every dig tool and the fireplace's every slot held back.
  start: {
    when: "always",
    then: (s, t, ev) => {
      // The tournament alone (set_tournament): straight on to it.
      if (t.only) return tourBegin(s, t, false);
      void ev;
      t.g[0] = s.gnomes.find((g) => g.owner === 0)?.id ?? 0;
      const c = gnome(s, t.g[0]);
      // The left of the two paddock gates within 30, the barracks doors (the one nearer first), the coal.
      const gates = (s.doors ?? []).filter((d) => d.cls === "Zauntor_a" && within(s, d.at, d.dx, [t.pos[0], t.pos[1]], 30)).sort((a, b) => (a.at % s.w) - (b.at % s.w));
      t.gate = gates[0]?.id ?? 0;
      // The barracks door nearest the trigger within 70, and the one nearest that within 70 (obj_query ... -limit 1).
      const nearestDoor = (p: [number, number], not?: number) =>
        (s.doors ?? [])
          .filter((d) => d.cls === "Tuer_kaserne" && d.id !== not)
          .map((d) => ({ d, e: Math.hypot(placeAt(s, d.at, d.dx)[0] - p[0], placeAt(s, d.at, d.dx)[1] - p[1]) }))
          .filter((x) => x.e <= 70)
          .sort((a, b) => a.e - b.e)[0]?.d;
      const door = nearestDoor([t.pos[0], t.pos[1]]);
      t.door = door?.id ?? 0;
      t.door2 = (door && nearestDoor(placeAt(s, door.at, door.dx), door.id)?.id) ?? 0;
      // (obj_query $door -class Info_Coll_o -range 100 -limit 2: the second of them.)
      const box = door ? sceneryNear(s, "Info_Coll_o", ...placeAt(s, door.at, door.dx), door.z, 100)[1] : undefined;
      if (box) t.collbox = [(box[0] + box[1]) / 2, box[3], (box[4] + box[5]) / 2];
      const from = (i: Item) => Math.hypot(placeAt(s, i.at, i.dx)[0] - t.pos[0], placeAt(s, i.at, i.dx)[1] - t.pos[1]);
      t.coal = s.items.filter((i) => i.kind === "Kohle" && from(i) <= 30).sort((a, b) => from(a) - from(b))[0]?.id ?? 0;
      // The dummies: the one in the middle a neutral clan's (set_owner 1, set_diplomacy 0 1 neutral), the one to its right
      // (within 5) the colony's own (set_owner 0, unselectable), the one to its left nobody's: a foe.
      const mid = s.creatures.find((x) => x.kind === "Trainingspuppe");
      t.dummy = mid?.id ?? 0;
      if (mid) {
        mid.side = "neutral";
        const [mx, my] = xyOf(s, mid.at);
        const own = s.creatures.find((x) => x.kind === "Holzpuppe" && xyOf(s, x.at)[1] === my && (x.at % s.w) + x.dx - (mx + mid.dx) > 0 && (x.at % s.w) + x.dx - (mx + mid.dx) <= 5);
        if (own) own.side = "own";
      }
      t.view.v = [t.pos[0], t.pos[1] - 1.1, 1.5, -0.2, 0];
      push(t, { k: "view", v: t.view.v }, ...(c ? [elf({ set: by(s, c.id, -2, -2), wait: 1 })] : []), fx("dig", 0, 0), fx("dig", 1, 0), fx("dig", 2, 0), fx("dig", 3, 0), fx("dig", 4, 0), fx("slots", 0, 1, 2, 3, 4, 5, 31));
      t.check = ["reached"];
    },
  },
  // gnomereached: she greets Charly and asks to turn the camera.
  reached: {
    when: "reached",
    then: (s, t) => {
      push(t, { k: "voice", file: "1010a1105m" }, elf({ move: by(s, t.g[0], -2, -2), wait: 7 }), say("1010a", "zeigen_rechts"), say("1010z", "reden_b"), say("1200", "auffordern"), ticker("1001a"));
      t.check = ["died", "tilted"];
      t.tries = 0;
      t.comp = undefined;
    },
  },
  died: {
    when: "died",
    then: (_s, t) => {
      push(t, clear, { k: "view", lock: true }, elf({ anim: "verzweifeln", wait: 5, exact: true }), fx("slots"), fx("lost"));
      t.check = [];
    },
  },
  tilted: {
    when: "tilted",
    then: (_s, t) => {
      push(t, correct(1, 0.2, 0.7), say("1010b", "zustimmen"), say("1210", "reden_a"), clear, ticker("1001b"));
      t.check = ["died", "zoomed"];
      t.tries = 0;
      t.comp = undefined;
    },
  },
  zoomed: {
    when: "zoomed",
    then: (_s, t) => {
      push(t, correct(1, 1, 0.5), say("1220", "reden_b"), say("1010c", "auffordern"), clear, ticker("1001c"));
      t.check = ["died", "scrolled"];
      t.tries = 0;
      t.comp = undefined;
    },
  },
  scrolled: {
    when: "scrolled",
    then: (_s, t) => {
      push(t, correct(3, 0.3, 0.3), say("1010d", "zustimmen"), say("1010e", "reden_a"), clear);
      t.check = ["died", "toSelect"];
    },
  },
  // beforeselecting: Charly selected already, or how to.
  toSelect: {
    when: "always",
    then: (_s, t) => {
      const already = t.look.sel.includes(t.g[0]);
      push(t, already ? say("1010k", "zustimmen") : say("1230", "reden_b"), ticker("1001d"));
      t.other = !already;
      t.check = ["died", "selected"];
    },
  },
  selected: {
    when: "sel1",
    then: (_s, t) => {
      if (t.other) push(t, say("1010j", "zustimmen"));
      push(t, say("1010f", "zeigen_rechts"), say("1235", "reden_a"), clear, ticker("1001e"));
      t.check = ["died", "deselected"];
    },
  },
  deselected: {
    when: "unsel1",
    then: (_s, t) => {
      push(t, say("1105j", "koketieren"), clear, ticker("1001f"));
      t.check = ["died", "reselected"];
    },
  },
  // .gnome1selected: orders with the left button; let him walk about.
  reselected: {
    when: "sel1",
    then: (s, t) => {
      push(t, say("1240", "reden_b"), say("1010y", "reden_b"), clear, ticker("1001g"));
      const c = gnome(s, t.g[0]);
      t.comp = c ? placeAt(s, c.at, c.dx) : undefined;
      t.tries = 0;
      t.check = ["died", "dropped", "wandered"];
    },
  },
  dropped: {
    when: "unsel1",
    then: (_s, t) => {
      push(t, say("1105h", "verzweifeln"));
      t.check = ["died", "lost", "wandered"];
    },
  },
  lost: {
    when: "lost",
    then: (_s, t) => {
      push(t, say("1225", "reden_a"));
      t.check = ["died", "lostAgain", "wandered"];
    },
  },
  lostAgain: {
    when: "lost",
    then: (_s, t) => {
      push(t, say("1230", "reden_b"));
      t.check = t.check.filter((x) => x !== "lostAgain");
    },
  },
  // gnomehaswalked: now to the gate on the left.
  wandered: {
    when: "walked",
    then: (s, t) => {
      push(t, say("1010g", "zeigen_links"), clear, ticker("1001h"));
      const d = s.doors?.find((x) => x.id === t.gate);
      t.goal = d ? placeAt(s, d.at, d.dx) : [t.pos[0] - 40, t.pos[1]];
      const c = gnome(s, t.g[0]);
      t.comp = [c ? dist(s, c, ...t.goal) : 99];
      t.other = undefined;
      t.check = ["died", "atGate", "wrongWay"];
    },
  },
  wrongWay: {
    when: "wrongWay",
    then: (_s, t) => {
      push(t, say("1010h", "beleidigen"));
      t.other = "wrong";
      t.check = t.check.filter((x) => x !== "wrongWay");
    },
  },
  // gnomewalkedright: the gate opens, the elf turns a somersault, then to the coal.
  atGate: {
    when: "atGoal",
    then: (s, t) => {
      const d = s.doors?.find((x) => x.id === t.gate);
      const g: [number, number] = d ? placeAt(s, d.at, d.dx) : [t.pos[0] - 40, t.pos[1]];
      const coal = s.items.find((i) => i.id === t.coal);
      const c: [number, number] = coal ? placeAt(s, coal.at, coal.dx) : [g[0] - 6, g[1]];
      // (set_viewpos: each at its own depth, the gate's the template's, a thing on the floor where the gnomes walk.)
      push(
        t,
        { k: "view", v: [g[0], g[1], 1.2, -0.2, -0.3], z: d?.z ?? FLOOR_Z, lock: true },
        elf({ screen: "none", move: [g[0], g[1] - 2, 16], wait: 3 }),
        fx("openGate"),
        say(t.other === "wrong" ? "1010i" : "1010j", "salto", { wait: 0, exact: true }),
        elf({ wait: 2 }),
        { k: "view", v: [c[0], c[1], 1.2, -0.2, 0.6], z: FLOOR_Z },
        elf({ move: [g[0] - 5, g[1] - 2, 16], say: "1105a", wait: 5 }),
        { k: "view", lock: false },
        { k: "view", zoom: 1.5 },
        elf({ move: [c[0], c[1] - 2, 16], exact: true, wait: 3 }),
        say("1105b", "reden_a", { wait: 5 }),
        screen(400, -100, 17),
        clear,
        ticker("1001i"),
      );
      t.check = ["died", "coalIn", "lostAtCoal"];
    },
  },
  lostAtCoal: {
    when: "lost",
    then: (_s, t) => {
      push(t, say("1105c", "verzweifeln"));
      t.check = t.check.map((x) => (x === "lostAtCoal" ? "lostAtCoal2" : x));
    },
  },
  lostAtCoal2: {
    when: "lost",
    then: (_s, t) => {
      push(t, say("1230", "reden_a"));
      t.check = ["died", "coalIn"];
    },
  },
  // stonein: he has the coal; follow the elf.
  coalIn: {
    when: "coalIn",
    then: (_s, t) => {
      push(t, clear);
      if (!t.look.sel.includes(t.g[0])) {
        push(t, say("1105j", "auffordern"));
        t.check = ["died", "selectedForElf", "lostAfterCoal"];
      } else t.check = ["died", "selectedForElf"];
    },
  },
  lostAfterCoal: {
    when: "lost",
    then: (_s, t) => {
      push(t, say("1230", "verzweifeln"));
      t.check = ["died", "selectedForElf"];
    },
  },
  // gnome1selected.: what he carries, then come along.
  selectedForElf: {
    when: "sel1",
    then: (_s, t) => {
      const m: P3 = [t.pos[0] + INTRO.meet[0], t.pos[1] + INTRO.meet[1], 16 + INTRO.meet[2]];
      push(t, screen(400, -100, 17), say("1105d", "zeigen_links"), elf({ screen: [300, 150, 16], say: "1105f" }), elf({ wait: 1 }), elf({ screen: "none", move: m, wait: 8, exact: true }), elf({ screen: "none", move: m, wait: 4, exact: true }), ticker("1001j"));
      t.check = ["died", "atElf", "lostFollowing"];
    },
  },
  lostFollowing: {
    when: "lost",
    then: (_s, t) => {
      push(t, say("1225", "reden_a"));
      t.check = ["died", "atElf"];
    },
  },
  // gnomenearelf: now leave him.
  atElf: {
    when: "nearElf",
    then: (_s, t) => {
      push(t, clear);
      if (t.look.sel.includes(t.g[0])) push(t, say("1105m", "zustimmen"), ticker("1001l"));
      t.check = ["died", "parked"];
    },
  },
  // gnome1deselected...: the stones held, the elf off, Louise comes with the fireplace.
  parked: {
    when: "unsel1",
    then: (s, t) => {
      const c = gnome(s, t.g[0]);
      const [cx, cy] = c ? xyOf(s, c.at) : [t.pos[0], t.pos[1]];
      push(t, fx("lockStones"), { k: "view", v: [cx + (c?.dx ?? 0.5), cy + 1, 1.4, -0.2, 0.2], z: 13 }, elf({ screen: "none", wait: 1, exact: true }), { k: "hide" }, { k: "wait", s: 5 }, fx("louise"), clear);
      t.check = ["louise"];
    },
  },
  // truereturn.: Tut_2010 where Charly is.
  louise: {
    when: "always",
    then: (s, t) => {
      const c = gnome(s, t.g[0]);
      if (c) {
        const [cx, cy] = xyOf(s, c.at);
        push(t, fx("scene", 0, cx + c.dx, cy + 1, 5));
      }
      t.check = ["boxLesson"];
    },
  },
  // .truereturn.: pick the box up.
  boxLesson: {
    when: "always",
    then: (_s, t) => {
      push(t, { k: "voice", file: "1270a1120g" }, screen(200, 200), say("1270a", "reden_a"), say("1270z", "reden_b"), ticker("1001m"));
      t.check = ["died", "boxSelected", "fireIn"];
    },
  },
  boxSelected: {
    when: "fireSel",
    then: (_s, t) => {
      push(t, screen(200, 200), say("1270y", "reden_a"), say("1270z", "reden_b"));
      t.check = ["died", "fireIn"];
    },
  },
  fireIn: {
    when: "fireIn",
    then: (_s, t) => {
      push(t, clear, screen(200, 200), say("1270b", "reden_a"), ticker("1001z"));
      t.check = ["died", "onMouse", "unbuilt", "fireUp"];
    },
  },
  onMouse: {
    when: "onMouse",
    then: (_s, t) => {
      push(t, clear, screen(200, 200), say("1270c", "reden_b"), say("1270d", "reden_a"));
      t.check = ["died", "green", "fireUp", "fireWrong", "unbuilt", "boxOnly"];
    },
  },
  green: {
    when: "green",
    then: (_s, t) => {
      push(t, say("1270e", "reden_b"), ticker("1001n"));
      t.check = t.check.filter((x) => x !== "green");
    },
  },
  boxOnly: {
    when: "boxOnly",
    then: (_s, t) => {
      push(t, say("1270f", "reden_b"));
      t.check = t.check.filter((x) => x !== "boxOnly");
    },
  },
  fireWrong: {
    when: "fireWrong",
    then: (_s, t) => {
      push(t, say("1270g", "verzweifeln"), say("1270z", "reden_b"));
      t.check = ["died", "boxSelected", "fireIn"];
    },
  },
  unbuilt: {
    when: "unbuilt",
    then: (_s, t) => {
      push(t, ticker("1001y"));
      t.check = ["died", "fireUp", "fireWrong", "boxOnly"];
    },
  },
  // fireplaceunpacked: it stands; how orders work.
  fireUp: {
    when: "fireUp",
    then: (_s, t) => {
      push(t, say("1270h", "pirouette"), screen(300, 200), say("1120a", "zustimmen"), screen(300, 200), say("1120b", "reden_a"), screen(300, 200), say("1120c", "reden_b"), clear);
      t.check = ["died", "afterFire"];
    },
  },
  // truereturn..: drop the coal.
  afterFire: {
    when: "always",
    then: (s, t) => {
      push(t, screen(300, 200));
      if (CHECKS.coalOut(s, t)) push(t, say("1105i", "schmollen"));
      else push(t, say("1105g", "reden_a"), ticker("1001k"));
      t.check = ["died", "coalDown"];
    },
  },
  // stoneout.: chop a mushroom.
  coalDown: {
    when: "coalOut",
    then: (s, t) => {
      push(t, clear, screen(300, 200));
      if (CHECKS.felled(s, t)) {
        push(t, say("1120f", "schmollen"), say("1120g", "reden_a"));
        t.other = false;
      } else {
        push(t, say("1120d", "auffordern"), ticker("1001o"));
        t.other = true;
      }
      t.check = ["died", "felled"];
    },
  },
  // harvested1: the neighbours' complaint (Tut_2015 at Info_Pos_Zwerg, within 70).
  felled: {
    when: "felled",
    then: (s, t) => {
      if (t.other === true) push(t, say("1120g", "reden_a"));
      const vp = s.story.infos?.find((p) => p.cls === "Info_Pos_Zwerg" && Math.abs(p.x - t.pos[0]) < 30);
      push(t, screen(100, 300), say("1120e", "reden_b"), elf({ wait: 3 }), ...(vp ? [fx("scene", 1, vp.x, vp.y, 70)] : []), clear);
      t.check = ["smoked"];
    },
  },
  // .truereturn..: pack the fireplace (the pack icon given back).
  smoked: {
    when: "always",
    then: (s, t) => {
      for (const g of lessonGnomes(s, t)) if (g.job && (g.job.j === "fell" || g.job.j === "make")) g.job = null;
      // The ground by the barracks opens for the fireplace: the collision box goes 17 to the right (set_posx $collbox).
      const box = t.collbox ? sceneryNear(s, "Info_Coll_o", ...t.collbox, 0.01)[0] : undefined;
      if (box) (box[0] += 17), (box[1] += 17), (t.collbox![0] += 17);
      push(t, { k: "voice", file: "1273a1272n" }, fx("slotOn", 31), elf({ near: "right" }), screen(-300, -250), say("1273a", "reden_b"), ticker("1001p"));
      t.comp = "pack";
      t.other = false;
      t.check = ["died", "fireSel", "gotWork"];
    },
  },
  fireSel: {
    when: "fireSel",
    then: (_s, t) => {
      push(t, screen(500, -150), say("1273b", "zeigen_rechts", { wait: 4, exact: true }));
      t.other = true;
      t.check = ["died", "gotWork", "packed"];
    },
  },
  gotWork: {
    when: "gotWork",
    then: (_s, t) => {
      if (t.other === true) push(t, screen(-200, 200));
      push(t, say("1273c", "reden_a"), clear);
      t.check = ["died", "packed"];
    },
  },
  // fireplacepacked: working time and leisure.
  packed: {
    when: "packed",
    then: (_s, t) => {
      push(t, screen(-200, 200), say("1110a", "zustimmen"), say("1110b", "reden_b"), screen(-200, 200), say("1110c", "reden_a"), say("1280a", "reden_b"), clear, ticker("1001q"));
      t.check = ["died", "anySel"];
    },
  },
  anySel: {
    when: "anySel",
    then: (_s, t) => {
      push(t, screen(-150, -150), say("1280b", "reden_a"), say("1280c", "reden_b"), clear, ticker("1001r"));
      t.check = ["died", "otherSel"];
    },
  },
  otherSel: {
    when: "otherSel",
    then: (_s, t) => {
      push(t, screen(-150, -150), say("1280d", "reden_a"), say("1280e", "reden_b"), screen(-150, -150), say("1280h", "reden_a"), say("1280z", "reden_b"), screen(-150, -150), say("1280i", "warnen"), say("1280j", "koketieren"), clear);
      t.check = ["died", "clockTask"];
    },
  },
  // truereturn...: whose work time to set and to when, by the hour and how hungry Charly is.
  clockTask: {
    when: "always",
    then: (s, t) => {
      // (Which of the four asks: the quarter of the half day, moved on by one when Charly is hungry.)
      const quarter = Math.floor((Math.floor(hourOf(s)) % 12) / 3);
      const hungry = (gnome(s, t.g[0])?.nutrition ?? 1) < 0.7;
      const ask = CLOCK_ASKS[(quarter + (hungry ? 1 : 2)) % 4];
      t.who = t.g[ask.who];
      [t.begin, t.end] = ask.late ? [9, 3] : [3, 9];
      push(t, say(ask.line, "auffordern"), clear, ticker("1001s"));
      t.check = ["died", "clock"];
    },
  },
  clock: {
    when: "clock",
    then: (s, t) => {
      push(t, clear, say("1280k", "zustimmen"));
      t.check = CHECKS.unboxed(s, t) ? ["died", "unboxed"] : ["died", "clockDone"];
    },
  },
  clockDone: {
    when: "always",
    then: (s, t) => {
      if (!fireSelected(s, t)) push(t, say("1271a", "reden_a"));
      push(t, ticker("1001t"));
      t.check = ["died", "fireSel2", "unboxed"];
    },
  },
  fireSel2: {
    when: "fireSel",
    then: (_s, t) => {
      push(t, say("1271b", "reden_b", { wait: 2, exact: true }), screen(250, -100), say("1271c", "zeigen_links"), clear, ticker("1001u"));
      t.comp = "unpack";
      t.check = ["died", "allSpare", "unboxed", "gotWork2"];
    },
  },
  gotWork2: {
    when: "gotWork",
    then: (_s, t) => {
      push(t, screen(200, 300));
      t.check = ["died", "allSpare", "unboxed"];
    },
  },
  // fireplaceunboxed.: what a fireplace makes; one tent.
  unboxed: {
    when: "unboxed",
    then: (s, t) => {
      push(t, fx("slots"), screen(250, -200));
      if (!fireSelected(s, t)) push(t, say("1272b", "reden_b"));
      push(t, clear);
      t.check = ["died", "fireSel3"];
    },
  },
  fireSel3: {
    when: "fireSel",
    then: (_s, t) => {
      push(
        t,
        screen(330, -150),
        elf({ wait: 1 }),
        say("1272a", "reden_b"),
        say("1272c", "reden_a"),
        say("1272d", "zeigen_links"),
        screen(330, -150),
        elf({ wait: 1 }),
        say("1272e", "zeigen_rechts"),
        say("1272p", "reden_a"),
        screen(330, -150),
        say("1272f", "reden_b"),
        say("1272g", "reden_a"),
        clear,
        ticker("1001v"),
        fx("slots", 0, 1, 3, 4, 5),
      );
      t.comp = [1, 0, 1];
      t.other = true;
      t.check = ["died", "allSpare", "clicked", "tooMany", "prodOk"];
    },
  },
  clicked: {
    when: "clicked",
    then: (_s, t) => {
      push(t, fx("zero", 0, 1, 3, 4, 5), screen(400, 300), elf({ wait: 1 }), say("1272o", "warnen"));
      t.check = t.check.filter((x) => x !== "clicked");
    },
  },
  allSpare: {
    when: "allSpare",
    then: (_s, t) => {
      push(t, say("1272m", "verzweifeln"));
      t.check = t.check.filter((x) => x !== "allSpare");
    },
  },
  tooMany: {
    when: "tooMany",
    then: (_s, t) => {
      push(t, say("1272h", "reden_b"), screen(400, 300), say("1272i", "warnen"), say("1272j", "reden_a"));
      t.other = false;
      t.check = ["died", "prodOk"];
    },
  },
  prodOk: {
    when: "prodOk",
    then: (_s, t) => {
      if (t.other === true) push(t, say("1272h", "reden_b"));
      push(t, screen(200, 300), clear);
      t.comp = "walk harvest pickupitem work bringprod";
      t.check = ["died", "allSpare", "working", "tentMade", "tooMany2"];
    },
  },
  tooMany2: {
    when: "tooMany",
    then: (_s, t) => {
      push(t, screen(200, 300), say("1272i", "warnen"), say("1272j", "reden_a"));
      t.check = ["died", "allSpare", "working", "tentMade"];
    },
  },
  working: {
    when: "gotWork",
    then: (_s, t) => {
      push(t, screen(200, 300), say("1272k", "zustimmen"), say("1272l", "auffordern"));
      t.check = ["died", "tentMade"];
    },
  },
  tentMade: {
    when: "tentMade",
    then: (_s, t) => {
      push(t, screen(200, 300), say("1272n", "reden_b"), clear, ticker("1001w"));
      t.check = ["died", "tentUp"];
    },
  },
  // zeltunboxed: the camera to the fireplace, Erik and Fiona come (Tut_2020).
  tentUp: {
    when: "tentUp",
    then: (s, t) => {
      const f = firePlace(s);
      if (f) t.view.v = [f[0], f[1], 1.5, -0.2, -0.1];
      push(t, clear, correct(10, 1, 1, false), fx("newcomers"), { k: "view", lock: false });
      t.check = ["named"];
    },
  },
  named: {
    when: "always",
    then: (s, t) => {
      const e = gnome(s, t.g[2]);
      if (e) {
        const [x, y] = xyOf(s, e.at);
        push(t, fx("scene", 2, x + e.dx, y + 1, 5));
      }
      t.check = ["foodLesson"];
    },
  },
  // .truereturn....: grilled mushrooms, at least three.
  foodLesson: {
    when: "always",
    then: (_s, t) => {
      push(t, { k: "voice", file: "2020d1330w" }, fx("slotOn", 0), elf({ near: "left" }), screen(200, -300), say("2020d", "reden_a"), say("1310a", "reden_b"), clear, ticker("1001x"));
      t.comp = [0, 1, 3];
      t.check = ["died", "prodOk2", "fireUnsel", "fireSel4"];
    },
  },
  fireUnsel: {
    when: "fireUnsel",
    then: (_s, t) => {
      push(t, screen(200, -300), say("1310b", "reden_a"));
      t.check = ["died", "prodOk2", "fireSel4"];
    },
  },
  fireSel4: {
    when: "fireSel",
    then: (_s, t) => {
      push(t, screen(250, -120), say("1310c", "reden_a"));
      t.check = ["died", "prodOk2"];
    },
  },
  prodOk2: {
    when: "prodOk",
    then: (_s, t) => {
      push(t, screen(-300, -300), say("1310d", "zustimmen"), say("1310e", "reden_b"), say("2020e", "reden_a"), screen(-250, 250), elf({ wait: 1 }), say("1330a", "reden_b"), clear, ticker("1001q"));
      t.check = ["died", "anySel2"];
    },
  },
  // anygnomeselected.: how a gnome is doing; the one worst off is to eat two grilled mushrooms. The elf goes to sleep.
  anySel2: {
    when: "anySel",
    then: (s, t) => {
      push(t, screen(-200, 150), elf({ wait: 1 }), say("1330b", "zeigen_rechts"), screen(-200, 150), say("1330c", "reden_a"), screen(-250, 300), say("1330d", "reden_b"), screen(-300, 300));
      // The hungriest, twice as hungry when its work is near its end or just over.
      let best = 0;
      let bestV = -1;
      t.g.forEach((id, k) => {
        const g = gnome(s, id);
        if (!g) return;
        const v = (1 - g.nutrition) * (nearShiftEnd(s, g) ? 2 : 1);
        if (v > bestV) (bestV = v), (best = k);
      });
      const tree: P3 = [t.pos[0] + INTRO.tree[0], t.pos[1] + INTRO.tree[1], 16 + INTRO.tree[2]];
      push(t, say(`1330${"efgh"[best]}`, "reden_b"), elf({ move: tree }), elf({ wait: 3 }), { k: "sleep" }, clear, ticker(`1002${"opqr"[best]}`));
      t.who = t.g[best];
      t.comp = [t.g[best], t.ate[t.g[best]] ?? 0];
      t.check = ["died", "starving", "ate2", "late"];
    },
  },
  late: {
    when: "late",
    then: (_s, t) => {
      push(t, screen(-200, 300), elf({ wait: 3 }), say("1330i", "reden_a"));
      t.check = t.check.filter((x) => x !== "late");
    },
  },
  starving: {
    when: "starving",
    then: (s, t) => {
      const k = Math.max(0, t.g.indexOf(Number(t.other)));
      const g = gnome(s, Number(t.other));
      const few = grilledNear(s) < 3;
      const resting = !!g && !working(s, g);
      push(t, screen(-200, 300), say(`1330${"opqr"[k]}`, "verzweifeln"), screen(-300, 300), say(resting ? (few ? "1330t" : "1330v") : few ? "1330u" : "1330s", "warnen"), screen(-250, 250), say("1330w", "reden_a"));
      t.check = t.check.filter((x) => x !== "starving");
    },
  },
  // gnomehaseaten: on to digging; the door opens.
  ate2: {
    when: "ate2",
    then: (s, t) => {
      const d = doorPlace(s, t.door);
      const dp: [number, number] = d ?? [t.pos[0] - 60, t.pos[1]];
      t.view.v = [dp[0], dp[1], 1.8, -0.2, -0.3];
      t.release = false;
      push(t, { k: "voice", file: "1260a2040i" }, clear, screen(200, 300), elf({ wait: 1 }), say("1260a", "salto"), elf({ move: [dp[0], t.pos[1] - 2, 16] }), correct(1, 0.2, 0.2), view(dp[0] - 5, dp[1], 2.3, -0.2, 0.4), screen(-240, 276, 17), fx("openDoor"), elf({ wait: 1 }), say("1260b", "zeigen_links"));
      t.check = ["died", "doorShown"];
    },
  },
  doorShown: {
    when: "always",
    then: (s, t) => {
      const d = doorPlace(s, t.door) ?? [t.pos[0] - 60, t.pos[1]];
      t.view.v = [d[0] - 12, d[1], 3.0, -0.2, -0.3];
      push(t, correct(1, 0.2, 0.2, false), screen(-400, 300, 25), elf({ wait: 3 }), say("1260c", "zeigen_rechts"), elf({ wait: 1 }), say("1260d", "zeigen_links"));
      if (t.look.sel.length || t.look.open) push(t, say("1260e", "reden_b"), ticker("1002a"));
      push(t, fx("dig", 0, 1));
      t.check = ["died", "noneSel"];
    },
  },
  // nothingselected.: the dig menu and the tunnel tool; mark from the door to the cave on the left.
  noneSel: {
    when: "noneSel",
    then: (_s, t) => {
      t.release = true;
      push(t, clear, correct(2, 0.5, 0.3), screen(200, -120, 23), elf({ wait: 1 }), say("1260f", "reden_a"), screen(200, -120, 22), elf({ wait: 1 }), say("1260g", "reden_b"), screen(200, -120, 20), elf({ wait: 1 }), say("1260h", "reden_a"), screen(-400, 300, 18), ticker("1002b"));
      const right = rel(t, INTRO.rightDig);
      const left = rel(t, INTRO.leftDig);
      t.dig = { w1: [right[0] + 2, right[1]], d1: right, w2: [left[0] - 10, left[1] - 1], d2: [left[0] + 1, left[1] - 0.3] };
      t.comp = t.dig.d2;
      t.check = ["died", "notMarked", "marked", "moreRight", "moreLeft", "tunnel", "high"];
    },
  },
  notMarked: { when: "notMarked", then: () => {} },
  moreRight: {
    when: "moreRight",
    then: (_s, t) => {
      push(t, correct(4, 0.8, 0.5), screen(-300, 200, 17), elf({ wait: 1 }), say("1260j", "reden_b"));
      t.check = ["died", "marked", "moreLeft", "tunnel", "high"];
    },
  },
  moreLeft: {
    when: "moreLeft",
    then: (_s, t) => {
      push(t, correct(4, 0.8, 0.5), screen(300, 200, 17), elf({ wait: 1 }), say("1260i", "reden_b"));
      t.check = ["died", "marked", "tunnel", "high"];
    },
  },
  marked: {
    when: "marked",
    then: (_s, t) => {
      push(t, clear, { k: "view", lock: false }, screen(-300, 250), elf({ wait: 1 }), say("1260k", "zustimmen"), ticker("1002c"));
      t.check = ["died", "tunnel", "high"];
    },
  },
  // markedhigh: the marks over the tunnel's line taken away (it is checked last: whatever else, it holds).
  high: {
    when: "always",
    then: (s, t) => {
      t.waits++;
      FX.unmark(s, t);
    },
  },
  // tunneldigged: the stones let go; a cave in the middle of the tunnel.
  tunnel: {
    when: "tunnel",
    then: (s, t) => {
      FX.unmark(s, t);
      const d = doorPlace(s, t.door) ?? [t.pos[0] - 60, t.pos[1]];
      // One of the stones carried off past the door's 5 tiles to its left (get_posx: a carried one's is its carrier's)?
      const xOf = (id: number) => {
        const i = s.items.find((x) => x.id === id);
        const g = i ? undefined : s.gnomes.find((x) => x.inv.some((h) => h.id === id));
        return i ? placeAt(s, i.at, i.dx)[0] : g ? placeAt(s, g.at, g.dx)[0] : -Infinity;
      };
      const taken = (t.locked ?? []).some((id) => xOf(id) > d[0] - 5);
      t.view.v = [d[0] - 12, d[1] - 0.5, 1.2, 0, -0.3];
      t.release = false;
      push(t, clear, fx("freeStones"), correct(3, 0.6, 0.5), screen(400, 250), elf({ wait: 1 }), say(taken ? "2019c" : "2019b", "reden_a"), say("2019d", "reden_b"), screen(400, 250), say("2019e", "reden_b"), say("2019f", "reden_a"), { k: "std", v: [d[0] - 12, d[1] - 2, 2.1, -0.1, -0.1] }, { k: "release", on: true }, correct(1, 0.2, 0.1, false), ticker("1002d"), fx("dig", 0, 0), fx("dig", 1, 1));
      t.dig = { ...t.dig!, w1: rel(t, INTRO.watchUp) };
      t.comp = [t.pos[1] + INTRO.caveUp];
      t.check = ["died", "caveMarked", "stonesFree"];
    },
  },
  caveMarked: {
    when: "caveMarked",
    then: (_s, t) => {
      push(t, clear, screen(-300, 200), elf({ wait: 1 }), say("2019g", "reden_b"), ticker("1002e"));
      t.check = ["died", "stonesFree", "caveGone"];
    },
  },
  caveGone: {
    when: "caveGone",
    then: (_s, t) => {
      push(t, clear, screen(-300, 200), elf({ wait: 2 }), say("2019f", "reden_b"), ticker("1002d"));
      t.check = ["died", "caveMarked", "stonesFree"];
    },
  },
  // stonesfree: enough; the eraser.
  stonesFree: {
    when: "stonesFree",
    then: (s, t) => {
      push(t, clear);
      if (!CHECKS.notMarked(s, t)) push(t, screen(-300, 300), say("2019h", "reden_b"), say("2019i", "reden_a"), ticker("1002f"));
      t.check = ["died", "notMarked2"];
    },
  },
  // notmarked.: the fireplace once more (the stonemason to be invented).
  notMarked2: {
    when: "notMarked",
    then: (s, t) => {
      const f = firePlace(s);
      if (f) t.view.v = [f[0], f[1], 1.5, -0.2, 0];
      t.release = true;
      push(t, clear, correct(3, 0.7, 0.5), screen(200, 200), elf({ wait: 1 }));
      if (!fireSelected(s, t)) push(t, say("1335a", "auffordern"), ticker("1002g"));
      push(t, fx("dig", 0, 1), fx("stoneXp"), fx("slots"));
      t.other = 0;
      t.check = ["died", "fireSel5", "fireUnsel2"];
    },
  },
  fireUnsel2: {
    when: "fireUnsel",
    then: (_s, t) => {
      push(t, clear, correct(3, 0.8, 0.5), screen(250, -150), elf({ wait: 1 }), say("1335a", "auffordern"), ticker("1002g"));
      t.check = ["died", "fireSel5"];
    },
  },
  fireSel5: {
    when: "fireSel",
    then: (_s, t) => {
      const k = typeof t.other === "number" ? t.other : 0;
      push(t, clear, fx("zero", 3, 4, 5), screen(250, -150), say(`1335${"bcd"[k]}`, k % 2 ? "reden_a" : "reden_b"));
      if (k < 2) {
        t.other = k + 1;
        t.check = ["fireSel5", "fireUnsel2"];
      } else {
        push(t, screen(200, -200), say("1335e", "reden_a"));
        t.check = ["stoneLesson"];
      }
    },
  },
  // .truereturn.....: the boundary stone (Tut_2021, or Tut_2022 with gnomes already there).
  stoneLesson: {
    when: "always",
    then: (s, t) => {
      const d = doorPlace(s, t.door2);
      push(t, fx("slots", 3, 5, 4), fx("zero", 3, 4, 5));
      if (d) {
        const [x, y] = [d[0] + 7, d[1]];
        const there = s.gnomes.some((g) => g.owner === 0 && dist(s, g, x, y) <= 7);
        push(t, fx("scene", there ? 4 : 3, x, y, 0, 1));
      }
      push(t, { k: "wait", s: 2 }, { k: "voice", file: "2025g2040g" }, ticker("1002n"));
      t.check = ["died", "stoneSet", "stoneWrong"];
    },
  },
  stoneWrong: {
    when: "stoneWrong",
    then: (_s, t) => {
      push(t, screen(200, -200), elf({ wait: 1 }), say("2025g", "verzweifeln"));
      t.check = ["died", "stoneSet", "stonePacked"];
    },
  },
  stonePacked: {
    when: "stonePacked",
    then: (_s, t) => {
      t.check = ["died", "stoneSet", "stoneWrong"];
    },
  },
  // stoneset: the second door opens; a shaft down.
  stoneSet: {
    when: "stoneSet",
    then: (s, t) => {
      const d = doorPlace(s, t.door) ?? [t.pos[0] - 60, t.pos[1]];
      t.view.v = [d[0] - 39, d[1], 1.8, -0.2, -0.4];
      t.release = false;
      push(t, clear, correct(2, 0.5, 0.5), elf({ wait: 1 }), screen(-400, 300), fx("openDoor2"), elf({ wait: 3 }), say("2018a", "zeigen_links"), say("2018b", "reden_a"), { k: "view", lock: false }, { k: "release", on: true }, ticker("1002h"));
      const left = rel(t, INTRO.leftDig);
      const lower = rel(t, INTRO.lowerDig);
      t.dig = { w1: [left[0] - 10, left[1] - 1], d1: rel(t, INTRO.upperDig), w2: [lower[0], lower[1] + 2], d2: lower };
      t.comp = t.dig.d2;
      t.check = ["died", "marked2", "tunnel2"];
    },
  },
  marked2: {
    when: "marked",
    then: (_s, t) => {
      push(t, clear, screen(-300, -200), elf({ wait: 1 }), say("2018c", "reden_b"), ticker("1002i"));
      t.check = ["died", "tunnel2"];
    },
  },
  // tunneldigged.: dark underground; send one down.
  tunnel2: {
    when: "tunnel",
    then: (_s, t) => {
      const c = t.comp as number[];
      t.view.v = [c[0], c[1], 1.5, -0.2, -0.2];
      t.release = true;
      push(t, clear, correct(2, 0.5, 0.5), screen(-200, 300), elf({ wait: 1 }), say("2018d", "reden_b"), screen(-200, 300), say("2018e", "reden_a"), ticker("1002j"));
      t.check = ["died", "nearPuppet"];
    },
  },
  // gnomenearpuppet: the training dummies.
  nearPuppet: {
    when: "nearPuppet",
    then: (s, t) => {
      const d = dummyPlace(s, t);
      if (d) t.view.v = [d[0] - 4.43, d[1] - 2.34, 1.8, -0.2, 0.5];
      push(t, clear, correct(3, 0.7, 0.8), elf({ near: "left" }), screen(300, 250), elf({ wait: 1 }), say("2040a", "reden_b"), say("2040b", "reden_a"), screen(300, 250), elf({ wait: 1 }), say("2040c", "reden_b"), say("2040m", "reden_a"), screen(300, 250), elf({ wait: 1 }), say("2040n", "reden_b"), say("2040o", "reden_a"), say("2040p", "auffordern"), ticker("1002k"));
      t.other = 0.005;
      t.comp = t.g.map((id) => gnome(s, id)?.hp ?? 1);
      t.check = ["died", "hurt", "exp"];
    },
  },
  hurt: {
    when: "hurt",
    then: (_s, t) => {
      push(t, screen(400, 250), elf({ wait: 1 }), say("2040d", "reden_b"), say("2040e", "reden_a"), say("2040f", "reden_b"));
      t.check = ["died", "exp"];
    },
  },
  exp: {
    when: "exp",
    then: (_s, t) => {
      push(t, clear, screen(-350, 250), elf({ wait: 1 }), say("2040g", "reden_a"), ticker("1002l"));
      t.other = 0.02;
      t.check = ["died", "exp2"];
    },
  },
  // gnomeexper.: enough; the fights broken off, the end scene at the dummy.
  exp2: {
    when: "exp",
    then: (s, t) => {
      push(t, clear);
      for (const g of lessonGnomes(s, t)) if (g.job?.j === "fight") g.job = null;
      const d = dummyPlace(s, t);
      if (d) push(t, fx("scene", 5, d[0], d[1], 5));
      push(t, { k: "wait", s: 2 });
      t.check = [];
    },
  },
};

/** Within an hour of its work's end, or an hour past it (get_worktime nextend / lastend, 100 s). */
function nearShiftEnd(s: State, g: Gnome) {
  const h = hourOf(s);
  const end = (g.shift.start + g.shift.len) % 12;
  const d = Math.abs(((h - end + 18) % 12) - 6);
  return d < 100 / 150;
}
function hourOf(s: State) {
  return (s.tick / (150 * TICKS_PER_S)) % 12;
}

// ---- what the lessons hold back ----------------------------------------------------------------------------------------

/** Why a command is refused while the lessons hold it back, or null: a dig tool the elf hasn't shown yet (digenable),
 * a slot of the fireplace or its pack icon she holds back (prodslot_override disable), a stone held where it lies
 * (set_lock). */
export function introHeld(s: State, c: Command): string | null {
  const t = s.intro;
  if (!t || (t.stage !== "lessons" && t.stage !== "tournament")) return null;
  const never = t.stage === "tournament" ? "Not in the tournament." : "The lessons haven't come to that yet.";
  const later = t.stage === "tournament" ? "Not yet: the tournament asks for something else first." : "Not yet: the lesson is about something else.";
  if ((c.c === "dig" || (c.c === "tell" && c.act === "dig")) && t.noDig.includes(0)) return never;
  if (c.c === "cave" && t.noDig.includes(1 + c.size)) return never;
  if (c.c === "order") {
    const b = s.buildings.find((x) => x.id === c.building);
    const k = b ? slotOf(b.kind, c.item) : -1;
    if (k >= 0 && t.noSlot.includes(k)) return later;
  }
  if (c.c === "pack" && t.noSlot.includes(31)) return later;
  if (c.c === "tell" && (c.act === "pickup" || c.act === "use") && c.target !== undefined && t.locked?.includes(c.target)) return "That stone stays where it is for now.";
  return null;
}
