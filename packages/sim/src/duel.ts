// Two computer players head to head over many seeds, seats swapped every other game: is version B
// better than the rules' own AI (A)? B is a module exporting `ai(state, seat)` (a copy of the AI with
// a change), or "idle" (never does anything: the floor every AI must beat).
// `npm run sim:duel -- --b packages/sim/ai/greedy.ts --games 40`
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { type Ai, aiSetup, args, minutes, play, rules } from "./common.ts";

const a = args({ b: "idle", games: 20, ticks: 30000, seed: 1 });
const idle: Ai = () => [];
const b: Ai = a.b === "idle" ? idle : ((await import(pathToFileURL(resolve(a.b)).href)) as { ai: Ai }).ai;

const tally = { a: 0, b: 0, draw: 0, bugs: 0 };
const scores: Record<"a" | "b", Record<string, number>> = { a: {}, b: {} };
let length = 0;
for (let g = 0; g < a.games; g++) {
  const swap = g % 2 === 1;
  const r = play(aiSetup(a.seed + g, 2), { ticks: a.ticks, ais: swap ? [b, rules.ai] : [rules.ai, b] });
  const seatOf = { a: swap ? 1 : 0, b: swap ? 0 : 1 };
  const won = (who: "a" | "b") => r.winners.includes(seatOf[who]);
  if (won("a") && !won("b")) tally.a++;
  else if (won("b") && !won("a")) tally.b++;
  else tally.draw++;
  tally.bugs += r.bugs.length;
  length += r.ticks;
  for (const who of ["a", "b"] as const)
    for (const [k, v] of Object.entries(rules.score?.(r.state, seatOf[who]) ?? {})) scores[who][k] = (scores[who][k] ?? 0) + v / a.games;
}
console.log(`${rules.name}: A (rules.ai) vs B (${a.b}), ${a.games} games, seats swapped every other game`);
console.log(`A won ${tally.a}, B won ${tally.b}, neither ${tally.draw}; games ran ${minutes(length / a.games).toFixed(1)} min on average`);
for (const k of Object.keys(scores.a)) console.log(`  ${k.padEnd(12)} A ${scores.a[k].toFixed(1).padStart(7)}   B ${(scores.b[k] ?? 0).toFixed(1).padStart(7)}`);
if (tally.bugs) {
  console.log(`BUGS: ${tally.bugs} (run npm run sim with a seed to see them)`);
  process.exit(1);
}
