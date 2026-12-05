// What the simulations share: the game's rules loosely typed, a headless game loop (no clock, no
// worker: the rules called directly, as fast as they go), and argument parsing. Every tool here works
// for any game that implements packages/kit; nothing in sim/ knows what the game is.
import { type GameEvent, type GameRules, type GameSetup, Refusal, type Seat, nextRandom } from "@app/kit";
import { rules as gameRules } from "@app/game";

export type S = unknown;
export type C = unknown;
export const rules = gameRules as unknown as GameRules<S, C, GameEvent>;

/** A computer player: the rules' own (`rules.ai`) or another version to compare (duel.ts --b). */
export type Ai = (state: S, seat: Seat) => C[];

export interface PlayOptions {
  /** Stop after this many ticks even when the game isn't over. */
  ticks: number;
  /** Who plays each seat (default: rules.ai for every "ai" seat). */
  ais?: (Ai | null)[];
  /** Extra commands to give before a tick (the fuzzer's). */
  extra?: (state: S, tick: number) => { seat: Seat; command: C }[];
  /** Called after every tick (invariants, samples). Return a string to stop with that as a failure. */
  afterTick?: (state: S, tick: number) => string | void;
  onEvents?: (events: GameEvent[]) => void;
}

export interface Played {
  state: S;
  ticks: number;
  over: boolean;
  winners: Seat[];
  refused: number;
  /** Errors that weren't refusals: bugs in the rules, with the command that caused them. */
  bugs: string[];
  /** What afterTick stopped on. */
  failure?: string;
  /** Content used, "kind:id" → times (the events' `uses`). */
  uses: Map<string, number>;
}

/** Plays a game to its end (or `ticks`), headless and deterministic. */
export function play(setup: GameSetup, o: PlayOptions): Played {
  const state = rules.create(setup);
  const ais = o.ais ?? setup.players.map((p) => (p.controller === "ai" ? rules.ai : null));
  const out: Played = { state, ticks: 0, over: false, winners: [], refused: 0, bugs: [], uses: new Map() };
  const take = (events: GameEvent[]) => {
    for (const e of events) for (const u of e.uses ?? []) out.uses.set(u, (out.uses.get(u) ?? 0) + 1);
    o.onEvents?.(events);
  };
  const give = (seat: Seat, command: C) => {
    try {
      rules.validate(state, seat, command);
      take(rules.apply(state, seat, command));
    } catch (e) {
      if (e instanceof Refusal) out.refused++;
      else out.bugs.push(`${(e as Error).stack?.split("\n").slice(0, 3).join(" | ")} ← seat ${seat} ${JSON.stringify(command)}`);
    }
  };
  for (let t = 0; t < o.ticks; t++) {
    const tick = rules.tickOf(state);
    if (rules.aiEvery > 0 && tick % rules.aiEvery === 0)
      for (const [seat, ai] of ais.entries()) {
        if (!ai) continue;
        let commands: C[] = [];
        try {
          commands = ai(state, seat);
        } catch (e) {
          out.bugs.push(`ai seat ${seat}: ${(e as Error).stack?.split("\n").slice(0, 3).join(" | ")}`);
        }
        for (const c of commands) give(seat, c);
      }
    for (const x of o.extra?.(state, tick) ?? []) give(x.seat, x.command);
    try {
      take(rules.tick(state));
    } catch (e) {
      out.bugs.push(`tick ${tick}: ${(e as Error).stack?.split("\n").slice(0, 3).join(" | ")}`);
      break;
    }
    out.ticks = t + 1;
    const stop = o.afterTick?.(state, rules.tickOf(state));
    if (stop) {
      out.failure = stop;
      break;
    }
    const r = rules.outcome(state);
    if (r.over) {
      out.over = true;
      out.winners = r.winners;
      break;
    }
  }
  return out;
}

/** A setup with `n` computer players (names "AI 1".."AI n"). */
export const aiSetup = (seed: number, n: number, scenario = ""): GameSetup => ({
  seed,
  players: Array.from({ length: n }, (_, i) => ({ name: `AI ${i + 1}`, controller: "ai" as const })),
  scenario,
});

/** A seeded random function (the kit's generator). */
export function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    const [v, next] = nextRandom(s);
    s = next;
    return v;
  };
}

/** `--name value` and `--flag` from the command line, with defaults. */
export function args<T extends Record<string, string | number | boolean>>(defaults: T): T {
  const out: Record<string, string | number | boolean> = { ...defaults };
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith("--")) continue;
    const key = a[i].slice(2);
    const d = defaults[key];
    if (typeof d === "boolean") out[key] = true;
    else out[key] = typeof d === "number" ? Number(a[++i]) : a[++i];
  }
  return out as T;
}

/** Minutes of game time a number of ticks is. */
export const minutes = (ticks: number) => (rules.tickMs ? (ticks * rules.tickMs) / 60000 : ticks);

/** Run as a script (not imported by another tool). */
export const isMain = (url: string) => process.argv[1] && url.endsWith(process.argv[1].split("/").pop()!);
