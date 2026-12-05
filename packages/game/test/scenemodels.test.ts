// Every model and clip the scenes name is in the export (tools/import/models.json, re/tools/gnome_clips.txt): their
// `set_anim <thing> <object>.<clip>`, `do_action anim <object>.<clip>`, an action list's `{anim <object>.<clip>}` and
// the clips of a `do_text`. A model left out stands in as nothing (gameover's hat on the grave, the Lorelei's statue in
// kri_144 and kri_160), a clip left out leaves its actor in its last pose (gameover's gnome stood by the grave instead
// of lying dead, 85 of the scenes' gnome clips were missing until 2026-12-03).
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { test } from "node:test";

const models = new URL("../../../game-assets/models/", import.meta.url);
const scripts = new URL("../../../game-assets/data/Scripts/sequences/", import.meta.url);

/** Each object's exported files (models.json: its own name, or "out" for a second model of it with other clips, as
 * Fenris's figures fenrir_001 to 003 and the king in bed; "each_clip": a file a clip, `<object>_<clip>`). */
function filesOf(): Map<string, string[]> {
  const manifest = JSON.parse(readFileSync(new URL("../../../tools/import/models.json", import.meta.url), "utf8")) as Record<string, { obj: string; out?: string; clips?: string[] | string; each_clip?: boolean }[]>;
  const out = new Map<string, string[]>();
  for (const entries of Object.values(manifest))
    for (const e of entries) {
      const files = e.each_clip && Array.isArray(e.clips) ? e.clips.map((c) => `${e.obj.toLowerCase()}_${c}.glb`) : [(e.out ?? e.obj).replace(/[^A-Za-z0-9_.-]/g, "_") + ".glb"];
      out.set(e.obj.toLowerCase(), [...(out.get(e.obj.toLowerCase()) ?? []), ...files]);
    }
  return out;
}

/** A model's clips and its stills (db3.py: a node named after its clip, extras.still). */
const looks = new Map<string, Set<string> | null>();
function looksOf(file: string): Set<string> | null {
  if (looks.has(file)) return looks.get(file)!;
  const url = new URL(file, models);
  let out: Set<string> | null = null;
  if (existsSync(url)) {
    const b = readFileSync(url);
    const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8")) as { animations?: { name: string }[]; nodes?: { name?: string; extras?: { still?: boolean } }[] };
    out = new Set([...(json.animations ?? []).map((a) => a.name), ...(json.nodes ?? []).filter((n) => n.extras?.still && n.name).map((n) => n.name!)]);
  }
  looks.set(file, out);
  return out;
}

function* tcl(dir: URL): Generator<[string, string]> {
  for (const name of readdirSync(dir)) {
    const url = new URL(name, dir);
    if (statSync(url).isDirectory()) yield* tcl(new URL(name + "/", dir));
    else if (name.toLowerCase().endsWith(".tcl")) yield [name, readFileSync(url, "latin1")];
  }
}

/** What the scenes name: object.clip -> the scripts naming it. */
function named(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const add = (obj: string, clip: string, file: string) => {
    const k = `${obj.toLowerCase()}.${clip}`;
    if (!out.has(k)) out.set(k, new Set());
    out.get(k)!.add(file);
  };
  for (const [file, text] of tcl(scripts))
    for (const raw of text.split("\n")) {
      const line = raw.trim().replace(/^[+-]/, "");
      if (line.startsWith("#") || line.startsWith("//")) continue;
      for (const m of line.matchAll(/\bset_anim\s+(?:\[[^\]]*\]|\S+)\s+([A-Za-z]\w*)\.(\w+)/g)) add(m[1], m[2], file);
      for (const m of line.matchAll(/\banim\s+([A-Za-z]\w*)\.(\w+)/g)) add(m[1], m[2], file);
      for (const m of line.matchAll(/\bdo_text\s+\S+\s+\S+\s+\{([^}]*)\}/g)) for (const w of m[1].split(/\s+/)) if (/^[A-Za-z]\w*\.\w+$/.test(w)) add(w.slice(0, w.indexOf(".")), w.slice(w.indexOf(".") + 1), file);
    }
  return out;
}

// (What the installer's own model files haven't, in any object: the engine plays nothing for them either. The dragon's
// in lav_175 and swf_116, two of the trolls' in swf_072, the lab's in the trailer.)
const ABSENT = new Set(["drache.liegen_d_stumm", "drache.pumpe_zu_sitzen_loop", "drache.mama_sitzen_knuddeln", "drache.sitzen_knuddeln_end", "drache.sitzen_gehen", "troll.stehen_anschreien", "troll.hinten_verwesen", "labor.anim"]);

test("every model and clip a scene names is in the export", { skip: !existsSync(new URL("mann.glb", models)) && "no game-assets" }, () => {
  const lost: string[] = [];
  const all = named();
  const files = filesOf();
  assert.ok(all.size > 200, `the scenes name ${all.size}`);
  for (const [k, where] of all) {
    if (ABSENT.has(k)) continue;
    const obj = k.slice(0, k.indexOf("."));
    const clip = k.slice(k.indexOf(".") + 1);
    // (A gnome's clip is either gender's: the view plays mann's on a woman from frau.glb. Another object's is in one of
    // its files: Fenris's throne scene's in his figure Fenris_002's fenrir_002.glb.)
    const has = obj === "mann" || obj === "frau" ? ["mann.glb", "frau.glb"].every((f) => looksOf(f)?.has(clip)) : (files.get(obj) ?? [`${obj}.glb`]).some((f) => f === `${obj}_${clip}.glb` ? existsSync(new URL(f, models)) : looksOf(f)?.has(clip));
    if (!has) lost.push(`${k} (${[...where].slice(0, 2).join(", ")})`);
  }
  assert.deepEqual(lost, []);
});

// The opening's figures are drawn with models of their own (view/jungle3d.ts OPENING_FIGURES): each has every clip the
// opening plays on it (its scene's, its loop, its class's default) and is a fraction of the whole figure.
test("the opening's Fenris and Odin have every clip the opening plays on them, in small files of their own", { skip: !existsSync(new URL("fenrir_first.glb", models)) && "no game-assets" }, () => {
  const scene = (name: string) => readFileSync(new URL(`Oberwelt/${name}.tcl`, scripts), "latin1");
  const plays = (text: string, obj: string) =>
    new Set(text.split("\n").filter((l) => !l.trim().startsWith("#")).flatMap((l) => [...l.matchAll(new RegExp(`\\b${obj}\\.(\\w+)`, "g"))].map((m) => m[1])));
  const figures: [file: string, whole: string, clips: string[]][] = [
    ["fenrir_first.glb", "fenrir_001.glb", [...plays(scene("odin_001"), "fenrir"), "stand_anim", "bad_stand"]],
    ["odin_2170.glb", "odin.glb", [...plays(scene("tourn_2170"), "odin"), "d_2170_warten", "standard"]],
  ];
  for (const [file, whole, clips] of figures) {
    assert.ok(clips.length >= 5, `${file}: ${clips}`);
    assert.deepEqual(clips.filter((c) => !looksOf(file)?.has(c)), [], file);
    assert.ok(statSync(new URL(file, models)).size < statSync(new URL(whole, models)).size * 0.7, `${file} smaller than ${whole}`);
  }
});
