// A multiplayer room's chat inside the game (2026-11-14: "very discreet on hud, just a line below the newsticker:
// Bob is typing... or Bob: hi", "in newsticker on tap you see full history with chat msgs AND newsticker items and
// The agent's updates (updates expandable for more details but subsequent always collapsed to one item)", "when typing you
// can easily include the current game screenshot", "and you have reactions", "on desktop with hotkey like tilde",
// "send messages and read messages with coplayer including when they are not there easily without switching apps").
//
// The platform's half (ViewContext.chat): the room's lines travel over the host's socket (mpChat, mpTyping, mpReact;
// the host keeps them and rings a player who is away), a picture goes up to the playtest chat's store first
// (/__chat/img), the game's updates come from the playtest chat's timeline (its "deploy" events). The game places the
// line (under its newsticker) and gives its news; this draws the line and the conversation.
import type { ChatNews, GameChat } from "@app/kit";
import type { ChatMessage } from "../community/shared.ts";
import { esc } from "./pages/common.ts";
import { tr } from "./i18n/index.ts";
import { mergeChat, type ChatLine, type JournalLine, type MpLink } from "./mp.ts";
import { ROOM_REACTIONS } from "../../host/src/protocol.ts";
import { snapshot } from "./feedback/index.ts";
import { uploadPicture } from "./community/api.ts";
import { applyStyles } from "./css.ts";

/** How long a line stays on the HUD after it came (the game's own newsticker lines last minutes; words go sooner). */
const SHOWN_MS = 25_000;
/** "Bob is typing…" this long after the last key of theirs (they send one every TYPING_EVERY_MS while typing). */
const TYPING_MS = 5_000;
const TYPING_EVERY_MS = 2_500;

/** The host's own lines and the journal's are English keys with their names apart: put into the player's language. */
const said = (l: ChatLine) => (l.from ? l.text : tr(l.text, ...(l.args ?? [])));
const put = (text: string, l: JournalLine) => (l.args ? tr(text, ...l.args.map((a) => tr(a))) : tr(text));
const hhmm = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const dataBlob = (url: string) => fetch(url).then((r) => r.blob());

export function coopChat(mp: MpLink, room: string, me: () => string, openAtStart: boolean): GameChat {
  let lines: ChatLine[] = [];
  const typing = new Map<string, number>();
  const seenKey = `coopChatSeen:${room}`;
  let seen = Number((() => {
    try {
      return localStorage.getItem(seenKey);
    } catch {
      return 0;
    }
  })() ?? 0);
  let news: () => ChatNews[] = () => [];
  /** The players' doings (host journal lines with `by`), by number. */
  let log: JournalLine[] = [];
  let goTile: ((tile: number) => void) | null = null;
  let updates: ChatMessage[] | null = null;
  let shot = "";
  let withShot = false;
  let pending = openAtStart;
  let lastTyped = 0;

  const line = document.createElement("div");
  line.className = "coopLine";
  line.dataset.el = "coopChatLine";
  const box = document.createElement("div");
  box.className = "coopChat";
  box.dataset.el = "coopChat";
  box.hidden = true;
  box.innerHTML = `<div class="feed"></div><div class="rxPick" hidden>${ROOM_REACTIONS.map((e) => `<button type="button" data-e="${e}">${e}</button>`).join("")}</div><form><button type="button" class="cam" title="${esc(tr("Send the game as it looks now"))}">📷</button><input maxlength="300" enterkeyhint="send" autocomplete="off" placeholder="${esc(tr("Say something…"))}"><button type="submit" class="send" title="${esc(tr("Send"))}">➤</button><button type="button" class="x" title="${esc(tr("Close"))}">✕</button></form>`;
  document.body.append(box);
  const feed = box.querySelector<HTMLElement>(".feed")!;
  const input = box.querySelector("input")!;
  const cam = box.querySelector<HTMLButtonElement>(".cam")!;
  const pick = box.querySelector<HTMLElement>(".rxPick")!;
  let pickFor = 0;

  const isOpen = () => !box.hidden;
  const markSeen = () => {
    seen = Math.max(seen, lines.at(-1)?.n ?? 0);
    try {
      localStorage.setItem(seenKey, String(seen));
    } catch {
      // (a private window: unread counts start over)
    }
  };

  // ---- the line on the HUD ---------------------------------------------------------------------------
  let fade = 0;
  function drawLine() {
    clearTimeout(fade);
    const now = Date.now();
    for (const [who, until] of typing) if (until < now) typing.delete(who);
    const last = lines.at(-1);
    const unread = lines.filter((l) => (l.n ?? 0) > seen && l.from && l.from !== me()).length;
    let html = "";
    if (isOpen()) html = "";
    else if (typing.size) html = `<i>${esc(tr("%1 is typing…", [...typing.keys()].join(", ")))}</i>`;
    else if (last && now - last.at < SHOWN_MS) html = `${last.from ? `<b class="${last.from === me() ? "me" : ""}">${esc(last.from)}:</b> ` : ""}${esc(said(last) || "📷")}`;
    else if (unread) html = `<span class="dim">💬 ${esc(tr("%1 new", unread))}</span>`;
    else html = `<span class="dim">💬</span>`;
    line.innerHTML = html;
    line.classList.toggle("quiet", !typing.size && !(last && now - last.at < SHOWN_MS));
    line.hidden = isOpen();
    // (Again when what shows runs out: a line's time, someone's typing.)
    const next = Math.min(...[...typing.values()].map((u) => u - now), last && now - last.at < SHOWN_MS ? SHOWN_MS - (now - last.at) : Infinity);
    if (Number.isFinite(next)) fade = window.setTimeout(drawLine, Math.max(200, next + 50));
  }
  line.addEventListener("click", (e) => (e.stopPropagation(), toggle()));

  // ---- the conversation -----------------------------------------------------------------------------
  type Item = { at: number; html: string; go?: () => void } | { at: number; ups: ChatMessage[] };
  function drawFeed() {
    const items: Item[] = [];
    const oldest = Math.min(lines[0]?.at ?? Infinity, ...news().map((n) => n.at), Date.now() - 2 * 86_400_000);
    for (const l of lines) {
      const mine = l.from === me();
      const chips = Object.entries(l.react ?? {})
        .map(([e, who]) => `<button type="button" class="rc${who.includes(me()) ? " on" : ""}" data-n="${l.n}" data-e="${e}" title="${esc(who.join(", "))}">${e}${who.length > 1 ? ` ${who.length}` : ""}</button>`)
        .join("");
      items.push({
        at: l.at,
        html: l.from
          ? `<div class="msg${mine ? " mine" : ""}" data-n="${l.n ?? ""}"><span class="t">${hhmm(l.at)}</span><b>${esc(l.from)}</b> ${esc(l.text)}${l.img ? `<img class="shot" src="/__chat/img/${esc(l.img)}" loading="lazy" alt="">` : ""}${chips ? `<span class="rcs">${chips}</span>` : ""}${l.n ? `<button type="button" class="rx" title="${esc(tr("React"))}">☺</button>` : ""}</div>`
          : `<div class="sys"><span class="t">${hhmm(l.at)}</span>${esc(said(l))}</div>`,
      });
    }
    // The players' doings as the room keeps them (the host's journal: kept over a reload, unlike the newsticker's).
    for (const j of log) items.push({ at: j.at, html: `<div class="news did"><span class="t">${hhmm(j.at)}</span><b>${esc(j.by ?? "")}</b> ${esc(put(j.body, j))}</div>`, ...(j.tile !== undefined && goTile ? { go: ((t) => () => goTile!(t))(j.tile) } : {}) });
    const got = news();
    for (const n of got) items.push({ at: n.at, html: `<div class="news" data-color="${esc(n.color ?? "#ddd")}"><span class="t">${hhmm(n.at)}</span>${esc(n.text)}</div>`, ...(n.go ? { go: n.go } : {}) });
    for (const u of updates ?? []) if (u.at >= oldest) items.push({ at: u.at, ups: [u] });
    items.sort((a, b) => a.at - b.at);
    // Updates one after another are one item (the owner: "subsequent always collapsed to one item"), its lines folded.
    const merged: Item[] = [];
    for (const it of items) {
      const prev = merged.at(-1);
      if ("ups" in it && prev && "ups" in prev) prev.ups.push(...it.ups), (prev.at = it.at);
      else merged.push("ups" in it ? { at: it.at, ups: [...it.ups] } : it);
    }
    const gos: (() => void)[] = [];
    feed.innerHTML =
      merged
        .map((it) => {
          if ("ups" in it) {
            const all = it.ups.flatMap((u) => u.sys?.lines ?? []);
            const n = it.ups.reduce((s, u) => s + (u.sys?.n ?? 1), 0);
            return `<details class="upd"><summary><span class="t">${hhmm(it.at)}</span>🚀 ${esc(n > 1 ? tr("%1 updates to the game", n) : tr("An update to the game"))}</summary>${all.length ? `<ul>${all.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}</details>`;
          }
          if (!it.go) return it.html;
          gos.push(it.go);
          return it.html.replace('<div class="news', `<div data-go="${gos.length - 1}" class="go news`);
        })
        .join("") || `<p class="empty">${esc(tr("No messages yet: say hello."))}</p>`;
    applyStyles(feed);
    for (const el of feed.querySelectorAll<HTMLElement>("[data-go]")) el.addEventListener("click", () => (gos[Number(el.dataset.go)](), close()));
    feed.scrollTop = feed.scrollHeight;
  }

  feed.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.classList.contains("rc")) return void mp.lobby({ t: "mpReact", n: Number(t.dataset.n), emoji: t.dataset.e! });
    if (t.classList.contains("rx")) {
      pickFor = Number(t.closest<HTMLElement>(".msg")?.dataset.n);
      const r = t.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      pick.style.top = `${r.bottom - b.top + 2}px`;
      pick.hidden = false;
      return;
    }
    if (t instanceof HTMLImageElement && t.classList.contains("shot")) {
      const big = document.createElement("div");
      big.className = "coopShotBig";
      big.innerHTML = `<img src="${esc(t.src)}" alt="">`;
      big.addEventListener("click", () => big.remove());
      document.body.append(big);
    }
    pick.hidden = true;
  });
  pick.addEventListener("click", (e) => {
    const emoji = (e.target as HTMLElement).dataset.e;
    if (emoji && pickFor) void mp.lobby({ t: "mpReact", n: pickFor, emoji });
    pick.hidden = true;
  });

  const drawCam = () => {
    cam.classList.toggle("on", withShot && !!shot);
    cam.style.backgroundImage = withShot && shot ? `url(${shot})` : "";
    cam.textContent = withShot && shot ? "" : "📷";
  };
  cam.addEventListener("click", () => ((withShot = !withShot && !!shot), drawCam(), input.focus()));

  function place() {
    const anchor = line.parentElement?.getBoundingClientRect();
    const vh = window.visualViewport?.height ?? innerHeight;
    const top = Math.round((anchor?.bottom ?? 40) + 2);
    const wide = !!anchor && anchor.width >= 380;
    // (A sideways phone keeps the right-hand 72 px for its navigation bar.)
    const sideways = innerWidth > innerHeight && innerHeight < 520;
    Object.assign(box.style, {
      top: `${top}px`,
      left: `${wide ? Math.round(anchor.left) : 8}px`,
      width: `${wide ? Math.round(anchor.width) : innerWidth - 16 - (sideways ? 72 : 0)}px`,
      maxHeight: `${Math.max(160, Math.min(vh - top - 8, wide ? vh * 0.6 : vh))}px`,
    });
  }

  let opening = false;
  async function open() {
    if (isOpen() || opening) return;
    // The picture first: the game as it looks, without the conversation over it (a slow one isn't waited for long).
    opening = true;
    shot = "";
    await Promise.race([snapshot().then((u) => (shot = u)), new Promise((ok) => setTimeout(ok, 1500))]).catch(() => undefined);
    opening = false;
    box.hidden = false;
    pick.hidden = true;
    drawCam();
    place();
    drawFeed();
    markSeen();
    drawLine();
    // (Each time: an update may have come while it was closed.)
    void fetch("/__chat", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((room: { messages?: ChatMessage[] } | null) => {
          updates = (room?.messages ?? []).filter((m) => m.sys?.type === "deploy");
          if (isOpen()) drawFeed();
        })
        .catch(() => (updates = []));
    // (A phone's keyboard would cover the game at once: there the field is tapped first.)
    if (!document.body.classList.contains("touch")) input.focus();
  }
  function close() {
    if (!isOpen()) return;
    box.hidden = true;
    withShot = false;
    drawCam();
    input.blur();
    drawLine();
  }
  function toggle() {
    if (isOpen()) close();
    else void open();
  }
  box.querySelector(".x")!.addEventListener("click", close);
  addEventListener("resize", () => isOpen() && place());
  window.visualViewport?.addEventListener("resize", () => isOpen() && place());

  input.addEventListener("input", () => {
    if (input.value && Date.now() - lastTyped > TYPING_EVERY_MS) (lastTyped = Date.now()), void mp.lobby({ t: "mpTyping" });
  });
  box.querySelector("form")!.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    const pic = withShot ? shot : "";
    if (!text && !pic) return;
    input.value = "";
    withShot = false;
    drawCam();
    lastTyped = 0;
    let img: string | undefined;
    if (pic)
      try {
        img = await uploadPicture(await dataBlob(pic));
      } catch {
        mp.onError?.(tr("The picture could not be sent."));
      }
    if (text || img) void mp.lobby({ t: "mpChat", text, ...(img ? { img } : {}) });
  });

  // ~ (the key under Escape: Backquote) opens it on a computer, Escape or ~ again (with nothing typed) closes it.
  addEventListener(
    "keydown",
    (e: KeyboardEvent) => {
      const inField = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || (e.target as HTMLElement)?.isContentEditable;
      if (e.code === "Backquote" && !e.ctrlKey && !e.metaKey && !e.altKey && (!inField || (e.target === input && !input.value))) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (isOpen()) close();
        else void open();
      } else if (e.key === "Escape" && isOpen() && !document.querySelector("#feedback.open, #fbPick, #voiceNote")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        close();
      } else if (e.target === input) e.stopPropagation();
    },
    { capture: true },
  );

  // ---- from the host ------------------------------------------------------------------------------
  const wasChat = mp.onChat;
  mp.onChat = (got) => {
    wasChat?.(got);
    for (const l of got) typing.delete(l.from);
    lines = mergeChat(lines, got);
    if (isOpen()) (drawFeed(), markSeen());
    drawLine();
    if (pending) (pending = false), void open();
  };
  mp.onLog = (got) => {
    const have = new Set(log.map((l) => l.n));
    log = [...log, ...got.filter((l) => l.by && !have.has(l.n))].slice(-200);
    if (isOpen()) drawFeed();
  };
  mp.onTyping = (from) => (typing.set(from, Date.now() + TYPING_MS), drawLine());
  drawLine();
  if (pending) setTimeout(() => pending && ((pending = false), void open()), 3000);

  return {
    line,
    toggle,
    news: (get, go) => ((news = get), (goTile = go ?? null)),
    isOpen,
  };
}
