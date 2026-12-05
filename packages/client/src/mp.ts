import type { ChatLine, HostClientMessage, HostServerMessage, JournalLine, MyGame, RoomInfo } from "../../host/src/protocol.ts";
import type { Replay } from "@app/server";
import { patch } from "../../server/src/delta.ts";
import type { Connection } from "./connection.ts";
import { logAction } from "./feedback/recent.ts";

/** The bytes a room sent this page (telemetry.ts): all of it, the biggest message and the last whole state. */
export const roomBytes = { total: 0, biggest: 0, lastFull: 0 };

export type { ChatLine, JournalLine, MyGame, RoomInfo };

/** WebSocket link to the multiplayer host: lobby messages plus a game Connection. */
/** The multiplayer socket's last opens, closes and errors, and the newest link's state (a feedback note carries them). */
const socketLog: string[] = [];
let newest: WebSocket | null = null;
export function socketState(): { state?: string; log?: string[] } {
  if (!newest) return {};
  return { state: ["connecting", "open", "closing", "closed"][newest.readyState], log: socketLog.slice() };
}

export class MpLink implements Connection {
  private ws: WebSocket;
  private readonly ready: Promise<void>;
  /** The last game state the host sent, which the next change is made to. */
  private base: unknown;
  private gameHandlers: ((msg: import("@app/server").ServerMessage) => void)[] = [];
  onRoom: ((room: RoomInfo, you: string) => void) | null = null;
  onPeek: ((room: RoomInfo, mine?: string, you?: string) => void) | null = null;
  onMine: ((games: MyGame[]) => void) | null = null;
  onError: ((message: string) => void) | null = null;
  onClose: (() => void) | null = null;
  onChat: ((lines: ChatLine[]) => void) | null = null;
  /** Another player of the room is typing. */
  onTyping: ((from: string) => void) | null = null;
  onRooms: ((rooms: RoomInfo[]) => void) | null = null;
  /** What another player of the room is at (null: they left). */
  onHere: ((from: string, data: Record<string, unknown> | null) => void) | null = null;
  /** A shared colony: what another player just did. */
  onDid: ((from: string, line: JournalLine) => void) | null = null;
  /** Back in a game: what happened that concerned us while we were away. */
  onRecap: ((lines: JournalLine[]) => void) | null = null;
  /** The room's record of the players' doings (on joining), and each new one (beside onDid): for the chat's history. */
  onLog: ((lines: JournalLine[]) => void) | null = null;

  constructor() {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    this.ws = new WebSocket(`${proto}://${location.host}/mp`);
    newest = this.ws;
    for (const t of ["open", "close", "error"] as const)
      this.ws.addEventListener(t, (e) => {
        socketLog.push(`${new Date().toISOString().slice(11, 19)} ${t}${e instanceof CloseEvent ? ` ${e.code}${e.reason ? ` ${e.reason}` : ""}` : ""}`);
        if (socketLog.length > 8) socketLog.shift();
      });
    this.ready = new Promise((resolve) => this.ws.addEventListener("open", () => resolve(), { once: true }));
    // (States come as what changed since the last one: a colony is too big to send whole five times a second.)
    void this.lobby({ t: "mpDelta" });
    this.ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data) as HostServerMessage;
      // For telemetry: the room's traffic, the biggest message (the whole state on joining) above all.
      const n = typeof e.data === "string" ? e.data.length : 0;
      roomBytes.total += n;
      if (m.t === "game" && m.msg.t === "state") roomBytes.lastFull = n;
      roomBytes.biggest = Math.max(roomBytes.biggest, n);
      if (m.t === "mpRoom") this.onRoom?.(m.room, m.you);
      else if (m.t === "mpPeek") this.onPeek?.(m.room, m.mine, m.you);
      else if (m.t === "mpMine") this.onMine?.(m.games);
      else if (m.t === "mpError") this.onError?.(m.message);
      else if (m.t === "mpChat") this.onChat?.(m.lines);
      else if (m.t === "mpTyping") this.onTyping?.(m.from);
      else if (m.t === "mpRooms") this.onRooms?.(m.rooms);
      else if (m.t === "mpHere") this.onHere?.(m.from, m.data);
      else if (m.t === "mpRecap") this.onRecap?.(m.lines);
      else if (m.t === "mpLog") this.onLog?.(m.lines);
      else if (m.t === "mpDid") (this.onDid?.(m.from, m.line), this.onLog?.([m.line]));
      else if (m.t === "game") {
        if (m.msg.t === "state") this.base = m.msg.state;
        for (const h of this.gameHandlers) h(m.msg);
      } else if (m.t === "gameDelta") {
        this.base = patch(this.base, m.d);
        for (const h of this.gameHandlers) h({ t: "state", state: this.base, events: m.events, speed: m.speed });
      }
    });
    this.ws.addEventListener("close", () => this.onClose?.());
  }

  async lobby(m: HostClientMessage) {
    await this.ready;
    this.ws.send(JSON.stringify(m));
  }

  send(msg: import("@app/server").ClientMessage) {
    logAction(msg);
    void this.lobby({ t: "game", msg });
  }

  /** A room doesn't hand out its history (the host keeps it): no replay from here. */
  replay(): Promise<Replay | null> {
    return Promise.resolve(null);
  }

  onMessage(cb: (msg: import("@app/server").ServerMessage) => void) {
    this.gameHandlers.push(cb);
  }

  /** Resolves once what was sent has left the browser. */
  async flushed() {
    for (let i = 0; i < 40 && this.ws.bufferedAmount > 0; i++) await new Promise((r) => setTimeout(r, 25));
  }

  close() {
    this.ws.close();
  }
}

/** The multiplayer games I'm in (by who I am), asked of the host once; none when it can't be reached in time. */
export function fetchMyGames(timeoutMs = 3000): Promise<MyGame[]> {
  return new Promise((resolve) => {
    let link: MpLink;
    try {
      link = new MpLink();
    } catch {
      return resolve([]);
    }
    const done = (games: MyGame[]) => {
      clearTimeout(timer);
      link.onMine = link.onClose = null;
      link.close();
      resolve(games);
    };
    const timer = setTimeout(() => done([]), timeoutMs);
    link.onMine = (games) => done(games);
    link.onClose = () => done([]);
    void link.lobby({ t: "mpMine" });
  });
}

/** The room's chat with new or changed lines put in (by number; a line without one is new). */
export function mergeChat(had: ChatLine[], lines: ChatLine[]): ChatLine[] {
  const out = had.slice();
  for (const l of lines) {
    const i = l.n === undefined ? -1 : out.findIndex((x) => x.n === l.n);
    if (i >= 0) out[i] = l;
    else out.push(l);
  }
  return out;
}
