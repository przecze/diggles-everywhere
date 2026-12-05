// Diggles' rules, chapter one (the jungle): gnomes walk, climb and dig through the level from the original's files,
// fell mushrooms, cook, sleep, build the first workshops and invent. Pure and deterministic: the platform calls
// tick() ten times a second and apply() for each player's command. The gnomes decide for themselves (brain.ts);
// the player marks digging, places buildings and gives workshops orders, as in the original.
import { logScenes } from "./questlog.ts";
import { metalButton, metalTick, metalTrigger, setBridge } from "./metal.ts";
import { crystalSealed, crystalSwitch, crystalTick, crystalTrigger } from "./crystal.ts";
import { aggrTick, gnomeDied } from "./aggr.ts";
import { LAVA, doorFlooded, lavaSwitch, lavaTick, openLavaDoor } from "./lava.ts";
import { doorsTick, nearestOf, openDoor, pressSwitch } from "./doors.ts";
import { HALL_CLIPS, attackOrder, attackRefusal, hallEffect, hallOf, hallPlan, nearFenris, takeGrip } from "./fenris.ts";
import { anvilUse, lavaTrigger } from "./lavastory.ts";
import { GAMEOVER, endScenario, finaleBegin, finaleTick, finaleTrigger, gameOver, gameOverTrigger, hasEnd, hasGameOver } from "./finale.ts";
import { interludeTrigger, wakeInterlude } from "./interludes.ts";
import { introBegin, introHeard, introHeld, introLook, introTick } from "./intro.ts";
import { prologueBegin, prologueTick } from "./prologue.ts";
import { versusBegin, versusDied, versusRound, versusTick } from "./versus.ts";
import { sandboxBegin } from "./sandbox.ts";
import { type GameRules, type GameSetup, type PlayerSetup, Refusal, type Seat } from "@app/kit";
import { PAINTING, TILE } from "../world/level.ts";
import { MODE_TITLE, parseSkirmish } from "../world/multi.ts";
import { missingBands, pieceObjects } from "../world/growth.ts";
import { decide, besideBuilding, digAcross, digBlockers, digFrom, digSpots, digTaken, deepenSpots, productMaterial, short } from "./brain.ts";
import { CONTENT } from "./content.ts";
import { AGE,
  BURN,
  REVIVE,
  BAR,
  MOUNT,
  BOARD,
  HAMMER,
  hammerTicks,
  BATH,
  bathTicks,
  HOME,
  HOME_LOOPS,
  HOME_SAME,
  HOME_VISIT,
  type HomeAct,
  BEDS,
  BED_TICKS,
  EAT,
  EAT_AT,
  dishOf,
  ENERGY,
  ENERGY_USE,
  GUARD,
  GUARD_MODES,
  SPIDER,
  STORE,
  STORE_KINDS,
  BOX,
  BUILDINGS,
  CONQUER,
  RAZE,
  FLAG_OFFSET,
  MUSHROOM_BOX,
  DEPTH,
  depthOf,
  CAVES,
  CLOCK,
  type BuildingKind,
  DIG,
  DIG_STONE,
  DIG_FINDS,
  BOULDERS,
  DIG_XP,
  digBite,
  DOOR_MODES,
  DRINK,
  EAT_GAIN,
  fellPlan,
  fellAt,
  FELL_SLIP,
  learn,
  practise,
  SUPPLY_GAIN,
  CLAN_EXP,
  VERSUS,
  FARM,
  FARM_PILZ,
  type FarmKind,
  ELEVATOR,
  steamTick,
  isLift,
  PISTON, TRAP, pistonPhase, MEDUSA, trappedTicks, type TrapHow, LASER, laserTicks,
  FIGHT,
  BLOWS,
  blow,
  drawMove,
  ISSUES,
  FOOD,
  LEISURE,
  gainFrom,
  CATEGORY,
  CATEGORY_HAT,
  HAT_CHANGE,
  type Hat,
  JOBLESS_THINKS,
  LADDER,
  LADDERS,
  isLadder,
  INV,
  invSlots,
  PANNIER,
  wearsPannier,
  fightHat,
  ITEMS,
  type ItemKind,
  MONSTERS,
  CAUGHT,
  CREATURE,
  MOVE,
  MUSHROOM,
  MYCELIUM,
  NEED,
  PRODUCT_DUMMY,
  PRODUCTS,
  SETUP,
  USER,
  type Skill,
  SKILLS,
  THRESHOLD,
  setupTicks,
  TICKS_PER_S,
  FIGHT_PARTS,
  type FightPart,
  WEAPON_PART,
  learnFight,
  DOJO,
  DOJO_GAIN,
  isService,
  BROTHEL,
  TORCH,
  BARREL,
  BOULDER,
  BOULDER_BOX,
  boulderLook,
  boulderSwing,
  BOXING,
  BOOK,
  DISPATCH,
  TALK,
  TICK_MS,
  MOOD,
  LEISURE_FUN,
  type FunAct,
  funTicks,
  FILL,
  FILLS,
  FILL_DEFAULT,
  PRODFILL,
  DUMMY,
  fillTicks,
  isDoor,
  TROLL_DOORS,
} from "./data.ts";
import { addMood, ateMeal, bathedAt, homeAt, homeRelief, chatted, chatTopic, talkDesire, talkUrge, disturb, expInfl, funRelief, funStarts, issue, leisureEnds, noteIssues, leisureBegins, moodSecond, moodWish, needsDrain, sleptAt, spare } from "./mood.ts";
import { beatTick, creatureTick, crowded, drawWeapon, catchTick, fightTick, gnomeFighter, hangs, hurtCreature, inShot, shotRange, strikeSpot } from "./creatures.ts";
import { FLUID, fillAt, lavaAt, sulphurAt, syncDrains, underwater, wakeDrains, waterTick } from "./water.ts";
import { loreKnown, lorePower, loreSwitch, loreTick } from "./lore.ts";
import { FAMILY, desire, babyIdle, babySent, babyStep, bearChild, familyTick, fussTick, loveDone, pupils, teach } from "./family.ts";
import { prepare } from "../prepare.ts";
import { tell as journal } from "./journal.ts";
import { planOf } from "./workplan.ts";
import { CLAN_AI, atWar, declareWar, clanAi, clanAiTick, clanDigOrders, clanItemWish, clanStyle, noteTheft, startWar } from "./clan.ts";
import { FOG, apparent, explored, fogRemover, fogTick, sceneEye, sceneSeen, seen, storyFog } from "./fog.ts";
import { addOldBlockers, growDown, growthDug, growthTick, limitBand, mapMoved } from "./grow.ts";
import { dressDug, dressTick } from "./dress.ts";
import { SCENES, stageScene } from "./scenes.ts";
import { barTile, barVisit, guestTick, keeperTick } from "./bar.ts";
import { TECH_SERVICES } from "./tech.ts";
import { WORLD_THEME, addMarker, musicTick, sceneMusic, zoneName } from "./music.ts";
import { SHOW_AFTER, brothelRound, cureDone, cureRound, cureWork, showShare, showTick, showVisit, trystAt, trystBroken, trystTick, trystVisit, visitFind, visitTick } from "./places.ts";
import { ageOf, cloaked, emptyHands, held, inHand, laid, takeInHand, wound, CAP_LIFE, type Cap, ALARM, CLAN0, knowPreinvented, offers, type Building, type Elevator, type Command, type Event, type Gnome, type Creature, type Held, type Item, type Job, type Mushroom, type State, type TriggerKind, addBoulder, addBox, addItem, capOf, restore, stockOf, shelfFor, storable, storeOf, energyOf, energySource, inventable, inventTicks, putDown, setSlot, smartEnough, assignees, preferring, at, autoShift, deepenable, diggable, markable, caveTiles, caveLips, caveRow, caveCol, caveFaults, digEnabled, inside, isOpen, markWild, newState, random, sceneryDug, side, sides, addGnome, lookFor, looksOf, raceOf, sceneOn, sideOwner, templateDepth, working, xyOf } from "./state.ts";
import { baseLight, gnomeDepth, grounded, ladderColumn, ladderSpan, liftAt, passable, passableFor, reach, reachWithin, route, shut, skyRow, solid, stand, stepTicks, surface, walkDepth, walkStep } from "./world.ts";
import { keepMarks, takeDown } from "./scenemarks.ts";

export type { Building, Command, Event, Gnome, Item, Job, Mushroom, State } from "./state.ts";

// ---- commands ---------------------------------------------------------------------------------------------

/**
 * A chat's telling is over and the word goes round (z_spare_talk.tcl sparetime_talk_change, called by the one who
 * led): everyone in the round is asked how much it wants the word (mood.ts talkUrge); the keenest speaks next, to the
 * next keenest. False: nobody has anything to say, or the one spoken to has heard enough (data.ts TALK): the chat ends.
 */
function chatRound(s: State, g: Gnome, j: Extract<Job, { j: "talk" }>, ev: Event[]): boolean {
  const round = j.round ?? 1;
  const near = (x: Gnome) => Math.floor(x.at / s.w) === Math.floor(g.at / s.w) && Math.abs((x.at % s.w) - (g.at % s.w)) <= 2;
  // The round: the one leading and whoever listens to it, standing by (one further than 2 away is not asked).
  const all = [g, ...s.gnomes.filter((x) => x !== g && x.hp > 0 && !x.sleeping && !x.told && x.job?.j === "talk" && !x.job.lead && x.job.with === g.id && x.job.until === j.until && near(x))];
  if (all.length < 2 || round >= TALK.rounds[1]) return false;
  const asked = all.map((x) => {
    const next = chatTopic(x, all.filter((y) => y !== x), () => random(s));
    const led = x === g ? (j.led ?? round) : x.job?.j === "talk" ? (x.job.led ?? 0) : 0;
    return { x, next, urge: talkUrge(x, next, led ? round - led : 3) };
  });
  // (Sorted by urge, the round's own order where two want it alike: no random number spent on it.)
  asked.sort((a, b) => b.urge - a.urge);
  const [first, second] = asked;
  if (first.urge < 1 || !first.next) return false;
  if (round > TALK.rounds[0] && talkDesire(second.x) < TALK.enough) return false;
  // The telling just over: told by the one, heard by the others.
  for (const x of all) chatted(s, x, x === g, j.topic);
  const until = s.tick + TALK.ticks[0] + Math.floor(random(s) * (TALK.ticks[1] - TALK.ticks[0]));
  const seed = Math.floor(random(s) * 1e9);
  const topic = first.next.topic;
  first.x.issues = [...(first.x.issues ?? []), topic].slice(-TALK.memory);
  for (const { x } of asked) {
    const led = x === first.x ? round + 1 : x === g ? (j.led ?? round) : x.job?.j === "talk" ? x.job.led : undefined;
    x.job = x === first.x ? { j: "talk", with: second.x.id, lead: true, topic, seed, until, round: round + 1, led } : { j: "talk", with: first.x.id, lead: false, topic, seed, until, round: round + 1, ...(led ? { led } : {}), ...(x === second.x ? {} : { join: true }) };
    if (x !== first.x && x.at !== first.x.at) facing(s, x, first.x.at);
  }
  if (first.x.at !== second.x.at) facing(s, first.x, second.x.at);
  ev.push({ e: "talk", lead: first.x.id, with: second.x.id, topic, seed });
  return true;
}

function rect(s: State, c: { x: number; y: number; w?: number; h?: number }): number[] {
  const out: number[] = [];
  const w = Math.max(1, Math.min(40, c.w ?? 1));
  const h = Math.max(1, Math.min(40, c.h ?? 1));
  for (let y = c.y; y < c.y + h; y++) for (let x = c.x; x < c.x + w; x++) if (inside(s, x, y)) out.push(at(s, x, y));
  return out;
}

/**
 * Where a building of this kind can stand with its left end at (x, y): ground under every tile of its row, free. For a
 * seat, mushrooms count as that player knows them (fog.ts `apparent`: one last seen in the grey fog is in the way,
 * one grown there unseen is not, yet).
 */
export function placeable(s: State, kind: BuildingKind, x: number, y: number, seat?: Seat, except?: number, z?: number): string | null {
  const w = BUILDINGS[kind].w;
  // A ladder stands on a shaft's floor and needs the shaft high enough (LADDER_ELEVATOR_DOOR_RE §1.6: the rung
  // table's smallest legal span).
  if (isLadder(kind)) {
    if (!inside(s, x, y)) return "off the map";
    const i = at(s, x, y);
    if (!stand(s, i) || !grounded(s, i)) return "needs the bottom of a shaft";
    if (ladderSpan(s, x, y, LADDERS[kind]) < LADDER.minSpan) return "the shaft is too low for a ladder";
    if (ladderColumn(s, x, y) !== x) return "a ladder stands in the middle of its shaft";
    for (const b of s.buildings) if (b.id !== except && b.y === y && x < b.x + b.w && b.x < x + w) return "something already stands there";
    return null;
  }
  // The squash trap hangs under a tunnel's ceiling over its floor (fallen.tcl: set_placesnapmode 2, its upper corners
  // in the ceiling): a floor with one open tile over it and rock over that.
  // A door stands across a tunnel (docs/engine-re.md "Doors a player builds": valid only in a tunnel opening, floor
  // on both sides, the roof over it): a floor tile with one open tile over it and rock over that, walkable both sides.
  if (isDoor(kind)) {
    if (!inside(s, x, y) || !inside(s, x, y - 2) || !inside(s, x - 1, y) || !inside(s, x + 1, y)) return "off the map";
    const i = at(s, x, y);
    if (!stand(s, i) || !grounded(s, i)) return "needs level ground";
    if (!isOpen(s, i - s.w) || isOpen(s, i - 2 * s.w)) return "needs a tunnel's ceiling over it";
    if (!stand(s, i - 1) || !grounded(s, i - 1) || !stand(s, i + 1) || !grounded(s, i + 1)) return "needs the tunnel's floor on both sides";
    for (const b of s.buildings) if (b.id !== except && b.y === y && x < b.x + b.w && b.x < x + w) return "something already stands there";
    return null;
  }
  // An elevator's drive hangs over a shaft's head (LADDER_ELEVATOR_DOOR_RE §2.7: rock over the shaft's top, the shaft
  // open under it for three tiles at least, valid nowhere else); ours is given the tile of the floor's level it is
  // set up from, two under that rock (a tunnel is two high), with floor to stand on beside it.
  if (isLift(kind)) {
    if (!inside(s, x, y - 2) || !inside(s, x, y + 2) || !inside(s, x - 1, y) || !inside(s, x + 1, y)) return "off the map";
    const i = at(s, x, y);
    if (isOpen(s, i - 2 * s.w) || !isOpen(s, i - s.w) || !isOpen(s, i)) return "needs the head of a shaft under a tunnel's ceiling";
    for (let k = 1; k < ELEVATOR.minSpan - 1; k++) if (!isOpen(s, i + k * s.w)) return "the shaft is too short for an elevator";
    if (![i - 1, i + 1].some((n) => stand(s, n) && grounded(s, n))) return "needs the tunnel's floor beside the shaft";
    if (seat !== undefined && !explored(s, seat, i)) return "not seen yet";
    for (const b of s.buildings) if (b.id !== except && b.y === y && x < b.x + b.w && b.x < x + w) return "something already stands there";
    if (s.elevators?.some((e) => e.at % s.w === x && Math.floor(e.at / s.w) <= y + 1 && e.bottom >= y - 1)) return "an elevator already runs in this shaft";
    return null;
  }
  // A drain lies in a floor (wasser.tcl Abfluss: drawn to the grid where it is set down), in a tunnel as well as a cave.
  if (kind === "Abfluss") {
    if (!inside(s, x, y)) return "off the map";
    const i = at(s, x, y);
    if (!stand(s, i) || !grounded(s, i)) return "needs level ground";
    for (const b of s.buildings) if (b.id !== except && b.y === y && x < b.x + b.w && b.x < x + w) return "something already stands there";
    return null;
  }
  // The Medusa trap hangs on the back wall (fallen.tcl SteinfalleMedusa: set_placesnapmode 1, "wall"; its help page:
  // "can be put up almost everywhere"): any dug tile under ground that a gnome can be at, one thing a tile.
  if (kind === "SteinfalleMedusa") {
    if (!inside(s, x, y)) return "off the map";
    const i = at(s, x, y);
    if (!stand(s, i)) return "needs a dug tunnel or cave";
    if (baseLight(s, i) >= 1) return "needs a wall behind it, under ground";
    for (const b of s.buildings) if (b.id !== except && b.y === y && x < b.x + b.w && b.x < x + w) return "something already stands there";
    return null;
  }
  if (kind === "Plattmachfalle") {
    if (!inside(s, x, y) || !inside(s, x, y - 2)) return "off the map";
    const i = at(s, x, y);
    if (!stand(s, i) || !grounded(s, i)) return "needs level ground";
    if (!isOpen(s, i - s.w) || isOpen(s, i - 2 * s.w)) return "needs a tunnel's ceiling over it";
    for (const b of s.buildings) if (b.id !== except && b.y === y && x < b.x + b.w && b.x < x + w) return "something already stands there";
    return null;
  }
  for (let k = 0; k < w; k++) {
    if (!inside(s, x + k, y)) return "off the map";
    const i = at(s, x + k, y);
    if (!stand(s, i) || !grounded(s, i)) return "needs level ground";
    // Underground only in a cave dug to its depth: a tunnel's back wall is too shallow for a building (the owner 11-08
    // 22:30 "don't allow building in tunnels or glitchy caves dug without depth"); on the surface anywhere.
    if (baseLight(s, i) < 1 && !s.deep.includes(i)) return "needs a cave: dig one with the cave tool";
  }
  const fit = boxFit(s, kind, x, y, seat, except, z);
  if (fit) return fit;
  return null;
}

/**
 * The original's fit of a building's box into its place (placement tick the engine mode 2: terrain fit
 * The engine, objects the engine, other sites the engine; docs/engine-re.md "Placing a building from its box"),
 * on our tiles: seen by the player; open at the box's top (40 % of the way to each side, and the middle) and at half
 * height (70 % of the way); each base corner on the floor, at most 0.375 into a wall or over an edge; no built
 * building, planned site or standing mushroom whose box meets it. The player's check goes by what that player knows
 * (the dummies: fog.ts `apparent`), the gnome's on arriving by what is there. Without depth yet: things further back or
 * forward block too.
 */
function boxFit(s: State, kind: BuildingKind, x: number, y: number, seat?: Seat, except?: number, z?: number): string | null {
  const w = BUILDINGS[kind].w;
  const box = BOX[kind] ?? { l: w / 2, r: w / 2, h: 1, back: 2, front: 2 };
  // The depth picked with the cursor: the front stays behind slab 13, the back in front of the deepest wall.
  if (z !== undefined && (!Number.isFinite(z) || z + box.front >= DEPTH.front)) return "too far to the front";
  if (z !== undefined && z - box.back * 0.95 < 0) return "too far to the back";
  const cx = x + w / 2;
  const base = y + 1;
  const open = (px: number, py: number) => inside(s, Math.floor(px), Math.floor(py)) && isOpen(s, at(s, Math.floor(px), Math.floor(py)));
  if (seat !== undefined && !explored(s, seat, at(s, Math.floor(cx), y))) return "not seen yet";
  // The original's level: 12 tiles from every edge (the generated stand-in level is too small for that).
  if (s.level.source === "files" && (cx < 12 || cx > s.w - 12 || y < 12 || y > s.h - 12)) return "too close to the edge of the world";
  const top = base - box.h + 0.01;
  const mid = base - box.h / 2;
  if (!open(cx - 0.4 * box.l, top) || !open(cx + 0.4 * box.r, top) || !open(cx, top) || !open(cx - 0.7 * box.l, mid) || !open(cx + 0.7 * box.r, mid)) return "not enough room";
  for (const px of [cx - box.l, cx + box.r]) {
    if (open(px, y)) {
      // Over an edge: held only by floor within 0.375 beside it.
      if (open(px, base) && open(px - 0.375, base) && open(px + 0.375, base)) return "needs level ground";
    } else if (!open(px - 0.375, y) && !open(px + 0.375, y)) return "too close to a wall";
  }
  // A strict box test on all three axes: with a depth picked, things further back or forward don't block.
  const meets = (l: number, r: number, t: number, b: number, oz: number, back: number, front: number) =>
    l < cx + box.r && cx - box.l < r && t < base && top < b && (z === undefined || (oz - back < z + box.front && z - box.back < oz + front));
  for (const b of s.buildings) {
    if (b.id === except) continue;
    const o = BOX[b.kind] ?? { l: b.w / 2, r: b.w / 2, h: 1, back: 2, front: 2 };
    if (meets(b.x + b.w / 2 - o.l, b.x + b.w / 2 + o.r, b.y + 1 - o.h, b.y + 1, depthOf(b), o.back, o.front)) return "something already stands there";
  }
  // A grown mushroom is in the way (pilz.tcl: set_collision 1; The owner 11-08 12:24, 11-09 10:38): fell it first.
  for (const m of seat === undefined ? s.mushrooms : apparent(s, seat).mushrooms) {
    if (m.age <= 0) continue;
    const mx = (m.at % s.w) + m.dx;
    const my = Math.floor(m.at / s.w) + 1;
    const o = MUSHROOM_BOX[Math.min(3, m.age)];
    if (meets(mx - o.l, mx + o.r, my - o.h, my, m.z ?? DEPTH.mushroom, o.back, o.front)) return "a mushroom is in the way";
  }
  // The level's scenery with a collision map (animinit.tcl `has_cmap`: the deco mushrooms, banners, beams...).
  // Without a depth picked the building goes to its usual one (depthOf), and the scenery is tested there: the deco is
  // spread over every depth, the back wall's mushrooms behind any building.
  const zs = z ?? depthOf({ kind });
  for (const [l, r, t, b, zb, zf] of s.scenery ?? [])
    if (l < cx + box.r && cx - box.l < r && t < base && top < b && zb < zs + box.front && zs - box.back < zf) return "something already stands there";
  // A boulder too (brocken.tcl: set_collision this 1): it never moves, so what the player knows of it is what is there.
  for (const b of s.boulders ?? []) {
    const o = BOULDER_BOX[boulderLook(b.content)];
    const bx = (b.at % s.w) + b.dx;
    const by = Math.floor(b.at / s.w) + 1;
    if (meets(bx - o.l, bx + o.r, by - o.h, by, b.z ?? DEPTH.usual, o.half, o.half)) return "a boulder is in the way";
  }
  return null;
}

function validate(s: State, seat: Seat, c: Command): void {
  if (s.winners) throw new Refusal("The game is over.");
  // A seat, or a computer clan of the level (an active one plays as the computer: clanTick).
  const p = side(s, seat);
  if (!p) throw new Refusal("No such player.");
  // What the Introduction's elf hasn't shown yet is held back (intro.ts: digenable, prodslot_override, set_lock).
  const held = introHeld(s, c);
  if (held) throw new Refusal(held);
  // A gnome out of play (set_activegameplay 0: unselectable, its orders gone) answers nothing; in a group the rest go.
  const named = "gnomes" in c && Array.isArray(c.gnomes) ? c.gnomes : "gnome" in c && typeof c.gnome === "number" ? [c.gnome] : [];
  if (named.length && named.every((id) => s.gnomes.find((g) => g.id === id)?.out)) throw new Refusal("Out of the game for now.");
  switch (c.c) {
    case "look":
    case "heard":
      if (!s.intro) throw new Refusal("No lessons here.");
      return;
    case "dig": {
      if (!Number.isInteger(c.x) || !Number.isInteger(c.y)) throw new Refusal("Dig where?");
      const tiles = rect(s, c);
      if (!tiles.some((t) => markable(s, t, seat))) throw new Refusal(tiles.some((t) => s.tiles[t] === TILE.GRANITE) ? "Granite: too hard to dig." : "Nothing to dig there.");
      return;
    }
    case "undig":
      if (!Number.isInteger(c.x) || !Number.isInteger(c.y)) throw new Refusal("Where?");
      return;
    case "cave": {
      // The cave tools (BOTTOM_MENU_RE §3): hidden until the best gnome's stone experience allows (in the Introduction
      // until its scripts do: state.ts digEnabled); any cell of the stamp that fails the original's test aborts it
      // (state.ts caveFaults).
      const def = Number.isInteger(c.size) ? CAVES[c.size] : undefined;
      if (!def || !Number.isInteger(c.x) || !Number.isInteger(c.y)) throw new Refusal("Dig where?");
      if (seat < CLAN0 && !digEnabled(s, seat)[1 + c.size]) throw new Refusal("Your gnomes need more experience with stone for this cave.");
      const tiles = caveTiles(s, c.size, c.x, c.y);
      const bad = caveFaults(s, seat, c.size, c.x, c.y);
      if (!tiles || !bad) throw new Refusal("Too close to the edge.");
      if (caveRow(s, c.y) !== c.y || caveCol(s, c.x) !== c.x) throw new Refusal("A cave's floor must be a tunnel's floor.");
      if (bad.some((t) => s.tiles[t] === TILE.GRANITE)) throw new Refusal("Granite: too hard to dig.");
      // The original's stamp test (state.ts caveFaults).
      if (bad.length) throw new Refusal("A cave goes over a dug tunnel, with untouched rock around it.");
      if (!tiles.some((t) => (s.tiles[t] !== TILE.OPEN || !s.deep.includes(t)) && !p.marks.includes(t))) throw new Refusal("Nothing to dig there.");
      return;
    }
    case "unpack": {
      const box = boxOf(s, c.item);
      if (!box || box.owner !== seat) throw new Refusal("No such box.");
      // A place chosen before can be chosen again until the setting up has begun (2026-11-09 10:40).
      if (s.buildings.some((b) => b.box === box.id && (b.built || b.progress > 0))) throw new Refusal("It's being set up already.");
      if (!Number.isInteger(c.x) || !Number.isInteger(c.y)) throw new Refusal("Set it up where?");
      if (c.z !== undefined && !Number.isInteger(c.z)) throw new Refusal("Set it up where?");
      if (c.gnome !== undefined && !s.gnomes.some((g) => g.id === c.gnome && g.owner === seat)) throw new Refusal("No such gnome.");
      // Where the building can't stand by its depth (a plain tunnel) the original tests the box's model instead and
      // puts it down as a box (docs/engine-re.md "Placing a building from its box" §3).
      if (c.box) {
        if (!inside(s, c.x, c.y) || !stand(s, at(s, c.x, c.y)) || !grounded(s, at(s, c.x, c.y)) || !explored(s, seat, at(s, c.x, c.y))) throw new Refusal("It can't be put down there.");
        return;
      }
      const why = placeable(s, box.holds, c.x, c.y, seat, s.buildings.find((b) => b.box === box.id)?.id, c.z);
      if (why) throw new Refusal(`Can't set it up there: ${why}.`);
      if (c.gnome !== undefined && !s.gnomes.some((g) => g.id === c.gnome && g.owner === seat)) throw new Refusal("No such gnome.");
      return;
    }
    case "pack": {
      const b = s.buildings.find((x) => x.id === c.building && x.owner === seat);
      if (!b || b.kind === "TitanicPumpe") throw new Refusal("No such building.");
      if (!b.built) throw new Refusal("It isn't set up yet.");
      return;
    }
    case "scene":
    case "sceneEnd":
      if (!s.scenes?.on.some((x) => x.n === c.n && x.seat === seat)) throw new Refusal("That scene is over.");
      return;
    case "round": {
      // Win_CF's and Win_CW's Continue is the winner's (ExecBroadcastWin: the winner's GameObserver runs RestartCF,
      // RestartCW, for everyone); CounterDiggles' winner is a side, any of its people.
      const v = s.versus;
      const mine = v?.mode === "CW" ? v.sides?.[sideOwner(seat)] : sideOwner(seat);
      if (!v || (v.mode !== "CF" && v.mode !== "CW") || v.won === undefined || v.won !== mine) throw new Refusal("No round to begin.");
      return;
    }
    case "lore":
      // The cart's row is the player's once a lever brought it up (Schalter_hebel_lore_n: `call_method $dampflore activate`).
      if (!s.lore?.known || s.lore.wrecked || !(c.point >= 1 && c.point <= 4)) throw new Refusal("No rails to set.");
      return;
    case "guard": {
      const b = s.buildings.find((x) => x.id === c.building && x.owner === seat);
      if (!b || b.kind !== "Wachhaus") throw new Refusal("No such guard house.");
      if (!b.built) throw new Refusal("It isn't built yet.");
      if (c.mode !== null && !GUARD_MODES.includes(c.mode)) throw new Refusal("Unknown switch.");
      return;
    }
    case "store": {
      const b = s.buildings.find((x) => x.id === c.building && x.owner === seat);
      if (!b || b.kind !== "Lager") throw new Refusal("No such store.");
      if (!b.built) throw new Refusal("It isn't built yet.");
      if (!STORE_KINDS.includes(c.kind)) throw new Refusal("Unknown switch.");
      return;
    }
    case "door": {
      const b = s.buildings.find((x) => x.id === c.building && x.owner === seat);
      if (!b || !isDoor(b.kind)) throw new Refusal("No such door.");
      if (!b.built) throw new Refusal("It isn't built yet.");
      if (!DOOR_MODES.includes(c.mode)) throw new Refusal("Unknown switch.");
      return;
    }
    case "order": {
      const b = s.buildings.find((x) => x.id === c.building && x.owner === seat);
      if (!b) throw new Refusal("No such building.");
      if (!b.built) throw new Refusal("It isn't built yet.");
      if (!Number.isInteger(c.count) || c.count < -1 || c.count > 99) throw new Refusal("How many?");
      if (!offers(s, seat, b.kind).includes(c.item)) throw new Refusal("Not made here.");
      // Not known: only a red question mark until a gnome of the colony knows enough to invent it (Tutorial 1272p).
      if (c.count !== 0 && !p.known.includes(c.item) && !inventable(s, seat, c.item)) throw new Refusal("Nobody knows enough to invent it yet.");
      return;
    }
    case "fell": {
      const m = s.mushrooms.find((x) => x.id === c.mushroom);
      if (!m || m.age === 0) throw new Refusal("Nothing to fell there.");
      return;
    }
    case "demolish": {
      const b = s.buildings.find((x) => x.id === c.building && x.owner === seat);
      if (!b) throw new Refusal("No such building.");
      if (b.built) throw new Refusal("Pack it instead.");
      return;
    }
    case "attack": {
      const beast = s.creatures.find((x) => x.id === c.creature);
      if (!beast) throw new Refusal("Nothing to attack there.");
      // (The clan's hunt by the same law as a told gnome's attack: fenris.ts attackRefusal.)
      const why = attackRefusal(s, beast);
      if (why) throw new Refusal(why);
      return;
    }
    case "worktime": {
      if (!s.gnomes.some((g) => g.id === c.gnome && g.owner === seat)) throw new Refusal("No such gnome.");
      if (!(c.start >= 0 && c.start < CLOCK.hours) || !(c.len >= 0 && c.len <= CLOCK.hours)) throw new Refusal("Not on the clock.");
      return;
    }
    case "auto": {
      if (!s.gnomes.some((g) => g.id === c.gnome && g.owner === seat)) throw new Refusal("No such gnome.");
      return;
    }
    case "rename": {
      if (!s.gnomes.some((g) => g.id === c.gnome && g.owner === seat)) throw new Refusal("No such gnome.");
      if (typeof c.name !== "string" || !c.name.trim() || c.name.trim().length > 16) throw new Refusal("A name has 1 to 16 letters.");
      return;
    }
    case "assign": {
      if (!s.gnomes.some((g) => g.id === c.gnome && g.owner === seat)) throw new Refusal("No such gnome.");
      const b = s.buildings.find((x) => x.id === c.building && x.owner === seat);
      if (!b) throw new Refusal("No such building.");
      if (!b.built) throw new Refusal("It isn't built yet.");
      if (!BUILDINGS[b.kind].items.length) throw new Refusal("Nobody works there.");
      return;
    }
    case "drop": {
      const g = s.gnomes.find((x) => x.id === c.gnome && x.owner === seat);
      if (!g) throw new Refusal("No such gnome.");
      if (!Array.isArray(c.items) || !c.items.length || new Set(c.items).size !== c.items.length || !c.items.every((id) => g.inv.some((h) => h.id === id))) throw new Refusal("It doesn't have that.");
      if (!Number.isInteger(c.x) || !Number.isInteger(c.y) || !inside(s, c.x, c.y) || !stand(s, at(s, c.x, c.y)) || !explored(s, seat, at(s, c.x, c.y))) throw new Refusal("It can't be put down there.");
      if (c.z !== undefined && !(typeof c.z === "number" && c.z >= 0 && c.z <= 15)) throw new Refusal("It can't be put down there.");
      return;
    }
    case "tell": {
      if (!Array.isArray(c.gnomes) || !c.gnomes.length || c.gnomes.length > 99 || !c.gnomes.every((id) => s.gnomes.some((g) => g.id === id && g.owner === seat))) throw new Refusal("No such gnome.");
      // A trapped one answers nothing (eventgen.tcl: no event for a trapped object), the rest of a group goes.
      if (c.gnomes.every((id) => s.gnomes.find((g) => g.id === id)!.trapped)) throw new Refusal(s.gnomes.find((g) => g.id === c.gnomes[0])!.trapped!.how === "petrify" ? "Turned to stone: it can't move for a while." : "Squashed by a trap: it can't move for a moment.");
      // Holding on to Fenris it is out of the player's hands (Fenris_greifen: set_selectable 0) until he is beaten.
      if (c.gnomes.every((id) => s.gnomes.find((g) => g.id === id)!.onFenris !== undefined)) throw new Refusal("It holds Fenris fast: it can't let go now.");
      if (!Number.isInteger(c.x) || !Number.isInteger(c.y) || !inside(s, c.x, c.y)) throw new Refusal("Where?");
      if (c.z !== undefined && !(typeof c.z === "number" && c.z >= 0 && c.z <= 15)) throw new Refusal("Where?");
      if (c.act === "walk") {
        if (!stand(s, at(s, c.x, c.y))) throw new Refusal("Nobody can stand there.");
      } else if (c.act === "dig") {
        const cell = rect(s, { x: c.x, y: c.y, w: 2, h: 2 }).filter((t) => markable(s, t, seat) || (diggable(s, t) && p.marks.includes(t)));
        if (!cell.length) throw new Refusal("Nothing to dig there.");
        // From an edge one of them can get at (get_digedge), or along the colony's marks leading there.
        const can = (r: Set<number>) => (t: number) => diggable(s, t) && digSpots(s, t).some((n) => r.has(n));
        const reaches = c.gnomes.map((id) => reach(s, s.gnomes.find((g) => g.id === id)!.at));
        if (!reaches.some((r) => cell.some(can(r)) || p.marks.some(can(r)))) throw new Refusal("Nobody can get at that: dig a way to it first.");
      } else if (c.act === "fell") {
        const m = s.mushrooms.find((x) => x.id === c.target);
        if (!m || m.age === 0) throw new Refusal("Nothing to fell there.");
      } else if (c.act === "attack") {
        const foe = s.gnomes.find((x) => x.id === c.target);
        const beast = s.creatures.find((x) => x.id === c.target);
        if (!beast && !(foe && foe.owner !== seat && !foe.baby && foe.hp > 0)) throw new Refusal("Nothing to attack there.");
        // Fenris: only his feet standing, his grips on his knees (fenris.ts); the dragon mother and her baby given
        // back are the colony's allies (lav_175: set_diplomacy 0 7 ally): no foes of theirs (is_attackable).
        const why = beast && attackRefusal(s, beast);
        if (why) throw new Refusal(why);
      } else if (c.act === "catch") {
        if (!s.creatures.some((x) => x.id === c.target && CAUGHT.includes(x.kind))) throw new Refusal("Nothing to catch there.");
      } else if (c.act === "pickup") {
        const it = s.items.find((x) => x.id === c.target);
        if (!it || !seen(s, seat, it.at)) throw new Refusal("Nothing to pick up there.");
      } else if (c.act === "use") {
        // Alt on a usable thing, lying about or in its inventory (evt_task_useitem; food's method use: sparetime_eat).
        const g = s.gnomes.find((x) => x.id === c.gnomes[0])!;
        const it = s.items.find((x) => x.id === c.target);
        const kind = it && seen(s, seat, it.at) ? it.kind : g.inv.find((h) => h.id === c.target)?.kind;
        if (!kind) throw new Refusal("Nothing to use there.");
        if (!EAT_GAIN[kind] && !DRINK[kind]) throw new Refusal("It can't be used.");
      } else if (c.act === "open") {
        const b = s.barrels.find((x) => x.id === c.target);
        const book = s.items.find((x) => x.id === c.target && x.kind === "Schatzbuch");
        // (A book in the first gnome's own inventory is read too: open_box puts it down first.)
        const mine = s.gnomes.find((x) => x.id === c.gnomes[0])?.inv.some((h) => h.id === c.target && h.kind === "Schatzbuch");
        // (A lava door, opened by hand: Lavawelt.tcl Tuer_LavaK objaction.)
        const door = s.doors?.find((x) => x.id === c.target && x.cls === "Tuer_LavaK");
        if (door ? !seen(s, seat, door.at) : !mine && (book ? !seen(s, seat, book.at) : !b || b.open >= 0 || !seen(s, seat, b.at))) throw new Refusal("Nothing to open there.");
      } else if (c.act === "mine") {
        const b = s.boulders?.find((x) => x.id === c.target);
        if (!b || b.content <= 0 || !seen(s, seat, b.at)) throw new Refusal("Nothing to mine there.");
      } else if (c.act === "switch") {
        const sw = s.switches?.find((x) => x.id === c.target);
        if (!sw || !seen(s, seat, sw.at)) throw new Refusal("Nothing to switch there.");
      } else if (c.act === "smash") {
        const d = s.doors?.find((x) => x.id === c.target);
        if (!d || !TROLL_DOORS.has(d.cls) || d.broken || !seen(s, seat, d.at)) throw new Refusal("Nothing to smash there.");
      } else if (c.act === "convert") {
        // Alt on another clan's baby (eventgen.tcl evtgen_gnome: a baby of any other owner, at war or not).
        const o = s.gnomes.find((x) => x.id === c.target);
        if (!o || !o.baby || o.owner === seat || o.hp <= 0 || !seen(s, seat, o.at)) throw new Refusal("No baby to take there.");
      } else if (c.act === "raze") {
        const b = s.buildings.find((x) => x.id === c.target);
        if (!b || !b.built || b.owner === seat || !explored(s, seat, at(s, b.x, b.y))) throw new Refusal("Nothing to attack there.");
      } else if (c.act === "conquer") {
        const b = s.buildings.find((x) => x.id === c.target);
        // (Only an enemy's: is_attackable gives 2, the conquest, for diplomacy "enemy" alone.)
        if (!b || !b.built || b.owner === seat || !atWar(s, seat, b.owner) || CONQUER.never.includes(b.kind) || !explored(s, seat, at(s, b.x, b.y))) throw new Refusal("Nothing to take there.");
      } else throw new Refusal("Unknown order.");
      return;
    }
    default:
      throw new Refusal("Unknown command.");
  }
}

function apply(s: State, seat: Seat, c: Command): Event[] {
  const p = side(s, seat);
  switch (c.c) {
    case "round":
      // A start point's gnome destroyed (z_procs.tcl destroy: its work dropped, its inventory put down, gone).
      return versusRound(s, (g) => {
        stop(s, g);
        for (const h of g.inv) s.items.push(laid(h, g.at, g.dx, g.owner));
        g.inv = [];
        s.gnomes = s.gnomes.filter((x) => x !== g);
      });
    case "look":
      return introLook(s, { sel: c.sel, open: c.open, cam: c.cam, place: c.place }), [];
    case "heard":
      return introHeard(s, c.n), [];
    case "dig": {
      const tiles = rect(s, c).filter((t) => markable(s, t, seat) && !p.marks.includes(t));
      p.marks.push(...tiles);
      return [{ e: "marked", tiles }];
    }
    case "cave": {
      // Every tile of the stamp: rock to dig out, and a tunnel's open tiles to dig deeper (deepenable).
      // A tile already marked for a tunnel is the cave's too: left out, it was dug to a tunnel's depth and stayed
      // there, the cave's bottom rows shallow for good (2026-11-13: a tunnel planned, then a cave over it).
      // The mouth's lips stay at a tunnel's depth (caveLips): an open one is left alone, a rock one (a clan's stamp may
      // end one tile past its tunnel) is dug as a tunnel.
      const lips = new Set(caveLips(s, c.size, c.x, c.y));
      const all = caveTiles(s, c.size, c.x, c.y)!.filter((t) => (lips.has(t) ? s.tiles[t] !== TILE.OPEN : s.tiles[t] !== TILE.OPEN || !s.deep.includes(t)));
      const tiles = all.filter((t) => !p.marks.includes(t));
      p.marks.push(...tiles);
      (p.caves ??= []).push(...all.filter((t) => !lips.has(t) && !p.caves?.includes(t)));
      (p.caveStamps ??= []).push({ size: c.size, x: c.x, y: c.y });
      return [{ e: "marked", tiles }];
    }
    case "undig": {
      const tiles = rect(s, c).filter((t) => p.marks.includes(t));
      // A planned cave's tile: the whole cave goes (the original's undo tool: a click on a cave-marked cell removes
      // the cave's record and every cell of its stroke, Diggles-Unity BOTTOM_MENU_RE §3, asm 0x5674bb); what is dug
      // of it already stays as it is, and so does its record then (the view draws the dug part from it).
      if (p.caves?.some((t) => tiles.includes(t))) {
        for (const st of [...(p.caveStamps ?? [])]) {
          const all = caveTiles(s, st.size, st.x, st.y) ?? [];
          if (!all.some((t) => tiles.includes(t) && p.caves!.includes(t))) continue;
          for (const t of all) if (p.marks.includes(t) && p.caves!.includes(t) && !tiles.includes(t)) tiles.push(t);
          if (!all.some((t) => s.deep.includes(t) || (s.depth?.[t] ?? 11) < 11)) p.caveStamps = p.caveStamps!.filter((x) => x !== st);
        }
      }
      p.marks = p.marks.filter((t) => !tiles.includes(t));
      if (p.caves) p.caves = p.caves.filter((t) => !tiles.includes(t));
      for (const g of s.gnomes) if (g.job?.j === "dig" && tiles.includes(g.job.tile)) stop(s, g);
      return [{ e: "unmarked", tiles }];
    }
    case "unpack": {
      // set_prod_unpack: the box is flagged, its ghost shown where it goes; a working gnome takes the job
      // (evt_autoprod_unpack), carries the box there and builds it up (unpack_pos_unfixed, prod_buildup_new).
      const box = boxOf(s, c.item)!;
      // Placed again: the place chosen before is given up, whoever was on the way there starts over.
      const before = s.buildings.find((x) => x.box === box.id);
      if (before) {
        for (const g of s.gnomes) if (g.job && "building" in g.job && g.job.building === before.id) stop(s, g, true);
        s.buildings = s.buildings.filter((x) => x !== before);
      }
      if (c.box) {
        // Down as a box: whoever holds it (or the gnome sent) takes it there; a lying one waits for a working gnome.
        const to = at(s, c.x, c.y);
        const g = box.carrier ?? s.gnomes.find((x) => x.id === c.gnome) ?? null;
        const lying = s.items.find((i) => i.id === box.id);
        if (lying) lying.to = to;
        const ev: Event[] = [];
        if (g) {
          const out = breakIn(s, g, ev, true);
          const h = g.inv.find((x) => x.id === box.id);
          if (h) {
            g.inv = g.inv.filter((x) => x !== h);
            if (g.carry) stow(s, g);
            takeInHand(g, h);
          }
          const job: Job = g.box?.id === box.id ? { j: "lay", to } : { j: "fetch", item: box.id, then: { j: "lay", to } };
          g.told = true;
          g.userAt = s.tick;
          g.rest = 0;
          claim(s, g, job);
          behind(g, out, job);
        }
        return ev;
      }
      const told = s.items.find((i) => i.id === box.id);
      if (told) delete told.to;
      const b: Building = { id: s.nextId++, owner: seat, kind: box.holds, x: c.x, y: c.y, w: BUILDINGS[box.holds].w, ...(c.z !== undefined ? { z: c.z } : {}), built: false, progress: 0, box: box.id, pack: false, have: {}, slots: {}, order: null, work: 0, worker: 0, sleeper: 0 };
      s.buildings.push(b);
      // From a gnome's inventory (Tutorial 1001m-n): that gnome takes it there and sets it up itself
      // (evt_task_buildup on the carrier, the engine's gnome-selected branch).
      // Or a lying box alt-clicked with a gnome selected (2026-11-08): that gnome fetches it first.
      const g = box.carrier ?? s.gnomes.find((x) => x.id === c.gnome) ?? null;
      const ev: Event[] = [{ e: "placed", building: b.id, kind: b.kind }];
      if (g) {
        const out = breakIn(s, g, ev, true);
        // Out of its inventory into its hands (whatever it held goes into the inventory, or down if that is full).
        const h = g.inv.find((x) => x.id === box.id);
        if (h) {
          g.inv = g.inv.filter((x) => x !== h);
          if (g.carry) stow(s, g);
          takeInHand(g, h);
        }
        const deliver = { j: "deliver" as const, building: b.id };
        const job: Job = box.carrier ? deliver : { j: "fetch", item: box.id, then: deliver };
        g.told = true;
        g.userAt = s.tick;
        g.rest = 0;
        claim(s, g, job);
        behind(g, out, job);
      }
      return ev;
    }
    case "drop": {
      const g = s.gnomes.find((x) => x.id === c.gnome)!;
      const ev: Event[] = [];
      const out = breakIn(s, g, ev, true);
      // On the ground: a spot picked up a cave's back wall (where one can cling) is the floor under it, never a climb
      // there to put a book down (2026-11-22).
      let to = at(s, c.x, c.y);
      while (!grounded(s, to) && to + s.w < s.w * s.h && stand(s, to + s.w)) to += s.w;
      // At the depth picked (putdown <item> <pos>): it walks there and bends there.
      if (c.z !== undefined) g.lane = { at: to, z: c.z };
      else delete g.lane;
      g.told = true;
      g.userAt = s.tick;
      g.rest = 0;
      g.idle = 0;
      g.wait = null;
      behind(g, out, { j: "drop", items: c.items, to });
      return ev;
    }
    case "pack": {
      const b = s.buildings.find((x) => x.id === c.building)!;
      // set_prod_pack: a gnome comes to take it down (pack → prod_builddown); again: called off.
      b.pack = !b.pack;
      b.progress = setupTicks(b.kind);
      for (const g of s.gnomes) if (jobBuilding(g.job) === b.id && g.job?.j !== "sleep") stop(s, g);
      return [];
    }
    case "scene": {
      // (Played again from its start on a page loaded while it was on show: its full time again.)
      const sc = s.scenes!.on.find((x) => x.n === c.n)!;
      sc.hold = 0;
      return [];
    }
    case "lore":
      return loreSwitch(s, c.point, c.turn), [];
    case "sceneEnd": {
      const sc = s.scenes!.on.find((x) => x.n === c.n)!;
      // What it left on the things that outlive it, kept in the game (scenemarks.ts): a reload, another screen sees it.
      if (c.marks) keepMarks(s, c.marks);
      if (c.wait && sc.hold !== undefined) return (sc.grace ??= SCENE.grace), [];
      sceneOver(s, sc);
      return [{ e: "sceneEnd", n: sc.n, seq: sc.seq, seat }];
    }
    case "guard": {
      const b = s.buildings.find((x) => x.id === c.building)!;
      if (c.mode) b.guard = c.mode;
      else delete b.guard;
      return [];
    }
    case "store": {
      const b = s.buildings.find((x) => x.id === c.building)!;
      b.store = STORE_KINDS.filter((k) => (k === c.kind ? c.on : b.store?.includes(k)));
      return [];
    }
    case "door": {
      const b = s.buildings.find((x) => x.id === c.building)!;
      b.door = c.mode;
      // Whoever was on its way through a door now shut finds another way or gives up at its next step.
      for (const g of s.gnomes) if (g.path.some((t) => shut(s, t, false, g.owner))) g.path = [];
      return [];
    }
    case "order": {
      const b = s.buildings.find((x) => x.id === c.building)!;
      setSlot(b, c.item, c.count);
      // A farm switched to another kind, or its kind switched off, stops breeding (farm.tcl: last_slot != current_slot).
      if (b.breeds && (c.item !== b.breeds.item ? c.count !== 0 && c.item in FARM.due : c.count === 0)) delete b.breeds;
      // Stopped with nothing else ordered: the work done on it is lost, the material brought and unused lies free
      // again in front of the workshop (the manual).
      if (!Object.keys(b.slots).length && Object.keys(b.have).length) {
        giveBack(s, b, 0.2, 0.6);
      }
      return [];
    }
    case "fell": {
      const m = s.mushrooms.find((x) => x.id === c.mushroom)!;
      // (This side's wish: another side's gnomes leave it be. docs/ownership.md)
      m.fell = true;
      m.fellBy = seat;
      return [];
    }
    case "attack": {
      const cr = s.creatures.find((x) => x.id === c.creature)!;
      (cr.hunted = true), (cr.huntedBy = seat);
      return [];
    }
    case "worktime": {
      const g = s.gnomes.find((x) => x.id === c.gnome)!;
      // The clock moves in whole hours (the manual: drag the sun or the moon; a click turns it by an hour).
      g.shift = { start: Math.round(c.start) % CLOCK.hours, len: Math.round(c.len) };
      return [];
    }
    case "rename": {
      s.gnomes.find((x) => x.id === c.gnome)!.name = c.name.trim();
      return [];
    }
    case "auto": {
      const g = s.gnomes.find((x) => x.id === c.gnome)!;
      g.auto = c.on;
      if (!c.on && g.job && g.job.j !== "eat" && g.job.j !== "sleep") stop(s, g);
      return [];
    }
    case "assign": {
      const b = s.buildings.find((x) => x.id === c.building)!;
      // One workshop per gnome (the gnome's preference, prod_gnome_preferred_workplace), several gnomes may prefer one;
      // the same Alt-click again frees it.
      const g = s.gnomes.find((x) => x.id === c.gnome)!;
      g.prefer = g.prefer === b.id ? 0 : b.id;
      g.wait = null;
      return [];
    }
    case "tell":
      return tell(s, c);
    case "demolish": {
      // A site called off: the box, if it got there, goes back to being a box where the site was.
      const b = s.buildings.find((x) => x.id === c.building)!;
      s.buildings = s.buildings.filter((x) => x !== b);
      for (const g of s.gnomes) if (jobBuilding(g.job) === b.id) stop(s, g);
      if (!b.box) addBox(s, b.kind, b.owner, at(s, b.x + Math.floor(b.w / 2), b.y));
      return [];
    }
  }
}

/**
 * A direct order (init/eventgen.tcl → z_events.tcl evt_task_walk / dig / harvest / attack): the gnome drops what it
 * was doing (gnome_failed_work, tasklist_clear) and does this, in working time or not. A workshop's job it leaves is
 * only paused: the materials brought and the work done stay (our design's point 6).
 */
function tell(s: State, c: Extract<Command, { c: "tell" }>): Event[] {
  const ev: Event[] = [];
  const gs = c.gnomes.map((id) => s.gnomes.find((g) => g.id === id)!);
  let cell: number[] = [];
  if (c.act === "dig") {
    // The click's 2×2 cell is marked (gnome_announce_dig stamps the mark), and dug from the clicked tile on.
    const marks = side(s, gs[0].owner).marks;
    cell = rect(s, { x: c.x, y: c.y, w: 2, h: 2 }).filter((t) => markable(s, t) || marks.includes(t));
    const fresh = cell.filter((t) => !marks.includes(t) && markable(s, t));
    marks.push(...fresh);
    if (fresh.length) ev.push({ e: "marked", tiles: fresh });
  }
  for (const [k, g] of gs.entries()) {
    // A baby only toddles where it is sent; a trapped one goes nowhere (data.ts TRAPPED), nor one out of play.
    if ((g.baby && c.act !== "walk") || g.trapped || g.out || g.onFenris !== undefined) continue;
    // A thing for one (a barrel to open, a thing to take, a switch): one of the group goes, the others stay at what
    // they were doing (2026-11-22: "originally only one from the group goes"); before, they walked along. The
    // dimension gate takes everyone sent (the whole colony has to go through it).
    if (k > 0 && ONE_DOES.includes(c.act) && !(c.act === "switch" && s.switches?.find((x) => x.id === c.target)?.cls === "Dimensionstor")) continue;
    const before = g.job;
    // Sent again where it is already walking (walk_action: event_repeat, -speedtype 2; the manual's double-click):
    // it breaks into a run in its stride, from where it is in its step, never back to the tile it left (the owner
    // 2026-11-11: "I double tap, I expect to run, instead the diggle stutters a step back").
    if (c.act === "walk" && !g.baby && before?.j === "walk" && before.to === at(s, c.x, c.y) && g.path.length && g.path[g.path.length - 1] === before.to) {
      g.userAt = s.tick;
      before.run = true;
      if (mayRun(g) && !g.run) {
        g.run = true;
        const was = g.stepLen;
        if (was) {
          g.stepLen = stepTicks(s, g.at, g.path[0], true);
          g.step = Math.min(g.stepLen - 1, Math.floor((g.step * g.stepLen) / was));
        }
      }
      continue;
    }
    // What it was doing is broken in on (stop_prod). Sent somewhere, it takes along what it holds (a picked-up item);
    // any other order frees its hands.
    const out = breakIn(s, g, ev, c.act === "walk");
    g.userAt = s.tick;
    g.rest = 0;
    let job: Job | null = null;
    delete g.lane;
    if (c.act === "walk") {
      const to = at(s, c.x, c.y);
      // To the point picked, depth and all; the others of a group a step before and behind the first.
      if (c.z !== undefined && !g.baby) g.lane = { at: to, z: Math.max(0, Math.min(15, c.z + ((k + 1) >> 1) * (k % 2 ? 1.2 : -1.2))) };
      // Sent again where it is already going: it runs (walk_action: event_repeat, -speedtype 2; the manual's
      // double-click = run).
      job = g.baby ? babySent(s, g, to) : { j: "walk", to, ...(before?.j === "walk" && before.to === to ? { run: true } : {}) };
    }
    else if (c.act === "dig") {
      // From the edge it can get at (get_digedge): a tile of the cell with an open side in reach, else the
      // colony's nearest mark it can reach, so the way there gets dug.
      const r = reach(s, g.at);
      // By the same rule the dig itself goes by (digFrom: never past a marked tile left behind), else the order was
      // given a tile its digger then gave up at once, and the group stood idle (2026-11-19 22:04: a tunnel's head
      // ordered on while its upper tile was being dug; the lane's other tile comes first, from the marks below).
      const can = (t: number) => diggable(s, t) && digFrom(s, t).some((n) => r.has(n));
      // A tile it can dig standing on the floor before one it would hang on the wall for (a tunnel's column: the tile
      // at its feet first, then the one over it from the tile just opened; The owner 2026-11-17: "digging horizontal tunnel
      // shouldn't need to climb").
      const footed = (t: number) => digFrom(s, t).some((n) => r.has(n) && grounded(s, n));
      const open = cell.filter(can).sort((a, b) => Number(footed(b)) - Number(footed(a)));
      const [cx, cy] = [c.x + 0.5, c.y + 0.5];
      const dist = (t: number) => Math.abs((t % s.w) - cx) + Math.abs(Math.floor(t / s.w) - cy);
      const t = open.length ? open[k % open.length] : side(s, g.owner).marks.filter(can).sort((a, b) => dist(a) - dist(b))[0];
      job = t !== undefined ? { j: "dig", tile: t, then: cell.filter((x) => x !== t) } : null;
    } else if (c.act === "fell") {
      const m = s.mushrooms.find((x) => x.id === c.target)!;
      // One fells it; the rest of the group walks along. The first takes it over from a gnome that meant to fell it on
      // its own (takeOver), as with any thing ordered (2026-11-17 21:37: "Marit won't take any commands, she fell
      // one pilz but ignores next": another's own claim on the mushroom made her order a mere walk there).
      job = k > 0 ? { j: "walk", to: m.at } : { j: "fell", mushroom: m.id };
    } else if (c.act === "attack") {
      const beast = s.creatures.find((x) => x.id === c.target);
      // At Fenris: at his nearer foot standing, onto a free grip on his knees.
      job = beast ? attackOrder(s, g, beast, true) : { j: "brawl", gnome: c.target!, told: true };
    }
    else if ((c.act === "catch" || c.act === "pickup") && k === 0 && full(g)) job = { j: "shrug", t: SHRUG + SHRUG_LOOK, look: true };
    else if (c.act === "catch") job = k === 0 ? { j: "fight", creature: c.target!, catch: true } : { j: "walk", to: s.creatures.find((x) => x.id === c.target)!.at };
    else if (c.act === "use" && k === 0) {
      // From its inventory into its hands and eaten; from the ground it goes and gets it first (pickup, use_item).
      const h = g.inv.find((x) => x.id === c.target);
      if (h) {
        g.inv = g.inv.filter((x) => x !== h);
        takeInHand(g, h);
      }
      job = { j: "eat", item: c.target! };
    } else if (c.act === "open") {
      // One kicks it open (or reads the book); the rest walk along. A book it carries it puts down where it stands and
      // reads there (z_procs.tcl open_box: beamto_world, then play_anim read).
      const h = k === 0 ? g.inv.find((x) => x.id === c.target && x.kind === "Schatzbuch") : undefined;
      if (h) (g.inv = g.inv.filter((x) => x !== h)), s.items.push(laid(h, g.at, g.dx, g.owner));
      const book = s.items.find((x) => x.id === c.target && x.kind === "Schatzbuch");
      const b = s.barrels.find((x) => x.id === c.target);
      const door = s.doors?.find((x) => x.id === c.target && x.cls === "Tuer_LavaK");
      if (door) job = { j: "door", door: door.id, t: 0 };
      else if (book) job = k === 0 ? { j: "read", item: book.id } : { j: "walk", to: book.at };
      else if (b) job = k === 0 ? { j: "open", barrel: b.id } : { j: "walk", to: b.at };
    } else if (c.act === "mine") {
      // One knocks the stones out (mine: lock_item); the rest walk along.
      const b = s.boulders!.find((x) => x.id === c.target)!;
      job = k === 0 ? { j: "mine", boulder: b.id, left: BOULDER.order, t: 0 } : { j: "walk", to: b.at };
    } else if (c.act === "conquer") {
      // All of them at its rope, each pull on its own (evt_task_buildingconquer is every told gnome's: conquer;
      // The owner 2026-12-03 "many dwarfs at once are allowed to capture the building, the more the quicker").
      job = { j: "conquer", building: c.target!, t: 0 };
    } else if (c.act === "convert") {
      // One takes it; the rest walk along. A full inventory can't (convert: inv_check, the pickup's own test).
      const o = s.gnomes.find((x) => x.id === c.target)!;
      job = k > 0 ? { j: "walk", to: o.at } : full(g) ? { j: "shrug", t: SHRUG + SHRUG_LOOK, look: true } : { j: "convert", baby: o.id };
    } else if (c.act === "raze") {
      // All of them at it.
      job = { j: "raze", building: c.target!, t: 0 };
    } else if (c.act === "smash") {
      // All of them at it (the trolls' door: a protection anyone fights).
      job = { j: "smash", door: c.target!, t: 0 };
    } else if (c.act === "switch") {
      // One flips it; the rest walk along.
      const sw = s.switches!.find((x) => x.id === c.target)!;
      job = k === 0 || sw.cls === "Dimensionstor" ? { j: "switch", sw: sw.id } : { j: "walk", to: sw.at };
    } else if (c.act === "pickup" && k === 0) {
      // Picks it up (evt_task_pickup); one gnome takes it, the others stay.
      const it = s.items.find((x) => x.id === c.target);
      // An order is an order (2026-11-08 12:22): it takes the thing over from whoever meant to get it.
      if (it) job = { j: "fetch", item: it.id, then: { j: "hold" } };
    }
    if (job) {
      g.told = true;
      g.idle = 0;
      g.wait = null;
      takeOver(s, g, job);
      claim(s, g, job);
    }
    behind(g, out, job);
  }
  return ev;
}

/** A direct order's thing taken from the gnome that meant to get it on its own: that one walks on and comes too late
 * (`late`). Whatever the order is for that another can hold (an item fetched or eaten, a mushroom felled): an order is
 * an order (2026-11-08 12:22). */
function takeOver(s: State, g: Gnome, job: Job) {
  const thing = job.j === "fetch" || job.j === "eat" ? s.items.find((i) => i.id === job.item) : job.j === "fell" ? s.mushrooms.find((m) => m.id === job.mushroom) : undefined;
  if (!thing?.claim || thing.claim === g.id) return;
  const other = s.gnomes.find((x) => x.id === thing.claim);
  // A worker that only meant to bring it: its building's slot stays (release would free what it holds).
  if (other?.job && jobThing(other.job) === thing.id) other.lost = thing.id;
  thing.claim = 0;
}

/** The thing (an item or a mushroom) a job goes for, which it claims. */
const jobThing = (j: Job): number | undefined => (j.j === "fetch" || j.j === "eat" || j.j === "haul" || j.j === "arm" ? j.item : j.j === "fell" ? j.mushroom : undefined);

/** A box lying about (not carried, not yet opened at a site). */
/** A box lying about or in a gnome's hands (its inventory): what it holds, whose it is, who carries it. */
const boxOf = (s: State, id: number): { id: number; holds: BuildingKind; owner: Seat; carrier: Gnome | null } | null => {
  const it = s.items.find((i) => i.id === id && i.kind === "Kiste" && i.holds);
  if (it) return { id, holds: it.holds!, owner: it.owner!, carrier: null };
  const g = s.gnomes.find((x) => x.box?.id === id);
  if (g) return { ...g.box!, carrier: g };
  for (const x of s.gnomes) {
    const h = x.inv.find((h) => h.id === id && h.kind === "Kiste" && h.holds);
    if (h) return { id, holds: h.holds!, owner: h.owner!, carrier: x };
  }
  return null;
};

/** What making `item` at a workshop is: a product, or a known building as its box. */
/** The tile a gnome stands on at a building's seat, bed or place (its link's x from the building's middle), kept
 * within the building's own tiles: the view puts the gnome on the link itself. */
const seatTile = (s: State, b: Building, dx: number) => at(s, Math.max(b.x, Math.min(b.x + b.w - 1, Math.floor(b.x + b.w / 2 + dx))), b.y);

/** A free seat at an eating place of its colony within reach (EAT.range across, half that up or down): the best
 * place first (its stt_eatciv), then the nearest. */
function eatSeat(s: State, g: Gnome): { b: Building; k: number } | null {
  const [gx, gy] = xyOf(s, g.at);
  const places = s.buildings
    .filter((b) => b.owner === g.owner && b.built && !b.pack && EAT_AT[b.kind] && Math.abs(b.x + b.w / 2 - gx) <= EAT.range && Math.abs(b.y - gy) <= EAT.range / 2)
    .sort((a, c) => (LEISURE_FUN.eatCiv[c.kind] ?? 0) - (LEISURE_FUN.eatCiv[a.kind] ?? 0) || Math.abs(a.x - gx) - Math.abs(c.x - gx));
  if (!places.length) return null;
  const r = reach(s, g.at);
  for (const b of places) {
    const seats = EAT_AT[b.kind]!.seats;
    for (let k = 0; k < seats.length; k++) {
      if (b.guests?.[k]) continue;
      const spot = seatTile(s, b, seats[k].x);
      if (r.has(spot) && grounded(s, spot)) return { b, k };
    }
  }
  return null;
}

function productDef(item: string): { count: number; time: number; skill: Skill } {
  if (item in BUILDINGS) {
    const d = BUILDINGS[item as BuildingKind];
    return { count: 1, time: d.build, skill: d.skill };
  }
  return PRODUCTS[item as ItemKind]!;
}

/** Set-up ticks a gnome gets through per tick (get_buildanim_count: e = Transport + 0.3 × the material's skill). */
function setupRate(g: Gnome, kind: BuildingKind): number {
  const skill = BUILDINGS[kind].skill;
  const e = skill === "Holz" || skill === "Stein" ? g.xp.Transport + 0.3 * g.xp[skill] : g.xp.Transport * 1.3;
  return 0.9 / (1 - Math.max(0.1, Math.min(0.8, e)));
}

/** The material a workshop holds, laid out in front of it again, a dead gnome's cap still whose it was. */
function giveBack(s: State, b: Building, from = 0.3, spread = 0.4) {
  for (const [k, n] of Object.entries(b.have) as [ItemKind, number][])
    for (let i = 0; i < n; i++) {
      const cap = k === "Zipfelmuetze" ? b.caps?.shift() : undefined;
      const it = addItem(s, k, at(s, b.x + (i % b.w), b.y), from + spread * random(s), b.owner);
      if (cap) it.cap = cap;
    }
  b.have = {};
  b.caps = undefined;
}

/** A building packed: its stock on the ground, the box where it stood (genericprod.tcl packtobox; no more sight). */
function packUp(s: State, b: Building): Event[] {
  giveBack(s, b);
  s.buildings = s.buildings.filter((x) => x !== b);
  for (const g of s.gnomes) if (jobBuilding(g.job) === b.id) stop(s, g);
  const box = addBox(s, b.kind, b.owner, at(s, b.x + Math.floor(b.w / 2), b.y));
  // A store keeps what is on its shelves in its box, out of sight and use until it stands again (lager.tcl
  // prepare_packtobox, its second way: "alle Gegenstaende behalten und unsichtbar machen").
  const kept = [...(b.kept ?? []), ...s.items.filter((i) => i.store === b.id)];
  if (kept.length) {
    s.items = s.items.filter((i) => i.store !== b.id);
    (s.packed ??= {})[box.id] = kept;
  }
  return [{ e: "packed", building: b.id, kind: b.kind, item: box.id }];
}

// ---- the gnomes at work ------------------------------------------------------------------------------------------

const jobBuilding = (j: Job | null): number => (!j ? 0 : j.j === "fetch" ? jobBuilding(j.then) : "building" in j ? j.building ?? 0 : 0);

/** Drop the job and everything it held (claims, a building's worker slot, a carried item on the ground). */
function stop(s: State, g: Gnome, keepCarry = false) {
  release(s, g.job, g.id);
  g.job = null;
  g.after = undefined;
  g.told = false;
  g.path = [];
  g.busy = 0;
  // Its walk broken off: the next starts afresh.
  g.step = 0;
  g.stepLen = 0;
  g.pivot = undefined;
  g.fill = undefined;
  if (!keepCarry) putDown(s, g);
}

/**
 * Its way out of what it lies in, when something breaks in (z_procs.tcl stop_prod → sparetime_slp_end,
 * sparetime_fun_end → sparetime_sex_end → bordell.tcl guest_break): asleep, up from its bed (bedastop) or from the
 * ground or its tent (sleeptostand); in the brothel's shaking bed (its progress 4), out of it (brothelcstop). Only the
 * first break in five seconds (stop_prod's last_disturb, as `disturb`): an order straight after another goes at once.
 * Its job in that last phase, or null: nothing to get out of. Read before `disturb` notes the break.
 */
function wayOut(s: State, g: Gnome): Job | null {
  const j = g.job;
  if (!j || g.baby || g.path.length || s.tick - spare(g).disturbed <= MOOD.every * TICKS_PER_S) return null;
  if (j.j === "sleep" && j.up !== undefined) return j;
  // (Asleep: `t` counts from its falling asleep; a blow clears `sleeping` before the blow is answered, hurtGnome.)
  if (j.j === "sleep" && (g.sleeping || j.t !== undefined)) {
    const b = s.buildings.find((x) => x.id === j.building);
    return { ...j, up: b && j.bed !== undefined && BEDS[b.kind]?.beds[j.bed] ? BED_TICKS.end : BED_TICKS.ground };
  }
  if (j.j === "tryst" && j.st === "in") return { ...j, st: "out", t: 0 };
  return null;
}

/**
 * Something breaks in on what a gnome does: every order of the player's and a fight's call or blow alike (z_events.tcl
 * evt_task_*: gnome_failed_work, tasklist_clear, stop_prod). In mid-step it goes on from the nearer tile, not back to
 * the one it left; what it did stops, its mood by what that was (disturb); asleep it wakes. `keepCarry`: it keeps what
 * it holds. Returns its way out (wayOut), to put what comes next `behind`.
 */
function breakIn(s: State, g: Gnome, ev: Event[], keepCarry = false): Job | null {
  const out = wayOut(s, g);
  disturb(s, g);
  if (g.path.length && g.stepLen && g.step * 2 >= g.stepLen && !liftAt(s, g.at)) (facing(s, g, g.path[0]), (g.at = g.path[0]));
  stop(s, g, keepCarry);
  g.hatting = null;
  if (g.sleeping) (g.sleeping = false), ev.push({ e: "woke", gnome: g.id });
  return out;
}

/** What comes next (null: nothing), after its way out if it has one: the order's tasks queued behind stop_prod's. */
function behind(g: Gnome, out: Job | null, job: Job | null) {
  if (out) (g.job = out), (g.after = job);
  else g.job = job;
}

/**
 * A thing lying about taken by a gnome, into its hands or its pockets: the one way a thing becomes a gnome's (z_procs.tcl
 * beamto_inv: inv_add, set_owner), whatever it was taken for (to carry, to eat, to arm itself). Its side's from now on;
 * another side's, neither at war with it nor its ally, hears of the theft (its AI's iNeutralGnomeStoleItem:
 * clan.ts noteTheft). Until 2026-12-04 only a thing fetched was a theft: food eaten and a weapon taken changed hands
 * unheard.
 */
function take(s: State, g: Gnome, it: Item): Held {
  if (it.owner !== undefined && it.owner !== g.owner) noteTheft(s, it.owner, g.owner, it.kind === "Kiste", it.at);
  s.items = s.items.filter((x) => x !== it);
  return held(it, g.owner);
}

/**
 * Whether a gnome beams this tile with the crystal beam drill from where it stands (data.ts LASER): the drill in its
 * pockets, on a floor, the tile no lower than its feet, and one of the tile's edges (`spots`, where it would stand to
 * dig it) within reach of it and to be got at from here (`near`: the tiles within twice the reach's steps), so no beam
 * goes into a tunnel it couldn't walk to.
 */
function beamsFrom(s: State, g: Gnome, tile: number, spots: number[], near?: Set<number>): boolean {
  if (!g.inv.some((h) => h.kind === LASER.kind) || !stand(s, g.at) || !grounded(s, g.at)) return false;
  const [gx, gy] = xyOf(s, g.at);
  if (Math.floor(tile / s.w) > gy) return false;
  const inReach = spots.filter((n) => Math.hypot((n % s.w) - gx, Math.floor(n / s.w) - gy) <= LASER.reach);
  if (!inReach.length) return false;
  const r = near ?? reachWithin(s, g.at, LASER.reach * 2);
  return inReach.some((n) => r.has(n));
}

/**
 * Squashed by a trap or a piston, or turned to stone by a Medusa trap (z_methods.tcl get_trapped: gnome_failed_work,
 * tasklist_clear, state trapped): its errand dropped, it lies or stands there until it is over (data.ts TRAPPED).
 */
function trapGnome(s: State, g: Gnome, how: TrapHow) {
  stop(s, g);
  g.run = g.moving = g.riding = undefined;
  g.trapped = { how, t: 0 };
}

/** Whether a gnome may break into a run (z_dignwalk.tcl walk_action: no run animset when tired, with a box). */
const full = (g: Gnome) => g.inv.length >= invSlots(g.inv);
const mayRun = (g: Gnome) => !wearsPannier(g.inv) && g.alertness >= MOVE.tired && !g.box && g.carry !== "Kiste" && g.job?.j !== "strike";

/** What it holds in its hands goes into its inventory; down where it stands when that is full. */
function stow(s: State, g: Gnome) {
  if (!g.carry) return;
  if (g.inv.length >= invSlots(g.inv)) return putDown(s, g);
  g.inv.push(inHand(s, g)!);
  emptyHands(g);
}

function release(s: State, j: Job | null, gid: number) {
  if (!j) return;
  if (j.j === "fetch" || j.j === "eat" || j.j === "haul" || j.j === "arm") {
    const it = s.items.find((i) => i.id === j.item);
    if (it && it.claim === gid) it.claim = 0;
    if (j.j === "fetch") release(s, j.then, gid);
  }
  if (j.j === "fell") {
    const m = s.mushrooms.find((x) => x.id === j.mushroom);
    if (m && m.claim === gid) m.claim = 0;
  }
  const b = s.buildings.find((x) => x.id === jobBuilding(j));
  if (b && j.j === "tryst") trystBroken(s, b, j);
  if (b && b.worker === gid) b.worker = 0;
  if (b && b.sleeper === gid) b.sleeper = 0;
  if (b?.guests?.includes(gid)) b.guests = b.guests.map((x) => (x === gid ? 0 : x));
  // A building's box being carried: set down where the gnome stands, closed, for the next to take up.
  if (b?.half?.gnome === gid) {
    const g = s.gnomes.find((x) => x.id === gid);
    b.half = { ...b.half, at: g?.at ?? b.half.at, look: "closed", gnome: 0 };
  }
}

function claim(s: State, g: Gnome, j: Job) {
  // A chat: the other one stops strolling and waits, listening (sparetime_talk_start on both).
  if (j.j === "talk" && j.lead) {
    const o = s.gnomes.find((x) => x.id === j.with);
    if (o && (!o.job || o.job.j === "stroll")) {
      o.path = [];
      o.job = { j: "talk", with: g.id, lead: false, topic: j.topic, seed: j.seed, until: 0 };
      o.busy = 0;
      o.idle = 0;
    }
  }
  if (j.j === "fetch" || j.j === "eat" || j.j === "haul" || j.j === "arm") {
    const it = s.items.find((i) => i.id === j.item);
    if (it) it.claim = g.id;
  }
  if (j.j === "fell") {
    const m = s.mushrooms.find((x) => x.id === j.mushroom);
    if (m) m.claim = g.id;
  }
  const b = s.buildings.find((x) => x.id === jobBuilding(j));
  if (b && (j.j === "build" || j.j === "make" || j.j === "pack")) b.worker = g.id;
  if (b && j.j === "bathe" && j.seat !== undefined) (b.guests ??= [0, 0, 0])[j.seat] = g.id;
  if (b && j.j === "sleep") {
    if (j.bed !== undefined) (b.guests ??= BEDS[b.kind]!.beds.map(() => 0))[j.bed] = g.id;
    else b.sleeper = g.id;
  }
}

/** Sets the gnome walking toward a tile `goal` accepts; false when there is no way. */
function goTo(s: State, g: Gnome, goal: (i: number) => boolean): boolean {
  if (goal(g.at)) return true;
  // Another's automatic door is shut to a gnome at war with its owner (world.ts shut).
  // (A long way through a big dug-out colony or a village: the search goes on further before it gives up, else a
  // job the brain picked by what is reachable would be dropped and picked again for ever.)
  const path = route(s, g.at, goal, 4000, passableFor(g.owner)) ?? route(s, g.at, goal, 40000, passableFor(g.owner));
  if (!path) return false;
  g.path = path;
  return true;
}

const facing = (s: State, g: Gnome, tile: number) => {
  const [x] = xyOf(s, tile);
  const [gx] = xyOf(s, g.at);
  if (x !== gx) g.face = x > gx ? 1 : -1;
};

/** How long a gnome that came too late shakes its head (ticks). */
/**
 * A shake of the head (z_anims.tcl dontknow: mann.weissnich, 17 frames), after a look left and right when its inventory
 * has no room for what it was told to take (z_procs.tcl pickup: `play_anim leftright`, `play_anim dontknow`; mann.
 * blicken_rechts_links, 9 frames): the original says it so, with no word.
 */
const SHRUG = 17;
const SHRUG_LOOK = 9;
/** A switch's flip: the gnome's switchup clip (mann.schalten_hoch, 9 frames at 10 a second). */
const SWITCH_TICKS = 9;
/** A lava door worked: the kick or the press (mann.treten_maschine, knopf_druecken: 11 frames each at 10 a second). */
const DOOR_TICKS = 11;

/**
 * A thing of the lava world worked from its place (the things' objaction: fenris.ts hallPlan; the anvil's, lavastory.ts
 * anvilUse): its steps one after the other, each with what it begins with (the poison in, the plug out, the squeak,
 * through the gate, the anvil's look for the rings); the gnome faces the wall, to its right, or the thing.
 */
function hallWork(s: State, g: Gnome, j: Extract<Job, { j: "switch" }>, sw: NonNullable<State["switches"]>[number], ev: Event[], done: () => void): Event[] {
  if (!j.how) {
    const plan = hallPlan(s, sw, g);
    Object.assign(j, { how: plan.how, face: plan.face, k: 0, t: 0 });
    g.dx = sw.dx;
  }
  const thing = s.story.lava?.things?.find((x) => x.sw === sw.id);
  g.face = j.face === "toward" && thing && thing.x < (g.at % s.w) + g.dx ? -1 : 1;
  const how = j.how!;
  while ((j.k ?? 0) < how.length) {
    const [, ticks, fx] = how[j.k ?? 0];
    if (!j.t && fx) {
      if (fx === "anvil") anvilUse(s, g, ev);
      else hallEffect(s, g, fx, ev);
      // (Through the gate it is gone from the world.)
      if (!s.gnomes.includes(g)) return ev;
    }
    if ((j.t ?? 0) < ticks) {
      j.t = (j.t ?? 0) + 1;
      g.busy = j.t;
      return ev;
    }
    j.k = (j.k ?? 0) + 1;
    j.t = 0;
  }
  sw.by = g.id;
  return done(), ev;
}

/** A colony's gnomes out of the world for now and still its own (no end of the game): the men in the siren's crystal
 * (crystal.ts abduct), those gone through the dimension gate (fenris.ts). */
// (And the end's: the colony in the gate until the giant elf's scene lets it out, none of it left in Valhalla.)
const away = (s: State, p: number) => p === 0 && (!!s.story.crystal?.siren?.held?.length || !!s.story.lava?.gate?.through.length || (!!s.story.finale && s.story.finale.stage !== "fight"));

/** Where a workshop's open box stands while a building is made into it: just past its right side (near its work
 * dummy 3), else its left; with buildings close on both sides, before its own right end. -1: nowhere. */
function boxSpot(s: State, b: Building): number {
  for (const x of [b.x + b.w, b.x - 1, b.x + b.w + 1, b.x - 2]) {
    if (x < 0 || x >= s.w) continue;
    const i = at(s, x, b.y);
    if (stand(s, i) && !s.buildings.some((o) => o !== b && o.y === b.y && x >= o.x && x < o.x + o.w)) return i;
  }
  for (const x of [b.x + b.w - 1, b.x]) if (stand(s, at(s, x, b.y))) return at(s, x, b.y);
  return -1;
}

/**
 * A building made at a workshop into its box, one tick (data.ts BOXING: feuerstelle.tcl prod_item_actions for the
 * BOXED_CLASSES): the empty box set down beside the workshop, each material worked at the bench and its piece put into
 * the box, the box closed, taken up and carried before the workshop, set down there as the building's box, a sigh.
 * `item` may be gone when only the setting down and the sigh are left.
 */
/**
 * A making begins: how well this gnome does it (mood.ts expInfl: experience and mood; its clan's bent) and the
 * making's own roll decide its moves (workplan.ts), and with them how long it takes.
 */
/** A service's round done (workplan.ts): what it gave. */
function served(s: State, g: Gnome, b: Building, item: string, v?: string, q = 0): Event[] {
  // The theatre: the show's experience by how full the seats are (get_exp_fract), and for ten seconds its audience may
  // still cheer it (perform_finish).
  if (b.kind === "Theater") {
    for (const [k, n] of Object.entries(TECH_SERVICES._Theatervorstellung.gains) as [Skill, number][]) learn(g.xp, k, n * showShare(b) * (xpFactor(s, g)[k] ?? 1));
    b.performed = { q, until: s.tick + SHOW_AFTER };
  }
  // The brothel: its worker's round alone gives nothing (the bed does: the job "tryst").
  // The dojo: the training's own fighting skill, a little (prod_Dojo_anfaenger).
  if (DOJO[item]) learnFight(g.xp, DOJO[item], DOJO_GAIN);
  // The school: every pupil on its seat learns from this teacher (prod_school_seat → school_knowledge_transfer).
  // (A lesson begun before an empty room has no such turn.)
  if (b.kind === "Schule" && v !== "empty") for (const baby of pupils(s, b)) teach(g, baby);
  // The disco: the records' experience, a tenth a turn of them (prod_exp $exp_incrs 0.1), the whole a round.
  if (item === "_Auflegen") for (const [k, n] of Object.entries(TECH_SERVICES._Auflegen.gains) as [Skill, number][]) learn(g.xp, k, n * (xpFactor(s, g)[k] ?? 1));
  return [];
}

/**
 * A making's material used up at its workshop (prod_consume_from_workplace): the dead gnomes' caps among it go with
 * it, first brought first. The caps it took (the temple brings their gnomes back).
 */
function consume(b: Building, need: Partial<Record<ItemKind, number>>): Cap[] {
  for (const [k, n] of Object.entries(need) as [ItemKind, number][]) b.have[k] = (b.have[k] ?? 0) - n;
  const caps = b.caps?.splice(0, need.Zipfelmuetze ?? 0) ?? [];
  if (b.caps && !b.caps.length) b.caps = undefined;
  return caps;
}

function startPlan(s: State, g: Gnome, b: Building, item: string, need: Partial<Record<ItemKind, number>>, boxed: boolean) {
  const p: { infl: number; seed: number; v?: string } = { infl: Math.round(Math.max(0, Math.min(1, expInfl(g, item, xpFactor(s, g)))) * 1000) / 1000, seed: Math.floor(random(s) * 0x7fffffff) + 1 };
  // A lesson with nobody on the seats is a short one (schule.tcl: `if $seatoccup`).
  if (b.kind === "Schule" && !pupils(s, b).length) p.v = "empty";
  // The brothel's worker: a woman breathes out where a man scratches himself; first what the last pair left it doing.
  if (b.kind === "Bordell") p.v = brothelRound(g, b);
  // The hospital's doctor: a round by how far its cure is (places.ts cureRound).
  if (b.kind === "Krankenhaus" && item === "_Heilen") p.v = cureRound(s, g, b);
  return { ...p, ticks: Math.max(1, planOf(b.kind, item, need, p, boxed).ticks) };
}

function makeBox(s: State, g: Gnome, b: Building, j: Extract<Job, { j: "make" }>, item: BuildingKind | undefined, done: () => void): Event[] {
  const ev: Event[] = [];
  const T = BOXING;
  const def = item ? productDef(item) : null;
  const need = item ? productMaterial(item) : {};
  const pieces = Math.max(1, Object.values(need).reduce((a: number, n) => a + (n ?? 0), 0));
  const lacking = () => Object.entries(need).some(([k, n]) => (b.have[k as ItemKind] ?? 0) < (n ?? 0));
  // Walks to a tile; true once there (and the job dropped when there is no way).
  const there = (tile: number) => {
    if (g.at === tile) return true;
    if (!goTo(s, g, (i) => i === tile)) done();
    return false;
  };
  // At the box: on its tile, just left of it, turned to it (prod_go_near_workdummy 3 0.5, prod_turnright).
  const atBox = (tile: number) => {
    if (!there(tile)) return false;
    g.dx = 0.3;
    g.face = 1;
    g.busy = 1;
    return true;
  };
  // Taken up again after an interruption: where the box got to.
  j.step ??= !b.half ? "set" : b.half.look === "open" ? "work" : "close";
  j.t ??= 0;
  switch (j.step) {
    case "set": {
      if (lacking()) return done(), ev;
      const spot = boxSpot(s, b);
      if (spot < 0) return done(), ev;
      if (!atBox(spot)) return ev;
      // Bent down, the empty box beside it (prod_beam_itemtype_near_dummypos Halbzeug_kiste 3 1).
      // (A workshop that runs on energy: the piece's portion is taken as its box is set, like any product's.)
      const src = energySource(s, b);
      if (src === null) return done(), ev;
      if (++j.t === T.benda) {
        // Right before the gnome that bends over it, whichever way it stands (at a fixed 0.8 of the tile it lay
        // behind a gnome turned the other way, which then leant over nothing).
        b.half = { at: spot, dx: g.dx + (g.face > 0 ? 0.45 : -0.45), look: "open", gnome: 0, put: 0 };
        if (src) src.energy = energyOf(src) - ENERGY_USE[b.kind]!.job;
      }
      if (j.t >= T.benda + T.bendb) (j.step = "work"), (j.t = 0);
      return ev;
    }
    case "work": {
      if (!def || lacking() || !b.half) return done(), ev;
      const beside = besideBuilding(s, b);
      if (!beside(g.at)) {
        if (!goTo(s, g, beside)) done();
        return ev;
      }
      facing(s, g, at(s, b.x + Math.floor(b.w / 2), b.y));
      g.busy++;
      if (b.work === 0 || !b.plan) b.plan = startPlan(s, g, b, item!, need, true);
      b.work += 1;
      // A piece done: into the box, once or twice (fewer the better it works: prod_anim_loop_expinfl put 1 2).
      if (Math.floor((Math.min(b.work, b.plan.ticks) / b.plan.ticks) * pieces) > b.half.put) {
        j.step = "put";
        // (First the steps over from the workshop's spot to the box: drawn there all the while, it put the piece in
        // from two tiles away. BOXING.over.)
        j.t = -BOXING.over;
        j.puts = Math.round(2 - Math.max(0, Math.min(1, expInfl(g, item!))));
      }
      return ev;
    }
    case "put": {
      if (!b.half) return (j.step = "set"), ev;
      if (!atBox(b.half.at)) return ev;
      if (++j.t >= T.put * (j.puts ?? 1)) {
        b.half.put++;
        j.t = 0;
        j.step = b.half.put >= pieces ? "close" : "work";
      }
      return ev;
    }
    case "close": {
      if (!b.half) return (j.step = "set"), ev;
      if (!atBox(b.half.at)) return ev;
      // Closed (puta, putb), taken up (takeboxa) and on the arm (takeboxb): not into the inventory.
      const t = ++j.t;
      if (t === T.puta) b.half.look = "closed";
      if (t === T.puta + T.putb + T.takea) (b.half.look = "carried"), (b.half.gnome = g.id);
      if (t >= T.puta + T.putb + T.takea + T.takeb) {
        j.step = "carry";
        j.t = 0;
        // Before the workshop, on its side nearest the gnome (walk_dummy_with_box, get_place near the workshop).
        const [gx] = xyOf(s, g.at);
        j.to = at(s, Math.max(b.x, Math.min(b.x + b.w - 1, gx)), b.y);
      }
      return ev;
    }
    case "carry": {
      if (!b.half || b.half.gnome !== g.id) return (j.step = "close"), (j.t = 0), ev;
      if (!there(j.to ?? g.at)) return ev;
      g.dx = 0.5;
      g.busy = 1;
      j.step = "down";
      j.t = 0;
      return ev;
    }
    case "down": {
      g.busy = 1;
      const t = ++j.t;
      if (t === T.downa) {
        // Set down: the building's box now (prod_createproduct_box_with_dummybox), the dummy box gone.
        b.half = undefined;
        b.work = 0;
        if (item && def && b.order?.item === item && !lacking()) {
          consume(b, need);
          if (b.order.left > 0) setSlot(b, item, b.order.left - 1);
          addBox(s, item, b.owner, g.at, Math.min(0.9, g.dx + 0.25));
          gainFrom(g.xp, item, xpFactor(s, g));
          ev.push({ e: "made", building: b.id, item, count: 1, uses: [`item:${item}`] });
        }
      }
      if (t >= T.downa + T.downb + T.bendb) (j.step = "tired"), (j.t = 0);
      return ev;
    }
    case "tired":
      g.busy = 1;
      if (++j.t >= T.tired) done();
      return ev;
  }
  return ev;
}

/** One tick of a gnome's job once it stands where the job is done. Returns events. */
/** A tile it may dig from a spot once the tiles holding it back there are dug, all of them being dug by others now. */
function waitedOn(s: State, g: Gnome, t: number, from: number): boolean {
  const held = digBlockers(s, t, from);
  return held.length > 0 && held.every((m) => s.gnomes.some((o) => o !== g && o.job?.j === "dig" && o.job.tile === m && !o.path.length));
}

function work(s: State, g: Gnome): Event[] {
  const j = g.job!;
  const ev: Event[] = [];
  const done = () => {
    release(s, g.job, g.id);
    // A direct order done: it stands a little before the colony's jobs take it (USER.rest). Its own job done: it
    // lingers a moment (work_idle's idle ticks), as the original's gnomes do between jobs.
    if (g.told) g.rest = s.tick + USER.rest;
    else if (g.job && g.job.j !== "stroll" && g.job.j !== "eat" && g.job.j !== "sleep") g.rest = s.tick + DISPATCH.linger[0] + Math.floor(random(s) * (DISPATCH.linger[1] - DISPATCH.linger[0]));
    const told = g.told;
    g.job = null;
    g.told = false;
    g.busy = 0;
    // Out of where it lay: on with what waited behind that (wayOut), an order still the player's.
    if (g.after !== undefined) {
      const next = g.after;
      g.after = undefined;
      if (next) (g.job = next), (g.told = told), (g.rest = 0);
    }
  };
  // Gone for a thing another was ordered to take: it walks on to where it lay, then shakes its head there.
  const late = (it: { at: number } | undefined) => {
    if (it && g.at !== it.at && goTo(s, g, (i) => i === it.at)) return;
    release(s, g.job, g.id);
    g.job = { j: "shrug", t: SHRUG };
    g.lost = undefined;
    g.busy = 0;
  };
  switch (j.j) {
    case "shrug":
      if (--j.t <= 0) done();
      return ev;
    case "dig": {
      const marks = side(s, g.owner).marks;
      const deepen = deepenable(s, j.tile);
      /** After its tile is dug (by its own swing or another's of its group): on with the order's cell, or along the
       * stretch (dig_continue). False: nothing more here. */
      const goOn = (there: boolean): boolean => {
        // A direct order goes on with the clicked cell's next tile it can get at.
        const r = j.then?.length ? reach(s, g.at) : null;
        const ok = (t: number, floor: boolean) => diggable(s, t) && marks.includes(t) && digFrom(s, t).some((n) => r!.has(n) && (!floor || grounded(s, n)));
        const next = r ? (j.then!.find((t) => ok(t, true)) ?? j.then!.find((t) => ok(t, false))) : undefined;
        // A direct order on a cave's tile not yet at its depth: the next swing at the same tile.
        if (!there && g.told) {
          g.busy = 0;
          return true;
        }
        if (next !== undefined && g.told) {
          g.job = { j: "dig", tile: next, then: j.then!.filter((t) => t !== next) };
          g.busy = 0;
          return true;
        }
        // At work it goes on along the stretch it is digging (z_dignwalk.tcl dig_continue: while no sparetime is due,
        // dig_next from where it stands, a short walk at most), one job for the stretch, not a new think per tile
        // (the owner's notes 11-09 08:28, 12:19).
        // (A told gnome too, once its cell is dug: dig_continue goes on while no spare time is due, the order or not;
        // The owner 2026-11-17: "after direct dig command digs only two tiles then changes jobs".)
        if (working(s, g)) {
          const near = reach(s, g.at, 40);
          const caves = side(s, g.owner).caves ?? [];
          const alone = digTaken(s, g, caves);
          const beside = [j.tile - s.w, j.tile + s.w, j.tile - 1, j.tile + 1];
          const gx = g.at % s.w;
          const gy = Math.floor(g.at / s.w);
          // With the crystal beam drill the next tile may be one it beams from here, as far as its reach (data.ts LASER):
          // a tile beside an edge within the reach's straight line is at most 1.5 times it and one more off in steps.
          const laser = g.inv.some((h) => h.kind === LASER.kind);
          const beamNear = laser ? reachWithin(s, g.at, LASER.reach * 2) : undefined;
          const beams = new Map<number, boolean>();
          const beam = (t: number) => {
            if (!beamNear) return false;
            if (!beams.has(t)) beams.set(t, beamsFrom(s, g, t, deepenable(s, t) ? deepenSpots(s, t) : digFrom(s, t), beamNear));
            return beams.get(t)!;
          };
          const far = laser ? Math.ceil(LASER.reach * 1.5) + 1 : 3;
          // A tile of its own first, then one beside another (data.ts DIG.crew).
          const pick = (taken: Set<number>): number | undefined => {
            let best: number | undefined;
            let bd = Infinity;
            // The least dug of the marked tiles within reach first (rock, then a tunnel's depth, then 7, then 3), the
            // nearer of two alike: a cave goes down a level at a time over its whole width, never one deep hole beside
            // uncut rock (each swing takes one node one level down and dig_next moves on: z_dignwalk.tcl dig_execute).
            const left = (t: number) => (diggable(s, t) ? 15 : deepenable(s, t) ? (s.depth?.[t] ?? 11) : -1);
            for (const t of s.tiles[j.tile] === TILE.OPEN && !there ? [j.tile, ...marks] : marks) {
              if (taken.has(t) || left(t) < 0) continue;
              const d = Math.abs((t % s.w) - gx) + Math.abs(Math.floor(t / s.w) - gy);
              if (d > far || (d > 3 && !beam(t))) continue;
              // (The rock beside the tile just dug before anything else: the lane's other tile, brain.ts digFrom.)
              // (And one it digs from where it stands before one it walks to.)
              const sc = d - left(t) * 10 - (beside.includes(t) && diggable(s, t) ? 1000 : 0) - ((diggable(s, t) && digFrom(s, t).includes(g.at)) || beam(t) ? 2000 : 0) - (diggable(s, t) && digFrom(s, t).some((n) => near.has(n) && grounded(s, n)) ? 1500 : 0);
              if (sc < bd && (beam(t) || (deepenable(s, t) ? deepenSpots(s, t) : digFrom(s, t)).some((n) => near.has(n)))) (best = t), (bd = sc);
            }
            return best;
          };
          const taken = alone;
          let best = pick(alone);
          // Nothing to dig now but its own side's next tile, held back by the tile beside it that another is digging:
          // it waits for that one on the spot rather than wander off (two going down a shaft side by side).
          if (best === undefined) {
            const next = marks.find((t) => !taken.has(t) && diggable(s, t) && Math.abs((t % s.w) - gx) + Math.abs(Math.floor(t / s.w) - gy) <= 3 && digSpots(s, t).some((n) => near.has(n) && waitedOn(s, g, t, n)));
            if (next !== undefined) {
              g.job = { j: "dig", tile: next, wait: DIG.wait };
              g.busy = 0;
              return true;
            }
          }
          // Else beside another digger at its tile (data.ts DIG.crew).
          best ??= pick(digTaken(s, g, caves, DIG.crew));
          if (best !== undefined) {
            // A practised digger's swing goes on to the next spot (dig_execute: none below tttfailmax_dig).
            g.job = { j: "dig", tile: best, ...(g.xp.Stein >= DIG.failmax ? { more: (j.more ?? 0) + 1 } : {}) };
            g.busy = 0;
            return true;
          }
        }
        return false;
      };
      if ((!diggable(s, j.tile) && !deepen) || !marks.includes(j.tile)) {
        // Dug by another of those at it (data.ts DIG.crew): each digger goes on by itself (z_dignwalk.tcl: every one
        // runs its own dig_continue), not only the one whose swing broke it.
        if (!g.path.length && digSpots(s, j.tile).includes(g.at) && s.tiles[j.tile] === TILE.OPEN && goOn(true)) return ev;
        return done(), ev;
      }
      // A tunnel's tile of a cave is dug deeper from where it is (or beside it); rock from beside it.
      const spots = deepen ? deepenSpots(s, j.tile) : digFrom(s, j.tile);
      // With the crystal beam drill, from where it stands while the tile's edge is in reach (data.ts LASER), each beam
      // decided as it starts.
      if (j.left === undefined) j.beam = beamsFrom(s, g, j.tile, spots) || undefined;
      // Waiting where it stands for the one beside it to dig its tile (the lane's other side), a while at most.
      if (j.wait !== undefined && !spots.length) {
        if (--j.wait <= 0 || !digSpots(s, j.tile).some((n) => waitedOn(s, g, j.tile, n))) done();
        return ev;
      }
      delete j.wait;
      if (!j.beam && (!spots.includes(g.at) || !stand(s, g.at))) {
        // The tile's crew at it already (data.ts DIG.crew), ones that were nearer (brain.ts: a far claim is free to a
        // near one): it gives way.
        if (s.gnomes.filter((o) => o !== g && o.job?.j === "dig" && o.job.tile === j.tile && spots.includes(o.at) && !o.path.length).length >= (g.told ? DIG.group : DIG.crew)) return done(), ev;
        // A walk between: the swing that took the last spot is over, and one begun where it no longer stands (the floor
        // or the hold under it dug away) starts again where it gets to.
        delete j.more;
        delete j.left;
        delete j.slip;
        // Across its lane where it can (brain.ts digAcross), else from any side.
        // On the floor where it can, never hanging on the wall beside the tile while a floor spot is there.
        const floor = spots.filter((n) => grounded(s, n));
        const across = deepen ? [] : digAcross(s, j.tile, spots);
        const acrossFloor = across.filter((n) => grounded(s, n));
        const tries = [acrossFloor, floor, across, spots].filter((l) => l.length);
        if (!tries.some((l) => goTo(s, g, (i) => l.includes(i)))) done();
        return ev;
      }
      if (g.at !== j.tile) facing(s, g, j.tile);
      const sand = s.tiles[j.tile] === TILE.SAND;
      const hammer = g.inv.some((h) => h.kind === HAMMER.kind);
      // The swing that took the last spot may take this one too (dig_execute's loop: half the chance each time); a
      // beam takes one tile (its loop breaks after the first).
      let bites = !j.beam && j.more !== undefined && j.left === undefined && random(s) < digBite(g.xp.Stein, sand, j.more, hammer);
      if (!bites) {
        // One swing of the pickaxe, a beginner's fumble before it when digging up or down (data.ts DIG).
        if (j.left === undefined) {
          const d = j.tile - g.at;
          j.slip = !j.beam && !hammer && g.xp.Stein < DIG.failmax && (d === s.w || d === -s.w) ? DIG.slip[d > 0 ? "down" : "up"] : 0;
          // (The jackhammer: its loops before a try, data.ts HAMMER; the beam: its loop's time, LASER.)
          j.left = j.beam ? laserTicks(g.xp.Stein) : hammer ? hammerTicks(g.xp.Stein) : j.slip + DIG.swing;
          delete j.more;
        }
        g.busy++;
        if (--j.left > 0) return ev;
        delete j.left;
        delete j.slip;
        // Every beam bites (dig_execute: `$laser || rand() < ...`).
        bites = !!j.beam || random(s) < digBite(g.xp.Stein, sand, 0, hammer);
      }
      if (bites) {
        // The story map hears of it before the carve (DigNotify, the marks still on): the world may grow (grow.ts).
        growthDug(s, g.owner, j.tile);
        // And the dressing of tunnels looks at what is planned round it (dress.ts).
        dressDug(s, g.owner, j.tile);
        // One swing, one level down (dig_apply): rock opens to a tunnel's depth (11); a planned cave's tile then goes
        // on to 7, 3 and the back wall (0), a swing each, its mark staying on it until it is there.
        const cave = sides(s).some((pl) => pl.caves?.includes(j.tile));
        const level = deepen ? (s.depth?.[j.tile] ?? 11) - 4 : 11;
        const there = !cave || level <= 0;
        if (cave && level > 0 && level < 11) (s.depth ??= {})[j.tile] = level;
        if (cave && there && !s.deep.includes(j.tile)) s.deep.push(j.tile);
        if (there && s.depth) delete s.depth[j.tile];
        s.tiles[j.tile] = TILE.OPEN;
        s.floor[j.tile] = 8;
        sceneryDug(s, j.tile);
        practise(g.xp, "Stein", DIG_XP * (xpFactor(s, g).Stein ?? 1));
        if (there) {
          for (const pl of sides(s)) if (pl.caves) pl.caves = pl.caves.filter((t) => t !== j.tile);
          // Dug: no one's mark stays on it (two colonies may have marked the same tile).
          for (const pl of sides(s)) pl.marks = pl.marks.filter((t) => t !== j.tile);
          // The last tile of a planned cave: the colony hears of it (the one line a cave is worth, the owner 2026-11-14:
          // every mark as a line was "too much news noise", "only cave completed?").
          const me = s.players[g.owner];
          if (cave && me?.caveStamps?.some((st) => { const all = caveTiles(s, st.size, st.x, st.y) ?? []; return all.includes(j.tile) && !all.some((t) => me.caves?.includes(t)); })) ev.push({ e: "caveDone", tile: j.tile, seat: g.owner });
        }
        const stone = !deepen && random(s) < DIG_STONE;
        // The stone falls where the gnome stands (the dug tile may have no ground yet).
        if (stone) {
          // What it is, by how far the story has come (DIG_FINDS).
          const zone = DIG_FINDS.findLast((z) => !z.after || s.story.events?.includes(z.after))!;
          const roll = zone.mix.length > 1 ? random(s) : 0;
          addItem(s, zone.mix.find(([below]) => roll < below)![1], g.at, 0.3 + 0.4 * random(s));
        }
        ev.push({ e: "dug", tile: j.tile, stone });
        if (goOn(there)) return ev;
        done();
      }
      return ev;
    }
    case "fetch": {
      const it = s.items.find((i) => i.id === j.item);
      if (g.lost === j.item) return late(it), ev;
      if (!it || (it.claim && it.claim !== g.id)) return done(), ev;
      if (g.at !== it.at) {
        if (!goTo(s, g, (i) => i === it.at)) done();
        return ev;
      }
      // Picked up by hand: it bends for it first (z_procs.tcl pickup: rotate_towards, play_anim_pickup: bend, mann.buecken;
      // The owner 11-10 "anim to lift things"), then straight into its inventory, as itself (take_item, inv_add).
      if (j.then.j === "hold" && g.inv.length < invSlots(g.inv) && (j.bent = (j.bent ?? 0) + 1) < INV.bend) return ev;
      if (j.then.j === "hold" && g.inv.length < invSlots(g.inv)) {
        g.inv.push(take(s, g, it));
        return done(), ev;
      }
      takeInHand(g, take(s, g, it));
      g.job = j.then;
      g.busy = 0;
      claim(s, g, g.job);
      return ev;
    }
    case "guard": {
      const b = s.buildings.find((x) => x.id === j.building && x.built && !x.pack);
      // Off when its switch is, when the shift's stops are done, or when its leisure begins.
      if (!b || !b.guard || j.stops >= GUARD.stops || (!g.told && !working(s, g))) return done(), ev;
      const [bx, by] = [b.x + Math.floor(b.w / 2), b.y];
      const foe = (near: boolean) => {
        const [gx, gy] = xyOf(s, g.at);
        const hit = (t: number) => {
          const [x, y] = xyOf(s, t);
          if (near) return Math.hypot(x - gx, y - gy) <= GUARD.near;
          return Math.abs(y - gy) <= 1 && (x - gx) * j.face >= 0 && Math.abs(x - gx) <= GUARD.see;
        };
        const c = s.creatures.find((x) => x.hp > 0 && MONSTERS.includes(x.kind) && hit(x.at));
        if (c) return { j: "fight" as const, creature: c.id };
        const o = s.gnomes.find((x) => x.hp > 0 && !x.baby && x.owner !== g.owner && atWar(s, g.owner, x.owner) && hit(x.at));
        return o ? { j: "brawl" as const, gnome: o.id } : null;
      };
      const attack = (job: Job) => {
        release(s, g.job, g.id);
        g.job = job;
        g.busy = 0;
        claim(s, g, job);
        return ev;
      };
      // On its rounds anything hostile close by sets it off (the trigger, range 6).
      if (b.guard !== "near") {
        const f = foe(true);
        if (f) return attack(f);
      }
      if (j.to === undefined) {
        // This stop: at the house, or out to the side it now faces, on a floor near that spot.
        const want = bx + j.face * GUARD.out[b.guard];
        const spots = [...reach(s, g.at, 400, passableFor(g.owner))].filter((i) => stand(s, i) && grounded(s, i) && Math.abs(xyOf(s, i)[1] - by) <= 2 && Math.abs(xyOf(s, i)[0] - want) <= 4);
        spots.sort((p, q) => Math.abs(xyOf(s, p)[0] - want) - Math.abs(xyOf(s, q)[0] - want));
        j.to = spots[0] ?? g.at;
      }
      if (g.at !== j.to) {
        if (!goTo(s, g, (i) => i === j.to)) (j.to = g.at);
        return ev;
      }
      // Peering the way it faces (prod_anim scout), then the look for an enemy.
      g.busy = 1;
      if (++j.t < GUARD.scout) return ev;
      const f = foe(false);
      if (f) return attack(f);
      j.stops++;
      j.t = 0;
      j.face = j.face < 0 ? 1 : -1;
      delete j.to;
      return ev;
    }
    case "shelve": {
      // To the store with what it carries and onto a shelf place of its kind (lager.tcl store_item); no place left, or
      // the store gone: put down where it stands.
      const b = s.buildings.find((x) => x.id === j.building && x.built && !x.pack);
      if (!b || !g.carry) return putDown(s, g), done(), ev;
      if (!besideBuilding(s, b)(g.at)) {
        if (!goTo(s, g, besideBuilding(s, b))) putDown(s, g), done();
        return ev;
      }
      const slot = shelfFor(s, b, g.carry);
      if (slot < 0) return putDown(s, g), done(), ev;
      const tile = b.y * s.w + b.x + Math.floor(b.w / 2);
      const it = laid(inHand(s, g)!, tile, 0.5, g.owner);
      s.items.push(it);
      it.store = b.id;
      it.slot = slot;
      emptyHands(g);
      // tttgain__*_einlagern: exp_Transport 0.001 a thing.
      learn(g.xp, "Transport", 0.001);
      return done(), ev;
    }
    case "lay": {
      // The box to its place and down (the engine's box placement: carried there, put down, still a box).
      if (!g.box) return done(), ev;
      if (g.at !== j.to) {
        if (!goTo(s, g, (i) => i === j.to)) putDown(s, g), done();
        return ev;
      }
      g.dx = 0.5;
      return putDown(s, g), done(), ev;
    }
    case "deliver": {
      const b = s.buildings.find((x) => x.id === j.building);
      if (!b || !g.carry) {
        putDown(s, g);
        return done(), ev;
      }
      if (!besideBuilding(s, b)(g.at)) {
        if (!goTo(s, g, besideBuilding(s, b))) {
          putDown(s, g);
          done();
        }
        return ev;
      }
      // The box for this site: put down and opened (prod_buildup_new); set-up starts with the next job.
      if (g.box) {
        if (b.built || g.box.id !== b.box) return putDown(s, g), done(), ev;
        // The original tests the place once more when the gnome arrives, now against what really stands there and
        // not the last-seen ghosts (prod_buildup_check, docs/engine-re.md "Placing a building from its box"): on a
        // hit the order is dropped and the box stays a box.
        if (placeable(s, b.kind, b.x, b.y, undefined, b.id, b.z)) {
          s.buildings = s.buildings.filter((x) => x !== b);
          ev.push({ e: "unplaced", building: b.id, kind: b.kind, seat: b.owner, tile: b.y * s.w + b.x });
          return putDown(s, g), done(), ev;
        }
        const kept = s.packed?.[g.box.id];
        if (kept) (b.kept = kept), delete s.packed![g.box.id];
        b.box = 0;
        emptyHands(g);
        learn(g.xp, "Transport", SUPPLY_GAIN);
        // Sent with it by hand: it sets it up itself.
        if (g.told) {
          release(s, g.job, g.id);
          g.job = { j: "build", building: b.id };
          claim(s, g, g.job);
          return ev;
        }
        return done(), ev;
      }
      b.have[g.carry] = (b.have[g.carry] ?? 0) + 1;
      // A dead gnome's cap stays whose it was in there (the temple brings that gnome back).
      const cap = inHand(s, g)?.cap;
      if (cap) (b.caps ??= []).push(cap);
      emptyHands(g);
      learn(g.xp, "Transport", SUPPLY_GAIN);
      // The last of the material brought: the bringer, at the workshop now, makes it (nobody far off is sent over
      // for it while it is still on its way: brain.ts short), unless the workshop has its own gnome or one is at it.
      const own = assignees(s, b);
      if (b.built && b.order && b.order.left !== 0 && !b.worker && (!own.length || own.includes(g)) && !short(s, b).length) {
        release(s, g.job, g.id);
        g.job = { j: "make", building: b.id };
        claim(s, g, g.job);
        return ev;
      }
      return done(), ev;
    }
    case "build": {
      // Building a box up stage by stage (prod_buildup_rep): faster the more the gnome has carried and built.
      const b = s.buildings.find((x) => x.id === j.building);
      if (!b || b.built || b.box) return done(), ev;
      if (!besideBuilding(s, b)(g.at)) {
        if (!goTo(s, g, besideBuilding(s, b))) done();
        return ev;
      }
      facing(s, g, at(s, b.x + Math.floor(b.w / 2), b.y));
      g.busy++; // at it (the view shows the work)
      const total = setupTicks(b.kind);
      const stage = (p: number) => Math.floor((p / total) * (BUILDINGS[b.kind].steps + 1));
      const was = stage(b.progress);
      b.progress += setupRate(g, b.kind);
      if (stage(b.progress) > was) practise(g.xp, "Transport", SETUP.gain);
      if (b.progress >= total) {
        b.progress = total;
        b.built = true;
        // A store's things are back on its shelves.
        for (const it of b.kept ?? []) s.items.push({ ...it, store: b.id, at: b.y * s.w + b.x + Math.floor(b.w / 2), claim: 0 });
        delete b.kept;
        b.have = {};
        ev.push({ e: "built", building: b.id, kind: b.kind, uses: [`building:${b.kind}`] });
        done();
      }
      return ev;
    }
    case "repair": {
      // A damaged building hammered whole again (prod_repair_rep: every blow of the build-up a hundredth of its hit
      // points, the blows as fast as the gnome sets up), not while it is being struck.
      const b = s.buildings.find((x) => x.id === j.building);
      if (!b || !b.built || s.gnomes.some((o) => o.job?.j === "raze" && o.job.building === b.id)) return done(), ev;
      // Its flag first, unless another of ours pulls it now (prod_autorepair: ownerstrength under 0.95 is a conquer).
      if (b.owner === g.owner && (b.flag ?? 1) < CONQUER.mend) {
        if (s.gnomes.some((o) => o !== g && o.owner === g.owner && o.job?.j === "conquer" && o.job.building === b.id)) return done(), ev;
        return (g.job = { j: "conquer", building: b.id, t: 0 }), ev;
      }
      if (b.hp === undefined) return done(), ev;
      if (!besideBuilding(s, b)(g.at)) {
        if (!goTo(s, g, besideBuilding(s, b))) done();
        return ev;
      }
      facing(s, g, at(s, b.x + Math.floor(b.w / 2), b.y));
      g.busy++;
      b.hp = (b.hp ?? 1) + (RAZE.mend * setupRate(g, b.kind)) / (SETUP.blow * TICKS_PER_S);
      if (b.hp >= 1) delete b.hp, done();
      return ev;
    }
    case "pack": {
      // Taking it down again (prod_builddown_rep), then the box falls where it stood (packtobox, letfalldown).
      const b = s.buildings.find((x) => x.id === j.building);
      if (!b || !b.built || !b.pack) return done(), ev;
      if (!besideBuilding(s, b)(g.at)) {
        if (!goTo(s, g, besideBuilding(s, b))) done();
        return ev;
      }
      facing(s, g, at(s, b.x + Math.floor(b.w / 2), b.y));
      g.busy++; // at it (the view shows the work)
      const total = setupTicks(b.kind);
      // Its first step puts its lights out and frees its sources, a scene's too (prod_builddown_rep: prepare_packtobox).
      if (b.progress >= total) takeDown(s, b.id);
      const stage = (p: number) => Math.floor((p / total) * (BUILDINGS[b.kind].steps + 1));
      const was = stage(b.progress);
      b.progress -= setupRate(g, b.kind);
      if (stage(b.progress) < was) practise(g.xp, "Transport", SETUP.gain);
      if (b.progress <= 0) {
        done();
        ev.push(...packUp(s, b));
      }
      return ev;
    }
    case "make": {
      const b = s.buildings.find((x) => x.id === j.building);
      if (!b) return done(), ev;
      // A box being set down or the sigh after it: finished whatever became of the order meanwhile.
      if (j.step === "down" || j.step === "tired") return makeBox(s, g, b, j, b.order?.item as BuildingKind | undefined, done);
      if (!b.built || !b.order || b.order.left === 0) return done(), ev;
      // Its flag pulled at: first back up with it (prod_autorepair: ownerstrength under 0.95), unless another pulls now.
      if ((b.flag ?? 1) < CONQUER.mend && !s.gnomes.some((o) => o.job?.j === "conquer" && o.job.building === b.id)) return release(s, j, g.id), (g.job = { j: "conquer", building: b.id, t: 0 }), ev;
      // A stand-in leaves when the workshop's own gnome is back; the work done stays for it.
      const own = assignees(s, b);
      if (own.length && !own.includes(g)) return done(), ev;
      // The bar's keeper: behind its counter (work dummy 0), then as bar.ts has it.
      if (b.kind === "Bar") {
        const counter = barTile(s, b, DUMMY.Bar![0][0]);
        if (g.at !== counter) {
          j.bar = undefined;
          if (!goTo(s, g, (i) => i === counter)) (g.shun = { building: b.id, until: s.tick + 60 * TICKS_PER_S }), done();
        } else if (keeperTick(s, g, j, b)) done();
        return ev;
      }
      // The brothel's worker with a guest: the bed's from the moment the guest comes to it (places.ts).
      if (b.kind === "Bordell") {
        const tryst = trystAt(s, b);
        if (tryst && tryst.j.st !== "wait" && besideBuilding(s, b)(g.at)) return g.busy++, ev;
      }
      const item = b.order.item;
      // Not known yet (a building, or Grillhamster at the fireplace): thought out, not made. A known building is
      // made into its box step by step (BOXING: genericprod's Halbzeug_kiste, prod_createproduct_box_with_dummybox).
      const invention = !side(s, g.owner).known.includes(item);
      if (!invention && item in BUILDINGS) return makeBox(s, g, b, j, item as BuildingKind, done);
      if (!besideBuilding(s, b)(g.at)) {
        if (!goTo(s, g, besideBuilding(s, b))) done();
        return ev;
      }
      const need = invention ? {} : productMaterial(item);
      // The farm's mushrooms: three at most stand by it (farm.tcl event0 `if {$pl<3}`).
      if (!invention && item === "Pilz" && s.mushrooms.filter((m) => m.farm === b.id).length >= FARM_PILZ.most) return done(), ev;
      if (Object.entries(need).some(([k, n]) => (b.have[k as ItemKind] ?? 0) < n)) return done(), ev;
      // A workplace that runs on energy: this piece's portion from the fullest source in range, taken when the work
      // begins and not given back (get_energy); with no such source there is no work here.
      if (!invention && b.work === 0) {
        const src = energySource(s, b);
        if (src === null) return done(), ev;
        if (src) src.energy = energyOf(src) - ENERGY_USE[b.kind]!.job;
      }
      facing(s, g, at(s, b.x + Math.floor(b.w / 2), b.y));
      g.busy++; // at it (the view shows the work)
      const def = invention ? null : productDef(item);
      // A product takes what its moves take (workplan.ts: the workshop's script for each material, the loops by how
      // well this gnome does it), fixed as the making begins.
      if (def && (b.work === 0 || !b.plan)) b.plan = startPlan(s, g, b, item, need, false);
      b.work += 1;
      // The hospital's shocks heal as they are given (places.ts).
      if (b.kind === "Krankenhaus") cureWork(s, b);
      if (b.work >= (def ? b.plan!.ticks : inventTicks(g, item))) {
        const old = b.plan;
        const was = b.plan?.v;
        const wasQ = b.plan?.infl;
        b.work = 0;
        b.plan = undefined;
        const used = consume(b, need);
        // (A service stays on until it is switched off: set_prod_switchmode, the worker starts over.)
        if (b.order.left > 0 && (invention || !isService(item))) setSlot(b, item, b.order.left - 1);
        if (invention) {
          const known = side(s, g.owner).known;
          if (!known.includes(item)) known.push(item);
          ev.push({ e: "invented", what: item, seat: g.owner, uses: [item in BUILDINGS ? `building:${item}` : `item:${item}`] });
        } else {
          // The product lies where it was made, at the worker's feet at work dummy 2 (prod_goworkdummy 2,
          // prod_createproduct_rndrot: the fire's own middle; The owner 11-09 08:27 "it doesn't just spawn there"), several
          // side by side.
          const d2 = DUMMY[b.kind]?.[PRODUCT_DUMMY[b.kind] ?? 2];
          if (item === "Energie" || item === "Energie__" || item === "Energie___") {
            // energy_inc_energystore: a cap's worth into the wheel's store (a lump of coal's into the steam
            // engine's), never over its most.
            const e = ENERGY[b.kind];
            if (e?.cap) b.energy = Math.min(e.max, energyOf(b) + e.cap);
          } else if (item === "Titanic_abpumpen") {
            pumpOn(s, b);
          } else if (item === "Wiederbelebung") {
            // No product: the cap's gnome stands up again (tempel.tcl: `if {$item != "Wiederbelebung"}`).
            if (used[0]) ev.push(...revive(s, b, used[0]));
          } else if (isService(item)) {
            if (item === "_Heilen") cureDone(s, b, old);
            ev.push(...served(s, g, b, item, was, wasQ));
            return ev;
          } else if (item === "Pilz") {
            plantAtFarm(s, b);
          } else
          for (let k = 0; k < def!.count; k++) {
            const wx = d2 ? b.x + b.w / 2 + d2[0] + (k - (def!.count - 1) / 2) * 0.3 + (random(s) - 0.5) * 0.2 : b.x + (k % b.w) + 0.3 + 0.4 * random(s);
            const tile = at(s, Math.floor(wx), b.y);
            if (item in BUILDINGS) addBox(s, item as BuildingKind, b.owner, tile, wx - Math.floor(wx));
            else {
              const it = addItem(s, dishOf(item) as ItemKind, tile, wx - Math.floor(wx), b.owner);
              if (b.kind === "Farm") it.farm = b.id;
            }
          }
          // Sown: from here the farm breeds on by itself (farm.tcl `initiate`: gnomewashere).
          if (b.kind === "Farm" && item in FARM.due) b.breeds = { item: item as FarmKind, n: 0 };
          gainFrom(g.xp, item, xpFactor(s, g));
          ev.push({ e: "made", building: b.id, item: dishOf(item), count: def!.count, uses: [`item:${dishOf(item)}`] });
          // Then it turns to the front and sighs (prod_turnfront, prod_anim tired: erschoepft) before the next one.
          j.step = "tired";
          j.t = 0;
          return ev;
        }
        done();
      }
      return ev;
    }
    case "open": {
      const b = s.barrels.find((x) => x.id === j.barrel);
      if (!b || b.open >= 0) return done(), ev;
      const spot = (i: number) => i === b.at || (Math.abs(i - b.at) === 1 && grounded(s, i));
      if (!spot(g.at)) {
        if (!goTo(s, g, spot)) done();
        return ev;
      }
      facing(s, g, b.at);
      // Right up to it (open_box: walk_near_item 0.6 0.2), a casual kick (play_anim kickb), then it falls open.
      const [bx] = xyOf(s, b.at);
      const [gx] = xyOf(s, g.at);
      const left = gx < bx || (gx === bx && g.dx <= b.dx);
      const to = Math.max(0.05, Math.min(0.95, bx + b.dx + (left ? -BARREL.reach : BARREL.reach) - gx));
      // The last steps take as long as they are far (walk_near_item ends where it stands near enough): from right
      // beside the barrel the kick comes at once, not after a second of walking on the spot (2026-11-21 "comes
      // close, has a stutter before the actual kick").
      if (!g.busy) g.busy = Math.max(0, BARREL.near - Math.ceil(Math.abs(to - g.dx) * MOVE.walk));
      g.dx = to;
      g.face = left ? 1 : -1;
      if (++g.busy >= BARREL.near + BARREL.kick) {
        b.open = 0;
        b.opener = g.owner;
        ev.push({ e: "opened", barrel: b.id, gnome: g.id });
        done();
      }
      return ev;
    }
    case "mine": {
      // z_procs.tcl mine / mine_rep: up to the boulder, then a stone a swing until the order's count or the boulder's
      // content is through (data.ts BOULDER).
      const b = s.boulders?.find((x) => x.id === j.boulder);
      if (!b || b.content <= 0 || j.left <= 0) return done(), ev;
      // Another is at it already (lock_item): this one leaves it.
      if (s.gnomes.some((o) => o !== g && o.busy > 0 && o.job?.j === "mine" && o.job.boulder === b.id)) return done(), ev;
      const spot = (i: number) => i === b.at || (Math.abs(i - b.at) === 1 && grounded(s, i));
      if (!spot(g.at)) {
        if (!goTo(s, g, spot)) done();
        return ev;
      }
      facing(s, g, b.at);
      const [bx] = xyOf(s, b.at);
      const [gx] = xyOf(s, g.at);
      const left = gx < bx || (gx === bx && g.dx <= b.dx);
      g.dx = Math.max(0.05, Math.min(0.95, bx + b.dx + (left ? -BOULDER.reach : BOULDER.reach) - gx));
      g.face = left ? 1 : -1;
      g.busy++;
      // The last steps up to it, then swing after swing; now and then a breath between two (play_anim tired).
      if (g.busy <= BOULDER.near) return ev;
      if (j.t < 0) return j.t++, ev;
      const made = BOULDERS[b.gives ?? "Stein"];
      if (++j.t < boulderSwing(g.xp[made.swing] ?? 0)) return ev;
      j.t = 0;
      b.content--;
      j.left--;
      // The stone beside the gnome (brocken.tcl mine: its place + vector_random 0.6), at the boulder's depth.
      const stone = addItem(s, b.gives ?? "Stein", g.at, g.dx + (random(s) * 2 - 1) * BOULDER.drop);
      if (b.z !== undefined) stone.z = b.z;
      learn(g.xp, made.gain[0], made.gain[1] * (xpFactor(s, g)[made.gain[0]] ?? 1));
      ev.push({ e: "mined", boulder: b.id, gnome: g.id, left: b.content, uses: [`item:${b.gives ?? "Stein"}`] });
      if (b.content > 0) {
        if (j.left <= 0) done();
        else if (random(s) < BOULDER.tired) j.t = -BOULDER.tiredTicks;
        return ev;
      }
      // Its last stone: the boulder is gone; with stones left to its order, on to the next within reach (mine_rep).
      s.boulders = s.boulders!.filter((x) => x !== b);
      const next = j.left > 0 ? s.boulders.filter((x) => x.content > 0 && seen(s, g.owner, x.at) && Math.abs(xyOf(s, x.at)[0] - gx) + Math.abs(xyOf(s, x.at)[1] - xyOf(s, g.at)[1]) <= BOULDER.next && !s.gnomes.some((o) => o !== g && o.job?.j === "mine" && o.job.boulder === x.id))[0] : undefined;
      if (!next) return done(), ev;
      j.boulder = next.id;
      g.busy = 0;
      return ev;
    }
    case "brawl": {
      // Another gnome (genericfight.tcl): to it, then its blows with what it holds (beatTick); badly hurt it runs home
      // (a clan's at its fRetreatHP, ours at FIGHT.flee).
      const o = s.gnomes.find((x) => x.id === j.gnome);
      if (!o || o.hp <= 0 || o.owner === g.owner) return done(), ev;
      callHelp(s, g, j, { j: "brawl", gnome: o.id }, ev);
      if (g.busy === 0) drawWeapon(s, g, o.at);
      // A clan's gnome set upon stands and fights (genericfight.tcl: the attacked gets evt_task_defend and turns on
      // its attacker), whatever errand it was on: an attacker never runs behind one that walks on, without a blow
      // (2026-11-21: "my dwarves were just swarm around it"). Within two tiles is our reading of "set upon".
      if (j.told && o.owner >= CLAN0 && !o.baby && o.job?.j !== "brawl" && o.job?.j !== "flee" && Math.hypot((g.at % s.w) - (o.at % s.w), Math.floor(g.at / s.w) - Math.floor(o.at / s.w)) <= 2) {
        stop(s, o);
        o.job = { j: "brawl", gnome: g.id };
      }
      const clan = g.owner >= CLAN0 ? s.clans[g.owner - CLAN0] : undefined;
      const retreat = clan ? clanStyle(clan).retreat : FIGHT.flee;
      if (!j.told && g.hp < retreat) return done(), (g.job = { j: "flee" }), ev;
      const [ox, oy] = xyOf(s, o.at);
      // In reach beside it on its floor, or with a weapon that shoots from where it can stand within that weapon's
      // range along a clear row (as at a creature: creatures.ts strikeSpot; CounterDiggles' guns, a clan's bow).
      const range = shotRange(g);
      const near = (i: number) => {
        const [x, y] = xyOf(s, i);
        return (y === oy && Math.abs(x - ox) <= 1) || (range > 0 && inShot(s, i, o.at, range) && (stand(s, i) || grounded(s, i)));
      };
      if (!near(g.at)) {
        if (!g.path.length || !near(g.path[g.path.length - 1])) {
          const path = route(s, g.at, near, 800);
          if (!path) return done(), ev;
          g.path = path;
        }
        return ev;
      }
      // (In reach it stops: the rest of its way would take it on past the spot it shoots from.)
      g.path = [];
      facing(s, g, o.at === g.at ? g.at + (g.face > 0 ? 1 : -1) : o.at);
      if (g.busy === 0) g.swing = drawMove(gnomeFighter(g, false, hangs(s, g.at)), () => random(s));
      if (!beatTick(g)) return ev;
      const { damage } = blow(gnomeFighter(g, false, hangs(s, g.at)), gnomeFighter(o, true, hangs(s, o.at)), () => random(s), g.swing);
      if (g.busy === 0) g.swing = undefined;
      const gain = FIGHT.xp[g.weapon ?? "none"] ?? FIGHT.xp.none;
      learnFight(g.xp, WEAPON_PART[g.weapon ?? "none"] ?? "F_Kungfu", gain);
      learnFight(o.xp, "F_Defense", gain * FIGHT.xpStruck);
      const took = wound(s, o, damage);
      o.hit = 0;
      ev.push({ e: "hit", by: g.id, target: o.id, damage: took });
      // Hitting a clan's gnome is war with it (declare_war: the clan answers as an enemy).
      if (o.owner !== g.owner && !atWar(s, g.owner, o.owner)) for (const e of startWar(s, o.owner, g.owner, o.at)) ev.push(e);
      return ev;
    }
    case "convert": {
      // To it (walk_near_item: beside it on its floor; it crawls on meanwhile), turned to it, bent over it
      // (play_anim_pickup), and it is ours (set_item_owner): it grows up into one of our gnomes (baby.tcl grow_up:
      // set_owner to the baby's owner). Its mood, name and age stay its own.
      const o = s.gnomes.find((x) => x.id === j.baby);
      if (!o || !o.baby || o.hp <= 0 || o.owner === g.owner) return done(), ev;
      const [ox, oy] = xyOf(s, o.at);
      const near = (i: number) => {
        const [x, y] = xyOf(s, i);
        return y === oy && Math.abs(x - ox) <= 1;
      };
      if (!near(g.at)) {
        j.bent = 0;
        if (!g.path.length || !near(g.path[g.path.length - 1])) {
          const path = route(s, g.at, near, 800, passableFor(g.owner));
          if (!path) return done(), ev;
          g.path = path;
        }
        return ev;
      }
      g.path = [];
      facing(s, g, o.at === g.at ? g.at + (g.face > 0 ? 1 : -1) : o.at);
      if ((j.bent = (j.bent ?? 0) + 1) < INV.bend) return ev;
      const from = o.owner;
      o.owner = g.owner;
      o.job = null;
      o.path = [];
      ev.push({ e: "converted", gnome: g.id, baby: o.id, from, seat: g.owner, uses: ["action:convert"] });
      return done(), ev;
    }
    case "door": {
      // A lava door (Lavawelt.tcl Tuer_LavaK objaction): to 0.7 beside it on its own side, turned to it; with fluid half
      // a tile up a tile to either side a shake of the head (oeffnen_overload: dontknow), else a kick or a press, half
      // and half, and it stands open 3 s (oeffnen ... 3; lava.ts shuts it).
      const d = s.doors?.find((x) => x.id === j.door);
      if (!d || d.open) return done(), ev;
      const row = Math.floor(d.at / s.w);
      const col = d.at % s.w;
      j.side ??= (g.at % s.w) + g.dx < col + d.dx ? -1 : 1;
      const spot = row * s.w + col + j.side;
      if (g.at !== spot) {
        if (!goTo(s, g, (i) => i === spot)) done();
        return ev;
      }
      facing(s, g, d.at);
      g.dx = j.side < 0 ? Math.min(0.95, d.dx + 1 - LAVA.door.side) : Math.max(0.05, d.dx - 1 + LAVA.door.side);
      if (j.t === 0) {
        if (doorFlooded(s, d)) return (g.job = { j: "shrug", t: SHRUG }), ev;
        j.kick = random(s) < 0.5;
      }
      g.busy = 1;
      if (++j.t < DOOR_TICKS) return ev;
      openLavaDoor(s, d);
      g.busy = 0;
      return done(), ev;
    }
    case "smash": {
      // Beside it on its floor, then blows at a fight's pace with what it holds (FIGHT.damage); at no life left it is
      // smashed (genericprod.tcl destroy: its zerstoert, no door logic any more, "... was destroyed").
      const d = s.doors?.find((x) => x.id === j.door);
      if (!d || d.broken || d.open) return done(), ev;
      const row = Math.floor(d.at / s.w);
      const beside = (i: number) => Math.floor(i / s.w) === row && Math.abs((i % s.w) - (d.at % s.w)) === 1 && passable(s, i);
      if (!beside(g.at)) {
        if (!goTo(s, g, beside)) done();
        return ev;
      }
      facing(s, g, d.at);
      g.busy = 1;
      drawWeapon(s, g, g.at);
      if (++j.t % FIGHT.blow) return ev;
      d.hp = (d.hp ?? 1) - FIGHT.door * Math.sqrt((BLOWS.weapon[g.weapon ?? "none"] ?? BLOWS.weapon.none)[0] / BLOWS.weapon.none[0]);
      if (d.hp > 0) return ev;
      d.broken = true;
      ev.push({ e: "smashed", door: d.id, by: g.id, seat: g.owner, uses: ["action:smash"] });
      for (const o of s.gnomes) if (o.job?.j === "smash" && o.job.door === d.id && o !== g) stop(s, o);
      return done(), ev;
    }
    case "raze": {
      // Beside it on its floor (or among its posts), blows at a fight's pace with what it holds; war from the first
      // one (genericfight.tcl: `set_diplomacy $otherowner $myowner enemy`); at no life left it is destroyed
      // (genericprod.tcl destroy: what it held lies about, "... has been destroyed").
      const b = s.buildings.find((x) => x.id === j.building);
      if (!b || !b.built || b.owner === g.owner) return done(), ev;
      const near = (i: number) => Math.floor(i / s.w) === b.y && (i % s.w) >= b.x - 1 && (i % s.w) <= b.x + b.w && stand(s, i);
      if (!near(g.at)) {
        if (!goTo(s, g, near)) done();
        return ev;
      }
      const mid = at(s, b.x + Math.floor(b.w / 2), b.y);
      facing(s, g, mid);
      g.busy = 1;
      drawWeapon(s, g, g.at);
      if (!j.told) {
        j.told = true;
        for (const e of startWar(s, b.owner, g.owner, mid)) ev.push(e);
        if (s.tick - (b.toldAt ?? -1e9) >= RAZE.told) (b.toldAt = s.tick), ev.push({ e: "flag", building: b.id, kind: b.kind, msg: "wirdangegriffen", seat: b.owner, uses: ["action:raze"] });
      }
      if (++j.t % FIGHT.blow) return ev;
      const { damage } = blow(gnomeFighter(g), { table: "building", skill: 0, life: 1, hp: b.hp ?? 1 }, () => random(s));
      learnFight(g.xp, WEAPON_PART[g.weapon ?? "none"] ?? "F_Kungfu", (FIGHT.xp[g.weapon ?? "none"] ?? FIGHT.xp.none) * RAZE.xp);
      b.hp = (b.hp ?? 1) - (damage * RAZE.damage) / (RAZE.life[b.kind] ?? 1);
      if (b.hp > 0) return ev;
      ev.push({ e: "flag", building: b.id, kind: b.kind, msg: "wurdezerstoert", seat: b.owner, uses: ["action:raze"] });
      ev.push({ e: "razed", building: b.id, kind: b.kind, tile: mid, by: g.id });
      giveBack(s, b);
      s.buildings = s.buildings.filter((x) => x !== b);
      takeDown(s, b.id);
      // The wreck stands, no one's and burning, until it is taken away (destroy: set_owner -1, deleted after 120 s).
      (s.wrecks ??= []).push({ b: { ...b, have: {}, hp: 0, order: null, worker: 0 }, until: s.tick + RAZE.wreck });
      for (const o of s.gnomes) if (o !== g && jobBuilding(o.job) === b.id) stop(s, o);
      return done(), ev;
    }
    case "conquer": {
      // To the flag (get_flag_pos, walk_near_item 0.6), turned to it, then pull after pull (data.ts CONQUER).
      const b = s.buildings.find((x) => x.id === j.building);
      if (!b || !b.built) return done(), ev;
      const fx = Math.max(0, Math.min(s.w - 1, Math.floor(b.x + b.w / 2 + FLAG_OFFSET[b.kind][0])));
      const flagAt = at(s, fx, b.y);
      const near = (i: number) => Math.floor(i / s.w) === b.y && Math.abs((i % s.w) - fx) <= 1 && stand(s, i);
      if (!near(g.at)) {
        if (!goTo(s, g, near)) done();
        return ev;
      }
      facing(s, g, flagAt);
      g.busy = 1;
      const step = 1 / (BUILDINGS[b.kind].steps || 1) / CONQUER.per;
      const hold = b.flag ?? 1;
      if (b.owner !== g.owner) {
        // Another's: war from the first pull, its owner told once (nt_conquer).
        if (!j.told) {
          j.told = true;
          for (const e of startWar(s, b.owner, g.owner, flagAt)) ev.push(e);
          ev.push({ e: "flag", building: b.id, kind: b.kind, msg: "wirdangegriffen", seat: b.owner, uses: ["action:conquer"] });
        }
        if (++j.t % CONQUER.pull) return ev;
        if (hold > CONQUER.lost) return (b.flag = Math.max(0, hold - step)), ev;
        // Taken: the old owner told, the building the puller's, every order gone.
        ev.push({ e: "flag", building: b.id, kind: b.kind, msg: "anfeindverloren", seat: b.owner, uses: ["action:conquer"] });
        ev.push({ e: "flag", building: b.id, kind: b.kind, msg: "wurdeerobert", seat: g.owner, uses: ["action:conquer"] });
        for (const o of s.gnomes) if (o.owner === b.owner && o.job && "building" in o.job && o.job.building === b.id) stop(s, o);
        b.owner = g.owner;
        b.flag = 0;
        // The taking costs it a tenth of its life (conquer_callback: add_attrib $building atr_Hitpoints -0.1).
        b.hp = Math.max(0.01, (b.hp ?? 1) - CONQUER.hurt);
        b.slots = {};
        b.order = null;
        b.work = 0;
        b.worker = 0;
        b.sleeper = 0;
        for (const x of preferring(s, b)) x.prefer = 0;
        delete b.breeds;
        return ev;
      }
      // Its own: back up until it stands firm, then whole (over 0.85 of its life: all of it; else a tenth more, and
      // the rest mended: conquer_callback's prod_repair).
      if (++j.t % CONQUER.pull) return ev;
      if (hold < CONQUER.firm) return (b.flag = hold + step), ev;
      delete b.flag;
      g.busy = 0;
      if ((b.hp ?? 1) > CONQUER.whole) delete b.hp;
      else return (b.hp = (b.hp ?? 1) + CONQUER.hurt), (g.job = { j: "repair", building: b.id }), ev;
      return done(), ev;
    }
    case "switch": {
      // To its switch place (get_swtchpos: the tile it is on, or the floor under it), turned to it, then the flip
      // (druecken: 0.5 s, the switch clip), and its door opens or shuts (switchmode toggle).
      const sw = s.switches?.find((x) => x.id === j.sw);
      if (!sw) return done(), ev;
      const spot = (i: number) => i === sw.at || (i === sw.at + s.w && !stand(s, sw.at));
      if (!spot(g.at)) {
        if (!goTo(s, g, spot)) done();
        return ev;
      }
      if (sw.hall) return hallWork(s, g, j, sw, ev, done);
      g.face = 1;
      g.dx = Math.max(0.1, sw.dx - 0.3);
      if (++g.busy < SWITCH_TICKS) return ev;
      // Pressed (switcher.tcl druecken: its mode and doors, doors.ts); a first press's scene plays where it stands. (Tit_heck's
      // button asks for no water 0.8 under its place: `isunderwater [vector_add [get_pos this] {0 0.8 0}]`.)
      const [swx, swy] = xyOf(s, sw.at);
      const scene = pressSwitch(s, sw, underwater(s, swx + sw.dx, swy + 0.8));
      sw.by = g.id;
      if (scene) s.story.played.push(scene), ev.push({ e: "story", seq: scene, quest: null, gnome: g.id, at: sw.at, dx: sw.dx, seat: 0 });
      ev.push({ e: "switched", sw: sw.id, on: sw.on, gnome: g.id });
      // The rail cave's levers (Schalter.tcl): the power lever gives the cart steam or takes it, each of them
      // brings the cart up for the player.
      if (sw.cls === "Schalter_knopf_metall") metalButton(s, sw);
      // The crystal world's: an emitter of the mirror riddle turned an eighth, the Brains' machine's lever.
      if (sw.cls === "Laseremitter" || sw.cls === "Brainmaschine_Schalter") crystalSwitch(s, sw, g, ev);
      // The lava world's: the cathedral riddle's buttons and valves, the anvil's valve.
      if (sw.cls.startsWith("Schalter_knopf_lava_")) lavaSwitch(s, sw);
      if (sw.cls.startsWith("Schalter_hebel_lore")) {
        if (sw.cls.endsWith("power")) ev.push(...lorePower(s, sw.on));
        if (g.owner === 0) loreKnown(s);
      }
      return done(), ev;
    }
    case "grip": {
      // Onto Fenris on his knees (Fenris_greifen objaction: walk_near_item 2.0, the jump onto him, add_guest): a grip
      // taken meanwhile by another, or him up or beaten, and it is over.
      const h = hallOf(s);
      if (!h || h.mode !== "knee" || !h.grips?.includes(0)) return done(), ev;
      if (!nearFenris(s, g.at)) {
        if (!goTo(s, g, (i) => nearFenris(s, i))) done();
        return ev;
      }
      g.face = h.x >= (g.at % s.w) + g.dx ? 1 : -1;
      g.busy = ++j.t;
      if (j.t < HALL_CLIPS.jump[1]) return ev;
      g.busy = 0;
      if (!takeGrip(s, g)) done();
      return ev;
    }
    case "love": {
      // To her place (sparetime_popplace), the partner there too, then the floor clips (start, loop × 4, end).
      const o = s.gnomes.find((x) => x.id === j.with);
      // After the act each finishes its own clip (wippen, verlegen), whatever the other does.
      if (j.t >= FAMILY.act) {
        g.busy = 1;
        if (++j.t >= FAMILY.act + (g.female ? FAMILY.after.female : FAMILY.after.male)) done();
        return ev;
      }
      if (!o || o.job?.j !== "love") return done(), ev;
      const spot = (i: number) => i === j.at || (Math.abs(i - j.at) === 1 && grounded(s, i));
      if (!spot(g.at)) {
        if (!goTo(s, g, spot)) done();
        return ev;
      }
      if (!spot(o.at) || o.path.length) return ev;
      facing(s, g, o.at === g.at ? g.at + (g.female ? 1 : -1) : o.at);
      g.busy = 1;
      if (++j.t === FAMILY.act) loveDone(s, g, o);
      return ev;
    }
    case "school": {
      // On its seat for as long as the lessons are on and the seat is its own (learn_school goes round and round).
      const b = s.buildings.find((x) => x.id === j.building && x.built && !x.pack);
      if (!b || !b.slots._Unterricht || b.guests?.[j.seat] !== g.id || !g.baby) return done(), ev;
      if (g.at !== j.to) {
        if (!goTo(s, g, (i) => i === j.to)) done();
        return ev;
      }
      g.busy = 1;
      j.t++;
      return ev;
    }
    case "fuss": {
      const r = fussTick(s, g, j);
      if (r.over) done();
      return ev.concat(r.ev);
    }
    case "birth": {
      // bear_child: it sits down (hinsetzen), the baby is there beside it, it gets up (aufstehen).
      g.busy = 1;
      if (++j.t === 10) ev.push(...bearChild(s, g));
      if (j.t >= FAMILY.birth) done();
      return ev;
    }
    case "talk": {
      const o = s.gnomes.find((x) => x.id === j.with);
      const theirs = o?.job?.j === "talk" && (j.join ? o.job.lead : o.job.with === g.id) ? o.job : null;
      // A telling is over: the word goes round (below); the listeners wait a tick for the one leading to pass it on.
      if (j.lead && o && theirs && j.until && s.tick >= j.until && !g.told && o.hp > 0 && !o.sleeping && chatRound(s, g, j, ev)) return ev;
      // The other went off (a job, an order, sleep) or the time is up: the chat is over.
      if (!o || !theirs || o.hp <= 0 || o.sleeping || g.told || (j.until && s.tick >= j.until + (j.lead ? 0 : 1))) {
        // Talked to the end: the issue told, listened to (z_spare_talk.tcl sparetime_talk_relief, _listen).
        if (j.until && s.tick >= j.until) chatted(s, g, j.lead, j.topic);
        g.talked = s.tick;
        return done(), ev;
      }
      if (!j.lead) {
        // One who came to listen walks up to the round first (within a tile of the one talking).
        const by = (i: number) => i === o.at || (Math.abs(i - o.at) === 1 && grounded(s, i));
        if (j.join && !by(g.at)) {
          if (!goTo(s, g, by)) (g.talked = s.tick), done();
          return ev;
        }
        if (o.at !== g.at) facing(s, g, o.at);
        return ev;
      }
      // The leader walks up beside the other (or onto its tile), then the chat runs.
      const beside = (i: number) => i === o.at || (Math.abs(i - o.at) === 1 && grounded(s, i));
      if (!beside(g.at)) {
        if (!goTo(s, g, beside)) {
          g.talked = s.tick;
          done();
        }
        return ev;
      }
      if (!j.until) {
        j.until = s.tick + TALK.ticks[0] + Math.floor(random(s) * (TALK.ticks[1] - TALK.ticks[0]));
        theirs.until = j.until;
        if (g.at !== o.at) facing(s, g, o.at), facing(s, o, g.at);
        // They stand a little apart across the tile, facing each other.
        if (g.at === o.at) (g.dx = 0.3), (o.dx = 0.7), (g.face = 1), (o.face = -1);
        ev.push({ e: "talk", lead: g.id, with: o.id, topic: j.topic, seed: j.seed });
      }
      return ev;
    }
    case "read": {
      const it = s.items.find((x) => x.id === j.item && x.kind === "Schatzbuch");
      if (!it) return done(), ev;
      if (g.at !== it.at) {
        if (!goTo(s, g, (i) => i === it.at)) done();
        return ev;
      }
      if (++g.busy >= BOOK.read) {
        // read_book: add_attrib / add_expattrib of the book's gain, on our skills where we have them.
        const skill = it.gain ? BOOK.skill[it.gain[0]] : undefined;
        const part = it.gain?.[0].replace(/^exp_/, "") as FightPart | undefined;
        const parts = g.xp as unknown as Record<string, number>;
        const had = part && FIGHT_PARTS.includes(part) ? (parts[part] ?? 0) : skill ? g.xp[skill] : it.gain?.[0] === "atr_Mood" ? g.mood : 0;
        if (part && it.gain && FIGHT_PARTS.includes(part)) learnFight(g.xp, part, it.gain[1]);
        else if (skill && it.gain) g.xp[skill] = Math.max(0, Math.min(1, g.xp[skill] + it.gain[1]));
        // A book of good cheer (its default gain {atr_Mood 0.5}).
        if (it.gain?.[0] === "atr_Mood") addMood(g, it.gain[1]);
        s.items = s.items.filter((x) => x !== it);
        // What it came to, in hundredths (read_book: punktezahl = int((new − old) × 100), the newsticker's number).
        const now = part && FIGHT_PARTS.includes(part) ? (parts[part] ?? 0) : skill ? g.xp[skill] : it.gain?.[0] === "atr_Mood" ? g.mood : 0;
        ev.push({ e: "read", gnome: g.id, gain: it.gain ?? ["", 0], points: Math.trunc((now - had) * 100) });
        done();
      }
      return ev;
    }
    case "fell": {
      const m = s.mushrooms.find((x) => x.id === j.mushroom);
      if (!m || m.age === 0) return done(), ev;
      if (g.lost === m.id) return late(m), ev;
      const spot = (i: number) => i === m.at || (Math.abs(i - m.at) === 1 && grounded(s, i));
      if (!spot(g.at)) {
        if (!goTo(s, g, spot)) done();
        return ev;
      }
      facing(s, g, m.at);
      g.busy++;
      const plan = fellPlan(g, m.age);
      // The slipped blows, rolled as the swing starts (harvest: `$loops > 15 * rand()` for each blow but the last).
      if (!j.slips) {
        j.slips = [];
        for (let i = 0; i < plan.blows - 1; i++) if (plan.blows > FELL_SLIP.chance * random(s)) j.slips.push(i), issue(g, "uqw", 2);
      }
      if (g.busy >= fellAt(plan, g.busy, j.slips).ticks) {
        const y = MUSHROOM.yield[m.age];
        // The feller's side's, a farm's mushroom its farm's (z_procs.tcl kill_item makes a mushroom nobody had the
        // killer's side's; pilz.tcl die gives its parts the mushroom's owner).
        const whose = (m.farm !== undefined ? s.buildings.find((x) => x.id === m.farm)?.owner : undefined) ?? g.owner;
        for (let k = 0; k < y.Pilzstamm; k++) addItem(s, "Pilzstamm", m.at, m.dx + 0.15, whose);
        for (let k = 0; k < y.Pilzhut; k++) addItem(s, "Pilzhut", m.at, m.dx - 0.2 + 0.3 * k, whose);
        m.age = 0;
        m.fell = false;
        m.grow = Math.round(MUSHROOM.regrow * Math.sqrt(m.grown) * (0.8 + 0.45 * random(s)));
        // A farm's mushroom leaves no mycelium of its own: the farm plants the next (check_mypilzes frees its place).
        if (m.farm) s.mushrooms = s.mushrooms.filter((x) => x !== m);
        // z_procs.tcl: tttgain_Pilz (× a whole mushroom's hit points, 1) × the clan's factor, with no limit.
        gainFrom(g.xp, "Pilz", xpFactor(s, g), false);
        ev.push({ e: "felled", mushroom: m.id, uses: ["item:Pilzstamm", "item:Pilzhut"] });
        done();
      }
      return ev;
    }
    case "eat": {
      if (!g.carry && j.inv) {
        // Out of its own pocket (sparetime_eat_start: eat_mode "inv"), then to a seat as with any food in hand.
        const k = g.inv.findIndex((i) => i.id === j.item);
        if (k < 0) return done(), ev;
        takeInHand(g, g.inv[k]);
        g.inv.splice(k, 1);
        const seat = eatSeat(s, g);
        if (seat) {
          j.building = seat.b.id;
          j.seat = seat.k;
          (seat.b.guests ??= EAT_AT[seat.b.kind]!.seats.map(() => 0))[seat.k] = g.id;
        }
      } else if (!g.carry) {
        const it = s.items.find((i) => i.id === j.item);
        if (g.lost === j.item) return late(it), ev;
        if (!it || (it.claim && it.claim !== g.id)) return done(), ev;
        if (g.at !== it.at) {
          if (!goTo(s, g, (i) => i === it.at)) done();
          return ev;
        }
        takeInHand(g, take(s, g, it));
        // Its food in hand: a free seat at an eating place near by (sparetime_eat_loop), else where it stands.
        const seat = DRINK[it.kind] ? null : eatSeat(s, g);
        if (seat) {
          j.building = seat.b.id;
          j.seat = seat.k;
          (seat.b.guests ??= EAT_AT[seat.b.kind]!.seats.map(() => 0))[seat.k] = g.id;
        }
      }
      // To its seat; the place gone or packed meanwhile, it eats where it is.
      const place = j.building ? s.buildings.find((x) => x.id === j.building && x.built && !x.pack) : undefined;
      const seats = place && EAT_AT[place.kind];
      if (place && seats && j.seat !== undefined) {
        const spot = seatTile(s, place, seats.seats[j.seat].x);
        if (g.at !== spot) {
          if (goTo(s, g, (i) => i === spot)) return ev;
          place.guests![j.seat] = 0;
          delete j.building;
          delete j.seat;
        }
      } else if (j.building) {
        delete j.building;
        delete j.seat;
      }
      g.busy++;
      if (g.busy >= (j.building && seats?.table ? EAT.sit + EAT.chair + EAT.up : EAT.floor)) {
        const kind = g.carry!;
        const drink = DRINK[kind];
        if (drink) {
          // drinkpotion, then the drink's own reaction (rohstoffe.tcl Bier, magie.tcl Kleiner_Heiltrank).
          g.hp = Math.max(0.01, Math.min(1, g.hp + (drink.hp ?? 0)));
          if (drink.youth && !g.baby) {
            g.baby = s.tick + FAMILY.growUp * TICKS_PER_S;
            g.born = s.tick;
            g.oldTold = false;
          }
          g.nutrition = Math.min(1, g.nutrition + (drink.nutrition ?? 0));
          g.alertness = Math.max(0, Math.min(1, g.alertness + (drink.alertness ?? 0)));
          addMood(g, drink.mood ?? 0);
          // magie.tcl: unseen for 180 s (set_invisibility 1 180, a second potion starts the time over), unhurt for 30
          // (set_invulnerability 1 30), love-crazed (become_lovecrazed), fertile (become_fertile).
          if (drink.cloak) g.cloak = s.tick + drink.cloak * TICKS_PER_S;
          if (drink.immune) g.immune = s.tick + drink.immune * TICKS_PER_S;
          if (drink.love) g.love = true;
          if (drink.fertile) g.fertile = true;
        } else {
          g.nutrition = Math.min(1, g.nutrition + (EAT_GAIN[kind] ?? 0));
          ateMeal(g, kind, (j.building && place?.kind) || "ground");
        }
        emptyHands(g);
        ev.push({ e: "ate", gnome: g.id, item: kind, uses: [`item:${kind}`] });
        done();
      }
      return ev;
    }
    case "sleep": {
      const b = j.building ? s.buildings.find((x) => x.id === j.building) : null;
      // Getting up (sparetime_slp_end: out of its bed, bedastop; off the ground or in its tent, sleeptostand), then on
      // with its day.
      if (j.up !== undefined) {
        if (--j.up <= 0) done();
        return ev;
      }
      // Its tent gone or packed from under it (sparetime_slp_loop: stt_dst_bett, sparetime_slp_end, then a new place to
      // sleep).
      if (j.building && g.sleeping && (!b || b.pack)) {
        addMood(g, MOOD.disturb.bed);
        g.sleeping = false;
        ev.push({ e: "woke", gnome: g.id });
        j.up = BED_TICKS.ground;
        return ev;
      }
      // To its bed's place by the bedroom (walk_dummy: the bed's link), else beside the building.
      const bed = b && j.bed !== undefined ? BEDS[b.kind]?.beds[j.bed] : undefined;
      // (A tent's guest lies in the tent: zelt.tcl's guest link is inside it.)
      const spot = b && bed ? seatTile(s, b, bed.x) : b?.kind === "Zelt" ? seatTile(s, b, 0) : -1;
      const there = b ? (spot >= 0 && passable(s, spot) && grounded(s, spot) ? (i: number) => i === spot : besideBuilding(s, b)) : null;
      if (there && !there(g.at)) {
        if (!goTo(s, g, there)) done();
        return ev;
      }
      // Under its mushroom: walk there first (gone or unreachable: sleep where it is).
      const m = !b && j.mushroom !== undefined && !g.sleeping ? s.mushrooms.find((x) => x.id === j.mushroom && x.age > 0) : null;
      if (m && g.at !== m.at) {
        if (!goTo(s, g, (i) => i === m.at)) delete j.mushroom;
        return ev;
      }
      if (m) g.dx = Math.min(0.9, m.dx + 0.15);
      if (!g.sleeping) {
        g.sleeping = true;
        sleptAt(g, b ? b.kind : "ground");
        j.t = 0;
        ev.push({ e: "slept", gnome: g.id });
      }
      j.t = (j.t ?? 0) + 1;
      g.alertness = Math.min(1, g.alertness + (b ? BEDS[b.kind]?.gain ?? NEED.sleepTent : NEED.sleepGround));
      // Up at full, or when its working time begins and it's rested enough not to come to harm (the clock's edge,
      // evt_time_startwork: GNOME_BEHAVIOR_COMPLETE_RE §7, gap 23).
      if (g.alertness >= THRESHOLD.wake || (working(s, g) && g.alertness > THRESHOLD.sleep)) {
        g.sleeping = false;
        ev.push({ e: "woke", gnome: g.id });
        j.up = bed ? BED_TICKS.end : BED_TICKS.ground;
      }
      return ev;
    }
    case "fight": {
      const c = s.creatures.find((x) => x.id === j.creature);
      // Won, or hurt too badly to go on: home.
      if (!c) return done(), ev;
      // A spider that plays dead is let be by one that fights of its own accord (spinne.tcl after_fight: it lies until
      // one comes by or strikes it); one the player sent strikes on, and wakes it.
      if (!j.told && c.spider?.way === "dead") return done(), ev;
      // Sent by the player it fights on (genericfight.tcl fight_escape: fight_user never runs).
      if (!j.told && g.hp < FIGHT.flee) {
        done();
        g.job = { j: "flee" };
        return ev;
      }
      // A hamster or caterpillar (CAUGHT) is caught alive, not hit (z_procs.tcl pickup: walk near it, it senses the gnome and runs; within
      // 1.0 it goes into the inventory, beamto_inv; The owner 11-08 18:13 "default action on hamster is catch").
      if (j.catch) {
        const [gx, gy] = xyOf(s, g.at);
        const [hx, hy] = xyOf(s, c.at);
        if (gy === hy && Math.abs(gx - hx) <= 1) {
          s.creatures = s.creatures.filter((x) => x !== c);
          const kind = CREATURE[c.kind].drops!;
          if (!j.lay && g.inv.length < invSlots(g.inv)) g.inv.push({ id: s.nextId++, kind, owner: g.owner });
          else addItem(s, kind, g.at, g.dx, g.owner);
          ev.push({ e: "killed", creature: c.id, kind: c.kind, by: g.id, seat: g.owner, uses: [`creature:${c.kind}`] });
          return done(), ev;
        }
      }
      // A chase that gets nowhere (a hamster always a hop ahead) is given up after a while.
      j.until ??= s.tick + FIGHT.chase * TICKS_PER_S;
      if (s.tick > j.until && !MONSTERS.includes(c.kind)) return done(), ev;
      const called: Event[] = [];
      if (!j.catch) callHelp(s, g, j, { j: "fight", creature: c.id }, called);
      const r = j.catch ? catchTick(s, g, c) : fightTick(s, g, c);
      if (!r.walk) done();
      return [...called, ...r.ev];
    }
    case "arm": {
      const it = s.items.find((i) => i.id === j.item);
      if (g.lost === j.item) return late(it), ev;
      if (!it || (it.claim && it.claim !== g.id)) return done(), ev;
      if (g.at !== it.at) {
        if (!goTo(s, g, (i) => i === it.at)) done();
        return ev;
      }
      // Into its inventory, as anything it carries (the original's weapons are inventory items, drawn for a fight).
      if (g.inv.length >= invSlots(g.inv)) return done(), ev;
      g.inv.push(take(s, g, it));
      return done(), ev;
    }
    case "flee": {
      // Away from what hurt it: home beside the fireplace when that is away from it, else as far off as it can get.
      const foes = s.creatures.filter((c) => MONSTERS.includes(c.kind) && (c.target === g.id || Math.abs(xyOf(s, c.at)[0] - xyOf(s, g.at)[0]) + Math.abs(xyOf(s, c.at)[1] - xyOf(s, g.at)[1]) <= FIGHT.help));
      if (!foes.length) return done(), ev;
      const far = (i: number) => Math.min(...foes.map((c) => Math.abs(xyOf(s, c.at)[0] - xyOf(s, i)[0]) + Math.abs(xyOf(s, c.at)[1] - xyOf(s, i)[1])));
      if (j.to === undefined) {
        const fire = s.buildings.find((b) => b.owner === g.owner && b.kind === "Feuerstelle" && b.built);
        const tiles = [...reach(s, g.at, 1500)];
        const home = fire ? tiles.find((i) => besideBuilding(s, fire)(i) && far(i) > FIGHT.troll.leash) : undefined;
        j.to = home ?? tiles.reduce((a, b) => (far(b) > far(a) ? b : a), g.at);
      }
      if (g.at === j.to || !goTo(s, g, (i) => i === j.to)) return done(), ev;
      // Running from it (run_away: -speedtype 2, the flee animset).
      g.run = true;
      return ev;
    }
    case "walk":
      if (g.at === j.to || !goTo(s, g, (i) => i === j.to)) return done(), ev;
      if (j.run) g.run = true;
      return ev;
    case "hold":
      // Into its inventory (evt_task_pickup: inv_add): hands free again.
      stow(s, g);
      return done(), ev;
    case "drop": {
      const items = j.items.filter((id) => g.inv.some((h) => h.id === id));
      if (!items.length) return done(), ev;
      // Walk near the spot (walk_near_item ... 0.7), bend, the items appear there side by side (beam_from_inv_to_pos).
      if (Math.abs((g.at % s.w) - (j.to % s.w)) > 1 || Math.floor(g.at / s.w) !== Math.floor(j.to / s.w)) {
        if (!goTo(s, g, (i) => i === j.to)) done();
        return ev;
      }
      if (++g.busy < INV.bend) return ev;
      const [x, y] = [j.to % s.w, Math.floor(j.to / s.w)];
      items.forEach((id, k) => {
        const h = g.inv.find((q) => q.id === id)!;
        const fx = x + 0.5 + (k - (items.length - 1) / 2) * INV.apart;
        let tile = at(s, Math.floor(fx), y);
        if (!stand(s, tile)) tile = j.to;
        const dx = tile === j.to && Math.floor(fx) !== x ? 0.5 : fx - Math.floor(fx);
        // Where it bent (beam_from_inv_to_pos: the picked point), not always at the front.
        s.items.push({ ...laid(h, tile, Math.min(0.9, Math.max(0.1, dx)), g.owner), z: Math.round((gnomeDepth(g) - 7) * 20) / 10 });
        g.inv = g.inv.filter((q) => q !== h);
      });
      // The basket put down is emptied (z_procs.tcl: "Container generell ausleeren"): what no longer fits lies by it.
      while (g.inv.length > invSlots(g.inv)) {
        const h = g.inv.pop()!;
        s.items.push(laid(h, g.at, Math.min(0.9, Math.max(0.1, g.dx + (random(s) - 0.5) * 0.4)), g.owner));
      }
      return done(), ev;
    }
    case "haul":
    case "stroll":
      return done(), ev;
    case "fun": {
      // Writing on the wall: to its spot first (walk_pos), then turned to the wall.
      if (j.to !== undefined && g.at !== j.to && j.t === 0) {
        if (!goTo(s, g, (i) => i === j.to)) done();
        return ev;
      }
      if (working(s, g)) return done(), ev;
      // At home: the room gone or packed from under it, the fun's over (sparetime_home_loop).
      const room = j.building ? s.buildings.find((x) => x.id === j.building && x.built && !x.pack) : undefined;
      if (j.building && !room) return done(), ev;
      g.busy = 1;
      if (room && j.t === 0 && !j.n) homeAt(g, room.kind);
      if (room && j.seat !== undefined && ++j.t >= funTicks(j.act)) {
        // A loop's fun each (sparetime_home_relief), then another free seat (sparetime_home_change_seat: not the one
        // it had, not the couch after the couch), six in all; two or more count as a fun station had.
        homeRelief(g, HOME_LOOPS[j.act as HomeAct]);
        const n = (j.n ?? 0) + 1;
        const seats = HOME[room.kind]!;
        const same = HOME_SAME[room.kind] ?? seats.length;
        const free = seats.map((_, k) => k).filter((k) => k !== j.seat && !room.guests?.[k] && !(k >= same && j.seat! >= same));
        if (n >= HOME_VISIT.seats || !free.length) {
          if (n > 1) spare(g).st |= 4;
          return done(), ev;
        }
        const k = free[Math.floor(random(s) * free.length)];
        room.guests![j.seat] = 0;
        room.guests![k] = g.id;
        Object.assign(j, { seat: k, n, act: seats[k].act, t: 0, to: seatTile(s, room, seats[k].x) });
        return ev;
      }
      if (!room && ++j.t >= funTicks(j.act)) {
        // sparetime_fun_relief 0.02, queued among its clips.
        funRelief(s, g, LEISURE_FUN.relief);
        done();
      }
      return ev;
    }
    case "bar": {
      // A guest at the bar (bar.ts): to its place, then round by round; its shift beginning ends the visit.
      const b = s.buildings.find((x) => x.id === j.building);
      if (!b || working(s, g)) return done(), ev;
      if (g.at !== j.to) {
        if (!goTo(s, g, (i) => i === j.to)) done();
        return ev;
      }
      if (guestTick(s, g, j, b)) done();
      return ev;
    }
    case "show": {
      // A guest of the theatre (places.ts): to its place, then clip by clip; its shift beginning ends the visit.
      const b = s.buildings.find((x) => x.id === j.building);
      if (!b || working(s, g)) return done(), ev;
      if (g.at !== j.to) {
        if (!goTo(s, g, (i) => i === j.to)) done();
        return ev;
      }
      if (showTick(s, g, j, b)) done();
      return ev;
    }
    case "visit": {
      // A guest of the bowling alley or the gym (places.ts): to its place, then act by act.
      const b = s.buildings.find((x) => x.id === j.building);
      if (!b || working(s, g)) return done(), ev;
      if (g.at !== j.to) {
        if (!goTo(s, g, (i) => i === j.to)) done();
        return ev;
      }
      if (visitTick(s, g, j, b)) done();
      return ev;
    }
    case "tryst": {
      // A guest of the brothel (places.ts): to its door, then as the bed has it.
      const b = s.buildings.find((x) => x.id === j.building);
      if (!b || (working(s, g) && j.st === "wait")) return done(), ev;
      if (g.at !== j.to) {
        if (!goTo(s, g, (i) => i === j.to)) done();
        return ev;
      }
      const r = trystTick(s, g, j, b);
      if (r === "relief") {
        // The worker's experience, a share each turn in the bed, the whole by its end (prod_exp $exp_incrs $fract).
        const w = s.gnomes.find((o) => o.job?.j === "make" && o.job.building === b.id);
        if (w) for (const [k, n] of Object.entries(TECH_SERVICES._Liebesdienst.gains) as [Skill, number][]) learn(w.xp, k, n * (xpFactor(s, w)[k] ?? 1));
        b.work = 0;
        b.plan = undefined;
      }
      if (r === "over") done();
      return ev;
    }
    case "bathe": {
      if (working(s, g)) return done(), ev;
      const sp = spare(g);
      const b = j.building ? s.buildings.find((x) => x.id === j.building && x.built && !x.pack) : undefined;
      const places = b && BATH.seats[b.kind];
      // No bath house (or it went): its face rubbed three times, which cleans nothing (washface).
      if (!b || !places || j.seat === undefined) {
        if (j.building) return done(), ev;
        g.busy = 1;
        if (++j.t >= BATH.face * 3) {
          bathedAt(g, "ground");
          sp.bathed = true;
          done();
        }
        return ev;
      }
      const spot = seatTile(s, b, places[j.seat].x);
      if (g.at !== spot) {
        if (!goTo(s, g, (i) => i === spot)) done();
        return ev;
      }
      g.busy = 1;
      const move = (k: number) => {
        b.guests![j.seat!] = 0;
        b.guests![k] = g.id;
        j.seat = k;
        j.t = 0;
      };
      // Waiting its turn (is_wait_dummy): to the first place that comes free, not for ever.
      if (j.seat === 2) {
        const k = [0, 1].find((x) => !b.guests?.[x]);
        if (k !== undefined) move(k);
        else if (++j.t > BATH.wait) done();
        return ev;
      }
      if (j.t === 0) bathedAt(g, b.kind);
      if (++j.t >= bathTicks(j.seat, b.kind)) {
        sp.dirt = Math.max(0, (sp.dirt ?? 0) - BATH.off);
        j.had++;
        // Still dirty: the other place too, when it is free (get_otherdummy), then done.
        const other = 1 - j.seat;
        if (j.had < 2 && (sp.dirt ?? 0) >= BATH.again && !b.guests?.[other]) move(other);
        else {
          sp.bathed = true;
          done();
        }
      }
      return ev;
    }
    case "strike": {
      // Over when its mood is back or its leisure begins (strike_loop: atr_Mood >= 0.35 || get_remaining_sparetime > 0).
      if (g.mood >= MOOD.strikeEnd || !working(s, g)) return done(), ev;
      if (g.path.length) return ev;
      // A round of walks about done: a little better, and another round (do_strike: 6 × walk_random 10).
      if (j.walks >= MOOD.strikeWalks) {
        addMood(g, MOOD.strikeGain);
        j.walks = 0;
        return ev;
      }
      j.walks++;
      strikeWalk(s, g);
      return ev;
    }
  }
}

/** walk_random 10 on strike: to a free floor spot within ten tiles it can get to (get_place -circle 10 -mindist 0.7 -random). */
function strikeWalk(s: State, g: Gnome) {
  if (!grounded(s, g.at)) {
    const path = route(s, g.at, (i) => grounded(s, i), 400);
    if (path) g.path = path;
    return;
  }
  const [x, y] = xyOf(s, g.at);
  const R = MOOD.strikeRange;
  const spots = [...reach(s, g.at, 600)].filter((t) => {
    if (t === g.at || !grounded(s, t) || !seen(s, g.owner, t)) return false;
    const [tx, ty] = xyOf(s, t);
    return Math.hypot(tx - x, ty - y) <= R;
  });
  if (!spots.length) return;
  const t = spots[Math.floor(random(s) * spots.length)];
  const path = route(s, g.at, (i) => i === t, 600);
  if (!path) return;
  g.path = path;
  g.dx = 0.25 + 0.5 * random(s);
}

/**
 * Blows at gnomes this tick: the gnome hit stands and fights (or runs, hurt badly), and its colony's gnomes near by
 * come to help unless they are hurt, asleep or busy eating. The player is told once per fight.
 */
/** Raises a hit gnome's alarm; whether its player is to be told (state.ts ALARM). */
function alarm(s: State, g: Gnome): boolean {
  const on = (h: Gnome) => h.alarmAt !== undefined && s.tick - h.alarmAt < ALARM.secs * TICKS_PER_S;
  if (on(g)) return false;
  const [x, y] = xyOf(s, g.at);
  const near = s.gnomes.some((h) => h !== g && h.owner === g.owner && on(h) && Math.abs((h.at % s.w) - x) <= ALARM.near && Math.abs(Math.floor(h.at / s.w) - y) <= ALARM.near);
  g.alarmAt = s.tick;
  return !near;
}

function answerBlows(s: State, ev: Event[]): Event[] {
  const out: Event[] = [];
  for (const e of ev) {
    if (e.e !== "hit") continue;
    const g = s.gnomes.find((x) => x.id === e.target);
    // Hit by another gnome: it hits back, and its own near by come to help (as against a monster).
    const by = s.gnomes.find((x) => x.id === e.by);
    if (g && by && by.owner !== g.owner) {
      if (alarm(s, g)) {
        out.push({ e: "attacked", gnome: g.id, foe: by.id, seat: g.owner, notify: { title: "Your dwarfs are under attack", body: `${g.name} is being attacked.` } });
      }
      if (g.job?.j === "brawl" || g.job?.j === "flee" || g.baby) continue;
      if (g.told && (g.job?.j === "walk" || s.tick - g.userAt < USER.shield)) continue;
      // (evt_task_defend: stop_prod, so asleep it gets up first.)
      behind(g, breakIn(s, g, out), g.hp < FIGHT.flee ? { j: "flee" } : { j: "brawl", gnome: by.id });
      continue;
    }
    const c = s.creatures.find((x) => x.id === e.by);
    if (!g || !c) continue;
    // The player is told of the attack whatever the gnome does about it (messages.txt Zwergeangegriffen): a gnome
    // already fighting it or running got no word before, and the first the player heard was that it was almost dead
    // (2026-11-13).
    if (alarm(s, g)) {
      // (The original's one line whoever strikes; a push called every spider, brood or dummy a wuker.)
      out.push({ e: "attacked", gnome: g.id, creature: c.id, seat: g.owner, notify: { title: "Your dwarfs are under attack", body: `${g.name} is being attacked.` } });
    }
    if (g.job?.j === "fight" || g.job?.j === "flee") continue;
    // Busy with the player's order within 15 s of it: it keeps at it (evt_task_attack ignored after a userevent).
    if (g.told && (g.job?.j === "walk" || s.tick - g.userAt < USER.shield)) continue;
    behind(g, breakIn(s, g, out), g.hp < FIGHT.flee ? { j: "flee" } : { j: "fight", creature: c.id });
  }
  return out;
}

/**
 * A gnome in a fight calls for help, for as long as the fight lasts (genericfight.tcl fight_help, run from
 * fight_dispatch): every so often its colony's gnomes within FIGHT.call of it join in against its foe. It was called
 * only by the blow that started a fight before, so a gnome sent to fight never called anyone, and one that came by
 * later walked past (2026-11-19 "Dwarf passing by wuker without attacking it").
 */
function callHelp(s: State, g: Gnome, j: { helped?: number[] }, job: Extract<Job, { j: "fight" | "brawl" }>, ev: Event[]) {
  if ((s.tick + g.id) % FIGHT.call.every !== 0 || g.baby) return;
  const [x, y] = xyOf(s, g.at);
  for (const h of s.gnomes) {
    if (h === g || h.baby || h.out || h.owner !== g.owner || h.hp <= 0) continue;
    if (h.job?.j === "fight" || h.job?.j === "brawl" || h.hp <= FIGHT.flee || j.helped?.includes(h.id)) continue;
    const [hx, hy] = xyOf(s, h.at);
    if (Math.abs(hx - x) > FIGHT.call.x || Math.abs(hy - y) > FIGHT.call.y) continue;
    (j.helped ??= []).push(h.id);
    // evt_task_attack is ignored within 15 s of the player's last order to it.
    if (s.tick - h.userAt < USER.shield) continue;
    behind(h, breakIn(s, h, ev), { ...job });
  }
}

/** Jobs that aren't work (current_occupation other than "work"): leisure, rest, a strike, fleeing. */
const LEISURE_JOBS = new Set<Job["j"]>(["stroll", "sleep", "eat", "talk", "fun", "bar", "show", "visit", "tryst", "bathe", "love", "birth", "fuss", "strike", "shrug", "flee"]);

/** A gnome's tick: needs, falling, a step along its way, or its job. */
function gnomeTick(s: State, g: Gnome): Event[] {
  const ev: Event[] = [];
  // Out of play (set_activegameplay 0: the tournament's parked pair, the fallen Brains): nothing of it goes on.
  if (g.out) return ev;
  if (g.hit < 999) g.hit++;
  // At work as the original counts it (current_occupation "work": work_auto, work_dispatch), not at its leisure's
  // eating, chats, fun or strike, which drain at the idle rate.
  const atJob = !!g.job && !LEISURE_JOBS.has(g.job.j);
  // A baby's needs are looked after (baby.tcl has none of a gnome's hunger and tiredness).
  if (!g.baby) needsDrain(g, atJob);
  // Its mood once a second, what its leisure lacks every ten (mood.ts).
  if (!g.baby) {
    // Out of a fight the weapon is put away (weapon_putin); one from before the weapons were inventory items goes
    // into the inventory, or down where there is no room.
    if (g.weapon && g.job?.j !== "fight" && g.job?.j !== "brawl" && g.job?.j !== "smash") {
      if (!g.inv.some((h) => h.kind === g.weapon)) {
        if (g.inv.length < invSlots(g.inv)) g.inv.push({ id: s.nextId++, kind: g.weapon, owner: g.owner });
        else addItem(s, g.weapon, g.at, g.dx, g.owner);
      }
      g.weapon = null;
    }
    if (g.shield && g.job?.j !== "fight" && g.job?.j !== "brawl" && g.job?.j !== "smash") g.shield = null;
    if (g.swing && g.job?.j !== "fight" && g.job?.j !== "brawl") g.swing = undefined;
    g.mood ??= MOOD.start;
    if ((s.tick + g.id) % TICKS_PER_S === 0) {
      // Its leisure begun: no fun stations had yet (sparetime_future set).
      const sp = spare(g);
      const off = !working(s, g);
      if (off && !sp.off) leisureBegins(g);
      if (!off && sp.off) leisureEnds(g);
      sp.off = off;
      moodSecond(g, !!g.job && !LEISURE_JOBS.has(g.job.j));
      // A potion's time run out (z_events.tcl evt_cloakend, evt_invulnerableend): seen and hurt again, in any world.
      if (g.cloak && g.cloak <= s.tick) g.cloak = undefined;
      if (g.immune && g.immune <= s.tick) g.immune = undefined;
      // A new way planned: a long one is remembered, to tell of (note_pathlength: across + up, over ISSUES.way).
      const end = g.path.length ? g.path[g.path.length - 1] : -1;
      if (end !== (g.ways?.to ?? -1)) {
        const w = (g.ways ??= { to: -1, sum: 0 });
        w.to = end;
        const far = end < 0 ? 0 : Math.abs((end % s.w) - (g.at % s.w)) + Math.abs(Math.floor(end / s.w) - Math.floor(g.at / s.w));
        if (far > ISSUES.way) w.sum += far;
      }
      if ((s.tick + g.id * 37) % ISSUES.every < TICKS_PER_S && !g.baby) {
        const days = ageOf(s, g) / AGE.day;
        noteIssues(g, !off && !!g.job && !LEISURE_JOBS.has(g.job.j), g.job?.j === "fight" || g.job?.j === "brawl", days > AGE.dies - 1 / 6 ? 3 : days > AGE.white ? 2 : days > AGE.grey ? 1 : 0, {
          leisure: off,
          workplace: g.job?.j === "make" ? g.job.building : 0,
          preferred: g.prefer ?? 0,
        });
      }
      // Old age (data.ts AGE): greying it tires faster and hungers less, the colony is told near its end, then its
      // life runs out.
      g.born ??= s.tick - AGE.other;
      const age = ageOf(s, g);
      if (age > AGE.dies * AGE.day) g.hp -= AGE.hurt;
      else if (age > AGE.grey * AGE.day) (g.alertness = Math.max(0, g.alertness - AGE.alertness)), (g.nutrition = Math.min(1, g.nutrition + AGE.nutrition));
      if (age > AGE.dies * AGE.day - AGE.warn && !g.oldTold) (g.oldTold = true), ev.push({ e: "old", gnome: g.id, seat: g.owner });
    }
    if ((s.tick + g.id * 7) % (MOOD.wish * TICKS_PER_S) === 0) moodWish(s, g);
  }
  if (g.nutrition < THRESHOLD.hungry) g.hp -= (THRESHOLD.hungry - g.nutrition) * NEED.starveHurt;
  if (g.alertness < THRESHOLD.tired) g.hp -= (THRESHOLD.tired - g.alertness) * NEED.tiredHurt;
  if (g.nutrition > THRESHOLD.hungry && g.alertness > THRESHOLD.tired && g.hp < 1)
    g.hp = Math.min(1, g.hp + ((Math.min(g.nutrition, 0.6) - 0.2) * 0.0006 + (Math.min(g.alertness, 0.5) - 0.1) * 0.0004) / TICKS_PER_S);
  // Fire (z_events.tcl attribupdate, once a second): lava at its feet takes 0.05 (get_ftype > 2 a tenth over them);
  // alight it loses 0.1, and fluid at its knees (0.3 over its feet) puts the fire out; else it goes out by itself
  // (evt_burnend, 3 s after it caught).
  if (g.burning !== undefined && s.tick >= g.burning) delete g.burning;
  if ((s.tick + g.id) % TICKS_PER_S === 0 && (g.burning !== undefined || s.water)) {
    const [x, y] = xyOf(s, g.at);
    if (s.water && underwater(s, x + g.dx, y + 0.9) && lavaAt(s, x + g.dx, y + 0.9)) (g.hp -= FLUID.lava), (g.scorched = s.tick);
    if (g.burning !== undefined) {
      g.hp -= BURN.hurt;
      g.scorched = s.tick;
      if (s.water && underwater(s, x + g.dx, y + 1 - BURN.quench)) g.burning = s.tick + 1;
    }
  }
  // Under water (z_events.tcl attribupdate, once a second): its mouth under the surface uses up its air (15 s), then
  // its life (0.025 a second); out of the water the air is whole again.
  if (s.water && (s.tick + g.id) % TICKS_PER_S === 0) {
    const [x, y] = xyOf(s, g.at);
    // A diving bell in its pockets goes on by itself under water (wear_divingbell: the cap comes off for it) and no
    // air is used under it; back in the air it comes off after seven seconds. Put down, it is off at once.
    const bell = g.inv.some((h) => h.kind === "Taucherglocke");
    if (!bell) g.bell = undefined;
    if (underwater(s, x + g.dx, y + 0.35)) {
      if (g.bell !== undefined) g.bell = 0;
      else {
        if (bell) g.bell = 0;
        // In sulphur it is the sulphur that takes its life, a second at a time, air or not (z_events.tcl :1739).
        if (sulphurAt(s, x + g.dx, y + 0.35)) g.hp -= FLUID.sulphur;
        else {
          g.air = (g.air ?? FLUID.air) - 1;
          if (g.air < 0) (g.air = 0), (g.hp -= FLUID.drown), (g.drowning = true);
        }
      }
    } else {
      (g.air = FLUID.air), (g.drowning = false);
      if (g.bell !== undefined && ++g.bell > 7) g.bell = undefined;
    }
  }
  if (g.hp <= 0) {
    // A gnome dying with a foe near moves the player's aggressivity (z_events.tcl, aggr.ts).
    gnomeDied(s, g);
    stop(s, g);
    // What it had in its inventory falls where it died.
    for (const h of g.inv) s.items.push(laid(h, g.at, g.dx, g.owner));
    g.inv = [];
    // Its cap stays behind (z_events.tcl: new Zipfelmuetze, set_parameters gender name worktime expmax attribs age
    // clan): a tombstone's material, and the temple brings the gnome back from it while it lasts (an hour).
    const cap = { ...capOf(s, g), until: s.tick + CAP_LIFE.first };
    s.items.push({ id: s.nextId++, kind: "Zipfelmuetze", at: g.at, dx: g.dx, claim: 0, cap });
    // A start point's gnome in a game of seats: the start point remembers it (GnomeStartPoint DieNotify).
    versusDied(s, g);
    s.gnomes = s.gnomes.filter((x) => x !== g);
    return [{ e: "died", gnome: g.id, seat: g.owner, why: g.drowning ? "water" : g.scorched !== undefined && s.tick - g.scorched <= TICKS_PER_S ? "fire" : g.hit < 30 ? "fight" : ageOf(s, g) > AGE.dies * AGE.day ? "age" : g.nutrition < THRESHOLD.hungry ? "hunger" : "exhaustion", notify: { title: "A gnome died", body: `${g.name} died.` } }];
  }

  // Holding on to Fenris (Fenris_greifen: set_activegameplay 0): it hangs at his grip (fenrir_hauen_loop) until he is
  // beaten.
  if (g.onFenris !== undefined) return ev;

  // Falling: nothing holds it here, or a blow knocked it off the wall it climbed (creatures.ts hurtGnome).
  if (g.falls && grounded(s, g.at)) g.falls = undefined;
  if (g.falls || (!stand(s, g.at) && g.path.length === 0)) {
    g.path = [];
    g.step++;
    if (g.step >= MOVE.fall) {
      g.step = 0;
      const below = g.at + s.w;
      if (below < s.tiles.length && s.tiles[below] === TILE.OPEN) g.at = below;
      else (g.falls = undefined), stop(s, g);
    }
    return ev;
  }

  // Trapped (data.ts TRAPPED): squashed or turned to stone, it does nothing else until that is over.
  if (g.trapped) {
    if (++g.trapped.t >= trappedTicks("Zwerg", g.trapped.how)) g.trapped = undefined;
    return ev;
  }

  // In reach of what it fights it stops there: the rest of its way led to where the creature stood when it set out,
  // past the creature and back (the owner 11-13 "running back and forth before engaging").
  if (g.path.length && g.step === 0 && g.job?.j === "fight" && !g.job.catch) {
    const foe = g.job.creature;
    const c = s.creatures.find((x) => x.id === foe);
    if (c && g.at !== c.at && strikeSpot(s, g, c)(g.at) && !crowded(s, g)) g.path = [];
  }
  // Nor does a step already begun take it into the creature that came to meet it: it stays on its own tile (the
  // fight's blows are struck from beside, never from inside it; The owner 11-13 "now they overlap while fighting").
  if (g.path.length && g.step > 0 && g.job?.j === "fight" && !g.job.catch) {
    const foe = g.job.creature;
    const c = s.creatures.find((x) => x.id === foe);
    if (c && c.at === g.path[0] && g.at !== c.at && strikeSpot(s, g, c)(g.at)) (g.path = []), (g.step = 0);
  }
  if (g.path.length) {
    const next = g.path[0];
    if (!passable(s, next)) {
      // The way changed under it (dug, built, a door shut): think again.
      g.path = [];
      return ev;
    }
    const floor = walkStep(s, g.at, next);
    const fresh = !g.moving;
    g.moving = true;
    // Turning on the spot first (the engine: a heading off by π/4 or more): setting off sideways from standing (a
    // quarter turn from the camera), or turning back (a half turn); then the walk starts over (walk_start).
    if (g.pivot) {
      if (--g.pivot.t > 0) return ev;
      g.pivot = undefined;
    } else if (!g.baby && floor && g.step === 0) {
      const dir = next % s.w > g.at % s.w ? 1 : -1;
      if (fresh || dir !== g.face) {
        g.pivot = { t: fresh ? MOVE.quarter : MOVE.half, half: !fresh, dir };
        g.face = dir;
        g.stride = 0;
        return ev;
      }
    }
    // An elevator's shaft (CAct_Elevator): its cabin comes to the gnome's floor first (fetched at its speed), one rider
    // at a time; the gnome boards and rides with it. (The fetch goes on until the cabin is there: it once lasted a
    // tick, the cabin taken for the fetcher's from then on, and jumped to the rider as it set off.)
    const lift = Math.abs(next - g.at) === s.w ? liftAt(s, g.at) : undefined;
    const row = Math.floor(g.at / s.w);
    if (lift && liftAt(s, next) === lift && (lift.rider !== g.id || Math.abs(lift.cab - row) > 1e-6)) {
      if (lift.rider !== null && lift.rider !== g.id && s.gnomes.some((o) => o.id === lift.rider && o.path.length && liftAt(s, o.at) === lift)) return ev;
      if (Math.abs(lift.cab - row) > 1e-6) {
        lift.rider = g.id;
        if (lift.fast) [lift.cab, lift.v] = steamTick(lift.cab, lift.v ?? 0, row);
        else lift.cab += Math.sign(row - lift.cab) * Math.min(Math.abs(row - lift.cab), lift.beam ? ELEVATOR.beam : 1 / ELEVATOR.tile);
        // There: the ride starts from rest.
        if (Math.abs(lift.cab - row) <= 1e-6) (lift.cab = row), (lift.v = lift.over = undefined);
        return ev;
      }
      lift.rider = g.id;
      lift.v = lift.over = undefined;
    }
    // Breaking into a run after two seconds in stride (speedtype 0), unless tired or carrying a box.
    if (floor && !g.baby) g.stride = (g.stride ?? 0) + 1;
    if (!g.run && (g.stride ?? 0) > MOVE.promote && mayRun(g)) g.run = true;
    // On strike it walks with its sign (ANIMSET_WALKSTRIKE: its own slower walk).
    const strikeStep = (a: number, b: number) => g.job?.j === "strike" && walkStep(s, a, b);
    // With a filled basket on its back: the basket walk, never a run (z_dignwalk.tcl WALKWITHPANNIER).
    const pannierStep = (a: number, b: number) => wearsPannier(g.inv) && walkStep(s, a, b);
    // Its riding hamster: on for a stretch of floor long enough from here, off where the floor ends (MOUNT).
    const level = (a: number, b: number) => walkStep(s, a, b);
    const rides = (a: number, b: number) => {
      if (!level(a, b) || g.baby || !g.inv.some((h) => h.kind === MOUNT.kind || h.kind === BOARD.kind) || wearsPannier(g.inv) || g.box || g.carry === "Kiste" || g.job?.j === "strike") return (g.riding = undefined), false;
      if (g.riding) return true;
      if (g.alertness < MOVE.tired && !(g.job?.j === "walk" && g.job.run)) return false;
      let ahead = 1;
      for (let k = g.path.indexOf(b); k >= 0 && k + 1 < g.path.length && level(g.path[k], g.path[k + 1]); k++) ahead++;
      return ahead >= MOUNT.stretch ? (g.riding = true) : false;
    };
    // A box in its arms: the walk set WALKWITHBOX (z_dignwalk.tcl -withbox: no running), gehen_kiste_loop's own pace,
    // 0.59 tiles a second against the walk's 0.81 (docs/engine-re.md "Walking"): the opening's carrier comes in last.
    const boxStep = (a: number, b: number) => (!!g.box || g.carry === "Kiste") && level(a, b);
    const len = (a: number, b: number) => (rides(a, b) ? (g.inv.some((h) => h.kind === BOARD.kind) ? BOARD.ride : MOUNT.ride) : g.baby ? babyStep(s, g, a, b) : strikeStep(a, b) ? MOVE.strike : boxStep(a, b) ? MOVE.box : pannierStep(a, b) ? PANNIER.walk : stepTicks(s, a, b, !!g.run));
    // (At a step's start for the tile it goes to now: the way may have changed since the length was set.)
    if (g.stepLen === 0 || g.step === 0) g.stepLen = lift?.fast && lift.rider === g.id && liftAt(s, next) === lift ? steamStep(s, g, lift) : len(g.at, next);
    g.step++;
    if (g.step >= g.stepLen) {
      facing(s, g, next);
      g.at = next;
      g.path.shift();
      g.step = 0;
      // The next step's length now: it walks on without a tick's halt at every tile (the owner 11-08 21:04 "the walk still
      // feels choppy"; the view draws each step from it).
      // Riding: the cabin where it is; off at the end of its ride.
      const rode = s.elevators?.find((e) => e.rider === g.id);
      if (rode) {
        // The crystal cabin goes on: up to ten tiles of the shaft in this one tick (ELEVATOR.beam).
        for (let k = 1; rode.beam && k < ELEVATOR.beam && g.path.length && Math.abs(g.path[0] - g.at) === s.w && liftAt(s, g.path[0]) === rode; k++) g.at = g.path.shift()!;
        rode.cab = Math.floor(g.at / s.w);
        const on = g.path.length && Math.abs(g.path[0] - g.at) === s.w && liftAt(s, g.at) === rode && liftAt(s, g.path[0]) === rode;
        if (!on) (rode.rider = null), (rode.v = rode.over = undefined);
      }
      g.stepLen = !g.path.length ? 0 : rode?.fast && rode.rider === g.id ? steamStep(s, g, rode) : len(g.at, g.path[0]);
    }
    return ev;
  }
  // Standing: its walk is over (walk_stop).
  if (g.moving) (g.moving = undefined), (g.run = undefined), (g.stride = undefined), (g.pivot = undefined), (g.riding = undefined);

  if (!g.baby && hatTick(s, g)) return ev;
  // Idle at work at a filler (z_work_prodfill.tcl), at its spot: its clips one after another; done, it stands again a
  // while, after a few steps about (walk_around). Its working time over, it leaves off.
  if (!g.job && g.fill && !g.path.length) {
    if (!working(s, g)) g.fill = undefined;
    else if (++g.fill.t >= fillTicks(g.fill.act)) {
      const sp = spare(g);
      sp.fills = (sp.fills ?? 0) + 1;
      sp.lastFill = g.fill.act;
      g.fill = undefined;
      g.idle = 0;
      if (g.auto) stroll(s, g);
    }
  }
  if (!g.job) {
    // Think every half second, spread over the gnomes.
    if ((s.tick + g.id) % 5) return ev;
    if (g.baby) return babyIdle(s, g), ev;
    // Its feet in the water and nothing to do: out of it, to dry ground near by (z_spare_procs.tcl
    // sparetime_react_towater: an idle gnome on its gears gets try_getoutof_water; walk_down_from_wall looks for
    // ground not under water, nearest first, up to 50 away). One at something isn't interrupted.
    if (g.auto && fillAt(s, g.at % s.w, Math.floor(g.at / s.w)) > 0.1 && goTo(s, g, (i) => grounded(s, i) && fillAt(s, i % s.w, Math.floor(i / s.w)) <= 0.1)) return ev;
    let job = decide(s, g);
    if (!job && !g.baby && grounded(s, g.at) && !g.told && s.tick >= g.rest) {
      // Idle at work ten seconds and low among the colony: on strike (work_idle: idletimeout > 10 and work_strike).
      if (working(s, g)) {
        if (g.idle > JOBLESS_THINKS && spare(g).strike) job = { j: "strike", walks: 0 };
        // Else now and then a filler (prodfill_dispatch: a chance in four a second).
        else if (!g.fill && g.idle > FILL.idle && random(s) < FILL.chance) startFill(s, g);
      }
      // At leisure, after standing about a while (sparetime_fun_loop "none"): fun by itself ("self").
      else if ((spare(g).stood ?? 0) >= LEISURE_FUN.idle) job = funJob(s, g);
    }
    if (!job) {
      // At its filler, or on its way to its spot: idle all the same (gnome_idle 1), any job takes it.
      if (g.fill) return ev;
      // Left hanging on a wall or under a ceiling with nothing to do (the floor under a digger was dug away): to the
      // nearest floor (walk_down_from_wall), or it hangs there for good, since nothing is decided off the ground.
      if (!grounded(s, g.at) && !g.path.length && !g.told) {
        // (The floor right beside it first: at a shaft's mouth that is a step, not the way back down the ladder.)
        const beside = [g.at + g.face, g.at - g.face].find((i) => passable(s, i) && stand(s, i) && grounded(s, i));
        const down = beside !== undefined ? [beside] : route(s, g.at, (i) => grounded(s, i), 400);
        if (down?.length) return (g.path = down), ev;
      }
      g.idle++;
      const atWork = working(s, g);
      if (!atWork && !g.baby) spare(g).stood = (spare(g).stood ?? 0) + 1;
      // It stands about (work_idle, sparetime's "none"): out of another's way (act_when_idle); a few steps about only
      // after a filler (walk_around).
      stepAside(s, g);
      return ev;
    }
    // Fun or a strike isn't work found: it still has nothing to do.
    if (job.j !== "fun" && job.j !== "strike") g.idle = 0;
    if (g.fill) (g.fill = undefined), (g.path = []);
    // What it holds stays in its hands (the original's inventory) unless the job takes something up itself.
    if (g.carry && (job.j === "fetch" || job.j === "eat" || job.j === "arm" || job.j === "haul")) putDown(s, g);
    g.job = job;
    g.busy = 0;
    claim(s, g, job);
    // A new job's hat first, before it walks there (the evt_*_proc's prod_change_muetze comes first).
    if (hatTick(s, g)) return ev;
  }
  ev.push(...work(s, g));
  return ev;
}

/**
 * The hat this gnome should wear now (z_work_common.tcl get_nameofmuetze_proc; who calls prod_change_muetze): a
 * job's hat (digging stone, felling wood, setting up and packing service, making the made thing's category,
 * inventing the magician's hat); off shift the plain one (sparetime_dispatch); idle at work for a while the jobless
 * cap; idle with the gears off the fighting helmet by experience (work_idle). Null: keep what it wears (carrying,
 * eating, fighting, fleeing, walking: none of them change it).
 */
export function wantedHat(s: State, g: Gnome): Hat | null {
  const jobHat = (j: Job): Hat | null => {
    switch (j.j) {
      case "dig":
      case "mine":
        return "stein";
      case "fell":
        return "holz";
      case "build":
      case "repair":
      case "pack":
      case "deliver":
        return "dienstleistung";
      case "fetch":
        return jobHat(j.then);
      case "make": {
        const b = s.buildings.find((x) => x.id === j.building);
        if (!b?.order) return null;
        if (b.kind === "Bar") return "dienstleistung";
        if (!side(s, g.owner).known.includes(b.order.item)) return "energiemagie";
        return CATEGORY_HAT[CATEGORY[b.order.item] ?? "none"];
      }
      default:
        return null;
    }
  };
  if (g.job) {
    const off = !g.told && !working(s, g) && (g.job.j === "sleep" || g.job.j === "eat" || g.job.j === "stroll" || g.job.j === "fun" || g.job.j === "bar" || g.job.j === "show" || g.job.j === "visit" || (g.job.j === "tryst" && g.job.st === "wait"));
    return off ? "" : jobHat(g.job);
  }
  if (!working(s, g)) return "";
  // Its gears off and nothing to do in its working time: the helmet goes on, it stands by to fight (z_work_states.tcl
  // work_idle: `if {![get_prodautoschedule this]} { prod_change_muetze fight }`); in its free time it goes to its
  // leisure first (`idletimeout > 5` with sparetime left), bareheaded as any other.
  if (!g.auto) return fightHat(g.xp.Kampf);
  return g.idle > JOBLESS_THINKS ? "arbeitslos" : null;
}

/** Changing hats: true while it stands doing that (it starts one when what it wears isn't what it should). */
function hatTick(s: State, g: Gnome): boolean {
  // CounterDiggles' men never change hats (prod_change_muetze and fight_hat_out: "in Counterwiggles keine
  // Muetzenaktionen").
  if (g.cw !== undefined) return (g.hatting = null), false;
  // Into a fight the helmet goes on at once with the weapon (genericfight.tcl weapon_shield_takeout -> z_procs.tcl
  // fight_hat_out: del_current_muetze, create_muetze get_nameofmuetze fight, no clip), by fighting experience; a
  // hamster caught is a pickup, no fight (the owner 11-10 18:49 "please add combat hats").
  if ((g.job?.j === "fight" && !g.job.catch) || g.job?.j === "brawl") return (g.hatting = null), (g.hat = fightHat(g.xp.Kampf)), false;
  if (g.job?.j === "fight" || g.job?.j === "flee") return (g.hatting = null), false;
  if (!g.hatting) {
    const want = wantedHat(s, g);
    if (want === null || want === g.hat) return false;
    g.hatting = { to: want, t: 0, wall: !grounded(s, g.at) };
    g.path = [];
  }
  const h = g.hatting;
  h.t++;
  if (h.t >= (h.wall ? HAT_CHANGE.wall : HAT_CHANGE.ground).reduce((a, b) => a + b, 0)) (g.hat = h.to), (g.hatting = null);
  return true;
}

/**
 * Out of another's way (z_procs.tcl act_when_idle, Diggles-Unity re_parts/sparetime-idle.md §3.3): an idle gnome on a
 * floor that has another standing gnome within its close box (0.6 across, 0.3 up and down, 1.2 in depth) walks 2 to 4
 * tiles to a free spot (walk_random [irandom 2 4]: get_place -mindist 0.7). So a group never stands in one spot.
 * True when it went.
 */
function stepAside(s: State, g: Gnome): boolean {
  if (!grounded(s, g.at) || g.path.length) return false;
  const [x, y] = xyOf(s, g.at);
  const px = (q: Gnome) => (q.at % s.w) + q.dx;
  const crowd = s.gnomes.filter((o) => o !== g && o.hp > 0 && !o.path.length && !o.sleeping && Math.floor(o.at / s.w) === y);
  const z = gnomeDepth(g);
  if (!crowd.some((o) => Math.abs(px(o) - px(g)) < 0.6 && Math.abs(gnomeDepth(o) - z) < 1.2)) return false;
  const reach = 2 + Math.floor(random(s) * 3);
  const way = random(s) < 0.5 ? -1 : 1;
  for (const d of [way * reach, -way * reach, way * (reach - 1), -way * (reach - 1)]) {
    if (Math.abs(d) < 2 || !inside(s, x + d, y)) continue;
    const t = at(s, x + d, y);
    if (!stand(s, t) || !grounded(s, t) || !seen(s, g.owner, t)) continue;
    if (s.gnomes.some((o) => o !== g && (o.at === t || o.path[o.path.length - 1] === t) && Math.abs(gnomeDepth(o) - walkDepth(g.id, t)) < 1.2)) continue;
    const path = route(s, g.at, (i) => i === t, 200);
    if (!path || path.length > 5) continue;
    g.path = path;
    g.dx = 0.25 + 0.5 * random(s);
    return true;
  }
  return false;
}

/**
 * What it does for fun by itself (sparetime_fun_loop "self": one of sptfun_*, at random): writing on the back wall
 * underground (sptfun_check_writing), cartwheels with room to its left (sptfun_check_wheeling: -2..0), the footbag,
 * skipping, press-ups, its pipe.
 */
function funJob(s: State, g: Gnome): Job {
  const [x, y] = xyOf(s, g.at);
  const acts: FunAct[] = [];
  if (y >= skyRow(s)) acts.push("write");
  const free = (d: number) => {
    if (!inside(s, x - d, y)) return false;
    const t = at(s, x - d, y);
    return stand(s, t) && grounded(s, t) && !s.gnomes.some((o) => o !== g && (o.at === t || o.path[o.path.length - 1] === t));
  };
  if (free(1) && free(2)) acts.push("cartwheel");
  acts.push("footbag", "rope", "pressup", "pipe");
  funStarts(s, g);
  spare(g).stood = 0;
  // Desire first, where a brothel is open (z_spare_fun.tcl: spt_sex_desire over 80 → sparetime_sex_find).
  if (s.buildings.some((b) => b.kind === "Bordell" && b.owner === g.owner) && desire(s, g) > BROTHEL.desire) {
    const tryst = trystVisit(s, g, reach(s, g.at));
    if (tryst) return tryst;
  }
  // At home first when it has not been this leisure: a living room of its colony near by with a seat free
  // (sparetime_home_find, _start: any free seat).
  if (!(spare(g).st & 4)) {
    const r = reach(s, g.at);
    // The bar is a fun place too (sparetime_place_find), the first it looks for.
    const bar = barVisit(s, g, r);
    if (bar) return bar;
    const show = showVisit(s, g, r) ?? visitFind(s, g, r);
    if (show) return show;
    for (const b of s.buildings) {
      const seats = HOME[b.kind];
      if (!seats || b.owner !== g.owner || !b.built || b.pack || Math.abs(b.x + b.w / 2 - x) > HOME_VISIT.range || Math.abs(b.y - y) > HOME_VISIT.range / 2) continue;
      const free = seats.map((_, k) => k).filter((k) => !b.guests?.[k] && r.has(seatTile(s, b, seats[k].x)));
      if (!free.length) continue;
      const k = free[Math.floor(random(s) * free.length)];
      (b.guests ??= seats.map(() => 0))[k] = g.id;
      return { j: "fun", act: seats[k].act, t: 0, to: seatTile(s, b, seats[k].x), building: b.id, seat: k, n: 0 };
    }
  }
  return { j: "fun", act: acts[Math.floor(random(s) * acts.length)], t: 0 };
}

/**
 * A filler (prodfill_random): by its colony's workshop nearest it within 4 across, 7 up and 5 down (set up, not being
 * packed, with no other gnome within 2 of it) one of its fillers, at its spot there; else one of the defaults where
 * it stands.
 */
function startFill(s: State, g: Gnome) {
  const [x, y] = xyOf(s, g.at);
  const gx = x + g.dx;
  const mid = (b: Building) => b.x + b.w / 2;
  const near = s.buildings
    .filter((b) => b.owner === g.owner && b.built && !b.pack && PRODFILL[b.kind] && Math.abs(mid(b) - gx) <= 4 && b.y - y >= -7 && b.y - y <= 5)
    .sort((a, b) => Math.abs(mid(a) - gx) - Math.abs(mid(b) - gx))[0];
  const free = near && !s.gnomes.some((o) => o !== g && o.hp > 0 && Math.floor(o.at / s.w) === near.y && Math.abs((o.at % s.w) + o.dx - mid(near)) <= 2);
  const pool = near && free ? PRODFILL[near.kind]! : FILL_DEFAULT;
  const act = pool[Math.floor(random(s) * pool.length)];
  g.fill = { act, t: 0 };
  const d = FILLS[act].dummy;
  if (!near || !free || d === undefined) return;
  const wx = mid(near) + (DUMMY[near.kind]?.[d]?.[0] ?? 0);
  const tx = Math.floor(wx);
  const tile = at(s, tx, near.y);
  if (!inside(s, tx, near.y) || !stand(s, tile) || !grounded(s, tile)) return;
  const path = tile === g.at ? [] : route(s, g.at, (i) => i === tile, 400);
  if (!path) return;
  g.path = path;
  g.dx = Math.min(0.9, Math.max(0.1, wx - tx));
  g.fill.b = near.id;
}

/** A few steps about, on the ground near where it stands. */
function stroll(s: State, g: Gnome) {
  // Hanging in a shaft or on a wall with nothing to do: down (or up) to the nearest floor first.
  if (!grounded(s, g.at)) {
    const path = route(s, g.at, (i) => grounded(s, i), 400);
    if (path) g.path = path;
    return;
  }
  const [x, y] = xyOf(s, g.at);
  const dx = Math.floor(random(s) * 7) - 3;
  if (!dx || !inside(s, x + dx, y)) return;
  const t = at(s, x + dx, y);
  // Nobody goes into the fog by himself (the tutorial's rule; fog.ts).
  if (!stand(s, t) || !grounded(s, t) || !seen(s, g.owner, t)) return;
  const path = route(s, g.at, (i) => i === t, 200);
  if (path && path.length <= 6) g.path = path;
  g.dx = 0.25 + 0.5 * random(s);
}

/** recreate_pilz: a new small mushroom at one of the farm's free places, a little off it. */
function plantAtFarm(s: State, b: Building): void {
  const used = new Set(s.mushrooms.filter((m) => m.farm === b.id).map((m) => m.slot));
  const free = FARM_PILZ.places.map((_, k) => k).filter((k) => !used.has(k));
  if (!free.length) return;
  const slot = free[Math.floor(random(s) * free.length)];
  const wx = b.x + b.w / 2 + FARM_PILZ.places[slot] + (random(s) - 0.5) * 0.3;
  s.mushrooms.push({ id: s.nextId++, at: at(s, Math.floor(wx), b.y), dx: wx - Math.floor(wx), age: 1, grow: MUSHROOM.age, grown: 1, fell: false, claim: 0, farm: b.id, slot, z: farmPilzZ(b, slot) });
}

/** A farm's mushroom stands in the farm, at the farm's own depth (farm.tcl: get_pos this + its place), not at the wild ones'. */
function farmPilzZ(b: Building, slot: number): number {
  return Math.max(0, Math.min(DEPTH.front, depthOf(b) + (FARM_PILZ.deep[slot] ?? 0)));
}

/** A sown farm's own breeding (data.ts FARM). */
function farmTick(s: State): Event[] {
  const ev: Event[] = [];
  for (const b of s.buildings) {
    if (b.kind !== "Farm") continue;
    // (Those planted before they had a depth of their own stood at the wild mushrooms', before a farm set far back.)
    for (const m of s.mushrooms) if (m.farm === b.id && m.z === undefined) m.z = farmPilzZ(b, m.slot ?? 0);
    if (!b.breeds) continue;
    if (!b.built || b.pack) {
      delete b.breeds;
      continue;
    }
    if ((s.tick + b.id) % FARM.every) continue;
    const item = b.breeds.item;
    // What is at the farm (its box, two tiles to each side of its middle; what a gnome carries doesn't count).
    const here = (i: number) => Math.floor(i / s.w) === b.y && i % s.w >= b.x && i % s.w < b.x + b.w;
    const have = item === "Pilz" ? s.mushrooms.filter((m) => m.farm === b.id).length : s.items.filter((i) => i.kind === item && here(i.at)).length + s.creatures.filter((c) => c.kind === item && here(c.at)).length;
    if (have >= FARM.most[item] || have < FARM.least[item]) continue;
    const material = b.y + s.level.y0 < FARM.surface ? 2 : 1;
    const [due, per] = FARM.due[item];
    if (b.breeds.n <= due - material * per + random(s) * 5) {
      b.breeds.n++;
      continue;
    }
    b.breeds.n = 0;
    if (item === "Pilz") plantAtFarm(s, b);
    else {
      const wx = b.x + b.w / 2 + (random(s) - 0.5) * 3;
      addItem(s, item, at(s, Math.floor(wx), b.y), wx - Math.floor(wx), b.owner).farm = b.id;
    }
    ev.push({ e: "made", building: b.id, item, count: 1, uses: [`item:${item}`] });
  }
  return ev;
}

/**
 * A felled wild mushroom's mycelium, its time come (pilz.tcl nachwuchs_pilz; data.ts MYCELIUM): the next mushroom at a
 * free spot near it, unless a building stands too near or enough grow round it already. False: not now.
 */
export function sprout(s: State, m: Mushroom): boolean {
  const n = MYCELIUM;
  const [x, y] = [(m.at % s.w) + m.dx, Math.floor(m.at / s.w)];
  const z = m.z ?? DEPTH.mushroom;
  for (const b of s.buildings) {
    if (n.ignore.includes(b.kind) || !(b.built || b.progress > 0) || Math.abs(b.y - y) > n.near.y) continue;
    const dx = Math.abs(b.x + b.w / 2 - x);
    const dz = depthOf(b) - z;
    if (n.small.kinds.includes(b.kind) ? dx <= n.small.x && dz >= -n.small.back && dz <= n.small.front : dx <= n.near.x && Math.abs(dz) <= n.near.z) return false;
  }
  const others = s.mushrooms.filter((o) => o !== m && o.age > 0 && Math.hypot((o.at % s.w) + o.dx - x, Math.floor(o.at / s.w) - y, (o.z ?? DEPTH.mushroom) - z) <= n.crowd.range);
  if (others.length >= n.crowd.most) return false;
  // get_place: a floor spot within the circle with open ground two tiles to each side and floor a tile to each side.
  const room = (i: number) => stand(s, i) && grounded(s, i);
  const spots: [number, number][] = [];
  for (let k = -n.place.circle * 4; k <= n.place.circle * 4; k++) {
    const px = x + k / 4;
    const tx = Math.floor(px);
    if (!inside(s, tx - n.place.wall, y) || !inside(s, tx + n.place.wall, y) || !room(at(s, tx, y))) continue;
    let ok = true;
    for (let d = 1; d <= n.place.wall && ok; d++) for (const sx of [tx - d, tx + d]) if (!isOpen(s, at(s, sx, y)) || (d <= n.place.rim && !room(at(s, sx, y)))) ok = false;
    if (ok) spots.push([tx, px - tx]);
  }
  if (spots.length) {
    const [tx, dx] = spots[Math.floor(random(s) * spots.length)];
    m.at = at(s, tx, y);
    m.dx = dx;
    return true;
  }
  // No room: the caps and stems lying about are thinned.
  const lying = (kind: ItemKind) => s.items.filter((i) => i.kind === kind && !i.claim && i.store === undefined && Math.hypot((i.at % s.w) + i.dx - x, Math.floor(i.at / s.w) - y) <= n.litter.range);
  const caps = lying("Pilzhut");
  const stems = lying("Pilzstamm");
  if (caps.length + stems.length > n.litter.most) {
    const drop = stems.length < caps.length - n.litter.caps ? caps : caps.length < stems.length - n.litter.stems ? stems : [];
    if (drop.length) {
      const gone = drop[Math.floor(random(s) * drop.length)];
      s.items = s.items.filter((i) => i !== gone);
    }
  }
  return false;
}

function mushroomTick(s: State): Event[] {
  const ev: Event[] = [];
  for (const m of s.mushrooms) {
    if (m.age === 3 || m.claim) continue;
    if (--m.grow > 0) continue;
    if (m.age === 0 && !sprout(s, m)) {
      // Again after its timer and a start's worth more (nachwuchs_pilz's closing timer_event).
      m.grow = Math.round(MUSHROOM.regrow * (Math.sqrt(m.grown) + 0.8 + 0.45 * random(s)));
      continue;
    }
    if (m.age === 0) m.grown++;
    m.age++;
    m.grow = MUSHROOM.age;
    if (m.age === 1) ev.push({ e: "grown", mushroom: m.id });
  }
  return ev;
}

/**
 * Torches (TUNNEL_TORCH_LIGHTING_RE §2-4: set_autolight on every gnome, the glow drop, the engine's placement law):
 * a gnome under the sky line asks for a light once every 16 ticks; a torch goes on the back wall of its tile unless
 * another light is within √10 tiles or the tile is sky-lit. Torches are never taken down.
 */
function torchTick(s: State) {
  for (const g of s.gnomes) {
    if (g.hp <= 0 || (s.tick + g.id) % TORCH.every) continue;
    const t = g.at;
    if (!isOpen(s, t) || baseLight(s, t) >= 1) continue;
    const [x, y] = xyOf(s, t);
    if (s.torches.some((o) => (o % s.w - x) ** 2 + (Math.floor(o / s.w) - y) ** 2 < TORCH.spacing2)) continue;
    s.torches.push(t);
  }
}

/**
 * Open barrels give out what is in them, one thing every 0.2 s, the opener's; 5 s after the last they are gone. A dead
 * spider kicked falls apart first (spinne.tcl Spinne_tot destroy: deadb, tot_a_zu_tod_b), then is its crystal shell,
 * the ore, and gone.
 */
function barrelTick(s: State) {
  for (const b of s.barrels) {
    // A dead spider's body that is to fall apart by itself does so (Spinne_tot's init erz).
    if (b.open === -1 && b.apart !== undefined && s.tick >= b.apart) b.open = 0;
    if (b.open < 0) continue;
    b.open++;
    if (b.kind === "Spinne_tot") {
      if (b.open < SPIDER.clips.tot_a_zu_tod_b) continue;
      for (const c of b.contents) Object.assign(addItem(s, c.kind, b.at, b.dx), c.shell ? { shell: true as const } : {}, b.z !== undefined ? { z: b.z } : {});
      b.contents = [];
      b.open = -2;
      continue;
    }
    if (b.contents.length) {
      if (b.open % BARREL.release) continue;
      const c = b.contents.shift()!;
      if (c.kind === "Kiste" && c.holds) addBox(s, c.holds, b.opener, b.at);
      else {
        // Out of the barrel where it stands, in depth too (the owner 11-12: "when I kick barrels they are empty": the food
        // came out at the front, far from a barrel standing at the back).
        const it = addItem(s, c.kind, b.at, Math.min(0.9, Math.max(0.1, b.dx + (random(s) - 0.5) * 0.6)));
        // (A thing that was one already in the barrel stays itself: CounterDiggles' guns, which a new round takes back.)
        if (c.id !== undefined) it.id = c.id;
        if (c.gain) it.gain = c.gain;
        if (c.shell) it.shell = true;
        if (b.z !== undefined) it.z = b.z;
      }
    } else if (++b.emptied! > BARREL.gone) b.open = -2;
  }
  s.barrels = s.barrels.filter((b) => b.open !== -2);
}

/**
 * Things lying about fall when nothing is under them (the original's physics: a stone dug loose in a shaft drops to
 * its bottom, and again when the shaft is dug deeper; The owner 2026-11-12: "the rock should keep falling down not float in
 * the air"): a tile every MOVE.fall ticks, as a gnome falls.
 */
function itemsFall(s: State) {
  if (s.tick % MOVE.fall) return;
  for (const it of s.items) {
    if (it.store !== undefined) continue;
    const below = it.at + s.w;
    if (below < s.tiles.length && isOpen(s, it.at) && !grounded(s, it.at) && isOpen(s, below)) it.at = below;
  }
}

/**
 * A story scene on show (State.scenes). While a screen plays one the game stands still, as in the original, where the
 * sequencer parks every gnome's, wuker's and troll's actions for its length (sequencer.tcl sequencer_activate:
 * `park_obj_actions { Zwerg Wuker Troll Drachenbaby }`, `gametime factor 1.0`; The owner 2026-11-13 18:54 "shouldn't
 * cutscene in general pause the game?"). `life`: ticks until one no screen plays goes by itself; `most`: the longest a
 * game is held for one without word from the screen playing it (a screen that went away mid-scene; one still playing
 * says so every minute, the view's SCENE_ALIVE, as Odin's scene runs over four minutes and the closing over seven);
 * `grace`: held ticks the other screens of a shared colony get once it played to its end on one.
 */
const SCENE = { life: 600 * TICKS_PER_S, most: 240 * TICKS_PER_S, grace: 8 * TICKS_PER_S };
/** How far from the gnome that came into the trolls' fortress its scenes find their troll (`sq_actor find Troll 20 1`). */
const STORY_TROLL = 20;

/** The story scenes the events start are the game's own: numbered, on show until dismissed. */
function staged(s: State, ev: Event[]): Event[] {
  for (const e of ev) {
    // The music every scene leaves (music.ts: its primary, its markers at its trigger).
    if (e.e === "story") sceneMusic(s, e.seq, e.at, e.dx);
    if (e.e !== "story" || e.seat === undefined) continue;
    const sc = (s.scenes ??= { n: 0, on: [] });
    e.n = ++sc.n;
    sc.on.push({ n: e.n, seq: e.seq, seat: e.seat, at: s.tick, ...(e.gnome !== undefined ? { gnome: e.gnome } : {}), ...(e.cast ? { cast: e.cast } : {}), ...(e.gone ? { gone: e.gone } : {}), ...(e.at !== undefined ? { tile: e.at } : {}), ...(e.dx !== undefined ? { dx: e.dx } : {}) });
    // What it shows at its place is seen from now on, by the seat it plays for (the view lifts the same while it plays:
    // fog.ts sceneSeen). (Until 2026-12-03 the first seat's fog, whoever's scene it was.)
    const fog = s.players[e.seat]?.fog;
    if (fog && e.at !== undefined) sceneSeen(s, fog, sceneEye(s, e.at, e.dx));
  }
  if (s.scenes?.on.length && s.tick - s.scenes.on[0].at > SCENE.life) for (const sc of s.scenes.on.filter((x) => x.hold === undefined && s.tick - x.at > SCENE.life)) sceneOver(s, sc);
  return ev;
}

/**
 * A scene taken off, however it ends (dismissed, played out on every screen, or gone by itself): what it took out of
 * the world goes now, as its last lines have it (troll_005_Karte_erhalten / _n_erhalten: the troll it found within 20
 * walks on into the fortress, then `call_method [Actor 1] destroy`).
 */
function sceneOver(s: State, sc: NonNullable<State["scenes"]>["on"][number]) {
  s.scenes!.on = s.scenes!.on.filter((x) => x !== sc);
  if (sc.gone?.length) s.creatures = s.creatures.filter((c) => !sc.gone!.includes(c.id));
}

/** A tick of a game held by a scene: only the scene's own time passes. Null when none holds it. */
function heldTick(s: State): Event[] | null {
  const held = s.scenes?.on.filter((x) => x.hold !== undefined);
  if (!held?.length) return null;
  const ev: Event[] = [];
  for (const sc of held) {
    sc.hold!++;
    if (sc.grace !== undefined) sc.grace--;
    if (sc.hold! <= SCENE.most && (sc.grace === undefined || sc.grace > 0)) continue;
    sceneOver(s, sc);
    ev.push({ e: "sceneEnd", n: sc.n, seq: sc.seq, seat: sc.seat });
  }
  return ev;
}

function tick(s: State): Event[] {
  if (s.winners) return [];
  s.tick++;
  const ev: Event[] = [];
  if (s.wrecks?.length) s.wrecks = s.wrecks.filter((w) => w.until > s.tick);
  if (s.tick % FOG.every === 0) {
    fogTick(s);
    // A place chosen for a building that turns out taken once it is seen (a mushroom grown there in the fog) is
    // given up before the setting up begins; the box stays where it is (2026-11-09 10:40).
    for (const b of [...s.buildings]) {
      if (b.built || b.progress > 0 || !b.box || !placeable(s, b.kind, b.x, b.y, b.owner, b.id, b.z)) continue;
      for (const g of s.gnomes) if (g.job && "building" in g.job && g.job.building === b.id) stop(s, g, true);
      s.buildings = s.buildings.filter((x) => x !== b);
      ev.push({ e: "unplaced", building: b.id, kind: b.kind, seat: b.owner, tile: b.y * s.w + b.x });
    }
  }
  ev.push(...mushroomTick(s));
  for (const g of [...s.gnomes]) ev.push(...gnomeTick(s, g));
  for (const c of [...s.creatures]) ev.push(...creatureTick(s, c));
  aggrTick(s);
  torchTick(s);
  barrelTick(s);
  itemsFall(s);
  ev.push(...answerBlows(s, ev));
  // Hunger with no food anywhere and no way to make it: tell the player once.
  for (let p = 0; p < s.players.length; p++) {
    const pl = s.players[p];
    const starving = s.gnomes.find((g) => g.owner === p && g.nutrition < THRESHOLD.hungry);
    if (starving && !pl.hungerTold && !stockOf(s, p, FOOD)) {
      pl.hungerTold = true;
      ev.push({ e: "hungry", gnome: starving.id, seat: p, notify: { title: "Hungry gnomes", body: "Your gnomes are starving." } });
    } else if (!starving) pl.hungerTold = false;
    // A player's whole colony with nothing to do (nothing marked, nothing ordered): tell them once, while away.
    const mine = s.gnomes.filter((g) => g.owner === p);
    // (Fun, a chat, a filler or a strike is nothing to do; ten seconds of it all round.)
    const idleNow = mine.length > 0 && mine.every((g) => !g.job || g.job.j === "fun" || g.job.j === "talk" || g.job.j === "strike" || g.job.j === "stroll");
    pl.idleFor = idleNow ? (pl.idleFor ?? 0) + 1 : 0;
    const idle = pl.idleFor >= 10 * TICKS_PER_S && !pl.marks.length;
    if (idle && !pl.idleTold && pl.controller === "human") {
      pl.idleTold = true;
      ev.push({ e: "idle", seat: p, notify: { title: "Your colony waits", body: `${pl.name}'s gnomes have nothing to do.` } });
    } else if (!idle) pl.idleTold = false;
  }
  ev.push(...storyTick(s));
  prologueTick(s, ev);
  introTick(s, ev);
  doorsTick(s, ev);
  metalTick(s, ev);
  crystalTick(s, ev, (g) => stop(s, g));
  lavaTick(s, ev);
  musicTick(s);
  finaleTick(s, ev);
  ev.push(...passage(s));
  ev.push(...growthTick(s));
  dressTick(s);
  ev.push(...farmTick(s));
  ev.push(...clanTick(s));
  liftsTick(s);
  pumpIdle(s);
  pistonTick(s);
  ev.push(...loreTick(s));
  waterTick(s);
  ev.push(...trapTick(s));
  ev.push(...medusaTick(s));
  ev.push(...capsTick(s));
  storeLook(s);
  // A source with room in its store for a cap's worth asks for that many (laufrad.tcl evt_timer0, every 2 s).
  if (s.tick % (2 * TICKS_PER_S) === 0)
    for (const b of s.buildings) {
      const e = ENERGY[b.kind];
      if (!e || !b.built || b.pack) continue;
      // A water wheel fills by itself while it stands in water (wasserrad.tcl evt_timer0, every 2 s: isunderwater
      // at its place, tttenergyyield a turn); nobody feeds it.
      if (e.yield && energyOf(b) < e.max && wheelWet(s, b)) b.energy = Math.min(e.max, energyOf(b) + e.yield);
      if (!e.cap || !e.product) continue;
      const want = Math.floor((e.max - energyOf(b)) / e.cap);
      if ((b.slots[e.product] ?? 0) !== want) setSlot(b, e.product, want);
    }
  ev.push(...familyTick(s, (g) => stop(s, g)));
  if (s.goal) {
    const winners = s.players.map((_, p) => p).filter((p) => s.buildings.some((b) => b.owner === p && b.kind === s.goal && b.built));
    if (winners.length) {
      s.winners = winners;
      ev.push({ e: "won", winners });
    }
  }
  // The colony gone (story.tcl's idle round looks every 3.5 s: finale.ts GAMEOVER): the place of death and its scene,
  // after which nobody wins; without the owner's files nobody wins at once. (Odin's scenes before the Introduction have
  // nobody of the colony yet: prologue.ts.)
  const gone = () => s.players.every((_, p) => p > 0 || (!s.gnomes.some((g) => g.owner === p) && !away(s, p)));
  // A skirmish has no story manager: its GameObserver looks instead (versus.ts), once a second.
  ev.push(...versusTick(s));
  if (!s.versus && !s.winners && s.story.over === undefined && s.tick > 10 && s.tick % Math.round(GAMEOVER.every * TICKS_PER_S) === 0 && !s.prologue && gone()) {
    if (hasGameOver(s)) ev.push(...gameOver(s));
    else {
      s.winners = [];
      ev.push({ e: "won", winners: [] });
    }
  }
  return ev;
}

// ---- the computer player -----------------------------------------------------------------------------------------

/**
 * The computer playing a colony: the fireplace's box set up first, then boxes for a tent and the workshops made at
 * the fireplace and set up near it, and digging down for room and stone.
 */
/**
 * A computer clan's buildings (std_ai.tcl get_prodplace_ratio, the jungle's part): nothing under 3 gnomes; a fireplace
 * for every five gnomes (no kitchen yet); a tent for every five while it has none (its civilisation's best sleeping
 * place it lacks); one ladder more than it has; a farm; a chopping block, a
 * stonemason's. By priority (1.0, 0.9, 0.9, 0.6, 0.5, 0.4).
 */
function clanWishes(gnomes: number, have: (k: BuildingKind) => number): [BuildingKind, number][] {
  if (gnomes < 3) return [];
  const list: [BuildingKind, number, number][] = [["Feuerstelle", Math.round(gnomes * 0.2), 1.0]];
  if (!have("Zelt")) list.push(["Zelt", Math.round(gnomes * 0.2), 0.9]);
  // (The farm's three or four wait for the mushroom and caterpillar blueprints, BpPilz / BpRaupe: not in the jungle yet.)
  list.push(["Farm", 1, 0.9], ["Hauklotz", 1, 0.6], ["Leiter", have("Leiter") + 1, 0.5], ["Steinmetz", 1, 0.4]);
  return list.sort((a, b) => b[2] - a[2]).map(([k, n]) => [k, n]);
}

/**
 * The seats as the platform sees them (who plays each: kit GameRules.seats): the players; in a game of seats the
 * computer's seats and those nobody plays after them, by their numbers (a room's seat k is owner k), played by the
 * rules' own clans (std_ai), so "none" to the platform, which runs no computer for them.
 */
function seats(s: State): PlayerSetup[] {
  const out: PlayerSetup[] = s.players.map((p) => ({ name: p.name, controller: p.controller }));
  if (!s.versus) return out;
  // (Up to the last seat with a start on the map, or that the scenario has someone play.)
  const played = (parseSkirmish(s.scenario)?.seats ?? []).map((st, o) => (st.style !== "none" ? o : -1));
  const last = Math.max(-1, ...played, ...s.versus.starts.map((p) => p.owner).filter((o) => o < 8));
  for (let o = out.length; o <= last; o++) out.push({ name: s.clans[o - 1]?.name ?? `Computer ${o + 1}`, controller: "none" });
  return out;
}

function ai(s: State, seat: Seat): Command[] {
  const p = side(s, seat);
  const mine = s.buildings.filter((b) => b.owner === seat);
  const gnomes = s.gnomes.filter((g) => g.owner === seat);
  if (!gnomes.length) return [];
  // Home: the fireplace once it stands (a gnome may be down a shaft), else where the first gnome is; a clan's newest
  // (the voodoo village's, not the first camp's: Trigger_SecondContact stops that one's production).
  const fire = seat >= CLAN0 ? mine.filter((b) => b.kind === "Feuerstelle" && b.built).pop() : mine.find((b) => b.kind === "Feuerstelle");
  const home = fire ? at(s, fire.x, fire.y) : gnomes[0].at;
  const near = reach(s, home);
  // A site nobody can get to any more (the ground changed under it): called off, its box set up again elsewhere.
  const stuck = mine.find((b) => !b.built && !gnomes.some((g) => reach(s, g.at).has(at(s, b.x, b.y))));
  if (stuck) return [{ c: "demolish", building: stuck.id }];
  const boxes = s.items.filter((i) => i.kind === "Kiste" && i.owner === seat && i.holds && !s.buildings.some((b) => b.box === i.id));
  const carried = s.gnomes.filter((g) => g.box?.owner === seat && !s.buildings.some((b) => b.box === g.box!.id)).map((g) => g.box!.holds);
  const place = (item: number, kind: BuildingKind): Command | null => {
    if (seat >= CLAN0 && clanAi(p).noPlace) return null;
    const [hx, hy] = xyOf(s, home);
    const w = BUILDINGS[kind].w;
    const ok = (x: number, y: number) => !placeable(s, kind, x, y) && Array.from({ length: w }, (_, k) => at(s, x + k, y)).every((i) => near.has(i));
    for (let r = 0; r < 30; r++) for (const dx of [r, -r]) for (const dy of [0, 1, -1, 2, -2]) if (ok(hx + dx, hy + dy)) return { c: "unpack", item, x: hx + dx, y: hy + dy };
    return null;
  };
  // Every box lying about is set up near home. (A clan counts those it has no room for: its digging looks for some.)
  let noRoom = 0;
  for (const b of boxes) {
    if (!near.has(b.at)) continue;
    const c = place(b.id, b.holds!);
    // (The sims' seat keeps its camp close: a grown mushroom on the home ground nearer than the place found is felled
    // first, else the first workshop went far out round it and the last one found no ground left.)
    if (c && seat < CLAN0 && c.c === "unpack") {
      const hx = home % s.w;
      const nearer = s.mushrooms.find((m) => m.age > 0 && near.has(m.at) && Math.floor(m.at / s.w) === Math.floor(home / s.w) && Math.abs((m.at % s.w) - hx) < Math.abs(c.x - hx));
      if (nearer) return nearer.fell ? [] : [{ c: "fell", mushroom: nearer.id }];
    }
    if (c) return [c];
    if (seat >= CLAN0 && clanAi(p).noPlace) continue;
    noRoom++;
    // No room for it: a grown mushroom on the home ground is felled to make some (it is wood as well).
    const inWay = s.mushrooms.find((m) => m.age > 0 && !m.fell && near.has(m.at) && Math.floor(m.at / s.w) === Math.floor(home / s.w));
    if (inWay) return [{ c: "fell", mushroom: inWay.id }];
  }
  if (seat >= CLAN0) (clanAi(p).dig ??= {}).noRoom = noRoom;
  const have = (kind: BuildingKind) => mine.filter((b) => b.kind === kind).length + boxes.filter((b) => b.holds === kind).length + carried.filter((k) => k === kind).length;
  if (seat >= CLAN0) {
    // A box it took (below) is put down at home, where it is set up as its own (economy_ai "Items ablegen": at the
    // safe place of its base).
    for (const g of gnomes) {
      const box = g.inv.find((h) => h.kind === "Kiste" && h.holds);
      if (box && !g.job && near.has(g.at)) return [{ c: "drop", gnome: g.id, items: [box.id], x: home % s.w, y: Math.floor(home / s.w) }];
    }
    // Others' boxes (economy_ai "Fremde Kisten klauen"): a building it wants and lacks, lying as a box inside the box
    // round its gnomes (30 wider, 20 higher) with none of its owner's gnomes within 15, is fetched by its nearest
    // gnome at work with nothing to do. Not while it is very hungry (greathunger: the mean below 0.4).
    const idle = gnomes.filter((g) => !g.baby && !g.job && !g.told && working(s, g) && !full(g));
    if (idle.length && gnomes.reduce((a, g) => a + g.nutrition, 0) / gnomes.length >= 0.4) {
      const xs = gnomes.map((g) => g.at % s.w);
      const ys = gnomes.map((g) => Math.floor(g.at / s.w));
      const inBox = (i: number) => (i % s.w) >= Math.min(...xs) - 30 && (i % s.w) <= Math.max(...xs) + 30 && Math.floor(i / s.w) >= Math.min(...ys) - 20 && Math.floor(i / s.w) <= Math.max(...ys) + 20;
      const far = (a: number, b: number) => Math.hypot((a % s.w) - (b % s.w), Math.floor(a / s.w) - Math.floor(b / s.w));
      for (const [kind, n] of clanWishes(gnomes.length, have)) {
        if (have(kind) >= n) continue;
        const box = s.items.find((i) => i.kind === "Kiste" && i.holds === kind && i.owner !== seat && !i.claim && inBox(i.at) && !s.buildings.some((b) => b.box === i.id) && !s.gnomes.some((g) => g.owner === i.owner && far(g.at, i.at) <= 15));
        if (!box) continue;
        const g = idle.filter((x) => reach(s, x.at).has(box.at)).sort((a, b) => far(a.at, box.at) - far(b.at, box.at))[0];
        if (g) return [{ c: "tell", gnomes: [g.id], act: "pickup", x: box.at % s.w, y: Math.floor(box.at / s.w), target: box.id }];
      }
    }
  }
  // The fireplace makes the next box: a tent first, the workshops next, then tents for the rest. Only with food in
  // stock: the fireplace cooks nothing while it makes a box.
  const built = fire?.built ? fire : null;
  const cooked = stockOf(s, seat, FOOD);
  if (built && built.order && built.order.item in BUILDINGS && cooked === 0 && gnomes.some((g) => g.nutrition < LEISURE.eat)) return [{ c: "order", building: built.id, item: built.order.item, count: 0 }];
  // (The sims' seat makes no further box while one lies about with no room: a tent made meanwhile took the ground
  // the stonemason's wider box was waiting for.)
  if (built && !Object.keys(built.slots).some((k) => k in BUILDINGS) && cooked >= gnomes.length && !mine.some((b) => !b.built) && (seat >= CLAN0 || !noRoom)) {
    // A computer clan wants what std_ai.tcl's list says, by priority (clanWishes); the player's seat in the sims its
    // tent, the workshops, then tents for half its gnomes.
    const wishes: [BuildingKind, number][] = seat >= CLAN0 ? clanWishes(gnomes.length, have) : [["Zelt", 1], ["Hauklotz", 1], ["Steinmetz", 1], ["Zelt", Math.ceil(gnomes.length / 2)]];
    for (const [kind, n] of wishes) {
      // The sims' seat orders what it doesn't know yet thought out, as a player does, once one of its gnomes knows
      // enough; until then it waits (no more tents until the workshops stand, the ground is for them first). Before
      // 2026-12-03 it waited for an idle bench to think it out by itself (brain.ts inventAt), which with two food a
      // gnome in stock first came only while it counted its neighbour's food as its own (docs/ownership.md).
      const thinks = seat < CLAN0 && !p.known.includes(kind) && inventable(s, seat, kind);
      if (seat < CLAN0 && !p.known.includes(kind) && !thinks) break;
      if (have(kind) >= n || (!thinks && !p.known.includes(kind))) continue;
      // Made where it is made: the fireplace, or the chopping block for ladders and the farm.
      const maker = mine.find((b) => b.built && BUILDINGS[b.kind].items.includes(kind));
      if (maker && !Object.keys(maker.slots).some((k) => k in BUILDINGS)) return [{ c: "order", building: maker.id, item: kind, count: 1 }];
    }
  }
  // A clan's bar (std_ai.tcl econ_handle_prods): open while it has a brewery and eight beers or more about, shut
  // again once its own beer is gone.
  if (seat >= CLAN0) {
    const bar = mine.find((b) => b.kind === "Bar" && b.built);
    if (bar) {
      const beer = s.items.filter((i) => i.kind === "Bier" && near.has(i.at)).length + mine.reduce((n, b) => n + (b.have.Bier ?? 0), 0);
      const on = mine.some((b) => b.kind === "Brauerei" && b.built) && beer >= BAR.stock;
      if (on && !bar.slots.Barbetrieb) setSlot(bar, "Barbetrieb", 10);
      else if (!on && bar.slots.Barbetrieb && !bar.have.Bier) setSlot(bar, "Barbetrieb", 0);
    }
  }
  // A clan's weapons (get_proditem_ratio): ordered at the workshop that makes them, one at a time.
  if (seat >= CLAN0) {
    const item = clanItemWish(s, seat);
    const maker = item && p.known.includes(item) ? mine.find((b) => b.built && BUILDINGS[b.kind].items.includes(item)) : undefined;
    if (item && maker && !(maker.slots[item] ?? 0) && !Object.keys(maker.slots).some((k) => k in BUILDINGS)) return [{ c: "order", building: maker.id, item, count: 1 }];
  }
  // A clan digs by its own plan (clandig.ts, from clanTick), never by this one.
  if (seat >= CLAN0) return [];
  // Keep a few tiles marked for digging near the colony: stone comes from digging.
  // Not more than it needs: stone for the workshops, and the experience digging gives.
  const stones = s.items.filter((i) => i.kind === "Stein" && near.has(i.at)).length;
  // (The stonemason's wants exp_Stein 0.026, some 33 swings of one gnome: dug for until one knows enough.)
  const learning = !p.known.includes("Steinmetz") && !gnomes.some((g) => smartEnough(g, "Steinmetz"));
  if ((stones < 8 || learning) && p.marks.filter((t) => diggable(s, t)).length < 3) {
    const [hx, hy] = xyOf(s, home);
    let best = -1;
    let bd = Infinity;
    const r = reach(s, home);
    for (let i = 0; i < s.tiles.length; i++) {
      if (!markable(s, i) || p.marks.includes(i) || !digSpots(s, i).some((n) => r.has(n))) continue;
      const [x, y] = xyOf(s, i);
      // The ground round home last: buildings need it level (a pit already begun is dug on, the floor far off next).
      const d = Math.abs(x - hx) + Math.abs(y - hy) + (i >= s.w && stand(s, i - s.w) && Math.abs(x - hx) < 14 ? 1000 : 0);
      if (d < bd) (bd = d), (best = i);
    }
    if (best >= 0) {
      const [x, y] = xyOf(s, best);
      return [{ c: "dig", x, y }];
    }
  }
  return [];
}

/**
 * The elevators a colony set up (transport.tcl Aufzug evt_timer0: the drive, once it stands, gets its cabin and its
 * track): one for every drive standing, its track the open shaft under it as far as it goes now (dug deeper, it
 * reaches deeper); gone with its drive, packed or pulled down.
 */
/** A water wheel's place is under water (isunderwater [get_pos this]: its middle, at the floor it stands on). */
export const wheelWet = (s: State, b: Building) => underwater(s, b.x + b.w / 2, b.y + 0.95);

/**
 * The ticks a steam cabin takes over its rider's next tile (the gnome rides tile by tile; the cabin goes by the
 * engine's law, steamTick, towards the end of the ride): counted from the cabin's speed and how far past the last
 * tile it was, both kept on the cabin for the tile after.
 */
function steamStep(s: State, g: Gnome, lift: Elevator): number {
  const dir = g.path[0] > g.at ? 1 : -1;
  let ride = 1;
  while (ride < g.path.length && g.path[ride] - g.path[ride - 1] === dir * s.w && liftAt(s, g.path[ride]) === lift) ride++;
  let y = lift.over ?? 0;
  let v = (lift.v ?? 0) * dir;
  let ticks = 0;
  while (y < 1 && ticks < 200) ([y, v] = steamTick(y, v, ride)), ticks++;
  lift.v = v * dir;
  lift.over = ride > 1 ? y - 1 : 0;
  return Math.max(1, ticks);
}

function liftsTick(s: State) {
  if (s.tick % 10) return;
  syncDrains(s, s.buildings.filter((b) => b.kind === "Abfluss" && b.built && !b.pack).map((b) => ({ id: b.id, at: at(s, b.x, b.y) })));
  const drives = s.buildings.filter((b) => isLift(b.kind) && b.built && !b.pack);
  if (!drives.length && !s.elevators?.some((e) => e.building)) return;
  const lifts = (s.elevators ??= []);
  for (let k = lifts.length - 1; k >= 0; k--) if (lifts[k].building && !drives.some((b) => b.id === lifts[k].building)) lifts.splice(k, 1);
  for (const b of drives) {
    let bottom = b.y - 1;
    while (bottom + 1 < s.h && isOpen(s, at(s, b.x, bottom + 1))) bottom++;
    const lift = lifts.find((e) => e.building === b.id);
    // (A crystal one from before its cabin went as fast: ELEVATOR.beam.)
    if (lift) (lift.bottom = Math.max(bottom, Math.ceil(lift.cab))), b.kind === "Kristallaufzug" && (lift.beam = true);
    else lifts.push({ id: s.nextId++, at: at(s, b.x, b.y - 2), owner: b.owner, bottom, cab: b.y, rider: null, building: b.id, ...(b.kind === "Dampfaufzug" ? { fast: true as const } : b.kind === "Kristallaufzug" ? { beam: true as const } : {}) });
  }
}

/** The active computer clans play as the computer does (ai), on the computer seats' beat; a refused order is dropped. */
/**
 * The computer clans' AI (clan.ts: std_ai.tcl's tick every 5 s, staggered per clan): thieves, fights and raids at once;
 * its economy (the building and digging plan, ai()) every fourth tick, a few orders at a time, while it digs and builds
 * (Trigger_SecondContact's bIsDigging, bIsBuilding).
 */
/**
 * What a gnome learns of each skill for one of the game's gains (z_procs.tcl clan_exp_factor): its clan's factor (its
 * side's race), and outside the campaign all of it twice (multi_exp_factor: a game without the story manager, a
 * skirmish).
 */
function xpFactor(s: State, g: Gnome): Record<Skill, number> {
  const clan = CLAN_EXP[raceOf(s, g.owner)] ?? {};
  const m = s.versus ? VERSUS.xp : 1;
  return Object.fromEntries(SKILLS.map((k) => [k, (clan[k] ?? 1) * m])) as Record<Skill, number>;
}

function clanTick(s: State): Event[] {
  const ev: Event[] = [];
  s.clans.forEach((c, k) => {
    // (A clan without a computer, an eight seat map's owners 4..7 in a skirmish, only lives: versus.ts.)
    if (!c || c.controller === "none" || (s.tick + k * 11) % CLAN_AI.every) return;
    const seat = CLAN0 + k;
    const give = (cmd: Command) => {
      try {
        validate(s, seat, cmd);
        ev.push(...apply(s, seat, cmd));
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
      }
    };
    ev.push(
      ...clanAiTick(
        s,
        seat,
        (_, cmd) => give(cmd),
        () => {
          if (!c.active) return;
          for (let n = 0; n < 4; n++) {
            const cmds = ai(s, seat);
            if (!cmds.length) break;
            for (const cmd of cmds) give(cmd);
          }
          for (const cmd of clanDigOrders(s, seat)) give(cmd);
        },
      ),
    );
  });
  return ev;
}

// ---- the rest of the contract ---------------------------------------------------------------------------------

function create(setup: GameSetup): State {
  // The Introduction opens with Odin's two scenes on their own map (prologue.ts), where prepare brought it.
  if (setup.scenario === "intro" && setup.options?.prologue) return prologueBegin(setup);
  const s = newState(setup);
  // The Introduction (intro.ts): the surface's map with Charly alone, the elf's lessons at her trigger's place.
  if (s.scenario === "intro" || s.scenario.startsWith("intro:")) return introBegin(s, setup), fogTick(s), s;
  // A skirmish (versus.ts): its seats and their gnomes at the map's start points; no story.
  if (s.versus) return versusBegin(s), fogTick(s), s;
  // A sandbox (sandbox.ts): its world's start as its script leaves it; no story.
  if (s.sandbox) return sandboxBegin(s), fogTick(s), s;
  // A scene stages its own boxes (scenes.ts).
  if (!s.scenario.startsWith("scene:")) startBoxes(s), openingEnd(s);
  stageScene(s);
  if (s.scenario.startsWith("visit:")) visit(s, s.scenario.slice(6));
  if (s.scenario.startsWith("dug:")) dugCave(s, s.scenario.slice(4));
  if (s.scenario === "end" || s.scenario.startsWith("end:")) endScenario(s, s.scenario.slice(4));
  fogTick(s);
  return s;
}

/**
 * A look at one of the story's caves in the real jungle (scenario "visit:<cave>[:<column>[:<trigger>[:<events>]]]", for checking its cutscene
 * and its things; #play?quick&scenario=visit:urw_unq_einsiedler): the jungle grown down a shaft at once, the clan set
 * down on the cave's floor a few steps before its first trigger (else at its first open floor), the opening over.
 */
/** Orders one gnome of a group carries out alone. (A flag's rope is everyone's: each told gnome pulls, the more the
 * quicker; The owner 2026-12-03.) */
const ONE_DOES: readonly string[] = ["fell", "catch", "open", "mine", "convert", "switch", "pickup", "use"];

function visit(s: State, what: string) {
  const [name, col, by, happened] = what.split(":");
  let place = -1;
  // (Dug down to the cave's depth and no further, as a colony that found it would have: past a gate under it the map
  // would have moved on and the view would keep below the gate's marker, the cave out of sight (story.tcl
  // check_uebergang). A cave of the world under the gate lies deeper, visit:swf_unq_lore_001, the crystal world's deeper
  // still; Fenris's halls lie in the worlds above his own, lava_unq_fenris_001 with the jungle's first troll fortress.)
  const reached = (y: number) => s.level.stamps?.some((t) => t.name === name && y >= t.y - s.level.y0) ?? false;
  growDown(s, Number(col) || 265, 1500, reached);
  // (Fourth, the story's events that are over already: "visit:urw_unq_metalltor::oeffnen:Torwaechterin_befreit".)
  for (const e of happened ? happened.split(",") : []) {
    // ("has=<item>": the first gnome carries it, e.g. "Torwaechterin_befreit,has=Ring_Des_Lebens" for the gate's opening.)
    if (e.startsWith("has=")) {
      s.gnomes.find((g) => g.owner === 0)?.inv.push({ id: s.nextId++, kind: e.slice(4) as ItemKind });
      continue;
    }
    if (e.startsWith("wake=")) continue;
    // ("at=<x>.<y>": the clan stands on that tile of the level instead, e.g. at the lever outside the gatekeeper's cell.)
    if (e.startsWith("at=")) {
      const [px, py] = e.slice(3).split(".").map(Number);
      place = at(s, px, py);
      continue;
    }
    (s.story.events ??= []).push(e);
    if (e === "Torwaechterin_befreit") {
      s.story.actors = (s.story.actors ?? []).filter((a) => !(a.kind === "Torwaechterin" && !a.lower));
      for (const a of s.story.actors) if (a.kind === "Torwaechterin") a.lower = false;
    }
  }
  const st = s.level.stamps?.find((t) => t.name === name);
  if (!st) return;
  const piece = s.catalog?.pieces.find((p) => p.n === name);
  const x0 = st.x - s.level.x0;
  const y0 = st.y - s.level.y0;
  const w = piece?.w ?? 40;
  const h = piece?.h ?? 30;
  const inside = (i: number) => i % s.w >= x0 && i % s.w < x0 + w && Math.floor(i / s.w) >= y0 && Math.floor(i / s.w) < y0 + h;
  const floor = (i: number) => stand(s, i) && grounded(s, i);
  // (Beside the trigger named third, "visit:<cave>:<column>:<part of its kind>", when the cave has several.)
  const trigger = (by ? (s.story.triggers.find((t) => inside(t.at) && t.kind.endsWith(by)) ?? s.story.triggers.find((t) => inside(t.at) && t.kind.includes(by))) : undefined) ?? s.story.triggers.find((t) => inside(t.at));
  let spot = -1;
  if (trigger) for (const d of [8, -8, 7, -7, 6, -6, 9, -9, 5, -5, 4, -4]) if (spot < 0 && inside(trigger.at + d) && floor(trigger.at + d) && reach(s, trigger.at + d, 400).has(trigger.at)) spot = trigger.at + d;
  if (spot < 0) for (let i = y0 * s.w; i < (y0 + h) * s.w && spot < 0; i++) if (inside(i) && floor(i) && floor(i + 1) && floor(i + 2)) spot = i;
  if (place >= 0) {
    spot = place;
    // (A trolls' door on that very tile counts as broken down already: the clan came through it.)
    for (const d of s.doors ?? []) if (d.at === place && TROLL_DOORS.has(d.cls)) (d.open = true), (d.broken = true);
  }
  if (spot < 0) return;
  // ("wake=<kind>": that trigger of the cave woken, e.g. a Fenris interlude's, to look at its scene at once:
  // "visit:lava_unq_fenris_001::Fenris_43a:wake=Trigger_Fenris_43a".)
  for (const e of happened ? happened.split(",") : [])
    if (e.startsWith("wake=")) for (const t of s.story.triggers) if (t.kind === e.slice(5) && inside(t.at)) (t.awake = true), (t.next = 0);
  s.story.played.push("urw_3");
  // The music of the cave's world, as a start in that world sets it (SandboxUrw.tcl, CampaignMet.tcl, CampaignKris.tcl,
  // CampaignLava.tcl: `marker <its theme> <pos> 1000`, `changethemenow <its theme>`).
  const theme = WORLD_THEME[zoneName(s, y0)];
  if (theme) (s.story.primary = theme), addMarker(s, theme, x0 + w / 2, y0 + h / 2, 1000);
  s.story.triggers = s.story.triggers.filter((t) => t.kind !== "Trigger_Urw_006");
  for (const g of s.gnomes.filter((g) => g.owner === 0)) {
    g.at = spot;
    g.dx = 0.5;
    g.path = [];
    g.job = null;
  }
  fogRemover(s, x0 + w / 2, y0 + h / 2, w / 2 + 4, h / 2 + 4);
}

/**
 * A dug tunnel and cave below the start, for pictures of their walls and ceilings (scenario "dug:<depth>[:<size>]",
 * #play?quick&seed=1&scenario=dug:12:1; tools/probes/cavedig.ts): a shaft from the first gnome's feet down
 * <depth> tiles, a tunnel 24 wide off its foot and a cave of that size over the tunnel, all dug at once, as the
 * gnomes' digging leaves them (rock to a tunnel's depth, a cave's tiles to its back wall), the clan at the foot.
 */
function dugCave(s: State, what: string) {
  const [depth, size] = what.split(":").map(Number);
  const g0 = s.gnomes.find((g) => g.owner === 0);
  if (!g0) return;
  const [gx, gy] = xyOf(s, g0.at);
  const x = caveCol(s, gx);
  const y = caveRow(s, gy + (depth || 12));
  const open = (t: number, deep = false) => {
    if (s.tiles[t] === TILE.GRANITE) return;
    growthDug(s, 0, t);
    s.tiles[t] = TILE.OPEN;
    s.floor[t] = 8;
    if (deep && !s.deep.includes(t)) s.deep.push(t);
  };
  for (let yy = gy; yy <= y; yy++) for (const xx of [x, x + 1]) open(at(s, xx, yy));
  for (let yy = y - 1; yy <= y; yy++) for (let xx = x - 12; xx < x + 12; xx++) open(at(s, xx, yy));
  const lips = new Set(caveLips(s, size || 0, x + 6, y));
  for (const t of caveTiles(s, size || 0, x + 6, y) ?? []) if (!lips.has(t)) open(t, true);
  // Torches along the tunnel, as gnomes leave them (rules.ts torchTick), so the walls are lit.
  for (let xx = x - 10; xx < x + 12; xx += 5) s.torches.push(at(s, xx, y - 1));
  for (const g of s.gnomes.filter((g) => g.owner === 0)) (g.at = at(s, x + 2, y)), (g.dx = 0.5), (g.path = []), (g.job = null);
  fogRemover(s, x, y - 4, 20, 14);
}

/**
 * The clan comes down with its fireplace in a box (sequences/Urwald/urw_3.tcl: a gnome carries a Halbzeug_kiste and
 * puts it down at DropPos, the trigger's place + {-2.5 -0.5 -1}; the Feuerstelle is summoned there and packed): it
 * lies where the scene puts it, so the scene's own box and the game's are one (jungle3d castHide).
 * Every seat gets one; without the trigger (a generated level) it lies at the first gnome's feet.
 */
function startBoxes(s: State) {
  const trigger = s.story.triggers.find((t) => t.kind === "Trigger_Urw_006");
  s.players.forEach((_, seat) => {
    const g = s.gnomes.find((x) => x.owner === seat);
    let tile = g?.at ?? -1;
    let dx = 0.5;
    if (trigger) {
      const [tx, ty] = xyOf(s, trigger.at);
      const x = tx + OPENING_X - 2.5;
      const c = Math.floor(x);
      for (let y = Math.max(0, ty - 2); y < s.h && tile === (g?.at ?? -1); y++) if (inside(s, c, y) && stand(s, at(s, c, y))) (tile = at(s, c, y)), (dx = x - c);
    }
    if (tile < 0) return;
    const box = addBox(s, "Feuerstelle", seat, tile, dx);
    if (trigger) box.z = openingZ(trigger) - 1;
  });
}

/** Where the opening's trigger stands across its tile: at 41.34 across the start's tiles (corner grid, + 0.5). */
const OPENING_X = 0.83;
/** And how deep: the template's, else the scenes' own (view/index.ts: TriggerPos at 10.8). */
const openingZ = (t: { z?: number }) => t.z || 10.8;

/**
 * The opening's end (sequences/Urwald/urw_3.tcl, its `+` lines, which run even when the scene is skipped; The owner 11-09
 * 01:10 "starting camera and gnomes on the right side of the meadow, the 2 rings there"): the first seat's gnomes
 * stand at WiggleKicher1..5 (DropPos + {2 0 0}, {0 0 -3.4}, {-0.5 0 -3.4}, {1 0 4}, {-2 0 2}; DropPos the trigger's
 * place + {-2.5 -0.5 -1}), and the elf's two rings lie where she summoned them (`sq_object summon Ring_Der_Luft
 * Ring1Pos`, `Ring_Der_Erde Ring2Pos`: the trigger's place + {-4.9 -0.5 0} and {-4.0 -0.5 0}), the 2 of the 6.
 */
function openingEnd(s: State) {
  const trigger = s.story.triggers.find((t) => t.kind === "Trigger_Urw_006");
  if (!trigger) return;
  const [tx, ty] = xyOf(s, trigger.at);
  const X = tx + OPENING_X;
  const floorAt = (x: number) => {
    const c = Math.floor(x);
    for (let y = Math.max(0, ty - 2); y < Math.min(s.h, ty + 4); y++) if (inside(s, c, y) && stand(s, at(s, c, y)) && grounded(s, at(s, c, y))) return at(s, c, y);
    return -1;
  };
  const spots = [2, 0, -0.5, 1, -2].map((d) => X - 2.5 + d);
  s.gnomes.filter((g) => g.owner === 0).forEach((g, k) => {
    const x = spots[k % spots.length];
    const i = floorAt(x);
    if (i >= 0) (g.at = i), (g.dx = x - Math.floor(x)), (g.path = []);
  });
  for (const [kind, d] of [["Ring_Der_Luft", -4.9], ["Ring_Der_Erde", -4.0]] as const) {
    const i = floorAt(X + d);
    if (i >= 0) addItem(s, kind, i, X + d - Math.floor(X + d)).z = openingZ(trigger);
  }
}

/**
 * The story's triggers (Trigger_Urwald.tcl; the questlog from CampaignInit.tcl's newslist), for the first seat:
 *   Trigger_Urw_006       5 s in in the original, 1 s here, a gnome within 40 tiles: the elf brings the clan down (urw_3);
 *                         "Find the 6 rings". (The original's 5 s pass under its fade from the loading screen; ours has
 *                         none, so they were an empty camp to wait on: the owner 2026-11-13 23:44 "starts too slow".)
 *   Trigger_Gleipnir      15 minutes in: the elf tells of the Gleipnir (urw_6a).
 *   Trigger_FirstContact  a gnome within 2 tiles: the Peacers' camp (ErsterKontakt); "Free the gatekeeper".
 *   Trigger_SecondContact a gnome within 5 of the voodoo village: a whole village of them (ZweiterKontakt); the clan
 *                         digs and builds from then on (destroy_overload: `ai exec 1 {set bIsDigging 1; set bIsBuilding 1}`).
 *   Trigger_Einsiedler_1  a gnome within 5: the fog lifts round the hermit's room for a while (remove_fow: a FogRemover
 *                         10 × 2 ten tiles left of it, 5 s) and he asks for six hamsters (urw_22); "Hamsters for the
 *                         Hermit" (the newslist's `new 020 QL_Bring_Hamsters`).
 *   Trigger_Einsiedler_2  every 3 s, a gnome within 3: the hamsters the gnomes within 5 carry are his, up to what he
 *                         still wants (check_activation): more wanted, urw_23a; all six, urw_23b, his map (Karte) into the
 *                         gnome's inventory, the quest fulfilled (`ful 020`) and Einsiedler_Karte_erhalten set.
 */
const STORY: Record<TriggerKind, { after: number; range: number; seq: string; quest: string | null }> = {
  Trigger_Urw_006: { after: 1, range: 40, seq: "urw_3", quest: "QL_Find_Six_Rings" },
  Trigger_Gleipnir: { after: 900, range: 400, seq: "urw_6a", quest: null },
  Trigger_FirstContact: { after: 1, range: 2, seq: "ErsterKontakt", quest: "QL_Free_Gatekeeper" },
  Trigger_SecondContact: { after: 1, range: 5, seq: "ZweiterKontakt", quest: null },
  // Trigger_Schwefel.tcl Trigger_Swf_095: a gnome within 13 of the Knockers' guard house (swf_unq_knk_004_b).
  Trigger_Swf_095: { after: 1, range: 13, seq: "swf_095", quest: null },
  // Trigger_Schwefel.tcl Trigger_Swf_118: the Knockers' coal (swf_unq_lore_001), looked at from 5 s on; a gnome
  // within 5 that goes for it is told off once (swf_118), a second time makes the clan an enemy.
  Trigger_Swf_118: { after: 5, range: 5, seq: "swf_118", quest: null },
  // Trigger_Schwefel.tcl Trigger_swf_unq_drache_maschine: a gnome within 8 of the ship's machine (swf_unq_tit_bug);
  // swf_090b makes the ship's pump the player's.
  Trigger_swf_unq_drache_maschine: { after: 1, range: 8, seq: "swf_090b", quest: null },
  // Trigger_Swf_unq_titanic_pumpe: made at the pump when it is started; a gnome within 10 sees it run.
  Trigger_Swf_unq_titanic_pumpe: { after: 1, range: 10, seq: "Swf_Unq_Tit_PumpeD", quest: null },
  // The metal world's own (metal.ts metalTrigger has what each checks and does; Trigger_Schwefel.tcl's timers and scenes).
  // Past the metal gate (urw_unq_metalltor): a gnome within 7 smells the sulphur (Urw_045).
  Trigger_urw_unq_schwefel: { after: 1, range: 7, seq: "Urw_045", quest: null },
  Trigger_swf_131_exkrake: { after: 1, range: 8, seq: "swf_131", quest: null },
  Trigger_swf_unq_drache_schlafen: { after: 1, range: 3, seq: "swf_092", quest: null },
  Trigger_swf_unq_drache_auftrag: { after: 20, range: 5, seq: "swf_085", quest: null },
  Trigger_swf_unq_drache_graben: { after: 1, range: 20, seq: "swf_090", quest: null },
  Trigger_Swf_073: { after: 20, range: 5, seq: "swf_073", quest: null },
  Trigger_swf_unq_Pumpitup: { after: 1, range: 7, seq: "swf_068", quest: null },
  // (The original's range is 0.1: the gnome stands on it.)
  Trigger_Swf_065: { after: 1, range: 1, seq: "swf_065", quest: null },
  Trigger_Swf_116: { after: 1, range: 8, seq: "swf_116", quest: null },
  Trigger_swf_unq_eierbecher: { after: 1, range: 5, seq: "swf_050", quest: null },
  Trigger_Swf_unq_bruecke: { after: 1, range: 7, seq: "swf_701", quest: null },
  // The crystal world's (crystal.ts crystalTrigger has what each checks and does; Trigger_Crystal.tcl).
  Trigger_Crystal_Burg_entdeckt: { after: 1, range: 5, seq: "kri_135", quest: null },
  Trigger_Crystal_Bilderraetsel: { after: 1, range: 30, seq: "kri_137", quest: null },
  Trigger_Crystal_Lorelei_Entfuehrung: { after: 1, range: 4, seq: "kri_140", quest: null },
  Trigger_fog_remover_brains: { after: 1, range: 6, seq: "", quest: null },
  Trigger_Brains_139_Betreten: { after: 1, range: 10.5, seq: "Brains_139_Betreten", quest: null },
  Trigger_Crystal_Brains_Erfindung: { after: 1, range: 7, seq: "brains_erfindung_a_145", quest: null },
  // The lava world's (lavastory.ts lavaTrigger has what each checks and does; Trigger_Lava.tcl).
  Trigger_Lava_170: { after: 1, range: 8, seq: "lav_170", quest: null },
  Trigger_Lava_175_220_Drachenbaby: { after: 1, range: 5, seq: "lav_175", quest: null },
  Trigger_Lava_175c: { after: 20, range: 3, seq: "lav_175c", quest: null },
  Trigger_lav_177: { after: 1, range: 4, seq: "lav_177", quest: null },
  Trigger_lav_183: { after: 1, range: 3, seq: "lav_183", quest: null },
  Trigger_Lava_250: { after: 1, range: 6, seq: "lav_250", quest: null },
  Trigger_Lava_300_Feuerring: { after: 1, range: 10, seq: "lav_300", quest: null },
  Trigger_Fog_Remover_Kathedrale: { after: 1, range: 6, seq: "", quest: null },
  // The end's (finale.ts finaleTrigger: each plays its scene a while after it was made; Trigger_Urwald.tcl,
  // Trigger_Lava.tcl, Trigger_Schwefel.tcl).
  Trigger_Riesenelfe_460a: { after: 0, range: 0, seq: "riesenelfe_460a", quest: null },
  Trigger_Extro_470: { after: 0, range: 0, seq: "extro_470", quest: null },
  Trigger_Walhalla: { after: 0, range: 0, seq: "unq_ende", quest: null },
  Trigger_Abspann: { after: 0, range: 0, seq: "st019_end_2", quest: null },
  // The place of death's (finale.ts gameOverTrigger: a second after it is made, a gnome within 6).
  Trigger_GameOver: { after: 0, range: 0, seq: "gameover", quest: null },
  // Fenris's interludes (interludes.ts interludeTrigger: asleep until the story wakes them, then their figure within 10).
  Trigger_Fenris_43a: { after: 1, range: 0, seq: "fenris_43a", quest: null },
  Trigger_Fenris_131a: { after: 1, range: 0, seq: "fenris_131a", quest: null },
  Trigger_Fenris_135a: { after: 1, range: 0, seq: "fenris_135a", quest: null },
  Trigger_Fenris_144a: { after: 1, range: 0, seq: "fenris_144a", quest: null },
  Trigger_Einsiedler_1: { after: 1, range: 5, seq: "urw_22", quest: "QL_Bring_Hamsters" },
  Trigger_Einsiedler_2: { after: 1, range: 3, seq: "urw_23a", quest: null },
  Trigger_urw_unq_troll_005_Betreten: { after: 1, range: 3, seq: "troll_005_Karte_n_erhalten", quest: null },
  Trigger_urw_unq_troll_005_Befreien: { after: 1, range: 0, seq: "Urw_025", quest: null },
  Trigger_RingCheck: { after: 1, range: 0, seq: "", quest: null },
  Trigger_urw_unq_metalltor_oeffnen: { after: 1, range: 5, seq: "Urw_040_a", quest: null },
  Trigger_Urw_unq_feen_Start: { after: 1, range: 3, seq: "clip_008", quest: "QL_Save_the_Fairys" },
  Trigger_Urw_unq_feen_Tuer: { after: 1, range: 0, seq: "clip_009", quest: null },
  Trigger_Urw_unq_feen_End: { after: 1.5, range: 5, seq: "clip_010", quest: null },
  Trigger_wusch: { after: 1, range: 2, seq: "wusch", quest: null },
  Trigger_wusch2: { after: 1, range: 0, seq: "wusch2", quest: null },
};

/** A trigger's own place (the rules' tiles): where in its tile the template has it, half a row over its row's foot. */
const placeOfTrigger = (s: State, t: State["story"]["triggers"][number]): [number, number] => [(t.at % s.w) + (t.dx ?? 0.5), Math.floor(t.at / s.w) + 0.5];
/** The nearest of the templates' named places of a class within `range` of a place (`obj_query -class <cls> -range r
 * -limit 1`; no range: anywhere). */
const nearestInfo = (s: State, cls: string, x: number, y: number, range = Infinity) =>
  (s.story.infos ?? []).filter((i) => i.cls === cls && Math.hypot(i.x - x, i.y - y) <= range).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];

/**
 * urw_6a's `+reset_map 23 23 70 70` after its tale: the cave paintings far left in the stone (Campaign.tcl: their
 * template at temppos {30 23}) were the tale's stage only. Once the scene is over (seen, skipped or gone by itself: a
 * `+` line runs either way) the box round them is wiped (resetMap): the place of the tale is never found.
 */
function paintingsWiped(s: State) {
  const st = s.level.stamps?.find((x) => x.name === PAINTING.name);
  if (st) (s.story.wipes ??= []).push({ seq: "urw_6a", x0: st.x - 7, y0: st.y, x1: st.x + 40, y1: st.y + 47 });
}

/**
 * reset_map over a box of the world's tiles, ends included (the engine; engine-re.md "Cutscene effects"):
 * everything in it gone (things, creatures, buildings, the story's places and fog removers, the marks on it), its tiles
 * blank rock nobody can dig (the engine's material 0, stone), every side's fog over it black again. (The colony's
 * gnomes are left where they are: the only box wiped mid-game is rock far from any of them.)
 */
function resetMap(s: State, wx0: number, wy0: number, wx1: number, wy1: number) {
  const [bx0, bx1, by0, by1] = [wx0 - s.level.x0, wx1 - s.level.x0, wy0 - s.level.y0, wy1 - s.level.y0];
  // (The tiles of the box on the map; a thing in the box past the map's edge goes too: a remover put up off its edge.)
  const [x0, x1, y0, y1] = [Math.max(0, bx0), Math.min(s.w - 1, bx1), Math.max(0, by0), Math.min(s.h - 1, by1)];
  if (x0 > x1 || y0 > y1) return;
  const inBox = (x: number, y: number) => x >= bx0 && x < bx1 + 1 && y >= by0 && y < by1 + 1;
  const inTile = (t: number) => inBox(t % s.w, Math.floor(t / s.w));
  const keep = <T extends { at: number }>(list: T[]) => list.filter((o) => !inTile(o.at));
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const t = y * s.w + x;
      s.tiles[t] = TILE.GRANITE;
      s.floor[t] = 8;
      for (const k of ["wild", "flat", "tight", "depth", "packed"] as const) if (s[k]) delete s[k]![t];
    }
  s.deep = s.deep.filter((t) => !inTile(t));
  s.ladders = s.ladders.filter((t) => !inTile(t));
  s.torches = s.torches.filter((t) => !inTile(t));
  s.items = keep(s.items);
  s.mushrooms = keep(s.mushrooms);
  s.creatures = keep(s.creatures);
  s.barrels = keep(s.barrels);
  s.buildings = s.buildings.filter((b) => !inBox(b.x, b.y));
  if (s.boulders) s.boulders = keep(s.boulders);
  if (s.switches) s.switches = keep(s.switches);
  if (s.doors) s.doors = keep(s.doors);
  if (s.elevators) s.elevators = keep(s.elevators);
  if (s.water) s.water.sources = keep(s.water.sources);
  if (s.scenery) s.scenery = s.scenery.filter(([l, r, t, b]) => r <= x0 || l >= x1 + 1 || b <= y0 || t >= y1 + 1);
  const st = s.story;
  st.triggers = keep(st.triggers);
  if (st.waiting) st.waiting = keep(st.waiting);
  if (st.actors) st.actors = keep(st.actors);
  for (const k of ["infos", "fairies", "vents", "lifts", "fog"] as const) if (st[k]) (st[k] as { x: number; y: number }[]) = (st[k] as { x: number; y: number }[]).filter((o) => !inBox(o.x, o.y));
  for (const pl of [...s.players, ...s.clans]) {
    pl.marks = pl.marks.filter((t) => !inTile(t));
    if (pl.caves) pl.caves = pl.caves.filter((t) => !inTile(t));
    if (pl.memo) pl.memo = { items: keep(pl.memo.items), mushrooms: keep(pl.memo.mushrooms) };
    if (pl.fog) for (let y = y0; y <= y1; y++) pl.fog.fill(0, y * s.w + x0, y * s.w + x1 + 1);
  }
}

/** Trigger_wusch2 (its callback: isunderwater at it): the water reached it, the fog lifts round it and 4 to the right. */
function wusch2(s: State, t: State["story"]["triggers"][number], tx: number, ty: number): Event[] {
  t.next = s.tick + TICKS_PER_S;
  if (!underwater(s, tx + 0.5, ty + 0.5)) return [];
  s.story.triggers = s.story.triggers.filter((x) => x !== t);
  storyFog(s, "Trigger_wusch2", ...placeOfTrigger(s, t));
  // The treasure room's door opens for good (wusch2.tcl: `obj_query 0 -class Tuer_kaserne -owner 6 -limit 1`,
  // `oeffnen ... -1`): the cave's own, the one nearest the trigger.
  const door = (s.doors ?? []).filter((d) => d.cls === "Tuer_kaserne" && !d.open).sort((a, b) => Math.abs((a.at % s.w) - tx) + Math.abs(Math.floor(a.at / s.w) - ty) - Math.abs((b.at % s.w) - tx) - Math.abs(Math.floor(b.at / s.w) - ty))[0];
  if (door && Math.abs((door.at % s.w) - tx) + Math.abs(Math.floor(door.at / s.w) - ty) <= 12) openDoor(s, door, -1, tx + 0.5);
  s.story.played.push("wusch2");
  return [{ e: "story", seq: "wusch2", quest: null, seat: 0, uses: ["story:wusch"] }];
}

/**
 * Trigger_Urw_unq_feen_Tuer (check_switcher_state_and_water_state, every second): the fairies' button (SFeen_Schalter,
 * within 5) pressed lifts the fog below (remove_fow) once a press (sequence_ran, cleared when it is off again). With
 * the water able to run (CheckBuddel: the spot at the Info_Pos_Spinne within 100 dug, its hmap under 15) it tells it
 * (clip_009), and the trigger is gone after (destroy_overload: `destroy 1`); with the water held, no scene (AnimTest,
 * no such sequence) and it waits for the next press (create_trigger).
 */
function fairyDoor(s: State, t: State["story"]["triggers"][number], tx: number, ty: number): Event[] {
  t.next = s.tick + TICKS_PER_S;
  const button = s.switches?.find((w) => {
    const [x, y] = xyOf(s, w.at);
    return w.name === "SFeen_Schalter" && Math.hypot(x - tx, y - ty) <= 5;
  });
  if (!button?.on) return (t.ran = false), [];
  if (t.ran) return [];
  t.ran = true;
  const [px, py] = placeOfTrigger(s, t);
  storyFog(s, "Trigger_Urw_unq_feen_Tuer", px, py);
  const spot = nearestInfo(s, "Info_Pos_Spinne", px, py, 100);
  if (!spot || s.tiles[at(s, Math.floor(spot.x), Math.floor(spot.y - 0.01))] !== TILE.OPEN) return [];
  s.story.triggers = s.story.triggers.filter((x) => x !== t);
  s.story.played.push("clip_009");
  return [{ e: "story", seq: "clip_009", quest: null, gnome: button.by, seat: 0, uses: ["story:clip_008"] }];
}

/**
 * Trigger_Urw_unq_feen_End (CheckWasser, every second): a gnome by the fairies' tree while their pipe's spring
 * (WasserTrans out, within 20) has given more than 35 of its 85 (get_fsource -volume ≤ 50): the fog over the cave lifts
 * (remove_fow), the tree is saved (clip_010), the quest fulfilled, the fairies' sword lies there (summon Schwert_2 PartPos).
 */
function fairyEnd(s: State, t: State["story"]["triggers"][number], tx: number, ty: number, stepper: Gnome): Event[] {
  t.next = s.tick + TICKS_PER_S;
  const out = s.water?.sources.find((src) => {
    const [x, y] = xyOf(s, src.at);
    return src.trans === "out" && Math.hypot(x - tx, y - ty) <= 20;
  });
  if (!out || (out.volume ?? 0) > 50) return [];
  s.story.triggers = s.story.triggers.filter((x) => x !== t);
  storyFog(s, "Trigger_Urw_unq_feen_End", ...placeOfTrigger(s, t));
  s.story.played.push("clip_010");
  (s.story.done ??= []).push("QL_Save_the_Fairys");
  addItem(s, "Schwert_2", t.at, 0.5);
  return [{ e: "story", seq: "clip_010", quest: null, done: "QL_Save_the_Fairys", gnome: stepper.id, seat: 0, uses: ["story:clip_008"] }];
}

/**
 * Trigger_urw_unq_troll_005_Befreien: the lever of her cell pulled (T005_SchalterTorwaechterin on; Betreten armed it),
 * the gatekeeper is free (Urw_025, or Urw_025b with the ring of life found): the gatekeeper's quest fulfilled, the
 * ring's (unless found) and the gate's given, the hermit's struck (the newslist's ful 007, new 025, new 026, del 020);
 * she leaves her cell (Urw_025: destroy) and the one waiting at the gate shows (untereTW).
 */
function freeGatekeeper(s: State, t: State["story"]["triggers"][number]): Event[] {
  t.next = s.tick + 10;
  const events = (s.story.events ??= []);
  const lever = s.switches?.find((x) => x.name === "T005_SchalterTorwaechterin");
  if (!events.includes("Trollburg_entdeckt") || !lever?.on) return [];
  s.story.triggers = s.story.triggers.filter((x) => x !== t);
  const ring = events.includes("Ring_Der_Natur_erhalten");
  const seq = ring ? "Urw_025b" : "Urw_025";
  s.story.played.push(seq);
  (s.story.done ??= []).push("QL_Free_Gatekeeper");
  s.story.quests = s.story.quests.filter((q) => q !== "QL_Bring_Hamsters");
  const quests = [...(ring ? [] : ["QL_Find_Ring_of_Life"]), "QL_Open_Gate"];
  s.story.quests.push(...quests);
  events.push("Torwaechterin_befreit");
  s.story.actors = (s.story.actors ?? []).filter((a) => !(a.kind === "Torwaechterin" && !a.lower));
  for (const a of s.story.actors) if (a.kind === "Torwaechterin") a.lower = false;
  return [{ e: "story", seq, quest: quests[0], quests, done: "QL_Free_Gatekeeper", gnome: lever.by, at: t.at, seat: 0, uses: ["story:Urw_025"] }];
}

/** Trigger_RingCheck (check_ring, every 3 s): the ring of life out of its chest, it is found (the newslist's ful 025). */
function ringCheck(s: State, t: State["story"]["triggers"][number], tx: number, ty: number): Event[] {
  t.next = s.tick + 3 * TICKS_PER_S;
  const chest = s.barrels.find((b) => {
    const [x, y] = xyOf(s, b.at);
    return b.kind === "Schatzkiste" && Math.hypot(x - tx, y - ty) <= 4;
  });
  if (chest?.contents.some((c) => c.kind === "Ring_Des_Lebens")) return [];
  s.story.triggers = s.story.triggers.filter((x) => x !== t);
  // The chest was taken away: no story then (Die Kiste ... wurde gestohlen: del this).
  if (!chest) return [];
  (s.story.events ??= []).push("Ring_Der_Natur_erhalten", "Ring_Des_Lebens_Gefunden");
  // (activate_the_other: Fenris hears of it in his throne room, fenris_43a.)
  wakeInterlude(s, "Trigger_Fenris_43a", tx, ty);
  if (!s.story.quests.includes("QL_Find_Ring_of_Life")) return [];
  (s.story.done ??= []).push("QL_Find_Ring_of_Life");
  return [{ e: "quest", done: "QL_Find_Ring_of_Life", seat: 0, uses: ["story:RingCheck"] }];
}

/**
 * Trigger_urw_unq_metalltor_oeffnen (start_seq, every 3 s): with the gatekeeper freed and a gnome near the gate, the ring
 * of life with a gnome within 6 opens it (Urw_040_b: the gate's quest fulfilled, "Move through the gate quickly"
 * given); without the ring she asks for it, once (Urw_040_a).
 */
function metalGate(s: State, t: State["story"]["triggers"][number], tx: number, ty: number, stepper: Gnome): Event[] {
  t.next = s.tick + 3 * TICKS_PER_S;
  if (!(s.story.events ?? []).includes("Torwaechterin_befreit")) return [];
  const ring = s.gnomes.find((g) => {
    const [x, y] = xyOf(s, g.at);
    return g.owner === 0 && Math.hypot(x - tx, y - ty) <= 6 && g.inv.some((h) => h.kind === "Ring_Des_Lebens");
  });
  if (!ring) {
    if (s.story.played.includes("Urw_040_a")) return [];
    s.story.played.push("Urw_040_a");
    return [{ e: "story", seq: "Urw_040_a", quest: null, gnome: stepper.id, seat: 0, uses: ["story:Urw_040"] }];
  }
  s.story.triggers = s.story.triggers.filter((x) => x !== t);
  s.story.played.push("Urw_040_b");
  if (s.story.gate) s.story.gate.open = true;
  (s.story.done ??= []).push("QL_Open_Gate");
  s.story.quests.push("QL_Gate_Closing");
  (s.story.events ??= []).push("MetallTor_geoeffnet");
  s.story.move = { until: s.tick + PASSAGE.time * TICKS_PER_S, warned: 0 };
  return [{ e: "story", seq: "Urw_040_b", quest: "QL_Gate_Closing", done: "QL_Open_Gate", gnome: ring.id, seat: 0, minutes: minutesLeft(s), uses: ["story:Urw_040"] }];
}

/**
 * The way out of the jungle (story.tcl newsticker_spec "Ueber_0": 2400 s from the gate's opening; check_uebergang with
 * 600 and 300: the elf's warnings Trigger_urw_8100_elfe_warnt_a / _8101_b, then event Uebergang_Urw_Met and
 * Trigger_urw_040_c). The rows a gnome counts as still above: down to one under the marker Info_Pos_Uebergang_UM_1.
 */
/**
 * The moves from world to world (story.tcl check_uebergang, called with each world's markers, warnings and end): the
 * time from the opening (newsticker_spec Ueber_0 2400 s, Ueber_1 1800, Ueber_2 1200), the two markers (above / below),
 * the elf's warnings at 600 and 300 s left, the event set when the clan is through, the scene that closes the way
 * behind it (Trigger_urw_040_c, Trigger_swf_704_Bruecke_Einsturz, Trigger_Crystal_160_Hol_Einsturz) and what comes
 * along of what lies about: on every move the same (check_uebergang: `obj_query -class { Ring_Des_Lebens
 * Ring_Des_Wassers Ring_Des_Feuers Ring_Der_Luft Ring_Der_Erde Ring_Der_Magie Drachenbaby Drachen_Ei }`), so a ring
 * found in one world and left lying reaches the anvil all the same (ours carried only the rings each world had
 * found by then, and never the two of the start).
 */
const CARRIED: readonly ItemKind[] = ["Ring_Des_Lebens", "Ring_Des_Wassers", "Ring_Des_Feuers", "Ring_Der_Luft", "Ring_Der_Erde", "Ring_Der_Magie", "Drachen_Ei"];
const MOVES = {
  Metall: { time: 2400, from: "Info_Pos_Uebergang_UM_1", to: "Info_Pos_Uebergang_UM_2", seqs: ["urw_8100", "urw_8101"], event: "Uebergang_Urw_Met", end: "urw_040_c", uses: "story:urw_040_c", zones: 0 },
  Kristall: { time: 1800, from: "Info_Pos_Uebergang_MK_1", to: "Info_Pos_Uebergang_MK_2", seqs: ["swf_8102", "swf_8103"], event: "Uebergang_Met_Kris", end: "swf_704", uses: "story:swf_703", zones: 1 },
  Lava: { time: 1200, from: "Info_Pos_Uebergang_KL_1", to: "Info_Pos_Uebergang_KL_2", seqs: ["kri_8104", "kri_8105"], event: "Uebergang_Kris_Lava", end: "kri_160", uses: "story:kri_160", zones: 2 },
};
const PASSAGE = { time: MOVES.Metall.time, /* urw_040_c lasts about a minute */ scene: 70, warn: [600, 300] };
const minutesLeft = (s: State) => 1 + Math.floor(((s.story.move?.until ?? s.tick) - s.tick) / TICKS_PER_S / 60);

function passage(s: State): Event[] {
  // Through the lava world's dimension gate the colony comes out before the giant elf's castle, where the owner's files
  // have the end (finale.ts; story.tcl newsticker_spec Ueber_3); from there the end goes its own way.
  if (s.story.finale) return [];
  if (s.story.leftLava && s.tick >= s.story.leftLava && !s.winners && hasEnd(s)) return finaleBegin(s);
  // Beyond each way lies the next world: with its pieces at hand (the catalog's zones) the game goes on there as the
  // original's does; without them the chapter ends there, won.
  const zones = s.catalog?.zones?.length ?? 0;
  for (const [left, need] of [[s.story.left, 1], [s.story.leftMetal, 2], [s.story.leftCrystal, 3], [s.story.leftLava, 4]] as const)
    if (left && s.tick >= left && !s.winners && zones < need) {
      s.winners = [0];
      return [{ e: "won", winners: [0] }];
    }
  const m = s.story.move;
  if (!m || s.tick % (3 * TICKS_PER_S)) return [];
  const M = MOVES[m.to ?? "Metall"];
  const second = m.to === "Kristall";
  const third = m.to === "Lava";
  const from = s.story.infos?.find((i) => i.cls === M.from);
  const to = s.story.infos?.find((i) => i.cls === M.to);
  if (!from || !to) return [];
  const row = Math.floor(from.y);
  const rowOf = (tile: number) => Math.floor(tile / s.w);
  const mine = s.gnomes.filter((g) => g.owner === 0);
  const behind = mine.filter((g) => rowOf(g.at) <= row + 1);
  const left = (m.until - s.tick) / TICKS_PER_S;
  if (behind.length && left > 0) {
    // The elf warns where the colony's topmost gnome is (Warning_Seq), with the minutes left in the newsticker.
    if (m.warned >= PASSAGE.warn.length || left > PASSAGE.warn[m.warned]) return [];
    const top = behind.reduce((a, g) => (rowOf(g.at) < rowOf(a.at) ? g : a));
    const seq = M.seqs[m.warned++];
    s.story.played.push(seq);
    return [{ e: "story", seq, quest: null, gnome: top.id, at: top.at, seat: 0, minutes: minutesLeft(s), uses: [M.uses] }];
  }
  // Everybody is through, or the time is up: who is still above is taken along, what stays behind is lost.
  delete s.story.move;
  (s.story.events ??= []).push(M.event);
  // The map moves on with the clan (story.tcl check_uebergang: `map move`), so the next world has the whole map under it.
  mapMoved(s, row);
  // Energy is the players' from here on (state.ts LATER): what every side knows from the start, they know now too.
  if (!m.to) knowPreinvented(s);
  const beyond = at(s, Math.floor(to.x), Math.floor(to.y));
  for (const g of behind) {
    stop(s, g);
    g.at = beyond;
    g.dx = 0.5;
  }
  // The colony's own buildings: above the marker's row gone, on it packed and brought along as boxes.
  const boxes = new Set<number>();
  for (const b of s.buildings.filter((b) => b.owner === 0 && b.y <= row)) {
    if (b.y < row) {
      s.buildings = s.buildings.filter((x) => x !== b);
      for (const g of s.gnomes) if (jobBuilding(g.job) === b.id) stop(s, g);
    } else
      for (const e of packUp(s, b))
        if (e.e === "packed") {
          boxes.add(e.item);
          s.items.find((i) => i.id === e.item)!.at = beyond;
        }
  }
  // What lies about up there: the rings come along, the rest is left behind.
  s.items = s.items.filter((i) => {
    if (boxes.has(i.id) || rowOf(i.at) > row + 1) return true;
    if (CARRIED.includes(i.kind)) return (i.at = beyond), delete i.store, delete i.slot, true;
    return false;
  });
  // The dragon baby comes along with its clan (it follows them in the original; ours is moved as a gnome is).
  for (const c of s.creatures) if (c.kind === "Drachenbaby" && rowOf(c.at) <= row + 1) (c.at = beyond), (c.dx = 0.5), (c.path = []);
  if (second || third) {
    // The way closes behind them: the bridge falls (swf_704: the clip einsturz, set_destroyed); the siren's cave caves
    // in and the crystal gate is sealed (kri_160: kris_tor.versperrt, set_closed), its fog lifted a while
    // (Trigger_Crystal_160_Hol_Einsturz run_it; check_uebergang makes it at the upper marker).
    if (second) setBridge(s, false);
    else crystalSealed(s), storyFog(s, "Trigger_Crystal_160_Hol_Einsturz", from.x, from.y);
    s.story.played.push(M.end);
    if (second) s.story.leftMetal = s.tick + PASSAGE.scene * TICKS_PER_S;
    else s.story.leftCrystal = s.tick + PASSAGE.scene * TICKS_PER_S;
    return [{ e: "story", seq: M.end, quest: null, ...(mine[0] ? { gnome: mine[0].id } : {}), at: at(s, Math.floor(from.x), row), seat: 0, uses: [M.uses] }];
  }
  if (s.story.gate) s.story.gate.open = false;
  s.story.quests = s.story.quests.filter((q) => q !== "QL_Gate_Closing");
  (s.story.done ??= []).push("QL_Gate_Closing");
  s.story.played.push("urw_040_c");
  s.story.left = s.tick + PASSAGE.scene * TICKS_PER_S;
  return [{ e: "story", seq: "urw_040_c", quest: null, done: "QL_Gate_Closing", ...(mine[0] ? { gnome: mine[0].id } : {}), at: at(s, Math.floor(from.x), row), seat: 0, uses: ["story:urw_040_c"] }];
}

/** Trigger_Einsiedler_2 (check_activation, destroy_overload): the hamsters near gnomes carry go to the hermit. */
function hermit(s: State, t: State["story"]["triggers"][number], tx: number, ty: number): Event[] {
  t.next = s.tick + 3 * TICKS_PER_S;
  let want = (s.story.hamsters ??= 6);
  let first: Gnome | null = null;
  for (const g of s.gnomes) {
    if (g.owner !== 0 || want <= 0) continue;
    const [x, y] = xyOf(s, g.at);
    if (Math.hypot(x - tx, y - ty) > 5) continue;
    const before = g.inv.length;
    g.inv = g.inv.filter((it) => !(it.kind === "Hamster" && want > 0 && want--));
    if (g.inv.length !== before) first ??= g;
  }
  if (!first) return [];
  s.story.hamsters = want;
  if (want > 0) {
    s.story.played.push("urw_23a");
    return [{ e: "story", seq: "urw_23a", quest: null, gnome: first.id, seat: 0, uses: ["story:urw_22"] }];
  }
  // All six: his map for the gnome (`new Karte`, change_owner 0, inv_add), the quest done, the trigger gone.
  s.story.triggers = s.story.triggers.filter((x) => x !== t);
  s.story.played.push("urw_23b");
  (s.story.done ??= []).push("QL_Bring_Hamsters");
  (s.story.events ??= []).push("Einsiedler_Karte_erhalten");
  if (first.inv.length < invSlots(first.inv)) first.inv.push({ id: s.nextId++, kind: "Karte" });
  else addItem(s, "Karte", first.at, first.dx);
  return [{ e: "story", seq: "urw_23b", quest: null, done: "QL_Bring_Hamsters", gnome: first.id, seat: 0, uses: ["story:urw_22"] }];
}

function storyTick(s: State): Event[] {
  if (s.tick % 5) return [];
  // A scene's wipe once the scene is over (paintingsWiped).
  for (const w of s.story.wipes ?? [])
    if (!sceneOn(s, w.seq)) {
      s.story.wipes = s.story.wipes!.filter((x) => x !== w);
      resetMap(s, w.x0, w.y0, w.x1, w.y1);
    }
  if (!s.story.triggers.length || s.players[0]?.controller !== "human") return [];
  const ev: Event[] = [];
  for (const t of [...s.story.triggers]) {
    const told = ev.length;
    storyTrigger(s, t, ev);
    // Where it happened: the scene's TriggerPos.
    for (const e of ev.slice(told)) if (e.e === "story" && e.at === undefined) e.at = t.at;
  }
  return ev;
}

/** Every two minutes a store notes what lies about (evt_timer_search): only what it noted is taken in later. */
function storeLook(s: State) {
  if (s.tick % STORE.look) return;
  for (const it of s.items) if (it.store !== undefined && !storeOf(s, it)) delete it.store, delete it.slot;
  for (const b of s.buildings) {
    if (b.kind !== "Lager" || !b.built || b.pack) continue;
    b.lain = s.items.filter((it) => storable(s, b, it)).map((it) => it.id);
  }
}

/**
 * The squash traps (fallen.tcl, TRAP): a built trap risen and reloaded drops on a monster (or an enemy gnome) right
 * under it: its blow (0.35), the victim trapped 3 s (get_trapped splat); it rises 3 s after, drops again 5 s after.
 */
function trapTick(s: State): Event[] {
  if (s.tick % TRAP.look) return [];
  const ev: Event[] = [];
  for (const b of s.buildings) {
    if (b.kind !== "Plattmachfalle" || !b.built || b.pack) continue;
    if (s.tick - (b.snap ?? -TRAP.reload) < TRAP.reload) continue;
    const i = b.y * s.w + b.x;
    const c = s.creatures.find((x) => x.at === i && x.hp > 0 && TRAP.kinds.includes(x.kind) && !x.trapped);
    // (Not an invisible one: fallen.tcl's obj_query has no -cloaked 1.)
    const g = c ? undefined : s.gnomes.find((x) => x.at === i && x.hp > 0.01 && !x.baby && !x.trapped && !cloaked(s, x) && atWar(s, b.owner, x.owner));
    if (!c && !g) continue;
    b.snap = s.tick;
    ev.push({ e: "snapped", building: b.id });
    if (c) {
      // (Squashed before the blow tells: a spider squashed to death is its crystal shell at once, spinne.tcl trapped.)
      (c.trapped = { how: "splat", t: 0 }), (c.path = []);
      ev.push(...hurtCreature(s, c, TRAP.damage, 0));
    } else if (g) {
      wound(s, g, TRAP.damage);
      g.hit = 0;
      trapGnome(s, g, "splat");
    }
  }
  return ev;
}

/**
 * The Medusa traps (fallen.tcl SteinfalleMedusa, data.ts MEDUSA): a built one looks every 3 s for an enemy within 5 and,
 * while one is near, every 0.3 s for one right in front of it; that one is touched (0.05) and turned to stone (gnomes
 * 30 s, data.ts TRAPPED; a creature 30 s after its own turning), then the trap rests 3 s. One it turned is safe from it
 * while it stays in front of it.
 */
function medusaTick(s: State): Event[] {
  if (s.tick % MEDUSA.every) return [];
  const ev: Event[] = [];
  for (const b of s.buildings) {
    if (b.kind !== "SteinfalleMedusa" || !b.built || b.pack) continue;
    const [tx, ty] = [b.x + 0.5, b.y];
    // Its enemies (enemies_near, search_victim: -owner enemy; not an invisible gnome: no -cloaked 1), in a box round it.
    const foes = (dx: number, dy: number) => {
      const near = (x: number, y: number) => Math.abs(x - tx) <= dx && Math.abs(y - ty) <= dy;
      const out: { id: number; c?: Creature; g?: Gnome }[] = [];
      for (const c of s.creatures) if (c.hp > 0 && MEDUSA.kinds.includes(c.kind) && near((c.at % s.w) + 0.5, Math.floor(c.at / s.w))) out.push({ id: c.id, c });
      for (const g of s.gnomes) if (g.hp > 0.01 && !g.baby && !cloaked(s, g) && atWar(s, b.owner, g.owner) && near((g.at % s.w) + g.dx, Math.floor(g.at / s.w))) out.push({ id: g.id, g });
      return out;
    };
    if ((s.tick + b.id * MEDUSA.every) % MEDUSA.look < MEDUSA.every) b.armed = foes(MEDUSA.near, MEDUSA.near).length > 0 || undefined;
    if (!b.armed || s.tick - (b.snap ?? -MEDUSA.reload) < MEDUSA.reload) continue;
    const front = foes(MEDUSA.across, MEDUSA.up);
    b.victims = (b.victims ?? []).filter((id) => front.some((f) => f.id === id));
    const v = front.find((f) => !b.victims!.includes(f.id) && !(f.c ?? f.g)!.trapped);
    if (!v) continue;
    b.snap = s.tick;
    b.victims.push(v.id);
    ev.push({ e: "petrified", building: b.id, ...(v.g ? { gnome: v.id } : { creature: v.id }), uses: ["building:SteinfalleMedusa"] });
    if (v.c) {
      ev.push(...hurtCreature(s, v.c, MEDUSA.damage, 0));
      if (v.c.hp > 0) (v.c.trapped = { how: "petrify", t: 0 }), (v.c.path = []);
    } else if (v.g) {
      wound(s, v.g, MEDUSA.damage);
      v.g.hit = 0;
      trapGnome(s, v.g, "petrify");
    }
  }
  return ev;
}

/**
 * A dead gnome's cap is gone an hour after the death (muetzen.tcl Zipfelmuetze evt_timer_destruction: it floats up and
 * is deleted); one held then (an inventory, a gnome's hands, a workshop's material) is looked at again ten minutes on.
 */
function capsTick(s: State): Event[] {
  if (s.tick % TICKS_PER_S) return [];
  const later = (c: Cap | undefined) => {
    if (c?.until !== undefined && s.tick >= c.until) c.until = s.tick + CAP_LIFE.again;
  };
  for (const g of s.gnomes) {
    for (const h of g.inv) later(h.cap);
    later(g.what?.cap);
  }
  for (const b of s.buildings) b.caps?.forEach(later);
  const ev: Event[] = [];
  s.items = s.items.filter((it) => {
    const gone = it.kind === "Zipfelmuetze" && it.cap?.until !== undefined && s.tick >= it.cap.until;
    if (gone) ev.push({ e: "capGone", item: it.id, tile: it.at });
    return !gone;
  });
  return ev;
}

/**
 * Brought back at the temple (tempel.tcl Wiederbelebung, z_work_prod.tcl prod_ressurection, z_methods.tcl
 * ressurection): the gnome whose cap was offered stands up at the temple's dummy 3, of the temple's colony, with its
 * name, gender, experience, how far it can learn and working hours, 900 s younger than it died; hungry, tired, glum
 * and badly hurt (0.25, 0.1, 0.1, 0.1).
 */
function revive(s: State, b: Building, cap: Cap): Event[] {
  const d = DUMMY[b.kind]?.[3];
  const x = b.x + b.w / 2 + (d?.[0] ?? 0);
  const g = addGnome(s, b.owner, at(s, Math.floor(x), b.y), x - Math.floor(x), cap.female);
  restore(s, g, cap, REVIVE.younger);
  if (cap.look) g.look = cap.look;
  if (cap.shift) g.shift = { ...cap.shift };
  (g.nutrition = REVIVE.nutrition), (g.alertness = REVIVE.alertness), (g.mood = REVIVE.mood), (g.hp = REVIVE.hp);
  return [{ e: "revived", gnome: g.id, building: b.id, seat: g.owner, uses: ["item:Wiederbelebung"], notify: { title: "Brought back", body: `${g.name} lives again.` } }];
}

/**
 * The sunken ship's pistons (Metallwelt.tcl TitanicKolben): each stamps without end (titanic_kolben.stampfen, 1.2 s),
 * one second after the one before it (init_timer); as a stamp starts, every gnome under it (within 1.2 across and 1
 * up or down of its place) is squashed: 0.3 of its health and get_trapped splat (it lies 3 s, its errand gone).
 */
function pistonTick(s: State) {
  const all = s.story.pistons;
  if (!all) return;
  all.forEach((p, k) => {
    if (pistonPhase(s.tick, k) !== 0) return;
    for (const g of s.gnomes) {
      // (An invisible one isn't found: the stamp's obj_query has no -cloaked 1.)
      if (g.hp <= 0.01 || g.trapped || cloaked(s, g) || Math.abs((g.at % s.w) + g.dx - p.x) > PISTON.across || Math.abs(Math.floor(g.at / s.w) + 1 - p.y) > PISTON.up) continue;
      wound(s, g, PISTON.damage);
      g.hit = 0;
      trapGnome(s, g, "splat");
    }
  });
}

/**
 * Meeting the Knockers (Trigger_Swf_095 destroy_overload): every stand-in of their owner becomes a gnome, a man first
 * and then turn about; the barracks doors of the village (within 60 of the trigger + (21, 48)) open for good; their
 * AI starts (`ai init 2`, `ai enable 2`).
 */
function meetKnockers(s: State, tx: number, ty: number) {
  const seat = CLAN0 + 1;
  const theirs = (s.story.waiting ?? []).filter((w) => w.owner === seat);
  theirs.forEach((w, n) => addGnome(s, w.owner, w.at, w.dx, n % 2 === 1));
  s.story.waiting = (s.story.waiting ?? []).filter((w) => w.owner !== seat);
  for (const d of s.doors ?? []) {
    if (d.cls !== "Tuer_kaserne") continue;
    const [x, y] = xyOf(s, d.at);
    // (Each opened by their chopping block nearest it: `oeffnen [obj_query $dr -class Hauklotz -owner 2 -limit 1] -1`.)
    if (Math.hypot(x - (tx + 21), y - (ty + 48)) <= 60) openDoor(s, d, -1, nearestOf(s, d, (b) => b.owner === seat && b.kind === "Hauklotz"));
  }
  const c = s.clans[seat - CLAN0];
  if (c) c.active = true;
}

/**
 * swf_090b: the sunken ship's pump is the player's (`set_owner [obj_query 0 -class TitanicPumpe] 0`, hoverable,
 * selectable): a building of theirs where the template put it, its one thing known (tttpreinv_TitanicPumpe).
 */
function givePump(s: State) {
  const p = s.story.pump;
  if (!p || p.on || p.building) return;
  const w = BUILDINGS.TitanicPumpe.w;
  const y = Math.min(s.h - 1, Math.max(0, Math.floor(p.y - 0.01)));
  const b: Building = { id: s.nextId++, owner: 0, kind: "TitanicPumpe", x: Math.max(0, Math.round(p.x - w / 2)), y, w, z: p.z, built: true, progress: 0, box: 0, pack: false, have: {}, slots: {}, order: null, work: 0, worker: 0, sleeper: 0 };
  s.buildings.push(b);
  p.building = b.id;
}

/**
 * The pump started (TitanicPumpe p_activate, from its one product): the ship's drains wake, a trigger at the pump
 * shows it running to whoever is near, and the pump is nobody's again (`set_owner this -1`): the building goes
 * once no gnome is at it any more (pumpIdle).
 */
function pumpOn(s: State, b: Building) {
  const p = s.story.pump;
  if (!p || p.on) return;
  p.on = true;
  wakeDrains(s);
  s.story.triggers.push({ kind: "Trigger_Swf_unq_titanic_pumpe", at: at(s, Math.min(s.w - 1, Math.max(0, Math.floor(p.x))), b.y) });
}

function pumpIdle(s: State) {
  const p = s.story.pump;
  if (!p?.on || !p.building || s.gnomes.some((g) => jobBuilding(g.job) === p.building)) return;
  s.buildings = s.buildings.filter((b) => b.id !== p.building);
  delete p.building;
}

/**
 * Swf_Unq_Tit_PumpeD: the pump seen running. The fog lifts over the ship (its remover, from the story's tail: 20 by 5,
 * 25 to the right, 20 s), the coal still lying by the pump is its fuel (`obj_query ... -class Kohle -range 5 -limit 30 ... del`), and the
 * story knows (CampaignInit.tcl `sm_add_event Titanic_Pumpe_aktiviert Trigger_Swf_unq_titanic_pumpe`): digging finds
 * gold ore from now on (data.ts DIG_FINDS).
 */
function pumpSeen(s: State, tx: number, ty: number) {
  const events = (s.story.events ??= []);
  if (!events.includes("Titanic_Pumpe_aktiviert")) events.push("Titanic_Pumpe_aktiviert");
  const coal = s.items.filter((i) => i.kind === "Kohle" && Math.hypot((i.at % s.w) - tx, Math.floor(i.at / s.w) - ty) <= 5).slice(0, 30);
  s.items = s.items.filter((i) => !coal.includes(i));
}

/**
 * The Knockers' coal (Trigger_Swf_118): the coal within 10 of the trigger is theirs (`call_kohle`). A gnome of the
 * player's within 5 that goes for a piece of coal there, or has one of theirs on it (`check_kohle`: current_lock_obj a
 * Kohle within 5, or the list's in its inventory), is told off (swf_118: the elf, then a Knocker), and everyone near
 * drops what they were at (evt_zwerg_break, range 10); caught again from 1.5 s on, the Knockers are enemies for good
 * (`change_to_enemy`, the newsticker's Clantoenemy). Once they are enemies anyway, the matter is over.
 */
function coalGuard(s: State, t: State["story"]["triggers"][number], tx: number, ty: number, ev: Event[]) {
  const knockers = CLAN0 + 1;
  const near = (i: number, r: number) => Math.hypot((i % s.w) - tx, Math.floor(i / s.w) - ty) <= r;
  if (atWar(s, 0, knockers)) return void (s.story.triggers = s.story.triggers.filter((x) => x !== t));
  t.coal ??= s.items.filter((i) => i.kind === "Kohle" && near(i.at, 10)).map((i) => i.id);
  const gone = t.coal.some((id) => !s.items.some((i) => i.id === id));
  const thief = s.gnomes.find((g) => {
    if (g.owner !== 0 || !near(g.at, 5)) return false;
    const j = g.job as { item?: number; then?: unknown } | null;
    const goal = j?.item !== undefined ? s.items.find((i) => i.id === j.item) : undefined;
    if (goal?.kind === "Kohle" && near(goal.at, 5)) return true;
    // (What a gnome has in its hands has no name of its own here: coal in hand with a guarded piece gone counts.)
    return g.inv.some((h) => t.coal!.includes(h.id)) || (g.carry === "Kohle" && gone);
  });
  if (!thief) return;
  if (!s.story.played.includes("swf_118")) {
    s.story.played.push("swf_118");
    for (const g of s.gnomes) if (g.owner === 0 && near(g.at, 10)) stop(s, g, true);
    t.next = s.tick + Math.round(1.5 * TICKS_PER_S);
    ev.push({ e: "story", seq: "swf_118", quest: null, gnome: thief.id, at: t.at, seat: 0, uses: ["story:swf_118"] });
    return;
  }
  s.story.triggers = s.story.triggers.filter((x) => x !== t);
  declareWar(s, knockers, 0, t.at, ev);
}

/** One trigger's turn: its check, and what it plays and does. */

function storyTrigger(s: State, t: State["story"]["triggers"][number], ev: Event[]) {
  const def = STORY[t.kind];
  if (s.tick < def.after * TICKS_PER_S || (t.next ?? 0) > s.tick) return;
  const [tx, ty] = xyOf(s, t.at);
  // Not stepped on: a lever pulled, a chest emptied.
  if (t.kind === "Trigger_urw_unq_troll_005_Befreien") {
    ev.push(...freeGatekeeper(s, t));
    return;
  }
  if (t.kind === "Trigger_RingCheck") {
    ev.push(...ringCheck(s, t, tx, ty));
    return;
  }
  if (t.kind === "Trigger_Urw_unq_feen_Tuer") {
    ev.push(...fairyDoor(s, t, tx, ty));
    return;
  }
  if (t.kind === "Trigger_wusch2") {
    ev.push(...wusch2(s, t, tx, ty));
    return;
  }
  if (t.kind === "Trigger_Swf_118") {
    coalGuard(s, t, tx, ty, ev);
    return;
  }
  if (finaleTrigger(s, t, ev) || gameOverTrigger(s, t, ev)) return;
  if (interludeTrigger(s, t, ev)) return;
  if (metalTrigger(s, t, tx, ty, ev)) return;
  if (crystalTrigger(s, t, tx, ty, ev)) return;
  if (lavaTrigger(s, t, tx, ty, ev, (g) => stop(s, g))) return;
  const stepper = s.gnomes.find((g) => {
    if (g.owner !== 0) return false;
    const [x, y] = xyOf(s, g.at);
    return Math.hypot(x - tx, y - ty) <= def.range;
  });
  if (!stepper) return;
  if (t.kind === "Trigger_Einsiedler_2") {
    ev.push(...hermit(s, t, tx, ty));
    return;
  }
  if (t.kind === "Trigger_urw_unq_metalltor_oeffnen") {
    ev.push(...metalGate(s, t, tx, ty, stepper));
    return;
  }
  if (t.kind === "Trigger_Urw_unq_feen_End") {
    ev.push(...fairyEnd(s, t, tx, ty, stepper));
    return;
  }
  // Entering the trolls' fortress: the fog past its door lifts a while (remove_fow), told by the hermit's map or not
  // (troll_005_Karte_erhalten / _n_erhalten); its lever armed (start_seq: the T005_SchalterTorwaechterin trigger).
  if (t.kind === "Trigger_urw_unq_troll_005_Betreten") {
    s.story.triggers = s.story.triggers.filter((x) => x !== t);
    const seq = (s.story.events ?? []).includes("Einsiedler_Karte_erhalten") ? "troll_005_Karte_erhalten" : "troll_005_Karte_n_erhalten";
    storyFog(s, t.kind, ...placeOfTrigger(s, t));
    s.story.played.push(seq);
    (s.story.events ??= []).push("Trollburg_entdeckt");
    // The troll either scene shows (`sq_actor find Troll 20 1`: the nearest within 20 of the gnome that came in) walks on
    // into the fortress and is gone at its end (`call_method [Actor 1] destroy`); a colony too peaceful to meet the
    // fortress's trolls (their templates want aggressivity 0.75: aggr.ts) has none for it.
    const [gx, gy] = [(stepper.at % s.w) + stepper.dx, Math.floor(stepper.at / s.w) + 0.5];
    const away = (c: Creature) => Math.hypot((c.at % s.w) + c.dx - gx, Math.floor(c.at / s.w) + 0.5 - gy);
    const troll = s.creatures.filter((c) => c.kind === "Troll" && c.hp > 0 && away(c) <= STORY_TROLL).sort((a, b) => away(a) - away(b))[0];
    ev.push({ e: "story", seq, quest: null, gnome: stepper.id, seat: 0, ...(troll ? { gone: [troll.id] } : {}), uses: ["story:Urw_025"] });
    return;
  }
  s.story.triggers = s.story.triggers.filter((x) => x !== t);
  s.story.played.push(def.seq);
  // What the scene is about shows (the trigger's remove_fow, fog.ts STORY_FOG: the hermit's room, the fairies' cave,
  // the Peacers' camp), at the trigger's own place but for two: a riddle's barrel (Trigger_wusch: the owner-6 barrel
  // within 50; none, no tale) and the cave paintings the elf's tale is told over (Trigger_Gleipnir: the Info_Pos_Spinne;
  // until 2026-12-04 never lifted, and the owner saw the tale as "black screen for gleipnir movie").
  let [fx, fy] = placeOfTrigger(s, t);
  if (t.kind === "Trigger_wusch") {
    const barrel = s.barrels.find((b) => {
      const [x, y] = xyOf(s, b.at);
      return b.owner === 6 && Math.hypot(x - tx, y - ty) <= 50;
    });
    if (!barrel) {
      s.story.played.pop();
      return;
    }
    [fx, fy] = [(barrel.at % s.w) + barrel.dx, Math.floor(barrel.at / s.w) + 0.5];
  }
  if (t.kind === "Trigger_Gleipnir") {
    const paintings = nearestInfo(s, "Info_Pos_Spinne", fx, fy);
    if (paintings) [fx, fy] = [paintings.x, paintings.y];
    else fx = NaN;
    paintingsWiped(s);
  }
  if (Number.isFinite(fx)) storyFog(s, t.kind, fx, fy);
  // The voodoo clan (the village's owner 1) wakes: it digs and builds as the computer.
  // (Its owner 1 alone: `ai exec 1`; the metal world's Knockers sleep on till they are met.)
  if (t.kind === "Trigger_SecondContact" && s.clans[0]) s.clans[0].active = true;
  if (t.kind === "Trigger_Swf_095") meetKnockers(s, tx, ty);
  if (t.kind === "Trigger_swf_unq_drache_maschine") givePump(s);
  if (t.kind === "Trigger_Swf_unq_titanic_pumpe") pumpSeen(s, tx, ty);
  if (def.quest) s.story.quests.push(def.quest);
  // Meeting a camp makes gnomes of its stand-ins (ErsterKontakt `+sq_activate Zwerg range 50 limit 2`; pzwerg.tcl
  // `activate`: a Zwerg of the stand-in's owner where it stood). The clan neither digs nor builds after (Trigger_FirstContact
  // destroy_overload: bIsDigging 0, bIsBuilding 0): its gnomes keep to their camp's fire and tent.
  if (t.kind === "Trigger_FirstContact") {
    const near = (s.story.waiting ?? []).filter((w) => {
      const [x, y] = xyOf(s, w.at);
      return Math.hypot(x - tx, y - ty) <= 50;
    }).slice(0, 2);
    for (const w of near) addGnome(s, w.owner, w.at, w.dx, w.female).camp = w.at;
    s.story.waiting = (s.story.waiting ?? []).filter((w) => !near.includes(w));
    // Its AI lets thieves be from now on, but for boxes (destroy_overload: bIgnoreThieves 1).
    for (const c of s.clans) if (c) clanAi(c).ignoreThieves = true;
  }
  ev.push({ e: "story", seq: def.seq, quest: def.quest, gnome: stepper.id, at: t.at, ...(t.dx !== undefined ? { dx: t.dx } : {}), seat: 0, uses: [`story:${def.seq}`] });
}

/** A save from before the creatures (2026-11-07): none in it, and its gnomes unarmed; before the story, none told. */
function upgrade(raw: unknown): State {
  const s = raw as State;
  s.story ??= { triggers: [], played: [], quests: [] };
  s.story.waiting ??= [];
  s.clans ??= [];
  // Before the Peacers' two kept to their camp (2026-11-14): the camp is their clan's highest building.
  if (s.story.played?.includes("ErsterKontakt") && s.clans[0] && !s.clans[0].active) {
    const top = (s.buildings ?? []).filter((b) => b.owner === CLAN0).sort((a, b) => a.y - b.y)[0];
    const camp = top ? top.y * s.w + top.x : -1;
    const atCamp = (g: Gnome) => Math.abs((g.at % s.w) - (camp % s.w)) <= 10 && Math.abs(Math.floor(g.at / s.w) - Math.floor(camp / s.w)) <= 4;
    if (top && !s.healed?.camp) for (const g of s.gnomes ?? []) if (g.owner === CLAN0 && g.camp === undefined && atCamp(g)) g.camp = camp;
    // Until 2026-11-21 every load gave the camp to the whole village below as well, and it marched up to it through
    // the player's caves (the owner: "a whole huge group of them run through my camp"): the camp is only the two's who
    // were met there; the rest go home to the village's nearest building.
    if (top && !s.healed?.camp) {
      const keep = new Set((s.gnomes ?? []).filter((g) => g.owner === CLAN0 && g.camp !== undefined && atCamp(g)).sort((a, b) => Math.hypot((a.at % s.w) - (camp % s.w), Math.floor(a.at / s.w) - Math.floor(camp / s.w)) - Math.hypot((b.at % s.w) - (camp % s.w), Math.floor(b.at / s.w) - Math.floor(camp / s.w))).slice(0, 2).map((g) => g.id));
      const village = (s.buildings ?? []).filter((b) => b.owner === CLAN0 && (Math.abs(b.y - top.y) > 4 || Math.abs(b.x - top.x) > 10));
      for (const g of s.gnomes ?? []) {
        if (g.owner !== CLAN0 || g.camp === undefined || keep.has(g.id) || !village.length) continue;
        delete g.camp;
        const home = village.reduce((a, b) => (Math.hypot(b.x - (g.at % s.w), b.y - Math.floor(g.at / s.w)) < Math.hypot(a.x - (g.at % s.w), a.y - Math.floor(g.at / s.w)) ? b : a));
        if (g.job?.j === "walk" && g.job.to === camp) (g.job = { j: "walk", to: home.y * s.w + home.x }), (g.path = []);
      }
    }
    (s.healed ??= {}).camp = true;
  }
  // Before the map moved with the clan (2026-11-22): a game past the jungle's gate gets the move it missed, so the
  // ground of the metal world not grown yet has the room the original gives it.
  if (s.growth && !s.growth.off && s.story.events?.includes("Uebergang_Urw_Met")) {
    const gate = s.story.infos?.find((i) => i.cls === "Info_Pos_Uebergang_UM_1");
    if (gate) mapMoved(s, Math.floor(gate.y));
  }
  // Before the stone across the map at a gate, the dragon and the bridge (2026-11-22): laid now, on rock still whole.
  if (s.growth && s.catalog) for (const [y0, y1] of missingBands(s.catalog, s.growth, s.level.stamps ?? [])) limitBand(s, y0, y1, true);
  s.creatures ??= [];
  // Before the torches and the barrels (2026-11-08): none yet (the owner's game stopped on `s.torches.some`, 21:01).
  s.torches ??= [];
  s.barrels ??= [];
  // Before the boulders (2026-11-13): the ones the pieces grown so far would have brought (the start's above all).
  if (!s.healed?.boulders) {
    (s.healed ??= {}).boulders = true;
    if (!s.boulders && s.catalog && s.level.stamps)
      for (const st of s.level.stamps) {
        const p = s.catalog.pieces.find((x) => x.n === st.name);
        for (const o of p ? pieceObjects(p, st.x, st.y) : []) {
          if (o.cls !== "Steinbrocken") continue;
          // (As placeObjects places a stamped piece's things.)
          const ox = o.x - s.level.x0 + 0.5;
          const x = Math.floor(ox);
          const y = Math.min(s.h - 1, Math.max(0, Math.floor(o.y - s.level.y0 + 0.5 - 0.01)));
          // (A catalog saved before the boulders' contents were read: the start's holds 8, urw_unq_start.tcl.)
          if (x >= 0 && x < s.w) addBoulder(s, at(s, x, y), ox - x, o.z, o.content ?? (st.name === "urw_unq_start" ? 8 : undefined));
        }
      }
  }
  s.boulders ??= [];
  // Before the clans' buildings kept their templates' depth (2026-11-22: the Peacers' bar stood before its cave).
  if (!s.healed?.clanDepth) {
    (s.healed ??= {}).clanDepth = true;
    if (s.catalog && s.level.stamps)
      for (const st of s.level.stamps) {
        const p = s.catalog.pieces.find((x) => x.n === st.name);
        for (const o of p ? pieceObjects(p, st.x, st.y) : []) {
          if (!o.owner || !(o.cls in BUILDINGS) || !Number.isFinite(o.z)) continue;
          const kind = o.cls as BuildingKind;
          const x = Math.max(0, Math.round(o.x - s.level.x0 + 0.5 - BUILDINGS[kind].w / 2));
          const y = Math.floor(o.y - s.level.y0 + 0.5 - 0.01);
          const b = (s.buildings ?? []).find((q) => q.kind === kind && q.owner >= CLAN0 && q.z === undefined && Math.abs(q.x - x) <= 1 && Math.abs(q.y - y) <= 1);
          if (b) b.z = templateDepth(kind, o.z);
        }
      }
  }
  // Before 2026-11-15 the voodoo camp's handsaw (a dummy class, scenery) was an item: it goes from the floor and the
  // pockets; the view draws it as the camp's scenery again.
  s.items = (s.items ?? []).filter((i) => (i.kind as string) !== "Fuchsschwanz");
  for (const g of s.gnomes ?? []) if (g.inv) g.inv = g.inv.filter((h) => (h.kind as string) !== "Fuchsschwanz");
  // Before 2026-11-12 a spring on the line between two tiles could sit in rock and never pour (water.ts addSource):
  // it moves to the open tile beside it, as a new game places it.
  for (const src of s.water?.sources ?? []) {
    if (src.trans || !src.vpf || src.vpf < 0 || s.tiles[src.at] === TILE.OPEN) continue;
    const beside = [src.at - 1, src.at + 1].find((k) => k >= 0 && s.tiles[k] === TILE.OPEN);
    if (beside !== undefined) src.at = beside;
  }
  // Before 2026-11-13 a cave planned over a tunnel's marks left those tiles at a tunnel's depth: the open tiles of a
  // cave that is dug otherwise (some tile of it deep) are marked again to go down.
  if (!s.healed?.caveBase) {
    (s.healed ??= {}).caveBase = true;
    for (const p of s.players)
      for (const c of p.caveStamps ?? []) {
        const all = caveTiles(s, c.size, c.x, c.y) ?? [];
        const lips = caveLips(s, c.size, c.x, c.y);
        if (!s.deep || !all.some((t) => s.deep.includes(t))) continue;
        for (const t of all) {
          if (lips.includes(t) || s.tiles[t] !== TILE.OPEN || s.deep.includes(t) || p.caves?.includes(t)) continue;
          (p.caves ??= []).push(t);
          if (!p.marks.includes(t)) p.marks.push(t);
        }
      }
  }
  // Before 2026-11-14 a cave's lips (the mouth's outer cells) were planned to the cave's depth: those not dug deep yet
  // are a tunnel's again, so mouths that meet stay joined by a plain tunnel.
  if (!s.healed?.caveLips) {
    (s.healed ??= {}).caveLips = true;
    for (const p of sides(s))
      for (const c of p.caveStamps ?? []) {
        const lips = caveLips(s, c.size, c.x, c.y).filter((t) => p.caves?.includes(t) && !s.deep.includes(t));
        if (!lips.length) continue;
        p.caves = p.caves!.filter((t) => !lips.includes(t));
        p.marks = p.marks.filter((t) => !(lips.includes(t) && s.tiles[t] === TILE.OPEN));
        if (s.depth) for (const t of lips) delete s.depth[t];
      }
  }
  // Before the natural caves' headroom (2026-11-17): which tiles the templates left open.
  if (!s.wild && s.catalog) markWild(s);
  // Before the climbable flat walls (2026-11-21): a catalog that carries them (v 2; an older save's gets them from the
  // owner's files when it is opened, view renew) marks them.
  if (!s.flat && s.catalog && (s.catalog.v ?? 1) >= 2) markWild(s);
  // Before the trolls' weapons (2026-11-21, catalog v 3): each troll the pieces placed takes up its template's weapon
  // and shield (2026-11-19: the fortress guard without its spear), found by where it stands at home.
  if (!s.healed?.trollArms && s.catalog && (s.catalog.v ?? 1) >= 3) {
    (s.healed ??= {}).trollArms = true;
    for (const st of s.level.stamps ?? []) {
      const p = s.catalog.pieces.find((x) => x.n === st.name);
      for (const o of p ? pieceObjects(p, st.x, st.y) : []) {
        if (o.cls !== "Troll" || (!o.weapon && !o.shield)) continue;
        const x = Math.floor(o.x - s.level.x0);
        const y = Math.floor(o.y - s.level.y0 - 0.01);
        const t = s.creatures
          .filter((c) => c.kind === "Troll" && !c.weapon && !c.shield)
          .map((c) => ({ c, d: Math.abs((c.home % s.w) - x) + Math.abs(Math.floor(c.home / s.w) - y) }))
          .filter((m) => m.d <= 2)
          .sort((a, b) => a.d - b.d)[0]?.c;
        if (!t) continue;
        if (o.weapon && BLOWS.weapon[o.weapon]) t.weapon = o.weapon;
        if (o.shield && BLOWS.shield[o.shield]) t.shield = o.shield;
      }
    }
  }
  // Before every thing had an owner (2026-12-03; docs/ownership.md): what a side's gnomes hold is that side's, a
  // shelf's its store's owner's, and a thing lying near one side's buildings and no other's (the guess stockOf made
  // until then, once more) that side's; the rest nobody's.
  if (!s.healed?.owners) {
    (s.healed ??= {}).owners = true;
    for (const g of s.gnomes ?? []) {
      for (const h of g.inv) h.owner ??= g.owner;
      if (g.what) g.what.owner ??= g.owner;
    }
    const near = (b: Building, tile: number) => Math.abs((tile % s.w) - b.x) <= 10 && Math.abs(Math.floor(tile / s.w) - b.y) <= 4;
    for (const it of s.items ?? []) {
      if (it.owner !== undefined) continue;
      const shelf = it.store !== undefined ? s.buildings.find((b) => b.id === it.store) : undefined;
      const by = shelf ? [shelf.owner] : [...new Set(s.buildings.filter((b) => near(b, it.at)).map((b) => b.owner))];
      if (by.length === 1) it.owner = by[0];
    }
  }
  // Before the mushrooms' depth (2026-11-17): each one the templates placed gets its template's z back.
  if (!s.healed?.pilzDepth) {
    (s.healed ??= {}).pilzDepth = true;
    for (const st of s.level.stamps ?? []) {
      const p = s.catalog?.pieces.find((x) => x.n === st.name);
      if (!p) continue;
      for (const o of pieceObjects(p, st.x, st.y)) {
        if (o.cls !== "Pilz" || !Number.isFinite(o.z)) continue;
        const x = o.x - s.level.x0 + 0.5;
        const m = s.mushrooms.find((m) => m.z === undefined && !m.farm && Math.abs((m.at % s.w) + m.dx - x) < 0.02);
        if (m) m.z = o.z;
      }
    }
  }
  // Before deep caves (2026-11-08): the caves dug then were drawn deep; their open tiles count as dug deep.
  if (!s.deep) {
    s.deep = [];
    for (const p of s.players) for (const c of p.caveStamps ?? []) for (const t of caveTiles(s, c.size, c.x, c.y) ?? []) if (s.tiles[t] === TILE.OPEN && !s.deep.includes(t)) s.deep.push(t);
  }
  // What every side knows from the start (tttpreinv), for a game from before they did (state.ts preinvented).
  knowPreinvented(s);
  for (const g of s.gnomes) (g.weapon ??= null), (g.hit ??= 999), (g.told ??= false), (g.wait ??= null), (g.userAt ??= -99999), (g.rest ??= 0), (g.hat ??= ""), (g.hatting ??= null);
  // The fixed workplace was the building's (one gnome each) before 2026-11-21; now it is the gnome's.
  for (const b of s.buildings as (Building & { assigned?: number })[]) {
    const g = b.assigned ? s.gnomes.find((x) => x.id === b.assigned) : undefined;
    if (g && !g.prefer) g.prefer = b.id;
    delete b.assigned;
  }
  for (const b of s.buildings) (b.box ??= 0), (b.pack ??= false), (b.slots ??= b.order ? { [b.order.item]: b.order.left } : {});
  for (const g of s.gnomes) (g.box ??= null), (g.inv ??= []);
  // Before the looks (2026-11-09): clothes and hair as a new gnome of its clan would get them.
  for (const g of s.gnomes) g.look ??= lookFor(s, g.owner, g.id, g.female);
  // Before each clan wore its own (2026-12-03): a Knocker, a Brain or a Vampire was dressed as the voodoo clan.
  for (const g of s.gnomes) if (raceOf(s, g.owner) > 1 && g.look && !looksOf(raceOf(s, g.owner), g.female).cloth.includes(g.look.cloth)) g.look = lookFor(s, g.owner, g.id, g.female);
  // Before the fog (2026-11-08): what the colony has seen is unknown, so all of it counts as seen once (grey).
  for (const p of s.players) p.fog ??= new Array(s.w * s.h).fill(1);
  // Before the clock (2026-11-07): shifts as a new colony would get them.
  const shiftless = s.gnomes.filter((g) => !g.shift);
  for (const g of shiftless) (g.auto = true), (g.shift = { start: 0, len: 0 });
  for (const g of shiftless) g.shift = { start: autoShift({ ...s, gnomes: s.gnomes.filter((x) => x !== g && x.shift.len) }, g.owner), len: CLOCK.shift };
  // Before the pieces kept their collision boxes (2026-12-03): what is in the world already keeps buildings out too.
  addOldBlockers(s);
  return s;
}

export const rules: GameRules<State, Command, Event> = {
  id: "diggles",
  name: "Diggles",
  version: 11,
  upgrade,
  // The campaign: the player's clan alone (the other clans are the level's own, std_ai.tcl).
  computerPlayers: [0],
  // New game (the manual en-04; the start screen's New game page, the engine): the Introduction, the tutorial, the
  // campaign, or a skirmish, whose window asks the map and the seats first (view/skirmish.ts; docs/multiplayer.md).
  starts: [
    { id: "intro", label: "Introduction", scenario: "intro" },
    { id: "campaign", label: "Campaign", scenario: "" },
    { id: "skirmish", label: "Skirmish mode", scenario: "skirmish:multi_dm_kris_4p_001", setup: true },
  ],
  // The rooms (docs/multiplayer.md): co-op (2026-11-10: "one shared colony, two players view and give orders"), a
  // room's players all playing the one clan, up to four of them, one more coming in while the game runs; and the
  // original's games of seats (Host game's Modus, the engine: "Death Match", "Capture The Flag", "Counter Wiggles"), each person a seat
  // of their own and the computer in the rest, its map, Zwerge and clans as the host chose them in the original's window
  // (view/skirmish.ts), whose Modus switches between them as the original's does.
  rooms: [
    { id: "coop", label: "Play together", coop: 4, scenario: "" },
    { id: "deathmatch", label: "Deathmatch", scenario: "dm:multi_dm_kris_4p_001", setup: true },
    { id: "flag", label: "Capture the Flag", scenario: "cf:multi_dm_kris_4p_001", setup: true },
    { id: "counter", label: "CounterDiggles", scenario: "cw:multi_cw_001", setup: true },
  ],
  prepare,
  tell: journal,
  tickMs: TICK_MS,
  aiEvery: 20,
  create,
  tickOf: (s) => s.tick,
  seats,
  validate,
  apply: (s, seat, c) => staged(s, apply(s, seat, c)),
  tick: (s) => heldTick(s) ?? staged(s, logScenes(s, tick(s))),
  ai,
  outcome: (s) => ({ over: !!s.winners, winners: s.winners ?? [] }),
  view: (s) => s,
  summary(s, seat) {
    const gnomes = s.gnomes.filter((g) => g.owner === seat).length;
    const food = stockOf(s, seat, FOOD);
    const min = Math.floor((s.tick * TICK_MS) / 60000);
    const title = s.versus ? `${MODE_TITLE[s.versus.mode]}: ${s.versus.map}` : s.sandbox ? `Sandbox: ${s.sandbox.world}` : "Diggles: the jungle";
    return { title, line: `${min} min · ${gnomes} gnomes · ${food} food`, over: !!s.winners };
  },
  describe(s, seat) {
    const gs = s.gnomes.filter((g) => g.owner === seat);
    const lines = gs.map((g) => {
      const [x, y] = xyOf(s, g.at);
      return `${g.name} at ${x},${y}: ${g.sleeping ? "sleeping" : g.job ? g.job.j : "idle"}${g.carry ? ` carrying ${g.carry}` : ""}, food ${Math.round(g.nutrition * 100)}%, sleep ${Math.round(g.alertness * 100)}%`;
    });
    const bs = s.buildings.filter((b) => b.owner === seat).map((b) => `${b.kind}${b.built ? "" : " (site)"} at ${b.x},${b.y}${b.order ? ` making ${b.order.item}` : ""}`);
    const items: Record<string, number> = {};
    for (const i of s.items) items[i.kind] = (items[i.kind] ?? 0) + 1;
    const quests = seat === 0 && s.story.quests.length ? [`Quests: ${s.story.quests.join(", ")}.`] : [];
    return [`Tick ${s.tick}. Marked to dig: ${s.players[seat]?.marks.length ?? 0}.`, ...quests, ...lines, ...bs, `Lying about: ${Object.entries(items).map(([k, n]) => `${n} ${k}`).join(", ") || "nothing"}.`].join("\n");
  },
  commandKind: (c) => c.c,
  randomCommand(s, seat, rnd) {
    const x = Math.floor(rnd() * s.w);
    const y = Math.floor(rnd() * s.h);
    const r = rnd();
    if (r < 0.4) return { c: "dig", x, y, w: 1 + Math.floor(rnd() * 3), h: 1 };
    if (r < 0.5) return { c: "undig", x, y };
    const boxes = s.items.filter((i) => i.kind === "Kiste");
    if (r < 0.65 && boxes.length) return { c: "unpack", item: boxes[Math.floor(rnd() * boxes.length)].id, x, y };
    if (r < 0.7 && s.buildings.length) return { c: "pack", building: s.buildings[Math.floor(rnd() * s.buildings.length)].id };
    if (r < 0.8 && s.buildings.length) return { c: "order", building: s.buildings[Math.floor(rnd() * s.buildings.length)].id, item: ITEMS[Math.floor(rnd() * ITEMS.length)], count: Math.floor(rnd() * 4) - 1 };
    if (r < 0.85 && s.mushrooms.length) return { c: "fell", mushroom: s.mushrooms[Math.floor(rnd() * s.mushrooms.length)].id };
    if (r < 0.9 && s.creatures.length) return { c: "attack", creature: s.creatures[Math.floor(rnd() * s.creatures.length)].id };
    const mine = s.gnomes.filter((g) => g.owner === seat);
    if (r < 0.93 && mine.length && s.buildings.length) return { c: "assign", gnome: mine[Math.floor(rnd() * mine.length)].id, building: s.buildings[Math.floor(rnd() * s.buildings.length)].id };
    if (r < 0.97 && mine.length) {
      const acts = ["walk", "dig", "fell", "attack", "pickup", "raze", "conquer", "convert"] as const;
      const act = acts[Math.floor(rnd() * acts.length)];
      const target = act === "raze" || act === "conquer" ? s.buildings[Math.floor(rnd() * s.buildings.length)]?.id : act === "fell" ? s.mushrooms[Math.floor(rnd() * s.mushrooms.length)]?.id : act === "attack" ? s.creatures[Math.floor(rnd() * s.creatures.length)]?.id : act === "pickup" ? s.items[Math.floor(rnd() * s.items.length)]?.id : act === "convert" ? s.gnomes[Math.floor(rnd() * s.gnomes.length)]?.id : undefined;
      return { c: "tell", gnomes: mine.slice(0, 1 + Math.floor(rnd() * mine.length)).map((g) => g.id), act, x, y, target };
    }
    return { c: "demolish", building: s.buildings[0]?.id ?? 0 };
  },
  invariant(s) {
    for (const g of s.gnomes) {
      if (g.at < 0 || g.at >= s.tiles.length) return `${g.name} off the map`;
      if (s.tiles[g.at] !== TILE.OPEN) return `${g.name} inside rock at ${xyOf(s, g.at)}`;
      if (!(g.nutrition >= 0 && g.nutrition <= 1 && g.alertness >= 0 && g.alertness <= 1)) return `${g.name}'s needs out of range`;
    }
    for (const i of s.items) if (i.at < 0 || i.at >= s.tiles.length) return `an item off the map`;
    // (A flyer, the giant elf and her wings, passes before the rock: finale.ts.)
    for (const c of s.creatures) if (s.tiles[c.at] !== TILE.OPEN && !c.fly) return `a ${c.kind} inside rock at ${xyOf(s, c.at)}`;
    const ids = new Set<number>();
    for (const x of [...s.gnomes, ...s.items, ...s.buildings, ...s.mushrooms, ...s.creatures]) {
      if (ids.has(x.id)) return `id ${x.id} twice`;
      ids.add(x.id);
    }
    return null;
  },
  score(s, seat) {
    const gs = s.gnomes.filter((g) => g.owner === seat);
    return {
      gnomes: gs.length,
      food: stockOf(s, seat, ["Grillpilz"]),
      built: s.buildings.filter((b) => b.owner === seat && b.built).length,
      hunger: gs.length ? 1 - Math.min(...gs.map((g) => g.nutrition)) : 1,
      dug: s.tiles.filter((t, i) => t === TILE.OPEN && s.floor[i] === 8).length,
    };
  },
  content: CONTENT,
  scenes: SCENES,
};

export { solid, surface };
