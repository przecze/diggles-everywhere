// What the computer uses in its own games, per content entry; the unused ones are the AI's to-do list.
// `npm run ai:uses -- --seeds 8`
import { aiUses, entryIds } from "./checks.ts";
import { args } from "./common.ts";

const a = args({ seeds: 8, ticks: 30000 });
const uses = aiUses(a.seeds, a.ticks);
const unused = entryIds().filter((id) => !uses.get(id));
for (const id of entryIds()) console.log(`${uses.get(id) ? "✓" : "·"} ${id.padEnd(24)} ${uses.get(id) ?? 0}`);
console.log(`${entryIds().length - unused.length}/${entryIds().length} used by the computer${unused.length ? `; never: ${unused.join(", ")}` : ""}`);
