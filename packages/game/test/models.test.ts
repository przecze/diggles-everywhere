// Every model's textures are there: a model added by hand once came without its pictures (the axes, the metal
// shield, the battle axe and the metal door were drawn bare until 2026-11-21).
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

const DIR = resolve(import.meta.dirname, "../../../game-assets/models");

test("every model's textures are in models/tex", { skip: !existsSync(DIR) }, () => {
  const missing: string[] = [];
  for (const f of readdirSync(DIR).filter((x) => x.endsWith(".glb"))) {
    const b = readFileSync(join(DIR, f));
    const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8")) as { images?: { uri?: string }[] };
    for (const im of json.images ?? []) if (im.uri && !existsSync(join(dirname(join(DIR, f)), im.uri))) missing.push(`${f}: ${im.uri}`);
  }
  assert.deepEqual(missing, []);
});

// Every model has its row in the engine shaders' table (re/tools/db3.py `shaders`, written by each import step that
// writes models): the table was written by the world step alone, so the lava world's models and the end's were drawn
// as plain cut-outs (Odin full of holes, the lava columns mostly gone) until 2026-12-02. A row may be {} (all its
// materials the plain cut-out).
test("every model has its row in models/shaders.json", { skip: !existsSync(join(DIR, "shaders.json")) }, () => {
  const table = JSON.parse(readFileSync(join(DIR, "shaders.json"), "utf8")) as Record<string, Record<string, number>>;
  const missing = readdirSync(DIR).filter((f) => f.endsWith(".glb") && !table[f.slice(0, -4).toLowerCase()]);
  assert.deepEqual(missing, [], "models exported after the table: run the import's models / deco step (it writes the table)");
});
