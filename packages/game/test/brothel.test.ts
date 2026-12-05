// The brothel's bed and worker after a pair (classes/sparetime/bordell.tcl): the bed opens as the two get out and
// shuts by itself five seconds after it opened (open_bed, auto_close), and the worker is tired before it goes back to
// its place (get_next_action 5); a guest called away from the shaking bed leaves it open and the worker getting out
// of it impatient (guest_break, worker_break).
import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "../src/index.ts";
import { BROTHEL } from "../src/jungle/data.ts";
import { type State, xyOf } from "../src/jungle/state.ts";
import { planOf } from "../src/jungle/workplan.ts";

const scene = rules.scenes.find((x) => x.id === "building:Bordell")!;

/** The brothel's scene and a run of it until `done` holds (its steps given at their ticks). */
function staged() {
  const s = rules.create(scene.setup as never) as unknown as State;
  const steps = scene.steps as { at: number; command: unknown }[];
  let k = 0;
  const run = (done: (s: State) => boolean, max = 4000) => {
    for (let t = 0; t < max; t++) {
      while (k < steps.length && steps[k].at <= s.tick) rules.apply(s as never, 0, steps[k++].command as never);
      if (done(s)) return true;
      rules.tick(s as never);
    }
    return false;
  };
  return { s, run };
}
const guestOf = (s: State) => s.gnomes[0];
const tryst = (s: State) => {
  const j = guestOf(s).job;
  return j?.j === "tryst" ? j : undefined;
};
const brothel = (s: State) => s.buildings.find((b) => b.kind === "Bordell")!;
/** The worker's round under way: its moves (clip, dummy) up to its walk back to its place, and that walk. */
function round(s: State) {
  const b = brothel(s);
  const moves = planOf("Bordell", "_Liebesdienst", {}, b.plan!).moves;
  const back = moves.findIndex((m) => m.walk === BROTHEL.stand);
  return { first: moves.slice(0, back).map((m) => `${m.clip}@${m.at}`), back };
}

test("after a visit the bed stays open five seconds and the worker is tired first, at the bed's side", () => {
  const { s, run } = staged();
  assert.ok(run((s) => tryst(s)?.st === "out"), "the pair never got out of the bed");
  const b = brothel(s);
  const side = tryst(s)!.side;
  assert.ok(b.bed && s.tick - b.bed.open <= 1, `the bed opened at ${b.bed?.open}, now ${s.tick}`);
  assert.equal(b.bed.after, "tired");
  // The guest goes; the worker's next round begins tired where it got out, then walks back to its place.
  assert.ok(run((s) => !tryst(s) && !!brothel(s).plan?.v?.includes("@")), "the worker began no round after the visit");
  assert.equal(b.bed.after, undefined, "what the pair left it doing is taken once");
  const bed = BROTHEL.sides[side].bed;
  const { first, back } = round(s);
  assert.deepEqual(first, [`erschoepft@${bed}`]);
  assert.ok(back > 0, "it walks back to its place");
  // The bed shuts five seconds after it opened, by itself (the view draws it from `open`): nothing in the rules
  // opens it again meanwhile.
  const opened = b.bed.open;
  run((s) => s.tick >= opened + BROTHEL.shut + BROTHEL.swing, BROTHEL.shut + 40);
  assert.equal(b.bed.open, opened);
});

test("a guest called away from the shaking bed leaves the worker impatient at the bed's side", () => {
  const { s, run } = staged();
  assert.ok(run((s) => tryst(s)?.st === "in" && tryst(s)!.t > 5), "the pair never got into the bed");
  const side = tryst(s)!.side;
  const g = guestOf(s);
  const [x, y] = xyOf(s, tryst(s)!.to);
  rules.apply(s as never, g.owner, { c: "tell", gnomes: [g.id], act: "walk", x, y } as never);
  const b = brothel(s);
  assert.equal(b.bed?.after, "impatient");
  assert.ok(b.bed && s.tick - b.bed.open <= 1, "the bed opens as the guest goes");
  assert.ok(run((s) => !!brothel(s).plan?.v?.includes("@impatient")), "the worker began no round after the guest went");
  const bed = BROTHEL.sides[side].bed;
  assert.deepEqual(round(s).first, [`bordell_c_end@${bed}`, `ungeduldig@${bed}`]);
});

test("a round with no pair before it is the come-on at the worker's place", () => {
  for (const [v, breath] of [["m", "kratzen"], ["f", "aufatmen"], [undefined, "kratzen"]] as const) {
    const moves = planOf("Bordell", "_Liebesdienst", {}, { infl: 0.5, seed: 1, v }).moves;
    assert.deepEqual(
      moves.map((m) => m.clip),
      ["bordell_a", "kniebeuge", breath, "bordell_a"],
      `${v}`,
    );
    assert.ok(moves.every((m) => m.at === BROTHEL.stand));
  }
});
