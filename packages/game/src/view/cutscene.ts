// The original's cutscene sequencer (Scripts/classes/story/sequencer.tcl, Diggles-Unity CUTSCENE_SYSTEM.md) for the
// jungle's scripts (Scripts/sequences/Urwald/*.tcl): a script read line by line, `sq_*` lines setting things up and
// going on, a `do_*` line acting and then yielding the tick; before each read the gates hold it (a timed wait, the
// camera on its way, the actors or the elf it waits for still busy). `+` lines run even when the scene is skipped,
// `-` lines only when it plays. Positions are the original's world units (x across, y down, z deep), from pens
// (`sq_pen set/move`), actors (their index) or literal vectors. What the scene does to the game itself (a box put down,
// gnomes made, quests) the rules do; this moves the camera, the actors as puppets, the elf, the words and voices.

import { BUILDINGS } from "../jungle/data.ts";
import type { ClassAnims } from "./story.ts";

export type Vec = [number, number, number];

/** What the sequencer needs from the view. Cast keys name the actors: `g<id>` a gnome, `c<id>` a creature, `p<n>` a
 * story person, `o<name>` a summoned object. */
/** A camera move's speed curve (camera_set v0 {{s way speed} ...}): the speed at the start, then at fractions of the way. */
export type CamCurve = { v0: number; keys: [number, number][] };

/**
 * A point of the picture as the elf's `movescreen` gives it (the scripts' `elf movescreen`, the lessons' `-screen`), as
 * fractions of the picture. The engine (the engine, the elf's tick, state 1) counts a negative coordinate from the
 * screen's far edge and scales a point with a negative depth from 800 x 600 to the screen; a positive depth is in the
 * screen's own pixels, which the scripts' authors had at 800 x 600 (the lessons' "center" is {400 300 16}).
 */
export function screenFrac(x: number, y: number): [number, number] {
  return [(x < 0 ? x + 800 : x) / 800, (y < 0 ? y + 600 : y) / 600];
}

// (SceneSource: a particle source a scene puts on a thing; the game's, since what a scene leaves is kept: state.ts.)
import type { SceneSource } from "../jungle/state.ts";
export type { SceneSource };

export interface CutsceneHost {
  /** The trigger's place (`TriggerPos`, the sequence's `this`). */
  readonly trigger: Vec;
  /** A cast member's place now. */
  pos(key: string): Vec | null;
  /** Objects of a class near a place (Getobjpos, Getobjref, sq_actor find), nearest first. */
  find(cls: string, near: Vec, range: number, limit: number, owner?: number): { key: string; pos: Vec }[];
  /** Takes an object into the scene: from now on it does what the scene says. */
  cast(key: string): boolean;
  /** Moves it there at its gait: the seconds it takes. */
  walk(key: string, to: Vec, gait: string): number;
  beam(key: string, to: Vec): void;
  /** Turns it to the original's angle round the vertical (0 the camera, 1.57 left, 4.71 right). */
  /** `keep`: set_roty (sq_actor setrot), the turn alone, not the rotate action: what it plays goes on (urw_23a turns the
   * hermit on his sofa, his sitting loop going on). */
  turn(key: string, roty: number, keep?: boolean): number;
  /**
   * Ends what it is doing (`action <obj> wait`: the engine's action replaces the running one): a walk stops where it has
   * got to, its clip ends, it stands.
   */
  halt?(key: string): void;
  /**
   * Plays one of its clips (`mann.lesen` or `lesen`): the seconds it takes. `how`: as `set_anim <obj> <anim> <frame>
   * <mode>` sets it (the engine): from that frame (ten a second), held there (mode 0, ANIM_STILL), played once and held
   * on its last frame (1, ANIM_ONCE), or looped (2, ANIM_LOOP); the clip an object other than the thing's own names
   * (swf_bruecke.ganz on the sulphur bridge, drawn as swf_bruecke_a) is drawn with that object's model from then on.
   */
  anim(key: string, clip: string, how?: { frame: number; mode: number }): number;
  /**
   * A method of a thing the state draws, called by the scene (`call_method <obj> set_open`, set_closed, set_repaired,
   * set_destroyed): what it changes shows from this line on (CutsceneHost.expect).
   */
  call?(key: string, method: string): void;
  /**
   * What the scene changes of the state's things, told before it plays (Sequencer.calls): until its line, each looks as
   * it did before the scene (the rules changed it when the scene was triggered).
   */
  expect?(calls: { key: string; method: string }[]): void;
  /** Its class (a person's, a creature's, a thing's), whose animations' names the scene uses; null for a gnome. */
  classOf?(key: string): string | null;
  show(key: string, on: boolean): void;
  /** An actor holds a box from now on (link_obj on it), or no longer: it stands and walks with it. */
  carry(key: string, on: boolean): void;
  /** A small thing in an actor's right hand (link_obj <thing> <actor> 0), by its class (drawn with the class's model);
   * null: out of it. */
  hold(key: string, cls: string | null): void;
  /** A thing on an actor's head (link_obj <thing> <actor> 4), by its class (its model); null: off it. */
  wear?(key: string, cls: string | null): void;
  /** The fog lifted round a place while the scene plays (a FogRemover of the scene's own: odin_001's fow_wech). */
  fog?(at: Vec, r: number): void;
  /** Its face (sq_actor express <feeling>; mouth / eyes: a flip book's frames, a tenth of a second each). */
  face(key: string, what: "express" | "mouth" | "eyes", list: string[]): void;
  /** Its eyes go to another actor from now on (sq_actor focus <actors> <whom>), or straight ahead again (`null`). */
  focus?(key: string, to: string | null): void;
  /** The hat it wears for the scene (do_change muetze <category> <actors>: "sparetime" the plain cap). */
  hat(key: string, category: string): void;
  /** The camera to a place (zoom 1..2.5, dx the tilt, dy the turn): a cut, or a glide at `speed`. */
  camera(at: Vec, zoom: number, dx: number, dy: number, speed: number | null, curve?: CamCurve): void;
  /** The camera follows a cast member from now on, at `zoom` (0: as it is), or no longer (`null`): set_camerafollow. */
  follow?(key: string | null, zoom: number): void;
  /** A move still on, or a follow more than 4 tiles off (sequencer.tcl `do_wait camera`). */
  cameraBusy(): boolean;
  /** A line of the scene's text file said by a cast member (or "elf", "fee"), voiced by its marker: its seconds. `voice`:
   * whose words they are when the speaker isn't seen itself (Sequencer voiceOf). */
  say(id: string, who: string, marker: string | null, colour: string, lips?: boolean, voice?: Voice): number;
  /** Whether a cast member is seen (set_visibility); a scene's hidden stand-in speaks for another (voiceOf). */
  shown?(key: string): boolean;
  /** A take of the scene's voice clip by its marker alone (sq_sound). */
  voice(marker: string): void;
  elfMove(to: Vec): number;
  elfBeam(to: Vec): void;
  /** The place seen at a point of the picture (fractions of its width and height) on the front plane. */
  screen(fx: number, fy: number): Vec;
  elfHide(): void;
  elfAnim(clip: string): number;
  /** She falls to a place and lands hard (elf crash): seconds. */
  elfCrash(to: Vec): number;
  /** She nods off where she hovers (elf sleep), or wakes (elf standard, elf idle). */
  elfSleep(on: boolean): void;
  elfLook(key: string | null): void;
  /** An object summoned by class at a place under a name (sq_object summon), or removed. */
  summon(cls: string, at: Vec, name: string): void;
  remove(name: string): void;
  fade(seconds: number, from: boolean): void;
  /** The screen shakes (screenvibe att sus dec amx frx amy fry: seconds, tiles, rad/s; docs/engine-re.md). */
  shake(att: number, sus: number, dec: number, amx: number, frx: number, amy: number, fry: number): void;
  sound(name: string, vol: number): void;
  /** The elf turns to a place (do_elf lookat <pen>). */
  elfLookAt(at: Vec): void;
  /**
   * A source that runs a while at a place (create_particlesource, the sequencer's do_particle create: the type, the
   * place, the way its particles fly a frame, how many a frame, for how many seconds).
   */
  particle(type: number, at: Vec, dir: Vec, num: number, secs: number): void;
  /**
   * A beam from now on (lightning / laserbeam <from> <to> {dir} <seconds> <r> <g> <b>: CTclObjMethods the engine,
   * The engine): from a place to a place, leaving along `dir` ({0 0 0}: straight on), for so long, in that colour
   * (view/beams.ts draws it as the engine does).
   */
  fxBeam?(kind: "lightning" | "laserbeam", from: Vec, to: Vec, dir: Vec, secs: number, rgb: Vec): void;
  /** Every beam of the kind gone (delete_lightning, delete_laserbeams). */
  fxBeamsOff?(kind: "lightning" | "laserbeam"): void;
  /** A particle source on a thing of the scene, by the thing and the slot (change_particlesource), or gone (null:
   * free_particlesource). `this` is the scene's own thing, at the trigger. */
  source?(key: string, slot: number, src: SceneSource | null): void;
  /** The slot's source on or off (set_particlesource), whether or not it is set up yet; a building's own slots too. */
  sourceOn?(key: string, slot: number, on: boolean): void;
  /**
   * A thing's light from now on (change_light <obj> {offset} <radius> {r g b}: CTclObjMethods::ChangeLight,
   * The engine): from its place by the offset (tiles, y down, the depth in the engine's units), reaching so far (0.1
   * at least), in that colour; `lightOn` turns it on or off (set_light <obj> 0|1). gameover's campfire flickers and dies
   * by it as the last gnome dies.
   */
  light?(key: string, off: Vec, r: number, rgb: Vec): void;
  lightOn?(key: string, on: boolean): void;
  /**
   * A submesh of a thing of the scene in frames of its texture list (set_textureanimation <thing> <submesh> <frames>
   * ?start? ?mode?: the frame list, where in it to start, 0 still, 1 once and held, 2 looped; CTclObjMethods::
   * SetTextureAnimation, the engine): a gnome's clothes, hair, face and eyes, a troll's or the dragon's skin.
   */
  texture?(key: string, submesh: number, frames: number[], start: number, mode: number): void;
  /**
   * It glides at a speed from now on, its clip going on (set_vel <obj> {vx vy vz}, CTclObjMethods::SetVel,
   * The engine: tiles a second in the original's axes, y down, depth in its slabs); {0 0 0} stops it where it is.
   */
  vel?(key: string, v: Vec): void;
  /**
   * Its point physics on or off (set_physic <obj> 0|1, the engine: flag 0x10 at obj+0x3d0): on, it falls as it is
   * put, onto the rock below; off, it stays where the scene puts it. A thing summoned starts as its class has it.
   */
  physic?(key: string, on: boolean): void;
  /** A thing let go of (link_obj <thing>) is where the hand that held it was (then falls, its physics on). */
  drop?(key: string, holder: string): void;
  /** It is tilted round the original's x axis or its depth axis (set_rotx / set_rotz <obj> <radians>). */
  tilt?(key: string, axis: "x" | "z", angle: number): void;
  /** What the editor says of a summoned object (`call_method <obj> Editor_Set_Info {{name Fred} {gender male}}`). */
  info?(key: string, info: Record<string, string>): void;
  /** A summoned building packed into its box, or out of it (`call_method <obj> packtobox`, `unpackfrombox`). */
  pack?(key: string, packed: boolean): void;
  /** The game's pace while the scene plays (`gametime factor 0.3`: slow motion). */
  pace?(factor: number): void;
  /** Another script of the scene's folder (`do_script change <name> <chance>`: the scene goes on with it), or null. */
  script?(name: string): string | null;
  /**
   * The music manager (`adaptive_sound <what> <args>`: changethemenow, changetheme, primary, volfact, stop, start...):
   * a scene's themes and volume as its lines come, skipped or not (all but `-` lines run on a skip). The markers it
   * leaves are the game's (jungle/music.ts).
   */
  music?(what: string, args: string[]): void;
  /**
   * The engine's credits (`scroller start <file>`: rolled over the picture, the scene going on under them, until they
   * run out or `scroller stop`, null): view/scroller.ts.
   */
  scroller?(file: string | null): void;
  /** The camera as get_view gives it, "x y zoom dx dy" (`target`: where its glide ends, get_view 1). */
  view?(target: boolean): string | null;
  /** An actor's turn as get_roty gives it (0 the camera, 1.57 left), the inverse of `turn`. */
  yaw?(key: string): number | null;
}

interface Line {
  op: "" | "+" | "-";
  text: string;
}

/** The script's lines: comments and blanks dropped, the `+`/`-` prefixes split off. */
export function scriptLines(src: string): Line[] {
  const out: Line[] = [];
  for (const raw of src.split(/\r?\n/)) {
    let t = raw.trim();
    if (!t || t.startsWith("#") || t.startsWith("//") || t.startsWith(";#")) continue;
    let op: Line["op"] = "";
    if (t[0] === "+" || t[0] === "-") (op = t[0] as "+" | "-"), (t = t.slice(1).trim());
    // A trailing `;# comment`.
    const c = t.search(/;\s*#/);
    if (c >= 0) t = t.slice(0, c).trim();
    if (t && !t.startsWith("#")) out.push({ op, text: t });
  }
  return out;
}

/**
 * A script's commands as Tcl reads them: apart at a `;` or a line's end outside braces, brackets and quotes.
 * sequencer.tcl parse_next evals each line whole, so `global P_Start;set_pos [Object 0] $P_Start` is two commands and
 * a body (`{set_particlesource $gnome 1 0;ref_set $gnome current_occupation idle}`) as many as it holds.
 */
export function tclCommands(src: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quoted = false;
  let from = 0;
  const cut = (to: number) => {
    const c = src.slice(from, to).trim();
    if (c && !c.startsWith("#")) out.push(c);
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "\\") i++;
    else if (c === '"' && depth === 0) quoted = !quoted;
    else if (quoted) continue;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") depth = Math.max(0, depth - 1);
    else if (depth === 0 && (c === ";" || c === "\n")) cut(i), (from = i + 1);
  }
  cut(src.length);
  return out;
}

/** A Tcl command's words: `{...}` and `"..."` kept whole, `[...]` kept with its brackets for substitution. `lit`, if
 * given, is told which were in braces (taken as they stand, never substituted). */
export function tclWords(line: string, lit?: boolean[]): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < line.length) {
    while (line[i] === " " || line[i] === "\t") i++;
    if (i >= line.length) break;
    if (line[i] === ";") break;
    const s = i;
    lit?.push(line[i] === "{");
    if (line[i] === "{" || line[i] === "[") {
      const open = line[i];
      const close = open === "{" ? "}" : "]";
      let depth = 0;
      for (; i < line.length; i++) {
        if (line[i] === open) depth++;
        else if (line[i] === close && --depth === 0) break;
      }
      out.push(open === "{" ? line.slice(s + 1, i) : line.slice(s, i + 1));
      i++;
    } else if (line[i] === '"') {
      const e = line.indexOf('"', i + 1);
      out.push(line.slice(i + 1, e < 0 ? undefined : e));
      i = e < 0 ? line.length : e + 1;
    } else {
      while (i < line.length && line[i] !== " " && line[i] !== "\t" && line[i] !== ";") {
        if (line[i] === "[") {
          let depth = 0;
          for (; i < line.length; i++) {
            if (line[i] === "[") depth++;
            else if (line[i] === "]" && --depth === 0) break;
          }
        }
        i++;
      }
      out.push(line.slice(s, i));
    }
  }
  return out;
}

/** A Tcl list of words (`list`): one with a space or nothing in it braced. */
export const tclList = (items: string[]) => items.map((x) => (x === "" || /[\s{}"]/.test(x) ? `{${x}}` : x)).join(" ");

/** Where the bracket opening at `i` closes (its index), nested ones within. */
function closing(s: string, i: number): number {
  let depth = 0;
  for (let k = i; k < s.length; k++) {
    if (s[k] === "[") depth++;
    else if (s[k] === "]" && --depth === 0) return k;
  }
  return s.length;
}

/**
 * Tcl's expr as the scenes' conditions and loops use it (`{!$tut}`, `{$i<[llength $actors]}`, `{$trig>0}`,
 * `{[get_objgender [Actor 3]]=="male"}`): numbers and strings ("..." or {...}), `$name` and `[...]` as operands (each
 * given to `operand` once, its result never read again as an expression, as Tcl does), ! - + * / % < > <= >= == != eq
 * ne && || and parentheses. Text compares as text where a side isn't a number.
 */
export function tclExpr(src: string, operand: (word: string) => string): number | string {
  let i = 0;
  const skip = () => {
    while (i < src.length && /\s/.test(src[i])) i++;
  };
  const isNum = (v: number | string) => typeof v === "number" || (v.trim() !== "" && !Number.isNaN(Number(v)));
  const n = (v: number | string) => (typeof v === "number" ? v : Number(v));
  const truth = (v: number | string): boolean => {
    if (isNum(v)) return n(v) !== 0;
    const b = { true: true, yes: true, on: true, false: false, no: false, off: false }[String(v).toLowerCase()];
    if (b === undefined) throw new Error(`expected a boolean, got "${v}"`);
    return b;
  };
  const eat = (...ops: string[]) => {
    skip();
    const op = ops.find((o) => src.startsWith(o, i) && !(o === "<" && src[i + 1] === "=") && !(o === ">" && src[i + 1] === "=") && !(o === "!" && src[i + 1] === "="));
    if (op) i += op.length;
    return op;
  };
  const primary = (): number | string => {
    skip();
    const c = src[i];
    if (c === "(") {
      i++;
      const v = or();
      skip();
      if (src[i] === ")") i++;
      return v;
    }
    if (c === "$") {
      const m = /^\$(\{[^}]*\}|[A-Za-z_][\w:]*)/.exec(src.slice(i));
      if (!m) throw new Error("a lone $");
      i += m[0].length;
      return operand(m[0]);
    }
    if (c === "[") {
      const j = closing(src, i);
      const w = src.slice(i, j + 1);
      i = j + 1;
      return operand(w);
    }
    if (c === '"') {
      const j = src.indexOf('"', i + 1);
      const w = src.slice(i + 1, j < 0 ? undefined : j);
      i = j < 0 ? src.length : j + 1;
      return /[$[]/.test(w) ? operand(w) : w;
    }
    if (c === "{") {
      let depth = 0;
      const s = i;
      for (; i < src.length; i++) if (src[i] === "{") depth++;
      else if (src[i] === "}" && --depth === 0) break;
      i++;
      return src.slice(s + 1, i - 1);
    }
    const m = /^(\d+\.?\d*(?:[eE][-+]?\d+)?|\.\d+|[A-Za-z_]\w*)/.exec(src.slice(i));
    if (!m) throw new Error(`no operand at "${src.slice(i)}"`);
    i += m[0].length;
    return /^[\d.]/.test(m[0]) ? Number(m[0]) : m[0];
  };
  const unary = (): number | string => {
    const op = eat("!", "-", "+");
    if (!op) return primary();
    const v = unary();
    return op === "!" ? (truth(v) ? 0 : 1) : op === "-" ? -n(v) : n(v);
  };
  const mul = (): number | string => {
    let v = unary();
    for (let op = eat("*", "/", "%"); op; op = eat("*", "/", "%")) {
      const b = unary();
      v = op === "*" ? n(v) * n(b) : op === "/" ? (Number.isInteger(n(v)) && Number.isInteger(n(b)) ? Math.floor(n(v) / n(b)) : n(v) / n(b)) : n(v) % n(b);
    }
    return v;
  };
  const sum = (): number | string => {
    let v = mul();
    for (let op = eat("+", "-"); op; op = eat("+", "-")) v = op === "+" ? n(v) + n(mul()) : n(v) - n(mul());
    return v;
  };
  const cmp = (a: number | string, b: number | string) => (isNum(a) && isNum(b) ? n(a) - n(b) : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
  const rel = (): number | string => {
    let v = sum();
    for (let op = eat("<=", ">=", "<", ">"); op; op = eat("<=", ">=", "<", ">")) {
      const c = cmp(v, sum());
      v = Number(op === "<" ? c < 0 : op === ">" ? c > 0 : op === "<=" ? c <= 0 : c >= 0);
    }
    return v;
  };
  const eq = (): number | string => {
    let v = rel();
    for (let op = eat("==", "!=", "eq ", "ne "); op; op = eat("==", "!=", "eq ", "ne ")) {
      const b = rel();
      const same = op.startsWith("e") || op.startsWith("n") ? String(v) === String(b) : cmp(v, b) === 0;
      v = Number(op === "==" || op === "eq " ? same : !same);
    }
    return v;
  };
  const and = (): number | string => {
    let v = eq();
    while (eat("&&")) {
      const b = eq();
      v = Number(truth(v) && truth(b));
    }
    return v;
  };
  const or = (): number | string => {
    let v = and();
    while (eat("||")) {
      const b = and();
      v = Number(truth(v) || truth(b));
    }
    return v;
  };
  const v = or();
  skip();
  if (i < src.length) throw new Error(`expr: left over "${src.slice(i)}"`);
  return v;
}

/** Whether a Tcl value counts as true (`if`, `for`, `while`). */
export const tclTrue = (v: number | string) => {
  const s = String(v).trim().toLowerCase();
  if (s !== "" && !Number.isNaN(Number(s))) return Number(s) !== 0;
  if (["true", "yes", "on"].includes(s)) return true;
  if (["false", "no", "off"].includes(s)) return false;
  throw new Error(`expected a boolean, got "${v}"`);
};

const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const num = (w: string | undefined, d: number) => {
  const n = Number(w);
  return w === undefined || w === "" || Number.isNaN(n) ? d : n;
};
/** A vector's word (`{x y z}`), what it lacks 0. */
const vec = (w: string): Vec => {
  const p = w.trim().split(/\s+/).map(Number);
  return [p[0] || 0, p[1] || 0, p[2] || 0];
};
/** An optional boolean argument (Tcl_GetBooleanFromObj: a word that is none is false). */
const flag = (w: string | undefined) => {
  try {
    return w !== undefined && tclTrue(w);
  } catch {
    return false;
  }
};
/** The screen shakes sq_screenvibe names (sequencer.tcl: attack, sustain, decay, x amplitude and frequency, y's). */
const VIBES: Record<string, number[]> = {
  steps: [0, 0.1, 0.2, 0, 0, 0.1, 100],
  equake7: [2, 3, 2, 0.1, 103, 0.1, 200],
  equake4: [1, 2, 1, 0.1, 103, 0.1, 200],
  ring: [0, 2, 0, 0.1, 96, 0, 0],
  kawumm: [0, 0.15, 0.1, 0.16, 100, 0.21, 114],
};
/** The actors' colours (add_actor: the first green, then paler). */
const COLOURS = ["rgb(50,212,0)", "rgb(130,177,115)", "rgb(46,139,50)", "rgb(99,150,121)"];

/** Whose words a line is, for its picture: another of the cast, a class's, the elf's, a clan's gnome, ours, nobody's. */
export type Voice = { key: string } | { cls: string } | { elf: true } | { race: number } | { gnome: true } | { none: true };

/**
 * The texts' colours by name (sequencer.tcl init_pens: `sq_color 2 Odin`, `sq_color 0 {Wiggle1}`; the scenes also give
 * them as numbers, fenris_340's `sq_color 1 {255 118 57}` Fenris's), and whose words each colour is.
 */
const PENS: Record<string, { rgb: string; voice: Voice }> = {
  Offtext: { rgb: "rgb(255,255,255)", voice: { none: true } },
  Odin: { rgb: "rgb(124,220,255)", voice: { cls: "Odin" } },
  Elfe: { rgb: "rgb(255,203,247)", voice: { elf: true } },
  Fenris: { rgb: "rgb(255,118,57)", voice: { cls: "Fenris_001" } },
  Voodoo1: { rgb: "rgb(255,205,73)", voice: { race: 1 } },
  Voodoo2: { rgb: "rgb(255,246,0)", voice: { race: 1 } },
  Knocker1: { rgb: "rgb(201,187,130)", voice: { race: 2 } },
  Knocker2: { rgb: "rgb(188,158,126)", voice: { race: 2 } },
  Brains1: { rgb: "rgb(163,232,255)", voice: { race: 3 } },
  Brains2: { rgb: "rgb(193,163,255)", voice: { race: 3 } },
  Drache: { rgb: "rgb(207,0,0)", voice: { cls: "Drache" } },
  Wiggle1: { rgb: "rgb(112,255,139)", voice: { gnome: true } },
  Wiggle2: { rgb: "rgb(50,212,0)", voice: { gnome: true } },
};
/** The elf's (elf_text: 255 203 247). */
export const ELF_COLOUR = "rgb(255,203,247)";
/** The scene's tick (eval_sequence runs once a logic tick). */
const TICK = 0.1;
/** The methods by which the scenes change a thing the state draws (its set_pf_influence: the metal gate, the crystal gate,
 * the sulphur bridge), and what each leaves it: open or whole (true), shut or fallen (false). */
export const STATE_METHODS = new Map([["set_open", true], ["set_closed", false], ["set_repaired", true], ["set_destroyed", false]]);

export class Sequencer {
  private lines: Line[];
  private host: CutsceneHost;
  private i = 0;
  /** Seconds since the start. */
  private t = 0;
  private acc = 0;
  private pens = new Map<string, Vec>();
  /** The cast keys by actor index, each busy until a time; which the next `do_` waits for; the elf. */
  private actors: string[] = [];
  private linked = new Map<string, string>();
  private busy: number[] = [];
  private waitFor: boolean[] = [];
  private waitElf = false;
  private elfBusy = 0;
  private waitUntil = 0;
  private waitCamera = false;
  /** The camera's speed curves (sequencer.tcl init_camsets, sq_camera addset) and the one chosen (selset). */
  private camSets = new Map<string, CamCurve>([
    ["standard", { v0: 1, keys: [[0.5, 0.3], [1, 0]] }],
    ["inout", { v0: 0, keys: [[0.3, 0.7], [1, 0]] }],
  ]);
  private camSet: CamCurve | undefined;
  /** What each actor does by itself once it is free (sequencer.tcl `sq_actor actionlist`, seq_enable): the actions
   * left, and the loop's body (`loopstart` ... `loop`). */
  private follow: string[][] = [];
  private followLoop: string[][] = [];
  /** Whether the end of what an actor does goes on to its action list (seq_enable: an action's, an off text's, a line
   * whose own gestures ran out before its time) or frees it with the list left as it is (sequence_enable: a line said,
   * a beam). */
  private chained: boolean[] = [];
  /** A speaker's gestures while it talks (seq_talk): the line's own, then (Auto, PosAc...) one of a kind after another
   * until the line is said. */
  private talk: ({ until: number; list: string[]; auto: string[] | null; last: string; next: number } | null)[] = [];
  /** Each actor's text colour (add_actor's by its place in the cast, or sq_color's). */
  private colours: string[] = [];
  /** Each class's animations by the scripts' names (set_class_anim): the clip of each (story.ts loadClassAnims). */
  anims: ClassAnims = new Map();
  /** The clips that come with a face of their own (z_anims.tcl `{eyes c c l l ...}`), by the scripts' names. */
  clipFaces = new Map<string, { mesh: "face" | "eyes"; list: string[] }>();
  /** The things worn on a head (link_obj at link point 4) by the summoned one's name: who wears it. */
  private worn = new Map<string, string>();
  /** The objects summoned (`Object n`), their names, and each one's class. */
  private objects: string[] = [];
  private summoned = 0;
  private classOf = new Map<string, string>();
  /**
   * The start screen's scenes need one thing as the original has it, which the jungle's scenes were tuned without:
   * `sq_actor find` passes over one already in the cast instead of counting it (sequencer.tcl: they summon a gnome,
   * find it, summon the next and find that). (`do_action wait` taking a walk's place, the second, is every scene's since
   * 2026-12-03: an action replaces the running one, do_action.)
   */
  strict = false;
  private breaked = false;
  done = false;
  /**
   * The scripts' own variables (`set richtung [get_roty [Actor 0]]`, `set dancergen ...`, a loop's `i`). Every one is
   * the scene's: the sequencer's globals (`global actors`, a pen's name) are read through `variable`. `viewpos` is the
   * sequencer's own: where the camera goes when the scene is over (viewAfter).
   */
  private vars = new Map<string, string>();

  /** `first`: who set it off, or the actors set before it in their order (preset_actors, get_actuators). */
  constructor(src: string, host: CutsceneHost, first: string | readonly string[] | null) {
    this.lines = scriptLines(src);
    this.host = host;
    // init_pens: TriggerPos, the elf's.
    this.pens.set("TriggerPos", host.trigger);
    for (const key of typeof first === "string" ? [first] : (first ?? [])) if (!this.actors.includes(key) && host.cast(key)) this.addActor(key), this.preset.add(key);
  }

  /** The actors set before the script's first line (who set it off, preset_actors). */
  private preset = new Set<string>();

  /** The summoned a command names by their numbers in the list (sequencer.tcl parse_objects): `all`, a list of
   * numbers, one with `...` after it for it and every one after. */
  private parseObjects(which: string): number[] {
    if (which === "all") return this.objects.map((_, k) => k);
    const words = tclWords(which);
    const list = words.map(Number);
    if (words.at(-1) === "...") {
      list.pop();
      for (let k = (list.at(-1) ?? -1) + 1; k < this.objects.length; k++) list.push(k);
    }
    return [...new Set(list)].filter((k) => Number.isInteger(k) && k >= 0 && k < this.objects.length);
  }

  /**
   * What the scene summons where, told before it plays: its `sq_object summon` lines in their order, each place as the
   * pens its `sq_pen` lines set before it leave it (the game's copy of what the scene brings in is not seen until the
   * scene's end: jungle3d castHide). One whose place only shows as the scene plays (an actor's, a variable's) is told
   * by its summon (CutsceneHost.summon).
   */
  summons(): { cls: string; at: Vec }[] {
    const pens = new Map(this.pens);
    const out: { cls: string; at: Vec }[] = [];
    for (const l of this.lines)
      for (const c of tclCommands(l.text)) {
        const raw = tclWords(c);
        if (raw[0] !== "sq_pen" && !(raw[0] === "sq_object" && raw[1] === "summon")) continue;
        try {
          const w = this.words(c);
          if (w[0] === "sq_pen") this.exec("sq_pen", w.slice(1), false);
          else if (w[2]) out.push({ cls: w[2], at: this.pos(w[3] ?? "0") });
        } catch {
          // (A place it can't tell before it plays.)
        }
      }
    this.pens = pens;
    return out;
  }

  /**
   * What the scene changes of the world's things by their methods (`call_method <obj> set_open`, set_closed,
   * set_repaired, set_destroyed: Riesentor, Kristalltor, Schwefelbruecke; their set_pf_influence), in its order, each
   * thing as the scene finds it at its start (`[Getobjref Riesentor 0]`). The rules made the change when the scene was
   * triggered; the picture makes it at the scene's line (jungle3d castExpect).
   */
  calls(): { key: string; method: string }[] {
    const out: { key: string; method: string }[] = [];
    for (const l of this.lines)
      for (const c of tclCommands(l.text)) {
        const raw = tclWords(c);
        if (raw[0] !== "call_method" || !STATE_METHODS.has(raw[2] ?? "")) continue;
        try {
          const key = this.value(raw[1] ?? "");
          if (key) out.push({ key, method: raw[2] });
        } catch {
          // (A thing it can't find before it plays.)
        }
      }
    return out;
  }

  /**
   * The models of the objects the scene's `set_anim` lines name (`swf_bruecke.ganz`: swf_bruecke), to have in before it
   * plays: a thing drawn with another object's model from such a line on (CutsceneHost.anim) would stand in as a box.
   */
  animObjects(): string[] {
    const out = new Set<string>();
    for (const l of this.lines)
      for (const c of tclCommands(l.text)) {
        const raw = tclWords(c);
        if (raw[0] !== "set_anim") continue;
        const m = /^([A-Za-z]\w*)\.\w+$/.exec(raw[2] ?? "");
        if (m) out.add(m[1].toLowerCase());
      }
    return [...out];
  }

  /** Where it is (for probes): the line it reads and the seconds since the start. */
  where(): string {
    return `${Math.round(this.t * 10) / 10}s ${this.lines[this.i - 1]?.text ?? ""}`;
  }

  /** The scene skipped (Escape, the close button): the rest runs at once, only what must be done (`+` lines). */
  skip() {
    this.breaked = true;
  }

  /** On by this many seconds; true once it is over. */
  tick(dt: number): boolean {
    if (this.done) return true;
    if (this.breaked) {
      for (const l of this.later.splice(0)) l.run();
      while (this.i < this.lines.length) this.run(this.lines[this.i++]);
      return (this.done = true);
    }
    this.acc += dt;
    while (this.acc >= TICK && !this.done) {
      this.acc -= TICK;
      this.t += TICK;
      this.step();
    }
    return this.done;
  }

  /**
   * What a sequencer proc does when an actor's clip ends (do_tooltakeout's tool in the hand after its `_a` clip, then
   * its `_b`): at that time of the scene's clock. A skip runs them at once, as an action's break code does.
   */
  private later: { at: number; run: () => void }[] = [];
  /** The tool each gnome took out (z_methods.tcl seq_checktool: current_tool_item), by key. */
  private tools = new Map<string, string>();

  /** One logic tick of eval_sequence: the gates, then the next lines up to a `do_`. */
  private step() {
    this.drive();
    if (this.waitUntil > this.t) return;
    if (this.waitElf && this.elfBusy > this.t) return;
    if (this.waitCamera) {
      if (this.host.cameraBusy()) return;
      this.waitCamera = false;
    }
    for (let k = 0; k < this.actors.length; k++) if (this.waitFor[k] && (this.busy[k] > this.t || (this.chained[k] && this.follow[k]?.length))) return;
    while (this.i < this.lines.length) {
      const l = this.lines[this.i++];
      const w = this.run(l);
      // parse_next: a `do_` line yields the tick.
      if (w) return;
    }
    this.done = true;
  }

  /** The actors' own doings between the script's lines: a speaker's gestures (seq_talk), then its action list
   * (seq_enable: the next action when the last is done; `loopstart` keeps what follows, `loop` starts it again; an
   * entry of several is one of them at random). */
  private drive() {
    if (this.later.some((l) => l.at <= this.t)) {
      const due = this.later.filter((l) => l.at <= this.t);
      this.later = this.later.filter((l) => l.at > this.t);
      for (const l of due) l.run();
    }
    for (let k = 0; k < this.actors.length; k++) {
      const key = this.actors[k];
      const tk = this.talk[k];
      if (tk) {
        if (tk.next > this.t) continue;
        let ani = tk.list.shift() ?? "";
        if (!ani && tk.auto && this.t < tk.until) {
          const pool = tk.auto.filter((x) => x !== tk.last);
          ani = tk.last = pool[Math.floor(Math.random() * pool.length)];
        }
        if (!ani) {
          // seq_talk's end: its own gestures done before the line is, the rest waited out and then the action list
          // (seq_enable); else the speaker is free at once and its list waits for its next action (sequence_enable).
          this.talk[k] = null;
          this.chained[k] = !tk.auto && this.t < tk.until;
          // (The rest waited out standing: `action $actor wait $dur`, in the place of what it did.)
          if (this.chained[k]) (this.busy[k] = Math.max(this.busy[k], tk.until)), this.host.halt?.(key);
          continue;
        }
        const dur = this.host.anim(key, this.clipOf(key, ani)) || 0.5;
        const fa = this.clipFaces.get(ani);
        if (fa) this.host.face(key, fa.mesh === "face" ? "mouth" : "eyes", fa.list);
        tk.next = this.t + dur;
        this.busy[k] = Math.max(this.busy[k], tk.next);
        continue;
      }
      let list = this.follow[k];
      if (!list?.length || this.busy[k] > this.t || !this.chained[k]) continue;
      let next = list.shift()!;
      if (next === "loop") {
        list = this.follow[k] = this.followLoop[k].slice();
        next = list.shift() ?? "";
      }
      if (next === "loopstart") {
        this.followLoop[k] = [...list, "loop"];
        next = list.shift() ?? "";
      }
      if (!next || next === "loop" || next === "loopstart") continue;
      let w = tclWords(next);
      if (tclWords(w[0]).length > 1) w = tclWords(w[Math.floor(Math.random() * w.length)]);
      const before = this.busy[k];
      try {
        this.exec("do_action", [w[0], w[1] ?? "", String(k)], false);
      } catch {
        // An action this actor can't take is left out.
      }
      // Never two in one tick (an action that takes no time, or one we can't play).
      if (this.busy[k] <= Math.max(before, this.t)) this.busy[k] = this.t + TICK;
    }
  }

  /** Runs one line; true when it starts with a `do_` command (parse_next: the reader yields, whatever follows it). */
  private run(l: Line): boolean {
    if (this.breaked && l.op === "-") return false;
    this.script(l.text, l.op === "+");
    return l.text.startsWith("do_");
  }

  /**
   * Evaluates a line or a body as Tcl does (parse_next: `eval $command`): each of its commands in turn, every word not
   * in braces substituted first. A command this player can't take is left out and the next one runs, as the original
   * would have run it (`create_particlesource ...; set_visibility [Object 5] 1; set_visibility [Actor 1] 0`, the
   * trolls turned into things in fenris_144a, had run its first command only). `strict` (a `catch` body) stops at it.
   */
  private script(src: string, forced: boolean, strict = false) {
    for (const c of tclCommands(src)) {
      try {
        this.command(this.words(c), forced);
      } catch (e) {
        if (strict) throw e;
      }
    }
  }

  /** A command's words, each one not in braces with its `$name` and `[...]` done. */
  private words(c: string): string[] {
    const lit: boolean[] = [];
    return tclWords(c, lit).map((w, k) => (lit[k] ? w : this.value(w)));
  }

  /** One command: Tcl's own (global, set, incr, if, for, foreach, while, catch, log), else the sequencer's (exec). */
  private command(w: string[], forced: boolean) {
    const [cmd, ...a] = w;
    switch (cmd) {
      case undefined:
      case "global":
      case "log":
      case "slog":
      case "print":
        // (Every variable is the scene's own here; a log line is the original's console.)
        return;
      case "set":
      case "incr":
      case "lappend":
        return void this.subst(w);
      case "if": {
        // if cond ?then? body ?elseif cond ?then? body ...? ?else? ?body?
        let k = 0;
        while (k < a.length) {
          const cond = a[k++];
          if (a[k] === "then") k++;
          const body = a[k++] ?? "";
          if (tclTrue(this.expr(cond))) return this.script(body, forced);
          if (a[k] === "elseif") k++;
          else if (a[k] === "else") return this.script(a[k + 1] ?? "", forced);
          else if (k < a.length) return this.script(a[k], forced);
          else return;
        }
        return;
      }
      case "for": {
        // for start test next body (at most 10,000 rounds: a loop the scene can't end ends here).
        this.script(a[0] ?? "", forced);
        for (let n = 0; n < 10000 && tclTrue(this.expr(a[1] ?? "0")); n++) this.script(a[3] ?? "", forced), this.script(a[2] ?? "", forced);
        return;
      }
      case "while":
        for (let n = 0; n < 10000 && tclTrue(this.expr(a[0] ?? "0")); n++) this.script(a[1] ?? "", forced);
        return;
      case "foreach": {
        // foreach name list body (or {a b} list body: several names a round).
        const names = tclWords(a[0] ?? "");
        const items = tclWords(a[1] ?? "");
        for (let k = 0; k < items.length; k += Math.max(1, names.length)) {
          names.forEach((nm, j) => this.vars.set(nm, items[k + j] ?? ""));
          this.script(a[2] ?? "", forced);
        }
        return;
      }
      case "catch":
        // catch script ?var?: what fails in it is let go (urw_6a: `catch {do_action beam Abseits1 1}` for each of four
        // actors it may not have).
        try {
          this.script(a[0] ?? "", forced, true);
        } catch {
          // (Caught, as the script asks.)
        }
        return;
      default:
        this.exec(cmd, a, forced);
    }
  }

  /** Where the camera goes when the scene is over (sequencer.tcl shut_sequencer: set_view to `viewpos`): undefined
   * back where it was before the scene (the sequencer's own start, `set viewpos [get_view]`), "" where the scene left
   * it (`sq_camera clear`), else "x y zoom dx dy" (`sq_camera get`: the scene's last view; tourn_2100's own place). */
  viewAfter(): string | undefined {
    return this.vars.get("viewpos");
  }

  /** A Tcl expression (`if`, `for`, `while`, `expr`), its `$name` and `[...]` operands substituted. */
  private expr(src: string): number | string {
    return tclExpr(src, (w) => this.value(w));
  }

  /** A variable's value: the scene's own, the cast (`actors`: their keys, as `[Actor n]` gives them), a pen (sq_pen
   * sets a global of its name: start_005's `$P_Start`). One that isn't there fails the command, as in Tcl. */
  private variable(name: string): string {
    const v = this.vars.get(name);
    if (v !== undefined) return v;
    if (name === "actors") return tclList(this.actors);
    const pen = this.pens.get(name);
    if (pen) return pen.join(" ");
    throw new Error(`no variable ${name}`);
  }

  /** Settles the cast once a `sq_actor find` has added to it (the opening's pair at the shaft: index.ts). */
  recast: ((actors: string[]) => string[]) | null = null;

  private addActor(key: string): number {
    this.actors.push(key);
    this.busy.push(0);
    this.waitFor.push(false);
    this.follow.push([]);
    this.followLoop.push([]);
    this.chained.push(false);
    this.talk.push(null);
    this.colours.push(COLOURS[Math.min(this.actors.length - 1, COLOURS.length - 1)]);
    return this.actors.length - 1;
  }

  /**
   * An animation's name as the actor's own class has it (the engine looks a name up in the object's class: the king in
   * bed's `kingbedloopb`, God's hand's `takeclocka`, Fifi's `bark`), else the gnome's (z_anims.tcl), else the clip itself.
   */
  private clipOf(key: string, ani: string): string {
    const cls = this.classOf.get(key) ?? this.host.classOf?.(key) ?? "Zwerg";
    return this.anims.get(cls)?.get(ani) ?? this.anims.get("Zwerg")?.get(ani) ?? ani;
  }

  /**
   * Whose words a speaker's are when it isn't seen itself: a scene's hidden stand-in, beamed about for where its words
   * stand (odin_001's two cloaked gnomes, Odin's voice in his colour and the king's in his; fenris_340's for Fenris, his
   * colour as numbers). The seen actor of the cast in the same colour (the king, Fenris drunk), else the colour's own
   * (init_pens: Odin, Fenris, the elf, a clan...). Seen, it speaks for itself.
   */
  private voiceOf(k: number): Voice | undefined {
    const key = this.actors[k];
    if (!key || this.host.shown?.(key) !== false) return undefined;
    const c = this.colours[k];
    const j = this.actors.findIndex((other, i) => i !== k && this.colours[i] === c && this.host.shown?.(other) !== false);
    if (j >= 0) return { key: this.actors[j] };
    return Object.values(PENS).find((p) => p.rgb === c)?.voice;
  }

  /** A thing worn on a head comes off it (let go, deleted). */
  private takeOff(name: string) {
    const wearer = this.worn.get(name);
    if (wearer === undefined) return;
    this.worn.delete(name);
    this.host.wear?.(wearer, null);
  }

  /**
   * The turn that faces an actor toward a place (get_anglexz: 0 the camera); The engine turns the other way round than
   * the scene, left 1.57 (sequencer.tcl), so x is mirrored.
   */
  private toward(key: string, place: string): number {
    const from = this.host.pos(key) ?? this.host.trigger;
    const to = this.pos(place);
    return Math.atan2(from[0] - to[0], to[2] - from[2]);
  }

  /** parse_pos: a vector, an actor's index, a pen's name or any variable's (`subst $$penposactor`), or a substitution. */
  private pos(w: string): Vec {
    const v = this.value(w).trim();
    const parts = v.split(/\s+/).map(Number);
    if (parts.length === 3 && parts.every((x) => !Number.isNaN(x))) return parts as Vec;
    if (/^\d+$/.test(v)) return this.host.pos(this.actors[Number(v)] ?? "") ?? this.host.trigger;
    const pen = this.pens.get(v);
    if (pen) return pen;
    const held = this.vars.get(v)?.trim().split(/\s+/).map(Number);
    if (held?.length === 3 && held.every((x) => !Number.isNaN(x))) return held as Vec;
    throw new Error(`no position ${v}`);
  }

  /**
   * obj_query <who> <options>: the things of a class (-class, a list of them too) within -range of who (0 the whole
   * world, `this` the scene's place, else an object's), at most -limit, of -owner: their keys, nearest first
   * (fenris_400a's end deletes the hall's trolls and weapons so; swf_068 finds the Titanic pump).
   */
  private query(args: string[]): string[] {
    const [who = "0", ...rest] = args;
    const o = rest.flatMap((x) => tclWords(x));
    const opt = (name: string) => {
      const k = o.indexOf(name);
      return k >= 0 ? o[k + 1] : undefined;
    };
    const near = who === "0" || who === "this" ? this.host.trigger : this.host.pos(who) ?? this.host.trigger;
    const range = who === "0" ? 1e9 : num(opt("-range"), 1e9);
    const limit = num(opt("-limit"), 1e9);
    const owner = opt("-owner");
    const found = tclWords(opt("-class") ?? "").flatMap((cls) => this.host.find(cls, near, range, limit, owner !== undefined && /^\d+$/.test(owner) ? Number(owner) : undefined));
    return found.sort((a, b) => Math.hypot(a.pos[0] - near[0], a.pos[1] - near[1]) - Math.hypot(b.pos[0] - near[0], b.pos[1] - near[1])).slice(0, limit).map((f) => f.key);
  }

  /** A word with its substitutions done as Tcl does them: `$name` (`${name}`) by the variable, `[...]` by what its
   * commands give (nested ones first: `[set dancergen [lindex {male female} [irandom 2]]]`). */
  private value(w: string): string {
    // An object by its path (`/obj/Einsiedler`, urw_22's hermit on his sofa): the templates' named ones are each the one
    // of its class, among the scene's actors first.
    if (w.startsWith("/obj/")) return this.named(w.slice(5));
    if (!w.includes("[") && !w.includes("$")) return w;
    let out = "";
    for (let i = 0; i < w.length; ) {
      if (w[i] === "[") {
        const j = closing(w, i);
        let r = "";
        for (const c of tclCommands(w.slice(i + 1, j))) r = this.subst(this.words(c));
        out += r;
        i = j + 1;
        continue;
      }
      const m = w[i] === "$" ? /^\$(?:\{([^}]*)\}|([A-Za-z_][\w:]*))/.exec(w.slice(i)) : null;
      if (m) {
        out += this.variable((m[1] ?? m[2]).replace(/^::/, ""));
        i += m[0].length;
        continue;
      }
      out += w[i++];
    }
    return out;
  }

  /** The object of a name (`/obj/<name>`): an actor of that class, else the nearest of it in the world; "" for none. */
  private named(name: string): string {
    const own = this.actors.find((k) => (this.classOf.get(k) ?? this.host.classOf?.(k)) === name);
    return own ?? this.host.find(name, this.host.trigger, 1e9, 1)[0]?.key ?? "";
  }

  /** A command for its value (a `[...]`): the sequencer's (parse_pos, Actor, Getobjpos...) and the few of Tcl's and the
   * engine's the scenes ask for; any other fails the command it stands in. */
  private subst(w: string[]): string {
    switch (w[0]) {
      case "set":
        if (w.length > 2) this.vars.set(w[1], w[2]);
        return this.variable(w[1] ?? "");
      case "incr": {
        const v = String(num(this.vars.get(w[1] ?? "") ?? "0", 0) + num(w[2], 1));
        this.vars.set(w[1] ?? "", v);
        return v;
      }
      case "lappend": {
        const v = tclList([...tclWords(this.vars.get(w[1] ?? "") ?? ""), ...w.slice(2)]);
        this.vars.set(w[1] ?? "", v);
        return v;
      }
      case "expr":
        return String(this.expr(w.slice(1).join(" ")));
      case "list":
        return tclList(w.slice(1));
      case "lindex": {
        const list = tclWords(w[1] ?? "");
        const k = w[2] === "end" ? list.length - 1 : num(w[2], -1);
        return list[k] ?? "";
      }
      case "llength":
        return String(tclWords(w[1] ?? "").length);
      case "lrange": {
        const list = tclWords(w[1] ?? "");
        const end = w[3] === "end" ? list.length - 1 : num(w[3], list.length - 1);
        return tclList(list.slice(num(w[2], 0), end + 1));
      }
      case "string": {
        if (w[1] === "map") {
          // string map {from to ...} text: each place the first of the pairs that fits there.
          const pairs = tclWords(w[2] ?? "");
          const text = w[3] ?? "";
          let out = "";
          for (let i = 0; i < text.length; ) {
            const k = pairs.findIndex((f, j) => j % 2 === 0 && f && text.startsWith(f, i));
            if (k < 0) out += text[i++];
            else (out += pairs[k + 1] ?? ""), (i += pairs[k].length);
          }
          return out;
        }
        if (w[1] === "equal") return String(Number(w[2] === w[3]));
        if (w[1] === "first") return String((w[3] ?? "").indexOf(w[2] ?? ""));
        throw new Error(`no string ${w[1]}`);
      }
      case "irandom":
        // irandom n: a whole number below n (irandom a b: from a below b).
        return w[2] !== undefined ? String(Math.floor(num(w[1], 0) + Math.random() * (num(w[2], 1) - num(w[1], 0)))) : String(Math.floor(Math.random() * Math.max(1, num(w[1], 1))));
      case "random":
        // random n: a fraction below n (random a b: between them).
        return String(w[2] !== undefined ? num(w[1], 0) + Math.random() * (num(w[2], 1) - num(w[1], 0)) : Math.random() * num(w[1], 1));
      case "vector_sub": {
        const a = this.pos(w[1]);
        const b = this.pos(w[2]);
        return [a[0] - b[0], a[1] - b[1], a[2] - b[2]].join(" ");
      }
      case "get_objgender": {
        const key = w[1] ?? "";
        return key.startsWith("g") && this.host.pos(key) !== null && this.female(key) ? "female" : "male";
      }
      case "get_objclass":
        return this.classOf.get(w[1] ?? "") ?? this.host.classOf?.(w[1] ?? "") ?? "";
      case "get_roty": {
        const y = this.host.yaw?.(w[1] ?? "");
        if (y === null || y === undefined) throw new Error(`no turn of ${w[1]}`);
        return String(y);
      }
      case "get_view": {
        const v = this.host.view?.(w[1] === "1");
        if (!v) throw new Error("no view");
        return v;
      }
      case "get_ref":
        // (The sequence's own object, `this`: its place is the trigger's.)
        return w[1] === "this" ? "this" : (w[1] ?? "");
      case "obj_query":
        return tclList(this.query(w.slice(1)));
      case "lnand":
        // lnand x list: the list without x (fenris_400b: `lnand 0 [obj_query ...]`, the nothing obj_query gives as 0).
        return tclList(tclWords(w[2] ?? "").filter((x) => x !== w[1]));
      case "parse_pos":
        return this.pos(w[1]).join(" ");
      case "get_pos":
        return w[1] === "this" ? this.host.trigger.join(" ") : (this.host.pos(this.value(w[1])) ?? this.host.trigger).join(" ");
      case "Actor":
        return this.actors[Number(w[1])] ?? "";
      case "Object":
        return this.objects[Number(w[1])] ?? "";
      case "Getobjpos": {
        const near = w[2] !== undefined ? this.pos(w[2]) : this.host.pos(this.actors[0] ?? "") ?? this.host.trigger;
        // Not there: the trigger, not the map's corner (a walk to 0 0 0 held the sequence for minutes).
        return (this.host.find(w[1], near, num(w[3], 100), 1)[0]?.pos ?? this.host.trigger).join(" ");
      }
      case "Getobjref": {
        const near = w[2] !== undefined ? this.pos(w[2]) : this.host.pos(this.actors[0] ?? "") ?? this.host.trigger;
        return this.host.find(w[1], near, num(w[3], 100), 1)[0]?.key ?? "";
      }
      case "vector_add": {
        const a = this.pos(w[1]);
        const b = this.pos(w[2]);
        return add(a, b).join(" ");
      }
      default:
        throw new Error(`no substitution ${w[0]}`);
    }
  }

  private actorsOf(w: string): number[] {
    const v = this.value(w);
    if (v === "all") return this.actors.map((_, k) => k);
    const list = v.split(/\s+/).filter(Boolean);
    if (list[list.length - 1] === "...") {
      list.pop();
      for (let k = Number(list[list.length - 1]) + 1; k < this.actors.length; k++) list.push(String(k));
    }
    return list.map(Number).filter((k) => Number.isInteger(k) && k < this.actors.length);
  }

  private exec(cmd: string, a: string[], forced: boolean) {
    const h = this.host;
    const breaked = this.breaked;
    switch (cmd) {
      case "sq_pen": {
        const [op, name, opt] = a;
        if (op === "set") this.pens.set(name, this.pos(opt));
        else if (op === "move") this.pens.set(name, add(this.pens.get(name) ?? [0, 0, 0], this.pos(opt)));
        else if (op === "setx" || op === "sety" || op === "setz") {
          const k = op === "setx" ? 0 : op === "sety" ? 1 : 2;
          const p = [...(this.pens.get(name) ?? [0, 0, 0])] as Vec;
          const v = this.value(opt);
          p[k] = /^-?[\d.]+$/.test(v) ? Number(v) : this.pos(v)[k];
          this.pens.set(name, p);
        } else if (op === "form") {
          // A row of places (Row, 1.3 apart, Hor or Ver; Le/Up, Ri/Do, else centred) or a circle round the pen.
          const pos = this.pens.get(name) ?? [0, 0, 0];
          const n = num(a[3], 4);
          if (opt.includes("Cir")) {
            const r = Math.max(1, Math.ceil(n / 3.14 - 1));
            let al = (num(a[4], 0) * 6.2831) / 360;
            for (let k = 0; k < n; k++, al += 6.2831 / n) this.pens.set(`${name}${k}`, [pos[0] + Math.cos(al) * r, pos[1], pos[2] + Math.sin(al) * 2 * r]);
          } else {
            let v: Vec = opt.includes("Ver") ? [0, 0, 1.3] : [1.3, 0, 0];
            let start: Vec;
            if (opt.includes("Up") || opt.includes("Le")) (v = [-v[0], -v[1], -v[2]]), (start = add(pos, v));
            else if (opt.includes("Ri") || opt.includes("Do")) start = add(pos, v);
            else start = [pos[0] - v[0] * (n / 2), pos[1] - v[1] * (n / 2), pos[2] - v[2] * (n / 2)];
            for (let k = 0; k < n; k++, start = add(start, v)) this.pens.set(`${name}${k}`, start);
          }
        }
        return;
      }
      case "sq_camera": {
        if (breaked && !forced) return;
        const [op, who = "0", zoom, dx, dy, speed] = a;
        // Where the camera goes when the scene is over (viewAfter): get, the scene's view as its last move leaves it
        // (get_view 1, where a glide ends); getold, as it is now; clear, nowhere: it stays.
        if (op === "get" || op === "getold") this.vars.set("viewpos", this.subst(["get_view", op === "get" ? "1" : "0"]));
        else if (op === "clear") this.vars.set("viewpos", "");
        else if (op === "selset") this.camSet = this.camSets.get(who);
        else if (op === "addset") {
          // sq_camera addset <name> <start speed> {{s <way> <speed>} ...}
          const keys = [...this.value(dx ?? "").matchAll(/s\s+([\d.]+)\s+([\d.]+)/g)].map((m): [number, number] => [Number(m[1]), Number(m[2])]);
          this.camSets.set(who, { v0: num(zoom, 0), keys });
        } else if (op === "fix" || op === "move") {
          // set_camerafollow -1, then set_viewpos x (y - 0.75) z zoom dx dy move: a cut, or a glide.
          h.follow?.(null, 0);
          const p = this.pos(who);
          h.camera([p[0], p[1] - 0.75, p[2]], num(zoom, 1), num(dx, 0), num(dy, 0), op === "move" ? num(speed, 1) : null, this.camSet);
        } else if (op === "follow") {
          // set_camerafollow <actor> <zoom>: the camera stays on it as it goes (only the zoom of the arguments counts).
          const key = this.actors[Number(who)];
          if (key !== undefined) h.follow?.(key, num(zoom, 0));
        } else if (op === "stop") h.follow?.(null, 0);
        return;
      }
      case "sq_wait": {
        const who = this.value(a[0] ?? "none");
        this.waitFor = this.actors.map(() => false);
        this.waitElf = /\belf\b/.test(who);
        const rest = who.replace(/\belf\b/, "").trim();
        if (rest === "all") this.waitFor = this.actors.map(() => true);
        else if (rest && rest !== "none") for (const k of this.actorsOf(rest)) this.waitFor[k] = true;
        return;
      }
      case "do_wait": {
        if (breaked) return;
        if (a[0] === "time") this.waitUntil = this.t + num(a[1], 0);
        else if (a[0] === "camera") this.waitCamera = true;
        return;
      }
      case "sq_actor": {
        // find: more actors (the nearest of a class: sq_actor find <class> [range] [limit]).
        if (a[0] === "find" || a[0] === "add") {
          // Near the place it names (sequencer.tcl sq_actor's fifth word, parse_pos: tourn_2150's `find Koenig 30 1 any
          // TribuenePos`, the king on the tribune), else near the first actor.
          let near = this.host.pos(this.actors[0] ?? "") ?? h.trigger;
          if (a[5]) {
            try {
              near = this.pos(a[5]);
            } catch {
              // (A place the scene never set: near the first actor, as before.)
            }
          }
          // Its owner (sequencer.tcl sq_actor find: obj_query -owner $opt3; ErsterKontakt's `find Zwerg 300 2 1` is the
          // Peacers, owner 1, not our own gnomes standing nearer).
          const owner = a[4] !== undefined && /^\d+$/.test(a[4]) ? Number(a[4]) : undefined;
          let n = 0;
          for (const f of h.find(a[1], near, num(a[2], 100), 1e9, owner)) {
            if (n >= num(a[3], 1)) break;
            // One of the cast is passed over, as sequencer.tcl's find does (`lsearch $actors $item`): fenris_144a
            // summons a troll and finds it, five times, and had found the first one five times over, so its trolls
            // never became their things. Only one set before the script counts as found: at the gate (Urw_040_a/b, a
            // callback trigger, which in the original has no actuator) `find Zwerg 10 1 0` names the gnome we set
            // first, and the gatekeeper is the second actor, never a second gnome.
            if (this.actors.includes(f.key)) n += !this.strict && this.preset.has(f.key) ? 1 : 0;
            else if (h.cast(f.key)) this.addActor(f.key), this.classOf.set(f.key, a[1]), n++;
          }
          if (this.recast) {
            const now = this.recast(this.actors.slice());
            if (now.length === this.actors.length) this.actors = now;
          }
        } else if (a[0] === "setrot") {
          // sequencer.tcl sq_actor setrot <actors> <front|left|right|back|angle|place>: turned at once (set_roty alone,
          // what it does goes on); a word without a point is a place, turned toward as do_action rotate turns (the start
          // screen's `sq_actor setrot 0 P_M2` had been left out).
          const named: Record<string, number> = { front: 0, left: 1.57, right: 4.71, back: 3.14 };
          const v = this.value(a[2] ?? "front");
          for (const k of this.actorsOf(a[1] ?? "0")) {
            const ang = named[v] ?? (v.includes(".") ? Number(v) : this.toward(this.actors[k], v));
            if (!Number.isNaN(ang)) h.turn(this.actors[k], ang, true);
          }
        } else if (a[0] === "actionlist") {
          const list = tclWords(this.value(a[2] ?? ""));
          for (const k of this.actorsOf(a[1] ?? "0")) (this.follow[k] = list.slice()), (this.followLoop[k] = list.slice());
        } else if (a[0] === "focus") {
          // sequencer.tcl "focus": set_eyefocus on each of them, `none` lets it go.
          const whom = this.value(a[2] ?? "none");
          const to = whom === "none" ? null : this.actors[Number(whom)] ?? null;
          for (const k of this.actorsOf(a[1] ?? "0")) h.focus?.(this.actors[k], to);
        } else if (a[0] === "express" || a[0] === "mouth" || a[0] === "eyes") {
          // sequencer.tcl:1023-1040: set_special_feeling_fanim, start_fanim -mesh face / eyes.
          const list = tclWords(this.value(a[2] ?? ""));
          for (const k of this.actorsOf(a[1] ?? "0")) h.face(this.actors[k], a[0], list);
        }
        return;
      }
      case "do_action": {
        const [type, opts = "", who = "0"] = a;
        const gaits: Record<string, string> = { walk: "walk", run: "run", flee: "run", panicflee: "run", transport: "transport", sneak: "walk", walktired: "walk", walkfit: "walk", skipp: "walk", drunk: "walk", zombie: "walk", barrelwalk: "walk", strike: "walk" };
        const ks = this.actorsOf(who);
        ks.forEach((k, n) => {
          const key = this.actors[k];
          // (A beam ends what the actor was doing, `action wait 0`, and frees it: sequence_enable.)
          if (type === "beam") return void (h.beam(key, ks.length > 1 ? this.pens.get(`${this.value(opts)}${n}`) ?? this.pos(opts) : this.pos(opts)), (this.busy[k] = this.t), (this.chained[k] = false));
          if (breaked) return;
          this.chained[k] = true;
          let dur = 0;
          if (gaits[type]) dur = h.walk(key, ks.length > 1 ? this.pens.get(`${this.value(opts)}${n}`) ?? this.pos(opts) : this.pos(opts), gaits[type]);
          else if (type === "rotate") {
            const named: Record<string, number> = { front: 0, left: 1.57, right: 4.71, back: 3.14 };
            const v = this.value(opts);
            let ang = named[v];
            if (ang === undefined && /^-?\d+(\.\d+)?$/.test(v) && v.includes(".")) ang = Number(v);
            dur = h.turn(key, ang ?? this.toward(key, v));
          } else if (type === "anim") {
            dur = h.anim(key, this.clipOf(key, this.value(opts)));
            // The clip's own face (sequencer.tcl:1835 get_classaniminfo, start_fanim).
            const fa = this.clipFaces.get(this.value(opts));
            if (fa) h.face(key, fa.mesh === "face" ? "mouth" : "eyes", fa.list);
          }
          else if (type === "wait") {
            dur = num(opts, 0);
            h.halt?.(key);
          }
          // The engine's `action` replaces the one running (its break code `{}`: no seq_enable for that one), so the
          // actor is busy until this one is done, not until a walk it broke off would have ended (the opening's three
          // turned 2.5 s into their walk had kept the scene waiting for its end).
          this.busy[k] = this.t + dur;
        });
        return;
      }
      case "do_tooltakeout":
      case "do_toolputaway": {
        // sequencer.tcl do_tooltakeout <tool> <actors> / do_toolputaway <actors>: a gnome takes a tool out
        // (tooltakeout_a, then the tool in its right hand: z_methods.tcl seq_showtool makes one of its class and links
        // it, physics off; then tooltakeout_b) or puts away the one it took out (toolputaway_a, seq_hidetool,
        // toolputaway_b), busy until both clips are done (sequence_disable). Only a gnome (its class check
        // "ZwergUsw."); one with no tool out puts nothing away. Skipped (is_breaked), the tool is there or gone at once.
        // 21 lines in 9 scenes: urw_3's axe, lav_200's Gleipnir hammer, lav_175c's test tube, the credits' pickaxes.
        const out = cmd === "do_tooltakeout";
        const tool = out ? this.value(a[0] ?? "") : null;
        for (const k of this.actorsOf(a[out ? 1 : 0] ?? "0")) {
          const key = this.actors[k];
          if (!key || (key[0] !== "g" && h.classOf?.(key) !== "Zwerg") || (!out && !this.tools.has(key))) continue;
          const put = () => (tool ? this.tools.set(key, tool) : this.tools.delete(key), h.hold(key, tool));
          if (breaked) {
            put();
            continue;
          }
          this.chained[k] = true;
          const first = h.anim(key, this.clipOf(key, out ? "tooltakeout_a" : "toolputaway_a"));
          // (An action: it replaces the one running, do_action.)
          this.busy[k] = this.t + first + TICK;
          this.later.push({
            at: this.t + first,
            run: () => {
              put();
              if (!this.breaked) this.busy[k] = Math.max(this.busy[k], this.t + h.anim(key, this.clipOf(key, out ? "tooltakeout_b" : "toolputaway_b")));
            },
          });
        }
        return;
      }
      case "do_change": {
        // sequencer.tcl do_change: muetze <category> <actors> [auf|ab]: the cap of that kind of work put on.
        if (a[0] === "muetze" && (a[3] ?? "auf") === "auf") for (const k of this.actorsOf(a[2] ?? "0")) h.hat(this.actors[k], this.value(a[1] ?? "sparetime"));
        return;
      }
      case "do_text": {
        if (breaked) return;
        const [txt, who = "0", opt = "Auto", marker] = a;
        const k = this.actorsOf(who)[0] ?? 0;
        // Its mouth follows the words where the line has its speech icon (do_text: not an off text).
        const off = (a[5] ?? "NoOff") !== "NoOff";
        const dur = h.say(txt, this.actors[k] ?? "", marker && marker !== "Auto" ? marker : txt, this.colours[k] ?? COLOURS[COLOURS.length - 1], !off, this.voiceOf(k));
        // The speaker is busy until its line is out, whatever it did before: seq_talk's gestures and its wait are actions,
        // each in the place of the one running (a walk stops where it has got to: do_action).
        this.busy[k] = this.t + dur;
        // An off text: no gestures, the speaker waits the line out (`action wait`), then its action list (seq_enable).
        if (off) return void ((this.talk[k] = null), (this.chained[k] = true), h.halt?.(this.actors[k] ?? ""));
        // Its gestures while it talks (seq_talk): the line's own in order; Auto and its kin, one of three after another.
        const AUTO: Record<string, string> = { Auto: "talkacnt", PosAc: "talkacpo", PosReac: "talkrepo", NegAc: "talkacng", NegReac: "talkreng" };
        const ws = tclWords(opt.split("|")[0]).flatMap((x) => tclWords(x));
        const kind = ws.length === 1 ? AUTO[ws[0]] : undefined;
        this.talk[k] = { until: this.t + dur, list: kind || ws[0] === "NoAnim" ? [] : ws, auto: kind ? ["a", "b", "c"].map((x) => kind + x) : null, last: "", next: 0 };
        return;
      }
      // The raw `elf` call some scenes use (urw_6a: `elf movescreen {150 250 -16}`, `elf unfollowview`) is the same elf;
      // what do_elf has no word for (unfollowview, texvar) does nothing here.
      case "elf":
      case "do_elf": {
        // do_elf text <line> <her clips> <audio marker> (sequencer.tcl do_elf: elf_text $opt1 $opt2 $opt3 $opt4).
        const [op, o1 = "", o2, o4] = a;
        if (breaked) {
          if (op === "hide") h.elfHide();
          return;
        }
        // Its place: the pen less 1.2 up and 0.5 nearer (do_elf move).
        const at = (p: Vec): Vec => [p[0], p[1] - 1.2, p[2] - 0.5];
        if (op === "move" || op === "path") this.elfBusy = this.t + h.elfMove(at(this.pos(op === "path" ? (o2 ?? o1) : o1)));
        else if (op === "beam") h.elfBeam(at(this.pos(o1)));
        else if (op === "movescreen") {
          // do_elf movescreen {x y z}: she flies to a point of the picture, as in her warnings before the gate shuts
          // (urw_8100: {600 340 -16}), wherever the player is looking.
          const [sx, sy] = this.value(o1).trim().split(/\s+/).map(Number);
          this.elfBusy = this.t + h.elfMove(h.screen(...screenFrac(sx || 400, sy || 300)));
        }
        else if (op === "crash") this.elfBusy = this.t + h.elfCrash(((p) => [p[0], p[1] - 1.2, p[2]] as Vec)(this.pos(o1)));
        else if (op === "sleep") h.elfSleep(true);
        else if (op === "standard" || op === "idle") h.elfSleep(false);
        else if (op === "hide") h.elfHide();
        else if (op === "anim") this.elfBusy = this.t + h.elfAnim(o1);
        else if (op === "lookat") {
          // An actor by its number, else a place by its pen's name (urw_3: `do_elf lookat Ring1Pos`), else ahead.
          if (/^\d+$/.test(o1)) h.elfLook(this.actors[Number(o1)] ?? null);
          else if (o1 && this.pens.has(o1)) h.elfLookAt(this.pos(o1));
          else h.elfLook(null);
        }
        else if (op === "text") {
          const anims = (o2 ?? "").split("|").filter((x) => x && x !== "Auto" && x !== "NoAnim");
          const dur = h.say(o1, "elf", o4 && o4 !== "Auto" ? o4 : o1, ELF_COLOUR);
          for (const c of anims.slice(0, 1)) h.elfAnim(c);
          this.elfBusy = this.t + dur;
        }
        return;
      }
      case "do_fee": {
        if (breaked) return;
        if (a[0] === "text") this.elfBusy = this.t + h.say(a[1], "fee", a[3] && a[3] !== "Auto" ? a[3] : a[1], ELF_COLOUR);
        return;
      }
      case "sq_object": {
        const [op, o1 = "", o2] = a;
        if (op === "summon") {
          // Where none is given, at actor 0's place (sequencer.tcl sq_object: opt2 0, parse_pos of an actor's number).
          const name = `o${this.summoned++}`;
          this.objects.push(name);
          this.classOf.set(name, o1);
          h.summon(o1, this.pos(o2 ?? "0"), name);
        } else if (op === "delete" || op === "kill") {
          // Each one named goes, and from the list too (sequencer.tcl: lrem object_list), so the next summoned is
          // [Object 0] again after `delete 0` (urw_3's and swf_704's fireplace, packed as [Object 0]).
          for (const name of this.parseObjects(o1).map((k) => this.objects[k]!)) {
            this.objects.splice(this.objects.indexOf(name), 1);
            this.takeOff(name);
            h.remove(name);
          }
        } else if (op === "beam" || op === "move") {
          // sq_object beam <objects> <place> (set_pos); move walks it there, which a thing does at once here.
          const at = this.pos(o2 ?? "TriggerPos");
          for (const k of this.parseObjects(o1)) h.beam(this.objects[k]!, at);
        }
        return;
      }
      case "lightning":
      case "laserbeam": {
        // lightning|laserbeam <from> <to> <dir> <seconds> <r> <g> <b>: the engine's argument order (the engine reads
        // the seconds before the colour; riesenelfe_460a's comment, "Farbwert1 Farbwert2 Farbwert3 Dauer", has it the
        // other way round). The scenes' 53: the closing's, unq_ende's coloured triples, the fairy's in her scene,
        // kri_144's lasers through the siren's crystal. Not on a skip (as a particle source), unless forced.
        if (breaked && !forced) return;
        h.fxBeam?.(cmd, this.pos(a[0] ?? ""), this.pos(a[1] ?? ""), vec(this.value(a[2] ?? "")), num(a[3], 0), [num(a[4], 1), num(a[5], 1), num(a[6], 1)]);
        return;
      }
      case "delete_lightning":
      case "delete_laserbeams":
        h.fxBeamsOff?.(cmd === "delete_lightning" ? "lightning" : "laserbeam");
        return;
      case "do_particle":
      case "create_particlesource": {
        // A source of its own that runs a while (create_particlesource <type> <place> {way} <a frame> <seconds>; the
        // sequencer's `do_particle create <type> <pen> {way} <a frame> [<seconds> = 5]` is that at the pen's place,
        // sequencer.tcl), not on a skip.
        const w = cmd === "do_particle" ? a.slice(1) : a;
        if ((breaked && (cmd === "do_particle" || !forced)) || (cmd === "do_particle" && a[0] !== "create")) return;
        h.particle(num(w[0], 0), this.pos(w[1]), vec(this.value(w[2] ?? "")), num(w[3], 8), num(w[4], 5));
        return;
      }
      case "change_particlesource": {
        // (A scene skipped sets up only its `+` ones: those it leaves on a thing after it, the Brains' machine's smoke.)
        if ((breaked && !forced) || !a[0]) return;
        h.source?.(a[0], num(a[1], 0), {
          type: num(a[2], 0),
          off: vec(a[3] ?? ""),
          dir: vec(a[4] ?? ""),
          most: num(a[5], 0),
          rate: num(a[6], 0),
          fog: flag(a[7]),
          link: a[8] === undefined ? -1 : num(a[8], -1),
          radius: num(a[9], 0),
          body: flag(a[10]),
          part: a[11] === undefined ? -1 : num(a[11], -1),
        });
        return;
      }
      case "set_particlesource":
        // (States 2 and 3 cut it from the thing, which no scene does.)
        if (a[0]) h.sourceOn?.(a[0], num(a[1], 0), num(a[2], 0) % 2 === 1);
        return;
      case "free_particlesource":
        if (a[0]) h.source?.(a[0], num(a[1], 0), null);
        return;
      case "change_light":
        // (Run on a skip too, as every line but a `-` one: the light a scene leaves on a thing.) The radius under 0.1 or
        // not a number is 0.1 (DAT_00737034).
        if (a[0]) h.light?.(a[0], vec(a[1] ?? ""), Math.max(0.1, num(a[2], 0.1)), vec(a[3] ?? ""));
        return;
      case "set_light":
        if (a[0]) h.lightOn?.(a[0], flag(a[1]));
        return;
      case "link_obj": {
        // A thing put into an actor's hands (link_obj <object> <actor> <link>) or let go (link_obj <object>): the
        // actor's own carrying clip shows it in its hands, so the summoned one is hidden while linked.
        const key = this.value(a[0]);
        // A cap put on a head (link point 4: `sq_object summon Dummy_Muetze_a`, `link_obj [Object 2] [Object 0] 4`): the
        // wearer shows its own cap, the summoned one is not drawn a second time.
        if (key && a[1] !== undefined && /^Dummy_Muetze/.test(this.classOf.get(key) ?? "")) {
          h.show(key, false);
          const cap = /^Dummy_Muetze_(.+)_[ab]$/.exec(this.classOf.get(key) ?? "")?.[1];
          h.hat(this.value(a[1]), cap ?? "sparetime");
          return;
        }
        // Any other thing put on a head (link point 4) is worn there in its own model: odin_001's nightcap
        // (`sq_object summon Dummy_Koenigsschlafmuetze`, `link_obj [Object 4] [Actor 0] 4`) on the king in his bed. Let
        // go, or deleted (`+sq_object delete all`), it is off.
        if (key && a[1] !== undefined && a[2] === "4" && h.wear) {
          this.takeOff(key);
          h.show(key, false);
          const wearer = this.value(a[1]);
          h.wear(wearer, this.classOf.get(key) ?? null);
          this.worn.set(key, wearer);
          return;
        }
        if (key && a[1] === undefined && this.worn.has(key)) return void (this.takeOff(key), h.show(key, true));
        // It stays in those hands until it is let go (urw_3.tcl: the fireplace's box, from the walk in to the drop).
        const holder = a[1] === undefined ? this.linked.get(key) : this.value(a[1]);
        // (Let go, it is where the hand was, as the engine leaves a thing at its link point: lav_200's Gleipnir put
        // down on the forge, brains_hebel_b_148's lever taken off the wall.)
        if (key && a[1] === undefined && holder) h.drop?.(key, holder);
        if (key) h.show(key, a[1] === undefined);
        // Only a box (Kiste, the opening's Halbzeug_kiste in urw_3.tcl, or a building summoned to be one, urw_040_c.tcl) is carried with the carrying clips. Any
        // other thing in a hand is that thing's own model in the hand, the actor's clips left alone: the Peacers' joint
        // (ErsterKontakt.tcl Dummy_Joint_a), the start screen's lightsabres (start_005.tcl Lichtschwert), its pickaxe
        // (start_006.tcl Spitzhacke), an axe (st008_end_2.tcl Axt_3). The owner 2026-11-14 "they hold box all the time ...
        // instead of the cigar", 11-15 "boxes flashing in and out of gnomes hands" in the lightsabre scene.
        const cls = this.classOf.get(key) ?? "";
        const box = cls === "Kiste" || cls === "Halbzeug_kiste" || cls in BUILDINGS;
        if (holder) h.carry(holder, a[1] !== undefined && box);
        // (In the right hand only at link point 0; moved to another point, or let go, the hand is empty again.)
        if (holder && cls && !box) h.hold(holder, a[1] !== undefined && a[2] === "0" ? cls : null);
        if (a[1] === undefined) this.linked.delete(key);
        else if (holder) this.linked.set(key, holder);
        return;
      }
      case "fow_wech": {
        // Trigger_Auftrag_Odin's own proc (odin_001, the flashback to Fenris's cave): a FogRemover there, fog_remove 0
        // 50 50, gone after 30 s; the scene's while it plays.
        if (!breaked && a[0] !== undefined) h.fog?.(this.pos(a[0]), 50);
        return;
      }
      case "sq_color": {
        // sq_color <actors> <pen | {r g b}> (sequencer.tcl: parse_pos of a name init_pens set; any other name is no colour).
        const v = this.value(a[1] ?? "").trim();
        const n = v.split(/\s+/).map(Number);
        const rgb = PENS[v]?.rgb ?? (n.length === 3 && n.every((x) => Number.isFinite(x)) ? `rgb(${n.join(",")})` : undefined);
        if (rgb) for (const k of this.actorsOf(a[0] ?? "0")) this.colours[k] = rgb;
        return;
      }
      case "set_visibility":
        return void h.show(this.value(a[0]), a[1] !== "0");
      case "del": {
        // An object deleted (tourn_2140: `del [Getobjref Dummy_Obw_goldhamster]`, the scenes' own props and actors at
        // their ends): gone from the picture. A gnome is the rules' to take (their staging), never only the picture's.
        const key = this.value(a[0]);
        if (key && !key.startsWith("g")) h.show(key, false);
        return;
      }
      case "set_anim": {
        if (breaked && !forced) return;
        const key = this.value(a[0]);
        if (!key) return;
        // Whatever it names plays the clip from then on as one of the cast: a thing the scene summoned (start_005's
        // lightsabres in and out, lav_450's tents, st019_end_2's pointer), the level's own (Urw_040_b's metal gate
        // shedding its ivy and opening, the tournament's barracks doors, swf_704's bridge falling, gameover's fireplace
        // going out, the sunken ship's pump), an actor (fenris_300a's Fenris sitting down and staying seated), at the
        // frame and in the mode the line gives (the engine: start frame, then 0 still, 1 once and held, 2 looped).
        h.cast(key);
        h.anim(key, this.clipOf(key, this.value(a[1] ?? "")), { frame: num(this.value(a[2] ?? "0"), 0), mode: num(this.value(a[3] ?? "0"), 0) });
        return;
      }
      case "set_textureanimation": {
        // A look the scene gives a thing of its cast, held from this line on (96 lines in 9 scenes): the credits'
        // fighters in their outfits and faces (st019_end_2), the Knocker and the Brains in their clans' clothes
        // (swf_118, Brains_139_Betreten), the dragon wounded and the trolls around her rotted (swf_116), the dragon
        // mother dark (lav_170), the king in his robe at the end (lav_450, unq_ende). Run on a skip too: the look stays
        // the thing's after the scene, as the engine keeps it (its frame list is the object's own, the engine).
        const key = this.value(a[0]);
        const sub = num(this.value(a[1] ?? ""), -1);
        // (The frames a list: `{1}`, `5`, `{0 1 2}`; The engine's default start 0 and mode 2.)
        const frames = this.value(a[2] ?? "").replace(/[{}]/g, " ").trim().split(/\s+/).map(Number).filter((n) => Number.isInteger(n) && n >= 0);
        if (key && sub >= 0 && frames.length) h.texture?.(key, sub, frames, num(this.value(a[3] ?? "0"), 0), num(this.value(a[4] ?? "2"), 2));
        return;
      }
      case "set_pos": {
        // An object put at a place at once (ErsterKontakt's `set_pos [Object 0] $P_Start`, fenris_144a's things at
        // TrollSource2, Tut_2010's box): as a beam.
        const key = this.value(a[0]);
        if (key) h.beam(key, this.pos(a[1] ?? "TriggerPos"));
        return;
      }
      case "set_vel": {
        // A figure glides at a speed, its own clip going on, until another set_vel (the engine: tiles a second, y
        // down): Brains_139's disco dancer moonwalking off, the start screen's dancer across the floor (start_004),
        // Fenris's trolls running off (fenris_200a), the tournament's gnome thrown back by the air hammer (tourn_2120),
        // a dying one sinking out of the picture (st009_end_2). 19 lines in 6 scenes, all on figures. (Run on a skip
        // too: the `+set_vel ... {0 0 0}` that stops it.) The engine's form with two numbers takes 14 for the depth
        // (DAT_00737550); no script uses it.
        if (!a[0]) return;
        const v: Vec = a.length >= 3 ? [num(a[1], 0), num(a[2], 0), a.length >= 4 ? num(a[3], 0) : 14] : vec(a[1] ?? "");
        for (const key of tclWords(a[0])) h.vel?.(key, v);
        return;
      }
      case "set_rotx":
      case "set_rotz": {
        // A thing tilted (radians round the original's x axis or its depth axis): the fairies' sword laid down before
        // the gnome (clip_010), the credits' thing laid flat and up again (st019_end_2), things lying on their sides
        // (swf_116, lav_175), the tournament's prize knocked askew and set straight (tourn_2150), odin_001's king. 33
        // lines in 8 scenes. (Run on a skip too: how it lies after the scene.)
        const key = this.value(a[0] ?? "");
        if (key) h.tilt?.(key, cmd === "set_rotx" ? "x" : "z", num(this.value(a[1] ?? "0"), 0));
        return;
      }
      case "set_physic":
        // Its physics on or off (the engine): on, it falls as it is put (unq_ende's brewery and beers dropped from
        // the sky, brains_hebel_b_148's lever let go at the end); off, it stays where the scene puts it (lav_450's
        // lamps hung over the feast and the light on its table, swf_050's thing put into the cup). 25 lines in 13
        // scenes; `[obj_query 0 -class Brauerei]` names a list. (Run on a skip too: what it leaves after the scene.)
        if (a[0]) for (const key of tclWords(a[0])) h.physic?.(key, flag(a[1]));
        return;
      case "call_method": {
        // A summoned building packed into its box or out of it (urw_3's fireplace, swf_704's: genericprod.tcl
        // packtobox, `set_boxed this 1`).
        if (a[1] === "packtobox" || a[1] === "unpackfrombox") return void h.pack?.(this.value(a[0]), a[1] === "packtobox");
        // A thing the state draws opened or shut, mended or fallen (Urw_040_b's `call_method [Getobjref Riesentor 0]
        // set_open`): seen so from this line on (the rules did it when the scene was triggered; calls).
        if (STATE_METHODS.has(a[1] ?? "")) {
          const key = this.value(a[0]);
          if (key) h.call?.(key, a[1]);
          return;
        }
        // A summoned creature walked to a place (unq_ende: `call_method [Object 7] walkpos [parse_pos Hamster2Pos]`).
        if (a[1] === "walkpos" || a[1] === "walk_pos") {
          const key = this.value(a[0]);
          if (!breaked && key && h.cast(key)) h.walk(key, this.pos(a[2] ?? "TriggerPos"), "walk");
          return;
        }
        // The editor's word on a summoned object: {{name Fred} {gender male}}.
        if (a[1] !== "Editor_Set_Info" || !h.info) return;
        const info: Record<string, string> = {};
        for (const m of (a[2] ?? "").matchAll(/\{\s*(\w+)\s+([^{}]*?)\s*\}/g)) info[m[1]] = m[2];
        h.info(this.value(a[0]), info);
        return;
      }
      case "gametime":
        if (a[0] === "factor") h.pace?.(num(a[1], 1));
        return;
      case "do_script": {
        // sequencer.tcl do_script change <file> <chance>: by chance the scene goes on with another script.
        if (breaked || a[0] !== "change" || Math.random() > num(a[2], 1)) return;
        const src = h.script?.(a[1] ?? "");
        if (src) (this.lines = scriptLines(src)), (this.i = 0);
        return;
      }
      case "set_roty":
        return void h.turn(this.value(a[0]), num(a[1], 0), true);
      case "start_fade":
        if (!breaked) h.fade(num(a[0], 1), a[1] === "1");
        return;
      case "screenvibe":
        if (!breaked) h.shake(num(a[0], 0), num(a[1], 0), num(a[2], 0), num(a[3], 0), num(a[4], 0), num(a[5], 0), num(a[6], 0));
        return;
      case "sq_screenvibe": {
        // The sequencer's shake (sq_screenvibe): seven numbers as screenvibe's, or one of its presets by name (steps,
        // equake7, equake4, ring, kawumm). 72 lines in 23 scenes, none of which had shaken.
        const v = a.length > 1 ? Array.from({ length: 7 }, (_, k) => num(a[k], 0)) : VIBES[a[0] ?? ""];
        if (!breaked && v) h.shake(v[0], v[1], v[2], v[3], v[4], v[5], v[6]);
        return;
      }
      case "cancel_fade":
        // (The scenes' last lines, after their fade to black: the scene's end fades the picture back itself, index.ts.)
        return;
      case "sq_sound":
        // A take of the scene's clip by its marker, no words (sequencer.tcl sq_sound: the elf's "Hier!").
        if (!breaked) h.voice(a[0]);
        return;
      case "sound":
        if (!breaked && a[0] === "play") h.sound(a[1], num(a[2], 1));
        return;
      case "scroller":
        // (Run on a skip as any line: the closing's last joke starts then, and its trigger stops it as the scene goes.)
        if (a[0] === "start" && a[1]) h.scroller?.(a[1]);
        else if (a[0] === "stop") h.scroller?.(null);
        return;
      case "adaptive_sound":
        // (Run on a skip too, as sequencer.tcl parse_next runs every line but a `-` one: the theme a scene leaves.)
        h.music?.(a[0] ?? "", a.slice(1));
        return;
      default:
        // Everything else (the eyes and mouths, links: the view's own) is left out.
        return;
    }
  }

  /** Whether a gnome of the cast is a woman (for the gendered lines). */
  female: (key: string) => boolean = () => false;
}
