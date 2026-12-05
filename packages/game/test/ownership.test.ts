// Who owns what (docs/ownership.md; The owner 2026-12-03: "how ownership of dwarves buildings objects is implemented ... feels
// broken over and over"): every thing has a side or none, as the original's objects have an owner or -1. Made: the
// maker's side; taken up: the taker's; on their own gnomes take only their side's things or nobody's; a store takes in
// only its owner's or nobody's; a side's stock is its things and nobody's; each side's flag is its banner.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CLOCK, FOOD } from "../src/jungle/data.ts";
import { rules } from "../src/jungle/rules.ts";
import { type State, CLAN0, WORLD_OWNER, addItem, at, bannerOf, diggable, markable, mayTake, pickUp, putDown, stockOf, storable } from "../src/jungle/state.ts";
import { decide, missing } from "../src/jungle/brain.ts";

const scene = (id = "item:Grillpilz") => rules.create(rules.scenes!.find((x) => x.id === id)!.setup as never) as State;
const mine = (s: State) => s.gnomes.filter((g) => g.owner === 0 && !g.baby);

test("on its own a hungry gnome leaves another side's food and eats nobody's", () => {
  const s = scene();
  const g = mine(s)[0];
  s.items = s.items.filter((i) => !FOOD.includes(i.kind));
  g.inv = [];
  Object.assign(g, { job: null, path: [], told: false, nutrition: 0.05, alertness: 1, shift: { start: 0, len: 0 }, auto: true, agenda: undefined });
  const theirs = addItem(s, "Grillpilz", g.at, 0.5, CLAN0);
  const job = decide(s, g);
  assert.ok(!JSON.stringify(job ?? {}).includes(`${theirs.id}`), `it went for the clan's food: ${JSON.stringify(job)}`);
  const nobodys = addItem(s, "Grillpilz", g.at, 0.6);
  const job2 = decide(s, g);
  assert.ok(JSON.stringify(job2 ?? {}).includes(`${nobodys.id}`), `it left nobody's food: ${JSON.stringify(job2)}`);
});

test("taken up a thing is the taker's side's, laid down it stays so; a stock counts its own and nobody's", () => {
  const s = scene();
  const g = mine(s)[0];
  const theirs = addItem(s, "Grillpilz", g.at, 0.5, CLAN0);
  assert.equal(mayTake(0, theirs), false);
  assert.equal(mayTake(CLAN0, theirs), true);
  const before = stockOf(s, 0, ["Grillpilz"]);
  assert.equal(stockOf(s, CLAN0, ["Grillpilz"]) - stockOf(s, 0, ["Grillpilz"]), 1, "the clan's counts for the clan only");
  // Told, it takes it anyway (the original's stealing, z_procs.tcl beamto_inv): from then on the colony's.
  g.carry = null;
  pickUp(s, g, theirs);
  assert.equal(g.what?.owner, 0);
  putDown(s, g);
  const back = s.items.find((i) => i.id === theirs.id)!;
  assert.equal(back.owner, 0);
  assert.equal(stockOf(s, 0, ["Grillpilz"]), before + 1);
});

test("a store takes in its owner's things and nobody's, never another side's", () => {
  const s = scene("item:Grillpilz");
  const store = { ...s.buildings[0], id: 99100, kind: "Lager" as const, owner: 0, store: ["food" as const] };
  s.buildings.push(store as never);
  const g = mine(s)[0];
  assert.equal(storable(s, store as never, addItem(s, "Grillpilz", g.at)), true);
  assert.equal(storable(s, store as never, addItem(s, "Grillpilz", g.at, 0.5, 0)), true);
  assert.equal(storable(s, store as never, addItem(s, "Grillpilz", g.at, 0.5, CLAN0)), false);
});

test("a workshop's product is its side's (prod_createproduct: set_owner to the maker's)", () => {
  const s = scene("item:Grillpilz");
  // The scene's fire is the colony's: run it until a grilled mushroom comes out, and it is the colony's.
  for (const g of mine(s)) Object.assign(g, { nutrition: 1, alertness: 1, shift: { start: 0, len: CLOCK.hours } });
  const had = new Set(s.items.map((i) => i.id));
  const steps = rules.scenes!.find((x) => x.id === "item:Grillpilz")!.steps;
  for (let t = 0; t < 4000 && !s.items.some((i) => i.kind === "Grillpilz" && !had.has(i.id)); t++) {
    for (const st of steps.filter((x) => x.at === t)) rules.apply(s as never, 0, st.command as never);
    rules.tick(s as never);
  }
  const made = s.items.find((i) => i.kind === "Grillpilz" && !had.has(i.id));
  assert.ok(made, "nothing was cooked");
  assert.equal(made!.owner, 0);
});

test("each side's flag is its banner from the engine's list", () => {
  const s = scene();
  assert.equal(bannerOf(s, 0), "fahne_blau");
  assert.equal(bannerOf(s, CLAN0), "fahne_gruen");
  assert.equal(bannerOf(s, CLAN0 + 1), "fahne_rot");
  assert.equal(bannerOf(s, CLAN0 + 2), "fahne_weiss");
  assert.equal(bannerOf(s, CLAN0 + 3), "fahne_schwarz");
  assert.equal(bannerOf(s, WORLD_OWNER), "fahne_gruen");
  const v = { ...s, versus: {} } as unknown as State;
  assert.equal(bannerOf(v, 0), "fahne_mp_red");
  assert.equal(bannerOf(v, 1), "fahne_mp_blue");
});

test("an older game's things get their owners once on loading", () => {
  const s = scene();
  const g = mine(s)[0];
  const clanFire = { ...s.buildings[0], id: 99200, owner: CLAN0, x: s.w - 8, y: s.h - 4 };
  s.buildings.push(clanFire);
  const atClan = addItem(s, "Grillpilz", clanFire.y * s.w + clanFire.x);
  g.inv = [{ id: 99300, kind: "Pilzhut" }];
  delete s.healed;
  const up = rules.upgrade!(JSON.parse(JSON.stringify(s))) as unknown as State;
  assert.equal(up.items.find((i) => i.id === atClan.id)!.owner, CLAN0);
  assert.equal(up.gnomes.find((x) => x.id === g.id)!.inv[0].owner, 0);
  assert.ok(up.healed?.owners);
});

/** A colony at work with nothing else to do: all fed and rested, no caps or stems about. */
function atWork(s: State) {
  for (const x of s.gnomes) Object.assign(x, { nutrition: 1, alertness: 1, shift: { start: 0, len: CLOCK.hours }, job: null, path: [], told: false, auto: true });
  s.items = s.items.filter((i) => !FOOD.includes(i.kind) && i.kind !== "Pilzhut" && i.kind !== "Pilzstamm");
  s.players[0].marks = [];
}

test("a player's marks are its side's, and a farm's mushrooms its owner's: another side's gnomes leave them", () => {
  const s = scene();
  atWork(s);
  const g = mine(s)[0];
  for (const m of s.mushrooms) m.age = 1;
  const m = s.mushrooms[0];
  // Marked by the clan (its AI fells what is in its way): the colony's gnomes don't fell a young one for it.
  Object.assign(m, { fell: true, fellBy: CLAN0 });
  assert.equal(decide(s, g), null);
  m.fellBy = 0;
  assert.deepEqual(decide(s, g), { j: "fell", mushroom: m.id });
  // Grown on the clan's farm: the clan's (its parts would be too); a wild one anybody's.
  Object.assign(m, { fell: false, fellBy: undefined, age: 3 });
  const farm = { ...s.buildings[0], id: 99400, kind: "Farm" as const, owner: CLAN0 };
  s.buildings.push(farm);
  m.farm = farm.id;
  assert.equal(decide(s, g), null);
  m.farm = undefined;
  assert.deepEqual(decide(s, g), { j: "fell", mushroom: m.id });
  // A creature the clan hunts is the clan's to hunt.
  const c = s.creatures[0];
  if (c) {
    rules.apply(s as never, CLAN0 as never, { c: "attack", creature: c.id } as never);
    assert.equal(c.huntedBy, CLAN0);
  }
});

test("wood wanted at a workplace is felled for before the dig marks (evt_autoprod_harvest, as the boulder's stone)", () => {
  // The computer's colony dug on for minutes beside the chopping block's box waiting for its stems (2026-12-03).
  const s = scene();
  atWork(s);
  const g = mine(s)[0];
  const fire = s.buildings.find((b) => b.kind === "Feuerstelle" && b.owner === 0)!;
  rules.apply(s as never, 0, { c: "order", building: fire.id, item: "Zelt", count: 1 } as never);
  assert.ok((missing(s, fire).Pilzstamm ?? 0) > 0);
  const [gx, gy] = [g.at % s.w, Math.floor(g.at / s.w)];
  const mark = [1, 2, 3, 4, 5].flatMap((d) => [at(s, gx + d, gy), at(s, gx - d, gy), at(s, gx, gy + d)]).find((t) => markable(s, t) && diggable(s, t));
  assert.ok(mark !== undefined);
  s.players[0].marks = [mark!];
  assert.equal(decide(s, g)?.j, "fell");
});
