// The crystal world's own rules beside its scenes (crystal.ts; Lorelei.tcl, Kristallwelt.tcl, rh_methods.tcl): the
// emitters' beams, the giant hamster in the Brains' wheel, and which of a template's things the rules draw.
import assert from "node:assert/strict";
import { test } from "node:test";
import { atWar } from "../src/jungle/clan.ts";
import { CRYSTAL, emitterTurn } from "../src/jungle/crystal.ts";
import { rules } from "../src/jungle/rules.ts";
import { type State, at, ruledThings } from "../src/jungle/state.ts";

const scene = (id: string) => rules.create(rules.scenes!.find((x) => x.id === id)!.setup as never) as State;
const run = (s: State, n: number) => {
  for (let k = 0; k < n; k++) rules.tick!(s);
};

test("an emitter turned away shines along its own way; turned right, into the collector's link point", () => {
  const s = scene("story:kri_144");
  run(s, 20);
  const C = s.story.crystal!;
  const w = s.switches!.find((x) => x.cls === "Laseremitter")!;
  const col = C.collector!;
  const H = CRYSTAL.laser.lift;
  const mine = () => C.beams!.find((b) => Math.abs(b[0] - ((w.at % s.w) + w.dx)) < 1e-6 && b[6] === 0)!;
  assert.equal(w.step, 7);
  // (Turned away: 4 along its way, twice that in depth, from its link point.)
  const t = emitterTurn(s, w);
  const off = mine();
  assert.ok(Math.abs(off[3] - (off[0] - Math.sin(t) * 4)) < 1e-6 && Math.abs(off[5] - (off[2] + Math.cos(t) * 8)) < 1e-6, off.join(" "));
  assert.ok(Math.abs(off[1] - (Math.floor(w.at / s.w) + 0.5 - H.emitter)) < 1e-6);
  // Pushed once more it stands at 0 and faces the collector: its beam ends at the collector's link point (the chain
  // breaks the siren's crystal at once here; the emitters shine on).
  w.step = 0;
  run(s, 20);
  assert.ok(C.siren?.gone);
  const on = mine();
  assert.deepEqual(on.slice(3, 6), [col.x, col.y - H.collector, col.z]);
  // (Facing it: the engine's roty toward the collector turns +z onto the way to it, get_anglexz.)
  const [dx, dz] = [col.x - on[0], col.z - on[2]];
  const r = emitterTurn(s, w);
  assert.ok(Math.abs(-Math.sin(r) - dx / Math.hypot(dx, dz)) < 1e-9 && Math.abs(Math.cos(r) - dz / Math.hypot(dx, dz)) < 1e-9);
});

test("the giant hamster runs in the Brains' wheel, nobody's foe; the ring taken while the machine runs, the wheel bursts and it is loose", () => {
  const s = scene("story:brains");
  // No disco shown to them: the machine runs on when the ring is taken.
  s.buildings = s.buildings.filter((b) => b.kind !== "Disco");
  run(s, 40);
  const C = s.story.crystal!;
  assert.ok(C.wheel?.hamster && !s.creatures.some((c) => c.kind === "Riesenhamster"), "in its wheel, no creature of its own");
  const ring = s.items.find((i) => i.kind === "Ring_Der_Magie")!;
  s.items = s.items.filter((i) => i !== ring);
  run(s, 20);
  assert.ok(s.story.played.includes("brains_hebel_b_148"));
  assert.ok(C.wheel!.broken && !C.wheel!.hamster);
  const h = s.creatures.find((c) => c.kind === "Riesenhamster");
  assert.ok(h, "loose");
  assert.equal(h!.at, at(s, 21, Math.floor(C.wheel!.y - 0.01)));
  const brains = s.clans.findIndex((c) => c?.name === "Brains");
  if (brains >= 0) assert.ok(atWar(s, 0, brains));
});

test("a template's doors, switches and the crystal world's moving things are the rules' own, never also its scenery", () => {
  const objs = ["Tuer_metall", "Schalter_knopf_metall", "Tuer_kristall", "Laserraetseltuer", "Trolltor_links", "Laseremitter", "Brainmaschine_Schalter", "Lorelei", "Kristalltor", "Brainmaschine", "Riesenlaufrad", "Riesenhamster", "Kristallaufzug", "kris_kristall_a", "Reflektor", "Lasercollector"].map((cls, k) => ({ cls, x: k * 3 + 0.5, y: 5.5, z: 9 }));
  const ruled = ruledThings(objs);
  const of = (cls: string) => ruled(objs.find((o) => o.cls === cls)!);
  for (const cls of ["Tuer_metall", "Schalter_knopf_metall", "Tuer_kristall", "Laserraetseltuer", "Trolltor_links", "Laseremitter", "Brainmaschine_Schalter", "Lorelei", "Kristalltor", "Brainmaschine", "Riesenlaufrad", "Riesenhamster", "Kristallaufzug"]) assert.ok(of(cls), cls);
  // (The reflectors and the collector never change: the template's scenery.)
  for (const cls of ["kris_kristall_a", "Reflektor", "Lasercollector"]) assert.ok(!of(cls), cls);
});

test("the Brains' machine room: its collision boxes go once the player's gnome has been in, and the Brains set up no box again", async () => {
  const { addScenery, CLAN0 } = await import("../src/jungle/state.ts");
  const { clanAi } = await import("../src/jungle/clan.ts");
  const s = scene("story:brains");
  // Trigger_Brains_139_Betreten and kris_unq_brains_007_a's two long boxes 34 to its left (one more beyond its reach).
  const T = { x: 30, y: 10 };
  s.story.triggers.push({ kind: "Trigger_Brains_139_Betreten", at: at(s, T.x, T.y), z: 13 });
  s.collide = { Info_Coll_o: [-620, 620, -400, -220, 220] };
  s.scenery = [];
  addScenery(s, [-4, 3, 6].map((dx) => ({ cls: "Info_Coll_o", x: T.x - 34 + dx + 4, y: T.y + 0.5, z: 7, rot: 0 }) as never));
  assert.equal(s.scenery.length, 3);
  const g = s.gnomes.find((x) => x.owner === 0)!;
  g.at = at(s, T.x - 3, T.y);
  for (let k = 0; k < 3 * 20 && s.story.triggers.some((t) => t.kind === "Trigger_Brains_139_Betreten"); k++) rules.tick!(s);
  assert.ok(s.story.played.includes("Brains_139_Betreten"), "the scene played");
  // (destroy_overload: `obj_query this -class Info_Coll_o -pos {x-34 y z} -range 10`, deleted.)
  assert.deepEqual(s.scenery.map((b) => (b[0] + b[1]) / 2), [T.x - 34 + 10]);
  const b = s.clans.findIndex((c) => c?.name === "Brains");
  if (b >= 0) assert.equal(clanAi(s.clans[b]!).noPlace, true, "DontPlaceArea: no box set up anywhere");
  void CLAN0;
});

test("a clan whose DontPlaceArea is set sets up none of its boxes: std_ai.tcl's test of it refuses every place", async () => {
  const { readGameFile } = await import("../../client/gameFiles.ts");
  const { addBox, CLAN0 } = await import("../src/jungle/state.ts");
  const { clanAi } = await import("../src/jungle/clan.ts");
  const setup = await (rules as unknown as { prepare: (o: unknown, f: unknown) => Promise<unknown> }).prepare({ seed: 1, players: [{ name: "A", controller: "human" }], options: {} }, readGameFile);
  const s = rules.create(setup as never) as State;
  s.clans[0] = { name: "Voodoo", controller: "ai", marks: [], known: ["Feuerstelle", "Zelt"] } as unknown as State["clans"][number];
  for (const g of s.gnomes.slice(0, 2)) s.gnomes.push({ ...structuredClone(g), id: s.nextId++, owner: CLAN0, job: null, path: [] });
  addBox(s, "Zelt", CLAN0, s.gnomes.find((x) => x.owner === CLAN0)!.at);
  const unpacks = () => rules.ai!(s, CLAN0 as never).filter((c) => c.c === "unpack");
  assert.equal(unpacks().length, 1, "its tent set up at home");
  clanAi(s.clans[0]!).noPlace = true;
  assert.equal(unpacks().length, 0);
});
