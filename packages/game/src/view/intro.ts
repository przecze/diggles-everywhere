// The Introduction on screen. jungle/intro.ts is its machine (the original's Trigger_Tutorial, and Odin's tournament
// after it: jungle/tournament.ts, Trigger_Tournament, the same elf_action); this is what the original's elf_action,
// speechicon, task_to_ticker and set_view showed of it: the elf's flights, gestures and sleep
// (`-set`, `-move`, `-screen`, `-nearscreen`, `-anim`, `elf sleep`, `elf hide`), her lines in the story box with their
// voice (`-speak`: the text of Tutorial_<locale>.txt, its take of the voice file the lesson opened), the newsticker's
// task lines, the lessons' camera (set_view, set_viewpos, cameracorrection, viewlock). And what only the screen knows,
// for the lessons' checks: the `look` command (what is selected, the window open, the camera, a box in hand) and
// `heard` once a line is said.
import type { Command, Gnome, State } from "../jungle/state.ts";
import type { Intro, IntroLook } from "../jungle/intro.ts";
import { screenFrac } from "./cutscene.ts";
import type { JungleScene } from "./jungle3d.ts";
import { type Line, type Tutorial, loadTutorial, pageLocale } from "./story.ts";

type Vec = [number, number, number];

/** What the screen around it gives the lessons' elf. */
export interface IntroHost {
  scene: JungleScene;
  send(c: Command): void;
  file(name: string): Promise<Uint8Array | null>;
  muted(): boolean;
  /** Her line in the story box, or the box gone; a tap on it ends the line. */
  line(l: Line | null, onTap?: () => void): void;
  /** The newsticker's task lines, all of them (each new list replaces the last). */
  tasks(lines: string[]): void;
  /** What is selected, the window open, a box in hand (get_place_info). */
  look(): Omit<IntroLook, "cam">;
  /** A cutscene on show: the elf is its own then. */
  cut(): boolean;
  /** The page's words, and whether it is played by finger (her lines about keys and the mouse said for a finger). */
  tr: Tr;
  touch(): boolean;
}

/** How often at most the screen tells the lessons what it shows (ms). */
const REPORT = 200;

/**
 * A line as get_text makes it: `$gnomename1..5`, `$gnomegender1..5` (male, female), `$begin`, `$end` filled in; where
 * the line has `_`, what follows each one is a pair of a word and what it becomes (the lines that differ by a gnome's
 * gender: `... $gnomegender1 ..._male_er_female_sie`); `|` a new line.
 */
export function tutorialText(raw: string, vars: Record<string, string>): string[] {
  const subst = (x: string) => x.replace(/\$(\w+)/g, (m, k: string) => vars[k] ?? m);
  let text: string;
  if (!raw.includes("_")) text = subst(raw);
  else {
    const [head, ...pairs] = raw.split("_");
    text = subst(stringMap(subst(head), pairs));
  }
  return text
    .split("|")
    .map((x) => x.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** Tcl's `string map`: at each place the first of the pairs' words that starts there, else the letter itself. */
function stringMap(s: string, list: string[]): string {
  const pairs: [string, string][] = [];
  for (let i = 0; i + 1 < list.length; i += 2) if (list[i]) pairs.push([list[i], list[i + 1]]);
  let out = "";
  for (let i = 0; i < s.length; ) {
    const hit = pairs.find(([k]) => s.startsWith(k, i));
    if (hit) (out += hit[1]), (i += hit[0].length);
    else out += s[i++];
  }
  return out;
}

/** The page's own words (the client's tr: the English, in the player's language). */
type Tr = (text: string, ...args: string[]) => string;

/**
 * Her lines that name a key or the mouse, as a finger does it on a phone or a tablet (docs/controls.md: a tap is the
 * click, a held finger's second button the Alt-click, a held finger dragged turns the camera, a drag moves it, the zoom
 * buttons zoom, the selected gnome tapped again or the cross by the inventory lets go, a double tap is the double
 * click). Each language's line follows the original's own words there (the Wiggles in German and Polish, the gnomes in
 * Russian). Her voice still says the desktop's. %1: the first gnome's name, where the original names him.
 */
export const TOUCH: Record<string, (tr: Tr, name: string) => string> = {
  "1200": (tr) => tr("To look at your Diggles from the side, HOLD a finger on an empty spot and drag it."),
  "1210": (tr) => tr("To take a closer look at your Diggle, tap the zoom buttons, + and −."),
  "1220": (tr) => tr("Awesome!... By dragging a finger across the screen you can move into all directions."),
  "1230": (tr) => tr("TAP your Diggle to SELECT him."),
  "1235": (tr) => tr("In order to DESELECT a Diggle, TAP him once more."),
  "1240": (tr) => tr("You give ORDERS with a TAP. TAP anywhere and the little guy will go there. If he can."),
  "1105b": (tr) => tr("Now TAP the coal."),
  "1105h": (tr) => tr("Not like that! TAP somewhere else, not on your Diggle!"),
  "1105c": (tr) => tr("First TAP the Diggle, THEN TAP the coal."),
  "1270z": (tr) => tr("To pick up a box, select one of your Diggles, then HOLD a finger on the box and choose to pick it up."),
  "1270b": (tr) => tr("Now TAP the fireplace symbol in your inventory!"),
  "1105g": (tr, n) => tr("Tell %1 to drop the coal! You can deal with it just like you dealt with the fireplace. But you can ALSO DOUBLE TAP the coal symbol, then he'll immediately drop it right in front of him.", n),
  "1105i": (tr) => tr("Oh, you already put the coal away! Then I don't have to tell you the whole deal about the double tap!"),
  "1120b": (tr) => tr("Everything in the scenery that lights up green, blue or red under your held finger is directly CONNECTED with an ORDER to your Diggle."),
  "1273b": (tr) => tr("The packing icon appears down here. TAP it!"),
  "1280a": (tr) => tr("TAP one of your Wobbles - sorry, Diggles!"),
  "1280c": (tr) => tr("Every dwarf has his own personal schedule. TAP a different Diggle!"),
  "1280e": (tr) => tr("Alright... Tap the clock to open it big, then drag the little buttons on its edge with your finger - this is how you adjust the working time."),
  "1280z": (tr) => tr("TAP the little gear symbol by the clock and you can gain total control over your Diggle."),
  "1271c": (tr) => tr("TAP it and you can position the fireplace again."),
  "1272c": (tr) => tr("Below you can see a list of things that can be produced at a fireplace. HOLD a finger on the different icons."),
  "1272o": (tr) => tr("You weren't supposed to tap anything!"),
  "1272g": (tr) => tr("TAP the TENT SYMBOL."),
  "1272j": (tr) => tr("HOLD a finger on the tent symbol and take one off, to produce LESS."),
  "1310c": (tr) => tr("TAP the grilled mushroom symbol until the number right next to it shows at least 3."),
  "1310e": (tr) => tr("By the way... Select a PARTICULAR Diggle, HOLD a finger on a CERTAIN production facility and make him its worker. It means that the Diggle will prefer to work there."),
  "1330i": (tr) => tr("Oh - should your Diggle not feel like eating right away, HOLD a finger on the food and you can make him eat."),
  "1260e": (tr) => tr("Let go of all Diggles: TAP the cross beside the inventory."),
  "1260f": (tr) => tr("Here you see the button with the digging tools."),
  "1260g": (tr) => tr("TAP it: the first symbol inside means to dig a tunnel. Here is what you should do."),
  "1260h": (tr) => tr("TAP the symbol, then drag your finger along a horizontal line from the door to the left."),
  "1260l": (tr) => tr("Oh, before I forget! In the game's menu, under Options, you can make the game run faster or slower."),
  "2019f": (tr) => tr("Let go of all Diggles. In the digging tools TAP the cave symbol and use it to mark a cave in the middle of the new tunnel."),
  "2040n": (tr) => tr("But the dummy on the left... OK! Is an enemy! Start the attack by SELECTING your Diggle and then TAPPING the dummy."),
  "2040o": (tr) => tr("The dummy in the middle is NEUTRAL. This means you have to FORCE the ATTACK: HOLD a finger on it and choose to attack."),
  "1001a": (tr) => tr("Change the viewing angle: hold a finger on an empty spot and drag it"),
  "1001b": (tr) => tr("Zoom with the + and − buttons"),
  "1001c": (tr) => tr("Scroll by dragging a finger across the screen"),
  "1001d": (tr, n) => tr("Tap %1 to select him", n),
  "1001e": (tr, n) => tr("Tap %1 once more to deselect him", n),
  "1001g": (tr, n) => tr("Tap the ground to let %1 wander around a little", n),
  "1001i": (tr, n) => tr("Tap the coal to make %1 pick it up", n),
  "1001k": (tr, n) => tr("Tell %1 to drop the coal by double tapping its symbol", n),
  "1001m": (tr) => tr("Tell one of your Diggles to pick up the box containing the fireplace (hold a finger on the box)"),
  "1001z": (tr) => tr("Tap the fireplace in your Diggle's inventory"),
  "1001p": (tr) => tr("Select the fireplace and tap the packing symbol"),
  "1001u": (tr) => tr("Tap the unpack symbol to place the fireplace once more"),
};

export class IntroScreen {
  private words: Promise<Tutorial | null> | null = null;
  /** Which part's words they are. */
  private part: "lessons" | "tournament" | null = null;
  /** What of the lessons' state was played here (the numbers of the elf's placing, gesture, line, the camera's order). */
  private go = 0;
  private anim = 0;
  private said = 0;
  private view = 0;
  private hidden = true;
  private asleep = false;
  private tasksKey = "";
  /** The page's language the words are in. */
  private locale = "";
  /** The line on now: its number, the timer that ends it. */
  private line: { n: number; timer: number } | null = null;
  /** The voice: its file's name, its player. */
  private voice: { file: string; audio: HTMLAudioElement | null; url: string | null } | null = null;
  private stopAt = 0;
  private last = { key: "", at: 0 };
  /** Where she was when a scene took her (castRelease hides her at its end). */
  private wasCut = false;
  /** The camera is the lessons' again (their new order, a scene's end, her next line): an upright screen frames for
   * them. */
  private engage = true;
  private before: Vec | null = null;
  private t: Intro | null = null;
  private s: State | null = null;

  private h: IntroHost;
  constructor(h: IntroHost) {
    this.h = h;
  }

  /** The game's new state: what changed in the lessons is played. */
  update(s: State) {
    const part = s.intro?.stage === "lessons" || s.intro?.stage === "tournament" ? s.intro.stage : null;
    const t = part ? s.intro! : null;
    if (!t || !part) return void (this.t && this.end());
    this.s = s;
    this.t = t;
    // (Each part its own words: the lessons' Tutorial files, the tournament's Tournament ones, read anew as it begins.)
    if (this.part !== part) (this.part = part), (this.words = null), (this.tasksKey = "");
    // The language switched in the middle (☰ settings): her lines, their voice and the tasks read again in the new one,
    // the line on now said again in it (Tutorial_<locale>.txt and Tutmarker_<locale>.txt are each language's own).
    const locale = pageLocale();
    if (this.locale !== locale) {
      if (this.locale) (this.words = null), (this.tasksKey = ""), this.drop(), (this.said = 0);
      this.locale = locale;
    }
    this.words ??= loadTutorial((f) => this.h.file(f), part).catch(() => null);
    if (this.h.cut()) return;
    this.elf(t);
    if (t.elf.line && t.elf.line.n !== this.said) this.speak(t, t.elf.line.n, t.elf.line.id);
    // (Her line gone from the lessons, as after `elf hide`: from the box too.)
    else if (!t.elf.line && this.line) this.hush();
    const key = t.ticker.join(",");
    if (key !== this.tasksKey) {
      this.tasksKey = key;
      void this.words!.then((w) => this.t === t && this.tasksKey === key && this.h.tasks(t.ticker.map((id) => this.text(w, id).join(" "))));
    }
    this.camera(t);
  }

  /** Each picture: the voice's take cut at its end, the elf put back after a scene, the screen's report. */
  frame(dt: number) {
    const t = this.t;
    if (!t) return;
    const sc = this.h.scene;
    const cut = this.h.cut();
    // (The cast's clock runs with the sequencer's in a scene; between scenes the lessons' elf needs it too.)
    if (!cut) sc.castStep(dt);
    if (cut && !this.wasCut) this.before = sc.elfAt();
    if (!cut && this.wasCut) this.back(t), (this.engage = true);
    this.wasCut = cut;
    sc.holdView(!!t.view.lock && !cut);
    // An upright screen: the elf and the lesson's gnome kept in the picture while the camera is the lessons'.
    const gnome = t.who || t.g[0] || undefined;
    sc.frameLessons(cut ? null : { gnome, elf: !t.elf.hidden }, this.engage, dt);
    this.engage = false;
    const au = this.voice?.audio;
    if (au && this.stopAt && au.currentTime >= this.stopAt) au.pause(), (this.stopAt = 0);
    const now = performance.now();
    if (now - this.last.at < REPORT || cut) return;
    const look: IntroLook = { ...this.h.look(), cam: sc.viewNow().map((v) => Math.round(v * 100) / 100) as IntroLook["cam"] };
    const key = JSON.stringify(look);
    if (key === this.last.key) return;
    this.last = { key, at: now };
    this.h.send({ c: "look", ...look });
  }

  /** The elf as the lessons have her now. */
  private elf(t: Intro) {
    const sc = this.h.scene;
    const e = t.elf;
    if (e.hidden) {
      if (!this.hidden) sc.elfHide(), (this.hidden = true);
      return;
    }
    const shown = this.hidden;
    this.hidden = false;
    const go = e.go;
    if (go && go.n !== this.go) {
      this.go = go.n;
      if (go.how === "set" && e.at) sc.elfBeam(e.at);
      else if (go.how === "move" && e.at) sc.elfTo(e.at);
      else if (go.how === "screen" && e.screen) sc.elfTo(sc.screenPlace(...screenFrac(e.screen[0], e.screen[1])));
      else if (go.how === "stop") sc.elfStop();
      else if (go.how === "left" || go.how === "right") this.nearScreen(go.how);
    } else if (shown) sc.elfBeam(e.at ?? sc.screenPlace(0.5, 0.5));
    if (e.animN !== undefined && e.animN !== this.anim && e.anim) (this.anim = e.animN), sc.elfAnim(e.anim);
    if (!!e.asleep !== this.asleep) (this.asleep = !!e.asleep), sc.elfSleep(this.asleep);
  }

  /** nearscreen: where she is past the picture's side (zoom · 5 + 5 from its middle), she is put at that side. */
  private nearScreen(side: "left" | "right") {
    const sc = this.h.scene;
    const [cx, cy, zoom] = sc.viewNow();
    const x = cx + (side === "left" ? -1 : 1) * (zoom * 5 + 5);
    const at = sc.elfAt();
    if (!at || (side === "left" ? at[0] < x : at[0] > x)) sc.elfBeam([x, cy, 16]);
  }

  /** After a scene: she is back where she was before it (the scene's end hides her), as the lessons have her. */
  private back(t: Intro) {
    const sc = this.h.scene;
    if (t.elf.hidden) return void (this.hidden = true);
    sc.elfBeam(this.before ?? t.elf.at ?? sc.screenPlace(0.5, 0.5));
    if (t.elf.asleep) sc.elfSleep(true);
  }

  /** The lessons' camera: a new order played once; the lock each picture (frame). */
  private camera(t: Intro) {
    if (t.view.n === this.view) return;
    this.view = t.view.n;
    this.engage = true;
    const sc = this.h.scene;
    if (t.view.go) sc.viewTo(t.view.go, t.view.z);
    else if (t.view.zoom !== undefined) {
      const v = sc.viewNow();
      sc.viewTo([v[0], v[1], t.view.zoom, v[3], v[4]]);
    }
  }

  /** A line's words, as get_text fills them in. */
  private text(w: Tutorial | null, id: string): string[] {
    const s = this.s;
    const t = this.t;
    const vars: Record<string, string> = {};
    const name = (g: Gnome | undefined) => g?.name ?? "";
    const gender = (g: Gnome | undefined) => (g ? (g.female ? "female" : "male") : "");
    t?.g.forEach((id, k) => {
      const g = s?.gnomes.find((x) => x.id === id);
      vars[`gnomename${k + 1}`] = name(g);
      vars[`gnomegender${k + 1}`] = gender(g);
    });
    const who = s?.gnomes.find((x) => x.id === t?.who);
    vars.gnomename5 = name(who);
    vars.gnomegender5 = gender(who);
    if (t?.begin !== undefined) vars.begin = String(t.begin);
    if (t?.end !== undefined) vars.end = String(t.end);
    const touch = this.h.touch() ? TOUCH[id] : undefined;
    const raw = touch ? touch(this.h.tr, vars.gnomename1 ?? "") : w?.texts.get(id);
    return raw ? tutorialText(raw, vars) : [];
  }

  /** `-speak`: her words in the box and their take of the voice; when it is said (its take's length, else the words'
   * length · 0.1 s, the original's speechtime) or tapped away, the lessons hear so. */
  private speak(t: Intro, n: number, id: string) {
    this.said = n;
    // (Each of her lines frames her and her gnome again on an upright screen, where the original's wider picture
    // would have held them: frameLessons; the player's own move between her lines keeps the camera theirs.)
    this.engage = true;
    const file = t.voice;
    void this.words!.then(async (w) => {
      if (this.said !== n || !this.t) return;
      const lines = this.text(w, id);
      const take = w?.takes.get(id) ?? null;
      const secs = take ? take[1] - take[0] : Math.max(2, lines.join(" ").length * 0.1);
      this.hush(false);
      const done = () => {
        if (this.line?.n !== n) return;
        this.hush();
        this.h.send({ c: "heard", n });
      };
      this.line = { n, timer: window.setTimeout(done, secs * 1000 + 400) };
      if (lines.length) this.h.line({ id, speaker: "elf", text: lines, start: take?.[0] ?? null, end: take?.[1] ?? null }, done);
      if (take && w && !this.h.muted()) await this.play(w, file, take, n);
    });
  }

  /** A take of the voice file (opened once per file, as soundfile_open). */
  private async play(w: Tutorial, file: string, take: [number, number], n: number) {
    if (this.voice?.file !== file) {
      this.drop();
      this.voice = { file, audio: null, url: null };
      const bytes = await w.audio(file).catch(() => null);
      if (this.voice?.file !== file) return;
      if (bytes) {
        this.voice.url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "audio/mpeg" }));
        this.voice.audio = new Audio(this.voice.url);
      }
    }
    const au = this.voice.audio;
    if (!au || this.line?.n !== n) return;
    au.currentTime = take[0];
    this.stopAt = take[1];
    void au.play().catch(() => {});
  }

  /** Her line ended: the box gone (not a scene's line on it), the voice stopped. */
  private hush(box = true) {
    if (this.line) clearTimeout(this.line.timer);
    this.line = null;
    this.voice?.audio?.pause();
    this.stopAt = 0;
    if (box && !this.h.cut()) this.h.line(null);
  }

  private drop() {
    this.voice?.audio?.pause();
    if (this.voice?.url) URL.revokeObjectURL(this.voice.url);
    this.voice = null;
  }

  /** The lessons over (the campaign comes next) or gone: nothing of them left on screen. */
  private end() {
    this.hush();
    this.drop();
    this.h.tasks([]);
    this.h.scene.holdView(false);
    this.h.scene.fitFold();
    if (!this.h.cut()) this.h.scene.elfHide();
    this.t = null;
    this.part = null;
  }

  destroy() {
    this.hush(false);
    this.drop();
  }
}
