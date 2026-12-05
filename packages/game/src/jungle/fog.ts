// The fog of war, per player (FOG_OF_WAR_RE, Diggles-Unity's decompilation of CFogOfWar): one byte per tile,
// 0 black (never seen), 1 grey (seen before), up to 255 in sight; everything fades by 4 every 4th tick to grey, and
// whatever a revealer's rays reach goes back to 255. A ray from a gnome's head runs out its width (gnomes 14×8 tiles:
// zwerg.tcl `set_fogofwar this 14 8`), or 3 tiles into rock, so tunnel walls show a crust but nothing behind
// (RemoveFog 0057e120). Buildings reveal by `tttfow` (techtreetunes.tcl), the campaign's camp by a FogRemover
// (Campaign.tcl: 46×22 at 239,14). A tile counts as seen at 128 or more (the original's object render and picking
// threshold): gnomes use only what is seen ("only completely visible resources will automatically be used").
import { type BuildingKind, TICKS_PER_S, tech } from "./data.ts";
import { type Item, type Mushroom, type State, deepenable, diggable } from "./state.ts";
import { TILE } from "../world/level.ts";
import { SANDBOX } from "../world/sandbox.ts";

export const FOG = {
  every: 4,
  fade: 4,
  seen: 0x80,
  gnome: [14, 8] as const,
  /** techtreetunes.tcl tttfow_x/y; the tent has none there: a small light of our own. */
  building: { Feuerstelle: 15, Zelt: 6, Hauklotz: 12, Steinmetz: 12, Farm: 12, Lager: 20, Grenzstein: 24, Grabstein: 24, Schreinerei: 12, Brauerei: 12, Bar: 12, Aufzug: 8, Wachhaus: 12, Laufrad: 12, Tischlerei: 12, Schmelze: 12, Schmiede: 12, Dampfmaschine: 12, Dampfhammer: 12, Waffenschmiede: 12, Hochofen: 12, Mittelalterschlafzimmer: 10, Mittelalterkueche: 20, Mittelalterwohnzimmer: 10, Mittelalterbad: 10, ...tech((t) => t.fog) } as Partial<Record<BuildingKind, number>>,
  /** Campaign.tcl's FogRemover over the camp (world tiles), and its size. */
  camp: { x: 239, y: 14, w: 46, h: 22 },
  /** How far a ray goes on into rock. */
  crust: 3,
  /** A room's fog lifter looks for a gnome every 20 ticks (Info_Fog_Aufdecker: timer_event evt_fogremove -interval 20);
   * one coupled to another (koppeln) finds it by its name within 200. */
  lift: 20,
  couple: 200,
};

/** Whether a player sees this tile now (a resource there may be used, a creature there is shown). */
export function seen(s: State, owner: number, tile: number): boolean {
  const f = s.players[owner]?.fog;
  return !f || f[tile] >= FOG.seen;
}

/** Whether a player has seen this tile, now or before (grey fog counts): where orders may go. */
export function explored(s: State, owner: number, tile: number): boolean {
  const f = s.players[owner]?.fog;
  return !f || f[tile] > 0;
}

/** Fresh black fog for a new game. */
export function blackFog(s: State): number[] {
  return new Array(s.w * s.h).fill(0);
}

/** Radial rays from a point (tiles), `sx` wide and `sy` high, stopping `FOG.crust` tiles into rock. */
export function reveal(s: State, fog: number[], cx: number, cy: number, sx: number, sy: number) {
  const n = Math.max(8, Math.floor(Math.max(sx, sy) * Math.PI * 2));
  for (let k = 0; k < n; k++) {
    const t = (k / n) * Math.PI * 2;
    const dx = Math.cos(t) / 1.1;
    const dy = (Math.sin(t) * (sy / sx)) / 1.1;
    let x = cx;
    let y = cy;
    let rock = 0;
    let last = -1;
    for (let step = 0; step <= sx; step++) {
      const tx = Math.floor(x);
      const ty = Math.floor(y);
      if (tx < 0 || ty < 0 || tx >= s.w || ty >= s.h) break;
      const i = ty * s.w + tx;
      fog[i] = 255;
      // The crust counts tiles of rock, not steps ("up to 3 more tiles inside rock", RemoveFog): a steep ray takes
      // several short steps per tile, and counting those left a crust of one or two rows under the floor.
      if (s.tiles[i] !== TILE.OPEN && i !== last && ++rock > FOG.crust) break;
      last = i;
      x += dx;
      y += dy;
    }
  }
}

/** A box ±sx, ±sy about a point, all of it, rock or not (a FogRemover with negative ranges; our reading of the sign: no
 * rays, the whole rectangle). */
export function revealBox(s: State, fog: number[], cx: number, cy: number, sx: number, sy: number) {
  const x0 = Math.max(0, Math.floor(cx - sx));
  const x1 = Math.min(s.w - 1, Math.floor(cx + sx));
  const y0 = Math.max(0, Math.floor(cy - sy));
  const y1 = Math.min(s.h - 1, Math.floor(cy + sy));
  for (let y = y0; y <= y1; y++) fog.fill(255, y * s.w + x0, y * s.w + x1 + 1);
}

/**
 * What a story scene shows is seen (2026-11-22: "everything you just saw in the cutscene you should be able to
 * see on your map right away", grey after a while like any place left), as far as an eye at its trigger sees: a
 * FogRemover's rays there (reveal), some 26 tiles across and 16 up and down (the picture's own shape), each stopping
 * three tiles into the rock as every other eye's does. The view lifts the very same while the scene plays (jungle3d
 * fogOf), so what is seen after is what the scene showed. Until 2026-12-03 both were a round right through the rock,
 * and the opening uncovered the old tunnels under the start (the owner: "you should discover them as you dig").
 */
export const SCENE_SIGHT = { x: 28, y: 18 };
/** Where a scene's sight looks from: its trigger's tile, where in it the template has it (the story event's dx), at a
 * gnome's head (a tile and a half over the floor, as the gnomes' own: fogTick). */
export const sceneEye = (s: State, tile: number, dx = 0.5): [number, number] => [(tile % s.w) + dx, Math.floor(tile / s.w) - 0.5];
export function sceneSeen(s: State, fog: number[], [cx, cy]: [number, number], sx = SCENE_SIGHT.x, sy = SCENE_SIGHT.y) {
  reveal(s, fog, cx, cy, sx, sy);
}

/** Where the camp's fog remover stands (rules' tiles), or null on a level whose script has none. */
export function campAt(s: State): [number, number] | null {
  // The level script's FogRemover: Campaign.tcl's, a sandbox's own (world/sandbox.ts); multiplayer.tcl has none.
  if (s.level.source !== "files" || s.versus) return null;
  const [cx, cy] = s.sandbox ? SANDBOX[s.sandbox.world].fog : [FOG.camp.x, FOG.camp.y];
  const x = cx - s.level.x0;
  const y = cy - s.level.y0;
  return x >= 0 && y >= 0 && x < s.w && y < s.h ? [x, y] : null;
}

/**
 * At the start the first seat sees its start tunnel to the bottom (the owner 11-08 17:19: "on starting more fog should be
 * revealed until the bottom of the starting tunnel"): every open tile joined to the camp through open tiles, within
 * the camp's fog remover's width and 40 rows down, with a one-tile crust of rock around it.
 */
function startTunnel(s: State, fog: number[], [cx, cy]: [number, number]) {
  const seen = new Set<number>();
  const queue: number[] = [];
  // From the open tiles round the remover (it may stand in rock or in the air).
  for (let y = cy - 2; y <= cy + 2; y++)
    for (let x = cx - 4; x <= cx + 4; x++) if (x >= 0 && y >= 0 && x < s.w && y < s.h && s.tiles[y * s.w + x] === TILE.OPEN) queue.push(y * s.w + x);
  for (const q of queue) seen.add(q);
  while (queue.length) {
    const i = queue.pop()!;
    const x = i % s.w;
    const y = Math.floor(i / s.w);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= s.w || ny >= s.h) continue;
        fog[ny * s.w + nx] = 255;
        const n = ny * s.w + nx;
        if (dx && dy) continue;
        if (seen.has(n) || s.tiles[n] !== TILE.OPEN || Math.abs(nx - cx) > FOG.camp.w || ny - cy > 40 || ny < cy - FOG.camp.h) continue;
        seen.add(n);
        queue.push(n);
      }
  }
}

/**
 * A plan made under the black fog keeps only what turns out diggable once seen (the fog-reveal erase of the marks,
 * CFogOfWar::NewVisibleBlock the engine): granite and open rock fall out of it (a cave's open tiles to be dug
 * deeper stay).
 */
function dropUnseenMarks(s: State, p: number) {
  const pl = s.players[p];
  const fog = pl.fog;
  if (!fog || !pl.marks.length) return;
  const keep = pl.marks.filter((i) => fog[i] === 0 || diggable(s, i) || deepenable(s, i));
  if (keep.length === pl.marks.length) return;
  const gone = new Set(pl.marks.filter((i) => !keep.includes(i)));
  pl.marks = keep;
  if (pl.caves) pl.caves = pl.caves.filter((i) => !gone.has(i));
}

/**
 * What a player last saw of the things in the grey fog (the original's CDummyObjMgr: the "ghosts" of `viewinfog`
 * objects, the last seen state, FOG_OF_WAR_RE §4; items, mushrooms and boxes are viewinfog 1: autodef.tcl, pilz.tcl).
 * A thing is copied as its tile leaves sight (the fade passes 128: once, between 127 and 124 after an update), and the
 * copy goes when its place is seen again (the truth shows there) or the thing itself is seen elsewhere. So a cap a
 * hamster ate in the fog still lies there for the player until a gnome looks again (2026-11-09 10:40).
 */
function remember(s: State, p: number, first: boolean) {
  const pl = s.players[p];
  const fog = pl.fog;
  if (!fog) return;
  const memo = (pl.memo ??= { items: [], mushrooms: [] });
  const sees = (t: number) => fog[t] >= FOG.seen;
  // Leaving sight now; on a game from before the memo, everything in the grey once.
  const leaving = (t: number) => (first ? fog[t] > 0 && fog[t] < FOG.seen : fog[t] < FOG.seen && fog[t] >= FOG.seen - FOG.fade);
  const keep = <T extends { id: number; at: number }>(old: T[], live: T[], copy: (x: T) => T): T[] => {
    const seenIds = new Set<number>();
    for (const x of live) if (sees(x.at)) seenIds.add(x.id);
    const out = old.filter((m) => !sees(m.at) && !seenIds.has(m.id));
    const have = new Set(out.map((m) => m.id));
    for (const x of live) if (leaving(x.at) && !have.has(x.id)) out.push(copy(x));
    return out;
  };
  const items = keep(memo.items, s.items, (i) => ({ ...i, claim: 0 }));
  const mushrooms = keep(memo.mushrooms, s.mushrooms, (m) => ({ ...m, claim: 0, fell: false }));
  // Unchanged lists stay the same objects (the state's patches stay small).
  if (items.length !== memo.items.length || items.some((x, k) => x !== memo.items[k])) memo.items = items;
  if (mushrooms.length !== memo.mushrooms.length || mushrooms.some((x, k) => x !== memo.mushrooms[k])) memo.mushrooms = mushrooms;
}

/**
 * The items and mushrooms as a player knows them: those in sight as they are, those in the grey fog as last seen
 * (`remember`), nothing of what was never seen. The view draws these, and a building's place is judged by them.
 */
export function apparent(s: State, seat: number): { items: Item[]; mushrooms: Mushroom[] } {
  const pl = s.players[seat];
  const fog = pl?.fog;
  if (!fog) return { items: s.items, mushrooms: s.mushrooms };
  const sees = (t: number) => fog[t] >= FOG.seen;
  return {
    items: [...s.items.filter((i) => sees(i.at)), ...(pl.memo?.items ?? []).filter((i) => !sees(i.at))],
    mushrooms: [...s.mushrooms.filter((m) => sees(m.at)), ...(pl.memo?.mushrooms ?? []).filter((m) => !sees(m.at))],
  };
}

/**
 * The rooms' fog lifters (infoobjs.tcl Info_Fog_Aufdecker evt_fogremove): the first gnome in its box (of its owner, if
 * it names one) makes it that gnome's player's light, `xr` by `yr`, until a check finds nobody there; a grey one only
 * uncovers its box's black fog. One with checks to count is gone after its last. One without sight (`sicht 0`) hands
 * The engine negative ranges (`set_fogofwar this -$xrange -$yrange`), read here as a FogRemover's negative ranges are:
 * its whole box, rock or not (revealBox), as the tournament's lifter down the first lane's shaft (Trigger_Tournament
 * .truereturn.). A lifter coupled to another by name
 * (koppeln: it unsets its own timer, entry_to_connect) never looks by itself: it lights its own box with the other's
 * finds, grey or not, and goes out with it (remote_fogoff); one asleep (inaktiv) looks only once the story wakes it.
 */
function liftTick(s: State) {
  const lifts = s.story.lifts;
  if (!lifts?.length || s.tick % FOG.lift) return;
  for (const l of lifts) {
    if (!l.repeat || l.link !== undefined || l.asleep) continue;
    const g = s.gnomes.find((q) => (l.owner === undefined || q.owner === l.owner) && Math.abs((q.at % s.w) + q.dx - l.x) <= l.xr + l.pre && Math.abs(Math.floor(q.at / s.w) + 0.5 - l.y) <= l.yr + l.pre);
    const coupled = l.name ? lifts.filter((f) => f.link === l.name && Math.hypot(f.x - l.x, f.y - l.y) <= FOG.couple) : [];
    if (!g) {
      delete l.lit;
      for (const f of coupled) delete f.lit;
      continue;
    }
    if (l.grey) {
      const fog = s.players[g.owner]?.fog;
      if (fog) for (let y = Math.max(0, Math.floor(l.y - l.yr)); y <= Math.min(s.h - 1, Math.floor(l.y + l.yr)); y++) for (let x = Math.max(0, Math.floor(l.x - l.xr)); x <= Math.min(s.w - 1, Math.floor(l.x + l.xr)); x++) fog[y * s.w + x] ||= 1;
    } else l.lit = g.owner;
    for (const f of coupled) f.lit = g.owner;
    if (l.repeat > 0) l.repeat--;
  }
  if (lifts.some((l) => !l.repeat)) s.story.lifts = lifts.filter((l) => l.repeat);
}

/** The story wakes the fog lifters of a name (Info_Fog_Aufdecker activate). */
export function wakeLifts(s: State, name: string) {
  for (const l of s.story.lifts ?? []) if (l.name === name) delete l.asleep;
}

/** One update: everything fades, then each player's gnomes, buildings and camp light up their part again. */
export function fogTick(s: State) {
  liftTick(s);
  const camp = campAt(s);
  for (let p = 0; p < s.players.length; p++) {
    let fresh = false;
    const fog = (s.players[p].fog ??= ((fresh = true), blackFog(s)));
    if (fresh && camp && p === 0) startTunnel(s, fog, camp);
    for (let i = 0; i < fog.length; i++) if (fog[i] > 1) fog[i] = Math.max(1, fog[i] - FOG.fade);
    // No fog over the rows above where the story let it begin (set_fow_begin: the end's, finale.ts).
    if (s.level.fow !== undefined) fog.fill(255, 0, Math.max(0, Math.min(fog.length, (s.level.fow - s.level.y0) * s.w)));
    // The campaign's FogRemover belongs to the first seat (owner 0); the others' camps are lit by their gnomes.
    if (camp && p === 0) reveal(s, fog, camp[0] + 0.5, camp[1] + 0.5, FOG.camp.w, FOG.camp.h);
    // The story's fog removers for their while (fogRemover).
    if (p === 0) for (const f of s.story.fog ?? []) if (s.tick < f.until && s.tick >= (f.from ?? 0)) removerLifts(s, fog, f);
    for (const l of s.story.lifts ?? []) if (l.lit === p && !l.grey) (l.sight ? reveal : revealBox)(s, fog, l.x, l.y, l.xr, l.yr);
    for (const g of s.gnomes) {
      if (g.owner !== p) continue;
      // From the head, a tile and a half over the feet (yTop = yF − 12 eighths).
      reveal(s, fog, (g.at % s.w) + g.dx, Math.floor(g.at / s.w) - 0.5, FOG.gnome[0], FOG.gnome[1]);
    }
    for (const b of s.buildings) {
      const r = b.owner === p && b.built ? FOG.building[b.kind] : undefined;
      if (r) reveal(s, fog, b.x + b.w / 2, b.y - 1, r, r);
    }
    dropUnseenMarks(s, p);
    remember(s, p, !s.players[p].memo && !fresh);
  }
  if (s.story.fog?.some((f) => s.tick >= f.until)) s.story.fog = s.story.fog.filter((f) => s.tick < f.until);
}

// ---- the story's fog removers ---------------------------------------------------------------------------------------

/** A fog remover that stays (FogRemover `timer_delete -1`, or never told to go). */
export const FOREVER = 1e12;

type Remover = NonNullable<State["story"]["fog"]>[number];
/** What a remover lifts while it lasts: its sight's rays, or its whole box (a FogRemover with negative ranges). */
const removerLifts = (s: State, fog: number[], f: Remover) => (f.rect ? revealBox : reveal)(s, fog, f.x, f.y, f.sx, f.sy);

/**
 * A FogRemover (infoobjs.tcl) as the scripts make one: put at a place (the rules' tiles, its own place, not a tile's
 * corner), `fog_remove 0 xr yr` (positive ranges: its sight's rays, `xr` across and `yr` up and down, each stopping in
 * the rock as an eye's does; negative: its whole box ±|xr| by ±|yr|, rock or not), `timer_delete secs` (−1: it stays).
 * It is the first seat's (owner 0; a co-op room plays that seat). The fog under it lifts at once, not at the next fog
 * tick: the scene it lifts the fog for holds the clock from its own first tick (rules.ts heldTick), and the Gleipnir's
 * tale over the cave paintings was told in the black (2026-12-03 "black screen for gleipnir"). Then it stays
 * lifted while the remover lasts (fogTick). `more`: a later start (`from`: fog_remove_timed), a tag to find it by.
 */
export function fogRemover(s: State, x: number, y: number, xr: number, yr: number, secs = -1, more: { from?: number; tag?: string } = {}) {
  const f: Remover = { x, y, sx: Math.abs(xr), sy: Math.abs(yr), until: secs < 0 ? FOREVER : s.tick + secs * TICKS_PER_S, ...(xr < 0 || yr < 0 ? { rect: true as const } : {}), ...more };
  (s.story.fog ??= []).push(f);
  const fog = s.players[0]?.fog;
  if (fog && (f.from ?? 0) <= s.tick) removerLifts(s, fog, f);
}

/**
 * The story's fog removers, by the object that makes them (classes/story/*.tcl: a trigger's `remove_fow`, a machine's
 * method): each [dx, dy, xr, yr, secs], the remover put at the object's place + {dx dy}, `fog_remove 0 xr yr`,
 * `timer_delete secs` (−1: never deleted). storyfog.test.ts reads them out of the owner's scripts and holds this table
 * to them, so a trigger's lift can't be left out again (until 2026-12-04 five of the jungle's were: the Gleipnir's
 * over the cave paintings, the first contact's, the trolls' fortress's, the fairies' door's and tree's).
 * A remover the script moves before it lifts (Trigger_Crystal_Burg_entdeckt: one FogRemover set three times) is
 * listed at each place. Not here: the removers that are the templates' own objects, which a script only switches on
 * (Trigger_Tournament, Trigger_Auftrag_Odin's sky: tournament.ts; the steam cart's track, Lorenbahn.tcl
 * fog_remove_timed: lore.ts), and the gameplay scripts' (Campaign.tcl's camp: FOG.camp; single_Tutorial.tcl and
 * single_Tournament.tcl: intro.ts; the prologue's hall: prologue.ts).
 */
export const STORY_FOG: Record<string, readonly (readonly [number, number, number, number, number])[]> = {
  // Trigger_Urwald.tcl. Trigger_wusch's at the riddle's barrel (the Schatztonne of owner 6 within 50), Trigger_Gleipnir's
  // at the Info_Pos_Spinne (the cave paintings; urw_6a's camera goes there: Getobjpos Info_Pos_Spinne 0 400). The
  // fairies' door defines remove_fow twice in its obj_init: the second stands (-10 20, 30 by 40).
  Trigger_wusch: [[0, -1, 10, 10, -1]],
  Trigger_wusch2: [[0, 0, 4, 4, -1], [4, 0, 4, 4, -1]],
  Trigger_FirstContact: [[-14, 0, 12, 2, 5]],
  Trigger_Einsiedler_1: [[-10, 0, 10, 2, 5]],
  Trigger_urw_unq_troll_005_Betreten: [[10, 0, 15, 3, 5]],
  Trigger_Urw_unq_feen_Start: [[10, -1, 55, 5, 30]],
  Trigger_Urw_unq_feen_Tuer: [[-10, 20, 30, 40, 30]],
  Trigger_Urw_unq_feen_End: [[10, -1, 55, 5, 30]],
  Trigger_Gleipnir: [[10, -1, -20, -20, 30]],
  Trigger_Fenris_43a: [[0, -3, 30, 30, -1]],
  // Trigger_Schwefel.tcl. The dragon's at the dragon; the bridge's two, the second never deleted (its timer_delete is
  // the first's).
  Trigger_swf_121: [[6, -3, 20, 20, 5], [1, -4, 20, 20, 5]],
  Trigger_Fenris_131a: [[0, -6, 100, 100, -1]],
  Trigger_swf_unq_drache_schlafen: [[0, 0, 20, 10, -1]],
  Trigger_Swf_unq_titanic_pumpe: [[25, 0, 20, 5, 20]],
  Trigger_swf_unq_Pumpitup: [[25, 0, 20, 5, 20]],
  Trigger_Swf_unq_bruecke: [[20, -5, 23, 80, 60], [19, -5, 23, 80, -1]],
  // Trigger_Crystal.tcl, Kristallwelt.tcl.
  Trigger_fog_remover_brains: [[0, 5, 10, 5, 20]],
  Trigger_Brains_139_Betreten: [[-10, -3, 7, 4, 30]],
  Trigger_Crystal_Burg_entdeckt: [[-50, -30, 100, 100, 5], [-40, -20, 100, 100, 5], [-10, -10, 100, 100, 5]],
  Trigger_Fenris_135a: [[0, -3, 50, 50, -1]],
  Trigger_Fenris_144a: [[0, -3, 30, 30, -1]],
  Trigger_Crystal_Brains_Erfindung: [[22, -3, 20, 6, 30]],
  Trigger_Crystal_Lorelei_Entfuehrung: [[57, -24, 20, 15, 30]],
  Trigger_Crystal_Lorelei_Vernichtung: [[0, -5, 15, 15, 30]],
  Trigger_Crystal_160_Hol_Einsturz: [[0, -5, 15, 15, 30]],
  Brainmaschine: [[-20, -4, 50, 20, 5]],
  // Trigger_Lava.tcl, Lavawelt.tcl (the anvil: used without lava, and the lava come). The cathedral bridge's has its
  // timer_delete 180 struck out (`//`): it stays.
  Trigger_Lava_170: [[-10, 0, 20, 12, 20]],
  Trigger_lav_177: [[10, -7, 10, 10, 2], [16, -1, 15, 15, 2]],
  Trigger_lav_183: [[36, -35, 30, 30, 25], [38, -15, 30, 30, 25]],
  Trigger_Fenris_300a: [[0, -3, 30, 30, -1]],
  Trigger_Fog_Remover_Kathedrale: [[-20, -12, -20, -15, -1]],
  Trigger_Fog_Remover_KathedraleBruecke: [[-23, 0, 30, 30, -1]],
  Trigger_Lava_340: [[0, -2, 10, 10, 10]],
  Trigger_Lava_350: [[0, -2, 10, 10, 10]],
  Trigger_Lava_360: [[0, -2, 10, 10, 10]],
  Trigger_Lava_370: [[0, -2, 10, 10, 10]],
  Trigger_Lava_400a: [[0, -2, 20, 20, 10]],
  Trigger_Lava_400b: [[0, -2, 20, 20, 10]],
  Trigger_Fenris_200a: [[0, -3, 30, 30, -1]],
  "Amboss.objaction": [[-4, 19, -3, -3, 15], [1, 17, -2, -14, 15]],
  "Amboss.LavaReady": [[1, 17, -2, -14, 15]],
};

/** An object's fog removers (STORY_FOG), put round its place (the rules' tiles: the object's own place, x and y). */
export function storyFog(s: State, by: keyof typeof STORY_FOG, x: number, y: number) {
  for (const [dx, dy, xr, yr, secs] of STORY_FOG[by] ?? []) fogRemover(s, x + dx, y + dy, xr, yr, secs);
}
