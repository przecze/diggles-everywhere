// The crystal world's creatures beside their scenes, as their scripts have them: the spider's ways (spinne.tcl: hang,
// dead, still, explore, stray), its playing dead when losing (after_fight), what it leaves (Spinne_tot); the crystal
// brood (brut.tcl: find_enemy_far, call_others, its idle things); the monsters' fights with each other (each class's
// get_enemy_classes: data.ts ENEMIES); the templates' infos; the models having every clip the view asks for.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { hurtCreature } from "../src/jungle/creatures.ts";
import { BLOWS, BROOD, CREATURE, ENEMIES, FRESS, PLANT, SPIDER } from "../src/jungle/data.ts";
import { rules } from "../src/jungle/rules.ts";
import { type Creature, type Gnome, type State, addCreature, at, placeObjects, spiderOf, spiderRemains } from "../src/jungle/state.ts";
import { NAMES } from "../src/names.ts";
import { INSTALLER_WORDS } from "../src/view/installerWords.ts";

const FLOOR = 10;
/** The cave under the camp (rows 19-21, x 12-29): its floor row. */
const CAVE = 21;
const scene = (id: string) => rules.create(rules.scenes!.find((x) => x.id === id)!.setup as never) as State;
const run = (s: State, n: number) => {
  for (let k = 0; k < n; k++) rules.tick!(s);
};
/** Ticks until `done` holds, up to `max`; -1 if it never does. */
const until = (s: State, max: number, done: () => boolean) => {
  for (let k = 0; k < max; k++) {
    if (done()) return k;
    rules.tick!(s);
  }
  return done() ? max : -1;
};
const row = (s: State, i: number) => Math.floor(i / s.w);
const col = (s: State, i: number) => i % s.w;

/** The spider scene's cave with no creature in it and one gnome of ours standing (told nothing) at x. */
function cave(x: number) {
  const s = scene("creature:Spinne");
  s.creatures = [];
  s.gnomes = s.gnomes.slice(0, 1);
  const g = s.gnomes[0];
  g.auto = false;
  g.at = at(s, x, CAVE);
  g.path = [];
  return { s, g };
}
const put = (s: State, g: Gnome, x: number, y = CAVE) => ((g.at = at(s, x, y)), (g.path = []));
const spider = (s: State, x: number, y: number, way: string, info: Parameters<typeof spiderOf>[0] = {}) => {
  const c = addCreature(s, "Spinne", at(s, x, y));
  c.spider = spiderOf({ ...info, way });
  return c;
};

test("a spider on its ceiling lets itself drop on a foe within its range below it (fallon approach), lands and goes for it", () => {
  const { s, g } = cave(13);
  const c = spider(s, 21, CAVE - 2, "hang");
  // Eight across: out of its range (5).
  run(s, SPIDER.look * 2 + 2);
  assert.equal(c.spider!.way, "hang");
  assert.equal(c.at, at(s, 21, CAVE - 2), "it holds on");
  put(s, g, 17);
  assert.ok(until(s, SPIDER.look + 1, () => c.spider!.way !== "hang") >= 0, "it lets go");
  assert.deepEqual(c.act?.seq.map(([k]) => k), ["haengen_zu_fallen"]);
  assert.ok(until(s, 60, () => row(s, c.at) === CAVE && !c.falls) >= 0, "fallen to the floor");
  run(s, 1);
  assert.deepEqual(c.act?.seq.map(([k]) => k), ["fallen_zu_stehen"], "it gets up");
  assert.ok(until(s, 120, () => c.target === g.id) >= 0, "and goes for the gnome");
});

test("fallon under: only one right under it (within 0.4 of its range); passed: one that went from one side to the other", () => {
  {
    const { s, g } = cave(17);
    const c = spider(s, 21, CAVE - 2, "hang", { fallon: "under" });
    run(s, SPIDER.look * 2 + 2);
    assert.equal(c.spider!.way, "hang", "four across is not under it");
    put(s, g, 22);
    assert.ok(until(s, SPIDER.look + 1, () => c.spider!.way !== "hang") >= 0, "one across is");
  }
  {
    const { s, g } = cave(18);
    const c = spider(s, 21, CAVE - 2, "hang", { fallon: "passed" });
    run(s, SPIDER.look * 2 + 2);
    assert.equal(c.spider!.way, "hang", "seen on its left only");
    put(s, g, 24);
    assert.ok(until(s, SPIDER.look + 1, () => c.spider!.way !== "hang") >= 0, "now on its right: it drops");
  }
});

test("a spider lying as dead gets up for a foe within 1.5 on its floor or one that strikes it from there, never for a shot from further off", () => {
  const { s, g } = cave(21);
  const c = spider(s, 25, CAVE, "dead");
  run(s, SPIDER.look * 3);
  assert.equal(c.spider!.way, "dead", "three away it lies on");
  // A shot from four tiles: it lies on (end_deceiving only within 1.5).
  hurtCreature(s, c, 0.05, g.id);
  run(s, 2);
  assert.equal(c.spider!.way, "dead");
  assert.equal(c.target, 0);
  put(s, g, 24);
  assert.ok(until(s, SPIDER.look + 1, () => c.spider!.way === "stray") >= 0, "beside it, it gets up");
  assert.ok(["tot_a_zu_drohen", "tot_a_zu_stehen"].includes(c.act!.seq[0][0]));
  assert.equal(c.target, g.id);

  // Struck from beside it: up at once, its getting up not broken off by the blow that set it off.
  const t = cave(24);
  const d = spider(t.s, 25, CAVE, "dead");
  hurtCreature(t.s, d, 0.05, t.g.id);
  assert.equal(d.spider!.way, "stray");
  const clip = d.act!.seq[0][0];
  run(t.s, 1);
  assert.equal(d.act?.seq[0][0], clip, "the getting up plays");
});

test("a still spider leaps at a foe on its floor more than 3 away and runs at a nearer one; then it strays", () => {
  const far = cave(19);
  const a = spider(far.s, 25, CAVE, "still");
  a.wait = 1;
  assert.ok(until(far.s, 5, () => a.target === far.g.id) >= 0);
  assert.equal(a.gait, "jump", "a long leap (its animset 2)");
  assert.equal(a.spider!.way, "stray");
  const near = cave(23);
  const b = spider(near.s, 25, CAVE, "still");
  b.wait = 1;
  assert.ok(until(near.s, 5, () => b.target === near.g.id) >= 0);
  assert.equal(b.gait, "run");
  // Nobody about (the one gnome up in the camp): it waits where it is.
  const none = cave(13);
  put(none.s, none.g, 40, FLOOR);
  const c = spider(none.s, 25, CAVE, "still");
  run(none.s, 200);
  assert.equal(c.at, at(none.s, 25, CAVE));
  assert.equal(c.spider!.way, "still");
});

test("an exploring spider without its base mark is a still one; with one it walks toward the colony, and runs home when it meets a foe", () => {
  {
    const { s } = cave(13);
    s.gnomes[0].at = at(s, 14, FLOOR);
    const c = spider(s, 26, CAVE, "explore");
    c.wait = 1;
    run(s, 3);
    assert.equal(c.spider!.way, "still");
  }
  const { s, g } = cave(13);
  // The colony up in the camp's west end; the mark at the spider's place, the cave's east end.
  put(s, g, 8, FLOOR);
  const c = spider(s, 28, CAVE, "explore");
  (s.story.infos ??= []).push({ cls: "Info_Pos_Spinne", x: 28.5, y: CAVE + 0.95, z: 7 });
  c.wait = 1;
  run(s, 3);
  assert.equal(c.spider!.base, at(s, 28, CAVE), "its base: the mark");
  assert.ok(c.spider!.goals!.length + (c.spider!.to !== undefined ? 1 : 0) > 0, "places to try");
  assert.ok(until(s, 600, () => c.path.length >= 4 && c.spider!.to !== undefined) >= 0, "it sets off");
  assert.equal(c.path[c.path.length - 1], c.spider!.to);
  assert.ok(col(s, c.spider!.to!) < 20, "west, toward the colony");
  // A foe on its way (in sight, within 5), once it is well off: it runs home to its base and waits there as a still one.
  assert.ok(until(s, 300, () => col(s, c.at) <= 23) >= 0, "on its way");
  g.at = c.path[1];
  g.path = [];
  assert.ok(until(s, SPIDER.contact + 2, () => c.spider!.way === "still") >= 0, "met");
  assert.equal(c.spider!.done, true);
  assert.equal(c.path[c.path.length - 1], c.spider!.base, "home");
  assert.equal(c.gait, "run");
});

test("what a spider leaves: its body to kick, which falls apart into its shell's ore after its clip; three in ten fall apart by themselves; squashed, the ore at once", () => {
  const { s, g } = cave(13);
  put(s, g, 40, FLOOR);
  spiderRemains(s, at(s, 20, CAVE), 0.5, null);
  const body = s.barrels.find((b) => b.kind === "Spinne_tot")!;
  run(s, 100);
  assert.equal(body.open, -1, "it lies until kicked");
  body.open = 0;
  run(s, SPIDER.clips.tot_a_zu_tod_b - 2);
  assert.ok(s.barrels.includes(body), "falling apart");
  run(s, 3);
  assert.ok(!s.barrels.includes(body), "gone");
  const ore = s.items.filter((i) => i.kind === "Kristallerz" && i.shell);
  assert.equal(ore.length, 1);
  assert.equal(ore[0].at, at(s, 20, CAVE));

  spiderRemains(s, at(s, 24, CAVE), 0.5, SPIDER.apart);
  const self = s.barrels.find((b) => b.kind === "Spinne_tot")!;
  run(s, SPIDER.apart + SPIDER.clips.tot_a_zu_tod_b + 2);
  assert.ok(!s.barrels.includes(self), "fell apart by itself");
  assert.equal(s.items.filter((i) => i.shell).length, 2);

  // Killed in fights: a body each, about three in ten falling apart by themselves.
  let apart = 0;
  for (let k = 0; k < 60; k++) {
    const c = spider(s, 14 + (k % 10), CAVE, "stray");
    hurtCreature(s, c, 5, 0);
    const b = s.barrels[s.barrels.length - 1];
    assert.equal(b.kind, "Spinne_tot");
    if (b.apart !== undefined) apart++;
    s.barrels.pop();
  }
  assert.ok(apart >= 8 && apart <= 32, `${apart} of 60`);
  // Squashed by a trap: the ore at once, no body.
  const c = spider(s, 18, CAVE, "stray");
  c.trapped = { how: "splat", t: 0 };
  const items = s.items.length;
  hurtCreature(s, c, 5, 0);
  assert.equal(s.barrels.length, 0);
  assert.equal(s.items.length, items + 1);
  assert.ok(s.items[s.items.length - 1].shell);
});

test("a spider losing its fight plays dead, and the gnomes fighting it of their own accord let it be", () => {
  const s = scene("creature:Spinne");
  const ids = s.creatures.map((c) => c.id);
  const tell = rules.scenes!.find((x) => x.id === "creature:Spinne")!.steps[0];
  let feigned: Creature | undefined;
  for (let t = 0; t < 1500 && !feigned; t++) {
    if (t === tell.at) rules.apply!(s, tell.seat ?? 0, tell.command as never);
    const was = new Map(s.creatures.map((c) => [c.id, c.spider?.way]));
    rules.tick!(s);
    feigned = s.creatures.find((c) => ids.includes(c.id) && was.get(c.id) !== "dead" && c.spider?.way === "dead");
  }
  assert.ok(feigned, "one played dead");
  assert.deepEqual(feigned!.act?.seq.map(([k]) => k), ["stehen_zu_drohen", "drohen_get_tot_a"]);
  assert.equal(feigned!.target, 0);
  assert.ok(feigned!.hp < SPIDER.hurt);
  run(s, 3);
  assert.ok(!s.gnomes.some((g) => g.job?.j === "fight" && (g.job as { creature?: number }).creature === feigned!.id && !(g.job as { told?: boolean }).told), "nobody fights it of their own accord");
});

test("a crystal brood that sees a foe roars, tells the broods of its kind within 10, and they go for it; beyond twice its range it gives it up", () => {
  const s = scene("creature:Kristallbrut");
  const [a, b] = s.creatures;
  for (const g of s.gnomes) g.auto = false;
  a.wait = 1;
  b.wait = 1;
  assert.ok(until(s, 40, () => !!a.target) >= 0, "the near one sees the gnomes");
  assert.ok(BROOD.roar.some((r) => r[0] === a.act?.seq[0][0]), "and roars");
  assert.ok(b.told?.includes(a.target), "the other is told");
  assert.ok(until(s, 40, () => b.target === a.target) >= 0, "and goes for the same gnome, past its own sight");
  // The foe gone far off: given up.
  const g = s.gnomes.find((x) => x.id === a.target)!;
  s.gnomes = [g];
  g.at = at(s, 1, FLOOR);
  g.path = [];
  a.at = at(s, 39, FLOOR);
  a.path = [];
  a.act = undefined;
  run(s, 2);
  assert.equal(a.target, 0, "more than 20 away");
});

test("an idle brood sneaks a few steps, stamps, waits and roars, each played out before the next, and pees now and then", () => {
  const s = scene("creature:Kristallbrut");
  // (One gnome left, down in the cave out of its sight.)
  s.gnomes = s.gnomes.slice(0, 1);
  s.gnomes[0].auto = false;
  s.gnomes[0].at = at(s, 13, CAVE);
  s.gnomes[0].path = [];
  s.creatures = s.creatures.slice(0, 1);
  const c = s.creatures[0];
  const clips = new Set<string>();
  let walked = false;
  for (let t = 0; t < 6000; t++) {
    rules.tick!(s);
    for (const [k] of c.act?.seq ?? []) clips.add(k);
    if (c.path.length && c.gait === undefined) walked = true;
  }
  assert.ok(walked, "it sneaks about (its walk, schleichen)");
  for (const k of ["trappeln", "warten_c", "bruellen_a", "pinkeln_loop"]) assert.ok(clips.has(k), k);
  for (const k of clips) assert.ok(k in BROOD.clips, `${k} has its length`);
});

test("monsters fight each other by their classes' enemies: a spider and a brood go for each other; plants poison and spit at both", () => {
  assert.ok(ENEMIES.Spinne.includes("Kristallbrut") && ENEMIES.Kristallbrut.includes("Spinne"));
  assert.ok(!ENEMIES.Kristallbrut.includes("Kristallbrut"), "never its own kind");
  for (const k of ["Spinne", "Kristallbrut"]) assert.ok(PLANT.kinds.includes(k as never) && FRESS.kinds.includes(k as never), k);
  const { s, g } = cave(13);
  put(s, g, 40, FLOOR);
  const sp = spider(s, 18, CAVE, "stray");
  const br = addCreature(s, "Kristallbrut", at(s, 22, CAVE));
  sp.wait = 1;
  br.wait = 1;
  assert.ok(until(s, 60, () => sp.target === br.id || br.target === sp.id) >= 0, "they meet");
  let killed: { kind?: string; by?: number } | undefined;
  for (let t = 0; t < 3000 && !killed; t++) {
    const ev = rules.tick!(s) as unknown as { e: string; kind?: string; by?: number }[];
    killed = (ev ?? []).find((e) => e.e === "killed");
  }
  assert.ok(killed, "one beat the other");
  assert.ok(killed!.by === sp.id || killed!.by === br.id);
});

test("a level's spider takes its way from its template's info; one placed at a ceiling hangs in the open tile under it; a dead one its init", () => {
  const { s } = cave(13);
  // At the cave's ceiling: the template's y a hair over the open row's top (in the rock row 18).
  placeObjects(s, [{ cls: "Spinne", x: 20.5, y: CAVE - 2 - 0.02, z: 7, spider: { way: "hang", fallon: "under", range: 4 } } as never]);
  const c = s.creatures[s.creatures.length - 1];
  assert.equal(c.at, at(s, 20, CAVE - 2));
  assert.deepEqual({ way: c.spider!.way, fallon: c.spider!.fallon, range: c.spider!.range, explore: c.spider!.explore }, { way: "hang", fallon: "under", range: 4, explore: SPIDER.explore });
  assert.equal(spiderOf({ way: "nonsense" }).way, "stray", "unknown: it strays");
  placeObjects(s, [{ cls: "Spinne_tot", x: 24.5, y: CAVE + 0.95, z: 7, init: "erz" } as never, { cls: "Spinne_tot", x: 26.5, y: CAVE + 0.95, z: 7, init: "spinne" } as never]);
  const [erz, body] = s.barrels.slice(-2);
  assert.equal(erz.apart, s.tick + SPIDER.apart, "erz: it falls apart a second in");
  assert.equal(body.apart, undefined, "spinne: it lies until kicked");
});

test("every creature, and a spider's body, has a name the installer's own words give in every language", () => {
  const missing = [...Object.keys(CREATURE), "Spinne_tot"].filter((k) => !NAMES[k] || !INSTALLER_WORDS[NAMES[k]]);
  assert.deepEqual(missing, []);
});

const models = new URL("../../../game-assets/models/", import.meta.url);
const clipsOf = (file: string) => {
  const b = readFileSync(new URL(file, models));
  const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8")) as { animations?: { name: string }[] };
  return new Set((json.animations ?? []).map((a) => a.name));
};

test("the spider's and the brood's models have every clip the rules and the view play", { skip: !existsSync(new URL("spinne.glb", models)) }, () => {
  const view = readFileSync(new URL("../src/view/jungle3d.ts", import.meta.url), "utf8");
  // The clips named in the view's spider and brood branches, its death and trap tables and the body.
  const named = (from: string, to: string) => [...view.slice(view.indexOf(from), view.indexOf(to, view.indexOf(from))).matchAll(/"([a-z_]+_[a-z_]+|drohen|standard|warten_a|standanim)"/g)].map((m) => m[1]);
  const spider = new Set([...Object.keys(SPIDER.clips), ...named('if (c.kind === "Spinne") {', "    // The caterpillar crawls"), "panzer_b", "tot_a_stellen", "tot_a_zu_tod_b", "drohen_get_tot_a", "stehen_plattmach_tot", "stehen_plattmach_reanim"]);
  const brood = new Set([...Object.keys(BROOD.clips), ...named('if (c.kind === "Kristallbrut" || c.kind === "Lavabrut") {', "    // The giant hamster"), "vorne_get_tot", "plattmach_tot", "plattmach_reanim", "versteinert_tot", "versteinert_reanim"]);
  const has = { spinne: clipsOf("spinne.glb"), brut: clipsOf("brut.glb") };
  assert.deepEqual([...spider].filter((k) => !has.spinne.has(k)), []);
  assert.deepEqual([...brood].filter((k) => !has.brut.has(k) && k !== "Kristallbrut"), []);
  assert.ok(spider.size > 20 && brood.size > 15);
});

test("every blow a creature strikes is a clip of its model, so the view plays the blow the rules drew", { skip: !existsSync(new URL("classes.json", models)) }, () => {
  const classes = JSON.parse(readFileSync(new URL("classes.json", models), "utf8")) as Record<string, { model?: string }>;
  const lost: string[] = [];
  for (const [table, moves] of Object.entries(BLOWS.moves)) {
    const kind = table.split(":")[0];
    const model = classes[kind]?.model;
    if (!(kind in CREATURE) || !model || !existsSync(new URL(model, models))) continue;
    const has = clipsOf(model);
    lost.push(...moves.filter(([clip]) => !has.has(clip)).map(([clip]) => `${table} ${clip}`));
  }
  assert.deepEqual(lost, []);
});

test("every clip the importer asks for is in its model: none is left out for a frame of another shape", { skip: !existsSync(new URL("krake.glb", models)) }, () => {
  const manifest = JSON.parse(readFileSync(new URL("../../../tools/import/models.json", import.meta.url), "utf8")) as Record<string, { obj: string; out?: string; clips?: string[] | string; each_clip?: boolean }[]>;
  const gnome = readFileSync(new URL("../../../re/tools/gnome_clips.txt", import.meta.url), "utf8").trim().split(",");
  // The clips the installer's model files name without a frame (nothing to export).
  const empty = new Set(["krake tod", "frau schiessen_flinte_end", "drache speien_a_zu_b", "fenrir kampf_stand", "fifi laufen_end", "fifi laufen_end_g"]);
  const lost: string[] = [];
  for (const entries of Object.values(manifest))
    for (const e of entries) {
      const clips = e.clips === "@gnome_clips" ? gnome : e.clips;
      if (!Array.isArray(clips) || e.each_clip) continue;
      // (A model exported under a name of its own, "out": the king in bed, Fenris's classes.)
      const file = (e.out ?? e.obj).replace(/[^A-Za-z0-9_.-]/g, "_") + ".glb";
      if (!existsSync(new URL(file, models))) continue;
      const has = clipsOf(file);
      lost.push(...clips.filter((c) => !has.has(c) && !empty.has(`${e.obj} ${c}`)).map((c) => `${e.obj} ${c}`));
    }
  // (The octopus swung, the dragon died, the disco lit up, Odin's hand rang the clock in none of their clips before.)
  assert.deepEqual(lost, []);
});
