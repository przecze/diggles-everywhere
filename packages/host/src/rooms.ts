// The multiplayer rooms: who is in which, the lobby, and each started room's authoritative
// GameSession. No sockets here (main.ts carries the messages), so tests can drive it directly.
// Real-time games: a room's clock runs while someone is in it and stops when the last player leaves
// (the game waits as it stands); A player gone a while has their seat played by the computer until
// they're back (standIn); what concerned a player while away goes to their journal and, when the game
// marks it worth it (GameEvent.notify), to their devices as a push (push.ts, shared with the page server).
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { GameEvent, GameRules, RoomKind } from "@app/kit";
import { type ClientMessage, type Clock, GameSession, type ServerMessage, diff } from "@app/server";
import { ROOM_REACTIONS, type ChatLine, type HostClientMessage, type HostServerMessage, type JournalLine, type MyGame, type RoomInfo, roomKinds } from "./protocol.ts";

export interface Client {
  send: (m: HostServerMessage) => void;
  name: string;
  room?: Room;
  /** Who it is across devices (gate.ts playerOf, said by the page server in front), when known. */
  who?: { key: string; name: string };
  /** Messages it may still send now (refilled over time), and how many were turned away for coming too fast. */
  budget?: { left: number; at: number; dropped: number };
  /** It looks away from the game (mpAway). */
  away?: boolean;
  /** It reads states as changes (mpDelta), and the last state it was sent. */
  delta?: boolean;
  base?: unknown;
}

/** How fast a browser may send: a burst, then so many a second (a player clicks far slower; a script or a loop doesn't). */
export const RATE = { burst: 120, perSecond: 30 };
/** A connection that keeps flooding after being told is closed (main.ts). */
export const FLOOD_CLOSE = 300;
/** How long a room with nobody in it is kept: not started, a finished game, any game. */
export const KEEP_MS = { waiting: 3600_000, finished: 24 * 3600_000, any: 30 * 24 * 3600_000 };
/** At most this many rooms on the host (a new one is refused beyond it). */
export const MAX_ROOMS = 500;
/** A running room is saved at most this often (and on anything worth telling). */
const SAVE_EVERY_MS = 10_000;
const CHAT_KEPT = 300;
/** A connection back within this long was never gone, for the chat. */
const LEFT_GRACE_MS = 30_000;
/** A chat line pushed to a player away at most this often (a burst of lines rings once; the next push shows the newest). */
const CHAT_PUSH_GAP_MS = 60_000;
const JOURNAL_KEPT = 200;
/** The same kind of push to the same seat at most this often. */
const PUSH_GAP_MS = 10 * 60_000;
/** A game of seats just begun waits at most this long for its people to come in from their game pages. */
export const LOADING_MS = 60_000;

type AnySession = GameSession<unknown, unknown, GameEvent>;

export interface Room {
  info: RoomInfo;
  clients: Set<Client>;
  session: AnySession | null;
  /** The clock was stopped because nobody of the room was watching (`watched`): it runs on when one is back. */
  unwatched?: boolean;
  /**
   * A game of seats just begun, its clock held until each of its people is in from their game page (the original's
   * "waiting for players...": the server's gametime starts at NetLoadingDoneCallback, once every client has loaded):
   * who is in so far. Nobody plays ahead, and the game's first moments (Deathmatch's Start_DM) reach everyone.
   */
  loading?: Set<string>;
  chat?: ChatLine[];
  /** When anyone last did anything in it (ms; for clearing out rooms left behind). */
  active?: number;
  /** Who that was (the main menu's "last played by"). */
  lastBy?: string;
  /** Per seat: what happened that concerned it, and the last line it has seen. */
  journal?: Record<number, JournalLine[]>;
  seen?: Record<number, number>;
  /** Per seat and kind of event: when it was last pushed. */
  pushed?: Record<string, number>;
  /** Players whose connection went, by name: cancels the wait before the chat says they left. */
  leftWaits?: Map<string, () => void>;
  /** Players gone from a running game, by name: cancels the wait before the computer takes over. */
  goneWaits?: Map<string, () => void>;
  savedAt?: number;
}

/** A push notification (push.ts notify()). */
export interface Note {
  title: string;
  body: string;
  url: string;
  tag: string;
}

/** The host's time (tests run it by hand). `after` calls back once `ms` have passed and returns a cancel. */
export interface HostTime {
  now: () => number;
  after: (ms: number, fn: () => void) => () => void;
}

const realTime: HostTime = {
  now: () => Date.now(),
  after: (ms, fn) => {
    // (Not keeping the process alive: the host's server does that.)
    const t = setTimeout(fn, Math.min(ms, 2 ** 31 - 1)).unref();
    return () => clearTimeout(t);
  },
};

/** A player's lobby mistake, said back to them (not a bug in the host). */
export class LobbyError extends Error {}

/** What a player in a room may send to its game: their own commands (never a new game, nor the clock's speed). */
const PLAYABLE = new Set<ClientMessage["t"]>(["cmd"]);

export class Rooms {
  readonly rooms = new Map<string, Room>();
  private readonly rules: GameRules<unknown, unknown, GameEvent>;
  /** The owner's game files, for a game that prepares its setup from them (GameRules.prepare). */
  private readonly file: ((name: string) => Promise<Uint8Array | null>) | undefined;
  /** Where room states are kept so a restart doesn't lose games (none: not kept). */
  private readonly dir: string | undefined;
  private readonly code: () => string;
  private readonly time: HostTime;
  /** The sessions' clock (tests drive it by hand). */
  private readonly clock: Clock | undefined;
  /** How long a player may be gone from a running game before the computer plays their seat. */
  private readonly goneMs: number;
  private readonly seed: () => number;
  private readonly notify: (key: string, note: Note) => void;
  private readonly rate: typeof RATE | null;
  /** An error inside the host (not a player's mistake): logged; tests count them. */
  private readonly onBug: (err: unknown) => void;

  constructor(opts: { rules: GameRules<unknown, unknown, GameEvent>; dir?: string; code?: () => string; time?: HostTime; clock?: Clock; goneMs?: number; seed?: () => number; onBug?: (err: unknown) => void; file?: (name: string) => Promise<Uint8Array | null>; rate?: typeof RATE | null; notify?: (key: string, note: Note) => void }) {
    this.rules = opts.rules;
    this.file = opts.file;
    this.notify = opts.notify ?? (() => {});
    this.rate = opts.rate === undefined ? RATE : opts.rate;
    this.onBug = opts.onBug ?? ((err) => console.error("host:", err));
    this.seed = opts.seed ?? (() => (Math.random() * 2 ** 31) | 0);
    this.time = opts.time ?? realTime;
    this.clock = opts.clock;
    this.goneMs = opts.goneMs ?? 3 * 60_000;
    this.dir = opts.dir;
    this.code = opts.code ?? (() => Math.random().toString(36).slice(2, 7).toUpperCase());
    if (this.dir) mkdirSync(this.dir, { recursive: true });
  }

  /** Brings saved rooms back after a restart; their clocks wait until a player is back. */
  restore() {
    if (!this.dir) return;
    for (const f of readdirSync(this.dir).filter((f) => f.endsWith(".json"))) {
      try {
        const saved = JSON.parse(readFileSync(join(this.dir, f), "utf8")) as { info: RoomInfo; state: unknown; chat?: ChatLine[]; active?: number; lastBy?: string; journal?: Room["journal"]; seen?: Room["seen"] };
        // (Lines from before they were numbered get their numbers here.)
        const chat = (saved.chat ?? []).map((l, i) => ({ ...l, n: l.n ?? i + 1 }));
        const room: Room = { info: saved.info, clients: new Set(), session: null, chat, active: saved.active ?? this.time.now(), ...(saved.lastBy ? { lastBy: saved.lastBy } : {}), journal: saved.journal, seen: saved.seen };
        // (A start that was waiting for its people: the restored clock waits for a player anyway.)
        room.info.loading = undefined;
        if (saved.info.started && saved.state) {
          room.session = this.makeSession(room);
          room.session.handle({ t: "resume", state: saved.state }, -1);
          room.info.away = [];
          room.session.handle({ t: "speed", speed: 0 }, -1);
        }
        this.rooms.set(room.info.id, room);
      } catch (err) {
        console.error(`couldn't restore ${f}:`, err);
      }
    }
  }

  connect(send: (m: HostServerMessage) => void, who?: { key: string; name: string }): Client {
    return { send, name: "", ...(who ? { who } : {}) };
  }

  /** The connection closed: the player shows as offline (their seat stays theirs). */
  disconnect(c: Client) {
    const room = c.room;
    if (!room) return;
    room.clients.delete(c);
    for (const o of room.clients) o.send({ t: "mpHere", from: c.name, data: null });
    this.departed(room, c.name);
    this.goneLater(room, c.name);
    this.emptied(room);
    this.watched(room);
    this.broadcastRoom(room);
  }

  /** Handles one message; a mistake is said back to the sender. */
  message(c: Client, m: HostClientMessage) {
    if (!this.allowed(c)) return;
    try {
      wellFormed(m);
      this.onMessage(c, m);
      if (c.room) (c.room.active = this.time.now()), (c.room.lastBy = c.name);
    } catch (err) {
      if (!(err instanceof LobbyError)) this.onBug(err);
      c.send({ t: "mpError", message: err instanceof Error ? err.message : String(err) });
    }
  }

  /** It kept flooding after being told: main.ts closes the connection. */
  flooding(c: Client): boolean {
    return (c.budget?.dropped ?? 0) >= FLOOD_CLOSE;
  }

  /** Clears out rooms nobody is in and nobody came back to (see KEEP_MS); returns how many went. */
  sweep(): number {
    const now = this.time.now();
    let gone = 0;
    for (const room of [...this.rooms.values()]) {
      if (room.clients.size) continue;
      const idle = now - (room.active ?? now);
      const over = room.session?.state ? this.rules.outcome(room.session.state).over : false;
      const keep = !room.info.started ? KEEP_MS.waiting : over ? KEEP_MS.finished : KEEP_MS.any;
      if (idle < keep) continue;
      this.drop(room);
      gone++;
    }
    return gone;
  }

  // ---- the room ------------------------------------------------------------------------------

  private seatOf(room: Room, name: string): number {
    return room.info.players.find((p) => p.name === name)?.seat ?? -1;
  }

  private here(room: Room, name: string): boolean {
    return [...room.clients].some((c) => c.name === name);
  }

  private broadcastRoom(room: Room) {
    room.info.players.forEach((p) => (p.online = this.here(room, p.name)));
    for (const c of room.clients) c.send({ t: "mpRoom", room: room.info, you: c.name });
  }

  private save(room: Room, force = true) {
    if (!this.dir) return;
    const now = this.time.now();
    if (!force && now - (room.savedAt ?? 0) < SAVE_EVERY_MS) return;
    room.savedAt = now;
    // (Written aside and then renamed: a host killed mid-write leaves the last whole save, not half of one.)
    const file = join(this.dir, `${room.info.id}.json`);
    writeFileSync(`${file}.tmp`, JSON.stringify({ info: room.info, state: room.session?.state ?? null, chat: room.chat ?? [], active: room.active, lastBy: room.lastBy, journal: room.journal, seen: room.seen }));
    renameSync(`${file}.tmp`, file);
  }

  private drop(room: Room) {
    room.session?.close();
    for (const cancel of room.goneWaits?.values() ?? []) cancel();
    this.rooms.delete(room.info.id);
    if (this.dir) rmSync(join(this.dir, `${room.info.id}.json`), { force: true });
  }

  /** Takes one from the sender's budget; false: it's sending too fast and this message is dropped. */
  private allowed(c: Client): boolean {
    const rate = this.rate;
    if (!rate) return true;
    const now = this.time.now();
    const b = (c.budget ??= { left: rate.burst, at: now, dropped: 0 });
    b.left = Math.min(rate.burst, b.left + ((now - b.at) / 1000) * rate.perSecond);
    b.at = now;
    // (Calm again: a later flood is told again.)
    if (b.left > rate.burst / 2) b.dropped = 0;
    if (b.left >= 1) return (b.left--, true);
    // (Said once per flood, not for every message dropped.)
    if (b.dropped++ === 0) c.send({ t: "mpError", message: "Too many messages at once: slow down." });
    return false;
  }

  /**
   * A game message to one browser. A state goes as what changed since the last one it got, when it said it can read
   * that (mpDelta): a colony's state is hundreds of kilobytes, five times a second, and a phone on a train has to keep up.
   */
  private game(c: Client, msg: ServerMessage) {
    if (msg.t !== "state") return c.send({ t: "game", msg });
    const base = c.base;
    c.base = msg.state;
    if (!c.delta || base === undefined) return c.send({ t: "game", msg });
    c.send({ t: "gameDelta", d: diff(base, msg.state), events: msg.events, speed: msg.speed });
  }

  private makeSession(room: Room): AnySession {
    return new GameSession(
      this.rules,
      (msg, to) => {
        for (const c of room.clients) if (to === undefined || this.seatOf(room, c.name) === to) this.game(c, msg);
        this.save(room, false);
      },
      // Each player only ever sees their own view; five updates a second are plenty to draw from.
      { views: true, publishEvery: 2, clock: this.clock, onEvents: (events) => this.happened(room, events) },
    );
  }

  private say(room: Room, from: string, text: string, img?: string, args?: string[]) {
    const line: ChatLine = { from, text, at: this.time.now(), n: (room.chat?.at(-1)?.n ?? room.chat?.length ?? 0) + 1, ...(img ? { img } : {}), ...(args ? { args } : {}) };
    (room.chat ??= []).push(line);
    room.chat.splice(0, room.chat.length - CHAT_KEPT);
    for (const c of room.clients) c.send({ t: "mpChat", lines: [line] });
    this.save(room);
    // A player's words to the others (not the host's own lines) ring those away: the chat reaches them outside the game.
    if (!from) return;
    for (const p of room.info.players) {
      if (p.name === from || !p.key || this.here(room, p.name)) continue;
      const key = `${this.reader(room, p.name)}:chat`;
      const last = (room.pushed ??= {})[key];
      if (last !== undefined && this.time.now() - last < CHAT_PUSH_GAP_MS) continue;
      room.pushed[key] = this.time.now();
      this.notify(p.key, { title: `${from} (${room.info.title})`, body: text || "📷", url: `/#play?room=${room.info.id}&chat`, tag: `chat-${room.info.id}` });
    }
  }

  /** A reaction to a line (the same emoji again takes it back), shown to everyone in the room. */
  private react(room: Room, from: string, n: number, emoji: string) {
    const line = room.chat?.find((l) => l.n === n);
    if (!line || !ROOM_REACTIONS.includes(emoji)) return;
    const who = ((line.react ??= {})[emoji] ??= []);
    const i = who.indexOf(from);
    if (i >= 0) who.splice(i, 1);
    else who.push(from);
    if (!who.length) delete line.react[emoji];
    for (const c of room.clients) c.send({ t: "mpChat", lines: [line] });
    this.save(room);
  }

  // ---- players away --------------------------------------------------------------------------

  /** Whose "seen" mark: a seat's, or in a shared colony (one seat for all) each player's own. */
  private reader(room: Room, name: string): number {
    return this.coop(room) ? room.info.players.findIndex((p) => p.name === name) : this.seatOf(room, name);
  }

  /** A line into a seat's journal; seen at once by whoever of that seat is in the room. */
  private note(room: Room, seat: number, line: Omit<JournalLine, "n" | "at" | "tick">): JournalLine {
    const list = ((room.journal ??= {})[seat] ??= []);
    const full: JournalLine = { n: (list.at(-1)?.n ?? 0) + 1, at: this.time.now(), tick: room.session?.state ? this.rules.tickOf(room.session.state) : 0, ...line };
    list.push(full);
    list.splice(0, list.length - JOURNAL_KEPT);
    for (const p of room.info.players) if (p.seat === seat && this.here(room, p.name)) (room.seen ??= {})[this.reader(room, p.name)] = full.n;
    return full;
  }

  /** Events worth telling: into the journal of each seat they concern, and a push to those away. */
  private happened(room: Room, events: GameEvent[]) {
    let changed = false;
    for (const e of events) {
      // (What only the journal keeps, GameRules.tell, is never pushed.)
      const told = e.notify ? null : room.session?.state ? (this.rules.tell?.(room.session.state, { event: e }) ?? null) : null;
      if (!e.notify && !told) continue;
      const seats = e.seat === undefined ? [...new Set(room.info.players.map((p) => p.seat))] : [e.seat];
      for (const seat of seats) {
        if (!room.info.players.some((x) => x.seat === seat)) continue;
        this.note(room, seat, e.notify ? { title: e.notify.title, body: e.notify.body } : { title: told!.title ?? "", body: told!.body, ...(told!.args ? { args: told!.args } : {}), ...(told!.at !== undefined ? { tile: told!.at } : {}) });
        changed = true;
        if (!e.notify) continue;
        for (const p of room.info.players) {
          if (p.seat !== seat || this.here(room, p.name)) continue;
          const key = `${this.reader(room, p.name)}:${e.e}`;
          const last = (room.pushed ??= {})[key];
          if (!p.key || (last !== undefined && this.time.now() - last < PUSH_GAP_MS)) continue;
          room.pushed[key] = this.time.now();
          this.notify(p.key, { title: e.notify.title, body: `${e.notify.body} (game ${room.info.id})`, url: `/#play?room=${room.info.id}`, tag: `game-${room.info.id}` });
        }
      }
    }
    if (changed) this.save(room);
  }

  /** A shared colony: what one player did, told to the others in the room and kept for those away. */
  private did(room: Room, seat: number, command: unknown) {
    const s = room.session?.state;
    if (!s || !this.rules.tell) return null;
    try {
      this.rules.validate(s, seat, command);
    } catch {
      return null;
    }
    return this.rules.tell(s, { command });
  }

  /** Back in a game: the journal lines they haven't seen (never their own doings). */
  private recap(room: Room, c: Client, seat: number) {
    const me = this.reader(room, c.name);
    const lines = (room.journal?.[seat] ?? []).filter((l) => l.n > (room.seen?.[me] ?? 0) && l.by !== c.name);
    if (lines.length) c.send({ t: "mpRecap", lines });
    (room.seen ??= {})[me] = room.journal?.[seat]?.at(-1)?.n ?? 0;
  }

  /**
   * Into the chat: a player came into a running game, or left it (2026-11-14: the co-op chat "should include ...
   * player joining / leaving"). A connection that drops and comes back within LEFT_GRACE_MS says nothing.
   */
  private arrived(room: Room, name: string, wasHere: boolean) {
    const left = room.leftWaits?.get(name);
    if (left) return void (left(), room.leftWaits!.delete(name));
    if (room.info.started && !wasHere) this.say(room, "", "%1 joined the game.", undefined, [name]);
  }
  private departed(room: Room, name: string) {
    if (!room.info.started || this.here(room, name)) return;
    const waits = (room.leftWaits ??= new Map());
    waits.get(name)?.();
    waits.set(
      name,
      this.time.after(LEFT_GRACE_MS, () => {
        waits.delete(name);
        if (!this.here(room, name)) this.say(room, "", "%1 left the game.", undefined, [name]);
      }),
    );
  }

  /** A player with no connection left: if they stay away, the computer plays their seat (standIn). */
  private goneLater(room: Room, name: string) {
    if (!room.info.started || !room.info.standIn || this.here(room, name)) return;
    const waits = (room.goneWaits ??= new Map());
    waits.get(name)?.();
    waits.set(
      name,
      this.time.after(this.goneMs, () => {
        waits.delete(name);
        this.gone(room, name);
      }),
    );
  }

  private gone(room: Room, name: string) {
    const seat = this.seatOf(room, name);
    // (Nobody else is there to be kept waiting: the clock has stopped anyway.)
    if (!room.session || seat < 0 || !room.clients.size || this.here(room, name) || room.info.away?.includes(seat)) return;
    // (A shared seat goes on being played by whoever of it is there.)
    if (room.info.players.some((p) => p.seat === seat && p.name !== name && this.here(room, p.name))) return;
    (room.info.away ??= []).push(seat);
    room.session.handle({ t: "control", seat, controller: "ai" }, -1);
    this.say(room, "", "%1 is gone: the computer plays for them until they come back.", undefined, [name]);
    this.broadcastRoom(room);
  }

  /** Back in the room: their seat is theirs again (from the computer, if it stood in). */
  private back(room: Room, name: string) {
    room.goneWaits?.get(name)?.();
    room.goneWaits?.delete(name);
    const seat = this.seatOf(room, name);
    if (!room.session || !room.info.away?.includes(seat)) return;
    room.info.away = room.info.away.filter((s) => s !== seat);
    room.session.handle({ t: "control", seat, controller: "human" }, -1);
    this.say(room, "", "%1 is back.", undefined, [name]);
  }

  /**
   * One colony of all, and nobody watching it (the owner, 2026-11-14: "when it's a multiplayer co-op room, but the
   * other player is not there, then when you switch tabs, you get the pause behavior, right?"): while every player in
   * the room looks away the clock holds, as a single player's does; it runs on when one is back. A pause by hand
   * stays a pause.
   */
  private watched(room: Room) {
    if (!this.coop(room) || !room.session || !room.clients.size) return;
    const anyone = [...room.clients].some((c) => !c.away);
    if (!anyone && !room.unwatched && room.session.speedNow() !== 0) {
      room.unwatched = true;
      room.session.handle({ t: "speed", speed: 0 }, -1);
    } else if (anyone && room.unwatched) {
      room.unwatched = false;
      room.session.handle({ t: "speed", speed: 1 }, -1);
    }
  }

  /** A game of seats just begun has its people in (or waited long enough): its clock runs; whoever isn't in yet is
   * waited for as one gone (the computer stands in after a while). */
  private loaded(room: Room) {
    room.loading = undefined;
    room.info.loading = undefined;
    if (!room.session) return;
    room.session.handle({ t: "speed", speed: 1 }, -1);
    for (const p of room.info.players) this.goneLater(room, p.name);
    this.broadcastRoom(room);
  }

  /** The last player left a running game: the clock stops and the game waits as it stands; the computer gives its stand-in seats back. */
  private emptied(room: Room) {
    if (room.clients.size || !room.session) return;
    room.session.handle({ t: "speed", speed: 0 }, -1);
    for (const seat of room.info.away ?? []) room.session.handle({ t: "control", seat, controller: "human" }, -1);
    room.info.away = [];
    this.save(room);
  }

  /** Out of the room. Before the game starts the seat is free again (an empty room goes); once it runs, the seat stays theirs. */
  private leave(c: Client) {
    const room = c.room;
    if (!room) return;
    room.clients.delete(c);
    c.room = undefined;
    this.departed(room, c.name);
    this.goneLater(room, c.name);
    this.emptied(room);
    this.watched(room);
    if (!room.info.started && !this.here(room, c.name)) {
      room.info.players = room.info.players.filter((p) => p.name !== c.name);
      if (!room.info.players.length) return this.drop(room);
      if (room.info.host === c.name) room.info.host = room.info.players[0].name;
      this.save(room);
    }
    this.broadcastRoom(room);
  }

  private room(id: string): Room {
    const r = this.rooms.get(id.trim().toUpperCase());
    if (!r) throw new LobbyError("No such room.");
    return r;
  }

  private humanSeats(info: RoomInfo): number[] {
    return Array.from({ length: info.seats - info.ai }, (_, i) => i);
  }

  /** A room's kind (the game's RoomKind): the one it was made as, else the game's first. */
  private kindOf(room: Room | RoomInfo): RoomKind {
    const info = "info" in room ? room.info : room;
    const kinds = roomKinds(this.rules);
    return kinds.find((k) => k.id === info.kind) ?? kinds[0];
  }

  /** How many people may share a co-op room's one seat (0: a room of seats, one each). */
  private coop(room: Room | RoomInfo): number {
    return this.kindOf(room).coop ?? 0;
  }

  private onMessage(c: Client, m: HostClientMessage) {
    const room = c.room;
    switch (m.t) {
      case "mpCreate": {
        const name = (c.who?.name ?? m.name).trim();
        if (!name) throw new LobbyError("Pick a name first.");
        if (this.rooms.size >= MAX_ROOMS && !this.sweep()) throw new LobbyError("The server is full: try again later.");
        let id = this.code();
        while (this.rooms.has(id)) id = this.code();
        // Its kind (the game's RoomKind; one it doesn't know is refused). A co-op one: the one seat everyone shares.
        const kinds = roomKinds(this.rules);
        const kind = m.kind === undefined ? kinds[0] : kinds.find((k) => k.id === m.kind);
        if (!kind) throw new LobbyError("No such kind of room.");
        const seats = kind.coop ? 1 : clamp(m.seats, 1, 8);
        const info: RoomInfo = { id, title: kind.coop ? `${name}'s ${this.rules.name}` : `${this.rules.name} of ${seats}`, host: name, started: false, seats, ai: clamp(m.ai ?? 0, 0, seats - 1), players: [{ name, seat: 0, online: true, ...(c.who ? { key: c.who.key } : {}) }], standIn: true, ...(m.options ? { options: m.options } : {}), ...(kinds.length > 1 ? { kind: kind.id } : {}) };
        const r: Room = { info, clients: new Set(), session: null, active: this.time.now() };
        this.leave(c);
        this.rooms.set(id, r);
        c.name = name;
        c.room = r;
        r.clients.add(c);
        this.save(r);
        return this.broadcastRoom(r);
      }
      case "mpPeek": {
        const r = this.room(m.room);
        r.info.players.forEach((p) => (p.online = this.here(r, p.name)));
        const mine = c.who && r.info.players.find((p) => p.key === c.who!.key)?.name;
        return c.send({ t: "mpPeek", room: r.info, ...(mine ? { mine } : {}), ...(c.who ? { you: c.who.name } : {}) });
      }
      case "mpJoin": {
        const r = this.room(m.room);
        // Someone known (an account): their own seat on any device, whatever name was typed.
        const mine = c.who && r.info.players.find((p) => p.key === c.who!.key);
        let name = mine ? mine.name : (c.who?.name ?? m.name).trim();
        if (!name) throw new LobbyError("Pick a name first.");
        const same = !mine && r.info.players.find((p) => p.name === name);
        if (same && same.key) {
          // Another person's seat: never taken by name. Someone known with the same name gets their own.
          if (!c.who) throw new LobbyError("That seat is someone else's: open the game on their device.");
          for (let i = 2; r.info.players.some((p) => p.name === name); i++) name = `${(c.who.name || "Player").slice(0, 36)} ${i}`;
        }
        // (Refused before anything changes: a refused player isn't left in the room.)
        if (!r.info.players.some((p) => p.name === name)) {
          // A co-op game: one more on the shared seat, also while it runs.
          const coop = this.coop(r);
          if (r.info.started && !coop) throw new LobbyError("That game has already started.");
          const free = coop ? (r.info.players.length < coop ? 0 : undefined) : this.humanSeats(r.info).find((s) => !r.info.players.some((p) => p.seat === s));
          if (free === undefined) throw new LobbyError("The room is full.");
          if (room !== r) this.leave(c);
          r.info.players.push({ name, seat: free, online: true, ...(c.who ? { key: c.who.key } : {}) });
        } else if (room !== r) this.leave(c);
        c.name = name;
        c.room = r;
        const wasEmpty = !r.clients.size;
        const wasHere = this.here(r, name);
        r.clients.add(c);
        this.back(r, name);
        this.arrived(r, name, wasHere);
        // The first one back: the clock goes on, and whoever is still away is waited for. (A game of seats just begun:
        // once all its people are in.)
        if (r.loading) {
          r.loading.add(name);
          r.info.loading = r.info.players.filter((p) => !r.loading!.has(p.name)).map((p) => p.name);
          if (!r.info.loading.length) this.loaded(r);
        } else if (wasEmpty && r.session) {
          r.session.handle({ t: "speed", speed: 1 }, -1);
          for (const p of r.info.players) if (p.name !== name) this.goneLater(r, p.name);
        }
        // (Whoever comes in is watching: a clock held for want of that runs on.)
        c.away = false;
        if (wasEmpty) r.unwatched = false;
        else this.watched(r);
        this.save(r);
        this.broadcastRoom(r);
        if (r.chat?.length) c.send({ t: "mpChat", lines: r.chat });
        const seat = this.seatOf(r, name);
        const snap = r.session?.snapshot(seat);
        if (snap) this.game(c, snap);
        if (seat >= 0) this.recap(r, c, seat);
        // (The players' doings for the chat's history: the whole record, seen or not.)
        const log = seat >= 0 ? (r.journal?.[seat] ?? []).filter((l) => l.by) : [];
        if (log.length) c.send({ t: "mpLog", lines: log });
        return;
      }
      case "mpLeave":
        return this.leave(c);
      case "mpSeat": {
        if (!room || room.info.started || this.coop(room)) return;
        if (!this.humanSeats(room.info).includes(m.seat) || room.info.players.some((p) => p.seat === m.seat)) throw new LobbyError("Seat taken.");
        const me = room.info.players.find((p) => p.name === c.name);
        if (me) me.seat = m.seat;
        this.save(room);
        return this.broadcastRoom(room);
      }
      case "mpSettings": {
        if (!room || room.info.started || room.info.host !== c.name) return;
        const coop = this.coop(room);
        if (coop) (m.seats = undefined), (m.ai = undefined), (m.scenario = undefined), (m.about = undefined);
        if (m.seats !== undefined) room.info.seats = clamp(m.seats, Math.max(1, ...room.info.players.map((p) => p.seat + 1)), 8);
        if (m.ai !== undefined) room.info.ai = clamp(m.ai, 0, room.info.seats - 1);
        // (Never fewer seats for people than people in the room.)
        room.info.ai = Math.min(room.info.ai, room.info.seats - Math.max(...room.info.players.map((p) => p.seat + 1)));
        if (m.standIn !== undefined) room.info.standIn = !!m.standIn;
        if (m.options !== undefined) room.info.options = m.options;
        // What it begins with, from the game's window (a kind that asks it: RoomKind.setup), and that said in a line.
        // ("" clears it: the room begins as its kind does.)
        if (m.scenario !== undefined && this.kindOf(room).setup) (room.info.scenario = m.scenario || undefined), (room.info.about = (m.scenario && m.about) || undefined);
        if (!coop) room.info.title = `${this.rules.name} of ${room.info.seats}`;
        this.save(room);
        return this.broadcastRoom(room);
      }
      case "mpDelta":
        return void (c.delta = true);
      case "mpMine": {
        const key = c.who?.key;
        const games: MyGame[] = [];
        for (const r of key ? this.rooms.values() : []) {
          const me = r.info.players.find((p) => p.key === key);
          if (!me) continue;
          const s = r.session?.state;
          const unseen = (r.journal?.[me.seat] ?? []).filter((l) => l.n > (r.seen?.[this.reader(r, me.name)] ?? 0) && l.by !== me.name).length;
          games.push({
            room: { ...r.info, players: r.info.players.map((p) => ({ ...p, online: this.here(r, p.name) })) },
            seat: me.seat,
            tick: s ? this.rules.tickOf(s) : 0,
            over: s ? this.rules.outcome(s).over : false,
            unseen,
            active: r.active ?? 0,
            ...(r.lastBy ? { lastBy: r.lastBy } : {}),
            ...(s ? { summary: this.rules.summary(s, me.seat) } : {}),
          });
        }
        return c.send({ t: "mpMine", games: games.sort((a, b) => b.unseen - a.unseen || (this.rooms.get(b.room.id)?.active ?? 0) - (this.rooms.get(a.room.id)?.active ?? 0)) });
      }
      case "mpQuit": {
        // Out for good: before the start just leaving; after it the computer plays the seat on.
        const r = this.rooms.get(String(m.room).trim().toUpperCase());
        const me = r && c.who && r.info.players.find((p) => p.key === c.who!.key);
        if (!r || !me) return;
        if (c.room === r) this.leave(c);
        for (const o of [...r.clients]) if (o.name === me.name) (r.clients.delete(o), (o.room = undefined));
        r.info.players = r.info.players.filter((p) => p !== me);
        const shared = r.info.players.some((p) => p.seat === me.seat);
        if (r.session && !shared) r.session.handle({ t: "control", seat: me.seat, controller: "ai" }, -1);
        if (!r.info.players.length) return this.drop(r);
        if (r.info.host === me.name) r.info.host = r.info.players[0].name;
        if (r.session) this.say(r, "", shared ? `${me.name} has left the game.` : `${me.name} has left the game: the computer plays for them from now on.`);
        this.save(r);
        return this.broadcastRoom(r);
      }
      case "mpList": {
        // Waiting rooms first; games in progress after them (to continue under your name).
        const rooms = [...this.rooms.values()].sort((a, b) => Number(a.info.started) - Number(b.info.started)).map((r) => ({ ...r.info, players: r.info.players.map((p) => ({ ...p, online: this.here(r, p.name) })) }));
        return c.send({ t: "mpRooms", rooms: rooms.slice(0, 50) });
      }
      case "mpAway": {
        c.away = m.away;
        if (room) this.watched(room);
        return;
      }
      case "mpHere": {
        // (Passed on as it is, never kept: the newest only matters.) Only to those who play the same seat: a shared
        // colony's others; in a game of seats the others are its opponents, who never see where one looks.
        const seat = room ? this.seatOf(room, c.name) : -1;
        if (!room || seat < 0) return;
        for (const o of room.clients) if (o !== c && this.seatOf(room, o.name) === seat) o.send({ t: "mpHere", from: c.name, data: m.data });
        return;
      }
      case "mpChat": {
        if (!room) throw new LobbyError("Join a room first.");
        const text = String(m.text ?? "").trim().slice(0, 300);
        // (A picture is a name the playtest chat gave it: letters, digits, a dot, a dash.)
        const img = typeof m.img === "string" && /^[\w.-]{1,80}$/.test(m.img) ? m.img : undefined;
        if (text || img) this.say(room, c.name, text, img);
        return;
      }
      case "mpTyping": {
        if (room) for (const o of room.clients) if (o !== c) o.send({ t: "mpTyping", from: c.name });
        return;
      }
      case "mpReact": {
        if (!room) throw new LobbyError("Join a room first.");
        this.react(room, c.name, m.n, m.emoji);
        return;
      }
      case "mpStart": {
        if (!room || room.info.started) return;
        if (room.info.host !== c.name) throw new LobbyError("Only the host can start.");
        const players = Array.from({ length: room.info.seats }, (_, seat) => {
          const p = room.info.players.find((x) => x.seat === seat);
          return p ? { name: p.name, controller: "human" as const } : { name: `Computer ${seat + 1}`, controller: seat >= room.info.seats - room.info.ai ? ("ai" as const) : ("none" as const) };
        });
        room.info.started = true;
        // Its kind's scenario, or what its host chose in the game's window for it.
        const scenario = room.info.scenario ?? this.kindOf(room).scenario;
        const setup = { seed: this.seed(), players, ...(scenario ? { scenario } : {}), ...(room.info.options ? { options: room.info.options } : {}) };
        const begin = (ready: typeof setup) => {
          room.session = this.makeSession(room);
          room.session.handle({ t: "start", setup: ready }, -1);
          // A game of seats waits for its people (`loading`), at most LOADING_MS; a shared colony runs at once.
          if (!this.coop(room)) {
            room.loading = new Set();
            room.info.loading = room.info.players.map((p) => p.name);
            room.session.handle({ t: "speed", speed: 0 }, -1);
            this.time.after(LOADING_MS, () => room.loading && this.loaded(room));
          }
          this.save(room);
          this.broadcastRoom(room);
          // (Whoever is in the room gets the game as it starts.)
          for (const o of room.clients) {
            const snap = room.session.snapshot(this.seatOf(room, o.name));
            if (snap) this.game(o, snap);
          }
        };
        // A game that takes its level from the owner's files: read here, where the game runs.
        if (this.rules.prepare && this.file)
          return void this.rules.prepare(setup, this.file).then(begin, (err) => {
            this.onBug(err);
            begin(setup);
          });
        return begin(setup);
      }
      case "game": {
        if (!room?.session) throw new LobbyError("The game hasn't started.");
        const seat = this.seatOf(room, c.name);
        if (seat < 0) throw new LobbyError("You're not playing in this game.");
        // One colony of all: any of them may stop the clock and let it run again (never faster: the others play too).
        if (m.msg.t === "speed" && this.coop(room) && (m.msg.speed === 0 || m.msg.speed === 1)) {
          room.unwatched = false;
          if (room.session.speedNow() === m.msg.speed) return;
          room.session.handle(m.msg, -1);
          return this.say(room, "", m.msg.speed ? "%1 lets the game run on." : "%1 paused the game.", undefined, [c.name]);
        }
        if (!PLAYABLE.has(m.msg.t)) throw new LobbyError("Only commands can be sent to a running multiplayer game.");
        const told = this.coop(room) && m.msg.t === "cmd" ? this.did(room, seat, m.msg.command) : null;
        room.session.handle(m.msg, seat);
        if (told) {
          const line = this.note(room, seat, { title: "", body: told.body, by: c.name, ...(told.args ? { args: told.args } : {}), ...(told.at !== undefined ? { tile: told.at } : {}) });
          for (const o of room.clients) if (o !== c) o.send({ t: "mpDid", from: c.name, line });
          this.save(room);
        }
        return;
      }
    }
  }
}

const clamp = (v: unknown, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number(v)) || lo));

/** A message as a browser sends it: an object of a known kind with its fields of the right types (else a LobbyError). */
function wellFormed(m: unknown): asserts m is HostClientMessage {
  const bad = () => new LobbyError("That message makes no sense to the host.");
  if (!m || typeof m !== "object" || typeof (m as { t?: unknown }).t !== "string") throw bad();
  const o = m as Record<string, unknown>;
  const str = (k: string, max = 200) => {
    if (typeof o[k] !== "string" || (o[k] as string).length > max) throw bad();
  };
  const num = (k: string, optional = false) => {
    if (!(optional && o[k] === undefined) && !Number.isFinite(o[k])) throw bad();
  };
  const obj = (k: string) => {
    if (o[k] !== undefined && (typeof o[k] !== "object" || o[k] === null || Array.isArray(o[k]) || JSON.stringify(o[k]).length > 2000)) throw bad();
  };
  switch (o.t) {
    case "mpCreate":
      if (o.kind !== undefined) str("kind", 40);
      return (str("name", 40), num("seats"), num("ai", true), obj("options"));
    case "mpJoin":
      return (str("room", 20), str("name", 40));
    case "mpPeek":
    case "mpQuit":
      return str("room", 20);
    case "mpSeat":
      if (!Number.isInteger(o.seat)) throw bad();
      return;
    case "mpSettings":
      if (o.scenario !== undefined) str("scenario", 300);
      if (o.about !== undefined) str("about", 300);
      return (num("seats", true), num("ai", true), obj("options"));
    case "mpChat":
      str("text", 2000);
      if (o.img !== undefined) str("img", 80);
      return;
    case "mpReact":
      if (!Number.isInteger(o.n) || typeof o.emoji !== "string" || o.emoji.length > 8) throw bad();
      return;
    case "mpAway":
      if (typeof o.away !== "boolean") throw bad();
      return;
    case "mpTyping":
      return;
    case "mpHere":
      if (!o.data || typeof o.data !== "object" || Array.isArray(o.data) || JSON.stringify(o.data).length > 600) throw bad();
      return;
    case "mpLeave":
    case "mpStart":
    case "mpList":
    case "mpMine":
    case "mpDelta":
      return;
    case "game": {
      const g = o.msg as Record<string, unknown> | null;
      if (!g || typeof g !== "object" || typeof g.t !== "string" || JSON.stringify(g).length > 4000) throw bad();
      return;
    }
    default:
      throw bad();
  }
}

/** Saved rooms there are (for the host's start-up line). */
export const savedRooms = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).length : 0);
