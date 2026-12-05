// The crystal world's guest places beside their scenes: a bed beside one's partner, the disco's music by its player,
// the hospital's shocks by how ill the patient is and what the doctor knows, the bath's walk to its basin.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "../src/jungle/rules.ts";
import { type State, bedFor } from "../src/jungle/state.ts";
import { discoMusic, cureRound } from "../src/jungle/places.ts";
import { bathAt, bathTicks } from "../src/jungle/data.ts";
import { workPlan } from "../src/jungle/workplan.ts";

const scene = (id: string) => rules.create(rules.scenes!.find((x) => x.id === id)!.setup as never) as State;

test("a gnome takes the bed beside its partner's in a bedroom of pairs, else a free one at random", () => {
  const s = scene("building:Industrieschlafzimmer");
  const b = s.buildings.find((x) => x.kind === "Industrieschlafzimmer")!;
  const [a, c] = s.gnomes;
  a.partner = c.id;
  c.partner = a.id;
  b.guests = [0, 0, c.id, 0, 0, 0];
  assert.equal(bedFor(s, b, a), 3);
  b.guests = [0, 0, 0, c.id, 0, 0];
  assert.equal(bedFor(s, b, a), 2);
  // Its partner's other side taken: any free bed.
  b.guests = [0, 0, c.id, s.gnomes[2].id, 0, 0];
  const k = bedFor(s, b, a);
  assert.ok([0, 1, 4, 5].includes(k), `bed ${k}`);
  // Beds are taken at random (get_random_seat), not always the first.
  const picks = new Set(Array.from({ length: 30 }, () => bedFor(s, { ...b, guests: [0, 0, 0, 0, 0, 0] }, s.gnomes[3])));
  assert.ok(picks.size > 2, `beds ${[...picks]}`);
});

test("the disco's music is better the more its player knows (decide_music)", () => {
  const b = scene("building:Disco").buildings.find((x) => x.kind === "Disco")!;
  const avg = (infl: number) => {
    let n = 0;
    // (A making's roll is any number: its last three digits spread evenly.)
    for (let k = 0; k < 200; k++) n += discoMusic({ ...b, plan: { infl, seed: 1 + ((k * 7919) % 100000), ticks: 1 } });
    return n / 200;
  };
  assert.ok(avg(0) < 0.3, `a beginner's ${avg(0)}`);
  assert.ok(avg(1) > 1.6, `a master's ${avg(1)}`);
});

test("the doctor gives round(10 + (1 - health) x 5) - service x 5 shocks, each a share of what is missing", () => {
  const s = scene("building:Krankenhaus");
  const b = s.buildings.find((x) => x.kind === "Krankenhaus")!;
  const [p, , doctor] = s.gnomes;
  p.hp = 0.3;
  doctor.xp.Service = 0.5;
  b.cure = { patient: p.id, todo: 2, at: 0 };
  b.guests = [p.id, 0, 0, 0];
  p.job = { j: "visit", building: b.id, place: 0, to: p.at, st: 1, n: 3, done: 0, acts: [], clip: "warten", left: 0, at: 7 };
  // round(13.5) - 2.5 = 11.5: twelve shocks, each 0.7 / 11.5.
  assert.equal(cureRound(s, doctor, b), "shock:12@0");
  assert.ok(Math.abs(b.cure.step! - 0.7 / 11.5) < 1e-9);
  const shocks = workPlan("Krankenhaus", "_Heilen", [], 0.5, 3, false, "shock:12@0").moves.filter((m) => m.clip === "heilen_elektro").length;
  assert.equal(shocks, 12);
  // Above half its health the light cure: the doctor to the patient's side.
  p.hp = 0.7;
  b.cure = { patient: p.id, todo: 0, at: 0 };
  assert.equal(cureRound(s, doctor, b), "light@0");
  assert.equal(b.cure.todo, 3);
});

test("after the privy a gnome walks to the basin and washes its hands there, the luxury tub's water on while it bathes", () => {
  const privy = bathTicks(0, "Luxusbad");
  // klo start 8, five loops of 8, end 17: then the walk, then the hands at the basin with its water on.
  assert.deepEqual(bathAt(0, 8 + 40 + 17 + 5, "Luxusbad"), { clip: "gehen_loop", basin: 0.5, spray: undefined });
  assert.deepEqual(bathAt(0, privy - 1, "Luxusbad"), { clip: "indust_bad_haende", basin: 1, spray: 0 });
  assert.equal(bathAt(1, 5 + 5 + 6 + 31 + 15 + 10, "Luxusbad").spray, 1);
  assert.equal(bathAt(1, 5 + 5 + 6 + 31 + 15 + 10, "Luxusbad").clip, "gold_baden_loop");
});
