// Regression tests for the owner's notes of 2026-11-17 evening and 2026-11-19 (cluster "gnome orders, jobs and free time"):
// an order takes a thing another meant to get, a group digs one face, several gnomes share a workplace, the gears'
// helmet only in working time, stairs walked, leisure keeps off things beside a monster.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CLOCK, DIG } from "../src/jungle/data.ts";
import { rules, wantedHat } from "../src/jungle/rules.ts";
import { type Gnome, type State, addCreature, addItem, working } from "../src/jungle/state.ts";
import { route, stair, stepTicks, surface } from "../src/jungle/world.ts";
import { decide } from "../src/jungle/brain.ts";

const scene = (id = "item:Stein") => rules.create(rules.scenes!.find((x) => x.id === id)!.setup as never) as State;
const mine = (s: State) => s.gnomes.filter((g) => g.owner === 0 && !g.baby);
const give = (s: State, c: unknown) => (rules.validate(s, 0, c as never), rules.apply(s, 0, c as never));
const xy = (s: State, i: number) => [i % s.w, Math.floor(i / s.w)];

test("an order to fell takes the mushroom over from a gnome that meant to fell it by itself (Marit, 11-17 21:37)", () => {
  const s = scene("item:Pilzstamm");
  const [a, b] = mine(s);
  const m = s.mushrooms.find((x) => x.age > 0)!;
  // b is on its way to fell it by itself.
  b.job = { j: "fell", mushroom: m.id };
  m.claim = b.id;
  give(s, { c: "tell", gnomes: [a.id], act: "fell", x: 0, y: 0, target: m.id });
  assert.equal(a.job?.j, "fell", `the ordered one fells it, not only walks there: ${JSON.stringify(a.job)}`);
  assert.equal(m.claim, a.id);
  assert.equal(b.lost, m.id, "the other comes too late");
  for (let t = 0; t < 3000 && m.age > 0; t++) rules.tick(s);
  assert.equal(m.age, 0, "and it is felled");
});

test("a fixed workplace is the gnome's: two may share one, the same Alt-click frees it (campfire, 11-17 16:32)", () => {
  const s = scene("item:Grillpilz");
  const fire = s.buildings.find((b) => b.kind === "Feuerstelle" && b.owner === 0)!;
  const [a, b] = mine(s);
  give(s, { c: "assign", gnome: a.id, building: fire.id });
  give(s, { c: "assign", gnome: b.id, building: fire.id });
  assert.equal(a.prefer, fire.id);
  assert.equal(b.prefer, fire.id);
  give(s, { c: "assign", gnome: a.id, building: fire.id });
  assert.equal(a.prefer, 0);
  assert.equal(b.prefer, fire.id);
  // A game from before: the building's one gnome becomes that gnome's preference.
  const old = JSON.parse(JSON.stringify(s)) as State;
  for (const g of old.gnomes) delete g.prefer;
  (old.buildings.find((x) => x.id === fire.id) as unknown as { assigned: number }).assigned = a.id;
  const up = (rules as unknown as { upgrade: (s: unknown) => State }).upgrade(old);
  assert.equal(up.gnomes.find((g) => g.id === a.id)!.prefer, fire.id);
  assert.ok(!("assigned" in up.buildings.find((x) => x.id === fire.id)!));
});

test("gears off: the helmet in working time only, bareheaded at leisure (11-19 22:01, z_work_states.tcl work_idle)", () => {
  const s = scene();
  const g = mine(s)[0];
  g.auto = false;
  g.job = null;
  g.shift = { start: 0, len: CLOCK.hours };
  assert.ok(working(s, g));
  assert.match(String(wantedHat(s, g)), /kampf/);
  g.shift = { start: 0, len: 0 };
  assert.ok(!working(s, g));
  assert.equal(wantedHat(s, g), "");
});

test("a group sent to dig a tunnel's head all dig it (11-19 22:04: \"in original you could order larger group\")", () => {
  const s = scene();
  const gs = mine(s).slice(0, 4);
  const [gx, gy] = xy(s, gs[0].at);
  for (let y = gy - 3; y <= gy + 2; y++) for (let x = gx + 2; x < gx + 14; x++) s.tiles[y * s.w + x] = 1;
  for (const g of gs) Object.assign(g, { at: gy * s.w + gx, path: [], job: null, told: false, nutrition: 1, alertness: 1, shift: { start: 0, len: CLOCK.hours } });
  give(s, { c: "dig", x: gx + 2, y: gy - 1, w: 10, h: 2 });
  give(s, { c: "tell", gnomes: gs.map((g) => g.id), act: "dig", x: gx + 2, y: gy - 1 });
  let most = 0;
  for (let t = 0; t < 600; t++) {
    rules.tick(s);
    most = Math.max(most, gs.filter((g) => g.job?.j === "dig" && !g.path.length).length);
  }
  assert.ok(DIG.group >= 4 && most >= 3, `at most ${most} of the four at it`);
});

test("stairs are walked, not climbed (11-19 21:58)", () => {
  const s = scene();
  const g = mine(s)[0];
  const [gx, gy] = xy(s, g.at);
  // A floor, and a step up of three quarters of a tile two columns on: the lower tile's floor raised.
  for (let y = gy - 4; y <= gy + 2; y++) for (let x = gx; x < gx + 8; x++) s.tiles[y * s.w + x] = y > gy ? 1 : 0;
  for (let x = gx + 4; x < gx + 8; x++) s.tiles[gy * s.w + x] = 1;
  const low = gy * s.w + gx + 3, high = (gy - 1) * s.w + gx + 4;
  s.floor[low] = 6;
  assert.ok(Math.abs(surface(s, low) - surface(s, high)) < 1);
  assert.ok(stair(s, low, high) && stair(s, high, low));
  assert.equal(stepTicks(s, low, high), stepTicks(s, low, low - 1), "a step's pace is the walk's");
  const path = route(s, gy * s.w + gx, (i) => i === high + 2)!;
  assert.ok(path.includes(high) && !path.includes(low - s.w), `up the step, not over it: ${path.map((i) => xy(s, i).join(",")).join(" ")}`);
});

test("at leisure a gnome leaves food beside a monster alone (Rachel in the troll fortress, 11-19 22:12)", () => {
  const s = scene();
  const g = mine(s)[0];
  s.items = s.items.filter((i) => i.kind !== "Grillpilz" && i.kind !== "Grillhamster");
  g.inv = [];
  Object.assign(g, { nutrition: 0.05, shift: { start: 0, len: 0 }, job: null, agenda: undefined, rest: 0 });
  const [gx, gy] = xy(s, g.at);
  const near = [gx + 3, gx - 3].map((x) => gy * s.w + x).find((i) => s.tiles[i] === 0)!;
  const food = addItem(s, "Grillhamster", near);
  addCreature(s, "Troll", near);
  const j = decide(s, g) as Gnome["job"];
  assert.ok(!(j?.j === "eat" && j.item === food.id), `it goes for the troll's food: ${JSON.stringify(j)}`);
});

test("a natural cave is climbed only on its flat back wall: down from a shaft through its roof (the treasure room, 11-19 22:21, 11-21)", () => {
  const s = scene();
  const g = mine(s)[0];
  const [gx, gy] = xy(s, g.at);
  // A tunnel, a two-wide shaft from it down through rock into the middle of a wide natural cave six tiles tall: no
  // side wall under the shaft (hol_raetsel_001's room next to the treasure).
  const top = gy, cave = gy + 4, floor = gy + 9;
  for (let y = top - 2; y <= floor + 1; y++) for (let x = gx - 8; x <= gx + 8; x++) s.tiles[y * s.w + x] = 1;
  for (let x = gx - 8; x <= gx + 8; x++) s.tiles[top * s.w + x] = s.tiles[(top - 1) * s.w + x] = 0;
  for (let y = top + 1; y < cave; y++) for (const x of [gx, gx + 1]) s.tiles[y * s.w + x] = 0;
  s.wild = {};
  s.flat = {};
  for (let y = cave; y <= floor; y++) for (let x = gx - 5; x <= gx + 6; x++) (s.tiles[y * s.w + x] = 0), (s.wild[y * s.w + x] = 1);
  const goal = floor * s.w + gx - 4;
  // Its back wall deep everywhere: no holding on to it, in the open middle (the owner: "you are not allowed to hold on to the
  // back of the cave").
  assert.equal(route(s, g.at, (i) => i === goal), null, "climbed down a deep cave's back");
  // A flat piece of wall under the shaft, as the template's: climbed down.
  for (let y = cave; y <= floor; y++) for (const x of [gx, gx + 1]) s.flat[y * s.w + x] = 1;
  assert.ok(route(s, g.at, (i) => i === goal), "no way down the flat wall");
});

test("the riddle cave's flat wall under its two diggable tiles comes from the game files, an old save's too (renew)", async () => {
  const { readFileSync } = await import("node:fs");
  const { renew } = await import("../src/prepare.ts");
  // (The catalogs made from the game files, kept in the repo's game-assets/world.)
  const readGameFile = async (n: string) => {
    try {
      return new Uint8Array(readFileSync(new URL(`../../../game-assets/${n}`, import.meta.url)));
    } catch {
      return null;
    }
  };
  const raw = await readGameFile("world/urwald.json");
  assert.ok(raw, "no catalog");
  const cat = JSON.parse(new TextDecoder().decode(raw)) as { v: number; pieces: { n: string; w: number; fl?: number[] }[] };
  const p = cat.pieces.find((x) => x.n === "urw_unq_raetsel_001")!;
  for (let y = 25; y <= 29; y++) assert.ok(p.fl?.includes(y * p.w + 25) && p.fl?.includes(y * p.w + 26), `row ${y} not flat`);
  // An old save's catalog: no `fl`, v 1.
  const old = { catalog: { ...cat, v: 1, pieces: cat.pieces.map(({ fl: _, ...rest }) => rest) } };
  const up = await renew(old, readGameFile);
  // (Up to the files' own version: an old save goes all the way, its things from the templates as they stand now.)
  assert.equal(up.catalog.v, cat.v);
  assert.deepEqual((up.catalog.pieces.find((x) => x.n === p.n) as { fl?: number[] }).fl, p.fl);
});

// The owner 2026-11-21 23:56: "a whole huge group of them run through my camp" (every load gave the Peacers' camp to the
// whole village, which then marched up to it), and "my dwarves were just swarm around it" (an attack ordered on a
// gnome that walked on never landed a blow).
{
  const { rules: R } = await import("../src/jungle/rules.ts");
  const { CLAN0: C0, addGnome: add, at: tile } = await import("../src/jungle/state.ts");
  type St = import("../src/jungle/state.ts").State;
  const fresh = () => R.create(R.scenes!.find((x) => x.id === "item:Stein")!.setup as never) as St;
  const building = (s: St, x: number) => s.buildings.push({ id: s.nextId++, owner: C0, kind: "Feuerstelle", x, y: 10, w: 2, built: true, progress: 0, box: 0, pack: false, have: {}, slots: {}, order: null, work: 0, worker: 0, sleeper: 0 });
  const peacers = () => {
    const s = fresh();
    s.clans[0] = { name: "Voodoo", controller: "ai", marks: [], known: [] };
    s.story.played.push("ErsterKontakt");
    // (The camp is the clan's highest building: one row up.)
    building(s, 9);
    s.buildings[s.buildings.length - 1].y = 9;
    building(s, 36);
    return { s, met: add(s, C0, tile(s, 10, 10)), villagers: [add(s, C0, tile(s, 35, 10)), add(s, C0, tile(s, 37, 10))] };
  };

  test("a load gives the Peacers' camp only to who is at it, and sends a village that was marched to it home", () => {
    const { s, met, villagers } = peacers();
    const camp = tile(s, 9, 9);
    R.upgrade!(s as never);
    assert.equal(met.camp, camp);
    assert.ok(villagers.every((g) => g.camp === undefined), "the village keeps no camp");
    // A game the old load has been at: all of them the camp's, the village on its way up.
    delete s.healed!.camp;
    met.camp = camp;
    for (const g of villagers) (g.camp = camp), (g.job = { j: "walk", to: camp });
    R.upgrade!(s as never);
    assert.equal(met.camp, camp);
    for (const g of villagers) {
      assert.equal(g.camp, undefined);
      assert.deepEqual(g.job, { j: "walk", to: tile(s, 36, 10) });
    }
  });

  test("an attack ordered on a clan's gnome that walks on stops it, and the blows land", () => {
    const { s, villagers } = peacers();
    const foe = villagers[0];
    foe.at = tile(s, 22, 10);
    foe.job = { j: "walk", to: tile(s, 38, 10) };
    const mine = s.gnomes.filter((g) => g.owner === 0).map((g) => g.id);
    const cmd = { c: "tell", gnomes: mine, act: "attack", x: 0, y: 0, target: foe.id } as const;
    R.validate(s, 0, cmd as never);
    R.apply(s, 0, cmd as never);
    for (let k = 0; k < 600 && foe.hp >= 1; k++) R.tick!(s);
    assert.ok(foe.hp < 1, `struck: ${foe.hp} at ${foe.at % s.w}`);
    assert.ok(s.players[0].war?.includes(C0), "and that is war");
  });
}
