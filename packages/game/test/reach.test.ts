// A gnome sent at a wuker stops in reach of it (never walks on past it and back, never ends inside it): the owner's game of
// 2026-11-13, "running back and forth before engaging and now they overlap while fighting".
import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "../src/jungle/rules.ts";
import { nextTo } from "../src/jungle/creatures.ts";
import type { State } from "../src/jungle/state.ts";
import { readGameFile } from "../../client/gameFiles.ts";

test("fight: the gnome stops beside the wuker that comes at it", async () => {
  const setup = await (rules as unknown as { prepare: (o: unknown, f: unknown) => Promise<unknown> }).prepare({ seed: 1, players: [{ name: "A", controller: "human" }], options: {} }, readGameFile);
  const s = rules.create(setup as never) as State;
  const g = s.gnomes.find((x) => x.owner === 0)!;
  // The gnome alone: the others (who would be called to help, or whom the wuker would go for) out of the way.
  s.gnomes = s.gnomes.filter((x) => x === g);
  const row = Math.floor(g.at / s.w);
  // A wuker twelve tiles along the gnome's own floor, wherever that floor runs so far.
  let far = g.at;
  for (let k = 1; k <= 12 && s.tiles[g.at + k] === 0 && s.tiles[g.at + k + s.w] !== 0; k++) far = g.at + k;
  assert.ok(far - g.at >= 6, "a run of floor for the test");
  const w = { id: s.nextId++, kind: "Wuker", at: far, dx: 0.5, path: [], step: 0, stepLen: 0, hp: 1, face: -1, home: far, target: 0, cool: 0, wait: 2, hunted: false, hit: 0 } as unknown as State["creatures"][number];
  s.creatures.push(w);
  s.players[0].fog?.fill(255);
  rules.apply(s, 0, { c: "tell", gnomes: [g.id], act: "attack", x: 0, y: 0, target: w.id });
  let met = 0;
  for (let k = 0; k < 400; k++) {
    rules.tick(s);
    const c = s.creatures.find((x) => x.id === w.id);
    const me = s.gnomes.find((x) => x.id === g.id);
    if (!c || !me || me.job?.j !== "fight") break;
    if (!met && nextTo(s, me.at, c.at)) met = me.at;
    if (met) {
      assert.notEqual(me.at, c.at, `inside the wuker at tick ${s.tick}`);
      assert.equal(Math.floor(me.at / s.w), row);
      assert.ok(Math.abs(me.at - met) <= 1, `walked on from where they met (${met % s.w}) to ${me.at % s.w}`);
    }
  }
  assert.ok(met, "they met");
});

// Fighting on a wall (fight.tcl's vdir w rows; The owner 2026-11-14 "fighting in shafts messed up big time"): a hanging
// gnome has its punch and its kick only, and a wuker struck while it hangs comes off the wall and drops to the floor.
test("fight: on a wall the wall's rows, and a struck wuker falls down the shaft", async () => {
  const { blow, drawMove } = await import("../src/jungle/data.ts");
  const { creatureTick, hangs } = await import("../src/jungle/creatures.ts");
  for (let k = 0; k < 10; k++) assert.match(drawMove({ weapon: "Keule", skill: 0.5, life: 1, wall: true }, () => k / 10), /^kletter_(schlagen|treten)_a$/);
  // Struck on a wall: two rows, the second the doubled one.
  const one = blow({ skill: 0, life: 1 }, { table: "Wuker", skill: 0, life: 1, wall: true }, () => 0.1, "kungfu_faust_mitte").damage;
  const two = blow({ skill: 0, life: 1 }, { table: "Wuker", skill: 0, life: 1, wall: true }, () => 0.9, "kungfu_faust_mitte").damage;
  assert.ok(Math.abs(two - 2 * one) < 1e-9, `${one} and ${two}`);
  const setup = await (rules as unknown as { prepare: (o: unknown, f: unknown) => Promise<unknown> }).prepare({ seed: 1, players: [{ name: "A", controller: "human" }], options: {} }, readGameFile);
  const s = rules.create(setup as never) as State;
  const g = s.gnomes.find((x) => x.owner === 0)!;
  // A shaft six tiles down from the camp's floor, the wuker hanging two tiles into it.
  const top = g.at + 2;
  for (let k = 1; k <= 6; k++) (s.tiles[top + k * s.w] = 0), (s.floor[top + k * s.w] = 8);
  const at = top + 2 * s.w;
  assert.ok(hangs(s, at), "it hangs there");
  const w = { id: s.nextId++, kind: "Wuker", at, dx: 0.5, path: [], step: 0, stepLen: 0, hp: 1, face: -1, home: at, target: 0, cool: 0, wait: 200, hunted: false, hit: 0, falls: true } as unknown as State["creatures"][number];
  s.creatures.push(w);
  for (let k = 0; k < 40 && w.falls; k++) creatureTick(s, w);
  assert.equal(w.at, top + 6 * s.w, "at the shaft's bottom");
  assert.equal(w.falls, undefined);
});

test("fight: a gnome struck while it climbs falls to the floor below (the owner 11-15 \"you fall down on first hit\")", async () => {
  const { hangs } = await import("../src/jungle/creatures.ts");
  const setup = await (rules as unknown as { prepare: (o: unknown, f: unknown) => Promise<unknown> }).prepare({ seed: 1, players: [{ name: "A", controller: "human" }], options: {} }, readGameFile);
  const s = rules.create(setup as never) as State;
  const [g, other] = s.gnomes.filter((x) => x.owner === 0);
  const top = other.at + 2;
  for (let k = 1; k <= 6; k++) (s.tiles[top + k * s.w] = 0), (s.floor[top + k * s.w] = 8);
  const at = top + 2 * s.w;
  assert.ok(hangs(s, at), "it hangs there");
  Object.assign(g, { at, path: [], step: 0, job: null, falls: true });
  for (let k = 0; k < 200 && g.falls; k++) rules.tick(s);
  assert.equal(g.at, top + 6 * s.w, "at the shaft's bottom");
  assert.equal(g.falls, undefined);
});

// Food in its own pockets is eaten (sparetime_eat_start's eat_mode "inv"; The owner 2026-11-14: "diggles starving despite
// having pockets full of food").
test("eat: a hungry gnome eats what it carries when nothing lies about", () => {
  const scene = rules.scenes!.find((x) => x.id === "item:Stein")!;
  const s = rules.create(scene.setup as never) as State;
  s.items = s.items.filter((i) => !["Grillpilz", "Grillhamster", "Raupensuppe", "Pilzbrot"].includes(i.kind));
  s.mushrooms = [];
  const g = s.gnomes.find((x) => x.owner === 0)!;
  g.nutrition = 0.2;
  g.inv.push({ id: s.nextId++, kind: "Grillpilz" }, { id: s.nextId++, kind: "Grillpilz" });
  let ate = false;
  for (let k = 0; k < 20000 && !ate; k++) ate = (rules.tick(s) as { e: string; gnome?: number }[]).some((e) => e.e === "ate" && e.gnome === g.id);
  assert.ok(ate, "it ate from its pocket");
  assert.equal(g.inv.filter((i) => i.kind === "Grillpilz").length, 1);
});
