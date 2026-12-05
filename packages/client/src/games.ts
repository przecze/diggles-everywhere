// The player's single-player games, every device's as one list: this device's own (saves.ts) joined with the
// server's (cloudSaves.ts) by the game's id. A game is one row wherever it was played; where the server's copy was
// played later than this device's, the row opens that copy. The main menu's Continue is the first row (the game
// played last, on whichever device), Load game shows them all (the owner, 2026-11-21). What this device has and the
// server lacks (or has older) goes up as the list is read, so every running game reaches the other devices, not
// only the one played last; a game dropped on one device is dropped on the others (the server keeps a mark).
import type { GameSummary } from "@app/kit";
import { rules } from "./game.ts";
import { type CloudMeta, cloudDelete, cloudMetas, uploadGame } from "./cloudSaves.ts";
import { deleteSave, deviceId, legacyGid, listSaves, loadSlot } from "./saves.ts";

export interface Game {
  gid: string;
  name: string;
  /** When it was last played, on whichever device. */
  at: number;
  summary?: GameSummary;
  /** Its slot on this device, when it has one. */
  local?: number;
  /** The server's slot to open it from: the copy there was played later (or this device has none). */
  cloud?: string;
  /** The device that played it last, when it wasn't this one. */
  device?: string;
}

const stored = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};

/** Clocks of two devices differ a little: a copy counts as newer from this much. */
const SLACK = 5000;

/** Which game a slot on the server holds; null for what isn't a game of this list (another game's, an old named save). */
function slotGid(m: CloudMeta): string | null {
  if (m.game && m.game !== rules.id) return null;
  if (m.slot.startsWith("game-")) return m.gid ?? m.slot.slice(5);
  // (From before games had ids: a device's running game. Its mark of deletion means nothing: the game moved to its id.)
  const old = /^current-(.+)$/.exec(m.slot);
  return old && !m.deleted ? legacyGid(old[1]) : null;
}

/** What went up this session (by gid: when it was played), so a list read twice sends nothing twice. */
const sent = new Map<string, number>();
let sending = Promise.resolve();

/** Every running game of the player, the last played first. */
export async function allGames(): Promise<Game[]> {
  const me = deviceId();
  const [local, metas] = await Promise.all([listSaves().catch(() => []), cloudMetas()]);
  const cur = Number(stored("app.currentSlot")) || undefined;
  const curAt = Number(stored("app.currentAt")) || 0;
  const games = new Map<string, Game>();
  // (The game being played is a few seconds ahead of its slot.)
  for (const l of local) games.set(l.gid, { gid: l.gid, name: l.name, at: l.id === cur ? Math.max(l.savedAt, curAt) : l.savedAt, summary: l.summary, local: l.id });
  const there = new Map<string, CloudMeta>();
  for (const m of metas ?? []) {
    const gid = slotGid(m);
    // (The list is newest first: a game under its id and under an old slot is taken where it was played last.)
    if (!gid || there.has(gid) || (m.slot === `current-${me}` && games.has(gid))) continue;
    there.set(gid, m);
    const mine = games.get(gid);
    if (m.deleted) {
      // Dropped on another device since this one played it; played on here after that, it lives (and goes up again).
      if (mine && mine.at <= m.savedAt && mine.local !== cur) {
        void deleteSave(mine.local!).catch(() => undefined);
        games.delete(gid);
      }
    } else if (!mine) games.set(gid, { gid, name: m.name, at: m.savedAt, summary: m.summary, cloud: m.slot, device: m.deviceId === me ? undefined : m.device });
    else if (m.deviceId !== me && m.savedAt > mine.at + SLACK) Object.assign(mine, { name: m.name, at: m.savedAt, summary: m.summary ?? mine.summary, cloud: m.slot, device: m.device });
  }
  if (metas)
    for (const g of games.values()) {
      const m = there.get(g.gid);
      const up = g.local !== undefined && !g.cloud && (!m || m.deleted || !m.slot.startsWith("game-") || m.savedAt < g.at - 30_000);
      if (!up || (sent.get(g.gid) ?? 0) >= g.at - 30_000) continue;
      sent.set(g.gid, g.at);
      const id = g.local!;
      sending = sending.then(async () => {
        const rec = await loadSlot(id).catch(() => undefined);
        if (rec) await uploadGame(rec.gid, rec.name, rec.savedAt, rec.state);
      });
    }
  return [...games.values()].sort((a, b) => b.at - a.at);
}

/** Where a game opens: the server's later copy, the game going on, or its slot here. */
export const gameLink = (g: Game) => (g.cloud ? `#play?cloud=${encodeURIComponent(g.cloud)}` : String(g.local) === stored("app.currentSlot") ? "#play" : `#play?load=${g.local}`);

/** Drops a game here and on the server (whose mark drops it on the other devices). */
export async function dropGame(g: Game) {
  if (g.local !== undefined) await deleteSave(g.local).catch(() => undefined);
  await cloudDelete(`game-${g.gid}`);
  if (g.cloud && g.cloud !== `game-${g.gid}`) await cloudDelete(g.cloud);
}

/**
 * The server's copy of game `gid` when another device played it after `at`: the page that has the game open (or is
 * about to go on with it) takes that copy instead, so a tab left open never plays an old moment over a newer one.
 */
export async function laterCopy(gid: string, at: number): Promise<string | null> {
  const me = deviceId();
  const m = (await cloudMetas())?.find((x) => slotGid(x) === gid);
  return m && !m.deleted && m.deviceId !== me && m.savedAt > at + SLACK ? m.slot : null;
}
