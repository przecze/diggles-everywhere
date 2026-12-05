// Single player: the authoritative game session runs here, off the main thread, on the real clock.
// The page sends { msg, seat } (server/src ClientMessage) and gets { msg, to } back; { replay: id } asks
// for the last stretch of play (a feedback note's replay), answered as { replay: id, data }.
// (postMessage copies the state as it is called: the session need not clone it first.)
//
// The page says when a state has reached it ({ got }). No more than two states are on their way at once: while the
// page is behind (a slow phone, a hidden tab catching up, a fast-forward), the newest state waits here in place of
// the ones before it, with their events, instead of piling up in the page's queue: a real level's state is big, and a
// queue of them ran a headless browser out of memory (2026-11-14). A page that never answers is sent to anyway after
// two seconds.
//
// A state goes as what changed since the last one sent ({ t: "delta" }, server/src/delta.ts; connection.ts puts it
// together again): a colony's state is a megabyte, most of it the level's tiles and the catalog, which stay as they
// were from tick to tick, and copying all of it to the page ten times a second cost a phone two frames each time (the owner
// 2026-11-22: the picture jumping on his S22). The change is worked out as a state leaves, against a copy kept here.
//
// { pack: id, wrap? } asks for the game as it is kept ({ pack: id, state, wrapped?, tick }, packed.ts): its JSON
// gzipped here, so saving never holds the page up; `wrap` is a JSON text the state is put into as its "state" (the
// server's copy goes up with its description).
import { GameSession, type ClientMessage, type Delta, type ServerMessage, diff, patch } from "@app/server";
import { rules } from "@app/game";
import { pack } from "./packed.ts";

type Out = { msg: ServerMessage; to?: number };
let flying = 0;
let last = 0;
let held: Out | null = null;
/** What each seat's page has (the copy the next change is taken against). */
const sent = new Map<number | undefined, unknown>();
function post(out: Out) {
  flying++;
  last = Date.now();
  const m = out.msg as Extract<ServerMessage, { t: "state" }>;
  const d = diff(sent.get(out.to), m.state);
  // (The change's new values are the running game's own objects: the copy kept must not change with them.)
  if (d) sent.set(out.to, patch(sent.get(out.to), structuredClone(d)));
  postMessage({ msg: { t: "delta", d, events: m.events, speed: m.speed } satisfies { t: "delta"; d: Delta | undefined; events: unknown[]; speed: number }, to: out.to });
}
function send(msg: ServerMessage, to?: number) {
  if (msg.t !== "state") return postMessage({ msg, to });
  if (held && held.to !== to) post(held), (held = null);
  if (flying < 2 || Date.now() - last > 2000) {
    if (held) (msg = { ...msg, events: [...(held.msg as typeof msg).events, ...msg.events] }), (held = null);
    return post({ msg, to });
  }
  held = { msg: held ? { ...msg, events: [...(held.msg as typeof msg).events, ...msg.events] } : msg, to };
}
const session = new GameSession(rules, send as never, { sendCopies: true });

onmessage = (e: MessageEvent<{ msg?: ClientMessage; seat?: number; replay?: number; got?: number; pack?: number; wrap?: string }>) => {
  if (e.data.got) {
    flying = Math.max(0, flying - 1);
    if (held) {
      const h = held;
      held = null;
      post(h);
    }
    return;
  }
  if (e.data.pack !== undefined) {
    const id = e.data.pack;
    const s = session.state;
    if (!s) return postMessage({ pack: id });
    // (Turned into text at once, as the game stands now; the gzip runs beside the clock.)
    const json = JSON.stringify(s);
    const tick = rules.tickOf(s as never);
    const wrap = e.data.wrap;
    void Promise.all([pack(json), wrap === undefined ? undefined : pack(`${wrap.slice(0, -1)}${wrap.length > 2 ? "," : ""}"state":${json}}`)]).then(([state, wrapped]) =>
      (postMessage as (m: unknown, t: Transferable[]) => void)({ pack: id, state, wrapped, tick }, [state, wrapped].flatMap((p) => (p && "z" in p ? [p.z] : []))),
    );
    return;
  }
  if (e.data.replay !== undefined) return postMessage({ replay: e.data.replay, data: session.replay() });
  if (e.data.msg) session.handle(e.data.msg as ClientMessage<never, never>, e.data.seat);
};
