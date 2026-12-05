// The one place the page meets the game: its rules (@app/game) and its screen (@app/game/view), and
// what the game page is showing now, for the platform's tools to ask about (feedback notes, the agent
// API on window.app, telemetry, the UI catalog). Swapping the game swaps those two packages only.
import type { GameEvent, GameRules, GameView, GameViewModule, MenuView, RoomKind, ScreenElement } from "@app/kit";
import { roomKinds } from "../../host/src/protocol.ts";
import { rules as gameRules } from "@app/game";
import { view as gameView } from "@app/game/view";
import type { Replay } from "@app/server";

/** The rules, typed loosely for the platform (it never looks inside a state). */
export const rules = gameRules as unknown as GameRules<unknown, unknown, GameEvent>;
export const view = gameView as unknown as GameViewModule<unknown, unknown, GameEvent>;

/** A single-player game (its only start: no computer players): the menus offer no multiplayer. */
export const soloGame = () => rules.computerPlayers?.length === 1 && rules.computerPlayers[0] === 0;
/** The kinds of room the game offers (kit RoomKind; absent: one, from `coop`). */
export const kinds = (): RoomKind[] => roomKinds(rules);
/** A co-op game (kit `coop`, or only co-op room kinds): a room's players share the one seat; rooms are "Play together". */
export const coopGame = () => kinds().every((k) => !!k.coop);
/** Whether a room is a shared colony (its kind's `coop`): one seat for all, joined while it runs. */
export const coopRoom = (info: { kind?: string }) => !!(kinds().find((k) => k.id === info.kind) ?? kinds()[0]).coop;
/** Whether the page offers rooms at all: not for a game one plays alone, unless it has room kinds of its own. */
export const hasRooms = () => !soloGame() || !!rules.coop || !!rules.rooms?.length;

/** What the game page shows now, while it does. */
export interface Playing {
  view: GameView<unknown, GameEvent>;
  /** The game as this screen knows it (null before the first update). */
  state(): unknown;
  /** The seat this screen plays. */
  seat: number;
  /** The last stretch of play, to replay (single player: from the worker; null when not known). */
  replay(): Promise<Replay | null>;
  /** The canvas or element the view draws into (pointing frames are placed over it). */
  host: HTMLElement;
  /** A note is being given (on) or done (off): a single-player game's clock stops meanwhile and runs on after. */
  hold?(on: boolean): void;
}

/** The game's own start screen, while the main menu shows it (kit MenuView): notes freeze it and take its picture. */
let menuView: MenuView | null = null;
export const setMenuView = (m: MenuView | null) => void (menuView = m);
export const nowMenu = () => menuView;

let playing: Playing | null = null;
export const setPlaying = (p: Playing | null) => void (playing = p);
export const nowPlaying = () => playing;

/** The named things on screen: the game's (in page fractions) and nothing when no game is shown. */
export function gameElements(): ScreenElement[] {
  try {
    return playing?.view.elements() ?? [];
  } catch {
    return [];
  }
}

/** The screen in words, for notes and agents: the rules' account of the state, then the view's own context. */
export function lookText(): string | undefined {
  const p = playing;
  if (!p) return undefined;
  try {
    const s = p.state();
    const words = s ? rules.describe(s, p.seat) : "";
    const ctx = p.view.context?.();
    return [words, ctx ? JSON.stringify(ctx) : ""].filter(Boolean).join("\n");
  } catch {
    return undefined;
  }
}
