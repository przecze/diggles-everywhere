// The story's fog removers (fog.ts STORY_FOG, fogRemover): the table is the scripts' own, every remover in it is put
// up by the game, and a remover lifts its fog at once. Until 2026-12-04 each world's code wrote its lifts by hand and
// five of the jungle's were never written: the elf's tale over the cave paintings (urw_6a) played in the black (the owner
// 2026-12-03: "black screen for gleipnir movie the one that starts in the middle of cutscene").
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { STORY_FOG, explored, seen } from "../src/jungle/fog.ts";
import { rules } from "../src/jungle/rules.ts";
import { type State, TRIGGERS, at } from "../src/jungle/state.ts";
import { PAINTING, TILE } from "../src/world/level.ts";

const STORY = new URL("../../../game-assets/data/Scripts/classes/story/", import.meta.url).pathname;
const SRC = new URL("../src/jungle/", import.meta.url).pathname;

/** Made by a script, not a template: the game's code puts these up under their name. */
const MADE: Record<string, string> = {
  Trigger_Lava_340: "fenris.ts",
  Trigger_Lava_350: "fenris.ts",
  Trigger_Lava_360: "fenris.ts",
  Trigger_Lava_370: "fenris.ts",
  Trigger_Lava_400a: "fenris.ts",
  Trigger_Lava_400b: "fenris.ts",
  Trigger_Fenris_200a: "lavastory.ts",
  Trigger_Fenris_300a: "lavastory.ts",
  Trigger_Crystal_Lorelei_Vernichtung: "crystal.ts",
  Trigger_Crystal_160_Hol_Einsturz: "rules.ts",
  Brainmaschine: "crystal.ts",
  "Amboss.objaction": "lavastory.ts",
  "Amboss.LavaReady": "lava.ts",
};
/** Never made in the original (no template places them, no script makes them). */
const NEVER: Record<string, string> = {
  // Krake.tcl makes Trigger_swf_121_Ex (an instant trigger without a remover) for swf_121.
  Trigger_swf_121: "Krake.tcl: Trigger_swf_121_Ex",
  Trigger_Fog_Remover_KathedraleBruecke: "no template has it",
};
/** Removers the story's scripts switch on or make elsewhere than at an object: the game has them in other places. */
const ELSEWHERE = new Set(["Trigger_Auftrag_Odin", "Trigger_Tournament"]);

/**
 * The removers a script makes, by the object (`Class`, or `Class.method` for one a method makes): a `set X [new
 * FogRemover]`, put at `[vector_add <its place> {dx dy dz}]` (or at a thing's own place), `fog_remove 0 xr yr`, its
 * `timer_delete` (none: -1). A proc defined twice counts once, as Tcl keeps the second (Trigger_Urw_unq_feen_Tuer).
 */
function scriptRemovers(text: string): Map<string, number[][]> {
  const byProc = new Map<string, number[][]>();
  let cls = "";
  let method = "";
  let proc = "";
  let vars = new Map<string, { at?: [number, number]; entries: number[][] }>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("//") || line.startsWith("#") || line.startsWith(";#")) continue;
    let m: RegExpExecArray | null;
    if ((m = /^def_class\s+(\S+)/.exec(line))) {
      [cls, method, proc] = [m[1], "", ""];
      continue;
    }
    if ((m = /^method\s+(\w+)/.exec(line))) {
      [method, proc] = [m[1], ""];
      vars = new Map();
      continue;
    }
    if ((m = /^proc\s+(\w+)/.exec(line))) {
      proc = m[1];
      vars = new Map();
      // (Defined again: the earlier one is gone.)
      byProc.delete(`${cls}|${method}|${proc}`);
      continue;
    }
    if (/^(obj_init|handle_event)\b/.test(line)) [method, proc] = ["", ""];
    if ((m = /set\s+(\w+)\s+\[new FogRemover\]/.exec(line))) vars.set(m[1], { entries: [] });
    if ((m = /set_pos\s+\$(\w+)\s+\[vector_add\s+(?:\$\w+|\[get_pos \S+\])\s+[{"](-?[\d.]+)\s+(-?[\d.]+)/.exec(line))) {
      const v = vars.get(m[1]);
      if (v) v.at = [Number(m[2]), Number(m[3])];
    } else if ((m = /set_pos\s+\$(\w+)\s+\[get_pos /.exec(line))) {
      const v = vars.get(m[1]);
      if (v) v.at = [0, 0];
    }
    if ((m = /\$(\w+)\s+fog_remove\s+0\s+(-?[\d.]+)\s+(-?[\d.]+)/.exec(line))) {
      const v = vars.get(m[1]);
      if (v?.at) {
        const e = [v.at[0], v.at[1], Number(m[2]), Number(m[3]), -1];
        v.entries.push(e);
        const k = `${cls}|${method}|${proc}`;
        byProc.set(k, [...(byProc.get(k) ?? []), e]);
      }
    }
    if ((m = /\$(\w+)\s+timer_delete\s+(-?\d+)/.exec(line))) for (const e of vars.get(m[1])?.entries ?? []) e[4] = Number(m[2]);
  }
  const out = new Map<string, number[][]>();
  for (const [k, list] of byProc) {
    const [c, meth] = k.split("|");
    const key = meth ? `${c}.${meth}` : c;
    out.set(key, [...(out.get(key) ?? []), ...list]);
  }
  return out;
}

const have = existsSync(STORY + "Trigger_Urwald.tcl");

test("the story's fog removers are the scripts' own, every one of them", { skip: !have && "no game-assets" }, () => {
  const found = new Map<string, number[][]>();
  for (const f of readdirSync(STORY).filter((x) => x.endsWith(".tcl"))) for (const [k, v] of scriptRemovers(readFileSync(STORY + f, "latin1"))) found.set(k, [...(found.get(k) ?? []), ...v]);
  for (const k of ELSEWHERE) found.delete(k);
  assert.deepEqual([...found.keys()].sort(), Object.keys(STORY_FOG).sort(), "the objects that make removers");
  for (const [k, list] of found) assert.deepEqual(STORY_FOG[k].map((e) => [...e]), list, k);
  // The jungle's, which were missing: their numbers as read.
  assert.deepEqual(found.get("Trigger_Gleipnir"), [[10, -1, -20, -20, 30]]);
  assert.deepEqual(found.get("Trigger_Urw_unq_feen_Tuer"), [[-10, 20, 30, 40, 30]], "the second remove_fow stands");
});

test("every remover in the table is put up by the game: its trigger placed, or its maker naming it", () => {
  for (const k of Object.keys(STORY_FOG)) {
    if (k in NEVER) continue;
    if ((TRIGGERS as readonly string[]).includes(k)) continue;
    const file = MADE[k];
    assert.ok(file, `${k}: neither placed nor made`);
    assert.ok(readFileSync(SRC + file, "utf8").includes(`"${k}"`), `${k} not named in ${file}`);
  }
});

const scene = (id: string) => rules.create(rules.scenes!.find((x) => x.id === id)!.setup as never) as State;
const run = (s: State, n: number) => {
  const seqs: string[] = [];
  for (let k = 0; k < n; k++) for (const e of (rules.tick!(s) as { e: string; seq?: string }[]) ?? []) if (e.e === "story" && e.seq) seqs.push(e.seq);
  return seqs;
};

test("the Gleipnir's tale: the cave paintings seen at once, in the rock too; wiped once the tale is over", () => {
  const s = scene("story:urw_6a");
  // The paintings' template off in the rock under the camp (Campaign.tcl: temppos {30 23}; its Info_Pos_Spinne 8, 18.9
  // in it): here at 30, 12 of the 48 by 32 test level, its spot in the rock of row 30.
  const st = { ...PAINTING, x: 30, y: 12 };
  s.level.stamps = [...(s.level.stamps ?? []), st];
  const spot = { cls: "Info_Pos_Spinne", x: st.x + 8, y: st.y + 18.9, z: 15 };
  (s.story.infos ??= []).push(spot);
  const deep = at(s, Math.floor(spot.x), Math.floor(spot.y));
  assert.notEqual(s.tiles[deep], TILE.OPEN, "the paintings are in the rock");
  run(s, 4);
  assert.ok(!explored(s, 0, deep), "black before");
  // (Fifteen minutes in.)
  s.tick = 900 * 10 - 3;
  const seqs = run(s, 8);
  assert.deepEqual(seqs, ["urw_6a"]);
  // At once, before any fog tick: the scene holds the clock from its first tick.
  assert.ok(seen(s, 0, deep), "the paintings in sight with the scene");
  assert.ok(seen(s, 0, at(s, Math.floor(spot.x) + 10 - 15, Math.floor(spot.y) - 1 - 10)), "its whole box, rock or not");
  // The scene on show, the game held: its place stays in sight; over, the box is blank rock in the black.
  const sc = s.scenes!.on.find((x) => x.seq === "urw_6a")!;
  rules.apply!(s, 0, { c: "scene", n: sc.n } as never);
  run(s, 50);
  assert.ok(seen(s, 0, deep), "held: still in sight");
  rules.apply!(s, 0, { c: "sceneEnd", n: sc.n } as never);
  run(s, 10);
  assert.ok(!explored(s, 0, deep), "black again after");
  assert.equal(s.tiles[deep], TILE.GRANITE, "blank rock nobody digs");
  assert.ok(!s.story.infos!.includes(spot), "its place gone");
  assert.ok(!s.story.fog?.some((f) => f.rect), "its remover gone");
});

test("the jungle's triggers lift their fog as they fire: the first contact, the trolls' fortress, the fairies' door", () => {
  const fire = (kind: (typeof TRIGGERS)[number], prepare?: (s: State) => void) => {
    const s = scene("item:Stein");
    const g = s.gnomes.find((x) => x.owner === 0)!;
    s.story.triggers.push({ kind, at: g.at, dx: g.dx });
    prepare?.(s);
    const before = s.story.fog?.length ?? 0;
    run(s, 30);
    return { s, added: (s.story.fog ?? []).slice(before), g };
  };
  const first = fire("Trigger_FirstContact");
  assert.deepEqual(first.added.map((f) => [f.sx, f.sy, f.until < 1e9]), [[12, 2, true]], "12 by 2, for a while");
  const fort = fire("Trigger_urw_unq_troll_005_Betreten");
  assert.deepEqual(fort.added.map((f) => [f.sx, f.sy]), [[15, 3]], "15 by 3");
  const door = fire("Trigger_Urw_unq_feen_Tuer", (s) => {
    const g = s.gnomes.find((x) => x.owner === 0)!;
    (s.switches ??= []).push({ id: 9121, cls: "Schalter_knopf_stein", at: g.at, dx: 0.5, name: "SFeen_Schalter", target: "SFeen_Tor", on: true });
  });
  // Pressed with the water held (no Info_Pos_Spinne dug): the fog lifts all the same, no scene, once a press.
  assert.deepEqual(door.added.map((f) => [f.sx, f.sy]), [[30, 40]], "30 by 40 below it");
  assert.ok(!door.s.story.played.includes("clip_009"));
});
