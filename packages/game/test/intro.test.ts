// The Introduction (intro.ts; GameScripts/oberwelt.tcl, single_Tutorial.tcl, classes/story/Trigger_Tutorial.tcl): the
// surface map from its three templates, a player who does what the elf asks from her first line to tut_2500 (the
// camera, choosing and walking, the coal, the fireplace from its box, felling, packing, the work clock, the tent,
// the newcomers, grilled mushrooms, the tunnel, the cave, the stonemason, the boundary stone, the shaft, the training
// dummies), what the lessons hold back until she shows it, the dummies as misc_items.tcl has them, and a lesson
// gnome's death. On the installer's own templates.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { TICKS_PER_S } from "../src/jungle/data.ts";
import { attackRefusal } from "../src/jungle/fenris.ts";
import { INTRO, LESSONS } from "../src/jungle/intro.ts";
import { placeable, rules } from "../src/jungle/rules.ts";
import { HELD, type State } from "../src/jungle/state.ts";
import { introLevel } from "../src/world/level.ts";

const D = new URL("../../../game-assets/data/", import.meta.url).pathname;
const real = existsSync(D + "BlockDB1.BDB") && existsSync(D + "Templates/obw_tutorial.pmp");
const index = new Map<string, string>();
const files = async (name: string) => {
  if (!index.size) for (const f of readdirSync(D, { recursive: true }) as string[]) index.set("data/" + f.toLowerCase(), D + f);
  return index.has(name.toLowerCase()) ? new Uint8Array(readFileSync(index.get(name.toLowerCase())!)) : null;
};

const COLLIDE = JSON.parse(readFileSync(new URL("../../../game-assets/world/collide.json", import.meta.url), "utf8"));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const begin = async (): Promise<State> => {
  const level = await introLevel(files);
  // With what keeps a building out, as the game has it (prepare.ts): the scenery and the invisible collision boxes.
  return rules.create({ seed: 1, players: [{ name: "P", controller: "human" }], scenario: "intro", options: { level, collide: COLLIDE } } as never) as State;
};
/** A command as the player's: false when refused. */
const give = (s: State, c: unknown) => {
  try {
    rules.validate(s, 0, c as never);
  } catch {
    return false;
  }
  rules.apply(s, 0, c as never);
  return true;
};

/**
 * A player who does what the elf asks, as the checks ask it: the screen's reports (`look`), each line heard at once,
 * each scene clicked away, and the orders a player gives with the mouse. Runs until the lessons end or `limit`
 * seconds of game time; returns the possibilities the lessons went through, in order, and the scenes played.
 */
function follow(s: State, limit: number) {
  const t = s.intro! as Any;
  const S = s as Any;
  let cam: number[] = [t.pos[0], t.pos[1] - 1.1, 1.5, -0.2, 0];
  let sel: number[] = [];
  let open: { k: string; id: number } | null = null;
  let place: number[] | null = null;
  const look = () => give(s, { c: "look", sel, open, cam, place });
  const G = (k: number) => S.gnomes.find((g: Any) => g.id === t.g[k]);
  const fire = () => S.buildings.find((b: Any) => b.owner === 0 && b.kind === "Feuerstelle");
  const boxOf = (kind: string) => S.items.find((i: Any) => i.holds === kind) ?? null;
  const heldBox = (kind: string) => {
    for (const g of S.gnomes) for (const h of g.inv) if (h.holds === kind) return h;
    return null;
  };
  const floorRow = (x: number, y0: number) => {
    for (let y = y0 - 3; y < y0 + 4; y++) if (S.tiles[y * S.w + x] === 0 && S.tiles[(y + 1) * S.w + x] !== 0) return y;
    return y0;
  };
  const unpackNear = (item: number, x: number, y: number) => {
    for (let d = 0; d < 20; d++) for (const sx of [x + d, x - d]) if (give(s, { c: "unpack", item, x: sx, y: floorRow(sx, y) })) return true;
    return false;
  };
  const walk = (g: Any, x: number, y: number) => give(s, { c: "tell", gnomes: [g.id], act: "walk", x: Math.floor(x), y: floorRow(Math.floor(x), Math.floor(y)) });
  const idle = (g: Any) => !g.job || ["fun", "talk", "stroll"].includes(g.job.j);
  const did = new Set<string>();
  const once = (k: string, f: () => unknown) => void (did.has(k) || (did.add(k), f()));
  const went: string[] = [];
  const seqs: string[] = [];
  let was = "";
  let wander = 0;
  for (let k = 0; k < limit * TICKS_PER_S && t.stage === "lessons" && !s.winners; k++) {
    for (const e of rules.tick!(s) as Any[])
      if (e.e === "story") {
        seqs.push(e.seq);
        const n = S.scenes?.on?.find((x: Any) => x.seq === e.seq)?.n;
        if (n !== undefined) give(s, { c: "sceneEnd", n });
      }
    if (t.waitLine !== undefined) give(s, { c: "heard", n: t.waitLine });
    const ck = t.check.join(",");
    if (ck !== was) went.push((was = ck));
    if (t.q.length || k % 5) continue;
    const c = G(0);
    const has = (x: string) => t.check.includes(x);
    if (has("tilted")) (cam = [...cam]), (cam[3] += 0.05), look();
    else if (has("zoomed")) (cam = [...cam]), (cam[2] += 0.2), look();
    else if (has("scrolled")) (cam = [...cam]), (cam[0] += 0.3), look();
    else if (has("selected") || has("reselected") || has("selectedForElf")) (sel = [c.id]), look();
    else if (has("deselected") || has("parked")) (sel = []), look();
    else if (has("wandered") && idle(c)) walk(c, t.pos[0] + (wander++ % 2 ? 2 : -2), t.pos[1] - 1);
    else if (has("atGate") && idle(c)) walk(c, t.goal[0] + 1, t.goal[1] - 1);
    else if (has("coalIn") && idle(c)) {
      const coal = S.items.find((i: Any) => i.id === t.coal);
      if (coal) give(s, { c: "tell", gnomes: [c.id], act: "pickup", x: coal.at % S.w, y: Math.floor(coal.at / S.w), target: coal.id });
    } else if (has("atElf") && idle(c) && t.elf.at) walk(c, t.elf.at[0], t.elf.at[1] + 1);
    else if (has("fireIn") || has("boxSelected")) {
      const box = boxOf("Feuerstelle");
      const who = G(1) ?? c;
      if (box && idle(who)) {
        (open = { k: "item", id: box.id }), look();
        give(s, { c: "tell", gnomes: [who.id], act: "pickup", x: box.at % S.w, y: Math.floor(box.at / S.w), target: box.id });
      }
    } else if (has("onMouse")) (place = [1, 0, 0]), (open = null), look();
    else if (has("green") || has("unbuilt") || has("fireUp")) {
      if (has("green")) (place = [1, 1, 0]), look();
      const hb = heldBox("Feuerstelle");
      if (hb && !S.buildings.some((b: Any) => b.box === hb.id)) {
        const m = S.mushrooms[0];
        unpackNear(hb.id, (m.at % S.w) + 3, Math.floor(m.at / S.w));
        (place = null), look();
      }
    } else if (has("coalDown")) {
      const hold = S.gnomes.find((g: Any) => g.inv.some((h: Any) => h.id === t.coal));
      if (hold && idle(hold)) once("coal", () => give(s, { c: "drop", gnome: hold.id, items: [t.coal], x: hold.at % S.w, y: Math.floor(hold.at / S.w) }));
    } else if (has("felled")) {
      const m = S.mushrooms.find((x: Any) => x.age > 0 && !x.fell);
      if (m && idle(c)) once("fell", () => give(s, { c: "tell", gnomes: [c.id], act: "fell", x: m.at % S.w, y: Math.floor(m.at / S.w), target: m.id }));
    } else if (has("fireSel") || has("gotWork") || has("packed")) {
      const f = fire();
      if (f) (open = { k: "building", id: f.id }), look(), once("pack", () => give(s, { c: "pack", building: f.id }));
    } else if (has("anySel") || has("anySel2")) (open = null), (sel = [t.g[0]]), look();
    else if (has("otherSel")) (sel = [t.g[1]]), look();
    else if (has("clock")) once("clock", () => give(s, { c: "worktime", gnome: t.who, start: t.begin, len: 6 }));
    else if (has("fireSel2") || has("unboxed")) {
      const id = boxOf("Feuerstelle")?.id ?? heldBox("Feuerstelle")?.id;
      if (id && !S.buildings.some((b: Any) => b.box === id)) {
        (open = { k: "item", id }), look();
        const m = S.mushrooms.find((x: Any) => x.age > 0);
        unpackNear(id, (m.at % S.w) + 3, Math.floor(m.at / S.w));
      }
    } else if (has("fireSel3")) {
      const f = fire();
      if (f) (open = { k: "building", id: f.id }), look();
    } else if (has("prodOk") && Array.isArray(t.comp) && t.comp[1] === 0) once("tent", () => give(s, { c: "order", building: fire().id, item: "Zelt", count: 1 }));
    else if (has("tentMade") || has("tentUp")) {
      const box = boxOf("Zelt") ?? heldBox("Zelt");
      const f = fire();
      if (box && f && !S.buildings.some((b: Any) => b.box === box.id)) unpackNear(box.id, f.x + 4, f.y);
    } else if (has("prodOk2")) {
      const f = fire();
      (open = { k: "building", id: f.id }), look();
      once("food", () => give(s, { c: "order", building: f.id, item: "Grillpilz", count: 3 }));
    } else if (has("ate2")) {
      const g = S.gnomes.find((x: Any) => x.id === t.who);
      const food = S.items.find((i: Any) => i.kind === "Grillpilz" && i.store === undefined);
      if (g && food && idle(g)) give(s, { c: "tell", gnomes: [g.id], act: "use", x: food.at % S.w, y: Math.floor(food.at / S.w), target: food.id });
    } else if (has("noneSel")) (sel = []), (open = null), look();
    else if (has("marked") && has("moreRight"))
      // The tunnel tool from the door to the left, as 1260h asks.
      once("tunnel", () => {
        const [x1, y1] = t.dig.d1;
        const [x2, y2] = t.dig.d2;
        give(s, { c: "dig", x: Math.floor(Math.min(x1, x2)), y: Math.floor(Math.min(y1, y2)), w: Math.ceil(Math.abs(x1 - x2)) + 1, h: 2 });
      });
    else if (has("caveMarked") || has("stonesFree")) once("cave", () => give(s, { c: "cave", size: 0, x: 2 * Math.round(t.dig.w1[0] / 2), y: floorRow(2 * Math.round(t.dig.w1[0] / 2), 29) }));
    else if (has("fireSel5") || has("fireUnsel2")) {
      const f = fire();
      if (f) (open = { k: "building", id: f.id }), look();
    } else if (has("stoneSet")) {
      const door2 = S.doors.find((d: Any) => d.id === t.door2);
      const box = boxOf("Grenzstein") ?? heldBox("Grenzstein");
      if (box && door2 && !S.buildings.some((b: Any) => b.box === box.id)) unpackNear(box.id, (door2.at % S.w) + 5, Math.floor(door2.at / S.w));
    } else if (has("marked2"))
      // A shaft down from the cave to the barracks, as 2018b asks.
      once("shaft", () => {
        const [x1, y1] = t.dig.d1;
        const [x2, y2] = t.dig.d2;
        const x = Math.floor(Math.min(x1, x2));
        give(s, { c: "dig", x: x % 2 ? x : x - 1, y: Math.floor(Math.min(y1, y2)), w: 2, h: Math.ceil(Math.abs(y2 - y1)) + 1 });
      });
    else if (has("nearPuppet")) {
      const d = S.creatures.find((x: Any) => x.id === t.dummy);
      if (d && idle(c)) walk(c, (d.at % S.w) - 4, Math.floor(d.at / S.w));
    } else if (has("hurt") || has("exp") || has("exp2")) {
      // The dummy on the left: a foe (the middle one is neutral, the right one the colony's own).
      const foe = S.creatures.find((x: Any) => x.kind === "Holzpuppe" && !x.side);
      for (const g of [G(0), G(1)].filter(Boolean)) if (foe && g.job?.j !== "fight") give(s, { c: "tell", gnomes: [g.id], act: "attack", x: foe.at % S.w, y: Math.floor(foe.at / S.w), target: foe.id });
    }
  }
  return { went, seqs };
}

test("the surface map is the original's: obw_tutorial, obw_wettkampf and obw_szene side by side, the trigger at its feet", { skip: !real && "no game-assets" }, async () => {
  const level = (await introLevel(files))!;
  assert.equal(level.w, 500);
  const o = level.objects.find((x) => x.cls === "Trigger_Tutorial")!;
  // obw_tutorial.tcl: 107.2 30.5, the template at 32 0, our tiles the world + ½.
  assert.deepEqual([o.x, o.y], [107.2 + 32 + 0.5, 30.5 + 0.5]);
  // Its two paddock gates (within 30), the two barracks doors and the three dummies to its left (the tournament's
  // things to its right).
  const near = (cls: string, r: number) => level.objects.filter((x) => x.cls === cls && Math.abs(x.x - o.x) < r && (r < 50 || x.x < o.x)).length;
  assert.deepEqual([near("Zauntor_a", 30), near("Tuer_kaserne", 110), near("Trainingspuppe", 110), near("Holzpuppe", 110)], [2, 2, 1, 2]);
  const s = await begin();
  assert.equal(s.intro?.stage, "lessons");
  assert.equal(s.gnomes.filter((g) => g.owner === 0).length, 1);
  assert.equal(s.gnomes.find((g) => g.owner === 0)?.name, "Charly");
});

test("the long collision box by the barracks keeps the camp's ground till the fireplace is to be packed, then moves 17 on", { skip: !real && "no game-assets" }, async () => {
  const s = await begin();
  const t = s.intro! as Any;
  // Her first check notes the doors, and with them the box (Trigger_Tutorial: `obj_query $door -class Info_Coll_o
  // -range 100 -limit 2`, the second: obw_tutorial's at 58).
  LESSONS.start.then(s, t, []);
  assert.ok(t.collbox, "noted with the doors");
  assert.ok(Math.abs(t.collbox[0] - (58 + 32 + 0.5)) < 0.01, `at ${t.collbox}`);
  const y = Math.floor(t.collbox[1] - 0.01);
  const blocked = () => [-2, -1, 0, 1].some((dx) => placeable(s, "Zelt", Math.floor(t.collbox[0]) + dx - 1, y, undefined, undefined, t.collbox[2]) === "something already stands there");
  const at = [...t.collbox];
  const before = [-2, -1, 0, 1].map((dx) => placeable(s, "Zelt", Math.floor(at[0]) + dx - 1, y, undefined, undefined, at[2]));
  assert.ok(blocked(), "no tent over it");
  // .truereturn..: `set_posx $collbox [expr {[get_posx $collbox]+17}]`.
  LESSONS.smoked.then(s, t, []);
  assert.ok(Math.abs(t.collbox[0] - at[0] - 17) < 1e-9);
  const after = [-2, -1, 0, 1].map((dx) => placeable(s, "Zelt", Math.floor(at[0]) + dx - 1, y, undefined, undefined, at[2]));
  assert.ok(!after.includes("something already stands there"), `${before} / ${after}`);
  assert.ok(blocked(), "where it went, no tent either");
});

test("a player who does what the elf asks gets through every lesson to tut_2500", { skip: !real && "no game-assets" }, async () => {
  const s = await begin();
  const { went, seqs } = follow(s, 3600);
  // (Odin's tournament follows: Trigger_Tutorial self_destroy, tournament.ts.)
  assert.equal(s.intro!.stage, "tournament", went.slice(-3).join(" | "));
  assert.equal(s.winners ?? null, null);
  // The scenes the lessons play, in order.
  assert.deepEqual(seqs.filter((x) => /^tut_/i.test(x)), ["Tut_1100", "Tut_2010", "Tut_2015", "Tut_2020", "Tut_2021", "tut_2500"]);
  // Through every lesson, in the original's order.
  const order = ["reached", "tilted", "zoomed", "scrolled", "selected", "deselected", "wandered", "coalIn", "atElf", "parked", "fireIn", "fireUp", "felled", "packed", "anySel", "clock", "unboxed", "tentMade", "tentUp", "prodOk2", "ate2", "noneSel", "tunnel", "stonesFree", "notMarked2", "fireSel5", "stoneSet", "tunnel2", "nearPuppet", "exp", "exp2"];
  let at = 0;
  for (const name of order) {
    const k = went.findIndex((c, i) => i >= at && c.split(",").includes(name));
    assert.ok(k >= 0, `${name} never checked (after ${went[at]})`);
    at = k;
  }
  // Four of them now, as the lessons brought them: Charly, Louise, Erik, Fiona.
  assert.deepEqual(s.intro!.g.map((id) => s.gnomes.find((g) => g.id === id)?.name), ["Charly", "Louise", "Erik", "Fiona"]);
  // The tunnel, the cave over it and the shaft dug.
  const w = s.w;
  const open = (x: number, y: number) => s.tiles[y * w + x] === 0;
  for (let x = 62; x <= 74; x++) assert.ok(open(x, 30), `tunnel at ${x}`);
  for (let y = 31; y <= 34; y++) assert.ok(open(38, y), `shaft at ${y}`);
  assert.ok(s.buildings.some((b) => b.kind === "Grenzstein" && b.built));
});

test("what the elf hasn't shown yet is held back: the dig tools, the fireplace's slots and its packing, the stones", { skip: !real && "no game-assets" }, async () => {
  const s = await begin();
  const S = s as Any;
  for (let k = 0; k < (INTRO.timer1 + 2) * TICKS_PER_S; k++) rules.tick!(s);
  const t = s.intro!;
  assert.deepEqual(t.noDig, [0, 1, 2, 3, 4]);
  assert.throws(() => rules.validate(s, 0, { c: "dig", x: 70, y: 29, w: 4, h: 2 } as never), /haven't come to that yet/);
  assert.throws(() => rules.validate(s, 0, { c: "cave", size: 0, x: 64, y: 30 } as never), /haven't come to that yet/);
  // The stones held where they lie once Louise is on her way (gnome1deselected...).
  LESSONS.parked.then(s, t, []);
  while (t.q.length) rules.tick!(s);
  const stones = S.items.filter((i: Any) => i.kind === "Stein" && t.locked?.includes(i.id));
  assert.ok(stones.length >= 5, String(stones.length));
  assert.ok(stones.every((i: Any) => i.claim === HELD));
  const g = s.gnomes.find((x) => x.owner === 0)!;
  assert.throws(() => rules.validate(s, 0, { c: "tell", gnomes: [g.id], act: "pickup", x: stones[0].at % s.w, y: Math.floor(stones[0].at / s.w), target: stones[0].id } as never), /stays where it is/);
});

import { digEnabled } from "../src/jungle/state.ts";

test("the dig tools: the experience decides them, in the Introduction its scripts alone (digenable0..4)", () => {
  // (The dig menu shows exactly these, the eraser while any is: view/index.ts mark, Diggles.exe the engine.)
  const s = { gnomes: [{ owner: 0, xp: { Stein: 0.2 } }, { owner: 0, xp: { Stein: 0.05 } }, { owner: 1, xp: { Stein: 0.9 } }] } as Any;
  assert.deepEqual(digEnabled(s, 0), [true, true, true, false, false], "the tunnel always, a cave by the best gnome's stone");
  s.intro = { stage: "lessons", noDig: [0, 1, 2, 3, 4] };
  assert.deepEqual(digEnabled(s, 0), [false, false, false, false, false], "the lessons' start holds every one");
  s.intro.noDig = [0, 2, 3, 4];
  assert.deepEqual(digEnabled(s, 0), [false, true, false, false, false], "only the tiny cave given (Trigger_Tutorial 937)");
  // The tournament alone: what no script took away stays given, whatever the experience (enable_digbrushes waits).
  s.intro = { stage: "tournament", noDig: [] };
  assert.deepEqual(digEnabled(s, 0), [true, true, true, true, true]);
  // The Introduction over: the experience again.
  s.intro.stage = "over";
  assert.deepEqual(digEnabled(s, 0), [true, true, true, false, false]);
});

test("the training dummies: the middle one neutral, the right one the colony's own; they never fall and strike back", { skip: !real && "no game-assets" }, async () => {
  const s = await begin();
  for (let k = 0; k < (INTRO.timer1 + 2) * TICKS_PER_S; k++) rules.tick!(s);
  const mid = s.creatures.find((c) => c.kind === "Trainingspuppe")!;
  const own = s.creatures.find((c) => c.kind === "Holzpuppe" && c.side === "own")!;
  const foe = s.creatures.find((c) => c.kind === "Holzpuppe" && !c.side)!;
  assert.equal(mid.side, "neutral");
  assert.ok(own && foe, "both wooden dummies");
  assert.ok((own.at % s.w) > (mid.at % s.w) && (foe.at % s.w) < (mid.at % s.w), "the own one right of the middle, the foe left");
  assert.ok(attackRefusal(s, own), "the colony's own can't be attacked");
  // A gnome by the foe, told to attack it: the dummy stays, the gnome learns to fight and takes blows.
  const g = s.gnomes.find((x) => x.owner === 0)!;
  Object.assign(g, { at: foe.at - 1, dx: 0.5, path: [], job: null });
  assert.ok(give(s, { c: "tell", gnomes: [g.id], act: "attack", x: foe.at % s.w, y: Math.floor(foe.at / s.w), target: foe.id }));
  const hp0 = g.hp;
  let low = hp0;
  for (let k = 0; k < 60 * TICKS_PER_S; k++) rules.tick!(s), (low = Math.min(low, g.hp));
  assert.ok(s.creatures.includes(foe), "the dummy never falls");
  assert.equal(foe.hp, 1, "its hit points back at once");
  assert.ok((g.xp.Kampf ?? 0) > 0, "experience from the fight");
  assert.ok(low < hp0, "it strikes back");
});

test("a lesson gnome's death ends the game (gnomedied: the elf despairs, game_over)", { skip: !real && "no game-assets" }, async () => {
  const s = await begin();
  // (Checked from the elf's first words on: gnomedied heads every list after gnomereached.)
  for (let k = 0; k < 120 * TICKS_PER_S && !s.intro!.check.includes("died"); k++) rules.tick!(s);
  assert.ok(s.intro!.check.includes("died"));
  const g = s.gnomes.find((x) => x.owner === 0)!;
  s.gnomes = s.gnomes.filter((x) => x !== g);
  const ev: Any[] = [];
  for (let k = 0; k < 20 * TICKS_PER_S && !s.winners; k++) ev.push(...(rules.tick!(s) as Any[]));
  assert.deepEqual(s.winners, []);
  assert.ok(ev.some((e) => e.e === "won"));
});

// The screen's half (view/intro.ts): the elf's words as get_text fills them in, the points of the picture as the
// engine's movescreen counts them, the texts and takes from the installer's files where they are.
import { tutorialText } from "../src/view/intro.ts";
import { screenFrac } from "../src/view/cutscene.ts";
import { loadTutorial } from "../src/view/story.ts";

test("the elf's words: names, hours, a gnome's gender, new lines (get_text)", () => {
  const vars = { gnomename1: "Charly", gnomename5: "Louise", gnomegender5: "female", begin: "3", end: "9" };
  assert.deepEqual(tutorialText("Adjust the working time of $gnomename5 from $begin till $end o'clock", vars), ["Adjust the working time of Louise from 3 till 9 o'clock"]);
  assert.deepEqual(tutorialText("For Odin's sake! |$gnomename1 is starving!", vars), ["For Odin's sake!", "Charly is starving!"]);
  // `_`: the pairs after it map a word of the line (Tcl's string map, left to right, the first pair that fits).
  assert.deepEqual(tutorialText("Gib $gnomegender5 zwei Pilze_male_ihm_female_ihr", vars), ["Gib ihr zwei Pilze"]);
  assert.deepEqual(tutorialText("Ask $gnomegender1_male_him_female_her", { gnomegender1: "male" }), ["Ask him"]);
});

test("a point of the picture: the scripts' 800 x 600, a negative one from the far edge (the engine)", () => {
  assert.deepEqual(screenFrac(400, 300), [0.5, 0.5]);
  assert.deepEqual(screenFrac(-200, -150), [0.75, 0.75]);
  assert.deepEqual(screenFrac(600, 340), [0.75, 340 / 600]);
});

const RAW = (process.env.GAME_DATA ?? "unpacked/data") + "/";
test("the Introduction's texts and takes, the first of each id (Tutorial_en.txt, Tutmarker_en.txt)", { skip: !existsSync(RAW + "Scripts/text/sequences/Tutorial_en.txt") && "no installer files" }, async () => {
  const raw = new Map<string, string>();
  for (const f of readdirSync(RAW, { recursive: true }) as string[]) raw.set("data/" + f.toLowerCase().replace(/\\/g, "/"), RAW + f);
  const w = (await loadTutorial(async (n) => (raw.has(n) ? new Uint8Array(readFileSync(raw.get(n)!)) : null)))!;
  assert.equal(w.locale, "en");
  assert.match(w.texts.get("1010a") ?? "", /^Ok! .*Charly/);
  assert.ok(w.texts.get("1001s")?.includes("$gnomename5"));
  assert.deepEqual(w.takes.get("1010a"), [0, 2.58515]);
  assert.deepEqual(w.takes.get("1105m"), [165.891828, 169.52]);
  // Every line the lessons say has its words.
  const said = new Set<string>();
  const src = readFileSync(new URL("../src/jungle/intro.ts", import.meta.url), "utf8");
  for (const m of src.matchAll(/(?:say|ticker)\("(\d{4}[a-z]?)"/g)) said.add(m[1]);
  for (const id of said) assert.ok(w.texts.has(id), `text ${id}`);
});

import { IntroScreen } from "../src/view/intro.ts";

test("a language switch in the middle of the lessons: the line on now and the tasks said again in the new one", { skip: !existsSync(RAW + "Scripts/text/sequences/Tutorial_en.txt") && "no installer files" }, async () => {
  const raw = new Map<string, string>();
  for (const f of readdirSync(RAW, { recursive: true }) as string[]) raw.set("data/" + f.toLowerCase().replace(/\\/g, "/"), RAW + f);
  // (A Polish installer's copy of the lessons' words where import.py's step `lang` puts it: two of its lines.)
  const pl = new TextEncoder().encode("1010a To jest Charly.\n1010z Najpierw nauka.\n");
  const file = async (n: string) => {
    const k = n.toLowerCase();
    return k === "lang/pl/data/scripts/text/sequences/tutorial_pl.txt" ? pl : raw.has(k) ? new Uint8Array(readFileSync(raw.get(k)!)) : null;
  };
  const g = globalThis as Any;
  const [doc, win] = [g.document, g.window];
  g.document = { documentElement: { lang: "en" } };
  g.window = globalThis;
  const said: string[] = [];
  const tasks: string[][] = [];
  const screen = new IntroScreen({
    scene: new Proxy({}, { get: () => () => [0, 0, 1, 0, 0] }) as never,
    send: () => {},
    file,
    muted: () => true,
    line: (l) => void (l && said.push(l.text.join(" "))),
    tasks: (x) => void tasks.push(x),
    look: () => ({}) as never,
    cut: () => false,
    tr: (x) => x,
    touch: () => false,
  });
  const settle = () => new Promise((r) => setTimeout(r, 100));
  try {
    const s = { tick: 0, gnomes: [], intro: { stage: "lessons", elf: { at: null, screen: null, hidden: true, line: { n: 1, id: "1010a" } }, view: { n: 0 }, ticker: ["1010z"], g: [] } } as Any;
    screen.update(s);
    await settle();
    assert.equal(said.length, 1);
    assert.match(said[0], /^Ok! .*Charly/);
    // ☰ → Settings → Polski: the line on now said again in it, the tasks too (they were read once per language).
    g.document.documentElement.lang = "pl";
    screen.update(s);
    await settle();
    assert.deepEqual(said.slice(1), ["To jest Charly."]);
    assert.deepEqual(tasks.at(-1), ["Najpierw nauka."]);
    // The same language on: nothing said twice.
    screen.update(s);
    await settle();
    assert.equal(said.length, 2);
  } finally {
    screen.destroy();
    g.document = doc;
    g.window = win;
  }
});

import { TOUCH } from "../src/view/intro.ts";
import { DE } from "../../client/src/i18n/de.ts";
import { PL } from "../../client/src/i18n/pl.ts";
import { RU } from "../../client/src/i18n/ru.ts";

test("her lines about keys and the mouse, said for a finger: every one of them, each in every language", () => {
  const keys: string[] = [];
  for (const line of Object.values(TOUCH)) line((text) => (keys.push(text), text), "Charly");
  assert.equal(keys.length, Object.keys(TOUCH).length);
  for (const [lang, table] of Object.entries({ pl: PL, de: DE, ru: RU })) for (const k of keys) assert.ok(table[k], `${lang}: ${k}`);
  // A finger's line names no key and no mouse.
  for (const k of keys) assert.doesNotMatch(k, /\b(CTRL|ALT|mouse|click)/i, k);
  if (!existsSync(RAW + "Scripts/text/sequences/Tutorial_en.txt")) return;
  // Every line of the original's that names a key or the mouse has one.
  const first = new Map<string, string>();
  for (const l of readFileSync(RAW + "Scripts/text/sequences/Tutorial_en.txt", "latin1").split(/\r?\n/)) {
    const m = /^(\S+)\s+(.*)$/.exec(l);
    if (m && !first.has(m[1])) first.set(m[1], m[2]);
  }
  for (const [id, text] of first) if (/\b(CTRL|ALT|mouse|mousebutton|click|klick|doubleclick|doubleclicking|clicking|keypad)/i.test(text)) assert.ok(TOUCH[id], `${id}: ${text}`);
  for (const id of Object.keys(TOUCH)) assert.ok(first.has(id), id);
});
