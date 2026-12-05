// One test scene per content entry, on the generated level (48 × 32: a granite-walled camp on row 10 with five
// gnomes, mushrooms, stems, stones and grilled mushrooms; an earth strip through the floor at x 30..32; a cave at rows
// 19..21). The Matrix's "Play" opens it in the real game; sim/scenecheck.ts plays its steps and asks its check.
import type { GameSetup, Scene } from "@app/kit";
import { AGE, BUILDINGS, type BuildingKind, type ItemKind, START_AGGRESSIVITY } from "./data.ts";
import { type Command, type Door, type State, CLAN0, addBoulder, addCreature, addGnome, addItem, aggrOf, at, caveDug, spiderOf, caveTiles, caveLips, clanOf, diggable, oldOf, placeObjects } from "./state.ts";
import { atWar } from "./clan.ts";
import { FAMILY } from "./family.ts";
import { TILE } from "../world/level.ts";
import { type CatPiece, newGrowth } from "../world/growth.ts";
import { fogRemover, seen } from "./fog.ts";
import { grounded, reach } from "./world.ts";
import { addSource, sulphurAt } from "./water.ts";
import { placeLava } from "./lava.ts";
import { hasEnd, hasGameOver } from "./finale.ts";
import { openDoor } from "./doors.ts";
import { babyFire } from "./metal.ts";

const setup = (id: string): GameSetup => ({ seed: 1, players: [{ name: "You", controller: "human" }], scenario: `scene:${id}` });

interface SceneDef {
  id: string;
  what: string;
  stage?(s: State): void;
  steps: { at: number; command: Command }[];
  ticks: number;
  check(s: State): string | null;
}

const FLOOR = 10;
const count = (s: State, kind: ItemKind) => s.items.filter((i) => i.kind === kind).length;
const standing = (s: State, kind: BuildingKind) => s.buildings.some((b) => b.kind === kind && b.built);
const dug = (s: State, tiles: [number, number][]) => {
  const left = tiles.filter(([x, y]) => diggable(s, at(s, x, y)));
  return left.length ? `${left.length} of ${tiles.length} tiles still undug (first ${left[0]})` : null;
};
const lay = (s: State, kind: ItemKind, n: number, x: number) => {
  for (let k = 0; k < n; k++) addItem(s, kind, at(s, x + (k % 2), FLOOR), 0.3 + 0.2 * k);
};
/** The id the first building a scene puts gets (the scene's gnomes, mushrooms and items come first). */
const BUILT = 22;
const put = (s: State, kind: BuildingKind, x: number) => {
  s.buildings.push({ id: s.nextId++, owner: 0, kind, x, y: FLOOR, w: BUILDINGS[kind].w, built: true, progress: 0, box: 0, pack: false, have: {}, slots: {}, order: null, work: 0, worker: 0, sleeper: 0 });
};
/** A box with fixed id `id` (scene steps name it), lying on the floor at x. */
const box = (s: State, kind: BuildingKind, x: number, id: number) => {
  s.items.push({ id, kind: "Kiste", at: at(s, x, FLOOR), dx: 0.5, claim: 0, holds: kind, owner: 0 });
  s.nextId = Math.max(s.nextId, id + 1);
};
/** The tick the lava door scene's door stands open (81): its gnome walks from 14 to the door's side, then works it 11 ticks. */
const LAVA_DOOR_OPEN = 82;

/**
 * Stand-ins of the end's templates (the owner's files are not in the Matrix: finale.ts stamps the catalog's `end`): the
 * castle, its floor on row 12 with her trigger, the gate's place, her twenty waypoints low over it and eight targets on it;
 * Valhalla, its floor on row 10 with Trigger_Walhalla; the place of death, its floor on row 14 with its trigger, its gnome,
 * its campfire (the player's own) and two stones where unq_tod has them. Their objects as the catalog keeps them.
 */
const END_CATALOG = () => {
  const piece = (n: string, w: number, h: number, floor: number, o: CatPiece["o"]): CatPiece => ({ n, w, h, d: [], t: `i${w * (floor + 1)}G${w * (h - floor - 1)}`, o });
  const castle: CatPiece["o"] = [["Trigger_Riesenelfe_460a", 24.5, 12.5, 8.82, 0], ["Info_Pos_Uebergang_Endkampf", 8.5, 12.5, 10.8, 0]];
  for (let k = 0; k < 20; k++) castle.push(["Info_Riesenelfe_Waypoint", 10 + (k % 8) * 3, 11.5, 6, 0, { wp: k }]);
  for (let k = 1; k <= 8; k++) castle.push(["Info_Riesenelfe_Target", 4 + k * 4, 12.5, 7, 0, { target: String(k) }]);
  const tod: CatPiece["o"] = [["Stein", 6.865, 14.5, 12.42, 5.961], ["Zwerg", 11.105, 14.5, 12.6, 3.965], ["Stein", 11.4, 14.5, 10.7, 0.574], ["Info_Pos_Zwerg", 5.89, 14.25, 14, 0], ["Trigger_GameOver", 5.89, 14.25, 14, 0], ["Feuerstelle", 9.25, 14.48, 11.46, 0, { mine: true }]];
  const end = [piece("unq_ende", 40, 20, 12, castle), piece("unq_ende_seq", 30, 14, 10, [["Trigger_Walhalla", 20.5, 10.5, 6, 0]]), piece("unq_tod", 24, 20, 14, tod)];
  return { v: 8, filter: [], pieces: [], temps: [], groups: {}, end };
};
/** The giant fairy's id in her scene (her wings a to d the next four). */
const ELF = 9800;
/** Her scene's length: her round of lightning and her wings struck one by one. */
const ELF_TICKS = 1000;
/** Fenris up from his throne and at the gnomes (creature:Fenris: the clan sent at him), and on his knees (both his
 * feet beaten, at 1370 in this scene). */
const FENRIS_UP = 200;
const FENRIS_KNEE = 1500;
/** The lava riddle scene's four shafts, A to D (eight apart, as the cathedral's pumps). */
const RIDDLE_SHAFTS = [14, 22, 30, 38];

/** A two-wide shaft from the meadow down to the cave's floor (x 29-30, rows 11 to SHAFT). */
const SHAFT = 21;
const openShaft = (s: State) => {
  for (let y = FLOOR + 1; y <= SHAFT; y++) for (const x of [29, 30]) s.tiles[at(s, x, y)] = TILE.OPEN;
};
const know = (s: State, ...what: string[]) => s.players[0].known.push(...what);
/** Items of a kind lying about, carried, or held as a weapon. */
const owned = (s: State, kind: ItemKind) => count(s, kind) + s.gnomes.filter((g) => g.carry === kind || g.weapon === kind).length + s.gnomes.flatMap((g) => g.inv).filter((h) => h.kind === kind).length;
const alive = (s: State, kind: string) => s.creatures.some((c) => c.kind === kind);
const dead = (s: State) => (s.gnomes.length < 5 ? `${5 - s.gnomes.length} gnomes died` : null);

// Marks follow the original's tunnel lattice (2-wide, pillars between; state.ts `markable`): a shaft down columns 29-30,
// a tunnel along rows FLOOR+7..8.
const shaft: [number, number][] = Array.from({ length: 16 }, (_, k) => [29 + (k & 1), FLOOR + 1 + (k >> 1)]);
const tunnel: [number, number][] = Array.from({ length: 24 }, (_, k) => [24 + (k >> 1), FLOOR + 7 + (k & 1)] as [number, number]).filter(([x]) => x !== 29 && x !== 30);

const DEFS: SceneDef[] = [
  {
    id: "action:dig",
    what: "Two tiles of earth marked under the camp's floor are dug out.",
    steps: [{ at: 1, command: { c: "dig", x: 30, y: FLOOR + 1, w: 1, h: 2 } }],
    ticks: 1200,
    check: (s) => dug(s, [[30, FLOOR + 1], [30, FLOOR + 2]]),
  },
  {
    id: "action:cave",
    what: "A tiny cave (the cave tool, BuddelnH0) stamped over a dug tunnel, as the original wants it, is marked whole and dug out by the gnomes.",
    stage: (s) => {
      openShaft(s);
      // The shaft's foot opens into a tunnel on the lattice's rows 21-22 (caveRow).
      // Dug and seen: the stamp's mouth goes only over ground the player knows (caveFaults).
      for (let x = 29; x <= 46; x++) for (const y of [SHAFT, SHAFT + 1]) s.tiles[at(s, x, y)] = TILE.OPEN;
      fogRemover(s, 38.5, SHAFT + 0.5, 24, 10);
    },
    steps: [{ at: 1, command: { c: "cave", size: 0, x: 40, y: SHAFT + 1 } }],
    ticks: 6000,
    check: (s) => {
      // Out to the cave's depth, every tile (rules' deep: the owner 11-08 22:29 "built caves still don't have depth"), but the
      // mouth's lips, which stay a tunnel (caveLips).
      // Finished as the view sees it too (its supports come with caveDug).
      const lips = caveLips(s, 0, 40, SHAFT + 1);
      const left = caveTiles(s, 0, 40, SHAFT + 1)!.filter((t) => s.tiles[t] !== TILE.OPEN || (!lips.includes(t) && !s.deep.includes(t))).length;
      if (lips.some((t) => s.deep.includes(t))) return "a lip was dug deep";
      if (left) return `${left} cave tiles left`;
      return caveDug(s, 0, 40, SHAFT + 1) ? null : "not finished as caveDug sees it";
    },
  },
  {
    id: "action:clock",
    what: "Only the gnome in its working time digs the marked tiles; the others, at leisure, stroll (the clock's yellow arc).",
    stage: (s) => s.gnomes.forEach((g, k) => (g.shift = { start: k ? 6 : 0, len: 6 })),
    steps: [{ at: 1, command: { c: "dig", x: 29, y: FLOOR + 1, w: 2, h: 2 } }],
    ticks: 2400,
    check: (s) => {
      const lazy = s.gnomes.slice(1).filter((g) => g.xp.Stein > 0);
      if (lazy.length) return `dug at leisure: ${lazy.map((g) => g.name)}`;
      return s.gnomes[0].xp.Stein > 0 ? dug(s, [[29, FLOOR + 1], [30, FLOOR + 1]]) : "the worker didn't dig";
    },
  },
  {
    id: "action:pickup",
    what: "A selected gnome clicked onto a box picks it up into its inventory (evt_task_pickup, inv_add) and keeps it there wherever it is sent; it stands a moment before taking the colony's jobs again.",
    stage: (s) => box(s, "Zelt", 14, 9005),
    steps: [
      { at: 1, command: { c: "tell", gnomes: [1], act: "pickup", x: 14, y: FLOOR, target: 9005 } },
      { at: 200, command: { c: "tell", gnomes: [1], act: "walk", x: 30, y: FLOOR } },
    ],
    ticks: 500,
    check: (s) => {
      const g = s.gnomes.find((x) => x.id === 1)!;
      // Sent from 14 to 30 (a stroll at work may take it a few steps on).
      return g.inv.some((h) => h.id === 9005) && g.at % s.w >= 24 ? null : `${g.name} has ${g.inv.map((h) => h.kind)} at ${g.at % s.w}`;
    },
  },
  {
    id: "action:drop",
    what: "A gnome with two things in its inventory is told to put them down at a spot (putdown with a position): it walks there, bends, and lays them side by side.",
    stage: (s) => {
      box(s, "Zelt", 14, 9008);
      s.items.push({ id: 9009, kind: "Stein", at: at(s, 15, FLOOR), dx: 0.5, claim: 0 });
      s.nextId = Math.max(s.nextId, 9010);
    },
    steps: [
      { at: 1, command: { c: "tell", gnomes: [1], act: "pickup", x: 14, y: FLOOR, target: 9008 } },
      { at: 120, command: { c: "tell", gnomes: [1], act: "pickup", x: 15, y: FLOOR, target: 9009 } },
      { at: 240, command: { c: "drop", gnome: 1, items: [9008, 9009], x: 26, y: FLOOR } },
    ],
    ticks: 500,
    check: (s) => {
      const a = s.items.find((i) => i.id === 9008), b = s.items.find((i) => i.id === 9009);
      const near = (i?: { at: number }) => !!i && Math.abs((i.at % s.w) - 26) <= 1;
      return near(a) && near(b) && !s.gnomes.find((g) => g.id === 1)!.inv.length ? null : `box at ${a ? a.at % s.w : "-"}, stone at ${b ? b.at % s.w : "-"}`;
    },
  },
  {
    id: "action:use",
    what: "Alt on a grilled mushroom: a gnome with one in its inventory eats it at once; another walks to one lying about and eats it (evt_task_useitem, the food's method use).",
    stage: (s) => {
      for (const g of s.gnomes) if (g.id <= 2) g.nutrition = 0.6;
      s.items.push({ id: 9011, kind: "Grillpilz", at: at(s, 15, FLOOR), dx: 0.5, claim: 0 });
      s.items.push({ id: 9012, kind: "Grillpilz", at: at(s, 20, FLOOR), dx: 0.5, claim: 0 });
      s.nextId = Math.max(s.nextId, 9013);
    },
    steps: [
      { at: 1, command: { c: "tell", gnomes: [1], act: "pickup", x: 15, y: FLOOR, target: 9011 } },
      { at: 120, command: { c: "tell", gnomes: [1], act: "use", x: 0, y: 0, target: 9011 } },
      { at: 120, command: { c: "tell", gnomes: [2], act: "use", x: 0, y: 0, target: 9012 } },
    ],
    ticks: 400,
    check: (s) => {
      const left = [9011, 9012].filter((id) => s.items.some((i) => i.id === id) || s.gnomes.some((g) => g.inv.some((h) => h.id === id)));
      const fed = s.gnomes.filter((g) => g.id <= 2 && g.nutrition > 0.7).length;
      return !left.length && fed === 2 ? null : `left ${left}, fed ${fed}`;
    },
  },
  {
    id: "action:hats",
    what: "A gnome told to dig first stands and changes into the miner's hat (prod_change_muetze: off, then on, 2.6 s), then digs; an idle one with the gears off puts on the fighting helmet.",
    stage: (s) => {
      s.gnomes.find((g) => g.id === 2)!.auto = false;
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "dig", x: 29, y: FLOOR + 1 } }],
    ticks: 120,
    check: (s) => {
      const [g, h] = [1, 2].map((id) => s.gnomes.find((x) => x.id === id)!);
      return g.hat === "stein" && h.hat === "kampf_01" ? null : `hats: ${g.name} "${g.hat}", ${h.name} "${h.hat}"`;
    },
  },
  {
    id: "action:unpackHeld",
    what: "A gnome holding a box (picked up by hand) is given its place from its own inventory: it carries it there and sets it up itself.",
    stage: (s) => box(s, "Zelt", 14, 9006),
    steps: [
      { at: 1, command: { c: "tell", gnomes: [1], act: "pickup", x: 14, y: FLOOR, target: 9006 } },
      { at: 150, command: { c: "unpack", item: 9006, x: 28, y: FLOOR } },
    ],
    ticks: 900,
    check: (s) => {
      const b = s.buildings.find((x) => x.kind === "Zelt");
      return b?.built ? null : `tent ${b ? "not set up" : "not placed"}`;
    },
  },
  {
    id: "action:layBox",
    what: "A box placed where its building can't stand goes down there as a box: a free gnome fetches it and lays it there.",
    stage: (s) => box(s, "Zelt", 14, 9030),
    steps: [{ at: 1, command: { c: "unpack", item: 9030, x: 24, y: FLOOR, box: true } }],
    ticks: 600,
    check: (s) => {
      const it = s.items.find((x) => x.id === 9030);
      if (s.buildings.some((x) => x.kind === "Zelt")) return "a site was planned";
      return it && it.at === FLOOR * s.w + 24 ? null : `the box ${it ? `lies at ${it.at % s.w}` : "is still carried"}`;
    },
  },
  {
    id: "action:carryBox",
    what: "A box alt-clicked with a gnome selected is given its place: that gnome fetches it, carries it there and sets it up itself.",
    stage: (s) => box(s, "Zelt", 14, 9007),
    steps: [{ at: 1, command: { c: "unpack", item: 9007, x: 28, y: FLOOR, gnome: 1 } }],
    ticks: 900,
    check: (s) => {
      const b = s.buildings.find((x) => x.kind === "Zelt");
      return b?.built ? null : `tent ${b ? "not set up" : "not placed"}`;
    },
  },
  {
    id: "action:walk",
    what: "A selected gnome sent with a click walks there (evt_task_walk), even at leisure; it strolls near by after.",
    stage: (s) => s.gnomes.forEach((g) => (g.shift = { start: 6, len: 6 })),
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 24, y: FLOOR } }],
    ticks: 300,
    check: (s) => {
      const g = s.gnomes.find((x) => x.id === 1)!;
      // (Near by: its stroll, or back toward a chat going on in the camp it likes to join, TALK.range.)
      return Math.abs((g.at % s.w) - 24) <= 8 && Math.floor(g.at / s.w) === FLOOR ? null : `${g.name} is at ${g.at % s.w},${Math.floor(g.at / s.w)}`;
    },
  },
  {
    id: "action:tellDig",
    what: "A selected gnome clicked onto earth digs there at once, at leisure too (evt_task_dig marks the cell and digs from the click).",
    stage: (s) => s.gnomes.forEach((g) => (g.shift = { start: 6, len: 6 })),
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "dig", x: 29, y: FLOOR + 1 } }],
    ticks: 900,
    check: (s) => (s.tiles[at(s, 29, FLOOR + 1)] === TILE.OPEN || s.tiles[at(s, 30, FLOOR + 1)] === TILE.OPEN ? null : "not dug"),
  },
  {
    id: "action:workplace",
    what: "A gnome Alt-clicked onto the stonemason's makes its clubs; the others only bring it stems and stones (the fixed workplace).",
    stage: (s) => {
      know(s, "Steinmetz", "Keule");
      put(s, "Steinmetz", 11);
      s.gnomes.forEach((g) => (g.shift = { start: 0, len: 6 }));
    },
    steps: [
      { at: 1, command: { c: "assign", gnome: 3, building: 22 } },
      { at: 1, command: { c: "order", building: 22, item: "Keule", count: 2 } },
    ],
    ticks: 2400,
    check: (s) => {
      const others = s.gnomes.filter((g) => g.id !== 3 && g.xp.Stein > 0);
      if (others.length) return `others worked the bench: ${others.map((g) => g.name)}`;
      return owned(s, "Keule") >= 2 ? null : `${owned(s, "Keule")} clubs`;
    },
  },
  {
    id: "action:standIn",
    what: "While the stonemason's own gnome is at leisure another gnome stands in, so the order doesn't stall.",
    stage: (s) => {
      know(s, "Steinmetz", "Keule");
      put(s, "Steinmetz", 11);
      s.gnomes.forEach((g) => (g.shift = { start: g.id === 3 ? 6 : 0, len: 6 }));
    },
    steps: [
      { at: 1, command: { c: "assign", gnome: 3, building: 22 } },
      { at: 1, command: { c: "order", building: 22, item: "Keule", count: 1 } },
    ],
    ticks: 1500,
    check: (s) => (owned(s, "Keule") >= 1 ? null : "the order stalled"),
  },
  {
    id: "action:fog",
    what: "Stems and stones lying out of sight at the far end of the camp aren't fetched for an order: gnomes use only what they see.",
    stage: (s) => {
      know(s, "Steinmetz", "Keule");
      put(s, "Steinmetz", 11);
      s.mushrooms = [];
      s.items = [];
      lay(s, "Pilzstamm", 2, 38);
      lay(s, "Stein", 1, 39);
    },
    steps: [{ at: 1, command: { c: "order", building: 22, item: "Keule", count: 1 } }],
    ticks: 250,
    check: (s) => (seen(s, 0, at(s, 38, FLOOR)) ? "the far end was seen" : count(s, "Pilzstamm") === 2 && count(s, "Stein") === 1 ? null : "fetched from the fog"),
  },
  {
    id: "action:cross",
    what: "A shaft marked down through a marked tunnel: the gnomes dig the tunnel out from the shaft as they pass it (Zimennik's test).",
    steps: [
      { at: 1, command: { c: "dig", x: 29, y: FLOOR + 1, w: 2, h: 8 } },
      { at: 1, command: { c: "dig", x: 24, y: FLOOR + 7, w: 12, h: 2 } },
    ],
    ticks: 6000,
    check: (s) => dug(s, [...shaft, ...tunnel]),
  },
  {
    id: "action:climb",
    what: "Gnomes climb down a shaft they dig and back up again.",
    steps: [{ at: 1, command: { c: "dig", x: 29, y: FLOOR + 1, w: 2, h: 6 } }],
    ticks: 5000,
    check: (s) => dug(s, shaft.slice(0, 12)),
  },
  {
    id: "action:fell",
    what: "A grown mushroom the player points at is felled: two caps and a stem.",
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "fell", x: 0, y: 0, target: 6 } }],
    ticks: 1200,
    check: (s) => (count(s, "Pilzhut") >= 2 ? null : `${count(s, "Pilzhut")} caps`),
  },
  {
    id: "action:mine",
    what: "A boulder lying in the camp (the start's holds 8 stones): a selected gnome clicked onto it takes its pickaxe and knocks the stones out one by one, the boulder shrinking, until it is gone.",
    stage: (s) => {
      const b = addBoulder(s, at(s, 10, FLOOR), 0.5, 9, 8);
      b.id = 9010;
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "mine", x: 10, y: FLOOR, target: 9010 } }],
    ticks: 900,
    check: (s) => {
      if (s.boulders?.length) return `the boulder still holds ${s.boulders[0].content}`;
      const g = s.gnomes.find((x) => x.id === 1)!;
      if (!(g.xp.Stein >= 8 * 0.002 - 1e-9)) return `${g.name} learnt ${g.xp.Stein}`;
      return owned(s, "Stein") >= 3 + 8 ? null : `${owned(s, "Stein")} stones`;
    },
  },
  {
    id: "item:Eisenerz",
    what: "An iron ore boulder, as they lie in the world under the gate (Eisenerzbrocken): the gnome knocks iron ore out of it, not stone, and learns about metals doing it (0.003 a lump).",
    stage: (s) => {
      const b = addBoulder(s, at(s, 10, FLOOR), 0.5, 9, 4, "Eisenerz");
      b.id = 9010;
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "mine", x: 10, y: FLOOR, target: 9010 } }],
    ticks: 900,
    check: (s) => {
      if (s.boulders?.length) return `the boulder still holds ${s.boulders[0].content}`;
      const g = s.gnomes.find((x) => x.id === 1)!;
      if (!(g.xp.Metall >= 4 * 0.003 - 1e-9)) return `${g.name} learnt ${g.xp.Metall}`;
      return s.items.filter((i) => i.kind === "Eisenerz").length === 4 ? null : `${s.items.filter((i) => i.kind === "Eisenerz").length} lumps of ore`;
    },
  },
  {
    id: "item:Kristallerz",
    what: "A crystal ore boulder, as some caves of the metal world and the world past the bridge hold them (Kristallerzbrocken): the gnome knocks crystal ore out of it and learns about stone doing it (0.002 a lump).",
    stage: (s) => {
      const b = addBoulder(s, at(s, 10, FLOOR), 0.5, 9, 4, "Kristallerz");
      b.id = 9010;
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "mine", x: 10, y: FLOOR, target: 9010 } }],
    ticks: 900,
    check: (s) => {
      if (s.boulders?.length) return `the boulder still holds ${s.boulders[0].content}`;
      const g = s.gnomes.find((x) => x.id === 1)!;
      if (!(g.xp.Stein >= 4 * 0.002 - 1e-9)) return `${g.name} learnt ${g.xp.Stein}`;
      return s.items.filter((i) => i.kind === "Kristallerz").length === 4 ? null : `${s.items.filter((i) => i.kind === "Kristallerz").length} lumps of ore`;
    },
  },
  {
    id: "action:eat",
    what: "Hungry gnomes at leisure eat the four grilled mushrooms lying in the camp (one goes without: there is no fireplace yet).",
    stage: (s) => s.gnomes.forEach((g) => ((g.nutrition = 0.3), (g.shift = { start: 6, len: 6 }))),
    steps: [],
    ticks: 600,
    check: (s) => (s.gnomes.filter((g) => g.nutrition > 0.35).length >= 4 ? null : `still hungry: ${s.gnomes.filter((g) => g.nutrition <= 0.35).map((g) => g.name)}`),
  },
  {
    id: "action:water",
    what: "A spring in the camp's rock wall pours water: it falls to the floor and spreads along it.",
    stage: (s) => {
      for (let y = FLOOR - 4; y <= FLOOR; y++) s.tiles[at(s, 34, y)] = TILE.OPEN;
      addSource(s, "Wasser", 34.5, FLOOR - 2, { vpf: 1, volume: 20 });
    },
    steps: [],
    ticks: 600,
    check: (s) => {
      const floor = Object.keys(s.water?.cells ?? {}).map(Number).filter((i) => Math.floor(i / s.w) === FLOOR);
      return floor.length >= 3 ? null : `water on ${floor.length} floor tiles`;
    },
  },
  {
    id: "action:family",
    what: "A woman whose child is due sits down and a baby is born beside her; another baby, its time come, grows up into a gnome of the colony.",
    stage: (s) => {
      const mother = s.gnomes.find((g) => g.female)!;
      mother.pregnant = s.tick + 20;
      mother.partner = s.gnomes.find((g) => !g.female)?.id;
      const baby = addGnome(s, 0, at(s, 20, FLOOR));
      baby.baby = s.tick + 300;
      baby.name = "Little one";
    },
    steps: [],
    ticks: 700,
    check: (s) => {
      if (!s.gnomes.some((g) => g.baby && g.mother !== undefined)) return "no baby born";
      const grown = s.gnomes.find((g) => g.name === "Little one");
      return grown && !grown.baby ? null : "the baby has not grown up";
    },
  },
  {
    id: "action:partners",
    what: "Gnomes of either gender at leisure near each other, their working hours alike, grow fond of each other and become partners.",
    // (The start's couples undone: these grow fond of each other.)
    stage: (s) => s.gnomes.forEach((g) => ((g.partner = undefined), (g.shift = { start: 6, len: 6 }), (g.nutrition = 1), (g.alertness = 1))),
    steps: [],
    ticks: 1200,
    check: (s) => (s.gnomes.some((g) => g.partner !== undefined) ? null : "no partners"),
  },
  {
    id: "action:love",
    what: "A couple off together: they meet at her place, face each other a step apart and play the floor clips side by side.",
    stage: (s) => {
      const her = s.gnomes.find((g) => g.female)!, him = s.gnomes.find((g) => !g.female)!;
      her.at = at(s, 20, FLOOR);
      him.at = at(s, 24, FLOOR);
      for (const x of [her, him]) (x.job = { j: "love", with: x === her ? him.id : her.id, at: her.at, t: 0, set: "a" }), (x.path = []), (x.partner = x === her ? him.id : her.id);
    },
    steps: [],
    ticks: 200,
    check: (s) => (s.gnomes.some((g) => g.job?.j === "love") ? "still at it" : null),
  },
  {
    id: "action:smash",
    what: "A trolls' door across the camp's floor stops the gnomes (it opens only for trolls); told to, a gnome smashes it with its fists and the way is free.",
    stage: (s) => {
      (s.doors ??= []).push({ id: 9100, cls: "Trolltuer", at: at(s, 26, FLOOR), dx: 0.5, z: 10, rot: 0, open: false, hp: 1 });
      s.nextId = Math.max(s.nextId, 9101);
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "smash", x: 0, y: 0, target: 9100 } }],
    ticks: 800,
    check: (s) => {
      const d = s.doors?.find((x) => x.id === 9100);
      if (!d?.broken) return `not smashed (${(d?.hp ?? 0).toFixed(2)} left)`;
      return reach(s, at(s, 20, FLOOR)).has(at(s, 30, FLOOR)) ? null : "still no way through";
    },
  },
  {
    id: "action:elevator",
    what: "An elevator's cabin down a shaft beside the camp: a gnome sent below fetches it to its floor, rides it down and walks off at the bottom.",
    stage: (s) => {
      for (let y = FLOOR + 1; y <= FLOOR + 10; y++) s.tiles[at(s, 36, y)] = TILE.OPEN;
      for (let x = 37; x <= 40; x++) s.tiles[at(s, x, FLOOR + 10)] = TILE.OPEN;
      (s.elevators ??= []).push({ id: 9200, at: at(s, 36, FLOOR), owner: 0, bottom: FLOOR + 10, cab: FLOOR + 6, rider: null });
      s.nextId = Math.max(s.nextId, 9201);
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 39, y: FLOOR + 10 } }],
    ticks: 900,
    check: (s) => {
      const g = s.gnomes.find((x) => x.id === 1)!;
      const lift = s.elevators?.find((e) => e.id === 9200);
      // Down at the bottom where it was sent (a stroll at work may take it a step or two on).
      if (Math.floor(g.at / s.w) !== FLOOR + 10 || Math.abs((g.at % s.w) - 39) > 3) return `the gnome is at ${g.at % s.w},${Math.floor(g.at / s.w)}`;
      return lift && lift.cab === FLOOR + 10 ? null : `the cabin is at ${lift?.cab}`;
    },
  },
  {
    id: "action:conquer",
    what: "Three gnomes of ours pull the rope of a voodoo chopping block's flag, each on its own: the clan is at war with us from the first pull, pull by pull its flag comes down, the workshop is ours, and they pull our flag up until it stands firm (z_work_common.tcl conquer, conquer_callback).",
    stage: (s) => {
      s.clans[0] = { name: "Voodoo", controller: "ai", marks: [], known: ["Feuerstelle"] } as unknown as State["clans"][number];
      s.buildings.push({ id: 9400, owner: CLAN0, kind: "Hauklotz", x: 36, y: FLOOR, w: BUILDINGS.Hauklotz.w, built: true, progress: 0, box: 0, pack: false, have: {}, slots: { Leiter: 1 }, order: null, work: 0, worker: 0, sleeper: 0 });
      s.nextId = Math.max(s.nextId, 9401);
      // (Only an enemy's building is taken: the war is on.)
      (s.players[0].war ??= []).push(CLAN0);
      ((s.clans[0] as { war?: number[] }).war ??= []).push(0);
    },
    // (First in sight of it: an order goes only where the player has seen.)
    steps: [{ at: 1, command: { c: "tell", gnomes: [1, 2, 3], act: "walk", x: 32, y: FLOOR } }, { at: 200, command: { c: "tell", gnomes: [1, 2, 3], act: "conquer", x: 0, y: 0, target: 9400 } }],
    ticks: 1900,
    check: (s) => {
      const b = s.buildings.find((x) => x.id === 9400)!;
      if (!s.players[0].war?.includes(CLAN0)) return "no war";
      if (b.owner !== 0) return `not taken (the flag at ${(b.flag ?? 1).toFixed(2)})`;
      if (Object.keys(b.slots).length) return "its orders are still there";
      return b.flag === undefined ? null : `our flag not firm (${b.flag.toFixed(2)})`;
    },
  },
  {
    id: "action:raze",
    what: "Gnomes of ours attack a neutral voodoo chopping block (Alt on it): the clan is at war with us from the first blow, the block takes a tenth of each blow, and at nothing left it is destroyed, what it held lying about (eventgen.tcl evt_task_prodattack, genericfight.tcl \"production\", genericprod.tcl destroy).",
    stage: (s) => {
      s.clans[0] = { name: "Voodoo", controller: "ai", marks: [], known: ["Feuerstelle"] } as unknown as State["clans"][number];
      s.buildings.push({ id: 9410, owner: CLAN0, kind: "Hauklotz", x: 36, y: FLOOR, w: BUILDINGS.Hauklotz.w, built: true, progress: 0, box: 0, pack: false, have: { Pilzstamm: 2 }, slots: {}, order: null, work: 0, worker: 0, sleeper: 0 } as unknown as State["buildings"][number]);
      s.nextId = Math.max(s.nextId, 9411);
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1, 2, 3], act: "walk", x: 32, y: FLOOR } }, { at: 200, command: { c: "tell", gnomes: [1, 2, 3], act: "raze", x: 0, y: 0, target: 9410 } }],
    ticks: 9000,
    check: (s) => (!s.players[0].war?.includes(CLAN0) ? "no war" : s.buildings.some((b) => b.id === 9410) ? `still standing (${(s.buildings.find((b) => b.id === 9410)!.hp ?? 1).toFixed(2)} left)` : count(s, "Pilzstamm") < 2 ? "what it held is gone" : null),
  },
  {
    id: "action:clanwar",
    what: "A gnome of ours strikes a voodoo gnome: the clan is at war with us from then on and its fighters go for ours in its base (std_ai.tcl declare_war, dispatch_interceptors).",
    stage: (s) => {
      s.clans[0] = { name: "Voodoo", controller: "ai", marks: [], known: ["Feuerstelle"] } as unknown as State["clans"][number];
      for (const [k, x] of [[0, 40], [1, 42]]) {
        const v = addGnome(s, CLAN0, at(s, x, FLOOR));
        v.id = 9300 + k;
        v.shift = { start: 6, len: 6 };
      }
      s.nextId = Math.max(s.nextId, 9302);
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "attack", x: 0, y: 0, target: 9300 } }],
    ticks: 600,
    check: (s) => {
      if (!s.players[0].war?.includes(CLAN0) || !s.clans[0]?.war?.includes(0)) return "no war";
      return s.gnomes.some((g) => g.owner === CLAN0 && g.job?.j === "brawl") || s.gnomes.filter((g) => g.owner === CLAN0).length < 2 ? null : "the clan doesn't fight";
    },
  },
  {
    id: "action:convert",
    what: "A gnome of ours picks up a voodoo baby (Alt on it) while a grown voodoo gnome stands by: the baby is ours from then on, no war (eventgen.tcl evtgen_gnome: evt_task_convert on another clan's baby; z_procs.tcl convert).",
    stage: (s) => {
      s.clans[0] = { name: "Voodoo", controller: "ai", marks: [], known: ["Feuerstelle"] } as unknown as State["clans"][number];
      const v = addGnome(s, CLAN0, at(s, 44, FLOOR));
      v.id = 9420;
      const b = addGnome(s, CLAN0, at(s, 38, FLOOR));
      b.id = 9421;
      b.baby = s.tick + 1e6;
      s.nextId = Math.max(s.nextId, 9422);
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 34, y: FLOOR } }, { at: 200, command: { c: "tell", gnomes: [1], act: "convert", x: 0, y: 0, target: 9421 } }],
    ticks: 900,
    check: (s) => {
      if (s.players[0].war?.includes(CLAN0)) return "a war";
      const b = s.gnomes.find((g) => g.id === 9421);
      return b?.owner === 0 ? null : "the baby is still theirs";
    },
  },
  {
    id: "building:Plattmachfalle",
    what: "A squash trap stands on the camp's floor; a troll walking under it is squashed (hit, and lying there a while), and the trap rises again.",
    stage: (s) => {
      put(s, "Plattmachfalle", 24);
      const t = addCreature(s, "Troll", at(s, 30, FLOOR));
      t.home = at(s, 18, FLOOR);
      t.path = [];
    },
    steps: [],
    ticks: 600,
    check: (s) => {
      const trap = s.buildings.find((b) => b.kind === "Plattmachfalle");
      const troll = s.creatures.find((c) => c.kind === "Troll");
      return trap?.snap !== undefined && (!troll || troll.hp < 1) ? null : "no troll squashed";
    },
  },
  {
    id: "action:sneak",
    what: "A troll asleep on the floor (occupation sleep) sees only 2 tiles: a gnome stopping 4 tiles off doesn't wake it; one walking up beside it does, and it gets up and goes for it.",
    stage: (s) => {
      const t = addCreature(s, "Troll", at(s, 34, FLOOR));
      t.occ = "sleep";
    },
    steps: [
      { at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 30, y: FLOOR } },
      { at: 400, command: { c: "tell", gnomes: [1], act: "walk", x: 33, y: FLOOR } },
    ],
    ticks: 600,
    check: (s) => {
      const t = s.creatures.find((c) => c.kind === "Troll");
      // Woken (or already beaten by the gnomes it went for).
      return !t || t.alert !== undefined || t.target ? null : "the troll slept on";
    },
  },
  {
    id: "action:mood",
    what: "Two gnomes' moods: one at work sinks by itself; one at leisure, told to walk (the order breaks in on its leisure), then has its fun and is in better spirits than before.",
    stage: (s) => {
      s.gnomes[0].shift = { start: 6, len: 6 };
      s.gnomes[0].mood = 0.5;
      for (const g of s.gnomes.slice(1)) g.shift = { start: 0, len: 6 };
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 24, y: FLOOR } }],
    ticks: 1500,
    check: (s) => {
      const [a, b] = s.gnomes;
      if (b.mood >= 0.8) return `the working gnome's mood ${b.mood.toFixed(3)}`;
      return a.mood > 0.52 ? null : `the gnome at leisure's mood ${a.mood.toFixed(3)}`;
    },
  },
  {
    id: "action:fun",
    what: "A gnome at leisure stands about a while, then has fun by itself (its pipe, press-ups, skipping, the footbag, cartwheels, scribbling on the wall), one thing after another.",
    stage: (s) => {
      s.gnomes[0].shift = { start: 6, len: 6 };
      for (const g of s.gnomes.slice(1)) g.shift = { start: 0, len: 6 };
    },
    steps: [],
    ticks: 400,
    check: (s) => (s.gnomes[0].job?.j === "fun" || (s.gnomes[0].spare?.acts ?? 0) > 0 ? null : `no fun: ${s.gnomes[0].job?.j ?? "idle"}`),
  },
  {
    id: "action:fill",
    what: "A gnome idle in its working time by the fireplace now and then warms its backside at it, sniffs at the food or jumps over it (away from a workshop it would stand asleep, stretch, carve, knit, smoke...), then takes a few steps.",
    stage: (s) => {
      put(s, "Feuerstelle", 30);
      for (const g of s.gnomes) g.shift = { start: 6, len: 6 };
      const g = s.gnomes[0];
      g.shift = { start: 0, len: 6 };
      g.at = at(s, 33, FLOOR);
      // Its gears off: no job comes for it (a filler is idleness's, whatever the gears).
      g.auto = false;
    },
    steps: [],
    ticks: 1500,
    check: (s) => {
      const sp = s.gnomes[0].spare;
      return sp?.fills && sp.lastFill && ["warmbutt", "sniffatfood", "jumpfire"].includes(sp.lastFill) ? null : `fillers ${sp?.fills ?? 0}, the last ${sp?.lastFill}`;
    },
  },
  {
    id: "action:sulphur",
    what: "A sulphur spring (wasser.tcl Sulfur) pours into a pit by the camp: the pit fills with sulphur, not water, drawn in its own yellow, and a gnome sent to stand in it loses life while its head is under.",
    stage: (s) => {
      for (let y = FLOOR + 1; y <= FLOOR + 3; y++) for (let x = 30; x <= 32; x++) s.tiles[at(s, x, y)] = TILE.OPEN;
      addSource(s, "Sulfur", 31.5, FLOOR + 2, { vpf: 10, volume: 60 });
    },
    steps: [{ at: 400, command: { c: "tell", gnomes: [1], act: "walk", x: 31, y: FLOOR + 3 } }],
    ticks: 800,
    check: (s) => {
      const cells = [30, 31, 32].filter((x) => sulphurAt(s, x, FLOOR + 3) && (s.water?.cells[at(s, x, FLOOR + 3)] ?? 0) > 0.8).length;
      if (cells < 3) return `sulphur fills ${cells} of the pit's bottom tiles`;
      const g = s.gnomes.find((x) => x.id === 1)!;
      return g.hp < 1 ? null : `${g.name} lost no life (${g.hp})`;
    },
  },
  {
    id: "action:swim",
    what: "A pit filled by a spring: a gnome told to take the axe on its bottom swims down for it and comes up again alive.",
    stage: (s) => {
      for (let y = FLOOR + 1; y <= FLOOR + 4; y++) for (let x = 30; x <= 32; x++) s.tiles[at(s, x, y)] = TILE.OPEN;
      addSource(s, "Wasser", 31.5, FLOOR + 3.5, { vpf: 3, volume: SWIM_VOLUME });
      s.items.push({ id: 9150, kind: "Axt_unq_1", at: at(s, 31, FLOOR + 4), dx: 0.5, claim: 0 });
      s.nextId = Math.max(s.nextId, 9151);
    },
    // (Sent to the pit's edge first: an order goes only where the colony sees, and the gnome may have wandered off.)
    steps: [
      { at: 500, command: { c: "tell", gnomes: [1], act: "walk", x: 28, y: FLOOR } },
      // (Soon after: once the axe is in sight an unarmed gnome of the colony goes for it by itself.)
      { at: 600, command: { c: "tell", gnomes: [1], act: "pickup", x: 31, y: FLOOR + 4, target: 9150 } },
    ],
    ticks: 1500,
    check: (s) => {
      const deep = [1, 2, 3, 4].filter((d) => (s.water?.cells[at(s, 31, FLOOR + d)] ?? 0) > 0.8).length;
      if (deep < 3) return `the pit holds ${deep} tiles of deep water`;
      const g = s.gnomes.find((x) => x.id === 1);
      if (!g) return "the gnome drowned";
      if (g.weapon !== "Axt_unq_1" && !g.inv.some((h) => h.kind === "Axt_unq_1")) return "the axe not taken";
      return null;
    },
  },
  {
    id: "item:found",
    what: "What only lies in caves: a hurt gnome told to take the studded wooden shield while another takes Stichling beside it by itself, and drinks the large healing potion, which fills its life.",
    stage: (s) => {
      const g = s.gnomes[0];
      g.hp = 0.3;
      const x = g.at % s.w;
      const y = Math.floor(g.at / s.w);
      (["Schild_1", "Dolch_2", "Grosser_Heiltrank"] as const).forEach((kind, k) => s.items.push({ id: 9160 + k, kind, at: at(s, x + 2 + k, y), dx: 0.5, claim: 0 }));
      s.nextId = Math.max(s.nextId, 9163);
    },
    steps: [
      { at: 2, command: { c: "tell", gnomes: [1], act: "pickup", x: 0, y: 0, target: 9160 } },
      // (The dagger one of the colony goes for by itself: an unarmed gnome takes a weapon it sees.)
      { at: 300, command: { c: "tell", gnomes: [1], act: "use", x: 0, y: 0, target: 9162 } },
    ],
    ticks: 700,
    check: (s) => {
      const g = s.gnomes.find((x) => x.id === 1);
      if (!g) return "the gnome is gone";
      const has = (k: string) => g.weapon === k || g.shield === k || g.inv.some((h) => h.kind === k);
      if (!has("Schild_1")) return "the shield not taken";
      if (!s.gnomes.some((x) => x.weapon === "Dolch_2" || x.inv.some((h) => h.kind === "Dolch_2"))) return "the dagger not taken";
      if (s.items.some((i) => i.id === 9162)) return "the potion not drunk";
      return g.hp >= 0.99 ? null : `life ${g.hp.toFixed(2)}`;
    },
  },
  {
    id: "action:strike",
    what: "A gnome in a bad mood, idle in its working time among a happier colony, goes on strike: it walks about with its sign until its mood is back at 0.35.",
    stage: (s) => {
      for (const g of s.gnomes) (g.shift = { start: 0, len: 6 }), (g.mood = 0.8);
      s.gnomes[0].mood = 0.25;
    },
    steps: [],
    // Idle at work its mood only sinks: from 0.25 to 0.29 and more is the strike's doing (a round of six walks about a
    // minute, 0.02 better; over at 0.35, some six minutes on).
    ticks: 4000,
    check: (s) => {
      const g = s.gnomes[0];
      if (s.gnomes.slice(1).some((o) => o.job?.j === "strike")) return "a happy gnome strikes";
      return g.mood >= 0.29 ? null : `mood ${g.mood.toFixed(3)}, ${g.job?.j ?? "idle"}`;
    },
  },
  {
    id: "action:sleep",
    what: "A tired gnome at leisure lies down to sleep and gets up rested.",
    stage: (s) => ((s.gnomes[0].alertness = 0.2), (s.gnomes[0].shift = { start: 6, len: 6 })),
    steps: [],
    // On the ground 0.002 a second (stt_slpgain_0 once every two sleep clips): from 0.2 to 0.9 in about six minutes.
    ticks: 4200,
    check: (s) => (s.gnomes[0].alertness >= 0.9 ? null : `alertness ${s.gnomes[0].alertness.toFixed(2)}`),
  },
  {
    id: "action:invent",
    what: "The chopping block is ordered at the fireplace: a gnome with a little woodwork behind it invents it.",
    stage: (s) => {
      put(s, "Feuerstelle", 12);
      s.buildings[s.buildings.length - 1].id = 9002;
      s.gnomes.forEach((g) => (g.xp.Holz = 0.01));
    },
    // Ordered by the player, as the original (genericprod.tcl prod_getitemtask: nothing is invented by itself).
    steps: [{ at: 1, command: { c: "order", building: 9002, item: "Hauklotz", count: 1 } }],
    ticks: 600,
    check: (s) => (s.players[0].known.includes("Hauklotz") ? null : "not invented"),
  },
  {
    id: "building:Feuerstelle",
    what: "The fireplace's box is unpacked in the camp: a gnome carries it there and sets it up.",
    stage: (s) => box(s, "Feuerstelle", 20, 9001),
    steps: [{ at: 1, command: { c: "unpack", item: 9001, x: 12, y: FLOOR } }],
    ticks: 900,
    check: (s) => (standing(s, "Feuerstelle") ? null : "not set up"),
  },
  {
    id: "item:Kiste",
    what: "Ordered at the fireplace, a tent is made into its box from stems and a cap.",
    stage: (s) => put(s, "Feuerstelle", 12),
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Zelt", count: 1 } }],
    ticks: 1500,
    check: (s) => (s.items.some((i) => i.kind === "Kiste" && i.holds === "Zelt") ? null : "no tent box"),
  },
  {
    id: "action:carryBoxAtBuilding",
    what: "Alt on a box lying at the fireplace's foot, a gnome selected: it fetches the box and sets it up where it's told (the view's carry order; the owner, 2026-11-15: the fireplace behind the box took the Alt-click).",
    stage: (s) => (put(s, "Feuerstelle", 12), box(s, "Zelt", 13, 9010)),
    steps: [{ at: 300, command: { c: "unpack", item: 9010, x: 18, y: FLOOR, gnome: 1 } }],
    ticks: 1500,
    check: (s) => (s.buildings.some((b) => b.kind === "Zelt" && b.built && b.x >= 16) ? null : "no tent set up at 18"),
  },
  {
    id: "building:Zelt",
    what: "A tent's box is unpacked and pitched.",
    stage: (s) => box(s, "Zelt", 20, 9002),
    steps: [{ at: 1, command: { c: "unpack", item: 9002, x: 12, y: FLOOR } }],
    ticks: 900,
    check: (s) => (standing(s, "Zelt") ? null : "not pitched"),
  },
  {
    id: "building:Hauklotz",
    what: "A chopping block's box is unpacked and set up.",
    stage: (s) => {
      know(s, "Hauklotz", "Leiter");
      box(s, "Hauklotz", 20, 9003);
    },
    steps: [{ at: 1, command: { c: "unpack", item: 9003, x: 12, y: FLOOR } }],
    ticks: 1500,
    check: (s) => (standing(s, "Hauklotz") ? null : "not set up"),
  },
  {
    id: "building:Steinmetz",
    what: "A stonemason's box is unpacked and set up.",
    stage: (s) => {
      know(s, "Steinmetz");
      box(s, "Steinmetz", 20, 9004);
    },
    steps: [{ at: 1, command: { c: "unpack", item: 9004, x: 11, y: FLOOR } }],
    ticks: 1500,
    check: (s) => (standing(s, "Steinmetz") ? null : "not set up"),
  },
  {
    id: "building:Schreinerei",
    what: "A carpenter's workshop is thought out at the chopping block by a gnome that knows wood, made into its box and set up.",
    stage: (s) => {
      know(s, "Hauklotz");
      put(s, "Hauklotz", 11);
      lay(s, "Pilzstamm", 8, 15);
      for (const g of s.gnomes) g.xp.Holz = 0.2;
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Schreinerei", count: 2 } }],
    ticks: 3000,
    check: (s) => (s.players[0].known.includes("Schreinerei") && (s.items.some((i) => i.kind === "Kiste" && i.holds === "Schreinerei") || s.gnomes.some((g) => g.inv.some((h) => h.holds === "Schreinerei"))) ? null : `known ${s.players[0].known.includes("Schreinerei")}, no box`),
  },
  {
    id: "building:Brauerei",
    what: "A brewery's box is unpacked and set up in its seven stages.",
    stage: (s) => {
      know(s, "Brauerei");
      box(s, "Brauerei", 20, 9004);
    },
    steps: [{ at: 1, command: { c: "unpack", item: 9004, x: 11, y: FLOOR } }],
    ticks: 1800,
    check: (s) => (standing(s, "Brauerei") ? null : "not set up"),
  },
  {
    id: "item:Bier",
    what: "The brewery makes two beers from two caps and a stem; a gnome told to drinks one that lay there.",
    stage: (s) => {
      know(s, "Brauerei", "Bier");
      put(s, "Brauerei", 11);
      lay(s, "Pilzhut", 2, 16);
      lay(s, "Pilzstamm", 1, 18);
      s.items.push({ id: 9010, kind: "Bier", at: at(s, 20, FLOOR), dx: 0.5, claim: 0 });
      s.nextId = Math.max(s.nextId, 9011);
    },
    steps: [
      { at: 1, command: { c: "order", building: BUILT, item: "Bier", count: 1 } },
      { at: 2, command: { c: "tell", gnomes: [1], act: "use", x: 20, y: FLOOR, target: 9010 } },
    ],
    ticks: 1200,
    check: (s) => (s.items.some((i) => i.id === 9010) ? "the beer wasn't drunk" : owned(s, "Bier") === 2 ? null : `${owned(s, "Bier")} beers, wanted the two brewed`),
  },
  {
    id: "item:Schatz",
    what: "Treasures of the trolls' caves: a hurt gnome drinks the healing potion and is nearly whole, another drinks the potion of youth and is a baby again, a third takes the battle axe along.",
    stage: (s) => {
      s.items.push({ id: 9140, kind: "Heiltrank", at: at(s, 14, FLOOR), dx: 0.5, claim: 0 }, { id: 9141, kind: "Jungbrunnentrank", at: at(s, 18, FLOOR), dx: 0.5, claim: 0 }, { id: 9142, kind: "Axt_2", at: at(s, 22, FLOOR), dx: 0.5, claim: 0 });
      s.nextId = Math.max(s.nextId, 9143);
      s.gnomes[0].hp = 0.5;
    },
    steps: [
      { at: 1, command: { c: "tell", gnomes: [1], act: "use", x: 14, y: FLOOR, target: 9140 } },
      { at: 1, command: { c: "tell", gnomes: [2], act: "use", x: 18, y: FLOOR, target: 9141 } },
      { at: 1, command: { c: "tell", gnomes: [3], act: "pickup", x: 22, y: FLOOR, target: 9142 } },
    ],
    ticks: 900,
    check: (s) => (s.gnomes[0].hp < 0.85 ? `hp ${s.gnomes[0].hp.toFixed(2)}` : !s.gnomes[1].baby ? "no baby" : !s.gnomes.some((g) => g.weapon === "Axt_2" || g.inv.some((h) => h.kind === "Axt_2")) ? "the axe not taken" : null),
  },
  {
    id: "item:Kleiner_Heiltrank",
    what: "The brewery makes a small healing potion from two caps, a caterpillar and a stem; a hurt gnome told to drinks one that lay there and is better for it.",
    stage: (s) => {
      know(s, "Brauerei", "Kleiner_Heiltrank");
      put(s, "Brauerei", 11);
      lay(s, "Pilzhut", 2, 16);
      lay(s, "Pilzstamm", 1, 18);
      lay(s, "Raupe", 1, 19);
      s.items.push({ id: 9010, kind: "Kleiner_Heiltrank", at: at(s, 20, FLOOR), dx: 0.5, claim: 0 });
      s.nextId = Math.max(s.nextId, 9011);
      s.gnomes[0].hp = 0.5;
    },
    steps: [
      { at: 1, command: { c: "order", building: BUILT, item: "Kleiner_Heiltrank", count: 1 } },
      { at: 2, command: { c: "tell", gnomes: [1], act: "use", x: 20, y: FLOOR, target: 9010 } },
    ],
    ticks: 1200,
    check: (s) => (s.gnomes[0].hp < 0.64 ? `still at ${s.gnomes[0].hp.toFixed(2)}` : owned(s, "Kleiner_Heiltrank") === 1 ? null : `${owned(s, "Kleiner_Heiltrank")} potions, wanted the one brewed`),
  },
  {
    id: "item:Heiltrank",
    what: "The brewery makes a healing potion from two caterpillars, a cap and a lump of gold ore; a badly hurt gnome told to drinks one that lay there and is much better for it.",
    stage: (s) => {
      know(s, "Brauerei", "Heiltrank");
      put(s, "Brauerei", 11);
      lay(s, "Raupe", 2, 16);
      lay(s, "Pilzhut", 1, 18);
      lay(s, "Golderz", 1, 19);
      s.items.push({ id: 9010, kind: "Heiltrank", at: at(s, 20, FLOOR), dx: 0.5, claim: 0 });
      s.nextId = Math.max(s.nextId, 9011);
      s.gnomes[0].hp = 0.4;
    },
    steps: [
      { at: 1, command: { c: "order", building: BUILT, item: "Heiltrank", count: 1 } },
      { at: 2, command: { c: "tell", gnomes: [1], act: "use", x: 20, y: FLOOR, target: 9010 } },
    ],
    ticks: 1500,
    check: (s) => (s.gnomes[0].hp < 0.79 ? `still at ${s.gnomes[0].hp.toFixed(2)}` : owned(s, "Heiltrank") === 1 ? null : `${owned(s, "Heiltrank")} potions, wanted the one brewed`),
  },
  {
    id: "item:Unsichtbarkeitstrank",
    what: "The five drink a potion of invisibility each (magie.tcl: set_invisibility for 180 s); a troll stands by the camp and one of them is sent right up to it, twice: the troll sees none of them and nobody is hurt.",
    stage: (s) => {
      addCreature(s, "Troll", at(s, 26, FLOOR));
      for (const g of s.gnomes) g.inv.push({ id: 9010 + g.id, kind: "Unsichtbarkeitstrank" });
      s.nextId = Math.max(s.nextId, 9020);
    },
    steps: [
      ...[1, 2, 3, 4, 5].map((id) => ({ at: 1, command: { c: "tell", gnomes: [id], act: "use", x: 0, y: 0, target: 9010 + id } as Command })),
      { at: 100, command: { c: "tell", gnomes: [1], act: "walk", x: 27, y: FLOOR } },
      { at: 1000, command: { c: "tell", gnomes: [1], act: "walk", x: 25, y: FLOOR } },
    ],
    ticks: 1100,
    check: (s) => {
      const troll = s.creatures.find((c) => c.kind === "Troll");
      if (!troll) return "the troll is dead: somebody fought it";
      const hurt = s.gnomes.filter((g) => g.hp < 0.999 || g.hit < 999);
      if (hurt.length) return `struck: ${hurt.map((g) => g.name)}`;
      const seenBy = s.gnomes.filter((g) => !(g.cloak! > s.tick));
      if (seenBy.length) return `not invisible: ${seenBy.map((g) => g.name)}`;
      const g = s.gnomes.find((x) => x.id === 1)!;
      return Math.abs((g.at % s.w) - (troll.at % s.w)) <= 2 ? null : `${g.name} is not by the troll`;
    },
  },
  {
    id: "item:Unverwundbarkeitstrank",
    what: "A gnome drinks a potion of invulnerability (set_invulnerability for 30 s) and is sent at a troll: the troll's blows land and take nothing from it.",
    stage: (s) => {
      addCreature(s, "Troll", at(s, 26, FLOOR));
      s.gnomes[0].inv.push({ id: 9010, kind: "Unverwundbarkeitstrank" });
      s.nextId = Math.max(s.nextId, 9011);
    },
    steps: [
      { at: 1, command: { c: "tell", gnomes: [1], act: "use", x: 0, y: 0, target: 9010 } },
      { at: 60, command: { c: "tell", gnomes: [1], act: "attack", x: 0, y: 0, target: 22 } },
    ],
    ticks: 300,
    check: (s) => {
      const g = s.gnomes[0];
      if (!(g.immune! > s.tick)) return "not invulnerable";
      if (g.hit >= 999) return "the troll never struck it";
      return g.hp > 0.999 ? null : `struck down to ${g.hp.toFixed(2)}`;
    },
  },
  {
    id: "item:Liebestrank",
    what: "No couples in the camp; a man drinks a love potion (become_lovecrazed) and at his next leisure the nearest woman with no partner and he are partners at once, both as fond as can be.",
    stage: (s) => {
      s.gnomes.forEach((g) => ((g.partner = undefined), (g.prefs = {}), (g.shift = { start: 6, len: 6 }), (g.nutrition = 1), (g.alertness = 1)));
      // Fenn by Elke at the camp's right end; Ilse, first in the colony's list, further off.
      const [, ilse, , elke, fenn] = s.gnomes;
      (ilse.at = at(s, 12, FLOOR)), (elke.at = at(s, 22, FLOOR)), (fenn.at = at(s, 24, FLOOR));
      fenn.inv.push({ id: 9010, kind: "Liebestrank" });
      s.nextId = Math.max(s.nextId, 9011);
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [5], act: "use", x: 0, y: 0, target: 9010 } }],
    ticks: 150,
    check: (s) => {
      const him = s.gnomes.find((g) => g.id === 5)!;
      const her = s.gnomes.find((g) => g.id === 4)!;
      if (him.love) return "the potion is still working: nobody became his partner";
      return him.partner === her.id && her.partner === him.id ? null : `his partner is ${s.gnomes.find((g) => g.id === him.partner)?.name ?? "nobody"}`;
    },
  },
  {
    id: "item:Fruchtbarkeitstrank",
    what: "An old woman, past her children, drinks a potion of fertility (become_fertile): with her partner at leisure she is sure to conceive (one child), and the potion is spent.",
    stage: (s) => {
      const her = s.gnomes.find((g) => g.female)!;
      her.born = s.tick - (AGE.grey + 0.5) * AGE.day;
      her.inv.push({ id: 9010, kind: "Fruchtbarkeitstrank" });
      s.nextId = Math.max(s.nextId, 9011);
      s.gnomes.forEach((g) => ((g.shift = { start: 6, len: 6 }), (g.nutrition = 1), (g.alertness = 1), (g.checks = FAMILY.timer)));
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [2], act: "use", x: 0, y: 0, target: 9010 } }],
    ticks: 600,
    check: (s) => {
      const her = s.gnomes.find((g) => g.id === 2)!;
      if (!oldOf(s, her)) return "she is not old";
      if (her.fertile) return "the potion is not spent";
      return her.pregnant && her.twins === 1 ? null : `pregnant ${!!her.pregnant}, ${her.twins ?? 0} children`;
    },
  },
  {
    id: "building:Farm",
    what: "At the farm a gnome sows a mushroom from a cap (it comes up beside the farm), then breeds a second caterpillar from one.",
    stage: (s) => {
      know(s, "Farm", "Pilz", "Raupe");
      put(s, "Farm", 11);
      lay(s, "Pilzhut", 1, 16);
      lay(s, "Raupe", 1, 18);
    },
    steps: [
      { at: 1, command: { c: "order", building: BUILT, item: "Pilz", count: 1 } },
      { at: 700, command: { c: "order", building: BUILT, item: "Raupe", count: 1 } },
    ],
    ticks: 1600,
    check: (s) => (!s.mushrooms.some((m) => m.farm) ? "no mushroom planted" : owned(s, "Raupe") === 2 ? null : `${owned(s, "Raupe")} caterpillars, wanted two`),
  },
  {
    id: "item:Holzkiepe",
    what: "A gnome with a back-basket picks up a seventh thing and walks on with the basket on its back; without one its six slots are the end.",
    stage: (s) => {
      const g = s.gnomes[0];
      g.inv.push({ id: s.nextId++, kind: "Holzkiepe" });
      for (let k = 0; k < 5; k++) g.inv.push({ id: s.nextId++, kind: "Pilzstamm" });
      s.items.push({ id: 9010, kind: "Stein", at: at(s, 14, FLOOR), dx: 0.5, claim: 0 });
      s.nextId = Math.max(s.nextId, 9011);
    },
    steps: [
      { at: 1, command: { c: "tell", gnomes: [1], act: "pickup", x: 14, y: FLOOR, target: 9010 } },
      { at: 300, command: { c: "tell", gnomes: [1], act: "walk", x: 24, y: FLOOR } },
    ],
    ticks: 700,
    check: (s) => (s.gnomes[0].inv.length === 7 ? null : `it holds ${s.gnomes[0].inv.length}`),
  },
  {
    id: "item:Grosse_Holzkiepe",
    what: "A gnome with the big back-basket and twelve stems picks up a stone too: the basket's eight slots on top of its own six.",
    stage: (s) => {
      const g = s.gnomes[0];
      g.inv.push({ id: s.nextId++, kind: "Grosse_Holzkiepe" });
      for (let k = 0; k < 12; k++) g.inv.push({ id: s.nextId++, kind: "Pilzstamm" });
      s.items.push({ id: 9010, kind: "Stein", at: at(s, 14, FLOOR), dx: 0.5, claim: 0 });
      s.nextId = Math.max(s.nextId, 9011);
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "pickup", x: 14, y: FLOOR, target: 9010 } }],
    ticks: 500,
    check: (s) => (s.gnomes[0].inv.length === 14 ? null : `it holds ${s.gnomes[0].inv.length}`),
  },
  {
    id: "item:Kettensaege",
    what: "A weary gnome with a chainsaw in its pockets fells a grown mushroom with one cut, long before its axe would have.",
    stage: (s) => {
      const g = s.gnomes[0];
      g.inv.push({ id: s.nextId++, kind: "Kettensaege" });
      const m = s.mushrooms.find((x) => x.id === 6)!;
      g.at = m.at + 1;
      g.alertness = 0.35;
      for (const o of s.gnomes.slice(1)) o.auto = false;
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "fell", x: 0, y: FLOOR, target: 6 } }],
    ticks: 60,
    check: (s) => (count(s, "Pilzhut") >= 2 ? null : `${count(s, "Pilzhut")} caps after six seconds`),
  },
  {
    id: "item:Presslufthammer",
    what: "A practised digger with a jackhammer in its pockets digs a shaft alone: it rattles instead of swinging a pickaxe, each try a second where a swing takes 1.3 and biting further, and is eight tiles down a little sooner than the pickaxe would be (which takes 462 ticks here).",
    stage: (s) => {
      const g = s.gnomes[0];
      g.inv.push({ id: s.nextId++, kind: "Presslufthammer" });
      g.xp.Stein = 0.95;
      for (const o of s.gnomes.slice(1)) o.auto = false;
    },
    steps: [{ at: 1, command: { c: "dig", x: 29, y: FLOOR + 1, w: 2, h: 8 } }],
    ticks: 450,
    check: (s) => dug(s, shaft),
  },
  {
    id: "item:Hoverboard",
    what: "Two gnomes are sent the same long way over the meadow at the same moment, one with a hoverboard and the other with a riding hamster: the board is there first.",
    stage: (s) => {
      s.gnomes[0].inv.push({ id: s.nextId++, kind: "Hoverboard" });
      s.gnomes[1].inv.push({ id: s.nextId++, kind: "Reithamster" });
      for (const g of s.gnomes.slice(0, 2)) (g.at = at(s, 8, FLOOR)), (g.alertness = 1);
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1, 2], act: "walk", x: 34, y: FLOOR } }],
    ticks: 62,
    check: (s) => {
      const [a, b] = s.gnomes;
      const x = (g: typeof a) => g.at % s.w;
      return x(a) >= 33 && x(b) < 30 ? null : `the board is at ${x(a)}, the hamster at ${x(b)}`;
    },
  },
  {
    id: "item:Taucherglocke",
    what: "A gnome stands at the bottom of a flooded pit with a diving bell in its pockets: the bell is on its head and after forty seconds under water it has lost no health.",
    stage: (s) => {
      for (let y = FLOOR + 1; y <= FLOOR + 2; y++) for (const x of [34, 35]) s.tiles[at(s, x, y)] = TILE.OPEN;
      addSource(s, "Wasser", 34.5, FLOOR + 1, { vpf: 1, volume: 60 });
      const g = s.gnomes[0];
      g.inv.push({ id: s.nextId++, kind: "Taucherglocke" });
      g.at = at(s, 34, FLOOR + 2);
      g.auto = false;
    },
    steps: [],
    ticks: 500,
    check: (s) => {
      const g = s.gnomes.find((x) => x.id === 1);
      return !g ? "it drowned" : g.bell === undefined ? "no bell on" : g.hp < 0.95 ? `health ${g.hp.toFixed(2)}` : null;
    },
  },
  {
    id: "item:Reithamster",
    what: "Two gnomes are sent the same long way over the meadow at the same moment, one with a riding hamster in its inventory: it rides and is there long before the other.",
    stage: (s) => {
      s.gnomes[0].inv.push({ id: s.nextId++, kind: "Reithamster" });
      for (const g of s.gnomes.slice(0, 2)) (g.at = at(s, 14, FLOOR)), (g.alertness = 1);
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1, 2], act: "walk", x: 34, y: FLOOR } }],
    ticks: 90,
    check: (s) => {
      const [a, b] = s.gnomes;
      const x = (g: typeof a) => g.at % s.w;
      return x(a) >= 33 && x(b) < 30 ? null : `the rider is at ${x(a)}, the walker at ${x(b)}`;
    },
  },
  {
    id: "building:Metalltuer",
    what: "The metal door is thought out at the steam hammer and hammered from a lump of coal and three bars of iron; a standing one, locked, keeps the troll out as the wooden door does.",
    stage: (s) => {
      for (let y = 0; y < FLOOR - 1; y++) for (const x of [29, 30, 31]) s.tiles[at(s, x, y)] = TILE.GRANITE;
      put(s, "Dampfhammer", 8);
      put(s, "Dampfmaschine", 18);
      lay(s, "Kohle", 1, 14);
      lay(s, "Eisen", 3, 15);
      know(s, "Presslufthammer");
      for (const g of s.gnomes) g.xp.Metall = 0.3;
      put(s, "Metalltuer", 30);
      s.buildings[s.buildings.length - 1].door = "closed";
      const t = addCreature(s, "Troll", at(s, 36, FLOOR));
      t.home = at(s, 20, FLOOR);
      t.path = [];
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Metalltuer", count: 1 } }, { at: 1200, command: { c: "order", building: BUILT, item: "Metalltuer", count: 1 } }],
    ticks: 6000,
    check: (s) => {
      const troll = s.creatures.find((c) => c.kind === "Troll");
      if (!troll || troll.at % s.w <= 30) return "the troll got through the door";
      if (!s.players[0].known.includes("Metalltuer")) return "not thought out";
      return s.items.some((i) => i.kind === "Kiste" && i.holds === "Metalltuer") ? null : "no metal door's box";
    },
  },
  {
    id: "building:Holztuer",
    what: "A wooden door across a tunnel, locked: the troll that wants into the camp stays outside it, and the gnome told to walk out stays inside.",
    stage: (s) => {
      // The camp narrowed to a tunnel two tiles high at the door.
      for (let y = 0; y < FLOOR - 1; y++) for (const x of [23, 24, 25]) s.tiles[at(s, x, y)] = TILE.GRANITE;
      put(s, "Holztuer", 24);
      s.buildings[s.buildings.length - 1].door = "closed";
      const t = addCreature(s, "Troll", at(s, 30, FLOOR));
      t.home = at(s, 18, FLOOR);
      t.path = [];
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 28, y: FLOOR } }],
    ticks: 400,
    check: (s) => {
      const troll = s.creatures.find((c) => c.kind === "Troll");
      const out = s.gnomes.find((g) => g.at % s.w > 24);
      return !troll || troll.hp < 1 ? "the troll was fought through a locked door" : troll.at % s.w <= 24 ? "the troll got through the door" : out ? `a gnome got out to ${out.at % s.w}` : null;
    },
  },
  {
    id: "building:Wachhaus",
    what: "A guard house switched to guard far out: a gnome goes on guard, walks out to the side and peers about; the troll standing ten tiles off on its level is seen and attacked.",
    stage: (s) => {
      put(s, "Wachhaus", 14);
      const t = addCreature(s, "Troll", at(s, 30, FLOOR));
      t.home = t.at;
      t.path = [];
      t.occ = "sleep";
    },
    steps: [{ at: 1, command: { c: "guard", building: BUILT, mode: "far" } }],
    ticks: 900,
    check: (s) => {
      const troll = s.creatures.find((c) => c.kind === "Troll");
      return !troll || troll.hp < 1 || s.gnomes.some((g) => g.job?.j === "fight") ? null : "nobody went for the troll";
    },
  },
  {
    id: "building:Laufrad",
    what: "A treadmill with its store empty asks for caps by itself: the gnomes feed two to its hamster, a cap's worth of energy each, and with the store full it asks for no more.",
    stage: (s) => {
      know(s, "Energie");
      put(s, "Laufrad", 14);
      s.buildings[s.buildings.length - 1].energy = 0;
      lay(s, "Pilzhut", 3, 20);
    },
    steps: [],
    ticks: 1500,
    check: (s) => {
      const b = s.buildings.find((x) => x.kind === "Laufrad")!;
      return (b.energy ?? 0) < 400 ? `energy ${b.energy}` : s.items.filter((i) => i.kind === "Pilzhut").length < 1 ? "it took a third cap" : null;
    },
  },
  {
    id: "building:Schmiede",
    what: "The smithy is a stonemason's thing too: thought out there by a gnome who knows stone and something of metals, its box made from three stems, two stones and a bar of iron.",
    stage: (s) => {
      put(s, "Steinmetz", 12);
      lay(s, "Pilzstamm", 3, 17);
      lay(s, "Stein", 2, 19);
      lay(s, "Eisen", 1, 21);
      for (const g of s.gnomes) (g.xp.Stein = 0.1), (g.xp.Metall = 0.05);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Schmiede", count: 1 } }, { at: 600, command: { c: "order", building: BUILT, item: "Schmiede", count: 1 } }],
    ticks: 4000,
    check: (s) => (!s.players[0].known.includes("Schmiede") ? "not thought out" : !s.players[0].known.includes("Schild") ? "the shield didn't come with it" : s.items.some((i) => i.kind === "Kiste" && i.holds === "Schmiede") ? null : "no smithy's box"),
  },
  {
    id: "building:Dampfmaschine",
    what: "The steam engine is thought out at the smithy by a gnome who knows metals and its box made from two stones, five bars of iron and two stems; a standing one with room in its store asks for coal by itself, a lump for 400, and stops asking when it is full.",
    stage: (s) => {
      put(s, "Schmiede", 8);
      lay(s, "Stein", 2, 13);
      lay(s, "Eisen", 5, 14);
      lay(s, "Pilzstamm", 2, 16);
      for (const g of s.gnomes) g.xp.Metall = 0.2;
      know(s, "Energie__");
      put(s, "Dampfmaschine", 24);
      s.buildings[s.buildings.length - 1].energy = 1200;
      lay(s, "Kohle", 3, 22);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Dampfmaschine", count: 1 } }, { at: 900, command: { c: "order", building: BUILT, item: "Dampfmaschine", count: 1 } }],
    ticks: 5000,
    check: (s) => {
      const b = s.buildings.find((x) => x.kind === "Dampfmaschine")!;
      if ((b.energy ?? 0) < 2000) return `energy ${b.energy}`;
      if (s.items.filter((i) => i.kind === "Kohle").length !== 1) return "it took a third lump";
      if (!s.players[0].known.includes("Dampfmaschine")) return "not thought out";
      return s.items.some((i) => i.kind === "Kiste" && i.holds === "Dampfmaschine") ? null : "no steam engine's box";
    },
  },
  {
    id: "building:Dampfhammer",
    what: "The steam hammer is thought out at the smithy by a gnome who knows metals, its box made there from three stems, three stones and four bars of iron.",
    stage: (s) => {
      put(s, "Schmiede", 8);
      lay(s, "Pilzstamm", 3, 13);
      lay(s, "Stein", 3, 15);
      lay(s, "Eisen", 4, 17);
      for (const g of s.gnomes) g.xp.Metall = 0.2;
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Dampfhammer", count: 1 } }, { at: 900, command: { c: "order", building: BUILT, item: "Dampfhammer", count: 1 } }],
    ticks: 5000,
    check: (s) => (!s.players[0].known.includes("Dampfhammer") ? "not thought out" : s.items.some((i) => i.kind === "Kiste" && i.holds === "Dampfhammer") ? null : "no steam hammer's box"),
  },
  {
    id: "building:Hochofen",
    what: "At a steam hammer with a steam engine in reach the blast furnace is thought out and its box hammered from five bars of iron, four stones and two stems; the hammer takes the engine's energy for the job, and without an engine it stands still.",
    stage: (s) => {
      put(s, "Dampfhammer", 8);
      put(s, "Dampfmaschine", 22);
      lay(s, "Eisen", 5, 14);
      lay(s, "Stein", 4, 16);
      lay(s, "Pilzstamm", 2, 18);
      for (const g of s.gnomes) (g.xp.Metall = 0.35), (g.xp.Energie = 0.1);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Hochofen", count: 1 } }, { at: 1200, command: { c: "order", building: BUILT, item: "Hochofen", count: 1 } }],
    ticks: 7000,
    check: (s) => {
      if (!s.players[0].known.includes("Hochofen")) return "not thought out";
      if (!s.items.some((i) => i.kind === "Kiste" && i.holds === "Hochofen")) return "no blast furnace's box";
      const e = s.buildings.find((x) => x.kind === "Dampfmaschine")!;
      return (e.energy ?? 2000) > 1900 ? `the hammer took no energy (${e.energy})` : null;
    },
  },
  {
    id: "item:Gold",
    what: "At a blast furnace with a steam engine in reach a charge of two coal and three iron ore gives three bars of iron; gold is thought out there and smelted from two gold ore and a lump of coal.",
    stage: (s) => {
      know(s, "Eisen_");
      put(s, "Hochofen", 8);
      put(s, "Dampfmaschine", 22);
      lay(s, "Kohle", 3, 14);
      lay(s, "Eisenerz", 3, 16);
      lay(s, "Golderz", 2, 18);
      for (const g of s.gnomes) (g.xp.Metall = 0.35), (g.xp.Energie = 0.1);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Eisen_", count: 1 } }, { at: 2, command: { c: "order", building: BUILT, item: "Gold", count: 1 } }, { at: 2500, command: { c: "order", building: BUILT, item: "Gold", count: 1 } }],
    ticks: 7000,
    check: (s) => {
      const n = (k: string) => s.items.filter((i) => i.kind === k).length + s.gnomes.reduce((m, g) => m + g.inv.filter((i) => i.kind === k).length, 0);
      if (n("Eisen") !== 3) return `iron: ${n("Eisen")}`;
      if (!s.players[0].known.includes("Gold")) return "gold not thought out";
      return n("Gold") === 1 ? null : `gold: ${n("Gold")}`;
    },
  },
  {
    id: "building:Waffenschmiede",
    what: "The weapon smithy is thought out at the smithy by a gnome who knows metals and fighting, its box made from two stems, two stones and five bars of iron; the sword comes known with it.",
    stage: (s) => {
      put(s, "Schmiede", 8);
      lay(s, "Pilzstamm", 2, 13);
      lay(s, "Stein", 2, 15);
      lay(s, "Eisen", 5, 17);
      for (const g of s.gnomes) (g.xp.Metall = 0.1), (g.xp.Kampf = 0.15);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Waffenschmiede", count: 1 } }, { at: 900, command: { c: "order", building: BUILT, item: "Waffenschmiede", count: 1 } }],
    ticks: 5000,
    check: (s) => (!s.players[0].known.includes("Waffenschmiede") ? "not thought out" : !s.players[0].known.includes("Schwert") ? "the sword didn't come with it" : s.items.some((i) => i.kind === "Kiste" && i.holds === "Waffenschmiede") ? null : "no weapon smithy's box"),
  },
  {
    id: "building:Saegewerk",
    what: "At a sawmill with a treadmill in reach the big back-basket is thought out and made: its two stems ride through the saw one after the other.",
    stage: (s) => {
      put(s, "Saegewerk", 8);
      put(s, "Laufrad", 20);
      lay(s, "Pilzstamm", 2, 15);
      for (const g of s.gnomes) (g.xp.Holz = 0.3), (g.xp.Transport = 0.2);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Grosse_Holzkiepe", count: 1 } }, { at: 900, command: { c: "order", building: BUILT, item: "Grosse_Holzkiepe", count: 1 } }],
    ticks: 6000,
    check: (s) => (!s.players[0].known.includes("Grosse_Holzkiepe") ? "not thought out" : owned(s, "Grosse_Holzkiepe") === 1 ? null : `${owned(s, "Grosse_Holzkiepe")} big baskets`),
  },
  {
    id: "building:Dreherei",
    what: "At a lathe shop with a steam engine in reach a jackhammer is made: each bar of iron and the stone is laid on the lathe, the machine kicked on and the piece worked as it turns.",
    stage: (s) => {
      put(s, "Dreherei", 8);
      put(s, "Dampfmaschine", 20);
      lay(s, "Eisen", 2, 14);
      lay(s, "Stein", 1, 15);
      know(s, "Presslufthammer");
      for (const g of s.gnomes) g.xp.Metall = 0.3;
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Presslufthammer", count: 1 } }],
    ticks: 3000,
    check: (s) => (owned(s, "Presslufthammer") === 1 ? null : `${owned(s, "Presslufthammer")} jackhammers`),
  },
  {
    id: "building:Dojo",
    what: "At a dojo the sword training is switched on: a gnome runs onto its mat and does round after round of one move with the wooden sword, its sword skill growing a little each round, until the training is switched off.",
    stage: (s) => {
      put(s, "Dojo", 8);
      know(s, "_Schwertkampf");
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "_Schwertkampf", count: 1 } }],
    ticks: 900,
    check: (s) => {
      const best = Math.max(...s.gnomes.map((g) => (g.xp as unknown as Record<string, number>).F_Sword ?? 0));
      if (best < 0.0059) return `sword skill ${best.toFixed(4)}`;
      return s.buildings.find((b) => b.kind === "Dojo")!.order?.item === "_Schwertkampf" ? null : "the training went off by itself";
    },
  },
  {
    id: "building:Schule",
    what: "A school's lessons are switched on: a baby with nothing to do walks there and sits down on a seat, a gnome who knows wood gives the lesson, and at its end the baby knows a little of what the teacher knows.",
    stage: (s) => {
      put(s, "Schule", 8);
      know(s, "_Unterricht");
      const baby = s.gnomes[4];
      baby.baby = s.tick + 100000;
      baby.at = at(s, 16, FLOOR);
      for (const g of s.gnomes.slice(0, 4)) (g.xp.Holz = 0.5), (g.xp.Kampf = 0.2);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "_Unterricht", count: 1 } }],
    ticks: 2500,
    check: (s) => {
      const baby = s.gnomes.find((g) => g.baby);
      if (!baby) return "no baby";
      if (baby.job?.j !== "school" || !baby.job.t) return "the baby isn't on a seat";
      return baby.xp.Holz > 0.005 ? null : `the baby knows wood ${baby.xp.Holz.toFixed(4)}`;
    },
  },
  {
    id: "building:Theater",
    what: "A theatre's show is switched on: a working gnome draws the curtain open, coughs and plays; a gnome at leisure comes, sits down on a seat while the play runs, stands up at its end and claps or cheers (boos a bad actor), and is in a better mood after; the actor learns the more the fuller the seats.",
    stage: (s) => {
      put(s, "Theater", 13);
      know(s, "_Theatervorstellung");
      s.gnomes.forEach((g) => ((g.nutrition = 1), (g.alertness = 1)));
      s.gnomes[0].shift = { start: 6, len: 6 };
      s.gnomes[0].mood = 0.4;
      for (const g of s.gnomes.slice(1)) (g.shift = { start: 0, len: 12 }), (g.xp.Service = 0.9);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "_Theatervorstellung", count: 1 } }],
    ticks: 2400,
    check: (s) => {
      const g = s.gnomes[0];
      const b = s.buildings.find((x) => x.kind === "Theater")!;
      if (!b.performed) return "no show was played to its end";
      const cheers = g.job?.j === "show" ? g.job.cheers : 0;
      if (!cheers && !((g.spare?.st ?? 0) & 4)) return `the guest cheered no show: ${g.job?.j ?? "idle"}`;
      if (g.mood <= 0.5) return `the guest's mood ${g.mood.toFixed(2)}`;
      return b.order?.item === "_Theatervorstellung" ? null : "the show went off by itself";
    },
  },
  {
    id: "building:Fitnessstudio",
    what: "A gym stands in the colony, nobody works there: a gnome at leisure comes to a place by it, warms up, kicks and punches the air at one station, then works the dumbbell or the punchball, each round a lift of its mood, and goes.",
    stage: (s) => {
      put(s, "Fitnessstudio", 13);
      s.gnomes.forEach((g) => ((g.nutrition = 1), (g.alertness = 1)));
      s.gnomes[0].shift = { start: 6, len: 6 };
      s.gnomes[0].mood = 0.3;
      for (const g of s.gnomes.slice(1)) g.shift = { start: 0, len: 12 };
    },
    steps: [],
    ticks: 1500,
    check: (s) => {
      const g = s.gnomes[0];
      if (!((g.spare?.st ?? 0) & 4)) return `no round at the stations: ${g.job?.j ?? "idle"} ${g.job?.j === "visit" ? `${g.job.st} ${g.job.clip}` : ""}`;
      return g.mood > 0.5 ? null : `its mood ${g.mood.toFixed(2)}`;
    },
  },
  {
    id: "building:Bowlingbahn",
    what: "A bowling alley stands in the colony, nobody works there: two gnomes at leisure take seats and throw by turns, the one who waited longer first; the pins fall or stand by the thrower's fighting and shooting, the other boos or claps, and after three hits a gnome has had its fun.",
    stage: (s) => {
      put(s, "Bowlingbahn", 13);
      s.gnomes.forEach((g) => ((g.nutrition = 1), (g.alertness = 1)));
      for (const g of s.gnomes.slice(0, 2)) (g.shift = { start: 6, len: 6 }), (g.mood = 0.3), (g.xp.Kampf = 0.3);
      for (const g of s.gnomes.slice(2)) g.shift = { start: 0, len: 12 };
    },
    steps: [],
    ticks: 1800,
    check: (s) => {
      const [a, b] = s.gnomes;
      const had = (g: typeof a) => !!((g.spare?.st ?? 0) & 4) || (g.job?.j === "visit" && g.job.done > 0);
      if (!had(a) || !had(b)) return `not both hit: ${[a, b].map((g) => (g.job?.j === "visit" ? `${g.job.st}/${g.job.n}/${g.job.done} ${g.job.clip}` : (g.job?.j ?? "idle"))).join(", ")}`;
      return a.mood > 0.5 && b.mood > 0.5 ? null : `moods ${a.mood.toFixed(2)} ${b.mood.toFixed(2)}`;
    },
  },
  {
    id: "building:Bordell",
    what: "A brothel's service is switched on in a colony far along: a working gnome waits by the bed; a gnome of the other sex at leisure whose desire has grown comes to the door, the two go to the bed, it opens, shuts over them and shakes, and opens again; the guest is in a better mood and the worker has learned service.",
    stage: (s) => {
      put(s, "Bordell", 13);
      know(s, "_Liebesdienst");
      s.gnomes.forEach((g) => ((g.nutrition = 1), (g.alertness = 1)));
      const guest = s.gnomes[0];
      guest.shift = { start: 6, len: 6 };
      guest.mood = 0.4;
      guest.lastSex = -30000;
      // (Desire passes 80 only where the colony's experience and kinds of building sum past 60: civ_state 0.6.)
      guest.xp.Stein = 70;
      for (const g of s.gnomes.slice(1)) (g.shift = { start: 0, len: 12 }), (g.female = !guest.female);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "_Liebesdienst", count: 1 } }],
    ticks: 2400,
    check: (s) => {
      const g = s.gnomes[0];
      if ((g.lastSex ?? -1) < 0) return `the guest never got to the bed: ${g.job?.j ?? "idle"} ${g.job?.j === "tryst" ? g.job.st : ""}`;
      if (g.mood <= 0.4) return `the guest's mood ${g.mood.toFixed(2)}`;
      if (s.gnomes.some((k) => k.job?.j === "tryst" && k.job.st === "in" && k.job.t > 200)) return "the bed never opened again";
      return s.gnomes.some((k) => k !== g && (k.xp.Service ?? 0) > 0) ? null : "the worker learned nothing";
    },
  },
  {
    id: "building:Wasserrad",
    what: "A water wheel with an empty store stands where a spring pours over the floor: with the water at it, it fills its store by itself.",
    stage: (s) => {
      put(s, "Wasserrad", 33);
      s.buildings[s.buildings.length - 1].energy = 0;
      for (let y = FLOOR - 4; y <= FLOOR; y++) s.tiles[at(s, 34, y)] = TILE.OPEN;
      addSource(s, "Wasser", 34.5, FLOOR - 2, { vpf: 1, volume: 40 });
    },
    steps: [],
    ticks: 1200,
    check: (s) => {
      const b = s.buildings.find((x) => x.kind === "Wasserrad")!;
      return (b.energy ?? 0) >= 5 ? null : `energy ${b.energy}`;
    },
  },
  {
    id: "item:Schwert",
    what: "At a weapon smithy with a treadmill in reach a sword is forged from two lumps of coal and three bars of iron, and the metal shield is thought out and made from a lump of coal and three bars.",
    stage: (s) => {
      know(s, "Schwert");
      put(s, "Waffenschmiede", 8);
      put(s, "Laufrad", 20);
      lay(s, "Kohle", 3, 14);
      lay(s, "Eisen", 6, 16);
      for (const g of s.gnomes) (g.xp.Metall = 0.2), (g.xp.Kampf = 0.2);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Schwert", count: 1 } }, { at: 2, command: { c: "order", building: BUILT, item: "Metallschild", count: 1 } }, { at: 2500, command: { c: "order", building: BUILT, item: "Metallschild", count: 1 } }],
    ticks: 7000,
    check: (s) => {
      const n = (k: string) => s.items.filter((i) => i.kind === k).length + s.gnomes.reduce((m, g) => m + g.inv.filter((i) => i.kind === k).length, 0);
      if (n("Schwert") !== 1) return `swords: ${n("Schwert")}`;
      if (!s.players[0].known.includes("Metallschild")) return "the metal shield not thought out";
      return n("Metallschild") === 1 ? null : `metal shields: ${n("Metallschild")}`;
    },
  },
  {
    id: "item:PfeilUndBogen",
    what: "The bow is thought out at the weapon smithy by a gnome who knows wood, metals and fighting, and made from two stems and a bar of iron; a gnome who has shot before takes it up.",
    stage: (s) => {
      put(s, "Waffenschmiede", 8);
      put(s, "Laufrad", 20);
      lay(s, "Pilzstamm", 2, 14);
      lay(s, "Eisen", 1, 16);
      for (const g of s.gnomes) (g.xp.Holz = 0.1), (g.xp.Metall = 0.1), (g.xp.Kampf = 0.2), ((g.xp as unknown as Record<string, number>).F_Ballistic = 0.2);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "PfeilUndBogen", count: 1 } }, { at: 900, command: { c: "order", building: BUILT, item: "PfeilUndBogen", count: 1 } }],
    ticks: 5000,
    check: (s) => (!s.players[0].known.includes("PfeilUndBogen") ? "not thought out" : s.gnomes.some((g) => g.weapon === "PfeilUndBogen" || g.inv.some((h) => h.kind === "PfeilUndBogen")) ? null : owned(s, "PfeilUndBogen") ? "made, nobody took it" : "no bow"),
  },
  {
    id: "building:Leiter_Metall",
    what: "At the smithy a bar of iron is heated, hammered on the anvil and cooled into a metal ladder's box.",
    stage: (s) => {
      know(s, "Leiter_Metall");
      put(s, "Schmiede", 12);
      lay(s, "Eisen", 1, 18);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Leiter_Metall", count: 1 } }],
    ticks: 3000,
    check: (s) => {
      return s.items.some((i) => i.kind === "Kiste" && i.holds === "Leiter_Metall") ? null : "no metal ladder's box";
    },
  },
  {
    id: "item:Schild",
    what: "The shield is known with the smithy: a gnome makes one there from a stone and a bar of iron.",
    stage: (s) => {
      know(s, "Schild");
      put(s, "Schmiede", 12);
      lay(s, "Stein", 1, 18);
      lay(s, "Eisen", 1, 19);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Schild", count: 1 } }],
    ticks: 3000,
    check: (s) => (owned(s, "Schild") ? null : "no shield"),
  },
  {
    id: "item:Streitaxt",
    what: "With a gnome who knows metals and fighting the two-handed axe is thought out at the smithy, then made from a stem and two bars of iron.",
    stage: (s) => {
      put(s, "Schmiede", 12);
      lay(s, "Pilzstamm", 1, 18);
      lay(s, "Eisen", 2, 19);
      for (const g of s.gnomes) (g.xp.Metall = 0.05), (g.xp.Kampf = 0.13);
    },
    // (The first order is the invention's; the second the axe's.)
    steps: [
      { at: 1, command: { c: "order", building: BUILT, item: "Streitaxt", count: 1 } },
      { at: 600, command: { c: "order", building: BUILT, item: "Streitaxt", count: 1 } },
    ],
    ticks: 4000,
    check: (s) => (!s.players[0].known.includes("Streitaxt") ? "not thought out" : owned(s, "Streitaxt") ? null : "no axe"),
  },
  {
    id: "building:Schmelze",
    what: "The smelter is a stonemason's thing: with a gnome who knows stone and a little of metals it is thought out there, and its box made from two stems and five stones.",
    stage: (s) => {
      put(s, "Steinmetz", 12);
      lay(s, "Pilzstamm", 2, 17);
      lay(s, "Stein", 5, 19);
      for (const g of s.gnomes) (g.xp.Stein = 0.2), (g.xp.Metall = 0.02);
    },
    // (The first order is the invention's; the second the box's.)
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Schmelze", count: 1 } }, { at: 600, command: { c: "order", building: BUILT, item: "Schmelze", count: 1 } }],
    ticks: 4000,
    check: (s) => (!s.players[0].known.includes("Schmelze") ? "not thought out" : !s.players[0].known.includes("Eisen") ? "iron not known with it" : s.items.some((i) => i.kind === "Kiste" && i.holds === "Schmelze") ? null : "no smelter's box"),
  },
  {
    id: "item:Eisen",
    what: "A smelter with a full treadmill in range: a gnome feeds its fire three stems, kicks the machine on and works two lumps of iron ore into a bar of iron, learning about metals; the job's ten is gone from the wheel.",
    stage: (s) => {
      know(s, "Energie", "Eisen");
      put(s, "Schmelze", 12);
      put(s, "Laufrad", 18);
      lay(s, "Pilzstamm", 3, 21);
      lay(s, "Eisenerz", 2, 23);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Eisen", count: 1 } }],
    ticks: 2500,
    check: (s) => {
      const wheel = s.buildings.find((b) => b.kind === "Laufrad")!;
      if (!s.items.some((i) => i.kind === "Eisen")) return "no iron";
      if (!s.gnomes.some((g) => g.xp.Metall >= 0.016 - 1e-9)) return "nobody learnt of metals";
      return wheel.energy === 390 ? null : `the wheel holds ${wheel.energy}`;
    },
  },
  {
    id: "building:Tischlerei",
    what: "The furniture workshop runs on energy: with a full treadmill in range a gnome makes the medieval bedroom's box there, and the job's hundred is gone from the wheel's store.",
    stage: (s) => {
      know(s, "Energie", "Mittelalterschlafzimmer");
      put(s, "Tischlerei", 12);
      put(s, "Laufrad", 18);
      lay(s, "Pilzstamm", 4, 21);
      lay(s, "Hamster", 2, 23);
      lay(s, "Pilzhut", 1, 25);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Mittelalterschlafzimmer", count: 1 } }],
    ticks: 2500,
    check: (s) => {
      const wheel = s.buildings.find((b) => b.kind === "Laufrad")!;
      if (!s.items.some((i) => i.kind === "Kiste" && i.holds === "Mittelalterschlafzimmer")) return "no bedroom box";
      return wheel.energy === 300 ? null : `the wheel holds ${wheel.energy}`;
    },
  },
  {
    id: "building:Energie",
    what: "Without a treadmill in range the furniture workshop gets no work: the bedroom ordered there is never begun.",
    stage: (s) => {
      know(s, "Mittelalterschlafzimmer");
      put(s, "Tischlerei", 12);
      lay(s, "Pilzstamm", 4, 21);
      lay(s, "Hamster", 2, 23);
      lay(s, "Pilzhut", 1, 25);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Mittelalterschlafzimmer", count: 1 } }],
    ticks: 1200,
    check: (s) => (s.items.some((i) => i.kind === "Kiste") ? "a box was made without energy" : s.buildings[0].work > 0 ? "work begun without energy" : null),
  },
  {
    id: "building:Mittelalterschlafzimmer",
    what: "Two tired gnomes at leisure take the medieval bedroom's two beds, one each, and sleep there; a third sleeps elsewhere.",
    stage: (s) => {
      put(s, "Mittelalterschlafzimmer", 14);
      s.gnomes.slice(0, 3).forEach((g) => ((g.alertness = 0.2), (g.shift = { start: 6, len: 6 })));
    },
    steps: [],
    ticks: 400,
    check: (s) => {
      const b = s.buildings.find((x) => x.kind === "Mittelalterschlafzimmer")!;
      const in2 = (b.guests ?? []).filter((id) => s.gnomes.find((g) => g.id === id)?.sleeping).length;
      const asleep = s.gnomes.filter((g) => g.sleeping).length;
      return in2 !== 2 ? `${in2} asleep in its beds` : asleep < 3 ? `${asleep} asleep` : null;
    },
  },
  {
    id: "building:Mittelalterkueche",
    what: "The medieval kitchen's stove makes three grilled mushrooms from a cap, on ten of the treadmill's energy; a hungry gnome at leisure takes one to the kitchen's table and eats it there on a chair, a better meal than on the ground.",
    stage: (s) => {
      know(s, "Energie", "Grillpilz_");
      s.items = s.items.filter((i) => i.kind !== "Grillpilz" && i.kind !== "Pilzhut");
      put(s, "Mittelalterkueche", 12);
      put(s, "Laufrad", 18);
      lay(s, "Pilzhut", 1, 21);
      s.gnomes.slice(0, 2).forEach((g) => ((g.nutrition = 0.3), (g.shift = { start: 6, len: 6 })));
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Grillpilz_", count: 1 } }],
    ticks: 1500,
    check: (s) => {
      const wheel = s.buildings.find((b) => b.kind === "Laufrad")!;
      if (wheel.energy !== 390) return `the wheel holds ${wheel.energy}`;
      const ate = s.gnomes.filter((g) => (g.spare?.eatQ ?? 0) > 0.4).length;
      return ate < 2 ? `${ate} ate at the table, ${count(s, "Grillpilz")} left` : null;
    },
  },
  {
    id: "action:eatPlace",
    what: "With a fireplace near by a hungry gnome takes its food to a seat at the fire and eats it there, not where the food lay.",
    stage: (s) => {
      put(s, "Feuerstelle", 12);
      s.gnomes[0].nutrition = 0.3;
      s.gnomes[0].shift = { start: 6, len: 6 };
    },
    steps: [],
    ticks: 500,
    check: (s) => ((s.gnomes[0].spare?.eatQ ?? 0) > 0.25 && s.gnomes[0].nutrition > 0.35 ? null : `nutrition ${s.gnomes[0].nutrition.toFixed(2)}, meal quality ${s.gnomes[0].spare?.eatQ}`),
  },
  {
    id: "item:Raupensuppe",
    what: "The medieval kitchen cooks caterpillar soup once a gnome that knows food has thought it out: two plates from one caterpillar.",
    stage: (s) => {
      know(s, "Energie", "Raupensuppe_");
      put(s, "Mittelalterkueche", 12);
      put(s, "Laufrad", 18);
      lay(s, "Raupe", 1, 21);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Raupensuppe_", count: 1 } }],
    ticks: 1500,
    check: (s) => (owned(s, "Raupensuppe") >= 2 ? null : `${owned(s, "Raupensuppe")} plates`),
  },
  {
    id: "building:Mittelalterwohnzimmer",
    what: "A gnome at leisure with a living room near by has its fun at home: it takes a seat there (the rocking chair, the spinning wheel, the bow, the couch), then another, and counts its home as a good one.",
    stage: (s) => {
      put(s, "Mittelalterwohnzimmer", 13);
      s.gnomes.forEach((g) => ((g.nutrition = 1), (g.alertness = 1)));
      s.gnomes[0].shift = { start: 6, len: 6 };
    },
    steps: [],
    ticks: 1500,
    check: (s) => {
      const sp = s.gnomes[0].spare;
      return (sp?.homeQ ?? 0) < 0.3 ? `home quality ${sp?.homeQ}` : !((sp?.st ?? 0) & 4) && !(s.gnomes[0].job?.j === "fun" && (s.gnomes[0].job.n ?? 0) >= 1) ? "it had one seat only" : null;
    },
  },
  {
    id: "building:Aufzug",
    what: "An elevator's box set up at the head of a shaft under a tunnel's ceiling: a gnome hammers the drive together over the shaft, its cabin hangs in the shaft from then on, and a gnome sent below rides it down.",
    stage: (s) => {
      // A roof over the shaft's head (a tunnel's ceiling), the shaft, and a passage at its foot.
      for (let x = 34; x <= 38; x++) s.tiles[at(s, x, FLOOR - 2)] = TILE.EARTH;
      for (let y = FLOOR + 1; y <= FLOOR + 10; y++) s.tiles[at(s, 36, y)] = TILE.OPEN;
      for (let x = 37; x <= 40; x++) s.tiles[at(s, x, FLOOR + 10)] = TILE.OPEN;
      box(s, "Aufzug", 14, 9210);
    },
    steps: [
      { at: 1, command: { c: "tell", gnomes: [1], act: "pickup", x: 14, y: FLOOR, target: 9210 } },
      { at: 150, command: { c: "tell", gnomes: [1], act: "walk", x: 34, y: FLOOR } },
      { at: 450, command: { c: "unpack", item: 9210, x: 36, y: FLOOR } },
      { at: 1200, command: { c: "tell", gnomes: [2], act: "walk", x: 39, y: FLOOR + 10 } },
    ],
    ticks: 2100,
    check: (s) => {
      const b = s.buildings.find((x) => x.kind === "Aufzug");
      if (!b?.built) return `the drive is ${b ? "not set up" : "not placed"}`;
      const lift = s.elevators?.find((e) => e.building === b.id);
      if (!lift) return "no cabin";
      if (lift.bottom !== FLOOR + 10) return `its track ends at ${lift.bottom}`;
      const g = s.gnomes.find((x) => x.id === 2)!;
      if (Math.floor(g.at / s.w) !== FLOOR + 10) return `the gnome is at ${g.at % s.w},${Math.floor(g.at / s.w)}`;
      return lift.cab === FLOOR + 10 ? null : `the cabin is at ${lift.cab}`;
    },
  },
  {
    id: "building:Dampfaufzug",
    what: "A steam elevator's box set up at the head of a shaft: its drive hangs over the shaft, its cabin rides it faster than the wooden one's, and a gnome sent below rides it down.",
    stage: (s) => {
      for (let x = 34; x <= 38; x++) s.tiles[at(s, x, FLOOR - 2)] = TILE.EARTH;
      for (let y = FLOOR + 1; y <= FLOOR + 10; y++) s.tiles[at(s, 36, y)] = TILE.OPEN;
      for (let x = 37; x <= 40; x++) s.tiles[at(s, x, FLOOR + 10)] = TILE.OPEN;
      box(s, "Dampfaufzug", 14, 9210);
    },
    steps: [
      { at: 1, command: { c: "tell", gnomes: [1], act: "pickup", x: 14, y: FLOOR, target: 9210 } },
      { at: 150, command: { c: "tell", gnomes: [1], act: "walk", x: 34, y: FLOOR } },
      { at: 450, command: { c: "unpack", item: 9210, x: 36, y: FLOOR } },
      { at: 1200, command: { c: "tell", gnomes: [2], act: "walk", x: 39, y: FLOOR + 10 } },
    ],
    ticks: 2100,
    check: (s) => {
      const b = s.buildings.find((x) => x.kind === "Dampfaufzug");
      if (!b?.built) return `the drive is ${b ? "not set up" : "not placed"}`;
      const lift = s.elevators?.find((e) => e.building === b.id);
      if (!lift?.fast) return lift ? "its cabin is the slow one" : "no cabin";
      const g = s.gnomes.find((x) => x.id === 2)!;
      if (Math.floor(g.at / s.w) !== FLOOR + 10) return `the gnome is at ${g.at % s.w},${Math.floor(g.at / s.w)}`;
      return lift.cab === FLOOR + 10 ? null : `the cabin is at ${lift.cab}`;
    },
  },
  {
    id: "building:Abfluss",
    what: "A spring fills a pit; a gnome sets a drain into the pit's floor (at once, no hammering) and the water runs off through it until the pit is dry.",
    stage: (s) => {
      for (let y = FLOOR + 1; y <= FLOOR + 2; y++) for (let x = 30; x <= 32; x++) s.tiles[at(s, x, y)] = TILE.OPEN;
      addSource(s, "Wasser", 31.5, FLOOR + 1, { vpf: 1, volume: 150 });
      box(s, "Abfluss", 14, 9211);
    },
    steps: [
      { at: 1, command: { c: "tell", gnomes: [1], act: "pickup", x: 14, y: FLOOR, target: 9211 } },
      { at: 150, command: { c: "tell", gnomes: [1], act: "walk", x: 28, y: FLOOR } },
      { at: 700, command: { c: "unpack", item: 9211, x: 31, y: FLOOR + 2 } },
    ],
    ticks: 2600,
    check: (s) => {
      const b = s.buildings.find((x) => x.kind === "Abfluss");
      if (!b?.built) return `the drain is ${b ? "not set" : "not placed"}`;
      if (!s.water?.sources.some((f) => f.building === b.id)) return "it drains nothing";
      const wet = [30, 31, 32].reduce((n, x) => n + (s.water?.cells[at(s, x, FLOOR + 2)] ?? 0) + (s.water?.cells[at(s, x, FLOOR + 1)] ?? 0), 0);
      return wet > 0.3 ? `the pit still holds ${wet.toFixed(2)}` : null;
    },
  },
  {
    id: "building:Bar",
    what: "A bar with beer behind its counter and its service on: a working gnome keeps it, a gnome at leisure comes to wait, is shown a seat, orders, gets its beer brought and drinks it, and is in a better mood after.",
    stage: (s) => {
      put(s, "Bar", 13);
      s.buildings[s.buildings.length - 1].have = { Bier: 8 };
      know(s, "Barbetrieb");
      s.gnomes.forEach((g) => ((g.nutrition = 1), (g.alertness = 1)));
      s.gnomes[0].shift = { start: 6, len: 6 };
      s.gnomes[0].mood = 0.4;
      for (const g of s.gnomes.slice(1)) g.shift = { start: 0, len: 12 };
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Barbetrieb", count: 1 } }],
    ticks: 2400,
    check: (s) => {
      const g = s.gnomes[0];
      const bar = s.buildings.find((b) => b.kind === "Bar")!;
      const sips = g.job?.j === "bar" ? g.job.beers : 0;
      if ((bar.have.Bier ?? 0) >= 8) return "no beer was served";
      if (!sips && !((g.spare?.st ?? 0) & 4)) return `the guest had no beer: ${g.job?.j ?? "idle"}`;
      if (g.mood <= 0.5) return `the guest's mood ${g.mood.toFixed(2)}`;
      return s.gnomes.some((k) => (k.xp.Service ?? 0) > 0) ? null : "the keeper learned nothing";
    },
  },
  {
    id: "building:Mittelalterbad",
    what: "A dirty gnome with a long leisure plans a bath: at the bath house it uses the privy and washes its hands, then showers, and is clean after.",
    stage: (s) => {
      put(s, "Mittelalterbad", 14);
      const g = s.gnomes[0];
      g.nutrition = 1;
      g.alertness = 1;
      g.shift = { start: 6, len: 6 };
      g.spare = { st: 0, acts: 0, food: [], eatQ: 0.2, slpQ: 0.1, disapp: 0, disturbed: -1e9, strike: false, portion: -1, dirt: 8 };
    },
    steps: [],
    ticks: 2500,
    check: (s) => {
      const sp = s.gnomes[0].spare;
      return (sp?.dirt ?? 9) > 1 ? `dirt ${sp?.dirt}, ${s.gnomes[0].job?.j ?? "idle"}` : (sp?.bthQ ?? 0) < 0.3 ? `bath quality ${sp?.bthQ}` : null;
    },
  },
  {
    id: "building:Industriekueche",
    what: "The industrial kitchen bakes four mushroom breads from a cap on a steam engine's energy (the treadmill's is not enough for it); two hungry gnomes at leisure eat at its table, a better meal than at the medieval one.",
    stage: (s) => {
      know(s, "Energie", "Pilzbrot__");
      s.items = s.items.filter((i) => !["Grillpilz", "Pilzhut", "Pilzbrot"].includes(i.kind));
      put(s, "Industriekueche", 13);
      put(s, "Dampfmaschine", 26);
      lay(s, "Pilzhut", 1, 21);
      s.gnomes.slice(0, 2).forEach((g) => ((g.nutrition = 0.3), (g.shift = { start: 6, len: 6 })));
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Pilzbrot__", count: 1 } }],
    ticks: 1800,
    check: (s) => {
      const e = s.buildings.find((b) => b.kind === "Dampfmaschine")!;
      if ((e.energy ?? 2000) >= 2000) return `the engine holds ${e.energy}`;
      const ate = s.gnomes.filter((g) => (g.spare?.eatQ ?? 0) > 0.5).length;
      return ate < 2 ? `${ate} ate at the table, ${count(s, "Pilzbrot")} breads left` : null;
    },
  },
  {
    id: "item:Raupenschleimkuchen",
    what: "The industrial kitchen bakes caterpillar slime cake once it is thought out: two cakes from a caterpillar and a cap, the most filling meal of the metal world.",
    stage: (s) => {
      know(s, "Energie", "Raupenschleimkuchen__");
      s.items = s.items.filter((i) => i.kind !== "Pilzhut" && i.kind !== "Raupe");
      put(s, "Industriekueche", 13);
      put(s, "Dampfmaschine", 26);
      lay(s, "Raupe", 1, 21);
      lay(s, "Pilzhut", 1, 22);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Raupenschleimkuchen__", count: 1 } }],
    ticks: 1800,
    check: (s) => (owned(s, "Raupenschleimkuchen") >= 2 ? null : `${owned(s, "Raupenschleimkuchen")} cakes`),
  },
  {
    id: "building:Industriebad",
    what: "A dirty gnome with a long leisure uses the industrial bath: its privy, the hands washed, then the tub, and is clean after, a better bath than the medieval one.",
    stage: (s) => {
      put(s, "Industriebad", 14);
      const g = s.gnomes[0];
      g.nutrition = 1;
      g.alertness = 1;
      g.shift = { start: 6, len: 6 };
      g.spare = { st: 0, acts: 0, food: [], eatQ: 0.2, slpQ: 0.1, disapp: 0, disturbed: -1e9, strike: false, portion: -1, dirt: 8 };
    },
    steps: [],
    ticks: 2500,
    check: (s) => {
      const sp = s.gnomes[0].spare;
      return (sp?.dirt ?? 9) > 1 ? `dirt ${sp?.dirt}, ${s.gnomes[0].job?.j ?? "idle"}` : (sp?.bthQ ?? 0) < 0.4 ? `bath quality ${sp?.bthQ}` : null;
    },
  },
  {
    id: "building:Industriewohnzimmer",
    what: "A gnome at leisure with an industrial living room near by has its fun there: the plane, the sofa, the tinkering, the gramophone, the deck chair, one after another, and counts its home as better than a medieval one.",
    stage: (s) => {
      put(s, "Industriewohnzimmer", 13);
      s.gnomes.forEach((g) => ((g.nutrition = 1), (g.alertness = 1)));
      s.gnomes[0].shift = { start: 6, len: 6 };
    },
    steps: [],
    ticks: 1500,
    check: (s) => {
      const sp = s.gnomes[0].spare;
      return (sp?.homeQ ?? 0) < 0.4 ? `home quality ${sp?.homeQ}` : !((sp?.st ?? 0) & 4) && !(s.gnomes[0].job?.j === "fun" && (s.gnomes[0].job.n ?? 0) >= 1) ? "it had one seat only" : null;
    },
  },
  {
    id: "building:Industrieschlafzimmer",
    what: "Five tired gnomes at leisure all find a bed in the industrial bedroom (six beds, faster sleep than the medieval ones).",
    stage: (s) => {
      put(s, "Industrieschlafzimmer", 14);
      s.gnomes.forEach((g) => ((g.alertness = 0.2), (g.shift = { start: 6, len: 6 })));
    },
    steps: [],
    ticks: 400,
    check: (s) => {
      const b = s.buildings.find((x) => x.kind === "Industrieschlafzimmer")!;
      const in5 = (b.guests ?? []).filter((id) => s.gnomes.find((g) => g.id === id)?.sleeping).length;
      return in5 !== s.gnomes.length ? `${in5} of ${s.gnomes.length} asleep in its beds` : null;
    },
  },
  {
    id: "action:aggressivity",
    what: "The camp as a piece of the campaign (where the story manager keeps the player's aggressivity) and a wuker at its far end; three gnomes sent at it kill it soon after meeting it: the aggressivity, 0.5 at the start, goes up (aggr_events.tcl adjust_player_aggr), so the caves opened next bring more monsters.",
    stage: (s) => {
      s.growth = newGrowth();
      addCreature(s, "Wuker", at(s, 32, FLOOR));
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1, 2, 3], act: "attack", x: 0, y: 0, target: 22 } as Command }],
    ticks: 1200,
    check: (s) => (alive(s, "Wuker") ? "the wuker lives" : aggrOf(s) > START_AGGRESSIVITY ? null : `the aggressivity is ${aggrOf(s)}`),
  },
  {
    id: "action:bathe",
    what: "With no bath house a dirty gnome at leisure rubs its face clean as well as it can: it stays dirty, and its baths count as poor.",
    stage: (s) => {
      const g = s.gnomes[0];
      g.nutrition = 1;
      g.alertness = 1;
      g.shift = { start: 6, len: 6 };
      g.spare = { st: 0, acts: 0, food: [], eatQ: 0.2, slpQ: 0.1, disapp: 0, disturbed: -1e9, strike: false, portion: -1, dirt: 8 };
    },
    steps: [],
    ticks: 2500,
    check: (s) => {
      const sp = s.gnomes[0].spare;
      return !sp?.bathed ? `no wash: ${s.gnomes[0].job?.j ?? "idle"}` : (sp.dirt ?? 0) < 7 ? `dirt ${sp.dirt}` : null;
    },
  },
  {
    id: "building:Lager",
    what: "A store with its mushroom switch on: at its next look about the gnomes carry the stems lying there onto its shelves, three to a place; the stones stay where they are.",
    stage: (s) => {
      put(s, "Lager", 12);
      lay(s, "Pilzstamm", 4, 20);
      lay(s, "Stein", 2, 23);
    },
    steps: [{ at: 1, command: { c: "store", building: BUILT, kind: "mushrooms", on: true } }],
    ticks: 2600,
    check: (s) => {
      const on = s.items.filter((i) => i.store === BUILT);
      const places = new Set(on.map((i) => i.slot));
      if (on.some((i) => i.kind !== "Pilzstamm" && i.kind !== "Pilzhut")) return "something else was stored";
      return on.filter((i) => i.kind === "Pilzstamm").length < 4 ? `${on.length} stored` : places.size < 2 ? "four stems in one place" : null;
    },
  },
  {
    id: "building:Grenzstein",
    what: "A border stone made at the stonemason's from a stone is put up and lights the fog round it.",
    stage: (s) => {
      know(s, "Steinmetz", "Grenzstein");
      put(s, "Steinmetz", 11);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Grenzstein", count: 1 } }],
    ticks: 1500,
    check: (s) => (s.items.some((i) => i.kind === "Kiste" && i.holds === "Grenzstein") || standing(s, "Grenzstein") ? null : "no border stone"),
  },
  {
    id: "building:Grabstein",
    what: "A tombstone ordered at the stonemason's: thought out first (anyone can), then made from three stones and a dead gnome's cap.",
    stage: (s) => {
      know(s, "Steinmetz");
      put(s, "Steinmetz", 11);
      lay(s, "Stein", 3, 15);
      s.items.push({ id: s.nextId++, kind: "Zipfelmuetze", at: at(s, 16, FLOOR), dx: 0.5, claim: 0, cap: { name: "Odo", female: false, xp: {} } });
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Grabstein", count: 2 } }],
    ticks: 1500,
    check: (s) => (s.items.some((i) => i.kind === "Kiste" && i.holds === "Grabstein") || standing(s, "Grabstein") ? null : `no tombstone; caps ${count(s, "Zipfelmuetze")}`),
  },
  {
    id: "item:Zipfelmuetze",
    what: "A gnome that dies leaves its pointed cap behind, with its name (z_events.tcl: new Zipfelmuetze).",
    stage: (s) => {
      const g = s.gnomes.find((x) => x.id === 5)!;
      g.hp = 0.001;
      g.nutrition = 0;
    },
    steps: [],
    ticks: 60,
    check: (s) => (s.items.some((i) => i.kind === "Zipfelmuetze" && i.cap?.name) ? null : "no cap left"),
  },
  {
    id: "action:slots",
    what: "Two icons counted up at the fireplace (a tent once, grilled mushrooms twice): both are made, one after the other.",
    stage: (s) => put(s, "Feuerstelle", 12),
    steps: [
      { at: 1, command: { c: "order", building: BUILT, item: "Zelt", count: 1 } },
      { at: 1, command: { c: "order", building: BUILT, item: "Grillpilz", count: 2 } },
    ],
    ticks: 3000,
    check: (s) => {
      const b = s.buildings.find((x) => x.id === BUILT)!;
      const tent = s.items.some((i) => i.kind === "Kiste" && i.holds === "Zelt");
      return tent && !Object.keys(b.slots).length ? null : `tent box ${tent}, slots left ${JSON.stringify(b.slots)}`;
    },
  },
  {
    id: "action:pack",
    what: "A tent is packed into its box again (the pack icon): a gnome takes it down and the box lies where it stood.",
    stage: (s) => put(s, "Zelt", 12),
    steps: [{ at: 1, command: { c: "pack", building: BUILT } }],
    ticks: 900,
    check: (s) => (!s.buildings.some((b) => b.kind === "Zelt") && s.items.some((i) => i.kind === "Kiste" && i.holds === "Zelt") ? null : "not packed"),
  },
  {
    id: "item:Pilzhut",
    what: "Felling a grown mushroom drops mushroom caps.",
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "fell", x: 0, y: 0, target: 6 } }],
    ticks: 1200,
    check: (s) => (count(s, "Pilzhut") + s.gnomes.filter((g) => g.carry === "Pilzhut").length >= 1 ? null : "no caps"),
  },
  {
    id: "item:Pilzstamm",
    what: "Felling a grown mushroom drops a stem.",
    stage: (s) => (s.items = s.items.filter((i) => i.kind !== "Pilzstamm")),
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "fell", x: 0, y: 0, target: 6 } }],
    ticks: 1200,
    check: (s) => (count(s, "Pilzstamm") >= 1 ? null : "no stem"),
  },
  {
    id: "item:Stein",
    what: "Digging turns up a stone now and then.",
    stage: (s) => ((s.rng = 11), void (s.items = s.items.filter((i) => i.kind !== "Stein"))),
    steps: [
      { at: 1, command: { c: "dig", x: 29, y: FLOOR + 1, w: 2, h: 12 } },
      { at: 1, command: { c: "dig", x: 20, y: FLOOR + 3, w: 20, h: 2 } },
      { at: 1, command: { c: "dig", x: 20, y: FLOOR + 7, w: 20, h: 2 } },
      // (A stone in a hundred tiles, DIG_STONE: a third level, so the scene doesn't hang on one roll.)
      { at: 1, command: { c: "dig", x: 20, y: FLOOR + 11, w: 20, h: 2 } },
      { at: 1, command: { c: "dig", x: 20, y: FLOOR + 5, w: 20, h: 2 } },
      { at: 1, command: { c: "dig", x: 20, y: FLOOR + 9, w: 20, h: 2 } },
    ],
    ticks: 24000,
    check: (s) => (count(s, "Stein") + s.gnomes.filter((g) => g.carry === "Stein").length >= 1 ? null : "no stone found"),
  },
  {
    id: "item:Grillpilz",
    what: "The fireplace grills mushroom caps, two per cap.",
    stage: (s) => {
      put(s, "Feuerstelle", 12);
      s.items = s.items.filter((i) => i.kind !== "Grillpilz");
      lay(s, "Pilzhut", 2, 16);
    },
    steps: [],
    ticks: 1200,
    check: (s) => (count(s, "Grillpilz") >= 4 ? null : `${count(s, "Grillpilz")} grilled`),
  },
  {
    id: "building:Leiter",
    what: "The chopping block makes a ladder's box from two stems; unpacked at the bottom of a shaft, a gnome stands it up there.",
    stage: (s) => {
      know(s, "Hauklotz", "Leiter");
      put(s, "Hauklotz", 12);
      openShaft(s);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Leiter", count: 1 } }],
    ticks: 1500,
    check: (s) => {
      const box = s.items.find((i) => i.kind === "Kiste" && i.holds === "Leiter");
      return box || standing(s, "Leiter") ? null : "no ladder";
    },
  },
  {
    id: "action:ladder",
    what: "A gnome at the bottom of a shaft with a ladder climbs up it 3.4 times as fast as up the bare wall (leiter_hoch_loop).",
    stage: (s) => {
      openShaft(s);
      s.buildings.push({ id: s.nextId++, owner: 0, kind: "Leiter", x: 30, y: SHAFT, w: 1, built: true, progress: 0, box: 0, pack: false, have: {}, slots: {}, order: null, work: 0, worker: 0, sleeper: 0 });
      s.gnomes.find((g) => g.id === 1)!.at = at(s, 30, SHAFT);
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 30, y: FLOOR } }],
    // 11 rows at 7 ticks on the ladder (up by tick ~75; the colony may send it on soon after); up the bare wall it
    // would take 264.
    ticks: 95,
    check: (s) => {
      const g = s.gnomes.find((x) => x.id === 1)!;
      return Math.floor(g.at / s.w) === FLOOR ? null : `still at row ${Math.floor(g.at / s.w)}`;
    },
  },
  {
    id: "item:Keule",
    what: "The stonemason makes a club on order.",
    stage: (s) => {
      know(s, "Steinmetz", "Keule");
      put(s, "Steinmetz", 11);
    },
    steps: [{ at: 1, command: { c: "order", building: 22, item: "Keule", count: 1 } }],
    ticks: 1200,
    check: (s) => (owned(s, "Keule") >= 1 ? null : "no club"),
  },
  {
    id: "item:Steinschleuder",
    what: "The stonemason makes a slingshot on order; a gnome takes it up.",
    stage: (s) => {
      know(s, "Steinmetz", "Steinschleuder");
      put(s, "Steinmetz", 11);
    },
    steps: [{ at: 1, command: { c: "order", building: 22, item: "Steinschleuder", count: 1 } }],
    ticks: 1200,
    check: (s) => (s.gnomes.some((g) => g.weapon === "Steinschleuder" || g.inv.some((h) => h.kind === "Steinschleuder")) ? null : owned(s, "Steinschleuder") ? "made, nobody took it" : "no slingshot"),
  },
  {
    id: "creature:Hamster",
    what: "A hamster runs from the gnomes; pointed at, it is hunted down in the camp's corner and leaves its body.",
    stage: (s) => void addCreature(s, "Hamster", at(s, 30, FLOOR)),
    steps: [{ at: 1, command: { c: "attack", creature: 22 } }],
    // At the original's walking pace (MOVE) a chase takes longer.
    ticks: 2400,
    check: (s) => (alive(s, "Hamster") ? "still running" : owned(s, "Hamster") ? null : "no body"),
  },
  {
    id: "action:catchHamster",
    what: "A gnome told to get a hamster catches it alive into its inventory, not hits it (z_procs.tcl pickup).",
    stage: (s) => void addCreature(s, "Hamster", at(s, 30, FLOOR)),
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "catch", x: 0, y: 0, target: 22 } }],
    ticks: 1500,
    check: (s) => (alive(s, "Hamster") ? "still running" : s.gnomes.some((g) => g.inv.some((h) => h.kind === "Hamster")) ? null : "not in an inventory"),
  },
  {
    id: "action:catchRaupe",
    what: "A gnome told to get a caterpillar picks it up alive into its inventory, as a hamster (CAUGHT; z_procs.tcl pickup).",
    stage: (s) => void addCreature(s, "Raupe", at(s, 30, FLOOR)),
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "catch", x: 0, y: 0, target: 22 } }],
    ticks: 1500,
    check: (s) => (alive(s, "Raupe") ? "still crawling" : s.gnomes.some((g) => g.inv.some((h) => h.kind === "Raupe")) ? null : "not in an inventory"),
  },
  {
    id: "creature:Raupe",
    what: "A caterpillar crawls about the camp; pointed at, it is caught.",
    stage: (s) => void addCreature(s, "Raupe", at(s, 30, FLOOR)),
    steps: [{ at: 1, command: { c: "attack", creature: 22 } }],
    ticks: 1200,
    check: (s) => (alive(s, "Raupe") ? "still crawling" : owned(s, "Raupe") ? null : "no body"),
  },
  {
    id: "creature:Troll",
    what: "A troll sees a gnome and attacks it; the gnomes near by come to help and beat it with their fists.",
    stage: (s) => void addCreature(s, "Troll", at(s, 26, FLOOR)),
    steps: [],
    ticks: 1500,
    check: (s) => (alive(s, "Troll") ? "the troll lives" : dead(s)),
  },
  {
    id: "creature:Alienpflanze",
    what: "An alien plant beside the camp: it opens at the gnomes near it and sprays, they are hurt and run; pointed at, the gnomes hack it down.",
    stage: (s) => void addCreature(s, "Alienpflanze", at(s, 19, FLOOR)),
    steps: [{ at: 200, command: { c: "attack", creature: 22 } }],
    ticks: 3000,
    check: (s) => (alive(s, "Alienpflanze") ? "the plant stands" : s.gnomes.every((g) => g.hp > 0.99) ? "nobody was poisoned" : dead(s)),
  },
  {
    id: "creature:Fresspflanze",
    what: "A carnivorous plant beside the camp: it turns to the gnomes near it, opens and spits; the one it hits is hurt, hit twice it runs; pointed at, the gnomes hack it down.",
    stage: (s) => void addCreature(s, "Fresspflanze", at(s, 19, FLOOR)),
    steps: [{ at: 300, command: { c: "attack", creature: 22 } }],
    ticks: 3000,
    check: (s) => (alive(s, "Fresspflanze") ? "the plant stands" : s.gnomes.every((g) => g.hp > 0.99) ? "nobody was hit" : dead(s)),
  },
  {
    id: "action:sling",
    what: "A gnome with a slingshot is sent at a wuker down the camp's floor: it stops up to six tiles off and shoots (schiessen_katschi), and the camp's gnomes near it come to help.",
    stage: (s) => {
      addCreature(s, "Wuker", at(s, 30, FLOOR));
      const g = s.gnomes.find((x) => x.owner === 0 && !x.baby)!;
      g.inv.push({ id: s.nextId++, kind: "Steinschleuder" });
      g.xp.Kampf = Math.max(g.xp.Kampf ?? 0, 0.05);
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "attack", x: 0, y: 0, target: 22 } }],
    ticks: 2500,
    check: (s) => (alive(s, "Wuker") ? "the wuker lives" : dead(s)),
  },
  {
    id: "creature:Troll guard",
    what: "A troll guard with its spear (its template's Lanze_1) in the camp's far end, pointed at: it holds the spear out, strikes with it, and the gnomes beat it with the club lying there.",
    stage: (s) => {
      const t = addCreature(s, "Troll", at(s, 30, FLOOR));
      t.occ = "guard";
      t.weapon = "Lanze_1";
      addItem(s, "Keule", at(s, 14, FLOOR));
    },
    steps: [{ at: 1, command: { c: "attack", creature: 22 } }],
    ticks: 2500,
    check: (s) => (alive(s, "Troll") ? "the troll lives" : dead(s)),
  },
  {
    id: "creature:Schwefelwuker",
    what: "A sulphur wuker runs at the camp's gnomes and bites; with clubs in their belts they beat it all the same.",
    stage: (s) => {
      addCreature(s, "Schwefelwuker", at(s, 21, FLOOR));
      for (const g of s.gnomes) g.inv.push({ id: s.nextId++, kind: "Keule" });
    },
    steps: [],
    ticks: 2500,
    check: (s) => (alive(s, "Schwefelwuker") ? "the sulphur wuker lives" : dead(s)),
  },
  {
    id: "creature:Wuker",
    what: "A wuker sniffs at the camp's gnomes, runs at the nearest and bites; the gnomes near by come to help and beat it.",
    stage: (s) => void addCreature(s, "Wuker", at(s, 26, FLOOR)),
    steps: [],
    ticks: 1500,
    check: (s) => (alive(s, "Wuker") ? "the wuker lives" : dead(s)),
  },
  {
    id: "creature:Drachenbaby",
    what: "The dragon baby by the camp, the colony's own: once in a hundred rounds it breathes fire at a stone or a mushroom within 4 (drachenb.tcl burn_sd; here at once, at the stone beside it): five seconds of flames, then the stone burns away. A wuker comes and bites it; it bites back (evt_task_defend) till the wuker is dead.",
    stage: (s) => {
      // (Out of reach of the camp's own stones and mushrooms, 29 and before; seen, as a wuker looks only where a player
      // sees: get_max_fow.)
      fogRemover(s, 36.5, FLOOR, 8, 4);
      const b = addCreature(s, "Drachenbaby", at(s, 36, FLOOR));
      addItem(s, "Stein", at(s, 34, FLOOR));
      babyFire(s, b, 36.5, FLOOR + 0.5, false);
      addCreature(s, "Wuker", at(s, 39, FLOOR));
    },
    steps: [],
    ticks: 1500,
    check: (s) => (s.items.some((i) => i.kind === "Stein" && i.at === at(s, 34, FLOOR)) ? "the stone lies on" : alive(s, "Wuker") ? "the wuker lives" : alive(s, "Drachenbaby") ? null : "the baby died"),
  },
  {
    id: "creature:Spinne",
    what: "Two spiders in the cave under the camp, as the crystal world's templates set them: one hangs from the ceiling and lets itself drop as gnomes come under it, the other lies as dead and gets up as one walks past it. Three gnomes with clubs walking through beat both; what is left of each is its body, or its crystal shell.",
    stage: (s) => {
      // In the cave (rows 19-21, x 12-29), seen; three gnomes at its near end, the others up in the camp.
      fogRemover(s, 20.5, SHAFT - 0.5, 20, 8);
      const hang = addCreature(s, "Spinne", at(s, 21, SHAFT - 2));
      hang.spider = spiderOf({ way: "hang" });
      const lying = addCreature(s, "Spinne", at(s, 25, SHAFT));
      lying.spider = spiderOf({ way: "dead" });
      for (const [k, g] of s.gnomes.slice(0, 3).entries()) {
        g.at = at(s, 13 + k, SHAFT);
        g.path = [];
        g.inv.push({ id: s.nextId++, kind: "Keule" });
      }
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1, 2, 3], act: "walk", x: 28, y: SHAFT } }],
    ticks: 2500,
    check: (s) => {
      if (alive(s, "Spinne")) return `${s.creatures.filter((c) => c.kind === "Spinne").map((c) => c.spider?.way).join(", ")} spiders live`;
      const left = s.barrels.filter((b) => b.kind === "Spinne_tot").length + s.items.filter((i) => i.shell).length;
      return left === 2 ? null : `${left} remains`;
    },
  },
  {
    id: "creature:Kristallbrut",
    what: "A crystal brood at the camp's end sees the gnomes, roars and calls the other one further off; both run at them, bite and butt with their horns. Practised fighters, three with light swords in their belts and two with iron swords and crystal shields, draw them and beat both.",
    stage: (s) => {
      addCreature(s, "Kristallbrut", at(s, 26, FLOOR));
      addCreature(s, "Kristallbrut", at(s, 36, FLOOR));
      for (const [k, g] of s.gnomes.entries()) {
        const parts = g.xp as unknown as Record<string, number>;
        g.xp.Kampf = 0.5;
        if (k < 3) (parts.F_Twohanded = 1), g.inv.push({ id: s.nextId++, kind: "Lichtschwert" });
        else (parts.F_Sword = 1), (parts.F_Defense = 1), g.inv.push({ id: s.nextId++, kind: "Schwert_4" }, { id: s.nextId++, kind: "Kristallschild" });
      }
    },
    steps: [],
    ticks: 2500,
    check: (s) => (alive(s, "Kristallbrut") ? "a brood lives" : dead(s)),
  },
  {
    id: "creature:Lavabrut",
    what: "Two lava broods past a pit in the camp's floor see the gnomes: they roll up to its edge and leap it with a salto (they can't climb), then bite and kick hard (3 to 4.5 a blow). Practised fighters with iron swords and crystal shields beat both.",
    stage: (s) => {
      // A pit two wide and six deep across the floor (its sides too steep for a brood).
      for (let y = FLOOR + 1; y <= FLOOR + 6; y++) for (const x of [30, 31]) s.tiles[at(s, x, y)] = TILE.OPEN;
      addCreature(s, "Lavabrut", at(s, 36, FLOOR));
      addCreature(s, "Lavabrut", at(s, 38, FLOOR));
      for (const g of s.gnomes) {
        const parts = g.xp as unknown as Record<string, number>;
        g.xp.Kampf = 0.9;
        (parts.F_Sword = 1), (parts.F_Defense = 1), g.inv.push({ id: s.nextId++, kind: "Schwert_4" }, { id: s.nextId++, kind: "Kristallschild" });
      }
    },
    steps: [],
    ticks: 2500,
    check: (s) => (alive(s, "Lavabrut") ? "a brood lives" : dead(s)),
  },
  {
    id: "creature:Riesenhamster",
    what: "The giant hamster loose at the camp's end strikes at the gnomes (2.5 a blow, ten times a hamster's life in it); with clubs in their belts they beat it, not without losses.",
    stage: (s) => {
      addCreature(s, "Riesenhamster", at(s, 26, FLOOR));
      for (const g of s.gnomes) g.inv.push({ id: s.nextId++, kind: "Keule" });
    },
    steps: [],
    ticks: 2500,
    check: (s) => (alive(s, "Riesenhamster") ? "the giant hamster lives" : s.gnomes.length < 5 || s.gnomes.some((g) => g.hp < 0.9) ? null : "it struck nobody"),
  },
  {
    id: "creature:Holzpuppe",
    what: "The lessons' three training dummies on the camp's floor as obw_tutorial sets them (two wooden ones, the training one between, all facing out of the picture); the gnomes told to fight the left one strike it again and again: it is whole again at once, strikes back and plays its clip each time (misc_items.tcl, fight.tcl PAusw, PBeat).",
    stage: (s) => {
      s.gnomes = s.gnomes.slice(0, 2);
      for (const [kind, x, z] of [["Holzpuppe", 22, 10.08], ["Trainingspuppe", 24, 10.04], ["Holzpuppe", 26, 10.04]] as const) Object.assign(addCreature(s, kind, at(s, x, FLOOR), 0.5), { rot: 0, z });
    },
    // (The left dummy is the first creature the stage adds: id 22.)
    steps: [{ at: 1, command: { c: "tell", gnomes: [1, 2], act: "attack", x: 0, y: 0, target: 22 } }],
    ticks: 400,
    check: (s) => {
      const d = s.creatures.filter((c) => c.kind === "Holzpuppe" || c.kind === "Trainingspuppe");
      if (d.length !== 3) return `${3 - d.length} dummies gone`;
      if (!s.gnomes.some((g) => g.hp < 1)) return "no dummy struck back";
      return s.gnomes.some((g) => g.job?.j === "fight") ? null : "nobody fights the dummy";
    },
  },
  {
    id: "action:doors",
    what: "Doors each with its own clips (tuerundtor.tcl, doors.tcl): a barracks door with its lever to its right and one with its lever to its left, a crystal door, prison bars, the paddock gate and a trolls' castle gate on the camp's floor; the levers pulled one after another, each door opens the way its lever stands.",
    stage: (s) => {
      s.gnomes = s.gnomes.slice(0, 3);
      const door = (cls: string, x: number, rot = 0) => (s.doors ??= []).push({ id: s.nextId++, cls, at: at(s, x, FLOOR), dx: 0.5, z: 10, rot, open: false, ...(cls.startsWith("Trolltor") ? { hp: 1 } : {}) });
      const lever = (x: number, door: number) => (s.switches ??= []).push({ id: s.nextId++, cls: "Schalter_hebel_holz_up", at: at(s, x, FLOOR), dx: 0.5, on: false, mode: "toggle", door });
      const first = s.nextId;
      // (Left of the gnomes the doors their levers open from the right, right of them those opened from the left; each
      // lever on the gnomes' side of its door, the farther one behind the nearer: pulled in that order.)
      door("Tuer_kaserne", 9);
      door("Tuer_kristall", 11);
      door("Tuer_kaserne", 19);
      door("Gefaengnis_gitter_a", 21, 1.5708);
      door("Trolltor_links", 30);
      // (The paddock gate has no lever: the lessons' and the tournament's scripts open it, `oeffnen -1`.)
      door("Zauntor_a", 26);
      openDoor(s, s.doors!.at(-1)!);
      // (The doors are ids 22 to 27, the levers 28 to 31, all in sight of the camp.)
      lever(12, first + 1);
      lever(10, first);
      lever(18, first + 2);
      lever(20, first + 3);
    },
    steps: [20, 60, 100, 140].map((t, k) => ({ at: t, command: { c: "tell", gnomes: [1 + (k % 3)], act: "switch", x: 0, y: 0, target: 28 + k } as Command })),
    ticks: 600,
    check: (s) => {
      const d = s.doors ?? [];
      const by = (cls: string, n = 0) => d.filter((x) => x.cls === cls)[n];
      const want: [Door | undefined, "a" | "b"][] = [[by("Tuer_kaserne"), "a"], [by("Tuer_kristall"), "a"], [by("Tuer_kaserne", 1), "b"], [by("Gefaengnis_gitter_a"), "b"], [by("Zauntor_a"), "b"]];
      const wrong = want.filter(([x, side]) => !x?.open || x.side !== side);
      return wrong.length ? `${wrong.length} doors not open their way (${wrong.map(([x]) => `${x?.cls} ${x?.open ? x.side : "shut"}`).join(", ")})` : null;
    },
  },
  {
    id: "action:fight",
    what: "A troll in the camp's far end, pointed at: the gnomes take up the club lying there and go for it.",
    stage: (s) => {
      addCreature(s, "Troll", at(s, 38, FLOOR));
      addItem(s, "Keule", at(s, 14, FLOOR));
    },
    steps: [{ at: 1, command: { c: "attack", creature: 22 } }],
    ticks: 1500,
    check: (s) => (alive(s, "Troll") ? "the troll lives" : !s.gnomes.some((g) => g.weapon === "Keule" || g.inv.some((h) => h.kind === "Keule")) ? "nobody took the club" : dead(s)),
  },
  {
    id: "action:hunt",
    what: "No food in the camp and grilled hamster known: the gnomes catch the hamster and grill it.",
    stage: (s) => {
      put(s, "Feuerstelle", 12);
      know(s, "Grillhamster");
      s.items = s.items.filter((i) => i.kind !== "Grillpilz" && i.kind !== "Pilzhut");
      s.mushrooms = [];
      addCreature(s, "Hamster", at(s, 30, FLOOR));
    },
    steps: [],
    ticks: 3200,
    check: (s) => (alive(s, "Hamster") ? "not caught" : owned(s, "Grillhamster") ? null : "not grilled"),
  },
  {
    id: "story:urw_3",
    what: "Five seconds in, the elf brings the clan down to the jungle (urw_3) and gives the first quest: find the six rings.",
    stage: (s) => void s.story.triggers.push({ kind: "Trigger_Urw_006", at: at(s, 20, FLOOR) }),
    steps: [],
    ticks: 200,
    check: (s) => (s.story.played.includes("urw_3") && s.story.quests.includes("QL_Find_Six_Rings") ? null : "not played"),
  },
  {
    id: "story:ErsterKontakt",
    what: "Gnomes dig down to the Peacers' camp: first contact (ErsterKontakt), the quest to free their gatekeeper, and the camp's two stand-ins become the voodoo clan's gnomes.",
    stage: (s) => {
      s.story.triggers.push({ kind: "Trigger_FirstContact", at: at(s, 30, FLOOR + 9) });
      s.clans.push({ name: "Voodoo", controller: "ai", marks: [], known: ["Feuerstelle", "Zelt", "Grillpilz"] });
      s.story.waiting = [0.3, 0.7].map((dx) => ({ owner: CLAN0, at: at(s, 30, FLOOR + 9), dx, female: false }));
    },
    steps: [{ at: 1, command: { c: "dig", x: 29, y: FLOOR + 1, w: 2, h: 8 } }],
    ticks: 6000,
    check: (s) => (!s.story.played.includes("ErsterKontakt") || !s.story.quests.includes("QL_Free_Gatekeeper") ? "no contact" : s.gnomes.filter((g) => g.owner === CLAN0).length !== 2 ? "the clan's gnomes didn't come" : null),
  },
  {
    id: "story:wusch",
    what: "The riddle cave: near its barrel the barrel is shown (wusch); the spring's water reaching the trigger under it, the way on (wusch2).",
    stage: (s) => {
      s.barrels.push({ id: 9131, owner: 6, at: at(s, 30, FLOOR), dx: 0.5, contents: [], open: -1, opener: 0, emptied: 0 });
      s.story.triggers.push({ kind: "Trigger_wusch", at: at(s, 22, FLOOR) }, { kind: "Trigger_wusch2", at: at(s, 34, FLOOR) });
      for (let y = FLOOR - 4; y <= FLOOR; y++) s.tiles[at(s, 34, y)] = TILE.OPEN;
      addSource(s, "Wasser", 34.5, FLOOR - 2, { vpf: 1, volume: 30 });
      s.nextId = Math.max(s.nextId, 9132);
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 22, y: FLOOR } }],
    ticks: 900,
    check: (s) => (!s.story.played.includes("wusch") ? "the barrel not shown" : !s.story.played.includes("wusch2") ? "the water's tale not told" : null),
  },
  {
    id: "story:clip_008",
    what: "The fairies' cave: their plea (clip_008), their button pressed with the water's way dug (clip_009), their tree watered: their sword (clip_010).",
    stage: (s) => {
      s.story.triggers.push({ kind: "Trigger_Urw_unq_feen_Start", at: at(s, 20, FLOOR) }, { kind: "Trigger_Urw_unq_feen_Tuer", at: at(s, 26, FLOOR) }, { kind: "Trigger_Urw_unq_feen_End", at: at(s, 32, FLOOR) });
      (s.switches ??= []).push({ id: 9121, cls: "Schalter_knopf_stein", at: at(s, 27, FLOOR), dx: 0.5, name: "SFeen_Schalter", target: "SFeen_Tor", on: false });
      (s.story.infos ??= []).push({ cls: "Info_Pos_Spinne", x: 28.5, y: FLOOR + 0.5, z: 15 });
      // Their pipe's spring, most of it given already.
      addSource(s, "WasserTrans", 33.5, FLOOR + 1, { wtype: "out", vpf: 0.32, volume: 40 });
      s.nextId = Math.max(s.nextId, 9122);
    },
    steps: [
      { at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 20, y: FLOOR } },
      { at: 200, command: { c: "tell", gnomes: [1], act: "switch", x: 0, y: 0, target: 9121 } },
      { at: 500, command: { c: "tell", gnomes: [1], act: "walk", x: 32, y: FLOOR } },
    ],
    ticks: 1200,
    check: (s) =>
      !s.story.played.includes("clip_008") ? "no plea" : !s.story.played.includes("clip_009") ? "the button told nothing" : !s.story.done?.includes("QL_Save_the_Fairys") ? "the tree not saved" : !s.items.some((i) => i.kind === "Schwert_2") && !s.gnomes.some((g) => g.weapon === "Schwert_2" || g.inv.some((h) => h.kind === "Schwert_2")) ? "no sword" : null,
  },
  {
    id: "story:Urw_025",
    what: "A gnome enters the trolls' fortress, then pulls the lever of the gatekeeper's cell: she is free (Urw_025), her quest fulfilled.",
    stage: (s) => {
      s.story.triggers.push({ kind: "Trigger_urw_unq_troll_005_Betreten", at: at(s, 22, FLOOR) }, { kind: "Trigger_urw_unq_troll_005_Befreien", at: at(s, 32, FLOOR) });
      s.story.quests.push("QL_Free_Gatekeeper");
      (s.switches ??= []).push({ id: 9101, cls: "Schalter_hebel_holz_up", at: at(s, 30, FLOOR), dx: 0.5, name: "T005_SchalterTorwaechterin", target: "T005_TorTorwaechterin", on: false });
      (s.doors ??= []).push({ id: 9102, cls: "Gefaengnis_gitter_a", at: at(s, 31, FLOOR), dx: 0.5, z: 10.8, rot: 0, name: "T005_TorTorwaechterin", open: false });
      (s.story.actors ??= []).push({ kind: "Torwaechterin", at: at(s, 32, FLOOR), dx: 0.5, z: 8.9, rot: 0 });
      s.nextId = Math.max(s.nextId, 9103);
    },
    steps: [
      { at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 22, y: FLOOR } },
      { at: 300, command: { c: "tell", gnomes: [1], act: "switch", x: 0, y: 0, target: 9101 } },
    ],
    ticks: 900,
    check: (s) => (!s.story.events?.includes("Trollburg_entdeckt") ? "the fortress not entered" : !s.doors?.[0]?.open ? "the cell shut" : !s.story.done?.includes("QL_Free_Gatekeeper") ? "not freed" : null),
  },
  {
    id: "story:RingCheck",
    what: "A gnome kicks open the trolls' treasure chest: the ring of life comes out, its quest fulfilled.",
    stage: (s) => {
      s.story.quests.push("QL_Find_Ring_of_Life");
      s.barrels.push({ id: 9111, kind: "Schatzkiste", at: at(s, 24, FLOOR), dx: 0.5, contents: [{ kind: "Ring_Des_Lebens" }], open: -1, opener: 0, emptied: 0 });
      s.story.triggers.push({ kind: "Trigger_RingCheck", at: at(s, 24, FLOOR) });
      s.nextId = Math.max(s.nextId, 9112);
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "open", x: 0, y: 0, target: 9111 } }],
    ticks: 900,
    check: (s) => (!s.items.some((i) => i.kind === "Ring_Des_Lebens") && !s.gnomes.some((g) => g.inv.some((h) => h.kind === "Ring_Des_Lebens")) ? "no ring out" : !s.story.done?.includes("QL_Find_Ring_of_Life") ? "the quest not fulfilled" : null),
  },
  {
    id: "story:Urw_040",
    what: "The gatekeeper freed, a gnome brings the ring of life to the metal gate: she opens it (Urw_040_b).",
    stage: (s) => {
      (s.story.events ??= []).push("Torwaechterin_befreit");
      s.story.quests.push("QL_Open_Gate");
      s.story.gate = { at: at(s, 34, FLOOR), dx: 0.5, z: 15, open: false };
      s.story.triggers.push({ kind: "Trigger_urw_unq_metalltor_oeffnen", at: at(s, 28, FLOOR) });
      s.gnomes[0].inv.push({ id: s.nextId++, kind: "Ring_Des_Lebens" });
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 28, y: FLOOR } }],
    ticks: 900,
    check: (s) => (!s.story.gate?.open ? "the gate shut" : !s.story.done?.includes("QL_Open_Gate") ? "the quest not fulfilled" : null),
  },
  {
    id: "story:urw_040_c",
    what: "The gate open, the clan has forty minutes to move through it (here its last eleven). With ten left the elf warns (urw_8100), with five again (urw_8101); when the time is up the gnome still above is taken beyond the gate, the tent on the gate's floor comes along as a box, the stems lying there are lost, and the gate shuts (urw_040_c): the jungle is won.",
    stage: (s) => {
      s.story.gate = { at: at(s, 34, FLOOR), dx: 0.5, z: 15, open: true };
      (s.story.infos ??= []).push({ cls: "Info_Pos_Uebergang_UM_1", x: 30.5, y: FLOOR + 0.5, z: 9 }, { cls: "Info_Pos_Uebergang_UM_2", x: 38.5, y: FLOOR + 0.5, z: 11 });
      s.story.quests.push("QL_Gate_Closing");
      s.story.move = { until: s.tick + 660 * 10, warned: 0 };
      // (The carpentry thought out in the jungle: its treadmill comes known past the gate, energy being the players' there.)
      s.players[0].known.push("Schreinerei");
      put(s, "Zelt", 14);
      lay(s, "Pilzstamm", 3, 20);
    },
    steps: [],
    ticks: 7500,
    check: (s) => {
      for (const seq of ["urw_8100", "urw_8101", "urw_040_c"]) if (!s.story.played.includes(seq)) return `${seq} not played`;
      if (s.story.gate?.open) return "the gate still open";
      if (s.gnomes.some((g) => g.owner === 0 && g.at % s.w <= 35)) return "a gnome left behind";
      if (s.items.some((i) => i.kind === "Pilzstamm")) return "stems brought along";
      if (!s.items.some((i) => i.kind === "Kiste" && i.holds === "Zelt" && i.at % s.w === 38)) return "the tent's box not brought";
      if (!s.players[0].known.includes("Laufrad")) return "the treadmill not known past the gate";
      return s.winners?.[0] === 0 ? null : "not won";
    },
  },
  {
    id: "story:swf_095",
    what: "A gnome comes within 13 of the Knockers' guard house (Trigger_Swf_095): the village's stand-ins become the clan's gnomes, a man first and then turn about, its barracks door opens for good and the clan wakes.",
    stage: (s) => {
      s.story.triggers.push({ kind: "Trigger_Swf_095", at: at(s, 40, FLOOR) });
      s.clans[1] = { name: "Knockers", controller: "ai", marks: [], known: ["Feuerstelle", "Zelt", "Grillpilz"] };
      s.buildings.push({ id: s.nextId++, owner: CLAN0 + 1, kind: "Feuerstelle", x: 44, y: FLOOR, w: 2, built: true, progress: 0, box: 0, pack: false, have: {}, slots: {}, order: null, work: 0, worker: 0, sleeper: 0 });
      s.story.waiting = [0.2, 0.5, 0.8].map((dx) => ({ owner: CLAN0 + 1, at: at(s, 43, FLOOR), dx, female: false }));
      (s.doors ??= []).push({ id: 9104, cls: "Tuer_kaserne", at: at(s, 47, FLOOR), dx: 0.5, z: 10, rot: 0, open: false });
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 30, y: FLOOR } }],
    ticks: 1200,
    check: (s) => {
      if (!s.story.played.includes("swf_095")) return "not met";
      const theirs = s.gnomes.filter((g) => g.owner === CLAN0 + 1);
      if (theirs.length !== 3 || theirs.filter((g) => g.female).length !== 1) return `the village's gnomes: ${theirs.map((g) => (g.female ? "f" : "m")).join("")}`;
      if (s.story.waiting?.length) return "stand-ins left";
      if (!s.doors?.find((d) => d.id === 9104)?.open) return "the barracks shut";
      return s.clans[1]?.active ? null : "the clan sleeps";
    },
  },
  {
    id: "story:Swf_Unq_Tit_PumpeD",
    what: "The sunken ship's pump is the player's (after swf_090b) and thirty lumps of coal lie by it. Ordered to pump the ship dry, a gnome carries the coal in and starts it: the ship's drains wake, the pump is seen running (Swf_Unq_Tit_PumpeD, Titanic_Pumpe_aktiviert) and is nobody's again.",
    stage: (s) => {
      s.story.pump = { x: 31.5, y: FLOOR + 1, z: 9, building: 9131 };
      s.buildings.push({ id: 9131, owner: 0, kind: "TitanicPumpe", x: 28, y: FLOOR, w: BUILDINGS.TitanicPumpe.w, z: 9, built: true, progress: 0, box: 0, pack: false, have: {}, slots: {}, order: null, work: 0, worker: 0, sleeper: 0 });
      s.players[0].known.push("Titanic_abpumpen");
      s.water ??= { cells: {}, work: {}, active: [], sources: [], stoppers: [] };
      s.water.idle = [at(s, 36, FLOOR), at(s, 37, FLOOR)];
      for (let k = 0; k < 30; k++) s.items.push({ id: 9140 + k, kind: "Kohle", at: at(s, 24 + (k % 4), FLOOR), dx: 0.2 + (k % 7) * 0.1, claim: 0 });
      s.nextId = Math.max(s.nextId, 9180);
    },
    steps: [{ at: 1, command: { c: "order", building: 9131, item: "Titanic_abpumpen", count: 1 } }],
    ticks: 6000,
    check: (s) => {
      if (!s.story.pump?.on) return `the pump not started (${s.buildings.find((b) => b.id === 9131)?.have.Kohle ?? 0} coal in it)`;
      if (s.water?.idle?.length || (s.water?.sources.length ?? 0) < 2) return "the drains sleep";
      if (!s.story.played.includes("Swf_Unq_Tit_PumpeD") || !s.story.events?.includes("Titanic_Pumpe_aktiviert")) return "not seen running";
      return s.buildings.some((b) => b.kind === "TitanicPumpe") ? "still the player's" : null;
    },
  },
  {
    id: "story:Urw_045",
    what: "A gnome comes within 7 of the spot past the metal gate (Trigger_urw_unq_schwefel): it smells the sulphur (Urw_045), once.",
    stage: (s) => void s.story.triggers.push({ kind: "Trigger_urw_unq_schwefel", at: at(s, 34, FLOOR) }),
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 30, y: FLOOR } }],
    ticks: 400,
    check: (s) => (s.story.played.filter((x) => x === "Urw_045").length !== 1 ? "not smelled once" : s.story.triggers.length ? "the trigger stays" : null),
  },
  {
    id: "story:swf_131",
    what: "An octopus sits on the sunken ship's stairs before a chest, a metal button a few steps off (Krake.tcl, Trigger_swf_131_exkrake). A gnome sent to press the button gets the octopus's blows on the way, the button drops the chandelier on it (swf_121), and the gnome that then goes to the chest is given the Ring of Water (swf_131).",
    stage: (s) => {
      addCreature(s, "Krake", at(s, 38, FLOOR), 0.5);
      (s.switches ??= []).push({ id: 9201, cls: "Schalter_knopf_metall", at: at(s, 27, FLOOR), dx: 0.5, on: false });
      s.story.triggers.push({ kind: "Trigger_swf_131_exkrake", at: at(s, 38, FLOOR) });
      s.nextId = Math.max(s.nextId, 9202);
    },
    steps: [
      { at: 1, command: { c: "tell", gnomes: [1], act: "switch", x: 0, y: 0, target: 9201 } },
      { at: 500, command: { c: "tell", gnomes: [2], act: "walk", x: 36, y: FLOOR } },
    ],
    ticks: 900,
    check: (s) => {
      if (alive(s, "Krake")) return "the octopus lives";
      if (s.story.krake?.by !== "chandelier") return "not by the chandelier";
      for (const seq of ["swf_121", "swf_131"]) if (!s.story.played.includes(seq)) return `${seq} not played`;
      if (s.story.triggers.length) return "the chest's trigger stays";
      return owned(s, "Ring_Des_Wassers") === 1 ? null : "no Ring of Water";
    },
  },
  {
    id: "story:swf_071",
    what: "The dragon lies buried (drache.tcl, Trigger_swf_unq_drache_*). A gnome finds it asleep (swf_092) and is asked to dig it out (swf_085); as the rock over its dig points goes it thanks in three scenes (swf_090, swf_072, swf_071) and walks to the ship. Met there (swf_073) it runs the pump itself (swf_068): the drains wake and the pump is nobody's.",
    stage: (s) => {
      const c = addCreature(s, "Drache", at(s, 33, FLOOR), 0.5);
      s.story.dragon = { id: c.id, state: "asleep", dug: 0 };
      (s.story.infos ??= []).push({ cls: "Info_Drache_Digpoint", x: 29.5, y: FLOOR + 1.5, z: 9 }, { cls: "Info_Drache_Digpoint", x: 30.5, y: FLOOR + 6.5, z: 9 }, { cls: "Info_Drache_Waypoint2", x: 12.5, y: FLOOR + 1, z: 9 });
      for (const [kind, x] of [["Trigger_swf_unq_drache_schlafen", 31], ["Trigger_swf_unq_drache_auftrag", 31], ["Trigger_swf_unq_drache_graben", 31], ["Trigger_Swf_073", 12], ["Trigger_swf_unq_Pumpitup", 12]] as const) s.story.triggers.push({ kind, at: at(s, x, FLOOR) });
      s.story.pump = { x: 10.5, y: FLOOR + 1, z: 9, building: 9231 };
      s.buildings.push({ id: 9231, owner: 0, kind: "TitanicPumpe", x: 8, y: FLOOR, w: BUILDINGS.TitanicPumpe.w, z: 9, built: true, progress: 0, box: 0, pack: false, have: {}, slots: {}, order: null, work: 0, worker: 0, sleeper: 0 });
      s.water ??= { cells: {}, work: {}, active: [], sources: [], stoppers: [] };
      s.water.idle = [at(s, 9, FLOOR), at(s, 10, FLOOR)];
      s.nextId = Math.max(s.nextId, 9232);
    },
    steps: [
      { at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 31, y: FLOOR } },
      { at: 400, command: { c: "dig", x: 29, y: FLOOR + 1, w: 2, h: 6 } },
    ],
    ticks: 7000,
    check: (s) => {
      for (const seq of ["swf_092", "swf_085", "swf_090", "swf_072", "swf_071", "swf_073", "swf_068"]) if (!s.story.played.includes(seq)) return `${seq} not played`;
      if (s.story.dragon?.state !== "pumped") return `the dragon is ${s.story.dragon?.state}`;
      if (!s.story.pump?.on || s.water?.idle?.length) return "the drains sleep";
      if (!s.story.done?.includes("QL_Dragon_Cave")) return "the dragon's quest not fulfilled";
      return s.buildings.some((b) => b.kind === "TitanicPumpe") ? "the pump still the player's" : null;
    },
  },
  {
    id: "story:swf_050",
    what: "The dragon has pumped the ship dry and is back at its cave: a gnome that comes near sees the trolls kill it, and its egg is left (swf_116). The egg carried to the egg cup hatches there (Trigger_swf_unq_eierbecher, swf_050): the dragon baby is the clan's and keeps near its gnomes.",
    stage: (s) => {
      const c = addCreature(s, "Drache", at(s, 33, FLOOR), 0.5);
      s.story.dragon = { id: c.id, state: "pumped", dug: 3 };
      s.story.triggers.push({ kind: "Trigger_Swf_116", at: at(s, 32, FLOOR) }, { kind: "Trigger_swf_unq_eierbecher", at: at(s, 10, FLOOR) });
      s.story.cup = { x: 10.5, y: FLOOR + 1 };
      // (The egg is the next thing made: the step names it.)
      s.nextId = 9250;
    },
    steps: [
      { at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 30, y: FLOOR } },
      { at: 300, command: { c: "tell", gnomes: [1], act: "pickup", x: 0, y: 0, target: 9250 } },
      { at: 600, command: { c: "tell", gnomes: [1], act: "walk", x: 11, y: FLOOR } },
    ],
    ticks: 1400,
    check: (s) => {
      for (const seq of ["swf_116", "swf_050"]) if (!s.story.played.includes(seq)) return `${seq} not played`;
      // The egg's quest is given here and fulfilled only in the lava world (Trigger_Lava_175_220_Drachenbaby).
      if (!s.story.quests.includes("QL_Dragon_Egg")) return "the egg's quest not given";
      if (alive(s, "Drache")) return "the dragon lives";
      if (owned(s, "Drachen_Ei")) return "the egg is still an egg";
      const baby = s.creatures.find((c) => c.kind === "Drachenbaby");
      if (!baby) return "no dragon baby";
      return s.gnomes.some((g) => Math.abs((g.at % s.w) - (baby.at % s.w)) <= 6) ? null : "the baby is alone";
    },
  },
  {
    id: "story:swf_703",
    what: "The broken sulphur bridge bars the way over its pit (Trigger_Swf_unq_bruecke). A gnome comes to it (swf_701); the fifteen stems lying there go into it (swf_702), then the ten bars of iron (swf_703): the bridge stands, and the clan has thirty minutes to move over it. The elf warns with ten and five left (swf_8102, swf_8103); when the time is up who is left is taken along, the Ring of Water with them, and the bridge falls behind them (swf_704): the metal world is won.",
    stage: (s) => {
      // The pit under the deck, the deck the template's rock (swf_unq_bruecke: its row of class-5 rock, never dug).
      for (let x = 26; x <= 32; x++) for (let y = FLOOR + 2; y <= FLOOR + 4; y++) s.tiles[at(s, x, y)] = TILE.OPEN;
      for (let x = 26; x <= 32; x++) s.tiles[at(s, x, FLOOR + 1)] = TILE.GRANITE;
      s.story.bridge = { x: 29, y: FLOOR, whole: false, phase: 0 };
      s.story.triggers.push({ kind: "Trigger_Swf_unq_bruecke", at: at(s, 23, FLOOR) });
      (s.story.infos ??= []).push({ cls: "Info_Pos_Uebergang_MK_1", x: 24.5, y: FLOOR + 0.5, z: 9 }, { cls: "Info_Pos_Uebergang_MK_2", x: 36.5, y: FLOOR + 0.5, z: 11 });
      lay(s, "Pilzstamm", 15, 19);
      lay(s, "Eisen", 10, 21);
      lay(s, "Ring_Des_Wassers", 1, 16);
      // (Nothing to go back for over the pit once the clan is across: the scene asks who stayed behind.)
      s.mushrooms = s.mushrooms.filter((m) => m.at % s.w > 32);
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 22, y: FLOOR } }],
    ticks: 19400,
    check: (s) => {
      for (const seq of ["swf_701", "swf_702", "swf_703", "swf_8102", "swf_8103", "swf_704"]) if (!s.story.played.includes(seq)) return `${seq} not played`;
      if (s.story.bridge?.whole) return "the bridge still stands";
      if (count(s, "Pilzstamm") || count(s, "Eisen")) return "the bridge's stems and iron lie about";
      if (s.gnomes.some((g) => g.owner === 0 && g.at % s.w <= 32)) return "a gnome left behind";
      if (owned(s, "Ring_Des_Wassers") !== 1 || s.items.some((i) => i.kind === "Ring_Des_Wassers" && i.at % s.w <= 32)) return "the ring left behind";
      // The quest log as the newslist keeps it (questlog.ts): the bridge's three quests given and fulfilled in turn.
      for (const q of ["QL_Brigde_1", "QL_Brigde_2", "QL_Bridge_closing"]) if (!s.story.done?.includes(q) || s.story.quests.includes(q)) return `${q} not fulfilled in the quest log`;
      return s.winners?.[0] === 0 ? null : "not won";
    },
  },
  {
    id: "story:kri_137",
    what: "The old castle's gallery (Kristallwelt.tcl, Trigger_Crystal_Bilderraetsel): eight pictures of the seven gnomes belong on eight hooks in their order. Hung right, the two secret doors open (kri_137) and the pictures stay where they hang.",
    stage: (s) => {
      const C = (s.story.crystal ??= {});
      C.hooks = Array.from({ length: 8 }, (_, k) => ({ x: 8.5 + 2 * k, y: FLOOR + 0.5 }));
      for (let k = 0; k < 8; k++) addItem(s, `Bild${k + 1}` as ItemKind, at(s, 8 + 2 * k, FLOOR), 0.5);
      s.story.triggers.push({ kind: "Trigger_Crystal_Bilderraetsel", at: at(s, 16, FLOOR) });
      s.doors = [34, 38].map((x, k) => ({ id: 9301 + k, cls: "Tuer_kristall", at: at(s, x, FLOOR), dx: 0.5, z: 9, rot: 0, name: "Bilderraetseltuer", open: false }));
    },
    steps: [],
    ticks: 100,
    check: (s) => {
      if (!s.story.played.includes("kri_137")) return "kri_137 not played";
      if (!s.doors?.every((d) => d.open)) return "a secret door stays shut";
      return s.items.filter((i) => /^Bild[1-8]$/.test(i.kind)).every((i) => i.claim === -1) ? null : "a picture can still be taken down";
    },
  },
  {
    id: "story:kri_144",
    what: "The siren in her crystal (Lorelei.tcl, Trigger_Crystal_Lorelei_*): met, she sings (kri_140, \"Free the males\") and takes every man of the colony. Four laser emitters turned till each stands right send their beams into the collector; with the Ring of Magic hung in it as a mirror the beam goes on from crystal to crystal and breaks hers (kri_144): the men are free, the crystal gate opens and the clan has twenty minutes to move through it (\"Get out of the cave in time\"). The elf warns (kri_8104, kri_8105); then the cave caves in behind them and the gate is sealed (kri_160).",
    stage: (s) => {
      const C = (s.story.crystal ??= {});
      C.collector = { x: 12.5, y: FLOOR + 0.5, z: 9 };
      C.reflectors = [{ x: 16.5, y: FLOOR + 0.5, z: 9, turn: {}, first: true }, { x: 34.5, y: FLOOR + 0.5, z: 9, turn: {}, destroy: "Lorelei" }];
      C.siren = { x: 34.5, y: FLOOR + 0.5, z: 9 };
      C.gate = { at: at(s, 36, FLOOR), dx: 0.5, z: 9, open: false };
      addItem(s, "Kristall", at(s, 16, FLOOR), 0.5);
      addItem(s, "Kristall", at(s, 34, FLOOR), 0.5);
      addItem(s, "Ring_Der_Magie", at(s, 12, FLOOR), 0.5);
      (s.switches ??= []).push({ id: 9311, cls: "Laseremitter", at: at(s, 9, FLOOR), dx: 0.5, z: 9, on: false, step: 7 });
      s.story.triggers.push({ kind: "Trigger_Crystal_Lorelei_Entfuehrung", at: at(s, s.gnomes[0].at % s.w, FLOOR) });
      (s.story.infos ??= []).push({ cls: "Info_Pos_Uebergang_KL_1", x: 33.5, y: FLOOR + 0.5, z: 9 }, { cls: "Info_Pos_Uebergang_KL_2", x: 38.5, y: FLOOR + 0.5, z: 9 });
      s.nextId = Math.max(s.nextId, 9312);
      // (Nothing to go back for once the clan is through.)
      s.mushrooms = [];
    },
    steps: [{ at: 60, command: { c: "tell", gnomes: [2], act: "switch", x: 0, y: 0, target: 9311 } }],
    ticks: 12900,
    check: (s) => {
      for (const seq of ["kri_140", "kri_144", "kri_8104", "kri_8105", "kri_160"]) if (!s.story.played.includes(seq)) return `${seq} not played`;
      const C = s.story.crystal!;
      if (!C.siren?.gone || C.siren.held?.length) return "the men still hers";
      if (!C.gate?.sealed) return "the gate not sealed";
      if (s.gnomes.filter((g) => g.owner === 0).length !== 5) return "a gnome lost";
      if (!s.story.done?.includes("QL_Cave_Closing") || s.story.quests.includes("QL_Free_males")) return "the quest log not as the newslist";
      if (owned(s, "Ring_Der_Magie") !== 1) return "the Ring of Magic lost";
      return s.winners?.[0] === 0 ? null : "not won";
    },
  },
  {
    id: "story:brains",
    what: "The Brains' cave (Kristallwelt.tcl Brainmaschine, Trigger_Crystal_Brains_Erfindung): any workshop set up before them is waved off (brains_erfindung_a_145); a disco is what they wanted and it becomes theirs (brains_erfindung_b_146). Their machine's lever turns it off then, and the Ring of Magic is taken from it without a quarrel; their giant hamster runs on in its wheel.",
    stage: (s) => {
      const C = (s.story.crystal ??= {});
      C.machine = { x: 36.5, y: FLOOR + 0.5, z: 9 };
      C.wheel = { x: 21.5, y: FLOOR + 0.5, z: 5, hamster: true };
      s.items.push({ id: 9322, kind: "Ring_Der_Magie", at: at(s, 36, FLOOR), dx: 0.5, claim: 0 });
      (s.switches ??= []).push({ id: 9321, cls: "Brainmaschine_Schalter", at: at(s, 38, FLOOR), dx: 0.5, z: 9, on: false });
      s.story.triggers.push({ kind: "Trigger_Crystal_Brains_Erfindung", at: at(s, 30, FLOOR) });
      put(s, "Theater", 25);
      put(s, "Disco", 31);
      s.nextId = Math.max(s.nextId, 9323);
    },
    steps: [
      { at: 200, command: { c: "tell", gnomes: [1], act: "switch", x: 0, y: 0, target: 9321 } },
      { at: 500, command: { c: "tell", gnomes: [2], act: "pickup", x: 36, y: FLOOR, target: 9322 } },
    ],
    ticks: 900,
    check: (s) => {
      for (const seq of ["brains_erfindung_a_145", "brains_erfindung_b_146"]) if (!s.story.played.includes(seq)) return `${seq} not played`;
      const C = s.story.crystal!;
      if (!C.machine?.off) return "the machine runs on";
      if (s.story.played.includes("brains_hebel_b_148")) return "the Brains quarrel";
      // (Their giant hamster runs on in its wheel, nobody's foe: put_in_wheel.)
      if (!C.wheel?.hamster || C.wheel.broken || s.creatures.some((c) => c.kind === "Riesenhamster")) return "the giant hamster out of its wheel";
      return C.machine.stolen ? null : "the ring still on the machine";
    },
  },
  {
    id: "story:TitanicKolben",
    what: "Three of the sunken ship's pistons stamp in a row, each a second after the one before (Metallwelt.tcl TitanicKolben). A gnome sent to walk under them is squashed on the way: it loses health and lies there, and a piston that comes down on it again as it lies squashes it again (the script asks for no mercy).",
    stage: (s) => {
      s.story.pistons = [28, 32, 36].map((x) => ({ x: x + 0.5, y: FLOOR + 1, z: 11 }));
    },
    steps: [{ at: 5, command: { c: "tell", gnomes: [1], act: "walk", x: 38, y: FLOOR } }],
    ticks: 600,
    check: (s) => {
      const g = s.gnomes.find((x) => x.id === 1);
      return g && g.hp > 0.75 ? `not squashed (health ${g.hp.toFixed(2)})` : null;
    },
  },
  {
    id: "story:swf_118",
    what: "The Knockers' coal lies by its trigger (Trigger_Swf_118). A gnome sent to pick a piece up is told off (swf_118) and drops the errand; sent again, the Knockers are enemies from then on (Clantoenemy).",
    stage: (s) => {
      s.story.triggers.push({ kind: "Trigger_Swf_118", at: at(s, 28, FLOOR) });
      s.clans[1] = { name: "Knockers", controller: "ai", marks: [], known: ["Feuerstelle", "Zelt", "Grillpilz"] };
      for (const [id, x] of [[9121, 29], [9122, 30], [9123, 31]]) s.items.push({ id, kind: "Kohle", at: at(s, x, FLOOR), dx: 0.5, claim: 0 });
      s.nextId = Math.max(s.nextId, 9124);
    },
    steps: [
      { at: 80, command: { c: "tell", gnomes: [1], act: "pickup", x: 0, y: 0, target: 9121 } },
      { at: 500, command: { c: "tell", gnomes: [1], act: "pickup", x: 0, y: 0, target: 9122 } },
    ],
    ticks: 900,
    check: (s) => (!s.story.played.includes("swf_118") ? "not told off" : !s.players[0].war?.includes(CLAN0 + 1) ? "no enemies" : s.story.triggers.some((t) => t.kind === "Trigger_Swf_118") ? "the trigger stays" : null),
  },
  {
    id: "story:lava_flamer",
    what: "A flamethrower of the lava world stands on the camp's floor, its flames out to its right (FlammenwerferK, this one never pausing). A gnome sent past it walks through the flames: they take a little and set it alight; it burns 3 s (0.1 a second) and goes out by itself.",
    // (Turned to its right as the templates turn one blowing that way: roty 4.712.)
    stage: (s) => void placeLava(s, { cls: "FlammenwerferK", x: 24, y: FLOOR + 0.5, z: 12.5, rot: 4.712, flame: { dir: "right", on: -1, off: 0 } }),
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 34, y: FLOOR } }],
    ticks: 400,
    check: (s) => {
      const g = s.gnomes.find((x) => x.id === 1);
      if (!g) return "it burned to death";
      if (g.hp > 0.8) return `it never caught fire (${g.hp.toFixed(2)} left)`;
      return g.burning !== undefined ? "it burns on" : g.at % s.w < 30 ? "it never got past" : null;
    },
  },
  {
    id: "story:lava_door",
    what: "A lava door bars the camp's floor (Tuer_LavaK). A gnome told to open it goes to the door's side, kicks or presses it open; it stands open 3 s and shuts by itself. Sent on at once, the gnome gets through before it shuts. (With lava beside the door it would only shake its head.)",
    stage: (s) => {
      (s.doors ??= []).push({ id: 9401, cls: "Tuer_LavaK", at: at(s, 24, FLOOR), dx: 0.5, z: 7, rot: 0, open: false });
      s.nextId = Math.max(s.nextId, 9402);
    },
    steps: [
      { at: 1, command: { c: "tell", gnomes: [1], act: "open", x: 0, y: 0, target: 9401 } },
      { at: LAVA_DOOR_OPEN, command: { c: "tell", gnomes: [1], act: "walk", x: 34, y: FLOOR } },
    ],
    ticks: 400,
    check: (s) => {
      const g = s.gnomes.find((x) => x.id === 1)!;
      const d = s.doors!.find((x) => x.id === 9401)!;
      return d.open ? "it stands open" : g.at % s.w < 30 ? `the gnome never got through (at ${g.at % s.w})` : null;
    },
  },
  {
    id: "story:lava_riddle",
    what: "The cathedral's lava riddle under the camp (LavaControlerK), laid out as the cathedral's (lava_unq_4thring): four closed shafts eight apart, a pump at each foot pouring lava up to its level (A to D, left to right, start at 2 1 3 2), the controller right of them and its four arrows past it. A gnome presses the first of the riddle's buttons on the camp's floor: A goes down a level and C up one, their arrows show it and the lava in A sinks. Another turns the valve at the floor's end: every shaft sinks to the lowest level and the buttons are dead.",
    stage: (s) => {
      // (The camp's cave is shut and its mushrooms gone: the shafts run down through it.)
      for (let y = 19; y <= 21; y++) for (let x = 12; x <= 29; x++) s.tiles[at(s, x, y)] = TILE.EARTH;
      s.mushrooms = s.mushrooms.filter((m) => Math.floor(m.at / s.w) < 19 || Math.floor(m.at / s.w) > 21);
      // Eight apart as the cathedral's pumps: a pump's stoppers reach five to each side (LavaStopperK set_fstopper
      // {-5 0} {5 0}), so nearer shafts would each be capped by their neighbours' too.
      for (const x of RIDDLE_SHAFTS) for (let y = FLOOR + 2; y <= 30; y++) s.tiles[at(s, x, y)] = TILE.OPEN;
      // The camp's floor on past its end for the arrows (the cathedral's are right of its controller).
      for (let y = 0; y <= FLOOR; y++) for (let x = 40; x <= 44; x++) s.tiles[at(s, x, y)] = TILE.OPEN;
      placeLava(s, { cls: "LavaControlerK", x: 39.5, y: FLOOR - 1 });
      for (const x of [...RIDDLE_SHAFTS].reverse()) placeLava(s, { cls: "LavaPumpeK", x: x + 0.5, y: 31 });
      for (const x of [41, 42, 43, 44]) placeLava(s, { cls: "Lava_DisplayK", x, y: FLOOR - 2, z: 5 });
      for (const [k, x] of [[1, 26], [6, 37]]) (s.switches ??= []).push({ id: 9410 + k, cls: `Schalter_knopf_lava_${k}`, at: at(s, x, FLOOR), dx: 0.5, on: false });
      s.nextId = Math.max(s.nextId, 9420);
      // (The cathedral lies in its fog lifters' light, Trigger_Fog_Remover_Kathedrale: one up each shaft here.)
      for (const x of RIDDLE_SHAFTS) fogRemover(s, x + 0.5, 21.5, 12, 12);
    },
    steps: [
      { at: 200, command: { c: "tell", gnomes: [1], act: "switch", x: 0, y: 0, target: 9411 } },
      { at: 700, command: { c: "tell", gnomes: [2], act: "switch", x: 0, y: 0, target: 9416 } },
    ],
    ticks: 1500,
    check: (s) => {
      const L = s.story.lava;
      const r = L?.riddle;
      if (!r?.pumps) return "the riddle never found its pumps";
      if (r.pumps.map((k) => L!.pumps![k].x - 0.5).join() !== RIDDLE_SHAFTS.join()) return `pumps A to D at ${r.pumps.map((k) => L!.pumps![k].x)}`;
      if (r.levels.join() !== "1,1,4,2") return `levels ${r.levels.join()} (the button: 1,1,4,2)`;
      if (!r.off) return "the valve never shut it down";
      const low = r.pumps.map((k) => L!.pumps![k].height);
      if (low.some((h) => h !== 1.5)) return `heights ${low.join()}`;
      // Down to the lowest level everywhere: the lava stands in the two rows over each pump, nothing higher.
      for (const x of RIDDLE_SHAFTS) {
        const wet = s.water?.cells[at(s, x, 30)] ?? 0;
        const over = s.water?.cells[at(s, x, 26)] ?? 0;
        if (wet < 0.5 || over > 0.05) return `shaft ${x}: ${wet.toFixed(2)} at its foot, ${over.toFixed(2)} at row 26`;
      }
      return null;
    },
  },
  {
    id: "story:lav_175",
    what: "The dragon mother's cave (Trigger_Lava_170, 175): she sits at the camp's right end, her baby strays at its left. A gnome near her cave's mouth meets her (lav_170: the hammer's stone at its place); one that comes to her with the baby about gives it back (lav_175): the baby by her side, she the colony's friend (her boxes gone), her fire melting the hammer out of its stone.",
    stage: (s) => {
      placeObjects(s, [
        { cls: "Drache", x: 35.5, y: FLOOR + 0.95, z: 7, rot: 1.57, mama: true },
        { cls: "Drachenbaby", x: 9.5, y: FLOOR + 0.95, z: 7 },
        { cls: "Info_Pos_ZwergTmp", x: 39.5, y: FLOOR + 0.5, z: 1 },
        { cls: "Trigger_Lava_170", x: 20.5, y: FLOOR + 0.5 },
        { cls: "Trigger_Lava_175_220_Drachenbaby", x: 28.5, y: FLOOR + 0.5 },
      ] as never);
    },
    steps: [{ at: 30, command: { c: "tell", gnomes: [1], act: "walk", x: 27, y: FLOOR } }],
    ticks: 300,
    check: (s) => {
      const played = s.story.played.filter((q) => q.startsWith("lav_")).join();
      if (played !== "lav_170,lav_175") return `played ${played || "nothing"}`;
      if (s.story.lava?.mother !== "ally") return "she is no friend";
      return s.items.some((i) => i.kind === "GleipnirHammer") && !s.story.lava.stone ? null : "the hammer is still in its stone";
    },
  },
  {
    id: "story:lav_177",
    what: "The Vampires' settlement (Trigger_lav_177): two of them wait in their stand-ins at the camp's right end. A gnome that comes to the trigger meets them (lav_177): they come out, their clan plays and is at war with the colony.",
    stage: (s) => {
      const seat = clanOf(s, 4);
      (s.story.waiting ??= []).push({ owner: seat, at: at(s, 36, FLOOR), dx: 0.5, female: false }, { owner: seat, at: at(s, 38, FLOOR), dx: 0.5, female: true });
      placeObjects(s, [{ cls: "Trigger_lav_177", x: 26.5, y: FLOOR + 0.5 }] as never);
    },
    steps: [{ at: 10, command: { c: "tell", gnomes: [1], act: "walk", x: 26, y: FLOOR } }],
    ticks: 150,
    check: (s) => {
      const seat = clanOf(s, 4);
      if (!s.story.played.includes("lav_177")) return "never met";
      const n = s.gnomes.filter((g) => g.owner === seat).length + s.gnomes.filter((g) => g.owner === seat && g.hp <= 0).length;
      return n < 1 ? "no Vampire came out" : atWar(s, seat, 0) ? null : "not at war";
    },
  },
  {
    id: "story:lav_200",
    what: "The anvil (Amboss) at the camp's right with its lava (LavaReady), the six rings and the hammer lying by it, a trolls' door past it. A gnome sent to the anvil works it from two to its left: Gleipnir is forged (lav_200) and is the gnome's, the rings and the hammer are gone, the trolls' door stands open for good.",
    stage: (s) => {
      s.nextId = Math.max(s.nextId, 9501);
      placeLava(s, { cls: "Amboss", x: 30.5, y: FLOOR + 0.5, z: 4 });
      s.story.lava!.anvil!.ready = true;
      for (const [k, kind] of (["Ring_Des_Lebens", "Ring_Der_Magie", "Ring_Des_Wassers", "Ring_Des_Feuers", "Ring_Der_Erde", "Ring_Der_Luft", "GleipnirHammer"] as const).entries()) addItem(s, kind, at(s, 31 + (k % 3), FLOOR), 0.2 + 0.2 * Math.floor(k / 3));
      (s.doors ??= []).push({ id: 9510, cls: "Tuer_kaserne", at: at(s, 37, FLOOR), dx: 0.5, z: 7, rot: 0, open: false });
      s.nextId = Math.max(s.nextId, 9520);
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "switch", x: 0, y: 0, target: 9501 } }],
    ticks: 400,
    check: (s) => {
      if (!s.story.played.includes("lav_200")) return `played ${s.story.played.join() || "nothing"}`;
      if (!s.gnomes.some((g) => g.inv.some((i) => i.kind === "Gleipnir"))) return "no gnome has Gleipnir";
      if (s.items.some((i) => i.kind.startsWith("Ring_") || i.kind === "GleipnirHammer")) return "the rings are still there";
      return s.doors!.find((d) => d.id === 9510)!.open ? null : "the trolls' door is shut";
    },
  },
  {
    id: "story:lav_253",
    what: "The door to Fenris's hall (Trigger_Lava_250) at the camp's right, Gleipnir lying at the camp's left end. A gnome walking at the door without it is put back ten to its left and warned (lav_250); another picks Gleipnir up and comes to the door with it (lav_253): from then on the way is open, for the first one too.",
    stage: (s) => {
      placeObjects(s, [{ cls: "Trigger_Lava_250", x: 30.5, y: FLOOR + 0.5 }] as never);
      s.nextId = Math.max(s.nextId, 9651);
      addItem(s, "Gleipnir", at(s, 9, FLOOR), 0.5);
    },
    steps: [
      { at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 36, y: FLOOR } },
      { at: 150, command: { c: "tell", gnomes: [2], act: "pickup", x: 9, y: FLOOR, target: 9651 } },
      { at: 400, command: { c: "tell", gnomes: [2], act: "walk", x: 36, y: FLOOR } },
      { at: 560, command: { c: "tell", gnomes: [1], act: "walk", x: 36, y: FLOOR } },
    ],
    ticks: 800,
    check: (s) => {
      // (Put back, a gnome may wander at the door again before the second is sent: warned again, lav_251.)
      const played = s.story.played.filter((q) => q.startsWith("lav_"));
      if (played[0] !== "lav_250" || played[played.length - 1] !== "lav_253") return `played ${played.join() || "nothing"}`;
      const behind = s.gnomes.filter((g) => (g.id === 1 || g.id === 2) && g.at % s.w < 34);
      return behind.length ? `gnome ${behind[0].id} at ${behind[0].at % s.w}` : null;
    },
  },
  {
    id: "story:lav_300",
    what: "The Ring of Fire lies in its cave (Trigger_Lava_300_Feuerring). A gnome picks it up and carries it off: taken more than five from where it lay, lav_300 plays (and Fenris, where he is, is told).",
    stage: (s) => {
      placeObjects(s, [{ cls: "Trigger_Lava_300_Feuerring", x: 22.5, y: FLOOR + 0.5 }] as never);
      s.nextId = Math.max(s.nextId, 9601);
      addItem(s, "Ring_Des_Feuers", at(s, 22, FLOOR), 0.5);
    },
    steps: [
      { at: 20, command: { c: "tell", gnomes: [1], act: "pickup", x: 22, y: FLOOR, target: 9601 } },
      { at: 150, command: { c: "tell", gnomes: [1], act: "walk", x: 34, y: FLOOR } },
    ],
    ticks: 350,
    check: (s) => (s.story.played.includes("lav_300") ? null : s.gnomes.some((g) => g.inv.some((i) => i.kind === "Ring_Des_Feuers")) ? "carried off, but lav_300 never played" : "never picked up"),
  },
  {
    id: "story:fenris_43a",
    what: "Two of Fenris's throne rooms (lava_unq_fenris_001: his figure Fenris_001 sitting on its Trigger_Fenris_43a; stand-ins on the camp's floor, one at its right, one at its far left). A gnome kicks open the trolls' treasure chest and the ring of life comes out (Trigger_RingCheck): the throne room nearer the chest wakes (activate_the_other), the fog over it lifts for good and Fenris hears of it (fenris_43a). The other one sleeps on.",
    stage: (s) => {
      s.story.quests.push("QL_Find_Ring_of_Life");
      s.barrels.push({ id: 9111, kind: "Schatzkiste", at: at(s, 24, FLOOR), dx: 0.5, contents: [{ kind: "Ring_Des_Lebens" }], open: -1, opener: 0, emptied: 0 });
      s.story.triggers.push({ kind: "Trigger_RingCheck", at: at(s, 24, FLOOR) });
      s.nextId = Math.max(s.nextId, 9112);
      placeObjects(s, [36.6, 4.6].flatMap((x) => [{ cls: "Fenris_001", x, y: FLOOR + 0.54, z: 8.9, rot: 1.47 }, { cls: "Trigger_Fenris_43a", x, y: FLOOR + 0.54, z: 8.9, rot: 1.47 }]) as never);
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "open", x: 0, y: 0, target: 9111 } }],
    ticks: 900,
    check: (s) => {
      if (!s.story.played.includes("fenris_43a")) return s.story.done?.includes("QL_Find_Ring_of_Life") ? "the ring found, Fenris not told" : "the ring not found";
      const left = s.story.triggers.filter((t) => t.kind === "Trigger_Fenris_43a");
      if (left.length !== 1 || left[0].at % s.w !== 4 || left[0].awake) return "not the nearer throne room told, the other asleep";
      return s.story.fog?.some((f) => Math.abs(f.x - 36.6) < 1 && f.sx === 30 && f.until > s.tick + 1e6) ? null : "its fog not lifted for good";
    },
  },
  {
    id: "story:fenris_131a",
    what: "Fenris's throne in the water (lava_unq_fenris_002, a stand-in: his figure Fenris_002 on its Trigger_Fenris_131a at the camp's right). The octopus's chest gives the Ring of Water to the gnome by it (swf_131); its last lines wake Fenris's trigger, and once its scene is over Fenris hears of it (fenris_131a), the fog over his hall lifted for good.",
    stage: (s) => {
      s.story.triggers.push({ kind: "Trigger_swf_131_exkrake", at: s.gnomes[0].at });
      placeObjects(s, [{ cls: "Fenris_002", x: 40.65, y: FLOOR + 0.14, z: -0.3, rot: 0 }, { cls: "Trigger_Fenris_131a", x: 40.65, y: FLOOR + 0.14, z: -0.3, rot: 0 }] as never);
    },
    // (The chest's scene, the first, clicked away: Fenris's waits for it.)
    steps: [{ at: 100, command: { c: "sceneEnd", n: 1 } }],
    ticks: 200,
    check: (s) => {
      const played = s.story.played.filter((q) => q === "swf_131" || q === "fenris_131a").join();
      if (played !== "swf_131,fenris_131a") return `played ${played || "nothing"}`;
      if ((s.scenes?.on.find((x) => x.seq === "fenris_131a")?.at ?? 0) < 100) return "Fenris told before the chest's scene was over";
      return owned(s, "Ring_Des_Wassers") === 1 && s.story.fog?.some((f) => f.sx === 100 && f.until > s.tick + 1e6) ? null : "no ring, or the hall's fog not lifted";
    },
  },
  {
    id: "story:fenris_135a",
    what: "Fenris's lava bath (lava_unq_fenris_003, a stand-in: his figure Fenris_003 on its Trigger_Fenris_135a at the camp's right). A gnome comes to the crystal world's old castle (Trigger_Crystal_Burg_entdeckt, kri_135); once its scene is over Fenris in his bath hears of it (fenris_135a), the fog over his hall lifted for good.",
    stage: (s) => {
      s.story.triggers.push({ kind: "Trigger_Crystal_Burg_entdeckt", at: s.gnomes[0].at });
      placeObjects(s, [{ cls: "Fenris_003", x: 40.03, y: FLOOR + 0.38, z: 8.4, rot: 5 }, { cls: "Trigger_Fenris_135a", x: 40.03, y: FLOOR + 0.38, z: 8.4, rot: 5 }] as never);
    },
    steps: [{ at: 100, command: { c: "sceneEnd", n: 1 } }],
    ticks: 200,
    check: (s) => {
      const played = s.story.played.filter((q) => q === "kri_135" || q === "fenris_135a").join();
      if (played !== "kri_135,fenris_135a") return `played ${played || "nothing"}`;
      if ((s.scenes?.on.find((x) => x.seq === "fenris_135a")?.at ?? 0) < 100) return "Fenris told before the castle's scene was over";
      return s.story.fog?.some((f) => f.sx === 50 && f.until > s.tick + 1e6) ? null : "the hall's fog not lifted";
    },
  },
  {
    id: "story:fenris_144a",
    what: "Two of Fenris's throne rooms with his map (lava_unq_fenris_001: Fenris_001 on its Trigger_Fenris_144a; stand-ins, one near the Brains' machine, one at the camp's far left). A gnome takes the Ring of Magic off the Brains' machine while it runs: the wheel bursts and the giant hamster is loose (brains_hebel_b_148), and once that is over Fenris at his map nearer the machine hears of it (fenris_144a, loese_fenris_aus). The other sleeps on.",
    stage: (s) => {
      const C = (s.story.crystal ??= {});
      C.machine = { x: 36.5, y: FLOOR + 0.5, z: 9 };
      C.wheel = { x: 21.5, y: FLOOR + 0.5, z: 5, hamster: true };
      s.items.push({ id: 9322, kind: "Ring_Der_Magie", at: at(s, 36, FLOOR), dx: 0.5, claim: 0 });
      s.nextId = Math.max(s.nextId, 9323);
      placeObjects(s, [44.6, 4.6].flatMap((x) => [{ cls: "Fenris_001", x, y: FLOOR + 0.54, z: 8.9, rot: 1.57 }, { cls: "Trigger_Fenris_144a", x, y: FLOOR + 0.54, z: 8.9, rot: 1.57 }]) as never);
    },
    steps: [
      { at: 1, command: { c: "tell", gnomes: [2], act: "walk", x: 33, y: FLOOR } },
      { at: 150, command: { c: "tell", gnomes: [2], act: "pickup", x: 36, y: FLOOR, target: 9322 } },
      // (The machine's scene, the first, clicked away: Fenris's waits for it.)
      { at: 600, command: { c: "sceneEnd", n: 1 } },
    ],
    ticks: 700,
    check: (s) => {
      const played = s.story.played.filter((q) => q === "brains_hebel_b_148" || q === "fenris_144a").join();
      if (played !== "brains_hebel_b_148,fenris_144a") return `played ${played || "nothing"}`;
      if (!s.creatures.some((c) => c.kind === "Riesenhamster")) return "the giant hamster still in its wheel";
      const left = s.story.triggers.filter((t) => t.kind === "Trigger_Fenris_144a");
      return left.length === 1 && left[0].at % s.w === 4 && !left[0].awake ? null : "not the nearer throne room told, the other asleep";
    },
  },
  {
    id: "creature:Fenris",
    what: "Fenris on his throne at the camp's right (fenris.tcl), six gnomes at its left. Seen, he gets up and comes at them, a blow every ten seconds knocking down all near him. The clan sent at him (attack, nobody selected) strikes at his feet, the only things of him to strike; both beaten, he falls to his knees and roars; then all six sent at him climb on, one to each of his six grips, and he is beaten (fenris_400a): gone, and after the colony's party (lav_450) the dimension gate stands open.",
    stage: (s) => {
      s.nextId = Math.max(s.nextId, 9700);
      addGnome(s, 0, at(s, 19, FLOOR), 0.5);
      placeObjects(s, [{ cls: "Fenris", x: 34.5, y: FLOOR + 0.5, z: 7, rot: 1.64 }] as never);
    },
    steps: [
      { at: FENRIS_UP, command: { c: "attack", creature: 9701 } },
      { at: FENRIS_KNEE, command: { c: "tell", gnomes: [1, 2, 3, 4, 5, 9700], act: "attack", x: 0, y: 0, target: 9701 } },
      // (His scene, the first this one plays, clicked away.)
      { at: FENRIS_KNEE + 60, command: { c: "sceneEnd", n: 1 } },
    ],
    ticks: FENRIS_KNEE + 200,
    check: (s) => {
      const played = s.story.played.filter((q) => q.startsWith("fenris_") || q.startsWith("lav_")).join();
      if (played !== "fenris_400a,lav_450") return `played ${played || "nothing"}; he is ${s.story.lava?.hall?.mode ?? "not there"}`;
      if (s.creatures.some((c) => c.kind === "Fenris" || c.kind === "FenrisFuss")) return "he is still there";
      return s.story.lava?.gate && s.switches?.some((w) => w.id === s.story.lava!.gate!.sw) ? null : "no dimension gate";
    },
  },
  {
    id: "story:Lorenbahn",
    what: "The Knockers' steam cart stands before its last point (Lorenbahn.tcl, position x9). A gnome pulls a lever: the cart is the player's to set; the fourth point is set to turn off, the power lever pulled: the cart leaves its circle, burns down its last stretch, wrecks at the end of the line and spills its wagons' coal; the riddle is solved (Lorenbahn_geloest).",
    stage: (s) => {
      const y = FLOOR + 1;
      const row = (x: number): number[] => [x, y, 11, Math.PI, 0, 0, 0];
      s.catalog = { v: 1, filter: [], pieces: [], temps: [], groups: {}, lore: { init_start: [1, row(22), row(25)], x9_q: [1, row(26)], to_s: [1, row(27)], s_final1: [1, row(28)], final1_end: [1, row(29), row(30)] } };
      s.lore = { origin: [[0, 0], [0, 0], [0, 0], [0, 0]], home: [25, y, 11], wagons: 3, signals: [null, null, null, [27, y, 14]], pos: "x9", sw: [0, 0, 0, 0], power: false, legs: ["init_start"], prev: [], d: 3, v: 0, moving: false };
      (s.switches ??= []).push({ id: 9111, cls: "Schalter_hebel_lore_4", at: at(s, 20, FLOOR), dx: 0.5, z: 11, on: false }, { id: 9112, cls: "Schalter_hebel_lore_power", at: at(s, 21, FLOOR), dx: 0.5, z: 11, on: false });
      s.nextId = Math.max(s.nextId, 9113);
    },
    steps: [
      { at: 1, command: { c: "tell", gnomes: [1], act: "switch", x: 0, y: 0, target: 9111 } },
      { at: 200, command: { c: "lore", point: 4, turn: true } },
      { at: 210, command: { c: "tell", gnomes: [1], act: "switch", x: 0, y: 0, target: 9112 } },
    ],
    ticks: 700,
    check: (s) => {
      const l = s.lore!;
      if (!l.known) return "the lever didn't bring the cart up";
      if (!l.wrecked || !l.crashed) return `the cart at ${l.pos}`;
      if (s.items.filter((i) => i.kind === "Kohle").length < 30) return "no coal spilled";
      return s.story.events?.includes("Lorenbahn_geloest") ? null : "not solved";
    },
  },
  {
    id: "story:ZweiterKontakt",
    what: "A gnome comes to the Peacers' village (ZweiterKontakt): the clan wakes and its economy plans from then on (std_ai.tcl economy_ai: what to build, and every 172 ticks where to dig; the dig plan itself is proven in the tests, clandig.ts).",
    stage: (s) => {
      s.story.triggers.push({ kind: "Trigger_SecondContact", at: at(s, 26, FLOOR) });
      s.clans.push({ name: "Voodoo", controller: "ai", marks: [], known: ["Feuerstelle", "Zelt", "Grillpilz"] });
      s.buildings.push({ id: s.nextId++, owner: CLAN0, kind: "Feuerstelle", x: 34, y: FLOOR, w: 2, built: true, progress: 0, box: 0, pack: false, have: {}, slots: {}, order: null, work: 0, worker: 0, sleeper: 0 });
      for (const x of [33, 36]) addGnome(s, CLAN0, at(s, x, FLOOR));
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 26, y: FLOOR } }],
    ticks: 1200,
    check: (s) => (!s.story.played.includes("ZweiterKontakt") ? "not met" : !s.clans[0]?.active ? "the clan sleeps" : !s.clans[0].ai?.dig ? "the clan plans nothing" : null),
  },
  {
    id: "story:urw_22",
    what: "A gnome with six hamsters comes to the hermit: he asks for them (urw_22), takes them (urw_23b) and gives his map; the quest is done.",
    stage: (s) => {
      s.story.triggers.push({ kind: "Trigger_Einsiedler_1", at: at(s, 24, FLOOR) }, { kind: "Trigger_Einsiedler_2", at: at(s, 28, FLOOR) });
      s.gnomes[0].inv.push(...Array.from({ length: 6 }, () => ({ id: s.nextId++, kind: "Hamster" as const })));
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 28, y: FLOOR } }],
    ticks: 900,
    check: (s) =>
      !s.story.played.includes("urw_22") ? "not asked" : !s.story.done?.includes("QL_Bring_Hamsters") ? "the hamsters not taken" : !s.gnomes.some((g) => g.inv.some((i) => i.kind === "Karte")) ? "no map" : null,
  },
  {
    id: "story:urw_6a",
    what: "A quarter of an hour in, the elf comes back and tells of the Gleipnir's six rings (urw_6a).",
    stage: (s) => void s.story.triggers.push({ kind: "Trigger_Gleipnir", at: at(s, 20, FLOOR) }),
    steps: [],
    ticks: 9100,
    check: (s) => (s.story.played.includes("urw_6a") ? null : "not told"),
  },
  {
    id: "item:Grillhamster",
    what: "The fireplace grills a hamster, two portions from one.",
    stage: (s) => {
      put(s, "Feuerstelle", 12);
      know(s, "Grillhamster");
      s.items = s.items.filter((i) => i.kind !== "Grillpilz" && i.kind !== "Pilzhut");
      lay(s, "Hamster", 1, 16);
    },
    steps: [],
    ticks: 1200,
    check: (s) => (owned(s, "Grillhamster") >= 2 ? null : `${owned(s, "Grillhamster")} grilled`),
  },
  {
    id: "action:ladderLengths",
    what: "Ladders in shafts of three lengths, each standing and planned: three tiles (shorter than the shortest ladder), eleven, and as deep as the level goes (longer than a ladder reaches).",
    stage: (s) => {
      const deep = Math.min(s.h - 3, FLOOR + 30);
      fogRemover(s, 27.5, 20.5, 40, 40);
      let id = 9100;
      for (const [x, bottom, built] of [[16, FLOOR + 3, true], [20, FLOOR + 3, false], [24, SHAFT, true], [28, SHAFT, false], [32, deep, true], [36, deep, false]] as [number, number, boolean][]) {
        for (let y = FLOOR + 1; y <= bottom; y++) for (const c of [x, x + 1]) s.tiles[at(s, c, y)] = TILE.OPEN;
        const boxId = built ? 0 : id++;
        if (boxId) s.items.push({ id: boxId, kind: "Kiste", at: at(s, 8, FLOOR), dx: 0.5, claim: 0, holds: "Leiter", owner: 0 }), (s.nextId = Math.max(s.nextId, boxId + 1));
        s.buildings.push({ id: s.nextId++, owner: 0, kind: "Leiter", x, y: bottom, w: 1, built, progress: 0, box: boxId, pack: false, have: {}, slots: {}, order: null, work: 0, worker: 0, sleeper: 0 });
      }
    },
    steps: [],
    ticks: 3000,
    check: (s) => {
      const n = s.buildings.filter((b) => b.kind === "Leiter" && b.built).length;
      return n === 6 ? null : `${n} of 6 ladders stand`;
    },
  },
  // ---- the crystal world's workshops (their moves: workplan.ts, from each one's script) ----------------------------
  {
    id: "building:Schleiferei",
    what: "At a grinding shop with a steam engine in reach two lumps of crystal ore become two crystals: each fetched, the machine switched on at its button, the piece planed against its wheel in a shower of sparks, the machine switched off again; the engine gives its energy for each job.",
    stage: (s) => {
      know(s, "Kristall");
      put(s, "Schleiferei", 8);
      put(s, "Dampfmaschine", 22);
      lay(s, "Kristallerz", 2, 14);
      for (const g of s.gnomes) g.xp.Metall = 0.3;
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Kristall", count: 2 } }],
    ticks: 1100,
    check: (s) => {
      const e = s.buildings.find((b) => b.kind === "Dampfmaschine")!;
      if ((e.energy ?? 2000) > 1940) return `the engine gave ${2000 - (e.energy ?? 2000)}`;
      return owned(s, "Kristall") === 2 ? null : `${owned(s, "Kristall")} crystals`;
    },
  },
  {
    id: "item:Kristall",
    what: "Crystal is ground from crystal ore at the grinding shop, one from each lump, and is what the crystal world builds with: a lump ground takes the longer the less the grinder knows of metals.",
    stage: (s) => {
      know(s, "Kristall");
      put(s, "Schleiferei", 8);
      put(s, "Dampfmaschine", 22);
      lay(s, "Kristallerz", 1, 14);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Kristall", count: 1 } }],
    ticks: 600,
    check: (s) => (owned(s, "Kristall") === 1 && !owned(s, "Kristallerz") ? null : `${owned(s, "Kristall")} crystals, ${owned(s, "Kristallerz")} ore left`),
  },
  {
    id: "building:Kristallschmiede",
    what: "At a crystal smithy with a steam engine in reach a crystal door is made into its box: for each piece its button is pressed, the crane lowers outside, lifts the piece in and sets it down inside, the machine pounds it in steam and sparks, the crane swings out, and the piece is taken up and put into the box.",
    stage: (s) => {
      know(s, "Kristalltuer");
      put(s, "Kristallschmiede", 6);
      put(s, "Dampfmaschine", 24);
      lay(s, "Eisen", 1, 17);
      lay(s, "Kristall", 3, 18);
      for (const g of s.gnomes) g.xp.Metall = 0.3;
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Kristalltuer", count: 1 } }],
    ticks: 1800,
    check: (s) => (s.items.some((i) => i.kind === "Kiste" && i.holds === "Kristalltuer") ? null : `no crystal door's box; crystals ${owned(s, "Kristall")}`),
  },
  {
    id: "item:Kristallstrahl",
    what: "A digger with the crystal beam drill in its pockets beams out a block of earth eight tiles off from where it stands, never walking to it: every beam takes its tile (a master's in under a second), the beam drawn from the drill to the tile.",
    stage: (s) => {
      for (const x of [22, 23]) for (const y of [FLOOR - 1, FLOOR]) s.tiles[at(s, x, y)] = TILE.EARTH;
      const g = s.gnomes[0];
      g.inv.push({ id: s.nextId++, kind: "Kristallstrahl" });
      g.xp.Stein = 0.95;
      for (const o of s.gnomes.slice(1)) o.auto = false;
    },
    steps: [{ at: 1, command: { c: "dig", x: 22, y: FLOOR - 1, w: 2, h: 2 } }],
    // (Its hat first, 3 s; then the four beams, under a second each. Done, it goes on to other work.)
    ticks: 90,
    check: (s) => {
      const g = s.gnomes[0];
      return dug(s, [[22, FLOOR - 1], [23, FLOOR - 1], [22, FLOOR], [23, FLOOR]]) ?? (g.at % s.w > 16 ? `the digger walked to ${g.at % s.w}` : null);
    },
  },
  {
    id: "building:Leiter_Kristall",
    what: "At a crystal smithy with a steam engine in reach a crystal is craned in, pounded and packed into a crystal ladder's box.",
    stage: (s) => {
      know(s, "Leiter_Kristall");
      put(s, "Kristallschmiede", 6);
      put(s, "Dampfmaschine", 24);
      lay(s, "Kristall", 1, 18);
      for (const g of s.gnomes) g.xp.Stein = 0.4;
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Leiter_Kristall", count: 1 } }],
    ticks: 1200,
    check: (s) => (s.items.some((i) => i.kind === "Kiste" && i.holds === "Leiter_Kristall") ? null : `no crystal ladder's box; crystals ${owned(s, "Kristall")}`),
  },
  {
    id: "building:SteinfalleMedusa",
    what: "A Medusa trap hangs on the back wall of the cave under the camp; a troll walking home past it is touched and turned to stone where it stands, and stands there in its stone skin for half a minute.",
    stage: (s) => {
      // In the cave (rows 19-21, x 12-29), under ground as the trap wants it, seen.
      s.buildings.push({ id: s.nextId++, owner: 0, kind: "SteinfalleMedusa", x: 20, y: SHAFT, w: 1, built: true, progress: 0, box: 0, pack: false, have: {}, slots: {}, order: null, work: 0, worker: 0, sleeper: 0 });
      fogRemover(s, 20.5, SHAFT - 0.5, 20, 8);
      const t = addCreature(s, "Troll", at(s, 27, SHAFT));
      t.home = at(s, 13, SHAFT);
      t.path = [];
    },
    steps: [],
    ticks: 600,
    check: (s) => {
      const trap = s.buildings.find((b) => b.kind === "SteinfalleMedusa");
      const troll = s.creatures.find((c) => c.kind === "Troll");
      if (trap?.snap === undefined) return "it never snapped";
      return troll?.trapped?.how === "petrify" && troll.hp < 1 ? null : `the troll is ${troll ? (troll.trapped?.how ?? "free") : "gone"}`;
    },
  },
  {
    id: "building:Kristallaufzug",
    what: "A crystal elevator's box set up at the head of a shaft: its drive hangs over the shaft, its cabin is at a gnome's floor at once and takes it down ten tiles in a tick.",
    stage: (s) => {
      for (let x = 34; x <= 38; x++) s.tiles[at(s, x, FLOOR - 2)] = TILE.EARTH;
      for (let y = FLOOR + 1; y <= FLOOR + 10; y++) s.tiles[at(s, 36, y)] = TILE.OPEN;
      for (let x = 37; x <= 40; x++) s.tiles[at(s, x, FLOOR + 10)] = TILE.OPEN;
      box(s, "Kristallaufzug", 14, 9210);
    },
    steps: [
      { at: 1, command: { c: "tell", gnomes: [1], act: "pickup", x: 14, y: FLOOR, target: 9210 } },
      { at: 150, command: { c: "tell", gnomes: [1], act: "walk", x: 34, y: FLOOR } },
      { at: 450, command: { c: "unpack", item: 9210, x: 36, y: FLOOR } },
      { at: 1200, command: { c: "tell", gnomes: [2], act: "walk", x: 39, y: FLOOR + 10 } },
    ],
    ticks: 1500,
    check: (s) => {
      const b = s.buildings.find((x) => x.kind === "Kristallaufzug");
      if (!b?.built) return `the drive is ${b ? "not set up" : "not placed"}`;
      const lift = s.elevators?.find((e) => e.building === b.id);
      if (!lift?.beam) return lift ? "its cabin is a slow one" : "no cabin";
      const g = s.gnomes.find((x) => x.id === 2)!;
      if (Math.floor(g.at / s.w) !== FLOOR + 10) return `the gnome is at ${g.at % s.w},${Math.floor(g.at / s.w)}`;
      return lift.cab === FLOOR + 10 ? null : `the cabin is at ${lift.cab}`;
    },
  },
  {
    id: "building:Kristalltuer",
    what: "A crystal door across a tunnel, on automatic: a gnome of the camp walks out through it, the door swinging open away from it and shut again behind it.",
    stage: (s) => {
      for (let y = 0; y < FLOOR - 1; y++) for (const x of [23, 24, 25]) s.tiles[at(s, x, y)] = TILE.GRANITE;
      put(s, "Kristalltuer", 24);
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "walk", x: 30, y: FLOOR } }],
    ticks: 300,
    check: (s) => {
      const g = s.gnomes.find((x) => x.id === 1)!;
      return g.at % s.w > 26 ? null : `the gnome is at ${g.at % s.w}`;
    },
  },
  {
    id: "building:Reaktor",
    what: "A reactor down to 3000 of its 4000 asks for crystals by itself; a gnome feeds it two, each put in on the floor and the lever thrown, and it is full again (500 a crystal).",
    stage: (s) => {
      know(s, "Energie___");
      put(s, "Reaktor", 8);
      s.buildings.at(-1)!.energy = 3000;
      lay(s, "Kristall", 2, 15);
    },
    steps: [],
    ticks: 900,
    check: (s) => {
      const r = s.buildings.find((b) => b.kind === "Reaktor")!;
      return (r.energy ?? 0) >= 4000 && !owned(s, "Kristall") ? null : `the reactor holds ${r.energy}, ${owned(s, "Kristall")} crystals left`;
    },
  },
  {
    id: "building:Waffenfabrik",
    what: "At a weapon factory with a reactor in reach a rifle is made: the stem, three bars of iron and two lumps of coal fed in at its top, the machine switched on at a panel and minded (looked over, buttons pressed, a kick, a dropped bowl) the longer the less the worker knows, switched off, the rifle taken out at the top; the reactor gives its energy.",
    stage: (s) => {
      know(s, "Buechse");
      put(s, "Waffenfabrik", 8);
      put(s, "Reaktor", 24);
      lay(s, "Pilzstamm", 1, 16);
      lay(s, "Eisen", 3, 17);
      lay(s, "Kohle", 2, 19);
      for (const g of s.gnomes) (g.xp.Metall = 0.4), (g.xp.Kampf = 0.3);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Buechse", count: 1 } }],
    ticks: 1300,
    check: (s) => {
      const r = s.buildings.find((b) => b.kind === "Reaktor")!;
      if ((r.energy ?? 4000) >= 4000) return "the reactor gave nothing";
      return owned(s, "Buechse") === 1 ? null : `${owned(s, "Buechse")} rifles`;
    },
  },
  {
    id: "item:Buechse",
    what: "The rifle is made at the weapon factory from a stem, three bars of iron and two lumps of coal, by a gnome that knows metals well.",
    stage: (s) => {
      know(s, "Buechse");
      put(s, "Waffenfabrik", 8);
      put(s, "Reaktor", 24);
      lay(s, "Pilzstamm", 1, 16);
      lay(s, "Eisen", 3, 17);
      lay(s, "Kohle", 2, 19);
      for (const g of s.gnomes) (g.xp.Metall = 0.9), (g.xp.Kampf = 0.9);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Buechse", count: 1 } }],
    ticks: 1200,
    check: (s) => (owned(s, "Buechse") === 1 ? null : `${owned(s, "Buechse")} rifles`),
  },
  {
    id: "item:Lichtschwert",
    what: "The light sword is made at the weapon factory from four crystals and a bar of iron.",
    stage: (s) => {
      know(s, "Lichtschwert");
      put(s, "Waffenfabrik", 8);
      put(s, "Reaktor", 24);
      lay(s, "Kristall", 4, 16);
      lay(s, "Eisen", 1, 19);
      for (const g of s.gnomes) (g.xp.Metall = 0.5), (g.xp.Kampf = 0.5);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Lichtschwert", count: 1 } }],
    ticks: 1300,
    check: (s) => (owned(s, "Lichtschwert") === 1 ? null : `${owned(s, "Lichtschwert")} light swords`),
  },
  {
    id: "item:Kristallschild",
    what: "The crystal shield is made at the weapon factory from three crystals and two gold.",
    stage: (s) => {
      know(s, "Kristallschild");
      put(s, "Waffenfabrik", 8);
      put(s, "Reaktor", 24);
      lay(s, "Kristall", 3, 16);
      lay(s, "Gold", 2, 19);
      for (const g of s.gnomes) (g.xp.Metall = 0.5), (g.xp.Kampf = 0.5);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Kristallschild", count: 1 } }],
    ticks: 1300,
    check: (s) => (owned(s, "Kristallschild") === 1 ? null : `${owned(s, "Kristallschild")} crystal shields`),
  },
  {
    id: "building:Labor",
    what: "At a laboratory with a reactor in reach mushroom schnapps is brewed: for each material the crane is called at the desk, the piece hung on its hook and dropped into the tube, which flashes; the potion comes out below and is set down before it. Two mushroom caps, a caterpillar and a hamster go in.",
    stage: (s) => {
      know(s, "Pilzschnaps");
      put(s, "Labor", 8);
      put(s, "Reaktor", 24);
      lay(s, "Pilzhut", 2, 16);
      lay(s, "Raupe", 1, 18);
      lay(s, "Hamster", 1, 19);
      for (const g of s.gnomes) g.xp.Nahrung = 0.4;
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Pilzschnaps", count: 1 } }],
    ticks: 1300,
    check: (s) => {
      const r = s.buildings.find((b) => b.kind === "Reaktor")!;
      if ((r.energy ?? 4000) >= 4000) return "the reactor gave nothing";
      return owned(s, "Pilzschnaps") === 1 ? null : `${owned(s, "Pilzschnaps")} schnapps`;
    },
  },
  {
    id: "item:Pilzschnaps",
    what: "Mushroom schnapps, from the laboratory, is drunk with Alt: merry (mood +0.4) and a little fed, but drowsy (alertness -0.3) and a touch less healthy.",
    stage: (s) => {
      const g = s.gnomes[0];
      g.mood = 0.3;
      g.alertness = 0.8;
      g.inv.push({ id: 9010, kind: "Pilzschnaps" });
      s.nextId = Math.max(s.nextId, 9011);
    },
    steps: [{ at: 1, command: { c: "tell", gnomes: [1], act: "use", x: 0, y: 0, target: 9010 } }],
    ticks: 200,
    check: (s) => {
      const g = s.gnomes[0];
      if (owned(s, "Pilzschnaps")) return "not drunk";
      return g.mood > 0.6 && g.alertness < 0.55 ? null : `mood ${g.mood.toFixed(2)}, alertness ${g.alertness.toFixed(2)}`;
    },
  },
  {
    id: "item:Grosser_Heiltrank",
    what: "The large healing potion, found in caves before, is brewed at the laboratory from three caterpillars, a beer and two gold.",
    stage: (s) => {
      know(s, "Grosser_Heiltrank");
      put(s, "Labor", 8);
      put(s, "Reaktor", 24);
      lay(s, "Raupe", 3, 16);
      lay(s, "Bier", 1, 18);
      lay(s, "Gold", 2, 19);
      for (const g of s.gnomes) (g.xp.Nahrung = 0.4), (g.xp.Energie = 0.3);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Grosser_Heiltrank", count: 1 } }],
    ticks: 1600,
    check: (s) => (owned(s, "Grosser_Heiltrank") === 1 ? null : `${owned(s, "Grosser_Heiltrank")} large healing potions`),
  },
  {
    id: "building:Tempel",
    what: "At a temple with a reactor in reach a potion of invisibility is made: the altar kicked up out of the floor, its bowls alight; the hamster, three crystals and five gold carried up its steps one by one and laid on it; the altar kicked on, it swings and bleeds while the gnome prays; it sinks back, and the potion lies before the temple.",
    stage: (s) => {
      know(s, "Unsichtbarkeitstrank");
      put(s, "Tempel", 8);
      put(s, "Reaktor", 24);
      lay(s, "Hamster", 1, 15);
      lay(s, "Kristall", 3, 16);
      lay(s, "Gold", 5, 18);
      for (const g of s.gnomes) g.xp.Service = 0.4;
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Unsichtbarkeitstrank", count: 1 } }],
    ticks: 1600,
    check: (s) => {
      const r = s.buildings.find((b) => b.kind === "Reaktor")!;
      if ((r.energy ?? 4000) >= 4000) return "the reactor gave nothing";
      return owned(s, "Unsichtbarkeitstrank") === 1 ? null : `${owned(s, "Unsichtbarkeitstrank")} potions`;
    },
  },
  {
    id: "item:Jungbrunnentrank",
    what: "The potion of youth is made at the temple from a hamster, a crystal, a lump of iron ore and two gold.",
    stage: (s) => {
      know(s, "Jungbrunnentrank");
      put(s, "Tempel", 8);
      put(s, "Reaktor", 24);
      lay(s, "Hamster", 1, 15);
      lay(s, "Kristall", 1, 16);
      lay(s, "Eisenerz", 1, 17);
      lay(s, "Gold", 2, 18);
      for (const g of s.gnomes) g.xp.Energie = 0.3;
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Jungbrunnentrank", count: 1 } }],
    ticks: 1100,
    check: (s) => (owned(s, "Jungbrunnentrank") === 1 ? null : `${owned(s, "Jungbrunnentrank")} potions of youth`),
  },
  {
    id: "item:Wiederbelebung",
    what: "A dead gnome's cap is carried to the temple with a hamster, four gold and two lumps of crystal ore; at the end of the prayer the gnome stands up again beside the altar, with its name, gender and experience, 900 s younger than it died and barely alive; the cap is spent.",
    stage: (s) => {
      know(s, "Wiederbelebung");
      put(s, "Tempel", 8);
      put(s, "Reaktor", 24);
      s.items.push({ id: s.nextId++, kind: "Zipfelmuetze", at: at(s, 15, FLOOR), dx: 0.5, claim: 0, cap: { name: "Odo", female: true, xp: { Holz: 0.42, Max: 0.8 }, age: 20 * AGE.day, owner: 0 } });
      lay(s, "Hamster", 1, 16);
      lay(s, "Gold", 4, 17);
      lay(s, "Kristallerz", 2, 19);
      for (const g of s.gnomes) (g.xp.Energie = 0.3), (g.xp.Service = 0.3);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Wiederbelebung", count: 1 } }],
    ticks: 1500,
    check: (s) => {
      const odo = s.gnomes.find((g) => g.name === "Odo");
      if (!odo) return `nobody brought back; caps ${owned(s, "Zipfelmuetze")}`;
      if (owned(s, "Zipfelmuetze")) return "the cap is not spent";
      if (!odo.female || odo.owner !== 0 || Math.abs((odo.xp.Holz ?? 0) - 0.42) > 1e-6) return "not the same gnome";
      const age = s.tick - (odo.born ?? 0);
      return Math.abs(age - (20 * AGE.day - 900 * 10)) < 3000 && odo.hp < 0.3 ? null : `age ${age}, life ${odo.hp.toFixed(2)}`;
    },
  },
  {
    id: "building:Luxuskueche",
    what: "The luxury kitchen cooks three gourmet soups from a hamster, a caterpillar, a cap and a lump of gold ore on a reactor's energy; two hungry gnomes at leisure eat at its table, the best meal there is (0.5).",
    stage: (s) => {
      know(s, "Gourmetsuppe___");
      s.items = s.items.filter((i) => !["Grillpilz", "Pilzhut", "Pilzbrot", "Raupe", "Hamster"].includes(i.kind));
      put(s, "Luxuskueche", 13);
      put(s, "Reaktor", 26);
      lay(s, "Hamster", 1, 20);
      lay(s, "Raupe", 1, 21);
      lay(s, "Pilzhut", 1, 22);
      lay(s, "Golderz", 1, 23);
      s.gnomes.slice(0, 2).forEach((g) => ((g.nutrition = 0.3), (g.shift = { start: 6, len: 6 })));
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Gourmetsuppe___", count: 1 } }],
    ticks: 1700,
    check: (s) => {
      const r = s.buildings.find((b) => b.kind === "Reaktor")!;
      if ((r.energy ?? 4000) >= 4000) return "the reactor gave nothing";
      const ate = s.gnomes.filter((g) => (g.spare?.eatQ ?? 0) > 0.52).length;
      return ate < 2 ? `${ate} ate at the table, ${owned(s, "Gourmetsuppe")} soups left` : null;
    },
  },
  {
    id: "item:Gourmetsuppe",
    what: "Gourmet soup, three from a hamster, a caterpillar, a cap and a lump of gold ore at the luxury kitchen, stirred in its pot; the most filling meal there is (0.7).",
    stage: (s) => {
      know(s, "Gourmetsuppe___");
      put(s, "Luxuskueche", 13);
      put(s, "Reaktor", 26);
      lay(s, "Hamster", 1, 20);
      lay(s, "Raupe", 1, 21);
      lay(s, "Pilzhut", 1, 22);
      lay(s, "Golderz", 1, 23);
      for (const g of s.gnomes) (g.nutrition = 1), (g.xp.Nahrung = 0.5);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Gourmetsuppe___", count: 1 } }],
    ticks: 800,
    check: (s) => (owned(s, "Gourmetsuppe") === 3 ? null : `${owned(s, "Gourmetsuppe")} gourmet soups`),
  },
  {
    id: "item:Hamstershake",
    what: "Hamster shake, two from a hamster at the luxury kitchen once thought out there, cooked on its stove.",
    stage: (s) => {
      know(s, "Hamstershake___");
      put(s, "Luxuskueche", 13);
      put(s, "Reaktor", 26);
      lay(s, "Hamster", 1, 20);
      for (const g of s.gnomes) (g.nutrition = 1), (g.xp.Nahrung = 0.5);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "Hamstershake___", count: 1 } }],
    ticks: 600,
    check: (s) => (owned(s, "Hamstershake") === 2 ? null : `${owned(s, "Hamstershake")} hamster shakes`),
  },
  {
    id: "building:Krankenhaus",
    what: "A hospital's healing is switched on and two hurt gnomes at leisure go there before anything else and wait their turn. The badly hurt one is cured on the table: raised, the trolley kicked in, shock after shock, the table down again; the lightly hurt one at the bench: breathing in while the doctor works at it, a last look and the shot. Both leave whole.",
    stage: (s) => {
      put(s, "Krankenhaus", 13);
      know(s, "_Heilen");
      s.gnomes.forEach((g) => ((g.nutrition = 1), (g.alertness = 1)));
      const [heavy, light] = s.gnomes;
      heavy.hp = 0.3;
      light.hp = 0.7;
      for (const g of [heavy, light]) g.shift = { start: 6, len: 6 };
      for (const g of s.gnomes.slice(2)) (g.shift = { start: 0, len: 12 }), (g.xp.Service = 0.5);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "_Heilen", count: 1 } }],
    ticks: 800,
    check: (s) => {
      const [heavy, light] = s.gnomes;
      if (heavy.hp < 0.98) return `the badly hurt one at ${heavy.hp.toFixed(2)}: ${heavy.job?.j ?? "idle"}`;
      return light.hp < 0.98 ? `the lightly hurt one at ${light.hp.toFixed(2)}: ${light.job?.j ?? "idle"}` : null;
    },
  },
  {
    id: "building:Disco",
    what: "A disco's records are put on by a working gnome on a reactor's energy; three gnomes at leisure come in, turn to the records, then sit, lean at the wall or dance, the better the music the more they dance, and go after a few dances in a better mood.",
    stage: (s) => {
      put(s, "Disco", 13);
      put(s, "Reaktor", 26);
      know(s, "_Auflegen");
      s.gnomes.forEach((g) => ((g.nutrition = 1), (g.alertness = 1)));
      for (const g of s.gnomes.slice(0, 3)) (g.shift = { start: 6, len: 6 }), (g.mood = 0.3);
      for (const g of s.gnomes.slice(3)) (g.shift = { start: 0, len: 12 }), (g.xp.Service = 0.9);
    },
    steps: [{ at: 1, command: { c: "order", building: BUILT, item: "_Auflegen", count: 1 } }],
    ticks: 1000,
    check: (s) => {
      const had = s.gnomes.slice(0, 3).filter((g) => (g.spare?.st ?? 0) & 4 && g.mood > 0.4).length;
      const dancing = s.gnomes.slice(0, 3).filter((g) => g.job?.j === "visit" && (g.job.st === 4 || g.job.st === 5)).length;
      return had || dancing ? null : `nobody danced: ${s.gnomes.slice(0, 3).map((g) => g.job?.j ?? "idle").join(" ")}`;
    },
  },
  {
    id: "building:Luxusschlafzimmer",
    what: "Two tired partners at leisure sleep side by side in the luxury bedroom's double bed, the best sleep there is.",
    stage: (s) => {
      put(s, "Luxusschlafzimmer", 14);
      const [a, b] = s.gnomes;
      a.partner = b.id;
      b.partner = a.id;
      s.gnomes.forEach((g) => ((g.alertness = 1), (g.shift = { start: 0, len: 12 })));
      for (const g of [a, b]) (g.alertness = 0.2), (g.shift = { start: 6, len: 6 });
    },
    steps: [],
    ticks: 200,
    check: (s) => {
      const b = s.buildings.find((x) => x.kind === "Luxusschlafzimmer")!;
      const asleep = (b.guests ?? []).filter((id) => s.gnomes.find((g) => g.id === id)?.sleeping).length;
      return asleep === 2 ? null : `${asleep} of 2 asleep in its bed`;
    },
  },
  {
    id: "building:Luxusbad",
    what: "A dirty gnome with a long leisure uses the luxury bath: its privy, a few steps to the basin to wash its hands, then the golden tub with its water running, and is clean after, the best bath there is.",
    stage: (s) => {
      put(s, "Luxusbad", 14);
      const g = s.gnomes[0];
      g.nutrition = 1;
      g.alertness = 1;
      g.shift = { start: 6, len: 6 };
      g.spare = { st: 0, acts: 0, food: [], eatQ: 0.2, slpQ: 0.1, disapp: 0, disturbed: -1e9, strike: false, portion: -1, dirt: 8 };
    },
    steps: [],
    ticks: 2500,
    check: (s) => {
      const sp = s.gnomes[0].spare;
      return (sp?.dirt ?? 9) > 1 ? `dirt ${sp?.dirt}, ${s.gnomes[0].job?.j ?? "idle"}` : (sp?.bthQ ?? 0) < 0.52 ? `bath quality ${sp?.bthQ}` : null;
    },
  },
  {
    id: "building:Luxuswohnzimmer",
    what: "A gnome at leisure with a luxury living room near by has its fun there: the telephone, the piano, the television, the music box, the armchair and the sofa, one after another, and counts its home as the best there is.",
    stage: (s) => {
      put(s, "Luxuswohnzimmer", 13);
      s.gnomes.forEach((g) => ((g.nutrition = 1), (g.alertness = 1)));
      s.gnomes[0].shift = { start: 6, len: 6 };
    },
    steps: [],
    ticks: 400,
    check: (s) => {
      const sp = s.gnomes[0].spare;
      return (sp?.homeQ ?? 0) < 0.52 ? `home quality ${sp?.homeQ}` : !((sp?.st ?? 0) & 4) && !(s.gnomes[0].job?.j === "fun" && (s.gnomes[0].job.n ?? 0) >= 1) ? "it had one seat only" : null;
    },
  },
  {
    id: "creature:Riesenelfe",
    what: "The giant fairy over the camp (riesenelfe.tcl; the castle's round put low over its left half, her targets at its far end): Trigger_Riesenelfe_460a plays her scene and she comes, ten over it; a second on her four wings are with her and she flies her round, sweeping lightning over her targets. Only her wings can be struck: the lower two from the floor, the upper two by the camp's two gunners. All four broken she falls (Riesenelfe_besiegt): Trigger_Extro_470 at her twentieth waypoint plays extro_470.",
    stage: (s) => {
      if (!hasEnd(s)) s.catalog = END_CATALOG();
      for (const g of s.gnomes.slice(0, 2)) {
        g.inv.push({ id: s.nextId++, kind: "Buechse" });
        Object.assign(g.xp, { Kampf: 1, F_Ballistic: 1 });
      }
      s.nextId = Math.max(s.nextId, ELF);
      const wps: Record<number, [number, number, number]> = {};
      for (let k = 0; k < 20; k++) wps[k] = [10 + (k % 5) * 3, FLOOR - 1, 6];
      // (Her lightning at the camp's far end, away from the fight: in the castle her targets lie far apart.)
      const targets: Record<number, [number, number, number]> = {};
      for (let k = 1; k <= 8; k++) targets[k] = [37 + (k % 2), FLOOR + 0.5, 7];
      s.story.finale = { stage: "arena", waiting: [], wps, targets };
      s.story.triggers.push({ kind: "Trigger_Riesenelfe_460a", at: at(s, 24, FLOOR), dx: 0.5 });
    },
    steps: [
      // (Her scene, staged at 9, clicked away: she comes once it is over.)
      { at: 15, command: { c: "sceneEnd", n: 1 } },
      // Her wings, a to d (made a second after her): the gunners at the upper two, the others at the lower two.
      { at: 40, command: { c: "tell", gnomes: [1], act: "attack", x: 0, y: 0, target: ELF + 1 } },
      { at: 40, command: { c: "tell", gnomes: [2], act: "attack", x: 0, y: 0, target: ELF + 2 } },
      { at: 40, command: { c: "tell", gnomes: [3, 4], act: "attack", x: 0, y: 0, target: ELF + 3 } },
      { at: 40, command: { c: "tell", gnomes: [5], act: "attack", x: 0, y: 0, target: ELF + 4 } },
    ],
    ticks: ELF_TICKS,
    check: (s) => {
      const left = s.creatures.filter((c) => c.kind.startsWith("ElfenFluegel")).length;
      if (!s.story.events?.includes("Riesenelfe_besiegt")) return `she flies on, ${left} wings left; ${s.creatures.find((c) => c.kind === "Riesenelfe") ? "she is there" : "she is gone"}`;
      return s.story.played.includes("extro_470") ? null : "her end (extro_470) not played";
    },
  },
  {
    id: "story:riesenelfe_460a",
    what: "The whole colony through the lava world's dimension gate (Dimensionstor dissolve): a second on the map is wiped and the giant fairy's castle stamped over it (story.tcl Ueber_3: unq_ende at the offset + 16, 16; a stand-in of it here, as the owner's files are not in the Matrix). Its Trigger_Riesenelfe_460a plays riesenelfe_460a; after it the gnomes come out of the gate, the first five round the trigger and the rest round the gate, and the giant fairy hangs ten over the trigger.",
    stage: (s) => {
      if (!hasEnd(s)) s.catalog = END_CATALOG();
      const colony = s.gnomes.filter((g) => g.owner === 0);
      s.gnomes = s.gnomes.filter((g) => g.owner !== 0);
      s.story.lava = { gate: { sw: 0, x: 24, y: FLOOR + 0.5, z: 10, rot: 0, through: colony, gone: true } } as never;
      s.story.leftLava = s.tick + 10;
    },
    // (The scene, staged at 19, clicked away: the colony comes out once it is over.)
    steps: [{ at: 30, command: { c: "sceneEnd", n: 1 } }],
    ticks: 60,
    check: (s) => {
      const fin = s.story.finale;
      if (!fin) return "the map was not wiped";
      if (s.level.era !== 1) return `the map's era ${s.level.era}`;
      if (!s.story.played.includes("riesenelfe_460a")) return "riesenelfe_460a not played";
      const out = s.gnomes.filter((g) => g.owner === 0);
      if (out.length !== 5) return `${out.length} gnomes out of the gate`;
      if (out.some((g) => s.tiles[g.at] !== TILE.OPEN || !grounded(s, g.at))) return "a gnome out of the gate stands on nothing";
      return fin.stage === "fight" && s.creatures.some((c) => c.kind === "Riesenelfe") ? null : `stage ${fin.stage}, no giant fairy`;
    },
  },
  {
    id: "story:unq_ende",
    what: "The giant fairy beaten (Riesenelfe_besiegt): Trigger_Extro_470 plays extro_470, then the map is wiped and Valhalla stamped (unq_ende_seq at 16, 16; a stand-in of it here), daylight and no fog anywhere. Its Trigger_Walhalla plays unq_ende (Odin, and the colony's end); then Trigger_Abspann the closing (st019_end_2), and the campaign is won.",
    stage: (s) => {
      if (!hasEnd(s)) s.catalog = END_CATALOG();
      s.story.finale = { stage: "fallen", wps: {}, targets: {} };
      (s.story.events ??= []).push("Riesenelfe_besiegt");
      s.story.triggers.push({ kind: "Trigger_Extro_470", at: at(s, 24, FLOOR), dx: 0.5 });
    },
    // (Each of the three clicked away, as a player does: what comes after one waits until it is over.)
    steps: [
      { at: 20, command: { c: "sceneEnd", n: 1 } },
      { at: 60, command: { c: "sceneEnd", n: 2 } },
      { at: 130, command: { c: "sceneEnd", n: 3 } },
    ],
    ticks: 160,
    check: (s) => {
      const order = s.story.played.filter((q) => ["extro_470", "unq_ende", "st019_end_2"].includes(q)).join();
      if (order !== "extro_470,unq_ende,st019_end_2") return `played ${order || "none of the end"}`;
      if (s.level.era !== 2) return `the map's era ${s.level.era}`;
      return s.winners?.[0] === 0 ? null : "not won";
    },
  },
  {
    id: "story:gameover",
    what: "The colony gone, no gnome left (story.tcl GameOver, looked for every 3.5 s): the map is wiped and the place of death stamped (unq_tod at the offset + 16, 16; a stand-in of it here), no fog over it. Its gnome lies by the campfire, both the player's own; a second on Trigger_GameOver plays gameover with that gnome (the fire dies down, a hamster cleans itself), and once it is over the game is over: nobody won.",
    stage: (s) => {
      if (!hasEnd(s) || !hasGameOver(s)) s.catalog = END_CATALOG();
      s.gnomes = s.gnomes.filter((g) => g.owner !== 0);
    },
    // (Its scene, staged a second after the place at 35, clicked away.)
    steps: [{ at: 60, command: { c: "sceneEnd", n: 1 } }],
    ticks: 80,
    check: (s) => {
      if (s.story.over === undefined) return "no game over";
      if (s.level.era !== 3) return `the map's era ${s.level.era}`;
      if (!s.story.played.includes("gameover")) return "gameover not played";
      const g = s.gnomes.filter((x) => x.owner === 0);
      if (g.length !== 1) return `${g.length} gnomes of the player's at the place of death`;
      if (!s.buildings.some((b) => b.kind === "Feuerstelle" && b.owner === 0 && b.built)) return "no campfire of the player's";
      return s.winners && !s.winners.length ? null : `winners ${JSON.stringify(s.winners)}`;
    },
  },
];

/** The start of scene `s.scenario` ("scene:<id>"), staged on the generated level. A normal game is left as it is. */
export function stageScene(s: State) {
  if (!s.scenario.startsWith("scene:")) return;
  const def = DEFS.find((d) => `scene:${d.id}` === s.scenario);
  if (!def) throw new Error(`no scene ${s.scenario}`);
  def.stage?.(s);
}

/** The swimming scene's spring: enough for its pit of twelve tiles. */
const SWIM_VOLUME = 170;

export const SCENES: Scene<State, Command>[] = DEFS.map((d) => ({
  id: d.id,
  what: d.what,
  setup: setup(d.id),
  steps: d.steps.map((x) => ({ at: x.at, seat: 0, command: x.command })),
  ticks: d.ticks,
  check: d.check,
}));
