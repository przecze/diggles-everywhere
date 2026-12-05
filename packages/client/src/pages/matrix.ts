// The Matrix: everything the game has (its content kinds: items, buildings, skills...), each entry with
// its marks, and the Roadmap (ROADMAP.md) beside it. The marks, per entry:
//   rules    how far it's implemented, by hand (the game's ContentEntry.status, its note)
//   proof    its test scene played headless and its check passed (sim/scenecheck.ts)
//   playable the scene uses only what the screen offers, each step legal when given (sim/playablecheck.ts)
//   AI uses  the computer used it in its own games (sim/aicheck.ts, the events' `uses`)
//   tested   an agent played the scene in the real page and said it works (sim/sceneplay, docs/scene-playtest.md)
// Play opens its scene in the real game (#play?scene=<id>). The tools write packages/sim/coverage.json
// (`npm run coverage`); without it the page shows the rules' own marks only.
import { rules } from "../game.ts";
import { showRoadmap } from "../roadmap.ts";
import { esc, removeSplash } from "./common.ts";

type Mark = "yes" | "half" | "no" | "none";
interface Entry {
  id: string;
  name: string;
  text?: string;
  status: "done" | "part" | "todo";
  note?: string;
  scene?: string | null;
  /** null: its check passed; a string: what went wrong; undefined: not run. */
  proof?: string | null;
  playable?: string | null;
  /** How often the computer used it in its games (undefined: not run). */
  uses?: number;
  /** An agent's verdict from playing its scene in the page. */
  tested?: { ok: boolean; note?: string };
}
interface Coverage {
  generated: string;
  game: string;
  kinds: { id: string; name: string; entries: Entry[] }[];
}

const coverageFiles = import.meta.glob("../../../sim/coverage.json", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const roadmapFiles = import.meta.glob("../../../../ROADMAP.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/** The tools' coverage when it's for this game, merged over the rules' own content (always current). */
function coverage(): Coverage {
  let saved: Coverage | null = null;
  try {
    const raw = Object.values(coverageFiles)[0];
    if (raw) saved = JSON.parse(raw) as Coverage;
  } catch {
    // broken file: the rules' marks only
  }
  if (saved?.game !== rules.id) saved = null;
  return {
    generated: saved?.generated ?? "",
    game: rules.id,
    kinds: rules.content.map((k) => ({
      id: k.id,
      name: k.name,
      entries: k.entries.map((e) => {
        const tool = saved?.kinds.find((x) => x.id === k.id)?.entries.find((x) => x.id === e.id);
        const scene = rules.scenes.find((s) => s.id === `${k.id}:${e.id}`)?.id ?? null;
        return { ...tool, ...e, scene };
      }),
    })),
  };
}

const SYM: Record<Mark, string> = { yes: "✓", half: "◐", no: "✗", none: "–" };
const marks = (e: Entry): { key: string; label: string; mark: Mark; why: string }[] => [
  { key: "rules", label: "rules", mark: e.status === "done" ? "yes" : e.status === "part" ? "half" : "no", why: e.note ?? e.status },
  { key: "proof", label: "proof", mark: !e.scene ? "no" : e.proof === undefined ? "none" : e.proof === null ? "yes" : "no", why: !e.scene ? "no scene" : e.proof === undefined ? "not run" : (e.proof ?? "its scene's check passed") },
  { key: "playable", label: "playable", mark: e.playable === undefined ? "none" : e.playable === null ? "yes" : "no", why: e.playable === undefined ? "not run" : (e.playable ?? "a player can do it from the screen") },
  { key: "uses", label: "AI uses", mark: e.uses === undefined ? "none" : e.uses > 0 ? "yes" : "no", why: e.uses === undefined ? "not run" : `used ${e.uses}× in the computer's games` },
  { key: "tested", label: "tested", mark: !e.tested ? "none" : e.tested.ok ? "yes" : "no", why: e.tested?.note ?? (e.tested ? "an agent played it" : "no agent has played it yet") },
];
const score = (m: Mark) => (m === "yes" ? 1 : m === "half" ? 0.5 : 0);

export function startMatrix(stage: HTMLElement, tab: "matrix" | "plan") {
  removeSplash();
  const page = document.createElement("div");
  page.className = "roadmap complete";
  stage.append(page);
  const cov = coverage();
  const all = cov.kinds.flatMap((k) => k.entries);
  const totals = ["rules", "proof", "playable", "uses", "tested"].map((key) => {
    const got = all.reduce((n, e) => n + score(marks(e).find((m) => m.key === key)!.mark), 0);
    return { key, got, of: all.length };
  });
  const label: Record<string, string> = { rules: "Implemented", proof: "Proven", playable: "Playable", uses: "AI uses", tested: "Agent-tested" };
  page.innerHTML = `<h1>${esc(rules.name)}: Matrix</h1>
    <div class="tabs"><button data-tab="matrix">Matrix</button><button data-tab="plan">Roadmap</button></div>
    <div data-pane="matrix"><p class="how">Every content entry with its marks. ${cov.generated ? `Tools last run ${esc(cov.generated.replace("T", " ").slice(0, 16))}.` : "The tools haven't been run (npm run coverage): only the rules' own marks."}</p>
    <div class="tiles">${totals.map((t) => `<div class="tile"><div class="big">${Math.round(t.got)}<span class="of">/${t.of}</span></div><div class="lbl">${label[t.key]}</div></div>`).join("")}</div>
    <div class="tools"><input type="search" placeholder="Search" data-q><span class="filter"><button data-f="all" class="on">All</button><button data-f="open">Not done</button></span></div>
    ${cov.kinds
      .map(
        (k) => `<details class="group" open><summary><span class="name">${esc(k.name)}</span><span class="count">${k.entries.filter((e) => e.status === "done").length}/${k.entries.length}</span></summary><ul class="cards">${k.entries
          .map((e) => {
            const ms = marks(e);
            const open = ms.some((m) => m.mark !== "yes");
            return `<li class="card ${e.status}" data-open="${open}" data-text="${esc(`${k.name} ${e.name} ${e.text ?? ""}`.toLowerCase())}"><span class="icon">${esc(e.name.slice(0, 2))}</span><div class="body"><div class="head"><span class="name">${esc(e.name)}</span>${e.scene ? `<a class="play" href="#play?scene=${encodeURIComponent(e.scene)}">Play</a>` : ""}</div>${e.text ? `<p class="text">${esc(e.text)}</p>` : ""}<div class="marks">${ms.map((m) => `<span class="m ${m.mark}" title="${esc(m.why)}">${SYM[m.mark]} ${m.label}</span>`).join("")}</div></div></li>`;
          })
          .join("")}</ul></details>`,
      )
      .join("")}</div><div data-pane="plan"></div>`;
  const show = (t: string) => {
    page.querySelectorAll<HTMLElement>("[data-pane]").forEach((p) => (p.hidden = p.dataset.pane !== t));
    page.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === t));
    const plan = page.querySelector<HTMLElement>('[data-pane="plan"]')!;
    if (t === "plan" && !plan.childElementCount) showRoadmap(plan, Object.values(roadmapFiles)[0] ?? "# Roadmap\n\nNo ROADMAP.md.");
  };
  page.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((b) => (b.onclick = () => show(b.dataset.tab!)));
  show(tab);
  let filter = "all";
  const apply = () => {
    const q = page.querySelector<HTMLInputElement>("[data-q]")!.value.trim().toLowerCase();
    page.querySelectorAll<HTMLElement>("li.card").forEach((c) => (c.hidden = (q !== "" && !c.dataset.text!.includes(q)) || (filter === "open" && c.dataset.open !== "true")));
  };
  page.querySelector<HTMLInputElement>("[data-q]")!.oninput = apply;
  page.querySelectorAll<HTMLButtonElement>("[data-f]").forEach(
    (b) =>
      (b.onclick = () => {
        filter = b.dataset.f!;
        page.querySelectorAll("[data-f]").forEach((x) => x.classList.toggle("on", x === b));
        apply();
      }),
  );
  page.querySelectorAll<HTMLElement>(".card .text").forEach((t) => (t.onclick = () => t.classList.toggle("open")));
}
