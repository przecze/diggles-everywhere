// What the story scenes leave on the things that outlive them is the game's (scenemarks.ts): sent with the scene's end,
// cleaned, merged over what earlier scenes left, let go with its thing, and a building's lights and sources freed as it
// is taken down (genericprod.tcl prepare_packtobox).
import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "../src/index.ts";
import { setupTicks } from "../src/jungle/data.ts";
import { keepMarks, takeDown } from "../src/jungle/scenemarks.ts";
import type { SceneMark, State } from "../src/jungle/state.ts";

const stone = () => rules.create(rules.scenes.find((x) => x.id === "item:Stein")!.setup as never) as unknown as State;
const src = { type: 9, off: [0, -1, 0.5], dir: [0, 0.02, 0], most: 64, rate: 2, fog: false, link: -1, radius: 0, body: false, part: -1 };
/** A scene on show for seat 0, numbered n. */
const showing = (s: State, n: number) => (s.scenes = { ...(s.scenes ?? { n: 0 }), n, on: [{ n, seq: "brains_hebel_b_148", seat: 0, at: s.tick }] });
const end = (s: State, n: number, marks: unknown, wait = false) => {
  const c = { c: "sceneEnd", n, marks, ...(wait ? { wait } : {}) } as never;
  rules.validate(s as never, 0, c);
  return rules.apply(s as never, 0, c);
};

test("a scene's end keeps what it left on the things, cleaned: only a mark's parts, only names of things", () => {
  const s = stone();
  const g = s.gnomes[0];
  showing(s, 1);
  end(s, 1, {
    [`g${g.id}`]: { skins: { 0: 3, 1: 7, 99: 1, x: 2 }, light: { off: [0, -1, 0], rgb: [1, 0.5, 0.2], r: 4, on: true, bogus: 1 }, junk: true },
    "t:Kristall_gross@12.5,-30,4": { sources: { 2: { on: true, src }, 3: { src: null }, 40: { on: true }, 4: { src: { ...src, type: "fire" } } } },
    "this@20,-11.5,3": { hidden: true },
    "o3": { light: { on: true } },
    "g1; drop": { hidden: true },
    "p": { hidden: true },
  });
  const left = s.scenes!.left!;
  assert.deepEqual(Object.keys(left).sort(), [`g${g.id}`, "t:Kristall_gross@12.5,-30,4", "this@20,-11.5,3"].sort(), "what a scene summons goes with it; a name of nothing is no name");
  assert.deepEqual(left[`g${g.id}`], { skins: { 0: 3, 1: 7 }, light: { off: [0, -1, 0], rgb: [1, 0.5, 0.2], r: 4, on: true } });
  // A slot past the sixteen, a set-up that isn't one: left out; freed (null) and switched alone kept as they are.
  assert.deepEqual(left["t:Kristall_gross@12.5,-30,4"], { sources: { 2: { on: true, src }, 3: { src: null } } });
  assert.deepEqual(left["this@20,-11.5,3"], { hidden: true });
  assert.equal(s.scenes!.on.length, 0, "the scene is over");
});

test("a later scene's marks go over an earlier's part by part; a thing gone takes its marks along", () => {
  const s = stone();
  const [a, b] = s.gnomes;
  showing(s, 1);
  end(s, 1, { [`g${a.id}`]: { skins: { 0: 3, 1: 7 }, sources: { 1: { on: true, src } } }, [`g${b.id}`]: { skins: { 2: 1 } } });
  showing(s, 2);
  // Played to its end on one screen of several: kept at once, the scene still on for the others' moment.
  s.scenes!.on[0].hold = s.tick;
  end(s, 2, { [`g${a.id}`]: { skins: { 1: 2 }, sources: { 1: { on: false }, 5: { src } } } }, true);
  assert.equal(s.scenes!.on.length, 1, "waits for the others");
  assert.deepEqual(s.scenes!.left![`g${a.id}`], { skins: { 0: 3, 1: 2 }, sources: { 1: { on: false }, 5: { src } } });
  assert.deepEqual(Object.keys(s.scenes!.left!), [`g${b.id}`, `g${a.id}`], "the last touched last");
  // The gnome dies: at the next scene's end its marks are let go.
  s.gnomes = s.gnomes.filter((x) => x !== b);
  keepMarks(s, {});
  assert.deepEqual(Object.keys(s.scenes!.left!), [`g${a.id}`]);
});

test("at most 400 things marked: the oldest go first", () => {
  const s = stone();
  const many: Record<string, SceneMark> = {};
  for (let k = 0; k < 7; k++) {
    for (let i = 0; i < 64; i++) many[`p${k}_${i}`] = { hidden: true };
    keepMarks(s, many);
    for (const key of Object.keys(many)) delete many[key];
  }
  const keys = Object.keys(s.scenes!.left!);
  assert.equal(keys.length, 400);
  assert.ok(!keys.includes("p0_0") && keys.includes("p6_63"), "the newest kept");
  // At most 64 in one scene's end.
  keepMarks(s, Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`pz${i}`, { hidden: false }])));
  assert.equal(Object.keys(s.scenes!.left!).filter((k) => k.startsWith("pz")).length, 64);
});

test("taken down or destroyed, a building's scene lights and sources go with its own; its looks stay", () => {
  const s = stone();
  s.scenes = { n: 0, on: [], left: { b7: { light: { on: true }, sources: { 1: { on: true } }, skins: { 0: 2 } }, b8: { light: { r: 3 } }, g1: { light: { on: true } } } };
  takeDown(s, 7);
  takeDown(s, 8);
  takeDown(s, 1);
  assert.deepEqual(s.scenes.left, { b7: { skins: { 0: 2 } }, g1: { light: { on: true } } });
});

test("a store's first step of being taken down frees what a scene left burning on it (prod_builddown_rep: prepare_packtobox)", () => {
  const scene = rules.scenes.find((x) => x.id === "building:Lager")!;
  const s = rules.create(scene.setup) as unknown as State;
  for (const step of scene.steps) rules.apply(s as never, step.seat ?? 0, step.command);
  for (let t = 0; t < 4000 && !s.buildings.some((b) => b.kind === "Lager" && b.built); t++) rules.tick(s as never);
  const store = s.buildings.find((b) => b.kind === "Lager" && b.built)!;
  assert.ok(store, "the store stands");
  const key = `b${store.id}`;
  showing(s, (s.scenes?.n ?? 0) + 1);
  end(s, s.scenes!.n, { [key]: { light: { on: true, rgb: [1, 0.6, 0.2], r: 3 }, sources: { 0: { on: true, src } }, skins: { 1: 4 } } });
  assert.ok(s.scenes!.left![key]?.light, "kept while it stands");
  rules.apply(s as never, 0, { c: "pack", building: store.id } as never);
  for (let t = 0; t < 3000 && store.progress >= setupTicks(store.kind); t++) rules.tick(s as never);
  assert.ok(store.progress < setupTicks(store.kind) && s.buildings.includes(store), "being taken down");
  assert.deepEqual(s.scenes!.left![key], { skins: { 1: 4 } }, "its light out and its sources freed at the first step");
  for (let t = 0; t < 3000 && s.buildings.includes(store); t++) rules.tick(s as never);
  assert.ok(!s.buildings.includes(store), "packed");
  keepMarks(s, {});
  assert.equal(s.scenes!.left![key], undefined, "packed into its box, the thing is gone");
});
