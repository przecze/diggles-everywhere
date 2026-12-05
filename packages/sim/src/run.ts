// One game, the computer on every seat, headless: how it went, each seat's scorecard and the end state
// in the game's words. `npm run sim -- --players 3 --seed 7 --ticks 20000`
import { aiSetup, args, minutes, play, rules } from "./common.ts";

const a = args({ players: 2, seed: 1, ticks: 30000 });
const t0 = performance.now();
const r = play(aiSetup(a.seed, a.players), { ticks: a.ticks });
const ms = performance.now() - t0;
console.log(`${rules.name}: ${a.players} computer players, seed ${a.seed}`);
console.log(`${r.over ? `over after ${minutes(r.ticks).toFixed(1)} min: won by ${r.winners.map((w) => `AI ${w + 1}`).join(", ") || "nobody"}` : `not over after ${minutes(r.ticks).toFixed(1)} min`} (${r.ticks} ticks in ${ms.toFixed(0)} ms)`);
for (let seat = 0; seat < a.players; seat++) if (rules.score) console.log(`AI ${seat + 1}: ${JSON.stringify(rules.score(r.state, seat))}`);
console.log(`refused commands: ${r.refused}`);
console.log(`\n${rules.describe(r.state, 0)}`);
if (r.bugs.length) {
  console.log(`\nBUGS (${r.bugs.length}):\n${r.bugs.slice(0, 10).join("\n")}`);
  process.exit(1);
}
