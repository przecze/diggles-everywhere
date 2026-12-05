// Runs every Matrix tool and writes packages/sim/coverage.json, which the Matrix page (#matrix) shows:
// proof (scenecheck), playable (playablecheck), AI uses (aicheck), tested (agents' scene playtests,
// kept in packages/sim/tested.json by tools/probes/sceneplay.mjs; docs/scene-playtest.md).
// `npm run coverage`
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { aiUses, playableScene, proveScene } from "./checks.ts";
import { args, rules } from "./common.ts";

const a = args({ seeds: 8 });
const here = new URL("..", import.meta.url).pathname;
const testedFile = `${here}tested.json`;
const tested = existsSync(testedFile) ? (JSON.parse(readFileSync(testedFile, "utf8")) as Record<string, { ok: boolean; note?: string }>) : {};
const uses = aiUses(a.seeds);
const kinds = rules.content.map((k) => ({
  id: k.id,
  name: k.name,
  entries: k.entries.map((e) => {
    const id = `${k.id}:${e.id}`;
    const scene = rules.scenes.some((s) => s.id === id);
    return { id: e.id, proof: scene ? proveScene(id) : "no scene", playable: scene ? playableScene(id) : "no scene", uses: uses.get(id) ?? 0, ...(tested[id] ? { tested: tested[id] } : {}) };
  }),
}));
writeFileSync(`${here}coverage.json`, `${JSON.stringify({ generated: new Date().toISOString(), game: rules.id, kinds }, null, 1)}\n`);
const all = kinds.flatMap((k) => k.entries);
const n = (f: (e: (typeof all)[number]) => boolean) => all.filter(f).length;
console.log(`${rules.name}: ${all.length} entries; proven ${n((e) => e.proof === null)}, playable ${n((e) => e.playable === null)}, AI uses ${n((e) => e.uses > 0)}, agent-tested ${n((e) => !!e.tested?.ok)}`);
console.log("wrote packages/sim/coverage.json");
