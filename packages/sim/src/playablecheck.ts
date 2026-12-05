// Every test scene's steps: something a person can do from the screen, legal when given. `npm run playablecheck`
import { playableScene } from "./checks.ts";
import { rules } from "./common.ts";

let bad = 0;
for (const scene of rules.scenes) {
  const r = playableScene(scene.id);
  if (r) bad++;
  console.log(`${r ? "✗" : "✓"} ${scene.id}${r ? `: ${r}` : ""}`);
}
console.log(`${rules.scenes.length - bad}/${rules.scenes.length} playable from the screen`);
process.exit(bad ? 1 : 0);
