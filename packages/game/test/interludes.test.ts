// Fenris's interludes (interludes.ts; Trigger_Urwald.tcl Trigger_Fenris_43a, Trigger_Schwefel.tcl _131a,
// Trigger_Crystal.tcl _135a, _144a): asleep until the story wakes them, then their figure within 10, their fog lifted for
// good and their scene; and an older game's catalog given the three halls (prepare.ts refresh, v 6). The four wakers
// themselves are the Matrix's scenes story:fenris_43a, 131a, 135a, 144a.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { TICKS_PER_S } from "../src/jungle/data.ts";
import { INTERLUDES, wakeInterlude } from "../src/jungle/interludes.ts";
import { rules } from "../src/jungle/rules.ts";
import { type State, at, placeObjects } from "../src/jungle/state.ts";

const FLOOR = 10;
const scene = () => rules.create(rules.scenes!.find((x) => x.id === "item:Stein")!.setup as never) as State;
const played = (s: State, n: number) => {
  const seqs: string[] = [];
  for (let k = 0; k < n; k++) for (const e of (rules.tick!(s) as { e: string; seq?: string }[]) ?? []) if (e.e === "story" && e.seq) seqs.push(e.seq);
  return seqs;
};
const hall = (s: State, x: number, figure: boolean, kind: keyof typeof INTERLUDES = "Trigger_Fenris_43a") =>
  placeObjects(s, [...(figure ? [{ cls: INTERLUDES[kind].figure, x, y: FLOOR + 0.5, z: 8.9, rot: 0 }] : []), { cls: kind, x, y: FLOOR + 0.5, z: 8.9, rot: 0 }] as never);

test("an interlude sleeps until the story wakes it, then plays at once with its figure there, its fog lifted for good", () => {
  const s = scene();
  hall(s, 30.5, true);
  assert.deepEqual(played(s, 5 * TICKS_PER_S), [], "it played asleep");
  wakeInterlude(s, "Trigger_Fenris_43a", 24, FLOOR);
  assert.deepEqual(played(s, 2 * TICKS_PER_S), ["fenris_43a"]);
  assert.equal(s.story.triggers.some((t) => t.kind === "Trigger_Fenris_43a"), false, "its trigger stays");
  const fog = s.story.fog!.find((f) => f.sx === 30)!;
  assert.ok(fog && fog.until > s.tick + 1e9 && Math.abs(fog.x - 30.5) < 1 && Math.abs(fog.y - (FLOOR + 0.5 - 3)) < 1, `its fog: ${JSON.stringify(fog)}`);
  // (Its figure is the story's, drawn from the state and never the template's scenery.)
  assert.ok(s.story.actors?.some((a) => a.kind === "Fenris_001"), "the figure");
});

test("without its figure within 10 a woken interlude waits; the trigger woken is the one nearest to where it happened", () => {
  const s = scene();
  hall(s, 12.5, false);
  hall(s, 36.5, true);
  wakeInterlude(s, "Trigger_Fenris_43a", 14, FLOOR);
  assert.deepEqual(played(s, 3 * TICKS_PER_S), [], "played without its figure");
  const [near, far] = [12, 36].map((x) => s.story.triggers.find((t) => t.at === at(s, x, FLOOR))!);
  assert.ok(near.awake && !far.awake, "not the nearer one woken");
  // Its figure brought near (a hall's own sits on it): it plays.
  placeObjects(s, [{ cls: "Fenris_001", x: 15.5, y: FLOOR + 0.5, z: 8.9, rot: 0 }] as never);
  assert.deepEqual(played(s, 2 * TICKS_PER_S), ["fenris_43a"]);
  assert.ok(s.story.triggers.includes(far) && !far.awake, "the far one sleeps on");
  // No interlude of a kind in the world: nothing (Kein Fenristrigger ... weit und breit).
  wakeInterlude(s, "Trigger_Fenris_131a", 14, FLOOR);
  assert.deepEqual(played(s, 2 * TICKS_PER_S), []);
});

test("an interlude woken by a scene waits for that scene to end (kri_135, then fenris_135a)", () => {
  const s = scene();
  hall(s, 30.5, true, "Trigger_Fenris_135a");
  s.scenes = { n: 1, on: [{ n: 1, seq: "kri_135", seat: 0, at: s.tick }] };
  wakeInterlude(s, "Trigger_Fenris_135a", 20, FLOOR, "kri_135");
  assert.deepEqual(played(s, 3 * TICKS_PER_S), [], "played over the castle's scene");
  rules.validate(s, 0, { c: "sceneEnd", n: 1 } as never);
  rules.apply(s, 0, { c: "sceneEnd", n: 1 } as never);
  assert.deepEqual(played(s, 2 * TICKS_PER_S), ["fenris_135a"]);
  assert.ok(s.story.fog?.some((f) => f.sx === 50), "its fog: 50 by 50");
});

// An older game's catalog (v 5, before the halls): the owner's catalog files give it the three halls, by name.
const W = new URL("../../../game-assets/world/", import.meta.url).pathname;
test("an older game's catalog is given Fenris's three halls (prepare.ts refresh, v 6)", { skip: !existsSync(W + "lava.json") && "no game-assets" }, async () => {
  const { renew } = await import("../src/prepare.ts");
  const file = async (n: string) => (existsSync(W + n.replace(/^world\//, "")) ? new Uint8Array(readFileSync(W + n.replace(/^world\//, ""))) : null);
  const lava = JSON.parse(readFileSync(W + "lava.json", "utf8")) as { v: number; pieces: { n: string }[] };
  const halls = ["lava_unq_fenris_001", "lava_unq_fenris_002", "lava_unq_fenris_003"];
  assert.deepEqual(halls.filter((n) => !lava.pieces.some((p) => p.n === n)), [], "the lava catalog has them");
  const old = { catalog: { ...lava, v: 5, zones: [{ name: "Metall" }, { name: "Kristall" }, { name: "Lava" }], end: [], pieces: lava.pieces.filter((p) => !halls.includes(p.n)) } };
  const up = (await renew(old, file)) as typeof old;
  assert.equal(up.catalog.v, lava.v);
  assert.deepEqual(halls.filter((n) => !up.catalog.pieces.some((p) => p.n === n)), []);
  // (Once: a second renew adds none again.)
  const again = (await renew(up, file)) as typeof old;
  assert.equal(again.catalog.pieces.length, up.catalog.pieces.length);
});
