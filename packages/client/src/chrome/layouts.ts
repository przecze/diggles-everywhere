// Layouts…: the menu's window with a small picture of the current screen in each layout (upright, sideways,
// one-handed left and right, tablet, desktop), drawn by the game's own view laid out as that layout would
// (../screen.ts previewLayouts), so a player sees what a choice does before taking it. A tap takes it: one-handed
// play is kept on this device; a layout the device isn't held for is shown for this page only (a reload, or
// holding the phone the other way, goes back to the device's own). It never turns the phone; ⟳ does.
import type { Layout } from "@app/kit";
import { turnScreen } from "../fullscreen.ts";
import { tr } from "../i18n/index.ts";
import { type Settings, setSetting, settings } from "../settings.ts";
import { currentLayout, previewLayouts, relayout, toggleTurn } from "../screen.ts";
import { nowPlaying } from "../game.ts";
import { type PageWindow, pageWindow } from "./look.ts";

interface Choice {
  key: string;
  name: string;
  layout: Layout["kind"];
  oneHand: "off" | "left" | "right";
}

function choices(): Choice[] {
  const all: Choice[] = [
    { key: "upright", name: tr("Upright"), layout: "upright", oneHand: "off" },
    { key: "phone", name: tr("Sideways"), layout: "phone", oneHand: "off" },
    { key: "left", name: tr("Left thumb"), layout: "phone", oneHand: "left" },
    { key: "right", name: tr("Right thumb"), layout: "phone", oneHand: "right" },
    { key: "tablet", name: tr("Tablet"), layout: "tablet", oneHand: "off" },
    { key: "desktop", name: tr("Desktop"), layout: "desktop", oneHand: "off" },
  ];
  // The desktop's layout is for a window with a mouse; a phone has no use for it.
  return matchMedia("(pointer: coarse)").matches ? all.filter((c) => c.key !== "desktop") : all;
}

/** Which of the layouts is in use now. */
function current(): string {
  const L = currentLayout();
  return L.hand ?? L.kind;
}

let panel: PageWindow | null = null;

export function toggleLayouts() {
  if (panel) return panel.close();
  const list = choices();
  const now = current();
  const coarse = matchMedia("(pointer: coarse)").matches;
  panel = pageWindow(
    "layoutsPanel",
    tr("Layouts"),
    `<div class="row hint">${coarse ? tr("This screen in each layout: tap one to take it. ⟳ turns the screen.") : tr("This screen in each layout. Tap one to take it.")}</div>
    <div class="layoutGrid">${list
      .map((c) => `<button class="layoutCard" data-key="${c.key}" aria-pressed="${c.key === now}"><span class="pic"><i>…</i></span><b>${c.name}</b><small>${c.key === now ? tr("In use") : ""}</small></button>`)
      .join("")}</div>`,
    { head: coarse ? `<button data-turn data-ico="turn">${tr("Turn the screen")}</button>` : "", onClose: () => (panel = null) },
  );
  const box = panel.box;
  box.querySelector("[data-turn]")?.addEventListener("click", () => (toggleLayouts(), void turnScreen()));
  const cards = [...box.querySelectorAll<HTMLButtonElement>(".layoutCard")];
  cards.forEach((card, n) => card.classList.toggle("on", list[n].key === now));
  const pics = cards.map((c) => c.querySelector<HTMLElement>(".pic")!);
  let busy = true;
  // Each picture lays the game out again, one after another, under the panel; they come up as they are done.
  const view = nowPlaying()?.view;
  const done = view
    ? previewLayouts(list, () => view.capture(), (i, canvas) => panel?.box === box && pics[i].replaceChildren(canvas))
    : Promise.resolve();
  void done.then(() => {
    busy = false;
    if (panel?.box === box) pics.forEach((p) => p.querySelector("i")?.remove());
  });
  cards.forEach((card, n) =>
    card.addEventListener("click", () => {
      if (busy) return;
      const c = list[n];
      setSetting("oneHand", c.oneHand);
      setSetting("layout", "auto", false);
      if (currentLayout().kind !== c.layout) setSetting("layout", c.layout, false);
      toggleLayouts();
      // A layout picked here is drawn unturned (☰ → Rotate's quarter turn dropped; toggleTurn lays out again).
      toggleTurn(false);
    }),
  );
}

let thumbs: PageWindow | null = null;

/** ☰ → One-handed (a phone held sideways): both hands, or one thumb, left or right; a tap takes it at once. */
export function toggleThumbs() {
  if (thumbs) return thumbs.close();
  const now = settings().oneHand;
  const list: [Settings["oneHand"], string][] = [["off", tr("Both hands")], ["left", tr("Left thumb")], ["right", tr("Right thumb")]];
  thumbs = pageWindow("thumbsPanel", tr("One-handed"), `<div class="thumbRow">${list.map(([k, n]) => `<button data-hand="${k}" aria-pressed="${k === now}">${n}</button>`).join("")}</div>`, { onClose: () => (thumbs = null) }); // i18n-ok (markup)
  thumbs.box.querySelectorAll<HTMLElement>("[data-hand]").forEach((b) =>
    b.addEventListener("click", () => {
      setSetting("oneHand", b.dataset.hand as Settings["oneHand"]);
      toggleThumbs();
      relayout();
    }),
  );
}
