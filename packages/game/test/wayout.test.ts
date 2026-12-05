// A gnome broken in on gets out of what it lies in first (z_events.tcl: every evt_task_* runs tasklist_clear, then
// stop_prod, which, the first time in five seconds, ends its leisure: sparetime_slp_end's sleeptostand or bedastop,
// sparetime_sex_end → bordell.tcl guest_break's brothelcstop; then the order's own tasks). And every sleep ends getting
// up (sparetime_slp_end), off the ground as out of a bed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "../src/index.ts";
import { BED_TICKS, BROTHEL } from "../src/jungle/data.ts";
import { type Gnome, type State, xyOf } from "../src/jungle/state.ts";

function staged(id: string) {
  const scene = rules.scenes.find((x) => x.id === id)!;
  const s = rules.create(scene.setup as never) as unknown as State;
  const steps = scene.steps as { at: number; command: unknown }[];
  let k = 0;
  const run = (done: (s: State) => boolean, max = 6000) => {
    for (let t = 0; t < max; t++) {
      while (k < steps.length && steps[k].at <= s.tick) rules.apply(s as never, 0, steps[k++].command as never);
      if (done(s)) return true;
      rules.tick(s as never);
    }
    return false;
  };
  return { s, run };
}
const walkTo = (s: State, g: Gnome, dx: number) => {
  const [x, y] = xyOf(s, g.at);
  rules.apply(s as never, g.owner, { c: "tell", gnomes: [g.id], act: "walk", x: x + dx, y } as never);
};

test("asleep on the ground and sent off, it gets up first and walks after", () => {
  const { s, run } = staged("action:sleep");
  const g = s.gnomes[0];
  assert.ok(run(() => g.sleeping), "it never fell asleep");
  const at = g.at;
  walkTo(s, g, 4);
  assert.equal(g.sleeping, false);
  assert.ok(g.job?.j === "sleep" && g.job.up === BED_TICKS.ground, `getting up: ${JSON.stringify(g.job)}`);
  assert.equal(g.after?.j, "walk");
  assert.ok(g.told, "the order is the player's");
  for (let t = 0; t < BED_TICKS.ground - 1; t++) rules.tick(s as never);
  assert.equal(g.at, at, "it stays where it lay while it gets up");
  run(() => g.job?.j !== "sleep", 5);
  assert.equal(g.job?.j, "walk");
  assert.equal(g.after, undefined);
  assert.ok(g.told);
  assert.ok(run(() => g.at === at + 4, 200), "it walks where it was sent");
});

test("a second order straight after the first goes at once (stop_prod's five seconds)", () => {
  const { s, run } = staged("action:sleep");
  const g = s.gnomes[0];
  assert.ok(run(() => g.sleeping));
  walkTo(s, g, 4);
  rules.tick(s as never);
  walkTo(s, g, -3);
  assert.equal(g.job?.j, "walk", "not another getting up");
  assert.equal(g.after, undefined);
});

test("every sleep ends getting up, off the ground as out of a bed", () => {
  const { s, run } = staged("action:sleep");
  const g = s.gnomes[0];
  assert.ok(run(() => g.sleeping));
  assert.ok(run(() => !g.sleeping), "it never woke");
  assert.ok(g.job?.j === "sleep" && g.job.up !== undefined && g.job.up <= BED_TICKS.ground, `woken: ${JSON.stringify(g.job)}`);
  assert.ok(run(() => g.job?.j !== "sleep", BED_TICKS.ground + 2), "it stays getting up");
});

test("asleep in a bed and sent off, it gets out of the bed first", () => {
  const { s, run } = staged("building:Mittelalterschlafzimmer");
  const b = s.buildings.find((x) => x.kind === "Mittelalterschlafzimmer")!;
  const inBed = () => s.gnomes.find((g) => g.sleeping && g.job?.j === "sleep" && g.job.building === b.id && g.job.bed !== undefined);
  assert.ok(run(() => !!inBed()), "nobody slept in its beds");
  const g = inBed()!;
  walkTo(s, g, 5);
  assert.ok(g.job?.j === "sleep" && g.job.up === BED_TICKS.end, `getting out: ${JSON.stringify(g.job)}`);
  assert.ok(run(() => g.job?.j === "walk", BED_TICKS.end + 2), "it walks once out");
});

test("a guest called away from the shaking bed gets out of it first, without the visit's relief", () => {
  const { s, run } = staged("building:Bordell");
  const g = s.gnomes[0];
  const tryst = () => (g.job?.j === "tryst" ? g.job : undefined);
  assert.ok(run(() => tryst()?.st === "in" && tryst()!.t > 5), "the pair never got into the bed");
  const mood = g.mood;
  walkTo(s, g, 3);
  assert.equal(tryst()?.st, "out", "out of the bed first");
  assert.equal(g.after?.j, "walk");
  assert.equal(brothelGuest(s), undefined, "no longer the brothel's guest");
  assert.ok(run(() => g.job?.j === "walk", BROTHEL.out + 2), "then it goes");
  assert.ok(g.mood <= mood, "no relief for a visit broken off");
});

const brothelGuest = (s: State) => s.buildings.find((b) => b.kind === "Bordell")!.guests?.find((x) => x);
