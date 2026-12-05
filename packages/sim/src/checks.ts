// The Matrix's three tool marks, as functions (coverage.ts runs them all; each has its own script too):
//   proof     each test scene played headless, its check asked (rules.scenes)
//   playable  each scene's steps are what a person can do from the screen (the view's `offers`), each
//             legal at the moment it's given
//   AI uses   how often the computer used each content entry in its own games (the events' `uses`)
import { Refusal } from "@app/kit";
import { view } from "@app/game/view";
import { aiSetup, play, rules } from "./common.ts";

/** Plays one scene's proof; null when its check passed, else what went wrong. */
export function proveScene(id: string): string | null {
  const scene = rules.scenes.find((s) => s.id === id);
  if (!scene) return "no scene";
  try {
    const s = rules.create(scene.setup);
    for (let t = 0; t <= scene.ticks; t++) {
      for (const step of scene.steps.filter((x) => x.at === t)) {
        rules.validate(s, step.seat, step.command);
        rules.apply(s, step.seat, step.command);
      }
      rules.tick(s);
    }
    return scene.check(s);
  } catch (e) {
    return e instanceof Refusal ? `a step was refused: ${e.message}` : `error: ${(e as Error).message}`;
  }
}

/** Could a person do the scene's steps from the screen? null: yes; else why not. */
export function playableScene(id: string): string | null {
  const scene = rules.scenes.find((s) => s.id === id);
  if (!scene) return "no scene";
  const offers = new Set(view.offers);
  for (const step of scene.steps) {
    const kind = rules.commandKind(step.command);
    if (!offers.has(kind)) return `step "${kind}" has no button or gesture on the screen (the view offers ${[...offers].join(", ")})`;
  }
  const s = rules.create(scene.setup);
  for (let t = 0; t <= scene.ticks; t++) {
    for (const step of scene.steps.filter((x) => x.at === t)) {
      try {
        rules.validate(s, step.seat, step.command);
      } catch (e) {
        return `step at tick ${t} would be refused: ${(e as Error).message}`;
      }
      rules.apply(s, step.seat, step.command);
    }
    rules.tick(s);
  }
  return null;
}

/** How often the computer used each entry ("kind:id" → times) over `seeds` games of 1..4 players. */
export function aiUses(seeds = 8, ticks = 30000): Map<string, number> {
  const uses = new Map<string, number>();
  for (let seed = 1; seed <= seeds; seed++)
    for (const n of [1, 2, 4]) for (const [k, v] of play(aiSetup(seed, n), { ticks }).uses) uses.set(k, (uses.get(k) ?? 0) + v);
  return uses;
}

/** Every content entry as "kind:id". */
export const entryIds = () => rules.content.flatMap((k) => k.entries.map((e) => `${k.id}:${e.id}`));
