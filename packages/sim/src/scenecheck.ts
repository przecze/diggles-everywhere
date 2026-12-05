// Every test scene played headless, its check asked. Exit 1 when any fails. `npm run scenecheck`
import { entryIds, proveScene } from "./checks.ts";
import { rules } from "./common.ts";

let bad = 0;
for (const id of entryIds()) {
  const has = rules.scenes.some((s) => s.id === id);
  const r = has ? proveScene(id) : "no scene";
  if (r) bad++;
  console.log(`${r ? "✗" : "✓"} ${id}${r ? `: ${r}` : ""}`);
}
console.log(`${entryIds().length - bad}/${entryIds().length} proven`);
process.exit(bad ? 1 : 0);
