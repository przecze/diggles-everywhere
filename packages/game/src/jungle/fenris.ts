// Fenris in his hall, the lava world's end (fenris.tcl: Fenris, his feet FenrisFuss, the six grips Fenris_greifen;
// Lavawelt.tcl: his jug Fenris_Krug, the bath's plug Fenris_Stoepsel and its tub Fenris_Wanne, the squeaky toy
// Quietschewiggle, the dimension gate Dimensionstor; Trigger_Lava.tcl: Trigger_Lava_340 to 400b and 450).
//
// He sits on his throne and drinks. A gnome in his box (15 to either side, 2 up) gets him up: farther than 7 he walks
// to it, nearer he fights it, a blow every 10 s that knocks down every gnome within 10 on his floor. Of him only his
// two feet can be struck, each worth twenty lives; both gone, he falls to his knees and roars, strikes from there every
// 12 s, and six gnomes climb onto him and hold on (his six grips): held by all six he is beaten (fenris_400a). Or he is
// poisoned: the bath's plug pulled, he goes to fill his bath (the first two times a scene: fenris_340, 350), and a gnome
// with mushroom schnapps puts it in his jug meanwhile; three poisoned drinks and he is beaten too (fenris_400b). The
// third time he no longer cares about his bath (fenris_360) until the squeaky toy calls him there (fenris_370).
// Beaten he is gone, every troll with him and the hall's Gleipnir; the party follows (lav_450) and the dimension gate
// stands open: the whole colony through it is the lava world's end (Dimensionstor dissolve, journey).
//
// His script is a state machine with a task list, its actions one after the other ("state_disable", "action this
// ..."): ours keeps the same shape as data (the actions under way, the tasks, the mode), so a save holds him mid-step.
import { TICKS_PER_S, invSlots } from "./data.ts";
import type { Lava } from "./lava.ts";
import { type Event, type Gnome, type State, addCreature, addItem, at, cloaked, inside, isOpen, random, sceneOn, wound } from "./state.ts";
import { grounded } from "./world.ts";
import { newWater, underwater } from "./water.ts";
import { storyFog } from "./fog.ts";

export const FENRIS = {
  /** find_nearest_gnome: a living gnome in his box (-boundingbox {-15 -2 -9 15 0.5 9}: 15 to either side, 2 up, half a
   * tile down) is his foe; within 7 he fights it (state fight_standing), farther he walks to it. */
  box: { x: 15, up: 2, down: 0.5 },
  close: 7,
  /** fight_standing: gnomes within 10 keep him at it, a blow every 10 s; fight_kneeing every 12 s, a rest of 10 s with
   * nobody within 10. */
  fight: { near: 10, every: 10, knee: 12, rest: 10 },
  /** strike: each gnome within 10 at his height (|dy| < 0.2) falls and loses up to 0.1 (random 0.10). */
  strike: { range: 10, most: 0.1, dy: 0.2 },
  /** walk_pos: never deeper to the front than 10, and only from within 20 of a point of his walk area. His stride (the
   * script's walk action takes the model's own) is ours: 2 tiles a second. standup walks 4 to the front. */
  walk: { z: 10, area: 20, speed: 2, front: 4 },
  /** Turned to his throne (rotate_toangle 1.64), at his bath (set_roty 4.71), to the front as he falls (rotate 0); his
   * turns (drehen_links, drehen_rechts: a quarter; drehen_ganz: more). */
  rot: { chair: 1.64, bath: 4.71, front: 0, left: 1.57, right: 4.71 },
  /** His waits (wait_time_fenris): a look idle, before a bath scene, at his bath. */
  wait: { idle: 2, scene: 3, bath: 4, knee: 10, beat: 1 },
  /** His feet (FenrisFuss at his links 15 and 14, class_fightdist 1.5), half a tile to either side of him here. */
  feet: 0.5,
  /** Freed, those who held him are put down 3 to 9 to his right (finished: posx + 3 + random 6). */
  free: { x: 3, spread: 6 },
  /** His jug (Fenris_Krug): the gnome stands 0.6 left of it and 1.5 under it (walk_pos pos + {-0.6 1.5 5}); it poisons
   * it only with him more than 10 away; he finds it within 80. */
  jug: { dx: -0.6, dy: 1.5, near: 10, cup: 80 },
  /** Three poisoned drinks (poisoncheck: poisoncount >= 3). */
  drinks: 3,
  /** The tub (Fenris_Wanne): full it pours 1 a tick of lava-water half a tile... 1.5 under it (-pos {0 1.5 0}) until
   * the lava stands half a tile under it, empty it drains 5 a tick at 3 under it; its stopper 15 to its left, 5 to
   * its right on its floor's line. The plug finds it within 30, him within 200. */
  tub: { pour: 1, volume: 10, at: 1.5, full: 0.5, drain: -5, out: 3, left: 15, right: 5 },
  /** The dimension gate (lav_450: TorPos = Info_Pos_Zwerg + {-12 -1 0} + {40 0 0} + {2 1 -8}), turned a little to
   * the room. */
  gate: { dx: 30, dz: -8, rot: 0.5 },
  /** The party (Trigger_Lava_450: a second after the scene that ended him). */
  party: 1,
};

/** His six grips' links (his method fall: a Fenris_greifen set_position at his links 7, 8, 9, 11, 12, 13), by grip. */
export const GRIP_LINKS = [7, 8, 9, 11, 12, 13] as const;

/** His clips' lengths (fenrir.3db, frames at 10 a second): the class's animations. */
export const FENRIS_CLIPS: Record<string, number> = {
  gehen_loop: 18, stand_anim: 41, drehen_links: 13, drehen_rechts: 13, drehen_ganz: 21,
  hinstellen_sitzen_start: 25, hinstellen_sitzen_end: 5, sitzen_standanim: 19,
  stand_zu_kampf: 9, kampf_standanim: 17,
  kampf_schlag_a_start: 8, kampf_schlag_a_end: 9, kampf_schlag_b_start: 7, kampf_schlag_b_end: 8, kampf_treten_a_start: 9, kampf_treten_a_end: 8,
  kampf_zu_knie: 15, knie_bruellen: 17, knie_standanim: 15, knie_schlag_a_start: 7, knie_schlag_a_end: 8,
  trinken_start_ohne: 5, trinken_start_mit: 8, trinken_loop: 8, trinken_end_mit: 7, trinken_end_ohne: 5,
};

/** His three blows (beat1, beat2, kick1: the script's third names kick2end, an animation it never defines; ours ends
 * the kick with its own end). */
const BLOWS: [string, string][] = [["kampf_schlag_a_start", "kampf_schlag_a_end"], ["kampf_schlag_b_start", "kampf_schlag_b_end"], ["kampf_treten_a_start", "kampf_treten_a_end"]];

/** The gnome's clips at his things (mann.3db frames): the poison poured, scratching its head, a shrug, a look left and
 * right, a button pressed, bending down and up, the jump onto him, the step through the gate. */
export const HALL_CLIPS = { poison: ["fenris_gift", 49], scratch: ["kopf_kratzen", 17], shrug: ["weissnich", 17], look: ["blicken_rechts_links", 9], press: ["knopf_druecken", 11], benda: ["buecken_a", 6], bendb: ["buecken_b", 2], jump: ["fenrir_hauen_start", 5], gate: ["dimensionstor_start", 17] } as const;

const T = (seconds: number) => Math.round(seconds * TICKS_PER_S);
const TWO_PI = Math.PI * 2;
const norm = (a: number) => ((a % TWO_PI) + TWO_PI) % TWO_PI;
/** The turn from one way to another, the short way round (radians, + to the left). */
const turnBy = (from: number, to: number) => {
  const d = norm(to - from);
  return d > Math.PI ? d - TWO_PI : d;
};

const happened = (s: State, e: string) => !!s.story.events?.includes(e);
const happen = (s: State, e: string) => void (happened(s, e) || (s.story.events ??= []).push(e));
const tileOf = (s: State, x: number, y: number) => at(s, Math.max(0, Math.min(s.w - 1, Math.floor(x))), Math.max(0, Math.min(s.h - 1, Math.floor(y - 0.01))));
/** A gnome's feet (the engine's place: half a tile over its floor's line, which is its row's bottom here). */
const feetOf = (s: State, g: Gnome): [number, number] => [(g.at % s.w) + g.dx, Math.floor(g.at / s.w) + 0.5];
const play = (s: State, seq: string, g: Gnome | undefined, tile: number, uses: string): Extract<Event, { e: "story" }> => {
  s.story.played.push(seq);
  return { e: "story", seq, quest: null, ...(g ? { gnome: g.id } : {}), at: tile, seat: 0, uses: [`story:${uses}`] };
};

/** What he does: the script's states (idle, fight_standing, fight_kneeing, dead). */
export type HallMode = "idle" | "fight" | "knee" | "dead";
/** What goes with an action or a task (his blow; the jug hidden, checked for poison, shown). */
export type HallFx = "strike" | "hide" | "show" | "poison";
/** An action of his (the script's `action this ...` and what its continuation does at once). */
export type HallAct =
  | { k: "anim"; clip: string; len: number }
  | { k: "walk"; x: number; z: number }
  | { k: "turn"; rot: number; from?: number; len?: number }
  | { k: "wait"; len: number }
  | { k: "loop"; clip: string }
  | { k: "at"; x: number; z: number; rot?: number }
  | { k: "fx"; fx: HallFx }
  | { k: "mode"; mode: HallMode };
/** A task of his list (tasklist_add), done one a look while he is idle. */
export type HallTask =
  | { k: "walk"; x: number; z: number }
  | { k: "turn"; rot: number }
  | { k: "sit" }
  | { k: "stand" }
  | { k: "wait"; s: number }
  | { k: "anim"; clip: string; fx?: HallFx }
  | { k: "loop"; clip: string }
  | { k: "beam" }
  | { k: "fill" };

/** Fenris and his hall (his script's globals), in world tiles; x, z his place and depth, rot the engine's roty. */
export interface Hall {
  /** His creature and his feet's (FenrisFuss, at his links 15 and 14). */
  id: number;
  feet: number[];
  x: number;
  y: number;
  z: number;
  rot: number;
  /** Before his throne, on it, at his bath ([x, z]: Info_Fenris chairstanding, chairsitting, bath), his walk area. */
  stand: [number, number];
  sit: [number, number];
  bath: [number, number];
  area: [number, number][];
  mode: HallMode;
  sitting: boolean;
  /** His actions under way (the first now, `t` ticks into it) and his task list. */
  acts: HallAct[];
  t: number;
  tasks: HallTask[];
  /** The clip he plays and its first tick, the loop he rests in (for the view). */
  clip: string;
  from: number;
  loop: string;
  /** His foe (attack_item), his last blow (last_beat_time, a tick). */
  foe: number;
  beat: number;
  /** Poisoned drinks (poisoncount), the bath's scenes played (seqcount), his bath let out (is_bathout). */
  poison: number;
  seq: number;
  out: boolean;
  /** Who holds each of his six grips (Fenris_greifen at his links 7, 8, 9, 11, 12, 13; 0 free), once he kneels. */
  grips?: number[];
  /** The scene that ended him and its tick, then the party's tick; "done" once the gate stands. */
  end?: string;
  endAt?: number;
  party?: number;
}

/** A thing of his hall a gnome works (Lavawelt.tcl): his jug, poisoned or hidden at his mouth; the bath's plug, the
 * tick it was pulled out; the squeaky toy, awake. Its switch (`sw`) is how a gnome is sent to it. */
export interface Thing {
  sw: number;
  cls: string;
  x: number;
  y: number;
  z: number;
  rot: number;
  /** Tilted as its template tilts it (the toy lies on its side): about x and z. */
  tilt?: [number, number];
  poisoned?: true;
  hidden?: true;
  out?: number;
  active?: true;
}

export const hallOf = (s: State): Hall | undefined => s.story.lava?.hall;
const thing = (L: Lava, cls: string) => L.things?.find((t) => t.cls === cls);

// ---- his hall made (evt_timer0) ------------------------------------------------------------------------------------

/** Fenris's evt_timer0 (a second after him): his places from the hall's Info_Fenris, his feet, his jug; to his throne. */
function hallInit(s: State, L: Lava) {
  const c = s.creatures.find((x) => x.kind === "Fenris");
  if (!c) return;
  const x = (c.at % s.w) + c.dx;
  const y = Math.floor(c.at / s.w) + 0.5;
  const z = c.z ?? FENRIS.walk.z;
  const here: [number, number] = [x, z];
  const infos = (s.story.infos ?? []).filter((i) => i.cls === "Info_Fenris" && Math.hypot(i.x - x, i.y - y) <= 200);
  const role = (r: string): [number, number] | undefined => {
    const i = infos.find((q) => q.role === r);
    return i ? [i.x, i.z] : undefined;
  };
  // (The walk area begins with his own place: `set walkarea [list [get_pos this]]`.)
  const area: [number, number][] = [here, ...infos.filter((i) => i.role === "walkarea").map((i) => [i.x, i.z] as [number, number])];
  const feet = [-1, 1].map((d) => addCreature(s, "FenrisFuss", tileOf(s, x + d * FENRIS.feet, y), (x + d * FENRIS.feet) % 1).id);
  L.hall = {
    id: c.id, feet, x, y, z, rot: c.rot ?? 0,
    stand: role("chairstanding") ?? here, sit: role("chairsitting") ?? here, bath: role("bath") ?? here, area,
    mode: "idle", sitting: false, acts: [], t: 0, tasks: [], clip: "stand_anim", from: s.tick, loop: "stand_anim",
    foe: 0, beat: 0, poison: 0, seq: 0, out: false,
  };
  sitdown(L.hall);
}

// ---- once a tick ---------------------------------------------------------------------------------------------------

/** Fenris and his hall, a tick: his actions under way, else his state's look; the tub, his end, the party. */
export function hallTick(s: State, L: Lava, ev: Event[]) {
  if (!L.hall && s.tick % TICKS_PER_S === 0 && s.creatures.some((c) => c.kind === "Fenris")) hallInit(s, L);
  const h = L.hall;
  if (s.tick % TICKS_PER_S === 0) tubTick(s, L);
  if (!h) return;
  if (h.end) return endTick(s, L, h, ev);
  if (h.mode === "dead") return;
  if (!s.creatures.some((c) => c.id === h.id)) return;
  if (h.acts.length) runActs(s, L, h, ev);
  if (!h.acts.length && !h.end) look(s, L, h, ev);
  place(s, h);
}

/** Where his creature and his feet are, from where he stands. */
function place(s: State, h: Hall) {
  const c = s.creatures.find((x) => x.id === h.id);
  if (c) (c.at = tileOf(s, h.x, h.y)), (c.dx = Math.min(0.99, Math.max(0.01, h.x - Math.floor(h.x)))), (c.rot = h.rot), (c.z = h.z);
  h.feet.forEach((id, k) => {
    const f = s.creatures.find((x) => x.id === id);
    if (!f) return;
    const fx = h.x + (k ? 1 : -1) * FENRIS.feet;
    f.at = tileOf(s, fx, h.y);
    f.dx = Math.min(0.99, Math.max(0.01, fx - Math.floor(fx)));
  });
}

/** A clip begun now. */
const show = (s: State, h: Hall, clip: string) => void ((h.clip = clip), (h.from = s.tick));
/** At rest: the loop of how he is (sitting, standing, fighting, kneeling). */
const rest = (h: Hall) => (h.mode === "knee" ? "knie_standanim" : h.mode === "fight" ? "kampf_standanim" : h.sitting ? "sitzen_standanim" : "stand_anim");

/** His actions, one after the other (the script's `action this ...` with its continuation), as far as this tick goes. */
function runActs(s: State, L: Lava, h: Hall, ev: Event[]) {
  for (let guard = 0; guard < 32 && h.acts.length; guard++) {
    const a = h.acts[0];
    const next = () => {
      h.acts.shift();
      h.t = 0;
    };
    if (a.k === "loop") {
      h.loop = a.clip;
      show(s, h, a.clip);
      next();
      continue;
    }
    if (a.k === "at") {
      (h.x = a.x), (h.z = a.z);
      if (a.rot !== undefined) h.rot = a.rot;
      next();
      continue;
    }
    if (a.k === "fx") {
      next();
      effect(s, L, h, a.fx, ev);
      continue;
    }
    if (a.k === "mode") {
      h.mode = a.mode;
      // (state_enter fight_kneeing: last_beat_time is now.)
      if (a.mode === "knee") h.beat = s.tick;
      next();
      continue;
    }
    if (a.k === "anim") {
      if (h.t === 0) show(s, h, a.clip);
      if (++h.t < a.len) return;
      next();
      // (play_anim's end: set_idle_anim, unless another clip follows at once.)
      const n = h.acts[0];
      if (!n || n.k === "wait" || n.k === "fx" || n.k === "mode") show(s, h, h.loop);
      continue;
    }
    if (a.k === "wait") {
      if (h.t === 0 && h.clip !== h.loop) show(s, h, h.loop);
      if (++h.t < a.len) return;
      next();
      continue;
    }
    if (a.k === "turn") {
      const d = turnBy(h.rot, a.rot);
      if (h.t === 0) {
        if (Math.abs(d) < 0.05) {
          h.rot = norm(a.rot);
          next();
          continue;
        }
        a.from = h.rot;
        a.len = Math.abs(d) <= Math.PI / 2 + 0.2 ? FENRIS_CLIPS.drehen_links : FENRIS_CLIPS.drehen_ganz;
        show(s, h, Math.abs(d) > Math.PI / 2 + 0.2 ? "drehen_ganz" : d > 0 ? "drehen_links" : "drehen_rechts");
      }
      const len = a.len ?? 1;
      h.rot = norm((a.from ?? h.rot) + turnBy(a.from ?? h.rot, a.rot) * Math.min(1, (h.t + 1) / len));
      if (++h.t < len) return;
      h.rot = norm(a.rot);
      next();
      if (!h.acts.length || h.acts[0].k !== "walk") show(s, h, h.loop);
      continue;
    }
    // A walk along his floor to x (and in depth to z), turned the way he goes first; stopped where his floor ends.
    const dx = a.x - h.x;
    if (h.t === 0) {
      const face = dx >= 0 ? FENRIS.rot.right : FENRIS.rot.left;
      if (Math.abs(dx) > 0.3 && Math.abs(turnBy(h.rot, face)) > 0.3) {
        h.acts.unshift({ k: "turn", rot: face });
        continue;
      }
      show(s, h, "gehen_loop");
    }
    h.t++;
    const step = FENRIS.walk.speed / TICKS_PER_S;
    const far = Math.hypot(dx, a.z - h.z);
    if (far <= step) {
      if (walkable(s, a.x, h.y)) (h.x = a.x), (h.z = a.z);
      next();
      show(s, h, h.loop);
      continue;
    }
    const nx = h.x + (dx / far) * step;
    if (!walkable(s, nx, h.y)) {
      next();
      show(s, h, h.loop);
      continue;
    }
    h.x = nx;
    h.z += ((a.z - h.z) / far) * step;
    return;
  }
}

/** Where he can stand: an open tile on his row with ground under it. */
function walkable(s: State, x: number, y: number) {
  const tx = Math.floor(x);
  const ty = Math.floor(y - 0.01);
  if (!inside(s, tx, ty)) return false;
  const i = at(s, tx, ty);
  return isOpen(s, i) && grounded(s, i);
}

// ---- his states' looks -------------------------------------------------------------------------------------------------

/** His state's look, when no action is under way (state idle, fight_standing, fight_kneeing). */
function look(s: State, L: Lava, h: Hall, ev: Event[]) {
  if (h.mode === "knee") return kneeLook(s, L, h, ev);
  // (check_kneefall, in both of his standing states.)
  if (!h.feet.some((id) => s.creatures.some((c) => c.id === id && c.kind === "FenrisFuss"))) return fall(h);
  if (h.mode === "fight") return fightLook(s, h);
  const foe = nearestGnome(s, h);
  if (foe) {
    const [gx, gy] = feetOf(s, foe);
    if (Math.hypot(gx - h.x, gy - h.y) > FENRIS.close) {
      if (h.sitting) standupanim(h);
      walkPos(h, gx, FENRIS.walk.z);
      if (!h.acts.length) h.acts.push({ k: "wait", len: T(FENRIS.wait.beat) });
      return;
    }
    h.foe = foe.id;
    h.tasks = [];
    h.mode = "fight";
    // (state_enter fight_standing: up from his throne, into his stance.)
    if (h.sitting) standupanim(h);
    h.acts.push({ k: "anim", clip: "stand_zu_kampf", len: FENRIS_CLIPS.stand_zu_kampf }, { k: "loop", clip: "kampf_standanim" });
    return;
  }
  const task = h.tasks.shift();
  if (task) return doTask(s, L, h, task, ev);
  if (h.out && h.poison < 2) return bathEmpty(s, L, h, ev);
  if (!h.sitting) (sitdown(h), drink(h));
  h.acts.push({ k: "wait", len: T(FENRIS.wait.idle) });
}

function fightLook(s: State, h: Hall) {
  const foe = s.gnomes.find((g) => g.id === h.foe && g.hp > 0);
  if (!foe || !gnomesNear(s, h, FENRIS.fight.near, false).length) return toIdle(h);
  if (s.tick - h.beat < T(FENRIS.fight.every)) return void h.acts.push({ k: "wait", len: T(FENRIS.wait.beat) });
  h.beat = s.tick;
  const [a, b] = BLOWS[Math.floor(random(s) * BLOWS.length)];
  h.acts.push({ k: "anim", clip: a, len: FENRIS_CLIPS[a] }, { k: "fx", fx: "strike" }, { k: "anim", clip: b, len: FENRIS_CLIPS[b] }, { k: "loop", clip: "kampf_standanim" });
}

/** state_trigger idle: standing at rest (state_enter idle). */
function toIdle(h: Hall) {
  h.mode = "idle";
  h.foe = 0;
  h.acts.push({ k: "loop", clip: rest(h) });
}

function kneeLook(s: State, L: Lava, h: Hall, ev: Event[]) {
  if (h.grips && h.grips.every((id) => id)) return finished(s, L, h, ev);
  // (Those holding on count: they are within 10 of him.)
  if (!gnomesNear(s, h, FENRIS.fight.near, true).length) return void h.acts.push({ k: "wait", len: T(FENRIS.wait.knee) });
  if (s.tick - h.beat < T(FENRIS.fight.knee)) return void h.acts.push({ k: "wait", len: T(FENRIS.wait.beat) });
  h.beat = s.tick;
  h.acts.push({ k: "anim", clip: "knie_schlag_a_start", len: FENRIS_CLIPS.knie_schlag_a_start }, { k: "fx", fx: "strike" }, { k: "anim", clip: "knie_schlag_a_end", len: FENRIS_CLIPS.knie_schlag_a_end }, { k: "loop", clip: "knie_standanim" });
}

/** find_nearest_gnome: the nearest living gnome of anyone's in his box (an invisible one isn't found). */
function nearestGnome(s: State, h: Hall): Gnome | undefined {
  let best: Gnome | undefined;
  let bestD = Infinity;
  for (const g of s.gnomes) {
    if (g.hp < 0.01 || g.onFenris !== undefined || cloaked(s, g)) continue;
    const [gx, gy] = feetOf(s, g);
    if (Math.abs(gx - h.x) > FENRIS.box.x || gy - h.y < -FENRIS.box.up || gy - h.y > FENRIS.box.down) continue;
    const d = Math.hypot(gx - h.x, gy - h.y);
    if (d < bestD) (bestD = d), (best = g);
  }
  return best;
}

/** The gnomes within a range of him (obj_query -range: an invisible one isn't found); those holding on if asked. */
function gnomesNear(s: State, h: Hall, r: number, held: boolean): Gnome[] {
  return s.gnomes.filter((g) => {
    if (g.hp <= 0 || cloaked(s, g) || (g.onFenris !== undefined && !held)) return false;
    const [gx, gy] = feetOf(s, g);
    return Math.hypot(gx - h.x, gy - h.y) <= r;
  });
}

// ---- his procs ------------------------------------------------------------------------------------------------------

/** sitdown: to the place before his throne, turned to it, down onto it, a rest. */
function sitdown(h: Hall) {
  h.tasks.push({ k: "walk", x: h.stand[0], z: h.stand[1] }, { k: "turn", rot: FENRIS.rot.chair }, { k: "sit" }, { k: "wait", s: FENRIS.wait.idle });
}

/** standup: a rest, up from his throne, 4 to the front (from where he is now). */
function standup(h: Hall) {
  h.tasks.push({ k: "wait", s: FENRIS.wait.idle }, { k: "stand" }, { k: "walk", x: h.x, z: h.z + FENRIS.walk.front });
}

/** drink (only sitting): the jug to his mouth (hidden from the table), the drinks, the check for poison, back. */
function drink(h: Hall) {
  h.tasks.push(
    { k: "anim", clip: "trinken_start_ohne" },
    { k: "anim", clip: "trinken_start_mit", fx: "hide" },
    { k: "anim", clip: "trinken_loop" },
    { k: "anim", clip: "trinken_loop", fx: "poison" },
    { k: "anim", clip: "trinken_loop" },
    { k: "anim", clip: "trinken_loop" },
    { k: "anim", clip: "trinken_end_mit" },
    { k: "anim", clip: "trinken_end_ohne", fx: "show" },
    { k: "loop", clip: "sitzen_standanim" },
  );
}

/** sitdownanim: onto his throne (his feet out of reach). */
function sitdownanim(h: Hall) {
  if (h.sitting) return;
  h.sitting = true;
  h.acts.push({ k: "at", x: h.sit[0], z: h.sit[1] }, { k: "anim", clip: "hinstellen_sitzen_end", len: FENRIS_CLIPS.hinstellen_sitzen_end }, { k: "loop", clip: "sitzen_standanim" });
}

/** standupanim: up from his throne, before it. */
function standupanim(h: Hall) {
  if (!h.sitting) return;
  h.sitting = false;
  h.acts.push({ k: "at", x: h.sit[0], z: h.sit[1] }, { k: "anim", clip: "hinstellen_sitzen_start", len: FENRIS_CLIPS.hinstellen_sitzen_start }, { k: "at", x: h.stand[0], z: h.stand[1] }, { k: "loop", clip: "stand_anim" });
}

/** walk_pos: never deeper than 10 to the front, and never from outside his walk area (then not at all). */
function walkPos(h: Hall, x: number, z: number) {
  if (!h.area.some(([ax, az]) => Math.hypot(ax - h.x, az - h.z) <= FENRIS.walk.area)) return;
  h.acts.push({ k: "walk", x, z: Math.min(z, FENRIS.walk.z) });
}

/** A task off his list (one a look). */
function doTask(s: State, L: Lava, h: Hall, task: HallTask, ev: Event[]) {
  if (task.k === "walk") walkPos(h, task.x, task.z);
  else if (task.k === "turn") h.acts.push({ k: "turn", rot: task.rot });
  else if (task.k === "sit") sitdownanim(h);
  else if (task.k === "stand") standupanim(h);
  else if (task.k === "wait") h.acts.push({ k: "wait", len: T(task.s) });
  else if (task.k === "anim") {
    // play_anim, and what goes with it as it begins (the jug hidden, the drink checked, the jug shown).
    if (task.fx) effect(s, L, h, task.fx, ev);
    if (h.end) return;
    h.acts.push({ k: "anim", clip: task.clip, len: FENRIS_CLIPS[task.clip] ?? 10 });
  } else if (task.k === "loop") h.acts.push({ k: "loop", clip: task.clip });
  // (set_pos this $bathpos; set_roty this 4.71; set_anim this standloop: put at his bath at once, the scene covering it.)
  else if (task.k === "beam") h.acts.push({ k: "at", x: h.bath[0], z: h.bath[1], rot: FENRIS.rot.bath }, { k: "loop", clip: "stand_anim" });
  else if (task.k === "fill") fillBath(s, L, h);
}

/** What goes with an action or a task: his blow, the jug hidden and shown, the drink checked. */
function effect(s: State, L: Lava, h: Hall, fx: HallFx, ev: Event[]) {
  const jug = thing(L, "Fenris_Krug");
  if (fx === "strike") strike(s, h, ev);
  else if (fx === "hide" && jug) jug.hidden = true;
  else if (fx === "show" && jug) delete jug.hidden;
  else if (fx === "poison") poisonCheck(s, L, h, ev);
}

/** strike: every gnome within 10 on his floor (not those holding on, not one unseen) falls and loses up to 0.1. */
function strike(s: State, h: Hall, ev: Event[]) {
  for (const g of gnomesNear(s, h, FENRIS.strike.range, false)) {
    const [, gy] = feetOf(s, g);
    if (Math.abs(gy - h.y) >= FENRIS.strike.dy) continue;
    const took = wound(s, g, random(s) * FENRIS.strike.most);
    g.hit = 0;
    g.sleeping = false;
    ev.push({ e: "hit", by: h.id, target: g.id, damage: took });
  }
}

/** fall: both feet beaten: six grips on him, turned to the front, onto his knees with a roar. */
function fall(h: Hall) {
  h.grips = [0, 0, 0, 0, 0, 0];
  h.sitting = false;
  h.acts.push({ k: "turn", rot: FENRIS.rot.front }, { k: "anim", clip: "kampf_zu_knie", len: FENRIS_CLIPS.kampf_zu_knie }, { k: "anim", clip: "knie_bruellen", len: FENRIS_CLIPS.knie_bruellen }, { k: "mode", mode: "knee" }, { k: "loop", clip: "knie_standanim" });
}

/** finished: held by all six. They are let go beside him, he is beaten (Fenris_besiegt) and the scene of it plays
 * (Trigger_Lava_400a at him: its fog 20 by 20 two over his throne for 10 s). */
function finished(s: State, L: Lava, h: Hall, ev: Event[]) {
  h.mode = "dead";
  release(s, h);
  happen(s, "Fenris_besiegt");
  over(s, L, h, "fenris_400a", ev);
}

/** The scene that ends him (fenris_400a beaten, fenris_400b poisoned): his end waits for it. */
function over(s: State, L: Lava, h: Hall, seq: string, ev: Event[]) {
  h.end = seq;
  h.endAt = s.tick;
  h.acts = [];
  h.tasks = [];
  storyFog(s, seq === "fenris_400a" ? "Trigger_Lava_400a" : "Trigger_Lava_400b", h.sit[0], h.y);
  const g = s.gnomes.filter((x) => x.owner === 0 && x.hp > 0).sort((a, b) => Math.abs(feetOf(s, a)[0] - h.x) - Math.abs(feetOf(s, b)[0] - h.x))[0];
  ev.push(play(s, seq, g, tileOf(s, h.x, h.y), seq));
}

/** Those holding on let go (finished): put down 3 to 9 to his right, his again to command. */
function release(s: State, h: Hall) {
  for (const id of h.grips ?? []) {
    const g = s.gnomes.find((x) => x.id === id);
    if (!g) continue;
    delete g.onFenris;
    const x = h.x + FENRIS.free.x + random(s) * FENRIS.free.spread;
    // (On his floor as far to the right as it goes.)
    let tx = Math.floor(x);
    while (tx > Math.floor(h.x) && !walkable(s, tx + 0.5, h.y)) tx--;
    g.at = tileOf(s, tx + 0.5, h.y);
    g.dx = walkable(s, x, h.y) ? x - Math.floor(x) : 0.5;
    g.path = [];
    g.job = null;
  }
  h.grips = h.grips?.map(() => 0);
}

/** poisoncheck (at his second sip): a poisoned drink counts; the third one beats him (Trigger_Lava_400b). */
function poisonCheck(s: State, L: Lava, h: Hall, ev: Event[]) {
  const jug = thing(L, "Fenris_Krug");
  if (!jug) return;
  if (jug.poisoned) (delete jug.poisoned, h.poison++);
  if (h.poison < FENRIS.drinks) return;
  h.mode = "dead";
  happen(s, "Fenris_besiegt");
  over(s, L, h, "fenris_400b", ev);
}

/** fillbath: the plug put back, the tub fills. */
function fillBath(s: State, L: Lava, h: Hall) {
  const plug = thing(L, "Fenris_Stoepsel");
  if (plug?.out) (delete plug.out, L.tub && (L.tub.full = true));
  h.out = false;
}

/** bathempty (the plug pulled): his bath let out. Busy fighting he sees to it later; the first two times a scene and
 * he is put at his bath (fenris_340, 350), the third after two poisoned drinks he doesn't care (fenris_360: the toy
 * wakes), else he goes there himself, fills it and goes back to his drink. */
export function bathEmpty(s: State, L: Lava, h: Hall, ev: Event[]) {
  h.out = true;
  if (h.mode !== "idle" || h.end) return;
  const scene = (seq: "fenris_340" | "fenris_350" | "fenris_360") => {
    // (Trigger_Lava_340..370 at him, set off by him at once: its fog 10 by 10 two over his throne for 10 s.)
    storyFog(s, seq === "fenris_340" ? "Trigger_Lava_340" : seq === "fenris_350" ? "Trigger_Lava_350" : "Trigger_Lava_360", h.sit[0], h.y);
    ev.push(play(s, seq, undefined, tileOf(s, h.x, h.y), seq));
  };
  if ((h.poison === 0 && h.seq === 0) || (h.poison === 1 && h.seq === 1)) {
    scene(h.seq === 0 ? "fenris_340" : "fenris_350");
    h.acts = [{ k: "wait", len: T(FENRIS.wait.scene) }];
    h.seq++;
    h.tasks = [{ k: "beam" }, { k: "wait", s: FENRIS.wait.bath }, { k: "fill" }];
    h.sitting = false;
    sitdown(h);
    drink(h);
    return;
  }
  if (h.poison >= 2 && h.seq === 2) {
    scene("fenris_360");
    h.seq++;
    // (Every squeaky toy wakes: there may be more than his, the script warns.)
    for (const t of L.things ?? []) if (t.cls === "Quietschewiggle") t.active = true;
    return;
  }
  if (h.poison < 2) {
    h.tasks = [];
    standup(h);
    h.tasks.push({ k: "walk", x: h.bath[0], z: h.bath[1] }, { k: "fill" });
    sitdown(h);
    drink(h);
  }
}

/** squeaksound (the toy pressed): idle he goes to his bath, the first time with its scene (fenris_370). */
export function squeak(s: State, L: Lava, h: Hall, ev: Event[]) {
  if (h.mode !== "idle" || h.end) return;
  if (h.seq === 3) {
    storyFog(s, "Trigger_Lava_370", h.sit[0], h.y);
    ev.push(play(s, "fenris_370", undefined, tileOf(s, h.x, h.y), "fenris_370"));
    h.seq++;
    h.tasks = [{ k: "beam" }, { k: "wait", s: FENRIS.wait.bath }];
    h.sitting = false;
    sitdown(h);
    drink(h);
    return;
  }
  h.tasks = [];
  standup(h);
  h.tasks.push({ k: "walk", x: h.bath[0], z: h.bath[1] });
  sitdown(h);
  drink(h);
}

// ---- his end, the party, the gate -----------------------------------------------------------------------------------

/** After the scene that ended him (Trigger_Lava_400a / 400b obj_exit and its scene's last lines): he is gone, those
 * holding on are free, every troll goes and the trolls' weapons near (del, call_method destroy), every Gleipnir; a
 * second on the party (Trigger_Lava_450: lav_450) and the dimension gate. */
function endTick(s: State, L: Lava, h: Hall, ev: Event[]) {
  if (!h.end || h.end === "done") return;
  if (h.party !== undefined) {
    if (s.tick >= h.party) party(s, L, h, ev);
    return;
  }
  // (Its scene staged after the tick that played it; then on until it is over.)
  if (s.tick <= (h.endAt ?? 0) || sceneOn(s, h.end)) return;
  release(s, h);
  s.creatures = s.creatures.filter((c) => c.id !== h.id && !h.feet.includes(c.id) && c.kind !== "Troll");
  const weapons = new Set<string>(["Trollschild_3", "Krumsaebel", "Zauberstab", "Hellebarde"]);
  s.items = s.items.filter((i) => i.kind !== "Gleipnir" && !(weapons.has(i.kind) && Math.hypot((i.at % s.w) - h.x, Math.floor(i.at / s.w) - h.y) <= 100));
  for (const g of s.gnomes) {
    g.inv = g.inv.filter((x) => x.kind !== "Gleipnir");
    if (g.what?.kind === "Gleipnir") (g.what = undefined), (g.carry = null);
  }
  h.mode = "dead";
  h.party = s.tick + T(FENRIS.party);
}

/** lav_450: the colony's party, then the dimension gate at the hall's gnome place + 30 (and 8 deeper), open. */
function party(s: State, L: Lava, h: Hall, ev: Event[]) {
  delete h.party;
  h.end = "done";
  const pos = (s.story.infos ?? []).filter((i) => i.cls === "Info_Pos_Zwerg").sort((a, b) => Math.hypot(a.x - h.x, a.y - h.y) - Math.hypot(b.x - h.x, b.y - h.y))[0];
  const [px, py, pz] = pos ? [pos.x, pos.y, pos.z] : [h.x, h.y, 15];
  const gx = px + FENRIS.gate.dx;
  const sw = s.nextId++;
  (s.switches ??= []).push({ id: sw, cls: "Dimensionstor", at: spotNear(s, gx, py), dx: gx - Math.floor(gx), z: pz + FENRIS.gate.dz, on: false, hall: true });
  L.gate = { sw, x: gx, y: py, z: pz + FENRIS.gate.dz, rot: FENRIS.gate.rot, through: [] };
  const g = s.gnomes.find((x) => x.owner === 0 && x.hp > 0);
  ev.push(play(s, "lav_450", g, tileOf(s, h.x, h.y), "lav_450"));
}

/** The tile a gnome works a thing from: its own, else the nearest on its row with ground under it (the bath's plug
 * hangs over the tub: the gnome pulls its chain from the tub's rim). */
export function spotNear(s: State, x: number, y: number): number {
  const ty = Math.floor(y - 0.01);
  for (let d = 0; d <= 8; d++)
    for (const tx of d ? [Math.floor(x) - d, Math.floor(x) + d] : [Math.floor(x)]) {
      if (!inside(s, tx, ty)) continue;
      const i = at(s, tx, ty);
      if (isOpen(s, i) && grounded(s, i)) return i;
    }
  return tileOf(s, x, y);
}

/** The tub (Fenris_Wanne evt_timer_update, a second): full it pours till the lava stands under it, empty it drains. */
function tubTick(s: State, L: Lava) {
  const tub = L.tub;
  if (!tub) return;
  const w = (s.water ??= newWater());
  let src = w.sources.find((f) => f.tub);
  if (!src) {
    src = { at: tileOf(s, tub.x, tub.y + FENRIS.tub.at), vpf: 0, volume: null, height: null, medium: 4, tub: true };
    w.sources.push(src);
    w.stoppers.push({ x0: tub.x - FENRIS.tub.left, y0: Math.floor(tub.y) + 1, x1: tub.x + FENRIS.tub.right, y1: Math.floor(tub.y) + 1, perm: 0, tub: true });
  }
  if (tub.full) {
    src.at = tileOf(s, tub.x, tub.y + FENRIS.tub.at);
    src.vpf = underwater(s, tub.x, tub.y + FENRIS.tub.full) ? 0 : FENRIS.tub.pour;
    src.volume = FENRIS.tub.volume;
  } else {
    src.at = tileOf(s, tub.x, tub.y + FENRIS.tub.out);
    src.vpf = FENRIS.tub.drain;
    src.volume = null;
  }
}

// ---- the gnomes at his things -----------------------------------------------------------------------------------------

/** One step of a gnome's work at a thing of the hall: its clip and ticks, and what happens as it begins. */
export type HowStep = [clip: string, ticks: number, fx?: string];

/**
 * What a gnome does at a thing of the hall once it stands there (the things' objaction): his jug poisoned (with
 * schnapps, he more than 10 away) or a scratch of the head and a shrug; the plug pulled (bent down, the pull, up); the
 * squeaky toy pressed once it is awake, else a look about and a shrug; through the gate (its step in, then gone).
 */
export function hallPlan(s: State, sw: { cls: string }, g: Gnome): { how: HowStep[]; face: "wall" | "right" | "toward" } {
  const L = s.story.lava;
  const C = HALL_CLIPS;
  const step = (c: readonly [string, number], fx?: string): HowStep => (fx ? [c[0], c[1], fx] : [c[0], c[1]]);
  if (sw.cls === "Fenris_Krug") {
    const jug = L && thing(L, "Fenris_Krug");
    const h = L?.hall;
    // (obj_query -class Fenris -range 10 from the jug.)
    const near = h && h.mode !== "dead" && jug && Math.hypot(h.x - jug.x, h.y - jug.y) <= FENRIS.jug.near;
    if (jug && !jug.poisoned && !near && g.inv.some((x) => x.kind === "Pilzschnaps")) return { how: [step(C.poison), ["", 0, "poison"]], face: "wall" };
    return { how: [step(C.scratch), step(C.shrug)], face: "wall" };
  }
  if (sw.cls === "Fenris_Stoepsel") return { how: [step(C.benda), step(C.bendb, "pullout")], face: "right" };
  if (sw.cls === "Quietschewiggle") {
    const toy = L && thing(L, "Quietschewiggle");
    return toy?.active ? { how: [step(C.press), ["", 0, "squeak"]], face: "toward" } : { how: [step(C.look), step(C.shrug)], face: "toward" };
  }
  if (sw.cls === "Dimensionstor") return { how: [step(C.gate), ["", 0, "dissolve"]], face: "wall" };
  return { how: [["", 0, "anvil"]], face: "wall" };
}

/** A thing of the hall worked: what its step begins with (the poison in, the plug out, the squeak, through the gate). */
export function hallEffect(s: State, g: Gnome, fx: string, ev: Event[]) {
  const L = s.story.lava;
  if (!L) return;
  const h = L.hall;
  if (fx === "poison") {
    const jug = thing(L, "Fenris_Krug");
    const k = g.inv.findIndex((x) => x.kind === "Pilzschnaps");
    if (!jug || k < 0) return;
    g.inv.splice(k, 1);
    jug.poisoned = true;
  } else if (fx === "pullout") {
    // Fenris_Stoepsel pullout: out once; the tub within 30 empties, he within 200 hears of it.
    const plug = thing(L, "Fenris_Stoepsel");
    if (!plug || plug.out) return;
    plug.out = s.tick;
    if (L.tub) L.tub.full = false;
    if (h && Math.hypot(h.x - plug.x, h.y - plug.y) <= 200) bathEmpty(s, L, h, ev);
  } else if (fx === "squeak") {
    if (h && h.mode !== "dead") squeak(s, L, h, ev);
  } else if (fx === "dissolve") dissolve(s, L, g);
}

/** Through the gate (Dimensionstor dissolve): out of the world, carried along; the last of the colony through (its
 * babies carried along with them), the journey (journey: the lava world's end a second on). */
function dissolve(s: State, L: Lava, g: Gnome) {
  const gate = L.gate;
  if (!gate) return;
  s.gnomes = s.gnomes.filter((x) => x !== g);
  g.job = null;
  g.path = [];
  gate.through.push(g);
  journeyCheck(s, L);
}

/** Dimensionstor evt_timer_update and dissolve: none of the colony left here and some through, the journey begins. */
export function journeyCheck(s: State, L: Lava) {
  const gate = L.gate;
  if (!gate || gate.gone || !gate.through.length) return;
  if (s.gnomes.some((g) => g.owner === 0 && !g.baby && g.hp > 0)) return;
  gate.gone = true;
  for (const b of s.gnomes.filter((g) => g.owner === 0 && g.baby)) {
    s.gnomes = s.gnomes.filter((x) => x !== b);
    gate.through.push(b);
  }
  s.story.leftLava = s.tick + T(1);
}

// ---- the gnomes on him --------------------------------------------------------------------------------------------

/**
 * A gnome sent at Fenris (an attack on him): on his knees, to one of his free grips (Fenris_greifen objaction); standing,
 * at the nearer of his living feet (the only things of him to strike, FenrisFuss); sitting, gone or beaten, nothing.
 */
export function fenrisOrder(s: State, g: Gnome): { j: "grip"; t: number } | { j: "fight"; creature: number; told: true } | null {
  const h = hallOf(s);
  if (!h || h.end || h.mode === "dead") return null;
  if (h.mode === "knee") return h.grips?.includes(0) ? { j: "grip", t: 0 } : null;
  if (h.sitting) return null;
  const [gx] = feetOf(s, g);
  const feet = s.creatures.filter((c) => h.feet.includes(c.id)).sort((a, b) => Math.abs((a.at % s.w) + a.dx - gx) - Math.abs((b.at % s.w) + b.dx - gx));
  return feet[0] ? { j: "fight", creature: feet[0].id, told: true } : null;
}

/** Why Fenris can't be attacked now (none: he can). */
export function fenrisRefusal(s: State): string | null {
  const h = hallOf(s);
  if (!h || h.end || h.mode === "dead") return "Nothing to attack there.";
  if (h.mode === "knee") return h.grips?.includes(0) ? null : "Six hold him fast already.";
  if (h.sitting) return "He sits on his throne: nothing of him to strike.";
  return h.feet.some((id) => s.creatures.some((c) => c.id === id)) ? null : "Nothing to attack there.";
}

/**
 * Why a creature can't be attacked now, whoever sends the gnomes (a told gnome, the clan's hunt): Fenris but at his feet
 * standing or his free grips kneeling; the dragon mother once the colony's ally and her baby given back (lav_175:
 * set_diplomacy 0 7 ally, is_attackable). None: it can.
 */
export function attackRefusal(s: State, beast: { kind: string; mama?: boolean; given?: true; side?: "own" | "neutral" }): string | null {
  if (beast.kind === "Fenris" || beast.kind === "FenrisFuss") return fenrisRefusal(s);
  // (Of the giant elf only her wings: set_hoverable 0 on her, 1 on them; finale.ts.)
  if (beast.kind === "Riesenelfe") return "Only her wings can be struck.";
  if (friendOfColony(s, beast)) return "A friend of the colony.";
  return null;
}

/** A creature on the colony's side: the dragon mother once its ally, her baby given back, the Introduction's dummy of
 * the colony's own (Trigger_Tutorial `set_owner $puppet2 0`, 2040m). The screen never offers one as a foe either. */
export function friendOfColony(s: State, beast: { kind: string; mama?: boolean; given?: true; side?: "own" | "neutral" }): boolean {
  return (beast.kind === "Drache" && !!beast.mama && s.story.lava?.mother === "ally") || !!beast.given || beast.side === "own";
}

/** The job a gnome sent at a creature gets (told, or hunting it for the clan): at Fenris his order, else a fight. */
export function attackOrder(s: State, g: Gnome, beast: { id: number; kind: string }, told: boolean): { j: "grip"; t: number } | { j: "fight"; creature: number; told?: true } | null {
  if (beast.kind === "Fenris" || beast.kind === "FenrisFuss") return fenrisOrder(s, g);
  return told ? { j: "fight", creature: beast.id, told: true } : { j: "fight", creature: beast.id };
}

/** Within reach to jump onto him (walk_near_item 2.0). */
export function nearFenris(s: State, i: number): boolean {
  const h = hallOf(s);
  return !!h && Math.floor(i / s.w) === Math.floor(h.y - 0.01) && Math.abs((i % s.w) + 0.5 - h.x) <= 2;
}

/** Onto him (Fenris_greifen add_guest): the first free grip is its; its weapon and shield put away (change_weapon_
 * finish_in), held there, out of the player's hands (set_selectable 0, set_activegameplay 0). */
export function takeGrip(s: State, g: Gnome): boolean {
  const h = hallOf(s);
  const k = h?.grips?.indexOf(0) ?? -1;
  if (!h || k < 0 || h.mode !== "knee") return false;
  h.grips![k] = g.id;
  if (g.weapon) {
    if (!g.inv.some((x) => x.kind === g.weapon)) {
      if (g.inv.length < invSlots(g.inv)) g.inv.push({ id: s.nextId++, kind: g.weapon, owner: g.owner });
      else addItem(s, g.weapon, g.at, g.dx, g.owner);
    }
    g.weapon = null;
  }
  g.shield = null;
  g.swing = undefined;
  g.onFenris = k;
  g.at = tileOf(s, h.x, h.y);
  g.path = [];
  g.job = null;
  g.busy = 0;
  return true;
}

/** A thing of the hall where its template puts it: the thing, and its switch at the place a gnome works it from. */
export function placeHallThing(s: State, L: Lava, o: { cls: string; x: number; y: number; z: number; rot: number; tilt?: number[] }) {
  const sw = s.nextId++;
  const t: Thing = { sw, cls: o.cls, x: o.x, y: o.y, z: o.z, rot: o.rot, ...(o.tilt?.length === 2 ? { tilt: [o.tilt[0], o.tilt[1]] as [number, number] } : {}) };
  (L.things ??= []).push(t);
  // (The jug: 0.6 left of it and 1.5 under it; the plug and the toy: their own place, or the rim nearest.)
  const [wx, wy] = o.cls === "Fenris_Krug" ? [o.x + FENRIS.jug.dx, o.y + FENRIS.jug.dy] : [o.x, o.y];
  const spot = spotNear(s, wx, wy);
  (s.switches ??= []).push({ id: sw, cls: o.cls, at: spot, dx: Math.min(0.9, Math.max(0.1, spot === tileOf(s, wx, wy) ? wx - Math.floor(wx) : (spot % s.w) < wx ? 0.9 : 0.1)), z: o.z, on: false, hall: true });
}

/** The hall's things and its lord as the view wants them: whether a creature is drawn by the hall (Fenris), his feet
 * not at all. */
export const hallDrawn = (kind: string) => kind === "Fenris" || kind === "FenrisFuss";

