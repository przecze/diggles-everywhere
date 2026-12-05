// Thousands of random commands (rules.randomCommand), legal or not, thrown at games the computer is
// also playing: a refusal is fine, any other error is a bug, and the invariant must hold after every
// tick. Exit 1 on any. `npm run sim:fuzz -- --games 50 --rate 0.3`
import { aiSetup, args, play, rules, seeded } from "./common.ts";

const a = args({ games: 30, ticks: 3000, rate: 0.3, seed: 1 });
if (!rules.randomCommand) {
  console.log(`${rules.name} has no randomCommand: nothing to fuzz (see docs/plugging-in-a-game.md).`);
  process.exit(0);
}
let given = 0;
let refused = 0;
const failures: string[] = [];
for (let g = 0; g < a.games; g++) {
  const random = seeded(a.seed * 1000 + g);
  const players = 1 + (g % 4);
  const r = play(aiSetup(a.seed + g, players), {
    ticks: a.ticks,
    extra: (s) => {
      const out = [];
      for (let seat = 0; seat < players; seat++) if (random() < a.rate) out.push({ seat, command: rules.randomCommand!(s, seat, random) });
      given += out.length;
      return out;
    },
    afterTick: (s, t) => {
      const broke = rules.invariant?.(s);
      return broke ? `tick ${t}: ${broke}` : undefined;
    },
  });
  refused += r.refused;
  for (const b of r.bugs) failures.push(`game ${g}: ${b}`);
  if (r.failure) failures.push(`game ${g}: invariant: ${r.failure}`);
}
console.log(`${rules.name}: ${a.games} games, ${given} random commands (${refused} refused, as they should be when illegal)`);
if (failures.length) {
  console.log(`FAILURES (${failures.length}):\n${failures.slice(0, 20).join("\n")}`);
  process.exit(1);
}
console.log("no bugs, the invariant held");
