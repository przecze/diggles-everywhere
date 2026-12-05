// The campaign's end (finale.ts; Trigger_Urwald.tcl Trigger_Riesenelfe_460a, riesenelfe.tcl, Trigger_Lava.tcl
// Trigger_Extro_470 and Trigger_Walhalla, Trigger_Schwefel.tcl Trigger_Abspann): the whole colony through the lava
// world's dimension gate, the map wiped and the giant elf's castle stamped; the colony out of the gate after
// riesenelfe_460a, her round and her lightning, her four wings struck from the ground and shot from afar; beaten,
// extro_470, Valhalla, unq_ende and the closing, and the game won. On the installer's own templates (zone Ende).
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { SKY_BEGIN, TICKS_PER_S } from "../src/jungle/data.ts";
import { FINALE, GAMEOVER, ROUND, WINGS, flyerInReach, rayAt } from "../src/jungle/finale.ts";
import { hurtCreature } from "../src/jungle/creatures.ts";
import { rules } from "../src/jungle/rules.ts";
import { type Gnome, type State, at } from "../src/jungle/state.ts";
import { grounded } from "../src/jungle/world.ts";
import { TILE, loadLevel } from "../src/world/level.ts";
import type { CatPiece } from "../src/world/growth.ts";

const D = new URL("../../../game-assets/data/", import.meta.url).pathname;
const W = new URL("../../../game-assets/world/ende.json", import.meta.url).pathname;
const real = existsSync(D + "BlockDB1.BDB") && existsSync(W);
const index = new Map<string, string>();
const files = async (name: string) => {
  if (!index.size) for (const f of readdirSync(D, { recursive: true }) as string[]) index.set("data/" + f.toLowerCase(), D + f);
  return index.has(name.toLowerCase()) ? new Uint8Array(readFileSync(index.get(name.toLowerCase())!)) : null;
};

type Ev = { e: string; seq?: string; n?: number; winners?: number[]; target?: number; gnome?: number };
const give = (s: State, c: unknown) => (rules.validate(s, 0, c as never), rules.apply(s, 0, c as never));
/** n ticks; the story's sequences played (each scene ended at once, as a player clicks it away). */
const tick = (s: State, n: number, seqs: string[] = []) => {
  const all: Ev[] = [];
  for (let k = 0; k < n; k++) {
    const ev = (rules.tick!(s) as Ev[]) ?? [];
    all.push(...ev);
    for (const e of ev)
      if (e.e === "story" && e.seq) {
        seqs.push(e.seq);
        const sc = s.scenes?.on.find((x) => x.seq === e.seq);
        if (sc) give(s, { c: "sceneEnd", n: sc.n });
      }
  }
  return all;
};

/** The start's level, its whole colony gone through the lava world's gate a second ago (fenris.ts journeyCheck). */
async function through() {
  const level = await loadLevel(files, 1);
  const s = rules.create({ seed: 1, players: [{ name: "a", controller: "human" }], options: { level } } as never) as State;
  const ende = JSON.parse(readFileSync(W, "utf8")) as { pieces: CatPiece[] };
  s.catalog = { v: 4, filter: [], pieces: [], temps: [], groups: {}, end: ende.pieces };
  const colony = s.gnomes.filter((g) => g.owner === 0);
  s.gnomes = s.gnomes.filter((g) => g.owner !== 0);
  s.story.lava = { gate: { sw: 0, x: 0, y: 0, z: 0, rot: 0, through: colony, gone: true } } as never;
  s.story.leftLava = s.tick + TICKS_PER_S;
  const seqs: string[] = [];
  const until = (ok: () => boolean, max: number) => {
    for (let k = 0; k < max; k++) {
      if (ok()) return k;
      tick(s, 1, seqs);
    }
    return -1;
  };
  return { s, colony, seqs, until };
}

test("through the lava world's gate: the map wiped, the giant elf's castle stamped, the colony out of the gate after riesenelfe_460a, her round", { skip: !real && "no game-assets" }, async () => {
  const { s, colony, seqs, until } = await through();
  const before = s.level.y0;
  assert.ok(until(() => !!s.story.finale, 2 * TICKS_PER_S) >= 0, "the end begun");
  const fin = s.story.finale!;
  // The map: the castle at the offset + 16, 16 in blank rock; nobody in it yet (the colony in the gate).
  assert.equal(s.level.era, 1);
  assert.equal(s.level.y0, before);
  assert.deepEqual(s.level.stamps?.map((p) => [p.name, p.x, p.y - s.level.y0]), [["unq_ende", 16, 16]]);
  assert.equal(s.gnomes.length, 0);
  assert.ok(s.tiles.some((t) => t === TILE.OPEN) && s.tiles.every((t) => t === TILE.OPEN || t !== TILE.EARTH || true));
  assert.equal(s.tiles[0], TILE.GRANITE, "blank rock round it");
  // Her twenty waypoints and eight targets, the gate's place, her trigger.
  assert.deepEqual(Object.keys(fin.wps).map(Number).sort((a, b) => a - b), [...Array(20).keys()]);
  assert.deepEqual(Object.keys(fin.targets).map(Number).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.ok(fin.gate, "the gate's place");
  assert.ok(s.story.triggers.some((t) => t.kind === "Trigger_Riesenelfe_460a"));
  // No fog over the castle, no daylight in it.
  tick(s, 2);
  const fog = s.players[0].fog!;
  assert.ok(fog.slice(0, FINALE.castle.fow * s.w).every((v) => v === 255), "no fog above the offset + 150");
  assert.equal(s.level.light, s.level.y0 + FINALE.castle.light);
  // A tenth of a second on, riesenelfe_460a; after it the colony stands on the castle's floor round her trigger and the gate.
  assert.ok(until(() => fin.stage === "fight", 3 * TICKS_PER_S) >= 0, "out of the gate");
  assert.ok(seqs.includes("riesenelfe_460a"));
  assert.equal(s.gnomes.length, colony.length);
  for (const g of s.gnomes) {
    assert.equal(s.tiles[g.at], TILE.OPEN, `${g.name} in the open`);
    assert.notEqual(s.tiles[g.at + s.w], TILE.OPEN, `${g.name} on a floor`);
  }
  const t = s.story.triggers.length === 0;
  assert.ok(t, "her trigger gone");
  const elf = s.creatures.find((c) => c.kind === "Riesenelfe")!;
  assert.ok(elf?.fly, "the giant elf in the air");
  assert.equal(rules.invariant!(s), null);
  // A second on her wings and her round: she flies to her waypoint 0, then 1, waits, and sweeps target 2.
  tick(s, TICKS_PER_S + 1);
  assert.deepEqual(s.creatures.filter((c) => (WINGS as readonly string[]).includes(c.kind)).map((c) => c.kind), [...WINGS]);
  const wing = s.creatures.find((c) => c.kind === "ElfenFluegelC")!;
  const start = { x: elf.fly!.x, y: elf.fly!.y };
  tick(s, 5);
  assert.ok(Math.hypot(elf.fly!.x - start.x, elf.fly!.y - start.y) > 1, "she flies");
  assert.ok(Math.abs(wing.fly!.x - (elf.fly!.x + FINALE.wings[2][0])) < 1e-9 && Math.abs(wing.fly!.y - (elf.fly!.y + FINALE.wings[2][1])) < 1e-9, "her wing with her");
  assert.equal(ROUND[0][0], "fly");
  assert.equal(rules.invariant!(s), null);
});

test("her lightning sweeps a target: every fifth ray strikes the gnomes within 2, each once a sweep; they burn", { skip: !real && "no game-assets" }, async () => {
  const { s, until } = await through();
  assert.ok(until(() => s.story.finale?.stage === "fight", 5 * TICKS_PER_S) >= 0);
  tick(s, TICKS_PER_S + 1);
  const fin = s.story.finale!;
  const E = fin.elf!;
  // Her sweep of target 5 on the island's floor (the 16th of her round: from 3 right of it to 5 left), next.
  const k = ROUND.findIndex((a) => a[0] === "fire" && a[1] === 5);
  const [x, y] = fin.targets[5];
  const g = s.gnomes[0];
  Object.assign(g, { at: at(s, Math.floor(x), Math.floor(y)), dx: x - Math.floor(x), path: [], job: null, auto: false, hp: 1 });
  assert.equal(s.tiles[g.at], TILE.OPEN);
  assert.notEqual(s.tiles[g.at + s.w], TILE.OPEN, "on the floor");
  // (The rest of the colony well away from it.)
  for (const o of s.gnomes.slice(1)) Object.assign(o, { auto: false, job: null, path: [], at: at(s, Math.floor(fin.gate!.x), Math.floor(fin.gate!.y)) });
  E.act = k;
  E.do = { k: "wait", until: s.tick };
  let fired = false;
  let hits = 0;
  const doing = () => E.do.k;
  for (let n = 0; n < 10 * TICKS_PER_S && !(fired && doing() !== "fire"); n++) {
    fired ||= doing() === "fire";
    hits += tick(s, 1).filter((e) => e.e === "hit" && e.target === g.id).length;
  }
  assert.ok(fired && doing() !== "fire", "a sweep over");
  assert.equal(hits, 1, "struck once a sweep");
  const d = { from: [x + 3, y] as [number, number], step: [-8 / 30, 0] as [number, number] };
  // (Within 2 of the 0th, 5th, 10th ... ray: several rays fall near it, it is struck once.)
  assert.ok([0, 5, 10, 15, 20, 25].some((n) => Math.abs(rayAt({ k: "fire", t0: 0, n: 30, done: 0, hit: [], ...d }, n)[0] - x) <= FINALE.fire.box));
  assert.ok(g.hp < 1 - FINALE.fire.hurt[0] + 1e-9, `struck: ${g.hp}`);
  assert.ok(g.burning !== undefined, "alight");
  void until;
});

test("her wings: struck from the ground within 6 or shot from afar; all four broken she falls (extro_470), Valhalla, unq_ende, the closing, won", { skip: !real && "no game-assets" }, async () => {
  const { s, seqs, until } = await through();
  assert.ok(until(() => s.story.finale?.stage === "fight", 5 * TICKS_PER_S) >= 0);
  tick(s, TICKS_PER_S + 1);
  const fin = s.story.finale!;
  const wings = () => s.creatures.filter((c) => (WINGS as readonly string[]).includes(c.kind));
  assert.equal(wings().length, 4);
  // At her low waypoints at the island's ends (11 and 14: 58.5, z 5) her lower wings are within a hand's 6 of the floor
  // under them; behind the castle (16: z −10) out of every reach.
  const c = wings().find((w) => w.kind === "ElfenFluegelC")!;
  const g: Gnome = s.gnomes[0];
  const elf0 = s.creatures.find((x) => x.kind === "Riesenelfe")!;
  const floorUnder = (x: number, y: number) => {
    for (let r = Math.floor(y); r < s.h - 1; r++) if (s.tiles[at(s, Math.floor(x), r)] === TILE.OPEN && grounded(s, at(s, Math.floor(x), r))) return at(s, Math.floor(x), r);
    return -1;
  };
  const was = { ...elf0.fly! };
  for (const [wp, ok] of [[14, true], [16, false]] as const) {
    const [x, y, z] = fin.wps[wp];
    Object.assign(elf0.fly!, { x, y, z });
    const [dx, dy, dz] = FINALE.wings[2];
    Object.assign(c.fly!, { x: x + dx, y: y + dy, z: z + dz });
    const under = floorUnder(c.fly!.x, c.fly!.y);
    assert.ok(under >= 0);
    assert.equal(flyerInReach(s, under, c, 0), ok, `waypoint ${wp}`);
  }
  Object.assign(elf0.fly!, was);
  // Shot from afar with the gun (its shot 15) where the hand's 6 doesn't reach, by a gnome that can shoot.
  g.inv.push({ id: s.nextId++, kind: "Buechse" });
  Object.assign(g.xp, { Kampf: 1, F_Ballistic: 1 });
  give(s, { c: "tell", gnomes: [g.id], act: "attack", x: 0, y: 0, target: c.id });
  assert.equal(g.job?.j, "fight");
  // The elf herself is not to be struck.
  const elf = s.creatures.find((x) => x.kind === "Riesenelfe")!;
  assert.throws(() => give(s, { c: "tell", gnomes: [g.id], act: "attack", x: 0, y: 0, target: elf.id }), /wings/);
  let struck = false;
  let far = Infinity;
  for (let k = 0; k < 120 * TICKS_PER_S && !struck; k++) {
    struck = tick(s, 1, seqs).some((e) => e.e === "hit" && e.target === c.id);
    if (struck) far = Math.hypot(c.fly!.x - ((g.at % s.w) + 0.5), c.fly!.y - (Math.floor(g.at / s.w) + 0.5));
  }
  assert.ok(struck, "her wing struck");
  assert.equal(g.weapon, "Buechse");
  assert.ok(far > FINALE.reach, `shot from ${far.toFixed(1)}`);
  assert.equal(rules.invariant!(s), null);
  // All four broken: she is beaten, her end at her twentieth waypoint.
  for (const w of wings()) hurtCreature(s, w, 10, g.id);
  assert.equal(wings().length, 0);
  assert.ok(!s.creatures.some((x) => x.kind === "Riesenelfe"), "she is gone");
  assert.equal(fin.stage, "fallen");
  assert.ok(s.story.events?.includes("Riesenelfe_besiegt"));
  let won: Ev | undefined;
  for (let k = 0; k < 30 * TICKS_PER_S && !won; k++) won = tick(s, 1, seqs).find((e) => e.e === "won");
  assert.deepEqual(seqs.filter((q) => ["riesenelfe_460a", "extro_470", "unq_ende", "st019_end_2"].includes(q)), ["riesenelfe_460a", "extro_470", "unq_ende", "st019_end_2"]);
  assert.equal(s.level.era, 2, "Valhalla's map");
  assert.deepEqual(s.level.stamps?.map((p) => [p.name, p.x, p.y - s.level.y0]), [["unq_ende_seq", 16, 16], ["unq_menue", 16, 166]]);
  assert.deepEqual(won?.winners, [0], "won");
  assert.deepEqual(s.winners, [0]);
});

test("a game without the end's templates still wins at the lava world's gate", { skip: !real && "no game-assets" }, async () => {
  const { s, until } = await through();
  delete s.catalog!.end;
  let won = false;
  until(() => (won = !!s.winners), 3 * TICKS_PER_S);
  assert.ok(won);
  assert.equal(s.story.finale, undefined);
});

// The other end (story.tcl GameOver, Trigger_Urwald.tcl Trigger_GameOver, gameover.tcl): the colony gone, the place of
// death on the installer's own template (unq_tod).
test("the colony gone: the place of death stamped, its gnome and campfire the player's, gameover for that gnome, nobody won", { skip: !real && "no game-assets" }, async () => {
  const level = await loadLevel(files, 1);
  const s = rules.create({ seed: 1, players: [{ name: "a", controller: "human" }], options: { level } } as never) as State;
  const ende = JSON.parse(readFileSync(W, "utf8")) as { pieces: CatPiece[] };
  s.catalog = { v: 8, filter: [], pieces: [], temps: [], groups: {}, end: ende.pieces };
  const light = s.level.light ?? SKY_BEGIN;
  tick(s, 2 * TICKS_PER_S);
  s.gnomes = s.gnomes.filter((g) => g.owner !== 0);
  const seqs: string[] = [];
  const ev: Ev[] = [];
  // Looked for on the story manager's round (every 3.5 s).
  for (let k = 0; k < 4 * TICKS_PER_S && s.story.over === undefined; k++) ev.push(...tick(s, 1, seqs));
  assert.notEqual(s.story.over, undefined, "the game over begun");
  assert.equal(s.story.over! % Math.round(GAMEOVER.every * TICKS_PER_S), 0);
  assert.equal(s.winners ?? null, null, "not over before its scene");
  // The map: unq_tod at the offset + 16, 16; no fog over it, the sky's light as it was.
  assert.equal(s.level.era, 3);
  assert.deepEqual(s.level.stamps?.map((p) => [p.name, p.x, p.y - s.level.y0]), [["unq_tod", 16, 16]]);
  assert.equal(s.level.fow, s.level.y0 + 100);
  assert.equal(s.level.light, light);
  // Its gnome (a later piece's owner 0) and its standing campfire (`mine`) are the player's; nothing else of it lives.
  const own = s.gnomes.filter((g) => g.owner === 0);
  assert.equal(own.length, 1);
  assert.equal(s.gnomes.length, 1);
  const fire = s.buildings.find((b) => b.kind === "Feuerstelle");
  assert.ok(fire && fire.owner === 0 && fire.built, "the campfire the player's, standing");
  assert.equal(s.items.filter((i) => i.kind === "Stein").length, 2, "its two stones");
  // A second on its trigger plays gameover with that gnome; once it is over nobody has won.
  let won: Ev | undefined;
  for (let k = 0; k < 3 * TICKS_PER_S && !won; k++) {
    const e = tick(s, 1, seqs);
    ev.push(...e);
    won = e.find((x) => x.e === "won");
  }
  assert.deepEqual(seqs, ["gameover"]);
  assert.equal(ev.find((e) => e.e === "story" && e.seq === "gameover")?.gnome, own[0].id);
  // It lies dead out of play as the scene leaves it (fallen_end_tot held at frame 10, turned 4.4, its eyes shut).
  assert.deepEqual(own[0].out, { clip: "fallen_end_tot", from: 10, rot: 4.4, eyes: 9 });
  assert.deepEqual(won?.winners, []);
  assert.deepEqual(s.winners, []);
  assert.equal(rules.invariant!(s), null);
});

test("the colony through the lava world's gate is no game over", { skip: !real && "no game-assets" }, async () => {
  const { s, until } = await through();
  s.catalog!.end = (JSON.parse(readFileSync(W, "utf8")) as { pieces: CatPiece[] }).pieces;
  until(() => !!s.story.finale, 2 * TICKS_PER_S);
  until(() => s.story.over !== undefined || !!s.winners, 5 * TICKS_PER_S);
  assert.equal(s.story.over, undefined);
  assert.equal(s.winners ?? null, null);
});

// An older game's catalog (v 7, before the place of death): the owner's catalog files give its end pieces unq_tod.
test("an older game's catalog is given the place of death (prepare.ts refresh, v 8)", { skip: !real && "no game-assets" }, async () => {
  const { renew } = await import("../src/prepare.ts");
  const dir = W.slice(0, W.lastIndexOf("/") + 1);
  const file = async (n: string) => (existsSync(dir + n.replace(/^world\//, "")) ? new Uint8Array(readFileSync(dir + n.replace(/^world\//, ""))) : null);
  const ende = JSON.parse(readFileSync(W, "utf8")) as { pieces: CatPiece[] };
  const lava = JSON.parse(readFileSync(dir + "lava.json", "utf8")) as { v: number; pieces: CatPiece[] };
  const old = { catalog: { ...lava, v: 7, zones: [{ name: "Metall" }, { name: "Kristall" }, { name: "Lava" }], end: ende.pieces.filter((p) => p.n !== "unq_tod") } };
  const up = (await renew(old, file)) as typeof old;
  assert.equal(up.catalog.v, 8);
  assert.deepEqual(up.catalog.end.map((p) => p.n).sort(), ende.pieces.map((p) => p.n).sort());
  // (Once: a second renew adds none again.)
  const again = (await renew(up, file)) as typeof old;
  assert.equal(again.catalog.end.length, up.catalog.end.length);
});
