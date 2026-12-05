// The music the story leaves (jungle/music.ts): its table against the original's scripts and themes, what a scene, a
// thing and a sound marker trigger leave in the game, the markers gone with the rows past a gate, and the fights'
// themes (genericfight.tcl fight_music_handling). And the cutscene player hands a scene's music lines to the view's
// manager as they come, on a skip too (view/cutscene.ts).
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { test } from "node:test";
import { TICKS_PER_S } from "../src/jungle/data.ts";
import { CLAN_FIGHT, MADE_MUSIC, NEAR_MUSIC, SEQ_MUSIC, WORLD_THEME, ZONE_FIGHT, fightTheme, mapMusic, sceneMusic } from "../src/jungle/music.ts";
import { rules } from "../src/jungle/rules.ts";
import { type State, addCreature, addGnome, at, clanOf, placeObjects } from "../src/jungle/state.ts";
import { type CutsceneHost, Sequencer } from "../src/view/cutscene.ts";

const A = new URL("../../../game-assets/", import.meta.url).pathname;
const have = existsSync(A + "sound/music/themes.json") && existsSync(A + "data/Scripts/sequences");
const FLOOR = 10;
const scene = () => rules.create(rules.scenes!.find((x) => x.id === "item:Stein")!.setup as never) as State;

test("every theme the game names is one of adaptiveinit.tcl's, its files imported", { skip: !have && "no game-assets" }, () => {
  const themes = JSON.parse(readFileSync(A + "sound/music/themes.json", "utf8")) as Record<string, { intro: string | null; fight: string | null; standard: string[] }>;
  const named = [
    ...Object.values(SEQ_MUSIC).flatMap((m) => [m.primary, ...(m.marks ?? []).map((x) => x[0])]),
    ...Object.values(MADE_MUSIC).map((x) => x[0]),
    ...Object.values(NEAR_MUSIC).flatMap((n) => n.marks.map((x) => x[0])),
    ...Object.values(WORLD_THEME),
    ...Object.values(CLAN_FIGHT),
    ...Object.values(ZONE_FIGHT),
    "atmooberwelt",
    "menue",
  ].filter((x): x is string => !!x);
  for (const t of named) assert.ok(themes[t], `${t}: no such theme`);
  // (s470's stream is a voiced clip by its data path, in the German and Polish installers' languages.)
  for (const [t, v] of Object.entries(themes)) for (const f of [v.intro, v.fight, ...v.standard]) if (f && !f.includes("/")) assert.ok(existsSync(A + "sound/music/" + f), `${t}: ${f} not imported`);
  assert.equal(Object.keys(themes).length, 72);
});

test("each sequence's entry is what its script's music lines leave: the primary after it and its markers' themes", { skip: !have && "no game-assets" }, () => {
  const themes = JSON.parse(readFileSync(A + "sound/music/themes.json", "utf8")) as Record<string, unknown>;
  const root = A + "data/Scripts/sequences/";
  // What a script leaves: its last `changethemenow` or `primary` of a theme the manager knows (the engine,
  // The engine), its `marker` lines' themes less those its `delmarker` takes back at the same place.
  const leaves = (src: string) => {
    let primary: string | undefined;
    const marks: string[] = [];
    for (const raw of src.split(/\r?\n/)) {
      const l = raw.trim().replace(/^[+-]/, "").trim();
      const m = /^adaptive_sound\s+(\w+)\s*(\S*)/.exec(l);
      if (!m) continue;
      if ((m[1] === "changethemenow" || m[1] === "primary") && themes[m[2]]) primary = m[2];
      else if (m[1] === "marker") marks.push(m[2]);
      else if (m[1] === "delmarker" && /\[get_pos this\]/.test(l)) marks.splice(marks.length - 1, 1);
    }
    return { primary, marks: marks.sort() };
  };
  // Where ours differs on purpose: lav_170b's marker names a pen it never sets (parse_pos finds none, no marker);
  // Tut_1100's waits for the tutorial (its signpost's place).
  const NONE = new Set(["lav_170b", "tut_1100"]);
  const seen = new Set<string>();
  for (const d of readdirSync(root).filter((x) => statSync(root + x).isDirectory()))
    for (const f of readdirSync(root + d).filter((x) => x.toLowerCase().endsWith(".tcl"))) {
      const name = f.slice(0, -4).toLowerCase();
      const want = leaves(readFileSync(root + d + "/" + f, "latin1"));
      const entry = SEQ_MUSIC[name];
      seen.add(name);
      if (!want.primary && !want.marks.length) {
        assert.ok(!entry, `${name}: an entry, but its script leaves nothing`);
        continue;
      }
      if (NONE.has(name)) {
        assert.ok(!entry?.marks?.length, `${name}: markers`);
        continue;
      }
      assert.ok(entry, `${name}: no entry (it leaves ${JSON.stringify(want)})`);
      assert.equal(entry.primary, want.primary, `${name}: the primary`);
      assert.deepEqual((entry.marks ?? []).map((x) => x[0]).sort(), want.marks, `${name}: the markers`);
    }
  for (const k of Object.keys(SEQ_MUSIC)) assert.ok(seen.has(k), `${k}: no such script`);
});

test("a scene leaves its music at its trigger, never twice (Swf_095: the Knockers' seven markers)", () => {
  const s = scene();
  sceneMusic(s, "Swf_095", at(s, 20, FLOOR));
  assert.equal(s.story.primary, "knockers");
  const k = () => (s.story.music ?? []).filter((m) => m.theme === "knockers");
  assert.equal(k().length, 7);
  // music5: TriggerPos + (144, 50), 51.
  assert.ok(k().some((m) => m.x === 20.5 + 144 && m.y === FLOOR + 0.5 + 50 && m.r === 51), JSON.stringify(k()));
  sceneMusic(s, "swf_095", at(s, 20, FLOOR));
  assert.equal(k().length, 7, "set twice");
  // One that only changes the theme for a piece (fenris_43a: changetheme) leaves nothing.
  sceneMusic(s, "fenris_43a", at(s, 20, FLOOR));
  assert.equal(s.story.primary, "knockers");
});

test("the siren and the laser collector set theirs as they are made; kri_144 puts the crystal's at her place and takes the collector's", () => {
  const s = scene();
  placeObjects(s, [{ cls: "Lorelei", x: 40.3, y: FLOOR + 0.5, z: 8, rot: 0 }, { cls: "Lasercollector", x: 52.5, y: FLOOR + 0.5, z: 8, rot: 0 }] as never);
  const of = (t: string) => (s.story.music ?? []).filter((m) => m.theme === t);
  assert.deepEqual(of("sirenen").map((m) => m.r).sort(), [50, 99]);
  sceneMusic(s, "kri_144", at(s, 40, FLOOR));
  assert.equal(s.story.primary, "kristall");
  assert.deepEqual(of("sirenen").map((m) => [m.x, m.r]), [[40.3, 99]], "the collector's taken, hers stays");
  assert.deepEqual(of("kristall").map((m) => [m.x, m.y, m.r]), [[40.3, FLOOR + 0.5, 50]]);
});

test("a sound marker trigger sets its markers once a gnome of the player's comes within its range (the Brains' halls: 5)", () => {
  const s = scene();
  placeObjects(s, [{ cls: "Trigger_soundmarker_brains", x: 36.5, y: FLOOR + 0.5, z: 8, rot: 0 }] as never);
  for (const g of s.gnomes) g.at = at(s, 4, FLOOR);
  for (let k = 0; k < TICKS_PER_S + 1; k++) rules.tick!(s);
  assert.ok(!s.story.music?.some((m) => m.theme === "brains"), "set with nobody near");
  const g = s.gnomes.find((x) => x.owner === 0)!;
  g.at = at(s, 33, FLOOR);
  g.path = [];
  g.job = null;
  for (let k = 0; k < TICKS_PER_S + 1; k++) rules.tick!(s);
  assert.deepEqual((s.story.music ?? []).filter((m) => m.theme === "brains").map((m) => m.r), [20, 50, 90, 90]);
  assert.equal(s.story.soundmarks?.length ?? 0, 0, "the trigger stays");
});

test("past a gate the markers over the map's new top are gone (the engine), the ones under it stay", () => {
  const s = scene();
  s.story.music = [{ theme: "cave", x: 5, y: 2, r: 1000 }, { theme: "metall", x: 5, y: 60, r: 1000 }];
  (s as { growth?: unknown }).growth = { off: s.level.y0 + 30, zoneBottom: -1 };
  mapMusic(s);
  assert.deepEqual(s.story.music.map((m) => m.theme), ["metall"]);
});

test("a fight's theme as genericfight.tcl picks it: Fenris's feet, the fairy's wings, a clan's gnome, a monster by its world", () => {
  const s = scene();
  const g = s.gnomes.find((x) => x.owner === 0)!;
  const fight = (kind: string) => {
    const c = addCreature(s, kind as never, g.at + 2, 0.5);
    g.job = { j: "fight", creature: c.id };
    return fightTheme(s, g);
  };
  assert.equal(fight("Troll"), "trolle");
  assert.equal(fight("FenrisFuss"), "fenris");
  assert.equal(fight("ElfenFluegelB"), "walhalla");
  const knocker = addGnome(s, clanOf(s, 2), g.at + 1, 0.5);
  g.job = { j: "brawl", gnome: knocker.id };
  assert.equal(fightTheme(s, g), "knockers");
  // A monster in the metal world, the crystal world, the lava world (whose case the script wrote "Urwald": none).
  (s as { catalog?: unknown }).catalog = { zones: [{ name: "Metall" }, { name: "Kristall" }, { name: "Lava" }] };
  const zones = (bounds: number[]) => ((s as { growth?: unknown }).growth = { zoneBottom: 0, bounds, off: 0 });
  zones([]);
  assert.equal(fight("Troll"), "metalltrolle");
  zones([0]);
  assert.equal(fight("Troll"), "trollfestung");
  zones([0, 0]);
  assert.equal(fight("Troll"), null);
  // Catching a hamster is no fight.
  const h = addCreature(s, "Hamster", g.at + 1, 0.5);
  g.job = { j: "fight", creature: h.id, catch: true };
  assert.equal(fightTheme(s, g), null);
});

test("the cutscene player hands a scene's music lines to the manager as they come, and runs them on a skip", () => {
  const src = "adaptive_sound changethemenow s139\nadaptive_sound volfact 40\ndo_wait time 3\nadaptive_sound volfact 100\n+adaptive_sound changethemenow brains\n-adaptive_sound primary odin\n";
  const run = (skip: boolean) => {
    const heard: string[] = [];
    const host = { trigger: [10, 5, 10], pos: () => null, cast: () => false, find: () => [], music: (what: string, a: string[]) => void heard.push([what, ...a].join(" ")) } as unknown as CutsceneHost;
    const seq = new Sequencer(src, host, null);
    seq.tick(0.1);
    if (skip) seq.skip();
    for (let t = 0; t < 100 && !seq.tick(0.1); t++);
    return heard;
  };
  assert.deepEqual(run(false), ["changethemenow s139", "volfact 40", "volfact 100", "changethemenow brains", "primary odin"]);
  assert.deepEqual(run(true), ["changethemenow s139", "volfact 40", "volfact 100", "changethemenow brains"], "a `-` line runs only unskipped");
});
