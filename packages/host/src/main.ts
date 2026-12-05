// Multiplayer host: WebSocket rooms, each running an authoritative GameSession (rooms.ts).
// Dev: proxied by Vite under /mp. Room states are saved so restarts don't lose games.
import { type IncomingMessage, createServer } from "node:http";
import { resolve } from "node:path";
import { rules } from "@app/game";
import type { GameEvent, GameRules } from "@app/kit";
import { WebSocketServer } from "ws";
import { readGameFile } from "../../client/gameFiles.ts";
import { notify } from "../../client/push.ts";
import { Rooms } from "./rooms.ts";

const PORT = Number(process.env.HOST_PORT ?? 8081);

// Something worth a player's attention while they're away (GameEvent.notify): their devices ring
// (push.ts, shared with the page server).
const rooms = new Rooms({
  rules: rules as unknown as GameRules<unknown, unknown, GameEvent>,
  dir: resolve(process.env.APP_ROOMS_DIR ?? "rooms"),
  file: readGameFile,
  notify: (key, note) => void notify(key, note).catch((err) => console.error("push:", err)),
});
rooms.restore();
// Rooms left behind are cleared now and every ten minutes (KEEP_MS in rooms.ts).
const swept = rooms.sweep();
if (swept) console.log(`cleared ${swept} rooms left behind`);
setInterval(() => rooms.sweep(), 600_000).unref();

const http = createServer((_req, res) => {
  res.end("multiplayer host");
});
// (A browser's messages are small: a command, a chat line at most.)
const wss = new WebSocketServer({ server: http, path: "/mp", maxPayload: 64 * 1024 });
wss.on("connection", (ws, req) => {
  const c = rooms.connect((m) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
  }, playerFrom(req));
  ws.on("message", (raw) => {
    let m;
    try {
      m = JSON.parse(String(raw));
    } catch {
      return;
    }
    rooms.message(c, m);
    // A connection that keeps flooding after being told goes.
    if (rooms.flooding(c)) ws.close(1008, "too many messages");
  });
  ws.on("close", () => rooms.disconnect(c));
});

/** Who is playing, as the page server in front says (vite.config.ts multiplayer(); only it can reach this port). */
function playerFrom(req: IncomingMessage): { key: string; name: string } | undefined {
  const raw = req.headers["x-app-player"];
  if (typeof raw !== "string") return undefined;
  try {
    const p = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as { key?: unknown; name?: unknown };
    return typeof p.key === "string" && typeof p.name === "string" ? { key: p.key.slice(0, 80), name: p.name.slice(0, 40) } : undefined;
  } catch {
    return undefined;
  }
}

// (Only the page server on this machine talks to the host: it says who each player is.)
http.listen(PORT, process.env.HOST_BIND ?? "127.0.0.1", () => console.log(`multiplayer host on :${PORT}, ${rooms.rooms.size} saved rooms`));
