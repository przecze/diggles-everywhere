// What browsers and the multiplayer host say to each other: the lobby's messages, and the game
// session's own messages wrapped in `game` (packages/server).
import type { GameEvent, GameRules, GameSummary, RoomKind } from "@app/kit";
import type { ClientMessage, Delta, ServerMessage } from "@app/server";

export interface RoomInfo {
  id: string;
  /** The game's name for it ("Colony of 3"). */
  title: string;
  host: string;
  started: boolean;
  /** How many seats the game has (people and computer players together). */
  seats: number;
  /** Seats the computer plays from the start (the last ones). */
  ai: number;
  players: { name: string; seat: number; online: boolean; /** Who it is across devices (gate.ts playerOf): a seat with one is theirs on any device, nobody else's. */ key?: string }[];
  /** The game's own options (GameSetup.options). */
  options?: Record<string, unknown>;
  /** Its kind (the game's RoomKind id; absent: the game's first, or its only one). */
  kind?: string;
  /** What it begins with, as the host chose it in the game's window (absent: its kind's own scenario). */
  scenario?: string;
  /** That choice said in a line, in the host's language (the game's window gives it). */
  about?: string;
  /** A game of seats just begun waits for these of its people to come in from their game pages (rooms.ts `loading`). */
  loading?: string[];
  /** The computer plays the seat of a player who has been gone a while (else the game waits as it is). */
  standIn: boolean;
  /** Seats the computer plays meanwhile (their player has been gone a while; theirs again when back). */
  away?: number[];
}

/** A game I'm in, for "Your games". */
export interface MyGame {
  room: RoomInfo;
  seat: number;
  /** The game's tick (0: not started). */
  tick: number;
  over: boolean;
  summary?: GameSummary;
  /** Things worth knowing that happened while I was away, not yet seen. */
  unseen: number;
  /** When anyone last did anything in it (ms), and who (the main menu's Continue: "last played by ..."). */
  active?: number;
  lastBy?: string;
}

/** A line of the room's chat (`from` empty: the host saying who left or came back). */
export interface ChatLine {
  from: string;
  text: string;
  at: number;
  /** The host's own line (`from` empty) is an English key, these fill its %1, %2 (the page translates it). */
  args?: string[];
  /** Its number in the room (lines from before numbering have none; the host numbers them as it loads them). */
  n?: number;
  /** A picture with it: the name of one kept beside the playtest chat (GET /__chat/img/<name>), the game as it was. */
  img?: string;
  /** Who reacted with which emoji (community/shared.ts REACTIONS), in the order they did. */
  react?: Record<string, string[]>;
}

/**
 * The kinds of room a game offers (kit RoomKind), in its order: its own list, else one kind made from `coop` (a shared
 * colony when it is set, a game of seats when not), so a game that says nothing gets what it always had.
 */
export function roomKinds(rules: Pick<GameRules<unknown, unknown, GameEvent>, "rooms" | "coop">): RoomKind[] {
  if (rules.rooms?.length) return rules.rooms;
  return [rules.coop ? { id: "coop", label: "Play together", coop: rules.coop, scenario: "" } : { id: "seats", label: "Multiplayer", scenario: "" }];
}

/** The emojis a room's line can be reacted with (the playtest chat's row, community/shared.ts REACTIONS). */
export const ROOM_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🎉"];

/** A line of a seat's journal: something worth telling a player who was away (GameEvent.notify). */
export interface JournalLine {
  n: number;
  at: number;
  tick: number;
  title: string;
  body: string;
  /** Names to fill the title's or body's %1, %2 with (the page translates each). */
  args?: string[];
  /** A shared colony: the player whose doing it was (the line is not for them). */
  by?: string;
  /** The tile it is about. */
  tile?: number;
}

export type HostClientMessage =
  | { t: "mpCreate"; name: string; seats: number; ai?: number; options?: Record<string, unknown>; kind?: string }
  | { t: "mpJoin"; room: string; name: string }
  /** Look at a room without joining it (to continue a game on another device). */
  | { t: "mpPeek"; room: string }
  /** Out of the room (before the start the seat is free again; a running game's seat is kept). */
  | { t: "mpLeave" }
  | { t: "mpSeat"; seat: number }
  /** The host's room settings, before the start. */
  | { t: "mpSettings"; seats?: number; ai?: number; standIn?: boolean; options?: Record<string, unknown>; scenario?: string; about?: string }
  /** The games I'm in (by who I am; nothing without an identity). */
  | { t: "mpMine" }
  /** This browser reads a game's state as what changed since the last one (gameDelta). */
  | { t: "mpDelta" }
  /** Out of a game for good: its seat is given up (the computer plays it on). */
  | { t: "mpQuit"; room: string }
  /** The rooms on this host (the lobby's list). */
  | { t: "mpList" }
  /** A line of the room's chat, with a picture's name (uploaded first to /__chat/img). */
  | { t: "mpChat"; text: string; img?: string }
  /** This player is typing a line (passed on, never kept). */
  | { t: "mpTyping" }
  /** A reaction to the room's line `n` (the same again takes it back). */
  | { t: "mpReact"; n: number; emoji: string }
  /** What this player is at in the game (the game's own small record: a selection, say), shown to the others of the room. */
  | { t: "mpHere"; data: Record<string, unknown> }
  /** This player looks away from the game (the tab hidden, the window out of focus, long without input) or is back. */
  | { t: "mpAway"; away: boolean }
  | { t: "mpStart" }
  | { t: "game"; msg: ClientMessage };

export type HostServerMessage =
  | { t: "mpRoom"; room: RoomInfo; you: string }
  | { t: "mpError"; message: string }
  /** `mine`: the seat's player name when it's the asker's own (an account), to go straight in. */
  | { t: "mpPeek"; room: RoomInfo; mine?: string; you?: string }
  | { t: "mpRooms"; rooms: RoomInfo[] }
  | { t: "mpMine"; games: MyGame[] }
  /** Lines of the room's chat: all of them on joining, then each new or changed one (a reaction): merged by `n`. */
  | { t: "mpChat"; lines: ChatLine[] }
  /** Another player of the room is typing. */
  | { t: "mpTyping"; from: string }
  /** What another player of the room is at (mpHere); `data` null: they left. */
  | { t: "mpHere"; from: string; data: Record<string, unknown> | null }
  /** In a game: the room's record of the players' doings (the journal's lines with `by`), for the chat's history. */
  | { t: "mpLog"; lines: JournalLine[] }
  /** Back in a game: what happened that concerned you while you were away, oldest first. */
  | { t: "mpRecap"; lines: JournalLine[] }
  /** A shared colony: what another player just did (also kept in the journal). */
  | { t: "mpDid"; from: string; line: JournalLine }
  | { t: "game"; msg: ServerMessage }
  /** A game state as what changed since the last state sent (packages/server delta.ts), for a browser that asked (mpDelta). */
  | { t: "gameDelta"; d: Delta | undefined; events: unknown[]; speed: number };
