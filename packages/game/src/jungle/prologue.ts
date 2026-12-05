// The Introduction's opening (GameScripts/single_Starttut.tcl → startseqs.tcl): before the elf's lessons, Odin's two
// scenes on a map of their own, `map create 300 300` with three templates (world/level.ts prologueLevel): unq_ende_b at
// 16 44 (Odin's hall, Valhalla's half), unq_zwergenkoenig at 8 4 (the dwarf king's bedroom in hol_015's cave: the king
// in his bed, Trigger_Auftrag_Odin under him, the hand's four places), unq_fenris_first at 32 152 (the cave Fenris ran
// off to). The bedroom's trigger (classes/story/Trigger_Tournament.tcl Trigger_Auftrag_Odin) plays odin_001 a second
// in, the king in bed its first actor: Odin's hand takes the alarm clock and wakes him, Odin asks for his best clan,
// Fifi turns into Fenris far below, the king bargains and goes back to sleep. Its end (destroy_overload) sets
// Trigger_tourn_2170 at {157 88.5 10} and a FogRemover at {152 84 10} (fog_remove 0 -70 -70: a box), and tourn_2170
// plays 0.1 s later: Odin in his hall names the colony's leader and the elf to go with him. Its end, the context
// "tutorial": single_Tutorial.tcl, the surface on a new map and the lessons (intro.ts introBegin), with the game's
// clock going on. What the scenes show is the view's (view/cutscene.ts); the game only stands still under them.
import type { GameSetup } from "@app/kit";
import { TICKS_PER_S } from "./data.ts";
import { type Event, type State, newState, sceneOn } from "./state.ts";
import { introBegin, play } from "./intro.ts";
import { fogRemover, fogTick } from "./fog.ts";
import type { Level } from "../world/level.ts";

/** The opening while it plays (State.prologue). */
export interface Prologue {
  /** odin: the bedroom's scene (odin_001); hall: Odin's hall's (tourn_2170). */
  stage: "odin" | "hall";
  /** The tick its scene is told. */
  at: number;
  /** Trigger_Auftrag_Odin's place (its template's: the king's bed), level tiles. */
  trigger: [number, number, number];
  /** startseqs.tcl `set_view 32.2 32.1 1.5 -0.3 0.0`: the first picture (x, y, zoom, tilt, turn). */
  view: [number, number, number, number, number];
  /** The surface the Introduction goes on on (single_Tutorial.tcl's map: world/level.ts introLevel). */
  level: Level;
}

export const PROLOGUE = {
  /** Trigger_Auftrag_Odin obj_init: its evt_timer0 `-attime [expr [gettime]+1]` makes the trigger, whose target (a
   * Koenig_im_Bett of owner 0 within 3) lies in the bed under it. */
  odin: 1,
  /** Trigger_tourn_2170 obj_init: `-attime [expr [gettime]+0.1]`, then sequencer_activate. */
  hall: 0.1,
  /** destroy_overload: `new Trigger_tourn_2170 "" {157 88.5 10}`; `new FogRemover "" {152 84 10}` with
   * `fog_remove 0 -70 -70` (negative: a box that far each way). */
  hallAt: [157, 88.5, 10] as [number, number, number],
  fog: [152, 84, -70, -70] as [number, number, number, number],
  view: [32.2, 32.1, 1.5, -0.3, 0] as [number, number, number, number, number],
  /** The map drawn while it plays (State.level.era): another than the surface's, which the view draws anew after it. */
  era: -1,
};
const T = (sec: number) => Math.max(1, Math.round(sec * TICKS_PER_S));

/** A new Introduction on the opening's map (rules.ts create, when prepare brought it: `options.prologue`). */
export function prologueBegin(setup: GameSetup): State {
  const o = setup.options ?? {};
  const map = o.prologue as Level;
  const s = newState({ ...setup, options: { ...o, level: map, prologue: undefined } });
  s.level.era = PROLOGUE.era;
  const t = map.objects.find((x) => x.cls === "Trigger_Auftrag_Odin") ?? map.objects.find((x) => x.cls === "Koenig_im_Bett");
  s.prologue = {
    stage: "odin",
    at: s.tick + T(PROLOGUE.odin),
    trigger: t ? [t.x - map.x0, t.y - map.y0, t.z] : [39, 19, 11],
    view: PROLOGUE.view,
    level: o.level as Level,
  };
  return s;
}

/** A tick of the opening: its scenes told in turn, each once the one before is over; after the hall, the surface. */
export function prologueTick(s: State, ev: Event[]) {
  const p = s.prologue;
  if (!p || s.tick < p.at) return;
  const seq = p.stage === "odin" ? "odin_001" : "tourn_2170";
  if (s.tick === p.at) {
    // (Our tiles are the original's world + ½, as the level's objects: world/level.ts.)
    const [x, y] = p.stage === "odin" ? p.trigger : [PROLOGUE.hallAt[0] + 0.5 - s.level.x0, PROLOGUE.hallAt[1] + 0.5 - s.level.y0];
    return void ev.push(play(s, seq, x, y));
  }
  if (sceneOn(s, seq)) return;
  if (p.stage === "odin") {
    // destroy_overload: the hall's trigger and its FogRemover (the cloaked gnome and the elf it deletes are the scene's
    // own, gone with it here).
    p.stage = "hall";
    p.at = s.tick + T(PROLOGUE.hall);
    const [fx, fy, sx, sy] = PROLOGUE.fog;
    fogRemover(s, fx + 0.5 - s.level.x0, fy + 0.5 - s.level.y0, sx, sy);
    return;
  }
  prologueEnd(s);
}

/**
 * Trigger_tourn_2170's end, context "tutorial" (exec_deferred single_Tutorial.tcl: `obj_clear`, the surface's map
 * made, Trigger_Tutorial): the game goes on on the surface, as a new Introduction would begin, its clock and its
 * scenes' count running on. Its seats and their names, the seed's place, the gnomes' names are the game's own.
 */
function prologueEnd(s: State) {
  const p = s.prologue!;
  const setup: GameSetup = {
    seed: s.rng,
    scenario: s.scenario,
    players: s.players.map((pl) => ({ name: pl.name, controller: pl.controller })),
    options: { level: p.level, ...(s.collide ? { collide: s.collide } : {}), ...(s.names ? { names: s.names } : {}) },
  };
  const next = newState(setup);
  next.tick = s.tick;
  next.story.played = s.story.played;
  if (s.scenes) next.scenes = s.scenes;
  introBegin(next, setup);
  fogTick(next);
  for (const k of Object.keys(s) as (keyof State)[]) delete s[k];
  Object.assign(s, next);
}
