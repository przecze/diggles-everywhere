// The replay page: a stretch of play again, in the real view, scrubbed with a slider. The replay is one a
// feedback note carried (feedback/bundle-<key>-replay.json.gz, or the file it was saved as), picked here,
// or given as ?url=. The rules are deterministic (server/src playReplay): the state at any tick is rebuilt
// from the replay's start and its commands. Nothing is sent anywhere: commands from the view are ignored.
import type { Layout } from "@app/kit";
import { type Replay, playReplay } from "@app/server";
import { rules, setPlaying, view as viewModule } from "../game.ts";
import { tr } from "../i18n/index.ts";
import { currentLayout, onLayout } from "../screen.ts";
import { flash } from "../feedback/dialogs.ts";
import { esc, removeSplash } from "./common.ts";

async function readReplay(bytes: Uint8Array): Promise<Replay> {
  let text = new TextDecoder().decode(bytes);
  // A bundle's replay.json.gz is gzip in base64 (feedbackBundle.ts); a plain .json is the replay itself.
  if (!text.trimStart().startsWith("{")) {
    const raw = Uint8Array.from(atob(text.trim()), (c) => c.charCodeAt(0));
    text = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  }
  const r = JSON.parse(text) as Replay;
  if (r.game !== rules.id) throw new Error(`a replay of "${r.game}", this is "${rules.id}"`);
  return r;
}

export async function startReplay(stage: HTMLElement) {
  removeSplash();
  const bar = document.createElement("div");
  bar.className = "replayBar townPanel";
  bar.innerHTML = `<div class="row"><label class="fileBtn"><input type="file" accept=".json,.gz" hidden data-file><button type="button" data-ico="load" data-pick>${esc(tr("Open a replay"))}</button></label><input type="range" min="0" max="0" value="0" data-t aria-label="${esc(tr("Tick"))}" disabled><span data-at></span><button data-ico="play" data-run disabled>${esc(tr("Play"))}</button></div>`;
  const host = document.createElement("div");
  host.className = "gameHost";
  stage.append(host, bar);
  const ctx = { send: () => flash(tr("A replay: nothing can be changed.")), seat: 0, layout: (): Layout => currentLayout(), tr, toast: flash, file: async () => null, muted: () => true };
  const view = await viewModule.mount(host, ctx);
  onLayout(() => view.relayout());
  let replay: Replay | null = null;
  let shown: unknown = null;
  setPlaying({ view, state: () => shown, seat: 0, replay: async () => replay, host });
  const slider = bar.querySelector<HTMLInputElement>("[data-t]")!;
  const at = bar.querySelector<HTMLElement>("[data-at]")!;
  const run = bar.querySelector<HTMLButtonElement>("[data-run]")!;
  const base = () => rules.tickOf(replay!.base);
  const showTick = (t: number) => {
    if (!replay) return;
    shown = playReplay(rules, replay, t);
    view.update(shown, []);
    at.textContent = `${t - base()} / ${replay.tick - base()}`;
  };
  slider.oninput = () => showTick(Number(slider.value));
  let timer = 0;
  run.onclick = () => {
    if (timer) return void (clearInterval(timer), (timer = 0));
    timer = window.setInterval(() => {
      const next = Math.min(Number(slider.max), Number(slider.value) + 5);
      slider.value = String(next);
      showTick(next);
      if (next >= Number(slider.max)) (clearInterval(timer), (timer = 0));
    }, Math.max(50, rules.tickMs * 5));
  };
  const open = (r: Replay) => {
    replay = r;
    // A replay's seats as it was played (the computer's as the computer, the rest as they were).
    slider.min = String(base());
    slider.max = String(r.tick);
    slider.value = String(base());
    slider.disabled = run.disabled = false;
    showTick(base());
  };
  const input = bar.querySelector<HTMLInputElement>("[data-file]")!;
  bar.querySelector<HTMLButtonElement>("[data-pick]")!.onclick = () => input.click();
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f) return;
    try {
      open(await readReplay(new Uint8Array(await f.arrayBuffer())));
    } catch (err) {
      flash(tr("That isn't a replay of this game: %1", err instanceof Error ? err.message : String(err)));
    }
  };
  const params = new URLSearchParams(location.hash.split("?")[1] ?? "");
  // ?session: a replay a probe put in sessionStorage (tools/probes/replay.ts), shown at its last moment (the note's).
  const kept = params.has("session") ? sessionStorage.getItem("app.replay") : null;
  if (kept)
    try {
      open(await readReplay(new TextEncoder().encode(kept)));
      slider.value = slider.max;
      showTick(Number(slider.max));
    } catch (err) {
      flash(tr("That isn't a replay of this game: %1", err instanceof Error ? err.message : String(err)));
    }
  const url = params.get("url");
  if (url)
    try {
      const r = await fetch(url);
      open(await readReplay(new Uint8Array(await r.arrayBuffer())));
    } catch (err) {
      flash(tr("That isn't a replay of this game: %1", err instanceof Error ? err.message : String(err)));
    }
}
