// The game as the platform sees it: its rules (no DOM). The screen is "@app/game/view".
// To put another game in: replace this package, keeping these two exports (docs/plugging-in-a-game.md).
export { rules } from "./jungle/rules.ts";
export type { Command, Event, State } from "./jungle/rules.ts";
