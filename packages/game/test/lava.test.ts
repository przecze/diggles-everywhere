// The lava world's machinery (Lavawelt.tcl): the flamethrowers, fire on a gnome, lava at its feet, the lava doors, the
// cathedral's riddle and its pumps, the anvil's valve; the lava brood's salto over a gap; the dragon mother's own
// story; the fog lifters coupled by name or asleep.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BROOD, BURN, TICKS_PER_S } from "../src/jungle/data.ts";
import { hurtCreature } from "../src/jungle/creatures.ts";
import { FOG, fogTick, wakeLifts } from "../src/jungle/fog.ts";
import { LAVA, lavaSwitch, lavaTick, placeLava, riddlePress, setPumpHeight } from "../src/jungle/lava.ts";
import { rules } from "../src/jungle/rules.ts";
import { type Gnome, type State, at, burn, placeObjects } from "../src/jungle/state.ts";
import { FLUID, fillAt, lavaAt, newWater } from "../src/jungle/water.ts";
import { TILE } from "../src/world/level.ts";

/** The camp's floor row (the scene's open box is x 8..39, rows 0..10). */
const FLOOR = 10;
const scene = (id = "item:Stein") => rules.create(rules.scenes!.find((x) => x.id === id)!.setup as never) as State;
const tick = (s: State, n: number) => {
  const ev: { e: string; why?: string }[] = [];
  for (let k = 0; k < n; k++) ev.push(...((rules.tick!(s) as never[]) ?? []));
  return ev;
};
const give = (s: State, c: unknown) => (rules.validate(s, 0, c as never), rules.apply(s, 0, c as never));
/** One gnome of ours, told nothing, standing at x on the camp's floor; the others gone. */
function one(s: State, x: number): Gnome {
  s.gnomes = s.gnomes.filter((g) => g.owner === 0).slice(0, 1);
  const g = s.gnomes[0];
  Object.assign(g, { auto: false, at: at(s, x, FLOOR), dx: 0.5, path: [], job: null, hp: 1, nutrition: 1, alertness: 1 });
  return g;
}
/** The open tiles of a box carved out of the rock. */
const carve = (s: State, x0: number, x1: number, y0: number, y1: number) => {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) s.tiles[at(s, x, y)] = TILE.OPEN;
};

test("a flamethrower burns on its times (on 2 s, off 1 s, as its script counts them); water a tile to its left quenches it", () => {
  const s = scene();
  const g = one(s, 21);
  // Its nozzle half a tile over the floor, its flames 2 to its right and 1.2 down: the gnome's feet at 21.5, 11.
  assert.ok(placeLava(s, { cls: "FlammenwerferK", x: 20, y: 10.5, flame: { dir: "right", on: 2, off: 1 } }));
  const f = s.story.lava!.flamers![0];
  const burned: number[] = [];
  // (A second in its flames: its 0.015 off, and alight.)
  const second = (sec: number) => {
    s.tick = sec * TICKS_PER_S;
    const hp = g.hp;
    lavaTick(s, []);
    if (g.hp < hp) burned.push(sec);
  };
  for (let sec = 1; sec <= 8; sec++) second(sec);
  // (Its counter goes over its time before it turns: on at 1, 2; off at 3, 4; on again at 5, 6, 7; off at 8.)
  assert.deepEqual(burned, [1, 2, 5, 6, 7]);
  assert.ok(g.burning !== undefined, "set alight");
  assert.ok(Math.abs(1 - g.hp - 5 * LAVA.flame.hurt) < 1e-9, "0.015 a second in its flames");
  // Out of its box (3 to its right): nothing.
  g.at = at(s, 23, FLOOR);
  g.dx = 0.5;
  burned.length = 0;
  for (let sec = 9; sec <= 12; sec++) second(sec);
  assert.equal(burned.length, 0);
  // Water standing a tile to its left (lava_checkpos: pos - 1 on either side): quenched, no flames to draw.
  g.at = at(s, 21, FLOOR);
  s.water = newWater();
  s.water.cells[at(s, 19, 10)] = 1;
  for (let sec = 13; sec <= 20; sec++) second(sec);
  assert.equal(burned.length, 0);
  assert.equal(f.lit, undefined);
});

test("a gnome alight burns 3 s at 0.1 a second and goes out; fluid at its knees puts it out; burned to death is a death by fire", () => {
  const s = scene();
  const g = one(s, 20);
  s.tick = 1000;
  burn(s, g);
  const t0 = g.burning!;
  assert.equal(t0, s.tick + BURN.time * TICKS_PER_S);
  burn(s, g);
  assert.equal(g.burning, t0, "alight already: no longer for a second flame");
  const hp = g.hp;
  tick(s, BURN.time * TICKS_PER_S + 5);
  assert.equal(g.burning, undefined, "out by itself");
  assert.ok(Math.abs(hp - g.hp - BURN.time * BURN.hurt) < 0.005, `3 s at 0.1: ${hp - g.hp}`);
  // Down to its last: it burns to death, and the death says so.
  g.hp = 0.15;
  burn(s, g);
  const ev = tick(s, BURN.time * TICKS_PER_S);
  assert.equal(ev.find((e) => e.e === "died")?.why, "fire");
});

test("lava at a gnome's feet takes 0.05 a second off it; water there takes nothing", () => {
  for (const medium of [3, 1] as const) {
    const s = scene();
    const g = one(s, 20);
    s.water = newWater();
    // The whole floor row under the surface (nowhere to flow off to).
    for (let x = 8; x <= 39; x++) {
      s.water.cells[at(s, x, FLOOR)] = 1;
      if (medium === 3) (s.water.media ??= {})[at(s, x, FLOOR)] = 3;
    }
    assert.equal(lavaAt(s, 20, FLOOR + 0.9), medium === 3);
    const hp = g.hp;
    tick(s, 3 * TICKS_PER_S);
    // (Water up to its head runs its air down, not its life, in 3 s.)
    if (medium === 3) assert.ok(Math.abs(hp - g.hp - 3 * FLUID.lava) < 0.005, `lava: ${hp - g.hp}`);
    else assert.ok(hp - g.hp < 0.005, `water: ${hp - g.hp}`);
  }
});

test("a lava door: a gnome told to open it kicks or presses it open, it stands open 3 s and shuts; with lava beside it the gnome shrugs", () => {
  const s = scene();
  const g = one(s, 16);
  placeObjects(s, [{ cls: "Tuer_LavaK", x: 24.5, y: FLOOR + 0.95, z: 7, rot: 0 } as never]);
  const d = s.doors!.find((x) => x.cls === "Tuer_LavaK")!;
  assert.equal(d.at, at(s, 24, FLOOR));
  give(s, { c: "tell", gnomes: [g.id], act: "open", x: 0, y: 0, target: d.id });
  assert.equal(g.job?.j, "door");
  let t = 0;
  while (!d.open && t++ < 400) tick(s, 1);
  assert.ok(d.open, "opened");
  assert.equal(g.at, at(s, 23, FLOOR), "from its own side, beside it");
  const opened = s.tick;
  while (d.open && t++ < 400) tick(s, 1);
  assert.equal(s.tick - opened, LAVA.door.open * TICKS_PER_S, "shut again 3 s on");
  // Lava a tile to its right, half a tile up: it won't open.
  s.water = newWater();
  for (let x = 25; x <= 39; x++) (s.water.cells[at(s, x, FLOOR)] = 1), ((s.water.media ??= {})[at(s, x, FLOOR)] = 3);
  s.water.stoppers.push({ x0: 24.9, y0: 0, x1: 25, y1: 11, perm: 0 });
  give(s, { c: "tell", gnomes: [g.id], act: "open", x: 0, y: 0, target: d.id });
  let shrugged = false;
  const job = (): string | undefined => g.job?.j;
  for (t = 0; t < 200 && g.job; t++) tick(s, 1), (shrugged ||= job() === "shrug");
  assert.ok(shrugged, "a shake of the head");
  assert.equal(d.open, false);
});

/** The cathedral: its controller, four pumps over four shafts (the farthest the first), four arrows, the valves. */
function cathedral() {
  const s = scene();
  // Four shafts under the camp, x 30, 32, 34, 36, from row 11 down to row 24.
  for (const x of [30, 32, 34, 36]) carve(s, x, x, FLOOR + 1, 24);
  placeLava(s, { cls: "LavaControlerK", x: 20, y: 9 });
  for (const x of [36.5, 34.5, 32.5, 30.5]) placeLava(s, { cls: "LavaPumpeK", x, y: 25 });
  for (const x of [21, 22, 23, 24]) placeLava(s, { cls: "Lava_DisplayK", x, y: 8, z: 5 });
  const L = s.story.lava!;
  s.tick = TICKS_PER_S;
  lavaTick(s, []);
  return { s, L };
}

test("the cathedral's riddle drives its four nearest pumps and arrows; a button moves two levels opposite ways within 0..4; the valve ends it", () => {
  const { s, L } = cathedral();
  const r = L.riddle!;
  // pump1 is the farthest of the four, pump4 the nearest.
  assert.deepEqual(r.pumps!.map((k) => L.pumps![k].x), [36.5, 34.5, 32.5, 30.5]);
  assert.deepEqual(r.arrows!.map((k) => L.arrows![k].x), [21, 22, 23, 24]);
  const heights = () => r.pumps!.map((k) => L.pumps![k].height);
  const H = LAVA.riddle.heights;
  assert.deepEqual(r.levels, [2, 1, 3, 2]);
  assert.deepEqual(heights(), [H[2], H[1], H[3], H[2]]);
  assert.deepEqual(L.arrows!.map((a) => a.dir), ["up", "up", "up", "up"], "each up from its first 3");
  // The arrows rest again 4 s on.
  for (let k = 1; k <= LAVA.riddle.arrow * TICKS_PER_S; k++) (s.tick = TICKS_PER_S + k), lavaTick(s, []);
  assert.deepEqual(L.arrows!.map((a) => a.dir), [undefined, undefined, undefined, undefined]);
  riddlePress(s, 1);
  assert.deepEqual(r.levels, [1, 1, 4, 2], "1: A down, C up");
  assert.deepEqual(L.arrows!.map((a) => a.dir), ["down", undefined, "up", undefined]);
  riddlePress(s, 1);
  assert.deepEqual(r.levels, [1, 1, 4, 2], "C at the top: nothing");
  riddlePress(s, 2);
  riddlePress(s, 2);
  assert.deepEqual(r.levels, [1, 3, 4, 0], "2: B up, D down, twice");
  riddlePress(s, 2);
  assert.deepEqual(r.levels, [1, 3, 4, 0], "D at the bottom: nothing");
  riddlePress(s, 4);
  riddlePress(s, 3);
  assert.deepEqual(r.levels, [2, 2, 3, 1], "4: D up, B down; 3: A up, C down");
  assert.deepEqual(heights(), [H[2], H[2], H[3], H[1]]);
  // The valve at the top (Schalter_knopf_lava_6): every shaft down to the lowest, its arrows down, the buttons dead.
  placeObjects(s, [{ cls: "Schalter_knopf_lava_6", x: 25.5, y: FLOOR + 0.95, z: 5 } as never]);
  lavaSwitch(s, s.switches!.find((w) => w.cls === "Schalter_knopf_lava_6")!);
  assert.ok(r.off);
  assert.deepEqual(heights(), [H[0], H[0], H[0], H[0]]);
  assert.deepEqual(L.arrows!.map((a) => a.dir), ["down", "down", "down", "down"]);
  riddlePress(s, 1);
  assert.deepEqual(r.levels, [2, 2, 3, 1], "shut down: the buttons do nothing");
});

test("a gnome told to press a riddle button presses it: the rules hand it to the riddle", () => {
  const { s, L } = cathedral();
  const g = one(s, 18);
  placeObjects(s, [{ cls: "Schalter_knopf_lava_1", x: 26.5, y: FLOOR + 0.95, z: 5 } as never]);
  const sw = s.switches!.find((w) => w.cls === "Schalter_knopf_lava_1")!;
  give(s, { c: "tell", gnomes: [g.id], act: "switch", x: 0, y: 0, target: sw.id });
  for (let t = 0; t < 400 && L.riddle!.levels[0] === 2; t++) tick(s, 1);
  assert.deepEqual(L.riddle!.levels, [1, 1, 4, 2]);
  assert.equal(sw.on, false, "it springs back by itself");
});

test("a pump pours lava-water up its shaft to its level's row and holds it there; lowered, what stands over the new level drains", () => {
  const { s, L } = cathedral();
  // The nearest pump (x 30.5, its riddle level 2: 15.5 over its place at 25) alone: the level row 25 - 0.5 - 3 = 21.
  const k = L.pumps!.findIndex((p) => p.x === 30.5);
  L.riddle = undefined;
  setPumpHeight(s, k, 3);
  for (let t = 0; t < 3000; t++) rules.tick!(s);
  const wet = (y: number) => fillAt(s, 30, y);
  assert.ok(lavaAt(s, 30, 24.5) && wet(24) > 0.9 && wet(22) > 0.9, `the shaft's bottom full: ${[24, 23, 22, 21].map(wet)}`);
  assert.ok(wet(21) > 0.3, `up to the middle of row 21: ${wet(21)}`);
  assert.ok(wet(19) < 0.01 && wet(18) < 0.01, `nothing over it: ${[20, 19, 18].map(wet)}`);
  // Lowered to 1.5: the level row 23; rows 21 and 22 run dry through the drain over the bar.
  setPumpHeight(s, k, 1.5);
  for (let t = 0; t < 3000; t++) rules.tick!(s);
  assert.ok(wet(21) < 0.05 && wet(22) < 0.05, `drained: ${[21, 22].map(wet)}`);
  assert.ok(wet(24) > 0.9, "the bottom stays");
});

test("the anvil's valve raises its pump to 30 and readies the anvil (LavaReady)", () => {
  const s = scene();
  placeLava(s, { cls: "LavaPumpeK", x: 30.5, y: 25 });
  placeLava(s, { cls: "Amboss", x: 26, y: FLOOR + 1, z: 5 });
  placeObjects(s, [{ cls: "Schalter_knopf_lava_5", x: 28.5, y: FLOOR + 0.95, z: 5 } as never]);
  const L = s.story.lava!;
  assert.equal(L.anvil!.ready, undefined);
  lavaSwitch(s, s.switches!.find((w) => w.cls === "Schalter_knopf_lava_5")!);
  assert.equal(L.pumps![0].height, LAVA.valve.height);
  assert.equal(L.anvil!.ready, true);
});

test("a lava brood leaps a gap it can't walk (its salto: fight_jump over 1 to 3 across), and lands on the far side for its foe", () => {
  const s = scene("creature:Lavabrut");
  const g = s.gnomes.find((x) => x.owner === 0)!;
  const c = s.creatures.find((x) => x.kind === "Lavabrut")!;
  const pit = (i: number) => (i % s.w) >= 30 && (i % s.w) <= 31;
  assert.ok(s.tiles[at(s, 30, FLOOR + 1)] === TILE.OPEN, "the scene's pit");
  let leapt = false;
  for (let t = 0; t < 3000 && c.at % s.w >= 30; t++) {
    rules.tick!(s);
    leapt ||= c.gait === "leap";
    assert.ok(!pit(c.at) || Math.floor(c.at / s.w) === FLOOR || c.gait === "leap", "never down in the pit");
    if (!s.creatures.includes(c)) break;
  }
  assert.ok(leapt, "a salto");
  assert.ok(c.at % s.w < 30, `over the gap: at ${c.at % s.w}`);
  assert.ok(g.hp <= 1);
  assert.equal(BROOD.leap.across, 3);
});

test("the dragon mother is the dragon in her own story: her blows and death set her events, never the metal dragon's", () => {
  const s = scene();
  const g = one(s, 16);
  placeObjects(s, [{ cls: "Drache", x: 22.5, y: FLOOR + 0.95, z: 2, mama: true } as never]);
  const c = s.creatures.find((x) => x.kind === "Drache")!;
  assert.equal(c.mama, true);
  assert.equal(s.story.dragon, undefined, "not the metal world's sleeping dragon");
  hurtCreature(s, c, 0.5, g.id);
  tick(s, 2);
  assert.ok(s.story.events?.includes("Drachenmama_angegriffen"));
  assert.ok(!s.story.events?.includes("Drache_angegriffen"));
  hurtCreature(s, c, 1000, g.id);
  assert.ok(s.story.events?.includes("Drachenmama_tot"));
  assert.ok(!s.story.events?.includes("Drache_tot"));
});

test("fog lifters: one coupled by name lights with the other's finds and goes out with it; one asleep looks only once woken", () => {
  const s = scene();
  const g = one(s, 20);
  const box = { pre: 0, xr: 3, yr: 3, sight: 1, repeat: -1 };
  s.story.lifts = [
    { x: 20.5, y: 10.5, ...box, name: "Kathedrale" },
    { x: 80, y: 40, ...box, link: "Kathedrale" },
    { x: 20.5, y: 10.5, ...box, name: "fav001", asleep: true },
  ];
  const [own, coupled, asleep] = s.story.lifts;
  s.tick = FOG.lift * 10;
  fogTick(s);
  assert.equal(own.lit, 0);
  assert.equal(coupled.lit, 0, "lit with its master's find");
  assert.equal(asleep.lit, undefined, "asleep");
  wakeLifts(s, "fav001");
  s.tick += FOG.lift;
  fogTick(s);
  assert.equal(asleep.lit, 0, "woken by the story");
  g.at = at(s, 35, FLOOR);
  s.tick += FOG.lift;
  fogTick(s);
  assert.equal(own.lit, undefined);
  assert.equal(coupled.lit, undefined, "out with it");
});
