// The AI's scorecard: each seat's numbers (rules.score) sampled every few minutes of game time over many
// seeds, averaged. Run it before and after an AI change; --out keeps the result to compare later
// (docs/ai-bench.md). `npm run bench -- --seeds 20 --players 2 --out packages/sim/bench/before.json`
import { writeFileSync } from "node:fs";
import { aiSetup, args, minutes, play, rules } from "./common.ts";

const a = args({ seeds: 20, players: 2, ticks: 30000, every: 3000, out: "" });
if (!rules.score) {
  console.log(`${rules.name} has no score(): nothing to bench.`);
  process.exit(0);
}
// rows[sample][metric] = sum over seeds and seats
const rows = new Map<number, Record<string, number>>();
const counts = new Map<number, number>();
for (let seed = 1; seed <= a.seeds; seed++) {
  play(aiSetup(seed, a.players), {
    ticks: a.ticks,
    afterTick: (s, t) => {
      if (t % a.every) return;
      const row = rows.get(t) ?? {};
      for (let seat = 0; seat < a.players; seat++) for (const [k, v] of Object.entries(rules.score!(s, seat))) row[k] = (row[k] ?? 0) + v;
      rows.set(t, row);
      counts.set(t, (counts.get(t) ?? 0) + a.players);
    },
  });
}
const metrics = [...new Set([...rows.values()].flatMap((r) => Object.keys(r)))];
console.log(`${rules.name}: ${a.seeds} seeds, ${a.players} computer players, averages per seat (games that ended drop out)`);
console.log(["min".padStart(6), "games".padStart(6), ...metrics.map((m) => m.padStart(11))].join(" "));
const out: Record<string, Record<string, number>> = {};
for (const [t, row] of [...rows].sort((x, y) => x[0] - y[0])) {
  const n = counts.get(t)!;
  out[minutes(t).toFixed(1)] = Object.fromEntries(metrics.map((m) => [m, (row[m] ?? 0) / n]));
  console.log([minutes(t).toFixed(1).padStart(6), String(n / a.players).padStart(6), ...metrics.map((m) => ((row[m] ?? 0) / n).toFixed(2).padStart(11))].join(" "));
}
if (a.out) writeFileSync(a.out, JSON.stringify({ game: rules.id, generated: new Date().toISOString(), args: a, samples: out }, null, 2));
