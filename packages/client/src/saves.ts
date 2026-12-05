// The single-player games running on this device, kept in this browser (IndexedDB: games are too big for localStorage
// in numbers). There is no saving by hand (the owner, 2026-11-13: "we save everything live automatically ... i don't
// want 'save with a name'"): every game has its own slot here, written as it is played (pages/play.ts), and the main
// menu's Load game picks among them. The newest state of the game being played is also in localStorage, for a reload.
// A game is the same game on every device: its `gid` is made once, where it starts, and goes with it to the server
// (cloudSaves.ts) and to the other devices (games.ts joins the two lists).
// A slot holds the game packed (packed.ts: the gzip its worker made) with its tick and summary beside it, so the
// list never opens a game to describe it; a slot from before 2026-11-22 holds the state itself and is read as that.
import type { GameSummary } from "@app/kit";
import { rules } from "./game.ts";
import { type Packed, pack, unpack } from "./packed.ts";

type State = unknown;

export interface SaveInfo {
  id: number;
  /** The game's id on every device. */
  gid: string;
  name: string;
  /** When it was last played (on whichever device). */
  savedAt: number;
  tick?: number;
  summary?: GameSummary;
}

const DB = "app-saves";

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("saves", { keyPath: "id", autoIncrement: true });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const req = fn(d.transaction("saves", mode).objectStore("saves"));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

/** This device's short id, kept in the browser. */
export function deviceId(): string {
  try {
    let id = localStorage.getItem("app.device") ?? "";
    if (!id) localStorage.setItem("app.device", (id = Math.random().toString(36).slice(2, 8)));
    return id;
  } catch {
    return "anon";
  }
}

export const newGid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/** The gid of the game a device's old "current-<device>" slot on the server held (from before games had ids). */
export const legacyGid = (device: string) => `c${device}`;

/**
 * A slot's gid. One kept before games had ids gets one that every device works out the same: the game that was
 * running then is the one the server has as "current-<device>".
 */
const gidOf = (rec: { id: number; gid?: string }) => rec.gid ?? (String(rec.id) === safeGet("app.currentSlot") ? legacyGid(deviceId()) : `l${deviceId()}-${rec.id}`);

function safeGet(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}

type Rec = Omit<SaveInfo, "gid"> & { gid?: string; state?: State; packed?: Packed };

const describe = (state: State): { tick?: number; summary?: GameSummary } => {
  try {
    const seat = Math.max(0, rules.seats(state).findIndex((p) => p.controller === "human"));
    return { tick: rules.tickOf(state), summary: rules.summary(state, seat) };
  } catch {
    // another game's save, or a broken one: listed by its name
    return {};
  }
};

export async function listSaves(): Promise<SaveInfo[]> {
  const all = (await tx("readonly", (s) => s.getAll())) as Rec[];
  return all.map(({ id, gid, name, savedAt, state, tick, summary }) => ({ id, gid: gidOf({ id, gid }), name, savedAt, ...(state === undefined ? { tick, summary } : describe(state)) })).sort((a, b) => b.savedAt - a.savedAt);
}

/** A game to keep: as its worker packed it (with what the list says about it), or the state itself (one fetched). */
export type Kept = { packed: Packed; tick?: number; summary?: GameSummary } | { state: State };

/** Keeps the game (over slot `id` when given) as last played at `at`; returns its slot. */
export async function saveGame(name: string, game: Kept, gid: string, id?: number, at = Date.now()): Promise<number> {
  const kept = "packed" in game ? game : { packed: await pack(JSON.stringify(game.state)), ...describe(game.state) };
  const rec = { gid, name, savedAt: at, packed: kept.packed, tick: kept.tick, summary: kept.summary, ...(id !== undefined ? { id } : {}) };
  return Number(await tx("readwrite", (s) => s.put(rec)));
}

export async function loadSave(id: number): Promise<State | undefined> {
  return (await loadSlot(id))?.state;
}

/** A slot whole: the game, its gid and name, when it was last played. */
export async function loadSlot(id: number): Promise<{ gid: string; name: string; savedAt: number; state: State } | undefined> {
  const rec = (await tx("readonly", (s) => s.get(id))) as Rec | undefined;
  return rec && { gid: gidOf(rec), name: rec.name, savedAt: rec.savedAt, state: rec.packed ? await unpack(rec.packed) : rec.state };
}

export async function deleteSave(id: number): Promise<void> {
  await tx("readwrite", (s) => s.delete(id));
}
