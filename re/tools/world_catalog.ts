// The jungle's template catalog for the world's growth (packages/game/src/world/growth.ts), made from the original's
// files: the pieces the level generator grows caves from (Scripts/init/lginit.tcl: Urwald.Std = tcl/urw_gng_*,
// urw_gsg_*, urw_hol_*), each with its size, its doors (Templates/ent/<pmp>.ent `map_entry 1 X Y`, placed as the
// engine's loader the engine places them), the objects of the filter classes it brings (the cost's
// object counts), and what it stamps into the rules' tiles (the whole template composed alone: open / deep / material
// and floor per tile, its objects); and the story's own caves (Scripts/gameplay/CampaignInit.tcl: the jungle's
// `sm_add_temp` registry and the `sm_def_temp_group` composites).
//
//   node --experimental-strip-types re/tools/world_catalog.ts DATA_DIR [ZONE [COLLIDE_JSON]] > game-assets/world/urwald.json
//   (DATA_DIR: the original's data folder, e.g. /data/game/data in dig-local = game-assets/data; COLLIDE_JSON by default
//   DATA_DIR/../world/collide.json; test/catalog.test.ts checks the committed catalogs are this tool's output)
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { type Pmp, compose, parseBdb, parsePmp, templatePmp } from "../../packages/game/src/world/terrain.ts";
import { type LevelObject, nodeGrid, stampObjects } from "../../packages/game/src/world/level.ts";

const data = process.argv[2] ?? "/data/game/data";
// The classes whose things keep a building out (re/tools/collide.ts: the scenery with a collision map and the templates'
// collision boxes), each piece's of them kept for the rules (`sc`); its file beside the catalogs unless given.
const collidePath = process.argv[4] ?? join(data, "..", "world", "collide.json");
const COLLIDE = (existsSync(collidePath) ? JSON.parse(readFileSync(collidePath, "utf8")) : {}) as Record<string, number[]>;
// The zone whose pieces are wanted (lginit.tcl's template groups; CampaignInit.tcl's sm_add_zone): the jungle by
// default, `Metall` for the world beyond the gate (its files begin swf_), `Kristall`, `Lava`, `Ende` (the end's three),
// and `Multi` (skirmish and multiplayer: the seats' start templates and CounterDiggles' own, docs/multiplayer.md).
const ZONE = process.argv[3] ?? "Urwald";
const PRE = ({ Urwald: "urw", Metall: "swf", Kristall: "kris", Lava: "lava", Ende: "unq_ende", Multi: "multi" } as Record<string, string>)[ZONE] ?? "urw";
const T = join(data, "Templates");
/** A file of the original's, whatever the case of its name (the scripts name `multi_kris_start_010_a_6`, the installer
 * has `Multi_kris_start_010_a_6.tcl`; the game's asset slot looks names up without case too). */
const read = (p: string) => {
  if (existsSync(p)) return readFileSync(p);
  const dir = dirname(p);
  const want = basename(p).toLowerCase();
  const hit = existsSync(dir) ? readdirSync(dir).find((f) => f.toLowerCase() === want) : undefined;
  return hit ? readFileSync(join(dir, hit)) : null;
};
const text = (p: string) => {
  const b = read(p);
  return b ? new TextDecoder("latin1").decode(b).replace(/\r/g, "") : null;
};

/** A Tcl list: words split at blanks, {braces} and "quotes" grouping (nested braces kept verbatim inside). */
export function tclList(s: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (i >= s.length) break;
    if (s[i] === "{") {
      let depth = 1;
      const st = ++i;
      while (i < s.length && depth) {
        if (s[i] === "{") depth++;
        else if (s[i] === "}") depth--;
        i++;
      }
      out.push(s.slice(st, i - 1));
    } else if (s[i] === '"') {
      const st = ++i;
      while (i < s.length && s[i] !== '"') i++;
      out.push(s.slice(st, i++));
    } else {
      const st = i;
      while (i < s.length && !/\s/.test(s[i])) i++;
      out.push(s.slice(st, i));
    }
  }
  return out;
}

// ---- lginit.tcl: the filter classes and the jungle's template groups ----
const lginit = text(join(data, "Scripts/init/lginit.tcl"))!;
const filter = tclList(/lg_addfilterclass\s*\{([^}]*)\}/.exec(lginit)![1]);
const tclDir = join(T, "tcl");
const names = readdirSync(tclDir).filter((f) => f.endsWith(".tcl"));
const glob = (pattern: string) => {
  const re = new RegExp("^" + pattern.replace(/\*/g, ".*") + "\\.tcl$");
  return names.filter((n) => re.test(n)).sort().map((n) => n.slice(0, -4));
};
const groups: Record<"Gng" | "Gsg" | "Hol", string[]> = { Gng: glob(`${PRE}_gng_*`), Gsg: glob(`${PRE}_gsg_*`), Hol: glob(`${PRE}_hol_*`) };
// LG_set_templateprops {<tmp> <gc> <lc> <tu>}: the four one-off caves.
const props = new Map<string, { gc?: number; lc?: number; tu?: number }>();
for (const m of lginit.matchAll(new RegExp(`\\{\\s*(${PRE}_\\w+)\\s+(\\S+)\\s+(\\S+)\\s+(\\S+)\\s*\\}`, "g"))) {
  const n = (v: string) => (/^\d+$/.test(v) ? Number(v) : undefined);
  props.set(m[1], { gc: n(m[2]), lc: n(m[3]), tu: n(m[4]) });
}

// ---- CampaignInit.tcl: the jungle's story caves ----
const init = text(join(data, "Scripts/gameplay/CampaignInit.tcl"))!.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
const tempGroups: Record<string, { subs: [string, number, number][]; mat: [number, number, number, number, number][] }> = {};
for (const m of init.matchAll(/sm_def_temp_group\s+(\w+)\s*\{/g)) {
  let i = m.index! + m[0].length;
  let depth = 1;
  const st = i;
  while (depth && i < init.length) {
    if (init[i] === "{") depth++;
    else if (init[i] === "}") depth--;
    i++;
  }
  const subs: [string, number, number][] = [];
  const mat: [number, number, number, number, number][] = [];
  for (const row of tclList(init.slice(st, i - 1))) {
    const f = tclList(row);
    if (f[0] === "mat") {
      for (const r of f.slice(1)) {
        const [t, x, y, w, h] = tclList(r).map(Number);
        mat.push([x, y, x + w, y + h, t]);
      }
    } else if (f.length >= 3) subs.push([f[2], Number(f[0]), Number(f[1])]);
  }
  tempGroups[m[1]] = { subs, mat };
}
interface Temp {
  name: string;
  lo: number;
  hi: number;
  exclusive?: boolean;
  zoneborder?: string;
  stoneidx?: number;
  mindist?: [string, number];
  middist?: number;
  nonrelevant?: number;
  digconnect?: [number, number];
  connect?: string;
  checkalign?: number;
}
const temps: Temp[] = [];
let zone = "";
for (const line of init.split("\n")) {
  const z = /sm_add_zone\s+"?(\w+)"?/.exec(line);
  if (z) zone = z[1];
  const t = /^\s*sm_add_temp\s+(.*)$/.exec(line);
  if (!t || zone !== ZONE) continue;
  const a = tclList(t[1].replace(/;#.*$/, ""));
  const rec: Temp = { name: a[0], lo: 0, hi: 0 };
  let k = 1;
  if (/^-?\d+$/.test(a[k] ?? "")) rec.lo = Number(a[k++]);
  if (/^-?\d+$/.test(a[k] ?? "")) rec.hi = Number(a[k++]);
  for (; k < a.length; k++) {
    switch (a[k]) {
      case "-exclusive": rec.exclusive = a[++k] === "1"; break;
      case "-zoneborder": rec.zoneborder = a[++k]; break;
      case "-stoneidx": rec.stoneidx = Number(a[++k]); break;
      case "-mindist": rec.mindist = [a[++k], Number(a[++k])]; break;
      case "-middist": rec.middist = Number(a[++k]); break;
      case "-nonrelevant": rec.nonrelevant = Number(a[++k]); break;
      case "-digconnect": rec.digconnect = [Number(a[++k]), Number(a[++k])]; break;
      case "-connect": rec.connect = a[++k]; break;
      case "-checkalign": rec.checkalign = Number(a[++k]); break;
    }
  }
  temps.push(rec);
}

// ---- the pieces ----
const bdb = parseBdb(new Uint8Array(read(join(data, "BlockDB1.BDB"))!));
/**
 * Doors from the .ent sidecar (the engine's template loader, the engine :219-346). An entry is a point in pixels (8 a
 * tile); the 4-tile block it falls in, and in that block the edge it is nearest to (the block cut along both
 * diagonals), give the door: the middle of that edge. A door counts only on the piece's border, its side the border's.
 */
const EDGE_MIDDLE: Record<"top" | "right" | "bottom" | "left", [number, number]> = { top: [2, 0], right: [4, 2], bottom: [2, 4], left: [0, 2] };
const blockOf = (px: number) => ((px + (px < 0 ? -7 : 7)) >> 3) & ~3;
const inBlock = (px: number) => ((px % 32) + 32) % 32;
function doors(pmpBase: string, w: number, h: number): [number, number, number][] {
  const ent = text(join(T, "ent", pmpBase + ".ent"));
  const out: [number, number, number][] = [];
  for (const line of ent ? ent.split("\n") : []) {
    const [kind, live, xs, ys] = line.trim().split(/\s+/);
    if (kind !== "map_entry" || live !== "1" || ys === undefined) continue;
    const px = Number(xs);
    const py = Number(ys);
    const nearTopLeft = inBlock(px) + inBlock(py) < 32;
    const edge = inBlock(py) < inBlock(px) ? (nearTopLeft ? "top" : "right") : nearTopLeft ? "left" : "bottom";
    const x = blockOf(px) + EDGE_MIDDLE[edge][0];
    const y = blockOf(py) + EDGE_MIDDLE[edge][1];
    const side = ([[y === 0, 1], [x === 0, 0], [x === w, 2], [y === h, 3]] as const).find(([on]) => on)?.[1];
    if (side !== undefined) out.push([x, y, side]);
  }
  return out;
}

/** Classes the rules don't keep (scenery the view draws from the template itself). */
const SCENERY = /^(Dummy_|Info_Coll)|Moos|LightSrc|DropSrc/;

interface Piece {
  n: string;
  g?: "Gng" | "Gsg" | "Hol";
  w: number;
  h: number;
  d: [number, number, number][];
  oc?: Record<string, number>;
  gc?: number;
  lc?: number;
  tu?: number;
  /**
   * Per tile (w × h, row by row), what it stamps: "." nothing (left as it is), E earth, S sand, G granite; open with
   * its floor 0..8 eighths down: a..i, the same at a cave's depth: j..r. Run-length coded: a code followed by a count
   * stands for that many (growth.ts unpackTiles).
   */
  t: string;
  /** The objects the rules keep, at the template's own coordinates: [class, x, y, z, rot, extra?]. */
  o: (string | number | Record<string, unknown>)[][];
  /** Its scenery that keeps a building out (the classes of collide.json), the same way: [class, x, y, z, rot]. The
   * view draws scenery from the template itself; the rules need only these boxes (state.ts addScenery). */
  sc?: (string | number)[][];
  /**
   * A small tunnel piece's shape for the dressing of dug tunnels (the map beautifier, the engine; Diggles-Unity
   * DIGGING_MECHANIC.md §9 B): per block, row by row, "1" where the block's depth map at sub-cell (3, 3) is the tunnel
   * floor's level 11; only on whole pieces of at most 16 blocks. And how many pieces of scenery its script makes (its deco set: the classes
   * without an obj_init, docs/engine-re.md "The tunnel beautifier's deco set").
   */
  sh?: string;
  nd?: number;
  /**
   * The open tiles (index y × w + x) whose back wall is flat at a tunnel's depth (level.ts nodeGrid `flat`): the
   * pieces of a natural cave's wall a gnome can climb (world.ts `stand`); the rest of a cave's back lies too deep to hold.
   */
  fl?: number[];
}

function piece(name: string, group?: "Gng" | "Gsg" | "Hol"): Piece | null {
  const game = text(join(tclDir, name + ".tcl"));
  const whole = text(join(T, name + ".tcl"));
  if (!game || !whole) return null;
  // The game's version: a split template's header has the size and the whole pmp's name (its doors' .ent).
  const split = /split_template\s+\S+\s+(\S+)\.pmp\s+(\d+)\s+(\d+)/.exec(game);
  const pmpName = templatePmp(whole);
  const pmpBytes = pmpName ? read(join(data, pmpName.replace(/^data\//, ""))) ?? read(join(T, pmpName.replace(/^.*\//, ""))) : null;
  if (!pmpBytes) return null;
  const pmp: Pmp = parsePmp(new Uint8Array(pmpBytes));
  const w = split ? Number(split[2]) : pmp.w;
  const h = split ? Number(split[3]) : pmp.h;
  const base = split ? split[1] : /map_template\s+(\S+)\.pmp/.exec(game)![1].replace(/^.*\//, "");
  // The template alone in earth: its tiles as the rules read them (level.ts nodeGrid), the corners of its blocks.
  const M = 2;
  const world = compose([{ pmp, x: M, y: M }], 0, 0, pmp.w + 2 * M, pmp.h + 2 * M);
  const grid = nodeGrid(bdb, world);
  // Native transparency (the engine): a block whose 2 × 2 terrain window is all 0 isn't written.
  const clear = (bx: number, by: number) => {
    if (bx < 0 || by < 0 || bx >= pmp.w || by >= pmp.h) return true;
    for (let dy = 0; dy <= 1; dy++)
      for (let dx = 0; dx <= 1; dx++) {
        const x = bx + dx;
        const y = by + dy;
        if (x < pmp.w && y < pmp.h && (pmp.terrain[y * pmp.w + x] & 0x7f) !== 0) return false;
      }
    return true;
  };
  let t = "";
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y + M) * world.w + x + M;
      if (clear(x - 1, y - 1) && clear(x, y - 1) && clear(x - 1, y) && clear(x, y)) t += ".";
      else if (grid.open[i]) t += String.fromCharCode(97 + grid.floor[i] + (grid.deep[i] ? 9 : 0));
      else t += ".ESG"[grid.material[i]];
    }
  t = t.replace(/(.)\1{2,}/g, (run, c) => c + run.length);
  const fl: number[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y + M) * world.w + x + M;
      if (grid.open[i] && grid.flat[i] && !(clear(x - 1, y - 1) && clear(x, y - 1) && clear(x - 1, y) && clear(x, y))) fl.push(y * w + x);
    }
  const objs = stampObjects(whole, 0, 0);
  const oc: Record<string, number> = {};
  for (const o of objs) if (filter.includes(o.cls)) oc[o.cls] = (oc[o.cls] ?? 0) + 1;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const o = objs
    .filter((x) => !SCENERY.test(x.cls))
    .map(({ cls, x, y, z, rot, ...extra }) => [cls, r3(x), r3(y), r3(z), r3(rot), ...(Object.keys(extra).length ? [extra] : [])]);
  const sc = objs.filter((x) => x.cls in COLLIDE).map(({ cls, x, y, z, rot }) => [cls, r3(x), r3(y), r3(z), r3(rot)]);
  const p: Piece = { n: name, ...(group ? { g: group } : {}), w, h, d: doors(base, w, h), ...(Object.keys(oc).length ? { oc } : {}), t, o, ...(sc.length ? { sc } : {}), ...(fl.length ? { fl } : {}) };
  if (!split && pmp.w * pmp.h <= 16) {
    p.sh = Array.from(pmp.block, (k) => (k < bdb.count && bdb.aux[k * 89 + 0x1b] === 11 ? "1" : "0")).join("");
    p.nd = (whole.match(/\bnew\s+Dummy_\w+/g) ?? []).length;
  }
  // Hol and Gsg groups: -levelcount 1 (lgtools.tcl LG_set_templategroup); the four one-off caves' own props.
  if (group === "Hol" || group === "Gsg") p.lc = 1;
  const pr = props.get(name);
  if (pr?.gc !== undefined) p.gc = pr.gc;
  if (pr?.lc !== undefined) p.lc = pr.lc;
  if (pr?.tu !== undefined) p.tu = pr.tu;
  return p;
}

const pieces: Piece[] = [];
const seen = new Set<string>();
// The campaign's end (`Ende`, no zone of CampaignInit.tcl's): the single templates its scripts stamp over a blank map
// (story.tcl newsticker_spec Ueber_3: unq_ende, the giant elf's castle on the surface; Trigger_Lava.tcl
// Trigger_Extro_470: unq_ende_seq, Valhalla, and unq_menue under it; story.tcl GameOver: unq_tod, the place of death,
// once the colony is gone).
if (ZONE === "Ende")
  for (const n of ["unq_ende", "unq_ende_seq", "unq_menue", "unq_tod"]) {
    const p = piece(n);
    if (p) pieces.push(p), seen.add(n);
  }
// Skirmish and multiplayer (docs/multiplayer.md): each seat's start template in each world (mpinit.tcl
// create_starttemplatelist: owner0 .. owner7, urw swf kris lava), and CounterDiggles' own pieces its maps name
// (GameScripts/multi_cw_*.tcl: the bomb places, the hostages, the rescue zone). None is in a pool: the multiplayer map
// places them as presets (lg_add_preset) and grows the world's own pieces from their doors.
if (ZONE === "Multi") {
  const mp = text(join(data, "Scripts/init/mpinit.tcl")) ?? "";
  const starts = [...new Set([...mp.matchAll(/\bmulti_\w+_start_\w+/g)].map((m) => m[0]))];
  for (const n of [...starts, "multi_urw_cw_bomb_001_a", "multi_urw_cw_bomb_002_a", "multi_urw_cw_bomb_003_a", "multi_unq_hostage_001", "multi_unq_rescue_001"]) {
    const p = piece(n);
    if (p) pieces.push(p), seen.add(n);
  }
}
// Fenris's three hidden halls (no zone's registry: story.tcl generate_next stamps them with the jungle's first troll
// fortress, the sunken ship's stairs and the crystal world's old castle; world/growth.ts HALLS, jungle/interludes.ts),
// kept with the lava world's pieces, whose names they have.
if (ZONE === "Lava")
  for (const n of ["lava_unq_fenris_001", "lava_unq_fenris_002", "lava_unq_fenris_003"]) {
    const p = piece(n);
    if (p) pieces.push(p), seen.add(n);
  }
for (const g of ["Gng", "Gsg", "Hol"] as const)
  for (const n of groups[g]) {
    const p = piece(n, g);
    if (!p) continue;
    // lg_tp_objfilter {Troll Zwerg} (story.tcl generate_next): no monsters' or gnomes' caves in the growth.
    if (p.oc?.Troll || p.oc?.Zwerg) delete p.g;
    pieces.push(p);
    seen.add(n);
  }
// The story caves' pieces (not in the pool: placed only as the story's), and the single-template ones.
for (const t of temps) {
  const subs = tempGroups[t.name]?.subs.map((s) => s[0]) ?? [t.name];
  for (const n of subs) {
    if (seen.has(n)) continue;
    const p = piece(n);
    if (p) pieces.push(p), seen.add(n);
  }
}
// The sandbox's starts (GameScripts/sandbox_*.tcl: the jungle's SandboxUrw.tcl, the lower worlds' own levels
// CampaignKris.tcl, CampaignLava.tcl, CampaignMet.tcl, each world's `*_unq_start_skirm` and the pieces by it;
// packages/game/src/world/sandbox.ts), with their world's pieces. None is in a pool.
for (const lv of ["SandboxUrw", "CampaignMet", "CampaignKris", "CampaignLava"])
  for (const m of (text(join(data, `Scripts/gameplay/${lv}.tcl`)) ?? "").matchAll(/^\s*set temppos[^;\n]*;\s*call templates\/tcl\/(\w+)\.tcl/gm)) {
    if (!m[1].startsWith(PRE + "_") || seen.has(m[1])) continue;
    const p = piece(m[1]);
    if (p) pieces.push(p), seen.add(m[1]);
  }
// Only the jungle's composites (the other zones' come with their zones).
const jungleGroups = Object.fromEntries(Object.entries(tempGroups).filter(([k]) => temps.some((t) => t.name === k)));
// The steam cart's rails (classes/story/lorenbahn_waypoints.txt, read by Lorenbahn.tcl set_waypoints): each stretch
// `wp <from> <to> <template>` with its points `x y z rotx roty rotz minspeed+ maxspeed+`, relative to that piece's
// Info_Lore_Waypoint; kept as [piece 1..4, [x, y, z, roty, rotz, min+, max+]...] under "<from>_<to>".
const lore: Record<string, [number, ...number[][]]> = {};
if (ZONE === "Metall") {
  let cur: [number, ...number[][]] | null = null;
  for (const line of (text(join(data, "Scripts/classes/story/lorenbahn_waypoints.txt")) ?? "").split("\n")) {
    const w = line.trim().split(/\s+/);
    if (w[0] === "wp") lore[`${w[1]}_${w[2]}`] = cur = [Number(w[3])];
    else if (cur && w.length >= 8 && !Number.isNaN(Number(w[0]))) cur.push([0, 1, 2, 4, 5, 6, 7].map((k) => Math.round(Number(w[k]) * 1000) / 1000));
  }
}
// v 2: the pieces carry `fl` (2026-11-21); v 5: class-5 rock is rock (2026-12-02, prepare.ts refresh); v 6: the lava
// world's has Fenris's three halls (2026-12-02, prepare.ts refresh adds them to an older game's catalog); v 8: the end's
// has the place of death, unq_tod (2026-12-03, prepare.ts refresh adds it to an older game's end).
const out = { v: 8, filter, pieces, temps, groups: jungleGroups, ...(Object.keys(lore).length ? { lore } : {}) };
process.stdout.write(JSON.stringify(out));
const size = (k: keyof Piece) => pieces.reduce((a, p) => a + JSON.stringify(p[k] ?? "").length, 0);
process.stderr.write(`pieces ${pieces.length} (pool ${pieces.filter((p) => p.g).length}), temps ${temps.length}, groups ${Object.keys(jungleGroups).length}; bytes ${JSON.stringify(out).length}: tiles ${size("t")}, objects ${size("o")}, doors ${size("d")}\n`);
for (const p of pieces) if (!p.d.length) process.stderr.write(`no doors: ${p.n} (${p.w}x${p.h})\n`);
