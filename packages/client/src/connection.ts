import { type ClientMessage, type Delta, type Replay, type ServerMessage, patch } from "@app/server";
import type { Packed } from "./packed.ts";
import serverWorkerUrl from "virtual:app-server-worker";
import { tr } from "./i18n/index.ts";
import { retryNotice, setRetryText } from "./net.ts";
import { logAction } from "./feedback/recent.ts";

setRetryText(() => tr("Connection trouble: trying again…"));

/** What the game page talks to: the session in a worker (single player), or a room over a WebSocket (mp.ts). */
export interface Connection {
  /** `seat`: who is sending (hot seat: the player at the screen); left out, the first human. */
  send(msg: ClientMessage, seat?: number): void;
  /** `to`: the seat a message is meant for (each human's own view), undefined for everyone. */
  onMessage(cb: (msg: ServerMessage, to?: number) => void): void;
  /** The last stretch of play, to replay (null where it isn't kept, as a multiplayer room's). */
  replay(): Promise<Replay | null>;
  /**
   * The game as it is kept, made off the page's thread (packed.ts): its state, and with `wrap` (a JSON object's text)
   * that object with the state in it as "state". Only where the session runs on this device.
   */
  pack?(wrap?: string): Promise<{ state: Packed; wrapped?: Packed; tick: number } | null>;
}

export function localConnection(): Connection {
  const worker = new Worker(serverWorkerUrl, { type: "module" });
  // (A download being retried: the page's notice.)
  worker.addEventListener("message", (e: MessageEvent<{ net?: number }>) => e.data.net !== undefined && retryNotice(e.data.net));
  // Each state that arrives is acknowledged: the worker keeps no more than two on their way (server.worker.ts).
  worker.addEventListener("message", (e: MessageEvent<{ msg?: { t: string } }>) => e.data.msg?.t === "delta" && worker.postMessage({ got: 1 }));
  let asked = 0;
  // A state arrives as what changed since the last (server.worker.ts) and is put together here: what didn't change
  // is the same objects as before, so the view can tell at a glance what it needn't look at again.
  const have = new Map<number | undefined, unknown>();
  return {
    send: (msg, seat) => {
      logAction(msg);
      worker.postMessage({ msg, seat });
    },
    onMessage: (cb) =>
      worker.addEventListener("message", (e: MessageEvent<{ msg?: ServerMessage | { t: "delta"; d?: Delta; events: unknown[]; speed: number }; to?: number }>) => {
        const m = e.data.msg;
        if (!m) return;
        if (m.t !== "delta") return cb(m, e.data.to);
        const state = patch(have.get(e.data.to), m.d);
        have.set(e.data.to, state);
        cb({ t: "state", state, events: m.events, speed: m.speed }, e.data.to);
      }),
    pack: (wrap) =>
      new Promise((ok) => {
        const id = ++asked;
        const on = (e: MessageEvent<{ pack?: number; state?: Packed; wrapped?: Packed; tick?: number }>) => {
          if (e.data.pack !== id) return;
          worker.removeEventListener("message", on);
          ok(e.data.state ? { state: e.data.state, wrapped: e.data.wrapped, tick: e.data.tick ?? 0 } : null);
        };
        worker.addEventListener("message", on);
        worker.postMessage({ pack: id, wrap });
        setTimeout(() => (worker.removeEventListener("message", on), ok(null)), 10_000);
      }),
    replay: () =>
      new Promise((ok) => {
        const id = ++asked;
        const on = (e: MessageEvent<{ replay?: number; data?: Replay | null }>) => {
          if (e.data.replay !== id) return;
          worker.removeEventListener("message", on);
          ok(e.data.data ?? null);
        };
        worker.addEventListener("message", on);
        worker.postMessage({ replay: id });
        setTimeout(() => (worker.removeEventListener("message", on), ok(null)), 3000);
      }),
  };
}
