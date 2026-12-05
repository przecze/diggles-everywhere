// Where a computer clan digs (Scripts/ai/std_ai.tcl analyze_world, called from economy_ai every
// int(50 - fExpandSpeed * 35) * 4 AI ticks, the first time at tick 20; the voodoo clan's fExpandSpeed is 0.2, so
// every 172 ticks of 5 s). The law, not the script's shape:
//  - one field at a time (aDigField): while it is begun and not done nothing new is planned; one nobody touched
//    since it was laid (100 s and more) is taken back and not laid again;
//  - only inside the box round its gnomes, 30 wider and 20 higher each way (0.8 of it for a clan that does not
//    expand), looked at in the tunnel lattice's 2x2 cells;
//  - three kinds of field, each with a worth: a tunnel on from a tunnel's end (up to 6 cells; 2, 6 where it meets a
//    shaft, 12 where it meets another tunnel's end; half a point a cell), a shaft on from a shaft's end (to 14 cells
//    with what is there, 10 of them counted at 0.3; 2 less for each tunnel leaving its end), a cave over a tunnel of
//    more than 4 cells (a tenth of a point for every tunnel cell it has, 1 more for the middle one, 2 for the high
//    one); a tenth less for every cell from the box's middle; tunnels count more where it has more shafts than
//    tunnels and the other way round (3 % a pair, 10 pairs at most);
//  - nothing under a worth of 4, less one for every building it found no room for (failedbuilduptasks); caves
//    count that room need in as well. Rock it can't dig anywhere in a field drops the field.
import { CAVES } from "./data.ts";
import { TILE } from "../world/level.ts";
import { type Command, type Player, type State, caveTiles, caveLips, diggable, isOpen } from "./state.ts";

export const CLAN_DIG = { first: 20, wide: 30, high: 20, tight: 0.8, untouched: 100, least: 4, tunnel: 6, shaft: 14, counted: 10 };

/** The field under way (aDigField, tDigFieldStart) and the one given up (avoid_field). */
export interface DigField {
  tiles: number[];
  start: number;
  cave?: { size: number; x: number; y: number };
  /** Where an idle gnome is sent to start on it (vDigSendPoint), until one went. */
  send?: number;
}
export interface DigMemory {
  field?: DigField;
  avoid?: string[];
  /** Buildings it had no room for at the last look (placeneed). */
  noRoom?: number;
}

/** How often it looks (in AI ticks): DigFrequency. */
export const digEvery = (speed: number) => Math.floor(50 - speed * 35) * 4;

type Cell = "solid" | "tunnel" | "deep" | "rock" | "part";

/**
 * A clan's next digging, if it is time for any: the orders to give (the rules check them as they do a player's), the
 * field remembered in `mem`. `box` is the box round its gnomes in tiles (x0, y0, x1, y1), `expand` its bExpandBase.
 */
export function clanDig(s: State, p: Player, mem: DigMemory, box: [number, number, number, number], expand: boolean, secs: number): Command[] {
  const marks = new Set(p.marks);
  const deep = new Set(s.deep);
  const f = mem.field;
  if (f) {
    const left = f.tiles.filter((t) => marks.has(t) && (diggable(s, t) || isOpen(s, t)));
    const begun = left.length < f.tiles.length || f.tiles.some((t) => isOpen(s, t) && !f.cave);
    if (left.length && begun) return [];
    if (left.length) {
      if (secs < f.start + CLAN_DIG.untouched) return [];
      // Untouched: taken back (delete_dig_field, cave_skin rem), not to be laid again.
      p.marks = p.marks.filter((t) => !f.tiles.includes(t));
      if (p.caves) p.caves = p.caves.filter((t) => !f.tiles.includes(t));
      if (f.cave && p.caveStamps) p.caveStamps = p.caveStamps.filter((c) => !(c.size === f.cave!.size && c.x === f.cave!.x && c.y === f.cave!.y));
      (mem.avoid ??= []).push(f.tiles.join());
    } else if (!f.tiles.every((t) => (f.cave && !caveLips(s, f.cave.size, f.cave.x, f.cave.y).includes(t) ? deep.has(t) : isOpen(s, t)))) {
      // (Never laid: the rules refused it. Not tried again.)
      (mem.avoid ??= []).push(f.tiles.join());
    }
    if (mem.avoid && mem.avoid.length > 12) mem.avoid.shift();
    mem.field = undefined;
  }
  // The box, in cells of the lattice (cell (cx, cy) holds map columns 2cx+1, 2cx+2: corridors on even rows, shafts on
  // even columns, state.ts `pillar`).
  const { x0, y0 } = s.level;
  let [bx0, by0, bx1, by1] = [box[0] - CLAN_DIG.wide, box[1] - CLAN_DIG.high, box[2] + CLAN_DIG.wide, box[3] + CLAN_DIG.high];
  if (!expand) {
    const [mx, my, dx, dy] = [(bx0 + bx1) / 2, (by0 + by1) / 2, ((bx1 - bx0) / 2) * CLAN_DIG.tight, ((by1 - by0) / 2) * CLAN_DIG.tight];
    [bx0, by0, bx1, by1] = [mx - dx, my - dy, mx + dx, my + dy];
  }
  const cell = (t: number, o: number) => (Math.floor(t) + o - 1) >> 1;
  const [cx0, cy0, cx1, cy1] = [cell(Math.max(0, bx0), x0) + 1, cell(Math.max(0, by0), y0) + 1, cell(Math.min(s.w - 1, bx1), x0) - 1, cell(Math.min(s.h - 1, by1), y0) - 1];
  const tilesOf = (cx: number, cy: number): number[] => {
    const out: number[] = [];
    for (const y of [2 * cy + 1 - y0, 2 * cy + 2 - y0]) for (const x of [2 * cx + 1 - x0, 2 * cx + 2 - x0]) if (x >= 0 && y >= 0 && x < s.w && y < s.h) out.push(y * s.w + x);
    return out;
  };
  const memo = new Map<number, Cell>();
  const state = (cx: number, cy: number): Cell => {
    const k = cy * 100000 + cx;
    let v = memo.get(k);
    if (v) return v;
    const ts = tilesOf(cx, cy);
    const open = ts.filter((t) => isOpen(s, t)).length;
    if (ts.length < 4 || cx < cx0 - 1 || cx > cx1 + 1 || cy < cy0 - 1 || cy > cy1 + 1) v = "rock";
    else if (ts.some((t) => deep.has(t) || p.caves?.includes(t))) v = "deep";
    else if (open === 4) v = "tunnel";
    else if (open) v = "part";
    else if (ts.some((t) => !diggable(s, t) && s.tiles[t] !== TILE.EARTH && s.tiles[t] !== TILE.SAND)) v = "rock";
    else v = "solid";
    memo.set(k, v);
    return v;
  };
  const tun = (cx: number, cy: number) => state(cx, cy) === "tunnel";
  let tunnels = 0;
  let hori = 0;
  let vert = 0;
  for (let cy = cy0; cy <= cy1; cy++)
    for (let cx = cx0; cx <= cx1; cx++)
      if (tun(cx, cy)) {
        tunnels++;
        if (tun(cx + 1, cy)) hori++;
        if (tun(cx, cy + 1)) vert++;
      }
  const lean = Math.max(-10, Math.min(10, vert - hori)) * 0.03;
  const [mx, my] = [(cx0 + cx1) / 2, (cy0 + cy1) / 2];
  const need = mem.noRoom ?? 0;
  type Plan = { worth: number; from: [number, number]; cells?: [number, number][]; cave?: { size: number; cx: number; cy: number } };
  const plans: Plan[] = [];
  for (let cy = cy0 + 1; cy < cy1; cy++)
    for (let cx = cx0 + 1; cx < cx1; cx++) {
      if (!tun(cx, cy)) continue;
      const far = (Math.abs(mx - cx) + Math.abs(my - cy)) * -0.1;
      const [L, R, U, D] = [tun(cx - 1, cy), tun(cx + 1, cy), tun(cx, cy - 1), tun(cx, cy + 1)];
      // A tunnel's end: on, away from the tunnel.
      if (cy % 2 === 0 && L !== R) {
        const d = L ? 1 : -1;
        let kind = 0;
        const cells: [number, number][] = [];
        for (let x = cx + d; x > cx0 && x < cx1 && cells.length < CLAN_DIG.tunnel; x += d) {
          const st = state(x, cy);
          if (st === "tunnel") {
            kind = tun(x, cy - 1) || tun(x, cy + 1) ? 6 : 12;
            break;
          }
          // (Not alongside the next corridor up or down where that is dug already.)
          if (st !== "solid" || tun(x, cy - 2) || tun(x, cy + 2)) break;
          kind = 2;
          cells.push([x, cy]);
        }
        if (kind && cells.length) plans.push({ worth: (kind + cells.length * 0.5) * (1 + lean) + far, from: [cx, cy], cells });
      }
      // A shaft's end: on, down or up.
      if (cx % 2 === 0 && U !== D) {
        const d = U ? 1 : -1;
        let len = 0;
        while (len < 11 && tun(cx, cy - d * (len + 1))) len++;
        let kind = 0;
        let past = false;
        const cells: [number, number][] = [];
        for (let y = cy + d; y > cy0 && y < cy1 && len < CLAN_DIG.shaft; y += d) {
          const st = state(cx, y);
          if (past) {
            // Past its length: nothing dug may lie right ahead.
            if (st !== "solid") {
              kind = 0;
              break;
            }
            continue;
          }
          if (st === "tunnel") {
            kind = tun(cx - 1, y) && tun(cx + 1, y) ? 6 : 12;
            break;
          }
          if (st !== "solid" || tun(cx - 2, y) || tun(cx + 2, y)) break;
          kind = 2;
          if (len > CLAN_DIG.counted) past = true;
          else cells.push([cx, y]);
          len++;
        }
        if (kind && cells.length) plans.push({ worth: (kind + Math.min(len, CLAN_DIG.counted) * 0.3 - (L ? 2 : 0) - (R ? 2 : 0)) * (1 - lean) + far, from: [cx, cy], cells });
      }
      // A cave over a long tunnel: the size the run and the rock above allow.
      if (cy % 2 === 0 && cx % 2 !== 0 && L && R && !U && !D) {
        let run = 1;
        while (run < 9 && tun(cx + run, cy) && !tun(cx + run, cy - 1) && !tun(cx + run, cy + 1)) run++;
        if (run <= 4) continue;
        let size = run > 8 ? 2 : run > 6 ? 1 : 0;
        const free = (wide: number, high: number) => {
          for (let i = 1; i < high; i++) for (let j = 0; j < wide; j++) if (state(cx + j, cy - i) !== "solid") return false;
          return true;
        };
        while (size >= 0 && !free([5, 7, 9][size], [3, 3, 5][size])) size--;
        if (size >= 0) plans.push({ worth: tunnels * 0.1 + far + need + size, from: [cx, cy], cave: { size, cx, cy } });
      }
    }
  plans.sort((a, b) => b.worth - a.worth);
  for (const plan of plans) {
    if (plan.worth < CLAN_DIG.least - need) break;
    let tiles: number[];
    let cmds: Command[];
    let cave: DigField["cave"];
    if (plan.cave) {
      // Our stamp (CAVES), its mouth over the run's start as the script's (cx + 1 .. cx + 8 and wider).
      const x = 2 * plan.cave.cx + 1 - x0 + 1 + CAVES[plan.cave.size].rows[0] / 2;
      const y = 2 * plan.cave.cy + 2 - y0;
      const all = caveTiles(s, plan.cave.size, x, y);
      if (!all || all.some((t) => !isOpen(s, t) && !diggable(s, t))) continue;
      const lips = caveLips(s, plan.cave.size, x, y);
      tiles = all.filter((t) => (lips.includes(t) ? !isOpen(s, t) : !deep.has(t)));
      cave = { size: plan.cave.size, x, y };
      cmds = [{ c: "cave", size: plan.cave.size, x, y }];
    } else {
      const all = plan.cells!.flatMap(([x, y]) => tilesOf(x, y));
      if (all.some((t) => !isOpen(s, t) && !diggable(s, t))) continue;
      tiles = all.filter((t) => !isOpen(s, t));
      cmds = plan.cells!.map(([x, y]) => ({ c: "dig", x: 2 * x + 1 - x0, y: 2 * y + 1 - y0, w: 2, h: 2 }));
    }
    if (!tiles.length || mem.avoid?.includes(tiles.join())) continue;
    mem.field = { tiles, start: secs, cave, send: (2 * plan.from[1] + 2 - y0) * s.w + 2 * plan.from[0] + 1 - x0 };
    return cmds;
  }
  return [];
}
