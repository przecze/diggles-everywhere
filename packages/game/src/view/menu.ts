// The original's start screen (2026-11-13: "looks nothing like original main menu", "make it phone friendly
// too"), from a picture of it (original-main-menu.jpg, 1024 x 768) and its files:
//
// - Behind: the menu's own cave. systeminit.tcl makes a 64 x 64 map with the template unq_menue at 25 28 and the
//   jungle's two end pieces beside it (world/level.ts menuLevel), looks at it with `set_view 32.368 40.858 1.38 -0.355
//   0.165` and starts Trigger_StartScreen (classes/story/Trigger_Urwald.tcl), which plays one of
//   Scripts/sequences/Menue/start_*.tcl after another, at random, never the same twice in a row: gnomes summoned,
//   walked through the cave, asleep, at play. The scenes run through the game's own sequencer (cutscene.ts) on the
//   game's own scene (jungle3d.ts).
// - Over it: the dark frame (gui/bordermask.tga's corner), two strips of runes (Texture/Misc/uirunes.tga), the logo
//   (gui/menu_logo.tga, 400 x 141, its top 33 px down, centred) and the entries as bare words in the font `huge`
//   (Percolator_Expert_35.kft, drawn pixel for pixel: kft.ts), centred, 64 px apart from 276 px down, the last one
//   (the original's Quit) set apart at 640; the build's line small at the bottom (the original's version). A word's
//   colour is the engine's for a bare text button (docs/engine-re.md "The in-game main menu", ViWinNakedTextButton):
//   grey (200, 200, 200), yellow (255, 255, 50) under the pointer, white while pressed, gliding from one to the other.
//
// What the entries are and do is the platform's (pages/menu.ts: Continue with its line, New game, Load game...): this
// draws them. A phone gets the same pieces arranged for one thumb, never another design: held upright the logo on top
// and the list in the lower half; held sideways the logo beside the list, the list on the thumb's side.
import type { Layout, MenuContext, MenuEntry, MenuView } from "@app/kit";
import { ownFont, ownLanguage } from "./story.ts";
import { type Gnome, type State, addGnome, newState } from "../jungle/state.ts";
import { menuLevel } from "../world/level.ts";
import { type CutsceneHost, Sequencer, type Vec } from "./cutscene.ts";
import { JungleScene } from "./jungle3d.ts";
import { type Kft, drawLine, parseKft } from "./kft.ts";
import { GameSound } from "./sound.ts";
import { type CutsceneFiles, loadCutscene } from "./story.ts";
import { adoptCss } from "./css.ts";
import { type Film, filmDue, playFilm } from "./film.ts";
import { SkirmishWindow } from "./skirmish.ts";
import { rules } from "../jungle/rules.ts";
import { parseSkirmish } from "../world/multi.ts";

type Files = (name: string) => Promise<Uint8Array | null>;

const CSS = `
.dgm{position:absolute;inset:0;overflow:hidden;background:#06080a;user-select:none;-webkit-user-select:none;touch-action:manipulation;font:16px Georgia,"Palatino Linotype",serif;color:#c8c8c8}
.dgm canvas.bg{position:absolute;inset:0;width:100%;height:100%;display:block}
.dgm .frame{position:absolute;inset:0;pointer-events:none;border-style:solid;border-color:transparent;box-sizing:border-box}
.dgm .dusk{position:absolute;inset:0;pointer-events:none;background:linear-gradient(to bottom,rgba(0,0,0,.38) 0,rgba(0,0,0,.2) 24%,rgba(0,0,0,.24) 50%,rgba(0,0,0,.7) 100%)}
.dgm .runes{position:absolute;top:0;bottom:0;pointer-events:none;opacity:.2;background-repeat:repeat-y;image-rendering:auto}
.dgm .logo{position:absolute;pointer-events:none;filter:drop-shadow(0 2px 6px rgba(0,0,0,.6))}
.dgm .list{position:absolute;display:flex;flex-direction:column;align-items:center;justify-content:center}
.dgm .e{appearance:none;-webkit-appearance:none;background:none;border:0;margin:0;padding:0 18px;display:flex;flex-direction:column;align-items:center;justify-content:center;cursor:pointer;color:rgb(200,200,200);font:inherit;-webkit-tap-highlight-color:transparent;transition:color .22s ease-out;max-width:100%;box-sizing:border-box}
.dgm .e.apart{position:absolute}
.dgm .list.long{overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none}
.dgm .list.long::-webkit-scrollbar{display:none}
.dgm .list.long .e.apart{position:static;transform:none!important;flex:none}
.dgm .e.off{color:rgb(120,120,120);cursor:default;pointer-events:none}
.dgm .rowx{display:flex;align-items:center;justify-content:center;max-width:100%;flex:none}
.dgm .rowx .e{min-width:0;flex:0 1 auto;padding-right:6px}
.dgm .x{appearance:none;-webkit-appearance:none;background:none;border:0;margin:0;padding:0;flex:none;width:48px;height:48px;display:flex;align-items:center;justify-content:center;cursor:pointer;color:rgb(165,165,165);-webkit-tap-highlight-color:transparent;transition:color .22s ease-out}
@media (hover:hover){.dgm .x:hover{color:rgb(255,255,50)}}
.dgm .x.sure{color:rgb(255,90,50)}
.dgm .e:focus{outline:none}
.dgm .e:focus-visible{color:rgb(255,255,50)}
@media (hover:hover){.dgm .e:hover{color:rgb(255,255,50);transition:color .08s}}
.dgm .e:active{color:#fff;transition:none}
.dgm .t{display:block;position:relative;flex:none;max-width:100%;filter:drop-shadow(1px 2px 1px rgba(0,0,0,.9)) drop-shadow(0 0 3px rgba(0,0,0,.55))}
.dgm .t i{display:block;width:100%;height:100%;background:currentColor;opacity:.92;-webkit-mask:var(--m) center/100% 100% no-repeat;mask:var(--m) center/100% 100% no-repeat}
.dgm .t.words{font-variant:small-caps;letter-spacing:.04em;white-space:nowrap;text-shadow:1px 2px 2px #000;opacity:.9;overflow:hidden;text-overflow:ellipsis}
.dgm .t.sub{color:rgb(200,200,200);margin-top:-2px}
.dgm .t.sub.words{font:15px Verdana,Tahoma,sans-serif;font-variant:normal;letter-spacing:0}
.dgm .ver{position:absolute;left:0;right:0;text-align:center;font:11px Verdana,Tahoma,sans-serif;color:rgba(200,200,200,.45);pointer-events:none;text-shadow:0 1px 1px #000}
`;

/** The original's screen the menu is laid out on. */
const REF = { w: 1024, h: 768, logoTop: 33, logoW: 400, logoH: 141, first: 276, step: 64, apart: 640 };

/** The camera of the start screen (systeminit.tcl set_view; each scene's own `sq_camera fix C1 1.38 -0.355 0.165`
 * with C1 the gnomes' place less {13 0 4} says the same): place, zoom, tilt, turn. */
const VIEW = { zoom: 1.38, dx: -0.355, dy: 0.165 };

/** The cave behind the menu with its scenes; nothing (false from start) without the owner's files. */
class Backdrop {
  readonly canvas = document.createElement("canvas");
  private scene: JungleScene;
  private files: Files;
  private s: State | null = null;
  private seq: Sequencer | null = null;
  private scripts = new Map<string, CutsceneFiles>();
  private starts: string[] = [];
  private lastStart = "";
  private raf = 0;
  private at = 0;
  private pace = 1;
  private gap = 0;
  /** A summoned gnome's key in the scene (`g<id>`) by the name the sequencer gave the summoned object. */
  private gnomes = new Map<string, string>();
  frozen = false;
  /** The opening film plays over it (film.ts): no scene and no music yet, as the original had no start screen then. */
  held = false;
  /** Destroyed: a start still loading stops there and no frame follows. (The room's window closed before the scenes
   * had loaded left the cave drawn on, a detached canvas every frame, in the lobby until the game began.) */
  private gone = false;
  private sound: GameSound;

  constructor(files: Files, muted: () => boolean) {
    this.files = files;
    this.canvas.className = "bg";
    this.scene = new JungleScene(this.canvas, files);
    this.sound = new GameSound(files, muted);
    // The menu's own theme (systeminit.tcl: adaptive_sound primary menue), once the browser lets sound play.
    this.sound.changeNow("menue");
  }

  async start(): Promise<boolean> {
    const level = await menuLevel(this.files).catch(() => null);
    if (!level || this.gone) return false;
    const s = (this.s = newState({ seed: 7, players: [{ name: "", controller: "none" }], scenario: "menu", options: { level } }));
    await this.scene.load(s);
    if (this.gone) return false;
    this.scene.update(s);
    this.look();
    // The scenes (Trigger_StartScreen globs start_*.tcl; most of the twenty are empty slots "zur freien Verfuegung").
    const names = Array.from({ length: 20 }, (_, k) => `start_${String(k + 1).padStart(3, "0")}`);
    await Promise.all(
      names.map(async (n) => {
        const f = await loadCutscene(this.files, n, "Menue").catch(() => null);
        if (f && /^\s*[+-]?\s*(sq_|do_)\w+/m.test(f.script.replace(/^\s*(\/\/|#).*$/gm, ""))) (this.scripts.set(n, f), this.starts.push(n));
      }),
    );
    this.starts.sort();
    // The scripts a scene may go on with (`do_script change st007_end_5 0.15`).
    const more = new Set<string>();
    for (const f of this.scripts.values()) for (const m of f.script.matchAll(/do_script\s+change\s+(\w+)/g)) more.add(m[1]);
    await Promise.all([...more].map(async (n) => {
      const f = await loadCutscene(this.files, n, "Menue").catch(() => null);
      if (f) this.scripts.set(n, f);
    }));
    if (this.gone) return false;
    this.at = performance.now();
    const loop = () => {
      if (this.gone) return;
      this.raf = requestAnimationFrame(loop);
      const now = performance.now();
      const dt = Math.min(0.25, (now - this.at) / 1000);
      this.at = now;
      if (this.frozen || this.held) return;
      this.step(dt * this.pace);
      this.scene.frame();
      this.sound.tick(this.scene.soundThings(), this.scene.listener());
    };
    loop();
    return true;
  }

  /** The start screen's view of the cave. */
  private look() {
    const s = this.s;
    const home = s?.story.infos?.find((p) => p.cls === "Info_Pos_Zwerg");
    if (home) this.scene.cameraTo([home.x - 13, home.y - 0.75, home.z - 4], VIEW.zoom, VIEW.dx, VIEW.dy, null);
  }

  resize(w: number, h: number) {
    this.scene.resize(Math.max(1, w), Math.max(1, h));
  }

  /** The scene playing goes on; when it is over, a moment later the next (Trigger_StartScreen run). */
  private step(dt: number) {
    this.scene.castStep(dt);
    if (this.seq) {
      if (!this.seq.tick(dt)) return;
      this.seq = null;
      this.clear();
      this.gap = 1;
      return;
    }
    if ((this.gap -= dt) > 0 || !this.starts.length || !this.s) return;
    // One at random, never the last one again.
    let k = Math.floor(Math.random() * this.starts.length);
    if (this.starts[k] === this.lastStart) k = (k + 1) % this.starts.length;
    this.play(this.starts[k]);
  }

  /** Plays one scene by its name (the probes ask for one: window.__dgMenu.play("start_001")). */
  play(name: string) {
    const f = this.scripts.get(name);
    const s = this.s;
    if (!f || !s) return;
    this.clear();
    this.lastStart = name;
    const at = s.story.infos?.find((p) => p.cls === "Info_Pos_Zwerg");
    const seq = new Sequencer(f.script, this.host(at ? [at.x, at.y, at.z] : [32, 42, 12]), null);
    seq.anims = f.anims;
    seq.clipFaces = f.clipFaces;
    seq.strict = true;
    seq.female = (key) => !!this.gnome(key)?.female;
    this.seq = seq;
  }

  where(): string {
    return `${this.lastStart} ${this.seq?.where() ?? "(between scenes)"}`;
  }

  /** What a scene left: its gnomes and things go, the pace and the view are the start screen's again. */
  private clear() {
    const s = this.s;
    this.scene.castRelease();
    // (Its gnomes go, and what burned or smoked on them with them.)
    this.scene.dropSources();
    this.pace = 1;
    this.gnomes.clear();
    if (s && s.gnomes.length) (s.gnomes = []), this.scene.update(s);
    this.look();
  }

  private gnome(key: string): Gnome | undefined {
    return this.s?.gnomes.find((g) => `g${g.id}` === key);
  }

  /** A summoned thing's key in the scene: a gnome's own, else the name it was summoned under. */
  private key(name: string): string {
    return this.gnomes.get(name) ?? name;
  }

  private host(trigger: Vec): CutsceneHost {
    const sc = this.scene;
    const s = this.s!;
    const k = (name: string) => this.key(name);
    const tileOf = (at: Vec) => Math.max(0, Math.min(s.h - 1, Math.floor(at[1] - 0.01))) * s.w + Math.max(0, Math.min(s.w - 1, Math.floor(at[0])));
    const summonGnome = (name: string, at: Vec, female: boolean) => {
      const g = addGnome(s, 0, tileOf(at), at[0] - Math.floor(at[0]), female);
      this.gnomes.set(name, `g${g.id}`);
      sc.update(s);
      sc.castTake(`g${g.id}`);
      sc.castBeam(`g${g.id}`, at);
      return g;
    };
    return {
      trigger,
      pos: (key) => sc.castPos(k(key)),
      find: (cls, near, range, limit, owner) => sc.castFind(s, cls, near, range, limit, owner),
      cast: (key) => sc.castTake(k(key)),
      walk: (key, to, gait) => sc.castWalk(k(key), to, gait),
      beam: (key, to) => (sc.castTake(k(key)), sc.castBeam(k(key), to)),
      turn: (key, roty, keep) => sc.castTurn(k(key), roty, keep),
      halt: (key) => sc.castHalt(k(key)),
      follow: (key, zoom) => sc.castFollow(key === null ? null : k(key), zoom),
      anim: (key, clip, how) => sc.castAnim(k(key), clip, how),
      call: (key, method) => sc.castCall(k(key), method),
      classOf: (key) => sc.castClass(k(key)),
      show: (key, on) => sc.castShow(k(key), on),
      shown: (key) => sc.castShown(k(key)),
      carry: (key, on) => sc.castCarry(k(key), on),
      hold: (key, cls) => sc.castHold(k(key), cls),
      wear: (key, cls) => sc.castWear(k(key), cls),
      face: (key, what, list) => sc.castFace(k(key), what, list),
      hat: (key, category) => sc.castHat(k(key), category),
      elfLookAt: (at) => sc.elfLookAt(at),
      camera: (at, zoom, dx, dy, speed, curve) => sc.cameraTo(at, zoom, dx, dy, speed, curve),
      cameraBusy: () => sc.cameraBusy(),
      // The start screen's scenes are dumb shows: no words, no voices.
      say: () => 0,
      voice: () => {},
      elfMove: (to) => sc.elfTo(to),
      elfBeam: (to) => sc.elfBeam(to),
      screen: (fx, fy) => sc.screenPlace(fx, fy),
      elfHide: () => sc.elfHide(),
      elfAnim: (clip) => sc.elfAnim(clip),
      elfCrash: (to) => sc.elfCrash(to),
      elfSleep: (on) => sc.elfSleep(on),
      elfLook: (key) => sc.elfLook(key ? k(key) : null),
      summon: (cls, at, name) => {
        if (cls === "Zwerg") summonGnome(name, at, false);
        else sc.castSummon(cls, at, name);
      },
      remove: (name) => {
        const key = this.gnomes.get(name);
        if (!key) return sc.castRemove(name);
        this.gnomes.delete(name);
        s.gnomes = s.gnomes.filter((g) => `g${g.id}` !== key);
        sc.castRemove(key);
        sc.update(s);
      },
      // {{name Fredine} {gender female}}: the gnome summoned a moment ago is a woman (made again as one).
      info: (name, info) => {
        const key = this.gnomes.get(name);
        const g = key ? this.gnome(key) : undefined;
        if (!g) return;
        if (info.name) g.name = info.name;
        if (info.gender && (info.gender === "female") !== g.female) {
          const at = sc.castPos(key!) ?? trigger;
          s.gnomes = s.gnomes.filter((x) => x !== g);
          sc.castRemove(key!);
          sc.update(s);
          const n = summonGnome(name, at, info.gender === "female");
          if (info.name) n.name = info.name;
        }
      },
      pace: (factor) => (this.pace = Math.max(0.05, Math.min(4, factor))),
      script: (name) => this.scripts.get(name)?.script ?? null,
      fade: () => {},
      shake: (...v) => sc.shake(...v),
      sound: (name, vol) => this.sound.play1(name, vol),
      particle: (type, at, dir, num, secs) => sc.particle(type, at, dir, num, secs),
      pack: (key, packed) => sc.castPack(k(key), packed),
      source: (key, slot, src) => sc.castSource(k(key), slot, src, trigger),
      sourceOn: (key, slot, on) => sc.castSourceOn(k(key), slot, on, trigger),
      light: (key, off, r, rgb) => sc.castLight(k(key), off, r, rgb, trigger),
      lightOn: (key, on) => sc.castLightOn(k(key), on, trigger),
      fxBeam: (kind, from, to, dir, secs, rgb) => sc.castFxBeam(kind, from, to, dir, secs, rgb),
      fxBeamsOff: (kind) => sc.castFxOff(kind),
      texture: (key, sub, frames, start, mode) => sc.castTexture(k(key), sub, frames, start, mode, trigger),
      vel: (key, v) => sc.castVel(k(key), v),
      physic: (key, on) => sc.castPhysic(k(key), on),
      drop: (key, holder) => sc.castDrop(k(key), k(holder)),
      tilt: (key, axis, angle) => sc.castTilt(k(key), axis, angle),
    };
  }

  /** The cave as it is now, drawn onto a picture (rendered and copied in one task: the WebGL buffer doesn't keep). */
  paint(g: CanvasRenderingContext2D, w: number, h: number) {
    if (!this.s) return;
    this.scene.render();
    g.drawImage(this.scene.renderer.domElement, 0, 0, w, h);
  }

  destroy() {
    this.gone = true;
    cancelAnimationFrame(this.raf);
    this.scene.dispose();
    this.sound.dispose();
  }
}

/** A picture of the owner's files as a URL, or null. */
async function picture(files: Files, name: string): Promise<{ url: string; w: number; h: number; bitmap: ImageBitmap } | null> {
  const b = await files(name).catch(() => null);
  if (!b) return null;
  try {
    const blob = new Blob([b as BlobPart], { type: "image/png" });
    const bitmap = await createImageBitmap(blob);
    return { url: URL.createObjectURL(blob), w: bitmap.width, h: bitmap.height, bitmap };
  } catch {
    return null;
  }
}

const dataUrl = (c: HTMLCanvasElement) => c.toDataURL("image/png");

/**
 * The dark frame round the screen from the original's border mask: its top left 64 x 64 is a corner (black at the
 * edge, clear inside); mirrored into four it is a border image.
 */
function frameImage(mask: ImageBitmap): string | null {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  if (!g) return null;
  for (const [fx, fy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    g.save();
    g.translate(fx < 0 ? 128 : 0, fy < 0 ? 128 : 0);
    g.scale(fx, fy);
    g.drawImage(mask, 0, 0, 64, 64, 0, 0, 64, 64);
    g.restore();
  }
  return dataUrl(c);
}

/** One strip of runes from the sheet (uirunes.tga: columns of 32 px; the first three are runes, pale to dark). */
function runeStrip(sheet: ImageBitmap, column: number, flip: boolean): string | null {
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = sheet.height;
  const g = c.getContext("2d");
  if (!g) return null;
  if (flip) (g.translate(0, c.height), g.scale(1, -1));
  g.drawImage(sheet, column * 32, 0, 32, sheet.height, 0, 0, 32, sheet.height);
  // The sheet's runes are dark on clear: drawn pale, as they glow on the start screen.
  g.globalCompositeOperation = "source-in";
  g.fillStyle = "rgb(214,220,196)";
  g.fillRect(0, 0, c.width, c.height);
  return dataUrl(c);
}

export async function mountMenu(host: HTMLElement, ctx: MenuContext): Promise<MenuView | null> {
  const files: Files = (n) => ctx.file(n);
  // Without the original's own font and logo there is no original look to draw: the platform's plain menu instead.
  // (The logo and the fonts are the installer's of the page's language when there is one: an installer draws its title
  // in its own words, and the Polish and Russian ones' fonts have their own letters.)
  const [hugeFont, subFont, logo] = await Promise.all([ownFont(files, "gui/fonts/percolator_expert_35.kft"), ownFont(files, "gui/fonts/verdana_15.kft"), picture((n) => ownLanguage(files, n), "gui/menu_logo.png")]);
  const huge = hugeFont ? parseKft(hugeFont.bytes, hugeFont.codepage) : null;
  if (!huge || !logo) return null;
  const sub = subFont ? parseKft(subFont.bytes, subFont.codepage) : null;

  const root = document.createElement("div");
  root.className = "dgm";
  root.dataset.el = "mainMenu";
  adoptCss(CSS, "mainMenu");
  // The opening film first, once a launch (film.ts): the start screen waits under it, silent.
  let film: Film | null = null;
  const back = new Backdrop(files, () => ctx.muted() || !!film);
  const dusk = Object.assign(document.createElement("div"), { className: "dusk" });
  const frame = Object.assign(document.createElement("div"), { className: "frame" });
  const runeL = Object.assign(document.createElement("div"), { className: "runes" });
  const runeR = Object.assign(document.createElement("div"), { className: "runes" });
  const logoEl = Object.assign(document.createElement("img"), { className: "logo", src: logo.url, alt: "" });
  logoEl.dataset.el = "menuLogo";
  const list = Object.assign(document.createElement("div"), { className: "list" });
  list.dataset.el = "menuList";
  const ver = Object.assign(document.createElement("div"), { className: "ver", textContent: ctx.version ?? "" });
  root.append(back.canvas, dusk, runeL, runeR, frame, logoEl, list, ver);
  host.append(root);
  if (ctx.video && filmDue()) {
    const f = (film = playFilm(root, ctx.video, () => ctx.muted(), ctx.tr));
    back.held = true;
    void f.done.then(() => ((film = null), (back.held = false)));
  }
  if (new URLSearchParams(location.search).has("agent") || navigator.webdriver) (window as unknown as { __dgMenu?: unknown }).__dgMenu = back;

  void back.start().then((ok) => {
    if (!ok) back.canvas.style.display = "none";
    relayout();
  });
  void picture(files, "gui/bordermask.png").then((m) => {
    const url = m && frameImage(m.bitmap);
    if (url) (frame.style.borderImage = `url(${url}) 63 fill / 1 / 0 stretch`), relayout();
  });
  let runeH = 256;
  void picture(files, "gui/uirunes.png").then((r) => {
    if (!r) return;
    runeH = r.h;
    const a = runeStrip(r.bitmap, 0, false);
    const b = runeStrip(r.bitmap, 1, true);
    if (a) runeL.style.backgroundImage = `url(${a})`;
    if (b) runeR.style.backgroundImage = `url(${b})`;
    relayout();
  });
  // The runes drift, one strip up, the other down.
  let drift = 0;
  let driftAt = performance.now();
  let driftRaf = 0;
  let frozen = false;
  const driftLoop = () => {
    driftRaf = requestAnimationFrame(driftLoop);
    const now = performance.now();
    if (!frozen) drift += (now - driftAt) / 1000;
    driftAt = now;
    runeL.style.backgroundPositionY = `${-drift * 9}px`;
    runeR.style.backgroundPositionY = `${drift * 6}px`;
  };
  driftLoop();

  let entries: MenuEntry[] = [];
  /** New game's skirmish window while it is open (MenuView.setup: skirmish.ts), in the list's place. */
  let setupWin: SkirmishWindow | null = null;
  /** The words on screen with their pictures (for a note's screenshot). */
  let drawn: { el: HTMLElement; line: HTMLCanvasElement }[] = [];
  /** A word as the font's picture, its size on screen by `scale`; as plain text when the font can't draw it. */
  const word = (font: Kft | null, text: string, scale: number, cls = ""): HTMLElement => {
    const el = document.createElement("span");
    const line = font ? drawLine(font, text) : null;
    if (!line || !font) {
      el.className = `t words ${cls}`.trim();
      el.textContent = text;
      el.style.fontSize = `${Math.round((font?.lineHeight ?? 35) * scale * 0.86)}px`;
      return el;
    }
    el.className = `t ${cls}`.trim();
    el.setAttribute("role", "img");
    el.setAttribute("aria-label", text);
    el.style.width = `${line.width * scale}px`;
    // The line's box is taller than its letters (room for accents and descenders): the rows overlap by that much.
    el.style.height = `${line.height * scale}px`;
    el.style.setProperty("--m", `url(${dataUrl(line.canvas)})`);
    el.append(document.createElement("i"));
    drawn.push({ el, line: line.canvas });
    return el;
  };

  function relayout() {
    const W = root.clientWidth;
    const H = root.clientHeight;
    if (!W || !H) return;
    back.resize(W, H);
    const L: Layout = ctx.layout();
    const { safe } = L;
    const phoneSide = L.kind === "phone";
    const upright = L.kind === "upright";
    // The original's 1024 x 768 screen fitted into this one.
    const k = phoneSide ? Math.max(0.55, Math.min(1, H / 520)) : upright ? Math.max(0.7, Math.min(1, W / 440)) : Math.max(0.7, Math.min(1.5, Math.min(H / REF.h, W / (REF.w * 0.72))));
    // The frame: the mask's corner at the original's size (it covers a 1024 screen's corner with 64 px).
    const fw = Math.round(Math.max(28, Math.min(W, H) * (64 / REF.h)));
    frame.style.borderWidth = `${fw}px`;
    // The words' size: the font's own pixels on a desktop of the original's height; never under what a thumb reads.
    const ts = phoneSide ? Math.max(0.72, k * 0.9) : upright ? 0.86 : k;
    const row = phoneSide ? Math.max(40, Math.round(H < 330 ? 38 : 44)) : upright ? 58 : Math.round(REF.step * k);

    // The logo and the list's box.
    let lw = REF.logoW * k;
    let lx = (W - lw) / 2;
    let ly = Math.max(safe.top * (upright ? 1 : 0) + 6, REF.logoTop * (H / REF.h));
    let box: { x: number; y: number; w: number; h: number };
    const right = L.hand !== "left";
    if (phoneSide) {
      // Sideways: the logo beside the list, the list on the thumb's side, clear of the phone's own bar.
      const listW = Math.min(380, (W - safe.left - safe.right) * 0.5);
      const lx0 = right ? W - safe.right - listW - 8 : safe.left + 8;
      const restX = right ? safe.left : lx0 + listW;
      const restW = W - safe.left - safe.right - listW - 8;
      lw = Math.min(REF.logoW * 0.85, restW - 24);
      lx = restX + (restW - lw) / 2;
      ly = Math.max(safe.top + 4, (H - lw * (REF.logoH / REF.logoW)) * 0.3);
      box = { x: lx0, y: safe.top, w: listW, h: H - safe.top - safe.bottom - 14 };
    } else if (upright) {
      lw = Math.min(REF.logoW, W - 40);
      lx = (W - lw) / 2;
      ly = safe.top + 18;
      const top = ly + lw * (REF.logoH / REF.logoW) + 10;
      // The list in the lower half, where the thumb is.
      box = { x: 12, y: Math.max(top, H * 0.34), w: W - 24, h: H - Math.max(top, H * 0.34) - safe.bottom - 28 };
    } else {
      const top = ly + REF.logoH * k + 8;
      box = { x: Math.max(0, (W - 720 * k) / 2), y: top, w: Math.min(W, 720 * k), h: H - top - 26 };
    }
    Object.assign(logoEl.style, { left: `${Math.round(lx)}px`, top: `${Math.round(ly)}px`, width: `${Math.round(lw)}px`, height: `${Math.round(lw * (REF.logoH / REF.logoW))}px` });

    // The runes: one strip left of the middle, one near the right edge (the picture: 27% and 90% of the width).
    const rw = Math.round(32 * Math.max(0.8, k) * (phoneSide || upright ? 1 : 1.25));
    for (const [el, at] of [[runeL, upright ? 0.07 : 0.27], [runeR, upright ? 0.93 : 0.905]] as const) Object.assign(el.style, { left: `${Math.round(W * at - rw / 2)}px`, width: `${rw}px`, backgroundSize: `${rw}px ${Math.round(runeH * (rw / 32))}px` });

    // The list.
    list.replaceChildren();
    drawn = [];
    ver.style.bottom = `${Math.max(4, safe.bottom + 4)}px`;
    ver.style.display = phoneSide ? "none" : "";
    // The skirmish window in the list's place; on a phone the logo makes room for it.
    logoEl.style.display = setupWin && (phoneSide || upright) ? "none" : "";
    if (setupWin) return void setupWin.layout(L, W, H);
    const usual = entries.filter((e) => !e.apart);
    const apart = entries.filter((e) => e.apart);
    const rows = usual.reduce((n, e) => n + (e.line ? 1.45 : 1), 0) + (apart.length ? apart.length + 0.5 : 0);
    const fit = Math.min(1, box.h / Math.max(1, rows * row));
    const rh = Math.max(phoneSide || upright ? 36 : 28, row * fit);
    const scale = ts * Math.min(1, Math.max(0.8, fit));
    const make = (e: MenuEntry) => {
      const b = document.createElement("button");
      b.className = `e${e.main ? " main" : ""}${e.apart ? " apart" : ""}`;
      b.dataset.el = `menu${e.id[0].toUpperCase()}${e.id.slice(1)}`;
      b.title = e.line ? `${e.label}: ${e.line}` : e.label;
      const maxW = box.w - 36;
      let s = scale * (e.main ? 1.12 : 1);
      const probe = drawLine(huge!, e.label);
      if (probe && probe.width * s > maxW) s = maxW / probe.width;
      const head = word(huge, e.label, s);
      // A row is the row's height; the picture's own box (taller, for accents) hangs over it evenly.
      const lineH = (huge!.lineHeight * 1.5) * s;
      head.style.margin = `${-(lineH - Math.min(rh, lineH)) / 2}px 0`;
      b.append(head);
      let h = rh;
      if (e.line) {
        const ss = Math.max(1, Math.min(1.25, scale * 1.1));
        const pl = sub ? drawLine(sub, e.line) : null;
        const line = word(sub, e.line, pl && pl.width * ss > maxW ? Math.max(0.86, maxW / pl.width) : ss, "sub");
        line.style.maxWidth = `${maxW}px`;
        if (sub && pl) line.style.margin = `${-sub.lineHeight * 0.45 * ss}px 0 ${-sub.lineHeight * 0.2 * ss}px`;
        b.append(line);
        h = rh * 1.45;
      }
      b.style.height = `${Math.round(h)}px`;
      b.style.minWidth = `${Math.min(maxW, 200)}px`;
      if (e.off) b.classList.add("off"), (b.tabIndex = -1);
      else b.onclick = () => e.go();
      if (!e.drop) return b;
      // Taken away with a small x beside the word, pressed twice (the second within three seconds, while it glows).
      const wrap = Object.assign(document.createElement("div"), { className: "rowx" });
      const x = Object.assign(document.createElement("button"), { className: "x", title: ctx.tr("Delete") });
      x.dataset.el = `${b.dataset.el}Drop`;
      x.append(word(huge, "x", s));
      x.onclick = () => {
        if (x.classList.contains("sure")) return e.drop!();
        x.classList.add("sure");
        setTimeout(() => x.classList.remove("sure"), 3000);
      };
      b.style.minWidth = "0";
      wrap.append(b, x);
      return wrap;
    };
    Object.assign(list.style, { left: `${Math.round(box.x)}px`, top: `${Math.round(box.y)}px`, width: `${Math.round(box.w)}px`, height: `${Math.round(box.h)}px` });
    // On a desktop the first word sits where the original's does (276 of 768), the rest below it; on a phone the block
    // is centred in its box (held upright: at its lower end).
    const usualH = usual.reduce((n, e) => n + (e.line ? 1.45 : 1), 0) * rh;
    const apartH = apart.length * rh;
    const desk = !phoneSide && !upright;
    let top = desk ? Math.max(0, Math.min(REF.first * (H / REF.h) - rh / 2 - box.y, box.h - usualH - (apartH ? apartH + rh * 0.5 : 0))) : upright ? Math.max(0, box.h - usualH - (apartH ? apartH + rh * 0.4 : 0)) * 0.55 : Math.max(0, (box.h - usualH - (apartH ? apartH + rh * 0.3 : 0)) / 2);
    list.style.justifyContent = "flex-start";
    list.style.paddingTop = `${Math.round(top)}px`;
    list.style.boxSizing = "border-box";
    // More than fits (a long Load game list): the list scrolls under the thumb, the entry set apart at its end.
    const long = usualH + (apartH ? apartH + rh * 0.3 : 0) > box.h + 1;
    list.classList.toggle("long", long);
    if (long) top = 0;
    list.style.paddingTop = `${Math.round(top)}px`;
    for (const e of usual) list.append(make(e));
    if (long) {
      for (const e of apart) list.append(make(e));
      return;
    }
    // Set apart at the bottom, as the original's Quit (640 of 768).
    let ay = desk ? Math.max(top + usualH + rh * 0.5, Math.min(REF.apart * (H / REF.h) - rh / 2 - box.y, box.h - apartH)) : box.h - apartH;
    for (const e of apart) {
      const b = make(e);
      Object.assign(b.style, { top: `${Math.round(ay)}px`, left: "50%", transform: "translateX(-50%)" });
      list.append(b);
      ay += rh;
    }
  }

  const resize = new ResizeObserver(() => relayout());
  resize.observe(root);
  relayout();

  const closeSetup = () => {
    setupWin?.destroy();
    setupWin = null;
  };

  return {
    set(next) {
      // (The platform moved on: a setup window open is closed.)
      closeSetup();
      entries = next;
      relayout();
    },
    async setup(id, done, room) {
      // New game's Skirmish mode, or a room's choices (the original's Host game page, in the same window), its Modus at
      // first the one its kind's own scenario has (Death Match, Capture The Flag).
      const kind = rules.rooms?.find((k) => k.id === id && k.setup);
      if (id !== "skirmish" && !kind) return done(null);
      closeSetup();
      const mode = kind ? parseSkirmish(kind.scenario)?.mode : undefined;
      const w = new SkirmishWindow({ files, tr: ctx.tr, word, huge, ...(kind ? { room: room ?? { seats: [] }, ...(mode ? { mode } : {}) } : {}), done: (scenario, about) => (closeSetup(), relayout(), done(scenario, about)) });
      setupWin = w;
      root.append(w.el);
      relayout();
      await w.load(async (path) => {
        const f = await ownFont(files, path);
        return f ? parseKft(f.bytes, f.codepage) : null;
      });
      if (setupWin === w) relayout();
    },
    relayout,
    freeze(on) {
      frozen = back.frozen = on;
      film?.freeze(on);
    },
    capture() {
      const c = document.createElement("canvas");
      const W = (c.width = Math.max(1, root.clientWidth));
      const H = (c.height = Math.max(1, root.clientHeight));
      const g = c.getContext("2d")!;
      // The film over everything while it plays.
      if (film) return film.paint(g, W, H), c;
      g.fillStyle = "#06080a";
      g.fillRect(0, 0, W, H);
      back.paint(g, W, H);
      // The dusk over it, as the page's.
      const dim = g.createLinearGradient(0, 0, 0, H);
      for (const [at, a] of [[0, 0.38], [0.24, 0.2], [0.5, 0.24], [1, 0.7]]) dim.addColorStop(at, `rgba(0,0,0,${a})`);
      g.fillStyle = dim;
      g.fillRect(0, 0, W, H);
      const r0 = root.getBoundingClientRect();
      const k = W / (r0.width || 1);
      const box = (el: Element) => {
        const b = el.getBoundingClientRect();
        return [(b.left - r0.left) * k, (b.top - r0.top) * k, b.width * k, b.height * k] as const;
      };
      if (logoEl.style.display !== "none") g.drawImage(logo.bitmap, ...box(logoEl));
      // The skirmish window's frames, numbers, rows and picture under its words.
      setupWin?.paint(g, box);
      const tint = document.createElement("canvas");
      for (const d of drawn) {
        if (!d.el.isConnected) continue;
        tint.width = d.line.width;
        tint.height = d.line.height;
        const t = tint.getContext("2d")!;
        t.drawImage(d.line, 0, 0);
        t.globalCompositeOperation = "source-in";
        t.fillStyle = getComputedStyle(d.el).color;
        t.fillRect(0, 0, tint.width, tint.height);
        const [x, y, w, h] = box(d.el);
        g.globalAlpha = 0.6;
        g.filter = "brightness(0)";
        g.drawImage(tint, x + 1, y + 2, w, h);
        g.filter = "none";
        g.globalAlpha = 0.92;
        g.drawImage(tint, x, y, w, h);
        g.globalAlpha = 1;
      }
      for (const el of list.querySelectorAll<HTMLElement>(".t.words")) {
        const [x, y, w, h] = box(el);
        g.fillStyle = getComputedStyle(el).color;
        g.font = `${Math.round(h * 0.7)}px Georgia, serif`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(el.textContent ?? "", x + w / 2, y + h / 2, w);
      }
      return c;
    },
    destroy() {
      closeSetup();
      film?.stop();
      resize.disconnect();
      cancelAnimationFrame(driftRaf);
      back.destroy();
      root.remove();
    },
  };
}
