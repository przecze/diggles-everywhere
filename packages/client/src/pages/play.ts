// The game page: the game's own view (GameViewModule) mounted in the stage, fed by the session (a worker
// for single player, a room on the host for multiplayer), with what the platform adds around it: the
// game options (pause, speed, save, leave), saving as you play (this device, and the server for your
// other devices), the end of the game, refusals said briefly, bugs reported, and the agent API's hooks.
//
//   #play                 the running game (else a new one)      #play?quick / #play?new&ai=2   a new game
//   #play?scene=<id>      a content entry's test scene (Matrix)   #play?load=<id> / ?cloud=<slot>  a saved game
//   #play?room=<CODE>     a multiplayer room (lobby.ts)          #play?imported                 an imported save
import type { GameSetup, Layout, PlayerSetup, Told } from "@app/kit";
import type { JournalLine } from "../../../host/src/protocol.ts";
import type { ServerMessage } from "@app/server";
import { localConnection, type Connection } from "../connection.ts";
import { MpLink } from "../mp.ts";
import { coopChat } from "../coopChat.ts";
import { coopGame, coopRoom, rules, setPlaying, view as viewModule } from "../game.ts";
import { lang, ownWords, tr } from "../i18n/index.ts";
import { currentLayout, onLayout } from "../screen.ts";
import { quietNow } from "../audio.ts";
import { flash } from "../feedback/dialogs.ts";
import { reportError } from "../feedback/errors.ts";
import { setGameOptions, setRestart } from "../chrome/pageMenu.ts";
import { setAgentHooks } from "../agent.ts";
import { EXTRAS, type Extra, extra, setSetting, settings } from "../settings.ts";
import { deleteSave, deviceId, legacyGid, listSaves, loadSlot, newGid, saveGame } from "../saves.ts";
import { ago, cloudDelete, cloudLoad, gameMeta, uploadPacked } from "../cloudSaves.ts";
import { laterCopy } from "../games.ts";
import { logPlay } from "../feedback/recent.ts";
import { esc, panel, playerName, removeSplash } from "./common.ts";

const CURRENT = "app.current";
/** A single player's clock stops after this long without a touch, a key or the pointer moving (ms). */
const AWAY_MS = 5 * 60 * 1000;

export const importedKey = "app.imported";

/** How often the running game is kept on this device, and how often it goes up to the server (ms). Both also happen
 * as the page is left; neither holds the picture (the game's worker packs it: packed.ts). */
const KEEP_MS = 10_000;
const CLOUD_MS = 60_000;

/** A running single-player game is kept on this device: in its slot (saves.ts), or, from before 2026-11-22, whole in
 * localStorage (taken up once, then gone). */
export function hasCurrent(): boolean {
  try {
    return !!localStorage.getItem("app.currentSlot") || !!localStorage.getItem(CURRENT);
  } catch {
    return false;
  }
}
/** The running game's slot among this device's games (saves.ts), once it has one. */
export function currentSlot(): number | undefined {
  try {
    const v = localStorage.getItem("app.currentSlot");
    return v ? Number(v) : undefined;
  } catch {
    return undefined;
  }
}
function setSlot(id: number | undefined) {
  try {
    if (id === undefined) localStorage.removeItem("app.currentSlot");
    else localStorage.setItem("app.currentSlot", String(id));
  } catch {
    // no storage: the game still runs
  }
}
/** The running game's id on every device (saves.ts). One kept before games had ids is the one the server has as this device's. */
function currentGid(): string {
  try {
    let v = localStorage.getItem("app.currentGid");
    if (!v) localStorage.setItem("app.currentGid", (v = hasCurrent() ? legacyGid(deviceId()) : newGid()));
    return v;
  } catch {
    return legacyGid(deviceId());
  }
}
/** Another game is the running one from here on: its id, and its slot here when it has one. */
function setGame(gid: string, slot: number | undefined) {
  setSlot(slot);
  try {
    localStorage.setItem("app.currentGid", gid);
  } catch {
    // no storage: the game still runs
  }
}
/** What the main menu's Continue says about the running game: its name and line, and when it was last played. */
export function currentAbout(): { title: string; line: string; at: number } | null {
  try {
    const v = JSON.parse(localStorage.getItem("app.currentAbout") ?? "null") as { title: string; line: string } | null;
    return v && hasCurrent() ? { ...v, at: Number(localStorage.getItem("app.currentAt")) || 0 } : null;
  } catch {
    return null;
  }
}
/** When the running game was last played and what the menu says about it. */
function stampCurrent(about?: { title: string; line: string }, at = Date.now()) {
  try {
    localStorage.setItem("app.currentAt", String(at));
    if (about) localStorage.setItem("app.currentAbout", JSON.stringify(about));
  } catch {
    // no storage: the game still runs
  }
}
/** The running game: its slot's; one kept whole in localStorage (before 2026-11-22) was a few seconds ahead of its slot. */
async function current(): Promise<unknown> {
  try {
    const old = JSON.parse(localStorage.getItem(CURRENT) ?? "null");
    if (old) return old;
  } catch {
    // unreadable: the slot's
  }
  const slot = currentSlot();
  return slot === undefined ? null : ((await loadSlot(slot).catch(() => undefined))?.state ?? null);
}
function dropCurrent() {
  try {
    localStorage.removeItem(CURRENT);
    localStorage.removeItem("app.currentSlot");
  } catch {
    // nothing kept
  }
}

/** A new game against the computer: you, then `ai` computer players. */
function newSetup(ai: number, name: string): GameSetup {
  const players: PlayerSetup[] = [{ name: name || tr("You"), controller: "human" }];
  for (let i = 0; i < ai; i++) players.push({ name: tr("Computer %1", i + 1), controller: "ai" });
  return { seed: (Math.random() * 2 ** 31) | 0, players };
}

export async function startPlay(stage: HTMLElement, status: HTMLElement) {
  const q = new URLSearchParams(location.hash.split("?")[1] ?? "");
  const room = q.get("room")?.toUpperCase() ?? null;
  const mp = room ? new MpLink() : null;
  const conn: Connection = mp ?? localConnection();
  let state: unknown = null;
  let seat = 0;
  let speed = room ? 1 : settings().speed || 1;
  /** A room where everyone plays one colony (its kind's `coop`: kit RoomKind), known for sure once the room says its kind. */
  let shared = !!room && coopGame();
  let over = false;

  const host = document.createElement("div");
  host.className = "gameHost";
  stage.append(host);

  const send = (command: unknown) => conn.send({ t: "cmd", command });
  /** My name in the room (the host's, which may differ from the one typed). */
  let you = "";
  // The room's chat in the game (coopChat.ts); `&chat` (a chat push's link) opens it at once.
  const chat = mp && room && extra("coopChat") ? coopChat(mp, room, () => you, q.has("chat")) : undefined;
  // (The view's own hold, ViewContext.hold: set once the clock's holds are, below.)
  let holdView = (_on: boolean) => {};
  const ctx = {
    send,
    get seat() {
      return seat;
    },
    layout: (): Layout => currentLayout(),
    tr,
    ownWords,
    toast: (text: string) => flash(text),
    file: async (name: string) => {
      // A flaky connection must not leave a stand-in for good (the owner, 2026-11-08: models sometimes didn't load
      // until a hard reload): a network error, a 5xx, a 429 or a 401/403/408 (the sign-in being renewed
      // as the page reloads) is tried again with backoff; only a 404 means absent.
      const url = `/res/${encodeURIComponent(name)}`;
      for (let k = 0; ; k++) {
        const r = await fetch(url).catch(() => null);
        // A page instead of the file (a sign-in redirect) is tried again too.
        const page = (r?.headers.get("content-type") ?? "").includes("text/html");
        if (r?.ok && !page) {
          const bytes = await r.arrayBuffer().catch(() => null);
          if (bytes) return new Uint8Array(bytes);
        } else if (r && !r.ok && r.status !== 429 && r.status !== 401 && r.status !== 403 && r.status !== 408 && r.status < 500) return null;
        if (k >= 4) return null;
        await new Promise((ok) => setTimeout(ok, 500 * 2 ** k));
      }
    },
    muted: quietNow,
    extra: (key: string) => key in EXTRAS && extra(key as Extra),
    options: () => document.getElementById("menuSysOptions")?.click(),
    // (Every game keeps itself as it is played: leaving loses nothing.)
    mainMenu: (open?: "load") => (location.hash = open ? "#menu?load" : "#menu"),
    // (The chosen speed stays the player's setting: only this run of the clock is slowed.)
    calm: () => void (!room && speed > 1 && conn.send({ t: "speed", speed: 1 })),
    hold: (on: boolean) => holdView(on),
    // (The game played is over, dropped as a lost or won one is: the next begins from nothing, as Start over does.)
    ...(room ? {} : { newGame: (scenario: string) => startOver(scenario) }),
    ...(chat ? { chat } : {}),
    ...(mp
      ? {
          peers: {
            // (Only a shared colony's others are told where one looks: the host passes it on to the same seat alone.)
            tell: (data: Record<string, unknown>) => void (shared && mp.lobby({ t: "mpHere", data })),
            on: (cb: (from: string, data: Record<string, unknown> | null) => void) => void (mp.onHere = cb),
            did: (cb: (from: string, line: Told) => void) => void (mp.onDid = (from, l) => cb(from, { body: l.body, ...(l.args ? { args: l.args } : {}), ...(l.tile !== undefined ? { at: l.tile } : {}) })),
          },
        }
      : {}),
  };
  const view = await viewModule.mount(host, ctx);
  onLayout(() => view.relayout());
  // Giving a note stops a single player's clock (the owner, 2026-11-07: "the game should freeze when I give
  // feedback"); it runs on at the speed it had after (input under a note is stopped, so nobody changed it meanwhile).
  // And so does leaving it alone (the owner, 2026-11-13: "when i unfocus pwa or browser tab i would expect the game to
  // pause", "sometimes you get distracted and come hours later to all your wiggles dead", "also maybe pause
  // additionally if no input for a while"): the tab hidden or the window out of focus, or no input for AWAY_MS. It
  // runs on by itself when the player is back (the tab seen and in focus again, the first touch or key after a long
  // quiet). Each reason holds the clock by itself; it runs when none is left.
  let heldAt = 0;
  const holds = new Set<string>();
  const pausedBadge = document.createElement("div");
  pausedBadge.className = "pausedBadge";
  pausedBadge.textContent = "⏸";
  pausedBadge.hidden = true;
  host.append(pausedBadge);
  // A game of seats just begun waits for its people to come in (the host's `loading`; the original's "waiting for
  // players..."): who it waits for.
  const waitBadge = document.createElement("div");
  waitBadge.className = "pausedBadge waitBadge";
  waitBadge.dataset.el = "waitBadge";
  waitBadge.dataset.label = "badge: waiting for players";
  waitBadge.hidden = true;
  host.append(waitBadge);
  const holdFor = (why: string, on: boolean) => {
    // A colony shared in a room: the host holds its clock while nobody of the room is watching (rooms.ts `watched`);
    // this page only says whether it is. (Giving a note there doesn't stop the others' game.)
    if (room) {
      if (!shared || why === "note") return;
      const was = holds.size > 0;
      if (on) holds.add(why);
      else holds.delete(why);
      if (was !== holds.size > 0) void mp?.lobby({ t: "mpAway", away: holds.size > 0 });
      return;
    }
    if (on) holds.add(why);
    else holds.delete(why);
    if (holds.size && !heldAt && speed > 0) (heldAt = speed), conn.send({ t: "speed", speed: 0 });
    else if (!holds.size && heldAt) conn.send({ t: "speed", speed: heldAt }), (heldAt = 0);
    pausedBadge.hidden = !(heldAt && (holds.has("away") || holds.has("quiet")));
  };
  const hold = (on: boolean) => holdFor("note", on);
  // The view building what it can't show yet (a new world): the clock held as for a note (ViewContext.hold).
  holdView = (on) => holdFor("view", on);
  // (Not under a probe or an agent's browser: several pages play there at once, none of them in focus; `?away` turns
  // it on there, for the probe of this.)
  if ((!navigator.webdriver && !new URLSearchParams(location.search).has("agent")) || new URLSearchParams(location.search).has("away")) {
    const away = () => holdFor("away", document.hidden || !document.hasFocus());
    document.addEventListener("visibilitychange", away);
    addEventListener("blur", away);
    addEventListener("focus", away);
    let quiet = 0;
    const stir = () => {
      clearTimeout(quiet);
      if (holds.has("quiet")) holdFor("quiet", false);
      quiet = window.setTimeout(() => holdFor("quiet", true), AWAY_MS);
    };
    for (const e of ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"]) addEventListener(e, stir, { passive: true, capture: true });
    stir();
  }
  setPlaying({ view, state: () => state, get seat() { return seat; }, replay: () => conn.replay(), host, hold });
  document.documentElement.lang = lang();

  // Saving as you play: every KEEP_MS into the game's slot on this device (a reload goes on from it, Load game has
  // every game as it was last played, nothing is ever saved by hand), every CLOUD_MS to the server, and both as the
  // page is left. The game's worker packs it (conn.pack): the page never turns a colony into text while it is played.
  let keptAt = 0;
  let cloudAt = 0;
  let keeping = false;
  // When this game was last played (here, or on the device it was taken up from): the stamp its copies carry, so the
  // newest across devices is the one played last, never the one sent or opened last.
  let playedAt = Number(localStorage.getItem("app.currentAt")) || 0;
  // A later copy of this game is being fetched: nothing of this page's older moment is kept any more.
  let superseded = false;
  const about = () => {
    const sum = rules.summary(state, seat);
    return { title: sum.title, line: sum.line };
  };
  /** `leaving`: the page is being left (or the player asked): the server gets it now too. */
  const keep = async (leaving = false) => {
    // (A test scene is nobody's game: it is not kept.)
    if (room || !state || over || superseded || keeping || scene || !conn.pack) return;
    keeping = true;
    try {
      const at = Date.now();
      const s = state;
      const a = about();
      const up = at - cloudAt > (leaving ? KEEP_MS : CLOUD_MS);
      const gid = currentGid();
      const meta = up ? gameMeta(gid, a.title, at, s) : null;
      const got = await conn.pack(meta ? JSON.stringify({ meta }) : undefined);
      if (!got || superseded || over || gid !== currentGid()) return;
      keptAt = playedAt = at;
      const seatNow = Math.max(0, rules.seats(s).findIndex((p) => p.controller === "human"));
      setSlot(await saveGame(a.title, { packed: got.state, tick: got.tick, summary: rules.summary(s, seatNow) }, gid, currentSlot(), at));
      stampCurrent(a, at);
      try {
        localStorage.removeItem(CURRENT);
      } catch {
        // nothing kept there
      }
      if (meta && got.wrapped) (cloudAt = at), void uploadPacked(meta, got.wrapped);
    } catch {
      // storage full or gone: tried again next time
    } finally {
      keeping = false;
    }
  };
  const autosave = () => void (Date.now() - keptAt > KEEP_MS && keep());
  addEventListener("pagehide", () => void keep(true));
  document.addEventListener("visibilitychange", () => document.hidden && void keep(true));
  // Back at a game left open: when another device played it on meanwhile, this page takes that later moment up
  // instead of going on from its old one (and sending the old one over the new).
  const takeLater = () => {
    if (room || scene || over || superseded || document.hidden) return;
    const gid = currentGid();
    void laterCopy(gid, playedAt).then((slot) => {
      if (!slot || superseded || gid !== currentGid()) return;
      superseded = true;
      history.replaceState(null, "", `${location.pathname}${location.search}#play?cloud=${encodeURIComponent(slot)}`);
      location.reload();
    });
  };
  document.addEventListener("visibilitychange", takeLater);
  addEventListener("focus", takeLater);

  let first = true;
  // A room's states come over the network, bunched and late as it pleases: shown as they arrive, everything that
  // moves stalls and then jumps (the view draws between two ticks from the time the last one came; The owner 2026-11-14:
  // "walking and running anims jumpy on desktop coop"). So they wait in a short line and are shown one per tick's
  // length, a little faster while the line is long, all at once when it got far behind (the tab was away).
  type StateMsg = Exclude<ServerMessage, { t: "error" }>;
  const line: StateMsg[] = [];
  let lineTimer = 0;
  let shownAt = 0;
  const pace = () => {
    const base = rules.tickMs / Math.max(1, speed || 1);
    return line.length >= 4 ? base * 0.5 : line.length >= 2 ? base * 0.85 : base;
  };
  const drain = () => {
    lineTimer = 0;
    if (line.length > 20 || document.hidden) while (line.length > 1) show(line.shift()!);
    if (line.length) show(line.shift()!);
    if (line.length) lineTimer = window.setTimeout(drain, Math.max(0, shownAt + pace() - performance.now()));
  };
  conn.onMessage((msg: ServerMessage) => {
    if (msg.t === "error") {
      if (msg.bug) reportError("bug", msg.message, msg.bug);
      flash(refusalText(msg.message)); // the rules refuse in English; i18n.test.ts holds every refusal to its lines
      logPlay(`refused: ${msg.message}`);
      return;
    }
    if (!room || first) return show(msg);
    line.push(msg);
    if (!lineTimer) lineTimer = window.setTimeout(drain, Math.max(0, shownAt + pace() - performance.now()));
  });
  function show(msg: StateMsg) {
    shownAt = performance.now();
    state = msg.state;
    // (In a shared colony another player may have stopped the clock: said, or the still game looks broken.)
    if (shared && msg.speed !== speed) flash(msg.speed ? tr("The game runs on") : tr("The game is paused"));
    speed = msg.speed;
    view.update(state, msg.events as never[]);
    showSpeed();
    if (first) {
      first = false;
      removeSplash();
    }
    const out = rules.outcome(state);
    status.textContent = rules.summary(state, seat).line;
    status.hidden = !extra("statusLine");
    if (out.over && !over) {
      over = true;
      if (!room) dropSlot();
      showOutcome(out.winners);
    }
    autosave();
  }

  // ---- the game options (the menu's first item) and the speed bar -------------------------------------
  const setSpeed = (n: number) => {
    // (A room's clock is the host's; in a shared colony anyone may pause it and let it run on.)
    if (room && !(shared && n <= 1)) return;
    conn.send({ t: "speed", speed: n });
    if (n && !room) setSetting("speed", n);
  };
  const speedBar = document.createElement("div");
  speedBar.className = "speedBar";
  stage.append(speedBar);
  function showSpeed() {
    speedBar.hidden = !!room || !extra("speedBar");
    speedBar.innerHTML = `<button data-s="0" data-ico="pause" title="${esc(tr("Pause"))}" class="${speed === 0 ? "on" : ""}"></button><button data-s="1" data-ico="play" title="${esc(tr("Normal speed"))}" class="${speed === 1 ? "on" : ""}"></button><button data-s="3" data-ico="speed" title="${esc(tr("Fast"))}" class="${speed > 1 ? "on" : ""}"></button>`;
    // On a phone folded to the current speed's button: a tap opens the three, a choice folds them again (the owner's note
    // 2026-11-08: "pause play fast controls ... can be behind a click on mobile").
    speedBar.classList.remove("open");
    speedBar.querySelectorAll<HTMLButtonElement>("[data-s]").forEach(
      (b) =>
        (b.onclick = () => {
          const folded = document.body.matches(".layout-phone, .layout-upright") && !speedBar.classList.contains("open");
          if (folded && b.classList.contains("on")) return void speedBar.classList.add("open");
          speedBar.classList.remove("open");
          setSpeed(Number(b.dataset.s));
        }),
    );
  }
  // The original's keys: keypad + / - change the game's speed, Pause pauses (en-05, original-gameplay.md "Keys").
  const speeds = [0, 1, 2, 4];
  addEventListener("keydown", (e: KeyboardEvent) => {
    if (room || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const i = Math.max(0, speeds.findIndex((n) => n >= speed));
    if (e.code === "NumpadAdd") setSpeed(speeds[Math.min(speeds.length - 1, i + 1)]);
    else if (e.code === "NumpadSubtract") setSpeed(speeds[Math.max(0, i - 1)]);
    else if (e.code === "Pause") setSpeed(speed ? 0 : (settings().speed || 1));
    // F2: the original's quicksave (docs/engine-re.md "Keys the engine binds itself"): the game's own slot, now.
    else if (e.code === "F2" && state && !e.repeat) {
      e.preventDefault();
      void keep(true);
      flash(tr("Saved"));
    }
  });
  setGameOptions(() => {
    const p = panel(tr("Game options"), "gameOptions", () => undefined);
    p.body.innerHTML = `${room && !shared ? "" : `<div class="row"><span>${esc(tr("Speed"))}</span><span>${(room ? [0, 1] : [0, 1, 2, 4]).map((n) => `<button data-s="${n}" class="${speed === n ? "on" : ""}">${n ? `${n}×` : "⏸"}</button>`).join("")}</span></div>`}
      <div class="row buttons">${room ? "" : `<button data-fresh data-ico="new">${esc(tr("Start over"))}</button>`}<button data-menu data-ico="cancel">${esc(tr("Main menu"))}</button></div>`;
    p.body.querySelectorAll<HTMLButtonElement>("[data-s]").forEach((b) => (b.onclick = () => (setSpeed(Number(b.dataset.s)), p.close())));
    p.body.querySelector<HTMLButtonElement>("[data-menu]")!.onclick = () => (location.hash = "#menu");
    // Start over (the owner, 2026-11-08: "completely reset ... without saving or preserving"): the running game is
    // dropped, not kept, and the page loads again from nothing into a new game, so the first load can be watched.
    p.body.querySelector<HTMLButtonElement>("[data-fresh]")?.addEventListener("click", () => startOver());
    document.body.append(p.box);
  });

  // ☰ → Restart the game → are you sure (the owner, 2026-11-08 12:52).
  setRestart(room ? null : () => {
    const p = panel(tr("Restart the game?"), "restartPanel");
    p.body.innerHTML = `<p>${esc(tr("The running game is dropped and the campaign starts from the beginning."))}</p><div class="row buttons"><button data-yes data-ico="ok">${esc(tr("Restart"))}</button><button data-no data-ico="cancel">${esc(tr("Cancel"))}</button></div>`;
    p.body.querySelector<HTMLButtonElement>("[data-yes]")!.onclick = () => startOver();
    p.body.querySelector<HTMLButtonElement>("[data-no]")!.onclick = () => p.close();
    document.body.append(p.box);
  });

  /** The running game is over or given up: gone from this device's games. */
  function dropSlot() {
    const id = currentSlot();
    const gid = currentGid();
    dropCurrent();
    setGame(newGid(), undefined);
    if (id !== undefined) void deleteSave(id).catch(() => undefined);
    // (On the server too, whose mark drops it on the player's other devices.)
    if (!room && !scene) void cloudDelete(`game-${gid}`);
  }
  function startOver(scenario = "") {
    over = true;
    dropSlot();
    history.replaceState(null, "", `${location.pathname}${location.search}#play?new${scenario ? `&scenario=${encodeURIComponent(scenario)}` : ""}`);
    location.reload();
  }

  function showOutcome(winners: number[]) {
    const won = winners.includes(seat);
    const names = winners.map((w) => rules.seats(state)[w]?.name).join(", ");
    // (Nobody won: the colony gone. "%1 won" with no names read " won".)
    const p = panel(won ? tr("You won!") : winners.length ? tr("%1 won", names) : tr("Game over"), "outcomePanel", () => undefined);
    p.body.innerHTML = `<p>${esc(rules.summary(state, seat).line)}</p><div class="row buttons"><button data-again data-ico="new">${esc(tr("New game"))}</button><button data-menu data-ico="cancel">${esc(tr("Main menu"))}</button></div>`;
    p.body.querySelector<HTMLButtonElement>("[data-again]")!.onclick = () => (location.hash = room ? "#lobby" : "#play?quick");
    p.body.querySelector<HTMLButtonElement>("[data-menu]")!.onclick = () => (location.hash = "#menu");
    // Start over (the owner, 2026-11-08: "completely reset ... without saving or preserving"): the running game is
    // dropped, not kept, and the page loads again from nothing into a new game, so the first load can be watched.
    p.body.querySelector<HTMLButtonElement>("[data-fresh]")?.addEventListener("click", () => startOver());
    document.body.append(p.box);
  }

  // ---- the agent API's hooks (agent.ts) ---------------------------------------------------------------
  const startScene = (id: string) => {
    const scene = rules.scenes.find((s) => s.id === id);
    if (!scene) return flash(tr("No such scene: %1", id));
    over = false;
    conn.send({ t: "start", setup: scene.setup });
    flash(scene.what);
  };
  // A saved game goes on with what its game reads from the owner's files brought up to date (GameViewModule.renew).
  const resume = async (state: unknown) => conn.send({ t: "resume", state: (viewModule.renew ? await viewModule.renew(state as never, ctx.file).catch(() => state) : state) as never });
  const begin = async (setup: GameSetup) => conn.send({ t: "start", setup: viewModule.prepare ? await viewModule.prepare(setup, ctx.file) : setup });
  setAgentHooks({ send, start: (id) => (id ? startScene(id) : void begin(newSetup(1, ""))), speed: setSpeed, step: (n) => !room && conn.send({ t: "step", ticks: n }), resume: (s) => !room && conn.send({ t: "resume", state: s as never }) });

  // ---- what to start ----------------------------------------------------------------------------------
  if (mp && room) {
    mp.onError = (m) => flash(m);
    mp.onRoom = (info, me) => {
      you = me;
      shared = coopRoom(info);
      seat = info.players.find((p) => p.name === me)?.seat ?? -1;
      const wait = (info.loading ?? []).filter((n) => n !== me);
      waitBadge.hidden = !wait.length;
      waitBadge.textContent = wait.length ? tr("Waiting for %1…", wait.join(", ")) : "";
      if (!info.started) location.hash = `#lobby?room=${room}`;
    };
    mp.onRecap = (lines) => {
      if (!lines.length) return;
      const p = panel(tr("While you were away"), "recapPanel", () => undefined);
      // A line the game wrote for the journal (kit Told) is in English with its names apart: put into the player's language here.
      const put = (text: string, l: JournalLine) => (l.args ? tr(text, ...l.args.map((a) => tr(a))) : text);
      p.body.innerHTML = lines.map((l) => `<div class="row"><span><b>${esc(l.by ?? put(l.title, l))}</b>${l.body ? ` ${esc(put(l.body, l))}` : ""}</span><small>${esc(ago(l.at))}</small></div>`).join("");
      document.body.append(p.box);
    };
    void mp.lobby({ t: "mpJoin", room, name: await playerName() });
    // (Joined while looking elsewhere: the host takes a newcomer for watching.)
    if (shared && holds.size) void mp.lobby({ t: "mpAway", away: true });
    return;
  }
  const scene = q.get("scene");
  const fresh = q.has("quick") || q.has("new");
  // The view's own notes kept on this device for the game going on (`app.viewNotes`: the newsticker's lines, which a
  // reload brings back) belong to that game only: any other start forgets them.
  // (The game going on, when that is what opens.)
  const going = scene || fresh || q.has("load") || q.has("cloud") || q.has("imported") ? null : await current();
  if (!going)
    try {
      localStorage.removeItem("app.viewNotes");
    } catch {
      /* no storage */
    }
  // A game from the server (another device's, or this game's later moment there): it goes on here under its own id,
  // in the slot this device has for it or a new one, stamped as that device last played it until it is played on.
  const fromCloud = async (slot: string): Promise<boolean> => {
    const got = await cloudLoad(slot);
    if (!got) return false;
    const old = /^current-(.+)$/.exec(slot);
    const gid = got.meta.gid ?? (old ? legacyGid(old[1]) : slot.replace(/^game-/, ""));
    const mine = (await listSaves().catch(() => [])).find((l) => l.gid === gid);
    setGame(gid, mine?.id);
    playedAt = got.meta.savedAt;
    stampCurrent(got.meta.summary && { title: got.meta.summary.title, line: got.meta.summary.line }, playedAt);
    try {
      localStorage.removeItem(CURRENT);
    } catch {
      // nothing kept there
    }
    await saveGame(got.meta.name, { state: got.state }, gid, mine?.id, playedAt).then(setSlot, () => undefined);
    await resume(got.state);
    return true;
  };
  if (scene) {
    // (A scene is no game of the player's: it never goes on in the running game's slot or under its id.)
    setGame(newGid(), undefined);
    playedAt = 0;
    startScene(scene);
  } else if (q.has("load")) {
    const rec = await loadSlot(Number(q.get("load")));
    // (It goes on in its own slot; a later moment of it on another device is taken instead.)
    const later = rec && (await laterCopy(rec.gid, rec.savedAt));
    if (later && (await fromCloud(later))) {
      /* going on from there */
    } else if (rec) {
      setGame(rec.gid, Number(q.get("load")));
      playedAt = rec.savedAt;
      await resume(rec.state);
    } else flash(tr("That saved game is gone."));
  } else if (q.has("cloud")) {
    if (!(await fromCloud(q.get("cloud")!))) flash(tr("That game can't be fetched now."));
  } else if (q.has("imported")) {
    const raw = sessionStorage.getItem(importedKey);
    const imp = raw ? (JSON.parse(raw) as { state: unknown; report: string[]; name: string }) : null;
    if (imp) {
      setGame(newGid(), undefined);
      playedAt = 0;
      await resume(imp.state);
      const p = panel(tr("Imported %1", imp.name), "importPanel", () => undefined);
      p.body.innerHTML = `<p>${esc(tr("What came over:"))}</p><ul>${imp.report.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`;
      document.body.append(p.box);
    }
  } else if (going) {
    // The game going on; another device's later moment of it is taken instead.
    const later = await laterCopy(currentGid(), playedAt);
    if (!(later && (await fromCloud(later)))) await resume(going);
  } else {
    // A new game: a slot and an id of its own (the game played before stays in its slot, for Load game).
    setGame(newGid(), undefined);
    playedAt = 0;
    const setup = newSetup(Number(q.get("ai") ?? rules.computerPlayers?.[0] ?? 1), await playerName());
    // A chosen seed (#play?quick&seed=1): the same level and start again, for players and agents.
    if (q.has("seed") && Number.isInteger(Number(q.get("seed")))) setup.seed = Number(q.get("seed"));
    // A scenario of the game's own (#play?quick&scenario=visit:<cave>): for players and agents.
    if (q.get("scenario")) setup.scenario = q.get("scenario")!;
    await begin(setup);
  }
  if (!room && speed !== 1) conn.send({ t: "speed", speed });
  // A fresh start leaves the address as #play, so a reload goes on with it instead of starting again.
  if (fresh || q.has("load") || q.has("cloud") || q.has("imported")) history.replaceState(null, "", `${location.pathname}${location.search}#play`);
}

/** The rules' refusals with a detail filled in (rules.ts `Can't set it up there: ${why}.`), each with its detail
 * translated; i18nScan.ts refusals() gives the templates and details to i18n.test.ts. */
const REFUSAL_TEMPLATES = ["Can't set it up there: %1."].map((en) => ({
  en,
  re: new RegExp(`^${en.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%\d/g, "(.+)")}$`),
}));

/** A refusal in the interface's language. */
export function refusalText(message: string): string {
  for (const t of REFUSAL_TEMPLATES) {
    const m = t.re.exec(message);
    if (m) return tr(t.en, ...m.slice(1).map((x) => tr(x)));
  }
  return tr(message);
}
