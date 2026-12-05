// The main menu: what a player reaches for. On top one big Continue for the game played last, alone or with friends,
// with a line that tells which it is (the owner, 2026-11-13: "big continue button for most recently played game, maybe
// with some line helping you identify it (multi, lava world, last played by a player xh ago)"); under it big icon tiles
// (a word under each, as the original's main menu has its words on its buttons): New game, Load game, Multiplayer,
// Quick game (the Matrix is in the ☰ menu only: the owner, 2026-11-14 "remove Matrix from main menu"). A game with a start screen of its own (kit GameViewModule.menu: the original's picture
// or scene, its fonts) draws these entries itself; the tiles are the plain menu of a game without one. Nothing is saved by hand: every game keeps itself as it is played, and Load game picks
// among the running games ("'load game' selects from running games you have"): the player's own on every device as
// one list (games.ts: this device's joined with the server's, each game once, opened where it was played last), the
// rooms played with friends, and an import of the original's (the game's rules.importSave, EXTRAS importSaves).
// Continue is the newest of all of them, whichever device played it; nothing is offered or asked about devices (the
// owner, 2026-11-21).
import { tr } from "../i18n/index.ts";
import { extra } from "../settings.ts";
import type { MenuContext, MenuEntry, MenuView, RoomSetup } from "@app/kit";
import { coopGame, hasRooms, rules, setMenuView, soloGame, view } from "../game.ts";
import { quietNow } from "../audio.ts";
import { currentLayout, onLayout } from "../screen.ts";
import { ago } from "../cloudSaves.ts";
import { type Game, allGames, dropGame, gameLink } from "../games.ts";
import { flash } from "../feedback/dialogs.ts";
import { BRAND } from "../../brand.ts";
import { esc, panel, playerName } from "./common.ts";
import { currentAbout, importedKey } from "./play.ts";
import { fetchMyGames } from "../mp.ts";
import type { MyGame } from "../../../host/src/protocol.ts";

/** A game with friends, said in a line: who else plays, what the game says of itself, who played last and when. */
function roomLine(g: MyGame, me: string): string {
  const others = g.room.players.map((p) => p.name).filter((n) => n !== me);
  const who = others.length ? tr("With %1", others.join(", ")) : tr("Together");
  const last = g.lastBy && g.active ? (g.lastBy === me ? ago(g.active) : tr("last played by %1 %2", g.lastBy, ago(g.active))) : "";
  return [who, g.summary?.title ?? g.room.title, g.summary?.line ?? "", last].filter(Boolean).join(" · ");
}

/** A game played alone, said in a line: what the game says of itself, the device that played it last when it wasn't this one, and when. */
const gameLine = (g: Game) => [tr("Alone"), g.summary?.line ?? "", g.device ?? "", ago(g.at)].filter(Boolean).join(" · ");

/** An entry of the menu: what the game's own start screen draws (kit MenuEntry), and the plain menu's tile for it. */
interface Entry extends MenuEntry {
  glyph: string;
  shown?: boolean;
}

/** The game files for the game's own start screen (the asset-loader slot, as the game page's). */
async function gameFile(name: string): Promise<Uint8Array | null> {
  const url = `/res/${encodeURIComponent(name)}`;
  for (let k = 0; ; k++) {
    const r = await fetch(url).catch(() => null);
    const page = (r?.headers.get("content-type") ?? "").includes("text/html");
    if (r?.ok && !page) {
      const bytes = await r.arrayBuffer().catch(() => null);
      if (bytes) return new Uint8Array(bytes);
    } else if (r && !r.ok && r.status !== 429 && r.status !== 401 && r.status !== 403 && r.status !== 408 && r.status < 500) return null;
    if (k >= 3) return null;
    await new Promise((ok) => setTimeout(ok, 400 * 2 ** k));
  }
}

/** What the game's own start screen is given (kit MenuContext): the layout, the words, the owner's files. */
const menuContext = (): MenuContext => ({ layout: () => currentLayout(), tr, file: gameFile, muted: quietNow, version: typeof __BUILT__ === "string" ? tr("Version %1", __BUILT__.replace("T", " ")) : undefined });

/**
 * A room's choices in the game's own window (kit RoomKind.setup, MenuView.setup with the room's seats: Diggles' Host
 * game page), drawn on its start screen over the page (`host`: the page's stage); `done` gets the scenario chosen and
 * a line saying it, or null when the host went back. False when the game has no such window here (no start screen of
 * its own, or not the owner's files to draw it).
 */
export async function roomSetup(host: HTMLElement, kind: string, room: RoomSetup, done: (scenario: string | null, about?: string) => void): Promise<boolean> {
  const layer = document.createElement("div");
  layer.className = "roomSetup";
  host.append(layer);
  // (No opening film here: the start screen is only the window's backdrop.)
  const own = (await view.menu?.(layer, menuContext()).catch(() => null)) ?? null;
  if (!own?.setup) {
    own?.destroy();
    layer.remove();
    return false;
  }
  setMenuView(own);
  const off = onLayout(() => own.relayout());
  own.set([]);
  own.setup(
    kind,
    (scenario, about) => {
      off();
      setMenuView(null);
      own.destroy();
      layer.remove();
      done(scenario, about);
    },
    room,
  );
  return true;
}

export async function startMenu(stage: HTMLElement) {
  // Continue: the game played last. This device's own at once; a game with friends played since takes its place.
  let cont: { line: string; go: () => void } | null = null;
  const entries = (): Entry[] =>
    [
      { id: "continue", glyph: "▶", label: tr("Continue"), line: cont?.line ?? "", main: true, go: () => cont?.go(), shown: !!cont },
      { id: "new", glyph: "✚", label: tr("New game"), go: () => (own && rules.starts?.length ? startList() : newGame()) },
      { id: "load", glyph: "📂", label: tr("Load game"), go: () => (own ? void loadList() : void loadPanel()) },
      // A single-player game shows no multiplayer (the owner, 2026-11-08).
      { id: "rooms", glyph: "👥", label: coopGame() ? tr("Play together") : tr("Multiplayer"), go: () => (location.hash = "#lobby"), shown: hasRooms() },
      { id: "quick", glyph: "⚡", label: tr("Quick game"), go: () => (location.hash = "#play?quick"), shown: !soloGame() },
    ].filter((e) => e.shown !== false);

  let listing = false;
  // New game in the game's own menu, for a game with several ways to begin (kit GameRules.starts: the original's
  // Introduction, Campaign, Skirmish): those as its entries, Back set apart.
  const startList = () => {
    if (!own) return;
    listing = true;
    own.set([
      ...(rules.starts ?? []).map((st) => ({ id: `start${st.id}`, label: tr(st.label), go: () => begin(st) })),
      { id: "back", label: tr("Back"), apart: true, go: () => ((listing = false), draw()) },
    ]);
  };
  // A way to begin that asks its choices first (kit starts' `setup`: the original's skirmish window) opens the game's
  // own window for them; back from it is New game's list again.
  const begin = (st: NonNullable<typeof rules.starts>[number]) => {
    if (st.setup && own?.setup) own.setup(st.id, (scenario) => (scenario === null ? startList() : (location.hash = startLink(scenario))));
    else location.hash = startLink(st.scenario);
  };

  // Load game in the game's own menu: the running games as its entries (name, line; a game of this device can be
  // dropped), Back set apart. What the classic panel has beyond that (other devices, an import) opens it.
  const loadList = async () => {
    if (!own) return;
    listing = true;
    const back = { id: "back", label: tr("Back"), apart: true, go: () => ((listing = false), draw()) };
    own.set([{ id: "looking", label: tr("Looking…"), off: true, go: () => undefined }, back]);
    const [local, games, me] = await Promise.all([allGames(), hasRooms() ? fetchMyGames() : Promise.resolve([]), playerName()]);
    if (!listing) return;
    const rows: (MenuEntry & { at: number })[] = [
      ...local.map((g) => ({
        at: g.at,
        id: `game${g.gid}`,
        label: g.name,
        line: gameLine(g),
        go: () => (location.hash = gameLink(g)),
        drop: () => void dropGame(g).then(loadList),
      })),
      ...games
        .filter((g) => !g.over && g.room.started)
        .map((g) => ({ at: g.active ?? 0, id: `room${g.room.id}`, label: g.room.title, line: roomLine(g, me), go: () => (location.hash = `#play?room=${g.room.id}`) })),
    ].sort((a, b) => b.at - a.at);
    const more = rules.importSave && extra("importSaves");
    own.set([
      ...(rows.length ? rows : [{ id: "none", label: tr("No running games yet."), off: true, go: () => undefined }]),
      ...(more ? [{ id: "more", label: tr("More…"), go: () => void loadPanel() }] : []),
      back,
    ]);
  };

  // The game's own start screen (its picture or scene, its fonts: GameViewModule.menu) draws the entries; a game
  // without one, or without its files here, gets the plain menu below.
  let own: MenuView | null = null;
  own = await view.menu?.(stage, { ...menuContext(), video: (n) => `/video/${encodeURIComponent(n)}` }).catch(() => null) ?? null;
  const root = document.createElement("div");
  let draw: () => void;
  if (own) {
    root.className = "menuOver";
    setMenuView(own);
    onLayout(() => own.relayout());
    draw = () => !listing && own.set(entries());
  } else {
    root.className = "mainMenu";
    root.innerHTML = `<h1>${esc(BRAND.name)}</h1><button class="menuContinue" data-el="menuContinue" hidden><span class="glyph">▶</span><span class="word">${esc(tr("Continue"))}</span><small></small></button><div class="menuTiles"></div>`;
    const cb = root.querySelector<HTMLButtonElement>(".menuContinue")!;
    cb.onclick = () => cont?.go();
    draw = () => {
      cb.hidden = !cont;
      cb.querySelector("small")!.textContent = cont?.line ?? "";
      const tiles = root.querySelector<HTMLElement>(".menuTiles")!;
      tiles.replaceChildren(
        ...entries()
          .filter((e) => e.id !== "continue")
          .map((e) => {
            const b = document.createElement("button");
            b.className = "menuTile";
            b.dataset.el = `menu${e.id[0].toUpperCase()}${e.id.slice(1)}`;
            b.innerHTML = `<span class="glyph">${e.glyph}</span><span class="word">${esc(e.label)}</span>`;
            b.onclick = () => e.go();
            return b;
          }),
      );
    };
    // The owner's backdrop (/res/ui/menu.png, the asset-loader slot), when it's there.
    void fetch("/res/ui%2Fmenu.png", { method: "HEAD" })
      .then((r) => r.ok && (r.headers.get("content-type") ?? "").startsWith("image/") && root.style.setProperty("--menu-art", "url(/res/ui%2Fmenu.png)"))
      .catch(() => undefined);
  }
  root.insertAdjacentHTML("beforeend", `<p class="menuNote"></p>`);
  stage.append(root);
  const offer = (line: string, go: () => void) => {
    cont = { line, go };
    draw();
  };
  const mine = currentAbout();
  if (mine) cont = { line: [tr("Alone"), mine.title, mine.line, mine.at ? ago(mine.at) : ""].filter(Boolean).join(" · "), go: () => (location.hash = "#play") };
  draw();
  // Come from a game's own "Load game" (#menu?load): the load list at once.
  if (/[?&]load\b/.test(location.hash)) entries().find((e) => e.id === "load")?.go();
  // Then the newest of all: the player's games on every device, and the ones with friends.
  let newest = mine?.at ?? 0;
  void allGames().then(([g]) => {
    // (Another game than the one going on here, or that one's later moment on another device.)
    if (!g || g.at <= newest || (!g.cloud && gameLink(g) === "#play")) return;
    newest = g.at;
    offer([tr("Alone"), g.summary?.title ?? g.name, g.summary?.line ?? "", g.device ?? "", ago(g.at)].filter(Boolean).join(" · "), () => (location.hash = gameLink(g)));
  });
  if (hasRooms())
    void Promise.all([fetchMyGames(), playerName()]).then(([games, me]) => {
      const g = games.filter((x) => !x.over && x.room.started).sort((a, b) => (b.active ?? 0) - (a.active ?? 0))[0];
      if (!g || (g.active ?? 0) <= newest) return;
      newest = g.active ?? 0;
      offer(roomLine(g, me), () => (location.hash = `#play?room=${g.room.id}`));
    });
  // Games with friends that have news (EXTRAS asyncGames).
  if (extra("asyncGames") && hasRooms())
    void fetchMyGames().then((games) => {
      const news = games.filter((g) => g.unseen > 0 && !g.over);
      if (!news.length) return;
      const note = root.querySelector<HTMLElement>(".menuNote")!;
      note.insertAdjacentHTML("beforeend", ` <button data-ico="lobby" class="newsBtn">${esc(tr("Your games: %1 with news", news.length))}</button>`);
      note.querySelector<HTMLButtonElement>(".newsBtn")!.onclick = () => (location.hash = "#lobby");
    });
}

/** A new game of a scenario of the game's own ("" the plain one), with the computer players it has by default. */
const startLink = (scenario: string) => `#play?new&ai=${(rules.computerPlayers ?? [1])[0]}${scenario ? `&scenario=${encodeURIComponent(scenario)}` : ""}`;

/** New game: how the game begins (kit GameRules.starts), or how many computer players (a game adds its own options
 * here: setup.options). */
function newGame() {
  if (rules.starts?.length) {
    const p = panel(tr("New game"), "newGamePanel", () => undefined);
    p.body.innerHTML = `<div class="row buttons">${rules.starts.map((st) => `<button data-start="${esc(st.scenario)}" data-ico="play">${esc(tr(st.label))}</button>`).join("")}</div>`;
    p.body.querySelectorAll<HTMLButtonElement>("[data-start]").forEach((b) => (b.onclick = () => (location.hash = startLink(b.dataset.start ?? ""))));
    document.body.append(p.box);
    return;
  }
  const choices = rules.computerPlayers ?? [1, 0, 2, 3];
  // One choice (a campaign): nothing to ask.
  if (choices.length === 1) return void (location.hash = `#play?new&ai=${choices[0]}`);
  const p = panel(tr("New game"), "newGamePanel", () => undefined);
  p.body.innerHTML = `<div class="row"><span>${esc(tr("Computer players"))}</span><select data-ai>${[...choices].sort().map((n) => `<option ${n === choices[0] ? "selected" : ""}>${n}</option>`).join("")}</select></div>
    <div class="row buttons"><button data-go data-ico="play">${esc(tr("Start"))}</button></div>`;
  p.body.querySelector<HTMLButtonElement>("[data-go]")!.onclick = () => {
    const ai = Number(p.body.querySelector<HTMLSelectElement>("[data-ai]")!.value);
    location.hash = `#play?new&ai=${ai}`;
  };
  document.body.append(p.box);
}

/** Load game: the running games (the player's own on every device and the ones with friends, the last played first), and an import of the original's. */
async function loadPanel() {
  const p = panel(tr("Load game"), "loadPanel", () => undefined);
  document.body.append(p.box);
  p.body.innerHTML = `<p class="sub">${esc(tr("Looking…"))}</p>`;
  const [local, games, me] = await Promise.all([allGames(), hasRooms() ? fetchMyGames() : Promise.resolve([]), playerName()]);
  const all = [
    ...local.map((s, i) => ({
      at: s.at,
      row: `<div class="row"><span>${esc(s.name)}<br><small>${esc(gameLine(s))}</small></span><span><button data-load="${i}" data-ico="play">${esc(tr("Continue"))}</button><button data-del="${i}" data-ico="cancel">${esc(tr("Delete"))}</button></span></div>`,
    })),
    ...games
      .filter((g) => !g.over && g.room.started)
      .map((g) => ({ at: g.active ?? 0, row: `<div class="row"><span>${esc(g.room.title)}<br><small>${esc(roomLine(g, me))}</small></span><span><button data-room="${esc(g.room.id)}" data-ico="play">${esc(tr("Continue"))}</button></span></div>` })),
  ].sort((a, b) => b.at - a.at);
  const rows = all.map((x) => x.row);
  const imp = rules.importSave && extra("importSaves") ? `<div class="row"><span>${esc(tr("A saved game of the original"))}</span><label class="fileBtn"><input type="file" accept="${esc(rules.importSave.accept)}" hidden data-import><button type="button" data-ico="upload" data-pick>${esc(tr("Import"))}</button></label></div>` : "";
  p.body.innerHTML = `${rows.join("") || `<p class="sub">${esc(tr("No running games yet."))}</p>`}${imp}`;
  p.body.querySelectorAll<HTMLButtonElement>("[data-load]").forEach((b) => (b.onclick = () => (location.hash = gameLink(local[Number(b.dataset.load)]))));
  p.body.querySelectorAll<HTMLButtonElement>("[data-room]").forEach((b) => (b.onclick = () => (location.hash = `#play?room=${b.dataset.room}`)));
  p.body.querySelectorAll<HTMLButtonElement>("[data-del]").forEach(
    (b) =>
      (b.onclick = async () => {
        await dropGame(local[Number(b.dataset.del)]);
        p.close();
        void loadPanel();
      }),
  );
  const input = p.body.querySelector<HTMLInputElement>("[data-import]");
  p.body.querySelector<HTMLButtonElement>("[data-pick]")?.addEventListener("click", () => input?.click());
  input?.addEventListener("change", async () => {
    const f = input.files?.[0];
    if (!f || !rules.importSave) return;
    try {
      const { state, report } = rules.importSave.read(new Uint8Array(await f.arrayBuffer()), f.name);
      sessionStorage.setItem(importedKey, JSON.stringify({ state, report, name: f.name }));
      location.hash = "#play?imported";
    } catch (err) {
      flash(tr("That file can't be imported: %1", err instanceof Error ? err.message : String(err)));
    }
  });
}

/** When the page was built (vite.config.ts), the line the original's menu shows its version in. */
declare const __BUILT__: string | undefined;
