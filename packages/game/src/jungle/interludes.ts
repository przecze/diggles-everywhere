// Fenris's interludes in the worlds above his own (Trigger_Urwald.tcl Trigger_Fenris_43a, Trigger_Schwefel.tcl _131a,
// Trigger_Crystal.tcl _135a and _144a; Scripts/sequences/Lava/fenris_*.tcl): while the colony makes its way down, the
// story cuts to Fenris in one of his hidden halls and he hears of what the gnomes did. His halls are stamped by the
// growth's story hooks (story.tcl generate_next: lava_unq_fenris_001 with the jungle's first troll fortress and again
// with the crystal world's old castle, 002 with the sunken ship's stairs, 003 with the old castle; world/growth.ts), each
// with his figure (fenris.tcl Fenris_001 to 003, drawn only once the fog over it is gone: set_viewinfog 0) and the
// trigger of its scene:
//   fenris_43a  the gatekeeper got away and the ring of life is found (Trigger_RingCheck's activate_the_other);
//   fenris_131a the ring of water out of the octopus's chest (swf_131's last lines);
//   fenris_135a the old castle found (Trigger_Crystal_Burg_entdeckt's destroy_overload, after kri_135);
//   fenris_144a the Brains' ring of magic taken off their machine (the Brainmaschine's loese_fenris_aus).
// Each trigger sleeps until the story wakes it (activate_fenris_*: `obj_query this -class Trigger_Fenris_* -limit 1`,
// here the one nearest to where it happened; none in the world, no telling). Woken, it waits for its figure within 10
// (trigger set_target_class Fenris_00n, set_target_range 10.0: the figure sits on it from the start), lifts the fog over
// the hall for good (remove_fow: a FogRemover, timer_delete -1) and plays its scene. None of the four changes the world
// beyond that: what they summon goes with them (`+sq_object delete all`).
import { TICKS_PER_S } from "./data.ts";
import { type Event, type Person, type State, sceneOn, xyOf } from "./state.ts";
import { storyFog } from "./fog.ts";

type Trigger = State["story"]["triggers"][number];
export type InterludeKind = "Trigger_Fenris_43a" | "Trigger_Fenris_131a" | "Trigger_Fenris_135a" | "Trigger_Fenris_144a";

/** Each interlude's scene and the figure that sets it off; its fog is lifted for good (remove_fow: fog.ts STORY_FOG, 131a's
 * the water hall and the shaft above it). */
export const INTERLUDES: Record<InterludeKind, { seq: string; figure: Person }> = {
  Trigger_Fenris_43a: { seq: "fenris_43a", figure: "Fenris_001" },
  Trigger_Fenris_131a: { seq: "fenris_131a", figure: "Fenris_002" },
  Trigger_Fenris_135a: { seq: "fenris_135a", figure: "Fenris_003" },
  Trigger_Fenris_144a: { seq: "fenris_144a", figure: "Fenris_001" },
};

/** Its figure within this of it (trigger set_target_range 10.0); it checks once a second once awake. */
const NEAR = 10;

const isInterlude = (kind: string): kind is InterludeKind => kind in INTERLUDES;
/** Where a trigger stands (its tile and its place in it), in tiles. */
const placeOf = (s: State, t: Trigger): [number, number] => {
  const [x, y] = xyOf(s, t.at);
  return [x + (t.dx ?? 0.5), y + 0.5];
};

/**
 * activate_fenris_*: the interlude's trigger nearest to (x, y) wakes; `after`, the scene that woke it, plays to its end
 * before its own (the sequencer runs one scene at a time: kri_135's destroy_overload wakes 135a when kri_135 is over).
 * Called again for one awake already (loese_fenris_aus runs twice when the machine still ran), it stays as it is.
 */
export function wakeInterlude(s: State, kind: InterludeKind, x: number, y: number, after?: string) {
  const t = s.story.triggers
    .filter((q) => q.kind === kind)
    .map((q) => ({ q, d: Math.hypot(placeOf(s, q)[0] - x, placeOf(s, q)[1] - y) }))
    .sort((a, b) => a.d - b.d)[0]?.q;
  if (!t || t.awake) return;
  t.awake = true;
  if (after) t.after = after;
  t.next = s.tick + TICKS_PER_S;
}

/** An interlude's trigger, once a second (rules.ts storyTrigger): true when the trigger was one. */
export function interludeTrigger(s: State, t: Trigger, ev: Event[]): boolean {
  if (!isInterlude(t.kind)) return false;
  const I = INTERLUDES[t.kind];
  t.next = s.tick + TICKS_PER_S;
  if (!t.awake || (t.after && sceneOn(s, t.after))) return true;
  const [x, y] = placeOf(s, t);
  const figure = (s.story.actors ?? []).some((a) => a.kind === I.figure && Math.hypot((a.at % s.w) + a.dx - x, Math.floor(a.at / s.w) + 0.5 - y) <= NEAR);
  if (!figure) return true;
  s.story.triggers = s.story.triggers.filter((q) => q !== t);
  storyFog(s, t.kind, x, y);
  s.story.played.push(I.seq);
  ev.push({ e: "story", seq: I.seq, quest: null, at: t.at, dx: t.dx ?? 0.5, seat: 0, uses: [`story:${I.seq}`] });
  return true;
}
