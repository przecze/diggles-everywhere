// The game's half of controller play (pad/index.ts) on this platform: the game's view says what its buttons do
// (GameView.pad, packages/kit), the platform finds the on-screen buttons a binding names among the view's elements.
import { gameElements, nowPlaying } from "../game.ts";
import type { PadBinding, PadGame } from "./index.ts";

export function padFromGame(): PadGame {
  return {
    context: () => (nowPlaying() ? (nowPlaying()!.view.pad?.context?.() ?? "game") : document.body.classList.contains("menuPage") ? "menu" : "page"),
    bindings: (ctx) => (ctx === "menu" || ctx === "page" ? [] : ((nowPlaying()?.view.pad?.bindings(ctx) ?? []) as PadBinding[])),
    look: (ctx, x, y, dt) => !!nowPlaying()?.view.pad?.look?.(ctx, x, y, dt),
    lookLabel: (ctx) => nowPlaying()?.view.pad?.lookLabel?.(ctx) ?? null,
    locate(near) {
      // (The view's elements are in fractions of the page.)
      const e = gameElements().find((el) => el.label === near || el.id === near);
      return e ? new DOMRect(e.x * innerWidth, e.y * innerHeight, e.w * innerWidth, e.h * innerHeight) : null;
    },
  };
}
