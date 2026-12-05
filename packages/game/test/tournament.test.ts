// Odin's tournament (tournament.ts; classes/story/Trigger_Tournament.tcl, GameScripts/single_Tournament.tcl): its
// places on the installer's surface map, a player who does what the elf asks from the judging to the fight on the
// tribune (the race down a lane, the fireplace's cave, the mushrooms to the brewery, the beer, the barracks door that
// opens for a moment, the golden hamster, the chase up the crystal ladder, the thief's sword), the door's moment, and
// what every side knows from the start (the brewery handed over makes its beer: tttpreinv).
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { TICKS_PER_S } from "../src/jungle/data.ts";
import { rules } from "../src/jungle/rules.ts";
import { CLAN0, type Gnome, type State, addGnome, clanOf, looksOf, preinvented } from "../src/jungle/state.ts";
import { TOURNAMENT, tourPlaces } from "../src/jungle/tournament.ts";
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
/** The tournament alone (single_Tournament.tcl's start), as the test scenario `intro:tournament` makes it, with what
 * keeps a building out as the game has it (prepare.ts). */
const begin = async (): Promise<Any> => {
  const level = await introLevel(files);
  return rules.create({ seed: 1, players: [{ name: "P", controller: "human" }], scenario: "intro:tournament", options: { level, collide: COLLIDE } } as never);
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
const xy = (s: Any, i: number) => [i % s.w, Math.floor(i / s.w)];

test("the tournament's places on the surface map: five standards, the tribune, the hamster and its ladder, the lanes' ends", { skip: !real && "no game-assets" }, async () => {
  const level = (await introLevel(files))!;
  const o = level.objects.find((x) => x.cls === "Trigger_Tutorial")!;
  const tour = tourPlaces(level.objects, [o.x, o.y, o.z]);
  assert.equal(tour.std.length, 5);
  assert.deepEqual(tour.std.map((p) => Math.round(p[0])), [174, 182, 190, 198, 206]);
  assert.deepEqual(tour.hamster, [259, 63, 7]);
  assert.deepEqual(tour.ladder?.slice(0, 2), [266, 63]);
  assert.equal(tour.fogs.length, 2);
  // The Voodoos' lane ends under standard 3, the Knockers' under 4 (Trigger_Tourn_digend).
  assert.deepEqual(
    tour.ends.map((e) => [e.seat - CLAN0, Math.round(e.x)]),
    [
      [0, 198],
      [1, 206],
    ],
  );
  // The colony's three stand-ins on the stand: Louise, Erik, Fiona.
  assert.deepEqual(
    tour.stand.map((p) => p.female),
    [true, false, true],
  );
});

test("a player who does what the elf asks wins Odin's tournament", { skip: !real && "no game-assets" }, async () => {
  const s = await begin();
  const t = s.intro;
  const sideWall = () => s.scenery.filter((b: Any) => b[6] === "Info_Coll_c").map((b: Any) => (b[0] + b[1]) / 2);
  const wall0 = sideWall();
  const pos = (g: Any) => xy(s, g.at);
  const floorRow = (x: number, y0: number) => {
    for (let y = y0 - 3; y < y0 + 4; y++) if (s.tiles[y * s.w + x] === 0 && s.tiles[(y + 1) * s.w + x] !== 0) return y;
    return y0;
  };
  const racers = () => s.gnomes.filter((g: Any) => g.owner === 0 && !g.out);
  const idle = (g: Any) => !g.job || ["fun", "talk", "stroll"].includes(g.job.j);
  const did = new Set<string>();
  const once = (k: string, f: () => unknown) => void (did.has(k) || (did.add(k), f()));
  const checks: string[] = [];
  const seqs: { seq: string; cast?: number[] }[] = [];
  let runner = 0;
  let afterJudging: { out: Any[]; racers: number } | null = null;
  let hamsterAt2140: Any = undefined;
  let brewery: Any = null;
  for (let k = 0; k < 1200 * TICKS_PER_S && t.stage !== "over" && !s.winners; k++) {
    for (const e of rules.tick!(s) as Any[])
      if (e.e === "story") {
        seqs.push({ seq: e.seq, cast: e.cast });
        // Each scene clicked away at once.
        const n = s.scenes?.on?.find((x: Any) => x.seq === e.seq)?.n;
        if (n !== undefined) rules.apply(s, 0, { c: "sceneEnd", n } as never);
      }
    if (t.waitLine !== undefined) give(s, { c: "heard", n: t.waitLine });
    const ck = t.check.join(",");
    if (t.stage === "tournament" && ck && checks[checks.length - 1] !== ck) checks.push(ck);
    if (!afterJudging && t.check.includes("objectreached"))
      afterJudging = { out: s.gnomes.filter((g: Any) => g.owner === 0 && g.out).map((g: Any) => ({ ...g.out, hat: g.hat })), racers: racers().length };
    if (t.check.includes("onladdertop") && seqs.some((x) => x.seq === "tourn_2140") && hamsterAt2140 === undefined && !t.tour.after) hamsterAt2140 = t.tour.hamster;
    const door = t.tour.door1 !== undefined ? s.doors.find((d: Any) => d.id === t.tour.door1) : undefined;
    // The barracks door open: the runner runs through (an order given twice: run), as tourn_2138's Voodoos show.
    if (t.check.includes("objectreached.") && door?.open && runner && !did.has("through")) {
      did.add("through");
      give(s, { c: "tell", gnomes: [runner], act: "walk", x: 246, y: 66 });
      give(s, { c: "tell", gnomes: [runner], act: "walk", x: 246, y: 66 });
    }
    if (t.check.includes("objectreached.") && door && !door.open && did.has("through") && !did.has("past")) {
      const b = s.gnomes.find((g: Any) => g.id === runner);
      if (b && pos(b)[0] >= 245) did.add("past");
      else if (b && !b.job) did.delete("through"), did.delete("press");
    }
    if (k % (5 * TICKS_PER_S)) continue;
    const has = (x: string) => t.check.includes(x);
    const R = racers();
    // The race: the second lane dug down (the first is the Voodoos' and the Knockers' way; a lane of our own does too).
    if (has("tunneldigged2")) once("lane", () => give(s, { c: "dig", x: 173, y: 31, w: 2, h: 11 }));
    // Down to the fireplace in the cave.
    if (has("objectreached") && R.every(idle)) {
      const f = t.tour.goal;
      once("walk" + Math.floor(k / 600), () => R.map((g: Any) => give(s, { c: "tell", gnomes: [g.id], act: "walk", x: Math.floor(f[0]) - 2, y: floorRow(Math.floor(f[0]) - 2, 66) })));
    }
    const brew = s.buildings.find((b: Any) => b.id === t.tour.brewery);
    if (brew) brewery = brew;
    const bx = brew ? brew.x + brew.w / 2 : 0;
    // The mushrooms felled and carried to the brewery: stems and caps put down before it.
    if (has("itemstransported")) {
      const lying = (kind: string) => s.items.filter((i: Any) => i.kind === kind && i.store === undefined && (Math.abs((i.at % s.w) + i.dx - bx) > 9 || Math.floor(i.at / s.w) !== 66) && Math.floor(i.at / s.w) >= 55);
      for (const g of R) {
        if (!idle(g)) continue;
        const mine = g.inv.filter((h: Any) => h.kind === "Pilzstamm" || h.kind === "Pilzhut");
        const m = s.mushrooms.find((x: Any) => x.age > 0 && Math.floor(x.at / s.w) >= 60 && !s.gnomes.some((o: Any) => o.job?.j === "fell" && o.job.mushroom === x.id));
        const it = [...lying("Pilzstamm"), ...lying("Pilzhut")].find((i: Any) => !i.claim);
        if (it && mine.length < 5) give(s, { c: "tell", gnomes: [g.id], act: "pickup", x: it.at % s.w, y: Math.floor(it.at / s.w), target: it.id });
        else if (mine.length) give(s, { c: "drop", gnome: g.id, items: mine.map((h: Any) => h.id), x: Math.floor(bx) - 5 + (g.id % 3), y: 66 });
        else if (m) give(s, { c: "tell", gnomes: [g.id], act: "fell", x: m.at % s.w, y: Math.floor(m.at / s.w), target: m.id });
      }
    }
    // A keg of beer: the brewery handed over makes it (known from the start).
    if (has("brewing") && brew) once("beer", () => assert.ok(give(s, { c: "order", building: brew.id, item: "Bier", count: 1 }), "beer ordered at the brewery handed over"));
    // The barracks door: one on the lever, the other waits before the door; then the cave's lever and the hamster.
    if (has("objectreached.")) {
      const lever = s.switches.find((w: Any) => w.id === t.tour.lever);
      const [lx, ly] = xy(s, lever.at);
      if (!runner) runner = [...R].sort((a: Any, b: Any) => Math.abs(pos(b)[0] - lx) - Math.abs(pos(a)[0] - lx))[0]?.id ?? 0;
      const other = R.find((g: Any) => g.id !== runner);
      const b = s.gnomes.find((g: Any) => g.id === runner);
      if (other && b && !did.has("past")) {
        if (pos(b)[0] !== 243 && !did.has("through") && b.job?.j !== "walk") give(s, { c: "tell", gnomes: [runner], act: "walk", x: 243, y: 66 });
        if (pos(b)[0] === 243 && !did.has("press")) did.add("press"), give(s, { c: "tell", gnomes: [other.id], act: "switch", x: lx, y: ly, target: lever.id });
      }
      if (did.has("past") && b) {
        const lv = s.switches.filter((w: Any) => w.cls === "Schalter_hebel_holz_up").sort((p: Any, q: Any) => Math.hypot(xy(s, p.at)[0] - 247, xy(s, p.at)[1] - 62) - Math.hypot(xy(s, q.at)[0] - 247, xy(s, q.at)[1] - 62))[0];
        if (!lv.on) b.job?.j !== "switch" && give(s, { c: "tell", gnomes: [runner], act: "switch", x: xy(s, lv.at)[0], y: xy(s, lv.at)[1], target: lv.id });
        else if (idle(b)) give(s, { c: "tell", gnomes: [runner], act: "walk", x: 255, y: 62 });
      }
    }
    // After the thief, six rungs up the crystal ladder.
    if (has("onladdertop")) once("climb", () => give(s, { c: "tell", gnomes: [t.tour.chaser], act: "walk", x: 265, y: 57 }));
  }
  assert.equal(t.stage, "over", checks.slice(-2).join(" | "));
  assert.equal(s.winners ?? null, null);
  // Every step of Trigger_Tournament's, in its order.
  const order = ["gnomedied,braintimer,tunneldigged1,tunneldigged2", "gnomedied,objectreached", "gnomedied,itemstransported,takenpannier,takewheelbarrow", "gnomedied,itemstransported", "gnomedied,brewing", "gnomedied,brewedenough", "gnomedied,objectreached.", "gnomedied,onladdertop", "gnomedied,gnomeneartodeath", "noseqexist"];
  let at = 0;
  for (const c of order) {
    const k = checks.indexOf(c, at);
    assert.ok(k >= 0, `${c} never checked (after ${checks[at]})`);
    at = k;
  }
  // Its scenes, in order.
  assert.deepEqual(
    seqs.map((x) => x.seq).filter((x) => x.startsWith("tourn_")),
    ["tourn_2100", "tourn_2125", "tourn_2135", "tourn_2138", "tourn_2140", "tourn_2150", "tourn_2160"],
  );
  // The judging: the four of the colony its actors (preset_actors), the stand-ins made the colony's own; two of them
  // asleep behind the stands from then on, two in the race.
  const judged = seqs.find((x) => x.seq === "tourn_2100")!.cast!;
  assert.equal(judged.length, 4);
  assert.deepEqual(judged.map((id) => s.gnomes.find((g: Any) => g.id === id)?.name).sort(), ["Charly", "Erik", "Fiona", "Louise"]);
  assert.ok(afterJudging);
  assert.equal(afterJudging!.racers, 2);
  assert.deepEqual(
    afterJudging!.out.map((o: Any) => o.clip),
    ["schlafen_boden_loop", "schlafen_boden_loop"],
  );
  // Dressed for the night (park_gnomes): the plain cap, snoring, the eyes shut or for at most one sunglasses.
  assert.deepEqual(afterJudging!.out.map((o: Any) => [o.hat, o.snore]), [["", true], ["", true]]);
  assert.ok(afterJudging!.out.every((o: Any) => o.eyes === 9 || o.eyes === 11), JSON.stringify(afterJudging!.out));
  assert.ok(afterJudging!.out.filter((o: Any) => o.eyes === 11).length <= 1);
  // The clans are out of the world by the end; the brewery is the colony's.
  assert.equal(s.gnomes.filter((g: Any) => g.owner >= CLAN0).length, 0);
  assert.equal(brewery?.owner, 0);
  // The golden hamster: out of its cave with the thief (tourn_2140), on the tribune after the fight's scene.
  assert.equal(hamsterAt2140, null);
  assert.deepEqual(t.tour.hamster, [t.tour.king[0], 30.5, 9]);
  // Knock, the thief, gone after his scene (tourn_2160).
  assert.ok(!s.gnomes.some((g: Any) => g.id === t.tour.knock));
  // The arena's side wall: the two collision boxes nearest the first of tourn_2100 keep nothing out from then on
  // (`set_collision $t 0`), the others still do.
  const wall1 = sideWall();
  assert.equal(wall1.length, wall0.length - 2, `${wall0} / ${wall1}`);
});

test("the barracks door is open for its moment only: walking up to it is too slow, running gets through", { skip: !real && "no game-assets" }, async () => {
  const trial = async (run: boolean) => {
    const s = await begin();
    const t = s.intro;
    for (let k = 0; k < 30 * TICKS_PER_S; k++)
      for (const e of rules.tick!(s) as Any[])
        if (e.e === "story") {
          const n = s.scenes?.on?.find((x: Any) => x.seq === e.seq)?.n;
          if (n !== undefined) rules.apply(s, 0, { c: "sceneEnd", n } as never);
        }
    // The brewery's steps done (Trigger_Tournament objectreached, brewedenough): its lever opens the door for 0.5 s.
    (TOURNAMENT as Any).objectreached.then(s, t);
    (TOURNAMENT as Any).brewedenough.then(s, t);
    s.scenes.on = [];
    t.scenes = [];
    const lever = s.switches.find((w: Any) => w.id === t.tour.lever);
    const door = s.doors.find((d: Any) => d.id === t.tour.door1);
    assert.deepEqual([lever.mode, lever.hold, lever.ops], ["hold", 2, [["open", door.id, 0.5]]]);
    const [A, B] = s.gnomes.filter((g: Any) => g.owner === 0 && !g.out);
    for (const g of [A, B]) (g.job = null), (g.auto = false), (g.path = []);
    A.at = lever.at;
    B.at = xy(s, door.at)[1] * s.w + xy(s, door.at)[0] - 1;
    // (The lever is beyond the fog here: the order as the rules take it.)
    rules.apply(s, 0, { c: "tell", gnomes: [A.id], act: "switch", x: xy(s, lever.at)[0], y: xy(s, lever.at)[1], target: lever.id } as never);
    const to = { c: "tell", gnomes: [B.id], act: "walk", x: xy(s, door.at)[0] + 2, y: xy(s, door.at)[1] };
    // Through a shut door there is no way.
    assert.equal(give(s, to) && B.job?.j === "walk", true);
    rules.tick!(s);
    let opened = -1;
    let shut = -1;
    for (let k = 0; k < 8 * TICKS_PER_S; k++) {
      rules.tick!(s);
      if (door.open && opened < 0) {
        opened = k;
        give(s, to);
        if (run) give(s, to);
      }
      if (opened >= 0 && !door.open && shut < 0) shut = k;
    }
    // Open for 1.4 s: its opening clip, the half second, its closing clip (doors.tcl oeffnen, schliessen).
    assert.equal(shut - opened, 14);
    return xy(s, B.at)[0] > xy(s, door.at)[0];
  };
  assert.equal(await trial(false), false, "walking, it gets there as the door shuts");
  assert.equal(await trial(true), true, "running, it is through");
});

test("every side knows each workshop's own first products from the start (tttpreinv: Bp... 1 by default)", async () => {
  const s = rules.create({ seed: 1, players: [{ name: "P", controller: "human" }], scenario: "scene:action:walk" } as never) as State;
  const known = s.players[0].known;
  for (const x of ["Feuerstelle", "Zelt", "Grillpilz", "Leiter", "Grenzstein", "Hamster", "Bier", "Schild", "Schwert", "Eisen"]) assert.ok(known.includes(x), x);
  // Not what waits for the gate (state.ts LATER), nor the workshops themselves.
  for (const x of ["Laufrad", "Brauerei", "Schmiede", "Hauklotz"]) assert.ok(!known.includes(x), x);
  // A clan's too, the treadmill with them (LATER is the player's).
  const clan = clanOf(s, 2);
  assert.ok(s.clans[clan - CLAN0].known.includes("Bier") && s.clans[clan - CLAN0].known.includes("Laufrad"));
  // A game from before: given them as it loads.
  const old = JSON.parse(JSON.stringify(s));
  old.players[0].known = ["Feuerstelle", "Zelt", "Grillpilz"];
  const up = (rules as unknown as { upgrade: (s: unknown) => State }).upgrade(old);
  assert.deepEqual([...up.players[0].known].sort(), [...preinvented(up, 0)].sort());
});

test("the tournament's people: the king and his two trumpeters on the tribune, sixteen spectators of every clan on the stands", { skip: !real && "no game-assets" }, async () => {
  const s: State = await begin();
  const people = s.story.actors ?? [];
  const of = (kind: string) => people.filter((p) => p.kind === kind);
  // (obw_wettkampf: Koenig at 67.24 29.65, the Trompeter at 63.55 and 71.01 28.5, both a row above his feet.)
  const [king] = of("Koenig");
  assert.equal(of("Koenig").length, 1);
  assert.equal(Math.round(((king.at % s.w) + king.dx) * 100) / 100, 160 + 67.24 + 0.5);
  assert.ok(king.y !== undefined && Math.abs(king.y - (29.65 + 0.5)) < 0.01, String(king.y));
  assert.equal(of("Trompeter").length, 2);
  for (const t of of("Trompeter")) assert.ok(t.y !== undefined && t.y < king.y, String(t.y));
  // Fourteen sit on the stands, two stand (Editor_Set_Info {{status sit}}); Zu_1 to Zu_6 by their names.
  const crowd = of("Zuschauer");
  assert.equal(crowd.length, 16);
  assert.equal(crowd.filter((p) => p.sit).length, 14);
  assert.deepEqual(crowd.map((p) => p.name).filter(Boolean).sort(), ["Zu_1", "Zu_2", "Zu_3", "Zu_4", "Zu_5", "Zu_6"]);
  // Each of a clan of the first five owners (set_owner [irandom 5]), dressed as that clan dresses its gnomes.
  assert.ok(new Set(crowd.map((p) => p.race)).size >= 3, crowd.map((p) => p.race).join());
  for (const p of crowd) assert.ok(looksOf(p.race!, !!p.female).cloth.includes(p.look!.cloth), `${p.race} ${p.female} ${p.look?.cloth}`);
  // Two spectators share a tile (at 41.30 and 41.69 on row 30): both are there, each by its own place.
  assert.equal(new Set(crowd.map((p) => `${p.at}:${p.dx}`)).size, 16);
});

test("every clan dresses as its own: the Knockers, the Brains and the Vampires in their clothes, an older game's re-dressed", async () => {
  const s = rules.create({ seed: 1, players: [{ name: "P", controller: "human" }], scenario: "scene:action:walk" } as never) as State;
  const at = s.gnomes[0].at;
  for (const [owner, codes] of [
    [1, ["55", "66"]],
    [2, ["77", "88"]],
    [3, ["99", "9A"]],
    [4, ["AB"]],
  ] as const) {
    const seat = clanOf(s, owner);
    const g = addGnome(s, seat, at, 0.5, false);
    assert.ok((codes as readonly string[]).includes(g.look!.cloth), `${owner}: ${g.look!.cloth}`);
    const w = addGnome(s, seat, at, 0.5, true);
    assert.ok(looksOf(owner, true).cloth.includes(w.look!.cloth), `${owner}: ${w.look!.cloth}`);
  }
  // A Knocker of a game from before, in the voodoo clan's clothes: in its own as the game loads.
  const old = JSON.parse(JSON.stringify(s));
  const knocker = old.gnomes.find((g: Gnome) => g.owner === clanOf(s, 2) && !g.female);
  knocker.look = { cloth: "55", hair: 0 };
  const up = (rules as unknown as { upgrade: (s: unknown) => State }).upgrade(old);
  assert.ok(["77", "88"].includes(up.gnomes.find((g) => g.id === knocker.id)!.look!.cloth));
});
