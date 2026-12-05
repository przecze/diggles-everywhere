// The page: the platform around whatever game packages/game is. Sets up the parts every page has (the layers'
// order with Escape / Back, the ☰ menu and its windows (chrome/), Feedback, chat, layouts, sound, full screen,
// install and notifications, offline play, the agent API, telemetry), then the page the address names:
//   #menu (default)  the main menu            #play     the game (pages/play.ts says what it takes)
//   #lobby           multiplayer rooms        #replay   a replay of a stretch of play (a feedback note's)
// and the app's views, which open over the game instead (chrome/views.ts, docs/layers.md): #matrix / #roadmap,
// #catalog, the owner's #admin, #review and #previews. Each runs in a frame of this app on that page alone
// (`?view=1`, `inViewFrame`: no ☰, Feedback or chat of its own: the page around it has them).
import { previewSlug } from "./previewBuild.ts";
import "./asTesterMode.ts";
import { uiTree } from "./shot.ts";
import { setupFeedback } from "./feedback/index.ts";
import { startTelemetry } from "./telemetry.ts";
import { setupChrome } from "./chrome/index.ts";
import { setupOnline } from "./online.ts";
import { setupChat } from "./community/chat.ts";
import { setupInstall } from "./install.ts";
import { reloadPage, restoreFullscreen } from "./fullscreen.ts";
import { setupScreen } from "./screen.ts";
import { padWanted } from "./pad/device.ts";
import { type Lang, filesLangs, lang, languageChanged, setFilesLangs } from "./i18n/index.ts";
import { view } from "./game.ts";
import { localizeDom } from "./i18n/dom.ts";
import { installAgentApi } from "./agent.ts";
import { inViewFrame, isView, lastGamePage, openView, openViewHash, closeView, rememberGamePage, setupViews, viewsOn } from "./chrome/views.ts";
import { adoptEntry, setupLayers, steppingBack } from "./chrome/layers.ts";
import { removeSplash } from "./pages/common.ts";
import { startMenu } from "./pages/menu.ts";
import { startPlay } from "./pages/play.ts";
import { startLobby } from "./pages/lobby.ts";
import { startMatrix } from "./pages/matrix.ts";
import { startReplay } from "./pages/replay.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// The built game: its files stay on the device after the first load (public/sw.js), and it plays offline.
if (import.meta.env.PROD && !previewSlug && !inViewFrame && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => {});

async function main() {
  startTelemetry();
  await learnFilesLangs();
  // The page's own texts (menu, Feedback) in the player's language from the start.
  localizeDom(document.body);
  document.documentElement.lang = lang();
  const stage = $("stage");
  stage.addEventListener("contextmenu", (e) => e.preventDefault());
  setupScreen(stage);
  // The page's own: the ☰ menu and the windows it opens (chrome/). (Not in a view's frame: the page around it has them.)
  if (inViewFrame) document.body.classList.add("inView");
  else {
    // The layers' order, Escape and Back first of all (chrome/layers.ts): their handlers go before everyone's.
    setupLayers();
    setupChrome();
    setupChat();
  }
  installAgentApi();
  window.addEventListener("keydown", (e) => {
    if ((e.target as HTMLElement).closest("textarea, input, select") || e.ctrlKey || e.metaKey) return;
    if (e.key === "m" || e.key === "M") $("mute").click();
  });

  // Simple hash routing; switching pages reloads so each page starts clean.
  // (A reload leaves full screen: the next tap goes back into it, fullscreen.ts.)
  // A view's link (☰'s Admin, How to's Roadmap, a link given on) opens it over the game, which stays as it was.
  window.addEventListener("hashchange", (e) => {
    // (Back over our own history entry: a step back down the layers, chrome/layers.ts.)
    if (steppingBack()) return;
    // (Not within the catalog: its levels are addresses of their own, walked with Back, catalog/page.ts.)
    if (location.hash.startsWith("#catalog") && document.body.classList.contains("catalogPage")) return;
    if (inViewFrame) return isView(location.hash) ? reloadPage() : void parent.postMessage({ appGo: location.hash }, location.origin);
    if (viewsOn() && isView(location.hash)) {
      const to = location.hash;
      adoptEntry(e.oldURL);
      return openView(to);
    }
    if (openViewHash()) closeView();
    reloadPage();
  });
  if (!inViewFrame) setupViews((hash) => (location.hash = hash));
  restoreFullscreen();
  // The address names a view (a link given on, a reload with one open): the game as it was last here under it.
  const viewFirst = !inViewFrame && viewsOn() && isView(location.hash) ? location.hash : "";
  if (viewFirst) history.replaceState(history.state, "", location.pathname + location.search + lastGamePage());
  const route = location.hash.split("?")[0];
  const owner = route === "#admin" || route === "#review" || route === "#previews" ? (route.slice(1) as "admin" | "review" | "previews") : null;
  const page =
    route === "#play" ? "play"
    : route === "#lobby" ? "lobby"
    : route === "#matrix" || route === "#roadmap" || route === "#complete" ? "matrix"
    : route === "#replay" ? "replay"
    : route === "#catalog" ? "catalog"
    : (owner ?? "menu");
  document.body.classList.add(`page-${page}`);
  if (!inViewFrame) setupInstall(page === "menu");
  if (window.top === window && ["menu", "play", "lobby"].includes(page)) rememberGamePage(`#${page}`);
  if (viewFirst) openView(viewFirst);
  const nav: Record<string, string> = { menu: "navMenu", lobby: "navLobby", matrix: route === "#roadmap" ? "navRoadmap" : "navMatrix", replay: "navReplay" };
  if (nav[page]) $(nav[page])?.classList.add("current");
  // (The live UI catalog reads it on every page, the game's or not.)
  Object.assign(window, { __uiTree: () => ({ screen: { w: innerWidth, h: innerHeight }, tree: uiTree(1e6) }) });
  if (!inViewFrame) (setupFeedback(), setupOnline());
  // A game console's browser (or ?pad=1): played with its controller, the game's buttons on it (pad/, GameView.pad).
  if (!inViewFrame && padWanted()) void Promise.all([import("./pad/index.ts"), import("./pad/fromGame.ts")]).then(([pad, g]) => pad.setupPad(g.padFromGame()));
  setTimeout(removeSplash, 20000);
  if (page === "play") return startPlay(stage, $("status"));
  if (page === "lobby") return startLobby(stage);
  if (page === "matrix") return startMatrix(stage, route === "#roadmap" || new URLSearchParams(location.hash.split("?")[1] ?? "").get("tab") === "plan" ? "plan" : "matrix");
  if (page === "replay") return startReplay(stage);
  if (page === "catalog") {
    const [{ showCatalog }, { appRegistry }, { silence }] = await Promise.all([import("./catalog/page.ts"), import("./catalog/appViews.ts"), import("./audio.ts")]);
    removeSplash();
    // (It draws the screens, it doesn't play them: no music, no sounds.)
    silence();
    return showCatalog(stage, appRegistry);
  }
  if (owner) {
    const { showOwnerPage } = await import("./ownerPage.ts");
    removeSplash();
    return showOwnerPage(stage, owner, new URLSearchParams(location.hash.split("?")[1] ?? "").get("tab") ?? "");
  }
  document.body.classList.add("menuPage");
  await startMenu(stage);
  removeSplash();
}

/**
 * The languages the owner's game files speak (GameViewModule.languages), for the automatic language (i18n lang()): a
 * Polish copy alone makes the page Polish. Asked on every load; the first time on a device the page waits for the
 * answer (a few small files, at most 2.5 s), later loads start from the kept answer. An answer that comes later and
 * changes the language (a first visit to a slow server: a Russian installer alone, the page started in English) is
 * taken at once, as a switch in Options is.
 */
async function learnFilesLangs() {
  if (!view.languages || inViewFrame) return;
  const file = async (name: string) => {
    const r = await fetch(`/res/${encodeURIComponent(name)}`).catch(() => null);
    if (!r?.ok || (r.headers.get("content-type") ?? "").includes("text/html")) return null;
    return new Uint8Array(await r.arrayBuffer().catch(() => new ArrayBuffer(0)));
  };
  // (Nothing found, the server not answering: what was known stays.)
  let started = false;
  const asked = view
    .languages(file)
    .then((ls) => {
      if (!ls.length || !setFilesLangs(ls) || !started) return;
      const from = document.documentElement.lang as Lang;
      if (lang() === from) return;
      // The start screen draws its entries in the installer's fonts, chosen for the language it started in (a Russian
      // installer's are Cyrillic): drawn again from the top, in the language now kept on the device.
      if (document.body.classList.contains("menuPage")) return reloadPage();
      document.documentElement.lang = lang();
      for (const fn of [...languageChanged]) fn(from);
      localizeDom(document.body);
    })
    .catch(() => undefined);
  if (!filesLangs().length) await Promise.race([asked, new Promise((ok) => setTimeout(ok, 2500))]);
  started = true;
}

/** What this browser lacks that the page needs (an old iPhone's Safari, an old in-app browser), in words. */
function missing(): string[] {
  const out: string[] = [];
  if (typeof structuredClone === "undefined") out.push("structuredClone");
  if (typeof Worker === "undefined") out.push("Web Workers");
  if (typeof DecompressionStream === "undefined") out.push("DecompressionStream");
  return out;
}

/** The loading splash says why the game can't start, instead of loading forever. */
function cannotStart(why: string) {
  const line = document.querySelector("#splash span:last-of-type");
  if (line) {
    line.textContent = why;
    (line as HTMLElement).style.cssText += ";max-width:min(90vw,520px);text-align:center;line-height:1.4";
  }
}

const lacks = missing();
if (lacks.length)
  cannotStart(`This browser can't run the game (it lacks ${lacks.join(", ")}). On an iPhone or iPad, update iOS; in an app's own browser (Messenger, Instagram), open the page in Safari or Chrome instead.`);
else
  main().catch((e) => {
    console.error(e);
    cannotStart(`The game couldn't start (${e instanceof Error ? e.message : String(e)}). Reload the page; if it keeps happening, open it in Safari, Chrome or Firefox.`);
  });
