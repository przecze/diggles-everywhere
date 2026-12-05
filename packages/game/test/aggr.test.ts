// The player's aggressivity (jungle/aggr.ts; misc/aggr_events.tcl, zwerg/z_events.tcl, items/infoobjs.tcl
// Info_Pos_TrollSpeier): a template's monster shows up only inside its range of the value as the piece is stamped; a
// kill soon after the meeting raises the value, a monster met and left alive lowers it four times over, a gnome of the
// player's dying near a foe lowers it; the trolls' castle sends more and better-armed guards the higher it is; only in
// the campaign.
import assert from "node:assert/strict";
import { test } from "node:test";
import { AGGR, aggrOf, aggrTick, killed, trollsSent } from "../src/jungle/aggr.ts";
import { TICKS_PER_S } from "../src/jungle/data.ts";
import { hurtCreature } from "../src/jungle/creatures.ts";
import { crystalTrigger } from "../src/jungle/crystal.ts";
import { rules } from "../src/jungle/rules.ts";
import { type State, addCreature, at, placeObjects } from "../src/jungle/state.ts";
import { newGrowth } from "../src/world/growth.ts";

/** The camp's floor row (the scene's open box is x 8..39, rows 0..10). */
const FLOOR = 10;
/** The open box, as a grown campaign world (where the story manager keeps the value) or not. */
const scene = (campaign = true) => {
  const s = rules.create(rules.scenes!.find((x) => x.id === "item:Stein")!.setup as never) as State;
  if (campaign) s.growth = newGrowth();
  return s;
};
const mine = (s: State) => s.gnomes.find((g) => g.owner === 0)!;
const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);

test("a template's monster shows up only inside its range, at the value when its piece is stamped", () => {
  const s = scene();
  const wuker = (x: number) => ({ cls: "Wuker", x, y: FLOOR + 0.99, z: 10, rot: 0, aggr: [0.6, 2] as [number, number] });
  const before = s.creatures.length;
  placeObjects(s, [wuker(30.5)]);
  assert.equal(s.creatures.length, before, "at the start's 0.5 a wuker that asks for 0.6 never comes");
  s.story.aggr = 0.65;
  placeObjects(s, [wuker(32.5)]);
  assert.equal(s.creatures.length, before + 1, "at 0.65 it does");
});

test("a kill soon after the meeting raises the value by how dangerous the monster was; later, by less", () => {
  const s = scene();
  const g = mine(s);
  g.at = at(s, 20, FLOOR);
  const c = addCreature(s, "Wuker", at(s, 22, FLOOR), 0.5);
  // The player sends the gnome at it: it is attacked, and fighting the player's gnome it has met the player.
  rules.validate(s, 0, { c: "tell", gnomes: [g.id], act: "attack", x: 0, y: 0, target: c.id } as never);
  rules.apply(s, 0, { c: "tell", gnomes: [g.id], act: "attack", x: 0, y: 0, target: c.id } as never);
  for (let t = 0; t < 3 * TICKS_PER_S && !c.met; t++) rules.tick!(s);
  assert.ok(c.attacked, "attacked by order (im_attacking_you)");
  assert.ok(c.met, "met as the fight began");
  assert.equal(c.met!.d, 1.5, "a wuker alone: dangerousness 1.5");
  const pa = aggrOf(s);
  const since = (s.tick - c.met!.at) / TICKS_PER_S;
  hurtCreature(s, c, 5, g.id);
  assert.ok(!s.creatures.includes(c), "dead");
  close(aggrOf(s) - pa, 0.4 * 1.5 * (1.5 - pa) * Math.pow(10, -since / 1800) * 0.01);
  // The same kill half an hour after the meeting, never ordered: a tenth, and 150 s more.
  const s2 = scene();
  const g2 = mine(s2);
  g2.at = at(s2, 20, FLOOR);
  const c2 = addCreature(s2, "Wuker", at(s2, 22, FLOOR), 0.5);
  c2.met = { at: 0, d: 1.5, spared: 0 };
  s2.tick = 1800 * TICKS_PER_S;
  killed(s2, c2);
  close(aggrOf(s2) - 0.5, 0.4 * 1.5 * 1 * Math.pow(10, (-150 - 1800) / 1800) * 0.01);
  // Counted once.
  killed(s2, c2);
  close(aggrOf(s2) - 0.5, 0.4 * 1.5 * 1 * Math.pow(10, (-150 - 1800) / 1800) * 0.01);
});

test("a kill with no gnome of the player's within 8, by a trap, or outside the campaign counts nothing", () => {
  const far = scene();
  mine(far).at = at(far, 10, FLOOR);
  for (const g of far.gnomes) if (g.owner === 0) g.at = at(far, 10, FLOOR);
  const c = addCreature(far, "Wuker", at(far, 30, FLOOR), 0.5);
  c.met = { at: far.tick, d: 1.5, spared: 0 };
  killed(far, c);
  assert.equal(aggrOf(far), 0.5);
  const trap = scene();
  mine(trap).at = at(trap, 20, FLOOR);
  const t = addCreature(trap, "Wuker", at(trap, 22, FLOOR), 0.5);
  t.met = { at: trap.tick, d: 1.5, spared: 0 };
  hurtCreature(trap, t, 5, 0);
  assert.equal(aggrOf(trap), 0.5, "no fight, no count");
  const free = scene(false);
  mine(free).at = at(free, 20, FLOOR);
  const f = addCreature(free, "Wuker", at(free, 22, FLOOR), 0.5);
  f.met = { at: free.tick, d: 1.5, spared: 0 };
  killed(free, f);
  assert.equal(aggrOf(free), 0.5);
});

test("a monster met and left alive lowers the value at 100, 200, 500 and 1000 times its dangerousness in seconds", () => {
  const s = scene();
  for (const g of s.gnomes) g.at = at(s, 10, FLOOR);
  const c = addCreature(s, "Wuker", at(s, 36, FLOOR), 0.5);
  c.met = { at: 0, d: 1.5, spared: 0 };
  let pa = 0.5;
  for (const k of AGGR.spare.at) {
    s.tick = 100 * 1.5 * k * TICKS_PER_S;
    aggrTick(s);
    const want = pa - 0.0025 * ((20 * (1.5 - pa)) / (1.5 + 16));
    close(aggrOf(s), want);
    pa = want;
  }
  s.tick = 100 * 1.5 * 20 * TICKS_PER_S;
  aggrTick(s);
  close(aggrOf(s), pa, 0);
});

test("a gnome of the player's dying with a monster within 8 lowers the value by 0.01", () => {
  const s = scene();
  const g = mine(s);
  g.at = at(s, 20, FLOOR);
  addCreature(s, "Wuker", at(s, 26, FLOOR), 0.5);
  g.hp = -1;
  rules.tick!(s);
  assert.ok(!s.gnomes.includes(g));
  close(aggrOf(s), 0.49);
});

test("the trolls' castle sends none below 0.4, two at the start's 0.5, five better armed past 0.85", () => {
  assert.deepEqual(trollsSent(0.39), []);
  assert.deepEqual(trollsSent(0.4), [{}, { weapon: "Keule", spare: "Keule" }]);
  assert.deepEqual(trollsSent(0.45), [{}, { weapon: "Keule", spare: "Keule" }], "0.45 itself is the plain else");
  assert.deepEqual(trollsSent(0.5), [{ weapon: "Keule", spare: "Keule" }, { weapon: "Dolch_1" }]);
  assert.deepEqual(trollsSent(0.51), [{ weapon: "Dolch_1" }, { weapon: "Lanze_1", skin: 5 }]);
  assert.equal(trollsSent(0.86).length, 5);
  assert.deepEqual(trollsSent(0.95)[2], { weapon: "Krumsaebel", shield: "Trollschild_1", skin: 2 });
});

test("the castle's trolls: as the value has them, a club in the pockets that drops, the old sand castle's round", () => {
  const s = scene();
  s.story.aggr = 0.61;
  const g = mine(s);
  g.at = at(s, 20, FLOOR);
  // Four trolls at the spawner, the spawner out of sight; the round's two points elsewhere.
  for (const x of [30, 31, 32, 33]) addCreature(s, "Troll", at(s, x, FLOOR), 0.5);
  for (const p of s.players) if (p.fog) p.fog.fill(0);
  s.story.infos = [
    { cls: "Info_Pos_TrollSpeier", x: 34.5, y: FLOOR + 0.99, z: 10 },
    { cls: "Info_Pos_Troll", x: 12.5, y: FLOOR + 0.99, z: 10, guard: { name: "asb_01", nr: 2, reach: 0.5, walk: [], acts: [], at: at(s, 12, FLOOR) } },
    { cls: "Info_Pos_Troll", x: 16.5, y: FLOOR + 0.99, z: 10, guard: { name: "asb_01", nr: 1, reach: 0.5, walk: [], acts: [], at: at(s, 16, FLOOR) } },
  ];
  const before = new Set(s.creatures);
  crystalTrigger(s, { kind: "Trigger_Crystal_Burg_entdeckt" as never, at: at(s, 20, FLOOR) }, 20.5, FLOOR + 0.99, []);
  const sent = s.creatures.filter((c) => !before.has(c));
  // Over 0.6: a bare-handed one, one with a club and a club in its pockets, one with a lance.
  assert.deepEqual(sent.map((c) => [c.weapon ?? null, c.pocket ?? null]), [[null, null], ["Keule", ["Keule"]], ["Lanze_1", null]]);
  for (const c of sent) {
    assert.equal(c.occ, "guard");
    assert.deepEqual(c.round?.map((r) => r.nr), [1, 2], "the round's points in their order");
    assert.deepEqual(c.order, [1, 2]);
  }
  const club = sent[1];
  hurtCreature(s, club, 5, g.id);
  assert.ok(s.items.some((i) => i.kind === "Keule" && i.at === club.at), "its pocket's club where it died");
});
