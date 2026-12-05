// Regression tests for the owner's notes on fights and creatures (cluster D3 of 2026-11-21): a gnome passing a fight joins
// it (genericfight.tcl fight_help), the slingshot shoots, a fall takes no life (CAct_Fall).
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { BLOWS, USER, WALL_BLOWS, blow } from "../src/jungle/data.ts";
import { creatureFighter, gnomeFighter } from "../src/jungle/creatures.ts";
import { rules } from "../src/jungle/rules.ts";
import { type State, addCreature, xyOf } from "../src/jungle/state.ts";

const scene = (id = "creature:Wuker") => rules.create(rules.scenes!.find((x) => x.id === id)!.setup as never) as State;
const mine = (s: State) => s.gnomes.filter((g) => g.owner === 0 && !g.baby);
const jobOf = (g: { job: { j: string } | null }) => g.job?.j;
const give = (s: State, c: unknown) => (rules.validate(s, 0, c as never), rules.apply(s, 0, c as never));

test("a gnome that comes by a fight joins it, also when the fighter was sent by the player (the owner 11-19 22:27)", () => {
  const s = scene();
  s.creatures = [];
  const [a, b, ...rest] = mine(s);
  for (const g of rest) g.at = a.at - 30 * s.w; // the others far off
  const [ax, ay] = xyOf(s, a.at);
  const w = addCreature(s, "Wuker", ay * s.w + ax + 2);
  // b is far away, busy with nothing.
  b.at = ay * s.w + ax - 12;
  b.job = null;
  b.userAt = -USER.shield * 2;
  give(s, { c: "tell", gnomes: [a.id], act: "attack", x: 0, y: 0, target: w.id });
  for (let t = 0; t < 30; t++) rules.tick(s);
  assert.notEqual(jobOf(b), "fight", "far off, it isn't called");
  // Now it comes by, within four tiles of the fighter.
  b.at = a.at - 3;
  b.path = [];
  for (let t = 0; t < 30; t++) rules.tick(s);
  assert.equal(jobOf(b), "fight", `called to help: ${JSON.stringify(b.job)}`);
});

test("a gnome walking on the player's order within 15 s keeps walking past (evt_task_attack ignored after a userevent)", () => {
  const s = scene();
  s.creatures = [];
  const [a, b, ...rest] = mine(s);
  for (const g of rest) g.at = a.at - 30 * s.w;
  const [ax, ay] = xyOf(s, a.at);
  const w = addCreature(s, "Wuker", ay * s.w + ax + 2);
  give(s, { c: "tell", gnomes: [a.id], act: "attack", x: 0, y: 0, target: w.id });
  b.at = a.at - 3;
  // (Just told something by the player.)
  b.userAt = s.tick;
  for (let t = 0; t < 20; t++) rules.tick(s);
  assert.notEqual(jobOf(b), "fight");
});

// The clips the fight rules pick must be in the models the import exports, or the view quietly shows another
// (the slingshot's shot, schiessen_katschi, was never exported: the owner 11-17 20:25 "Sling shooting not implemented at
// all eh?"; the gnomes' and the trolls' other blows neither).
test("every blow the fight rules can pick is a clip the gnome and troll models are exported with", () => {
  const gnome = new Set(readFileSync(new URL("../../../re/tools/gnome_clips.txt", import.meta.url), "utf8").trim().split(","));
  const models = JSON.parse(readFileSync(new URL("../../../tools/import/models.json", import.meta.url), "utf8")) as Record<string, { obj: string; clips: string[]; links?: number[] }[]>;
  const troll = models["troll.3db"].find((e) => e.obj === "troll")!;
  for (const pose of ["kungfu", "sword", "twohand", "ballist", "bogen"]) for (const [clip] of BLOWS.moves[pose]) assert.ok(gnome.has(clip), `gnome ${pose}: ${clip}`);
  for (const [clip] of WALL_BLOWS.gnome) assert.ok(gnome.has(clip), clip);
  for (const table of ["Troll", "Troll:sword", "Troll:twohand"]) for (const [clip] of BLOWS.moves[table]) assert.ok(troll.clips.includes(clip), `troll: ${clip}`);
  for (const clip of ["schwert_warten_a", "speer_warten_a", "sitzen_wuerfeln", "sitzen_kartenmischen", "sitzen_kartenausspielen", "sitzen_kartenwarten"]) assert.ok(troll.clips.includes(clip), `troll: ${clip}`);
  assert.deepEqual(troll.links, [0, 1], "the troll's hands, for its weapon and shield");
});

test("a troll from its template holds its weapon and strikes with it (the fortress guard's spear)", () => {
  const classes = JSON.parse(readFileSync(new URL("../../../game-assets/models/classes.json", import.meta.url), "utf8")) as Record<string, { model: string }>;
  const cat = JSON.parse(readFileSync(new URL("../../../game-assets/world/urwald.json", import.meta.url), "utf8")) as { pieces: { n: string; o: unknown[][] }[] };
  const guard = cat.pieces.find((p) => p.n === "urw_unq_troll_012_a")!.o.find((o) => o[0] === "Troll")![5] as { weapon?: string };
  assert.equal(guard.weapon, "Lanze_1");
  for (const kind of ["Lanze_1", "Lanze_2", "Dolch_1", "Keule"]) assert.ok(classes[kind]?.model, `a model for ${kind}`);
  const s = scene();
  const g = mine(s)[0];
  const c = addCreature(s, "Troll", g.at + 1);
  const bare = blow(creatureFighter(c), gnomeFighter(g, true), () => 0.5);
  c.weapon = "Lanze_1";
  const armed = blow(creatureFighter(c), gnomeFighter(g, true), () => 0.5);
  assert.match(armed.clip, /^speer_/);
  // (By the engine's law: √(0.75 / 0.2) × the spear rows' 0.2, against the fists' 0.55 to 0.6: a spear's blow is
  // a little lighter than the troll's own slap.)
  assert.notEqual(armed.damage, bare.damage);
});

test("a fall takes no life, whatever the height (CAct_Fall: no damage; The owner 11-19 22:26 \"No fall damage?\")", () => {
  const s = scene();
  s.creatures = [];
  const g = mine(s)[0];
  const hp = g.hp;
  g.falls = true;
  for (let t = 0; t < 200 && g.falls; t++) rules.tick(s);
  assert.equal(g.hp, hp);
});

test("a big group all strike a troll: three from each side, each standing apart (the owner 11-21 23:28)", () => {
  const s = scene();
  s.creatures = [];
  const all = mine(s);
  const [ax, ay] = xyOf(s, all[0].at);
  const troll = addCreature(s, "Troll", ay * s.w + ax + 8);
  troll.hp = 500;
  give(s, { c: "tell", gnomes: all.map((g) => g.id), act: "attack", x: 0, y: 0, target: troll.id });
  const struck = new Set<number>();
  for (let t = 0; t < 900 && struck.size < Math.min(all.length, 5); t++) {
    for (const g of all) g.hp = 1;
    for (const e of rules.tick(s) as { e: string; by?: number; target?: number }[]) if (e.e === "hit" && e.target === troll.id) struck.add(e.by!);
  }
  assert.ok(struck.size >= Math.min(all.length, 5), `${struck.size} of ${all.length} struck it`);
  const standing = all.filter((g) => !g.path.length && Math.abs((g.at % s.w) - (troll.at % s.w)) === 1);
  const places = new Set(standing.map((g) => `${g.at}:${g.dx.toFixed(2)}`));
  assert.equal(places.size, standing.length, `each its own place: ${[...places].join(" ")}`);
});
