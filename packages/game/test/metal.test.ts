// The metal world's own rules beside its scenes (metal.ts; Krake.tcl, drache.tcl, Trigger_Schwefel.tcl, wasser.tcl
// Sulfur, z_events.tcl): the octopus beaten with weapons, the dragon struck, the broken bridge, sulphur.
import assert from "node:assert/strict";
import { test } from "node:test";
import { hurtCreature } from "../src/jungle/creatures.ts";
import { ELEVATOR, steamTick } from "../src/jungle/data.ts";
import { METAL, babyFire, bridgeBars, setBridge } from "../src/jungle/metal.ts";
import { rules } from "../src/jungle/rules.ts";
import { type State, addCreature, addItem, at } from "../src/jungle/state.ts";
import { FLUID, addSource, sulphurAt } from "../src/jungle/water.ts";
import { passable, reach } from "../src/jungle/world.ts";
import { TILE } from "../src/world/level.ts";

const scene = (id = "item:Stein") => rules.create(rules.scenes!.find((x) => x.id === id)!.setup as never) as State;
const FLOOR = 10;
const run = (s: State, n: number) => {
  for (let k = 0; k < n; k++) rules.tick!(s);
};

test("the octopus beaten with weapons ends as under the chandelier: swf_121, then the chest gives the ring", () => {
  const s = scene("story:swf_131");
  const k = s.creatures.find((c) => c.kind === "Krake")!;
  hurtCreature(s, k, 99, s.gnomes[0].id);
  assert.ok(!s.creatures.some((c) => c.kind === "Krake"));
  assert.equal(s.story.krake?.by, "blows");
  s.gnomes[0].at = at(s, 36, FLOOR);
  run(s, 60);
  assert.deepEqual(s.story.played.filter((x) => x.startsWith("swf_1")), ["swf_121", "swf_131"]);
  assert.ok(s.gnomes[0].inv.some((h) => h.kind === "Ring_Des_Wassers"));
});

test("the octopus never leaves its place and strikes who stands by it", () => {
  const s = scene("story:swf_131");
  const k = s.creatures.find((c) => c.kind === "Krake")!;
  const home = k.at;
  const g = s.gnomes[0];
  g.at = at(s, 36, FLOOR);
  run(s, 300);
  assert.equal(k.at, home);
  assert.ok(g.hp < 1, `struck: ${g.hp}`);
});

test("the dragon struck is angry: its story's triggers go, it strikes back and never asks to be dug out", () => {
  const s = scene("story:swf_071");
  const d = s.creatures.find((c) => c.kind === "Drache")!;
  const g = s.gnomes[0];
  g.at = at(s, 32, FLOOR);
  hurtCreature(s, d, 0.5, g.id);
  run(s, 200);
  assert.ok(s.story.events?.includes("Drache_angegriffen"));
  assert.equal(s.story.dragon?.state, "angry");
  assert.ok(!s.story.triggers.some((t) => /drache|Swf_073|Pumpitup/.test(t.kind)), s.story.triggers.map((t) => t.kind).join(" "));
  assert.ok(g.hp < 1, `struck back: ${g.hp}`);
  assert.ok(!s.story.played.includes("swf_085"));
});

test("the broken bridge bars the way over the pit; mended it carries", () => {
  const s = scene("story:swf_703");
  const from = s.gnomes[0].at;
  const over = at(s, 35, FLOOR);
  // (The scene has a dry pit three deep under a deck of rock, open air above; the cave has sulphur and rock. The way
  // asked for is over the deck.)
  const deck = (s: State, i: number) => passable(s, i) && Math.abs(Math.floor(i / s.w) - FLOOR) <= 1;
  assert.ok(bridgeBars(s, at(s, 29, FLOOR)));
  assert.ok(!bridgeBars(s, at(s, 24, FLOOR)), "the firm ground at its end, inside the box, is not barred");
  assert.ok(!reach(s, from, Infinity, deck).has(over), "no way over the broken bridge");
  setBridge(s, true);
  assert.ok(!bridgeBars(s, at(s, 29, FLOOR)));
  assert.ok(reach(s, from, Infinity, deck).has(over), "a way over the mended bridge");
  setBridge(s, false);
  assert.ok(!reach(s, from, Infinity, deck).has(over), "fallen again");
  // A game from before 2026-12-02, its deck hollow in our map: mended, the deck's row gets a floor; fallen, none.
  for (let x = 26; x <= 32; x++) s.tiles[at(s, x, FLOOR + 1)] = TILE.OPEN;
  assert.ok(!reach(s, from, Infinity, deck).has(over), "the hollow deck, broken");
  setBridge(s, true);
  assert.ok(reach(s, from, Infinity, deck).has(over), "the hollow deck, mended");
  setBridge(s, false);
  assert.ok(!reach(s, from, Infinity, deck).has(over), "the hollow deck, fallen");
});

test("sulphur pours as its own fluid and takes the life of a gnome whose head is in it", () => {
  const s = scene();
  const x = 30;
  for (let y = FLOOR + 1; y <= FLOOR + 3; y++) for (let k = x; k <= x + 2; k++) s.tiles[at(s, k, y)] = TILE.OPEN;
  addSource(s, "Sulfur", x + 1.5, FLOOR + 2, { vpf: 10, volume: 400 });
  run(s, 400);
  assert.ok(sulphurAt(s, x + 1.5, FLOOR + 3.5), "sulphur in the pit");
  const g = s.gnomes[0];
  g.at = at(s, x + 1, FLOOR + 3);
  g.job = null as never;
  const before = g.hp;
  run(s, 30);
  assert.ok(g.hp <= before - FLUID.sulphur, `life ${before} -> ${g.hp}`);
  assert.ok(!g.drowning, "it is the sulphur, not the want of air");
});

test("a dragon baby follows its clan and gets well as the original: 0.01 every 10 s, never past 1.0", () => {
  const s = scene();
  const b = addCreature(s, "Drachenbaby", at(s, 36, FLOOR), 0.5);
  assert.equal(b.hp, 1, "atr_Hitpoints 4.0 is kept within 0..1");
  b.hp = 0.5;
  run(s, 600);
  assert.ok(Math.abs(b.hp - 0.56) < 0.011, `heals: ${b.hp}`);
  assert.ok(s.gnomes.some((g) => Math.abs((g.at % s.w) - (b.at % s.w)) <= 6), `near its gnomes: ${b.at % s.w}`);
  b.hp = 1;
  run(s, 200);
  assert.equal(b.hp, 1);
});

test("struck, the dragon baby bites back until its foe is dead", () => {
  const s = scene();
  const b = addCreature(s, "Drachenbaby", at(s, 36, FLOOR), 0.5);
  const t = addCreature(s, "Troll", at(s, 38, FLOOR), 0.5);
  t.hp = 0.3;
  hurtCreature(s, b, 0.01, t.id);
  assert.equal(b.target, t.id);
  let bites = 0;
  for (let k = 0; k < 600 && s.creatures.includes(t); k++) {
    for (const e of rules.tick!(s) as { e: string; by?: number; target?: number }[]) if (e.e === "hit" && e.by === b.id && e.target === t.id) bites++;
  }
  assert.ok(bites > 0, "it never bit");
  assert.ok(!s.creatures.includes(t), `the troll lives on at ${t.hp}`);
  run(s, 30);
  assert.equal(b.target, 0, "back to its round");
});

test("the dragon baby's fire burns a stone away and sets the gnome at it alight", () => {
  const s = scene();
  const b = addCreature(s, "Drachenbaby", at(s, 36, FLOOR), 0.5);
  const stone = addItem(s, "Stein", at(s, 34, FLOOR), 0.5);
  const g = s.gnomes[0];
  g.at = stone.at;
  g.dx = 0.5;
  g.path = [];
  const [x, y] = [(b.at % s.w) + b.dx, Math.floor(b.at / s.w) + 0.5];
  assert.ok(babyFire(s, b, x, y, true));
  assert.equal(b.face, -1, "turned to it");
  const end = b.breath!.end!;
  while (s.tick < end) rules.tick!(s);
  rules.tick!(s);
  assert.ok(g.burning !== undefined, "the gnome at it burns");
  assert.ok(s.items.includes(stone), "the stone burns a second more");
  run(s, METAL.baby.fire.gone + 1);
  assert.ok(!s.items.includes(stone), "burnt away");
  assert.equal(b.breath, undefined);
  // Nothing within 4: no fire.
  assert.ok(!babyFire(s, b, x - 30, y, true));
});

test("the steam cabin goes by the engine's accelerating law: slow off the mark, faster the longer the shaft", () => {
  const ride = (n: number) => {
    let [y, v, t, top] = [0, 0, 0, 0];
    while (y !== n && t < 999) ([y, v] = steamTick(y, v, n)), t++, (top = Math.max(top, v));
    return { t, top };
  };
  // (the engine mode 1 with set_elevatorproperties 1000 1 0.2 0.4: 0.2 faster a tick, 0.4 slower, no top speed.)
  assert.equal(ride(1).t, 12);
  assert.ok(Math.abs(ride(1).top - 1.6) < 1e-9);
  assert.equal(ride(10).t, 39);
  assert.ok(ride(10).t < 10 * ELEVATOR.tile && ride(30).t < 30 * ELEVATOR.tile * 0.5, "a long shaft is where it wins");
  // Upwards the same, and it stops on its floor exactly.
  let [y, v] = [10, 0];
  for (let k = 0; k < 39; k++) [y, v] = steamTick(y, v, 0);
  assert.deepEqual([y, v], [0, 0]);
});
