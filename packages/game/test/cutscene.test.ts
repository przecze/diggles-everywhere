import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { type CutsceneHost, Sequencer, scriptLines, tclCommands, tclExpr, tclWords } from "../src/view/cutscene.ts";
import { sceneWorld } from "../src/view/story.ts";

// The jungle's sequence scripts (game-assets/data, from the owner's install): skipped where they aren't checked out.
const D = new URL("../../../game-assets/data/Scripts/sequences/Urwald/", import.meta.url).pathname;
const have = existsSync(D);

test("Tcl words: braces and quotes whole, brackets kept for substitution", () => {
  assert.deepEqual(tclWords('sq_pen set Pos1 [Getobjpos Bar]'), ["sq_pen", "set", "Pos1", "[Getobjpos Bar]"]);
  assert.deepEqual(tclWords('do_elf text 008a {zeigen_rechts} "x y"'), ["do_elf", "text", "008a", "zeigen_rechts", "x y"]);
  assert.deepEqual(scriptLines("# c\n+sq_camera fix 0 1.2 ;# note\n-do_wait time 2\n").map((l) => [l.op, l.text]), [["+", "sq_camera fix 0 1.2"], ["-", "do_wait time 2"]]);
});

test("Tcl commands: apart at a ; or a line's end outside braces, brackets and quotes", () => {
  assert.deepEqual(tclCommands("global P_Start;set_pos [Object 0] $P_Start"), ["global P_Start", "set_pos [Object 0] $P_Start"]);
  assert.deepEqual(tclCommands('foreach gnome $actors {set_particlesource $gnome 1 0;ref_set $gnome x idle}; log "a;b"'), ["foreach gnome $actors {set_particlesource $gnome 1 0;ref_set $gnome x idle}", 'log "a;b"']);
  assert.deepEqual(tclCommands("set_anim [Object 4] l1.null 0 2; set_visibility [Object 4] 0; set_pos [Object 4] [parse_pos fump];"), ["set_anim [Object 4] l1.null 0 2", "set_visibility [Object 4] 0", "set_pos [Object 4] [parse_pos fump]"]);
  const lit: boolean[] = [];
  assert.deepEqual(tclWords('if {$i<3} "a $b" [c d]', lit), ["if", "$i<3", "a $b", "[c d]"]);
  assert.deepEqual(lit, [false, true, false, false]);
});

test("Tcl expressions: the scenes' conditions, their operands substituted once", () => {
  const vars: Record<string, string> = { $tut: "0", $i: "2", $trig: "", $beam: "1", "[llength $actors]": "3", "[get_objgender [Actor 3]]": "female" };
  const op = (w: string) => vars[w] ?? "";
  assert.equal(tclExpr("!$tut", op), 1);
  assert.equal(tclExpr("$i<[llength $actors]", op), 1);
  assert.equal(tclExpr("$trig>0", op), 0);
  assert.equal(tclExpr("$beam", op), "1");
  assert.equal(tclExpr('[get_objgender [Actor 3]]=="male"', op), 0);
  assert.equal(tclExpr("(1 + 2) * 3 - 4 / 2 >= 7 && 1 != 2", op), 1);
});

/** A host that records what the scene asks for, each act taking a second. */
function fakeHost(log: string[]): CutsceneHost {
  const at = new Map<string, [number, number, number]>([["g1", [10, 5, 10]], ["g2", [12, 5, 10]]]);
  return {
    trigger: [10, 5, 10],
    pos: (k) => at.get(k) ?? null,
    voice: () => undefined,
    carry: () => undefined,
    hold: () => undefined,
    face: (key: string, what: string, list: string[]) => void log.push(`face ${key} ${what} ${list.join(" ")}`),
    hat: (key: string, category: string) => void log.push(`hat ${key} ${category}`),
    elfLookAt: (at: number[]) => void log.push(`elfLookAt ${at.join(" ")}`),
    find: (cls) => (cls === "Zwerg" ? [{ key: "g2", pos: [12, 5, 10] }] : []),
    cast: (k) => at.has(k),
    walk: (k, to) => (at.set(k, to), log.push(`walk ${k}`), 1),
    beam: (k, to) => void at.set(k, to),
    turn: () => 0.4,
    anim: () => 1,
    show: () => {},
    camera: () => void log.push("camera"),
    cameraBusy: () => false,
    say: (id, who) => (log.push(`say ${id} ${who}`), 1),
    elfMove: () => (log.push("elf"), 1),
    elfBeam: () => {},
    screen: (): [number, number, number] => [0, 0, 14],
    elfHide: () => {},
    elfAnim: () => 1,
    elfCrash: () => 1,
    elfSleep: () => undefined,
    elfLook: () => {},
    summon: () => {},
    remove: () => {},
    fade: () => {},
    shake: () => {},
    sound: () => {},
    particle: () => void log.push("particle"),
  };
}

/** The worlds whose scenes the game plays (the Test and Trailer folders are the developers'). */
const WORLDS = ["Urwald", "Schwefel", "Kristall", "Lava", "Oberwelt", "Menue"];
const S = new URL("../../../game-assets/data/Scripts/sequences/", import.meta.url).pathname;
const scenes = () => WORLDS.flatMap((w) => readdirSync(S + w).filter((x) => x.endsWith(".tcl")).map((f) => ({ w, f, path: `${S}${w}/${f}` })));

test("each scene is looked for in its own world's folder", { skip: !have && "no game-assets/data" }, () => {
  for (const { w, f } of scenes()) assert.equal(sceneWorld(f.slice(0, -4)), w, f);
});

test("every sequence of every world plays through to its end, and skipped ends at once", { skip: !have && "no game-assets/data" }, () => {
  for (const { f, path } of scenes()) {
    const src = new TextDecoder("latin1").decode(readFileSync(path));
    const log: string[] = [];
    const seq = new Sequencer(src, fakeHost(log), "g1");
    let t = 0;
    while (!seq.tick(0.1) && t < 6000) t++;
    assert.ok(t < 6000, `${f} never ends`);
    if (/^[+-]?\s*(do_text|do_elf text)/m.test(src)) assert.ok(log.some((l) => l.startsWith("say")), `${f} said nothing`);
    const skipped = new Sequencer(src, fakeHost([]), "g1");
    skipped.tick(0.1);
    skipped.skip();
    assert.ok(skipped.tick(0.1), `${f} skipped`);
  }
});

test("the opening (urw_3): the camera moves, the elf speaks, the gnomes walk", { skip: !have && "no game-assets/data" }, () => {
  const src = new TextDecoder("latin1").decode(readFileSync(D + "urw_3.tcl"));
  const log: string[] = [];
  const seq = new Sequencer(src, fakeHost(log), "g1");
  for (let t = 0; t < 6000 && !seq.tick(0.1); t++);
  assert.ok(log.includes("camera"));
  assert.ok(log.some((l) => l.endsWith(" elf")), log.filter((l) => l.startsWith("say")).join());
});

test("Odin's tournament's films find the king and his trumpeters: the king's lines are his, the fanfares theirs", { skip: !have && "no game-assets/data" }, () => {
  // (The original's people on the tribune: obw_wettkampf's Koenig and two Trompeter, the clans' pairs by owner.)
  const people: Record<string, string[]> = { Koenig: ["pKoenig"], Trompeter: ["pTrompeter1", "pTrompeter2"] };
  const clans: Record<number, string[]> = { 1: ["g11", "g12"], 2: ["g21", "g22"], 3: ["g31", "g32"] };
  const nears: string[] = [];
  const host = (log: string[]): CutsceneHost => ({
    ...fakeHost(log),
    find: (cls, near, _range, limit, owner) => {
      if (cls === "Koenig") nears.push(near.join(" "));
      const keys = cls === "Zwerg" ? (owner !== undefined ? clans[owner] ?? [] : []) : people[cls] ?? [];
      return keys.slice(0, limit === 1e9 ? keys.length : limit).map((key) => ({ key, pos: [139, 29.6, 5.8] as [number, number, number] }));
    },
    cast: () => true,
    anim: (k, clip) => (log.push(`anim ${k} ${clip}`), 1),
  });
  const play = (name: string, first: string[]) => {
    const log: string[] = [];
    const seq = new Sequencer(new TextDecoder("latin1").decode(readFileSync(`${S}Oberwelt/${name}.tcl`)), host(log), first);
    for (let t = 0; t < 6000 && !seq.tick(0.1); t++);
    return log;
  };
  // tourn_2100: the four judged (preset_actors) 0 to 3, the king 4, the clans' pairs 5 to 10, the trumpeters 11, 12.
  const opening = play("tourn_2100", ["g1", "g2", "g3", "g4"]);
  for (const line of ["2100a", "2100d", "2100j", "2100p"]) assert.ok(opening.includes(`say ${line} pKoenig`), `${line}: ${opening.filter((l) => l.startsWith(`say ${line}`))}`);
  assert.ok(opening.includes("say 2100k g22") && opening.includes("say 2100l g21"), opening.filter((l) => l.startsWith("say 2100k") || l.startsWith("say 2100l")).join());
  assert.ok(opening.includes("anim pTrompeter1 fanfare") && opening.includes("anim pTrompeter2 fanfare"));
  // tourn_2150: the chaser, the Knocker, then the king found at the tribune (actor 2, his lines), the trumpeters 3, 4.
  const end = play("tourn_2150", ["g1"]);
  assert.ok(end.includes("say 2150aa pKoenig") && end.includes("say 2150ab pKoenig"), end.filter((l) => l.startsWith("say")).join());
  assert.ok(end.includes("anim pTrompeter1 fanfare") && end.includes("anim pTrompeter2 fanfare"));
  // (Its `find Koenig 30 1 any TribuenePos` looks at the tribune, at the height the scene set: `sety TribuenePos 30.5`.)
  assert.ok(nears.some((n) => n.split(" ")[1] === "30.5"), nears.join(" | "));
});

test("a marker file with its labels one take late is read by the table (the Polish Clip_6a)", async () => {
  const { parseMarkers, relabelled } = await import("../src/view/story.ts");
  const src = "soundfile clip0006.mp3\n\nAber 31.6 35.1 0 0\nNichts 36.1 37.7 0 0\nHaha 38.7 47.6 0 0\nVor 48.6 50.5 0 0\n";
  const m = parseMarkers(relabelled(src, { Haha: "Nichts", Vor: "Haha" })).marks;
  assert.deepEqual(m.get("Haha"), [36.1, 37.7]);
  assert.deepEqual(m.get("Vor"), [38.7, 47.6]);
  assert.deepEqual(m.get("Aber"), [31.6, 35.1]);
  assert.equal(parseMarkers(relabelled(src, undefined)).marks.get("Haha")?.[0], 38.7);
});

test("a line's every command runs: fenris_144a's trolls turn into things, Tcl's variables, loops and catch", () => {
  const log: string[] = [];
  const shown = new Map<string, boolean>();
  const host: CutsceneHost = {
    ...fakeHost(log),
    show: (k, on) => void shown.set(k, on),
    beam: (k, to) => void log.push(`beam ${k} ${to.join(" ")}`),
    shake: (...v) => void log.push(`shake ${v.join(" ")}`),
    turn: (k, a) => (log.push(`turn ${k} ${a}`), 0.4),
    yaw: () => 1.25,
  };
  const src = [
    "sq_object summon Troll_Blume TrollSource",
    "sq_pen set P_Start {3 4 5}",
    "create_particlesource 33 [parse_pos TriggerPos] { 0 -0.1 0} 5 0.5; set_visibility [Object 0] 1; set_visibility [Actor 1] 0",
    "global P_Start;set_pos [Object 0] $P_Start",
    "global richtung;set richtung [get_roty [Actor 0]]",
    "global richtung;set_roty [Actor 0] $richtung",
    "global actors; for {set i 0} {$i<[llength $actors]} {incr i} {log $i; set_roty [lindex $actors $i] $i}",
    "foreach t {a b} {set last $t}",
    "set_roty [Actor 0] [string map {a 7 b 8} $last]",
    "catch {set_roty [Actor 0] $nobody}; set_roty [Actor 1] 0.5",
    "if {$last == \"b\"} {sq_screenvibe kawumm} else {sq_screenvibe ring}",
  ].join("\n");
  const seq = new Sequencer(src, host, ["g1", "g2"]);
  for (let t = 0; t < 100 && !seq.tick(0.1); t++);
  assert.equal(shown.get("o0"), true);
  assert.equal(shown.get("g2"), false);
  assert.ok(log.includes("beam o0 3 4 5"), log.join(" | "));
  assert.ok(log.includes("turn g1 1.25"), log.join(" | "));
  assert.ok(log.includes("turn g1 0") && log.includes("turn g2 1"), log.join(" | "));
  assert.ok(log.includes("turn g1 8"), log.join(" | "));
  assert.ok(log.includes("turn g2 0.5"), log.join(" | "));
  assert.ok(log.includes("shake 0 0.15 0.1 0.16 100 0.21 114"), log.join(" | "));
});

test("start_004's dancer: a gender drawn, the cap of that gender summoned", () => {
  const summoned: string[] = [];
  const info: Record<string, string>[] = [];
  const host: CutsceneHost = { ...fakeHost([]), summon: (cls) => void summoned.push(cls), info: (_k, i) => void info.push(i) };
  const seq = new Sequencer(
    [
      "sq_pen set P_Start {1 2 3}",
      "sq_object summon Zwerg P_Start",
      'global dancergen;call_method [Object 0] Editor_Set_Info [list {name Fred} "gender [set dancergen [lindex {male female} [irandom 2]]]"]',
      "global dancergen;sq_object summon Dummy_Muetze_holz_[string map {female b male a} $dancergen] P_Start",
    ].join("\n"),
    host,
    null,
  );
  for (let t = 0; t < 100 && !seq.tick(0.1); t++);
  assert.equal(info.length, 1);
  assert.ok(info[0].gender === "male" || info[0].gender === "female", JSON.stringify(info));
  assert.equal(summoned[1], `Dummy_Muetze_holz_${info[0].gender === "female" ? "b" : "a"}`);
});

test("where a scene leaves the camera: back by default, its own last view after sq_camera get, a place it names", () => {
  const after = (lines: string[]) => {
    const seq = new Sequencer(lines.join("\n"), { ...fakeHost([]), view: (target) => (target ? "10 20 1.5 -0.2 0" : "1 2 1 0 0") }, "g1");
    for (let t = 0; t < 100 && !seq.tick(0.1); t++);
    return seq.viewAfter();
  };
  assert.equal(after(["sq_camera fix 0"]), undefined);
  assert.equal(after(["sq_camera fix 0", "+sq_camera get"]), "10 20 1.5 -0.2 0");
  assert.equal(after(["sq_camera getold"]), "1 2 1 0 0");
  assert.equal(after(["sq_camera clear"]), "");
  assert.equal(after(["global viewpos; set viewpos {181.5 29 1.2 -0.2 0.1}"]), "181.5 29 1.2 -0.2 0.1");
});

test("particle sources: a thing's slot set up, switched and freed; sources that run a while; a skip sets up only its + ones", () => {
  const log: string[] = [];
  const host: CutsceneHost = {
    ...fakeHost(log),
    particle: (type, at, dir, num, secs) => void log.push(`stream ${type} ${at.join(" ")} ${dir.join(" ")} ${num} ${secs}`),
    source: (key, slot, src) => void log.push(src ? `source ${key} ${slot} ${JSON.stringify(src)}` : `free ${key} ${slot}`),
    sourceOn: (key, slot, on) => void log.push(`on ${key} ${slot} ${on}`),
  };
  const play = (lines: string[], skip = false) => {
    log.length = 0;
    const seq = new Sequencer(lines.join("\n"), host, "g1");
    seq.tick(0.1);
    if (skip) seq.skip();
    for (let t = 0; t < 200 && !seq.tick(0.1); t++);
    return [...log];
  };
  const src = (o: object) => JSON.stringify({ type: 0, off: [0, 0, 0], dir: [0, 0, 0], most: 0, rate: 0, fog: false, link: -1, radius: 0, body: false, part: -1, ...o });
  assert.deepEqual(
    play([
      "sq_pen set P {1 2 3}",
      // Tut_1100's crash at the gnome's right hand (link 0); fenris_300a's troll (no radius) and Fenris's hair (his body's
      // second mesh); the Brains' machine's sparks (`this`, link 8, radius 3); the scenes' short bursts.
      "change_particlesource [Actor 0] 0 8 {-0.5 -0.5 2} {0 -0.4 0} 255 16 0 0 0 0",
      "set_particlesource [Actor 0] 0 1",
      "change_particlesource [Actor 0] 1 35 {0 0 0} {0.8 -0.2 -0.32} 2048 6 0 13",
      "change_particlesource [Actor 0] 21 35 {0 0 0} {0 0 0} 2048 32 0 2 0 1 1",
      "+change_particlesource [get_ref this] 11 12 { 0 0 0 } { 0.03 -0.04 0.1 } 100 1 0 8 3",
      "do_particle create 9 P {0.01 -0.1 0} 15",
      "do_particle create 14 P {0 -0.1 0} 3",
      "create_particlesource 33 [parse_pos P] { 0 -0.1 0} 5 0.5",
      "set_particlesource [Actor 0] 0 0",
      "free_particlesource [Actor 0] 1 1",
    ]),
    [
      `source g1 0 ${src({ type: 8, off: [-0.5, -0.5, 2], dir: [0, -0.4, 0], most: 255, rate: 16, link: 0 })}`,
      "on g1 0 true",
      `source g1 1 ${src({ type: 35, dir: [0.8, -0.2, -0.32], most: 2048, rate: 6, link: 13 })}`,
      `source g1 21 ${src({ type: 35, most: 2048, rate: 32, link: 2, body: true, part: 1 })}`,
      `source this 11 ${src({ type: 12, dir: [0.03, -0.04, 0.1], most: 100, rate: 1, link: 8, radius: 3 })}`,
      "stream 9 1 2 3 0.01 -0.1 0 15 5",
      "stream 14 1 2 3 0 -0.1 0 3 5",
      "stream 33 1 2 3 0 -0.1 0 5 0.5",
      "on g1 0 false",
      "free g1 1",
    ],
  );
  // Skipped: what it leaves on things after it is set up all the same (brains_hebel_b_148's `+` lines), nothing else.
  const skipped = play(["do_wait time 5", "change_particlesource [Actor 0] 2 6 {0 0 0} {0 0 0} 10 1", "+change_particlesource [Actor 0] 3 6 {0 0 0} {0 0 0} 10 1", "+set_particlesource [Actor 0] 3 1", "sq_pen set P {1 2 3}", "do_particle create 9 P {0 0 0} 15"], true);
  assert.deepEqual(skipped, [`source g1 3 ${src({ type: 6, most: 10, rate: 1 })}`, "on g1 3 true"]);
});

test("what a scene summons where is told before it plays (its pens as its lines leave them); a summoned building packs into its box", () => {
  const log: string[] = [];
  const host: CutsceneHost = {
    ...fakeHost(log),
    summon: (cls, at, name) => void log.push(`summon ${cls} ${at.join(" ")} ${name}`),
    pack: (key, packed) => void log.push(`pack ${key} ${packed}`),
  };
  // urw_3's: the fireplace set down at DropPos and packed, the elf's ring at Ring1Pos; fenris_131a's stone at its trigger.
  const lines = [
    "+sq_pen set Lagerplatz TriggerPos",
    "+sq_pen move Lagerplatz {-3 0 -2}",
    "+sq_pen set Ring1Pos Lagerplatz",
    "+sq_pen move Ring1Pos {-1.9 -0.5 2}",
    "+sq_pen set DropPos Lagerplatz",
    "+sq_pen move DropPos {0.5 -0.5 1}",
    "sq_object summon Stein",
    "do_wait time 1",
    "+sq_object summon Feuerstelle DropPos",
    "+call_method [Object 1] packtobox",
    "do_wait time 1",
    "sq_pen move DropPos {1 0 0}",
    "+sq_object summon Ring_Der_Luft Ring1Pos",
  ];
  const seq = new Sequencer(lines.join("\n"), host, "g1");
  assert.deepEqual(seq.summons(), [
    { cls: "Stein", at: [10, 5, 10] },
    { cls: "Feuerstelle", at: [7.5, 4.5, 9] },
    { cls: "Ring_Der_Luft", at: [5.1, 4.5, 10] },
  ]);
  // (Told without playing a line: its pens are its own again when it plays.)
  assert.deepEqual(log, []);
  for (let t = 0; t < 50 && !seq.tick(0.1); t++);
  assert.deepEqual(log, ["summon Stein 10 5 10 o0", "summon Feuerstelle 7.5 4.5 9 o1", "pack o1 true", "summon Ring_Der_Luft 5.1 4.5 10 o2"]);
});

test("the summoned list as the original keeps it: one deleted leaves it, so the numbers after it move up (start_002's Hand of God)", () => {
  const log: string[] = [];
  const host: CutsceneHost = {
    ...fakeHost(log),
    summon: (cls, _at, name) => void log.push(`summon ${cls} ${name}`),
    remove: (name) => void log.push(`remove ${name}`),
    turn: (key) => (log.push(`turn ${key}`), 0.4),
  };
  const lines = [
    "sq_pen set P1 {1 2 3}",
    "sq_pen set P2 {2 2 3}",
    "sq_pen set Odin2 {3 2 3}",
    "sq_object summon Troll P1",
    "sq_object summon Troll P2",
    "sq_object delete 0",
    "sq_object summon Hamster P1",
    // (The hamster: the trolls' first is gone, so it is number 1.)
    "sq_object delete 1",
    "sq_object summon Troll P1",
    "sq_object summon Hand_Gottes Odin2",
    "set_roty [Object 2] 0.6",
    "sq_object delete {1 ...}",
    "sq_object delete {0}",
  ];
  const seq = new Sequencer(lines.join("\n"), host, "g1");
  for (let t = 0; t < 50 && !seq.tick(0.1); t++);
  assert.deepEqual(log, ["summon Troll o0", "summon Troll o1", "remove o0", "summon Hamster o2", "remove o2", "summon Troll o3", "summon Hand_Gottes o4", "turn o4", "remove o3", "remove o4", "remove o1"]);
});

test("an action takes the place of the one running (the engine's `action`): a walk turned from, waited at or talked over stops, and the scene waits for the new one only", () => {
  // urw_3: the three sent off to WiggleEnde are turned to the camera 2.5 s into their walk (`do_action rotate front 0`);
  // they had walked on sideways to its end, the scene waiting for it (2026-12-03).
  const log: string[] = [];
  const host: CutsceneHost = {
    ...fakeHost(log),
    walk: (k) => (log.push(`walk ${k}`), 10),
    turn: (k, _a, keep) => (log.push(`turn ${k}${keep ? " keep" : ""}`), 0.4),
    halt: (k) => void log.push(`halt ${k}`),
  };
  const play = (src: string) => {
    log.length = 0;
    const seq = new Sequencer(src, host, "g1");
    let t = 0;
    while (!seq.tick(0.1) && t < 400) t++;
    return t / 10;
  };
  assert.ok(play("do_action walk {20 5 10} 0\ndo_wait time 1\ndo_action rotate front 0\nsq_wait 0\ndo_wait time 0\n") < 3, "the scene waited for the walk the turn broke off");
  assert.ok(play("do_action walk {20 5 10} 0\ndo_wait time 1\ndo_action wait 0.5 0\nsq_wait 0\ndo_wait time 0\n") < 3, "the scene waited for the walk the wait broke off");
  assert.ok(log.includes("halt g1"), log.join(" | "));
  // sq_actor setrot is set_roty alone (sequencer.tcl): no halt, and toward a place too (the start screen's P_M2).
  play("sq_pen set P_M2 {14 5 10}\nsq_actor setrot 0 P_M2\ndo_wait time 0.1\n");
  assert.deepEqual(log.filter((l) => /^(turn|halt)/.test(l)), ["turn g1 keep"]);
});

test("sq_camera follow keeps the camera on its actor until a fix, a move, stop or the scene's end (set_camerafollow), and do_wait camera waits while it is over 4 tiles off", () => {
  // clip_008 (the fairies' first scene): `sq_camera follow 0 0.9`, then the gnome walks nine seconds; until 2026-12-03
  // the camera glided once to where it stood and the gnome walked out of the picture.
  const log: string[] = [];
  let gap = 10;
  const host: CutsceneHost = {
    ...fakeHost(log),
    follow: (k, zoom) => void log.push(k === null ? "follow off" : `follow ${k} ${zoom}`),
    // (The camera closes in a tile a tick while it follows.)
    cameraBusy: () => log.at(-1)?.startsWith("follow g") === true && (gap -= 1) > 4,
  };
  const seq = new Sequencer("sq_camera follow 0 0.9 0.1\ndo_wait camera\nsq_camera fix 0 1.2\nsq_camera follow 0 1.1\nsq_camera stop\ndo_wait time 0\n", host, "g1");
  let t = 0;
  while (!seq.tick(0.1) && t < 100) t++;
  assert.deepEqual(log.filter((l) => /^(follow|camera)/.test(l)), ["follow g1 0.9", "follow off", "camera", "follow g1 1.1", "follow off"]);
  assert.ok(gap <= 4, "do_wait camera went on while the camera was far off");
});

test("set_anim as the engine sets it: the thing it names (found by class, by its path) into the cast, at its frame and mode; a turn by set_roty keeps the clip", () => {
  const log: string[] = [];
  const cast: string[] = [];
  const host: CutsceneHost = {
    ...fakeHost(log),
    // The metal gate and the hermit as the view finds them (jungle3d castFind: the state's things w..., people p...).
    find: (cls) => (cls === "Riesentor" ? [{ key: "wgate", pos: [20, 5, 15] }] : cls === "Einsiedler" ? [{ key: "pEinsiedler:1:50", pos: [11, 5, 10] }] : cls === "Zwerg" ? [{ key: "g2", pos: [12, 5, 10] }] : []),
    cast: (k) => (cast.push(k), true),
    anim: (key, clip, how) => (log.push(`anim ${key} ${clip}${how ? ` ${how.frame} ${how.mode}` : ""}`), 1),
    turn: (key, roty, keep) => (log.push(`turn ${key} ${roty}${keep ? " keep" : ""}`), 0.4),
  };
  const lines = [
    // Urw_040_b: the gate sheds its ivy, then opens, each played once and held (mode 1).
    "set_anim [Getobjref Riesentor 0] riesentor.efeu 0 1",
    "do_wait time 1",
    "+set_anim [Getobjref Riesentor 0] riesentor.oeffnen 0 1",
    // urw_22: the hermit, by his path, sits looped (2); urw_23a turns him on his sofa (set_roty: his loop goes on).
    "+set_anim /obj/Einsiedler mann.sitzen_sofa_loop 0 2",
    "+set_roty /obj/Einsiedler 5.4",
    // A gnome's applause held still at its sixth frame (mode 0); the rotate action ends what it plays.
    "set_anim [Actor 0] mann.applaudieren 6 0",
    "do_action rotate front 0",
  ];
  const seq = new Sequencer(lines.join("\n"), host, "g1");
  for (let t = 0; t < 50 && !seq.tick(0.1); t++);
  assert.deepEqual(log.filter((l) => l.startsWith("anim") || l.startsWith("turn")), [
    "anim wgate riesentor.efeu 0 1",
    "anim wgate riesentor.oeffnen 0 1",
    "anim pEinsiedler:1:50 mann.sitzen_sofa_loop 0 2",
    "turn pEinsiedler:1:50 5.4 keep",
    "anim g1 mann.applaudieren 6 0",
    "turn g1 0",
  ]);
  assert.deepEqual([...new Set(cast)].filter((k) => k !== "g1"), ["wgate", "pEinsiedler:1:50"]);
});

test("what a scene changes of the state's things by their methods is told before it plays, each in its order; the lines tell it again as they come", () => {
  const log: string[] = [];
  const host: CutsceneHost = {
    ...fakeHost(log),
    find: (cls) => (cls === "Schwefelbruecke" ? [{ key: "wbridge", pos: [54.5, 14.5, 16.21] }] : []),
    call: (key, method) => void log.push(`call ${key} ${method}`),
  };
  // swf_704: mended at its start "only to test the whole", fallen at its end.
  const lines = [
    "+set_anim [Getobjref Schwefelbruecke] swf_bruecke.ganz 0 0",
    "+call_method [Getobjref Schwefelbruecke] set_repaired",
    "do_wait time 1",
    "+set_anim [Getobjref Schwefelbruecke] swf_bruecke.einsturz 149 1",
    "+call_method [Getobjref Schwefelbruecke] set_destroyed",
    "call_method [Getobjref Schwefelbruecke] walkpos {1 2 3}",
  ];
  const seq = new Sequencer(lines.join("\n"), host, "g1");
  assert.deepEqual(seq.calls(), [{ key: "wbridge", method: "set_repaired" }, { key: "wbridge", method: "set_destroyed" }]);
  assert.deepEqual(seq.animObjects(), ["swf_bruecke"]);
  for (let t = 0; t < 50 && !seq.tick(0.1); t++);
  assert.deepEqual(log.filter((l) => l.startsWith("call")), ["call wbridge set_repaired", "call wbridge set_destroyed"]);
});

test("set_textureanimation: a submesh of a thing of the cast in frames of its list, with the engine's start and mode; run on a skip too", () => {
  const run = (skip: boolean) => {
    const log: string[] = [];
    const host: CutsceneHost = {
      ...fakeHost(log),
      find: (cls) => (cls === "Drache" ? [{ key: "c7", pos: [20, 5, 15] }] : []),
      cast: () => true,
      texture: (key, sub, frames, start, mode) => void log.push(`tex ${key} ${sub} ${frames.join(",")} ${start} ${mode}`),
    };
    const lines = [
      "+sq_actor find Drache",
      "do_wait time 1",
      // swf_116: the dragon wounded on both her submeshes (no start or mode: the engine's 0 and 2).
      "set_textureanimation [Actor 1] 0 2",
      "set_textureanimation [Actor 1] 1 2",
      // lav_450: a robe, start and mode given; transport.tcl's braces; a list of frames.
      "set_textureanimation [Actor 0]  1 18 0 0",
      "set_textureanimation [Actor 0] 0 {1} 0 0",
      "set_textureanimation [Actor 0] 4 {9 9 0} 1 1",
    ];
    const seq = new Sequencer(lines.join("\n"), host, "g1");
    if (skip) seq.skip();
    for (let t = 0; t < 50 && !seq.tick(0.1); t++);
    return log.filter((l) => l.startsWith("tex"));
  };
  const want = ["tex c7 0 2 0 2", "tex c7 1 2 0 2", "tex g1 1 18 0 0", "tex g1 0 1 0 0", "tex g1 4 9,9,0 1 1"];
  assert.deepEqual(run(false), want);
  assert.deepEqual(run(true), want);
});

test("set_vel and set_physic reach the cast by its keys (a list too, the engine's two-number form); a thing let go is dropped where its holder's hand was", () => {
  const run = (skip: boolean) => {
    const log: string[] = [];
    const host: CutsceneHost = {
      ...fakeHost(log),
      vel: (key, v) => void log.push(`vel ${key} ${v.join(" ")}`),
      physic: (key, on) => void log.push(`phys ${key} ${on}`),
      drop: (key, holder) => void log.push(`drop ${key} ${holder}`),
    };
    const lines = [
      "+sq_actor find Zwerg",
      "+sq_object summon Bier TriggerPos",
      "do_wait time 1",
      // Brains_139_Betreten's moonwalk; fenris_200a's spaced braces; The engine's other forms.
      "set_vel [Actor 0] {-0.5 0 0.0}",
      "set_vel [Actor 0] { 4 0 0 }",
      "set_vel [Actor 0] 1 2 3",
      "set_vel [Actor 0] 1 2",
      "+set_vel [Actor 0] {0 0 0}",
      // lav_450's lamp held up; unq_ende's brewery by obj_query's list.
      "set_physic [Object 0] 0",
      "set_physic [list [Object 0]] 1",
      "link_obj [Object 0] [Actor 0] 0",
      "link_obj [Object 0]",
    ];
    const seq = new Sequencer(lines.join("\n"), host, "g1");
    if (skip) seq.skip();
    for (let t = 0; t < 50 && !seq.tick(0.1); t++);
    return log.filter((l) => /^(vel|phys|drop) /.test(l));
  };
  // (Actor 0 is the scene's own gnome, g1.)
  const want = ["vel g1 -0.5 0 0", "vel g1 4 0 0", "vel g1 1 2 3", "vel g1 1 2 14", "vel g1 0 0 0", "phys o0 false", "phys o0 true", "drop o0 g1"];
  assert.deepEqual(run(false), want);
  assert.deepEqual(run(true), want);
});

test("do_tooltakeout / do_toolputaway: a gnome's tool out between its two clips, busy through both; put away only when out; skipped, at once", () => {
  const run = (skip: boolean) => {
    const log: string[] = [];
    const host: CutsceneHost = {
      ...fakeHost(log),
      anim: (key, clip) => (log.push(`anim ${key} ${clip}`), 1),
      hold: (key, cls) => void log.push(`hold ${key} ${cls}`),
    };
    const lines = [
      "+sq_actor find Zwerg",
      // urw_3: two of the opening's gnomes take out their pickaxes, then put them away; one with none puts nothing away.
      "do_toolputaway 0",
      "do_tooltakeout Spitzhacke 1",
      "sq_wait 1",
      "do_wait",
      "log after",
      "do_toolputaway 1",
      "sq_wait 1",
      "do_wait",
    ];
    const seq = new Sequencer(lines.join("\n"), host, "g1");
    if (skip) seq.skip();
    for (let t = 0; t < 80 && !seq.tick(0.1); t++);
    return log.filter((l) => /^(anim|hold) /.test(l));
  };
  assert.deepEqual(run(false), ["anim g2 tooltakeout_a", "hold g2 Spitzhacke", "anim g2 tooltakeout_b", "anim g2 toolputaway_a", "hold g2 null", "anim g2 toolputaway_b"]);
  assert.deepEqual(run(true), ["hold g2 Spitzhacke", "hold g2 null"]);
});

test("lightning and laserbeam: from, to, the way out, then the seconds and the colour (the engine's order); not on a skip unless forced", () => {
  const run = (skip: boolean) => {
    const log: string[] = [];
    const host: CutsceneHost = {
      ...fakeHost(log),
      fxBeam: (kind, from, to, dir, secs, rgb) => void log.push(`${kind} ${from.join(" ")} > ${to.join(" ")} ${dir.join(" ")} ${secs} ${rgb.join(" ")}`),
      fxBeamsOff: (kind) => void log.push(`off ${kind}`),
    };
    const lines = [
      "sq_pen set Blitz1 {1 2 3}",
      "sq_pen set Blitz2 {4 5 6}",
      // unq_ende's red one; riesenelfe_460a's forced one, its way out by vector_sub of two pens; kri_144's laser.
      "lightning [parse_pos Blitz1] [parse_pos Blitz2] {0.2 0 0} 1.0 1 0 0",
      "+lightning [parse_pos Blitz1] [parse_pos Blitz2] [vector_sub Blitz2 Blitz1 ] 0.3 0.1 0.2 0.8",
      "laserbeam [parse_pos Blitz1] [parse_pos Blitz2] {0 0 0} 18 0 0 1",
      "delete_laserbeams",
    ];
    const seq = new Sequencer(lines.join("\n"), host, "g1");
    if (skip) seq.skip();
    for (let t = 0; t < 20 && !seq.tick(0.1); t++);
    return log.filter((l) => /^(lightning|laserbeam|off) /.test(l));
  };
  assert.deepEqual(run(false), [
    "lightning 1 2 3 > 4 5 6 0.2 0 0 1 1 0 0",
    "lightning 1 2 3 > 4 5 6 3 3 3 0.3 0.1 0.2 0.8",
    "laserbeam 1 2 3 > 4 5 6 0 0 0 18 0 0 1",
    "off laserbeam",
  ]);
  assert.deepEqual(run(true), ["lightning 1 2 3 > 4 5 6 3 3 3 0.3 0.1 0.2 0.8", "off laserbeam"]);
});

test("change_light and set_light: the thing, the offset, the radius (0.1 at least) and the colour; on a skip too", () => {
  const run = (skip: boolean) => {
    const log: string[] = [];
    const host: CutsceneHost = {
      ...fakeHost(log),
      find: (cls) => (cls === "Feuerstelle" ? [{ key: "b7", pos: [3, 4, 10] }] : cls === "Zwerg" ? [{ key: "g2", pos: [12, 5, 10] }] : []),
      light: (key, off, r, rgb) => void log.push(`light ${key} ${off.join(" ")} ${r} ${rgb.join(" ")}`),
      lightOn: (key, on) => void log.push(`light ${key} ${on ? "on" : "off"}`),
    };
    // gameover.tcl's campfire: its light flickers, then dies down with its fire.
    const lines = [
      "change_light [Getobjref Feuerstelle] {0 -0.5 0} 3 {1 0.9 0.7}",
      "do_wait time 0.1",
      "change_light [Getobjref Feuerstelle] {0 -0.5 0} 0.05 {0.3 0.1 0.0}",
      "set_light [Getobjref Feuerstelle] 0",
    ];
    const seq = new Sequencer(lines.join("\n"), host, "g1");
    if (skip) seq.skip();
    for (let t = 0; t < 20 && !seq.tick(0.1); t++);
    return log.filter((l) => l.startsWith("light "));
  };
  const all = ["light b7 0 -0.5 0 3 1 0.9 0.7", "light b7 0 -0.5 0 0.1 0.3 0.1 0", "light b7 off"];
  assert.deepEqual(run(false), all);
  assert.deepEqual(run(true), all);
});
