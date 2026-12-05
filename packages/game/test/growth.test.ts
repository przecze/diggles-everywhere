import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { type Catalog, MAP, digNotify, generateNext, grown, markBands, newGrowth, recordStamp, scan, stoneAt, unpackTiles, withZone } from "../src/world/growth.ts";

// The original files (game-assets/data) and the catalog made from them (game-assets/world): skipped where absent.
const D = new URL("../../../game-assets/data/", import.meta.url).pathname;
const C = new URL("../../../game-assets/world/urwald.json", import.meta.url).pathname;
const M = new URL("../../../game-assets/world/metall.json", import.meta.url).pathname;
const K = new URL("../../../game-assets/world/kristall.json", import.meta.url).pathname;
const L = new URL("../../../game-assets/world/lava.json", import.meta.url).pathname;
const have = existsSync(D + "BlockDB1.BDB") && existsSync(C) && existsSync(M);
const catalog = () => JSON.parse(readFileSync(C, "utf8")) as Catalog;
const index = new Map<string, string>();
const files = async (name: string) => {
  if (!index.size) for (const f of readdirSync(D, { recursive: true }) as string[]) index.set("data/" + f.toLowerCase(), D + f);
  return index.has(name.toLowerCase()) ? new Uint8Array(readFileSync(index.get(name.toLowerCase())!)) : null;
};

test("the catalog's pieces: doors on their borders, tiles for every cell, the jungle's story caves", { skip: !have && "no game-assets" }, () => {
  const cat = catalog();
  const pool = cat.pieces.filter((p) => p.g);
  assert.ok(pool.length > 150, `the pool (${pool.length})`);
  for (const p of cat.pieces) {
    assert.equal(unpackTiles(p.t).length, p.w * p.h, `${p.n}'s tiles`);
    for (const [x, y, d] of p.d) assert.ok((d === 0 && x === 0) || (d === 1 && y === 0) || (d === 2 && x === p.w) || (d === 3 && y === p.h), `${p.n}'s door ${x},${y} side ${d}`);
  }
  // The start's dig-direction pieces (the engine): a 4 × 4 with one door each way, and the down-through corridors.
  for (const side of [0, 1, 2, 3]) assert.ok(pool.some((p) => p.w === 4 && p.h === 4 && p.d.length === 1 && p.d[0][2] === side), `a start piece facing ${side}`);
  assert.deepEqual(cat.temps.map((t) => t.name), ["urw_unq_start", "urw_der_einsiedler", "urw_unq_voodoo_dorf", "urw_unq_feen", "urw_unq_troll_012_a", "urw_unq_troll_014_a", "urw_trollburg_ring", "urw_uebergang_swf"]);
  // No monsters' or gnomes' caves grow (lg_tp_objfilter {Troll Zwerg}).
  assert.ok(pool.every((p) => !p.oc?.Troll && !p.oc?.Zwerg));
});

test("the stone bands: the map's border and the start's funnel, narrowing downwards", () => {
  const g = newGrowth();
  markBands(g);
  // The top rows, the sides: grown (no cave there) and stone.
  assert.ok(grown(g, 64, 4) && grown(g, 2, 60) && grown(g, 126, 60));
  assert.ok(stoneAt(7, 100, 5) && stoneAt(7, 5, 300) && stoneAt(7, 508, 300));
  // The funnel: at the start's depth only round the middle is free; deeper it widens.
  assert.ok(!grown(g, 64, 10) && grown(g, 40, 10) && grown(g, 90, 10));
  assert.ok(!grown(g, 40, 30) && !grown(g, 90, 30));
  assert.ok(!stoneAt(7, 256, 200));
});

test("a breakthrough latches only along a planned tunnel into un-grown rock, past the threshold", () => {
  const g = newGrowth();
  const plan = new Set<string>();
  for (let y = 40; y < 100; y++) for (const x of [257, 258]) plan.add(`${x},${y}`);
  const tunnel = (x: number, y: number) => plan.has(`${x},${y}`);
  let latched = 0;
  for (let y = 40; y < 60; y++) {
    digNotify(g, 257, y, tunnel);
    plan.delete(`257,${y}`);
    if (g.latch) latched = y;
  }
  // Down weighs 4 a dig: past 32 at the ninth.
  assert.ok(latched >= 48 && latched < 60, `latched at ${latched}`);
  assert.equal(g.latch?.dir, 2);
  const cell = scan(g);
  assert.deepEqual(cell, [257 >> 2, (latched + 4) >> 2]);
  assert.equal(scan(g), null, "consumed once");
});

test("digging down from the start grows the jungle: the hermit's cave first, every door closed", { skip: !have && "no game-assets" }, async () => {
  const { composeLevel, jungleLayout, junglePlan, PAINTING } = await import("../src/world/level.ts");
  const cat = catalog();
  const [start, ...first] = jungleLayout((await junglePlan(files))!, 1);
  const c = await composeLevel(files, [start, PAINTING, ...first]);
  assert.ok(c);
  const g = newGrowth();
  markBands(g);
  for (const p of c.parts) recordStamp(g, p.st.x, p.st.y, p.pmp.w, p.pmp.h);
  g.used.push("urw_unq_start", "urw_unq_hoehlenmalerei");
  const plan = new Set<string>();
  for (let y = 60; y < 200; y++) for (const x of [265, 266]) plan.add(`${x},${y}`);
  const tunnel = (x: number, y: number) => plan.has(`${x},${y}`);
  let r = 12345;
  const rand = () => ((r = (Math.imul(r, 1103515245) + 12345) & 0x7fffffff), r / 0x80000000);
  const placed: string[] = [];
  for (let y = 60; y < 200 && placed.length < 3; y++)
    for (const x of [265, 266]) {
      digNotify(g, x, y, tunnel);
      plan.delete(`${x},${y}`);
      const cell = scan(g);
      if (!cell) continue;
      const res = generateNext(cat, g, { rand, count: () => 0, tunnel }, cell[0], cell[1]);
      if (res.pieces.length) placed.push(res.utemp || "plain");
    }
  assert.equal(placed[0], "urw_der_einsiedler", `generated ${placed.join(", ")}`);
  assert.ok(g.buffer.some(([n]) => n === "urw_unq_einsiedler"), "the hermit's own cave waits to be stamped");
  // Nothing was stamped over the start's templates (HasTpl) and all lies inside the map.
  for (const [n, x, y] of g.buffer) {
    const p = cat.pieces.find((q) => q.n === n)!;
    assert.ok(x >= 8 && y >= 8 && x + p.w < MAP.w - 8, `${n} at ${x},${y}`);
    for (const [tx, ty, tw, th] of g.tpl) assert.ok(!(x < tx + tw && tx < x + p.w && y < ty + th && ty < y + p.h), `${n} over a template at ${tx},${ty}`);
  }
});

test("a new jungle game grows as its gnomes dig: pieces stamped into the tiles with their things, the window deeper", { skip: !have && "no game-assets" }, async () => {
  const { loadLevel } = await import("../src/world/level.ts");
  const { at } = await import("../src/jungle/state.ts");
  const { rules } = await import("../src/jungle/rules.ts");
  const { growthDug, growthTick } = await import("../src/jungle/grow.ts");
  const { TILE } = await import("../src/world/level.ts");
  const level = await loadLevel(files, 1);
  assert.ok(level);
  assert.equal(level.w, 512, "the whole map's width");
  const s = rules.create({ seed: 1, players: [{ name: "a", controller: "human" }], options: { level, catalog: catalog() } });
  assert.ok(s.growth && s.catalog);
  const h0 = s.h;
  const stamps0 = s.level.stamps!.length;
  // Plan a shaft down at x 265..266 and dig it tile by tile as gnomes would (the story map hears each dig first).
  const p = s.players[0];
  for (let y = 44; y < s.h; y++) for (const x of [265, 266]) if (s.tiles[at(s, x, y)] !== TILE.OPEN) p.marks.push(at(s, x, y));
  for (let y = 44; y < 220 && !s.growth!.used.includes("urw_der_einsiedler"); y++) {
    if (y >= s.h - 1) break;
    for (const x of [265, 266]) {
      const i = at(s, x, y);
      if (!p.marks.includes(i)) continue;
      growthDug(s, 0, i);
      s.tiles[i] = TILE.OPEN;
      s.floor[i] = 8;
      p.marks = p.marks.filter((t) => t !== i);
      // Mark on as the window grows.
      for (let yy = y + 1; yy < s.h; yy++) for (const xx of [265, 266]) if (s.tiles[at(s, xx, yy)] !== TILE.OPEN && !p.marks.includes(at(s, xx, yy))) p.marks.push(at(s, xx, yy));
    }
    for (let k = 0; k < 5; k++) (s.tick++, growthTick(s));
  }
  // Let the buffer stream out (one piece every 0.5 s).
  for (let k = 0; k < 2000 && s.growth!.buffer.length; k++) (s.tick++, growthTick(s));
  assert.ok(s.level.stamps!.length > stamps0 + 5, `stamped ${s.level.stamps!.length - stamps0}`);
  assert.ok(s.h > h0, "the window grew down");
  assert.equal(s.tiles.length, s.w * s.h);
  assert.equal(s.players[0].fog!.length, s.w * s.h);
  // A stamped piece's open tiles are open in the rules.
  const st = s.level.stamps!.find((x) => x.name === "urw_unq_einsiedler");
  assert.ok(st, "the hermit's cave stamped");
  const piece = s.catalog!.pieces.find((x) => x.n === st.name)!;
  const tiles = unpackTiles(piece.t);
  let open = 0;
  for (let ty = 0; ty < piece.h; ty++) for (let tx = 0; tx < piece.w; tx++) if (tiles[ty * piece.w + tx]?.tile === TILE.OPEN) (open++, assert.equal(s.tiles[at(s, st.x + tx, st.y + ty)], TILE.OPEN));
  assert.ok(open > 100);
  // Its things came with it: the hermit's barrel.
  assert.ok(s.barrels.some((b) => Math.abs((b.at % s.w) - st.x - 20) < 40 && Math.floor(b.at / s.w) >= st.y));
});

test("a new jungle game has a monster in its first cave (its plant, else a wuker), for combat in the vertical slice (the owner 11-10)", { skip: !have && "no game-assets" }, async () => {
  const { loadLevel, FIRST_CAVE_WUKER } = await import("../src/world/level.ts");
  const { rules } = await import("../src/jungle/rules.ts");
  if (!FIRST_CAVE_WUKER) return;
  const level = await loadLevel(files, 1);
  assert.ok(level);
  const cave = level.stamps!.find((t) => t.name.startsWith("urw_hol_") && t.x >= 268)!;
  const s = rules.create({ seed: 1, players: [{ name: "a", controller: "human" }], options: { level, catalog: catalog() } });
  // Its own carnivorous plant where its template has one (2026-11-15: instead of the wuker), else our wuker.
  const plants = s.creatures.filter((c) => c.kind === "Fresspflanze");
  const w = plants.length ? plants : s.creatures.filter((c) => c.kind === "Wuker");
  assert.equal(w.length, 1, "one monster");
  if (plants.length) assert.ok(!s.creatures.some((c) => c.kind === "Wuker"), "no wuker beside the plant");
  const x = w[0].at % s.w;
  const y = Math.floor(w[0].at / s.w);
  assert.ok(x >= cave.x && x < cave.x + (cave.w ?? 8) && y >= cave.y && y < cave.y + (cave.h ?? 8), `in ${cave.name} at ${cave.x},${cave.y}: ${x},${y}`);
});

test("the start's meadow has room for the slice's buildings, by the original's box fit", { skip: !have && "no game-assets" }, async () => {
  const { loadLevel } = await import("../src/world/level.ts");
  const { rules, placeable } = await import("../src/jungle/rules.ts");
  const level = await loadLevel(files, 1);
  assert.ok(level);
  const s = rules.create({ seed: 1, players: [{ name: "a", controller: "human" }], options: { level, catalog: catalog() } });
  const y = Math.floor(s.gnomes[0].at / s.w);
  const spots = (kind: "Feuerstelle" | "Zelt" | "Hauklotz" | "Steinmetz") => {
    const out: number[] = [];
    for (let x = 226; x < 290; x++) if (!placeable(s, kind, x, y, 0)) out.push(x);
    return out;
  };
  const why = (kind: "Zelt") => [...new Set(Array.from({ length: 64 }, (_, k) => placeable(s, kind, 226 + k, y, 0)))].join("; ");
  for (const kind of ["Feuerstelle", "Zelt", "Hauklotz", "Steinmetz"] as const) assert.ok(spots(kind).length >= 3, `${kind}: ${spots(kind)} (${why("Zelt")})`);
  // Not in a plain tunnel, and not against a wall.
  const pit = [257, 33] as const;
  assert.ok(placeable(s, "Zelt", pit[0], pit[1], 0), "no tent in the start's pit");
});

// The whole jungle, grown: a shaft dug from the start down to the way out, the way a colony digs it (the story map
// hears each dig, the pieces stream out), and every cave of the story is there with what its story needs.
async function grownJungle(seed: number, x0: number, depth: number, cat = catalog()) {
  const { loadLevel } = await import("../src/world/level.ts");
  const { rules } = await import("../src/jungle/rules.ts");
  const { growDown } = await import("../src/jungle/grow.ts");
  const level = await loadLevel(files, seed);
  assert.ok(level);
  const s = rules.create({ seed, players: [{ name: "a", controller: "human" }], options: { level, catalog: cat } });
  growDown(s, x0, depth);
  return s;
}

for (const seed of [1, 2])
  test(`the whole jungle grows down a shaft (seed ${seed}): the hermit, the Peacers' village, the trolls' fortress, the gate and the way out`, { skip: !have && "no game-assets" }, async () => {
    const s = await grownJungle(seed, 265, 340);
    for (const cave of ["urw_der_einsiedler", "urw_unq_voodoo_dorf", "urw_trollburg_ring", "urw_uebergang_swf"]) assert.ok(s.growth!.used.includes(cave), `${cave} of ${s.growth!.used.join(" ")}`);
    const stamps = s.level.stamps!.map((t) => t.name);
    for (const piece of ["urw_unq_einsiedler", "urw_unq_raetsel_001", "urw_unq_vodo_002_a", "urw_unq_vodo_008_a", "urw_unq_troll_005_a", "urw_unq_troll_001_a", "urw_unq_metalltor", "swf_unq_start"]) assert.ok(stamps.includes(piece), piece);
    const triggers = s.story.triggers.map((t) => t.kind);
    for (const t of ["Trigger_wusch", "Trigger_wusch2", "Trigger_Einsiedler_1", "Trigger_Einsiedler_2", "Trigger_SecondContact", "Trigger_urw_unq_troll_005_Betreten", "Trigger_urw_unq_troll_005_Befreien", "Trigger_RingCheck", "Trigger_urw_unq_metalltor_oeffnen"] as const) assert.ok(triggers.includes(t), t);
    // The story's cast and props: the hermit, the gatekeeper, the gate with the markers of the move through it, the
    // village's elevator, hamsters enough for the hermit, the ring of life in a chest.
    assert.ok(s.story.gate && !s.story.gate.open, "the gate, shut");
    for (const m of ["Info_Pos_Uebergang_UM_1", "Info_Pos_Uebergang_UM_2"]) assert.ok(s.story.infos?.some((i) => i.cls === m), m);
    for (const a of ["Einsiedler", "Torwaechterin"]) assert.ok(s.story.actors?.some((x) => x.kind === a), a);
    assert.ok((s.elevators ?? []).length >= 1, "the village's elevator");
    assert.ok(s.creatures.filter((c) => c.kind === "Hamster").length >= 6, "six hamsters");
    assert.ok(s.barrels.some((b) => b.contents.some((c) => c.kind === "Ring_Des_Lebens")), "the ring of life in its chest");
    // The trolls' treasures lie there or in their barrels.
    const lying = new Set([...s.items.map((i) => i.kind), ...s.barrels.flatMap((b) => b.contents.map((c) => c.kind))]);
    for (const k of ["Gold", "Bier"] as const) assert.ok(lying.has(k), k);
  });

test("the fairies' cave comes off the map's middle (middist 10, a roll of 0.47): its three triggers, its button and its fairies", { skip: !have && "no game-assets" }, async () => {
  const s = await grownJungle(1, 330, 260);
  assert.ok(s.growth!.used.includes("urw_unq_feen"), s.growth!.used.join(" "));
  const triggers = s.story.triggers.map((t) => t.kind);
  for (const t of ["Trigger_Urw_unq_feen_Start", "Trigger_Urw_unq_feen_Tuer", "Trigger_Urw_unq_feen_End"] as const) assert.ok(triggers.includes(t), t);
  assert.ok(s.switches?.some((w) => w.name === "SFeen_Schalter"), "their button");
  assert.ok((s.story.fairies ?? []).length > 0, "fairies");
});

test("the riddle cave played: the pool let down into the treasure room opens its door, the water runs off, the axe's barrel can be walked to", { skip: !have && "no game-assets" }, async () => {
  const { loadLevel } = await import("../src/world/level.ts");
  const { rules } = await import("../src/jungle/rules.ts");
  const { route } = await import("../src/jungle/world.ts");
  const level = await loadLevel(files, 1);
  const s = rules.create({ seed: 1, players: [{ name: "a", controller: "human" }], scenario: "visit:urw_unq_raetsel_001", options: { level, catalog: catalog() } } as never);
  const st = s.level!.stamps!.find((t) => t.name === "urw_unq_raetsel_001")!;
  assert.ok(st, "the cave grew");
  const at = (x: number, y: number) => (st.y + y) * s.w + st.x + x;
  const door = s.doors!.find((d) => d.cls === "Tuer_kaserne" && Math.abs((d.at % s.w) - st.x - 19) <= 1)!;
  const barrel = s.barrels.find((b) => b.contents.some((c) => c.kind === "Axt_unq_1"))!;
  assert.ok(door && !door.open && barrel, "its door shut, the axe in its barrel");
  // The slots from the corridor down into the treasure room carry water, not gnomes: with the door shut no way in.
  assert.ok(s.tight?.[at(9, 21)] && s.tight?.[at(13, 21)], "the slots are cracks");
  assert.equal(route(s, at(12, 18), (i) => i === barrel.at), null, "no way in before the water");
  // The spring fills the pool (Wasser: vpf 3, volume 500).
  for (let t = 0; t < 1200; t++) rules.tick(s);
  assert.ok((s.water!.cells[at(14, 13)] ?? 0) > 0.5, "the pool is full");
  assert.ok(!s.story.played.includes("wusch2"));
  // Dug through from the pool to the corridor under it: the water falls through the slots into the treasure room.
  for (const y of [14, 15, 16, 17]) (s.tiles[at(19, y)] = 0), (s.floor[at(19, y)] = 8);
  s.water!.active.push(at(19, 13), at(19, 14));
  for (let t = 0; t < 1500; t++) rules.tick(s);
  assert.ok(s.story.played.includes("wusch2"), "the water reached the trigger");
  assert.ok(door.open, "the door opened");
  assert.ok((s.water!.cells[barrel.at] ?? 0) < 0.1, "the water ran off to the drain");
  assert.ok(route(s, door.at + 3, (i) => i === barrel.at), "the way in through the door");
});

// The world under the gate (zone Metall, story.tcl generate_next's sm_get_zone): the same map, the next zone's pieces.
for (const seed of [1, 2])
  test(`under the jungle's gate the metal world grows (seed ${seed}): its own tunnels, the Knockers' village, the water riddle, and the game goes on`, { skip: !have && "no game-assets" }, async () => {
    const { rules } = await import("../src/jungle/rules.ts");
    const s = await grownJungle(seed, 265, 580, withZone(catalog(), "Metall", "swf_", JSON.parse(readFileSync(M, "utf8")) as Catalog));
    const g = s.growth!;
    assert.ok(g.zoneBottom > 200, `the jungle's bound (${g.zoneBottom})`);
    // Below the bound the pool is the metal world's: the jungle's tunnels end.
    const below = s.level.stamps!.filter((t) => t.y > g.zoneBottom + 16).map((t) => t.name);
    assert.ok(below.filter((n) => n.startsWith("swf_gng")).length > 40, `metal tunnels (${below.length} pieces)`);
    // (A jungle cave begun above the bound may reach a little under it.)
    assert.ok(below.filter((n) => n.startsWith("urw_")).length < 5, `hardly a jungle piece down there: ${below.filter((n) => n.startsWith("urw_"))}`);
    // Its story caves, by their depth under the bound, each once though pieces repeat in them; the sunken ship fits
    // since its composite's box starts at (0, 0) (the engine).
    for (const cave of ["swf_unq_lore", "swf_troll_wasser_raetzel", "swf_unq_titanic", "swf_ei"]) assert.ok(g.used.includes(cave), `${cave} of ${g.used.join(" ")}`);
    for (const piece of ["swf_unq_lore_001", "swf_unq_knk_001_a", "swf_unq_troll_002_a", "unq_wasser_001", "swf_unq_tit_bug", "swf_unq_drache", "swf_unq_ei_001"]) assert.equal(below.filter((n) => n === piece).length, 1, piece);
    // Its wukers are the sulphur ones (those the templates place whatever the aggressivity).
    assert.ok(s.creatures.some((c) => c.kind === "Schwefelwuker"), "sulphur wukers down there");
    assert.ok((s.story.vents?.length ?? 0) > 10 && s.story.vents!.every((v) => v.y > g.zoneBottom), "sulphur sources fume down there");
    // The sunken ship's metal doors stand shut but the one its template opens (Tuer_tit_3: `{init open}`), its buttons
    // are on the walls.
    const ship = (name: string) => s.doors!.find((d) => d.cls === "Tuer_metall" && d.name === name);
    assert.deepEqual(["Tuer_tit_1", "Tuer_tit_2", "Tuer_tit_3", "Tuer_tit_4", "Tuer_tit_heck_1"].map((n) => ship(n)?.open), [false, false, true, false, false], "the ship's doors");
    assert.ok(s.switches!.some((w) => w.cls === "Schalter_knopf_metall"), "the ship's buttons");
    // The Knockers' village waits: its stand-ins and their trigger, the clan asleep.
    assert.ok(s.story.triggers.some((x) => x.kind === "Trigger_Swf_095"), "the Knockers' trigger");
    assert.equal(s.story.waiting!.filter((w) => w.owner === 9).length, 13, "the Knockers' stand-ins");
    assert.ok(s.clans[1]?.name === "Knockers" && !s.clans[1].active, "the Knockers sleep");
    // Their coal by the rail cart's shed is watched (Trigger_Swf_118).
    assert.ok(s.story.triggers.some((x) => x.kind === "Trigger_Swf_118"), "the coal's trigger");
    // The rail cave's steam cart (Lorenbahn.tcl): all four pieces there, it rides up to its start by itself and waits
    // for steam; with the points left as they are it circles for ever, set right on the way it leaves the circle,
    // wrecks at the end of its line and spills its wagons' coal.
    const l = s.lore!;
    assert.ok(l.origin.every((o) => o) && l.wagons === 3 && l.signals.every((x) => x), "the cart's four pieces, wagons and signs");
    for (let t = 0; t < 200; t++) rules.tick(s);
    assert.ok(l.pos === "start" && !l.moving, `it waits at its start (${l.pos})`);
    const { lorePower, loreSwitch, lorePlace } = await import("../src/jungle/lore.ts");
    const home = lorePlace(s)!;
    lorePower(s, true);
    for (let t = 0; t < 6000; t++) rules.tick(s);
    assert.ok(l.moving && !l.wrecked && ["x2"].includes(l.pos), `it circles (${l.pos})`);
    assert.ok(Math.abs(lorePlace(s)!.x - home.x) < 120 && Math.abs(lorePlace(s, 4.5)!.x - lorePlace(s)!.x) < 30, "it and its last wagon are on the rails");
    // Off at the first three points; once it is past the third, the second and third straight again; off at the fourth.
    for (const n of [1, 2, 3, 4]) loreSwitch(s, n, true);
    const coal = s.items.filter((i) => i.kind === "Kohle").length;
    for (let t = 0; t < 30000 && !l.wrecked; t++) {
      if ((l.pos as string) === "x5") loreSwitch(s, 2, false), loreSwitch(s, 3, false);
      rules.tick(s);
    }
    assert.ok(l.wrecked && l.crashed && !l.moving, `it wrecks (${l.pos})`);
    assert.ok(s.items.filter((i) => i.kind === "Kohle").length - coal >= 30, "its coal lies about");
    assert.ok(s.story.events!.includes("Lorenbahn_geloest"));
    // The sunken ship's pump: nobody's, its drains asleep; a gnome at the machine in the bow (swf_090b) makes it the
    // player's with its one thing known.
    assert.ok(s.story.pump && !s.story.pump.building && (s.water?.idle?.length ?? 0) >= 10, `the pump and its drains (${s.water?.idle?.length})`);
    const machine = s.story.triggers.find((x) => x.kind === "Trigger_swf_unq_drache_maschine")!;
    assert.ok(machine, "the machine's trigger");
    // (Woken and free first: one asleep in its tent would be put back in its bed.)
    Object.assign(s.gnomes[0], { at: machine.at, job: null, sleeping: false, path: [] });
    for (let t = 0; t < 30; t++) rules.tick(s);
    const pump = s.buildings.find((b) => b.kind === "TitanicPumpe");
    assert.ok(s.story.played.includes("swf_090b") && pump?.owner === 0 && s.players[0].known.includes("Titanic_abpumpen"), "the pump is the player's");
    assert.ok(Math.abs(pump!.x + pump!.w / 2 - s.story.pump!.x) <= 1 && s.tiles[pump!.y * s.w + Math.floor(s.story.pump!.x)] === 0, "where the template put it");
    // (The way on, the sulphur bridge's cave, is in the world since 2026-11-21; where a seed has room for it it is one piece.)
    assert.ok(below.filter((n) => n === "swf_unq_bruecke").length <= 1);
    // The jungle left behind, the chapter's scene over: nobody has won, the game runs on.
    s.story.left = s.tick + 1;
    for (let t = 0; t < 30; t++) rules.tick(s);
    assert.ok(!s.winners);
    // Without the zone the jungle's end is the game's.
    const j = await grownJungle(seed, 265, 60);
    j.story.left = j.tick + 1;
    for (let t = 0; t < 30; t++) rules.tick(j);
    assert.deepEqual(j.winners, [0]);
  });

test("the hermit's farm is found half burnt down (hitpoints 0.1) and is the world's own, no clan's", { skip: !have && "no game-assets" }, async () => {
  const { loadLevel } = await import("../src/world/level.ts");
  const { rules } = await import("../src/jungle/rules.ts");
  const { WORLD_OWNER } = await import("../src/jungle/state.ts");
  const level = await loadLevel(files, 1);
  const s = rules.create({ seed: 1, players: [{ name: "a", controller: "human" }], scenario: "visit:urw_unq_einsiedler", options: { level, catalog: catalog() } } as never);
  const st = s.level!.stamps!.find((t) => t.name === "urw_unq_einsiedler")!;
  assert.ok(st, "the cave grew");
  const farm = s.buildings.find((b) => b.kind === "Farm" && Math.abs(b.x - st.x - 24) <= 3);
  assert.ok(farm, "his farm");
  assert.equal(farm!.hp, 0.1);
  assert.equal(farm!.owner, WORLD_OWNER);
});

test("the riddle cave's earth plugs are two tiles wide in its hard rock, as the template paints them (the engine)", { skip: !have && "no game-assets" }, async () => {
  const { loadLevel, TILE } = await import("../src/world/level.ts");
  const { rules } = await import("../src/jungle/rules.ts");
  const level = await loadLevel(files, 1);
  const s = rules.create({ seed: 1, players: [{ name: "a", controller: "human" }], scenario: "visit:urw_unq_raetsel_001", options: { level, catalog: catalog() } } as never);
  const st = s.level!.stamps!.find((t) => t.name === "urw_unq_raetsel_001")!;
  const tile = (x: number, y: number) => s.tiles[(st.y + y) * s.w + st.x + x];
  // Its overlook's trigger keeps the template's depth: the scene's gnome looks down from the front (13.1), not the wall.
  assert.equal(s.story.triggers.find((t) => t.kind === "Trigger_wusch")?.z, 13.1);
  // Under the water chamber (x 13-14, y 15-17) and above the treasure room (x 25-26, y 20-24); hard on both sides.
  for (const [x0, y0, y1] of [[13, 15, 17], [25, 20, 24]]) {
    for (let y = y0; y <= y1; y++) {
      assert.equal(tile(x0, y), TILE.EARTH, `${x0},${y}`);
      assert.equal(tile(x0 + 1, y), TILE.EARTH, `${x0 + 1},${y}`);
      // Beside the plug: hard rock, or the room the plug opens into (its last row), never more earth.
      assert.notEqual(tile(x0 - 1, y), TILE.EARTH, `${x0 - 1},${y}`);
      assert.notEqual(tile(x0 + 2, y), TILE.EARTH, `${x0 + 2},${y}`);
    }
  }
});

test("the level's scenery with a collision map blocks a building's box (has_cmap; The engine)", { skip: !have && "no game-assets" }, async () => {
  const { loadLevel } = await import("../src/world/level.ts");
  const { rules, placeable } = await import("../src/jungle/rules.ts");
  const collide = JSON.parse(readFileSync(new URL("../../../game-assets/world/collide.json", import.meta.url), "utf8"));
  const level = await loadLevel(files, 1);
  const s = rules.create({ seed: 1, players: [{ name: "a", controller: "human" }], options: { level, catalog: catalog(), collide } } as never);
  assert.ok((s.scenery?.length ?? 0) > 5, `scenery boxes (${s.scenery?.length})`);
  // The start's deco mushrooms (Dummy_Pilze_05_c, flusslandschaft.3db): no tent over them at their depth, one beside them.
  const m = level!.objects.find((o) => o.cls === "Dummy_Pilze_05_c")!;
  const y = Math.floor(m.y - 0.01);
  const fits = (x: number, z: number) => placeable(s, "Zelt", x, y, undefined, undefined, z);
  const near = [-2, -1, 0, 1].map((dx) => Math.floor(m.x) + dx - 1);
  assert.ok(near.some((x) => fits(x, m.z) === "something already stands there"), near.map((x) => `${x}: ${fits(x, m.z)}`).join("; "));
  const plain = { ...s, scenery: undefined };
  assert.ok(near.some((x) => placeable(plain, "Zelt", x, y, undefined, undefined, m.z) === null), "fits there without the scenery");
});

test("the world catalogs are what re/tools/world_catalog.ts makes of the files today (no catalog left behind its parser)", { skip: !have && "no game-assets" }, async () => {
  const { execFileSync } = await import("node:child_process");
  const tool = new URL("../../../re/tools/world_catalog.ts", import.meta.url).pathname;
  const collide = new URL("../../../game-assets/world/collide.json", import.meta.url).pathname;
  for (const zone of ["Urwald", "Metall", "Kristall", "Lava", "Ende", "Multi"]) {
    const made = execFileSync(process.execPath, ["--experimental-strip-types", "--no-warnings", tool, D, zone, collide], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 26 });
    const file = new URL(`../../../game-assets/world/${zone.toLowerCase()}.json`, import.meta.url).pathname;
    assert.ok(made === readFileSync(file, "utf8"), `game-assets/world/${zone.toLowerCase()}.json is stale: node --experimental-strip-types re/tools/world_catalog.ts game-assets/data ${zone} > it`);
  }
});

test("a cave grown later keeps buildings out with its collision boxes and scenery; a game from before gets them once", { skip: !have && "no game-assets" }, async () => {
  const { loadLevel } = await import("../src/world/level.ts");
  const { rules, placeable } = await import("../src/jungle/rules.ts");
  const { addOldBlockers, growDown } = await import("../src/jungle/grow.ts");
  const collide = JSON.parse(readFileSync(new URL("../../../game-assets/world/collide.json", import.meta.url), "utf8"));
  const level = await loadLevel(files, 1);
  const s = rules.create({ seed: 1, players: [{ name: "a", controller: "human" }], options: { level, catalog: catalog(), collide } } as never) as import("../src/jungle/state.ts").State;
  const start = s.level.stamps!.length;
  growDown(s, 265, 150);
  const grownPieces = s.level.stamps!.slice(start);
  assert.ok(grownPieces.length >= 3, `pieces grown (${grownPieces.map((p) => p.name)})`);
  // The boxes of the pieces grown (theirs: within their rects), the invisible ones among them.
  const inGrown = (b: import("../src/jungle/state.ts").SceneryBox) => grownPieces.some((p) => b[1] > p.x - s.level.x0 && b[0] < p.x - s.level.x0 + p.w! && b[3] > p.y - s.level.y0 && b[2] < p.y - s.level.y0 + p.h!);
  const grownBoxes = s.scenery!.filter(inGrown);
  assert.ok(grownBoxes.some((b) => b[6]?.startsWith("Info_Coll_")), `the collision boxes of ${grownPieces.map((p) => p.name)}`);
  // One of them keeps a tent out at its depth where the tent would fit without it.
  const plain = { ...s, scenery: undefined };
  const kept = grownBoxes.some((b) => {
    const y = Math.floor(b[3] - 0.01);
    const z = (b[4] + b[5]) / 2;
    return [-3, -2, -1, 0, 1, 2].some((dx) => {
      const x = Math.floor((b[0] + b[1]) / 2) + dx;
      return placeable(plain, "Zelt", x, y, undefined, undefined, z) === null && placeable(s, "Zelt", x, y, undefined, undefined, z) === "something already stands there";
    });
  });
  assert.ok(kept, "a grown cave's box keeps a tent out");
  // A game saved before: without the collision boxes, never healed. Once, it gets every box the pieces of the catalog in
  // its world have (not the start's two beside the catalog: the voodoo camp and the painted cave) and nothing twice;
  // what was dug since stays free of them.
  const elsewhere = s.level.stamps!.filter((t) => !s.catalog!.pieces.some((p) => p.n === t.name));
  assert.deepEqual(elsewhere.map((t) => t.name).sort(), ["urw_unq_hoehlenmalerei", "urw_unq_vodo_001_a"]);
  const theirs = (b: import("../src/jungle/state.ts").SceneryBox) => elsewhere.some((p) => b[1] > p.x - s.level.x0 && b[0] < p.x - s.level.x0 + p.w! && b[3] > p.y - s.level.y0 && b[2] < p.y - s.level.y0 + p.h!);
  const all = s.scenery!.map((b) => b.join(","));
  s.scenery = s.scenery!.filter((b) => !b[6]?.startsWith("Info_Coll_") || theirs(b));
  delete s.healed?.blockers;
  addOldBlockers(s);
  const again = s.scenery!.map((b) => b.join(","));
  const key = (b: string) => b.split(",").map((v, k) => (k < 6 ? Math.round(Number(v) * 100) / 100 : v)).join(",");
  assert.deepEqual(new Set(again.filter((b) => b.includes("Info_Coll_")).map(key)), new Set(all.filter((b) => b.includes("Info_Coll_")).map(key)));
  assert.equal(again.length, all.length, "nothing twice");
  const n = s.scenery!.length;
  addOldBlockers(s);
  assert.equal(s.scenery!.length, n, "once");
});

test("the Peacers' bar stands on its own floor: its counter is reached (urw_unq_vodo_002_a's foot over a dip)", { skip: !have && "no game-assets" }, async () => {
  const { loadLevel } = await import("../src/world/level.ts");
  const { rules } = await import("../src/jungle/rules.ts");
  const { reach, stand } = await import("../src/jungle/world.ts");
  const level = await loadLevel(files, 1);
  const s = rules.create({ seed: 1, players: [{ name: "a", controller: "human" }], scenario: "visit:urw_unq_vodo_003_a:261:SecondContact", options: { level, catalog: catalog() } } as never);
  const bar = s.buildings.find((b) => b.kind === "Bar" && b.owner !== 0)!;
  assert.ok(bar, "the Peacers' bar");
  const counter = bar.y * s.w + Math.floor(bar.x + bar.w / 2 - 0.16);
  assert.ok(stand(s, counter), "its counter has a floor");
  const g = s.gnomes.find((x) => x.owner === bar.owner)!;
  assert.ok(reach(s, g.at).has(counter), "and its keeper gets there");
});

// The map moves on with the clan (story.tcl check_uebergang, `map move 0 4`: growth.ts moveMap), so the world under
// the gate has nearly the whole map for itself and every story cave of it finds room. Without the move (2026-11-22)
// the sulphur bridge's cave missed in seeds 1, 2 and 5: its turn came with too few rows left over the map's end.
for (const seed of [1, 5, 12])
  test(`the sulphur bridge's cave is in the world (seed ${seed})`, { skip: !have && "no game-assets" }, async () => {
    const s = await grownJungle(seed, 265, 900, withZone(catalog(), "Metall", "swf_", JSON.parse(readFileSync(M, "utf8")) as Catalog));
    for (const cave of ["swf_unq_lore", "swf_troll_wasser_raetzel", "swf_unq_titanic", "swf_ei", "swf_uebergang_kris"]) assert.ok(s.growth!.used.includes(cave), `${cave} of ${s.growth!.used.join(" ")}`);
    assert.ok(s.story.bridge, "the bridge's story is set up");
    assert.ok((s.growth!.off ?? 0) > 150 && s.growth!.off! % 4 === 0, `the map's offset (${s.growth!.off})`);
    // sm_draw_stone -exlimit: the middle row of each barrier piece (the gate, the dragon, the bridge) is stone or open
    // from one side of the map to the other, so there is no digging round it.
    const { TILE } = await import("../src/world/level.ts");
    for (const name of ["urw_unq_metalltor", "swf_unq_drache", "swf_unq_bruecke"]) {
      const st = s.level.stamps!.find((x) => x.name === name)!;
      const row = st.y + (st.h! >> 1) - s.level.y0;
      const rock = [];
      // (The painter leaves the map's last column out, the engine: one tile, no way for a gnome.)
      for (let x = 0; x < s.w - 1; x++) if (s.tiles[row * s.w + x] === TILE.EARTH || s.tiles[row * s.w + x] === TILE.SAND) rock.push(x);
      // (Rock inside a piece stamped there is the piece's own: the pieces go over the stone, story.tcl generate_next.)
      const inPiece = (x: number) => s.level.stamps!.some((p) => x + s.level.x0 >= p.x && x + s.level.x0 < p.x + (p.w ?? 0) && row + s.level.y0 >= p.y && row + s.level.y0 < p.y + (p.h ?? 0));
      assert.deepEqual(rock.filter((x) => !inPiece(x)), [], `${name}: diggable rock beside it in row ${row}: ${rock.join(" ")} (piece ${st.x}..${st.x + st.w!})`);
    }
  });

// Under the sulphur bridge the crystal world grows (CampaignInit.tcl sm_add_zone "Kristall"): the old castle with its
// gallery, the siren's cave with the mirror riddle, the Brains' cave with their machine, and the way on to the lava.
for (const seed of [1, 7])
  test(`under the sulphur bridge the crystal world grows (seed ${seed}): the castle, the siren, the Brains and the way on`, { skip: (!have || !existsSync(K)) && "no game-assets" }, async () => {
    const metal = withZone(catalog(), "Metall", "swf_", JSON.parse(readFileSync(M, "utf8")) as Catalog);
    const s = await grownJungle(seed, 265, 1500, withZone(metal, "Kristall", "kris_", JSON.parse(readFileSync(K, "utf8")) as Catalog));
    for (const cave of ["kris_sandburg_trollburg", "kris_sirene", "kris_brainsA", "kris_uebergang"]) assert.ok(s.growth!.used.includes(cave), `${cave} of ${s.growth!.used.join(" ")}`);
    const triggers = s.story.triggers.map((t) => t.kind as string);
    for (const t of ["Trigger_Crystal_Burg_entdeckt", "Trigger_Crystal_Bilderraetsel", "Trigger_Crystal_Lorelei_Entfuehrung", "Trigger_Brains_139_Betreten", "Trigger_Crystal_Brains_Erfindung"]) assert.ok(triggers.includes(t), t);
    const C = s.story.crystal!;
    assert.equal(C.hooks?.length, 8, "the gallery's eight hooks");
    assert.ok(C.collector && C.siren && C.gate && C.machine && C.wheel, "the collector, the siren, the gate, the Brains' machine and wheel");
    assert.ok((C.reflectors ?? []).some((r) => r.first) && (C.reflectors ?? []).some((r) => r.destroy === "Lorelei"), "the first reflector and the siren's");
    assert.equal((s.switches ?? []).filter((w) => w.cls === "Laseremitter").length, 4, "four laser emitters");
    for (const m of ["Info_Pos_Uebergang_KL_1", "Info_Pos_Uebergang_KL_2", "Info_Pos_TrollSpeier"]) assert.ok(s.story.infos?.some((i) => i.cls === m), m);
    assert.ok(s.clans.some((c) => c?.name === "Brains"), "the Brains' clan");
  });

// Through the crystal gate the lava world grows (CampaignInit.tcl sm_add_zone "Lava"): the dragon mother's cave, the
// cathedral of the fourth ring with its lava riddle, the Vampires' settlement with the anvil, and Fenris's cave. The
// dragon mother's cave failed every generation until 2026-12-02 (two of its pieces open into one block; the way routed
// there met one of them only, growth.ts routeBetween), and every cave after it waits for it (-mindist).
test("through the crystal gate the lava world grows: the dragon mother, the cathedral, the Vampires, Fenris", { skip: (!have || !existsSync(L)) && "no game-assets" }, async () => {
  const j = (p: string) => JSON.parse(readFileSync(p, "utf8")) as Catalog;
  const cat = withZone(withZone(withZone(catalog(), "Metall", "swf_", j(M)), "Kristall", "kris_", j(K)), "Lava", "lava_", j(L));
  const s = await grownJungle(1, 265, 1700, cat);
  for (const cave of ["lava_drachenmama", "lava_unq_4thring", "lava_vampy_siedlung", "lava_unq_fenris"]) assert.ok(s.growth!.used.includes(cave), `${cave} of ${s.growth!.used.join(" ")}`);
  const L_ = s.story.lava!;
  assert.ok(L_.riddle && L_.anvil, "the riddle's controller and the anvil");
  assert.ok((L_.pumps ?? []).length >= 5 && (L_.arrows ?? []).length >= 4 && (L_.flamers ?? []).length >= 1, "pumps, arrows, flamethrowers");
  for (let n = 1; n <= 6; n++) assert.ok(s.switches?.some((w) => w.cls === `Schalter_knopf_lava_${n}`), `button ${n}`);
  assert.ok((s.doors ?? []).some((d) => d.cls === "Tuer_LavaK"), "the lava doors");
  assert.ok(s.creatures.filter((c) => c.kind === "Lavabrut").length >= 10, "the lava broods");
  assert.ok(s.creatures.some((c) => c.kind === "Drache" && c.mama), "the dragon mother");
  assert.ok((s.water?.sources ?? []).some((w) => (w.medium ?? 1) >= 3), "lava springs");
  assert.ok((s.story.lifts ?? []).some((l) => l.link) && (s.story.lifts ?? []).some((l) => l.asleep), "fog lifters coupled and asleep");
  // The story (lavastory.ts, fenris.ts): its triggers, Fenris in his hall with his jug, plug, toy and full bath, his
  // places, where he is told of the anvil and the ring, and the anvil a gnome is sent to work.
  const kinds = ["Trigger_Lava_170", "Trigger_Lava_175_220_Drachenbaby", "Trigger_Lava_175c", "Trigger_lav_177", "Trigger_lav_183", "Trigger_Lava_250", "Trigger_Lava_300_Feuerring"];
  assert.deepEqual(kinds.filter((k) => !s.story.triggers.some((t) => t.kind === k)), []);
  assert.ok(s.creatures.some((c) => c.kind === "Fenris"), "Fenris");
  assert.deepEqual(["Fenris_Krug", "Fenris_Stoepsel", "Quietschewiggle"].filter((c) => !L_.things?.some((t) => t.cls === c && s.switches?.some((w) => w.id === t.sw && w.hall))), []);
  assert.equal(L_.tub?.full, true, "his bath, full");
  assert.ok(L_.marks?.Trigger_Fenris_200a && L_.marks.Trigger_Fenris_300a, "where he is told");
  assert.deepEqual(["walkarea", "chairstanding", "chairsitting", "bath"].filter((r) => !s.story.infos?.some((i) => i.cls === "Info_Fenris" && i.role === r)), []);
  assert.ok(s.switches?.some((w) => w.cls === "Amboss" && w.hall && w.id === L_.anvil!.sw), "the anvil's switch");
  // Fenris's hidden halls (story.tcl generate_next :257-263, growth.ts HALLS): the throne room with the jungle's first
  // troll fortress and again with the crystal world's old castle, the throne in the water with the sunken ship's stairs,
  // the lava bath with the old castle; each with his figure and the trigger of its interlude, asleep (interludes.ts).
  const halls = (s.level.stamps ?? []).filter((st) => /^lava_unq_fenris_00[123]$/.test(st.name)).map((st) => `${st.name}@${st.x}`).sort();
  assert.deepEqual(halls, ["lava_unq_fenris_001@4", "lava_unq_fenris_001@44", "lava_unq_fenris_002@4", "lava_unq_fenris_003@12"]);
  const n = (k: string) => s.story.triggers.filter((t) => t.kind === k && !t.awake).length;
  assert.deepEqual([n("Trigger_Fenris_43a"), n("Trigger_Fenris_131a"), n("Trigger_Fenris_135a"), n("Trigger_Fenris_144a")], [2, 1, 1, 2]);
  const figures = (s.story.actors ?? []).filter((a) => a.kind.startsWith("Fenris_")).map((a) => a.kind).sort();
  assert.deepEqual(figures, ["Fenris_001", "Fenris_001", "Fenris_002", "Fenris_003"]);
});

// A look at a story cave (scenario "visit:<cave>") digs down to that cave and no further: past a gate under it the map
// moved on and the view kept below the gate's marker, so a visit to a cave above a gate showed black (2026-12-02:
// Fenris's throne room at the jungle's left edge, and every jungle cave since 2026-11-22). Under the gate it is moved.
test("a visit digs down to its cave only: Fenris's jungle hall leaves the map where it was, a metal cave moves it on", { skip: (!have || !existsSync(L)) && "no game-assets" }, async () => {
  const { loadLevel } = await import("../src/world/level.ts");
  const { rules } = await import("../src/jungle/rules.ts");
  const j = (p: string) => JSON.parse(readFileSync(p, "utf8")) as Catalog;
  const cat = withZone(withZone(withZone(catalog(), "Metall", "swf_", j(M)), "Kristall", "kris_", j(K)), "Lava", "lava_", j(L));
  const visit = async (cave: string) => {
    const level = await loadLevel(files, 1);
    return rules.create({ seed: 1, players: [{ name: "a", controller: "human" }], scenario: `visit:${cave}`, options: { level, catalog: cat } } as never);
  };
  const hall = await visit("lava_unq_fenris_001");
  const st = hall.level.stamps!.find((t) => t.name === "lava_unq_fenris_001")!;
  assert.ok(st, "the hall grew");
  assert.equal(hall.growth!.off ?? 0, 0, "the map not moved on past the gate");
  const g = hall.gnomes.find((x) => x.owner === 0)!;
  const [gx, gy] = [g.at % hall.w, Math.floor(g.at / hall.w)];
  assert.ok(gx >= st.x && gx < st.x + st.w! && gy >= st.y && gy < st.y + st.h!, `the clan in the hall (${gx},${gy})`);
  const lore = await visit("swf_unq_lore_001");
  assert.ok(lore.level.stamps!.some((t) => t.name === "swf_unq_lore_001") && (lore.growth!.off ?? 0) > 150, `the metal world's cave, the map moved on (${lore.growth!.off})`);
});
