import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { GROUND_LAYERS, buildMesh, compose, floorSpots, parseBdb, parseL2m, parsePmp, templateLayer2, templateObjects, templatePmp } from "../src/world/terrain.ts";

// The original files (game-assets/data, from the owner's install): skipped where they aren't checked out.
const D = new URL("../../../game-assets/data/", import.meta.url).pathname;
const have = existsSync(D + "BlockDB1.BDB");

test("the jungle start builds from the original BlockDB and its template", { skip: !have && "no game-assets/data" }, () => {
  const bdb = parseBdb(new Uint8Array(readFileSync(D + "BlockDB1.BDB")));
  assert.equal(bdb.count, 118688);
  const tcl = readFileSync(D + "Templates/urw_unq_start.tcl", "utf8");
  assert.equal(templatePmp(tcl), "data/templates/unq_start.pmp");
  const pmp = parsePmp(new Uint8Array(readFileSync(D + "Templates/unq_start.pmp")));
  assert.deepEqual([pmp.w, pmp.h], [60, 36]);
  assert.equal(templateLayer2(tcl), "data/templates/urw_unq_start.l2m");
  const l2m = parseL2m(new Uint8Array(readFileSync(D + "Templates/urw_unq_start.l2m")));
  assert.deepEqual([l2m?.w, l2m?.h], [60, 36]);
  const world = compose([{ pmp, l2m, x: 208, y: 0 }], 184, 0, 108, 64);
  const mesh = buildMesh(bdb, world);
  const verts = mesh.positions.length / 3;
  assert.ok(mesh.positions.every(Number.isFinite), "no NaN vertices");
  assert.ok(verts / 3 > 2000);
  assert.equal(mesh.earth.length, verts);
  assert.ok(mesh.earth.some((e) => e === 0) && mesh.earth.some((e) => e === 1), "stone and plain earth both show");
  assert.ok(mesh.layers.every((l) => l >= 0 && l < GROUND_LAYERS.length));
  // The template's moss (its second layer) reaches the mesh: some tiles wear a detail other than bare urw_0000.
  assert.ok(mesh.layers.some((l, i) => i % 3 === 2 && l > 30));
  assert.ok(floorSpots(bdb, world).length > 10);
  const gnomes = templateObjects(tcl, 208, 0).filter((o) => o.cls === "Zwerg");
  assert.equal(gnomes.length, 5);
  assert.ok(gnomes.every((g) => g.x > 208 && g.x < 268 && Math.abs(g.y - 30.5) < 0.2));
});

test("a new colony meets none of the jungle's placed trolls (they ask for aggressivity 0.75 and more)", { skip: !have && "no game-assets/data" }, async () => {
  const { loadLevel } = await import("../src/world/level.ts");
  const { newState } = await import("../src/jungle/state.ts");
  // The game asks for lower-case "data/..." names; the install's are mixed case.
  const { readdirSync } = await import("node:fs");
  const index = new Map<string, string>();
  for (const f of readdirSync(D, { recursive: true }) as string[]) index.set("data/" + f.toLowerCase(), D + f);
  const files = async (name: string) => (index.has(name.toLowerCase()) ? new Uint8Array(readFileSync(index.get(name.toLowerCase())!)) : null);
  const level = await loadLevel(files, 1);
  assert.ok(level);
  const placed = level.objects.filter((o) => o.cls === "Troll");
  assert.ok(placed.some((o) => o.aggr && o.aggr[0] > 0.5), "the files' trolls carry their range");
  const s = newState({ seed: 1, players: [{ name: "a", controller: "human" }], options: { level } } as never);
  assert.equal(s.creatures.filter((c) => c.kind === "Troll").length, 0);
  assert.ok(s.creatures.length > 0, "the meek ones stay");
});

test("the voodoo camp stands with its clan's fire and tent, and its two gnomes come at the first contact", { skip: !have && "no game-assets/data" }, async () => {
  const { loadLevel } = await import("../src/world/level.ts");
  const { newState, CLAN0, xyOf } = await import("../src/jungle/state.ts");
  const { rules } = await import("../src/jungle/rules.ts");
  const { readdirSync } = await import("node:fs");
  const index = new Map<string, string>();
  for (const f of readdirSync(D, { recursive: true }) as string[]) index.set("data/" + f.toLowerCase(), D + f);
  const files = async (name: string) => (index.has(name.toLowerCase()) ? new Uint8Array(readFileSync(index.get(name.toLowerCase())!)) : null);
  const level = await loadLevel(files, 1);
  assert.ok(level);
  const s = newState({ seed: 1, players: [{ name: "a", controller: "human" }], options: { level } } as never);
  const camp = s.buildings.filter((b) => b.owner === CLAN0);
  assert.deepEqual(camp.map((b) => b.kind).sort(), ["Feuerstelle", "Zelt"]);
  assert.equal(s.clans[0]?.name, "Voodoo");
  assert.equal(s.story.waiting?.length, 2);
  assert.equal(s.gnomes.filter((g) => g.owner === CLAN0).length, 0, "stand-ins until they are met");
  // A gnome of ours walks up to the trigger.
  const t = s.story.triggers.find((x) => x.kind === "Trigger_FirstContact");
  assert.ok(t);
  s.gnomes[0].at = t.at;
  s.tick = 100;
  for (let k = 0; k < 10; k++) rules.tick(s);
  assert.equal(s.gnomes.filter((g) => g.owner === CLAN0).length, 2);
  assert.ok(s.story.played.includes("ErsterKontakt"));
  // They keep to their camp.
  for (let k = 0; k < 600; k++) rules.tick(s);
  const [fx] = xyOf(s, camp[0].y * s.w + camp[0].x);
  for (const g of s.gnomes.filter((x) => x.owner === CLAN0)) assert.ok(Math.abs(xyOf(s, g.at)[0] - fx) <= 14, `${g.name} stays by the fire`);
});
