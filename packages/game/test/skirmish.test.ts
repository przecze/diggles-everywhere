// A skirmish on one of the original's maps (world/multi.ts, jungle/versus.ts): the map grown as multiplayer.tcl grows
// it, the seats as the skirmish window set them, their gnomes at the start points, and who is out and who has won as
// GameObserver.tcl decides it. On the installer's own map scripts and templates.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import type { GameSetup } from "@app/kit";
import { TICKS_PER_S, VERSUS } from "../src/jungle/data.ts";
import { allied, atWar, clanStyle } from "../src/jungle/clan.ts";
import { rules } from "../src/jungle/rules.ts";
import { CLAN0, type State, ownerSide, raceOf, side } from "../src/jungle/state.ts";
import { MP_MAPS, cwSide, loadMpMap, modeMaps, mpCatalog, mpLevel, parseSkirmish, roomSeats, skirmishScenario, versusPlayers } from "../src/world/multi.ts";
import { inShot } from "../src/jungle/creatures.ts";
import { stand } from "../src/jungle/world.ts";
import { prepare } from "../src/prepare.ts";
import { loadTextWin } from "../src/view/story.ts";

const ROOT = new URL("../../../game-assets/", import.meta.url).pathname;
const real = existsSync(ROOT + "data/GameScripts/multi_dm_kris_4p_001.tcl") && existsSync(ROOT + "world/multi.json") && existsSync(ROOT + "data/BlockDB1.BDB");
const index = new Map<string, string>();
const files = async (name: string) => {
  if (!index.size) for (const dir of ["data", "world"]) for (const f of readdirSync(ROOT + dir, { recursive: true }) as string[]) index.set(`${dir}/${f}`.toLowerCase().replace(/\\/g, "/"), `${ROOT}${dir}/${f}`);
  const hit = index.get(name.toLowerCase());
  return hit ? new Uint8Array(readFileSync(hit)) : null;
};

const setupOf = (scenario: string): GameSetup => ({ seed: 5, players: [{ name: "Ann", controller: "human" }, { name: "Computer 1", controller: "ai" }], scenario });
/** Ticks until the observer has looked past its skipped first looks, and `n` seconds more. */
const run = (s: State, seconds: number) => {
  const ev: { e: string; what?: string; owner?: number; winners?: number[] }[] = [];
  for (let k = 0; k < seconds * TICKS_PER_S; k++) ev.push(...(rules.tick(s) as typeof ev));
  return ev;
};
const past = VERSUS.skip + 2;

test("every one of the original's 14 maps is grown, its stone and its seats' start points laid", { skip: !real }, async () => {
  const json = (n: string) => JSON.parse(readFileSync(`${ROOT}world/${n}.json`, "utf8"));
  const cat = mpCatalog(["urwald", "metall", "kristall", "lava"].map(json), json("multi"));
  for (const name of MP_MAPS) {
    const map = await loadMpMap(files, name);
    assert.ok(map, `${name}: its script`);
    const level = await mpLevel(files, map, cat, 7);
    assert.ok(level, `${name}: its level`);
    assert.equal(level.why, "", `${name}: the generator closed every door`);
    const starts = level.objects.filter((o) => o.cls === "GnomeStartPoint");
    for (const seat of map.seats) assert.ok(starts.filter((o) => (o.owner ?? 0) === seat).length >= 5, `${name}: seat ${seat} has its start points`);
  }
});

test("a skirmish begins with the seats as the window set them: clans, styles, diplomacy, five gnomes each by their fire", { skip: !real }, async () => {
  const setup = await prepare(setupOf("skirmish:multi_dm_kris_4p_001:5:p00-a11-n22-d33"), files);
  assert.equal(setup.players.length, 1, "the computer seats are the rules' clans");
  const s = rules.create(setup);
  assert.ok(s.versus, "a game of seats against each other");
  assert.equal(s.versus.zone, "Urwald", "4P_urwald_n is a jungle map");
  for (const side of [0, CLAN0, CLAN0 + 1, CLAN0 + 2]) {
    assert.equal(s.gnomes.filter((g) => g.owner === side).length, 5, `side ${side}: the first five start points make its gnomes`);
    assert.ok(s.buildings.some((b) => b.owner === side && b.kind === "Feuerstelle" && b.built), `side ${side}: its campfire stands`);
  }
  assert.deepEqual(s.clans.slice(0, 3).map((c) => [c.name, c.race, c.style, c.active]), [["Voodoo", 1, "aggressive", true], ["Knockers", 2, "normal", true], ["Brains", 3, "defensive", true]]);
  assert.equal(raceOf(s, CLAN0 + 1), 2, "a side's race is its own");
  assert.equal(clanStyle(s.clans[0]).raidEvery, 40 * 60, "aggressive: raids every 40 minutes");
  assert.equal(clanStyle(s.clans[1]).speed, 0.8, "the Knockers expand fastest");
  assert.ok(atWar(s, 0, CLAN0) && atWar(s, 0, CLAN0 + 1), "the player at war with the aggressive and the normal seat");
  assert.ok(!atWar(s, 0, CLAN0 + 2), "and neutral with the defensive one");
  assert.ok(atWar(s, CLAN0, CLAN0 + 2), "the computer seats of other teams at war");
  assert.ok(s.players[0].known.includes("Laufrad") || !rules.content.length, "the energy workshops known as any preinvention (no story keeps them)");
  // A minute played: the clans' computers at work, nothing broken.
  run(s, 60);
  assert.equal(rules.invariant!(s), null);
  assert.equal(s.winners, null, "nobody won yet");
});

test("a seat whose gnomes are gone is out; the player wins when only allies are left, loses into the place of death", { skip: !real }, async () => {
  const setup = await prepare(setupOf("skirmish:multi_dm_kris_4p_001:3:p00-a10-n22-d33"), files);
  const s = rules.create(setup);
  assert.ok(allied(s, 0, CLAN0), "seat 1 is on the player's team");
  assert.ok(!atWar(s, 0, CLAN0));
  run(s, past);
  // The Knockers lose their gnomes: "Player 3 lost".
  s.gnomes = s.gnomes.filter((g) => g.owner !== CLAN0 + 1);
  const ev = run(s, 2);
  assert.ok(ev.some((e) => e.e === "versus" && e.what === "lost" && e.owner === 2), "the newsticker's player_lost_3");
  assert.equal(s.winners, null, "the Brains are still in");
  s.gnomes = s.gnomes.filter((g) => g.owner !== CLAN0 + 2);
  const won = run(s, 2);
  assert.ok(won.some((e) => e.e === "versus" && e.what === "won" && e.owner === 0), "only the player and an ally left: the player has won (the text window Win_DM)");
  assert.equal(s.versus?.won, 0, "and the observer is off");
  // SMPlayerWin ends nothing but the observer: the world is the player's to play on.
  assert.equal(s.winners, null, "the game goes on");
  assert.ok(!run(s, 5).some((e) => e.e === "versus" || e.e === "won"), "nothing more said");
  const g = s.gnomes.find((x) => x.owner === 0)!;
  assert.doesNotThrow(() => rules.validate(s, 0, { c: "tell", gnomes: [g.id], act: "walk", x: g.at % s.w, y: Math.floor(g.at / s.w) }), "orders are still taken");

  const lost = rules.create(await prepare(setupOf("skirmish:multi_dm_lava_2p_001:2:p00-n11"), files));
  assert.equal(lost.gnomes.filter((g) => g.owner === 0).length, 2, "the window's Zwerge: two each");
  run(lost, past);
  lost.gnomes = lost.gnomes.filter((g) => g.owner !== 0);
  run(lost, 2);
  assert.ok(lost.story.over !== undefined || (lost.winners && !lost.winners.length), "the player's end: the game over");
  assert.ok(lost.versus?.won === -1, "and the observer is off");
});

test("the skirmish window's choice as a scenario and back: its defaults (the engine), no team a seat of its own", () => {
  const k = parseSkirmish("skirmish:multi_dm_kris_4p_001");
  assert.deepEqual(k, { mode: "SM", map: "multi_dm_kris_4p_001", gnomes: 5, seats: [{ style: "player", race: 0, team: -1 }, ...[1, 2, 3].map(() => ({ style: "normal", race: 0, team: -1 }))] });
  assert.equal(skirmishScenario(k!), "skirmish:multi_dm_kris_4p_001:5:p0-n0-n0-n0");
  const some = parseSkirmish("skirmish:multi_dm_lava_4p_002:7:p2-a11-d4");
  assert.deepEqual(some!.seats.map((st) => [st.style, st.race, st.team]), [["player", 2, -1], ["aggressive", 1, 1], ["defensive", 4, -1], ["normal", 0, -1]]);
  assert.deepEqual(parseSkirmish(skirmishScenario(some!)), some, "the scenario says all the window set");
});

test("a skirmish with the window's defaults: every seat Wiggle on its own, the player at war with every normal seat", { skip: !real }, async () => {
  const s = rules.create(await prepare(setupOf("skirmish:multi_dm_kris_4p_001"), files));
  const sides = [0, CLAN0, CLAN0 + 1, CLAN0 + 2];
  for (const a of sides) for (const b of sides) if (a !== b) assert.ok(atWar(s, a, b), `sides ${a} and ${b} at war (no teams)`);
  for (const side of sides) {
    assert.equal(s.gnomes.filter((g) => g.owner === side).length, 5, `side ${side}: five gnomes`);
    assert.equal(raceOf(s, side), 0, `side ${side}: a Wiggle`);
  }
  run(s, 60);
  assert.equal(rules.invariant!(s), null);
});

test("the winner's text window as the script prints it: Deathmatch in the huge font, one of its five cheers, its picture", { skip: !real }, async () => {
  // Win_DM_en.tcl (GameObserver SMPlayerWin's `loadtextwin Win_DM`): a heading, `pickone` of five lines, the picture.
  const first = await loadTextWin(files, "Win_DM", () => 0);
  assert.ok(first, "its script");
  assert.ok(first.includes("/(ac)/(fn4) Deathmatch /p/p"), first.join(" | "));
  assert.ok(first.some((p) => /You.ve won!/.test(p)), "pickone's first");
  assert.ok(first.some((p) => p.includes("docpix/Deathmatch_w.tga")), "its picture");
  const last = await loadTextWin(files, "Win_DM", () => 0.999);
  assert.ok(last?.some((p) => p.includes("Mission successful!")), "pickone's last");
  assert.ok(!last?.some((p) => /You.ve won!/.test(p)), "one cheer, not all");
  for (const name of ["Start_DM", "Lose_DM", "Win_CF", "Lose_CW"]) assert.ok((await loadTextWin(files, name))?.length, `${name}: the other windows read too`);
});

test("a room's choice as a scenario: eight seats, who plays each as the room has it when it begins", () => {
  // The host's window (view/skirmish.ts in a room): the room's seats, each its clan and team; the rest nobody's.
  const k = parseSkirmish("dm:multi_dm_kris_4p_001:6:p10-p2-n31-x4")!;
  assert.equal(k.mode, "DM");
  assert.equal(k.seats.length, 8, "a room's game has eight seats");
  assert.deepEqual(k.seats.slice(0, 4).map((st) => [st.style, st.race, st.team]), [["player", 1, 0], ["player", 2, -1], ["normal", 3, 1], ["none", 4, -1]]);
  assert.ok(k.seats.slice(4).every((st) => st.style === "none"), "seats past the room's: nobody's");
  assert.deepEqual(parseSkirmish(skirmishScenario(k)), k, "the scenario says all the window set");
  // At the start the room says who plays: Bob went, the computer took seat 1's place... as the host's mpStart sets them.
  const players = [{ name: "Ann", controller: "human" }, { name: "Computer 2", controller: "none" }, { name: "Computer 3", controller: "ai" }, { name: "Computer 4", controller: "ai" }];
  const r = roomSeats(k, players);
  assert.deepEqual(r.seats.slice(0, 4).map((st) => st.style), ["player", "none", "normal", "normal"], "a person's seat theirs, an empty one nobody's, the computer's at its style (normal when the window gave none)");
  assert.deepEqual(r.seats.slice(0, 4).map((st) => st.race), [1, 2, 3, 4], "each keeps the clan the window gave it");
  assert.deepEqual(versusPlayers(r, players).map((p) => p.name), ["Ann", "Computer 2"], "the rules' players: the seats up to the computer's first (people and nobody's), each owner its seat");
  // A skirmish's stay as they were: its player alone is a player.
  const sm = parseSkirmish("skirmish:multi_dm_kris_4p_001")!;
  assert.equal(roomSeats(sm, players), sm);
  assert.deepEqual(versusPlayers(sm, players).map((p) => p.name), ["Ann"]);
});

test("a Deathmatch room: each person a seat, the computer a clan, Start_DM for all, who is out, the winner ends it for everyone", { skip: !real }, async () => {
  // The host's mpStart: the people first (Ann, Bob), the computer's seat last, one seat nobody's.
  const players = [{ name: "Ann", controller: "human" as const }, { name: "Bob", controller: "human" as const }, { name: "Computer 3", controller: "none" as const }, { name: "Computer 4", controller: "ai" as const }];
  const setup = await prepare({ seed: 5, players, scenario: "dm:multi_dm_kris_4p_001:3:p1-p2-x3-n4" }, files);
  const s = rules.create(setup);
  assert.equal(s.versus?.mode, "DM");
  assert.equal(s.players.length, 3, "the people's seats and the empty one before the computer's are players, each owner its seat");
  assert.deepEqual(rules.seats(s).map((p) => [p.name, p.controller]), [["Ann", "human"], ["Bob", "human"], ["Computer 3", "none"], ["Vampires", "none"]], "the computer's seat is the rules' own clan (std_ai): nothing for the platform to run");
  assert.equal(s.scenario, "dm:multi_dm_kris_4p_001:3:p1-p2-x3-n4-x0-x0-x0-x0", "who played which, kept in the game");
  for (const o of [0, 1, 2, 3]) {
    const id = ownerSide(s, o);
    assert.equal(s.gnomes.filter((g) => g.owner === id).length, 3, `seat ${o + 1}: Zwerge 3, by its fire`);
    assert.equal(raceOf(s, id), o + 1, `seat ${o + 1}: the clan the host gave it`);
  }
  assert.equal(ownerSide(s, 1), 1, "Bob's seat is a player of the rules, his gnomes owner 1");
  assert.ok(ownerSide(s, 3) >= CLAN0 && side(s, ownerSide(s, 3)).active && side(s, ownerSide(s, 3)).style === "normal", "the computer's seat a clan running std_ai at normal");
  for (const a of [0, 1, 2, 3]) for (const b of [0, 1, 2, 3]) if (a < b) assert.ok(atWar(s, ownerSide(s, a), ownerSide(s, b)), `seats ${a + 1} and ${b + 1} at war (no teams)`);
  // Bob's orders move his gnomes, never Ann's.
  const bob = s.gnomes.find((g) => g.owner === 1)!;
  const ann = s.gnomes.find((g) => g.owner === 0)!;
  const walk = (g: typeof bob) => ({ c: "tell" as const, gnomes: [g.id], act: "walk" as const, x: g.at % s.w, y: Math.floor(g.at / s.w) });
  assert.doesNotThrow(() => rules.validate(s, 1, walk(bob)));
  assert.throws(() => rules.validate(s, 1, walk(ann)), /No such gnome/);
  // InitDeathMatch: everyone's text window Start_DM.
  const first = run(s, 1);
  assert.deepEqual(first.filter((e) => e.e === "versus").map((e) => [e.what, e.owner]), [["start", -1]]);
  run(s, past);
  // Bob's gnomes gone: he is out (his Lose_DM, the others' player_lost_2), the game goes on.
  s.gnomes = s.gnomes.filter((g) => g.owner !== 1);
  assert.ok(run(s, 2).some((e) => e.e === "versus" && e.what === "lost" && e.owner === 1));
  assert.equal(s.winners, null);
  // The computer's seat the last one left: it has won, and the game is over for everyone (`gui_new_game`).
  s.gnomes = s.gnomes.filter((g) => g.owner === ownerSide(s, 3));
  const end = run(s, 2);
  assert.ok(end.some((e) => e.e === "versus" && e.what === "won" && e.owner === 3), "its Win_DM, the others' player_won_4");
  assert.deepEqual(s.winners, [3], "the winner as its seat");
  assert.equal(rules.outcome(s).over, true);
  assert.equal(rules.seats(s)[3].name, "Vampires", "the outcome names the seat's clan");
});

test("a Capture the Flag room: a flag and a corner at every start, Start_CF for all; taken, carried, dropped, sent home, scored; the next round", { skip: !real }, async () => {
  const players = [{ name: "Ann", controller: "human" as const }, { name: "Bob", controller: "human" as const }, { name: "Computer 3", controller: "none" as const }, { name: "Computer 4", controller: "ai" as const }];
  const setup = await prepare({ seed: 5, players, scenario: "cf:multi_dm_kris_4p_001:3:p1-p2-x3-n4" }, files);
  const s = rules.create(setup);
  const v = s.versus!;
  assert.equal(v.mode, "CF");
  assert.equal(s.scenario, "cf:multi_dm_kris_4p_001:3:p1-p2-x3-n4-x0-x0-x0-x0", "who played which, kept in the game");
  // InitCaptureTheFlag: SpawnFlags and SpawnFlagRescuePoints (every owner's, `-owner any`), each on its start's one spot.
  assert.deepEqual(v.flags!.map((f) => f.owner).sort(), [0, 1, 2, 3], "a flag at every start, its owner's");
  assert.deepEqual(v.corners!.map((c) => c.owner).sort(), [0, 1, 2, 3], "a corner at every start");
  for (const f of v.flags!) {
    const c = v.corners!.find((x) => x.owner === f.owner)!;
    assert.deepEqual([f.at, f.dx, f.carrier], [c.at, c.dx, undefined], `seat ${f.owner + 1}'s flag at home, on its corner`);
  }
  assert.ok(v.flags!.every((f) => f.z !== undefined), "each at its point's depth");
  assert.deepEqual(run(s, 1).filter((e) => e.e === "versus").map((e) => [e.what, e.owner]), [["start", -1]], "Start_CF for everyone");
  // One gnome of Ann's and one of Bob's, the rest gone: who stands where says what the flags do (a half second a look).
  const ann = s.gnomes.find((g) => g.owner === ownerSide(s, 0))!;
  const bob = s.gnomes.find((g) => g.owner === ownerSide(s, 1))!;
  s.gnomes = [ann, bob];
  const flag = (o: number) => v.flags!.find((f) => f.owner === o)!;
  const to = (g: typeof ann, f: { at: number; dx: number }) => ((g.at = f.at), (g.dx = f.dx), (g.job = null), (g.path = []), (g.step = 0), (g.lane = undefined));
  // (A start point of nobody's seat far from every flag: somewhere on the way.)
  const tile = (t: { at: number; dx: number }) => [(t.at % s.w) + t.dx, Math.floor(t.at / s.w)];
  const far = v.starts.find((p) => v.flags!.every((f) => Math.hypot(tile(p)[0] - tile({ at: f.home, dx: f.hdx })[0], tile(p)[1] - tile({ at: f.home, dx: f.hdx })[1]) > 4))!;
  assert.ok(far, "a start point away from the flags");
  const look = () => run(s, 0.5);
  // A guarded flag stays home: Bob at Ann's flag with Ann beside it.
  to(ann, { at: flag(0).home, dx: flag(0).hdx });
  to(bob, { at: flag(0).home, dx: flag(0).hdx });
  look();
  assert.equal(flag(0).carrier, undefined, "Ann's gnome there: her flag stays");
  assert.equal(flag(0).at, flag(0).home);
  // Unguarded: Bob's gnome takes it along (link_obj to its link 7) and it goes where he goes.
  to(ann, { at: flag(1).home, dx: flag(1).hdx });
  to(bob, { at: flag(0).home, dx: flag(0).hdx });
  // (Ann at Bob's flag takes his in the same look: both flags out.)
  look();
  assert.equal(flag(0).carrier, bob.id, "Bob's gnome took Ann's flag");
  assert.equal(flag(1).carrier, ann.id, "Ann's gnome took Bob's");
  to(bob, far);
  look();
  assert.equal(flag(0).at, bob.at, "carried along");
  // At his own corner without his own flag there: nothing yet (FlagCallback wants both).
  to(bob, { at: flag(1).home, dx: flag(1).hdx });
  to(ann, { at: flag(3).home, dx: flag(3).hdx });
  look();
  assert.equal(v.flagWon, undefined, "his own flag away: no score");
  // Ann's carrier falls: Bob's flag lies where she fell; Ann's gone, Bob's own gnome by it sends it home.
  const fell = ann.at;
  ann.hp = -1;
  look();
  assert.ok(!s.gnomes.includes(ann), "Ann's gnome died");
  assert.deepEqual([flag(1).carrier, flag(1).at], [undefined, fell], "dropped where its carrier fell");
  assert.equal(v.flagWon, undefined);
  to(bob, { at: fell, dx: flag(1).dx });
  look();
  assert.deepEqual([flag(1).carrier, flag(1).at], [undefined, flag(1).home], "its own seat's gnome sent it home");
  // Bob, still with Ann's flag, at his own corner with his own flag home: his round (Win_CF; the others' player_won_2).
  assert.equal(flag(0).carrier, bob.id, "Bob's carrier kept Ann's flag the while");
  to(bob, { at: flag(1).home, dx: flag(1).hdx });
  // (The observer's next look makes it the round's end: CFWinCondition waits for no skipped first looks.)
  const won = run(s, 1).filter((e) => e.e === "versus" && e.what === "won");
  assert.equal(v.flagWon, 1);
  assert.deepEqual(won.map((e) => e.owner), [1], "Bob's seat won the round, once");
  assert.equal(s.winners, null, "the game goes on (gui_new_game struck out)");
  assert.equal(rules.outcome(s).over, false);
  // Win_CF's Continue: the winner's alone; the next round, the start's gnomes made anew and the flags home.
  assert.throws(() => rules.validate(s, 0, { c: "round" }), /No round to begin/);
  const tunnels = s.tiles.slice();
  // Who the start points remember (GnomeStartPoint): Ann's as she died, Bob's as the round ends, hurt and hungry and
  // more of a fighter by now.
  const [annAt, bobAt] = [v.made!.indexOf(ann.id), v.made!.indexOf(bob.id)];
  bob.xp = { ...bob.xp, Kampf: 0.3 };
  (bob.hp = 0.4), (bob.nutrition = 0.3), (bob.alertness = 0.2), (bob.mood = 0.1);
  const [annWas, bobWas] = [{ name: ann.name, female: ann.female }, { name: bob.name, female: bob.female, born: bob.born }];
  assert.doesNotThrow(() => rules.validate(s, 1, { c: "round" }));
  rules.apply(s, 1, { c: "round" });
  assert.equal(v.round, 2);
  assert.equal(v.won, undefined);
  assert.equal(v.flagWon, undefined);
  assert.ok(v.flags!.every((f) => f.at === f.home && f.carrier === undefined && !f.done), "every flag home");
  for (const o of [0, 1, 2, 3]) assert.equal(s.gnomes.filter((g) => g.owner === ownerSide(s, o)).length, 3, `seat ${o + 1}: its three gnomes again`);
  assert.ok(!s.gnomes.includes(bob), "the round's gnomes are new ones");
  // Each start point's gnome is the same one again, healed (TransferToGnome: its name and attributes, then hitpoints,
  // nutrition, alertness and mood 1.0).
  const again = (i: number) => s.gnomes.find((g) => g.id === v.made![i])!;
  assert.deepEqual([again(annAt).name, again(annAt).female], [annWas.name, annWas.female], "Ann's start point: her gnome, as she died");
  const b2 = again(bobAt);
  assert.deepEqual([b2.name, b2.female, b2.born, b2.xp.Kampf], [bobWas.name, bobWas.female, bobWas.born, 0.3], "Bob's: his gnome, what he learned and his age");
  assert.deepEqual([b2.hp, b2.nutrition, b2.alertness, b2.mood], [1, 1, 1, 1], "healed");
  assert.deepEqual(s.tiles, tunnels, "the world stays as the round left it");
  assert.throws(() => rules.validate(s, 1, { c: "round" }), /No round to begin/, "nothing to begin until the next one is won");
  assert.equal(rules.invariant!(s), null);
});

test("Win_CF's Continue as the window's own link: its script's [restart], the GameObserver call and its words", { skip: !real }, async () => {
  const prints = (await loadTextWin(files, "Win_CF", () => 0))!;
  const link = prints.find((p) => p.includes("\u0002"));
  assert.ok(link, prints.join(" | "));
  // (The link carries the script's own call: what the rules act on.)
  assert.match(link, /^\/p\/\(ac\)\u0002call_method_static .*RestartCF\u0002continue\u0002$/);
  assert.ok(prints.includes("/(ac)/(fn4) Capture The Flag /p/p"));
});

test("a CounterDiggles room: two sides by the teams, 3 men each in the side's outfit, guns and potions in barrels, the side out loses; the next round", { skip: !real }, async () => {
  // Ann and Cid Counters ("-" and team 1), Bob a Terror (team 0), the computer in neither; Zwerge 5.
  const players = [{ name: "Ann", controller: "human" as const }, { name: "Bob", controller: "human" as const }, { name: "Cid", controller: "human" as const }, { name: "Computer 4", controller: "ai" as const }];
  const setup = await prepare({ seed: 5, players, scenario: "cw:multi_cw_001:5:p0-p00-p01-n3" }, files);
  const s = rules.create(setup);
  const v = s.versus!;
  assert.equal(v.mode, "CW");
  assert.equal(s.scenario, "cw:multi_cw_001:5:p0-p00-p01-n3-x0-x0-x0-x0");
  assert.deepEqual(v.sides, [0, 1, 0, -1, -1, -1, -1, -1], "InitPlayerData's CWPlayerTeams: a person's (team + 1) % 2, the computer's none");
  // ActivateGnomeSpawnPoints: owner 0's template the Counters', owner 1's the Terrors'; each owner's first five points
  // (Zwerge), each to the first seat of its side short of its share (10 a side shared out, 3 a person at most).
  const mine = (o: number) => s.gnomes.filter((g) => g.owner === ownerSide(s, o));
  assert.deepEqual([0, 1, 2, 3].map((o) => mine(o).length), [3, 3, 2, 0], "Ann 3, Bob 3, Cid the Counters' last 2, the computer none");
  assert.ok(!side(s, ownerSide(s, 3)).active, "the computer's seat plays nothing (std_ai on no gnomes)");
  for (const o of [0, 1, 2])
    for (const g of mine(o)) {
      assert.equal(g.female, false, "a man (set_counterwiggle: Zwerg init's gender 0)");
      assert.ok(g.cw === v.sides![o] * 2 || g.cw === v.sides![o] * 2 + 1, `${g.name}: one of his side's two outfits`);
    }
  assert.ok(allied(s, ownerSide(s, 0), ownerSide(s, 2)), "a side's people allies");
  assert.ok(atWar(s, ownerSide(s, 0), ownerSide(s, 1)) && atWar(s, ownerSide(s, 2), ownerSide(s, 1)), "at war across");
  // SpawnItems: a barrel at every CS_OP_ point, its potion or gun in it, each a thing of its own.
  assert.ok(v.items!.length >= 10 && v.items!.some((i) => i.kind === "AK47") && v.items!.some((i) => i.kind === "Heiltrank"), v.items!.map((i) => i.kind).join());
  assert.equal(v.spawned!.length, v.items!.length);
  for (const [k, sp] of v.spawned!.entries()) {
    const b = s.barrels.find((x) => x.id === sp.barrel)!;
    assert.deepEqual([b.at, b.contents.map((c) => [c.kind, c.id])], [v.items![k].at, [[v.items![k].kind, sp.item]]]);
  }
  assert.deepEqual(run(s, 1).filter((e) => e.e === "versus").map((e) => [e.what, e.owner]), [["start", -1]], "Start_CW for everyone");
  // A kicked barrel gives its gun out, the same thing (its id kept), which a gnome picks up and shoots with: from his
  // row, in the AK's range, six shots a burst (schiessen_ak_loop's frames 1, 3...11 of 29).
  const sp = v.spawned![v.items!.findIndex((i) => i.kind === "AK47")];
  const barrel = s.barrels.find((b) => b.id === sp.barrel)!;
  barrel.open = 0;
  run(s, 2);
  const ak = s.items.find((it) => it.id === sp.item)!;
  assert.equal(ak?.kind, "AK47", "the barrel's AK lies by it, itself");
  const [ann, bob] = [mine(0)[0], mine(1)[0]];
  s.items = s.items.filter((it) => it !== ak);
  ann.inv.push({ kind: "AK47", id: ak.id } as never);
  // (The others aside while the two fight: none of them steps in.)
  const others = s.gnomes.filter((g) => g !== ann && g !== bob);
  s.gnomes = [ann, bob];
  // Bob five tiles along Ann's floor, nothing between.
  const spot = [5, -5].map((d) => ann.at + d).find((i) => stand(s, i) && inShot(s, ann.at, i, 8));
  assert.ok(spot !== undefined, "a spot in the AK's range on Ann's floor");
  (bob.at = spot!), (bob.path = []), (bob.job = null), (bob.step = 0);
  (ann.job = { j: "brawl", gnome: bob.id, told: true }), (ann.busy = 0), (ann.path = []);
  const [hp, from] = [bob.hp, ann.at];
  const hits: number[] = [];
  for (let t = 0; t < 29 && bob.hp > 0; t++) for (const e of rules.tick(s) as { e: string; by?: number }[]) if (e.e === "hit" && e.by === ann.id) hits.push(t);
  assert.equal(ann.weapon, "AK47", "the AK drawn for a foe that far");
  assert.equal(ann.at, from, "she shot from where she stood (Bob came at her)");
  assert.ok(hits.length >= 5 && bob.hp < hp, `a burst: ${hits.join()}`);
  assert.ok(s.gnomes.every((g) => g.hatting === null || g.hatting === undefined), "no cap put on to fight (fight_hat_out: none in CounterWiggles)");
  s.gnomes.push(...others);
  // The Terrors gone: their side has lost (CWPlayerWin: the Counters' people's Win_CW, the others' "Counters have won").
  run(s, past);
  s.gnomes = s.gnomes.filter((g) => v.sides![s.players.findIndex((_, o) => ownerSide(s, o) === g.owner)] !== 1);
  const end = run(s, 2).filter((e) => e.e === "versus");
  assert.deepEqual(end.map((e) => [e.what, e.owner, (e as { side?: number }).side]), [["lost", 1, undefined], ["won", -1, 0]], "Bob out (his Lose_CW), then the Counters' win");
  assert.equal(v.won, 0);
  assert.equal(s.winners, null, "the game goes on until Win_CW's Continue");
  // Continue: any Counter's; the next round, the barrels and their things taken away wherever they are and made anew.
  assert.throws(() => rules.validate(s, 1, { c: "round" }), /No round to begin/, "not the Terrors'");
  assert.doesNotThrow(() => rules.validate(s, 2, { c: "round" }), "Cid's, a Counter");
  const was = v.made!.map((id) => s.gnomes.find((g) => g.id === id)?.name ?? null);
  rules.apply(s, 2, { c: "round" });
  assert.equal(v.round, 2);
  assert.equal(v.won, undefined);
  assert.ok(!s.items.some((it) => it.id === ak.id) && !ann.inv.some((h) => h.id === ak.id), "the AK taken back from Ann's pockets (ShutGame's del)");
  assert.equal(v.spawned!.length, v.items!.length);
  assert.ok(v.spawned!.every((x) => s.barrels.some((b) => b.id === x.barrel && b.contents[0]?.id === x.item)), "every barrel anew, its thing in it");
  assert.deepEqual([0, 1, 2, 3].map((o) => mine(o).length), [3, 3, 2, 0], "every side's men again");
  assert.deepEqual(v.made!.map((id, i) => (was[i] !== null ? s.gnomes.find((g) => g.id === id)!.name : null)), was, "each start point's man the same one");
  assert.ok(s.gnomes.every((g) => g.hp === 1 && g.female === false && g.cw !== undefined));
  assert.equal(rules.invariant!(s), null);
});

test("Win_CW's Continue as the window's own link, and CounterDiggles' maps in the host's list", { skip: !real }, async () => {
  const prints = (await loadTextWin(files, "Win_CW", () => 0))!;
  assert.ok(prints.some((p) => /^\/\(ac\)\/p\u0002call_method_static .*RestartCW\u0002continue\u0002$/.test(p)), prints.join(" | "));
  assert.deepEqual(modeMaps("CW"), ["multi_cw_001", "multi_cw_002", "multi_cw_003", "multi_cw_004", "multi_cw_005", "multi_cw_006"]);
  assert.ok(modeMaps("DM").every((m) => m.includes("_dm_")) && modeMaps("CF").length === 8);
  assert.deepEqual([-1, 0, 1, 2, 3].map((team) => cwSide({ style: "player", race: 0, team })), [0, 1, 0, 1, 0], "the host page's sides by team");
  assert.equal(cwSide({ style: "normal", race: 0, team: 0 }), -1, "the computer's none");
});

test("a room's Capture the Flag as a scenario and back", () => {
  const k = parseSkirmish("cf:multi_dm_kris_4p_001:6:p10-p2")!;
  assert.equal(k.mode, "CF");
  assert.equal(k.seats.length, 8);
  assert.deepEqual(parseSkirmish(skirmishScenario(k)), k);
  assert.ok(skirmishScenario(k).startsWith("cf:"));
});
