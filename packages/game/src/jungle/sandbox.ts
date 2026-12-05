// A sandbox begins (world/sandbox.ts: one of the campaign's worlds with no story and no clans; GameScripts/
// sandbox_<world>.tcl and story.tcl's load_sandbox): what its level's script and load_sandbox do once the level is
// there. After that it is the campaign's game with nothing of the story in it: no triggers by the start, no story's
// caves in the growth (prepare.ts prepareSandbox), no clans, no quests; its world's caves growing as the colony digs.
import { type State, knowPreinvented } from "./state.ts";
import { addMarker } from "./music.ts";
import { SANDBOX, parseSandbox } from "../world/sandbox.ts";

export function sandboxBegin(s: State) {
  const k = parseSandbox(s.scenario);
  if (!s.sandbox || !k) return;
  const plan = SANDBOX[k.world];
  // The story's triggers the level's script deletes (SandboxUrw.tcl: the opening's and the Gleipnir's, by the campfire).
  s.story.triggers = s.story.triggers.filter((t) => !plan.drop.includes(t.kind));
  // load_sandbox: of the gnomes (`obj_query this -class Zwerg`, read here as the order they were made) the first are
  // destroyed until the window's Zwerge are left. (The jungle's start has five: five it stays at any count from five.)
  const mine = s.gnomes.filter((g) => g.owner === 0);
  const gone = new Set(mine.slice(0, Math.max(0, mine.length - k.gnomes)).map((g) => g.id));
  if (gone.size) s.gnomes = s.gnomes.filter((g) => !gone.has(g.id));
  // What the colony knows from the start: every workshop's preinventions, the energy ones too (no story keeps them).
  knowPreinvented(s);
  // The music: its world's theme (`adaptive_sound primary`, `changethemenow`) and its marker over the camp.
  s.story.primary = plan.music.theme;
  addMarker(s, plan.music.theme, plan.music.at[0] - s.level.x0, plan.music.at[1] - s.level.y0, 1000);
}
