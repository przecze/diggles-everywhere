// The Introduction's opening (prologue.ts; GameScripts/single_Starttut.tcl, startseqs.tcl, classes/story/
// Trigger_Tournament.tcl Trigger_Auftrag_Odin and Trigger_tourn_2170): Odin's two scenes on their own map, the king in
// bed and Odin among its people, each scene told once the one before is over, then the surface and the lessons with the
// clock running on. On the installer's own templates.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { TICKS_PER_S } from "../src/jungle/data.ts";
import { INTRO } from "../src/jungle/intro.ts";
import { PROLOGUE } from "../src/jungle/prologue.ts";
import { rules } from "../src/jungle/rules.ts";
import type { State } from "../src/jungle/state.ts";
import { introLevel, prologueLevel } from "../src/world/level.ts";

const D = new URL("../../../game-assets/data/", import.meta.url).pathname;
const real = existsSync(D + "BlockDB1.BDB") && existsSync(D + "Templates/hol_015.pmp") && existsSync(D + "Templates/unq_ende.pmp");
const index = new Map<string, string>();
const files = async (name: string) => {
  if (!index.size) for (const f of readdirSync(D, { recursive: true }) as string[]) index.set("data/" + f.toLowerCase(), D + f);
  return index.has(name.toLowerCase()) ? new Uint8Array(readFileSync(index.get(name.toLowerCase())!)) : null;
};

const begin = async (): Promise<State> => {
  const [level, prologue] = await Promise.all([introLevel(files), prologueLevel(files)]);
  return rules.create({ seed: 1, players: [{ name: "P", controller: "human" }], scenario: "intro", options: { level, prologue } } as never) as State;
};
/** Ticks until a story event for `seq` comes (its scene number), at most `limit` seconds. */
const until = (s: State, seq: string, limit: number): number | null => {
  for (let k = 0; k < limit * TICKS_PER_S; k++) {
    const ev = rules.tick!(s) as { e: string; seq?: string; n?: number }[];
    const e = ev.find((x) => x.e === "story" && x.seq === seq);
    if (e) return e.n ?? -1;
  }
  return null;
};
/** The screen plays a scene and the player clicks it away (`scene`, then `sceneEnd`). */
const watch = (s: State, n: number) => {
  rules.apply(s, 0, { c: "scene", n } as never);
  for (let k = 0; k < 5; k++) rules.tick!(s);
  rules.apply(s, 0, { c: "sceneEnd", n } as never);
};

test("the opening's map: the king's bedroom, Odin's hall and Fenris's cave as startseqs.tcl stamps them", { skip: !real && "no game-assets" }, async () => {
  const map = (await prologueLevel(files))!;
  assert.ok(map, "the three templates are there");
  assert.equal(map.w, 300);
  const at = (cls: string) => map.objects.find((o) => o.cls === cls);
  // unq_zwergenkoenig.tcl at 8 4: the king in bed and the trigger under him at 30.5 14.5; Odin (unq_ende_b at 16 44) at
  // 159.5 53.5; Fenris (unq_fenris_first at 32 152). Our tiles are the world + ½.
  assert.deepEqual([at("Koenig_im_Bett")?.x, at("Koenig_im_Bett")?.y], [30.5 + 8 + 0.5, 14.5 + 4 + 0.5]);
  assert.deepEqual([at("Trigger_Auftrag_Odin")?.x, at("Trigger_Auftrag_Odin")?.y], [39, 19]);
  assert.deepEqual([at("Odin")?.x, at("Odin")?.y], [159.5 + 16 + 0.5, 53.5 + 44 + 0.5]);
  assert.ok(at("Fenris_001") && at("Fenris_001")!.y > 152);
  // The hand's four places (odin_001: Getobjpos Info_Pos_Zwerg, _ZwergTmp, _Troll, _Spinne).
  for (const c of ["Info_Pos_Zwerg", "Info_Pos_ZwergTmp", "Info_Pos_Troll", "Info_Pos_Spinne"]) assert.ok(at(c), c);
});

test("a new Introduction plays odin_001 a second in, then tourn_2170, then the lessons on the surface", { skip: !real && "no game-assets" }, async () => {
  const s = await begin();
  assert.equal(s.prologue?.stage, "odin");
  assert.equal(s.level.era, PROLOGUE.era);
  assert.equal((s as { intro?: unknown }).intro, undefined);
  // The king in bed, Odin and Fenris are the story's people; nobody of the colony is there, and the game isn't lost.
  assert.deepEqual(["Koenig_im_Bett", "Odin", "Fenris_001"].map((k) => s.story.actors?.some((a) => a.kind === k)), [true, true, true]);
  assert.equal(s.gnomes.length, 0);
  const n1 = until(s, "odin_001", 3);
  assert.ok(n1 !== null, "odin_001 told");
  assert.equal(s.tick, PROLOGUE.odin * TICKS_PER_S);
  assert.equal(s.winners, null);
  // Nothing more while the bedroom's scene is on.
  for (let k = 0; k < 30 * TICKS_PER_S; k++) rules.tick!(s);
  assert.equal(s.prologue?.stage, "odin");
  watch(s, n1!);
  const n2 = until(s, "tourn_2170", 2);
  assert.ok(n2 !== null, "tourn_2170 told");
  assert.equal(s.prologue?.stage, "hall");
  // Its FogRemover's box round the hall (fog_remove 0 -70 -70 at 152 84): Odin seen.
  assert.ok(s.story.fog?.some((f) => f.rect && f.sx === 70 && Math.abs(f.x - 152.5) < 1e-9));
  const before = s.tick;
  watch(s, n2!);
  rules.tick!(s);
  // The surface: the lessons begin as a new Introduction does, the clock running on.
  assert.equal(s.prologue, undefined);
  assert.equal(s.level.era, undefined);
  assert.equal(s.w, 500);
  assert.equal(s.intro?.stage, "lessons");
  assert.ok(s.tick > before && s.intro!.t0 === s.tick, `${s.intro!.t0} ${s.tick}`);
  assert.deepEqual(s.gnomes.filter((g) => g.owner === 0).map((g) => g.name), ["Charly"]);
  assert.ok(s.story.played.includes("odin_001") && s.story.played.includes("tourn_2170"));
  // Tut_1100 at 13 s after the surface is up (single_Tutorial.tcl).
  assert.ok(until(s, "Tut_1100", INTRO.timer0 + 1) !== null);
  assert.equal(s.winners, null);
});

test("the opening's scenes go on by themselves where no screen plays them", { skip: !real && "no game-assets" }, async () => {
  const s = await begin();
  // (A scene nobody holds ends with its life: rules.ts SCENE.life.)
  const n1 = until(s, "odin_001", 3);
  assert.ok(n1 !== null);
  assert.ok(until(s, "tourn_2170", 700) !== null);
  assert.ok(until(s, "Tut_1100", 700) !== null);
  assert.equal(s.intro?.stage, "lessons");
});
