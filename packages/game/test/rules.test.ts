import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "../src/index.ts";

const setup = { seed: 7, players: [{ name: "Ann", controller: "ai" as const }, { name: "Bob", controller: "ai" as const }] };

function play(ticks: number) {
  const s = rules.create(setup);
  for (let t = 0; t < ticks && !s.winners; t++) {
    if (t % rules.aiEvery === 0)
      for (let seat = 0; seat < s.players.length; seat++)
        for (const c of rules.ai(s, seat)) {
          rules.validate(s, seat, c);
          rules.apply(s, seat, c);
        }
    rules.tick(s);
  }
  return s;
}

test("the same seed plays the same game", () => {
  assert.deepEqual(play(1500), play(1500));
});

test("a computer colony builds its camp and nobody starves or soft-locks (half an hour)", () => {
  const s = play(18000);
  // The five of the start all alive (children born meanwhile come on top).
  assert.equal(s.gnomes.filter((g) => g.owner === 0 && g.mother === undefined).length, 5, rules.describe(s, 0));
  for (const kind of ["Feuerstelle", "Zelt"]) assert.ok(s.buildings.some((b) => b.owner === 0 && b.kind === kind && b.built), `${kind}: ${rules.describe(s, 0)}`);
  assert.ok(s.gnomes.every((g) => g.nutrition > 0.15 && g.alertness > 0.05), rules.describe(s, 0));
});

test("every content entry has a scene, and every scene proves its entry", () => {
  const ids = rules.content.flatMap((k) => k.entries.map((e) => `${k.id}:${e.id}`));
  assert.deepEqual(rules.scenes.map((s) => s.id).sort(), ids.sort());
  for (const scene of rules.scenes) {
    const s = rules.create(scene.setup);
    for (let t = 0; t <= scene.ticks; t++) {
      for (const step of scene.steps.filter((x) => x.at === t)) {
        rules.validate(s, step.seat, step.command);
        rules.apply(s, step.seat, step.command);
      }
      rules.tick(s);
    }
    assert.equal(scene.check(s), null, `${scene.id}: ${rules.describe(s, 0)}`);
  }
});

test("illegal commands are refused, not thrown as bugs", () => {
  const s = rules.create(setup);
  assert.throws(() => rules.validate(s, 0, { c: "unpack", item: -1, x: 3, y: 3 }), { name: "Refusal" });
  assert.throws(() => rules.validate(s, 0, { c: "dig", x: -1, y: 0 }), { name: "Refusal" });
});

test("gnomes under the sky line leave torches on the wall, 3 tiles or more apart (TUNNEL_TORCH_LIGHTING_RE §2-4)", () => {
  const s = rules.create(setup) as unknown as { level: { y0: number }; torches: number[]; w: number; gnomes: { at: number }[] };
  // The whole map under the sky line.
  s.level.y0 = 100;
  for (let t = 0; t < 64; t++) rules.tick(s as never);
  assert.ok(s.torches.length > 0, "no torch");
  for (const a of s.torches)
    for (const b of s.torches) if (a !== b) assert.ok((a % s.w - (b % s.w)) ** 2 + (Math.floor(a / s.w) - Math.floor(b / s.w)) ** 2 >= 10, `${a} and ${b} too close`);
  // Above the sky line: none.
  const sky = rules.create(setup) as unknown as { level: { y0: number }; torches: number[] };
  sky.level.y0 = -1000;
  for (let t = 0; t < 64; t++) rules.tick(sky as never);
  assert.equal(sky.torches.length, 0);
});

test("an old save without torches or barrels still plays (the owner's 11-08 21:01 crash)", () => {
  const s = rules.create(setup) as unknown as Record<string, unknown>;
  delete s.torches;
  delete s.barrels;
  const up = rules.upgrade!(JSON.parse(JSON.stringify(s)));
  for (let t = 0; t < 40; t++) rules.tick(up);
  assert.ok(Array.isArray((up as unknown as { torches: number[] }).torches));
});

test("a cave planned over a tunnel is dug deeper there too (the owner 11-08 18:18, 22:29)", () => {
  const scene = rules.scenes.find((x) => x.id === "action:cave")!;
  const s = rules.create(scene.setup) as unknown as { tiles: number[]; deep: number[]; players: { marks: number[]; caves?: number[] }[]; w: number };
  // Stage it, then open part of the cave's area beforehand: a tunnel already there.
  for (let t = 0; t <= 1; t++) {
    for (const step of scene.steps.filter((x) => x.at === t)) rules.apply(s as never, step.seat ?? 0, step.command);
    rules.tick(s as never);
  }
  const caves = s.players[0].caves ?? [];
  assert.ok(caves.length > 0, "no cave planned");
  // Every planned tile, open or not, is marked: the open ones to be dug deeper.
  for (const t of caves) assert.ok(s.players[0].marks.includes(t));
  for (let t = 0; t < 6000; t++) rules.tick(s as never);
  for (const t of caves) assert.ok(s.tiles[t] === 0 && s.deep.includes(t), `tile ${t} not dug deep`);
});

test("the story's sequences leave their music: the Gleipnir's cave theme over the whole jungle and as the primary", () => {
  const s = rules.create({ seed: 3, players: [{ name: "Ann", controller: "human" as const }] });
  const g = s.gnomes[0];
  s.story.triggers.push({ kind: "Trigger_Urw_006", at: g.at }, { kind: "Trigger_Gleipnir", at: g.at + 3 });
  s.tick = 900 * 10;
  for (let k = 0; k < 10; k++) rules.tick(s);
  assert.ok(s.story.played.includes("urw_3") && s.story.played.includes("urw_6a"), s.story.played.join());
  // (urw_3 leaves "start"; urw_6a after it `+changethemenow cave`, which is the primary from then on: the engine.)
  assert.equal(s.story.primary, "cave");
  const cave = s.story.music?.find((m) => m.theme === "cave");
  assert.ok(cave && cave.r === 1000, JSON.stringify(s.story.music));
  assert.equal(cave.x, (g.at + 3) % s.w + 0.5);
});

test("a clan answers thefts as std_ai.tcl's check_for_thieves: a warning, a second, then war; a box counts twice", async () => {
  const { clanAiTick, noteTheft, atWar } = await import("../src/jungle/clan.ts");
  const { CLAN0, addGnome } = await import("../src/jungle/state.ts");
  const s = rules.create({ seed: 3, players: [{ name: "Ann", controller: "human" as const }] });
  s.clans[0] = { name: "Voodoo", controller: "ai", marks: [], known: [] } as never;
  addGnome(s, CLAN0, s.gnomes[0].at + 20);
  const said: string[] = [];
  const tick = () => {
    for (const e of clanAiTick(s, CLAN0, () => {}, () => {})) if (e.e === "clan") said.push(e.msg);
  };
  for (let k = 0; k < 3; k++) noteTheft(s, CLAN0, 0, false, s.gnomes[0].at), tick();
  assert.deepEqual(said, ["Clanstealwarning", "Clanwarning1", "Clantoenemy"]);
  assert.ok(atWar(s, 0, CLAN0));
  // A box: the first theft warns, the second is war.
  const t = rules.create({ seed: 3, players: [{ name: "Ann", controller: "human" as const }] });
  t.clans[0] = { name: "Voodoo", controller: "ai", marks: [], known: [] } as never;
  addGnome(t, CLAN0, t.gnomes[0].at + 20);
  const boxed: string[] = [];
  for (let k = 0; k < 2; k++) {
    noteTheft(t, CLAN0, 0, true, t.gnomes[0].at);
    for (const e of clanAiTick(t, CLAN0, () => {}, () => {})) if (e.e === "clan") boxed.push(e.msg);
  }
  assert.deepEqual(boxed, ["Clanstealwarning", "Clantoenemy"]);
});

test("a clan's food eaten is a theft as a thing carried off is (beamto_inv, whatever it was taken for)", async () => {
  const { clanAi } = await import("../src/jungle/clan.ts");
  const { CLAN0, addGnome, addItem, xyOf } = await import("../src/jungle/state.ts");
  const s = rules.create({ seed: 3, players: [{ name: "Ann", controller: "human" as const }] });
  s.clans[0] = { name: "Voodoo", controller: "ai", marks: [], known: [] } as never;
  addGnome(s, CLAN0, s.gnomes[0].at + 20);
  const g = s.gnomes[0];
  g.nutrition = 0.2;
  const food = addItem(s, "Grillpilz", g.at, 0.5, CLAN0);
  const [x, y] = xyOf(s, g.at);
  rules.apply(s, 0, { c: "tell", gnomes: [g.id], act: "use", target: food.id, x, y } as never);
  for (let k = 0; k < 200 && s.items.includes(food); k++) rules.tick(s);
  assert.ok(!s.items.includes(food), "it never took the food");
  // (Heard: the theft waits for the clan's AI, or its AI answered it already.)
  const ai = clanAi(s.clans[0]!);
  assert.ok(ai.theft?.thief === 0 || (ai.stole[0] ?? 0) > 0, JSON.stringify({ theft: ai.theft, stole: ai.stole }));
});

test("a ladder stands at the foot of a shaft that opens into a tunnel (the owner 11-09 09:36)", async () => {
  const { placeable } = await import("../src/jungle/rules.ts");
  const { TILE } = await import("../src/world/level.ts");
  const s = rules.create(setup);
  const x = 10, top = 4, floor = 20;
  for (let y = 0; y <= floor + 1; y++) for (let i = 0; i < 20; i++) s.tiles[y * s.w + i] = TILE.EARTH;
  for (let y = top; y < floor - 1; y++) s.tiles[y * s.w + x] = TILE.OPEN; // the shaft, one wide
  for (let i = 2; i < 18; i++) s.tiles[(floor - 1) * s.w + i] = s.tiles[floor * s.w + i] = TILE.OPEN; // the tunnel, two high
  s.buildings = [];
  assert.equal(placeable(s, "Leiter", x, floor), null);
});

test("the grey fog keeps things as last seen, and a building's place is judged by that", async () => {
  const { fogTick, apparent, FOG } = await import("../src/jungle/fog.ts");
  const { placeable } = await import("../src/jungle/rules.ts");
  const s = rules.create({ seed: 1, players: [{ name: "You", controller: "human" as const }], scenario: "scene:action:walk" });
  const fog = () => s.players[0].fog!;
  const m = s.mushrooms.find((x) => x.age > 0 && fog()[x.at] >= FOG.seen)!;
  assert.ok(m, "a mushroom in sight");
  const x = m.at % s.w;
  const y = Math.floor(m.at / s.w);
  // Everyone leaves: the mushroom's tile fades to grey, and it is remembered as it stood.
  const gnomes = s.gnomes;
  s.gnomes = [];
  for (let k = 0; k < 40; k++) fogTick(s);
  assert.ok(fog()[m.at] > 0 && fog()[m.at] < FOG.seen, `grey (${fog()[m.at]})`);
  assert.ok(apparent(s, 0).mushrooms.some((g) => g.id === m.id));
  // Felled by someone else meanwhile: for the player it still stands there, in the way of a building.
  s.mushrooms = [];
  assert.ok(apparent(s, 0).mushrooms.some((g) => g.id === m.id && g.age === m.age));
  assert.equal(placeable(s, "Zelt", x, y, 0), "a mushroom is in the way");
  assert.notEqual(placeable(s, "Zelt", x, y), "a mushroom is in the way");
  // A gnome looks again: gone.
  s.gnomes = gnomes;
  for (const g of gnomes) (g.at = m.at), (g.path = []);
  fogTick(s);
  assert.ok(!apparent(s, 0).mushrooms.some((g) => g.id === m.id));
  assert.equal(s.players[0].memo!.mushrooms.some((g) => g.id === m.id), false);
});

test("a building's depth is picked: things further back or forward don't block, the front stays behind slab 13", async () => {
  const { placeable } = await import("../src/jungle/rules.ts");
  const { frontMost, BOX } = await import("../src/jungle/data.ts");
  const s = rules.create({ seed: 1, players: [{ name: "You", controller: "human" as const }], scenario: "scene:action:walk" });
  s.mushrooms = [];
  s.buildings = [];
  // A place that fits with no depth asked.
  let spot: [number, number] | null = null;
  for (let y = 0; y < s.h && !spot; y++) for (let x = 0; x < s.w && !spot; x++) if (!placeable(s, "Feuerstelle", x, y)) spot = [x, y];
  assert.ok(spot, "a place for a fireplace");
  const [x, y] = spot!;
  assert.equal(placeable(s, "Feuerstelle", x, y, undefined, undefined, frontMost("Feuerstelle") + 1), "too far to the front");
  assert.equal(placeable(s, "Feuerstelle", x, y, undefined, undefined, 2), "too far to the back");
  // A fireplace at the back; another on the same tiles blocks at its depth, not far enough in front of it.
  s.buildings.push({ id: 900, owner: 0, kind: "Feuerstelle", x, y, w: 1, z: 3, built: true, progress: 0, box: 0, pack: false, have: {}, slots: {}, order: null, work: 0, worker: 0, sleeper: 0 });
  assert.equal(placeable(s, "Feuerstelle", x, y), "something already stands there");
  assert.equal(placeable(s, "Feuerstelle", x, y, undefined, undefined, 5), "something already stands there");
  const clear = Math.ceil(3 + 2 * BOX.Feuerstelle!.front);
  assert.ok(clear <= frontMost("Feuerstelle"));
  assert.equal(placeable(s, "Feuerstelle", x, y, undefined, undefined, clear), null);
});

test("a mushroom keeps a building off by the original's box at its age, and its mycelium keeps off buildings", async () => {
  const { placeable, sprout } = await import("../src/jungle/rules.ts");
  const { BOX, DEPTH } = await import("../src/jungle/data.ts");
  const s = rules.create({ seed: 1, players: [{ name: "You", controller: "human" as const }], scenario: "scene:action:walk" });
  s.mushrooms = [];
  s.buildings = [];
  let spot: [number, number] | null = null;
  for (let y = 0; y < s.h && !spot; y++) for (let x = 3; x < s.w - 3 && !spot; x++) if (!placeable(s, "Feuerstelle", x, y)) spot = [x, y];
  assert.ok(spot, "a place for a fireplace");
  const [x, y] = spot!;
  // A young one (age 1, pilz.wachsen02) 0.4 tiles beside the fireplace's box: a shrunk grown one (0.3 wide) missed it.
  const mx = x + 1 / 2 + BOX.Feuerstelle!.r + 0.4;
  s.mushrooms.push({ id: 800, at: y * s.w + Math.floor(mx), dx: mx - Math.floor(mx), age: 1, grow: 999, grown: 1, fell: false, claim: 0 });
  assert.equal(placeable(s, "Feuerstelle", x, y), "a mushroom is in the way");
  // Felled beside a standing fireplace: its mycelium grows nothing while the fireplace stands within 1.5 tiles.
  const m = s.mushrooms[0];
  m.age = 0;
  s.buildings.push({ id: 900, owner: 0, kind: "Feuerstelle", x: Math.floor(mx) - 1, y, w: 2, built: true, progress: 0, box: 0, pack: false, have: {}, slots: {}, order: null, work: 0, worker: 0, sleeper: 0 });
  assert.equal(sprout(s, m), false);
  assert.equal(m.age, 0);
  // A workshop four tiles off keeps it back too; a boxed site doesn't.
  s.buildings[0] = { ...s.buildings[0], kind: "Hauklotz", x: Math.floor(mx) + 3, w: 2 };
  assert.equal(sprout(s, m), false);
  s.buildings[0] = { ...s.buildings[0], built: false, box: 1 };
  const was = m.at % s.w + m.dx;
  if (sprout(s, m)) assert.ok(Math.abs(m.at % s.w + m.dx - was) <= 2, "the next grows within two tiles");
  // Three grown ones near: none more.
  s.buildings = [];
  m.at = y * s.w + Math.floor(mx);
  for (let k = 0; k < 3; k++) s.mushrooms.push({ ...m, id: 801 + k, age: 3, z: DEPTH.mushroom });
  assert.equal(sprout(s, m), false);
});

test("scenery grown into the world later blocks a building as the start's does, and goes when its rock is dug", async () => {
  const { addScenery, sceneryDug } = await import("../src/jungle/state.ts");
  const s = rules.create({ seed: 1, players: [{ name: "You", controller: "human" as const }], scenario: "scene:action:walk" }) as unknown as import("../src/jungle/state.ts").State;
  s.collide = { Dummy_Test: [-100, 100, -200, -100, 100] };
  s.scenery = [];
  addScenery(s, [{ cls: "Dummy_Test", x: 10.5, y: 6, z: 9, rot: 0 } as never, { cls: "Dummy_Other", x: 20, y: 6, z: 9, rot: 0 } as never]);
  assert.deepEqual(s.scenery, [[10, 11, 5, 6, 8, 10, "Dummy_Test"]]);
  sceneryDug(s, 5 * s.w + 30);
  assert.equal(s.scenery.length, 1);
  sceneryDug(s, 5 * s.w + 10);
  assert.equal(s.scenery.length, 0);
});

test("a wooden door: locked for all, automatic for the owner but not for monsters or enemies, open for everyone", async () => {
  const { shut } = await import("../src/jungle/world.ts");
  const { BUILDINGS } = await import("../src/jungle/data.ts");
  const s = rules.create(setup) as unknown as import("../src/jungle/state.ts").State;
  const g = s.gnomes.find((x) => x.owner === 0)!;
  const [x, y] = [g.at % s.w, Math.floor(g.at / s.w)];
  const door = { id: s.nextId++, owner: 0, kind: "Holztuer" as const, x, y, w: BUILDINGS.Holztuer.w, built: true, progress: 0, box: 0, pack: false, have: {}, slots: {}, order: null, work: 0, worker: 0, sleeper: 0 };
  s.buildings.push(door);
  const i = y * s.w + x;
  // Automatic (a new door's switch): its owner and the neutral pass, a monster never, an enemy not.
  assert.equal(shut(s, i), false);
  assert.equal(shut(s, i, false, 0), false);
  assert.equal(shut(s, i, false, 1), false);
  assert.equal(shut(s, i, false, "creature"), true);
  assert.equal(shut(s, i - s.w, false, "creature"), true, "the tile over its floor too");
  (s.players[1].war ??= []).push(0);
  assert.equal(shut(s, i, false, 1), true);
  rules.validate(s as never, 0, { c: "door", building: door.id, mode: "closed" } as never);
  rules.apply(s as never, 0, { c: "door", building: door.id, mode: "closed" } as never);
  assert.equal(shut(s, i, false, 0), true);
  rules.apply(s as never, 0, { c: "door", building: door.id, mode: "open" } as never);
  assert.equal(shut(s, i, false, "creature"), false);
  assert.throws(() => rules.validate(s as never, 1, { c: "door", building: door.id, mode: "closed" } as never), /No such door/);
});

test("a stone with nothing under it falls to the ground, and no two games name their gnomes alike", async () => {
  const { TILE } = await import("../src/world/level.ts");
  const s = rules.create(setup);
  // A shaft dug under a stone lying on the camp's floor.
  const g = s.gnomes[0];
  const x = g.at % s.w;
  const y = Math.floor(g.at / s.w);
  s.items.push({ id: s.nextId++, kind: "Stein", at: g.at, dx: 0.5, claim: 0 });
  const stone = s.items[s.items.length - 1];
  for (let d = 1; d <= 3; d++) s.tiles[(y + d) * s.w + x] = TILE.OPEN;
  s.floor[g.at] = 8;
  for (let t = 0; t < 40; t++) rules.tick(s);
  assert.equal(stone.at, (y + 3) * s.w + x, "at the shaft's bottom");
  const names = (seed: number) => rules.create({ ...setup, seed }).gnomes.filter((q) => q.owner === 0).map((q) => q.name).join();
  assert.notEqual(names(7), names(8));
  assert.equal(names(7), names(7));
});

test("the colony's first five begin at their own ages; a gnome past its 24th day is told of, then dies of old age", async () => {
  const { AGE } = await import("../src/jungle/data.ts");
  const { oldOf } = await import("../src/jungle/state.ts");
  const s = rules.create(setup);
  const own = s.gnomes.filter((g) => g.owner === 0);
  assert.deepEqual(own.map((g) => Math.round(-(g.born ?? 0) / AGE.day)), AGE.first.slice(0, own.length));
  const g = own[0];
  g.born = s.tick - (AGE.grey * AGE.day + 10);
  assert.equal(oldOf(s, g), 1, "greying");
  g.born = s.tick - (AGE.dies * AGE.day - AGE.warn + 10);
  const seen: string[] = [];
  for (let t = 0; t < 30; t++) for (const e of rules.tick(s) as { e: string; gnome?: number; why?: string }[]) if (e.gnome === g.id) seen.push(e.e);
  assert.ok(seen.includes("old"), "the colony is told it is very old");
  g.born = s.tick - (AGE.dies * AGE.day + 10);
  let why = "";
  for (let t = 0; t < 1300 && !why; t++) for (const e of rules.tick(s) as { e: string; gnome?: number; why?: string }[]) if (e.e === "died" && e.gnome === g.id) why = e.why ?? "";
  assert.equal(why, "age");
});

test("a packed store keeps its things in its box, and has them on its shelves again once it stands", () => {
  const scene = rules.scenes.find((x) => x.id === "building:Lager")!;
  type S = { items: { id: number; kind: string; store?: number; holds?: string }[]; buildings: { id: number; kind: string; built: boolean; x: number; y: number }[]; packed?: Record<number, unknown[]> };
  const s = rules.create(scene.setup) as unknown as S;
  const run = (n: number, until: () => boolean) => {
    for (let t = 0; t < n && !until(); t++) rules.tick(s as never);
    assert.ok(until(), "not reached");
  };
  for (const step of scene.steps) rules.apply(s as never, step.seat ?? 0, step.command);
  const store = s.buildings.find((b) => b.kind === "Lager")!;
  run(2600, () => s.items.filter((i) => i.store === store.id).length >= 4);
  const stored = s.items.filter((i) => i.store === store.id).map((i) => i.id).sort();
  rules.apply(s as never, 0, { c: "pack", building: store.id } as never);
  run(1500, () => !s.buildings.some((b) => b.kind === "Lager"));
  const box = s.items.find((i) => i.kind === "Kiste" && i.holds === "Lager")!;
  assert.ok(!s.items.some((i) => stored.includes(i.id)), "its things lie about");
  assert.equal(s.packed?.[box.id]?.length, stored.length);
  rules.apply(s as never, 0, { c: "unpack", item: box.id, x: store.x, y: store.y } as never);
  run(4000, () => s.buildings.some((b) => b.kind === "Lager" && b.built));
  const again = s.buildings.find((b) => b.kind === "Lager")!;
  assert.deepEqual(s.items.filter((i) => i.store === again.id).map((i) => i.id).sort(), stored);
});

test("a farm sown once breeds on by itself: three mushrooms at most, and no more once its kind is switched off", () => {
  const scene = rules.scenes.find((x) => x.id === "building:Farm")!;
  type S = { tick: number; mushrooms: { farm?: number }[]; buildings: { id: number; kind: string; breeds?: { item: string } }[] };
  const s = rules.create(scene.setup) as unknown as S;
  rules.apply(s as never, 0, scene.steps[0].command);
  const farm = s.buildings.find((b) => b.kind === "Farm")!;
  const mine = () => s.mushrooms.filter((m) => m.farm === farm.id).length;
  for (let t = 0; t < 1500 && mine() < 1; t++) rules.tick(s as never);
  assert.equal(mine(), 1, "the sown one");
  assert.equal(farm.breeds?.item, "Pilz");
  // On the surface a step every 3 s, due past 40 to 45 steps: two more within some five minutes, never a fourth.
  for (let t = 0; t < 3600; t++) rules.tick(s as never);
  assert.equal(mine(), 3);
  rules.apply(s as never, 0, { c: "order", building: farm.id, item: "Pilz", count: 0 } as never);
  assert.equal(farm.breeds, undefined);
});

test("a clan digs one field at a time, on from a tunnel's end, and takes an untouched one back (std_ai.tcl analyze_world)", async () => {
  const { clanDig, digEvery } = await import("../src/jungle/clandig.ts");
  assert.equal(digEvery(0.2), 172);
  const s = rules.create({ seed: 3, players: [{ name: "Ann", controller: "human" as const }] });
  const clan = { name: "Voodoo", controller: "ai", marks: [] as number[], known: [] };
  s.clans[0] = clan as never;
  // Earth all round, and a tunnel of three cells on a corridor of the lattice.
  const cy = (((s.h >> 1) + s.level.y0) >> 2) << 1;
  const cx = (((s.w >> 1) + s.level.x0) >> 2) << 1;
  const [x, y] = [2 * cx + 1 - s.level.x0, 2 * cy + 1 - s.level.y0];
  for (let yy = y - 12; yy < y + 14; yy++) for (let xx = x - 24; xx < x + 30; xx++) s.tiles[yy * s.w + xx] = 1;
  for (let yy = y; yy < y + 2; yy++) for (let xx = x; xx < x + 6; xx++) s.tiles[yy * s.w + xx] = 0;
  s.deep = [];
  const box: [number, number, number, number] = [x, y, x + 5, y + 1];
  const mem = {};
  const first = clanDig(s, clan as never, mem, box, true, 100);
  assert.ok(first.length > 0 && first.length <= 10, JSON.stringify(first));
  assert.ok(first.every((c) => c.c === "dig" && c.w === 2 && c.h === 2), JSON.stringify(first));
  for (const c of first) rules.validate(s, 8, c), rules.apply(s, 8, c);
  assert.equal(clan.marks.length, first.length * 4);
  // Laid and untouched: nothing new before 100 s are over; then it is taken back and another laid.
  assert.deepEqual(clanDig(s, clan as never, mem, box, true, 150), []);
  const second = clanDig(s, clan as never, mem, box, true, 300);
  assert.equal(clan.marks.length, 0);
  assert.notDeepEqual(second, first);
  // Begun and not done: nothing new, however long.
  const again = {};
  const third = clanDig(s, clan as never, again, box, true, 400);
  assert.deepEqual(third, first);
  for (const c of third) rules.validate(s, 8, c), rules.apply(s, 8, c);
  s.tiles[clan.marks[0]] = 0;
  clan.marks.shift();
  assert.deepEqual(clanDig(s, clan as never, again, box, true, 5000), []);
});

test("a clan takes an unguarded box of a building it lacks, carries it home and sets it up; a guarded one it leaves (std_ai.tcl economy_ai)", async () => {
  const { CLAN0, addGnome, addBox, xyOf } = await import("../src/jungle/state.ts");
  const stage = (guarded: boolean) => {
    const s = rules.create({ seed: 3, players: [{ name: "Ann", controller: "human" as const }] });
    const home = s.gnomes[0].at;
    const [hx, hy] = xyOf(s, home);
    s.clans[0] = { name: "Voodoo", controller: "ai", marks: [], known: ["Feuerstelle", "Zelt"], active: true } as never;
    // The clan lives where we stand; our gnomes are far off (or one stays by the box).
    for (let k = 0; k < 3; k++) addGnome(s, CLAN0, home + k).shift = { start: 0, len: 12 };
    s.buildings.push({ id: s.nextId++, owner: CLAN0, kind: "Feuerstelle", x: hx - 3, y: hy, w: 2, built: true, progress: 0, box: 0, pack: false, have: {}, slots: {}, order: null, work: 0, worker: 0, sleeper: 0 } as never);
    const box = addBox(s, "Zelt", 0, home + 8);
    const ours = s.gnomes.filter((g) => g.owner === 0);
    ours.forEach((g, k) => ((g.at = guarded && k === 0 ? home + 9 : home - 22), (g.auto = false), (g.shift = { start: 0, len: 0 })));
    for (let t = 0; t < 6000; t++) rules.tick(s);
    return { s, box };
  };
  const { s, box } = stage(false);
  assert.ok(s.buildings.some((b) => b.owner === CLAN0 && b.kind === "Zelt"), rules.describe(s, 0));
  assert.ok(!s.items.some((i) => i.id === box.id && i.owner === 0));
  const kept = stage(true);
  assert.ok(kept.s.items.some((i) => i.id === kept.box.id && i.owner === 0), "a guarded box stays");
});

test("taking back one tile of a planned cave takes the whole cave back (the original's undo tool)", async () => {
  const { caveTiles } = await import("../src/jungle/state.ts");
  const s = rules.create({ seed: 3, players: [{ name: "Ann", controller: "human" as const }] });
  // Earth, a tunnel on a corridor of the lattice, and the tiny cave over it.
  const cy = (((s.h >> 1) + s.level.y0) >> 2) << 1;
  const cx = (((s.w >> 1) + s.level.x0) >> 2) << 1;
  const [x, y] = [2 * cx + 1 - s.level.x0, 2 * cy + 1 - s.level.y0];
  for (let yy = y - 12; yy < y + 4; yy++) for (let xx = x - 14; xx < x + 16; xx++) s.tiles[yy * s.w + xx] = 1;
  for (let yy = y; yy < y + 2; yy++) for (let xx = x - 6; xx < x + 8; xx++) s.tiles[yy * s.w + xx] = 0;
  s.deep = [];
  s.players[0].fog?.fill(1);
  const cave = { c: "cave" as const, size: 0, x: x + 1, y: y + 1 };
  rules.validate(s, 0, cave);
  rules.apply(s, 0, cave);
  const tiles = caveTiles(s, 0, x + 1, y + 1)!;
  assert.ok(s.players[0].marks.length >= tiles.length - 4 && s.players[0].caveStamps?.length === 1);
  // The mouth's lips stay a tunnel (template value 3, depth 11): neither planned nor dug deeper (2026-11-14).
  const { caveLips } = await import("../src/jungle/state.ts");
  const lips = caveLips(s, 0, x + 1, y + 1);
  assert.equal(lips.length, 4);
  assert.ok(lips.every((t) => !s.players[0].caves!.includes(t) && !s.players[0].marks.includes(t)), "the lips aren't the cave's");
  const one = s.players[0].caves![s.players[0].caves!.length - 1];
  const undo = { c: "undig" as const, x: one % s.w, y: Math.floor(one / s.w) };
  rules.validate(s, 0, undo);
  rules.apply(s, 0, undo);
  assert.equal(s.players[0].marks.filter((t) => tiles.includes(t)).length, 0);
  assert.equal(s.players[0].caves!.length, 0);
  assert.equal(s.players[0].caveStamps!.length, 0);
  // The original's stamp test (the engine): not into rock where no tunnel is dug, not beside another tunnel.
  assert.throws(() => rules.validate(s, 0, { ...cave, y: y - 3 }), /over a dug tunnel/, "the mouth needs dug ground");
  s.tiles[(y - 2) * s.w + x - 4] = 0;
  assert.throws(() => rules.validate(s, 0, cave), /over a dug tunnel/, "dug ground beside the body is in the way");
  s.tiles[(y - 2) * s.w + x - 4] = 1;
  rules.validate(s, 0, cave);
});

test("a making teaches only up to a hundred times its gain, and a clan by its own factor (prod_exp)", async () => {
  const { gainFrom, CLAN_EXP } = await import("../src/jungle/data.ts");
  const xp = { Holz: 0, Stein: 0.49, Nahrung: 0.2, Transport: 0, Kampf: 0, Service: 0 } as never as Record<"Holz" | "Stein" | "Nahrung", number>;
  gainFrom(xp as never, "Grenzstein");
  assert.ok(Math.abs(xp.Stein - 0.495) < 1e-9, "a boundary stone teaches under 0.5");
  gainFrom(xp as never, "Grenzstein");
  gainFrom(xp as never, "Grenzstein");
  assert.ok(Math.abs(xp.Stein - 0.5) < 1e-9, "and no further");
  gainFrom(xp as never, "Hamster");
  assert.equal(xp.Nahrung, 0.2, "a hamster teaches nothing from 0.2 on");
  gainFrom(xp as never, "Hamster", CLAN_EXP[1]);
  assert.ok(Math.abs(xp.Nahrung - 0.2026) < 1e-9, "the Peacers learn food 1.3 times as fast, and so a little further");
  // Felling has no such limit, but a gnome's experience is one budget (add_expattrib): past 1 in all, the others shrink.
  const full = { Holz: 0.7, Stein: 0.3, Nahrung: 0, Transport: 0, Kampf: 0, Service: 0 };
  for (let i = 0; i < 10; i++) gainFrom(full as never, "Pilz", {}, false);
  const sum = Object.values(full).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, "all skills together stay at the gnome's limit");
  assert.ok(full.Holz > 0.72 && full.Stein < 0.28, "wood grew, stone was forgotten a little");
});

test("an idle gnome left hanging under a tunnel's ceiling comes down to the floor", async () => {
  const { grounded } = await import("../src/jungle/world.ts");
  const s = rules.create({ seed: 3, players: [{ name: "Ann", controller: "human" as const }] });
  const [x, y] = [s.w >> 1, s.h >> 1];
  for (let yy = y - 6; yy < y + 6; yy++) for (let xx = x - 10; xx < x + 10; xx++) s.tiles[yy * s.w + xx] = 1;
  // A tunnel two high; the gnome in its upper row (it dug there before the row under it was dug away).
  for (let yy = y; yy < y + 2; yy++) for (let xx = x - 6; xx < x + 6; xx++) s.tiles[yy * s.w + xx] = 0;
  s.deep = [];
  const g = s.gnomes.find((g) => g.owner === 0)!;
  s.gnomes = [g];
  Object.assign(g, { at: y * s.w + x, path: [], job: null, told: false });
  assert.ok(!grounded(s, g.at));
  for (let i = 0; i < 100 && !grounded(s, g.at); i++) rules.tick(s);
  assert.ok(grounded(s, g.at), "it stands on the tunnel's floor");
});

test("a felling is the swing's start, its blows and its end; a slipped blow takes its own time", async () => {
  const { fellPlan, fellAt } = await import("../src/jungle/data.ts");
  const xp = { Holz: 0, Stein: 0, Nahrung: 0, Transport: 0, Kampf: 0, Service: 0, Metall: 0, Energie: 0 };
  const fit = fellPlan({ hp: 1, nutrition: 1, alertness: 1, mood: 1, xp }, 3);
  assert.deepEqual([fit.clip, fit.blows, fit.ticks], ["hacken_fit", 4, 3 + 4 * 8 + 2]);
  const weary = fellPlan({ hp: 1, nutrition: 1, alertness: 0.3, mood: 1, xp }, 3);
  assert.deepEqual([weary.clip, weary.blows], ["hacken_muede", 8]);
  assert.equal(fellPlan({ hp: 1, nutrition: 0.5, alertness: 1, mood: 1, xp: { ...xp, Holz: 5 } }, 3).blows, 1, "a master needs one blow");
  assert.deepEqual(fellAt(fit, 2), { clip: "hacken_fit_start", blow: 0, ticks: 37 });
  assert.deepEqual(fellAt(fit, 12, [1]), { clip: "hacken_unfall_a", blow: 2, ticks: 37 + 14 });
  assert.equal(fellAt(fit, 36).clip, "hacken_fit_end");
});

test("a boulder is in the way of a building, at its own depth and for as long as it is that big", async () => {
  const { placeable } = await import("../src/jungle/rules.ts");
  const s = rules.create({ seed: 1, players: [{ name: "You", controller: "human" as const }], scenario: "scene:action:mine" });
  const b = s.boulders![0];
  const x = (b.at % s.w) - 1;
  const y = Math.floor(b.at / s.w);
  s.buildings = [];
  s.mushrooms = [];
  // Without a depth picked everything in the row blocks; with one, only what meets the box on that axis too.
  assert.equal(placeable(s, "Feuerstelle", x, y), "a boulder is in the way");
  assert.equal(placeable(s, "Feuerstelle", x, y, undefined, undefined, b.z), "a boulder is in the way");
  // Clear of it to the side: free.
  assert.notEqual(placeable(s, "Feuerstelle", x + 5, y), "a boulder is in the way");
  // Knocked to pieces: gone, the place is free.
  s.boulders = [];
  assert.notEqual(placeable(s, "Feuerstelle", x, y), "a boulder is in the way");
});

test("a metal ladder reaches 32 tiles up its shaft, a wooden one 22 (transport.tcl set_ladderrange)", async () => {
  const { ladderSpan } = await import("../src/jungle/world.ts");
  const { LADDERS } = await import("../src/jungle/data.ts");
  const { growRows } = await import("../src/jungle/state.ts");
  const s = rules.create(setup);
  growRows(s, 60);
  // A shaft 40 high, one tile wide, in solid rock.
  for (let y = 0; y < 60; y++) for (let x = 3; x <= 7; x++) s.tiles[y * s.w + x] = 1;
  for (let y = 10; y < 50; y++) s.tiles[y * s.w + 5] = 0;
  assert.equal(ladderSpan(s, 5, 49, LADDERS.Leiter), 22);
  assert.equal(ladderSpan(s, 5, 49, LADDERS.Leiter_Metall), 32);
  // A standing one tells its own reach.
  s.buildings.push({ id: s.nextId++, owner: 0, kind: "Leiter_Metall", x: 5, y: 49, w: 1, built: true, progress: 0, box: 0, pack: false, have: {}, slots: {}, order: null, work: 0, worker: 0, sleeper: 0 });
  assert.equal(ladderSpan(s, 5, 49), 32);
});

test("a box ordered set up is fetched where the player has seen it, out of the gnomes' sight too (grey fog)", async () => {
  const { addBox } = await import("../src/jungle/state.ts");
  const scene = rules.scenes.find((x) => x.id === "building:Lager")!;
  const s = rules.create(scene.setup) as never as { w: number; items: { id: number; at: number; claim: number }[]; buildings: { kind: string; built: boolean; x: number; y: number }[]; players: { fog?: number[] }[] };
  const store = s.buildings.find((b) => b.kind === "Lager")!;
  const box = addBox(s as never, "Zelt", 0, store.y * s.w + store.x + 8);
  let cmd: { c: "unpack"; item: number; x: number; y: number } | null = null;
  for (let dx = -10; dx < 30 && !cmd; dx++) {
    const c = { c: "unpack" as const, item: box.id, x: store.x + dx, y: store.y };
    try {
      rules.validate(s as never, 0, c);
      cmd = c;
    } catch {}
  }
  assert.ok(cmd, "a place for the tent");
  rules.apply(s as never, 0, cmd!);
  // Grey there: seen before, not now. A working gnome's choice goes to it.
  const { decide } = await import("../src/jungle/brain.ts");
  const { working } = await import("../src/jungle/state.ts");
  s.players[0].fog![box.at] = 1;
  const gs = (s as never as { gnomes: Parameters<typeof decide>[1][] }).gnomes.filter((g) => g.owner === 0 && working(s as never, g));
  assert.ok(gs.length, "someone at work");
  const jobs = gs.map((g) => decide(s as never, g));
  assert.ok(jobs.some((j) => j?.j === "fetch" && j.item === box.id), JSON.stringify(jobs));
});

test("a cave's tiles are dug deeper from right beside them, never from a few tiles off (z_dignwalk.tcl dig_continue)", async () => {
  const { caveTiles } = await import("../src/jungle/state.ts");
  const s = rules.create({ seed: 3, players: [{ name: "Ann", controller: "human" as const }] });
  const cy = (((s.h >> 1) + s.level.y0) >> 2) << 1;
  const cx = (((s.w >> 1) + s.level.x0) >> 2) << 1;
  const [x, y] = [2 * cx + 1 - s.level.x0, 2 * cy + 1 - s.level.y0];
  for (let yy = y - 12; yy < y + 4; yy++) for (let xx = x - 14; xx < x + 16; xx++) s.tiles[yy * s.w + xx] = 1;
  for (let yy = y; yy < y + 2; yy++) for (let xx = x - 6; xx < x + 8; xx++) s.tiles[yy * s.w + xx] = 0;
  s.deep = [];
  s.players[0].fog?.fill(1);
  const cave = { c: "cave" as const, size: 0, x: x + 1, y: y + 1 };
  rules.validate(s, 0, cave);
  rules.apply(s, 0, cave);
  const tiles = caveTiles(s, 0, x + 1, y + 1)!;
  const ours = s.gnomes.filter((g) => g.owner === 0);
  ours.forEach((g, k) => ((g.at = (y + 1) * s.w + x - 5 + k), (g.path = []), (g.job = null), (g.shift = { start: 0, len: 24 }), (g.auto = true)));
  let far = 0;
  let swings = 0;
  for (let t = 0; t < 6000 && s.players[0].caves!.length; t++) {
    rules.tick(s);
    for (const g of ours) {
      const j = g.job;
      if (j?.j !== "dig" || j.left === undefined || g.path.length) continue;
      swings++;
      if (Math.hypot((j.tile % s.w) - (g.at % s.w), Math.floor(j.tile / s.w) - Math.floor(g.at / s.w)) > 2.3) far++;
    }
  }
  assert.ok(swings > 0, "they dug");
  assert.equal(s.players[0].caves!.filter((t) => tiles.includes(t)).length, 0, "the cave is dug out");
  assert.equal(far, 0, "no swing from more than two tiles off");
});
