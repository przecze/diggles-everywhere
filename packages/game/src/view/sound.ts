// The original's sounds (Diggles-Unity Docs/SOUND_SYSTEM_RE.md). The bulk of the game's sound is per animation frame:
// Scripts/init/*soundinit.tcl `sound anim <db.anim> <frame> <snd> <mat> <room> <vol> <freq> <volvar> <freqvar>` (the
// footsteps of mann.gehen_loop, the pick of buddeln_vorn...), played when a thing's clip reaches that frame, at the
// thing's place: one random entry of the frame (the engine), volume over 0.2 (the engine), the engine's falloff
// and pan from the camera (the engine), at most about 6 voices at once (the engine), nothing from where the seat
// doesn't see (the engine). The table and the sounds are made by re/tools/sound_assets.py (game-assets/sound). And the
// adaptive music (Scripts/init/adaptiveinit.tcl `adaptive_sound`): a theme is an intro stream, then its standard
// streams one after another in a random order (the opening's "start": m029, then m071-m073, m030, m084 and the
// surface's atmospheres; the caves': m009-m015 and the jungle's atmosphere...); the story's sequences change it
// (`changethemenow`), the music markers set the theme a piece goes on with (`primary`), a fight plays a theme's
// fight stream (`autofight`). Made by re/tools/music_assets.py (game-assets/sound/music, themes.json): every theme of
// adaptiveinit.tcl; a stream outside data/music (s470's voiced clip) by its data path, in the page's language.
type Files = (name: string) => Promise<Uint8Array | null>;
type Themes = Record<string, { intro: string | null; fight: string | null; standard: string[] }>;
type Entry = [frame: number, sound: string, vol: number, freq: number, volvar: number, freqvar: number];
type Table = { anims: Record<string, Entry[]>; files: Record<string, string> };

/** A thing that may sound: its clip and where in it, where it stands (world units), whether the seat sees it. */
export interface Sounding {
  key: string;
  /** The model's animation database (mann, frau, hamster, troll). */
  db: string;
  clip: string;
  /** Seconds into the clip (the exporter's 20 frames a second). */
  time: number;
  x: number;
  y: number;
  seen: boolean;
}

/** The engine's laws (SOUND_SYSTEM_RE §2, §3): the play gates and the voice cap. */
const LAW = { minAnimVol: 0.2, minGain: 0.1, voices: 6, frameRate: 20 };

export class GameSound {
  private ac: AudioContext | null = null;
  private sfx: GainNode | null = null;
  private mus: GainNode | null = null;
  private table: Table | null = null;
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private voices = 0;
  private last = new Map<string, string>();
  private themes: Themes | null = null;
  /**
   * The adaptive music manager (the engine, ticked every 0.25 s): the theme and mode playing and the ones wanted;
   * the primary theme a normal piece goes on with when it ends (`primary`, the markers: the engine sets +0x18); the
   * fight countdown (`autofight`: 200 ticks, 50 s after the last fight round, then the primary again); the fade of a
   * piece cut short (100 down by 20 a tick: its volume over 50, silent at 40, gone at 20); the themes whose intro has
   * played (once a game: the theme's +0x14), the last piece (not again straight after).
   */
  private cur: { theme: string; fight: boolean } | null = null;
  private want: { theme: string; fight: boolean } | null = null;
  private primaryTheme: string | null = null;
  private fightLeft = -1;
  private fading = 0;
  private fade = 1;
  private intros = new Set<string>();
  private ended = false;
  /** The stream element (fed through the music gain), its blob. */
  private el: HTMLAudioElement | null = null;
  private elUrl: string | null = null;

  private files: Files;
  private muted: () => boolean;
  /** A stream given by its data path (data/sound/sequenzen/...), in the page's language. */
  private local: Files | null;
  /** On (`adaptive_sound start` / `stop`, the manager's +0x1c): stopped, the piece fades out and no theme changes. */
  private on = true;
  /** `adaptive_sound volfact`: the music at this share of its volume, at once (+0x24, the engine's first lines). */
  private factor = 1;
  /** Streams that failed to load (the English installer has no Clip0470): passed over. */
  private broken = new Set<string>();

  constructor(files: Files, muted: () => boolean, local?: Files) {
    this.files = files;
    this.muted = muted;
    this.local = local ?? null;
    void files("sound/anim.json")
      .then((b) => b && (this.table = JSON.parse(new TextDecoder().decode(b)) as Table))
      .catch(() => {});
    void files("sound/music/themes.json")
      .then((b) => b && (this.themes = JSON.parse(new TextDecoder().decode(b)) as Themes))
      .catch(() => {});
    const timer = setInterval(() => this.musicTick(), 250);
    this.offs.push(() => clearInterval(timer));
    const on = (t: EventTarget, ev: string, f: () => void) => (t.addEventListener(ev, f), this.offs.push(() => t.removeEventListener(ev, f)));
    // Browsers allow sound only after a gesture: the context starts on the first tap or key.
    const start = () => {
      if (!this.ac) {
        try {
          this.ac = new AudioContext();
        } catch {
          return;
        }
        this.sfx = this.ac.createGain();
        this.mus = this.ac.createGain();
        this.sfx.connect(this.ac.destination);
        this.mus.connect(this.ac.destination);
        // The music streams through an audio element into the music gain (iOS ignores an element's own volume).
        this.el = new Audio();
        try {
          this.ac.createMediaElementSource(this.el).connect(this.mus);
        } catch {
          // no routing: the element's own volume
        }
        this.el.addEventListener("ended", () => (this.ended = true));
        this.volumes();
      }
      void this.ac.resume();
    };
    for (const ev of ["pointerup", "keydown", "touchend"]) on(window, ev, start);
    // Away from the page (another app, the phone locked) the game is still: its music and sounds stop, not only turn
    // to nothing (2026-11-13 21:48: "I still hear music when switching apps from pwa"), unless the player keeps
    // the music on in the background (the platform's hush, read through muted()). Back, they go on.
    const away = () =>
      queueMicrotask(() => {
        if (!this.ac || !this.el) return;
        this.volumes();
        if (document.hidden && this.muted()) {
          this.elWas ||= !this.el.paused;
          this.el.pause();
          void this.ac.suspend();
        } else if (!document.hidden) {
          void this.ac.resume();
          if (this.elWas) void this.el.play().catch(() => {});
          this.elWas = false;
        }
      });
    on(document, "visibilitychange", away);
    on(window, "pagehide", away);
    on(window, "pageshow", away);
  }
  /** What dispose() undoes: the music's timer and the page's listeners. */
  private offs: (() => void)[] = [];

  /**
   * Gone with its view, in a page that goes on without it (the lobby's room window over the start screen): the timer and
   * the listeners, the piece playing and the audio context. Without it the start screen's theme played on in the room
   * after its window closed, its timer ticking, and every such window left an audio context behind (a browser allows
   * only a few). Everything after it is a no-op (each use checks the context and the element).
   */
  dispose() {
    for (const off of this.offs.splice(0)) off();
    this.on = false;
    const el = this.el;
    this.el = null;
    if (el) el.pause(), el.removeAttribute("src"), el.load();
    if (this.elUrl) URL.revokeObjectURL(this.elUrl), (this.elUrl = null);
    const ac = this.ac;
    this.ac = this.sfx = this.mus = null;
    void ac?.close().catch(() => {});
  }
  /** The music was playing when the page went away. */
  private elWas = false;

  /** The page's volumes (☰ → Sound: app.volume) and its sound switch. */
  private volumes() {
    let v = { music: 0.5, sfx: 0.8 };
    try {
      v = { ...v, ...(JSON.parse(localStorage.getItem("app.volume") ?? "null") ?? {}) };
    } catch {
      // defaults
    }
    const off = this.muted();
    if (this.sfx) this.sfx.gain.value = off ? 0 : v.sfx;
    if (this.mus) this.mus.gain.value = off ? 0 : v.music * 0.6 * this.fade * this.factor;
  }

  private buffer(file: string): Promise<AudioBuffer | null> {
    let p = this.buffers.get(file);
    if (!p) {
      p = this.files(`sound/${file}`)
        .then((b) => (b && this.ac ? this.ac.decodeAudioData(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer) : null))
        .catch(() => null);
      this.buffers.set(file, p);
    }
    return p;
  }

  /** A theme the manager knows (the engine's list; before themes.json is in, any). */
  private known(theme: string) {
    return !this.themes || !!this.themes[theme];
  }

  /**
   * adaptive_sound changethemenow (the engine): the piece playing stops at once, no fade; a known theme becomes the
   * primary and the one wanted, so its pieces go on until the primary changes again (an unknown one, Urw_040_b's
   * "atmometall", only stops the piece).
   */
  changeNow(theme: string) {
    if (!this.on) return;
    this.cut();
    if (!this.known(theme)) return;
    this.primaryTheme = theme;
    this.want = { theme, fight: false };
    this.fightLeft = -1;
  }

  /** adaptive_sound changetheme (the engine): a known theme is the one wanted; the piece playing fades out (1 s), one
   * of its pieces plays, then the primary's. */
  change(theme: string) {
    if (this.on && this.known(theme)) this.want = { theme, fight: false };
  }

  /** adaptive_sound primary (the engine; the markers through it): the theme a normal piece goes on with when it ends. */
  primary(theme: string | null) {
    if (this.on && (theme === null || this.known(theme))) this.primaryTheme = theme;
  }

  /** adaptive_sound volfact <percent>: the music's volume from now on. */
  volfact(percent: number) {
    if (!Number.isFinite(percent)) return;
    this.factor = Math.max(0, percent) / 100;
    this.volumes();
  }

  /** adaptive_sound stop / start: stopped, the piece playing fades out (a fight's stops at once) and nothing follows. */
  stop() {
    this.on = false;
  }
  start() {
    this.on = true;
  }

  /** The piece playing stopped at once (SoloudAudioPlayer::Stop). */
  private cut() {
    this.el?.pause();
    this.cur = null;
    this.fading = 0;
    this.fade = 1;
    this.ended = false;
    this.volumes();
  }

  /** adaptive_sound autofight (genericfight.tcl fight_music_handling, every round of a fight): the theme's fight
   * stream, looped, until 50 s after the last round. */
  fight(theme: string) {
    if (!this.themes?.[theme]?.fight) return;
    if (!this.cur?.fight) this.want = { theme, fight: true };
    this.fightLeft = 200;
  }

  /** The manager's tick (the engine), every 0.25 s once the page may sound. */
  private musicTick() {
    const el = this.el;
    if (!el || !this.themes || !this.ac || this.ac.state !== "running") return;
    // The fight is over 50 s after its last round: the primary theme again.
    if (this.fightLeft >= 0 && --this.fightLeft === 0) {
      this.fightLeft = -1;
      const t = this.primaryTheme ?? this.cur?.theme;
      if (t) this.want = { theme: t, fight: false };
    }
    if (this.fading > 0) {
      this.fading -= 20;
      if (this.fading > 50) this.fade = this.fading / 100;
      else if (this.fading > 30) el.pause();
      else (this.fading = 0), (this.cur = null), (this.fade = 1);
      this.volumes();
      return;
    }
    // Stopped: the piece fades out (a fight's ends at once), and nothing more.
    if (!this.on) {
      if (this.cur?.fight) this.cut();
      else if (this.cur) this.fading = 100;
      return;
    }
    const cur = this.cur;
    const want = this.want;
    if (cur && want && cur.theme === want.theme && cur.fight === want.fight) this.want = null;
    else if (cur && want) return void (this.fading = 100);
    if (cur && !this.ended) return;
    // Nothing playing, or a piece at its end: the wanted one, else on with the primary theme (or the same).
    const next = this.want ?? (cur ? { theme: this.primaryTheme ?? cur.theme, fight: false } : this.primaryTheme ? { theme: this.primaryTheme, fight: false } : null);
    this.want = null;
    this.ended = false;
    if (next && this.themes[next.theme]) void this.stream(next);
  }

  /** A piece of a theme: its fight stream looped; else its intro the first time, then a standard one at random
   * (not the one just played, when there are others). */
  private async stream(next: { theme: string; fight: boolean }) {
    const t = this.themes?.[next.theme];
    if (!t || !this.el) return;
    this.cur = next;
    const last = this.el.dataset.file;
    const ok = t.standard.filter((f) => !this.broken.has(f));
    const pool = ok.length > 1 ? ok.filter((f) => f !== last) : ok;
    let file = pool[Math.floor(Math.random() * pool.length)];
    if (next.fight && t.fight) file = t.fight;
    else if (t.intro && !this.intros.has(next.theme)) (file = t.intro), this.intros.add(next.theme);
    // (A stream by its data path, s470's voiced clip, in the page's language.)
    const bytes = !file || this.broken.has(file) ? null : await (file.includes("/") ? (this.local?.(file) ?? Promise.resolve(null)) : this.files(`sound/music/${file}`)).catch(() => null);
    if (!bytes && file) this.broken.add(file);
    // (One that can't be had ends at once: the manager goes on with the primary.)
    if (!bytes) return void (this.cur === next && (this.ended = true));
    if (this.cur !== next || !this.el) return;
    if (this.elUrl) URL.revokeObjectURL(this.elUrl);
    this.elUrl = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "audio/mpeg" }));
    this.el.src = this.elUrl;
    this.el.loop = next.fight;
    this.el.dataset.file = file;
    void this.el.play().catch(() => {});
  }

  /**
   * One display frame: every thing whose clip reached a new frame with sounds plays one of them, by the engine's laws.
   * `listener`: where the camera looks (world units) and its zoom (1..2.5).
   */
  tick(things: Iterable<Sounding>, listener: { x: number; y: number; zoom: number }) {
    this.volumes();
    if (!this.ac || !this.table || this.muted() || this.ac.state !== "running") return;
    for (const t of things) {
      const frame = Math.floor(t.time * LAW.frameRate);
      const mark = `${t.clip}:${frame}`;
      const was = this.last.get(t.key);
      if (was === mark) continue;
      this.last.set(t.key, mark);
      // A loop come round to its first frame again is not that frame reached: the frame-0 sound (a walk's step,
      // gehen_l; a run's laufen_schnell_loop) sounds as the clip begins, not on every round (2026-11-16 23:09-23:14:
      // the original's march into the opening "almost no stepping sounds", "some tap tap when they run", "on movement
      // start and maybe on running some", in game too).
      if (frame === 0 && was?.startsWith(`${t.clip}:`)) continue;
      if (!t.seen) continue;
      const list = this.table.anims[`${t.db}.${t.clip}`];
      if (!list) continue;
      const here = list.filter((e) => e[0] === frame);
      if (!here.length) continue;
      const e = here[Math.floor(Math.random() * here.length)];
      this.play(e, t.x - listener.x, t.y - listener.y, listener.zoom);
    }
  }

  /** A sound by its bound name, once, at full presence (sequencer.tcl `sound play <name> <vol>` in a cutscene). */
  play1(name: string, vol: number) {
    if (this.table?.files[name] && !this.muted()) this.play([0, name, vol, 1, 0, 0], 0, 0, 1);
  }

  private play([, name, vol0, freq0, volvar, freqvar]: Entry, dx: number, dy: number, zoom: number) {
    const file = this.table?.files[name];
    if (!file || !this.ac || !this.sfx) return;
    const vol = vol0 * (1 + (Math.random() * 2 - 1) * volvar);
    if (vol <= LAW.minAnimVol) return;
    // The engine: the falloff over the ground plane from the camera's spot, widened by the zoom; the pan by x.
    const zf = (zoom - 1) * 0.3 + 1;
    const att = Math.max(0, Math.hypot(dx, dy) * 0.25 * zf - 0.3);
    const gain = 1 / (att + 1) / zf;
    if (vol * gain <= LAW.minGain || this.voices >= LAW.voices) return;
    const pan = Math.max(-1, Math.min(1, dx * 0.03));
    const rate = Math.max(0.25, freq0 * (1 + (Math.random() * 2 - 1) * freqvar));
    void this.buffer(file).then((buf) => {
      if (!buf || !this.ac || !this.sfx || this.voices >= LAW.voices) return;
      const src = this.ac.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate;
      const g = this.ac.createGain();
      g.gain.value = Math.min(1, vol * gain);
      const p = this.ac.createStereoPanner();
      p.pan.value = pan;
      src.connect(g).connect(p).connect(this.sfx);
      this.voices++;
      src.onended = () => this.voices--;
      src.start();
    });
  }
}
