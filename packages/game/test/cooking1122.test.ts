// Regression tests for the owner's note of 2026-11-22 ("no cooking happening i suspect multiple dwarfs blocking each other"):
// the other clans' food at their own fires counted as the colony's, so it never cooked; a gnome was sent to cook
// while the cap was still on its way, walked over, found nothing and gave the fire up, and the next did the same;
// two grilled hamsters ordered with no hamster about held up the mushrooms.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CLOCK, FOOD } from "../src/jungle/data.ts";
import { rules } from "../src/jungle/rules.ts";
import { type State, CLAN0, addItem, stockOf } from "../src/jungle/state.ts";
import { decide } from "../src/jungle/brain.ts";

const scene = (id = "item:Grillpilz") => rules.create(rules.scenes!.find((x) => x.id === id)!.setup as never) as State;
const mine = (s: State) => s.gnomes.filter((g) => g.owner === 0 && !g.baby);
const atWork = (s: State) => {
  for (const g of mine(s)) Object.assign(g, { job: null, path: [], told: false, nutrition: 1, alertness: 1, shift: { start: 0, len: CLOCK.hours }, auto: true });
};

test("another clan's food at its fire is not the colony's: the hungry colony still cooks", () => {
  const s = scene();
  const fire = s.buildings.find((b) => b.kind === "Feuerstelle" && b.owner === 0)!;
  // A clan's fire far off with a heap of grilled mushrooms at it.
  // (Out of the colony's reach and sight, as the Peacers' village is from the owner's camp.)
  const far = { ...fire, id: 99001, owner: CLAN0, x: s.w - 6, y: s.h - 3 };
  s.buildings.push(far);
  // (Made at the clan's fire: the clan's, as a workshop's product is its side's; docs/ownership.md.)
  for (let k = 0; k < 40; k++) addItem(s, "Grillpilz", far.y * s.w + far.x, 0.5, CLAN0);
  assert.equal(stockOf(s, 0, FOOD), s.items.filter((i) => FOOD.includes(i.kind)).length - 40);
  assert.equal(stockOf(s, CLAN0, FOOD), s.items.filter((i) => FOOD.includes(i.kind)).length);
  atWork(s);
  s.items = s.items.filter((i) => !FOOD.includes(i.kind) || i.at === far.y * s.w + far.x);
  if (!s.items.some((i) => i.kind === "Pilzhut")) addItem(s, "Pilzhut", mine(s)[0].at);
  mine(s)[1].nutrition = 0.1;
  const job = decide(s, mine(s)[0]);
  assert.ok(job && (job.j === "fetch" || job.j === "make"), `the hungry colony cooks: ${JSON.stringify(job)}`);
});

test("nobody is sent to cook while the cap is on its way; its bringer cooks it", () => {
  const s = scene();
  const fire = s.buildings.find((b) => b.kind === "Feuerstelle" && b.owner === 0)!;
  atWork(s);
  const [a, b] = mine(s);
  fire.slots = { Grillpilz: 1 };
  fire.order = { item: "Grillpilz", left: 1 };
  fire.have = {};
  const cap = addItem(s, "Pilzhut", a.at);
  a.job = { j: "fetch", item: cap.id, then: { j: "deliver", building: fire.id } };
  cap.claim = a.id;
  const other = decide(s, b);
  assert.ok(!(other?.j === "make" && other.building === fire.id), `the other one isn't sent to an empty fire: ${JSON.stringify(other)}`);
  b.job = { j: "fun", act: "footbag", t: 0 } as never;
  let made = false;
  for (let t = 0; t < 4000 && !made; t++) made = rules.tick(s).some((e) => e.e === "made" && (e as { building: number }).building === fire.id);
  assert.ok(made, "and the bringer cooks it");
});

test("two grilled hamsters ordered and no hamster about: the fire grills a mushroom for the hungry, the order stays", () => {
  const s = scene();
  const fire = s.buildings.find((b) => b.kind === "Feuerstelle" && b.owner === 0)!;
  atWork(s);
  if (!s.players[0].known.includes("Grillhamster")) s.players[0].known.push("Grillhamster");
  s.items = s.items.filter((i) => !FOOD.includes(i.kind) && i.kind !== "Hamster");
  s.creatures = s.creatures.filter((c) => c.kind !== "Hamster");
  addItem(s, "Pilzhut", mine(s)[0].at);
  fire.slots = { Grillhamster: 2 };
  fire.order = { item: "Grillhamster", left: 2 };
  fire.have = {};
  const g = mine(s)[0];
  g.nutrition = 0.1;
  const job = decide(s, g);
  assert.ok(job?.j === "fetch", `a cap fetched: ${JSON.stringify(job)}`);
  assert.equal(fire.order?.item, "Grillpilz");
  assert.equal(fire.slots.Grillhamster, 2, "the player's order is kept");
});
