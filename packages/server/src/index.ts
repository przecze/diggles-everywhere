// The authoritative game session, for any game that implements the contract (packages/kit). It runs
// the simulation clock, takes each player's commands (refusing what the rules refuse), lets the
// computer play its seats, and publishes each player's view. Transport-agnostic: the browser runs it in
// a Web Worker for single player (client/src/server.worker.ts), the multiplayer host runs one per room
// behind WebSockets (host/src/rooms.ts), the simulations run it with a manual clock (sim/).
import { type Controller, type GameEvent, type GameRules, type GameSetup, Refusal, type Seat } from "@app/kit";

export { type Delta, diff, patch } from "./delta.ts";

export type ClientMessage<S = unknown, C = unknown> =
  | { t: "start"; setup: GameSetup }
  /** Carry on a saved game (the session's journal starts again from it). */
  | { t: "resume"; state: S }
  | { t: "cmd"; command: C }
  /** Single player: how fast the clock runs (0: paused, 1 normal, up to 8). */
  | { t: "speed"; speed: number }
  /** Single player, paused: the clock moves by this many ticks (a probe filming the game frame by frame). */
  | { t: "step"; ticks: number }
  /** Who plays a seat from now on (the computer for an absent player, the player back). */
  | { t: "control"; seat: Seat; controller: Controller };

export type ServerMessage<S = unknown, E = unknown> =
  | { t: "state"; state: S; events: E[]; speed: number }
  /** `bug`: not the rules refusing (a Refusal) but an error inside them, with where it happened. */
  | { t: "error"; message: string; bug?: string };

/** A command as given, at the tick it was applied (applied before that tick ran). */
export interface Logged<C = unknown> {
  tick: number;
  seat: Seat;
  command: C;
}

/**
 * Enough to play the last stretch of a game again: the state at `base` and every command since. The
 * rules are deterministic, so the replay page (client/src/replay.ts) and the agents rebuild any moment.
 */
export interface Replay<S = unknown, C = unknown> {
  v: 1;
  game: string;
  version: number;
  base: S;
  commands: Logged<C>[];
  /** The tick it was taken at (it plays up to there). */
  tick: number;
  /** Who played each seat (the computer's commands are replayed from the rules, not logged; a seat handed
   * over during the window replays as its last controller). */
  controllers: Controller[];
}

/** The clock the session runs on (a manual one in tests and simulations). */
export interface Clock {
  every(ms: number, fn: () => void): () => void;
}
export const realClock: Clock = {
  every: (ms, fn) => {
    const t = setInterval(fn, ms);
    (t as unknown as { unref?: () => void }).unref?.();
    return () => clearInterval(t);
  },
};

/** Delivers a message to one seat, or to everyone when `to` is undefined. */
export type Send<S, E> = (msg: ServerMessage<S, E>, to?: Seat) => void;

export interface SessionOptions<S, E> {
  clock?: Clock;
  /** Each human gets their own view (rules.view) even when only one plays (multiplayer rooms). */
  views?: boolean;
  /** Publish every this many ticks (1: every tick). Events in between are sent together. */
  publishEvery?: number;
  /** `send` copies what it is given itself (a worker's postMessage, a socket's JSON): the state is handed over as it
   * is, not cloned first. In the page's worker every tick's state was copied twice, and a real level's state is big:
   * fast-forwarded, a headless browser ran out of memory on it (2026-11-14). */
  sendCopies?: boolean;
  /** Every batch of events with the state after it (a host keeps notifications and a journal). */
  onEvents?: (events: E[], state: S) => void;
  /** How many ticks of history a replay keeps at least (default a minute of play). */
  replayTicks?: number;
}

export class GameSession<S, C, E extends GameEvent> {
  private s: S | null = null;
  private controllers: Controller[] = [];
  private speed = 1;
  private stop: (() => void) | null = null;
  private pending: E[] = [];
  private sincePublish = 0;
  /** The replay window: the state some ticks back and the commands since; and the one before it. */
  private base: S | null = null;
  private log: Logged<C>[] = [];
  private older: { base: S; log: Logged<C>[] } | null = null;
  private readonly rules: GameRules<S, C, E>;
  private readonly send: Send<S, E>;
  private readonly opts: SessionOptions<S, E>;

  constructor(rules: GameRules<S, C, E>, send: Send<S, E>, opts: SessionOptions<S, E> = {}) {
    this.rules = rules;
    this.send = send;
    this.opts = opts;
  }

  get state(): S | null {
    return this.s;
  }

  get running(): boolean {
    return !!this.stop;
  }

  /** `seat`: the sender (single player leaves it out: the first human). */
  /** The clock's speed now (0: paused). */
  speedNow(): number {
    return this.speed;
  }

  handle(msg: ClientMessage<S, C>, seat?: Seat): void {
    const who = seat ?? Math.max(0, this.controllers.indexOf("human"));
    try {
      if (msg.t === "start") this.begin(this.rules.create(msg.setup));
      else if (msg.t === "resume") this.begin(this.rules.upgrade ? this.rules.upgrade(msg.state) : msg.state);
      else if (msg.t === "speed") {
        this.speed = Math.max(0, Math.min(8, Number(msg.speed) || 0));
        this.restartClock();
        this.publish();
      } else if (msg.t === "step") {
        if (this.speed) throw new Refusal("Pause the game first.");
        for (let i = Math.max(0, Math.min(600, Math.floor(Number(msg.ticks) || 0))); i > 0 && this.s && !this.rules.outcome(this.s).over; i--) this.step();
        this.publish(true);
      } else if (msg.t === "control") {
        if (this.controllers[msg.seat] === undefined) throw new Refusal("No such seat.");
        this.controllers[msg.seat] = msg.controller;
      } else if (msg.t === "cmd") {
        const s = this.need();
        this.rules.validate(s, who, msg.command);
        this.log.push({ tick: this.rules.tickOf(s), seat: who, command: structuredClone(msg.command) });
        this.pending.push(...this.rules.apply(s, who, msg.command));
        this.publish();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (err instanceof Refusal) return this.send({ t: "error", message }, seat);
      // A bug, not a refusal: said as such, with where it happened, and logged.
      const bug = err instanceof Error ? `${err.name}: ${err.message} @ ${err.stack?.split("\n")[1]?.trim() ?? ""}` : String(err);
      console.error("GameSession:", err);
      this.send({ t: "error", message, bug }, seat);
    }
  }

  /** The game as it stands, as `seat` sees it (a player joining or coming back). */
  snapshot(seat?: Seat): ServerMessage<S, E> | null {
    if (!this.s) return null;
    const state = seat === undefined || !this.opts.views ? this.s : this.rules.view(this.s, seat);
    return { t: "state", state: structuredClone(state), events: [], speed: this.speed };
  }

  /** Who plays a seat now. */
  controllerOf(seat: Seat): Controller | undefined {
    return this.controllers[seat];
  }

  /** Runs `n` ticks now, without the clock (tests, simulations, catching up). */
  advance(n: number): void {
    for (let i = 0; i < n; i++) this.step();
    this.publish();
  }

  /** Stops the clock for good (a room closed). */
  close(): void {
    this.stop?.();
    this.stop = null;
  }

  /** The last stretch of play, to replay it (sent with feedback notes and error reports). */
  replay(): Replay<S, C> | null {
    const from = this.older ?? (this.base ? { base: this.base, log: [] } : null);
    if (!from || !this.base) return null;
    const commands = this.older ? [...this.older.log, ...this.log] : this.log;
    return { v: 1, game: this.rules.id, version: this.rules.version, base: structuredClone(from.base), commands: structuredClone(commands), tick: this.rules.tickOf(this.s!), controllers: [...this.controllers] };
  }

  private need(): S {
    if (!this.s) throw new Refusal("No game is running.");
    return this.s;
  }

  private begin(s: S) {
    this.s = s;
    this.controllers = this.rules.seats(s).map((p) => p.controller);
    this.pending = [];
    this.base = structuredClone(s);
    this.log = [];
    this.older = null;
    this.restartClock();
    this.publish(true);
  }

  private restartClock() {
    this.stop?.();
    this.stop = null;
    if (!this.s || !this.speed || !this.rules.tickMs) return;
    this.stop = (this.opts.clock ?? realClock).every(this.rules.tickMs / this.speed, () => {
      try {
        this.step();
        if (++this.sincePublish >= (this.opts.publishEvery ?? 1)) this.publish();
      } catch (err) {
        // A bug in the rules stops the clock (it would repeat ten times a second) and is said once.
        this.close();
        const bug = err instanceof Error ? `${err.name}: ${err.message} @ ${err.stack?.split("\n")[1]?.trim() ?? ""}` : String(err);
        console.error("GameSession tick:", err);
        this.send({ t: "error", message: "The game stopped on an error.", bug });
      }
    });
  }

  private step() {
    const s = this.need();
    if (this.rules.outcome(s).over) return this.close();
    // The computer's turn to think, for every seat it plays (not logged: a replay asks the rules again,
    // at the same ticks: those that are a multiple of aiEvery).
    if (this.rules.tickOf(s) % this.rules.aiEvery === 0) {
      for (const [seat, who] of this.controllers.entries()) {
        if (who !== "ai") continue;
        for (const c of this.rules.ai(s, seat)) {
          try {
            this.rules.validate(s, seat, c);
            this.pending.push(...this.rules.apply(s, seat, c));
          } catch (err) {
            if (!(err instanceof Refusal)) throw err;
          }
        }
      }
    }
    this.pending.push(...this.rules.tick(s));
    // A new replay window every `replayTicks`; the one before is kept, so a replay always covers at least that long.
    const keep = this.opts.replayTicks ?? Math.max(100, Math.round(60_000 / (this.rules.tickMs || 1000)));
    if (this.rules.tickOf(s) - this.rules.tickOf(this.base!) >= keep) {
      this.older = { base: this.base!, log: this.log };
      this.base = structuredClone(s);
      this.log = [];
    }
  }

  private publish(always = false) {
    const s = this.s;
    if (!s) return;
    this.sincePublish = 0;
    const events = this.pending;
    this.pending = [];
    if (!events.length && !always && !this.running && this.speed) return;
    if (events.length) this.opts.onEvents?.(events, s);
    const humans = this.controllers.map((c, i) => (c === "human" ? i : -1)).filter((i) => i >= 0);
    if (!this.opts.views && humans.length < 2) return this.send({ t: "state", state: this.opts.sendCopies ? s : structuredClone(s), events, speed: this.speed });
    for (const seat of humans) this.send({ t: "state", state: structuredClone(this.rules.view(s, seat)), events: events.filter((e) => e.seat === undefined || e.seat === seat || !this.opts.views), speed: this.speed }, seat);
  }
}

/** Plays a replay to a tick (its last when left out): the state then. Pure; the rules do the work. */
export function playReplay<S, C, E extends GameEvent>(rules: GameRules<S, C, E>, r: Replay<S, C>, until = Infinity): S {
  const s = structuredClone(r.base);
  let i = 0;
  const last = r.tick;
  while (rules.tickOf(s) <= Math.min(until, last)) {
    for (; i < r.commands.length && r.commands[i].tick <= rules.tickOf(s); i++) {
      const c = r.commands[i];
      if (c.tick === rules.tickOf(s)) rules.apply(s, c.seat, c.command);
    }
    if (rules.tickOf(s) >= Math.min(until, last)) break;
    if (rules.tickOf(s) % rules.aiEvery === 0) {
      for (const [seat, who] of r.controllers.entries())
        if (who === "ai")
          for (const c of rules.ai(s, seat)) {
            try {
              rules.validate(s, seat, c);
              rules.apply(s, seat, c);
            } catch {
              // refused then too
            }
          }
    }
    rules.tick(s);
  }
  return s;
}
