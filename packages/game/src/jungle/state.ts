// The jungle's state and the small helpers the rules, the brain and the scenes share.
import { setUpDoors } from "./doors.ts";
import { placeMetal } from "./metal.ts";
import { CRYSTAL_DRAWN, type Crystal, placeCrystal } from "./crystal.ts";
import { LAVA_DRAWN, type Lava, placeLava } from "./lava.ts";
import { type Finale, placeFinale } from "./finale.ts";
import { type Water, addSource } from "./water.ts";
import { type Lore, loreOf } from "./lore.ts";
import { type GameEvent, type GameSetup, type PlayerSetup, type Seat, nextRandom } from "@app/kit";
import { type Catalog, type Growth, markBands, newGrowth, recordStamp, stoneAt, stoneBands, unpackTiles } from "../world/growth.ts";
import { type Level, type LevelObject, TILE, generatedLevel } from "../world/level.ts";
import { type Mode, type Style, parseSkirmish, roomSeats, skirmishScenario, versusPlayers } from "../world/multi.ts";
import { SANDBOX, SANDBOX_DIGCOUNT, type SandboxWorld, parseSandbox, sandboxZone } from "../world/sandbox.ts";
import type { ClanAi } from "./clan.ts";
import { isLift, AGE, BLOWS, VERSUS, BOULDER, BOULDERS, BURN, type BoulderKind, BUILDINGS, type BuildingKind, CAVES, CLOCK, CREATURE, type CreatureKind, type FarmKind, type FillAct, type FunAct, type Hat, INVENT, INVENT_FRAMES, INVENT_PLANS, ITEMS, type DoorMode, BEDS, ENERGY, ENERGY_USE, type GuardMode, type ItemKind, STORE, type StoreKind, type ProductKind, MOOD, MUSHROOM, PRODUCTS, SKILLS, START_AGGRESSIVITY, START_NEEDS, type Skill, SPIDER, type SpiderWay, TICKS_PER_S, type TrapHow, TROLL_DOORS, PUPPETS, frontMost, isLadder, setupTicks } from "./data.ts";
import { objectMusic } from "./music.ts";
import type { Intro, IntroLook } from "./intro.ts";
import type { Prologue } from "./prologue.ts";

export interface Item {
  id: number;
  kind: ItemKind;
  /** The tile it lies on, and where across it (0..1). */
  at: number;
  dx: number;
  /** The gnome on its way to take it; HELD: held where it lies, nobody takes it. */
  claim: number;
  /** A hamster or caterpillar bred at this farm and still there: the view lets it move about in the farm (farm.tcl
   *  set_farmhamster; to the rules it lies where it is until a gnome takes it). */
  farm?: number;
  /** A box (Halbzeug_kiste): the building packed in it, and whose it is. */
  holds?: BuildingKind;
  owner?: Seat;
  /** On a store's shelf (lager.tcl store_item, set_instore): the store and its shelf place. Still found by everyone. */
  store?: number;
  slot?: number;
  /** A box told where to lie (placed in a tunnel, where its building can't stand: it goes down as a box): the tile. */
  to?: number;
  /** A dead gnome's cap (Zipfelmuetze set_parameters): whose it was, for its tombstone and, later, the temple. */
  cap?: Cap;
  /** A book's experience (Schatzbuch): the attribute and how much. */
  gain?: [string, number];
  /** How far back it lies, the original's depth (0 the back, 15 the front): where the level put it, or the barrel it
   * came out of stood; none: at the front, where gnomes put things down. */
  z?: number;
  /** Crystal ore that was a spider's shell (spinne.tcl: `new Kristallerz`, `set_anim $ore spinne.panzer_b`): drawn so. */
  shell?: true;
}

/**
 * A treasure barrel (misc_items.tcl Schatztonne): what lay in it in the level template (takeitems.tcl: the things
 * within 0.32 tiles of it), opened by a gnome's kick (evt_task_open_box), then the things come out one by one every
 * 0.2 s and are the opener's (release_nextitem); 5 s after the last it is gone.
 */
/** A switch (switcher.tcl, Schalter_*): a gnome sent to it flips it (switchup, switchnorm) and it does what its mode and
 * its doors say (doors.ts: once, toggle, held for a while). */
export interface Switch {
  id: number;
  cls: string;
  at: number;
  dx: number;
  name?: string;
  target?: string;
  on: boolean;
  /** How it works (switcher.tcl set_switchmode): stays down for good (once), flips both ways (toggle), springs back
   * after `hold` seconds (hold; a bare switch's own is a hold of none). Absent: toggle (a switch of a script of its
   * own: the lore levers, the lava buttons, the laser emitters; or a save from before 2026-12-03). */
  mode?: "once" | "toggle" | "hold";
  hold?: number;
  /** The door it opens on its press and shuts on its release (var1: the door that took it, doors.tcl); its target names
   * one too. */
  door?: number;
  /** What its press does instead (a `multi` list or a cmd's find_door calls; a script's own wiring, as the tournament's
   * brewery lever): doors by name or id opened (for `time` seconds, else for good) or shut. */
  ops?: ["open" | "close", string | number, number?][];
  /** The scene its first press plays instead (fcmd: an instant trigger's). */
  first?: string;
  /** It works only out of the water, then stays down (Tit_heck's button's cmd). */
  dry?: true;
  /** When it springs back (a held one: the tick). */
  back?: number;
  /** The template's depth, where it isn't the wall's (the rail cave's levers stand at the rails). */
  z?: number;
  /** The gnome that flipped it last. */
  by?: number;
  /** A laser emitter's turn (Lorelei.tcl Laseremitter rotationstep: eight steps round, 0 points at the collector). */
  step?: number;
  /** A thing of the lava world a gnome works by its objaction (fenris.ts hallPlan: Fenris's jug, the bath's plug, the
   * squeaky toy, the dimension gate, the anvil): drawn by the lava world, never as a switch. */
  hall?: true;
}

/** A door (doors.tcl, tuerundtor.tcl: prison bars, the trolls' and the fairies' doors), open or shut by its switch. Bars
 * don't stop a walk in the original (influence_pf 0); the other doors don't stop one here yet. */
/** An elevator (transport.tcl Aufzug, data.ts ELEVATOR): its drive's tile, its track down the shaft below to `bottom`
 * (a row), its cabin's row (fractional), the gnome riding it or fetching it. */
export interface Elevator {
  id: number;
  at: number;
  owner: number;
  bottom: number;
  cab: number;
  rider: number | null;
  /** A crystal elevator's (Kristallaufzug: set_elevatorproperties 1000 0 100.0 100.0 1): the cabin is there at once. */
  beam?: true;
  /** A steam elevator's (Dampfaufzug): the accelerating cabin (ELEVATOR.steam). */
  fast?: true;
  /** A steam cabin's speed (tiles a second, down positive), and how far past its rider's tile it already is. */
  v?: number;
  over?: number;
  /** The drive a colony set up (a building of kind Aufzug): gone with it. */
  building?: number;
}

export interface Door {
  id: number;
  cls: string;
  at: number;
  dx: number;
  z: number;
  rot: number;
  name?: string;
  open: boolean;
  /** A trolls' door's life (TROLL_DOORS; genericprod.tcl: a protection's hitpoints, 1 as a healthy gnome's), smashed at
   * none (destroy: its zerstoert or kaputt, no door logic any more). */
  hp?: number;
  broken?: boolean;
  /** The way it last opened (doors.tcl oeffnen: `a` when who opened it, the switch, the trigger, stood to its right,
   * else `b`), which picks its clips (opena / openb, closea / closeb: a barracks door swings the other way, a crystal
   * door opens its other leaf). */
  side?: "a" | "b";
  /** Opened for a while (doors.tcl oeffnen with a time: a lava door a gnome opened, Tuer_LavaK oeffnen ... 3; the
   * tournament's door behind the brewery): the tick it shuts itself. */
  until?: number;
}

/**
 * A boulder (rohstoffe.tcl Steinbrocken, items/calls/brocken.tcl): a big rock lying about that a gnome knocks stones
 * out of with its pickaxe, one at a time, until none is left (`content`, 30 unless the level says otherwise); it
 * shrinks as it empties.
 */
export interface Boulder {
  id: number;
  at: number;
  dx: number;
  /** How far back it lies, the template's z (0 the back, 15 the front). */
  z?: number;
  content: number;
  /** What it is made of when not stone (data.ts BOULDERS). */
  gives?: BoulderKind;
  /** The gnome at it (mine: lock_item): one at a time. */
  claim: number;
}

export interface Barrel {
  id: number;
  /** A treasure chest (misc_items.tcl Schatzkiste: goldkiste, opened as a barrel) rather than a barrel; or a dead
   * spider (spinne.tcl Spinne_tot: kicked, release_content, it falls apart into its crystal shell, data.ts SPIDER). */
  kind?: "Schatzkiste" | "Spinne_tot";
  /** The template's owner when it names one (6: a riddle's barrel, Trigger_wusch looks for it). */
  owner?: number;
  at: number;
  dx: number;
  /** How far back it stands, the template's z (0 deep at the back, 15 the front; the view's depth). */
  z?: number;
  /** What is in it; a thing that is one already keeps its id when it comes out (CounterDiggles' guns: versus.ts). */
  contents: { kind: ItemKind; holds?: BuildingKind; gain?: [string, number]; shell?: true; id?: number }[];
  /** Ticks since it was opened; -1 while closed. */
  open: number;
  /** The tick a dead spider's body falls apart by itself (Spinne_tot's init erz: data.ts SPIDER.apart). */
  apart?: number;
  opener: Seat;
  /** Ticks since the last thing came out. */
  emptied?: number;
}

/** The one gain a book holds, of the template's choices (Editor_Set_Info's irandom), fixed by where it lies. */
function pickGain(gains: [string, number][], x: number, y: number): [string, number] {
  return gains[Math.abs(Math.floor(x * 7 + y * 13)) % gains.length];
}

/** Who a cap belonged to (z_events.tcl at a death: Zipfelmuetze set_parameters gender name worktime expmax attribs age
 * clan): for its tombstone and the temple, which brings that gnome back (z_methods.tcl ressurection). */
export interface Cap {
  name: string;
  female: boolean;
  /** Its experience and how far it could ever learn (`Max`). */
  xp: Partial<Record<string, number>>;
  shift?: { start: number; len: number };
  /** Its age at its death, in ticks. */
  age?: number;
  owner?: Seat;
  look?: { cloth: string; hair: number };
  /** When it is gone (muetzen.tcl evt_timer_destruction: an hour after the death; held then, ten minutes on). */
  until?: number;
}
/** A dead gnome's cap lasts an hour, and ten minutes more each time it is found held (muetzen.tcl). */
export const CAP_LIFE = { first: 3600 * TICKS_PER_S, again: 600 * TICKS_PER_S };

/** Who a gnome is (its cap at its death, z_events.tcl's set_parameters; a start point's record of its gnome,
 * GnomeStartPoint TransferFromGnome): name, gender, what it learned, working hours, age, owner, looks. */
export function capOf(s: State, g: Gnome): Cap {
  return { name: g.name, female: g.female, xp: { ...g.xp }, shift: { ...g.shift }, age: ageOf(s, g), owner: g.owner, ...(g.look ? { look: g.look } : {}) };
}

/** A gnome made anew as the one a cap remembers (the temple's ressurection, GnomeStartPoint TransferToGnome): its name,
 * what it learned and its age, `younger` ticks less. (Its gender comes with addGnome's `female`.) */
export function restore(s: State, g: Gnome, cap: Cap, younger = 0) {
  g.name = cap.name;
  g.xp = { ...g.xp, ...cap.xp } as Gnome["xp"];
  g.born = s.tick - Math.max(0, (cap.age ?? AGE.other) - younger);
}

export interface Mushroom {
  id: number;
  at: number;
  dx: number;
  /** 1..3 (pilz.tcl agephase); 0 = only the mycelium, growing a new one. */
  age: number;
  /** Ticks until the next age (or a new mushroom). */
  grow: number;
  /** How many it has grown (the regrowth slows by the square root of it). */
  grown: number;
  /** The player wants it felled. */
  fell: boolean;
  /** Whose player wants it felled: that side's gnomes go for it (docs/ownership.md; none: a save from before 2026-12-03, the colony's). */
  fellBy?: number;
  claim: number;
  /**
   * Its depth from the level's template (the object's z; the view draws it there): the original puts two side by side
   * a hair apart across but metres apart in depth (urw_hol_014_b: z 6.8 and 10.8), so drawn on one line they overlapped
   * (2026-11-16 22:34).
   */
  z?: number;
  /** Planted by this farm, at this one of its four places (farm.tcl mypilzes, usedpilzslots). */
  farm?: number;
  slot?: number;
}

export interface Building {
  id: number;
  owner: Seat;
  kind: BuildingKind;
  /** Left tile on its floor row. */
  x: number;
  y: number;
  w: number;
  /** How far back it stands, in depth slabs (data.ts DEPTH), where the player picked it with the cursor. */
  z?: number;
  built: boolean;
  /** Ticks of setting up done (setupTicks when it stands). */
  progress: number;
  /** A site: the box it waits for (an item's id), 0 once the box is there. */
  box: number;
  /** To be packed into its box again (the pack icon; genericprod.tcl packtobox). */
  pack: boolean;
  /** Material brought so far. */
  have: Partial<Record<ItemKind, number>>;
  /** The dead gnomes' caps among it, first brought first (the temple's Wiederbelebung: prod_ressurection takes the
   * next Zipfelmuetze of its inventory). */
  caps?: Cap[];
  /** The icon row's counts (genericprod's production slots, get_prod_slot_cnt): how many more of each to make, -1
   * endless (the original's "oo" at 10); in the order first clicked. */
  slots: Record<string, number>;
  /** The slot being worked now: its item and count (mirrors `slots`). */
  order: { item: ProductKind | BuildingKind; left: number } | null;
  /** Ticks of work on the current product or invention. */
  work: number;
  /** The making under way (workplan.ts): its worker's exp_infl and its roll when it began, and the ticks it takes. */
  plan?: { infl: number; seed: number; ticks: number; v?: string };
  /** The gnome working here now. */
  worker: number;
  /** A tent: who sleeps in it. */
  sleeper: number;
  /** A place with beds (BEDS), seats to eat at (EAT_AT) or to have fun at (HOME), a bath's places (BATH): who has
   * each, 0 nobody. */
  guests?: number[];
  /**
   * A brothel's bed (bordell.tcl open_bed, auto_close): when it last opened (it shuts five seconds later, unless a pair
   * shut it first), the side of it the last pair had, and what its worker does first in its next round after them:
   * tired after a visit (get_next_action 5), impatient after a guest went from the bed half way (worker_break).
   */
  bed?: { open: number; side: 0 | 1; after?: "tired" | "impatient" };
  /** A theatre's last show (perform_finish): how good it was, and until when its audience may still cheer it. */
  performed?: { q: number; until: number };
  /** A bowling alley: whose throw it is (current_bowler), 0 nobody's. */
  bowler?: number;
  /** A hospital (krankenhaus.tcl's patient and current_todo; places.ts): the gnome being treated, how far along
   * (CURE), and for the shocks its health when they began and what each gives. */
  cure?: { patient: number; todo: number; hp0?: number; step?: number; /** The doctor's dummy when its last round ended. */ at?: number };
  /** How firmly its owner's flag stands (get_prod_ownerstrength, 0..1; none: 1): pulled down by a conqueror. */
  flag?: number;
  /** What is left of it under blows (atr_Hitpoints of 1, a healthy gnome's: genericprod.tcl; none: whole). */
  hp?: number;
  /** When its owner was last told it is under attack (a tick). */
  toldAt?: number;
  /** A farm a gnome has sown at: what it breeds on by itself, and its counter (data.ts FARM). */
  breeds?: { item: FarmKind; n: number };
  /**
   * A building being made here into its box (data.ts BOXING): the box beside the workshop, open while the pieces go
   * in, then closed, then carried (by `gnome`); `put` the pieces put in so far.
   */
  half?: { at: number; dx: number; look: "open" | "closed" | "carried"; gnome: number; put: number };
  /** An energy source's store (data.ts ENERGY); none yet: full, as it starts (evt_timer_localinit). */
  energy?: number;
  /** A guard house's switch that is on (data.ts GUARD_MODES); none: nobody guards. */
  guard?: GuardMode;
  /** A store's switches that are on (data.ts STORE_KINDS), and what lay about at its last look (evt_timer_search). */
  store?: StoreKind[];
  /** A store set up again from its box: what it kept on its shelves, back on them once it stands (lager.tcl). */
  kept?: Item[];
  lain?: number[];
  /** A door's switch (data.ts DOOR_MODES); none: automatic. */
  door?: DoorMode;
  /** A squash trap's last drop, a Medusa trap's last touch (the tick). */
  snap?: number;
  /** A Medusa trap's: an enemy within 5 at its last look (it then looks for a victim every 0.3 s), and the ones it
   * turned that still stand in front of it (last_victims: safe from it until they leave). */
  armed?: boolean;
  victims?: number[];
}

/** A creature of the level: a hamster, a caterpillar, a troll, a wuker (data.ts CREATURE). */
/**
 * A spider's way (data.ts SPIDER; spinne.tcl Editor_Set_Info `type`, `fallon`, `baserange`, `explorerange`) and where
 * it is in it: exploring, its base (a tile), the places it still may try and the one it walks to, `done` once it got there or ran home; hanging with `fallon` passed, who it saw to its left and to its right at its last look; `drop`
 * while it falls from its ceiling (it lands with fallen_zu_stehen).
 */
export interface Spider {
  way: SpiderWay;
  fallon: "under" | "approach" | "passed";
  range: number;
  explore: number;
  base?: number;
  goals?: number[];
  to?: number;
  done?: boolean;
  seen?: [number[], number[]];
  drop?: true;
}

export interface Creature {
  /** Knocked off a wall by a blow (fight.tcl WHit13/14 kletter_runterfallen): it drops to the floor below. */
  falls?: boolean;
  /** A flyer's place, off the walkers' grid (the giant elf and her wings, finale.ts): x across and y down in the rules'
   * tiles (y a standing thing's feet: its row + 0.5) and its depth (z: the templates', 0 the back, 15 the front); its
   * tile and dx follow it. */
  fly?: { x: number; y: number; z: number };
  id: number;
  kind: CreatureKind;
  at: number;
  dx: number;
  path: number[];
  step: number;
  stepLen: number;
  hp: number;
  face: number;
  /** Where it lives (a troll goes back there). */
  home: number;
  /** The gnome it is after (a troll) or runs from (a hamster); 0: none. */
  target: number;
  /** Ticks until its next blow, and until it thinks again. */
  cool: number;
  wait: number;
  /** The player wants it fought (hunted). */
  hunted: boolean;
  /** Whose player wants it hunted: that side's gnomes go for it (docs/ownership.md; none: a save from before 2026-12-03, the colony's). */
  huntedBy?: number;
  /** Ticks since it was last hit (the view shows it flinch). */
  hit: number;
  /** How it goes (a wuker's animsets: 1 running at a gnome, 2 sniffing about; a spider's leap, its animset 2; a lava
   * brood's salto, its one step to where it lands); walking when unset. */
  gait?: "run" | "sniff" | "jump" | "leap";
  /** A lava brood's tries at its foe that found no way there (brut.tcl current_enemydist; data.ts BROOD.leap). */
  tries?: number;
  /** The clip of its last blow (the move data.ts blow drew), so the view plays the blow the rules struck. */
  swing?: string;
  /** The lava world's dragon mother (drache.tcl `Drachenmama true`): her own story's events, not the metal world's
   * dragon's (Drachenmama_angegriffen, Drachenmama_tot), her second skin. */
  mama?: true;
  /** A dragon baby given back to its mother (lav_175: `set_owner 7`, unselectable): by her side from then on. */
  given?: true;
  /** Its depth where its template put it (Fenris in his hall, a dragon on her ledge), where it isn't the walkers'. */
  z?: number;
  /** Whose side it is on where it isn't a plain foe: the Introduction's training dummies (Trigger_Tutorial: the one in
   * the middle a neutral clan's, `set_owner 1` with `set_diplomacy 0 1 neutral`, struck only with Alt; the one to its
   * right the colony's own, `set_owner 0`, never struck). */
  side?: "own" | "neutral";
  /** A dragon's fire (drache.tcl burn_to): the breath it is at (a, b, c by the foe's depth: burnstate; none sitting),
   * and while its loop burns the foe's place when it looked (enmoldpos) and the tick the flames end (evt_burnstop). The
   * dragon baby's (drachenb.tcl burn_sd): the stone or mushroom it breathes at (`thing`, gone a second after the
   * flames), from when its flames come (`from`: burnstart), and whether their end has burnt what stood there. */
  breath?: { st?: "a" | "b" | "c"; x?: number; y?: number; end?: number; from?: number; thing?: number; burnt?: true };
  /** The dragon baby's idle rounds (drachenb.tcl state idle): how many since it last looked for its gnomes (idlecount),
   * the last round's draw (lastrnd), and whether it sits (act_pose). */
  idle?: { n: number; last: number; sits?: boolean };
  /** A wuker's idle fidget (wuker.tcl state idle: scratch, shake, hop, bite), until it thinks again; none when unset. */
  fidget?: number;
  /** Squashed by a trap or turned to stone (data.ts TRAPPED, its `state trapped`): how, and the ticks since. */
  trapped?: { how: TrapHow; t: number };
  /** Shot with a slingshot (hamster.tcl do_paralyzed: limp, gothit; it wakes after 1800 s): it lies until this tick. */
  paralyzed?: number;
  /** A troll's occupation (troll_init: guard, salut, dicing, cards, sleep, sleepbed), how far it looks standing
   * (scanrange), its bed's floor; alert (its wait after a fight: the cycles left before it goes back to work), getting
   * up until this tick. */
  occ?: "guard" | "salut" | "dicing" | "cards" | "sleep" | "sleepbed";
  /** A troll's skin its template gives (troll_init: `texture`, one more than the frame of its texture list; the view
   * picks one by its occupation otherwise: jungle3d.ts trollSkin). */
  skin?: number;
  /** What a troll holds, from its template (troll_init: get_info weapon, shield): a guard and a saluting one have it
   * out all the time, the others draw it to fight (weapon_takeout); its blows are that weapon's (fight.tcl). */
  weapon?: string;
  shield?: string;
  scan?: number;
  bed?: number;
  alert?: number;
  rising?: number;
  /** The way its template turned it (roty), kept for what it does at its place: in its bed, at its table. */
  rot?: number;
  /**
   * A guard's round from its template (t_procs.tcl get_posinfo, handle_guard): its points (tile, how far round it,
   * where on from there by chance, what it does there by chance), the order they follow otherwise, the point it is at
   * or walking to (`post`), whether it has done that point's act; where it raises the alarm (`alarms`, tiles).
   */
  round?: { nr: number; at: number; reach: number; walk: [number, number][]; acts: [number, string, ...(number | string)[]][] }[];
  order?: number[];
  post?: number;
  acted?: boolean;
  alarms?: number[];
  /** What it plays on its round, clip after clip from tick `t` (TR_*: a yawn, a look about, a nap, a meal), and how it
   * sees meanwhile (lying, in a bed, sitting: get_act_scanrange). A spider's or a brood's play_anim the same way (its
   * spinning in, a roar, letting go of its ceiling, waking from playing dead): it does nothing else meanwhile. */
  act?: { seq: [string, number][]; t: number; eyes?: "lying" | "bed" | "sitting"; face?: string };
  /** A spider's way from its template and where it is in it (data.ts SPIDER). */
  spider?: Spider;
  /** The foes other broods of its kind told it of (brut.tcl implant_enemy, call_others). */
  told?: number[];
  /** Raising the alarm (troll_alert): the foe it saw (a gnome, or a creature it goes for: data.ts ENEMIES), the alarm's
   * tile, the step it is on and until when. */
  alarm?: { foe: number; at: number; step: "fright" | "run" | "horn"; until: number };
  /** An alien plant's state (pflanzen.tcl): its poison's strength, open, spraying, the looks it sprays on with nobody
   * there, whom it found the last look and the one before, the tick it last rested from, pulses still to do. */
  plant?: { strength: number; open: boolean; firing: boolean; close: number; seen: number[]; old: number[]; rest: number; pulses: number };
  /** A spitting plant's state (pflanzen.tcl Fresspflanze): where its mouth points (the engine's angle: left 1.57,
   * right 4.71), where it turns to, open, the shot it settles next look and the one after (current_victim,
   * new_victim: whom and where it aimed), whom it hit last, the tick of its last spit (for the view). */
  fress?: { aim: number; want?: number; open: boolean; cur: { id: number; x: number; y: number } | null; next: { id: number; x: number; y: number } | null; old: number; spat?: number; dir?: [number, number, number] };
  /** When it met the player (aggr.ts, aggr_events.tcl init_aggr_contact: a tick), how dangerous it was then (its kind's
   * dangerousness, half again for each of its kind near), and how many of the times it is spared after have passed. */
  met?: { at: number; d: number; spared: number };
  /** A gnome of the player's was told to attack it (im_attacking_you): its kill counts from the meeting itself. */
  attacked?: true;
  /** Its death has counted toward the player's aggressivity (aggr_counted). */
  counted?: true;
  /** What it carries in its pockets (a troll the old castle sends: a club, `+Keule`), dropped where it dies
   * (t_methods.tcl destroy: inv_list, set_pos a row up; its weapon and shield in hand are gone with it). */
  pocket?: ItemKind[];
}

/** What a gnome is doing; the brain picks one, the rules carry it out step by step. */
export type Job =
  | {
      j: "dig";
      tile: number;
      /** A direct order: the clicked cell's other tiles, dug next (dig_continue). */
      then?: number[];
      /** The swing under way (data.ts DIG): its ticks left, and those of them a beginner fumbles first. */
      left?: number;
      slip?: number;
      /** The spots the last swing already took: this one may fall to the same swing (half the chance each). */
      more?: number;
      /** Ticks it waits on the spot for the digger beside it to catch up (brain.ts digBlockers). */
      wait?: number;
      /** This bite is the crystal beam drill's, from where it stands (data.ts LASER). */
      beam?: true;
    }
  | { j: "fetch"; item: number; then: Job; /** Ticks bent over it so far (play_anim_pickup: bend), picked up by hand. */ bent?: number }
  | { j: "deliver"; building: number }
  | { j: "build"; building: number }
  /** Hammering a damaged building whole again (z_work_common.tcl prod_repair: a hundredth of its hit points a blow). */
  | { j: "repair"; building: number }
  | { j: "pack"; building: number }
  | {
      j: "make";
      building: number;
      /** A building made into its box (data.ts BOXING): where it is in that, and ticks into the step. */
      step?: "set" | "work" | "put" | "close" | "carry" | "down" | "tired";
      t?: number;
      /** The puts of this piece (1 or 2), and where the box is carried to. */
      puts?: number;
      to?: number;
      /** The bar's keeper (bar.ts): what it is at, ticks into it, the guests it carries beer for, the table it stands at (or goes to) and the one it comes from. */
      bar?: { act: "tap" | "serve" | "show" | "clean" | "laze"; t: number; guests: number[]; table?: number; from?: number; served?: number };
    }
  | { j: "fell"; mushroom: number; /** The blows that slip (data.ts fellAt), rolled at the first. */ slips?: number[] }
  /** `building`, `seat`: the eating place it took a seat at, its food in hand (EAT_AT). */
  | { j: "eat"; item: number; building?: number; seat?: number; /** The food is in its own inventory (item: its id there). */ inv?: boolean }
  /** In a tent (building), else under a mushroom (z_spare_procs.tcl sparetime_slp_start: a Pilz within 10), else where it is. */
  /** `bed`: which of a bedroom's beds; `t` ticks asleep; `up` ticks left of getting up (out of its bed, off the ground or
   * out of its tent: sparetime_slp_end). */
  | { j: "sleep"; building: number; mushroom?: number; bed?: number; t?: number; up?: number }
  | { j: "haul"; item: number }
  | { j: "fight"; creature: number; until?: number; catch?: boolean; /** Caught for the fire, not for its pocket: laid down where it is caught, as any material lying about. */ lay?: true; told?: true; /** Called to help already (genericfight.tcl help_list). */ helped?: number[] }
  | { j: "arm"; item: number }
  | { j: "flee"; to?: number }
  | { j: "stroll" }
  /** Off with its partner (sparetime_reprod_loop: to her place, the floor clips), and a birth (bear_child). */
  | { j: "love"; with: number; at: number; t: number; set: "a" | "b" }
  | { j: "birth"; t: number; twins: number }
  /** A baby's mood (baby.tcl loop_anim: cry, tantrum, wriggle, roll, wave, sleep; grow = growing up), after a fall. */
  /** A baby at school (baby.tcl goto_school, learn_school): its seat there, the tile it sits at, ticks seated. */
  | { j: "school"; building: number; seat: number; to: number; t: number }
  /** A guest of the theatre (places.ts): its place (seats first), the tile, the script's guest state 0..3, the ticks
   * into its clips, the turns in this state, the shows cheered. */
  | { j: "show"; building: number; place: number; to: number; st: 0 | 1 | 2 | 3; t: number; n: number; cheers: number; clips: string[] }
  /** A guest of a place nobody works at (places.ts: the bowling alley, the gym): its place there (seats first) and the
   * tile; the script's guest state, its turns in it, what it has had there; the acts told to it and the one it is at
   * (its clip and the ticks left of it), the link it stands at (and came from, walking), the way it faces, what of
   * the place it holds (the ball, a dumbbell), the stations it took. */
  | { j: "visit"; building: number; place: number; to: number; st: number; n: number; done: number; acts: string[]; clip: string; left: number; at: number; from?: number; face?: string; mach?: string; aux?: number[] }
  /** A guest of the brothel (places.ts): the door's tile, where the two are at, the bed's side, the ticks in bed, the
   * worker's exp_infl. */
  | { j: "tryst"; building: number; to: number; st: "wait" | "go" | "start" | "in" | "out"; t: number; side: 0 | 1; len: number; q: number }
  | { j: "fuss"; act: "cry" | "tantrum" | "wriggle" | "roll" | "wave" | "sleep" | "grow"; reps: number; t: number; fall?: "auf_po_fallen" | "nach_vorn_fallen" }
  /** A switch flipped (switcher.tcl druecken: the gnome at its switch place, switchup or switchnorm). */
  | {
      j: "switch";
      sw: number;
      /** A thing of the lava world worked (fenris.ts hallPlan): its steps (clip, ticks, what the step begins with), the
       * way the gnome faces, and the step it is at and its ticks. */
      how?: [clip: string, ticks: number, fx?: string][];
      face?: "wall" | "right" | "toward";
      k?: number;
      t?: number;
    }
  /** Onto Fenris on his knees (Fenris_greifen objaction: walk_near_item 2.0, the jump): ticks into the jump. */
  | { j: "grip"; t: number }
  /** Fighting another gnome (another clan's, at war or attacked): to it, then blow after blow (genericfight.tcl). */
  | { j: "brawl"; gnome: number; told?: true; helped?: number[] }
  /** Taking another clan's baby into its own (eventgen.tcl: Alt on a baby gives evt_task_convert; z_procs.tcl convert:
   * walk_near_item, rotate_towards, play_anim_pickup, set_item_owner). `bent` ticks bent over it so far. */
  | { j: "convert"; baby: number; bent?: number }
  /** Smashing a trolls' door (Tipp 15: "a gnome smashes the door"; class_fightdist 1.5), blow after blow. */
  | { j: "smash"; door: number; t: number }
  /** A lava door opened by hand (Tuer_LavaK objaction): the side it works from, kicked or pressed. */
  | { j: "door"; door: number; t: number; side?: -1 | 1; kick?: boolean }
  /** Attacking another clan's building (eventgen.tcl evt_task_prodattack): beside it, blow after blow, until it is destroyed. */
  | { j: "raze"; building: number; t: number; told?: true }
  /** At a building's flag, pulling its rope (z_work_common.tcl conquer): another's flag down and its own up, or its
   * own back up. `t` ticks into the pull, `told` the owner was told once. */
  | { j: "conquer"; building: number; t: number; told?: true }
  | { j: "walk"; to: number; /** Sent again: it runs. */ run?: boolean }
  /** Fun by itself at leisure (z_spare_fun.tcl sptfun_*, data.ts FUN_ACTS): ticks into it (its wall spot first, writing). */
  /** `building`, `seat`, `n`: at a living room's seat, and how many seats it has had there (HOME). */
  | { j: "fun"; act: FunAct; t: number; to?: number; building?: number; seat?: number; n?: number }
  /** A guest at the bar (bar.ts, BAR): its place there (0..3 a seat, 4..6 waiting) and the tile it stands on for it,
   * what it is at, ticks into this round and rounds at it, the sips it has had, and since when it has ordered. */
  | { j: "bar"; building: number; place: number; to: number; st: "wait" | "called" | "sit" | "drink"; t: number; n: number; beers: number; keeper?: boolean; since?: number }
  /** A bath (BATH): at a bath house's place (`seat`; `had` places done), or with none its face rubbed. */
  | { j: "bathe"; building?: number; seat?: number; t: number; had: number }
  /** On strike (z_work_strike.tcl): walking about with its sign; the walks done of this round. */
  | { j: "strike"; walks: number }
  /** A leisure chat (z_spare_talk.tcl): with whom, leading or listening, the topic, and till which tick (0 until met). */
  | { j: "talk"; with: number; lead: boolean; topic: string; seed: number; until: number; /** One who came to a chat going on, listening. */ join?: boolean; /** The tellings so far, and the one at which it last spoke. */ round?: number; led?: number }
  /** Knocking stones out of a boulder (z_events.tcl evt_task_mine: `mine $item 30`, z_procs.tcl mine / mine_rep):
   * the stones still to knock out by this order, ticks into this one's swing. */
  | { j: "mine"; boulder: number; left: number; t: number }
  /** Kick a treasure barrel open (z_events.tcl evt_task_open_box: open_box). */
  | { j: "open"; barrel: number }
  /** Read a book where it lies (open_box on a Schatzbuch: read_book). */
  | { j: "read"; item: number }
  /** Picked up by a direct order: the item goes from its hands into its inventory. */
  | { j: "hold" }
  /** Too late: another was ordered to take what it went for; it shakes its head, then thinks again (2026-11-08). */
  | { j: "shrug"; t: number; /** With a look left and right first (no room in its inventory). */ look?: boolean }
  /** Put down from its inventory where it was told (putdown with a position): one item, or several side by side. */
  | { j: "drop"; items: number[]; to: number }
  /** The box in its hands is carried to a tile and put down there (a box placed where its building can't stand). */
  | { j: "lay"; to: number }
  /** On guard at a guard house (wachhaus.tcl): the stops done, ticks peering at this one, where this stop is, the way it faces. */
  | { j: "guard"; building: number; stops: number; t: number; to?: number; face: -1 | 1 }
  /** What it carries onto a store's shelf (prod_store_collected_items). */
  | { j: "shelve"; building: number };

/**
 * A gnome's leisure as z_spare_*.tcl keeps it (mood.ts): the fun stations had (spt_fun_stations: 1 a chat, 16 its
 * partner; none at its leisure's start), fun activities since a chat (spt_talkfind_counter), its last ten meals
 * (sparetime_recent_food), how well it ate and slept lately (funloss_eatquality, _slpquality), its loss a second
 * (spt_disappointment), its last disturbance (last_disturb, a tick), whether it may strike (work_strike), its fun's
 * portion (spt_fun_portion: 1 - its mood when its fun began).
 */
export interface Spare {
  /** At leisure at its last look (its leisure's start is when this turns on). */
  off?: boolean;
  /** Thinks it has stood about at leisure since its last fun (sparetime_fun_loop "none"). */
  stood?: number;
  st: number;
  acts: number;
  food: ItemKind[];
  eatQ: number;
  slpQ: number;
  disapp: number;
  disturbed: number;
  strike: boolean;
  portion: number;
  /** Its home's and its baths' quality (funloss_homequality, funloss_bthquality), how dirty it is (spt_bath_desire),
   * and whether it has bathed this leisure (has_bathed). */
  homeQ?: number;
  bthQ?: number;
  dirt?: number;
  bathed?: boolean;
  /** Gold or an amulet in its pockets at its last look: its mood sinks half as fast (spt_fun_items). */
  funItems?: boolean;
  /** Fillers done at work, and the last (z_work_prodfill.tcl). */
  fills?: number;
  lastFill?: FillAct;
}

/** An item in a gnome's inventory: it keeps who it is (its id; a box, what it holds and whose it is). */
export interface Held {
  id: number;
  kind: ItemKind;
  holds?: BuildingKind;
  owner?: Seat;
  cap?: Cap;
  /** A book's lesson, carried along (Item.gain). */
  gain?: [string, number];
}

export interface Gnome {
  /** Unseen by monsters until this tick (magie.tcl Unsichtbarkeitstrank: set_invisibility 1 180), unhurt until this
   * one (Unverwundbarkeitstrank: set_invulnerability 1 30). */
  cloak?: number;
  immune?: number;
  /** Squashed by a trap or turned to stone (data.ts TRAPPED, zwerg.tcl state trapped): how, and the ticks since. */
  trapped?: { how: TrapHow; t: number };
  /** Out of play (set_activegameplay 0, or held by a scene with no task: set_sequenceactive): it neither lives on nor
   * answers orders, nobody's partner or chat, shown in its clip (looped, or still at the frame `from`: set_anim's
   * ANIM_STILL), turned as the script
   * turns it (set_roty) at the depth it put it at (z, the original's: 0 the back, 15 the front, as get_pos gives it
   * and set_pos takes it): the tournament's two parked asleep behind the stands
   * (Trigger_Tournament park_gnomes), the Brains held at their standard (tourn_2100) and fallen there (tourn_2120).
   * The eyes the script holds on it (set_textureanimation $g 4 <n>, the place in ZMann / ZFrau_Augen_normal: 9 shut,
   * 11 sunglasses), which its face then keeps (its attribute updates stop with it), and its snoring "Z"s
   * (`change_particlesource $g 1 4 {0 0 0} {0 0 0} 2 1 0 10; set_particlesource $g 1 1`, a sleeper's own). */
  out?: { clip: string; from?: number; rot?: number; z?: number; eyes?: number; snore?: true };
  /** No children of its own (z_spare_reprod.tcl disable_reprod: the lessons' newcomers, the tournament's every gnome). */
  barren?: true;
  /** A love potion drunk (z_procs.tcl become_lovecrazed: love_potion_taken): the next free gnome of the other gender
   * near is its partner (family.ts findPartner). A fertility potion drunk (become_fertile): her next time with her
   * partner she is sure to conceive, old or not, one child (family.ts). */
  love?: true;
  fertile?: true;
  /** Knocked off a wall or a ladder by a blow (creatures.ts hurtGnome): it drops to the floor below. */
  falls?: boolean;
  /** When a blow last raised its alarm (rules.ts `alarm`). */
  alarmAt?: number;
  id: number;
  owner: Seat;
  name: string;
  female: boolean;
  /** The tile it is on. */
  at: number;
  /** Where across the tile it stands (0..1), so a group doesn't stand in one spot. */
  dx: number;
  /** The depth the player sent it to (slabs, 0 the back wall, 15 the front), while it goes to or stands on that tile. */
  lane?: { at: number; z: number };
  /** Tiles still to go, next first. */
  path: number[];
  /** Ticks into the current step, and how many it takes. */
  step: number;
  stepLen: number;
  job: Job | null;
  /** Ticks of work done on the job's current action (digging, eating, making...). */
  busy: number;
  carry: ItemKind | null;
  /** Where a camp's stand-in became this gnome (first contact): it keeps to that camp until its clan wakes. */
  camp?: number;
  /** The box it carries (carry "Kiste"): put down again as the same item. */
  box: { id: number; holds: BuildingKind; owner: Seat } | null;
  /** What it carries, as itself (its id; a box's building and clan, a dead gnome's cap, a book's lesson): laid down,
   * stowed, shelved or brought to a workshop as the same thing (`takeInHand`, `emptyHands`). */
  what?: Held;
  /** Its inventory (ViWinInventory): what it picked up by hand, carried along until it is put down or used. */
  inv: Held[];
  /** The weapon it fights with (Keule, Steinschleuder), or fists. */
  weapon: ItemKind | null;
  /** The shield held up beside the weapon in a fight (set_shield_class; genericfight.tcl set_weapons). */
  shield?: ItemKind | null;
  /** The fight move it swings now (a clip of BLOWS.moves), drawn as the swing starts. */
  swing?: string;
  /** Ticks since it was last hit (the view shows it flinch). */
  hit: number;
  nutrition: number;
  alertness: number;
  hp: number;
  /** Its mood (genattribs.tcl atr_Mood; data.ts MOOD, mood.ts). */
  mood: number;
  /** Its leisure's bookkeeping (mood.ts). */
  spare?: Spare;
  /** Idle at work, a filler (z_work_prodfill.tcl, data.ts FILLS): ticks into it, at which workshop; it is still idle. */
  fill?: { act: FillAct; t: number; b?: number };
  sleeping: boolean;
  xp: Record<Skill, number>;
  /** Facing: -1 left, 1 right. */
  face: number;
  /** Ticks with nothing to do. */
  idle: number;
  /** The tick of its last chat (none again for TALK.rest). */
  talked?: number;
  /** The issues it led its last chats with (talk_issue_history, the last ten), not told again so soon. */
  issues?: string[];
  /** What it has to tell and how much each weighs (the engine's talkissue list; data.ts ISSUES). */
  talk?: Record<string, number>;
  /** The long ways it has planned since it last weighed them (planned_pathlength), and where the path it is on ends. */
  ways?: { to: number; sum: number };
  /** The workplace it worked at when it last weighed its issues (last_workplace; 0: none). */
  lastWork?: number;
  /** Its leisure's plan (data.ts AGENDA: "eat", "fun", "slp"), and when the one now began; none while working. */
  agenda?: string[];
  agendaAt?: number;
  /** Its clothes (two hex digits: the lower and the upper body's texture variants) and hair colour (looks()). */
  look?: { cloth: string; hair: number };
  /** Seconds of air left under water (zwerg.tcl remainingair, 15), and whether it is losing life to the water. */
  air?: number;
  drowning?: boolean;
  /** Alight (z_methods.tcl burn: a flamethrower's flames, a dragon's breath): the tick its fire goes out (evt_burnend,
   * 3 s on); it loses 0.1 a second while it burns, and fluid at its knees puts the fire out. */
  burning?: number;
  /** The tick it last lost life to fire or lava (so a death then is told as burnt). */
  scorched?: number;
  /** A baby: when it last asked for a school (baby.tcl lastschoolquery). */
  schoolAsked?: number;
  /** Wearing its diving bell (muetzen.tcl Taucherglocke): the seconds it has been out of the water with it on. */
  bell?: number;
  /** Its walk (data.ts MOVE): on its way (a walk under way), running, ticks in stride, turning on the spot first (ticks
   * left, a half turn or a quarter, the way it turns to). */
  moving?: boolean;
  run?: boolean;
  /** On its riding hamster for this stretch of floor (data.ts MOUNT). */
  riding?: boolean;
  stride?: number;
  pivot?: { t: number; half: boolean; dir: number };
  /** A baby (baby.tcl): the tick it grows up; unset once grown. Crawling (its idle walks) rather than walking. */
  baby?: number;
  crawl?: boolean;
  /** Its family (z_spare_reprod.tcl, family.ts): its partner, its fondness of others, the tick a child is due (and
   * whether twins), its last time, the checks made, its parents. */
  partner?: number;
  prefs?: Record<number, number>;
  pregnant?: number;
  twins?: number;
  lastSex?: number;
  checks?: number;
  mother?: number;
  father?: number;
  /** The tick it was born (genattribs GnomeAge; the Dwarfs window's age in days of 1800 s); the first gnomes: 0. */
  born?: number;
  /** The colony was told it is very old (the newsticker's istsehralt, once). */
  oldTold?: boolean;
  /** Carrying a child: the experience it is born with. */
  inherit?: Partial<Record<Skill, number>>;
  /** The budget of experience her child will have (atr_ExpMax: the abler parent's + 0.2). */
  bred?: number;
  /** Its working time on the clock: from `start` (0..12 hours), `len` hours (data.ts CLOCK). */
  shift: { start: number; len: number };
  /** Its fixed workplace (Alt-click: evt_task_workprod_prefer → prod_gnome_preferred_workplace; docs/original-
   * gameplay.md "The fixed workplace"): a building's id, 0 none. The gnome's own preference, as the original keeps it. */
  prefer?: number;
  /** The gears: takes jobs by itself. Off, it does only what the player tells it (the manual's "X"). */
  auto: boolean;
  /** Its job is the player's direct order (eventgen.tcl's evt_task_*): kept until done, whatever the clock says. */
  told: boolean;
  /**
   * What comes next once it is out of what it lay in (rules.ts wayOut: up from its sleep, out of the brothel's bed):
   * the order's tasks queued behind stop_prod's way out (z_events.tcl evt_task_*: tasklist_clear, stop_prod, then the
   * order). Null: an order that gave it nothing to do, only woke it.
   */
  after?: Job | null;
  /** The thing it went for that another was since ordered to take: it comes too late (Job "shrug"). */
  lost?: number;
  /** The tick of its last direct order (notify_userevent): for 15 s after it, no automatic attacks. */
  userAt: number;
  /** Until this tick it stands after a direct order before the colony's jobs may take it. */
  rest: number;
  /** A workshop whose place it found no way to, and until when it leaves that one's orders alone (no soft-lock: the
   * brain would pick the same job again at once, and never get to the digging). */
  shun?: { building: number; until: number };
  /** Why its fixed workplace has nothing for it ("order": nothing ordered, else the material out of sight), since
   * which tick; null when it has work there or no workplace. */
  wait: { why: string; since: number } | null;
  /** The hat it wears (data.ts HATS: one per kind of job). */
  hat: Hat;
  /** CounterDiggles' outfit (Zwerg init's `is_counterwiggle` style: 0 and 1 the CounterDiggles', 2 and 3 the Terrors'):
   * its clothes, hair and face the side's, no cap, ever (prod_change_muetze and fight_hat_out do nothing). */
  cw?: number;
  /** Changing hats: to which, and ticks into the change (data.ts HAT_CHANGE); on a wall the short version. */
  hatting: { to: Hat; t: number; wall: boolean } | null;
  /** Holding on to Fenris (Fenris_greifen add_guest): which of his six grips (0..5); out of the player's hands until
   * he is beaten (set_selectable 0, set_activegameplay 0). */
  onFenris?: number;
}

export interface Player {
  name: string;
  controller: PlayerSetup["controller"];
  /** Tiles marked for digging. */
  marks: number[];
  /** The marked tiles that belong to caves (dug as they are: no tunnel rim, no half floor). */
  caves?: number[];
  /**
   * The cave stamps laid (size, the mouth's centre x and floor y): the view draws a dug cave with the original's own
   * cave blocks (Templates/caves_1..4.pmp: the deep back wall, block 59), not a tunnel's.
   */
  caveStamps?: { size: number; x: number; y: number }[];
  /** Buildings and products the colony knows how to make. */
  known: string[];
  /** A computer clan that digs and builds (std_ai.tcl bIsDigging, bIsBuilding: the voodoo clan after the second
   * contact, Trigger_SecondContact destroy_overload); before, its gnomes keep to their camp. */
  active?: boolean;
  /** Told once that a gnome went hungry with no food in sight (until food is there again). */
  hungerTold?: boolean;
  /** Told once that the whole colony has nothing to do (until it has again); ticks it has had nothing to do. */
  idleTold?: boolean;
  idleFor?: number;
  /** The fog of war over each tile (fog.ts: 0 black, 1 grey, 128+ in sight). */
  fog?: number[];
  /** What the player last saw of the items and mushrooms now in the grey fog (fog.ts `remember`). */
  memo?: { items: Item[]; mushrooms: Mushroom[] };
  /** The seats it is at war with (set_diplomacy ... "enemy"; neutral otherwise). */
  war?: number[];
  /** A computer clan's AI memory (clan.ts: std_ai.tcl's globals). */
  ai?: ClanAi;
  /**
   * Its clan (the gnomes' race, get_objrace: their clothes, hair and caps, what they learn faster; a skirmish's Clan
   * column, CampaignInit.tcl's set_ownerrace). Absent: the campaign's, the colony 0 and a clan its template owner (raceOf).
   */
  race?: number;
  /** The computer's style of a seat in a game against each other (std_ai.tcl set_ai_style: clan.ts clanStyle). */
  style?: Style;
  /** The sides it is allied with (a skirmish's team): never at war, and no reason to go on fighting for the win. */
  allies?: number[];
}

/**
 * A game of seats against each other (the original's multiplayer.tcl and its GameObserver: jungle/versus.ts): for now
 * a skirmish on one of its maps. Owners are the original's 0..7 (a template's `set_owner`): 0 the player, k the k-th
 * seat (ownerSide).
 */
export interface Versus {
  /** GameObserver's mode: SM the skirmish, DM a room's Deathmatch, CF its Capture the Flag, CW its CounterDiggles. */
  mode: Mode;
  /** The map's script (GameScripts/<map>.tcl). */
  map: string;
  /** Its world (the script's `set Zone`): the whole map is of it (music.ts zoneName). */
  zone: string;
  /** NumGnomes: the first so many start points of each owner make its gnomes. */
  gnomes: number;
  /** The map's start points (GnomeStartPoint), in the templates' order: the owner whose gnome comes there, and where. */
  starts: { owner: number; at: number; dx: number }[];
  /** PlayerAlive: the owners with a gnome at the last check. */
  alive: number[];
  /** CheckPlayersLivingMinCount: checks still skipped. */
  skip: number;
  /** WinStatus once decided: the owner who won (in CounterDiggles the side: 0 the CounterDiggles, 1 the Terrors); the
   * check is off from then on. */
  won?: number;
  /** CounterDiggles' sides by owner (InitPlayerData's CWPlayerTeams: 0 the CounterDiggles, 1 the Terrors, −1 none: the
   * computer's seats and the empty ones, which get no gnomes). */
  sides?: number[];
  /** The start points the gnomes come at and whose each is (GnomeSpawnPoints as LoadGnomeSpawnPoints took them, each
   * owner's first NumGnomes; in CounterDiggles handed to the seats by side, ActivateGnomeSpawnPoints): the same each
   * round (RespawnAll). */
  spawns?: { owner: number; at: number; dx: number }[];
  /** The map's item spawn points (LoadItemSpawnPoints: mpinfoobjs.tcl CS_OP_<class>, a Deathmatch's and
   * CounterDiggles'): a barrel with the thing in it at each, and what each made now (StartGame: Schatztonne and the
   * thing; ShutGame takes both away wherever they are). */
  items?: (Spot & { kind: ItemKind })[];
  spawned?: { barrel: number; item: number }[];
  /** A room's Start_<mode> shown (InitDeathMatch's, InitCaptureTheFlag's `loadtextwin Start_DM` / `Start_CF` for
   * everyone as it begins). */
  begun?: boolean;
  /** The gnomes the start points made (GnomeStartPoint's GnomeID): a new round (RestartCF) takes them away and makes
   * them anew. */
  made?: number[];
  /** Who each of them was, as `made` (GnomeStartPoint's GnomeName and attributes: TransferFromGnome at its death,
   * DieNotify, and as a round ends, ShutGame): the next round's gnome at that start point is it again, healed. */
  kept?: (Cap | null)[];
  /** Capture the Flag's places on the map, every owner's (LoadFlagSpawnPoints' `-owner any`): each start template has
   * its seat's flag point and rescue point on one spot (mpinfoobjs.tcl CF_FlagPoint, CF_FlagRescuePoint). */
  flagPoints?: Spot[];
  corners?: Spot[];
  /** Capture the Flag's flags (SpawnFlags: a Flagge at each flag point, its point's owner's). */
  flags?: Flag[];
  /** FlagCallback: the owner whose carrier brought another seat's flag to its own rescue point while its own flag stood
   * there (FlagStatus); CFWinCondition makes it the winner. */
  flagWon?: number;
  /** The round (RestartCF, the winner's Continue under Win_CF: 2, 3...); none, the first. */
  round?: number;
}

/** A place on the map an owner's marker stands on: its tile, where across it and its depth (the template's z). */
export interface Spot {
  owner: number;
  at: number;
  dx: number;
  z?: number;
}

/**
 * A seat's flag in Capture the Flag (mpinfoobjs.tcl Flagge: capturetheflag.wehen in its seat's colour): at its point,
 * carried along by another seat's gnome (link_obj to its link 7) or lying where its carrier fell.
 */
export interface Flag {
  owner: number;
  /** Its point (OrgPos), where a gnome of its own sends it back to, and its depth there (the template's z). */
  home: number;
  hdx: number;
  z?: number;
  /** Where it is: its carrier's place while carried. */
  at: number;
  dx: number;
  /** The gnome carrying it. */
  carrier?: number;
  /** It scored (FlagCallback, then `state_trigger this disabled`): its scan is over for the round. */
  done?: true;
}

/**
 * A particle source a scene puts on a thing (`change_particlesource <thing> <slot> <type> {offset} {way} <most> <a
 * frame> [<fog> <link> <radius> <body> <part>]`, the engine's the engine; docs/engine-re.md "Particle sources"). It
 * stays the thing's, off until set_particlesource turns it on; a change of a slot that has one keeps it on or off.
 */
export interface SceneSource {
  type: number;
  /** From the thing's place, turned as the thing is turned (the scripts' axes: y down). */
  off: [number, number, number];
  /** The way its particles fly a frame. */
  dir: [number, number, number];
  /** At most so many of its particles alive (its pool, one more). */
  most: number;
  /** So many a particle frame. */
  rate: number;
  /** It emits where the fog of war lies too. */
  fog: boolean;
  /** From this link point of the thing's model (-1: from the thing's place). */
  link: number;
  /** Its particles die further than this from it (0: never). */
  radius: number;
  /** Born all over the thing's body, at its model's points as it moves (the types that can: particles.ts `body`);
   * `part` one of its meshes, -1 all of them. */
  body: boolean;
  part: number;
}

/**
 * What a story scene left on a thing that outlives it, as the engine keeps it with the object, in a save too: a particle
 * slot's set-up and switch (change_particlesource, set_particlesource, free_particlesource: `src` null), its light
 * (change_light, set_light), a submesh's frame of its texture list (set_textureanimation: the Brains' clothes after
 * Brains_139_Betreten), hidden (set_visibility on a thing the state draws). Until 2026-12-03 these were the screen's
 * alone and a reload lost them (brains_hebel_b_148's machine smoking and sparking, the Brains back in their clan's
 * clothes). By the thing's name in the scenes: g12 a gnome, b5 a building or a thing lying about, c3 a creature, r4 a
 * barrel or chest, p<key> a story person, w/k/l/f<key> a thing the state draws, `this@x,y,z` the thing at a scene's
 * trigger, `t:<class>@x,y,z` the level's scenery.
 */
export interface SceneMark {
  sources?: Record<number, { on?: boolean; src?: SceneSource | null }>;
  light?: { off?: [number, number, number]; r?: number; rgb?: [number, number, number]; on?: boolean };
  skins?: Record<number, number>;
  hidden?: boolean;
}

export interface State {
  game: "diggles";
  v: number;
  tick: number;
  /** Destroyed buildings as they stand burning until they are taken away (genericprod.tcl destroy: 120 s, no owner). */
  wrecks?: { b: Building; until: number }[];
  /**
   * The story scenes on show: a scene is the game's, not a screen's, so everyone of a shared colony has the same one
   * and one dismissal ends it for all (2026-11-13 18:50). `n` counts them; one nobody dismissed goes by itself.
   */
  scenes?: {
    n: number;
    /** What the scenes left on the things that outlive them (SceneMark), by the thing's name in the scenes. */
    left?: Record<string, SceneMark>;
    /** `hold`: a screen plays it, so the game stands still (ticks held so far); `grace`: held ticks until it is over for all. */
    /** `gnome`, `tile`: who set it off and where (the story event's), so a page loaded while it is on show plays it again. */
    on: { n: number; seq: string; seat: number; at: number; gnome?: number; cast?: number[]; /** What it takes out of the world at its end (the story event's). */ gone?: number[]; tile?: number; /** Where in that tile its trigger stands. */ dx?: number; hold?: number; grace?: number }[];
  };
  rng: number;
  level: {
    x0: number;
    y0: number;
    w: number;
    h: number;
    source: Level["source"];
    stamps?: Level["stamps"];
    stone?: number;
    /** No funnel among its stone bands (a sandbox's: Level.funnel). */
    funnel?: false;
    /** A multiplayer map's undiggable stone (its script's `mat` list: world tiles x, y, w, h): what the view draws as stone. */
    mat?: Level["mat"];
    /** The tunnel pieces whose scenery dresses dug tunnels (dress.ts): the piece and its rect's corner, world tiles. */
    dressed?: { name: string; x: number; y: number }[];
    /** How often the map was wiped (reset_map: 1 the giant elf's castle, 2 Valhalla, finale.ts): the view draws the new
     * world when it changes. */
    era?: number;
    /** `set_light_begin` (world rows): the sky's light down to this row (data.ts SKY_BEGIN when unset). */
    light?: number;
    /** `set_fow_begin` (world rows): no fog of war over the rows above it. */
    fow?: number;
  };
  w: number;
  h: number;
  /** TILE per tile. */
  tiles: number[];
  /** Per open tile, its floor in eighths of a tile from the top (8: the bottom edge). */
  floor: number[];
  ladders: number[];
  players: Player[];
  gnomes: Gnome[];
  items: Item[];
  mushrooms: Mushroom[];
  creatures: Creature[];
  buildings: Building[];
  nextId: number;
  winners: Seat[] | null;
  scenario: string;
  /** What wins (sims and scenes; the campaign's own goals come later): a building of this kind standing. */
  goal: BuildingKind | null;
  /** The story's triggers on the level (Trigger_Urwald.tcl), the sequences played and the quests given (seat 0's). */
  story: Story;
  /** The Introduction's lessons (intro.ts: Trigger_Tutorial on the surface), while they run. */
  intro?: Intro;
  /** Odin's two scenes before the lessons, on their own map (prologue.ts), while they play. */
  prologue?: Prologue;
  /** A game of seats against each other (a skirmish: versus.ts), with no story. */
  versus?: Versus;
  /** A sandbox (world/sandbox.ts, jungle/sandbox.ts): one of the campaign's worlds with no story and no clans. */
  sandbox?: { world: SandboxWorld };
  /** One-time repairs of older saves already done (rules.ts upgrade). */
  healed?: { camp?: boolean; caveBase?: boolean; boulders?: boolean; caveLips?: boolean; pilzDepth?: boolean; trollArms?: boolean; clanDepth?: boolean; blockers?: boolean; owners?: boolean };
  /** The computer clans the level's templates bring (the voodoo camp's, `set_owner 1`): owners CLAN0, CLAN0 + 1... */
  clans: Player[];
  barrels: Barrel[];
  /** The boulders lying about (none in a game from before 2026-11-13 until rules.ts upgrade brings them). */
  boulders?: Boulder[];
  /** The level's switches and doors (the troll fortress's levers and prison bars, the fairies' button and gate). */
  switches?: Switch[];
  doors?: Door[];
  /**
   * The tiles a template left open (a natural cave's, not the colony's digging): a gnome hangs there only with the
   * original's headroom (world.ts `headroom`).
   */
  wild?: Record<number, 1>;
  /**
   * Of those, the tiles whose back wall is flat at a tunnel's depth (the catalog's `fl`): a gnome holds on there
   * without a side wall (world.ts `stand`); elsewhere a natural cave's back lies too deep to climb.
   */
  flat?: Record<number, 1>;
  /** A grown cave's cracks: tiles open for water but too narrow for a gnome (world.ts `tight`). */
  tight?: Record<number, 1>;
  elevators?: Elevator[];
  /** The Knockers' steam cart on its rails (lore.ts), in the world under the gate. */
  lore?: Lore;
  /** The water (water.ts: the original's CFluid), once a template brought some. */
  water?: Water;
  /** What a packed store's box keeps (lager.tcl prepare_packtobox: its things stay with it, unseen), by the box. */
  packed?: Record<number, Item[]>;
  /** Each colony's last birth (owner attrib LastBirth: seconds × 0.001). */
  lastBirth?: Record<number, number>;
  /**
   * Tiles dug out to a cave's depth (the template's deep back wall). A planned cave over a tunnel is dug again there
   * to make it deep (the owner 11-08 18:18, 22:29: "built caves still don't have depth"): the tunnel's tiles are open but
   * shallow until then.
   */
  deep: number[];
  /**
   * A planned cave's tiles on their way down, by tile: the level reached so far (7 or 3) of the original's 15 rock,
   * 11 a tunnel, 7, 3, 0 the back wall. One swing takes a tile one level down (dig_apply the engine,
   * docs/engine-re.md "One dig swing"), so a cave deepens in steps and its walls stay smooth while it is dug (the owner
   * 2026-11-11 21:57: "really sharp, concave"). Absent: 11 for an open tile, 0 once in `deep`.
   */
  depth?: Record<number, number>;
  /** The tunnels' torches (Misc_Light), by tile: left on the back wall by gnomes as they go underground (rules.ts torchTick). */
  torches: number[];
  /**
   * The jungle's templates the world grows from (re/tools/world_catalog.ts, from the setup), and the growth's own
   * state (world/growth.ts): on a level of the whole map's width only (absent on older saves and generated levels).
   */
  catalog?: Catalog;
  growth?: Growth;
  /**
   * The level's scenery that blocks a building's box (the deco whose model has a collision map: re/tools/collide.ts,
   * from the setup's `collide`; docs/engine-re.md "Placing a building from its box" §5): each as left, right, top and
   * foot in tiles and back and front in depth slabs, and its class (a script finds a box by it: the tutorial moves one,
   * the Brains' machine room takes its away; absent on boxes from before 2026-12-03). Absent on older saves.
   */
  scenery?: SceneryBox[];
  /**
   * The collision boxes by class (the setup's `collide`), kept so what comes later blocks too: the pieces the world
   * grows (grow.ts stampPiece) and the dressing of dug tunnels (dress.ts). Absent on older saves.
   */
  collide?: Record<string, number[]>;
  /**
   * The dressing of dug tunnels (dress.ts): the rects picked while a tunnel is dug (`done` once their things came or
   * never will), the last pieces picked, and its own chance (the game's other dice aren't moved by it).
   */
  dress?: { rects: { n: string; x: number; y: number; w: number; h: number; seat: number; done?: 1 }[]; last: string[]; rng: number };
  /** The gnomes' names by gender (names.txt, from the setup); absent: a few of ours. */
  names?: Names;
}

/** The first clan's owner number: above every seat (the original has 8 owners; ours are seats 0..7). */
export const CLAN0 = 8;
/** An item's claim when it is held where it lies (the scripts' set_lock: the Introduction's stones until their tunnel
 * is dug): no gnome on its own takes it, as one already on its way to it. */
export const HELD = -1;
/** The templates' owner 6 (the hermit and his farm, the riddle cave's and the metal gate's pieces): the world's own, no clan. */
export const WORLD_OWNER = CLAN0 + 5;
/** The clans' names by the template's owner (CampaignInit: the jungle's owner 1 is the voodoo clan; the metal world's
 * owner 2 the Knockers: Trigger_Swf_095 `ai init 2`, std_ai.tcl's "Knockers" block; the crystal world's owner 3 the
 * Brains: Kristallwelt.tcl `set_diplomacy 3 0`). */
const CLAN_NAMES = ["", "Voodoo", "Knockers", "Brains", "Vampires"];

/** Every side there is: the seats and the level's clans (a clan plans caves too: clandig.ts). */
export const sides = (s: State): Player[] => [...s.players, ...s.clans.filter((c) => !!c)];

/** A seat's or a clan's side: its marks, what it knows. */
export function side(s: State, owner: number): Player {
  return owner >= CLAN0 ? s.clans[owner - CLAN0] : s.players[owner];
}

/** The clan of a template's owner (1..7), made on first use. */
export function clanOf(s: State, owner: number): number {
  const k = owner - 1;
  s.clans[k] ??= { name: CLAN_NAMES[owner] ?? `Clan ${owner}`, controller: "ai", marks: [], known: preinvented(s, CLAN0 + k) };
  return CLAN0 + k;
}

/**
 * The side a template's owner (0..7) is: 0 the colony; in a game of seats against each other (versus.ts) the seat of
 * that number where a person plays it, else the computer clan made for it; in the campaign 1..7 its clans (clanOf).
 */
export const ownerSide = (s: State, owner: number) => (owner <= 0 ? 0 : s.versus && owner < s.players.length ? owner : clanOf(s, owner));
/** The original's owner number (0..7) of a side: ownerSide's other way. */
export const sideOwner = (side: number) => (side >= CLAN0 ? side - CLAN0 + 1 : side);

/**
 * A side's banner on its buildings' flags: the engine's own list (CScapeIconMgr's flag texture variants, in
 * Diggles.exe's order), one per owner of a single player game and eight for a multiplayer one. So the colony is blue,
 * the Voodoo clan green, the Knockers red, the Brains white, the Vampires black, the world's own pieces green; in a
 * skirmish each seat its multiplayer colour (docs/ownership.md).
 */
const BANNERS = ["fahne_blau", "fahne_gruen", "fahne_rot", "fahne_weiss", "fahne_schwarz", "fahne_gruen", "fahne_gruen", "fahne_gruen"];
const MP_BANNERS = ["fahne_mp_red", "fahne_mp_blue", "fahne_mp_green", "fahne_mp_orange", "fahne_mp_cyan", "fahne_mp_pink", "fahne_mp_brown", "fahne_mp_black"];
export const bannerOf = (s: State, side: number) => (s.versus ? MP_BANNERS : BANNERS)[sideOwner(side) % 8]!;

/**
 * The story's own people, where their template put them (Story.actors): the hermit on his sofa, the gatekeeper,
 * Fenris in his three hidden halls (fenris.tcl Fenris_001 on his throne or at his map, Fenris_002 on his throne in the
 * water, Fenris_003 in his lava bath; interludes.ts), Odin's tournament's: the king on the tribune, his two
 * trumpeters and the sixteen spectators on the stands (obw_wettkampf; actors.tcl Koenig, Trompeter, Zuschauer), and the
 * opening's (prologue.ts): the king in his bed (actors.tcl Koenig_im_Bett, unq_zwergenkoenig) and Odin in his hall
 * (odin.tcl Odin, unq_ende_b). Drawn from the state, never as the template's scenery; a scene finds them by class
 * (`sq_actor find Koenig`).
 */
export const PEOPLE = ["Einsiedler", "Torwaechterin", "Fenris_001", "Fenris_002", "Fenris_003", "Koenig", "Trompeter", "Zuschauer", "Koenig_im_Bett", "Odin"] as const;
export type Person = (typeof PEOPLE)[number];
/** The people who stand on the scenery (the tournament's tribune and stands), where their template has them. */
const ON_SCENERY = new Set<string>(["Koenig", "Trompeter", "Zuschauer"]);
const isPerson = (cls: string): cls is Person => (PEOPLE as readonly string[]).includes(cls);
export interface StoryPerson {
  kind: Person;
  at: number;
  dx: number;
  z: number;
  rot: number;
  /** Waits unseen (the gatekeeper at the gate until she is freed: untereTW). */
  lower?: boolean;
  /** Where its feet are (level tiles down) when it stands on the scenery, not on a floor of ours: the tournament's
   * people on the tribune and the stands, as their template has them. */
  y?: number;
  /** A spectator on the stands' benches (Zuschauer `{status sit}`), not standing. */
  sit?: boolean;
  /** Its template's name (Zu_1 to Zu_6: the ones the trailer's camera script sets the wave off from). */
  name?: string;
  /** A spectator's clan, gender and clothes: its evt_timer0 gives it any of the first five owners (`set_owner
   * [irandom 5]`), then z_methods.tcl init dresses it as that owner's race does its gnomes (looksOf). */
  race?: number;
  female?: boolean;
  look?: { cloth: string; hair: number };
}

/**
 * The tournament's spectator as its class makes it (actors.tcl Zuschauer): sitting or standing as the editor has it,
 * of a clan drawn from the first five owners, a man or a woman, dressed as that clan dresses its gnomes. Drawn from
 * its place, so every screen of a shared colony sees the same crowd.
 */
function spectator(o: LevelObject): Omit<StoryPerson, "kind" | "at" | "dx" | "z" | "rot"> {
  const h = (salt: number) => Math.imul(Math.round(o.x * 100) * 31 + Math.round(o.y * 100) + salt, 2246822519) >>> 0;
  const race = h(1) % 5;
  const female = h(2) % 2 === 1;
  const set = looksOf(race, female);
  return { sit: o.status === "sit", race, female, look: { cloth: set.cloth[h(3) % set.cloth.length], hair: set.hair[h(4) % set.hair.length] }, ...(o.name ? { name: o.name } : {}) };
}

/** The trigger classes the jungle's story has so far, from the templates' objects. */
export const TRIGGERS = [
  "Trigger_Urw_006",
  "Trigger_Gleipnir",
  "Trigger_FirstContact",
  "Trigger_SecondContact",
  "Trigger_Swf_095",
  "Trigger_Swf_118",
  "Trigger_swf_unq_drache_maschine",
  "Trigger_Swf_unq_titanic_pumpe",
  "Trigger_Einsiedler_1",
  "Trigger_Einsiedler_2",
  "Trigger_urw_unq_troll_005_Betreten",
  "Trigger_urw_unq_troll_005_Befreien",
  "Trigger_RingCheck",
  "Trigger_urw_unq_metalltor_oeffnen",
  "Trigger_Urw_unq_feen_Start",
  "Trigger_Urw_unq_feen_Tuer",
  "Trigger_Urw_unq_feen_End",
  "Trigger_wusch",
  "Trigger_wusch2",
  // The metal world's (metal.ts): the octopus's chest, the buried dragon, its egg, the sulphur bridge.
  "Trigger_swf_131_exkrake",
  "Trigger_urw_unq_schwefel",
  "Trigger_swf_unq_drache_schlafen",
  "Trigger_swf_unq_drache_auftrag",
  "Trigger_swf_unq_drache_graben",
  "Trigger_Swf_073",
  "Trigger_swf_unq_Pumpitup",
  "Trigger_Swf_065",
  "Trigger_Swf_116",
  "Trigger_swf_unq_eierbecher",
  "Trigger_Swf_unq_bruecke",
  // The crystal world's (crystal.ts): the old castle, the picture riddle, the siren, the Brains.
  "Trigger_Crystal_Burg_entdeckt",
  "Trigger_Crystal_Bilderraetsel",
  "Trigger_Crystal_Lorelei_Entfuehrung",
  "Trigger_fog_remover_brains",
  "Trigger_Brains_139_Betreten",
  "Trigger_Crystal_Brains_Erfindung",
  // The lava world's (lavastory.ts): the dragon mother's cave, the Vampires, the hammer's room, the door to Fenris's
  // hall, the Ring of Fire.
  "Trigger_Lava_170",
  "Trigger_Lava_175_220_Drachenbaby",
  "Trigger_Lava_175c",
  "Trigger_lav_177",
  "Trigger_lav_183",
  "Trigger_Lava_250",
  "Trigger_Lava_300_Feuerring",
  "Trigger_Fog_Remover_Kathedrale",
  // The end's (finale.ts): the giant elf's castle on the surface and Valhalla, and the two its scripts make (the elf's
  // fall where she was beaten, the closing).
  "Trigger_Riesenelfe_460a",
  "Trigger_Extro_470",
  "Trigger_Walhalla",
  "Trigger_Abspann",
  // The place of death's (finale.ts gameOverTrigger): its scene once the colony is gone.
  "Trigger_GameOver",
  // Fenris's interludes (interludes.ts): in his hidden halls, asleep until the story wakes them.
  "Trigger_Fenris_43a",
  "Trigger_Fenris_131a",
  "Trigger_Fenris_135a",
  "Trigger_Fenris_144a",
] as const;
export type TriggerKind = (typeof TRIGGERS)[number];

export interface Story {
  /** The level's story triggers where they stand; `next`: the tick it looks again (a trigger that waits between checks). */
  triggers: { kind: TriggerKind; at: number; /** Where in its tile the template has it (a scene's places are counted from there; absent on older saves: the middle). */ dx?: number; /** Its depth in the template (a scene's TriggerPos stands there: Trigger_wusch's 13.1 at the riddle's overlook). */ z?: number; next?: number; /** Played since its switch went on (Feen_Tuer's sequence_ran). */ ran?: boolean; /** The coal the Knockers guard (Trigger_Swf_118 `kohleliste`: the Kohle within 10 of it). */ coal?: number[]; /** The thing it watches (Trigger_Lava_300_Feuerring: the fire ring within 10 at its start). */ item?: number; /** Its tellings so far (Trigger_Lava_250: lav_250, 251, 252). */ n?: number; /** Woken by the story (a Fenris interlude's activate_fenris_*; interludes.ts): until then it never fires. */ awake?: boolean; /** The scene that woke it, which it lets end before its own (kri_135, then fenris_135a). */ after?: string }[];
  /** Sequences played, in order. */
  played: string[];
  /** Quests given (the questlog's ids, QL_...), newest last. */
  quests: string[];
  /** The PseudoZwerg of a clan's camp (pzwerg.tcl): stand-ins, invisible until the sequence that meets them makes
   * real gnomes of them (ErsterKontakt: `sq_activate`). */
  waiting?: { owner: number; at: number; dx: number; female: boolean }[];
  /** Quests fulfilled (CampaignInit.tcl newslist `ful`), in order. */
  done?: string[];
  /** Story events set (CampaignInit.tcl sm_add_event: Einsiedler_Karte_erhalten, ...). */
  events?: string[];
  /** Hamsters the hermit still wants (Trigger_Einsiedler_2 hamstersneeded: 6). */
  hamsters?: number;
  /** The story's own people where their template put them (actors.tcl Einsiedler: the hermit on his sofa). */
  actors?: StoryPerson[];
  /** A box of the world (its tiles, ends included) a scene wipes once it is over (rules.ts resetMap: urw_6a's
   * `+reset_map` over the cave paintings, the stage of its tale). */
  wipes?: { seq: string; x0: number; y0: number; x1: number; y1: number }[];
  /** Every template's Info_ place (Info_Pos_Troll...), in world tiles: what a sequence's Getobjpos looks for
   * (ErsterKontakt: the Peacers' camp's Info_Pos_Troll, where its pens are set from). */
  infos?: {
    cls: string;
    x: number;
    y: number;
    z: number;
    /** What an Info_Fenris marks (its `type`: walkarea, chairstanding, chairsitting, bath). */
    role?: string;
    /** A troll guard's point (Info_Pos_Troll): its round's name, its number, how far round it, where on from there and
     * what it does there by chance, its tile (what a troll sent later walks: Info_Pos_TrollSpeier's `asb_01`). */
    guard?: { name: string; nr: number; reach: number; walk: [number, number][]; acts: [number, string, ...(number | string)[]][]; at: number };
  }[];
  /** The player's aggressivity (aggr.ts; init/classinit.tcl PlayerAggressivity 0 to 1): how many monsters the
   * campaign's caves bring; absent: the start's 0.5. */
  aggr?: number;
  /** The fairies (fee.tcl: lights circling their place), world tiles. */
  fairies?: { x: number; y: number; z: number }[];
  /** The metal world's sulphur sources (emitter.tcl Misc_SchwefelSrc_a/b/c: fumes rising from the rock), world
   * tiles; `k` the class's letter (how thick it fumes). Scenery only. */
  vents?: { x: number; y: number; z: number; k: string }[];
  /** The metal gate out of the jungle (Riesentor), shut until the gatekeeper opens it with the ring of life (Urw_040_b). */
  gate?: { at: number; dx: number; z: number; open: boolean };
  /** The move through the open gate (story.tcl newsticker_spec Ueber_0, check_uebergang): the tick its time is up, and
   * how many of the elf's two warnings were given. Gone once the colony has moved. */
  move?: { until: number; warned: number; /** The second move, over the sulphur bridge (story.tcl Ueber_1); the third, through the crystal gate (Ueber_2). */ to?: "Kristall" | "Lava" };
  /** The octopus gone (metal.ts): where it sat and how it went; `told` once its end was shown (swf_121). */
  krake?: { at: number; by: "blows" | "chandelier"; told?: true };
  /** The buried dragon (metal.ts): its creature, how far its story is, how many of the three digging scenes played. */
  dragon?: { id: number; state: "asleep" | "asked" | "free" | "pumped" | "dead" | "angry"; dug: number };
  /**
   * The sulphur bridge (Metallwelt.tcl Schwefelbruecke): its middle tile, mended or not, the trigger's phase (0..3);
   * `fell` once the mended bridge fell behind the colony (swf_704), `place` the template's (x, y, z) it is drawn at.
   */
  bridge?: { x: number; y: number; whole: boolean; phase: number; fell?: boolean; place?: [number, number, number] };
  /** The egg cup (Metallwelt.tcl Eierbecher), where the template put it. */
  cup?: { x: number; y: number; z?: number };
  /** The metal world left behind: the tick its chapter ends at. */
  leftMetal?: number;
  /** The crystal world's own things (crystal.ts): the mirror riddle, the pictures, the siren, the Brains' machine. */
  crystal?: Crystal;
  /** The lava world's machinery (lava.ts): its flamethrowers, the cathedral's riddle, the anvil. */
  lava?: Lava;
  /** The crystal world left behind: the tick its chapter ends at. */
  leftCrystal?: number;
  /** The end (finale.ts): the giant elf's castle on the surface, her fight, Valhalla and the closing. */
  finale?: Finale;
  /** The game over (finale.ts gameOver): the tick the colony was found gone and the place of death stamped; no check for
   * it from then on. */
  over?: number;
  /** The lava world left behind, the whole colony through the dimension gate (fenris.ts journeyCheck): the tick its
   * chapter ends at. */
  leftLava?: number;
  /** The jungle left behind: the tick its chapter ends at (the gate's closing scene played out). */
  left?: number;
  /** The sunken ship's pump (Metallwelt.tcl TitanicPumpe): where the template put it (tiles, its depth); the player's
   * building while it is theirs (from swf_090b until it runs); running. */
  pump?: { x: number; y: number; z: number; building?: number; on?: boolean };
  /** The sunken ship's pistons (Metallwelt.tcl TitanicKolben), in the order the level has them: where each stands. */
  pistons?: { x: number; y: number; z: number }[];
  /** Fog removers for a while (FogRemover fog_remove x y, timer_delete): the first seat sees round them until `until`. */
  /** The templates' fog lifters (Info_Fog_Aufdecker, world tiles): `lit` is the seat it lights now, as its last
   * check found (every FOG.lift ticks). */
  /** The rooms' fog lifters (Info_Fog_Aufdecker): its box, its owner, its checks left; `name` a lifter others are
   * coupled to (koppeln: they light with it, never by themselves), `asleep` till the story wakes it (inaktiv). */
  lifts?: { x: number; y: number; pre: number; xr: number; yr: number; sight: number; repeat: number; grey?: true; owner?: number; lit?: number; name?: string; link?: string; asleep?: true }[];
  fog?: { x: number; y: number; sx: number; sy: number; until: number; /** Not before this tick (fog_remove_timed). */ from?: number; /** Whose they are ("lore": the steam cart's, gone with it). */ tag?: string; /** The whole box ±sx, ±sy at once, rock or not (a FogRemover given negative ranges: single_Tutorial.tcl's over the surface's sky), not rays. */ rect?: true }[];
  /** The music the story left (music.ts; adaptive_sound marker <theme> <pos> [radius], primary <theme>): places whose
   * theme plays while the camera is near (world tiles; `cls` the class of the thing that set it where it stands), and
   * the theme otherwise. */
  music?: { theme: string; x: number; y: number; r: number; cls?: string }[];
  primary?: string;
  /** The sound marker triggers (Trigger_soundmarker*) no gnome has come near yet: their class and place. */
  soundmarks?: { cls: string; x: number; y: number }[];
}

export type Command =
  | { c: "dig"; x: number; y: number; w?: number; h?: number }
  /** A cave tool's stamp: size 0..3 (CAVES), the mouth on row y, centred on x. */
  | { c: "cave"; size: number; x: number; y: number }
  | { c: "undig"; x: number; y: number; w?: number; h?: number }
  /** Set a box up at x,y (the unpack icon and its green shadow): a gnome carries it there and builds it up. */
  | { c: "unpack"; item: number; x: number; y: number; gnome?: number; /** The depth picked (data.ts DEPTH). */ z?: number; /** Put down there as a box (where its building can't stand). */ box?: boolean }
  /** Put down from a gnome's inventory at a spot (putdown <item> <pos>); several items go side by side. */
  | { c: "drop"; gnome: number; items: number[]; x: number; y: number; /** The depth picked on the floor (slabs). */ z?: number }
  /** Pack a building into its box again (the pack icon), or call that off. */
  | { c: "pack"; building: number }
  | { c: "door"; building: number; mode: DoorMode }
  /** A guard house's switch (one at a time; null: off). */
  | { c: "guard"; building: number; mode: GuardMode | null }
  /** A story scene dismissed (its number from the story event); `marks`, what it left on the things it touched. */
  | { c: "sceneEnd"; n: number; /** It played to its end on this screen: others of the colony get a little longer for theirs. */ wait?: boolean; marks?: Record<string, SceneMark> }
  /** A screen began to play a story scene: the game stands still under it. */
  | { c: "scene"; n: number }
  /** What a screen shows the Introduction's lessons can't read from the game: the selection, the open window, the
   * camera, a box in hand (intro.ts IntroLook). */
  | ({ c: "look" } & IntroLook)
  /** The elf's line `n` heard out on a screen (intro.ts introHeard). */
  | { c: "heard"; n: number }
  /** A store's switch for a kind of goods, on or off. */
  | { c: "store"; building: number; kind: StoreKind; on: boolean }
  | { c: "order"; building: number; item: string; count: number }
  /** A point of the steam cart's rails set (1..4): straight on or turning off (its own row's _Weiche_n, lore.ts). */
  | { c: "lore"; point: number; turn: boolean }
  | { c: "fell"; mushroom: number }
  | { c: "attack"; creature: number }
  | { c: "demolish"; building: number }
  | { c: "worktime"; gnome: number; start: number; len: number }
  | { c: "auto"; gnome: number; on: boolean }
  /** A gnome renamed (the Dwarfs window's Family table: ccEditName). */
  | { c: "rename"; gnome: number; name: string }
  /** Alt-click a workshop: the gnome's fixed workplace (again: freed). */
  | { c: "assign"; gnome: number; building: number }
  /** The winner's Continue under Win_CF (`ExecBroadcastWin RestartCF`): Capture the Flag's next round. */
  | { c: "round" }
  /** A direct order to the selected gnomes (init/eventgen.tcl): walk to a tile, dig the 2×2 cell at x,y, fell a
   * mushroom, attack a creature. */
  | { c: "tell"; gnomes: number[]; act: "walk" | "dig" | "fell" | "attack" | "catch" | "pickup" | "use" | "open" | "mine" | "switch" | "smash" | "conquer" | "raze" | "convert"; x: number; y: number; target?: number; /** A walk's depth picked on the floor (slabs, 0 the back wall, 15 the front). */ z?: number };

export type Event = GameEvent &
  /** A push or a journal line is one side's news: it names that side (the server sends it to that seat alone, the view
   * says it there alone). Before 2026-12-03 a gnome's death had none and reached every player, the clans' deaths too. */
  ({ notify?: undefined } | { notify: NonNullable<GameEvent["notify"]>; seat: Seat }) &
  (
    | { e: "dug"; tile: number; stone: boolean }
    | { e: "marked"; tiles: number[] }
    | { e: "unmarked"; tiles: number[] }
    | { e: "placed"; building: number; kind: BuildingKind }
    | { e: "unplaced"; building: number; kind: BuildingKind; seat: Seat; tile: number }
    | { e: "built"; building: number; kind: BuildingKind }
    | { e: "packed"; building: number; kind: BuildingKind; item: number }
    | { e: "made"; building: number; item: string; count: number }
    | { e: "invented"; what: string; seat: Seat }
    /** A game of seats against each other: an owner (0..7) out, all its gnomes gone, or the one that has won
     * (GameObserver SMPlayerLose / SMPlayerWin, DMPlayerLose / DMPlayerWin: the newsticker's player_lost_N /
     * player_won_N for the others, the text window Lose_DM / Win_DM for that seat itself); a Deathmatch beginning
     * (owner -1: InitDeathMatch's Start_DM for everyone). */
    | { e: "versus"; what: "lost" | "won" | "start"; owner: number; /** CounterDiggles' winning side (CWPlayerWin:
       * 0 the CounterDiggles, 1 the Terrors). */ side?: number }
    | { e: "felled"; mushroom: number }
    | { e: "opened"; barrel: number; gnome: number }
    | { e: "mined"; boulder: number; gnome: number; left: number }
    | { e: "switched"; sw: number; on: boolean; gnome: number }
    /** The steam cart (lore.ts): it burns on its last stretch ("crash": `sound play lore_crash`), then lies wrecked. */
    | { e: "lore"; what: "crash" | "wreck" }
    | { e: "born"; gnome: number; mother: number }
    /** Another clan's baby taken into the gnome's own (z_procs.tcl convert). */
    | { e: "converted"; gnome: number; baby: number; from: Seat }
    | { e: "grewup"; gnome: number }
    | { e: "read"; gnome: number; gain: [string, number]; points?: number }
    | { e: "caveDone"; tile: number; seat: number }
    | { e: "talk"; lead: number; with: number; topic: string; seed: number }
    | { e: "grown"; mushroom: number }
    | { e: "ate"; gnome: number; item: ItemKind }
    | { e: "slept"; gnome: number }
    | { e: "woke"; gnome: number }
    | { e: "hungry"; gnome: number }
    | { e: "idle" }
    | { e: "died"; gnome: number; seat: Seat; why: string }
    /** A dead gnome's cap gone an hour after the death (muetzen.tcl evt_timer_destruction): it floats away. */
    | { e: "capGone"; item: number; tile: number }
    /** A dead gnome brought back at the temple from its cap (tempel.tcl Wiederbelebung, prod_ressurection). */
    | { e: "revived"; gnome: number; building: number }
    | { e: "old"; gnome: number; seat: number }
    | { e: "hit"; by: number; target: number; damage: number }
    | { e: "killed"; creature: number; kind: CreatureKind; by: number }
    | { e: "attacked"; gnome: number; /** The monster, or `foe`: another clan's gnome. */ creature?: number; foe?: number }
    | { e: "smashed"; door: number; by: number }
    /** A building's flag (genericprod.tcl nt_conquer, nt_conquer_inform; conquer_callback): its owner told it is
     * under attack or lost, the taker that it is theirs. */
    | { e: "razed"; building: number; kind: BuildingKind; tile: number; by: number }
    | { e: "flag"; building: number; kind: BuildingKind; msg: "wirdangegriffen" | "anfeindverloren" | "wurdeerobert" | "wurdezerstoert" }
    | { e: "snapped"; building: number }
    | { e: "petrified"; building: number; gnome?: number; creature?: number }
    /** A clan's word to a seat (std_ai.tcl check_for_thieves, declare_war: Clanstealwarning, Clanwarning1, Clantoenemy). */
    | { e: "clan"; clan: number; msg: "Clanstealwarning" | "Clanwarning1" | "Clantoenemy"; at?: number }
    | { e: "won"; winners: Seat[] }
    /** A sequence of the story: which, the quest it gives, the gnome that stepped in (it speaks). */
    | { e: "sceneEnd"; n: number; seq: string }
    | { e: "story"; /** Its number among the scenes on show (State.scenes). */ n?: number; seq: string; quest: string | null; gnome?: number; /** Its actors set before it, in their order (sequencer.tcl preset_actors: the tournament's four judged). */ cast?: number[]; /** The creatures it takes out of the world at its end (its last lines' `call_method [Actor 1] destroy`: the fortress's troll, troll_005). */ gone?: number[]; /** A quest fulfilled by it. */ done?: string; /** Every quest it gives (quest is the first). */ quests?: string[]; /** Minutes left to move through the gate ("Nur noch -1- Minuten Zeit zum Umzug!"). */ minutes?: number; /** The trigger's tile (the scene's TriggerPos). */ at?: number; /** Where in that tile the template has it. */ dx?: number }
    /** The questlog moved without a sequence (a newslist line: the ring of life found). */
    | { e: "quest"; quest?: string; done?: string }
    /** The world grew (grow.ts): a generation at a breakthrough (how many pieces, the story's cave, or why none). */
    | { e: "generated"; pieces: number; utemp: string; why: string }
    /** A piece stamped into the world. */
    | { e: "grew"; name: string; x: number; y: number }
  );

/** The gnomes' names by gender (Scripts/classes/zwerg/names.txt, from the setup: the original's `set_objname this auto
 * male|female`); a few of ours where the files aren't there. */
export interface Names {
  male: string[];
  female: string[];
}
const NAMES: Names = { male: ["Borin", "Fenn", "Grimm", "Olaf", "Knut", "Sven", "Ragnar", "Gunnar"], female: ["Tilda", "Hilde", "Berta", "Frida", "Ilse", "Wilma", "Elke"] };

/** names.txt: a MALE and a FEMALE section, one name a line. */
export function parseNames(text: string): Names | null {
  const out: Names = { male: [], female: [] };
  let into: string[] | null = null;
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (t === "MALE") into = out.male;
    else if (t === "FEMALE") into = out.female;
    else if (t && into) into.push(t);
  }
  return out.male.length && out.female.length ? out : null;
}

/**
 * A new gnome's gender (auto_choose_gender: the one the colony has fewer of; a tie by its number) and a name of that
 * gender nobody of the colony has yet (the owner 11-09 01:03: "names don't match the gender").
 */
function genderAndName(s: State, owner: Seat, id: number, female?: boolean): [boolean, string] {
  if (female === undefined) {
    let m = 0;
    let f = 0;
    for (const g of s.gnomes) if (g.owner === owner) g.female ? f++ : m++;
    female = f < m ? true : m < f ? false : id % 2 === 0;
  }
  const list = (female ? s.names?.female : s.names?.male) ?? (female ? NAMES.female : NAMES.male);
  const used = new Set(s.gnomes.map((g) => g.name));
  // Drawn by the game (the original's `set_objname this auto` picks from names.txt by chance): another game, other names.
  let k = (Math.imul(id + 1, 2654435761) ^ Math.imul(s.rng | 0, 40503)) >>> 0;
  for (let n = 0; n < list.length; n++, k++) if (!used.has(list[k % list.length])) return [female, list[k % list.length]];
  return [female, list[k % list.length]];
}

/**
 * A story scene still on (State.scenes): staged and not over, whether a screen plays it already, still loads it, or
 * none has taken it yet. What a trigger does after its scene (its obj_exit, which in the original runs once the
 * sequence has played through: a map wiped, a colony gone) waits for this to end, else it happened under the scene
 * while a screen was still loading it (the end's extro_470 and unq_ende loaded together, 2026-12-02).
 */
export const sceneOn = (s: State, seq: string) => !!s.scenes?.on.some((x) => x.seq === seq);
/**
 * A building standing as its own fire and light see it: set up, not destroyed, and not yet being taken down
 * (genericprod.tcl prepare_packtobox, at the takedown's first step and on destroy: `set_light this 0` and its sixteen
 * particle sources freed; a pack order alone leaves it burning until its gnome begins, rules.ts `pack`). What the
 * scenes set on it goes then too (scenemarks.ts takeDown).
 */
export const standing = (b: Building) => b.built && !(b.hp !== undefined && b.hp <= 0) && !(b.pack && b.progress < setupTicks(b.kind));

export const xyOf = (s: State, i: number) => [i % s.w, Math.floor(i / s.w)] as const;
export const at = (s: State, x: number, y: number) => y * s.w + x;
export const inside = (s: State, x: number, y: number) => x >= 0 && y >= 0 && x < s.w && y < s.h;

/** The player's aggressivity now (aggr.ts): 0.5 at the start (init/classinit.tcl `def_attrib PlayerAggressivity 0 1 0.5`). */
export const aggrOf = (s: State): number => s.story.aggr ?? START_AGGRESSIVITY;

export function random(s: State): number {
  const [v, next] = nextRandom(s.rng);
  s.rng = next;
  return v;
}

/** A state on a level (from the files, or generated from the seed when the setup brings none). */
export function newState(setup: GameSetup): State {
  const level = (setup.options?.level as Level | undefined) ?? generatedLevel(setup.seed);
  const sk = parseSkirmish(setup.scenario);
  const sk0 = sk && roomSeats(sk, setup.players);
  const s: State = {
    game: "diggles",
    v: 1,
    tick: 0,
    rng: setup.seed | 0,
    level: { x0: level.x0, y0: level.y0, w: level.w, h: level.h, source: level.source, ...(level.stamps ? { stamps: level.stamps.map((t) => ({ ...t })) } : {}), ...(level.stone !== undefined ? { stone: level.stone } : {}), ...(level.funnel === false ? { funnel: false as const } : {}), ...(level.mat?.length ? { mat: level.mat.map((r) => [...r] as [number, number, number, number]) } : {}) },
    w: level.w,
    h: level.h,
    tiles: Array.from(level.tiles, Number),
    floor: Array.from(level.floor, (c) => parseInt(c, 16)),
    ladders: [],
    // (A game of seats keeps its people's seats as players, the computer's are clans: versusPlayers.)
    players: (sk0 ? versusPlayers(sk0, setup.players) : setup.players).map((p, i) => ({ name: p.name, controller: p.controller, marks: [], known: preinvented(null, i) })),
    gnomes: [],
    items: [],
    mushrooms: [],
    creatures: [],
    buildings: [],
    nextId: 1,
    winners: null,
    // (A room's seats as they were at its start: who played which, in the scenario the game is made from.)
    scenario: sk0 && sk0.mode !== "SM" ? skirmishScenario(sk0) : (setup.scenario ?? ""),
    // Computer-only games (sims) end when a chopping block stands (the stonemason's, the goal before, takes the original's
    // slow dig experience and more ground than the stand-in world has).
    goal: (setup.options?.goal as BuildingKind | undefined) ?? (setup.players.every((p) => p.controller === "ai") ? "Hauklotz" : null),
    story: { triggers: [], played: [], quests: [], waiting: [] },
    clans: [],
    // (Its things got their owners as they were made: no guess for them on loading.)
    healed: { owners: true },
    torches: [],
    barrels: [],
    // The level's own caves are deep from the start (the start's camp, the voodoo cave...).
    deep: level.deep ? Array.from(level.deep, (c, i) => (c === "1" ? i : -1)).filter((i) => i >= 0) : [],
  };
  const names = setup.options?.names as Names | undefined;
  if (names?.male?.length && names.female?.length) s.names = names;
  // A skirmish (versus.ts): its map's start points are kept as it is laid out, its seats made as the game begins.
  if (sk0) s.versus = { mode: sk0.mode, map: sk0.map, zone: level.zone ?? "Urwald", gnomes: sk0.gnomes, starts: [], alive: [], skip: VERSUS.skip };
  // A sandbox (world/sandbox.ts): its world's start, no story; the rest as it begins (jungle/sandbox.ts).
  // (Its player's clan first, so its gnomes are made with the clan's looks: `net initplayers`.)
  const sb = parseSandbox(setup.scenario);
  if (sb) (s.sandbox = { world: sb.world }), (s.players[0].race = sb.race);
  placeObjects(s, level.objects, true);
  const collide = setup.options?.collide as Record<string, number[]> | undefined;
  if (collide) {
    s.collide = collide;
    addScenery(s, level.objects);
  }
  // The world grows as you dig (world/growth.ts): the story map knows the stone bands and the start's templates
  // (Campaign.tcl: sm_mark_temparea for each, sm_set_temp for the start and the cave painting).
  const catalog = setup.options?.catalog as Catalog | undefined;
  if (catalog && level.stone !== undefined) {
    s.catalog = catalog;
    const g = (s.growth = newGrowth());
    markBands(g, level.funnel !== false);
    for (const st of level.stamps ?? []) if (st.w && st.h) recordStamp(g, st.x, st.y, st.w, st.h);
    if (s.sandbox) {
      // SandboxInit.tcl's digcount, the level's `sm_set_temp`, and the world it forces (`sm_force_zone`).
      const plan = SANDBOX[s.sandbox.world];
      g.digcount = SANDBOX_DIGCOUNT;
      for (const [name, x, y] of plan.placed) g.placed.push([name, x, y]), g.used.push(name);
      const zone = sandboxZone(s.sandbox.world);
      if (zone > 0) g.force = zone;
    } else
      for (const name of ["urw_unq_start", "urw_unq_hoehlenmalerei"]) {
        const st = level.stamps?.find((t) => t.name === name);
        if (st) g.placed.push([name, st.x, st.y]), g.used.push(name);
      }
    markWild(s);
  }
  // A skirmish's map is grown whole before it begins (world/multi.ts): its pieces only for what they left open (the
  // natural caves) and the tunnels' dressing, no growing.
  else if (catalog && s.versus) {
    s.catalog = catalog;
    markWild(s);
  }
  return s;
}

/** The tiles each stamped template (the start's too) left open: a natural cave's, as against what the colony digs. */
export function markWild(s: State) {
  const wild: Record<number, 1> = {};
  const flat: Record<number, 1> = {};
  for (const st of s.level.stamps ?? []) {
    const p = s.catalog?.pieces.find((x) => x.n === st.name);
    if (!p) continue;
    const tiles = unpackTiles(p.t);
    const fl = new Set(p.fl ?? []);
    for (let ty = 0; ty < p.h; ty++)
      for (let tx = 0; tx < p.w; tx++) {
        const wx = st.x - s.level.x0 + tx;
        const wy = st.y - s.level.y0 + ty;
        if (tiles[ty * p.w + tx]?.tile !== TILE.OPEN || wx < 0 || wy < 0 || wx >= s.w || wy >= s.h) continue;
        wild[wy * s.w + wx] = 1;
        if (fl.has(ty * p.w + tx)) flat[wy * s.w + wx] = 1;
      }
  }
  s.wild = wild;
  s.flat = flat;
}

/**
 * The objects a level or a stamped template brings (level coordinates: tiles from the window's top left), made the
 * rules' things: the gnomes (every seat gets the start's, `start`), mushrooms, creatures, items, barrels with what lies
 * in them, books, the story's triggers, a clan's camp and its stand-ins.
 */
/** The doors a template places (tuerundtor.tcl: the paddock gate, prison bars, the trolls' doors, the barracks', metal and
 * crystal doors; Lorelei.tcl's laser riddle door, Lavawelt.tcl's lava door). */
const DOORS = new Set(["Zauntor_a", "Gefaengnis_gitter_a", "Gefaengnis_gitter_b", "Trolltuer", "Tuer_kaserne", "Tuer_metall", "Tuer_kristall", "Trolltor_links", "Trolltor_rechts", "Laserraetseltuer", "Tuer_LavaK"]);

/** What a template lays out by itself (the trolls' caves' weapons, gold and potions, the Peacers' beer and bread, the
 * back-baskets: transport.tcl's, a real item, as the one by the tournament's mushrooms the elf scolds a gnome for
 * leaving there, Trigger_Tournament takewheelbarrow). Not the handsaw: werkzeuge.tcl makes Fuchsschwanz a `dummy` class (scenery, nobody picks it up), and the voodoo
 * camp's lies tilted against a prop (urw_unq_vodo_001_a.tcl); taken as an item it lay flat under the floor and showed
 * as letters in a pocket (2026-11-15: "a long item under the floor to pick up", "Pu instead of object symbol"). */
const LYING = new Set(["Keule", "Steinschleuder", "Grillhamster", "Axt_1", "Axt_2", "Axt_unq_1", "Schwert_1", "Gold", "Golderz", "Heiltrank", "Jungbrunnentrank", "Kleiner_Heiltrank", "Pilzbrot", "Bier", "Kohle", "Eisenerz", "Kristallerz", "Eisen", "Schild", "Schwert", "Metallschild", "PfeilUndBogen", "Streitaxt", "Schild_1", "Dolch_2", "Grosser_Heiltrank", "Schild_2", "Schild_unq_1", "Schild_unq_2", "Schwert_3", "Axt_3", "Axt_unq_2", "Amulett_1", "Kristall", "Unsichtbarkeitstrank", "Gourmetsuppe", "Raupensuppe", "Buechse", "Kristallstrahl", "Ring_Der_Magie", "Bild1", "Bild2", "Bild3", "Bild4", "Bild5", "Bild6", "Bild7", "Bild8", "Schild_3", "Schwert_4", "Axt_unq_3", "Amulett_2", "Amulett_3", "Axt_4", "Axt_unq_4", "Ring_Des_Feuers", "Holzkiepe", "Grosse_Holzkiepe"]);

/** A boulder put on a tile (brocken.tcl: 30 stones unless the editor's `inhalt` says otherwise). */
export function addBoulder(s: State, tile: number, dx: number, z?: number, content = BOULDER.content, gives?: BoulderKind): Boulder {
  // Lying a hair under the floor's line, it lies on that floor (as the stems, below).
  const i = !isOpen(s, tile) && tile >= s.w && isOpen(s, tile - s.w) ? tile - s.w : tile;
  const b: Boulder = { id: s.nextId++, at: i, dx, ...(z !== undefined ? { z } : {}), content, claim: 0, ...(gives && gives !== "Stein" ? { gives } : {}) };
  (s.boulders ??= []).push(b);
  return b;
}

/** Objects that came into the level (rules' tiles): those of a class with a collision box block a building's box. */
export function addScenery(s: State, objects: LevelObject[]) {
  if (!s.collide) return;
  const boxes = sceneryBoxes(objects, s.collide);
  if (boxes.length) s.scenery = [...(s.scenery ?? []), ...boxes];
}

/**
 * A tile carved: the scenery on it goes (the view's `dug`, the original's the engine: a thing's box in x and y against
 * the half tile round the dug grid node, depth not looked at), and so does the box it blocked with.
 */
export function sceneryDug(s: State, tile: number) {
  if (!s.scenery?.length) return;
  const x = tile % s.w;
  const y = Math.floor(tile / s.w);
  s.scenery = s.scenery.filter(([l, r, t, b]) => !(l < x + 1 && x < r && t < y + 1 && y + 0.35 < b));
}

/** A thing that keeps a building out: left, right, top and foot (tiles), back and front (depth slabs), its class. */
export type SceneryBox = [number, number, number, number, number, number, string?];

/**
 * The boxes of the objects whose class has a collision box (model units: x right, y down from the foot, z; 200 a tile,
 * 100 a depth slab), turned by the object's `rot` about the upright as the view turns its model.
 */
export function sceneryBoxes(objects: LevelObject[], collide: Record<string, number[]>): SceneryBox[] {
  const out: SceneryBox[] = [];
  for (const o of objects) {
    const box = collide[o.cls];
    if (!box) continue;
    const [x0, x1, y0, z0, z1] = box;
    const c = Math.cos(o.rot || 0), sn = Math.sin(o.rot || 0);
    let l = Infinity, r = -Infinity, b = Infinity, f = -Infinity;
    for (const x of [x0, x1])
      for (const z of [z0, z1]) {
        const rx = x * c - z * sn, rz = x * sn + z * c;
        l = Math.min(l, rx), r = Math.max(r, rx), b = Math.min(b, rz), f = Math.max(f, rz);
      }
    const k = (v: number) => Math.round(v * 1000) / 1000;
    out.push([k(o.x + l * 0.005), k(o.x + r * 0.005), k(o.y + y0 * 0.005), k(o.y), k(o.z + b * 0.01), k(o.z + f * 0.01), o.cls]);
  }
  return out;
}

/**
 * The scenery boxes of a class within `range` of a place (level tiles, depth in slabs), nearest first, as
 * `obj_query <obj> -class <cls> -range <r>` finds the things (the distance to a box's foot at its middle; the
 * collision boxes Info_Coll_* stand round their place, so that is where the thing is).
 */
export function sceneryNear(s: State, cls: string, x: number, y: number, z: number, range: number): SceneryBox[] {
  const d = (b: SceneryBox) => Math.hypot((b[0] + b[1]) / 2 - x, b[3] - y, (b[4] + b[5]) / 2 - z);
  return (s.scenery ?? []).filter((b) => b[6] === cls && d(b) <= range).sort((a, b) => d(a) - d(b));
}

/**
 * A template's building stands on its own floor: where our tiles under it dip (the block heights the template stands it
 * on decode a row or two lower than its foot: the Peacers' bar, urw_unq_vodo_002_a, foot at 14.5 over a dip), its row
 * gets a floor at the template's foot (State.floor, eighths from the top), so its work spots (the bar's counter) are
 * stood on as in the original. Over a drop of more than three rows (a real shaft) nothing changes.
 */
function underFloor(s: State, b: Building, footY: number) {
  const f = Math.max(0, Math.min(7, Math.round((footY - b.y) * 8)));
  for (let x = b.x; x < b.x + b.w; x++) {
    const i = b.y * s.w + x;
    if (x < 0 || x >= s.w || b.y + 1 >= s.h || s.tiles[i] !== TILE.OPEN || s.floor[i] < 8) continue;
    let d = 1;
    while (d <= 4 && b.y + d < s.h && s.tiles[(b.y + d) * s.w + x] === TILE.OPEN) d++;
    if (d === 1 || d > 3 || b.y + d >= s.h) continue;
    s.floor[i] = f;
  }
}

/** A treasure barrel or chest: what lies within 0.32 tiles of it goes into it (takeitems.tcl, `-boundingbox {-0.32 -0.32
 * -0.64 0.32 0.32 0.64}`). */
const isTreasure = (cls: string) => cls === "Schatztonne" || cls === "Schatzkiste";
type Placed = Pick<LevelObject, "cls" | "x" | "y" | "z" | "owner" | "gains" | "boxed" | "world">;
/** The barrel among `objects` that takes `o` in, if any. */
export function holderOf<T extends Placed>(objects: readonly T[]): (o: Placed) => T | undefined {
  const holders = objects.filter((t) => isTreasure(t.cls));
  return (o) => holders.find((t) => Math.abs(t.x - o.x) <= 0.32 && Math.abs(t.y - o.y) <= 0.32 && Math.abs(t.z - o.z) <= 0.64);
}
/** What a barrel takes in: an item, or an unowned building (it comes out boxed). */
const intoBarrel = (o: Placed) => !isTreasure(o.cls) && ((ITEMS as readonly string[]).includes(o.cls) || (o.cls in BUILDINGS && !o.owner));
/** An item the rules lay out where the template put it (placeObjects). */
const laidOut = (o: Placed) => LYING.has(o.cls) || o.cls === "Grillpilz" || o.cls === "Pilzstamm" || o.cls === "Stein" || o.cls === "Pilzhut" || (o.cls === "Schatzbuch" && !!o.gains?.length);
/**
 * Whether the rules make a template's thing one of their own (in a barrel, or an item lying about), so the view draws it
 * from the state and never also as the template's scenery: drawn both ways, a book in a closed barrel hung beside it and
 * the opened barrel showed two (2026-11-15).
 */
export function ruledThings<T extends Placed>(objects: readonly T[]): (o: T) => boolean {
  const holder = holderOf(objects);
  // (A creature too, whatever its kind: the carnivorous plant got its model and stood in the start's cave as a still
  // beside the living one, the owner 2026-11-15; one placed outside its aggressivity range is gone, still and all.)
  return (o) => (intoBarrel(o) && !!holder(o)) || laidOut(o) || o.cls in CREATURE || stateDrawn(o.cls) || standingBuilding(o);
}

/**
 * The template's things placeObjects makes state the view draws (the story's people, a door, a switch, the metal gate,
 * the sulphur bridge, a lift, the rail cart and its signs, the sunken ship's pump and pistons, the crystal world's moving things, the
 * tournament's golden hamster): never
 * also the template's scenery. Kept here beside placeObjects, not as a list of the view's own: the metal world's doors and
 * buttons were missing from that list and stood twice, a door that opened still shut beside itself (until 2026-12-02).
 */
export const stateDrawn = (cls: string) =>
  isPerson(cls) || DOORS.has(cls) || cls.startsWith("Schalter_") || cls === "Riesentor" || cls === "Schwefelbruecke" || cls === "Dummy_Obw_goldhamster" || isLift(cls) || cls === "TitanicPumpe" || cls === "TitanicKolben" || cls === "Dampflore" || cls === "Lorenwaggon" || /^Weichensignal_[1-4]$/.test(cls) || CRYSTAL_DRAWN.has(cls) || LAVA_DRAWN.has(cls);

/**
 * A template's building that placeObjects makes a standing building of the rules (drawn from the state, never also as
 * the template's scenery): a clan's (its owner 1..7), or the world's own (owner -1) where it stands unboxed. Not a
 * ladder (its own branch), a lift (the elevators'), the pump, or the start's own (owner 0: the camp's are its boxes).
 */
export const standingBuilding = (o: { cls: string; owner?: number; boxed?: boolean; world?: boolean; mine?: boolean }) =>
  o.cls in BUILDINGS && !isLadder(o.cls) && !isLift(o.cls) && o.cls !== "TitanicPumpe" && (!!o.owner || (!!o.world && !o.boxed) || !!o.mine);

/** A template building's depth in slabs: as its template has it, as far to the front as its box allows. */
export function templateDepth(kind: BuildingKind, z: number): number {
  return Math.max(0, Math.min(frontMost(kind), Math.round(z * 10) / 10));
}

/** A spider's way from its template's info, the script's own values where it gives none (spinne.tcl obj_init). */
export function spiderOf(info?: LevelObject["spider"]): Spider {
  const ways: readonly SpiderWay[] = ["stray", "still", "hang", "dead", "explore"];
  const way = ways.find((w) => w === info?.way) ?? "stray";
  const fallon = info?.fallon === "under" || info?.fallon === "passed" ? info.fallon : "approach";
  return { way, fallon, range: info?.range ?? SPIDER.range, explore: info?.explore ?? SPIDER.explore };
}

/**
 * What a spider leaves where it died (spinne.tcl destroy_myself, Spinne_tot): its body (a barrel of its own kind), a
 * gnome's kick away from the crystal ore of its shell, or by itself `apart` ticks from now (its init erz); or (`apart`
 * "ore": squashed by a trap, its state trapped) that ore at once.
 */
export function spiderRemains(s: State, at: number, dx: number, apart: number | "ore" | null, z?: number) {
  if (apart === "ore") return void Object.assign(addItem(s, "Kristallerz", at, dx), { shell: true as const }, z !== undefined ? { z } : {});
  s.barrels.push({ id: s.nextId++, kind: "Spinne_tot", at, dx: Math.min(0.9, Math.max(0.1, dx)), ...(z !== undefined ? { z } : {}), contents: [{ kind: "Kristallerz", shell: true }], open: -1, opener: 0, emptied: 0, ...(apart !== null ? { apart: s.tick + apart } : {}) });
}

export function placeObjects(s: State, objects: LevelObject[], start = false) {
  for (const o of objects) if (o.lift) (s.story.lifts ??= []).push({ x: o.x, y: o.y, ...o.lift, ...(o.name ? { name: o.name } : {}) });
  // Treasure barrels and chests first: the things placed in one (within 0.32 tiles, takeitems.tcl) go into it.
  const barrels = objects.filter((o) => isTreasure(o.cls)).map((o) => {
    const x = Math.floor(o.x);
    const y = Math.min(s.h - 1, Math.max(0, Math.floor(o.y - 0.01)));
    const b: Barrel = { id: s.nextId++, ...(o.cls === "Schatzkiste" ? { kind: "Schatzkiste" as const } : {}), ...(o.owner ? { owner: o.owner } : {}), at: at(s, x, y), dx: o.x - x, ...(o.z ? { z: o.z } : {}), contents: [], open: -1, opener: 0, emptied: 0 };
    s.barrels.push(b);
    return { o, b };
  });
  const holder = holderOf(objects);
  // The switches and doors made here, set up and paired once all are placed (doors.ts).
  const wired: { o: LevelObject; sw?: Switch; door?: Door }[] = [];
  for (const o of objects) {
    const b = intoBarrel(o) ? barrels.find((x) => x.o === holder(o))?.b : undefined;
    // A thing's music where it stands (the siren's, Fenris's chair's) or its sound marker trigger (music.ts).
    if (!b) objectMusic(s, o);
    if (b) {
      // A building in a barrel (a ladder's, the trap's...) comes out in its box (set_boxed; The owner 11-10 18:58 "all found
      // buildings in barrels are not boxed").
      if (o.cls in BUILDINGS && !o.owner) b.contents.push({ kind: "Kiste", holds: o.cls as BuildingKind });
      else b.contents.push({ kind: o.cls as ItemKind, ...(o.gains?.length ? { gain: pickGain(o.gains, o.x, o.y) } : {}) });
      continue;
    }
    const x = Math.floor(o.x);
    const y = Math.min(s.h - 1, Math.max(0, Math.floor(o.y - 0.01)));
    if (x < 0 || x >= s.w) continue;
    const here = at(s, x, y);
    // A lying thing or a mushroom whose place is a hair under the floor's line (the camp's stems at y 31.x on the
    // floor of row 30) lies on that floor, not inside the rock under it (2026-11-11: "starting resources like
    // stems spawn below ground").
    const lies = o.cls === "Pilz" || (ITEMS as readonly string[]).includes(o.cls);
    // And a creature placed at a ceiling's edge (a spider hanging there, its template's y a hair over the open row's
    // top) is in the open tile under it, never inside the rock.
    const hangs = o.cls in CREATURE && !isOpen(s, here) && here + s.w < s.tiles.length && isOpen(s, here + s.w);
    const i = lies && !isOpen(s, here) && y > 0 && isOpen(s, here - s.w) ? here - s.w : hangs ? here + s.w : here;
    // Every seat gets the start's gnomes (single player is the game; the others share the camp for tests and sims); a
    // clan's own (the voodoo village's, owner 1) are its.
    if (o.cls === "Zwerg") {
      if (o.owner) addGnome(s, ownerSide(s, o.owner), i, o.x - x);
      else if (start) for (let p = 0; p < s.players.length; p++) addGnome(s, p, i, o.x - x);
      // One of the player's own on a piece stamped later is the colony's (the place of death's, lying by its fire:
      // unq_tod, story.tcl GameOver; finale.ts gameOver).
      else addGnome(s, 0, i, o.x - x);
    }
    // A multiplayer map's start points (mpinfoobjs.tcl GnomeStartPoint): the game's beginning makes the seats' gnomes
    // there (versus.ts versusBegin). Anywhere else they are nothing.
    else if (o.cls === "GnomeStartPoint") s.versus?.starts.push({ owner: o.owner ?? 0, at: i, dx: o.x - x });
    // And Capture the Flag's (CF_FlagPoint, CF_FlagRescuePoint): its flags and corners, when a game of that mode begins.
    else if (o.cls === "CF_FlagPoint" || o.cls === "CF_FlagRescuePoint") {
      if (s.versus) (o.cls === "CF_FlagPoint" ? (s.versus.flagPoints ??= []) : (s.versus.corners ??= [])).push({ owner: o.owner ?? 0, at: i, dx: o.x - x, ...(Number.isFinite(o.z) ? { z: o.z } : {}) });
    }
    // An item spawn point (mpinfoobjs.tcl CS_OP_<class>: CounterDiggles' start templates' potions and guns): a barrel
    // with that thing in it, when a Deathmatch or a CounterDiggles game begins (versus.ts).
    else if (o.cls.startsWith("CS_OP_")) {
      const kind = o.cls.slice(6);
      if (s.versus && (ITEMS as readonly string[]).includes(kind)) (s.versus.items ??= []).push({ owner: o.owner ?? 0, kind: kind as ItemKind, at: i, dx: o.x - x, ...(Number.isFinite(o.z) ? { z: o.z } : {}) });
    }
    else if (o.cls === "Pilz") s.mushrooms.push({ id: s.nextId++, at: i, dx: o.x - x, age: o.age ?? 3, grow: MUSHROOM.age, grown: 1, fell: false, claim: 0, ...(Number.isFinite(o.z) ? { z: o.z } : {}) });
    // The giant hamster runs in the Brains' wheel (crystal.ts): no creature of its own until the wheel bursts.
    else if (o.cls === "Riesenhamster" && objects.some((q) => q.cls === "Riesenlaufrad")) placeCrystal(s, o, i);
    else if (o.cls in CREATURE) {
      // Outside its aggressivity range a placed monster deletes itself at once (aggr_events.tcl evt_timer_aggrcheck, 0.2 s
      // after it is made): the player's value when this piece of the world is stamped, so a colony that kills its monsters
      // soon after meeting them finds more of them in the caves it opens later, and one that spares them fewer (aggr.ts).
      const pa = aggrOf(s);
      if (!o.aggr || (pa >= o.aggr[0] && pa <= o.aggr[1])) {
        const c = addCreature(s, o.cls as CreatureKind, i, o.x - x);
        // A spider's way from its template (data.ts SPIDER: stray unless it says).
        if (o.cls === "Spinne") c.spider = spiderOf(o.spider);
        if (o.cls === "Troll" && o.occ && ["guard", "salut", "dicing", "cards", "sleep", "sleepbed"].includes(o.occ)) c.occ = o.occ as Creature["occ"];
        if (o.cls === "Troll" && o.skin !== undefined) c.skin = o.skin;
        if (o.cls === "Troll" && o.weapon && BLOWS.weapon[o.weapon]) c.weapon = o.weapon;
        if (o.cls === "Troll" && o.shield && BLOWS.shield[o.shield]) c.shield = o.shield;
        // (The lava world's dragon mother is no part of the metal world's dragon story.)
        if (o.cls === "Drache" && o.mama) (c.mama = true), ((s.story.lava ??= {}).motherAt = i);
        else if (o.cls === "Drache") s.story.dragon = { id: c.id, state: "asleep", dug: 0 };
        // (Where the template turned and set her, Fenris in his hall too: drache.tcl's fire goes the way she looks; and
        // the training dummies, which stand as they were set: misc_items.tcl, set_anim ... standard ANIM_STILL.)
        if (o.cls === "Drache" || o.cls === "Fenris" || (PUPPETS as readonly string[]).includes(o.cls)) {
          c.rot = o.rot ?? 0;
          if (Number.isFinite(o.z)) c.z = o.z;
        }
        // (His hall is the lava world's: it is made a second on wherever he stands, other lava things there or not.)
        if (o.cls === "Fenris") s.story.lava ??= {};
        if (o.scan) c.scan = o.scan;
        if (o.floor) c.bed = o.floor;
        if (o.cls === "Troll" && o.rot) c.rot = Math.round(o.rot * 100) / 100;
        // A guard's round and its alarm: the points of its name in the same piece (find_info_obj_pos, _alarm).
        if (o.cls === "Troll" && o.name && (c.occ === "guard" || c.occ === "salut")) {
          const tile = (q: LevelObject) => {
            const qx = Math.floor(q.x);
            const here = at(s, Math.max(0, Math.min(s.w - 1, qx)), Math.max(0, Math.min(s.h - 1, Math.floor(q.y - 0.01))));
            return !isOpen(s, here) && here >= s.w && isOpen(s, here - s.w) ? here - s.w : here;
          };
          const points = objects.filter((q) => q.cls.startsWith("Info_Pos_Troll") && q.name === o.name);
          if (points.length) {
            c.round = points.map((q) => ({ nr: q.nr ?? 0, at: tile(q), reach: q.reach ?? 0.5, walk: q.walk ?? [], acts: q.acts ?? [] })).sort((p, q) => p.nr - q.nr);
            if (o.order?.length) c.order = o.order;
            // (It begins at the point it stands nearest: the original's is the first its query returns.)
            c.post = [...c.round].sort((p, q) => Math.abs((p.at % s.w) - (i % s.w)) + Math.abs(Math.floor(p.at / s.w) - Math.floor(i / s.w)) - Math.abs((q.at % s.w) - (i % s.w)) - Math.abs(Math.floor(q.at / s.w) - Math.floor(i / s.w)))[0].nr;
          }
          const alarms = objects.filter((q) => q.cls === "Info_Alarm_Troll" && q.name === o.name).map(tile);
          if (alarms.length) c.alarms = alarms;
        }
        // Its mouth where the template turned it (pflanzen.tcl: the mouth points at roty - 0.4).
        if (o.cls === "Fresspflanze") c.fress = { aim: (((o.rot || 0) - 0.4) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI), open: false, cur: null, next: null, old: 0 };
      }
    }
    // (Lying where the template put them in depth too: the camp's stems lie behind its barrel, urw_unq_start.tcl.)
    else if (o.cls.endsWith("brocken") && o.cls.slice(0, -7) in BOULDERS) addBoulder(s, i, o.x - x, o.z, o.content, o.cls.slice(0, -7) as BoulderKind);
    else if (laidOut(o)) Object.assign(addItem(s, o.cls as ItemKind, i, o.x - x, o.owner ? ownerSide(s, o.owner) : undefined), { z: o.z }, o.gains?.length ? { gain: pickGain(o.gains, o.x, o.y) } : {});
    else if ((TRIGGERS as readonly string[]).includes(o.cls)) s.story.triggers.push({ kind: o.cls as TriggerKind, at: i, dx: Math.round((o.x - x) * 100) / 100, ...(o.z ? { z: o.z } : {}) });
    else if (isPerson(o.cls))
      (s.story.actors ??= []).push({ kind: o.cls, at: i, dx: o.x - x, z: o.z, rot: o.rot, ...(o.lower ? { lower: true } : {}), ...(ON_SCENERY.has(o.cls) ? { y: o.y } : {}), ...(o.cls === "Zuschauer" ? spectator(o) : {}) });
    else if (o.cls.startsWith("Schalter_")) {
      const sw: Switch = { id: s.nextId++, cls: o.cls, at: i, dx: o.x - x, ...(o.cls.startsWith("Schalter_hebel_lore") ? { z: o.z } : {}), ...(o.name ? { name: o.name } : {}), ...(o.target ? { target: o.target } : {}), on: false };
      (s.switches ??= []).push(sw);
      wired.push({ o, sw });
    }
    // The steam cart, its wagons, the signs at its points and its four pieces' marks (Lorenbahn.tcl).
    else if (o.cls === "TitanicPumpe") s.story.pump = { x: o.x, y: o.y, z: o.z };
    else if (o.cls === "TitanicKolben") (s.story.pistons ??= []).push({ x: o.x, y: o.y, z: o.z });
    else if (o.cls === "Dampflore") loreOf(s).home = [o.x, o.y, o.z];
    else if (o.cls === "Lorenwaggon") loreOf(s).wagons++;
    else if (/^Weichensignal_[1-4]$/.test(o.cls)) loreOf(s).signals[Number(o.cls.slice(-1)) - 1] = [o.x, o.y, o.z];
    else if (o.cls === "Info_Lore_Waypoint") {
      if (o.tpl) loreOf(s).origin[o.tpl - 1] = [o.x, o.y];
    }
    else if (DOORS.has(o.cls)) {
      const door: Door = { id: s.nextId++, cls: o.cls, at: i, dx: o.x - x, z: o.z, rot: o.rot, ...(o.name ? { name: o.name } : {}), open: false, ...(TROLL_DOORS.has(o.cls) ? { hp: 1 } : {}) };
      (s.doors ??= []).push(door);
      wired.push({ o, door });
    }
    else if (o.cls === "Riesentor") s.story.gate = { at: i, dx: o.x - x, z: o.z, open: false };
    else if (isLift(o.cls)) {
      // Its track: the open shaft below the drive (the engine: scanned down from the drive while the shaft holds).
      let bottom = Math.floor(i / s.w);
      while (bottom + 1 < s.h && s.tiles[(bottom + 1) * s.w + (i % s.w)] === TILE.OPEN) bottom++;
      if (bottom > Math.floor(i / s.w) + 1) (s.elevators ??= []).push({ id: s.nextId++, at: i, owner: o.owner ? ownerSide(s, o.owner) : 0, bottom, cab: Math.floor(i / s.w) + 1, rider: null, ...(o.cls === "Dampfaufzug" ? { fast: true as const } : {}), ...(o.cls === "Kristallaufzug" ? { beam: true as const } : {}) });
    }
    else if (placeMetal(s, o, i) || placeCrystal(s, o, i) || placeLava(s, o) || placeFinale(s, o)) continue;
    // A dead spider (Spinne_tot): its body to kick open, which (its `init` erz, three times in ten when random) falls
    // apart by itself a second in.
    else if (o.cls === "Spinne_tot") spiderRemains(s, i, o.x - x, o.init === "erz" || ((o.init ?? "random") === "random" && Math.abs(Math.floor(o.x * 7 + o.y * 13)) % 10 < SPIDER.shell * 10) ? SPIDER.apart : null, o.z);
    else if (o.cls.startsWith("Info_")) {
      // (A troll guard's point keeps its round's parts, as placeObjects reads them for a guard of its piece: a troll the
      // story sends later walks the round of that name wherever it is: t_procs.tcl find_info_obj_pos, no range.)
      const guard = o.cls === "Info_Pos_Troll" && o.name ? { name: o.name, nr: o.nr ?? 0, reach: o.reach ?? 0.5, walk: o.walk ?? [], acts: o.acts ?? [], at: !isOpen(s, here) && here >= s.w && isOpen(s, here - s.w) ? here - s.w : here } : undefined;
      (s.story.infos ??= []).push({ cls: o.cls, x: o.x, y: o.y, z: o.z, ...(o.role ? { role: o.role } : {}), ...(guard ? { guard } : {}) });
    }
    else if (o.cls === "Fee") (s.story.fairies ??= []).push({ x: o.x, y: o.y, z: o.z });
    else if (o.cls.startsWith("Misc_SchwefelSrc_")) (s.story.vents ??= []).push({ x: o.x, y: o.y, z: o.z, k: o.cls.slice(-1) });
    // Water's sources, drains, pipes and stoppers (wasser.tcl), in the rules' tiles.
    else if (/^(Wasser|GulliSuper)/.test(o.cls) || o.cls === "Sulfur" || o.cls === "Lava") addSource(s, o.cls, o.x, o.y, o);
    // A clan's camp (urw_unq_vodo_001: the voodoo clan's fireplace and tent, owner 1, and two PseudoZwerg).
    else if (o.owner && o.cls === "PseudoZwerg") (s.story.waiting ??= []).push({ owner: clanOf(s, o.owner), at: i, dx: o.x - x, female: !!o.female });
    // (The Peacers' village too, urw_unq_vodo_002..007: its brewery, chopping block, guard house, trap and door.) And
    // a standing building of nobody's (owner -1): the world's own (WORLD_OWNER), as the tournament's brewery and the
    // fireplace in the cave under the stands (obw_wettkampf), until a script hands it over (Trigger_Tournament
    // `change_owner 0`). Dropped, they stood as the template's scenery that no rule could ever give the colony. And one
    // of the player's own (owner 0, standing: `mine`), the colony's: the place of death's campfire (unq_tod), which
    // burns and shines until its scene puts it out (gameover).
    else if (standingBuilding(o)) {
      const kind = o.cls as BuildingKind;
      const w = BUILDINGS[kind].w;
      const b: Building = { id: s.nextId++, owner: o.mine ? 0 : o.owner ? ownerSide(s, o.owner) : clanOf(s, WORLD_OWNER - CLAN0 + 1), kind, x: Math.max(0, Math.round(o.x - w / 2)), y, w, built: true, progress: 0, box: 0, pack: false, have: {}, slots: {}, order: null, work: 0, worker: 0, sleeper: 0 };
      // Where the template stands it in depth (the Peacers' bar at 2.32, deep in its cave: at the usual 9 it stood
      // out before the cave, the owner 2026-11-22 "too much to the front. It should be in the cave").
      if (Number.isFinite(o.z)) b.z = templateDepth(kind, o.z);
      // Its hit points as the editor left them (genericprod.tcl Editor_Set_Info hitpoints, of 1): the hermit's farm
      // stands at 0.1, burning (show_damage) as the player finds it (2026-11-14 "should be burning i guess?").
      if (o.hp !== undefined && o.hp < 1) b.hp = Math.max(0.01, o.hp);
      // Trigger_FirstContact: the voodoo fireplace grills ten mushrooms (`set_prod_slot_cnt $fs Grillpilz 10`). (A
      // skirmish's seats have no story: their fires are as any.)
      if (kind === "Feuerstelle" && o.owner && !s.versus) (b.slots = { Grillpilz: 10 }), (b.order = { item: "Grillpilz", left: 10 });
      s.buildings.push(b);
      underFloor(s, b, o.y);
    }
    // A found ladder lies in its box (the templates' `set_boxed $objhandle true`, owner -1; The owner 11-09 09:37 "I expect a
    // box not a single segment of ladder", 11-10 18:53 "random finds: boxed"): the colony's to fetch and set up.
    else if (isLadder(o.cls) && !o.owner && o.boxed) {
      addBox(s, o.cls as BuildingKind, 0, i, o.x - x);
    }
    // And a building of the player's in its box (owner 0, `set_boxed 1`): the sandbox starts' campfires, in their
    // templates or put down by the level's script (world/sandbox.ts), the colony's to set up.
    else if (o.cls in BUILDINGS && !o.owner && !o.world && o.boxed && !isLift(o.cls)) {
      const box = addBox(s, o.cls as BuildingKind, 0, i, o.x - x);
      if (Number.isFinite(o.z)) box.z = o.z;
    }
    // A clan's ladder stands where it is put, a standing ladder any gnome climbs (its rungs: world.ts onLadder); one of
    // nobody's (set_owner -1: the tournament's crystal ladder up from the golden hamster) is the world's, not the
    // colony's to pack.
    else if (isLadder(o.cls) && !s.buildings.some((b) => isLadder(b.kind) && b.x === x && b.y === y)) {
      s.buildings.push({ id: s.nextId++, owner: o.owner ? ownerSide(s, o.owner) : o.world ? clanOf(s, WORLD_OWNER - CLAN0 + 1) : 0, kind: o.cls as BuildingKind, x, y, w: 1, built: true, progress: 0, box: 0, pack: false, have: {}, slots: {}, order: null, work: 0, worker: 0, sleeper: 0 });
    }
  }
  setUpDoors(s, wired);
}

/**
 * The window grows down to `h` rows (a level of the whole map's width: the tiles' indices stay): earth, or stone where
 * the bands put it; black fog; nothing marked.
 */
export function growRows(s: State, h: number) {
  if (h <= s.h || s.level.stone === undefined) return;
  // (The side bands go on down with the map as it moves: growth.ts moveMap.)
  const bands = stoneBands(1e9, s.level.funnel !== false);
  for (let y = s.h; y < h; y++)
    for (let x = 0; x < s.w; x++) {
      s.tiles.push(stoneAt(s.level.stone, s.level.x0 + x, s.level.y0 + y, bands, 1e9) ? TILE.GRANITE : TILE.EARTH);
      s.floor.push(8);
    }
  for (const p of [...s.players, ...s.clans]) if (p?.fog) for (let k = s.w * s.h; k < s.w * h; k++) p.fog.push(0);
  s.h = s.level.h = h;
}

/**
 * The clothes and hair colours by clan and gender (z_methods.tcl init: `txtvarlist`, `hairlist`, two hex digits: the
 * lower body's and the upper body's index into the gnomes' texture lists). The clan is the object's race, its owner's
 * (CampaignInit.tcl `set_ownerrace n n`): 0 the player's colony, 1 the voodoo clan (the Peacers: the men's hair
 * Dummy_Voodoo_haare_a, the women's _b), 2 the Knockers, 3 the Brains (the men's glasses, Dummy_Brain_Brille), 4 the
 * Vampires. Until 2026-12-03 every clan was dressed as the voodoo clan.
 */
const LOOKS: Record<"male" | "female", { cloth: string[]; hair: number[] }[]> = {
  male: [
    { cloth: ["00", "11", "22", "33", "44"], hair: [0, 0, 0, 1, 1, 2, 3, 4, 4] },
    { cloth: ["55", "66"], hair: [0, 0, 0, 1, 1, 2, 2] },
    { cloth: ["77", "88"], hair: [0, 0, 1, 1, 1, 3, 4, 4] },
    { cloth: ["99", "9A"], hair: [0, 0, 1, 1, 2] },
    { cloth: ["AB"], hair: [0, 0, 0, 2] },
  ],
  female: [
    { cloth: ["00", "01", "02", "03", "04", "10", "11", "12", "13", "14", "20", "21", "22", "23", "24", "30", "31", "32", "33", "34", "40", "41", "42", "43", "44"], hair: [0, 2, 3, 4] },
    { cloth: ["55", "66"], hair: [7, 8, 9, 10, 11, 12] },
    { cloth: ["77", "87"], hair: [0, 2, 3, 4] },
    { cloth: ["98"], hair: [1, 1, 1, 1, 13] },
    { cloth: ["A9"], hair: [1, 1, 1, 13] },
  ],
};
/** A race's clothes and hair colours by gender (a race beyond the five: the plain ones, z_methods.tcl's default). */
export const looksOf = (race: number, female: boolean) => LOOKS[female ? "female" : "male"][race] ?? { cloth: ["00"], hair: [0] };

/** A side's clan (race) for its gnomes' looks and learning: its own (a skirmish's), else the colony 0 and a computer
 * clan its template owner (the voodoo clan 1). */
export const raceOf = (s: State, owner: number) => (owner >= CLAN0 ? s.clans[owner - CLAN0] : s.players[owner])?.race ?? (owner >= CLAN0 ? owner - CLAN0 + 1 : 0);

/** A clothing code none of its clanmates of its gender wears yet (else any), a hair colour from its list. */
export function lookFor(s: State, owner: Seat, id: number, female: boolean): { cloth: string; hair: number } {
  const set = looksOf(raceOf(s, owner), female);
  const worn = new Set(s.gnomes.filter((g) => g.owner === owner && g.female === female && g.look).map((g) => g.look!.cloth));
  const free = set.cloth.filter((c) => !worn.has(c));
  const pick = (xs: string[] | number[], salt: number) => xs[(Math.imul(id + salt, 2246822519) >>> 0) % xs.length];
  return { cloth: pick(free.length ? free : set.cloth, 3) as string, hair: pick(set.hair, 7) as number };
}

/** How old a gnome is, in ticks (one from before ages were kept: as any but the first five). */
/**
 * A blow's or a trap's harm to a gnome (the engine's cause_damage): none while an invulnerability potion works (magie.tcl
 * Unverwundbarkeitstrank, z_methods.tcl set_invulnerability: the engine's flag lets no blow through). What it took.
 * (Hunger, tiredness, old age, drowning and sulphur take its life through its attributes, not as blows: not stopped.)
 */
export function wound(s: State, g: Gnome, damage: number): number {
  if (g.immune && g.immune > s.tick) return 0;
  g.hp -= damage;
  return damage;
}
/** Unseen by monsters (set_invisibility: the engine's cloaked flag): an invisibility potion working. */
export const cloaked = (s: State, g: Gnome) => !!g.cloak && g.cloak > s.tick;
/** A gnome set alight (z_methods.tcl burn: a flamethrower's flames, a dragon's breath), unless it burns already: for
 * 3 s (evt_burnend), the fire on it (particle 27) for the view. */
export function burn(s: State, g: Gnome) {
  if (g.burning !== undefined) return;
  g.burning = s.tick + BURN.time * TICKS_PER_S;
}

export const ageOf = (s: State, g: Gnome) => s.tick - (g.born ?? s.tick - AGE.other);
/** How grey: 0 not, 1 greying (past 22 days), 2 white (past 23). */
export const oldOf = (s: State, g: Gnome) => (g.baby ? 0 : ageOf(s, g) > AGE.white * AGE.day ? 2 : ageOf(s, g) > AGE.grey * AGE.day ? 1 : 0);

export function addGnome(s: State, owner: Seat, tile: number, dx = 0.5, female?: boolean): Gnome {
  const id = s.nextId++;
  // The colony's first five, in the game's first two hours, are 7, 6, 4, 3 and 1 days old; any other 1200 s.
  const mates = s.gnomes.filter((g) => g.owner === owner).length;
  const born = s.tick - (owner < CLAN0 && mates < AGE.first.length && s.tick < 2 * CLOCK.hourTicks ? AGE.first[mates] * AGE.day : AGE.other);
  const [isFemale, name] = genderAndName(s, owner, id, female);
  const g: Gnome = {
    id,
    owner,
    name,
    female: isFemale,
    look: lookFor(s, owner, id, isFemale),
    born,
    at: tile,
    dx,
    path: [],
    step: 0,
    stepLen: 0,
    job: null,
    busy: 0,
    userAt: -99999,
    rest: 0,
    hat: "",
    hatting: null,
    carry: null,
    box: null,
    inv: [],
    weapon: null,
    hit: 999,
    nutrition: START_NEEDS,
    alertness: START_NEEDS,
    hp: 1,
    mood: MOOD.start,
    sleeping: false,
    xp: Object.fromEntries(SKILLS.map((k) => [k, 0])) as Record<Skill, number>,
    face: 1,
    idle: 0,
    shift: { start: autoShift(s, owner), len: CLOCK.shift },
    auto: true,
    told: false,
    wait: null,
  };
  s.gnomes.push(g);
  // (`[gethours]<1.0`: the game's first hour, its hours counted on from the start, never the clock's hour of a later
  // day: a gnome made at the start of the twelfth hour was married off too.)
  if (s.tick < CLOCK.hourTicks) marry(s, g);
  return g;
}

/**
 * The colony's first couples (z_methods.tcl init, in the game's first hour: "the 3rd and 4th gnome's leisure is
 * matched to the 1st and 2nd's of the other gender", Thomas's wish): a new gnome takes the first of the other gender
 * with no partner yet as its partner, the two on the same working time (the early one while that gender has only one,
 * else the late one); finding none free, it works the early time.
 */
function marry(s: State, g: Gnome) {
  const others = s.gnomes.filter((o) => o !== g && o.owner === g.owner && o.female !== g.female && !o.baby);
  for (const o of others) {
    if (o.partner === undefined) {
      const start = others.length < 2 ? 0 : 6;
      g.partner = o.id;
      o.partner = g.id;
      g.shift = { start, len: CLOCK.shift };
      o.shift = { start, len: CLOCK.shift };
      return;
    }
    g.shift = { start: 0, len: CLOCK.shift };
  }
}

/**
 * A new gnome's working time (baby.tcl auto_choose_workingtime: count the colony's shifts starting near 0 against
 * those near 6, and start at the other one), so half the colony works while the other half rests.
 */
export function autoShift(s: State, owner: Seat): number {
  let early = 0;
  for (const g of s.gnomes) if (g.owner === owner) early += g.shift.start < 3.5 || g.shift.start > 9.5 ? 1 : -1;
  return early > 0 ? 6 : 0;
}

/** The hour on the clock (0..12). */
export const hourOf = (s: State) => (s.tick / CLOCK.hourTicks) % CLOCK.hours;

/** Is it the gnome's working time? */
/** The gnomes whose fixed workplace this is (the gnome's preference: several may share one, the owner 2026-11-17 16:32
 * "campfire should allow multiple dwarfs assigned"). */
export const preferring = (s: State, b: Building): Gnome[] => s.gnomes.filter((g) => g.prefer === b.id);

/** A gnome's fixed workplace (prod_gnome_get_preferred_workplace), if it still stands as its clan's. */
export const workplaceOf = (s: State, g: Gnome): Building | undefined => (g.prefer ? s.buildings.find((b) => b.id === g.prefer && b.owner === g.owner) : undefined);

/** The gnomes whose fixed workplace this is that are there to work it (on their shift, gears on, awake). */
export function assignees(s: State, b: Building): Gnome[] {
  return preferring(s, b).filter((a) => working(s, a) && a.auto && !a.sleeping);
}

export function working(s: State, g: Gnome): boolean {
  if (g.shift.len >= CLOCK.hours) return true;
  return (hourOf(s) - g.shift.start + CLOCK.hours) % CLOCK.hours < g.shift.len;
}

export function addCreature(s: State, kind: CreatureKind, tile: number, dx = 0.5): Creature {
  const c: Creature = { id: s.nextId++, kind, at: tile, dx: Math.min(0.9, Math.max(0.1, dx)), path: [], step: 0, stepLen: 0, hp: CREATURE[kind].hp, face: 1, home: tile, target: 0, cool: 0, wait: 10 + (s.nextId % 20), hunted: false, hit: 999 };
  s.creatures.push(c);
  return c;
}

/**
 * A new thing lying at a tile. `owner`: whose it is (docs/ownership.md): made at a building, the building's side; felled
 * or caught by a gnome, the gnome's; left out, nobody's (the original's -1: the world's things, a creature's drop, a
 * stone found in the rock).
 */
export function addItem(s: State, kind: ItemKind, tile: number, dx = 0.5, owner?: number): Item {
  const it: Item = { id: s.nextId++, kind, at: tile, dx: Math.min(0.9, Math.max(0.1, dx)), claim: 0, ...(owner !== undefined ? { owner } : {}) };
  s.items.push(it);
  return it;
}

/**
 * A thing taken out of the game wherever it is (`del $ObjID`: lying about or on a store's shelf, in a gnome's pockets
 * or hands, still in a barrel), by its id, which it keeps all the way (Held, a barrel's contents). True if it was there.
 */
export function destroyThing(s: State, id: number): boolean {
  let found = false;
  const n = s.items.length;
  s.items = s.items.filter((it) => it.id !== id);
  found ||= s.items.length !== n;
  for (const g of s.gnomes) {
    const k = g.inv.length;
    g.inv = g.inv.filter((h) => h.id !== id);
    found ||= g.inv.length !== k;
    if (g.what?.id === id) (found = true), emptyHands(g);
    // (What it fought with was one of its things: gone, it fights with what it has left.)
    if (g.weapon && !g.inv.some((h) => h.kind === g.weapon)) g.weapon = null;
    if (g.shield && !g.inv.some((h) => h.kind === g.shield)) g.shield = null;
  }
  for (const b of s.barrels) {
    const k = b.contents.length;
    b.contents = b.contents.filter((c) => c.id !== id);
    found ||= b.contents.length !== k;
  }
  return found;
}

/** What an energy source holds now. */
/** A sleeping place's free bed (a tent: 0), -1 when it is full. */
export function freeBed(b: Building): number {
  const beds = BEDS[b.kind]?.beds;
  if (!beds) return -1;
  if (!beds.length) return b.sleeper ? -1 : 0;
  return beds.findIndex((_, k) => !b.guests?.[k]);
}

/**
 * The bed a gnome takes in a bedroom (z_spare_procs.tcl sparetime_slp_start, sparetime_check_in): beside its partner
 * when the partner lies in one of the room's pairs of beds and the other of the pair is free (get_partner_seat: the
 * seat `^ 1`; the industrial and the luxury bedroom), else one of the free beds at random (get_random_seat).
 */
export function bedFor(s: State, b: Building, g: Gnome): number {
  const beds = BEDS[b.kind]?.beds ?? [];
  const free = beds.map((_, k) => k).filter((k) => !b.guests?.[k]);
  if (!free.length) return -1;
  const mate = g.partner ? (b.guests ?? []).indexOf(g.partner) : -1;
  if (mate >= 0 && PARTNER_BEDS.has(b.kind) && free.includes(mate ^ 1)) return mate ^ 1;
  return free[Math.floor(random(s) * free.length)];
}
/** The bedrooms whose beds stand in pairs (their scripts' get_partner_seat). */
const PARTNER_BEDS = new Set<BuildingKind>(["Industrieschlafzimmer", "Luxusschlafzimmer"]);

export const energyOf = (b: Building) => b.energy ?? ENERGY[b.kind]?.max ?? 0;

/** The source a workplace's next job takes its energy from (the fullest that qualifies), null when none does;
 * undefined for a workplace that needs none. */
export function energySource(s: State, b: Building): Building | null | undefined {
  const use = ENERGY_USE[b.kind];
  if (!use || use.job <= 0) return undefined;
  let best: Building | null = null;
  for (const o of s.buildings) {
    const e = ENERGY[o.kind];
    if (!e || o.owner !== b.owner || !o.built || o.pack || e.cls < use.cls || energyOf(o) < use.job) continue;
    if (Math.abs(o.x + o.w / 2 - (b.x + b.w / 2)) >= e.range) continue;
    if (!best || energyOf(o) > energyOf(best)) best = o;
  }
  return best;
}

/** The store whose shelf an item is on: a standing one (packed or gone, its things just lie there). */
export function storeOf(s: State, it: Item): Building | null {
  if (it.store === undefined) return null;
  return s.buildings.find((b) => b.id === it.store && b.kind === "Lager" && b.built && !b.pack) ?? null;
}

/** What a store's switches take in (lager.tcl get_classes_to_store; boxes: the owner's own). */
export function storable(s: State, b: Building, it: Item): boolean {
  if (it.store !== undefined && storeOf(s, it)) return false;
  if (it.kind === "Kiste") return !!b.store?.includes("boxes") && it.owner === b.owner && it.to === undefined;
  // Its owner's things or nobody's (lager.tcl store_items: `-owner {[get_owner this] -1}`).
  return mayTake(b.owner, it) && (Object.keys(STORE.of) as StoreKind[]).some((k) => k !== "boxes" && b.store?.includes(k) && STORE.of[k].includes(it.kind));
}

/** A shelf place of a store for one more thing of this kind (a place of its kind with room, else an empty one), or -1. */
export function shelfFor(s: State, b: Building, kind: ItemKind): number {
  const on: ItemKind[][] = Array.from({ length: STORE.slots }, () => []);
  for (const it of s.items) if (it.store === b.id && it.slot !== undefined && on[it.slot]) on[it.slot]!.push(it.kind);
  if (kind !== "Kiste") {
    const k = on.findIndex((x) => x.length > 0 && x.length < STORE.per && x[0] === kind);
    if (k >= 0) return k;
  }
  return on.findIndex((x) => x.length === 0);
}

/**
 * What a seat's workshop of this kind offers. The treadmill and the furniture workshop (energy) are kept from the
 * players until the metal world (2026-11-12 09:45: energy is post jungle; "hidden energy and elevator for the
 * hippie clan base ... have to work for full jungle story but don't need to be inventable buildable"); the computer
 * clans have them, and a built one works for anybody. Past the gate (the story's Uebergang_Urw_Met) they are the
 * players' too, and a skirmish's or a sandbox's from the start (neither has a story to keep them for).
 */
export const LATER: readonly string[] = ["Laufrad", "Tischlerei"];
/** Whether this seat is kept from it still. */
export const later = (s: State, seat: number, item: string) => seat < CLAN0 && LATER.includes(item) && !s.versus && !s.sandbox && !s.story.events?.includes("Uebergang_Urw_Met");
export const offers = (s: State, seat: number, kind: BuildingKind): readonly string[] => BUILDINGS[kind].items.filter((x) => !later(s, seat, x));

/** The experience inventing `item` takes (tttinvent_*), or null when it can't be invented. */
export function inventNeed(item: string): Partial<Record<Skill, number>> | null {
  return (item in BUILDINGS ? INVENT[item as BuildingKind] : PRODUCTS[item as ItemKind]?.invent) ?? null;
}

let preinv: string[] | null = null;
/**
 * What every side knows from the first moment: every workshop's tttpreinv (the fireplace's tent and grilled mushroom,
 * the chopping block's ladder, the brewery's beer, the smithy's shield, the smelter's iron...). The original defines
 * each one's blueprint with the default 1 (genericprod.tcl `def_attrib Bp$itemtype 0 1 1`, every other product's 0:
 * `add_prod_item`), and a blueprint is an owner's attribute, so every owner has them from the start, whoever invents
 * or owns the workshop (docs/engine-re.md "Bp<Class>"). Until 2026-12-03 they came only with inventing their
 * workshop, so one got another way made none of them: the brewery Odin's tournament hands over (Trigger_Tournament
 * `set_owner $brewery 0`, then "produce one keg of mushroom beer"), the ship's pump the story gives (it had a line of
 * its own for its one product), a clan's chopping block or smithy, a workshop's box found lying about. The energy
 * ones (LATER) still wait for the gate.
 */
export const preinvented = (s: State | null, seat: number): string[] =>
  (preinv ??= [...new Set(["Feuerstelle", "Zelt", "Grillpilz", ...Object.values(BUILDINGS).flatMap((d) => d.preinv)])]).filter((x) => !(s ? later(s, seat, x) : seat < CLAN0 && LATER.includes(x)));
/** Whatever of it a side doesn't know yet (an old game's, or past the gate), known now. */
export function knowPreinvented(s: State) {
  for (const [seat, p] of [...s.players.map((p, i) => [i, p] as const), ...s.clans.map((c, i) => [CLAN0 + i, c] as const)]) if (p) for (const x of preinvented(s, seat)) if (!p.known.includes(x)) p.known.push(x);
}

/** The order of erfinden_a/b/c clips this gnome thinks an invention out with (data.ts INVENT_PLANS). */
export function inventPlan(g: Gnome, item: string): string {
  const need = inventNeed(item);
  if (!need || !Object.values(need).some((v) => v > 0)) return INVENT_PLANS[4];
  const past = Object.entries(need).reduce((a, [k, v]) => a + Math.max(0, g.xp[k as Skill] - v), 0);
  return INVENT_PLANS[Math.min(10, Math.floor(past * 80))];
}
/** Ticks thinking out an invention takes this gnome. */
export const inventTicks = (g: Gnome, item: string) => ((inventPlan(g, item).length * INVENT_FRAMES.think + INVENT_FRAMES.done) * TICKS_PER_S) / 10;

/** Whether this gnome knows enough to invent it. */
export const smartEnough = (g: Gnome, item: string) => {
  const need = inventNeed(item);
  return !!need && Object.entries(need).every(([k, v]) => g.xp[k as Skill] >= v);
};

/** Whether a gnome of the colony knows enough to invent it (its question mark white, not red). */
export const inventable = (s: State, seat: Seat, item: string) => s.gnomes.some((g) => g.owner === seat && smartEnough(g, item));

/** Sets a production slot's count (0 clears it); the slot worked on moves to the next one when its own runs out. */
/**
 * How many of these a side has: its own and nobody's, lying or shelved, and what its gnomes carry (docs/ownership.md).
 * Every grilled mushroom in the world counted as the player's until 2026-11-22: the Peacers' fifty at their own fires
 * made the colony feel well stocked, so it never cooked and never said it was starving (the owner: "no cooking happening");
 * then until 2026-12-03 whatever lay away from another side's buildings did, a guess the things' own owners replaced.
 */
export function stockOf(s: State, seat: Seat, kinds: readonly ItemKind[]): number {
  // Its own things and nobody's, lying or shelved (docs/ownership.md; before 2026-12-03 a guess by whose buildings
  // they lay near), and what its gnomes carry.
  const lying = s.items.filter((i) => kinds.includes(i.kind) && mayTake(seat, i)).length;
  return lying + s.gnomes.filter((g) => g.owner === seat && g.carry && kinds.includes(g.carry)).length;
}

export function setSlot(b: Building, item: string, count: number) {
  if (count === 0) delete b.slots[item];
  else b.slots[item] = count;
  if (b.order?.item === item) b.order = count === 0 ? null : { item: b.order.item, left: count };
  if (!b.order) {
    const first = Object.entries(b.slots)[0];
    b.order = first ? { item: first[0] as ItemKind, left: first[1] } : null;
    b.work = 0;
  }
}

/** Turns to another slot (its materials are at hand, the current one's aren't); work done on the current is lost. */
export function switchSlot(b: Building, item: string) {
  if (b.order?.item === item || !b.slots[item]) return;
  b.order = { item: item as ItemKind, left: b.slots[item] };
  b.work = 0;
}

/** A box with a building packed in it (Halbzeug_kiste). */
export function addBox(s: State, holds: BuildingKind, owner: Seat, tile: number, dx = 0.5): Item {
  const it = addItem(s, "Kiste", tile, dx);
  it.holds = holds;
  it.owner = owner;
  return it;
}

/**
 * A lying thing into an inventory or a gnome's hands and back (beamto_inv, beamto_world): everything that makes it
 * itself goes along (a box's building and clan, a dead gnome's cap, a book's lesson). One pair for every way in and
 * out, so no road drops a field: picking a book up lost what it teaches (2026-11-17, books are picked up in the
 * original); carrying a cap by hand lost whose it was.
 */
/**
 * A thing taken up by a gnome of `owner`'s side: from then on that side's (z_procs.tcl beamto_inv: `set_owner $item
 * $my_owner`, a box with the building in it too).
 */
export function held(it: Item, owner: number): Held {
  return { id: it.id, kind: it.kind, owner, ...(it.holds ? { holds: it.holds } : {}), ...(it.cap ? { cap: it.cap } : {}), ...(it.gain ? { gain: it.gain } : {}) };
}
/** A thing laid down by a gnome of `owner`'s side (put down, stored, dropped at its death): that side's. */
export function laid(h: Held, at: number, dx: number, owner: number): Item {
  return { id: h.id, kind: h.kind, at, dx, claim: 0, owner, ...(h.holds ? { holds: h.holds } : {}), ...(h.cap ? { cap: h.cap } : {}), ...(h.gain ? { gain: h.gain } : {}) };
}
/**
 * Whether a gnome takes this thing on its own: its side's or nobody's (the original's `-owner {own -1}`: z_spare_procs.tcl
 * eating, lager.tcl store_items). Told by the player it takes anything it sees, another side's too (stealing: beamto_inv).
 */
export const mayTake = (owner: number, it: Item) => it.owner === undefined || it.owner === owner;

/** Into its hands, as itself; a box keeps what it holds and whose it is (`box`) too. */
export function takeInHand(g: Gnome, h: Held) {
  g.carry = h.kind;
  g.what = h;
  g.box = h.kind === "Kiste" && h.holds ? { id: h.id, holds: h.holds, owner: g.owner } : null;
}
/** Its hands empty again (what it held is used up, or is somewhere else now). */
export function emptyHands(g: Gnome) {
  g.carry = null;
  g.box = null;
  g.what = undefined;
}
/** What it carries as itself: the thing it took up, or (an older game's, or one made in its hands) a new one. */
export function inHand(s: State, g: Gnome): Held | null {
  if (!g.carry) return null;
  if (g.what?.kind === g.carry) return g.what;
  if (g.box) return { id: g.box.id, kind: "Kiste", holds: g.box.holds, owner: g.box.owner };
  return { id: s.nextId++, kind: g.carry, owner: g.owner };
}

/** Takes an item up: it keeps who it is (its id, a box's building, a cap's gnome) while carried. */
export function pickUp(s: State, g: Gnome, it: Item) {
  takeInHand(g, held(it, g.owner));
  s.items = s.items.filter((x) => x !== it);
}

/** Puts what it carries down where it stands. */
export function putDown(s: State, g: Gnome) {
  const h = inHand(s, g);
  if (!h) return;
  s.items.push(laid(h, g.at, Math.min(0.9, Math.max(0.1, g.dx)), g.owner));
  emptyHands(g);
}

export const isOpen = (s: State, i: number) => s.tiles[i] === TILE.OPEN;
export const diggable = (s: State, i: number) => (s.tiles[i] === TILE.EARTH || s.tiles[i] === TILE.SAND) && !holdsUp(s, i);

/** An open tile of a planned cave not yet dug to the cave's depth: it is dug once more, from where it stands. */
export const deepenable = (s: State, i: number) => s.tiles[i] === TILE.OPEN && sides(s).some((p) => p.caves?.includes(i)) && !s.deep.includes(i);

/** The ground a mushroom or a building stands on (the tile right under it, when it has no floor of its own): left. */
/**
 * The tunnel tool's pillar lattice (the original's marquee, mode 1): of a dragged rectangle only the cells with
 * `((y - 1) / 2 & (x - 1) / 2 & 1) == 0` in map coordinates are marked, so wide marks become 2-wide tunnels with 2×2
 * pillars between them on a 4-tile pitch. And only rock a gnome can dig.
 */
export function markable(s: State, i: number, seat?: number): boolean {
  // Under the black fog anything may be planned, the player can't know what is there (the engine: the material
  // gate only where the player's fog is off; The owner 11-09 01:26 "planning reveals what's behind the black fog"); what
  // turns out undiggable is dropped from the plan when the fog lifts there (fog.ts dropUnseenMarks).
  if (seat !== undefined && s.players[seat]?.fog?.[i] === 0) return i >= 0 && i < s.tiles.length && !pillar(s, i);
  if (!diggable(s, i)) return false;
  // Only the lattice: tunnels are two wide and never touch (the owner 11-08 11:03).
  if (pillar(s, i)) return false;
  // The rest of the original's test of a tunnel cell (the engine, docs/engine-re.md "Where you may dig"): it and
  // the cell below aren't planned as a cave, and beside it and below it (left, right, below-left, below, below-right)
  // nothing is dug right through to a cave's back wall. So a tunnel never runs along or over a dug cave: it comes in
  // at the mouth, whose edges stay at a tunnel's depth. Only caves the colonies dug: of a found cave the level keeps
  // "deep" more coarsely than the original's depth byte (its sloping edges count as deep), and the test would shut
  // tunnels out of where the original lets them in (the camp's sides); there the map's hard rock does the guarding.
  // (A colony's cave: a tile of its stamps; the planned list loses each tile as it is dug, so it doesn't say.)
  let stamped: Set<number> | undefined;
  const colony = (n: number) => (stamped ??= new Set(sides(s).flatMap((q) => (q.caveStamps ?? []).flatMap((c) => caveTiles(s, c.size, c.x, c.y) ?? [])))).has(n);
  const dug = (n: number) => s.tiles[n] === TILE.OPEN && s.deep.includes(n) && (sides(s).some((q) => q.caves?.includes(n)) || colony(n));
  const p = seat === undefined ? undefined : side(s, seat);
  if (p?.caves?.length && p.marks.length && [i, i + s.w].some((t) => p.caves!.includes(t) && p.marks.includes(t))) return false;
  const x = i % s.w;
  for (const [dx, dy] of [[-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) {
    const xx = x + dx;
    const n = i + dy * s.w + dx;
    if (xx < 0 || xx >= s.w || n >= s.tiles.length) continue;
    if (dug(n)) return false;
  }
  // Nor right under a cave's floor (2026-11-17 20:38 "This shaft so close to cave mouth shouldn't be allowed"): the
  // stamp wants solid rock under its mouth (the engine: below and below-left deeper than 10, `caveFaults`), and a
  // shaft dug there afterwards, which the original's tunnel test lets through, takes that floor away. So the row under
  // a colony's cave, dug or planned, stays rock; the mouth's lips are a tunnel's and a shaft may go down beside them.
  if (i >= s.w)
    for (const dx of [-1, 0, 1]) {
      const xx = x + dx;
      const n = i - s.w + dx;
      if (xx < 0 || xx >= s.w) continue;
      if (dug(n) || p?.caves?.includes(n)) return false;
    }
  return true;
}

/**
 * The mouth row nearest y that puts a cave's two widest rows on a corridor of the tunnel lattice (rows 1, 2 mod 4 of
 * the original's map, `pillar`), so its floor is a tunnel's floor (the owner 11-08 14:11, "aligned with allowed tunnel
 * coords"; the original's stamp goes anywhere, BOTTOM_MENU_RE §3).
 */
export function caveRow(s: State, y: number): number {
  const m = (((y + s.level.y0 - 2) % 4) + 4) % 4;
  return m <= 2 ? y - m : y + 4 - m;
}

/**
 * The attack alarm (the engine's blow resolution the engine, docs/engine-re.md "Your dwarfs are under attack"): a
 * blow on a gnome not yet alarmed tells its player, unless something of the player's within 20 tiles is alarmed
 * already; then only the gnome is marked. So one line per fresh fight in an area, not per blow or attacker. When the
 * original's alarm ends wasn't followed: ours lasts a minute.
 */
export const ALARM = { near: 20, secs: 60 };

/** The stamp's column: the original's anchor rides a 2-tile lattice across (the engine, x' = 2*floor((x - 0.5) / 2) + 2.5). */
export function caveCol(s: State, x: number): number {
  return (x + s.level.x0) & 1 ? x + 1 : x;
}

/**
 * The tiles of a cave stamp that can't be (none: it can; null: off the map): the original's test of each cell of the
 * stamp, any failing cell aborting the whole and showing red in the ghost (the engine, worked out in Diggles-Unity
 * `CaveStamp.cs` and Docs/BOTTOM_MENU_RE.md §3; The owner 2026-11-13 "please match the original rules", which replaces our
 * own distances of 11-08 and 11-13). In our tiles, a tile's level being 15 rock, 11 a tunnel, down to 0 a cave's back:
 * - inside the map's one-tile rim, and never granite;
 * - the mouth's two rows lie on ground already dug and seen: a cave is stamped over a tunnel, not into rock;
 * - nothing already deeper than the cell would go (the mouth's outer cells, its lips, stay at a tunnel's depth, so
 *   they can't lie on a cave's floor or on a tile planned as one);
 * - under the cave's floor the rock is untouched as round the rest of it: no shaft dug or planned there, nor under
 *   the cell beside (2026-11-21 "cave planned over a shaft should not be allowed ... all rock surrounding cave
 *   needs to be untouched that includes tiles below the cave"; the decompile reads the floor test as "not deeper than
 *   a tunnel", which lets a cave stand over a shaft; `markable` refuses the shaft under a cave the same way); under
 *   the lips, which are a tunnel's, only nothing deeper than a tunnel;
 * - and around the body (above it and on both sides, wherever the stamp ends) the rock is untouched: not dug, not
 *   planned. So a cave never touches another cave or a tunnel except through its mouth.
 * A computer clan stamps by its own script over a run of tunnel (clandig.ts) and may end one tile past it.
 */
/**
 * A mouth over a tunnel only planned, not dug yet: refused, as the original does (the mouth test reads the tile's real
 * rock depth and the owner's fog, not the marks: the decompile's recheck, docs/engine-re.md, 2026-11-13). The owner remembered
 * it otherwise (15:12 "i thought you could"); true brings that back if he wants it as a comfort of ours.
 */
export const MOUTH_ON_PLAN = false;

export function caveFaults(s: State, seat: Seat, size: number, x: number, y: number): number[] | null {
  const rows = CAVES[size]?.rows;
  if (!rows || !caveTiles(s, size, x, y)) return null;
  const p = side(s, seat);
  const marks = new Set(p?.marks ?? []);
  const caves = new Set(p?.caves ?? []);
  const deep = new Set(s.deep);
  const fog = seat < CLAN0 ? s.players[seat]?.fog : undefined;
  const level = (t: number) => (s.tiles[t] !== TILE.OPEN ? 15 : deep.has(t) ? 0 : (s.depth?.[t] ?? 11));
  const planned = (t: number) => (!marks.has(t) ? 15 : caves.has(t) ? 0 : 11);
  // Under the mouth's lips: nothing deeper than a tunnel, dug or planned (the engine: below and below-left > 10).
  const floor = (t: number) => Math.min(level(t), planned(t));
  // Off the map reads as rock.
  const untouched = (xx: number, yy: number) => xx < 0 || yy < 0 || xx >= s.w || yy >= s.h || (s.tiles[yy * s.w + xx] !== TILE.OPEN && !marks.has(yy * s.w + xx));
  const width = (k: number) => (k < 0 || k >= rows.length ? 0 : rows[k] + (k < 2 ? 2 : 0));
  const within = (xx: number, k: number) => xx >= x - width(k) / 2 && xx < x + width(k) / 2;
  // The tiny cave is dug one level less deep than the others (its template's cells are 1, theirs 0).
  const body = size === 0 ? 3 : 0;
  const bad: number[] = [];
  for (let k = 0; k < rows.length; k++) {
    const yy = y - k;
    for (let xx = x - width(k) / 2; xx < x + width(k) / 2; xx++) {
      const t = yy * s.w + xx;
      const lip = k < 2 && (xx === x - width(k) / 2 || xx === x + width(k) / 2 - 1);
      const to = lip ? 11 : body;
      const ok =
        xx >= 1 && yy >= 1 && xx < s.w - 1 && yy < s.h - 1 &&
        s.tiles[t] !== TILE.GRANITE &&
        (k >= 2 || (lip && seat >= CLAN0) || (s.tiles[t] === TILE.OPEN && fog?.[t] !== 0) || (MOUTH_ON_PLAN && marks.has(t) && !caves.has(t))) &&
        level(t) >= to &&
        planned(t) >= to &&
        (k > 0 || (lip ? floor(t + s.w - 1) > 10 && floor(t + s.w) > 10 : [-1, 0, 1].every((d) => untouched(xx + d, yy + 1)))) &&
        (lip ||
          ((within(xx, k + 1) || untouched(xx, yy - 1)) &&
            (within(xx - 1, k) || (untouched(xx - 1, yy - 1) && untouched(xx - 1, yy))) &&
            (within(xx + 1, k) || (untouched(xx + 1, yy - 1) && untouched(xx + 1, yy)))));
      if (!ok) bad.push(t);
    }
  }
  return bad;
}

/**
 * A cave stamp's lips: the outer cell at both ends of the mouth's two rows (the template's value 3, target depth 3 * 4 - 1 =
 * 11: a tunnel's depth, the engine). They are part of the stamp but never dug deeper than a tunnel, so two caves whose
 * mouths meet are joined by a plain tunnel (2026-11-14: "the mouth connector also dug deep ... shouldn't have happened").
 */
export function caveLips(s: State, size: number, x: number, y: number): number[] {
  const rows = CAVES[size]?.rows;
  if (!rows) return [];
  const out: number[] = [];
  for (let k = 0; k < 2 && k < rows.length; k++) {
    const w = rows[k] + 2;
    const yy = y - k;
    for (const xx of [x - w / 2, x + w / 2 - 1]) if (xx >= 0 && yy >= 0 && xx < s.w && yy < s.h) out.push(yy * s.w + xx);
  }
  return out;
}

/**
 * Whether a cave stamp is dug out: every tile open, and dug to the cave's depth but the mouth's lips, which stay a
 * tunnel (caveLips). What a finished cave is, for the rules and the view alike: the view waited for the lips to go
 * deep too, so since the lips stayed a tunnel (2026-11-14) no cave got its supports (2026-11-15).
 */
export function caveDug(s: State, size: number, x: number, y: number): boolean {
  const tiles = caveTiles(s, size, x, y);
  if (!tiles) return false;
  const lips = caveLips(s, size, x, y);
  return tiles.every((t) => s.tiles[t] === TILE.OPEN && (lips.includes(t) || s.deep.includes(t)));
}

/** A cave stamp's tiles (CAVES), the mouth on row y centred on x; null when a tile is off the map. */
export function caveTiles(s: State, size: number, x: number, y: number): number[] | null {
  const rows = CAVES[size]?.rows;
  if (!rows) return null;
  const out: number[] = [];
  for (let k = 0; k < rows.length; k++) {
    const w = rows[k] + (k < 2 ? 2 : 0);
    const yy = y - k;
    for (let xx = x - w / 2; xx < x + w / 2; xx++) {
      if (xx < 0 || yy < 0 || xx >= s.w || yy >= s.h) return null;
      out.push(yy * s.w + xx);
    }
  }
  return out;
}

/** The best stone experience among a player's gnomes (gamestats attribmax exp_Stein). */
export const bestStone = (s: State, seat: number) => Math.max(0, ...s.gnomes.filter((g) => g.owner === seat).map((g) => g.xp.Stein));

/**
 * The dig tools a seat has: the original's owner attributes digenable0..4 (0 the tunnel, 1..4 the caves, each 1 until
 * a script says otherwise). In the Introduction only its scripts set them (Trigger_Tutorial and Trigger_Tournament
 * `set_owner_attrib 0 digenable<n>`: intro.ts `noDig`; enable_digbrushes returns at once there, im_in_tutorial);
 * elsewhere the tunnel always and a cave once the best gnome's stone experience reaches it (z_dignwalk.tcl
 * enable_digbrushes: tttexp_digbrush<n> against `gamestats attribmax $own exp_Stein`). The dig menu shows only these
 * (Diggles.exe the engine: each button shown while its digenable is, the eraser while any is); the rules refuse the
 * rest (rules.ts validate, intro.ts introHeld).
 */
export function digEnabled(s: State, seat: number): boolean[] {
  const t = s.intro;
  if (t && seat === 0 && (t.stage === "lessons" || t.stage === "tournament")) return [0, 1, 2, 3, 4].map((n) => !t.noDig.includes(n));
  const best = bestStone(s, seat);
  return [true, ...CAVES.map((c) => c.xp <= best)];
}

/** A pillar cell of the lattice. */
const pillar = (s: State, i: number) => {
  const x = (i % s.w) + s.level.x0;
  const y = Math.floor(i / s.w) + s.level.y0;
  return (((y - 1) >> 1) & ((x - 1) >> 1) & 1) !== 0;
};

function holdsUp(s: State, i: number): boolean {
  const above = i - s.w;
  if (above < 0 || s.floor[above] < 8) return false;
  const x = i % s.w;
  const y = (above - x) / s.w;
  return s.mushrooms.some((m) => m.at === above) || s.buildings.some((b) => b.y === y && x >= b.x && x < b.x + b.w);
}
