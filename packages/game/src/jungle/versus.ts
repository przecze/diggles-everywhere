// A game of seats against each other, as the original's multiplayer.tcl and its GameObserver run one (GameScripts/
// multiplayer.tcl, Scripts/classes/story/GameObserver.tcl, Scripts/classes/items/mpinfoobjs.tcl): New game's skirmish
// (view/skirmish.ts: the player against up to three computer clans) and a room's Deathmatch (people and the computer,
// up to eight seats), on one of the original's maps (world/multi.ts grows it as the original's level generator does).
// docs/multiplayer.md is the tracker.
//
// - The seats (multiplayer.tcl): a person's seat is a player of the rules (State.players, its owner number the seat's:
//   the skirmish's player at 0, a room's people at theirs); the computer's run std_ai.tcl as clans, a skirmish's at the
//   style its window gave it (`ai exec $i "set_ai_style $style"`: clan.ts clanStyle), a room's at the style the host's
//   window gave it (the original's MP leaves std_ai's own). The skirmish's player is at war with the aggressive and
//   normal ones and neutral with the defensive (`set_diplomacy`). Each seat's clan is the race the window gave it (its
//   Clan column: the gnomes' looks, caps and what they learn faster). The window's Team column we read as alliances:
//   its effect is not in the scripts (`net initplayers`, the engine's), so seats of one team are allies and any two
//   others at war but where the script says neutral. A seat nobody plays (a map's owners 4..7 in a skirmish, an empty
//   seat of a room: PT_None) gets its gnomes too (LoadGnomeSpawnPoints takes every owner's start points) but no
//   computer.
// - The beginning (GameObserver InitSkirmish, InitDeathMatch): each owner's first NumGnomes start points (the window's
//   Zwerge) make a new gnome of that owner's (GnomeStartPoint StartGame), InitPlayerAliveTable notes who has gnomes, the
//   view starts at the seat's campfire (SetStartView); a Deathmatch shows everyone its text window Start_DM.
// - Once a second (SkirmishState / DeathMatchState: CheckPlayersLiving, then SMWinCondition / DMWinCondition), the first
//   8 looks skipped: an owner whose gnomes are all gone is out. In a skirmish the player's own end is the game over (the
//   place of death: finale.ts gameOver), another's "Player N lost" in the newsticker; in a Deathmatch the one out gets
//   the text window Lose_DM and watches on, the others the newsticker's line. WinStatus: seat 0 once no owner 1..7
//   alive is but seat 0's allies, and the last one alive when one or none is left. The skirmish's player who won gets
//   Win_DM and plays on (the observer is off: `state_disable this`); a Deathmatch won tells its winner (Win_DM) and the
//   others ("Player N won") and is over for everyone (`gui_new_game`).
// - Capture the Flag (InitCaptureTheFlag, CaptureTheFlagState, CFWinCondition; mpinfoobjs.tcl Flagge, CF_FlagPoint,
//   CF_FlagRescuePoint): a flag at every seat's flag point and a corner at its rescue point (the same spot of each start
//   template), then the gnomes and Start_CF for everyone. Every half second each flag looks round (Flagge's state scan,
//   2 tiles): carried, it scores once its carrier stands at its own seat's rescue point with its own seat's flag there
//   too (FlagCallback: FlagStatus); its carrier gone, it lies where it fell; free, a gnome of its own seat sends it home
//   and one of another seat takes it along. The winner is the flag's scorer alone (the last one alive wins nothing
//   here): its Win_CF, the others' player_won_N, and the game goes on (gui_new_game is struck out there); Win_CF's
//   Continue begins the next round for everyone (RestartCF: the start points' gnomes taken away and made anew, each the
//   same gnome healed (GnomeStartPoint's TransferToGnome, a dead one's as it died), the flags home, the corners again;
//   the world stays as it is).
// - CounterDiggles (InitPlayerData, InitCounterWiggles, CounterWigglesState, CWWinCondition, RestartCW; multiplayer.tcl
//   `set_counterwiggle`; Zwerg init): two sides, a person's seat a CounterDiggle or a Terror by its team (world/multi.ts
//   cwSide), the computer's and an empty seat in neither, with no gnomes. The CounterDiggles' start template's points
//   (owner 0) are theirs and the Terrors' template's (owner 1) the Terrors', each owner's first NumGnomes, handed to the
//   seats of the side in turn, 10 a side shared out, 3 a person at most; each makes a man in his side's outfit (one of
//   two each), no cap ever. The map's item spawn points (CS_OP_<class>, a Deathmatch's too) each a barrel with its
//   potion or gun. Start_CW for everyone. A seat out: its Lose_CW, the others' player_lost_N. A side with nobody left
//   loses: the other side's people get Win_CW, everyone else "Counters have won" / "Terrors have won" (the original's
//   WinStatus is a seat that CWPlayerWin reads as a side; ours the side); the game goes on until Win_CW's Continue, the
//   winners', begins the next round (RestartCW: as RestartCF, and the barrels and what came out of them taken away
//   wherever they are and made anew).
import { type Barrel, CLAN0, type Event, type Flag, type Gnome, type Spot, type State, type Versus, addGnome, capOf, destroyThing, ownerSide, preinvented, random, restore, side, sideOwner } from "./state.ts";
import { TICKS_PER_S, VERSUS } from "./data.ts";
import { allied } from "./clan.ts";
import { gameOver, hasGameOver } from "./finale.ts";
import { MP_SEATS, type Style, computerSeat, cwSide, parseSkirmish } from "../world/multi.ts";

/** A computer clan's name by its race (the view says the installer's own: messages.txt clanname1..4). */
const RACE_CLAN = ["Wiggles", "Voodoo", "Knockers", "Brains", "Vampires"];

/** The game begins (GameObserver InitSkirmish / InitDeathMatch): the seats as the window set them, their gnomes at the
 * start points. */
export function versusBegin(s: State): Event[] {
  const v = s.versus;
  const k = parseSkirmish(s.scenario);
  if (!v || !k) return [];
  const cw = v.mode === "CW";
  // CounterDiggles' sides (InitPlayerData's CWPlayerTeams): by the seats, not the starts (its maps' two start templates
  // are the sides'), each seat in play.
  if (cw) v.sides = Array.from({ length: MP_SEATS }, (_, o) => cwSide(k.seats[o]));
  const owners = cw ? k.seats.flatMap((st, o) => (st.style !== "none" ? [o] : [])) : [...new Set(v.starts.map((p) => p.owner))].filter((o) => o >= 0 && o < 8).sort((a, b) => a - b);
  const seats = [0, ...owners.filter((o) => o > 0)];
  // The seats: a person's its clan (a player of the rules: ownerSide); the computer's a clan with its style and race,
  // running; nobody's a clan of its race that doesn't.
  for (const o of seats) {
    const id = ownerSide(s, o);
    const p = side(s, id);
    const seat = k.seats[o];
    p.race = seat?.race ?? 0;
    if (id < CLAN0) continue;
    p.name = RACE_CLAN[p.race] ?? RACE_CLAN[0];
    // (CounterDiggles' computer seat has no gnomes to play: std_ai runs on nothing.)
    const plays = computerSeat(seat) && !cw;
    p.controller = plays ? "ai" : "none";
    if (plays) p.style = seat!.style as Style;
    p.active = plays;
  }
  // What each side knows from the start: every workshop's preinventions, the energy ones too (no story keeps them).
  for (const o of seats) side(s, ownerSide(s, o)).known = preinvented(s, ownerSide(s, o));
  // The diplomacy (set_diplomacy; teams our reading): allies within a team, neutral between the skirmish's player and
  // a defensive computer seat, war between any other two. (No team, the window's "-": a seat of its own.)
  // (In CounterDiggles the two sides; a seat in neither is its own.)
  const team = (o: number) => {
    const t = cw ? (v.sides?.[o] ?? -1) : (k.seats[o]?.team ?? -1);
    return t >= 0 ? t : 4 + o;
  };
  for (const a of seats)
    for (const b of seats) {
      if (a >= b) continue;
      const pa = side(s, ownerSide(s, a));
      const pb = side(s, ownerSide(s, b));
      const [ia, ib] = [ownerSide(s, a), ownerSide(s, b)];
      if (team(a) === team(b)) {
        (pa.allies ??= []).push(ib);
        (pb.allies ??= []).push(ia);
      } else if (!(k.mode === "SM" && a === 0 && k.seats[b]?.style === "defensive")) {
        (pa.war ??= []).push(ib);
        (pb.war ??= []).push(ia);
      }
    }
  // Capture the Flag's flags and corners first (InitCaptureTheFlag: SpawnFlags, SpawnFlagRescuePoints); a Deathmatch's
  // and CounterDiggles' things in barrels (LoadItemSpawnPoints, SpawnItems).
  if (v.mode === "CF") v.flags = homeFlags(v);
  if (v.mode === "DM" || cw) spawnItems(s, v);
  v.spawns = spawnsOf(v);
  spawn(s, v);
  // InitPlayerAliveTable.
  v.alive = alive(s);
  return [];
}

/** LoadGnomeSpawnPoints, SpawnGnomes: each owner's first NumGnomes start points, a new gnome of its at each (kept as
 * the start points' own: GnomeStartPoint's GnomeID). A start point that had one before (RespawnAll) makes it again
 * (StartGame's TransferToGnome: its name and attributes, so its gender and what it learned and its age; its hitpoints,
 * nutrition, alertness and mood whole); the looks and working hours the new gnome's own (Zwerg init chooses them). */
function spawn(s: State, v: Versus) {
  const kept = v.kept ?? [];
  v.made = [];
  for (const p of v.spawns ?? spawnsOf(v)) {
    const was = kept[v.made.length];
    // CounterDiggles' (StartGame's `set_counterwiggle [expr $CWTeam + 1]`, then init): a man, in one of his side's two
    // outfits (`[irandom 2] + is_counterwiggle × 2 − 2`).
    const team = v.mode === "CW" ? (v.sides?.[p.owner] ?? -1) : -1;
    const g = addGnome(s, ownerSide(s, p.owner), p.at, p.dx, team >= 0 ? false : was?.female);
    if (team >= 0) g.cw = team * 2 + Math.floor(random(s) * 2);
    if (was) restore(s, g, was), (g.hp = g.nutrition = g.alertness = g.mood = 1);
    v.made.push(g.id);
  }
  v.kept = v.made.map((_, i) => kept[i] ?? null);
}

/**
 * GnomeSpawnPoints: each owner's first NumGnomes start points (LoadGnomeSpawnPoints), the owner's gnome at each. In
 * CounterDiggles (ActivateGnomeSpawnPoints, GetNextCWPart) owner 0's points are the CounterDiggles' and owner 1's the
 * Terrors', each handed to the first seat of its side still short of its gnomes (InitPlayerData's GnomeOwnerTable: a
 * side's 10 shared out among its people, 3 each at most), the rest taken away (another owner's too).
 */
function spawnsOf(v: Versus): NonNullable<Versus["spawns"]> {
  const taken: Record<number, number> = {};
  const points = v.starts.filter((p) => (taken[p.owner] = (taken[p.owner] ?? 0) + 1) <= v.gnomes);
  if (v.mode !== "CW") return points.map((p) => ({ owner: p.owner, at: p.at, dx: p.dx }));
  const sides = v.sides ?? [];
  const count = [0, 1].map((t) => sides.filter((x) => x === t).length);
  const want = sides.map((t) => (t >= 0 ? Math.min(VERSUS.cwEach, Math.floor(VERSUS.cwSide / Math.max(1, count[t]))) : 0));
  const made = sides.map(() => 0);
  const out: NonNullable<Versus["spawns"]> = [];
  for (const p of points) {
    const o = p.owner > 1 ? -1 : sides.findIndex((t, i) => t === p.owner && made[i] < want[i]);
    if (o < 0) continue;
    made[o]++;
    out.push({ owner: o, at: p.at, dx: p.dx });
  }
  return out;
}

/**
 * SpawnItems: at each item spawn point (CS_OP_<class> StartGame) a barrel (Schatztonne, nobody's) and the thing, which
 * the barrel takes in (takeitems.tcl: within 0.32 of it); a gnome's kick gives it out, the kicker's.
 */
function spawnItems(s: State, v: Versus) {
  v.spawned = (v.items ?? []).map((p) => {
    const item = s.nextId++;
    const b: Barrel = { id: s.nextId++, at: p.at, dx: p.dx, ...(p.z !== undefined ? { z: p.z } : {}), contents: [{ kind: p.kind, id: item }], open: -1, opener: 0, emptied: 0 };
    s.barrels.push(b);
    return { barrel: b.id, item };
  });
}

/** Their ShutGame: the barrel and the thing taken away, wherever they are now (`del $ObjID`, `del $FassID`). */
function releaseItems(s: State, v: Versus) {
  for (const { barrel, item } of v.spawned ?? []) {
    destroyThing(s, item);
    s.barrels = s.barrels.filter((b) => b.id !== barrel);
  }
  v.spawned = [];
}

/** A start point's gnome died: its start point remembers it as it was (DieNotify's TransferFromGnome). */
export function versusDied(s: State, g: Gnome) {
  const v = s.versus;
  const i = v?.made?.indexOf(g.id) ?? -1;
  if (v && i >= 0) (v.kept ??= [])[i] = capOf(s, g);
}

/** SpawnFlags: a flag at each flag point (every owner's: `-owner any`), at home. */
const homeFlags = (v: Versus): Flag[] => (v.flagPoints ?? []).map((p) => ({ owner: p.owner, home: p.at, hdx: p.dx, ...(p.z !== undefined ? { z: p.z } : {}), at: p.at, dx: p.dx }));

/** Where a tile and a share across it are, in tiles. */
const placeOf = (s: State, at: number, dx: number): [number, number] => [(at % s.w) + dx, Math.floor(at / s.w)];
/** Within `range` tiles of each other (obj_query -range). */
const near = (s: State, a: { at: number; dx: number }, b: { at: number; dx: number }, range = VERSUS.flagRange) => {
  const [ax, ay] = placeOf(s, a.at, a.dx);
  const [bx, by] = placeOf(s, b.at, b.dx);
  return Math.hypot(ax - bx, ay - by) <= range;
};
/** The gnomes a flag finds round it (`obj_query this -class Zwerg -range 2`: a living one, a baby a class of its own). */
const gnomesNear = (s: State, f: Flag): Gnome[] => s.gnomes.filter((g) => !g.baby && g.hp > 0 && !g.out && near(s, g, f));

/** A carried flag goes along with its carrier (`link_obj this $gnome 7`), every tick: the flags' looks ask where the
 * others are now, and one whose carrier died lies where it fell. */
function carry(s: State, v: Versus) {
  for (const f of v.flags ?? []) {
    const g = f.carrier !== undefined ? s.gnomes.find((x) => x.id === f.carrier) : undefined;
    if (g) (f.at = g.at), (f.dx = g.dx);
  }
}

/**
 * Flagge's state scan, every half second. A carried flag whose carrier is dead or gone lies where the carrier was. Carried, it scores at its carrier's own rescue point while the carrier's own flag is
 * within 2 of it too (FlagCallback: FlagStatus, then this flag's scan is over). A free one is sent home by a gnome of
 * its own seat within 2, else taken along by the first gnome of another seat within 2. (The original takes it first and
 * then sends it home in the same look, the flag at home yet still the taker's until the taker dies: ours keeps a
 * guarded flag at home.)
 */
function flagScan(s: State, v: Versus) {
  const flags = v.flags ?? [];
  for (const f of flags) {
    const g = f.carrier !== undefined ? s.gnomes.find((x) => x.id === f.carrier) : undefined;
    if (f.carrier !== undefined && (!g || g.hp <= 0 || g.out)) f.carrier = undefined;
  }
  for (const f of flags) {
    if (f.done) continue;
    if (f.carrier !== undefined) {
      const own = sideOwner(s.gnomes.find((x) => x.id === f.carrier)!.owner);
      const home = (v.corners ?? []).some((c: Spot) => c.owner === own && near(s, c, f));
      if (home && flags.some((o) => o !== f && o.owner === own && near(s, o, f))) (v.flagWon = own), (f.done = true);
      continue;
    }
    const round = gnomesNear(s, f);
    if (round.some((g) => sideOwner(g.owner) === f.owner)) {
      f.at = f.home;
      f.dx = f.hdx;
      continue;
    }
    const taker = round.find((g) => sideOwner(g.owner) !== f.owner);
    if (taker) (f.carrier = taker.id), (f.at = taker.at), (f.dx = taker.dx);
  }
}

/**
 * RestartCF (Win_CF's Continue, the winner's: `ExecBroadcastWin RestartCF`): the round over, the next begins for
 * everyone. ReleaseAll takes away what the start began (GnomeStartPoint ShutGame: its gnome remembered and destroyed,
 * `drop`; the flags and corners), RespawnAll makes it anew (each start point's gnome again, healed: `spawn`; the flags
 * at home), the alive table and the looks start afresh. The world stays as the round left it: tunnels, buildings, things, the gnomes born since.
 */
export function versusRound(s: State, drop: (g: Gnome) => void): Event[] {
  const v = s.versus;
  if (!v) return [];
  // (RestartCW's ReleaseAll: the things in barrels first, in the order they were spawned, then the gnomes.)
  if (v.spawned) releaseItems(s, v);
  (v.made ?? []).forEach((id, i) => {
    const g = s.gnomes.find((x) => x.id === id);
    if (!g) return;
    // ShutGame: TransferFromGnome, then the gnome destroyed.
    (v.kept ??= [])[i] = capOf(s, g);
    drop(g);
  });
  if (v.mode === "CF") v.flags = homeFlags(v);
  if (v.items?.length && (v.mode === "DM" || v.mode === "CW")) spawnItems(s, v);
  spawn(s, v);
  v.flagWon = v.won = undefined;
  v.skip = VERSUS.skip;
  v.alive = alive(s);
  v.round = (v.round ?? 1) + 1;
  return [];
}

/** The owners (0..7) with a gnome now (CheckPlayersLiving: `obj_query 0 -class Zwerg`, a baby is a class of its own). */
function alive(s: State): number[] {
  const out = new Set<number>();
  for (const g of s.gnomes) if (!g.baby && g.hp > 0 && !g.out) out.add(sideOwner(g.owner));
  return [...out].filter((o) => o >= 0 && o < 8).sort((a, b) => a - b);
}

/** SkirmishState / DeathMatchState / CaptureTheFlagState, once a second: who is out, who has won. */
export function versusTick(s: State): Event[] {
  const v = s.versus;
  if (!v) return [];
  // InitDeathMatch, InitCaptureTheFlag: `ExecuteAll "loadtextwin Start_DM"` (Start_CF), everyone's text window as the
  // game begins.
  if (v.mode !== "SM" && !v.begun) return (v.begun = true), [{ e: "versus", what: "start", owner: -1 }];
  // The flags go along with their carriers, and look round every half second, a won round's too (their own states: the
  // observer's end stops only it).
  if (v.mode === "CF" && s.story.over === undefined) {
    carry(s, v);
    if (!(s.tick % Math.round(VERSUS.flagEvery * TICKS_PER_S))) flagScan(s, v);
  }
  if (v.won !== undefined || s.winners || s.story.over !== undefined || s.tick % Math.round(VERSUS.every * TICKS_PER_S)) return [];
  const ev: Event[] = [];
  // CheckPlayersLiving, its first looks skipped (CheckPlayersLivingMinCount): the owners gone since the last look
  // (PlayerStatus "lose"), then WinStatus.
  const looked = v.skip > 0 ? (v.skip--, false) : true;
  const last = v.alive;
  const now = looked ? alive(s) : last;
  v.alive = now;
  for (const o of last)
    if (!now.includes(o)) {
      // SMPlayerLose of the skirmish's player: GameOver, and the observer is off (state_disable).
      if (v.mode === "SM" && o === 0) {
        v.won = -1;
        if (hasGameOver(s)) ev.push(...gameOver(s));
        else (s.winners = []), ev.push({ e: "won", winners: [] });
        return ev;
      }
      // Another's (DMPlayerLose: theirs the text window Lose_DM, the others' the newsticker's player_lost_N; CFPlayerLose
      // the same, which CFWinCondition means to call: its `lindex PlayerStatus` without the $ never finds a "lose").
      ev.push({ e: "versus", what: "lost", owner: o });
    }
  // CFWinCondition, every look (CheckPlayersLiving's skipped first ones too): WinStatus is FlagStatus, whoever is alive.
  // CFPlayerWin (the winner's Win_CF, the others' player_won_N) and the observer is off; the game goes on (gui_new_game
  // struck out) until Win_CF's Continue.
  if (v.mode === "CF") {
    if (v.flagWon === undefined) return ev;
    v.won = v.flagWon;
    ev.push({ e: "versus", what: "won", owner: v.won });
    return ev;
  }
  // CWWinCondition, every look: WinStatus a side (ours: the original's CheckPlayersLiving gives a seat, the last one
  // alive or 0 once nobody but seat 0's allies is left, which CWPlayerWin reads as a side, "Counters" for 0 and
  // "Terrors" for any other): the side with gnomes standing once the other has none. CWPlayerWin: the winning side's
  // people's Win_CW, the others' "Counters have won" / "Terrors have won"; the observer is off, the game goes on
  // (gui_new_game struck out) until Win_CW's Continue. (CheckHostages and CheckBomb to come.)
  if (v.mode === "CW") {
    const standing = [0, 1].map((t) => now.some((o) => v.sides?.[o] === t));
    const won = looked && standing[0] !== standing[1] ? (standing[0] ? 0 : 1) : -1;
    if (won < 0) return ev;
    v.won = won;
    ev.push({ e: "versus", what: "won", owner: -1, side: won });
    return ev;
  }
  if (!looked) return ev;
  // CheckPlayersLiving's WinStatus: 0 once no owner 1..7 alive is not seat 0's ally; the last one alive when there is
  // one or none (none: nobody).
  let won = now.some((o) => o > 0 && !allied(s, 0, ownerSide(s, o))) ? -1 : 0;
  if (now.length <= 1) won = now.length ? now[0] : -1;
  if (won < 0) return ev;
  v.won = won;
  if (v.mode === "SM") {
    // SMPlayerWin: the player's, the Win_DM text window (the view), the game going on as the original's does (its win
    // ends nothing but the observer); another's, the game over (the player is out already).
    if (won === 0) ev.push({ e: "versus", what: "won", owner: 0 });
    else if (hasGameOver(s)) ev.push(...gameOver(s));
    else (s.winners = []), ev.push({ e: "won", winners: [] });
    return ev;
  }
  // DMWinCondition: DMPlayerWin (the winner's Win_DM, the others' player_won_N), then `gui_new_game`: over for all.
  // (The winner as its seat: the room's seat of that number, a person's or the computer's.)
  ev.push({ e: "versus", what: "won", owner: won });
  s.winners = [won];
  ev.push({ e: "won", winners: [won] });
  return ev;
}
