// The campaign's end, on the surface (Scripts/sequences/Oberwelt, Trigger_Urwald.tcl Trigger_Riesenelfe_460a,
// characters/riesenelfe.tcl, Trigger_Lava.tcl Trigger_Extro_470 and Trigger_Walhalla, Trigger_Schwefel.tcl
// Trigger_Abspann). The whole colony through the dimension gate (fenris.ts journeyCheck), the map is wiped and the giant
// elf's castle in the clouds stamped over it (story.tcl newsticker_spec Ueber_3: reset_map from the map's offset on,
// unq_ende at the offset + 16, 16; no fog above the offset + 150, no daylight anywhere: set_light_begin 0).
// Trigger_Riesenelfe_460a, a tenth of a second on, stands the gate at Info_Pos_Uebergang_Endkampf and plays
// riesenelfe_460a; after it the gnomes come out of the gate (five round the trigger, the rest round the gate) and the
// giant elf hangs ten over the trigger. A second on she flies her round of waypoints and sweeps lightning over her
// targets; of her only her four wings can be struck (ElfenFluegelA..D: 1.0 hit points each, struck from as far as 6).
// All four broken, she falls (Trigger_Extro_470 at her twentieth waypoint: extro_470); after it the map is wiped again
// and Valhalla stamped (unq_ende_seq, unq_menue under it), no gnome left in it. Trigger_Walhalla plays unq_ende (Odin,
// and the colony's end), then Trigger_Abspann the closing (st019_end_2), and the game is won (`gui_new_game 1`: the
// original goes back to its main menu).
// And the other end, the game over (story.tcl GameOver, Trigger_Urwald.tcl Trigger_GameOver, sequences/Oberwelt
// gameover.tcl): the colony gone, the map is wiped and the place of death stamped, whose scene ends the game, lost.
import { SKY_BEGIN, TICKS_PER_S } from "./data.ts";
import { stampPiece } from "./grow.ts";
import { type Creature, type Event, type Gnome, type State, addCreature, at, burn, random, sceneOn, wound } from "./state.ts";
import { grounded } from "./world.ts";
import { TILE } from "../world/level.ts";
import type { CatPiece } from "../world/growth.ts";

type Trigger = State["story"]["triggers"][number];
type Pos = [number, number];
/** A place in the air: across, the feet's row (row + 0.5), and the depth (the template's z: 0 the back, 15 the front). */
type Pos3 = [number, number, number];

/** What the end keeps (Story.finale). Places are in the rules' tiles: x across, y a standing thing's feet (row + 0.5). */
export interface Finale {
  /** arena: the colony in the gate until riesenelfe_460a is over; fight: the giant elf's; fallen: she is beaten
   * (extro_470); valhalla: the map is Valhalla's (unq_ende, then the closing). */
  stage: "arena" | "fight" | "fallen" | "valhalla";
  /** The colony through the gate (the gate's inventory: Dimensionstor get_gnomes), until 460a lets them out. */
  waiting?: Gnome[];
  /** The gate where it stands at the end (Info_Pos_Uebergang_Endkampf; deactivated: nobody goes through it again). */
  gate?: { x: number; y: number; z: number };
  /** Her waypoints and targets (Info_Riesenelfe_Waypoint `wp`, Info_Riesenelfe_Target `target`) by number. */
  wps: Record<number, Pos3>;
  targets: Record<number, Pos3>;
  elf?: Elf;
}

/** The giant elf (Riesenelfe): her creature, her wings' creatures (a..d; 0 once broken), where in her round she is and
 * what she does. */
export interface Elf {
  id: number;
  wings: number[];
  /** Her round starts (evt_timer0, a second after she is made). */
  wake: number;
  act: number;
  do: ElfDo;
}
/** flyto (lore at 3 a second); waittime; laser_spreadfire: blitze_start, then a ray every 0.09 s from `from` on by
 * `step`, `n` of them, then blitze_end (`t0`: the tick its start began; `hit`: the gnomes struck this sweep; `z`: the
 * target's depth, where the bolts strike). */
export type ElfDo =
  | { k: "rest" }
  | { k: "fly"; to: Pos3 }
  | { k: "wait"; until: number }
  | { k: "fire"; t0: number; from: Pos; step: Pos; n: number; done: number; hit: number[]; z?: number };

export const FINALE = {
  /** The castle's corner from the map's offset (story.tcl newsticker_spec Ueber_3: MapTemplateSet ofs + 16, 16), no fog
   * over the rows above the offset + 150, the sky's light nowhere (set_light_begin 0). Valhalla's two (Trigger_Extro_470:
   * unq_ende_seq at 16, 16; unq_menue at 16, 166), daylight and no fog everywhere (Trigger_Walhalla: 2000, 2000). */
  castle: { at: [16, 16] as Pos, fow: 150, light: 0 },
  valhalla: { at: [16, 16] as Pos, menu: [16, 166] as Pos, fow: 2000, light: 2000 },
  /** Rows of blank rock kept round what was stamped (reset_map leaves the rest of the map rock: stone, undiggable). */
  margin: 16,
  /** Trigger_Riesenelfe_460a (evt_timer0 0.1 s); after its scene the first five round it, the rest round the gate, each
   * the free place nearest within 4 (get_place -rect -4 -4 4 4 -nearpos); the elf 10 over it. */
  first: 5,
  round: 4,
  elfUp: 10,
  /** The giant elf (riesenelfe.tcl): her round a second after she is made; she flies at 3 a second (lore -waypoints
   * speed 3), her wings with her at their places (a, b the upper: ∓5, −10.3, 0; c, d the lower: ∓5, −2, −2). */
  wake: 1,
  speed: 3,
  wings: [[-5, -10.3, 0], [5, -10.3, 0], [-5, -2, -2], [5, -2, -2]] as Pos3[],
  /** The depth the gnomes fight at on the castle's floor (its trigger 8.82, the gate 10.8, its barrels 5 to 7): a wing
   * is in reach in all three (genericfight.tcl fight_doapproach: vector_dist3d), and she passes behind the castle (her
   * waypoints 15 to 18 at −10 and −20) out of every reach. */
  walkZ: 8,
  /** Her lightning (state spreadfire): blitze_start 0.9 s, a ray every 0.09 s, blitze_end 0.5 s; every fifth ray the
   * gnomes within 2 of it (an unseen one too: `-cloaked 1`) fall, burn and lose 0.1 to 0.2, each once a sweep. */
  fire: { start: 0.9, ray: 0.09, end: 0.5, every: 5, box: 2, hurt: [0.1, 0.2] as Pos },
  /** A wing is struck from as far as its class_fightdist (6), a shot from as far as the weapon carries. */
  reach: 6,
  /** Trigger_Extro_470 (0.1 s), Trigger_Walhalla (2 s), Trigger_Abspann (5 s; at 26, 180.5 from the map's offset). */
  extro: 0.1,
  walhalla: 2,
  closing: { after: 5, at: [26, 180.5] as Pos },
};

/** Her round (riesenelfe.tcl obj_init actionlist), over and over: fly to a waypoint, wait, or sweep a target (its
 * number, the sweep's start and end across it, its rays). */
export const ROUND: (["fly", number] | ["wait", number] | ["fire", number, number, number, number])[] = [
  ["fly", 0], ["fly", 1], ["wait", 2], ["fire", 2, 3, -5, 30], ["wait", 2], ["fly", 3], ["fly", 7], ["wait", 2], ["fire", 1, 3, -5, 30], ["wait", 2],
  ["fly", 6], ["fly", 9], ["fly", 10], ["fly", 11], ["wait", 2], ["fire", 5, 3, -5, 30], ["wait", 2], ["fire", 6, -3, 5, 30], ["fly", 15], ["fly", 16],
  ["fly", 0], ["fly", 2], ["wait", 2], ["fire", 4, -3, 5, 30], ["wait", 2], ["fly", 3], ["fly", 8], ["fire", 3, -3, 5, 30], ["fly", 5], ["fly", 12],
  ["fly", 13], ["fly", 14], ["wait", 2], ["fire", 8, -3, 5, 30], ["wait", 2], ["fire", 7, 3, -5, 30], ["wait", 2], ["fly", 18], ["fly", 16], ["fly", 0],
];

/** The wings' classes, a to d. */
export const WINGS = ["ElfenFluegelA", "ElfenFluegelB", "ElfenFluegelC", "ElfenFluegelD"] as const;
export const isWing = (kind: string) => (WINGS as readonly string[]).includes(kind);

const T = (seconds: number) => Math.max(1, Math.round(seconds * TICKS_PER_S));
const play = (s: State, seq: string, tile: number, dx?: number): Extract<Event, { e: "story" }> => {
  s.story.played.push(seq);
  return { e: "story", seq, quest: null, at: tile, ...(dx !== undefined ? { dx } : {}), seat: 0, uses: [`story:${seq}`] };
};
const happen = (s: State, e: string) => void ((s.story.events ??= []).includes(e) || s.story.events!.push(e));
/** A trigger's place (the rules' tiles: its tile's column + where in it, its row's feet). */
const placeOf = (s: State, t: Trigger): Pos => [(t.at % s.w) + (t.dx ?? 0.5), Math.floor(t.at / s.w) + 0.5];
/** The tile a place lies in. */
const tileAt = (s: State, x: number, y: number) => at(s, Math.max(0, Math.min(s.w - 1, Math.floor(x))), Math.max(0, Math.min(s.h - 1, Math.floor(y))));
const feetOf = (s: State, g: Gnome): Pos => [(g.at % s.w) + g.dx, Math.floor(g.at / s.w) + 0.5];

// ---- the map wiped ---------------------------------------------------------------------------------------------------

/**
 * reset_map from the map's offset on (the engine: everything in it gone, its tiles blank rock, undiggable), then the
 * end's templates stamped over it (MapTemplateSet), the fog and the light set. The new world is a window round the
 * stamps (with a margin of that rock); everything of the old one is gone but the players, the story and the gnomes the
 * caller keeps.
 */
function wipe(s: State, pieces: [CatPiece, Pos][], era: number, fow: number, light: number): Event[] {
  const off = s.growth?.off ?? s.level.y0;
  const M = FINALE.margin;
  const placed = pieces.map(([p, [dx, dy]]) => [p, 0 + dx, off + dy] as const);
  const w = Math.max(...placed.map(([p, x]) => x + p.w)) + M;
  const h = Math.max(...placed.map(([p, , y]) => y + p.h)) - off + M;
  s.level = { x0: 0, y0: off, w, h, source: "files", stamps: [], era, light: off + light, fow: off + fow };
  s.w = w;
  s.h = h;
  s.tiles = new Array(w * h).fill(TILE.GRANITE);
  s.floor = new Array(w * h).fill(8);
  s.ladders = [];
  s.gnomes = [];
  s.items = [];
  s.mushrooms = [];
  s.creatures = [];
  s.buildings = [];
  s.barrels = [];
  s.torches = [];
  s.deep = [];
  s.wrecks = [];
  for (const k of ["boulders", "switches", "doors", "wild", "flat", "tight", "elevators", "lore", "water", "packed", "depth", "scenery", "dress", "growth"] as const) delete s[k];
  // The story's places and things of the old world; what was played, the quests and the events stay.
  const st = s.story;
  st.triggers = [];
  for (const k of ["waiting", "actors", "wipes", "infos", "fairies", "vents", "gate", "move", "krake", "dragon", "bridge", "cup", "crystal", "lava", "pump", "pistons", "lifts", "fog", "music"] as const) delete st[k];
  for (const pl of [...s.players, ...s.clans]) {
    pl.marks = [];
    delete pl.caves;
    delete pl.caveStamps;
    delete pl.fog;
    delete pl.memo;
  }
  return placed.flatMap(([p, x, y]) => stampPiece(s, p, x, y));
}

/** The end's pieces from the catalog, by name. */
const endPiece = (s: State, name: string) => s.catalog?.end?.find((p) => p.n === name);

/** Whether the owner's files have the end (the catalog's three templates): else the lava world's end wins the game. */
export const hasEnd = (s: State) => !!endPiece(s, "unq_ende") && !!endPiece(s, "unq_ende_seq");

/**
 * newsticker_spec Ueber_3 (the gate's `alleweg`, a second after the last of the colony went through): the gate taken
 * out of the world with the colony in it, the map wiped and the castle stamped.
 */
export function finaleBegin(s: State, waiting: Gnome[] = [...(s.story.lava?.gate?.through ?? [])]): Event[] {
  happen(s, "Uebergang_Lava_Ende");
  const fin: Finale = { stage: "arena", waiting, wps: {}, targets: {} };
  s.story.finale = fin;
  return wipe(s, [[endPiece(s, "unq_ende")!, FINALE.castle.at]], 1, FINALE.castle.fow, FINALE.castle.light);
}

/**
 * A look at the end in the real game (scenario "end", or "end:valhalla"; #play?quick&scenario=end, for players and
 * agents): the colony through the dimension gate at once and the castle stamped (her scene, then the giant fairy and
 * her fight); with "valhalla" she is beaten already (extro_470, then Valhalla, Odin and the closing). Without the
 * owner's end templates nothing changes.
 */
export function endScenario(s: State, what: string) {
  if (!hasEnd(s)) return;
  finaleBegin(s, s.gnomes.filter((g) => g.owner === 0));
  if (what !== "valhalla") return;
  const fin = s.story.finale!;
  fin.stage = "fallen";
  happen(s, "Riesenelfe_besiegt");
  const p = fin.wps[19] ?? [s.w / 2, s.h / 2, FINALE.walkZ];
  s.story.triggers = s.story.triggers.filter((t) => t.kind !== "Trigger_Riesenelfe_460a");
  s.story.triggers.push({ kind: "Trigger_Extro_470", at: tileAt(s, p[0], p[1]), dx: p[0] - Math.floor(p[0]) });
}

/**
 * The end's markers as the castle's template places them (state.ts placeObjects): her waypoints and targets by number,
 * the gate's place. False: not one of them.
 */
export function placeFinale(s: State, o: { cls: string; x: number; y: number; z?: number; wp?: number; target?: string }): boolean {
  const fin = s.story.finale;
  if (!fin) return false;
  // (Objects come in the level's coordinates: a standing thing's feet are its y less a half.)
  const p: Pos3 = [o.x, o.y - 0.5, o.z ?? FINALE.walkZ];
  if (o.cls === "Info_Riesenelfe_Waypoint" && o.wp !== undefined) fin.wps[o.wp] = p;
  else if (o.cls === "Info_Riesenelfe_Target" && o.target !== undefined) fin.targets[Number(o.target)] = p;
  else if (o.cls === "Info_Pos_Uebergang_Endkampf") fin.gate = { x: p[0], y: p[1], z: o.z ?? 10.8 };
  else return false;
  return true;
}

// ---- the triggers ------------------------------------------------------------------------------------------------------

/** The end's triggers (rules.ts storyTrigger): true when the trigger was one of them. */
export function finaleTrigger(s: State, t: Trigger, ev: Event[]): boolean {
  const fin = s.story.finale;
  if (!fin || !t.kind.startsWith("Trigger_") || !["Trigger_Riesenelfe_460a", "Trigger_Extro_470", "Trigger_Walhalla", "Trigger_Abspann"].includes(t.kind)) return false;
  // (Each looks once, its time after it was made: the template's timer_event, the elf's own trigger's.)
  if (t.next === undefined) return (t.next = s.tick + T(t.kind === "Trigger_Riesenelfe_460a" ? 0.1 : t.kind === "Trigger_Extro_470" ? FINALE.extro : t.kind === "Trigger_Walhalla" ? FINALE.walhalla : FINALE.closing.after)), true;
  if (s.tick < t.next) return true;
  const seq = { Trigger_Riesenelfe_460a: "riesenelfe_460a", Trigger_Extro_470: "extro_470", Trigger_Walhalla: "unq_ende", Trigger_Abspann: "st019_end_2" }[t.kind as "Trigger_Abspann"];
  if (t.n === undefined) {
    // Its scene (sequencer_activate); what comes after it (obj_exit) once the scene is over: played through or
    // clicked away on the screen (which holds the game while it plays), or gone by itself where no screen took it.
    t.n = 1;
    if (t.kind === "Trigger_Riesenelfe_460a") happen(s, "Riesenelfe_460a");
    ev.push(play(s, seq, t.at, t.dx));
    return true;
  }
  if (sceneOn(s, seq)) return true;
  s.story.triggers = s.story.triggers.filter((x) => x !== t);
  if (t.kind === "Trigger_Riesenelfe_460a") arrive(s, fin, t, ev);
  else if (t.kind === "Trigger_Extro_470") ev.push(...toValhalla(s, fin));
  else if (t.kind === "Trigger_Walhalla") {
    // obj_exit: Trigger_Abspann at 26, 180.5 from the map's offset (Valhalla's window starts there: its corner grid
    // half a tile left of and above the tiles, as a template's objects).
    const [cx, cy] = FINALE.closing.at;
    const x = cx - s.level.x0 + 0.5;
    s.story.triggers.push({ kind: "Trigger_Abspann", at: tileAt(s, x, cy), dx: x - Math.floor(x) });
  } else if (t.kind === "Trigger_Abspann") {
    // obj_exit: gui_new_game 1, the main menu: the campaign is over, won.
    s.winners = [0];
    ev.push({ e: "won", winners: [0] });
  }
  return true;
}

/**
 * Trigger_Riesenelfe_460a obj_exit: the gate at its marker, the colony out of it (the first five round the trigger,
 * the rest round the gate, each at the free place nearest within 4), the giant elf ten over the trigger.
 */
function arrive(s: State, fin: Finale, t: Trigger, ev: Event[]) {
  const [tx, ty] = placeOf(s, t);
  const gate = fin.gate ?? { x: tx, y: ty, z: 10.8 };
  const taken = new Set<number>();
  (fin.waiting ?? []).forEach((g, k) => {
    const [cx, cy] = k < FINALE.first ? [tx, ty] : [gate.x, gate.y];
    const tile = freePlace(s, cx, cy, taken) ?? tileAt(s, gate.x, gate.y);
    taken.add(tile);
    Object.assign(g, { at: tile, dx: 0.5, path: [], step: 0, job: null, busy: 0, wait: null, moving: false, riding: false });
    for (const k of ["falls", "trapped", "fill", "spare", "lane", "camp", "shun", "pivot", "onFenris", "what"] as const) delete (g as Partial<Gnome>)[k];
    s.gnomes.push(g);
  });
  delete fin.waiting;
  // new Riesenelfe at the trigger + {0 −10 0}; her wings and her round a second on (evt_timer0).
  const elf = addCreature(s, "Riesenelfe", tileAt(s, tx, ty - FINALE.elfUp), 0.5);
  elf.fly = { x: tx, y: ty - FINALE.elfUp, z: t.z ?? FINALE.walkZ };
  syncTile(s, elf);
  fin.elf = { id: elf.id, wings: [], wake: s.tick + T(FINALE.wake), act: 0, do: { k: "rest" } };
  fin.stage = "fight";
  happen(s, "Riesenelfe_erschienen");
  ev.push({ e: "grew", name: "Riesenelfe", x: Math.floor(tx) + s.level.x0, y: Math.floor(ty) + s.level.y0, seat: 0 });
}

/** get_place -center -rect -4 -4 4 4 -nearpos: the free place a gnome may stand on nearest the point, within 4. */
function freePlace(s: State, x: number, y: number, taken: Set<number>): number | null {
  let best: number | null = null;
  let bestD = Infinity;
  const R = FINALE.round;
  for (let dy = -R; dy <= R; dy++)
    for (let dx = -R; dx <= R; dx++) {
      const cx = Math.floor(x) + dx;
      const cy = Math.floor(y) + dy;
      if (cx < 0 || cy < 0 || cx >= s.w || cy >= s.h) continue;
      const i = at(s, cx, cy);
      if (s.tiles[i] !== TILE.OPEN || taken.has(i) || !grounded(s, i)) continue;
      const d = Math.hypot(cx + 0.5 - x, cy + 0.5 - y);
      if (d < bestD) (bestD = d), (best = i);
    }
  return best;
}

/** Trigger_Extro_470 obj_exit: GameOver no more (no gnome is left in a moment), the map wiped, Valhalla stamped. */
function toValhalla(s: State, fin: Finale): Event[] {
  fin.stage = "valhalla";
  delete fin.elf;
  const V = FINALE.valhalla;
  return wipe(s, [[endPiece(s, "unq_ende_seq")!, V.at], ...(endPiece(s, "unq_menue") ? [[endPiece(s, "unq_menue")!, V.menu] as [CatPiece, Pos]] : [])], 2, V.fow, V.light);
}

// ---- the game over -----------------------------------------------------------------------------------------------------

/**
 * story.tcl GameOver. The story manager's idle round looks every 3.5 s (CheckCnt over 6 of its 0.5 s rounds) whether
 * the colony is gone: no Zwerg or Baby of the player's, a hidden one counted (obj_query -cloaked 1; rules.ts `away`).
 * Then the 100 by 100 from the map's offset is wiped (reset_map) and the place of death stamped at the offset + 16, 16
 * (unq_tod: a campfire, skeletons and stones, a gnome of the player's by the fire, Trigger_GameOver); the story manager
 * stands at the square's middle with a fog of war of 50 by 50 (set_fogofwar -50 -50): no fog over it. The sky's light
 * stays as it was (no set_light_begin), and the check is off from then on (state_trigger disabled). A second after its
 * trigger is made it plays gameover for the gnome within 6 (Trigger_GameOver); after the scene the original goes back
 * to its main menu (gameover.tcl `+gui_new_game 1`): nobody wins. The end's fight is no time for it (the gate holds the
 * colony; Trigger_Lava.tcl Trigger_Extro_470 turns it off: rules.ts `away`).
 */
export const GAMEOVER = { at: [16, 16] as Pos, fow: 100, era: 3, every: 3.5, after: 1, range: 6, dead: { clip: "fallen_end_tot", from: 10, rot: 4.4, eyes: 9 } };

/** Whether the owner's files have the place of death: else a colony gone ends the game at once. */
export const hasGameOver = (s: State) => !!endPiece(s, "unq_tod");

/**
 * The game over begins: the map wiped and the place of death stamped. Its gnome and its standing campfire are the
 * player's own (state.ts placeObjects: a later piece's owner 0), so the campfire burns and lights the place until the
 * scene puts it out.
 */
export function gameOver(s: State): Event[] {
  const off = s.growth?.off ?? s.level.y0;
  const light = (s.level.light ?? SKY_BEGIN) - off;
  s.story.over = s.tick;
  delete s.story.finale;
  return wipe(s, [[endPiece(s, "unq_tod")!, GAMEOVER.at]], GAMEOVER.era, GAMEOVER.fow, light);
}

/**
 * Trigger_GameOver (rules.ts storyTrigger): a second after it is made (evt_timer0) it waits for a gnome within 6 (trigger
 * set_target_class Zwerg, set_target_range 6, any owner's) and plays gameover with it, the one lying dead by the fire
 * (sequencer_activate: actor 0). It lies there out of play from then on, as the scene leaves it (gameover.tcl: `set_roty
 * [Actor 0] 4.4`, `set_anim [Actor 0] mann.fallen_end_tot 10 0` held at its tenth frame, `sq_actor express 0 bad_sleep`
 * with its eyes shut, `set_hoverable [Actor 0] 0`): the world under the end's panel shows it dead, not stood up again,
 * where the original went on to its main menu. Once the scene is over, played through or clicked away, the game is
 * over and nobody won. True when the trigger was this one.
 */
export function gameOverTrigger(s: State, t: Trigger, ev: Event[]): boolean {
  if (t.kind !== "Trigger_GameOver") return false;
  if (t.next === undefined) return (t.next = s.tick + T(GAMEOVER.after)), true;
  if (s.tick < t.next) return true;
  if (t.n === undefined) {
    const [tx, ty] = placeOf(s, t);
    const g = s.gnomes.find((x) => {
      if (x.baby) return false;
      const [gx, gy] = feetOf(s, x);
      return Math.hypot(gx - tx, gy - ty) <= GAMEOVER.range;
    });
    if (!g) return true;
    t.n = 1;
    ev.push({ ...play(s, "gameover", t.at, t.dx), gnome: g.id });
    g.out = { ...GAMEOVER.dead };
    return true;
  }
  if (sceneOn(s, "gameover")) return true;
  s.story.triggers = s.story.triggers.filter((x) => x !== t);
  s.winners = [];
  ev.push({ e: "won", winners: [] });
  return true;
}

// ---- the giant elf -----------------------------------------------------------------------------------------------------

/** A flyer's tile and dx from its place. */
function syncTile(s: State, c: Creature) {
  const f = c.fly!;
  c.at = tileAt(s, f.x, f.y);
  c.dx = Math.min(0.99, Math.max(0.01, f.x - Math.floor(f.x)));
}

/** One tick of the end: the giant elf's round, her wings with her. */
export function finaleTick(s: State, ev: Event[]) {
  const fin = s.story.finale;
  const E = fin?.elf;
  if (!fin || fin.stage !== "fight" || !E) return;
  const elf = s.creatures.find((c) => c.id === E.id);
  if (!elf?.fly) return;
  if (s.tick < E.wake) return;
  // evt_timer0: her four wings made at their places (owner −1: anyone's to strike), her round begun.
  if (!E.wings.length) {
    E.wings = WINGS.map((kind, k) => {
      const w = addCreature(s, kind, elf.at, 0.5);
      const [dx, dy, dz] = FINALE.wings[k];
      w.fly = { x: elf.fly!.x + dx, y: elf.fly!.y + dy, z: elf.fly!.z + dz };
      syncTile(s, w);
      return w.id;
    });
    E.do = next(s, fin, E);
  }
  const d = E.do;
  if (d.k === "fly") {
    // (lore: straight at the waypoint, in all three, at her speed.)
    const f = elf.fly;
    const step = FINALE.speed / TICKS_PER_S;
    const dist = Math.hypot(d.to[0] - f.x, d.to[1] - f.y, d.to[2] - f.z);
    if (d.to[0] !== f.x) elf.face = d.to[0] > f.x ? 1 : -1;
    if (dist <= step) [f.x, f.y, f.z] = d.to;
    else (f.x += ((d.to[0] - f.x) / dist) * step), (f.y += ((d.to[1] - f.y) / dist) * step), (f.z += ((d.to[2] - f.z) / dist) * step);
    if (dist <= step) E.do = next(s, fin, E);
  } else if (d.k === "wait") {
    if (s.tick >= d.until) E.do = next(s, fin, E);
  } else if (d.k === "fire") fire(s, E, d, ev);
  else E.do = next(s, fin, E);
  syncTile(s, elf);
  E.wings.forEach((id, k) => {
    const w = id ? s.creatures.find((c) => c.id === id) : undefined;
    if (!w?.fly) return;
    const [dx, dy, dz] = FINALE.wings[k];
    Object.assign(w.fly, { x: elf.fly!.x + dx, y: elf.fly!.y + dy, z: elf.fly!.z + dz });
    syncTile(s, w);
  });
}

/** state moving: her next action from her round. */
function next(s: State, fin: Finale, E: Elf): ElfDo {
  for (let tries = 0; tries < ROUND.length; tries++) {
    const a = ROUND[E.act];
    E.act = (E.act + 1) % ROUND.length;
    if (a[0] === "fly") {
      // (flytowaypoint: one the template hasn't is passed over.)
      const p = fin.wps[a[1]];
      if (p) return { k: "fly", to: [p[0], p[1], p[2]] };
    } else if (a[0] === "wait") return { k: "wait", until: s.tick + T(a[1]) };
    else {
      const p = fin.targets[a[1]];
      if (!p) continue;
      const [, , from, to, n] = a;
      return { k: "fire", t0: s.tick, from: [p[0] + from, p[1]], step: [(to - from) / n, 0], n, done: 0, hit: [], z: p[2] };
    }
  }
  return { k: "wait", until: s.tick + T(2) };
}

/** Where a sweep's ray falls, the k-th. */
export const rayAt = (d: Extract<ElfDo, { k: "fire" }>, k: number): Pos => [d.from[0] + d.step[0] * k, d.from[1] + d.step[1] * k];

/** laser_spreadfire, one tick: her start, the rays as their times come (every fifth striking), her end. */
function fire(s: State, E: Elf, d: Extract<ElfDo, { k: "fire" }>, ev: Event[]) {
  const F = FINALE.fire;
  const since = (s.tick - d.t0) / TICKS_PER_S - F.start;
  if (since < 0) return;
  const due = Math.min(d.n, Math.floor(since / F.ray) + 1);
  for (; d.done < due; d.done++) {
    if (d.done % F.every) continue;
    const [px, py] = rayAt(d, d.done);
    for (const g of s.gnomes) {
      if (g.hp <= 0 || d.hit.includes(g.id)) continue;
      const [gx, gy] = feetOf(s, g);
      if (Math.abs(gx - px) > F.box || Math.abs(gy - py) > F.box) continue;
      // fall, burn, add_attrib atr_Hitpoints −(0.1 to 0.2).
      d.hit.push(g.id);
      const took = wound(s, g, F.hurt[0] + random(s) * (F.hurt[1] - F.hurt[0]));
      burn(s, g);
      g.hit = 0;
      g.sleeping = false;
      ev.push({ e: "hit", by: E.id, target: g.id, damage: took });
    }
  }
  // blitze_end after the last ray, then on with her round.
  if (since >= d.n * F.ray + F.end) {
    const fin = s.story.finale!;
    E.do = next(s, fin, E);
  }
}

/**
 * report_wing_status: a wing struck (its hit points as they are now). Broken (under 0.01) it is gone; all four broken,
 * she is beaten: Trigger_Extro_470 at her twentieth waypoint, she is gone.
 */
export function wingStruck(s: State, c: Creature) {
  const fin = s.story.finale;
  const E = fin?.elf;
  if (!E || c.hp >= 0.01) return;
  E.wings = E.wings.map((id) => (id === c.id ? 0 : id));
  s.creatures = s.creatures.filter((x) => x !== c);
  if (E.wings.some((id) => id)) return;
  const elf = s.creatures.find((x) => x.id === E.id);
  const p = fin!.wps[19] ?? (elf?.fly ? [elf.fly.x, elf.fly.y, elf.fly.z] : [s.w / 2, s.h / 2, FINALE.walkZ]);
  s.creatures = s.creatures.filter((x) => x.id !== E.id);
  fin!.stage = "fallen";
  happen(s, "Riesenelfe_besiegt");
  const tile = tileAt(s, p[0], p[1]);
  s.story.triggers.push({ kind: "Trigger_Extro_470", at: tile, dx: p[0] - Math.floor(p[0]) });
}

/** Whether a gnome at this tile can strike or shoot a flyer (a wing): within the reach in all three (its class_fightdist
 * 6, or as far as its weapon shoots; the gnome at the castle floor's depth) and nothing solid between its head and the
 * flyer across the map. */
export function flyerInReach(s: State, from: number, c: Creature, range: number): boolean {
  const f = c.fly;
  if (!f) return false;
  const gx = (from % s.w) + 0.5;
  const gy = Math.floor(from / s.w);
  const r = Math.max(FINALE.reach, range);
  if (Math.hypot(f.x - gx, f.y - (gy + 0.5), f.z - FINALE.walkZ) > r) return false;
  // (The line from its head, half a tile over its feet' middle, to the flyer: every tile it passes open.)
  const n = Math.ceil(Math.hypot(f.x - gx, f.y - gy) * 2);
  for (let k = 1; k < n; k++) {
    const x = Math.floor(gx + ((f.x - gx) * k) / n);
    const y = Math.floor(gy + ((f.y - gy) * k) / n);
    if (x < 0 || y < 0 || x >= s.w || y >= s.h) continue;
    if (s.tiles[y * s.w + x] !== TILE.OPEN) return false;
  }
  return true;
}
