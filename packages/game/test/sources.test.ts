// The workshops' particle sources (view/sources.ts): the scripts' rows by slot, what switches each (the plans' steps,
// the bathers, the rules), and never more alive than a source's cap.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BEATS, SOURCES, type SourceState, sourceNow } from "../src/view/sources.ts";
import * as THREE from "three";
import { BODY_TYPES, GROUND_TYPES, Particles } from "../src/view/particles.ts";
import { BATH, type BuildingKind } from "../src/jungle/data.ts";
import { MACHINE_PLANS, PLANS, workPlan } from "../src/jungle/workplan.ts";

const idle: SourceState = { on: [], chips: false, dust: false, guest: false, fire: [] };

test("sources: the fireplace burns while it stands and its bench gives dust and chips (feuerstelle.tcl init)", () => {
  const f = SOURCES.Feuerstelle!;
  assert.deepEqual(Object.values(f).map((s) => [s.type, s.on]), [[0, "built"], [19, "dust"], [26, "chips"]]);
  assert.deepEqual(f[0].off, [0, -0.1, 0]);
});

test("sources: the brewery's fire, two smokes and steam are always on (brauerei.tcl init)", () => {
  assert.deepEqual(Object.values(SOURCES.Brauerei!).filter((s) => s.on === "built").map((s) => s.type), [0, 6, 6, 11]);
});

test("sources: what burns while a workshop stands, by its init (the laboratory's fire and smoke, the reactor's glow, the industrial kitchen's lamps, the weapon smithy's and the steam hammer's fires)", () => {
  const always = (k: BuildingKind) => Object.entries(SOURCES[k]!).filter(([, s]) => sourceNow(s, 0, idle).on).map(([slot]) => Number(slot));
  assert.deepEqual(always("Labor"), [0, 1]);
  assert.deepEqual(always("Reaktor"), [0]);
  assert.deepEqual(always("Industriekueche"), [2, 3, 4, 5]);
  assert.deepEqual(always("Waffenschmiede"), [0, 1]);
  assert.deepEqual(always("Dampfhammer"), [0, 1]);
  assert.deepEqual(always("Hochofen"), [0]);
  assert.deepEqual(always("Tempel"), [], "the temple's bowls only while the altar is up");
});

test("sources: a state sets a slot up again (the forge's burst, a smelter's fire by its stems, the steam engine at work)", () => {
  const forge = SOURCES.Schmiede![0];
  assert.deepEqual([sourceNow(forge, 0, idle).so.type, sourceNow(forge, 0, idle).so.rate], [0, 4]);
  assert.deepEqual([sourceNow(forge, 0, { ...idle, state: "burst" }).so.type, sourceNow(forge, 0, { ...idle, state: "burst" }).so.rate], [3, 8]);
  assert.deepEqual([1, 2, 3].map((n) => sourceNow(SOURCES.Schmelze![1], 1, { ...idle, state: String(n) }).so.rate), [8, 12, 16]);
  const engine = SOURCES.Dampfmaschine!;
  const work = { ...idle, state: "steam" };
  assert.deepEqual(sourceNow(engine[0], 0, work).so.link, [388.5, -1.25, 183.25], "its fire moves to link 15");
  assert.equal(sourceNow(engine[1], 1, work).so.radius, undefined, "its chimney's smoke has no radius at work");
  assert.deepEqual([2, 3, 4, 5].map((k) => [sourceNow(engine[k], k, idle).on, sourceNow(engine[k], k, work).on]), [[false, true], [false, true], [false, true], [false, true]]);
  assert.ok(sourceNow(SOURCES.Mittelalterbad![2], 2, { ...idle, guest: true }).on && !sourceNow(SOURCES.Mittelalterbad![2], 2, idle).on, "the bath's fires while anybody bathes");
});

test("sources: every slot a plan switches, fires or sets up another way is one its workshop's script sets up", () => {
  const stuff = ["Pilzstamm", "Stein", "Eisen", "Kohle", "Pilzhut", "Eisenerz", "Kristallerz", "Hamster"];
  const kinds = new Set<BuildingKind>([...(Object.keys(PLANS) as BuildingKind[]), "Mittelalterkueche", "Industriekueche", "Luxuskueche", "Hochofen", "Waffenfabrik", "Tempel"]);
  let seen = 0;
  for (const kind of kinds)
    for (const e of [0, 0.3, 0.9])
      for (let seed = 1; seed < 12; seed++)
        for (const m of stuff) {
          for (const mv of workPlan(kind, m, [m, m], e, seed).moves) {
            const slots = [...(mv.spray ?? []), ...(mv.burst ?? [])];
            if (!slots.length && !mv.alt) continue;
            const table = SOURCES[kind];
            assert.ok(table, `${kind}: its plan switches sources it has none of`);
            for (const k of slots) assert.ok(table[k], `${kind} slot ${k}`);
            if (mv.alt) assert.ok(Object.values(table).some((s) => s.alt?.[mv.alt!]), `${kind} state ${mv.alt}`);
            seen++;
          }
        }
  assert.ok(seen > 100);
  for (const [kind, acts] of Object.entries({ Mittelalterbad: BATH.acts, ...BATH.actsOf }))
    for (const k of acts!.flat().map((c) => c[3]).filter((x) => x !== undefined)) assert.ok(SOURCES[kind as BuildingKind]![k!], `${kind} bath slot ${k}`);
  for (const [kind, b] of Object.entries(BEATS)) for (const k of b!.slots) assert.ok(SOURCES[kind as BuildingKind]![k], `${kind} beat slot ${k}`);
});

test("sources: the plans switch them where the scripts do", () => {
  const moves = (kind: BuildingKind, m: string, e = 0.2, seed = 3) => workPlan(kind, m, [m], e, seed).moves;
  // schmiede.tcl prod_actions_Eisen: sparks while it hammers (set_sparks), the water bath smoking (set_smoke).
  const iron = moves("Schmiede", "Eisen");
  assert.ok(iron.filter((x) => x.spray?.includes(3)).every((x) => /haemmern_loop_metall|haemmern_unfall/.test(x.clip)));
  assert.ok(iron.some((x) => x.spray?.includes(2) && x.clip === "werkeln"));
  // A stem in its fire: the burst (set_fireburst 1).
  assert.ok(moves("Schmiede", "Pilzstamm").some((x) => x.alt === "burst" && x.clip === "schreck"));
  // A stone gives its dust alone, wood chips and dust (set_dust; set_chips and set_dust).
  assert.ok(moves("Hauklotz", "Stein", 0.2, 5).some((x) => x.dust && !x.chips));
  assert.ok(moves("Hauklotz", "Pilzstamm").some((x) => x.dust && x.chips));
  // The laboratory's tube flashes once a piece (`set_particlesource this N 5`), not for a second.
  const lab = moves("Labor", "Pilzhut");
  assert.equal(lab.filter((x) => x.burst?.includes(3)).length, 1);
  assert.ok(!lab.some((x) => x.spray?.length));
  // The furniture workshop's machine runs with the wood's chips from the kick to the kick (moebeltischlerei.tcl).
  const joinery = moves("Tischlerei", "Pilzstamm");
  assert.ok(joinery.filter((x) => x.machine === "anim").every((x) => x.chips));
  assert.ok(joinery.some((x) => x.machine === "anim"));
  for (const k of ["Tischlerei", "Waffenschmiede", "Dampfhammer", "Saegewerk"] as BuildingKind[]) assert.ok(MACHINE_PLANS.has(k), k);
  assert.ok(!MACHINE_PLANS.has("Hauklotz"));
});

test("sources: an unsure stoker sometimes catches fire, beats the flames out at the workshop's dummy and smokes (z_work_prod.tcl prod_fireaccident)", () => {
  // (Seeds spread as the rules' are, random: neighbouring ones would sample the roll's lattice.)
  const plans = (kind: BuildingKind, m: string, e: number) => Array.from({ length: 400 }, (_, k) => workPlan(kind, m, [m], e, Math.imul(k + 1, 2654435761) >>> 0 || 1).moves);
  const burnt = (moves: ReturnType<typeof plans>[number]) => moves.some((x) => x.burn);
  for (const [kind, m, dummy] of [["Waffenschmiede", "Kohle", 1], ["Dampfhammer", "Kohle", 6], ["Hochofen", "Kohle", 1], ["Schmelze", "Pilzstamm", 3], ["Dampfmaschine", "Kohle", 10]] as [BuildingKind, string, number][]) {
    const green = plans(kind, m, 0).filter(burnt);
    // One time in ten (`[random 0.5] > $exp_infl`, then `[random 1.0] > 0.9`); the steam engine's one in five.
    const share = green.length / 400;
    assert.ok(kind === "Dampfmaschine" ? share > 0.15 && share < 0.25 : share > 0.06 && share < 0.14, `${kind} ${share}`);
    const one = green[0];
    // Afire from the breath it waits to the fourth loop, wherever it stood (a walk to the dummy only if it was elsewhere).
    assert.deepEqual(one.filter((x) => x.burn === "fire").map((x) => x.clip).filter((c) => c !== "gehen_loop"), ["warten", "schreck", "flammen_loeschen_start", "flammen_loeschen_loop"], kind);
    assert.deepEqual(one.filter((x) => x.burn === "smoke").map((x) => x.clip), ["flammen_loeschen_loop", "flammen_loeschen_end"], kind);
    assert.equal(one.find((x) => x.clip === "flammen_loeschen_start")!.at, dummy, `${kind} runs to its dummy ${dummy}`);
    // One who knows the work never does.
    assert.ok(!plans(kind, m, 0.6).some(burnt), kind);
  }
});

test("sources: a type with the engine's own law gives its script's rate (its pool holds the rest back), the others no more than their cap lets live", () => {
  const p = new Particles({} as never, async () => null);
  assert.equal(p.rate(6, 16, 255), 16);
  assert.equal(p.rate(0, 1, 32), 1);
  assert.equal(p.rate(26, 1, 64), 1);
  assert.equal(p.rate(7, 4, 64), 2);
  assert.equal(p.rate(999, 1, 64), 0);
});

test("sources: every bench source hangs on a link point of its model, and what falls is of the ground family", () => {
  for (const [kind, list] of Object.entries(SOURCES)) for (const s of Object.values(list!)) if (s.on === "chips" || s.on === "dust") assert.ok(s.link, kind);
  for (const t of [17, 18, 26, 8]) assert.ok(GROUND_TYPES.has(t), String(t));
  for (const t of [0, 6, 11, 19]) assert.ok(!GROUND_TYPES.has(t), String(t));
});

// The page's canvas, enough for the particles' soft dot (the tests have no browser).
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {}, fillStyle: "" }) }),
};
const made = () => new Particles({ add() {} } as never, async () => null);
const alive = (p: Particles) => [...(p as unknown as { layers: Map<string, { list: { pos: THREE.Vector3 }[] }> }).layers.values()].flatMap((l) => l.list);

test("scene sources: the scenes' own kinds are there, each with the engine's law (rocks 22, the wisp 28, the fire ball 34, the big smoke 35)", () => {
  const p = made();
  for (const t of [22, 28, 34, 35]) assert.equal(p.rate(t, 4, 106), 4, String(t));
  // (The types whose particles may be born all over a body, the engine's callers.)
  assert.deepEqual([...BODY_TYPES].sort((a, b) => a - b), [0, 6, 27, 34, 35]);
});

test("scene sources: a source by its name keeps its pool, kills what flies past its radius, is born at its body's points", () => {
  const at = new THREE.Vector3(5, -5, 7);
  // Its pool: never more alive than its most, however often it is fed.
  const p = made();
  for (let k = 0; k < 10; k++) p.burst(7, at, [0, 0, 0], 4, undefined, 1, 6, { id: "scene:a:1" });
  assert.equal(alive(p).length, 6);
  // Its radius (fenris_300a's `... 0 2 5 1 0`): a fire ball blown sideways dies past it (the engine's distance, the depth
  // drawn at half).
  const q = made();
  for (let k = 0; k < 6; k++) q.burst(34, at, [0.3, 0, 0], 4, undefined, 1, 500, { id: "scene:b:1", kill: 0.25 }), q.frame(1 / 12);
  for (let k = 0; k < 6; k++) q.frame(1 / 12);
  const d2 = (v: THREE.Vector3) => (v.x - at.x) ** 2 + (v.y - at.y) ** 2 + ((v.z - at.z) * 2) ** 2;
  assert.ok(alive(q).every((x) => d2(x.pos) <= 0.25 + 1e-9), alive(q).map((x) => d2(x.pos).toFixed(2)).join());
  // Its body's points: each particle born at one of them (and the type's own scatter round it).
  const r = made();
  const from = [new THREE.Vector3(1, -1, 7), new THREE.Vector3(9, -9, 7)];
  r.burst(7, at, [0, 0, 0], 8, undefined, 1, 20, { id: "scene:c:1", from });
  assert.equal(alive(r).length, 8);
  assert.ok(alive(r).every((x) => from.some((f) => x.pos.distanceTo(f) < 0.2)));
});
