// The story's scenes as the original tells them: each line's text (Scripts/text/sequences/Urwald_<locale>.txt) in the
// order the sequence script says them (Scripts/sequences/Urwald/<seq>.tcl: `do_text <id> <actor> <anims> <marker>`,
// `do_elf text <id> <anims> <marker>`), voiced from the clip its soundmarker file names (soundmarker/<clip>_<locale>.txt:
// `soundfile clipNNNN.mp3`, then per marker the male take's start and end, and the female's). The camera moves and the
// actors' animations of the cutscene are not played: the words and voices over the running game.
import { parseClipFaces } from "./faces.ts";
type Files = (name: string) => Promise<Uint8Array | null>;

export type Speaker = "gnome" | "elf" | "other";

export interface Line {
  id: string;
  speaker: Speaker;
  /** A gnome's line: spoken by a woman (her picture beside the words). */
  female?: boolean;
  /** Another's line in a scene (Fenris, a troll, Odin): its class and the model its picture is drawn from. */
  cls?: string;
  model?: string;
  /** One of the story's people drawn as a gnome (the tournament's king): its picture is of the actor itself, robe and
   * crown, by its key in the scene's cast. */
  key?: string;
  /** A computer clan's gnome: its clan (1 the voodoo clan... 4 the Vampires), whose cap is its picture. */
  race?: number;
  /** Lines of text (the original's `|` breaks). */
  text: string[];
  /** Seconds into the clip; null when the clip has no take for it. */
  start: number | null;
  end: number | null;
}

export interface Sequence {
  name: string;
  lines: Line[];
  /** The voiced clip (mp3), or null. */
  audio: Uint8Array | null;
}

const decode = (b: Uint8Array) => new TextDecoder("latin1").decode(b);

/**
 * The game's texts and voices in the page's language (its `lang`: en, de, pl or ru). A server with several installers keeps
 * each extra one's language files under `lang/<locale>/` (tools/import/import.py step `lang`); A player's server with one
 * installer has them at their own paths, in that installer's language. A language the files lack falls back to one they
 * have (English first), so a German or Polish installer alone still tells the story, in its own words and voices.
 */
const LOCALES = ["en", "de", "pl", "ru"] as const;
type Locale = (typeof LOCALES)[number];
export const pageLocale = (): Locale => {
  const l = (globalThis as { document?: { documentElement?: { lang?: string } } }).document?.documentElement?.lang?.slice(0, 2);
  return l === "de" || l === "pl" || l === "ru" ? l : "en";
};
/** The languages to try, the page's first. */
const localeOrder = (): Locale[] => [pageLocale(), ...LOCALES.filter((l) => l !== pageLocale())];
/** Each installer's code page: its texts' and its fonts' (the Polish and Russian fonts draw their letters at their
 * code page's codes, kft.ts). */
const CODEPAGE: Record<Locale, number> = { en: 1252, de: 1252, pl: 1250, ru: 1251 };
/** Polish is written in Windows-1250, Russian in Windows-1251, the others in Windows-1252 (which the web's "latin1" is). */
const decodeIn = (b: Uint8Array, l: Locale) => new TextDecoder(`windows-${CODEPAGE[l]}`).decode(b);
/** One language's copy of a file: its `lang/<locale>/` copy, else the file itself. */
const inLocale = async (files: Files, l: Locale, path: string): Promise<Uint8Array | null> =>
  (await files(`lang/${l}/${path}`).catch(() => null)) ?? (await files(path).catch(() => null));
/** A file in the page's language: its `lang/<page language>/` copy (another installer's, import.py step `lang`), else
 * the file itself (the first installer's). For what an installer draws with words in it, as the start screen's logo. */
export const ownLanguage = (files: Files, path: string): Promise<Uint8Array | null> => inLocale(files, pageLocale(), path);
/** A font (gui/fonts/*.kft) in the page's language, with the code page its letters sit at. */
export async function ownFont(files: Files, path: string): Promise<{ bytes: Uint8Array; codepage: number } | null> {
  const l = pageLocale();
  const added = await files(`lang/${l}/${path}`).catch(() => null);
  if (added) return { bytes: added, codepage: CODEPAGE[l] };
  const own = await files(path).catch(() => null);
  if (!own) return null;
  return { bytes: own, codepage: CODEPAGE[(await installedLocales(files))[0] ?? "en"] };
}

/** The languages the owner's installers are in: the first installer's (its story text at its own path), then each one
 * added with `--only lang` (under lang/<locale>/). The platform's automatic language falls back on the first. */
export async function installedLocales(files: Files): Promise<Locale[]> {
  const story = (l: Locale) => `data/scripts/text/sequences/urwald_${l}.txt`;
  const has = async (p: string) => !!(await files(p).catch(() => null));
  const own = await Promise.all(LOCALES.map((l) => has(story(l))));
  const added = await Promise.all(LOCALES.map((l) => has(`lang/${l}/${story(l)}`)));
  const first = LOCALES.filter((_, i) => own[i]);
  return [...first, ...LOCALES.filter((l, i) => added[i] && !first.includes(l))];
}

/** The first language (the page's, then the others) that has the file `path(locale)`: its bytes and language. */
async function localized(files: Files, path: (l: Locale) => string): Promise<{ bytes: Uint8Array; locale: Locale } | null> {
  for (const l of localeOrder()) {
    const bytes = await inLocale(files, l, path(l));
    if (bytes) return { bytes, locale: l };
  }
  return null;
}
/**
 * Marker files an installer shipped with its labels on the wrong takes: label -> the label whose times are its take.
 * The Polish Clip_6a (the elf tells of the Gleipnir) has every label from the laugh on one take late: "Haha" names the
 * 8.9 s of the two sentences after it, "Vor" 1.9 s, "Jahrtausende" (three sentences) 1.8 s, and the laugh's own 1.6 s
 * sits under "Nichts" (2026-11-21: "voice lines cutting short in this one and also wrong hahahahah"). Read from
 * the takes' lengths against the lines' words and the other languages' files; IchGlaube's own 2.2 s fits its line.
 */
const MISLABELLED: Record<string, Record<string, string>> = {
  clip_6a_pl: { Haha: "Nichts", Vor: "Haha", NaKlingt: "Vor", DieWerden: "NaKlingt", ZuEinem: "DieWerden", Dank: "ZuEinem", Damit: "Dank", Tja: "Damit", Jahrtausende: "Tja", UndDas: "Jahrtausende" },
};
/** A marker file with each label given the times of the label the table names for it. */
export function relabelled(src: string, table: Record<string, string> | undefined): string {
  if (!table) return src;
  const lines = src.split(/\r?\n/);
  const times = new Map(lines.map((l) => l.trim().split(/\s+/)).map((w) => [w[0], w.slice(1).join(" ")]));
  return lines.map((l) => { const n = l.trim().split(/\s+/)[0]; return table[n] && times.has(table[n]) ? `${n} ${times.get(table[n])}` : l; }).join("\n");
}
/** A sequence's words and voice in one language: its text, its markers, and the clip they name (that language's). */
async function sequenceFiles(files: Files, sc: { text: string; audio: string | null }) {
  const text = await localized(files, (l) => `data/scripts/text/sequences/${sc.text.toLowerCase()}_${l}.txt`);
  const l = text?.locale ?? pageLocale();
  const mk = sc.audio ? await inLocale(files, l, `data/scripts/sequences/soundmarker/${sc.audio.toLowerCase()}_${l}.txt`) : null;
  const markers = mk ? relabelled(decodeIn(mk, l), MISLABELLED[`${sc.audio!.toLowerCase()}_${l}`]) : null;
  const clip = markers ? parseMarkers(markers).file : null;
  const audio = clip ? await inLocale(files, l, `data/sound/sequenzen/${clip.toLowerCase()}`) : null;
  return { texts: text ? decodeIn(text.bytes, text.locale) : null, markers, audio };
}

/** `{a b} c "d e"` → ["a b", "c", "d e"]: a Tcl command's words, enough for these scripts. */
function words(line: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < line.length) {
    while (line[i] === " " || line[i] === "\t") i++;
    if (i >= line.length || line[i] === ";") break;
    if (line[i] === "{") {
      let depth = 0;
      const s = i;
      for (; i < line.length; i++) {
        if (line[i] === "{") depth++;
        else if (line[i] === "}" && --depth === 0) break;
      }
      out.push(line.slice(s + 1, i));
      i++;
    } else if (line[i] === '"') {
      const e = line.indexOf('"', i + 1);
      out.push(line.slice(i + 1, e < 0 ? undefined : e));
      i = e < 0 ? line.length : e + 1;
    } else {
      const s = i;
      while (i < line.length && line[i] !== " " && line[i] !== "\t" && line[i] !== ";") i++;
      out.push(line.slice(s, i));
    }
  }
  return out;
}

/** The world's text file: `<id> <text>` per line. */
export function parseTexts(src: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const raw of src.split(/\r?\n/)) {
    const hit = /^(\S+)\s+(.*)$/.exec(raw.trim());
    if (hit && !m.has(hit[1])) m.set(hit[1], hit[2].trim());
  }
  return m;
}

/**
 * A soundmarker file: the clip's file name, and per marker [start, end]: the male take, else the female; with `female`
 * the female take, else the male (sequencer.tcl do_text: `get_audio_marker $txttime $female`, the speaking actor's
 * gender; The owner 11-09 01:37 "voice lines gender should be the gender of the gnome that stepped in").
 */
export function parseMarkers(src: string, female = false): { file: string | null; marks: Map<string, [number, number]> } {
  const marks = new Map<string, [number, number]>();
  let file: string | null = null;
  for (const raw of src.split(/\r?\n/)) {
    const w = raw.trim().split(/\s+/);
    if (w[0] === "soundfile") file = w[1] ?? null;
    else if (w.length >= 3 && !Number.isNaN(Number(w[1]))) {
      const [a, b, c, d] = w.slice(1).map(Number);
      const [x, y, u, v] = female ? [c, d, a, b] : [a, b, c, d];
      if (y > x) marks.set(w[0], [x, y]);
      else if (v > u) marks.set(w[0], [u, v]);
    }
  }
  return { file, marks };
}

/** The lines of a sequence script, in order, with who says them and their marker. */
export function parseScript(src: string, world: string): { text: string; audio: string | null; says: { id: string; speaker: Speaker; marker: string }[] } {
  let text = world;
  let audio: string | null = null;
  const says: { id: string; speaker: Speaker; marker: string }[] = [];
  // Who is one of ours: in the first contact, actor 0 is the clan's gnome and the others are the Peacers.
  const othersTalk = /PseudoZwerg|kiffen/.test(src);
  for (const raw of src.split(/\r?\n/)) {
    const line = raw.replace(/^\+/, "").trim();
    if (line.startsWith("#") || line.startsWith("//")) continue;
    const w = words(line);
    if (w[0] === "sq_text" && w[1] === "file") text = w[2];
    else if (w[0] === "sq_audio" && w[1] === "open") audio = w[2];
    else if (w[0] === "do_text" && w[1]) {
      const actor = Number(w[2]);
      const marker = w[4] && w[4] !== "Auto" ? w[4] : w[1];
      says.push({ id: w[1], speaker: othersTalk && actor > 0 ? "other" : "gnome", marker });
    } else if (w[0] === "do_elf" && w[1] === "text" && w[2]) says.push({ id: w[2], speaker: "elf", marker: w[4] && w[4] !== "Auto" ? w[4] : w[2] });
  }
  return { text, audio, says };
}

/**
 * The world a sequence's script lies under (data/scripts/sequences/<world>; its texts are its own `sq_text file`, else
 * <world>_<locale>.txt): the metal world's swf_*, the crystal world's kri_* and the Brains', the lava world's lav_*,
 * Fenris's and the end's; the surface's: the Introduction's (Tut_*, tut_2500, TutorialEnd), the tournament's (tourn_*),
 * Odin's, the endings, game over, the giant fairy's; the main menu's (st0nn_*, start_0nn); the rest the jungle's.
 */
export const sceneWorld = (seq: string) =>
  /^swf_/i.test(seq)
    ? "Schwefel"
    : /^(kri_|brains_)/i.test(seq)
      ? "Kristall"
      : /^(lav_|fenris_|unq_ende)/i.test(seq)
        ? "Lava"
        : /^(odin_|extro_|gameover|riesenelfe_|tut_|tutorialend|tourn_)/i.test(seq)
          ? "Oberwelt"
          : /^(st\d{3}_|start_\d{3})/i.test(seq)
            ? "Menue"
            : "Urwald";

/** A sequence of the jungle (urw_3, urw_6a, ErsterKontakt...) from the owner's files, or null without them. */
export async function loadSequence(files: Files, name: string, world = "Urwald", female = false): Promise<Sequence | null> {
  const script = await files(`data/scripts/sequences/${world.toLowerCase()}/${name.toLowerCase()}.tcl`).catch(() => null);
  if (!script) return null;
  const sc = parseScript(decode(script), world);
  const said = await sequenceFiles(files, sc);
  if (said.texts === null) return null;
  const texts = parseTexts(said.texts);
  const marks = said.markers ? parseMarkers(said.markers, female).marks : new Map<string, [number, number]>();
  const male = said.markers ? parseMarkers(said.markers).marks : marks;
  const audio = said.audio;
  const lines: Line[] = [];
  for (const s of sc.says) {
    const t = texts.get(s.id);
    if (!t || lines[lines.length - 1]?.id === s.id) continue;
    // Our gnome speaks as the one who stepped in; the others (the elf, the Peacers) keep their own takes.
    const take = s.speaker === "gnome" ? marks : male;
    const m = take.get(s.marker) ?? take.get(s.id) ?? null;
    lines.push({ id: s.id, speaker: s.speaker, text: t.split("|").map((x) => x.trim()).filter(Boolean), start: m?.[0] ?? null, end: m?.[1] ?? null });
  }
  return lines.length ? { name, lines, audio } : null;
}

/** A cutscene's script with what it says (its text file's lines, its voice's markers for the speaker's gender and the
 * male takes, the clip): what the sequencer plays (view/cutscene.ts). */
export interface CutsceneFiles {
  script: string;
  texts: Map<string, string>;
  marks: Map<string, [number, number]>;
  male: Map<string, [number, number]>;
  /** The women's takes (the markers' second pair), for a line a woman says. */
  female: Map<string, [number, number]>;
  audio: Uint8Array | null;
  /** Every class's animations by the names the scripts use (`set_class_anim scratchhead mann.kopf_kratzen`): the clip
   * of each, by class (classAnims). */
  anims: ClassAnims;
  /** The clips with a face of their own (the same file's `{eyes ...}` / `{face ...}` lists). */
  clipFaces: ReturnType<typeof parseClipFaces>;
}

/** Each class's animations by the names the scripts use: class → name → `model.clip` (the gnome's under "Zwerg"). */
export type ClassAnims = Map<string, Map<string, string>>;

/**
 * The class scripts that name animations: each `def_class <Name>` block's `set_class_anim <name> <model>.<clip>` lines,
 * and the shared files the block calls where it calls them (the gnome-shaped classes' zwerg/z_anims.tcl, the Wuker's
 * w_globals.tcl, the troll's t_globals.tcl, the giant hamster's rh_globals.tcl). A later line for the same name wins,
 * as the Trompeter's own `standstill` after z_anims.tcl's. The scenes' `do_action <actor> anim kingbedloopb`,
 * `set_anim`, a line's gestures are these names of the actor's own class (odin_001.tcl: the king in bed's
 * `kingbedloopb` is actors.tcl's mann.koenig_bett_loop_b, God's hand's `takeclocka` odin.tcl's odinshand.uhr_nehmen_a).
 */
const CLASS_ANIM_FILES = [
  "zwerg/zwerg", "zwerg/actors", "zwerg/baby",
  "characters/odin", "characters/fenris", "characters/riesenelfe", "characters/hamster", "characters/riesenhamster",
  "characters/wuker", "characters/troll", "characters/drache", "characters/drachenb", "characters/krake",
  "characters/pflanzen", "characters/raupe", "characters/brut", "characters/spinne",
  "story/metallwelt", "story/lavawelt", "story/kristallwelt",
  "items/tueren", "items/tuerundtor", "items/wasser", "items/pilz", "items/schalter", "items/transport", "items/fallen",
];
const ANIM_LINE = /^\s*set_class_anim\s+(\S+)\s+(\S+)/;
const CALL_LINE = /^\s*call\s+scripts\/(classes\/\S+\.tcl)/i;

/** One script's classes and their animation names into `out`; `called` gives a called file's text (already loaded). */
export function parseClassAnims(src: string, called: (path: string) => string | undefined, out: ClassAnims = new Map()): ClassAnims {
  let cur: Map<string, string> | null = null;
  const take = (text: string, into: Map<string, string>, depth: number) => {
    for (const line of text.split(/\r?\n/)) {
      const a = ANIM_LINE.exec(line);
      if (a) into.set(a[1], a[2]);
      const c = depth < 3 ? CALL_LINE.exec(line) : null;
      const inc = c ? called(c[1].toLowerCase()) : undefined;
      if (inc) take(inc, into, depth + 1);
    }
  };
  // (A class made for each name of a loop, `foreach wukerclass {Wuker Schwefelwuker} { def_class $wukerclass ...`: the
  // Wuker and the sulphur Wuker, the crystal and lava broods, share one.)
  const loops = new Map<string, string[]>();
  for (const line of src.split(/\r?\n/)) {
    const f = /^\s*foreach\s+(\w+)\s+\{([^}]*)\}/.exec(line);
    if (f) loops.set(f[1], f[2].trim().split(/\s+/));
    const d = /^\s*def_class\s+(\S+)/.exec(line);
    if (d) {
      cur = new Map();
      for (const name of d[1].startsWith("$") ? (loops.get(d[1].slice(1)) ?? []) : [d[1]]) out.set(name, cur);
      continue;
    }
    if (cur) take(line, cur, 0);
  }
  return out;
}

let classFaces: ReturnType<typeof parseClipFaces> = new Map();
let classAnims: Promise<ClassAnims> | null = null;
function loadClassAnims(files: Files): Promise<ClassAnims> {
  const text = (path: string) => files(`data/scripts/${path}`).then((b) => (b ? decode(b) : ""), () => "");
  return (classAnims ??= (async () => {
    const shared = ["classes/zwerg/z_anims.tcl", "classes/characters/w_globals.tcl", "classes/characters/t_globals.tcl", "classes/characters/rh_globals.tcl"];
    const [inc, own] = await Promise.all([Promise.all(shared.map(text)), Promise.all(CLASS_ANIM_FILES.map((f) => text(`classes/${f}.tcl`)))]);
    const calls = new Map(shared.map((path, k) => [path, inc[k]]));
    classFaces = parseClipFaces(inc[0]);
    const out: ClassAnims = new Map();
    for (const src of own) parseClassAnims(src, (path) => calls.get(path), out);
    // The gnome's own (zwerg.tcl calls z_anims.tcl), even where zwerg.tcl itself can't be read.
    if (!out.get("Zwerg")?.size) out.set("Zwerg", parseClassAnims(`def_class Zwerg\n${inc[0]}`, () => undefined).get("Zwerg")!);
    return out;
  })().catch(() => ((classAnims = null), new Map())));
}

/**
 * The clips that bring their own face (z_anims.tcl `set_class_anim smokepot mann.kiffen {eyes ...}`), by the clip's
 * name (`kiffen`): play_anim starts it with the clip in play as in a scene (actors.tcl get_classaniminfo).
 */
export async function clipFacesByClip(files: Files): Promise<Map<string, { mesh: "face" | "eyes"; list: string[] }>> {
  const anims = (await loadClassAnims(files)).get("Zwerg") ?? new Map<string, string>();
  const out = new Map<string, { mesh: "face" | "eyes"; list: string[] }>();
  for (const [name, face] of classFaces) {
    const clip = anims.get(name);
    if (clip) out.set(clip.slice(clip.indexOf(".") + 1), face);
  }
  return out;
}

export async function loadCutscene(files: Files, name: string, world = "Urwald", female = false): Promise<CutsceneFiles | null> {
  const bytes = await files(`data/scripts/sequences/${world.toLowerCase()}/${name.toLowerCase()}.tcl`).catch(() => null);
  if (!bytes) return null;
  const script = decode(bytes);
  const sc = parseScript(script, world);
  const said = await sequenceFiles(files, sc);
  const texts = said.texts !== null ? parseTexts(said.texts) : new Map<string, string>();
  const none = new Map<string, [number, number]>();
  const marks = said.markers ? parseMarkers(said.markers, female).marks : none;
  const male = said.markers ? parseMarkers(said.markers).marks : none;
  const fem = said.markers ? parseMarkers(said.markers, true).marks : none;
  const audio = said.audio;
  const anims = await loadClassAnims(files);
  return { script, texts, marks, male, female: fem, audio, anims, clipFaces: classFaces };
}

/** The Introduction's words (view/intro.ts): each line's text by its id, each id's voice take, the language they are in;
 * the voice's files by name. */
export interface Tutorial {
  texts: Map<string, string>;
  takes: Map<string, [number, number]>;
  locale: string;
  audio(file: string): Promise<Uint8Array | null>;
}

/** The Introduction's two parts' files: the lessons' (Trigger_Tutorial), Odin's tournament's (Trigger_Tournament). */
const TUTORIAL_FILES = { lessons: ["tutorial", "tutmarker"], tournament: ["tournament", "tourmarker"] } as const;

/**
 * The Introduction's texts and voice takes in the page's language (Trigger_Tutorial.tcl get_text, get_soundmarker):
 * Scripts/text/sequences/Tutorial_<locale>.txt, `<id> <text>` per line; Scripts/sequences/soundmarker/
 * Tutmarker_<locale>.txt, `<id> <start> <end> ...` per line. Each takes the first line of an id, as the original's search
 * from the top does. The takes are in the voice file the lesson opened (soundfile_open: Sound/Sequenzen/<file>.mp3).
 * The tournament's are Tournament_<locale>.txt and Tourmarker_<locale>.txt (Trigger_Tournament.tcl's own get_text).
 */
export async function loadTutorial(files: Files, part: keyof typeof TUTORIAL_FILES = "lessons"): Promise<Tutorial | null> {
  const [name, marker] = TUTORIAL_FILES[part];
  const text = await localized(files, (l) => `data/scripts/text/sequences/${name}_${l}.txt`);
  if (!text) return null;
  const l = text.locale;
  const texts = new Map<string, string>();
  for (const raw of decodeIn(text.bytes, l).split(/\r?\n/)) {
    const w = raw.trim().split(/\s+/);
    if (w[0] && !w[0].startsWith("#") && w.length > 1 && !texts.has(w[0])) texts.set(w[0], w.slice(1).join(" "));
  }
  const takes = new Map<string, [number, number]>();
  const mk = await inLocale(files, l, `data/scripts/sequences/soundmarker/${marker}_${l}.txt`);
  for (const raw of mk ? decodeIn(mk, l).split(/\r?\n/) : []) {
    const w = raw.trim().split(/\s+/);
    const [a, b] = [Number(w[1]), Number(w[2])];
    if (w[0] && !w[0].startsWith("#") && Number.isFinite(a) && b > a && !takes.has(w[0])) takes.set(w[0], [Math.max(0, a), b]);
  }
  return { texts, takes, locale: l, audio: (file) => inLocale(files, l, `data/sound/sequenzen/${file.toLowerCase()}.mp3`) };
}

/** The quest log's entries (Scripts/text/doc/<locale>/diary_15.tcl: `questlog <id> "<title>" "<text>"`). */
export async function loadQuests(files: Files): Promise<Map<string, { title: string; text: string }>> {
  const out = new Map<string, { title: string; text: string }>();
  const doc = await localized(files, (l) => `data/scripts/text/doc/${l}/diary_15.tcl`);
  if (!doc) return out;
  for (const raw of decodeIn(doc.bytes, doc.locale).split(/\r?\n/)) {
    const w = words(raw.trim());
    if (w[0] === "questlog" && w.length >= 4) out.set(w[1], { title: w[2], text: w[3] });
  }
  return out;
}

/**
 * The game's own texts (data/messages.txt, the `lmsg` table: `## "Key"`, then one line per language, `en "..."`), their
 * lines in the page's language (else English) by key: the books' titles (misc_items.tcl Schatzbuch: `set_objname this [lmsg $buchname]`) and more.
 */
export async function loadMessages(files: Files): Promise<Map<string, string>> {
  return messagesIn(await loadLmsg(files));
}
/** The `lmsg` table's lines in the page's language (else English), by key. */
export function messagesIn(lmsg: Map<string, Record<string, string>>): Map<string, string> {
  const out = new Map<string, string>();
  const l = pageLocale();
  for (const [key, by] of lmsg) {
    const t = by[l] ?? by.en;
    if (t !== undefined) out.set(key, t);
  }
  return out;
}

/**
 * A book's title key (misc_items.tcl Schatzbuch Editor_Set_Info): its experience's name, Pos or Neg by the gain's sign,
 * and one of five (the original draws it at random; here by the gain, so a book keeps its title).
 */
const BOOK_SUBJECT: Record<string, string> = { F_D: "Verteidigung", F_K: "Kungfu", F_B: "Schusswaffen", F_T: "Zweihandkampf", F_S: "Schwertkampf", Ene: "Alchemie", Hit: "Gesundheit", Moo: "Stimmung", Met: "Metalle", Exp: "Gehirngroesse", Ste: "Steine", Tra: "Transport", Ser: "Service", Hol: "Holz", Nah: "Nahrung" };
/** The key of what a book teaches (Schatzbuch Editor_Set_Info `erfahrung`: "Holz", "Stimmung"...). */
export const bookSubjectKey = (gain: [string, number]) => BOOK_SUBJECT[gain[0].slice(4, 7)] ?? "Assemblerprogrammierung";
export function bookTitleKey(gain: [string, number]): string {
  const subject = BOOK_SUBJECT[gain[0].slice(4, 7)] ?? "Assemblerprogrammierung";
  let h = 0;
  for (const ch of `${gain[0]}${gain[1]}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `${subject}${gain[1] < 0 ? "Neg" : "Pos"}${h % 5}`;
}

/**
 * The gnomes' chat lines (Scripts/text/talk/*_<locale>.tcl: `smalltalk add "<topic>" {gender partner valueLo valueHi
 * civ moodLo moodHi [civMax]` then the quoted lines), by topic. A line with a leading `:` is the listener's; several of
 * one speaker in a row are that turn's choices, one of them said (z_spare_talk.tcl sparetime_talk_loop).
 */
export interface TalkEntry {
  /** Who may say it: 1 a man, 2 a woman, 4 to its own gender, 8 to the other (a bit mask). */
  gen: number;
  /** 1 its partner elsewhere, 2 talking to its partner, 4 the partner beside them. */
  pat: number;
  /** The issue's weight it fits. */
  value: [number, number];
  /** The colony's civ_state it needs, and the one above which it is no longer said. */
  civ: [number, number];
  lo: number;
  hi: number;
  lines: string[];
}

/**
 * The entries a speaker may pick from (sparetime_talk_phrase, z_spare_talk.tcl:752-768): by its gender and the
 * listener's, its partner, the issue's weight, the colony's civ_state and its mood.
 */
export function talkFits(e: TalkEntry, female: boolean, same: boolean, pat: number, value: number, civ: number, mood: number): boolean {
  const gen = (female ? 2 : 1) + (same ? 4 : 8);
  if ((e.gen & gen) !== gen || (e.pat & pat) !== pat) return false;
  if (e.value[0] > value + 1 || e.value[1] < value - 0.5) return false;
  if (e.civ[0] > civ + 0.01 || e.civ[1] < civ - 0.01) return false;
  return e.lo <= mood + 0.01 && e.hi >= mood - 0.01;
}

/** One chat of an entry: who says what, a turn's choices settled by the seed (sparetime_talk_loop). */
export function talkTurns(e: TalkEntry, seed: number): { lead: boolean; text: string }[] {
  const out: { lead: boolean; text: string }[] = [];
  let i = 0;
  let many = false;
  let k = seed >>> 0;
  while (i < e.lines.length) {
    const answer = e.lines[i].startsWith(":");
    if (answer === many) {
      out.push({ lead: !answer, text: e.lines[i++].replace(/^:+/, "").trim() });
      continue;
    }
    // A run of one speaker's choices: one of them.
    let j = i;
    while (j < e.lines.length && e.lines[j].startsWith(":") === answer) j++;
    const pick = e.lines[i + (k % (j - i))];
    k = Math.floor(k / 7) + 13;
    out.push({ lead: !answer, text: pick.replace(/^:+/, "").trim() });
    many = !many;
    i = j;
  }
  return out;
}

const TALK_FILES = ["smalltalk", "commontalk", "sparetalk", "socialtalk", "worktalk"];
export async function loadTalk(files: Files): Promise<Map<string, TalkEntry[]>> {
  const out = new Map<string, TalkEntry[]>();
  for (const f of TALK_FILES) {
    const b = await localized(files, (l) => `data/scripts/text/talk/${f}_${l}.tcl`);
    if (!b) continue;
    const text = decodeIn(b.bytes, b.locale);
    // (Never across the next entry: the one-row answers above an entry would swallow it.)
    const re = /smalltalk add "(\w+)"\s*\{([^\n}]*)\n((?:(?!smalltalk add)[\s\S])*?)\n\}/g;
    for (const m of text.matchAll(re)) {
      const nums = m[2].trim().split(/\s+/).map(Number);
      const lines = [...m[3].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((q) => q[1].replace(/\\n/g, "\n").trim()).filter((l) => l.replace(/^:+/, "").trim());
      if (!lines.length || nums.length < 7) continue;
      const list = out.get(m[1]) ?? [];
      list.push({ gen: nums[0], pat: nums[1], value: [nums[2], nums[3]], civ: [nums[4], nums[7] ?? Infinity], lo: nums[5], hi: nums[6], lines });
      out.set(m[1], list);
    }
    // The answers and greetings (commontalk: `smalltalk add "xxg" {0.0 1.0` then the line and the brace on one row:
    // only the mood it is said in, z_spare_talk.tcl sparetime_talk_answer).
    for (const m of text.matchAll(/smalltalk add "(xx\w)"\s*\{\s*([\d.]+)\s+([\d.]+)\s*\r?\n\s*"((?:[^"\\]|\\.)*)"\s*\}/g)) {
      const list = out.get(m[1]) ?? [];
      list.push({ gen: 15, pat: 7, value: [0, Infinity], civ: [0, Infinity], lo: Number(m[2]), hi: Number(m[3]), lines: [m[4].trim()] });
      out.set(m[1], list);
    }
  }
  return out;
}

/**
 * The game's own words in every language the installer has (data/messages.txt, the `lmsg` table: `## "Key"`, then
 * `en "..."`, `de "..."`...): by key, then by language.
 */
export async function loadLmsg(files: Files): Promise<Map<string, Record<string, string>>> {
  const out = new Map<string, Record<string, string>>();
  // The installer's table, then the page language's own installer's (lang/<locale>/: the Polish one alone has `pl`).
  const tables = [await files("data/messages.txt").catch(() => null)];
  if (pageLocale() !== "en") tables.push(await files(`lang/${pageLocale()}/data/messages.txt`).catch(() => null));
  for (const b of tables) {
    if (!b) continue;
    // The Polish installer's table is written in Windows-1250, the Russian one's in Windows-1251; its keys are the
    // German words in Windows-1252 whatever the installer ("Ernährung"), as are its English and German lines. So a
    // line is read in the code page of what it is: a key or an en/de line in 1252, a pl or ru line in its own.
    const latin = decode(b).split(/\r?\n/);
    const own = /^pl\s+"/m.test(latin.join("\n")) ? "pl" : /^ru\s+"/m.test(latin.join("\n")) ? "ru" : null;
    const lines = own ? decodeIn(b, own).split(/\r?\n/) : latin;
    const seen = new Set<string>();
    let cur: Record<string, string> | null = null;
    for (let i = 0; i < latin.length; i++) {
      const lt = latin[i].trim();
      const k = /^##\s+"(.*)"\s*$/.exec(lt);
      if (k) {
        if (seen.has(k[1])) cur = null;
        else seen.add(k[1]), out.set(k[1], (cur = out.get(k[1]) ?? {}));
        continue;
      }
      const t = own && lt.startsWith(own) ? (lines[i] ?? "").trim() : lt;
      const m = cur ? /^([a-z]{2})\s+"(.*)"\s*$/.exec(t) : null;
      if (m && cur && !(m[1] in cur)) cur[m[1]] = m[2];
    }
  }
  return out;
}

/** Marks a help page's link among its prints (loadDocPage). */
export const DOC_LINK = "\u0001";
/** A link of a page's own (DOC_ACT + the script's command + DOC_ACT + its words' message key + DOC_ACT), in a print: a
 * proc of the page that makes one (Win_CF's and Win_CW's `proc restart`: `set ex "<command>"`, `layout autoxlink $ex
 * /(tx[lmsg "continue"])`), called as `[restart]` in a print. The window wires it (docs.ts). */
export const DOC_ACT = "\u0002";
/**
 * One of the original's help pages (Scripts/text/doc/<locale>/<name>.tcl: the tech tree's `tt_<class>`, the travel
 * diary's `diary_<n>`): what it prints, in order, in the window's markup (view/docs.ts; pagePrints).
 */
export async function loadDocPage(files: Files, name: string): Promise<string[] | null> {
  const doc = await localized(files, (l) => `data/scripts/text/doc/${l}/${name.toLowerCase()}.tcl`);
  return doc ? pagePrints(decodeIn(doc.bytes, doc.locale)) : null;
}

/**
 * A text window a script opens (`textwin run data/scripts/text/multiplayer/<name>_[locale].tcl; textwin show`: the
 * multiplayer modes' Start, Win and Lose pages, GameObserver.tcl loadtextwin): what it prints, as a help page's.
 */
export async function loadTextWin(files: Files, name: string, rand: () => number = Math.random): Promise<string[] | null> {
  const doc = await localized(files, (l) => `data/scripts/text/multiplayer/${name}_${l}.tcl`);
  return doc ? pagePrints(decodeIn(doc.bytes, doc.locale), rand) : null;
}

/**
 * What a page script prints, in order (`textwin print "..."`, `layout print "..."`), with onlinehelputils.tcl's own
 * words: `ohlp_initstyle` the page's margins, `paragraph` its text and two line ends, `linkline` a link to another page
 * on a line of its own (given on as DOC_LINK + page + DOC_LINK + words, for the window to wire), `pickone {...}` one of
 * its lines at random; and the page's own procs that make a link where a print calls them (DOC_ACT).
 */
export function pagePrints(text: string, rand: () => number = Math.random): string[] {
  const out: string[] = [];
  // The page's procs that make a link (DOC_ACT), by name.
  const acts = new Map<string, string>();
  for (const p of text.matchAll(/proc\s+(\w+)\s*\{\s*\}\s*\{([\s\S]*?)\n\}/g)) {
    const cmd = /set\s+ex\s+"([^"]*)"/.exec(p[2])?.[1];
    // (Win_CF's words in a text markup, `/(tx[lmsg "continue"])`; Win_CW's bare, `[lmsg "continue"]`.)
    const key = /autoxlink\s+\$ex\s+(?:\/\(tx)?\[lmsg\s+"([^"]+)"\]/.exec(p[2])?.[1];
    if (cmd && key) acts.set(p[1], DOC_ACT + cmd + DOC_ACT + key + DOC_ACT);
  }
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const m = /^\s*(?:textwin|layout)\s+print\s+"(.*)"\s*$/.exec(raw);
    if (m) out.push(m[1].replace(/\[(\w+)\]/g, (all, name: string) => acts.get(name) ?? all));
    if (/^\s*ohlp_initstyle\s*$/.test(raw)) out.push("/(ml15,mr15,ls0,hp3)");
    const para = /^\s*paragraph\s+"(.*)"\s*$/.exec(raw);
    if (para) out.push(`${para[1]} /p/p`);
    const link = /^\s*linkline\s+"?([\w.]+?)(?:\.tcl)?"?\s+"(.*)"\s*$/.exec(raw);
    if (link) out.push(DOC_LINK + link[1] + DOC_LINK + link[2]);
    if (/^\s*pickone\s*\{/.test(raw)) {
      let block = raw.slice(raw.indexOf("{") + 1);
      while (!block.includes("}") && i + 1 < lines.length) block += "\n" + lines[++i];
      const picks = [...block.slice(0, block.indexOf("}")).matchAll(/"([^"]*)"/g)].map((x) => x[1]);
      if (picks.length) out.push(picks[Math.min(picks.length - 1, Math.floor(rand() * picks.length))]);
    }
  }
  return out;
}

/**
 * A chat line in the speaker's own gender (Polish only). The original's lines for anyone (`gen` 15) were translated
 * once, in the man's forms: a woman said "pracowałem" (2026-11-17: "not gendered chatter, female shouldn't say
 * pracowałem"). The past tense's first person goes to the woman's (-łem → -łam, -łbym → -łabym, wziąłem → wzięłam,
 * szedłem → szłam), and the second person (-łeś, -łbyś) to the listener's. German and English have no such forms.
 */
export function inGender(text: string, female: boolean, toFemale: boolean): string {
  if (pageLocale() !== "pl") return text;
  let t = text;
  if (female) {
    t = t
      .replace(/szedłem\b/g, "szłam")
      .replace(/ąłem\b/g, "ęłam")
      .replace(/(\p{L})łem\b/gu, "$1łam")
      .replace(/(\p{L})łbym\b/gu, "$1łabym");
  }
  if (toFemale) {
    t = t
      .replace(/szedłeś\b/g, "szłaś")
      .replace(/ąłeś\b/g, "ęłaś")
      .replace(/(\p{L})łeś\b/gu, "$1łaś")
      .replace(/(\p{L})łbyś\b/gu, "$1łabyś");
  }
  return t;
}
