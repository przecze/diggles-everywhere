// Every seed and player count at once, the computer on all seats: do games end, how long do they take,
// does anything break (an error that isn't a refusal, an invariant)? Exit 1 on any failure: CI-able.
// `npm run sim:sweep -- --seeds 20 --ticks 30000`
import { aiSetup, args, minutes, play, rules } from "./common.ts";

const a = args({ seeds: 10, ticks: 30000, players: "1,2,3,4" });
let failed = 0;
console.log(`${rules.name}: ${a.seeds} seeds × ${a.players} players`);
for (const n of String(a.players).split(",").map(Number)) {
  let over = 0;
  let length = 0;
  const wins = new Array(n).fill(0);
  const stuck: number[] = [];
  for (let seed = 1; seed <= a.seeds; seed++) {
    const r = play(aiSetup(seed, n), { ticks: a.ticks, afterTick: (s) => rules.invariant?.(s) ?? undefined });
    if (r.bugs.length || r.failure) {
      failed++;
      console.log(`  FAIL seed ${seed}, ${n} players: ${r.failure ?? r.bugs[0]}`);
    }
    if (r.over) (over++, (length += r.ticks));
    else stuck.push(seed);
    for (const w of r.winners) wins[w]++;
  }
  console.log(`  ${n} players: ${over}/${a.seeds} over, ${over ? minutes(length / over).toFixed(1) : "-"} min on average; wins by seat ${wins.join(" / ")}${stuck.length ? `; not over: seeds ${stuck.join(", ")}` : ""}`);
}
process.exit(failed ? 1 : 0);
