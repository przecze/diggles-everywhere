// The lava world's story (lavastory.ts, fenris.ts; Trigger_Lava.tcl, Lavawelt.tcl, fenris.tcl, drache.tcl): the dragon
// mother's cave and the hammer in its stone, the anvil and Gleipnir, the door to Fenris's hall, the Ring of Fire, the
// Vampires; and Fenris himself in the original's hall (lava_unq_fenris stamped into a level), beaten both ways: his feet,
// his knees and the six grips (fenris_400a), or three poisoned drinks while he fills his bath (fenris_400b); then the
// party, the dimension gate and the whole colony through it.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { TICKS_PER_S } from "../src/jungle/data.ts";
import { FENRIS } from "../src/jungle/fenris.ts";
import { stampPiece } from "../src/jungle/grow.ts";
import { LAVA_STORY, anvilUse, lavaBars } from "../src/jungle/lavastory.ts";
import { rules } from "../src/jungle/rules.ts";
import { atWar } from "../src/jungle/clan.ts";
import { type Gnome, type State, CLAN0, addGnome, at, clanOf, placeObjects } from "../src/jungle/state.ts";
import { loadLevel } from "../src/world/level.ts";

/** The camp's floor row (the scene's open box is x 8..39, rows 0..10). */
const FLOOR = 10;
const scene = () => rules.create(rules.scenes!.find((x) => x.id === "item:Stein")!.setup as never) as State;
type Ev = { e: string; seq?: string; n?: number };
const give = (s: State, c: unknown) => (rules.validate(s, 0, c as never), rules.apply(s, 0, c as never));
/** n ticks; the story's sequences played (each scene ended at once, as a player clicks it away). */
const tick = (s: State, n: number, seqs: string[] = []) => {
  const all: Ev[] = [];
  for (let k = 0; k < n; k++) {
    const ev = ((rules.tick!(s) as Ev[]) ?? []);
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
/** Our gnomes standing at xs on the camp's floor, told nothing; the rest gone. */
function ours(s: State, ...xs: number[]): Gnome[] {
  s.gnomes = s.gnomes.filter((g) => g.owner === 0).slice(0, xs.length);
  s.gnomes.forEach((g, k) => Object.assign(g, { auto: false, at: at(s, xs[k], FLOOR), dx: 0.5, path: [], job: null, hp: 1, nutrition: 1, alertness: 1 }));
  return s.gnomes;
}
const place = (s: State, ...os: Record<string, unknown>[]) => placeObjects(s, os as never);
const has = (s: State, kind: string) => s.items.some((i) => i.kind === kind) || s.gnomes.some((g) => g.inv.some((h) => h.kind === kind));

test("the dragon mother's cave: met, her baby given back befriends her, and her fire frees the hammer from its stone", () => {
  const s = scene();
  const [g] = ours(s, 12);
  place(
    s,
    { cls: "Drache", x: 32.5, y: FLOOR + 0.95, z: 2, mama: true },
    { cls: "Drachenbaby", x: 9.5, y: FLOOR + 0.95, z: 2 },
    { cls: "Info_Pos_ZwergTmp", x: 37.5, y: FLOOR + 0.5, z: 1 },
    { cls: "Trigger_Lava_170", x: 14.5, y: FLOOR + 0.5 },
    { cls: "Trigger_Lava_175_220_Drachenbaby", x: 24.5, y: FLOOR + 0.5 },
  );
  const L = s.story.lava!;
  const mother = s.creatures.find((c) => c.kind === "Drache")!;
  // She bars her column (her collision boxes) while no friend.
  assert.ok(lavaBars(s, mother.at) && lavaBars(s, mother.at - 2 * s.w) && !lavaBars(s, mother.at + 1));
  const seqs: string[] = [];
  tick(s, TICKS_PER_S + 1, seqs);
  assert.deepEqual(seqs, ["lav_170"], "met, with her baby alive: her own telling");
  // The hammer's stone at the cave's gnome place + {-18.17 0 6.05}.
  assert.deepEqual(L.stone, { x: 37.5 + LAVA_STORY.cave.stone.dx, y: FLOOR + 0.5, z: 1 + LAVA_STORY.cave.stone.dz });
  assert.equal(has(s, "GleipnirHammer"), false);
  // The gnome comes to her trigger (within 5): the baby is given, by her side, and she is the colony's friend.
  g.at = at(s, 22, FLOOR);
  tick(s, LAVA_STORY.baby.every * TICKS_PER_S, seqs);
  assert.deepEqual(seqs, ["lav_170", "lav_175"]);
  const baby = s.creatures.find((c) => c.kind === "Drachenbaby")!;
  assert.equal(baby.given, true);
  assert.equal(baby.at, at(s, Math.floor((mother.at % s.w) + mother.dx + LAVA_STORY.baby.beside), FLOOR), "7 to her right");
  assert.equal(L.mother, "ally");
  assert.ok(!lavaBars(s, mother.at), "her boxes gone");
  assert.equal(L.stone, undefined, "the stone melted");
  assert.ok(s.items.some((i) => i.kind === "GleipnirHammer" && i.at % s.w === Math.floor(37.5 + LAVA_STORY.cave.stone.dx)), "the hammer where the stone was");
  // A friend: neither a gnome told to attack her nor her baby, nor the clan's attack, may strike them.
  assert.throws(() => rules.validate(s, 0, { c: "tell", gnomes: [g.id], act: "attack", x: 0, y: 0, target: mother.id } as never), /friend/);
  assert.throws(() => rules.validate(s, 0, { c: "tell", gnomes: [g.id], act: "attack", x: 0, y: 0, target: baby.id } as never), /friend/);
});

test("an angry dragon breathes fire at a foe farther than 7.6 on the side she looks, and it is alight where it stood", () => {
  const s = scene();
  const [g] = ours(s, 20);
  // Looking left (roty 1.57), struck: the gnome 10 to her left is her foe.
  place(s, { cls: "Drache", x: 30.5, y: FLOOR + 0.95, z: 7, rot: 1.57, mama: true });
  const c = s.creatures.find((x) => x.kind === "Drache")!;
  (s.story.events ??= []).push("Drachenmama_angegriffen");
  const clips: string[] = [];
  for (let k = 0; k < 120 && g.burning === undefined; k++) {
    tick(s, 1);
    if (c.act && clips[clips.length - 1] !== c.act.seq[0][0]) clips.push(c.act.seq[0][0]);
  }
  assert.deepEqual(clips.slice(0, 2), ["sitzen_zu_speien_b", "speien_b_loop"], "into a breath at her own depth, then its loop");
  assert.ok(g.burning !== undefined, "alight");
  // Looking right instead, she breathes at nobody on her left: she sits.
  const t = scene();
  ours(t, 20);
  place(t, { cls: "Drache", x: 30.5, y: FLOOR + 0.95, z: 7, rot: 4.71, mama: true });
  const d = t.creatures.find((x) => x.kind === "Drache")!;
  (t.story.events ??= []).push("Drachenmama_angegriffen");
  tick(t, 60);
  assert.equal(d.breath, undefined);
});

test("her egg brought instead of her baby (lav_175b), or her dead and the stone knocked open (lav_175c), frees the hammer too", () => {
  {
    const s = scene();
    const [g] = ours(s, 23);
    place(s, { cls: "Drache", x: 32.5, y: FLOOR + 0.95, z: 2, mama: true }, { cls: "Trigger_Lava_175_220_Drachenbaby", x: 24.5, y: FLOOR + 0.5 });
    s.story.lava!.stone = { x: 18.5, y: FLOOR + 0.5, z: 5 };
    g.inv.push({ id: s.nextId++, kind: "Drachen_Ei" });
    const seqs: string[] = [];
    tick(s, TICKS_PER_S + 1, seqs);
    assert.deepEqual(seqs, ["lav_175b"]);
    assert.equal(has(s, "Drachen_Ei"), false, "the egg given");
    assert.equal(s.story.lava!.mother, "ally");
    assert.ok(has(s, "GleipnirHammer"));
  }
  {
    // No baby, no egg: no telling, she is a foe; once she is dead (no dragon within 100) a gnome at the stone knocks the
    // hammer out (from 20 s on).
    const s = scene();
    const [g] = ours(s, 23);
    place(s, { cls: "Drache", x: 32.5, y: FLOOR + 0.95, z: 2, mama: true }, { cls: "Trigger_Lava_175_220_Drachenbaby", x: 24.5, y: FLOOR + 0.5 }, { cls: "Trigger_Lava_175c", x: 18.5, y: FLOOR + 0.5 });
    s.story.lava!.stone = { x: 18.5, y: FLOOR + 0.5, z: 5 };
    const seqs: string[] = [];
    tick(s, TICKS_PER_S + 1, seqs);
    assert.deepEqual(seqs, []);
    assert.equal(s.story.lava!.mother, "foe");
    g.at = at(s, 18, FLOOR);
    s.tick = 20 * TICKS_PER_S;
    tick(s, LAVA_STORY.freed.every * TICKS_PER_S + 1, seqs);
    assert.deepEqual(seqs, [], "she lives: the stone holds");
    s.creatures = s.creatures.filter((c) => c.kind !== "Drache");
    tick(s, LAVA_STORY.freed.every * TICKS_PER_S + 1, seqs);
    assert.deepEqual(seqs, ["lav_175c"]);
    assert.ok(has(s, "GleipnirHammer") && !s.story.lava!.stone);
  }
});

test("the anvil: without the seven lav_190, without its lava lav_195, else Gleipnir forged for the nearest gnome, the trolls' door open, Fenris told", () => {
  const s = scene();
  const [g, h] = ours(s, 18, 30);
  place(s, { cls: "Amboss", x: 20.5, y: FLOOR + 0.5, z: 4 }, { cls: "Trigger_Fenris_200a", x: 36.5, y: FLOOR + 0.5 }, { cls: "Fenris", x: 38.5, y: FLOOR + 0.5, z: 10 });
  (s.doors ??= []).push({ id: s.nextId++, cls: "Tuer_kaserne", at: at(s, 26, FLOOR), dx: 0.5, open: false } as never);
  const L = s.story.lava!;
  const ev: Ev[] = [];
  anvilUse(s, g, ev as never);
  assert.deepEqual(ev.map((e) => e.seq), ["lav_190"]);
  // Six rings and the hammer: four lying by it, three in the gnome's pockets (within 8 either way).
  for (const kind of ["Ring_Des_Lebens", "Ring_Der_Magie", "Ring_Des_Wassers", "Ring_Des_Feuers"] as const) s.items.push({ id: s.nextId++, kind, at: at(s, 21, FLOOR), dx: 0.5 } as never);
  for (const kind of ["Ring_Der_Erde", "Ring_Der_Luft", "GleipnirHammer"] as const) g.inv.push({ id: s.nextId++, kind });
  anvilUse(s, g, ev as never);
  assert.deepEqual(ev.map((e) => e.seq), ["lav_190", "lav_195"], "the seven there, no lava yet");
  L.anvil!.ready = true;
  anvilUse(s, g, ev as never);
  assert.deepEqual(ev.map((e) => e.seq), ["lav_190", "lav_195", "lav_200", "fenris_200a"]);
  assert.ok(!s.items.some((i) => i.kind.startsWith("Ring_") || i.kind === "GleipnirHammer") && !g.inv.some((i) => i.kind.startsWith("Ring_")), "the seven gone");
  assert.ok(g.inv.some((i) => i.kind === "Gleipnir") && !h.inv.some((i) => i.kind === "Gleipnir"), "Gleipnir the nearest's");
  assert.equal(s.doors![0].open, true, "the trolls' door open for good");
  assert.ok(s.story.fog?.some((f) => f.until >= 1e12), "his place seen for good");
  // Worked once only.
  anvilUse(s, g, ev as never);
  assert.equal(ev.length, 4);
});

test("a gnome sent to the anvil works it: walked to 2 left of it, its work, then the anvil's answer", () => {
  const s = scene();
  const [g] = ours(s, 12);
  place(s, { cls: "Amboss", x: 24.5, y: FLOOR + 0.5, z: 4 });
  const sw = s.story.lava!.anvil!.sw;
  assert.equal(s.switches!.find((w) => w.id === sw)!.at, at(s, 24 + LAVA_STORY.anvil.from, FLOOR));
  give(s, { c: "tell", gnomes: [g.id], act: "switch", x: 0, y: 0, target: sw });
  const seqs: string[] = [];
  tick(s, 20 * TICKS_PER_S, seqs);
  assert.deepEqual(seqs, ["lav_190"]);
  assert.equal(g.at, at(s, 22, FLOOR));
});

test("the door to Fenris's hall puts back whoever comes without Gleipnir (lav_250, 251, 252) and lets them pass with it (lav_253)", () => {
  const s = scene();
  const [g, h] = ours(s, 30, 31);
  place(s, { cls: "Trigger_Lava_250", x: 33.5, y: FLOOR + 0.5 });
  const seqs: string[] = [];
  tick(s, TICKS_PER_S + 1, seqs);
  assert.deepEqual(seqs, ["lav_250"]);
  // Put back: the nearest 10 to its left, the next 11 to its left and a tile aside.
  assert.equal(h.at % s.w, 33 + LAVA_STORY.door.first);
  assert.ok([21, 23].includes(g.at % s.w), `${g.at % s.w}`);
  // Back again 3 s on: warned again, then a third time.
  for (const want of ["lav_251", "lav_252"]) {
    g.at = at(s, 31, FLOOR);
    tick(s, LAVA_STORY.door.again * TICKS_PER_S + 1, seqs);
    assert.equal(seqs[seqs.length - 1], want);
  }
  // With Gleipnir (the other one carries it within 12): through, the door says no more.
  h.inv.push({ id: s.nextId++, kind: "Gleipnir" });
  h.at = at(s, 24, FLOOR);
  g.at = at(s, 31, FLOOR);
  tick(s, LAVA_STORY.door.again * TICKS_PER_S + 1, seqs);
  assert.equal(seqs[seqs.length - 1], "lav_253");
  assert.equal(g.at, at(s, 31, FLOOR), "not put back");
  assert.ok(!s.story.triggers.some((t) => t.kind === "Trigger_Lava_250"));
});

test("the Ring of Fire taken from its cave (moved 5 from where it lay): lav_300, and Fenris is told (fenris_300a)", () => {
  const s = scene();
  const [g] = ours(s, 18);
  place(s, { cls: "Trigger_Lava_300_Feuerring", x: 20.5, y: FLOOR + 0.5 }, { cls: "Trigger_Fenris_300a", x: 36.5, y: FLOOR + 0.5 }, { cls: "Fenris", x: 38.5, y: FLOOR + 0.5, z: 10 });
  const ring = { id: s.nextId++, kind: "Ring_Des_Feuers", at: at(s, 20, FLOOR), dx: 0.5 };
  s.items.push(ring as never);
  const seqs: string[] = [];
  tick(s, TICKS_PER_S + 1, seqs);
  assert.equal(s.story.triggers.find((t) => t.kind === "Trigger_Lava_300_Feuerring")?.item, ring.id, "its ring: the one within 10 at its start");
  // Picked up and carried 4 away: nothing yet; 6 away: taken.
  s.items = s.items.filter((i) => i !== (ring as never));
  g.inv.push({ id: ring.id, kind: "Ring_Des_Feuers" });
  g.at = at(s, 24, FLOOR);
  tick(s, LAVA_STORY.ring.every * TICKS_PER_S + 1, seqs);
  assert.deepEqual(seqs, []);
  g.at = at(s, 27, FLOOR);
  tick(s, LAVA_STORY.ring.every * TICKS_PER_S + 1, seqs);
  assert.deepEqual(seqs, ["lav_300", "fenris_300a"]);
});

test("the Vampires met (lav_177): their stand-ins become their gnomes, their clan plays and is at war with the colony", () => {
  const s = scene();
  ours(s, 12);
  const seat = clanOf(s, 4);
  (s.story.waiting ??= []).push({ owner: seat, at: at(s, 30, FLOOR), dx: 0.5, female: false }, { owner: seat, at: at(s, 32, FLOOR), dx: 0.5, female: true });
  place(s, { cls: "Trigger_lav_177", x: 14.5, y: FLOOR + 0.5 });
  const seqs: string[] = [];
  tick(s, TICKS_PER_S + 1, seqs);
  assert.deepEqual(seqs, ["lav_177"]);
  assert.equal(s.gnomes.filter((x) => x.owner === seat).length, 2, "out of their stand-ins");
  assert.ok(!s.story.waiting.some((w) => w.owner === seat));
  assert.equal(s.clans[seat - CLAN0].active, true, "their clan plays");
  assert.ok(atWar(s, seat, 0));
  assert.ok(s.story.music?.some((m) => m.theme === "mauls"), "their music");
});

// ---- Fenris in the original's hall ---------------------------------------------------------------------------------

const D = new URL("../../../game-assets/data/", import.meta.url).pathname;
const W = new URL("../../../game-assets/world/lava.json", import.meta.url).pathname;
const real = existsSync(D + "BlockDB1.BDB") && existsSync(W);
const index = new Map<string, string>();
const files = async (name: string) => {
  if (!index.size) for (const f of readdirSync(D, { recursive: true }) as string[]) index.set("data/" + f.toLowerCase(), D + f);
  return index.has(name.toLowerCase()) ? new Uint8Array(readFileSync(index.get(name.toLowerCase())!)) : null;
};

/** The start's level with Fenris's hall stamped under it (its floor row 26 down the piece), his look settled. */
async function hall(trolls = true) {
  const level = await loadLevel(files, 1);
  const s = rules.create({ seed: 1, players: [{ name: "a", controller: "human" }], options: { level } } as never) as State;
  const cat = JSON.parse(readFileSync(W, "utf8")) as { pieces: { n: string }[] };
  const X = s.level!.x0 + 100;
  const Y = s.level!.y0 + s.h + 4;
  stampPiece(s, cat.pieces.find((p) => p.n === "lava_unq_fenris") as never, X, Y);
  const row = Y - s.level!.y0 + 26;
  s.players[0].fog?.fill(255);
  // (The hall's trolls stand by its door, x 120 to 139: left out where the gnomes wait there.)
  if (!trolls) s.creatures = s.creatures.filter((c) => c.kind !== "Troll");
  const mine = s.gnomes.filter((g) => g.owner === 0 && !g.baby);
  const put = (g: Gnome, x: number) => Object.assign(g, { at: at(s, Math.floor(x), row), dx: x - Math.floor(x), path: [], job: null, auto: false, hp: 1, nutrition: 1, alertness: 1 });
  const seqs: string[] = [];
  const until = (ok: () => boolean, max: number) => {
    for (let k = 0; k < max; k++) {
      if (ok()) return k;
      tick(s, 1, seqs);
    }
    return -1;
  };
  assert.ok(until(() => !!s.story.lava?.hall?.sitting && !s.story.lava.hall.acts.some((a) => a.k !== "wait"), 400) >= 0, "on his throne");
  return { s, L: s.story.lava!, h: s.story.lava!.hall!, row, mine, put, seqs, until };
}

test("Fenris beaten in his hall: his feet struck to his knees, six gnomes hold his six grips (fenris_400a), the party, through the gate", { skip: !real && "no game-assets" }, async () => {
  const { s, L, h, mine, put, seqs, until } = await hall();
  const F = s.creatures.find((c) => c.kind === "Fenris")!;
  const five = mine.slice(0, 5);
  five.forEach((g, k) => put(g, 159.5 + k));
  // Seen in his box he gets up to fight; on his throne there is nothing of him to strike.
  assert.throws(() => rules.validate(s, 0, { c: "tell", gnomes: [five[0].id], act: "attack", x: 0, y: 0, target: F.id } as never), /throne/);
  assert.ok(until(() => h.mode === "fight", 800) >= 0, "up to fight");
  // A gnome sent at him strikes at a foot; the feet are all of him there is to strike.
  give(s, { c: "tell", gnomes: five.map((g) => g.id), act: "attack", x: 0, y: 0, target: F.id });
  assert.ok(five.every((g) => g.job?.j === "fight" && h.feet.includes((g.job as { creature: number }).creature)));
  assert.ok(until(() => h.mode === "knee", 4000) >= 0, "on his knees");
  assert.ok(h.feet.every((id) => !s.creatures.some((c) => c.id === id && c.hp > 0)), "both feet beaten");
  // On his knees: six sent at him climb on, one a grip (a sixth added: the start has five).
  const sixth = addGnome(s, 0, at(s, 157, 0), 0.5);
  put(sixth, 157.5);
  for (const g of five) g.hp = 1;
  const six = [...five, sixth];
  give(s, { c: "tell", gnomes: six.map((g) => g.id), act: "attack", x: 0, y: 0, target: F.id });
  assert.ok(six.every((g) => g.job?.j === "grip"));
  // (Held by all six he is beaten and lets them go at once: the last grip and his end may come in one tick.)
  let most = 0;
  const holding = () => six.filter((g) => g.onFenris !== undefined).length;
  assert.ok(until(() => ((most = Math.max(most, holding())), !!h.end), 1500) >= 0, "held");
  assert.ok(most >= 5, `${most} held on`);
  assert.equal(h.end, "fenris_400a");
  assert.equal(holding(), 0, "let go");
  // The scene ended: he is gone with his trolls, the six put down to his right; a second on the party and the gate.
  until(() => !!L.gate, (FENRIS.party + 2) * TICKS_PER_S);
  assert.ok(seqs.includes("fenris_400a") && seqs.includes("lav_450"));
  assert.ok(!s.creatures.some((c) => c.kind === "Fenris" || c.kind === "FenrisFuss" || c.kind === "Troll"), "he and his trolls gone");
  assert.ok(six.every((g) => g.onFenris === undefined && (g.at % s.w) + g.dx >= h.x + FENRIS.free.x - 0.01));
  assert.equal(s.story.primary, "fenris");
  // The whole colony told through the gate: the lava world's end.
  const all = s.gnomes.filter((g) => g.owner === 0 && !g.baby);
  all.forEach((g, k) => put(g, 160.5 + (k % 6)));
  give(s, { c: "tell", gnomes: all.map((g) => g.id), act: "switch", x: 0, y: 0, target: L.gate!.sw });
  let won = false;
  for (let k = 0; k < 1500 && !won; k++) won = tick(s, 1, seqs).some((e) => e.e === "won");
  assert.ok(won, "won");
  assert.equal(L.gate!.gone, true);
  assert.ok(!s.gnomes.some((g) => g.owner === 0), "all through, the babies with them");
});

test("Fenris poisoned: three times the plug pulled, his jug poisoned while he fills his bath (340, 350; 360 and the toy's 370), fenris_400b", { skip: !real && "no game-assets" }, async () => {
  const { s, L, h, mine, put, seqs, until } = await hall(false);
  const thing = (cls: string) => L.things!.find((t) => t.cls === cls)!;
  const [jug, plug, toy] = [thing("Fenris_Krug"), thing("Fenris_Stoepsel"), thing("Quietschewiggle")];
  const [A, B] = mine;
  // (The jug is poisoned with mushroom schnapps, a bottle a time.)
  A.inv.push(...[1, 2, 3].map(() => ({ id: s.nextId++, kind: "Pilzschnaps" as const })));
  put(A, 120.5);
  for (let round = 1; round <= 3; round++) {
    put(B, 200.5);
    give(s, { c: "tell", gnomes: [B.id], act: "switch", x: 0, y: 0, target: plug.sw });
    assert.ok(until(() => plug.out !== undefined, 400) >= 0, `round ${round}: the plug pulled`);
    put(B, 120.5);
    if (round === 3) {
      // He no longer cares (fenris_360) until the toy squeaks (fenris_370).
      assert.ok(until(() => !!toy.active, 60) >= 0, "the toy awake");
      put(B, 205.5);
      give(s, { c: "tell", gnomes: [B.id], act: "switch", x: 0, y: 0, target: toy.sw });
      assert.ok(until(() => h.seq === 4, 300) >= 0, "squeaked");
      put(B, 120.5);
    }
    assert.ok(until(() => Math.abs(h.x - jug.x) > FENRIS.jug.near + 2, 600) >= 0, `round ${round}: off to his bath`);
    put(A, 140.5);
    give(s, { c: "tell", gnomes: [A.id], act: "switch", x: 0, y: 0, target: jug.sw });
    assert.ok(until(() => !!jug.poisoned, 400) >= 0, `round ${round}: poisoned`);
    put(A, 120.5);
    const before = h.poison;
    assert.ok(until(() => h.poison > before || !!h.end, 3000) >= 0, `round ${round}: drunk`);
    assert.equal(h.poison, round);
  }
  assert.deepEqual(seqs.filter((q) => q.startsWith("fenris_")), ["fenris_340", "fenris_350", "fenris_360", "fenris_370", "fenris_400b"]);
  assert.equal(A.inv.filter((i) => i.kind === "Pilzschnaps").length, 0, "a bottle a drink");
  until(() => !!L.gate, (FENRIS.party + 2) * TICKS_PER_S);
  assert.ok(seqs.includes("lav_450") && !s.creatures.some((c) => c.kind === "Fenris"));
});
