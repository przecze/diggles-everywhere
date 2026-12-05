// The bar (classes/sparetime/bar.tcl): a fun place of a colony's leisure. A guest comes to one of three waiting
// places, is shown a seat by the keeper, orders, is brought its beer and drinks it, again and again until it has had
// enough or nobody comes. The keeper is the gnome working the bar's slot Barbetrieb: the slot is never done, and while
// it is on the keeper stays, with beer behind the counter (its material) for as long as guests come.
//
// The script keeps four lists by guest (who, its state 0..12, a timer of rounds, its beers) and hands each gnome its
// next actions; ours keeps a guest's state in its own job and the keeper's in its, and the bar itself only who has
// which place (Building.guests: seats first, then the waiting places).
import { BAR, GAIN, HOME_VISIT, learn } from "./data.ts";
import { type Building, type Gnome, type Job, type State, at, random, xyOf } from "./state.ts";
import { addMood, expInfl, spare } from "./mood.ts";

type Guest = Extract<Job, { j: "bar" }>;
type Keeping = Extract<Job, { j: "make" }>;

const SEATS = BAR.seats.length;
const PLACES = SEATS + BAR.waits.length;

/** The tile under one of the bar's places (a link's x from its middle), kept on the bar's own tiles. */
export const barTile = (s: State, b: Building, dx: number) => at(s, Math.max(b.x, Math.min(b.x + b.w - 1, Math.floor(b.x + b.w / 2 + dx))), b.y);
const placeX = (place: number) => (place < SEATS ? BAR.seats[place].x : BAR.waits[place - SEATS].x);

/** The bar is open: set up, not being packed, its slot on (get_inactive: get_prod_slot_cnt Barbetrieb). */
export const barOpen = (b: Building) => b.kind === "Bar" && b.built && !b.pack && !!b.slots.Barbetrieb;

/** Its keeper, at the counter (current_worker): the gnome working the bar now, once there. */
export const keeperOf = (s: State, b: Building): Gnome | undefined => s.gnomes.find((g) => g.job?.j === "make" && g.job.building === b.id && g.job.bar !== undefined);

const guestsOf = (s: State, b: Building): { g: Gnome; j: Guest }[] => {
  const out: { g: Gnome; j: Guest }[] = [];
  for (const id of b.guests ?? []) {
    const g = id ? s.gnomes.find((x) => x.id === id) : undefined;
    if (g?.job?.j === "bar" && g.job.building === b.id) out.push({ g, j: g.job });
  }
  return out;
};

/**
 * A bar to go to at leisure (z_spare_fun.tcl sparetime_place_find, bar.tcl reserve_seat): an open one of its colony
 * within the leisure's range with beer behind its counter (a "pub" that needs its material is no place to go) and a
 * waiting place free that it can walk to; the place is the gnome's from now.
 */
export function barVisit(s: State, g: Gnome, reachable: Set<number>): Job | null {
  const [x, y] = xyOf(s, g.at);
  for (const b of s.buildings) {
    if (b.owner !== g.owner || !barOpen(b) || !(b.have.Bier ?? 0)) continue;
    if (Math.abs(b.x + b.w / 2 - x) > HOME_VISIT.range || Math.abs(b.y - y) > HOME_VISIT.range / 2) continue;
    const guests = (b.guests ??= Array.from({ length: PLACES }, () => 0));
    for (let place = SEATS; place < PLACES; place++) {
      const to = barTile(s, b, placeX(place));
      if (guests[place] || !reachable.has(to)) continue;
      guests[place] = g.id;
      return { j: "bar", building: b.id, place, to, st: "wait", t: 0, n: 0, beers: 0 };
    }
  }
  return null;
}

const portion = (g: Gnome) => {
  const sp = spare(g);
  return Math.max(0, sp.portion < 0 ? 1 - g.mood : sp.portion);
};

/**
 * A guest's tick at its place; true when its visit is over (bar.tcl get_next_guest_action, remove_from_guestlist).
 * Round by round: waiting, it gives up when no keeper comes or none shows it a seat; shown one, it takes a free seat;
 * seated, it orders each round until its beer comes; drinking, a sip a round.
 */
export function guestTick(s: State, g: Gnome, j: Guest, b: Building): boolean {
  const over = () => {
    // Enough sips make the bar a fun place had this leisure (sparetime_place_finished).
    if (j.beers > BAR.had) spare(g).st |= 4;
    return true;
  };
  if (!barOpen(b)) return over();
  g.busy++;
  if (++j.t < BAR.round) return false;
  j.t = 0;
  j.n++;
  switch (j.st) {
    case "wait": {
      const keeper = !!keeperOf(s, b);
      if (keeper && !j.keeper) (j.keeper = true), (j.n = 0);
      return j.n > (j.keeper ? BAR.unseated : BAR.noKeeper) ? over() : false;
    }
    case "called": {
      const free = BAR.seats.map((_, k) => k).filter((k) => !b.guests?.[k]);
      if (!free.length) return j.n > BAR.called ? over() : false;
      const k = free[Math.floor(random(s) * free.length)];
      b.guests![j.place] = 0;
      b.guests![k] = g.id;
      Object.assign(j, { place: k, to: barTile(s, b, BAR.seats[k].x), st: "sit", t: -BAR.sit, n: 0 });
      g.busy = 0;
      return false;
    }
    case "sit":
      if (j.beers > BAR.most || j.n > BAR.unserved) return over();
      j.since ??= s.tick;
      addMood(g, portion(g) * BAR.ask);
      return false;
    case "drink":
      j.beers++;
      addMood(g, portion(g) * BAR.sip);
      if (j.n >= BAR.sips) Object.assign(j, { st: "sit", n: 0 });
      return false;
  }
}

/** The beers behind the counter and how many more the keeper wants there (bar_betrieb: material needed below 8). */
export const barStock = (b: Building) => b.have.Bier ?? 0;

/**
 * The keeper's tick at the counter; true when it leaves (bar.tcl get_next_chief_action). Between its pieces of work
 * it weighs what to do: beer for those who ordered (the more orders and beer, the likelier), a seat for the one who
 * waited longest (while a seat is free), wiping a free table or the counter, standing about.
 */
export function keeperTick(s: State, g: Gnome, j: Keeping, b: Building): boolean {
  if (!barOpen(b)) return true;
  g.busy++;
  const k = (j.bar ??= { act: "laze", t: BAR.laze, guests: [] });
  const guests = guestsOf(s, b);
  const gain = (share: number) => learn(g.xp, "Service", GAIN * share);
  k.t++;
  if (k.act === "tap") {
    if (k.t < BAR.tap * k.guests.length) return false;
    // Off with the tray to the first one's table.
    const first = guests.find((x) => x.g.id === k.guests[0]);
    Object.assign(k, { act: "serve", t: 0, table: first ? BAR.seats[first.j.place].table : undefined });
    return false;
  }
  if (k.act === "serve") {
    if (k.t < BAR.walk + BAR.serve) return false;
    // A beer set down before the guest (guest_stateset 11: it takes it up and drinks); one gone meanwhile leaves
    // its beer on the tray, back behind the counter.
    const who = guests.find((x) => x.g.id === k.guests[0]);
    if (who && who.j.st === "sit" && who.j.place < SEATS) {
      Object.assign(who.j, { st: "drink", t: 0, n: 0, since: undefined });
      k.served = (k.served ?? 0) + 1;
      gain(BAR.xp.serve ** k.served);
    } else b.have.Bier = barStock(b) + 1;
    k.guests.shift();
    const next = guests.find((x) => x.g.id === k.guests[0]);
    if (k.guests.length) {
      const table = next ? BAR.seats[next.j.place].table : k.table;
      // The same table: no walk between the two.
      Object.assign(k, { t: table === k.table ? BAR.walk : 0, from: k.table, table });
      return false;
    }
    j.bar = { act: "laze", t: BAR.laze - BAR.walk, guests: [], from: k.table };
    return false;
  }
  // (A table wiped: there first, and back behind the counter after.)
  if (k.t < BAR[k.act] + (k.act === "clean" && k.table !== undefined ? BAR.walk : 0)) return false;
  if (k.act === "show") {
    const who = guests.find((x) => x.g.id === k.guests[0]);
    if (who?.j.st === "wait") Object.assign(who.j, { st: "called", t: 0, n: 0 });
    gain(BAR.xp.show);
  } else if (k.act === "clean") {
    gain(BAR.xp.clean);
    if (k.table !== undefined) return (j.bar = { act: "laze", t: BAR.laze - BAR.walk, guests: [], from: k.table }), false;
  }

  // What next. (prod_getgnomeexper + 0.2, never under 1: `hmax 1.0`, so the keeper's experience hardly tells.)
  const skill = Math.max(1, expInfl(g, "Barbetrieb") + 0.2);
  const orders = guests.filter((x) => x.j.st === "sit" && x.j.since !== undefined).sort((a, c) => a.j.since! - c.j.since!);
  const waited = orders.reduce((n, x) => n + x.j.n, 0);
  const seatFree = BAR.seats.some((_, i) => !b.guests?.[i]) && !guests.some((x) => x.j.st === "called");
  const waiting = seatFree ? guests.filter((x) => x.j.st === "wait" && x.j.keeper).sort((a, c) => c.j.n - a.j.n)[0] : undefined;
  const freeTables = BAR.tables.map((_, t) => t).filter((t) => !guests.some((x) => x.j.place < SEATS && BAR.seats[x.j.place].table === t));
  const beer = barStock(b);
  const weights: [NonNullable<Keeping["bar"]>["act"], number][] = [
    ["tap", orders.length && beer ? (beer + waited) * 0.1 * (skill + 0.3) : 0],
    ["show", waiting ? (waiting.j.n + 1) * 0.5 * (skill + 0.5) : 0],
    ["clean", freeTables.length * 0.25],
    ["laze", Math.max(0, (0.5 + guests.length * 0.2) * (1 - skill))],
  ];
  const sum = weights.reduce((n, [, w]) => n + w, 0);
  // The last beer gone: off for more (set_prod_materialneed), or home when there is none.
  if (!beer) return true;
  let r = random(s) * sum;
  let act: NonNullable<Keeping["bar"]>["act"] = "laze";
  for (const [a, w] of weights) {
    if (w > 0 && r < w) {
      act = a;
      break;
    }
    r -= w;
  }
  if (act === "tap") {
    // One beer for the one who ordered first, a second for its neighbour at the table when that one ordered too, a
    // third for the other table (mostbeercnt: 2 × skill - 1 + a twentieth of the orders and of the beer + up to a half).
    const most = Math.min(2.99, 2 * skill - 1 + waited * 0.05 + beer * 0.05 + random(s) * 0.5);
    const first = orders[0];
    const table = BAR.seats[first.j.place].table;
    const round = [first];
    const mate = orders.find((x) => x !== first && BAR.seats[x.j.place].table === table);
    if (most > 1 && mate) round.push(mate);
    const other = orders.find((x) => BAR.seats[x.j.place].table !== table);
    if (most > round.length && other) round.push(other);
    const n = Math.min(round.length, beer);
    b.have.Bier = beer - n;
    j.bar = { act: "tap", t: 0, guests: round.slice(0, n).map((x) => x.g.id) };
  } else if (act === "show") j.bar = { act: "show", t: 0, guests: [waiting!.g.id] };
  else if (act === "clean") j.bar = { act: "clean", t: 0, guests: [], table: freeTables.length && random(s) < 0.8 ? freeTables[Math.floor(random(s) * freeTables.length)] : undefined };
  else j.bar = { act: "laze", t: 0, guests: [] };
  return false;
}
