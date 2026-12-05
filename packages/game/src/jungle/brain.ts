// The colony brain: what an idle gnome does next. A new design (2026-11-07), not the original's script tangle,
// which soft-locked colonies (gnomes starving beside caps they never cooked): one market of jobs, ranked
//   1. its own needs (eat when hungry, sleep when tired),
//   2. food when anyone is hungry and none is cooked (cook caps, else fell a mushroom),
//   3. building sites (bring material, then build),
//   4. the player's orders at workshops,
//   5. digging what the player marked (nearest edge first, so a shaft crossing a tunnel digs the tunnel on the way),
//   6. stock targets (cooked food per gnome, caps for cooking, stems for sites), inventions,
//   7. a stroll.
// Fights come between 1 and 2: a creature the player wants hunted, a troll at a gnome of the colony (help), and
// hamsters for the grill when food runs short; a gnome takes up a club or slingshot lying about before it goes.
// Each job is taken only when its target is reachable and nobody else has it.
// The clock splits the day (data.ts CLOCK, LEISURE): in leisure a gnome sees to its needs and strolls; only in its
// working time does it take work (2 to 6), and then it eats or sleeps only before it would come to harm. With its
// gears off (`auto`) it takes no work by itself at all.
import { chatTopic } from "./mood.ts";
import { attackOrder, attackRefusal } from "./fenris.ts";
import { cureFind } from "./places.ts";
import { BATH, CONQUER, CURE, DIG, RAZE, BEDS, AGENDA, BOULDER, BUILDINGS, type BuildingKind, CLOCK, CREATURE, DISPATCH, TALK, TICKS_PER_S, FIGHT, FOOD, type ItemKind, LEISURE, MONSTERS, PRODUCTS, STOCK, USER, WEAPONS, invSlots } from "./data.ts";
import { type Building, type Creature, type Gnome, type Item, type Job, type State, assignees, workplaceOf, deepenable, diggable, hourOf, random, side, sides, CLAN0, offers, setSlot, energySource, freeBed, bedFor, shelfFor, smartEnough, storable, switchSlot, working, xyOf, mayTake } from "./state.ts";
import { neighbours, reach, stand } from "./world.ts";
import { TILE } from "../world/level.ts";
import { explored, seen } from "./fog.ts";

/** What a building still needs brought for its site, or for the product it makes now. */
export function missing(s: State, b: Building): Partial<Record<ItemKind, number>> {
  // A site waits only for its box (the material went into the box at the workshop); an invention needs none.
  const want = !b.built || !b.order || !side(s, b.owner).known.includes(b.order.item) ? {} : productMaterial(b.order.item);
  const out: Partial<Record<ItemKind, number>> = {};
  for (const [k, n] of Object.entries(want) as [ItemKind, number][]) {
    const lack = n - (b.have[k] ?? 0) - carriedTo(s, b, k);
    if (lack > 0) out[k] = lack;
  }
  return out;
}

/**
 * What the product made now still lacks at the building itself, whatever is on its way: the making starts only on
 * what lies there (rules.ts make). A gnome took the work while another still carried the cap from far off, walked
 * over, found nothing and gave the fire up, and the next did the same (2026-11-22: "no cooking happening");
 * the one who brings the last of it starts the making (rules.ts deliver).
 */
export function short(s: State, b: Building): ItemKind[] {
  const want = !b.built || !b.order || !side(s, b.owner).known.includes(b.order.item) ? {} : productMaterial(b.order.item);
  return (Object.entries(want) as [ItemKind, number][]).filter(([k, n]) => (b.have[k] ?? 0) < n).map(([k]) => k);
}

export function productMaterial(item: string): Partial<Record<ItemKind, number>> {
  if (item in BUILDINGS) return BUILDINGS[item as BuildingKind].material;
  return PRODUCTS[item as ItemKind]?.material ?? {};
}

/** Items of this kind already on their way to the building. */
function carriedTo(s: State, b: Building, kind: ItemKind): number {
  let n = 0;
  for (const g of s.gnomes) {
    const j = g.job;
    if (!j) continue;
    if (j.j === "deliver" && j.building === b.id && g.carry === kind) n++;
    if (j.j === "fetch" && j.then.j === "deliver" && j.then.building === b.id && s.items.find((i) => i.id === j.item)?.kind === kind) n++;
  }
  return n;
}

/** Tiles a gnome stands on to work at a building: its floor row, one beyond each end. */
export const besideBuilding = (s: State, b: Building) => (i: number) => {
  const [x, y] = xyOf(s, i);
  return y === b.y && x >= b.x - 1 && x <= b.x + b.w;
};

/**
 * The marked tiles other gnomes have, each tile alone: two gnomes dig one shaft or tunnel together, side by side
 * (2026-11-15: "two diggles try to dig shaft together but looks like only one is allowed at a time and other
 * waits", "digging in group should be faster like original"); digSpots keeps them level. A tile claimed by a gnome still far off on its way is free to one much nearer: the original hands a mark to
 * the idle gnome with the best path (docs/engine-re.md "The dispatcher's timing"), and ours stood idle at a cave's
 * last tile while one walked over from the camp (2026-11-15: "stop digging the cave exactly when there was a
 * single tile left"). The far one gives way when it finds the near one at it (rules.ts dig).
 */
export function digTaken(s: State, g: Gnome, caves: number[], limit = 1): Set<number> {
  const [mx, my] = xyOf(s, g.at);
  const far = (x: Gnome, t: number) => {
    if (!x.path.length) return false;
    const [tx, ty] = xyOf(s, t), [ox, oy] = xyOf(s, x.at);
    const theirs = (ox - tx) ** 2 + (oy - ty) ** 2, mine = (mx - tx) ** 2 + (my - ty) ** 2;
    // (Or still on its way while this one stands at it: the one beside it in a shaft, moving down, finds it dug.)
    return (theirs > 36 && theirs > mine * 4) || digSpots(s, t).includes(g.at);
  };
  // Full at `limit` diggers: a tile of its own first, then one beside another (up to DIG.crew).
  const at = new Map<number, number>();
  for (const x of s.gnomes) {
    if (x === g || x.job?.j !== "dig") continue;
    const t = x.job.tile;
    if (!far(x, t)) at.set(t, (at.get(t) ?? 0) + 1);
  }
  return new Set([...at].filter(([, n]) => n >= limit).map(([t]) => t));
}

/** Tiles from which a gnome can dig this tile: its open neighbours a gnome can stand in. */
export const digSpots = (s: State, tile: number) => neighbours(s, tile).filter((n) => stand(s, n));
/**
 * The ones it digs it from now, never past a marked tile left behind: a tunnel or a shaft two wide goes on both its
 * tiles at a time, so a step along the lane waits while the tile beside the one it starts from is marked and undug
 * (that one first, dug across), the same digger's (2026-11-15: "A dig two tiles deep on one side only should never
 * happen"; 11-14 "never leaving one of them behind"). Which way the lane runs is read off the marks round the tile,
 * not the map's lattice: a shaft marked a tile off it was dug three deep on one side. A cave's tiles go by their own
 * order (rules.ts dig: the least dug first).
 */
export const digFrom = (s: State, tile: number) => digSpots(s, tile).filter((n) => !behind(s, tile, n));
/**
 * Of those, the ones beside it across its lane: a digger there digs the tile and then, from the same spot, the next
 * along its own side, one move for two tiles (a lone digger otherwise walks over and back at every tile).
 */
export const digAcross = (s: State, tile: number, spots: number[]) => {
  const lane = laneOf(s, tile);
  if (lane !== "h" && lane !== "v") return [];
  return spots.filter((n) => (n === tile - s.w || n === tile + s.w) === (lane === "h"));
};
const markedRock = (s: State, m: number) => diggable(s, m) && sides(s).some((p) => p.marks.includes(m) && !p.caves?.includes(m));
/**
 * Which way a lane of marks through a tile runs: "h" along a row, "v" down a column, "+" where two lanes cross (both
 * ways at least two more), null where it can't tell.
 */
function laneOf(s: State, t: number): "h" | "v" | "+" | null {
  const [tx, ty] = xyOf(s, t);
  const run = (dx: number, dy: number) => {
    let n = 0;
    for (let k = 1; k <= 3; k++) {
      const x = tx + dx * k, y = ty + dy * k;
      if (x < 0 || y < 0 || x >= s.w || y >= s.h) break;
      const m = y * s.w + x;
      // Marked rock, or the lane already dug.
      if (!markedRock(s, m) && s.tiles[m] !== TILE.OPEN) break;
      n++;
    }
    return n;
  };
  const h = run(-1, 0) + run(1, 0), v = run(0, -1) + run(0, 1);
  return h >= 2 && v >= 2 ? "+" : h > v ? "h" : v > h ? "v" : null;
}
const behind = (s: State, t: number, from: number) => digBlockers(s, t, from).length > 0;
/**
 * The marked tiles left behind that keep a tile from being dug from a spot (none: it may be): those of them that can
 * be dug first themselves (where two lanes meet at a corner, each would wait on the other).
 */
export const digBlockers = (s: State, t: number, from: number): number[] =>
  laneBlockers(s, t, from).filter((m) => digSpots(s, m).some((n) => !laneBlockers(s, m, n).length));
function laneBlockers(s: State, t: number, from: number): number[] {
  if (sides(s).some((p) => p.caves?.includes(t))) return [];
  const lane = laneOf(s, t);
  if (!lane) return [];
  const vertical = from === t - s.w || from === t + s.w;
  // Across the lane: catching up. (Where lanes cross, each way is along one of them.)
  if (lane !== "+" && (lane === "v") !== vertical) return [];
  const [fx] = xyOf(s, from);
  const beside = vertical ? [fx > 0 ? from - 1 : -1, fx < s.w - 1 ? from + 1 : -1] : [from - s.w, from + s.w];
  return beside.filter((m) => m >= 0 && m < s.tiles.length && markedRock(s, m));
}
/**
 * Where a gnome stands to dig an open tile of a planned cave deeper: the spots nearest it that a gnome can stand in (in
 * it, beside it, or on the floor under a cave's upper rows with no wall left to hold on to), never one a few tiles off.
 * The original walks each swing to the dig point first (z_dignwalk.tcl dig_continue: `vector_fixdig $digpoint`, a walk
 * whenever it is over 0.5 off) and swings from there; its 3.0 + 2 × exp_Stein (dig_execute) is only how far a practised
 * swing's extra bites go on from the first (rules.ts dig, `more`). A reach of three, six where nothing nearer, had
 * gnomes hack at a cave's tile from three tiles away (2026-11-17 "Diggle digging too far from cave").
 */
export const deepenSpots = (s: State, tile: number): number[] => {
  const [tx, ty] = xyOf(s, tile);
  let out: number[] = [];
  let best = Infinity;
  for (let y = ty - 6; y <= ty + 6; y++)
    for (let x = tx - 6; x <= tx + 6; x++) {
      if (x < 0 || y < 0 || x >= s.w || y >= s.h) continue;
      const d = Math.hypot(x - tx, y - ty);
      // (Ties and a near second: the spots beside it, and the floor's two under a tile over a gnome's head.)
      if (d > 6 || d > best + 0.5) continue;
      const i = y * s.w + x;
      if (!stand(s, i)) continue;
      if (d < best) {
        best = d;
        out = out.filter((o) => Math.hypot((o % s.w) - tx, Math.floor(o / s.w) - ty) <= d + 0.5);
      }
      out.push(i);
    }
  return out;
};


/** How far apart a clan's buildings may lie and still be one settlement to its gnomes (ours). */
const SETTLEMENT = 40;

export function decide(s: State, g: Gnome): Job | null {
  // A baby takes no jobs: it toddles about and sleeps (baby.tcl).
  if (g.baby) return null;
  let r = reach(s, g.at);
  // The Peacers' two met at their camp stay there until their village below is found: its work, food and beds are
  // not theirs yet, whatever way the player has dug down to it (the original wakes the clan's AI only with the
  // second contact, `ai exec 1`, and gives the camp's fire its own ten grilled mushrooms to make from the mushrooms
  // and hamsters within ten of it: Trigger_Urwald.tcl Trigger_FirstContact; The owner 2026-11-14: "shouldn't run errands
  // for their colony below and interact with it until you actually 'discover' the colony below ... just stay there
  // and chill").
  if (g.camp !== undefined && g.owner >= CLAN0 && !s.clans[g.owner - CLAN0]?.active) {
    const [cx, cy] = xyOf(s, g.camp);
    // Strayed from it (a game from before this): back to the camp first.
    if ((Math.abs((g.at % s.w) - cx) > 10 || Math.abs(Math.floor(g.at / s.w) - cy) > 4) && r.has(g.camp)) return { j: "walk", to: g.camp };
    r = new Set([...r].filter((t) => Math.abs((t % s.w) - cx) <= 10 && Math.abs(Math.floor(t / s.w) - cy) <= 4));
    r.add(g.at);
  }
  // Only what the colony sees now is used (FOG_OF_WAR_RE: "only completely visible resources"; fog.ts).
  // A clan keeps to its camp: what lies within ten tiles of its buildings (Trigger_FirstContact gives the clan the
  // mushrooms and hamsters `-range 10` of its fire; the clan neither digs nor builds).
  // A clan with more than one settlement (the Peacers' camp near the top, an outpost, their village far below): a
  // gnome keeps to the one it is at, the buildings within `SETTLEMENT` of the one nearest to it (ours: the scripts'
  // computer has one base, get_core_base_pos; The owner 2026-11-21, the village's gnomes crossing his caves for things
  // lying at the camp).
  const [cgx, cgy] = xyOf(s, g.at);
  const clanB = g.owner >= CLAN0 ? s.buildings.filter((b) => b.owner === g.owner).map((b) => xyOf(s, b.y * s.w + b.x)) : null;
  const nearB = clanB?.length ? clanB.reduce((a, b) => (Math.hypot(b[0] - cgx, b[1] - cgy) < Math.hypot(a[0] - cgx, a[1] - cgy) ? b : a)) : null;
  // (A settlement: the buildings chained to the nearest by gaps of at most `SETTLEMENT`, so a long village is one.)
  let camp = clanB;
  if (clanB && nearB) {
    camp = [nearB];
    for (let k = 0; k < camp.length; k++) for (const o of clanB) if (!camp.includes(o) && Math.hypot(o[0] - camp[k][0], o[1] - camp[k][1]) <= SETTLEMENT) camp.push(o);
  }
  const see = camp
    ? (tile: number) => {
        const [x, y] = xyOf(s, tile);
        return camp.some(([bx, by]) => Math.abs(x - bx) <= 10 && Math.abs(y - by) <= 4);
      }
    : (tile: number) => seen(s, g.owner, tile);
  // Not beside a monster (2026-11-19 22:12: "Wtf is Rachel running to the troll fortress in her free time": the
  // trolls' own grilled hamster, at the troll's feet, was the nearest food). The scripts' searches don't weigh danger
  // (z_spare_procs.tcl sparetime_eat_check: own or no one's, visible, in range); ours leaves alone, by its own choice,
  // what lies within reach of a living monster, as a player would. A direct order still goes anywhere.
  const monstersNear = s.creatures.filter((c) => MONSTERS.includes(c.kind) && c.hp > 0).map((c) => xyOf(s, c.at));
  const safe = (tile: number) => {
    if (!monstersNear.length) return true;
    const [x, y] = xyOf(s, tile);
    return !monstersNear.some(([mx, my]) => Math.abs(mx - x) <= DANGER.x && Math.abs(my - y) <= DANGER.y);
  };
  // Its side's things or nobody's (state.ts mayTake; docs/ownership.md): never the other clan's food by its fire.
  const free = (i: Item) => !i.claim && mayTake(g.owner, i) && r.has(i.at) && see(i.at) && safe(i.at);
  // Nearest by the way there, not as the crow flies (2026-11-17 09:59: "why they keep going to surface for stuff
  // instead of cave with border stone? It's closer for pilze"): a mushroom ten tiles up a long shaft is further than
  // one twenty along the tunnel. The steps a gnome walks or climbs (a breadth-first count over what it can reach);
  // the straight distance only breaks ties, and counts for what lies out of reach.
  let steps: Map<number, number> | null = null;
  const stepsTo = (tile: number): number | undefined => {
    if (!steps) {
      steps = new Map([[g.at, 0]]);
      const queue = [g.at];
      for (let q = 0; q < queue.length; q++) {
        const d = steps.get(queue[q])! + 1;
        for (const n of neighbours(s, queue[q])) if (!steps.has(n) && r.has(n)) steps.set(n, d), queue.push(n);
      }
    }
    return steps.get(tile);
  };
  const nearest = <T>(xs: T[], tile: (t: T) => number): T | null => {
    let best: T | null = null;
    let bd = Infinity;
    const [gx, gy] = xyOf(s, g.at);
    for (const t of xs) {
      const [x, y] = xyOf(s, tile(t));
      const crow = Math.abs(x - gx) + Math.abs(y - gy) * 1.5;
      const d = (stepsTo(tile(t)) ?? 1e6) + crow / 1e4;
      if (d < bd) (bd = d), (best = t);
    }
    return best;
  };
  // A clan's gnome works, eats and sleeps in its own settlement only: the village's gnomes went to the camp's fire
  // and tents far up and back, through the player's caves on the way (2026-11-22: "I still get the Voodoo clan
  // running through my base for no reason").
  const all = s.buildings.filter((b) => b.owner === g.owner && (!camp || camp.some(([bx, by]) => bx === b.x && by === b.y)) && [...r].some(besideBuilding(s, b)));
  // One being packed works no more (its tent sleeps nobody, its bench makes nothing).
  const mine = all.filter((b) => !b.pack);
  const food = s.items.filter((i) => FOOD.includes(i.kind) && free(i));
  // What it carries itself is eaten before anything is looked for (z_spare_procs.tcl sparetime_eat_check and
  // sparetime_eat_start: `inv_list this` / `inv_find this $classname` first, eat_mode "inv"; The owner 2026-11-14 "diggles
  // starving despite having pockets full of food").
  const pocket = g.inv.find((i) => FOOD.includes(i.kind));

  // 1. Needs: at leisure when below LEISURE's marks or as its leisure's plan has it (AGENDA: eat, have fun, sleep,
  // eat; The owner 11-09 01:33 "I haven't seen a single gnome napping after a full clock round"), in working time never.
  const atWork = working(s, g);
  // The original has no meal and no nap in working time at all (zwerg.tcl's idle state: work_dispatch while no leisure
  // is left; eating and sleeping are sparetime states only): who is worked without leisure loses health and strikes.
  let wantEat = !atWork && g.nutrition < LEISURE.eat;
  let wantSleep = !atWork && g.alertness < LEISURE.sleep;
  let wantBath = false;
  if (atWork || g.owner >= CLAN0) g.agenda = undefined;
  else {
    if (!g.agenda) (g.agenda = agendaFor(s, g)), (g.agendaAt = s.tick);
    for (let guard = 0; g.agenda.length && guard < 6; guard++) {
      const a = g.agenda[0];
      if (a === "eat" && g.nutrition < AGENDA.eat && (food.length || pocket)) wantEat = true;
      else if (a === "slp" && g.alertness < AGENDA.sleep) wantSleep = true;
      else if (a === "bth" && !g.spare?.bathed && (g.spare?.dirt ?? 0) >= BATH.wish) wantBath = true;
      else if (a === "fun" && s.tick - (g.agendaAt ?? 0) < AGENDA.funHours * CLOCK.hourTicks) break;
      else {
        g.agenda.shift();
        g.agendaAt = s.tick;
        continue;
      }
      // Taken up now: the plan goes on with the next when it's done.
      g.agenda.shift();
      g.agendaAt = s.tick;
      break;
    }
    // Its plan done and very dirty: a bath all the same (`sparetime_future bth` above a desire of 6).
    if (!g.agenda.length && !g.spare?.bathed && (g.spare?.dirt ?? 0) > BATH.must && !wantEat && !wantSleep) wantBath = true;
  }
  // Hurt, with a hospital of its colony near that has a place free and its healing on: there before anything else
  // (z_spare_main.tcl: at_Hi < 0.97 and sparetime_ill_check make "ill" the only emergency; places.ts cureFind).
  if (!atWork && g.hp < CURE.ill) {
    const cure = cureFind(s, g, r);
    if (cure) return cure;
  }
  if (wantEat && pocket) return { j: "eat", item: pocket.id, inv: true };
  if (wantEat && food.length) {
    const f = nearest(food, (i) => i.at)!;
    return { j: "eat", item: f.id };
  }
  if (wantSleep) {
    // The best free bed it can get to: a bedroom's before a tent's (sparetime_slp_start weighs the way against the
    // bed's gain; ours takes the better bed, since `mine` are only the places within reach), of two alike its
    // partner's room (the way there counts half).
    const mate = (b: Building) => (g.partner && b.guests?.includes(g.partner) ? 1 : 0);
    const place = mine.filter((b) => b.built && !b.pack && freeBed(b) >= 0).sort((a, c) => BEDS[c.kind]!.gain - BEDS[a.kind]!.gain || mate(c) - mate(a))[0];
    if (place) return { j: "sleep", building: place.id, ...(BEDS[place.kind]!.beds.length ? { bed: bedFor(s, place, g) } : {}) };
    // No tent: under a grown mushroom within 10 tiles that no other gnome sleeps at (z_spare_procs.tcl
    // sparetime_slp_start: obj_query -class Pilz -range 10, no Zwerg within 2), else on the spot (the owner 11-08 19:09).
    const [gx, gy] = xyOf(s, g.at);
    const taken = new Set(s.gnomes.filter((o) => o !== g && o.job?.j === "sleep").map((o) => (o.job as { mushroom?: number }).mushroom));
    const shroom = nearest(
      s.mushrooms.filter((m) => {
        const [x, y] = xyOf(s, m.at);
        return m.age > 0 && !taken.has(m.id) && r.has(m.at) && see(m.at) && Math.abs(x - gx) <= 10 && Math.abs(y - gy) <= 10;
      }),
      (m) => m.at,
    );
    return { j: "sleep", building: 0, ...(shroom ? { mushroom: shroom.id } : {}) };
  }
  if (wantBath) {
    // A bath house of the colony with a place free (the privy, the shower, else its place to wait); with none it
    // rubs its face where it stands (sparetime_bth_start / _loop).
    const house = mine.find((b) => b.built && !b.pack && BATH.seats[b.kind] && [0, 1, 2].some((k) => !b.guests?.[k]));
    return house ? { j: "bathe", building: house.id, seat: [0, 1, 2].find((k) => !house.guests?.[k])!, t: 0, had: 0 } : { j: "bathe", t: 0, had: 0 };
  }

  // Just done with a direct order: it stands a moment before the colony's jobs take it (data.ts USER).
  if (s.tick < g.rest) return null;

  // 1b. Fights: running from a monster (a troll, a wuker) when badly hurt, the player's hunts.
  const near = (c: Creature, d: number) => {
    const [cx, cy] = xyOf(s, c.at);
    const [gx, gy] = xyOf(s, g.at);
    return Math.abs(cx - gx) + Math.abs(cy - gy) <= d;
  };
  const monsters = s.creatures.filter((c) => MONSTERS.includes(c.kind));
  if (g.hp < FIGHT.flee && monsters.some((c) => near(c, CREATURE[c.kind].scan + 2))) return { j: "flee" };
  // (At Fenris they fight his feet or hold on to him: fenris.ts attackOrder.)
  const feet = s.story.lava?.hall?.feet ?? [];
  const fighters = (c: Creature) => s.gnomes.filter((x) => (x.job?.j === "fight" && (x.job.creature === c.id || (c.kind === "Fenris" && feet.includes(x.job.creature)))) || (c.kind === "Fenris" && (x.job?.j === "grip" || x.onFenris !== undefined))).length;
  const reachable = (c: Creature) => see(c.at) && (r.has(c.at) || neighbours(s, c.at).some((n) => r.has(n)));
  const armJob = (): Job | null => {
    if (g.weapon || g.inv.some((h) => WEAPONS.includes(h.kind)) || g.inv.length >= invSlots(g.inv)) return null;
    const w = nearest(s.items.filter((i) => WEAPONS.includes(i.kind) && free(i)), (i) => i.at);
    return w ? { j: "arm", item: w.id } : null;
  };
  // (Helping a gnome in a fight is its call, rules.ts callHelp: genericfight.tcl fight_help reaches only the gnomes
  // near the fighter, busy or not; an idle one farther off doesn't come by itself.)
  if (g.hp >= 0.5 && s.tick - g.userAt >= USER.shield) {
    // (Fenris is a monster by his feet: four at him, or the six who hold him on his knees.)
    const most = (c: Creature) => (c.kind === "Fenris" ? (s.story.lava?.hall?.mode === "knee" ? 6 : 4) : MONSTERS.includes(c.kind) ? 4 : 1);
    const hunt = atWork && g.auto ? s.creatures.find((c) => c.hunted && (c.huntedBy ?? 0) === g.owner && !attackRefusal(s, c) && fighters(c) < most(c) && reachable(c)) : undefined;
    const order = hunt && attackOrder(s, g, hunt, false);
    if (hunt && order) return ((MONSTERS.includes(hunt.kind) || (hunt.kind === "Fenris" && order.j === "fight")) && armJob()) || order;
  }
  // Leisure: now and then a chat with another gnome idling at leisure near by (z_spare_talk.tcl sparetime_talk_find:
  // obj_query -class Zwerg -owner own -range 10, the one most willing).
  // Nobody has talked yet at the start: the wish to talk grows first (z_spare_main.tcl: spt_talk_desire 1.0 at the
  // start, a talk only above 5.0, the topics adding up every 5 s), so the first chat is a rest after the game's start,
  // not the moment the opening ends (2026-11-15: "chatter starts so quickly right after cutscene finishes").
  if (!atWork && !g.told && s.tick - (g.talked ?? 0) > TALK.rest && g.idle > 2 && random(s) < TALK.chance) {
    const [gx, gy] = xyOf(s, g.at);
    const partner = nearest(
      s.gnomes.filter((o) => {
        if (o === g || o.baby || o.out || o.owner !== g.owner || o.hp <= 0 || o.sleeping || o.told || working(s, o)) return false;
        // (One leading a chat that goes on a while yet, with room in its round, is as good as an idle one.)
        const leads = o.job?.j === "talk" && o.job.lead && o.job.until - s.tick > TALK.joinLeft && 1 + s.gnomes.filter((x) => x.job?.j === "talk" && x.job.with === o.id).length < TALK.group;
        if (o.job && o.job.j !== "stroll" && !leads) return false;
        if (!leads && s.tick - (o.talked ?? 0) <= TALK.rest) return false;
        const [x, y] = xyOf(s, o.at);
        return y === gy && Math.abs(x - gx) <= TALK.range && r.has(o.at);
      }),
      (o) => o.at,
    );
    if (partner?.job?.j === "talk") return { j: "talk", with: partner.id, lead: false, join: true, topic: partner.job.topic, seed: partner.job.seed, until: partner.job.until };
    if (partner) {
      // What weighs on it comes first, else small talk (sparetime_talk_next; mood.ts chatTopic).
      const said = g.issues ?? [];
      const topic = chatTopic(g, [partner], () => random(s))?.topic ?? "ooi";
      g.issues = [...said, topic].slice(-TALK.memory);
      return { j: "talk", with: partner.id, lead: true, topic, seed: Math.floor(random(s) * 1e9), until: 0, round: 1, led: 1 };
    }
  }
  // Leisure, or the gears off: no work.
  if (!atWork || !g.auto) return null;

  // 0. Its fixed workplace first (docs/original-gameplay.md "The fixed workplace"): that workshop's orders and
  // inventing, fetching its materials itself. With nothing to do there it says why, waits a little, then helps the
  // colony until the workshop has work again (no soft-lock).
  const wp = [workplaceOf(s, g)].find((b) => b && b.built && !b.pack);
  if (wp && !mine.includes(wp)) {
    // No way there (the way dug off, a ladder gone): said, and it helps where it is.
    if (g.wait?.why !== "reach") g.wait = { why: "reach", since: s.tick };
  } else if (wp) {
    let job: Job | null = null;
    let why = "order";
    if (wp.order && wp.order.left !== 0) {
      job = slotWork(s, g, wp, free);
      if (!job) why = Object.keys(missing(s, wp))[0] ?? short(s, wp)[0] ?? "order";
    } else if (side(s, g.owner).controller !== "human") job = inventAt(s, g, wp);
    // (A player's gnome at its workplace invents nothing by itself either: the original takes a "Bp" task only while
    // the player's count on that slot is not 0, genericprod.tcl prod_getitemtask. It did, which is one reason the
    // inventions came "way too quick", the owner 2026-11-13.)
    if (job) {
      g.wait = null;
      return job;
    }
    if (g.wait?.why !== why) g.wait = { why, since: s.tick };
    if (s.tick - g.wait.since < WAIT_TICKS) return null;
  } else g.wait = null;
  // Another's workshop while its gnome is there to work it: only its materials may be brought (our point 5).
  const theirs = (b: Building) => {
    const a = assignees(s, b);
    return a.length > 0 && !a.includes(g);
  };

  // The original's planner gives a job only to a free gnome within a radius of it (the engine: need-scaled; Diggles-
  // Unity WORK_DISPATCHER_NATIVE.md; not a dig mark, see below): far ones wait until someone wanders near or has stood idle a while, so the
  // colony gets round to them rather than all running off at once. The radius grows the longer this gnome idles, so
  // nothing waits for ever (no soft-lock).
  const radius = DISPATCH.radius + g.idle * DISPATCH.grow;
  const inRadius = (t: number) => {
    const [x, y] = xyOf(s, t);
    const [gx, gy] = xyOf(s, g.at);
    return Math.abs(x - gx) + Math.abs(y - gy) * 1.5 <= radius;
  };

  // 2. Food first when someone is hungry and nothing is cooked.
  const hungry = s.gnomes.some((x) => x.owner === g.owner && x.nutrition < LEISURE.eat);
  // The food this gnome could have: what it can get to, what its colony is eating or carrying (not the other clans'
  // at their own fires: stockOf).
  const cooked = s.items.filter((i) => FOOD.includes(i.kind) && (free(i) || s.gnomes.some((x) => x.id === i.claim && x.owner === g.owner))).length + s.gnomes.filter((x) => x.owner === g.owner && x.carry && FOOD.includes(x.carry)).length;
  const fire = mine.find((b) => b.kind === "Feuerstelle" && b.built && (!b.worker || b.worker === g.id));
  const cookJob = (): Job | null => {
    if (!fire) return null;
    const meat = side(s, g.owner).known.includes("Grillhamster") && s.items.some((i) => i.kind === "Hamster" && free(i));
    if (!fire.order) setSlot(fire, meat ? "Grillhamster" : "Grillpilz", 1);
    if (!FOOD.includes(fire.order!.item as ItemKind)) return null;
    let job = workAt(s, g, fire, free);
    // The fire's food has nothing to be made of (two grilled hamsters ordered, no hamster about) and nothing is on
    // the way or begun: one of the other food, so the colony doesn't starve beside its caps; the order stays.
    if (!job && fire.work === 0 && Object.keys(missing(s, fire)).length) {
      const was = fire.order!.item;
      const other = meat && was !== "Grillhamster" ? "Grillhamster" : "Grillpilz";
      const added = !fire.slots[other];
      if (other !== was) {
        if (added) fire.slots = { [other]: 1, ...fire.slots };
        switchSlot(fire, other);
        job = workAt(s, g, fire, free);
        if (!job) {
          if (added) delete fire.slots[other];
          fire.order = null;
          switchSlot(fire, was);
        }
      }
    }
    return theirs(fire) && job?.j !== "fetch" ? null : job;
  };
  // A mushroom its side wants felled (the player's mark is its own side's: docs/ownership.md); and on its own a gnome
  // fells only a wild one or its side's farm's, whose parts are its side's (pilz.tcl: the parts get the mushroom's owner).
  const marked = (m: State["mushrooms"][number]) => m.fell && (m.fellBy ?? 0) === g.owner;
  const ours = (m: State["mushrooms"][number]) => m.farm === undefined || (s.buildings.find((b) => b.id === m.farm)?.owner ?? g.owner) === g.owner;
  const fellJob = (want: (m: State["mushrooms"][number]) => boolean): Job | null => {
    const ms = s.mushrooms.filter((m) => m.age > 0 && !m.claim && want(m) && ours(m) && r.has(m.at) && see(m.at) && safe(m.at));
    const m = nearest(ms, (x) => x.at);
    return m ? { j: "fell", mushroom: m.id } : null;
  };
  if (hungry && cooked === 0) {
    const caps = s.items.filter((i) => i.kind === "Pilzhut" || i.kind === "Hamster").filter(free).length;
    // With caps lying about, nothing is felled for food: they are cooked (by whoever is at the fire, if not by this
    // one). Before, a gnome that found the fire taken felled the nearest mushroom, a farm's seedling too, beside a
    // heap of caps (2026-11-22).
    const job = caps ? cookJob() : (fellJob((m) => m.age >= 2) ?? fellJob(() => true));
    if (job) return job;
  }

  // 3. A box told where to lie (placed in a tunnel as a box): fetched and carried there.
  // A box the player has told where to go is fetched wherever the player has seen it, the grey fog too: the order is
  // the player's, not the colony helping itself to what it sees now (2026-11-14: a tent box ordered set up that
  // lay outside the gnomes' sight was never fetched).
  const told = (i: Item) => !i.claim && r.has(i.at) && (camp ? see(i.at) : explored(s, g.owner, i.at));
  for (const box of s.items) if (box.kind === "Kiste" && box.to !== undefined && box.owner === g.owner && box.at !== box.to && told(box)) return { j: "fetch", item: box.id, then: { j: "lay", to: box.to } };
  // Boxes to set up (evt_autoprod_unpack: carry the box there, then build it up) and buildings to pack.
  for (const b of mine.filter((x) => !x.built)) {
    // Holding this site's box itself (picked up by hand): it carries it there.
    if (b.box && g.box?.id === b.box) return { j: "deliver", building: b.id };
    if (b.box) {
      const box = s.items.find((i) => i.id === b.box);
      if (box && told(box)) return { j: "fetch", item: box.id, then: { j: "deliver", building: b.id } };
      continue;
    }
    if (!b.worker || b.worker === g.id) return { j: "build", building: b.id };
  }
  for (const b of all.filter((x) => x.pack && (!x.worker || x.worker === g.id))) return { j: "pack", building: b.id };
  // A damaged building of ours is mended (evt_autoprod_unpack: hit points under 0.99 make the task a repair), one
  // gnome at it, once the blows have stopped.
  // Its flag pulled down and left (a taking half done, an enemy's pulls given up) is the same task: prod_autorepair
  // pulls it up first (ownerstrength under 0.95), so a building of ours never stays half someone else's.
  for (const b of mine) if (b.built && ((b.hp ?? 1) < RAZE.mended || (b.flag ?? 1) < CONQUER.mend) && !s.gnomes.some((o) => o !== g && (o.job?.j === "repair" || o.job?.j === "raze" || (o.job?.j === "conquer" && o.owner === g.owner)) && o.job.building === b.id)) return { j: "repair", building: b.id };

  // 4. Orders at workshops.
  for (const b of mine.filter((x) => x.built && x.order && x.order.left !== 0 && (!x.worker || x.worker === g.id) && !(g.shun?.building === x.id && s.tick < g.shun.until))) {
    const job = slotWork(s, g, b, free);
    if (job && (!theirs(b) || job.j === "fetch")) return job;
  }

  // Stone wanted at a workplace and none lying about: three knocked out of a boulder the colony sees
  // (z_events.tcl evt_autoprod_mine_new: `mine $obj 3`).
  if (s.boulders?.length && !s.items.some((i) => i.kind === "Stein" && free(i)) && mine.some((b) => b.built && b.order && b.order.left !== 0 && (missing(s, b).Stein ?? 0) > 0)) {
    const b = nearest(s.boulders.filter((x) => x.content > 0 && r.has(x.at) && see(x.at) && !s.gnomes.some((o) => o !== g && o.job?.j === "mine" && o.job.boulder === x.id)), (x) => x.at);
    if (b) return { j: "mine", boulder: b.id, left: BOULDER.auto, t: 0 };
  }
  // Wood or caps wanted at a workplace and none to be had: a grown mushroom felled for them (z_events.tcl
  // evt_autoprod_harvest, a task the planner hands out itself, as it does the boulder's above), one at a time (one
  // mushroom gives several). Until 2026-12-03 only the stock targets below felled for it, after every dig mark: the
  // computer's seat dug on for minutes beside the chopping block's box waiting for its stems.
  for (const k of ["Pilzstamm", "Pilzhut"] as const) {
    if (!mine.some((b) => b.built && b.order && b.order.left !== 0 && (missing(s, b)[k] ?? 0) > 0)) continue;
    if (s.items.some((i) => i.kind === k && free(i)) || s.gnomes.some((x) => x.owner === g.owner && (x.carry === k || x.job?.j === "fell"))) continue;
    const job = fellJob((m) => m.age === 3 || marked(m));
    if (job) return job;
  }

  // 5. Digging: the nearest marked tile with an open side to stand at.
  const marks = side(s, g.owner).marks ?? [];
  if (marks.length) {
    const caves = side(s, g.owner).caves ?? [];
    // Rock with a side to stand at, or a planned cave's tunnel tile to dig deeper from where it is.
    // (At any distance: the allocator's radius for a dig mark is always FLT_MAX, docs/engine-re.md "The dispatcher's
    // timing".)
    // (In the lanes' order: digFrom.)
    // (A clan's gnome digs at its own settlement: the clan's marks by its camp far off are the camp's gnomes'. One away
    // from every settlement of its clan digs the marks about where it stands: the tournament's diggers, their lanes
    // marked for them by tourn_2100 far from their breweries; the original's dispatcher hands a dig mark to any gnome of
    // its owner.)
    const away = !!camp && !camp.some(([bx, by]) => Math.hypot(bx - cgx, by - cgy) <= SETTLEMENT);
    const near = (t: number) => {
      if (!camp) return true;
      const [x, y] = xyOf(s, t);
      if (away) return Math.hypot(cgx - x, cgy - y) <= SETTLEMENT;
      return camp.some(([bx, by]) => Math.hypot(bx - x, by - y) <= SETTLEMENT);
    };
    const can = (taken: Set<number>) => marks.filter((t) => !taken.has(t) && near(t) && (diggable(s, t) ? digFrom(s, t).some((n) => r.has(n)) : deepenable(s, t) && deepenSpots(s, t).some((n) => r.has(n))));
    // A tile nobody digs, else one beside another digger (data.ts DIG.crew).
    let open = can(digTaken(s, g, caves));
    if (!open.length) open = can(digTaken(s, g, caves, DIG.crew));
    // The nearest by the straight line, squared (get_digedge the engine: Diggles-Unity DIGGING_MECHANIC.md §1.1;
    // the first found wins a tie).
    const [gx, gy] = xyOf(s, g.at);
    let t: number | null = null;
    let bd = Infinity;
    for (const m of open) {
      const [x, y] = xyOf(s, m);
      const d = (x - gx) ** 2 + (y - gy) ** 2;
      if (d < bd) (bd = d), (t = m);
    }
    if (t !== null) return { j: "dig", tile: t };
  }

  // A guard house with a switch on and nobody on guard (wachhaus.tcl: set_prod_exclusivemode, one guard).
  for (const b of mine) {
    if (b.kind !== "Wachhaus" || !b.built || !b.guard) continue;
    if (s.gnomes.some((x) => x !== g && x.job?.j === "guard" && x.job.building === b.id)) continue;
    return { j: "guard", building: b.id, stops: 0, t: 0, face: -1 };
  }

  // The store: something its switches take in, noted at its last look and still lying there, with a shelf place for
  // it (lager.tcl evt_timer_search, find_items_to_store), the nearest first (prod_store_collect_all_items).
  for (const b of mine) {
    if (b.kind !== "Lager" || !b.built || !b.store?.length || !b.lain?.length) continue;
    const it = nearest(s.items.filter((i) => b.lain!.includes(i.id) && free(i) && storable(s, b, i) && shelfFor(s, b, i.kind) >= 0), (i) => i.at);
    if (it) return { j: "fetch", item: it.id, then: { j: "shelve", building: b.id } };
  }

  // 6. Stock targets and inventions.
  const gnomes = s.gnomes.filter((x) => x.owner === g.owner).length;
  if (cooked < STOCK.foodPerGnome * gnomes) {
    const caps = s.items.filter((i) => i.kind === "Pilzhut" || i.kind === "Hamster").filter(free).length;
    const job = (caps && cookJob()) || null;
    if (job) return job;
    // Meat for the grill: a hamster, while grilled hamster is ordered, or with nothing cooked and no cap to cook
    // (grilling them known); and it is caught (the hamster's own order, into the pocket), never fought with a weapon
    // (2026-11-22: "why is she attacking a hamster", "nothing in the queue that requires hamster", "a pick up,
    // not an attack": the colony had caps lying about).
    const wanted = s.buildings.some((b) => b.owner === g.owner && b.built && !b.pack && b.order?.item === "Grillhamster" && b.order.left !== 0) || (cooked === 0 && !caps && side(s, g.owner).known.includes("Grillhamster"));
    if (wanted && !s.items.some((i) => i.kind === "Hamster" && free(i))) {
      const prey = nearest(s.creatures.filter((c) => c.kind === "Hamster" && !fighters(c) && reachable(c)), (c) => c.at);
      if (prey) return { j: "fight", creature: prey.id, catch: true, lay: true };
    }
  }
  // A weapon lying about: taken along.
  const arm = armJob();
  if (arm) return arm;
  // What can be had: free items this gnome can reach (one lying in a cave nobody can get to doesn't count).
  const avail = (k: ItemKind) => s.items.filter((i) => i.kind === k && free(i)).length + s.gnomes.filter((x) => x.owner === g.owner && x.carry === k).length;
  const caps = avail("Pilzhut");
  const want = (k: ItemKind) => mine.reduce((n, b) => n + (missing(s, b)[k] ?? 0), 0);
  if (caps < Math.max(STOCK.caps, want("Pilzhut")) || want("Pilzstamm") > avail("Pilzstamm") || (cooked < gnomes && caps === 0)) {
    const job = fellJob((m) => m.age === 3 || marked(m));
    if (job) return job;
  }
  const wanted = s.mushrooms.find((m) => marked(m) && m.age > 0 && !m.claim && r.has(m.at) && see(m.at) && inRadius(m.at));
  if (wanted) return { j: "fell", mushroom: wanted.id };
  // Inventions: an idle bench thinks out what its gnome knows enough for (buildings at the fireplace, products where
  // they're made: Grillhamster at the fireplace, the club and slingshot at the stonemason's).
  // Only a computer's colony: the original invents nothing by itself (genericprod.tcl prod_getitemtask: a "Bp" task
  // is taken only while the player's count on that slot is not 0; The owner 2026-11-11 "I thought you have to explicitly
  // select it").
  for (const b of side(s, g.owner).controller === "human" ? [] : mine.filter((x) => x.built && !x.worker && !theirs(x))) {
    const job = inventAt(s, g, b);
    if (job) return job;
  }
  return null;
}

/** How near a monster a thing may lie before a gnome leaves it alone by its own choice (tiles across, up or down). */
const DANGER = { x: 6, y: 3 };

/** A short wait at a fixed workplace with nothing to do before the gnome helps elsewhere. */
const WAIT_TICKS = 5 * TICKS_PER_S;

/** An idle bench's next invention this gnome knows enough for, ordered there. */
function inventAt(s: State, g: Gnome, b: Building): Job | null {
  if (b.order && b.order.left !== 0) return null;
  const known = side(s, g.owner).known;
  for (const item of offers(s, g.owner, b.kind)) {
    if (known.includes(item) || !smartEnough(g, item)) continue;
    setSlot(b, item, 1);
    return { j: "make", building: b.id };
  }
  return null;
}

/**
 * Work on a workshop's slots: the current one, or, when its materials aren't to be had and nothing is done on it yet,
 * the next slot whose are (the original works its task list through; a slot short of material waits its turn).
 */
function slotWork(s: State, g: Gnome, b: Building, free: (i: Item) => boolean): Job | null {
  const job = workAt(s, g, b, free);
  // (Its material on the way: the slot stays, the bringer makes it.)
  if (job || b.work > 0 || (!Object.keys(missing(s, b)).length && short(s, b).length)) return job;
  const cur = b.order?.item;
  for (const item of Object.keys(b.slots)) {
    if (item === cur) continue;
    switchSlot(b, item);
    const other = workAt(s, g, b, free);
    if (other) return other;
  }
  if (cur) switchSlot(b, cur);
  return null;
}

/** Working at a building on its order: fetch what it lacks, else make. */
function workAt(s: State, g: Gnome, b: Building, free: (i: Item) => boolean): Job | null {
  const lack = missing(s, b);
  const kinds = Object.keys(lack) as ItemKind[];
  // (A workplace that runs on energy starts nothing while no source in range holds a job's worth.)
  if (b.work === 0 && energySource(s, b) === null) return null;
  if (!kinds.length) return short(s, b).length ? null : { j: "make", building: b.id };
  const [gx, gy] = xyOf(s, g.at);
  const options = s.items.filter((i) => kinds.includes(i.kind) && free(i));
  // The bar's keeper stays behind the counter while there is beer and guests are in, or no more beer to be had
  // (bar.tcl bar_betrieb: material is only needed with none left, until there are eight).
  if (b.kind === "Bar" && (b.have.Bier ?? 0) > 0 && (b.guests?.some(Boolean) || !options.length)) return { j: "make", building: b.id };
  if (!options.length) return null;
  options.sort((a, c) => {
    const [ax, ay] = xyOf(s, a.at);
    const [cx, cy] = xyOf(s, c.at);
    return Math.abs(ax - gx) + Math.abs(ay - gy) - Math.abs(cx - gx) - Math.abs(cy - gy);
  });
  return { j: "fetch", item: options[0].id, then: { j: "deliver", building: b.id } };
}

/** A leisure's plan by the hours of it left (z_spare_main.tcl `sparetime_future`, data.ts AGENDA). */
function agendaFor(s: State, g: Gnome): string[] {
  const left = g.shift.len >= CLOCK.hours ? 0 : Math.ceil((CLOCK.hours - ((hourOf(s) - g.shift.start + CLOCK.hours) % CLOCK.hours)) - 0.001);
  return left <= 0 ? [] : left === 1 ? [g.alertness < g.nutrition ? "slp" : "eat"] : left === 2 ? ["eat", "slp", "eat"] : left === 3 ? ["eat", "fun", "slp"] : left === 4 || (g.spare?.dirt ?? 0) < BATH.wish ? ["eat", "fun", "slp", "eat"] : ["eat", "fun", "slp", "bth", "eat"];
}
