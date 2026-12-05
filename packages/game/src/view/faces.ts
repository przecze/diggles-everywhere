// The gnomes' faces (Scripts/classes/zwerg/z_faceanim.tcl; Diggles-Unity Docs/FACE_ANIMATION.md): two flip books of
// textures, the face with the mouth on the model's submesh 3 and the eyes on submesh 4, a tenth of a second a frame
// (set_textureanimation). The number is the place in the material's def_texture list (init/txtinit.tcl): faces 0
// normal, 3 angry, 6 a grin, 9 to 15 the mouth shapes (A_I, C_D, E, F_V, M_B, O_U, W_Q); eyes 0 normal, 7 tired,
// 8 sleepy, 9 shut, 12 awake, 14 to 29 looking left, right, up, down by how awake it is.

/** The expressions (z_faceanim.tcl:68-91): the face and the eyes of each. */
export const FEELINGS: Record<string, [number, number]> = {
  bad_awake: [3, 12],
  bad_normal: [3, 0],
  bad_dizzy: [3, 8],
  bad_tired: [3, 7],
  bad_sleep: [3, 9],
  normal_awake: [0, 12],
  normal_normal: [0, 0],
  normal_dizzy: [0, 8],
  normal_tired: [0, 7],
  normal_sleep: [0, 9],
  good_awake: [6, 12],
  good_normal: [6, 0],
  good_dizzy: [6, 8],
  good_tired: [6, 7],
  good_sleep: [6, 9],
  normal_sceptical: [0, 10],
  normal_astounded: [0, 3],
  fight_v0: [2, 4],
  fight_v1: [3, 4],
  fight_v2: [5, 4],
  fight_v3: [6, 4],
  fight_flee: [2, 2],
};

/** The blink by how awake it is (fanim_<alert>_blinzeln): two seconds of eyes, shut three times. */
const BLINK = (open: number) => [open, open, open, 9, open, open, open, open, open, open, open, 9, open, open, open, open, open, open, open, 9];
const OPEN: Record<string, number> = { awake: 12, normal: 0, dizzy: 8, tired: 7 };
/** A blink in a hundred updates of its attributes (fanim_filler_sequences: 9.0), one a second. */
export const BLINK_CHANCE = 0.09;
const FRAME = 0.1;

/** Its mood for the face by its attributes (z_events.tcl:1781-1799). */
export function commonMood(g: { mood?: number; nutrition: number; alertness: number; hp: number; sleeping?: boolean }): string {
  const mo = g.mood ?? 0.8;
  const feel = mo < 0.4 || g.nutrition < 0.2 || g.alertness < 0.1 || g.hp < 0.5 ? "bad" : mo < 0.8 || g.nutrition < 0.4 || g.alertness < 0.2 || g.hp < 0.8 ? "normal" : "good";
  const alert = g.sleeping ? "sleep" : g.alertness < 0.3 ? "tired" : g.alertness < 0.6 ? "dizzy" : g.alertness < 0.8 ? "normal" : "awake";
  return `${feel}_${alert}`;
}

export interface Face {
  /** Its mood (good_awake...) and what that looks like: the face and the eyes it goes back to. */
  mood: string;
  common: [number, number];
  /** Follows its attributes (false while a scene gave it an expression: set_special_feeling_fanim). */
  auto: boolean;
  /** The flip books running: the frames left and the time into the first. */
  face: number[];
  eyes: number[];
  tFace: number;
  tEyes: number;
  /** Seconds until its attributes are looked at again. */
  next: number;
  /** Where its eyes go to the one it looks at (set_eye_focus: the one it talks with), if not straight ahead. */
  focus?: "l" | "r" | "o" | "u" | null;
}

/**
 * Which way the eyes turn to the one looked at (z_faceanim.tcl adjust_eye_focus): `angle` to it from the way the gnome
 * faces (radians), `height` the angle down to it (positive: it is lower). Straight ahead when it is about in front
 * (under 0.5 across and 0.4 up or down) or behind (over 2.14); else up or down when that is the larger angle, else to
 * the side: a positive angle is "l", the eyes whose pupils go to the picture's left (zmann_augen_wach_links), which on
 * a face seen from the front is the gnome's own right. So `angle` is positive to the gnome's right.
 */
export function eyeFocus(angle: number, height: number): "l" | "r" | "o" | "u" | null {
  const turn = angle < -3.14 ? angle + 6.28 : angle > 3.14 ? angle - 6.28 : angle;
  const side = Math.abs(turn);
  const up = Math.abs(height);
  const ahead = side < 0.5 && up < 0.4; // about straight ahead: the eyes stay put
  const behind = side > 2.14; // beyond what the eyes can turn to
  if (ahead || behind) return null;
  if (up > side) return height > 0 ? "u" : "o";
  return turn > 0 ? "l" : "r";
}

export function newFace(): Face {
  return { mood: "normal_normal", common: [0, 0], auto: true, face: [], eyes: [], tFace: 0, tEyes: 0, next: 0 };
}

/** A frame list's entry as a texture's number (start_fanim_sequence): a letter is the face it has, for the eyes `l r o
 * u` a look to that side by how awake it is. */
function frameOf(f: Face, mesh: "face" | "eyes", entry: string): number {
  if (/^\d+$/.test(entry)) return Number(entry);
  if (mesh === "eyes" && "lrou".includes(entry) && entry.length === 1) {
    const alert = f.mood.split("_")[1];
    if (alert !== "sleep") return 14 + ({ awake: 0, normal: 4, dizzy: 8, tired: 12 }[alert] ?? 4) + "lrou".indexOf(entry);
  }
  return f.common[mesh === "face" ? 0 : 1];
}

/** Starts a flip book on the face or the eyes (start_fanim "-mesh face|eyes"): the scripts' list, as `c 4 4 c`. */
export function startFace(f: Face, mesh: "face" | "eyes", list: string[]) {
  const frames = list.map((e) => frameOf(f, mesh, e));
  if (mesh === "face") (f.face = frames), (f.tFace = 0);
  else (f.eyes = frames), (f.tEyes = 0);
}

/** An expression from a scene (sq_actor express): held until it is let go (`null`: its own mood again). */
export function express(f: Face, feeling: string | null) {
  if (feeling === null) return void (f.auto = true), (f.next = 0);
  const look = FEELINGS[feeling];
  if (!look) return;
  f.auto = false;
  f.mood = feeling;
  f.common = [look[0], look[1]];
}

/**
 * A step of its face: its mood from its attributes once a second with now and then a blink (evt_zwerg_attribupdate:
 * set_fanim_feeling, random_fanim_sequence), the flip books a frame each tenth of a second. What shows now.
 */
export function stepFace(f: Face, dt: number, g: Parameters<typeof commonMood>[0] | null, rnd: () => number): [number, number] {
  f.next -= dt;
  if (f.next <= 0) {
    f.next = 1;
    if (f.auto && g) {
      f.mood = commonMood(g);
      f.common = [...(FEELINGS[f.mood] ?? [0, 0])] as [number, number];
      const alert = f.mood.split("_")[1];
      // Its eyes to the one it looks at (set_fanim_feeling: adjust_eye_focus puts the side in the eyes' place).
      if (f.focus && alert !== "sleep") f.common[1] = frameOf(f, "eyes", f.focus);
      if (!f.eyes.length && alert in OPEN && rnd() < BLINK_CHANCE) (f.eyes = BLINK(OPEN[alert])), (f.tEyes = 0);
    }
  }
  if (f.face.length) {
    f.tFace += dt;
    while (f.face.length && f.tFace >= FRAME) f.face.shift(), (f.tFace -= FRAME);
  }
  if (f.eyes.length) {
    f.tEyes += dt;
    while (f.eyes.length && f.tEyes >= FRAME) f.eyes.shift(), (f.tEyes -= FRAME);
  }
  return [f.face[0] ?? f.common[0], f.eyes[0] ?? f.common[1]];
}

/** A clip's own face (z_anims.tcl `set_class_anim smokepot mann.kiffen {eyes c c l l ...}`): by the scripts' name. */
export function parseClipFaces(src: string): Map<string, { mesh: "face" | "eyes"; list: string[] }> {
  const out = new Map<string, { mesh: "face" | "eyes"; list: string[] }>();
  for (const m of src.matchAll(/^\s*set_class_anim\s+(\S+)\s+\S+\s+\{\s*(face|eyes)\s+([^}]*)\}/gm)) out.set(m[1], { mesh: m[2] as "face" | "eyes", list: m[3].trim().split(/\s+/) });
  return out;
}

/**
 * The mouth of a spoken line (the engine's speech icons, the engine with the engine;
 * engine-re.md "Lip sync"): a face a tenth of a second, by the letter the line has reached. The line is timed by its
 * letters: a syllable (a vowel group, from the consonant before it) takes 0.15 s, a word's end 0.02, a `. , ! ?` 0.4,
 * stretched to the line's length; the letters between get their times evenly. Only a-z count as letters (the C
 * locale's isalpha), a capital leaves the mouth as it was.
 */
const VOWELS = "aeiou\u00e4\u00f6\u00fcy";
const MOUTHS: [string, number][] = [
  ["airk", 9], // A_I
  ["cdzs", 10], // C_D
  ["e\u00e4", 11], // E
  ["fv", 12], // F_V
  ["lnt", 9],
  ["mbp", 13], // M_B
  ["ou\u00f6\u00fcy", 14], // O_U
  ["wq", 15], // W_Q
  ["!?., ", 0],
];
const LIP = { syllable: 0.15, word: 0.02, stop: 0.4, fps: 10 };

export function lipFrames(text: string, secs: number): number[] {
  const n = text.length;
  if (!n || !(secs > 0)) return [];
  // The marks: where a syllable starts, a word ends, a stop stands.
  const marks: { at: number; t: number }[] = [];
  let was = -1;
  let total = 0;
  for (let i = 0; i <= n; i++) {
    const c = text[i] ?? "";
    const kind = /^[a-zA-Z]$/.test(c) ? (VOWELS.includes(c.toLowerCase()) ? 2 : 3) : c !== "" && ".,!?".includes(c) ? 1 : 0;
    if (kind !== was) {
      if (kind === 2) marks.push({ at: was === 3 && i > 0 ? i - 1 : i, t: (total += LIP.syllable) });
      else if (kind === 0 && was > 1) marks.push({ at: i, t: (total += LIP.word) });
      else if (kind === 1) marks.push({ at: i, t: (total += LIP.stop) });
      was = kind;
    }
  }
  if (!(total > 0)) return [];
  // Each letter's time: the marks' (stretched to the line), the first 0, the last the line's end, the rest between.
  const at = new Array<number>(n).fill(-1);
  for (const m of marks) at[Math.min(m.at, n - 1)] = (m.t * secs) / total;
  at[0] = 0;
  at[n - 1] = secs;
  for (let i = 0; i < n; i++) {
    if (at[i] !== -1) continue;
    let a = i;
    while (a > 0 && at[a] === -1) a--;
    let b = i;
    while (b < n && at[b] === -1) b++;
    at[i] = ((i - a) * (at[b] - at[a])) / (b - a) + at[a];
  }
  const out: number[] = [];
  let mouth = 0;
  const frames = Math.round(secs * LIP.fps);
  for (let f = 0; f < frames; f++) {
    const t = f / LIP.fps;
    let k = 0;
    while (k < n && at[k] < t) k++;
    const c = text[k] ?? "";
    const m = c === "" ? undefined : MOUTHS.find(([set]) => set.includes(c));
    if (m) mouth = m[1];
    out.push(mouth);
  }
  return out;
}
