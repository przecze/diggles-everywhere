// The jungle grows as the colony digs: the rules' side of world/growth.ts (the original's StoryMgr and level
// generator). A dig of a planned tunnel tells the story map (DigNotify); every 0.5 s the StoryMgr stamps one waiting
// piece into the tiles (load_next) or, with none waiting, generates at the latched breakthrough (sm_scan,
// generate_next). A stamped piece writes its tiles (template wins, but what is dug stays open) and brings its objects.
import { roomy } from "./world.ts";
import { type Seat } from "@app/kit";
import { type CatPiece, digNotify, generateNext, limitStone, moveMap, nextStamp, pieceObjects, pieceScenery, recordStamp, scan, unpackTiles } from "../world/growth.ts";
import { GROW_MARGIN, type LevelObject, TILE } from "../world/level.ts";
import { seen } from "./fog.ts";
import { type Event, type SceneryBox, type State, addScenery, growRows, placeObjects, random, sceneryBoxes, sceneryDug, side } from "./state.ts";
import { mapMusic } from "./music.ts";

/** Whether a tile (world coordinates) is planned as a tunnel by this side: marked, not as a cave's. */
function tunnel(s: State, owner: number, x: number, y: number): boolean {
  const lx = x - s.level.x0;
  const ly = y - s.level.y0;
  if (lx < 0 || ly < 0 || lx >= s.w || ly >= s.h) return false;
  const i = ly * s.w + lx;
  const p = side(s, owner);
  return p.marks.includes(i) && !p.caves?.includes(i);
}

/** A tile about to be dug by `owner`'s gnome (DigNotify runs before the carve, the marks still on it). */
export function growthDug(s: State, owner: Seat, tile: number) {
  const g = s.growth;
  if (!g || !s.catalog) return;
  const x = (tile % s.w) + s.level.x0;
  const y = Math.floor(tile / s.w) + s.level.y0;
  digNotify(g, x, y, (tx, ty) => tunnel(s, owner, tx, ty));
  // Digging near the window's floor: more rows (the original's map goes on down to 640).
  if (tile / s.w > s.h - GROW_MARGIN / 2) growRows(s, s.h + GROW_MARGIN);
}

/**
 * The clan has left a world (story.tcl check_uebergang, on the crossing's event): the map moves down until the
 * crossing's first marker (Info_Pos_Uebergang_*_1, `row` in the window's tiles) lies 32 rows under its top
 * (`newy = py - 32 - offset`, Reloc_count = int(newy / 4) moves of 4). The world left behind stays in ours (the
 * original drops it with the rows that scroll out); what counts is the room under the new world.
 */
export function mapMoved(s: State, row: number) {
  const g = s.growth;
  if (g) moveMap(g, row + s.level.y0 - 32 - (g.off ?? 0));
  // (The music markers now over the map's top are gone with the rows: music.ts.)
  mapMusic(s);
}

/** How many of these classes the first seat sees (story.tcl obj_count: `-visibility playervisible`). */
function count(s: State, classes: string[]): number {
  let n = 0;
  if (classes.includes("Pilz")) n += s.mushrooms.filter((m) => m.age > 0 && seen(s, 0, m.at)).length;
  for (const it of s.items) if (classes.includes(it.kind) && seen(s, 0, it.at)) n++;
  return n;
}

/**
 * sm_draw_stone -exlimit: stone over these rows from one side of the map to the other, on rock only (the painter
 * leaves open tiles and stone as they are, the engine; the cave's own pieces are stamped over it afterwards).
 */
export function limitBand(s: State, y0: number, y1: number, late = false) {
  if (s.level.stone === undefined) return;
  if (y1 - s.level.y0 + GROW_MARGIN > s.h) growRows(s, y1 - s.level.y0 + GROW_MARGIN);
  for (let y = y0; y < y1; y++)
    for (let x = 0; x < s.w; x++) {
      const i = (y - s.level.y0) * s.w + x;
      if (i < 0 || i >= s.tiles.length) continue;
      // (Laid late, in a game from before: the pieces stamped there keep their own rock, as they went over the stone.)
      if (late && s.level.stamps?.some((p) => s.level.x0 + x >= p.x && s.level.x0 + x < p.x + (p.w ?? 0) && y >= p.y && y < p.y + (p.h ?? 0))) continue;
      if ((s.tiles[i] === TILE.EARTH || s.tiles[i] === TILE.SAND) && limitStone(s.level.stone, s.level.x0 + x, y, y0, y1)) s.tiles[i] = TILE.GRANITE;
    }
}

/** The StoryMgr's idle state, every 0.5 s: one waiting piece stamped, or a generation at a fresh breakthrough. */
export function growthTick(s: State): Event[] {
  const g = s.growth;
  const cat = s.catalog;
  if (!g || !cat || s.tick % 5) return [];
  if (g.start > 0) return g.start--, [];
  const next = nextStamp(g);
  if (next) {
    const p = cat.pieces.find((x) => x.n === next[0]);
    return p ? stampPiece(s, p, next[1], next[2]) : [];
  }
  const cell = scan(g);
  if (!cell) return [];
  // The marks the start's walk needs are the first seat's (the original reads the local player's nibbles).
  const siren = () => (s.story.crystal?.siren ? s.story.crystal.siren.x + s.level.x0 - 0.5 : undefined);
  const r = generateNext(cat, g, { rand: () => random(s), count: (c) => count(s, c), tunnel: (x, y) => tunnel(s, 0, x, y), siren }, cell[0], cell[1]);
  if (r.band) limitBand(s, r.band[0], r.band[1]);
  return [{ e: "generated", pieces: r.pieces.length, utemp: r.utemp, why: r.why, seat: 0 }];
}

/**
 * map_template + the template's script (MapTemplateSet): a piece's tiles written over the world's at (x, y) world
 * tiles, template wins (the engine) but a dug tile stays open (a gnome may stand there) and a transparent one stays
 * as it is; its objects placed; its rect templated and its cells grown.
 */
export function stampPiece(s: State, p: CatPiece, x: number, y: number): Event[] {
  const lx = x - s.level.x0;
  const ly = y - s.level.y0;
  if (ly + p.h + GROW_MARGIN > s.h) growRows(s, ly + p.h + GROW_MARGIN);
  const tiles = unpackTiles(p.t);
  const fl = new Set(p.fl ?? []);
  const deep = new Set(s.deep);
  // The piece's rock that was dug already: what stood on it is gone with it (the view's sweep of a grown level).
  const dug: number[] = [];
  for (let ty = 0; ty < p.h; ty++)
    for (let tx = 0; tx < p.w; tx++) {
      const t = tiles[ty * p.w + tx];
      const wx = lx + tx;
      const wy = ly + ty;
      if (!t || wx < 0 || wy < 0 || wx >= s.w || wy >= s.h) continue;
      const i = wy * s.w + wx;
      if (s.tiles[i] === TILE.OPEN) {
        if (t.tile === TILE.OPEN && t.deep) deep.add(i);
        else if (t.tile !== TILE.OPEN) dug.push(i);
        continue;
      }
      s.tiles[i] = t.tile;
      s.floor[i] = t.tile === TILE.OPEN ? t.floor : 8;
      if (t.tile === TILE.OPEN) {
        (s.wild ??= {})[i] = 1;
        if (fl.has(ty * p.w + tx)) (s.flat ??= {})[i] = 1;
        if (t.deep) deep.add(i);
        // Open now: nothing left to dig there. But a plan under the black fog keeps its marks until the fog lifts
        // there (fog.ts dropUnseenMarks, as the original erases them only in CFogOfWar::NewVisibleBlock): a plan that
        // lost a stretch in the black told where a hollow lay before anyone saw it (2026-11-19 21:59 "Disappearing
        // tunnel plan reveals too early what's behind the veil": a piece stamped under a planned shaft).
        for (const pl of [...s.players, ...s.clans]) if (pl?.marks.includes(i) && (pl as { fog?: number[] }).fog?.[i] !== 0) pl.marks = pl.marks.filter((m) => m !== i);
      }
    }
  s.deep = [...deep];
  // The piece's cracks: open tiles with no two-by-two of open room round them carry water but no gnome (world.ts
  // `tight`; docs/engine-re.md "Where a gnome can walk or climb": the riddle cave's slots).
  for (let ty = -1; ty <= p.h; ty++)
    for (let tx = -1; tx <= p.w; tx++) {
      const wx = lx + tx;
      const wy = ly + ty;
      if (wx < 0 || wy < 0 || wx >= s.w || wy >= s.h) continue;
      const i = wy * s.w + wx;
      if (s.tiles[i] === TILE.OPEN && !roomy(s, i)) (s.tight ??= {})[i] = 1;
    }
  // Into tiles: the corner grid is half a block left of and above the blocks (level.ts).
  const inLevel = (o: LevelObject) => ({ ...o, x: o.x - s.level.x0 + 0.5, y: o.y - s.level.y0 + 0.5 });
  placeObjects(s, pieceObjects(p, x, y).map(inLevel));
  // Its scenery and collision boxes keep buildings out as the start's do (a cave grown later is no freer to build in).
  addScenery(s, pieceScenery(p, x, y).map(inLevel));
  for (const i of dug) sceneryDug(s, i);
  (s.level.stamps ??= []).push({ name: p.n, x, y, w: p.w, h: p.h });
  if (s.growth) recordStamp(s.growth, x, y, p.w, p.h);
  return [{ e: "grew", name: p.n, x, y, seat: 0 }];
}

/**
 * A game from before the pieces kept their blocking things (2026-12-03: the catalogs left out the collision boxes and the
 * scenery, the table knew 53 classes, so only the start's scenery of those kept a building out): every piece of the
 * catalog already in its world (the start's own and those grown since) adds what it lacked, less what was dug since (a
 * tile open now where the piece has rock takes the boxes on it, as a dig does). The start's two pieces beside the
 * catalog (the voodoo camp, urw_unq_vodo_001_a, and the painted cave) stay as they were: only a new game composes them
 * again. Once, for a game whose table now knows the collision boxes.
 */
export function addOldBlockers(s: State) {
  if (s.healed?.blockers || !s.collide?.Info_Coll_a || !s.catalog || !s.level.stamps?.length) return;
  (s.healed ??= {}).blockers = true;
  const near = (a: SceneryBox, b: SceneryBox) => a.every((v, k) => k > 5 || Math.abs((v as number) - (b[k] as number)) < 0.01);
  for (const st of s.level.stamps) {
    const p = s.catalog.pieces.find((x) => x.n === st.name) ?? s.catalog.end?.find((x) => x.n === st.name);
    if (!p?.sc) continue;
    const have = s.scenery ?? [];
    const boxes = sceneryBoxes(pieceScenery(p, st.x, st.y).map((o) => ({ ...o, x: o.x - s.level.x0 + 0.5, y: o.y - s.level.y0 + 0.5 })), s.collide);
    const fresh = boxes.filter((b) => !have.some((h) => near(h, b)));
    if (!fresh.length) continue;
    s.scenery = [...have, ...fresh];
    const tiles = unpackTiles(p.t);
    tiles.forEach((t, c) => {
      const lx = st.x + (c % p.w) - s.level.x0;
      const ly = st.y + Math.floor(c / p.w) - s.level.y0;
      if (t && t.tile !== TILE.OPEN && lx >= 0 && ly >= 0 && lx < s.w && ly < s.h && s.tiles[ly * s.w + lx] === TILE.OPEN) sceneryDug(s, ly * s.w + lx);
    });
  }
}

/**
 * The jungle grown at once, for tests and for looking at a story cave in the real game (scenario "visit:<cave>"): a
 * shaft two tiles wide dug from row 44 down to `depth` at world column `x0`, the way a colony digs it (each dig told to
 * the story map, the pieces streamed out), without the gnomes; `until` ends it sooner, after the first row it holds for.
 */
export function growDown(s: State, x0: number, depth: number, until?: (row: number) => boolean) {
  if (!s.growth || !s.catalog) return;
  const p = s.players[0];
  const lx = x0 - s.level.x0;
  const moved = new Set<string>();
  for (let y = 44; y < depth && y < s.h - 1; y++) {
    for (let yy = y; yy < Math.min(s.h, y + 40); yy++)
      for (const x of [lx, lx + 1]) {
        const i = yy * s.w + x;
        if (s.tiles[i] !== TILE.OPEN && !p.marks.includes(i)) p.marks.push(i);
      }
    for (const x of [lx, lx + 1]) {
      const i = y * s.w + x;
      if (!p.marks.includes(i)) continue;
      growthDug(s, 0, i);
      s.tiles[i] = TILE.OPEN;
      s.floor[i] = 8;
      p.marks = p.marks.filter((m) => m !== i);
    }
    for (let k = 0; k < 400; k++) {
      s.tick++;
      growthTick(s);
      if (!s.growth.buffer.length && k > 10) break;
    }
    // (Past a gate, the bridge or the crystal gate the clan would have moved on, and the map with it: mapMoved.)
    for (const cls of ["Info_Pos_Uebergang_UM_1", "Info_Pos_Uebergang_MK_1", "Info_Pos_Uebergang_KL_1"]) {
      const gate = s.story.infos?.find((i) => i.cls === cls);
      if (gate && !moved.has(cls) && y > gate.y + 8) moved.add(cls), mapMoved(s, Math.floor(gate.y));
    }
    if (until?.(y)) break;
  }
  p.marks = [];
  s.tick = 0;
}
