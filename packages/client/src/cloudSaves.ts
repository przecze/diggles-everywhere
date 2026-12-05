// Carrying a game over to another device: every game of this device goes up to the server (savesApi.ts) under its
// own id ("game-<gid>", saves.ts), the running one about once a minute and as the page is left, stamped with when it was last played.
// The menu's Continue and Load game read the server's list beside this device's own (games.ts), so a game started on
// the phone is there on the computer, and the newest copy is the one that opens: nothing is offered or asked (the
// owner, 2026-11-21: "you have the continue button, which should be your newest game across devices ... and then in
// load game you can load any ongoing game"). Without the server's store (an older server, offline) only this
// device's games show; what was played offline goes up when the connection is back (put, flushCloud).
import type { GameSummary } from "@app/kit";
import { tr } from "./i18n/index.ts";
import { rules } from "./game.ts";
import { deviceId } from "./saves.ts";
import { type Packed, pack } from "./packed.ts";

/** A game as the platform keeps it: the game's own state (rules.tickOf, rules.summary read it). */
type State = unknown;

export interface CloudMeta {
  slot: string;
  /** The device it came from (its own name for itself). */
  device: string;
  deviceId: string;
  /** The game's id on every device (saves.ts; the slot is "game-<gid>"). Older slots don't say. */
  gid?: string;
  /** Dropped by the player: the slot stays as a mark, so the other devices drop their copies too. */
  deleted?: boolean;
  /** The game's name (the saved game's, or its summary's title). */
  name: string;
  /** Which game (rules.id) and how far into it (rules.tickOf). */
  game?: string;
  tick: number;
  /** When it was last played (not when it was sent). */
  savedAt: number;
  /** How many people play it (hot seat: more than one; older saves don't say). */
  humans?: number;
  /** Marked kept in "my games". */
  kept?: boolean;
  /** The game's own line about it, for "Your games" (rules.summary). */
  summary?: GameSummary;
}

/** This device: a short id and a readable name ("Android phone", "Mac"...), kept in the browser. */
export function thisDevice(): { id: string; name: string } {
  const ua = navigator.userAgent;
  const name = /Android/.test(ua) ? (/Mobile/.test(ua) ? "Android phone" : tr("Android tablet")) : /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows PC" : /Linux/.test(ua) ? "Linux PC" : "browser";
  return { id: deviceId(), name };
}

const humansIn = (s: State) => rules.seats(s).filter((p) => p.controller === "human").length;
const seatOf = (s: State) => Math.max(0, rules.seats(s).findIndex((p) => p.controller === "human"));
/** What the list shows about a game. */
const describe = (s: State) => ({ game: rules.id, tick: rules.tickOf(s), humans: humansIn(s), summary: rules.summary(s, seatOf(s)) });

/**
 * Sends one slot up. Without a connection (or with the server down a while) it waits in the browser
 * (IndexedDB, the latest per slot) and goes when the connection is back: a game played on the
 * U-Bahn reaches the other devices. True once the server has it.
 */
async function put(slot: string, meta: Omit<CloudMeta, "slot">, game: Going): Promise<boolean> {
  const sent = await send(slot, meta, game);
  if (sent === "later") await waitingPut("readwrite", (s) => s.put({ slot, meta, ...game } satisfies Waiting)).catch(() => {});
  else await forget(slot, meta.savedAt);
  return sent === "sent";
}

/** "later": no connection, or a passing trouble (the gate, a 5xx); "refused": not worth trying again. */
async function send(slot: string, meta: Omit<CloudMeta, "slot">, game: Going): Promise<"sent" | "later" | "refused"> {
  if (navigator.onLine === false) return "later";
  try {
    // Gzipped on the way (a game's per-tile arrays are hundreds of KB of JSON that shrink twentyfold): the server
    // unpacks it (savesApi.ts). The running game comes packed from its worker (`body`: { meta, state } already).
    const body = "body" in game ? game.body : await pack(JSON.stringify({ meta, state: game.state }));
    const r = await fetch(`/__saves/${slot}`, { method: "PUT", headers: { "content-type": "application/json", ...("z" in body ? { "content-encoding": "gzip" } : {}) }, body: "z" in body ? body.z : body.j });
    return r.ok ? "sent" : r.status >= 500 || [401, 403, 408, 429].includes(r.status) ? "later" : "refused";
  } catch {
    return "later";
  }
}

/** A game on its way up: the state, or the whole request's body ({ meta, state }) as the game's worker packed it. */
type Going = { state: State } | { body: Packed };
type Waiting = { slot: string; meta: Omit<CloudMeta, "slot"> } & Going;

function waitingPut<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("app-cloud-out", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("out", { keyPath: "slot" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const req = fn(d.transaction("out", mode).objectStore("out"));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        req.transaction!.oncomplete = () => d.close();
      }),
  );
}

/** Drops the waiting copy of a slot once it (or a newer one) went up. */
async function forget(slot: string, savedAt: number) {
  const w = (await waitingPut("readonly", (s) => s.get(slot)).catch(() => undefined)) as Waiting | undefined;
  if (w && w.meta.savedAt <= savedAt) await waitingPut("readwrite", (s) => s.delete(slot)).catch(() => {});
}

/** How many games wait to go up. */
export const cloudWaiting = (): Promise<number> => waitingPut("readonly", (s) => s.count()).catch(() => 0);

let flushing = false;
/** Sends what waits (the connection is back); stops at the first that can't go. */
export async function flushCloud() {
  if (flushing || navigator.onLine === false) return;
  flushing = true;
  try {
    const all = (await waitingPut("readonly", (s) => s.getAll()).catch(() => [])) as Waiting[];
    for (const w of all) {
      const sent = await send(w.slot, w.meta, w);
      if (sent === "later") break;
      await forget(w.slot, w.meta.savedAt);
    }
  } finally {
    flushing = false;
  }
}

if (typeof window !== "undefined" && typeof indexedDB !== "undefined") {
  addEventListener("online", () => void flushCloud());
  setInterval(() => void flushCloud(), 60_000);
  setTimeout(() => void flushCloud(), 3000);
}

/** One game goes up now, stamped with when it was last played. True once the server has it. */
export function uploadGame(gid: string, name: string, at: number, state: State): Promise<boolean> {
  return put(`game-${gid}`, gameMeta(gid, name, at, state), { state }).catch(() => false);
}

/** What the server keeps beside a game of this device (its list's row). */
export function gameMeta(gid: string, name: string, at: number, state: State): Omit<CloudMeta, "slot"> {
  const d = thisDevice();
  return { device: d.name, deviceId: d.id, gid, name, savedAt: at, ...describe(state) };
}

/** The running game goes up as its worker packed it (`body`: { meta, state }); this device's old slot goes once it is up. */
export function uploadPacked(meta: Omit<CloudMeta, "slot">, body: Packed): Promise<boolean> {
  return put(`game-${meta.gid}`, meta, { body })
    .then((ok) => (ok && dropLegacy(), ok))
    .catch(() => false);
}

/** This device's slot from before games had ids ("current-<device>") goes once its game is up under its id. */
function dropLegacy() {
  try {
    if (localStorage.getItem("app.legacyDropped")) return;
    localStorage.setItem("app.legacyDropped", "1");
  } catch {
    return;
  }
  void cloudDelete(`current-${deviceId()}`);
}

/** Every slot on the server, the last played first; null when the server can't be asked now. */
export async function cloudMetas(timeoutMs = 2500): Promise<CloudMeta[] | null> {
  if (navigator.onLine === false) return null;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    const r = await fetch("/__saves", { cache: "no-store", signal: ctl.signal });
    clearTimeout(t);
    if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) return null;
    const list = (await r.json()) as CloudMeta[];
    return Array.isArray(list) ? list : null;
  } catch {
    return null;
  }
}

export async function cloudLoad(slot: string): Promise<{ meta: CloudMeta; state: State } | undefined> {
  const r = await fetch(`/__saves/${encodeURIComponent(slot)}`, { cache: "no-store" }).catch(() => null);
  if (!r?.ok) return undefined;
  const got = (await r.json().catch(() => null)) as { meta?: Omit<CloudMeta, "slot">; state?: State } | null;
  return got?.state && got.meta ? { meta: { ...got.meta, slot }, state: got.state } : undefined;
}

/** Drops a game on the server; its mark stays, so the other devices drop their copies. */
export async function cloudDelete(slot: string): Promise<boolean> {
  await waitingPut("readwrite", (s) => s.delete(slot)).catch(() => {});
  return fetch(`/__saves/${encodeURIComponent(slot)}`, { method: "DELETE" }).then(
    (r) => r.ok,
    () => false,
  );
}

/** "5 min ago" and the like. */
export function ago(at: number): string {
  const ms = Date.now() - at;
  return ms < 90_000 ? tr("just now") : ms < 3_600_000 ? tr("%1 min ago", Math.round(ms / 60_000)) : ms < 172_800_000 ? tr("%1 h ago", Math.round(ms / 3_600_000)) : tr("%1 days ago", Math.round(ms / 86_400_000));
}
