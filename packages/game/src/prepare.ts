// What a new game takes from the owner's files before it starts (no DOM: the page calls it for a game of one's own,
// the multiplayer host for a room): the jungle's level, the templates it grows from, the gnomes' names.
import type { GameSetup } from "@app/kit";
import { parseNames } from "./jungle/state.ts";
import { dressPiece } from "./jungle/dress.ts";
import { type Catalog, withZone } from "./world/growth.ts";
import { introLevel, loadLevel, prologueLevel } from "./world/level.ts";
import { type Skirmish, loadMpMap, mpCatalog, mpLevel, parseSkirmish, versusPlayers } from "./world/multi.ts";
import { type Sandbox, parseSandbox, sandboxLevel } from "./world/sandbox.ts";

type Files = (name: string) => Promise<Uint8Array | null>;

export async function prepare(setup: GameSetup, file: Files): Promise<GameSetup> {
  // A skirmish (world/multi.ts, jungle/versus.ts): its map grown as the original's multiplayer.tcl grows it.
  const sk = parseSkirmish(setup.scenario);
  if (sk && !setup.options?.level) return prepareSkirmish(setup, sk, file);
  // A sandbox (world/sandbox.ts): one of the campaign's worlds with no story, growing as the colony digs.
  const sb = parseSandbox(setup.scenario);
  if (sb && !setup.options?.level) return prepareSandbox(setup, sb, file);
  // The Introduction plays on the surface (world/level.ts introLevel), which never grows; so does the tournament alone
  // ("intro:tournament").
  const intro = setup.scenario === "intro" || !!setup.scenario?.startsWith("intro:");
  const level = setup.options?.level ? null : await (intro ? introLevel(file) : loadLevel(file, setup.seed)).catch(() => null);
  // A new Introduction opens with Odin's two scenes on their own map (jungle/prologue.ts; startseqs.tcl); "intro:lessons"
  // begins with the lessons. Without the opening's templates it begins with the lessons too.
  const prologue = level && setup.scenario === "intro" && !setup.options?.prologue ? await prologueLevel(file).catch(() => null) : null;
  // The templates the jungle grows from as the colony digs (re/tools/world_catalog.ts; world/growth.ts).
  const catalog = level && !intro && !setup.options?.catalog ? await worldCatalog(file) : null;
  const { collide, names } = await shared(setup, file, !!level);
  const players = setup.players.length > 1 && setup.players.slice(1).every((p) => p.controller === "ai") ? setup.players.slice(0, 1) : setup.players;
  return { ...setup, players, options: { ...setup.options, ...(level ? { level } : {}), ...(prologue ? { prologue } : {}), ...(catalog ? { catalog } : {}), ...(collide ? { collide } : {}), ...(names ? { names } : {}) } };
}

/**
 * The templates the campaign's world grows from as the colony digs (re/tools/world_catalog.ts; world/growth.ts): the
 * jungle's, the world under its gate (zone Metall, pieces swf_*: the same map goes on there), the crystal world past the
 * sulphur bridge (Kristall, kris_*), the lava world through the crystal gate (Lava, lava_*), and the end's pieces (zone
 * Ende: the giant elf's castle and Valhalla on the surface, the place of death once the colony is gone; finale.ts).
 * Null without the jungle's.
 */
async function worldCatalog(file: Files): Promise<Catalog | null> {
  const json = (name: string): Promise<Catalog | null> => file(name).then((b) => (b ? JSON.parse(new TextDecoder().decode(b)) : null)).catch(() => null);
  const jungle = await json("world/urwald.json");
  const metal = jungle ? await json("world/metall.json") : null;
  const crystal = metal ? await json("world/kristall.json") : null;
  const lava = crystal ? await json("world/lava.json") : null;
  const ende = lava ? await json("world/ende.json") : null;
  const under = jungle && metal ? withZone(jungle, "Metall", "swf_", metal) : jungle;
  const deeper = under && crystal ? withZone(under, "Kristall", "kris_", crystal) : under;
  const lower = deeper && lava ? withZone(deeper, "Lava", "lava_", lava) : deeper;
  return lower && ende?.pieces.length ? { ...lower, end: ende.pieces } : lower;
}

/**
 * A sandbox's setup (GameScripts/sandbox_<world>.tcl): its level script's start, and the campaign's world catalog
 * without the story's caves (SandboxInit.tcl registers none: no `sm_add_temp`, no `sm_def_temp_group`), so only the
 * worlds' own pieces grow. The player alone. Without the owner's files, nothing to add.
 */
async function prepareSandbox(setup: GameSetup, sb: Sandbox, file: Files): Promise<GameSetup> {
  const players = setup.players.slice(0, 1);
  const level = await sandboxLevel(file, sb.world, setup.seed).catch(() => null);
  const full = level ? await worldCatalog(file) : null;
  if (!level || !full) return { ...setup, players };
  const catalog: Catalog = { ...full, temps: [], groups: {}, ...(full.zones ? { zones: full.zones.map((z) => ({ ...z, temps: [] })) } : {}) };
  const { collide, names } = await shared(setup, file, true);
  return { ...setup, players, options: { ...setup.options, level, catalog, ...(collide ? { collide } : {}), ...(names ? { names } : {}) } };
}

/** What every new game takes besides its level: the scenery that blocks a building's box (re/tools/collide.ts), the
 * gnomes' names by gender (names.txt; the Russian installer's in Windows-1251, the others' in Windows-1252). */
async function shared(setup: GameSetup, file: Files, level: boolean) {
  const collide = level ? await file("world/collide.json").then((b) => (b ? JSON.parse(new TextDecoder().decode(b)) : null)).catch(() => null) : null;
  const ru = !setup.options?.names && !!(await file("data/scripts/text/sequences/urwald_ru.txt").catch(() => null));
  const names = !setup.options?.names ? await file("data/scripts/classes/zwerg/names.txt").then((b) => (b ? parseNames(new TextDecoder(ru ? "windows-1251" : "latin1").decode(b)) : null)).catch(() => null) : null;
  return { collide, names };
}

/**
 * A skirmish's setup (multiplayer.tcl's skirmish branch): the map's script read, its world grown from every world's
 * pieces and the multiplayer templates (`sm_add_zone` × 4, the generator on `$Zone.Std`), the stone and every template
 * stamped. The game keeps, of the catalog, the pieces stamped (what they left open: markWild), the map's world's small
 * tunnel pieces (the dressing of dug tunnels) and the place of death (a lost game's end). The player alone at the
 * screen: the computer seats are the rules' clans (versus.ts). Without the owner's files, nothing to add.
 */
async function prepareSkirmish(setup: GameSetup, sk: Skirmish, file: Files): Promise<GameSetup> {
  const json = (name: string): Promise<Catalog | null> => file(name).then((b) => (b ? JSON.parse(new TextDecoder().decode(b)) : null)).catch(() => null);
  const map = await loadMpMap(file, sk.map);
  const zones = (await Promise.all(["urwald", "metall", "kristall", "lava"].map((n) => json(`world/${n}.json`)))).filter((c): c is Catalog => !!c);
  const multi = await json("world/multi.json");
  // (A skirmish's player alone: its computer seats are clans. A room's seats all, for the rules to tell its people's
  // seats from the computer's: state.ts newState, versusPlayers.)
  const players = sk.mode === "SM" ? versusPlayers(sk, setup.players) : setup.players;
  if (!map || zones.length < 4 || !multi) return { ...setup, players };
  const cat = mpCatalog(zones, multi);
  const level = await mpLevel(file, map, cat, setup.seed).catch(() => null);
  if (!level) return { ...setup, players };
  const stamped = new Set((level.stamps ?? []).map((st) => st.name));
  const prefix = { Urwald: "urw_", Metall: "swf_", Kristall: "kris_", Lava: "lava_" }[map.zone];
  const tod = (await json("world/ende.json"))?.pieces.find((p) => p.n === "unq_tod");
  const catalog: Catalog = { ...cat, pieces: cat.pieces.filter((p) => stamped.has(p.n) || dressPiece(p, prefix)), ...(tod ? { end: [tod] } : {}) };
  const { grown: _g, why: _w, ...lv } = level;
  const { collide, names } = await shared(setup, file, true);
  return { ...setup, players, options: { ...setup.options, level: lv, catalog, ...(collide ? { collide } : {}), ...(names ? { names } : {}) } };
}

/**
 * A saved game's catalog from before it carried the climbable flat walls (v 2, `fl`): each of its pieces gets its own
 * from the owner's catalog files, matched by name (nothing else of it changes); the rules' upgrade then marks them.
 */
export async function renew<S>(state: S, file: (name: string) => Promise<Uint8Array | null>): Promise<S> {
  const cat = (state as { catalog?: Catalog }).catalog;
  const json0 = (name: string): Promise<Catalog | null> => file(name).then((b) => (b ? JSON.parse(new TextDecoder().decode(b)) : null)).catch(() => null);
  // A game from before the crystal world was there (2026-11-22) gets its pieces under its metal world: it goes on
  // past the sulphur bridge where it would have ended.
  if (cat?.zones?.length === 1 && cat.zones[0].name === "Metall" && !(state as { winners?: unknown }).winners) {
    const crystal = await json0("world/kristall.json");
    if (crystal) Object.assign(cat, withZone(cat, "Kristall", "kris_", crystal));
  }
  // And one from before the lava world (2026-12-02) its pieces under the crystal world: it goes on through the crystal
  // gate where it would have ended.
  if (cat?.zones?.length === 2 && cat.zones[1].name === "Kristall" && !(state as { winners?: unknown }).winners) {
    const lava = await json0("world/lava.json");
    if (lava) Object.assign(cat, withZone(cat, "Lava", "lava_", lava));
  }
  // And one from before the end (2026-12-02) the end's pieces: past the lava world's gate it goes on to the giant elf.
  if (cat?.zones?.length === 3 && cat.zones[2].name === "Lava" && !cat.end && !(state as { winners?: unknown }).winners) {
    const ende = await json0("world/ende.json");
    if (ende?.pieces.length) cat.end = ende.pieces;
  }
  // The table of what keeps a building out, as the owner's files have it now (2026-12-03: the collision boxes and 60 more
  // scenery classes), for a game that keeps one.
  const st = state as { collide?: Record<string, number[]> };
  if (st.collide) {
    const collide = (await json0("world/collide.json")) as unknown as Record<string, number[]> | null;
    if (collide && Object.keys(collide).length > Object.keys(st.collide).length) st.collide = collide;
  }
  // The pieces already in this game's world keep what they placed (refresh).
  const stamped = new Set(((state as { level?: { stamps?: { name: string }[] } }).level?.stamps ?? []).map((st) => st.name));
  if (cat && (cat.v ?? 1) >= 3) return refresh(cat, json0, stamped).then(() => state);
  if (!cat) return state;
  const json = (name: string): Promise<Catalog | null> => file(name).then((b) => (b ? JSON.parse(new TextDecoder().decode(b)) : null)).catch(() => null);
  const fresh = [await json("world/urwald.json"), await json("world/metall.json")];
  if (!fresh[0] || (fresh[0].v ?? 1) < 2) return state;
  const pieces = new Map(fresh.flatMap((c) => c?.pieces ?? []).map((p) => [p.n, p]));
  for (const p of cat.pieces) {
    const f = pieces.get(p.n);
    if (!f) continue;
    if (f.fl?.length) p.fl = f.fl;
    // v 3 (2026-11-21): a troll's weapon and shield from its template (troll_init: get_info weapon, shield).
    for (const o of p.o) {
      if (o[0] !== "Troll") continue;
      const same = f.o.find((x) => x[0] === "Troll" && x[1] === o[1] && x[2] === o[2] && x[3] === o[3]);
      const arms = same?.[5] as { weapon?: string; shield?: string } | undefined;
      if (!arms?.weapon && !arms?.shield) continue;
      const extra = (o[5] ?? {}) as Record<string, unknown>;
      if (arms.weapon) extra.weapon = arms.weapon;
      if (arms.shield) extra.shield = arms.shield;
      o[5] = extra;
    }
  }
  cat.v = Math.max(2, Math.min(3, fresh[0].v ?? 2));
  return refresh(cat, json0, stamped).then(() => state);
}

/**
 * v 4 (2026-12-02): a catalog's pieces' things with what the templates say of them since (a lava spring's flow, a
 * flamethrower's times, the fog lifters lit together by name, a haze's own colour): each piece gets its objects from the
 * owner's catalog files, matched by name (a piece already in the world keeps what it placed).
 * v 5 (2026-12-02): and its tiles, where they are not in the world yet: rock of the terrain class 5 is walked on and
 * never dug (world/level.ts nodeGrid; before, our map had it hollow: the sulphur bridge's deck, the crystal brains'
 * ledges, the fourth ring's walls, the giant elf's bridges).
 * v 6 (2026-12-02): Fenris's three hidden halls (lava_unq_fenris_001 to 003, jungle/interludes.ts), added to a catalog
 * that hasn't them: the story stamps them from then on where it goes on (a place it passed already stays without).
 * v 7 (2026-12-03): each piece's things that keep a building out (`sc`: the collision boxes and the scenery with a
 * collision map) and its objects as the templates have them since (the levers' wiring, the world's own ladders); the
 * rules' upgrade adds the blockers of the pieces already in the world (grow.ts addOldBlockers).
 * v 8 (2026-12-03): the place of death (unq_tod, jungle/finale.ts gameOver), added to the end's pieces of a catalog that
 * hasn't it: a colony gone from then on comes to it, and its standing campfire is the player's (`mine`).
 */
async function refresh(cat: Catalog, json0: (name: string) => Promise<Catalog | null>, stamped: Set<string>) {
  const v = cat.v ?? 1;
  if (v < 3 || v >= 8) return;
  const fresh = (await Promise.all(["urwald", "metall", "kristall", "lava"].map((n) => json0(`world/${n}.json`)))).filter((c): c is Catalog => !!c);
  const to = Math.min(...fresh.map((c) => c.v ?? 1));
  if (fresh.length < 4 || to <= v) return;
  const pieces = new Map(fresh.flatMap((c) => c.pieces).map((p) => [p.n, p]));
  if (v < 5)
    for (const p of cat.pieces) {
      const f = pieces.get(p.n);
      if (!f) continue;
      if (f.o.length === p.o.length) p.o = f.o;
      if (to >= 5 && !stamped.has(p.n) && f.w === p.w && f.h === p.h) p.t = f.t;
    }
  if (v < 5 && to >= 5 && cat.end) {
    const ende = await json0("world/ende.json");
    if (ende?.pieces.length) cat.end = ende.pieces;
  }
  if (v < 6 && to >= 6) {
    const have = new Set(cat.pieces.map((p) => p.n));
    for (const n of ["lava_unq_fenris_001", "lava_unq_fenris_002", "lava_unq_fenris_003"]) {
      const f = pieces.get(n);
      if (f && !have.has(n)) cat.pieces.push(f);
    }
  }
  if (v < 7 && to >= 7) {
    const ende = cat.end ? await json0("world/ende.json") : null;
    for (const f of ende?.pieces ?? []) pieces.set(f.n, f);
    for (const p of [...cat.pieces, ...(cat.end ?? [])]) {
      const f = pieces.get(p.n);
      if (!f) continue;
      if (f.sc) p.sc = f.sc;
      if (f.o.length === p.o.length) p.o = f.o;
    }
  }
  if (to >= 8 && cat.end && !cat.end.some((p) => p.n === "unq_tod")) {
    const tod = (await json0("world/ende.json"))?.pieces.find((p) => p.n === "unq_tod");
    if (tod) cat.end.push(tod);
  }
  cat.v = to;
}
