// The player's aggressivity: how many monsters the campaign's caves bring (init/classinit.tcl `def_attrib
// PlayerAggressivity 0 1 0.5`; misc/aggr_events.tcl; docs/original-gameplay.md "How many monsters you meet is
// adaptive"). One number of the player's, 0.5 at the start. A monster a template places carries a range of it
// (`{aggr min} {aggrmax max}`) and is gone 0.2 s after it is made when the player's value lies outside (state.ts
// placeObjects, as each piece of the world is stamped). Killing a monster soon after first meeting it raises the
// value, the more the more dangerous it was; one met and left alive lowers it a little at four times after the
// meeting; a gnome of the player's dying near a foe lowers it, a clan's gnome dying near one raises it; the trolls'
// castle sends more and better-armed guards the higher it is (infoobjs.tcl Info_Pos_TrollSpeier). It changes only
// where the story manager is (`is_storymgr`, `im_in_campaign`): a grown campaign world (State.growth).
import { MONSTERS, TICKS_PER_S } from "./data.ts";
import { atWar } from "./clan.ts";
import { type Creature, type Gnome, type State, CLAN0, aggrOf, random } from "./state.ts";

export { aggrOf };

export const AGGR = {
  /** init_aggr_contact: the range in which its own kind count as its companions, and how dangerous it is. */
  kinds: { Wuker: [5, 1.5], Schwefelwuker: [5, 2], Troll: [15, 3], Spinne: [10, 3], Kristallbrut: [15, 3], Lavabrut: [25, 2], Fresspflanze: [5, 2], Alienpflanze: [5, 3] } as Record<string, [range: number, danger: number]>,
  /** Its default (the hamster's and the caterpillar's). */
  other: [5, 1] as [number, number],
  /** The kinds that call aggr_events.tcl (hamster.tcl, raupe.tcl, pflanzen.tcl, troll.tcl, wuker.tcl, spinne.tcl,
   * brut.tcl): their deaths and their sparing count; any other (the octopus, the dragon, the dummies) never does. */
  counted: ["Hamster", "Raupe", "Troll", "Wuker", "Schwefelwuker", "Spinne", "Kristallbrut", "Lavabrut", "Fresspflanze", "Alienpflanze"] as readonly string[],
  /** check_for_player_contact at each of its kind's checks, by chance (troll.tcl, wuker.tcl 0.3; spinne.tcl 0.2 to
   * 0.3; pflanzen.tcl 0.1; the brood never looks): ours once a second. */
  look: { Troll: 0.3, Wuker: 0.3, Schwefelwuker: 0.3, Spinne: 0.25, Fresspflanze: 0.1, Alienpflanze: 0.1 } as Record<string, number>,
  /** The kinds that meet the player as soon as they find any foe near, the player's or a clan's (brut.tcl
   * find_enemy_near, spinne.tcl's enemy within its scan range: init_aggr_contact); a plant when it opens for one
   * (pflanzen.tcl open_myself). */
  anyFoe: ["Spinne", "Kristallbrut", "Lavabrut"] as readonly string[],
  /** A gnome of the player's within 5 of it, where the player sees it or saw it a moment ago (get_max_fow 10 or more:
   * the fog fades from 255 in sight by 4 every 4th tick). */
  near: 5,
  fow: 10,
  /** Its companions count half each: dangerousness × (1 + 0.5 · companions). */
  companion: 0.5,
  /** After the meeting, at 100 · dangerousness seconds times each of these, a monster still alive is spared. */
  spare: { every: 100, at: [1, 2, 5, 10] },
  /** A kill (within 8 of a gnome of the player's): 0.4 · d · (1.5 − value) · 10^((met − now) / 1800 s) · 0.01, the
   * meeting 150 s earlier when nobody was told to attack it; a monster spared as good as dead (under 0.1) counts so. */
  kill: { factor: 0.4, top: 1.5, unattacked: 150, decade: 1800, scale: 0.01, near: 8, dead: 0.1 },
  /** Spared: −0.0025 · 20 · (1.5 − value) / (d + 16). */
  spared: { factor: 20, plus: 16, scale: 0.0025 },
  /** z_events.tcl: a gnome dying with a monster or a foe's gnome within 8 (in the campaign): the player's −0.01, a
   * clan's +0.005. */
  death: { own: -0.01, clan: 0.005, near: 8 },
  /** def_attrib PlayerAggressivity 0 1: its range. */
  min: 0,
  max: 1,
};

/** Whether the story manager keeps it (a grown campaign world). */
const kept = (s: State) => !!s.growth;

function add(s: State, by: number) {
  s.story.aggr = Math.max(AGGR.min, Math.min(AGGR.max, aggrOf(s) + by));
}

const player = (g: Gnome) => g.owner < CLAN0 && g.hp > 0;
const dist = (s: State, a: number, ax: number, b: number, bx: number) => Math.hypot((a % s.w) + ax - (b % s.w) - bx, Math.floor(a / s.w) - Math.floor(b / s.w));
const playerNear = (s: State, c: Creature, r: number) => s.gnomes.some((g) => player(g) && dist(s, g.at, g.dx, c.at, c.dx) <= r);

/** init_aggr_contact: met now; its kind near it (within its range) meet the player too, each by its own companions. */
function meet(s: State, c: Creature) {
  if (c.met || !AGGR.counted.includes(c.kind)) return;
  const [range, danger] = AGGR.kinds[c.kind] ?? AGGR.other;
  const mates = s.creatures.filter((o) => o !== c && o.kind === c.kind && dist(s, o.at, o.dx, c.at, c.dx) <= range);
  c.met = { at: s.tick, d: danger * (1 + mates.length * AGGR.companion), spared: 0 };
  for (const o of mates) meet(s, o);
}

/** The player told a gnome to attack it (genericfight.tcl fight_startfight with fight_user: im_attacking_you). */
export function attackedByOrder(c: Creature) {
  c.attacked = true;
}

/** Whether it is at a foe the way that meets the player (init_aggr_contact's callers): in a fight with a gnome of the
 * player's (genericfight.tcl fight_startfight), a brood or a spider after any foe, a plant open for one. */
function atFoe(s: State, c: Creature): boolean {
  const foe = c.target ? s.gnomes.find((g) => g.id === c.target) : undefined;
  // (A hamster's or a caterpillar's target is the gnome it runs from: no fight.)
  return (!!foe && player(foe) && MONSTERS.includes(c.kind)) || (AGGR.anyFoe.includes(c.kind) && !!c.target) || !!c.plant?.open || !!c.fress?.open;
}

/**
 * Once a second: a monster meets the player when it is at a foe (atFoe), or by chance where a kind that looks for the
 * player (check_for_player_contact) has a gnome of the player's within 5 in a place the player sees; then the times
 * after a meeting a monster still alive is spared (evt_timer_notdead: adjust_player_aggr), the value going down.
 */
export function aggrTick(s: State) {
  if (!kept(s) || s.tick % TICKS_PER_S) return;
  for (const c of s.creatures) {
    if (!AGGR.counted.includes(c.kind)) continue;
    if (!c.met) {
      const look = AGGR.look[c.kind];
      // (The dice only where a gnome of the player's is near in sight: a roll for every monster of the world each
      // second would shift every other chance of the game.)
      if (atFoe(s, c) || (look && s.players.some((pl) => !pl.fog || pl.fog[c.at] >= AGGR.fow) && playerNear(s, c, AGGR.near) && random(s) < look)) meet(s, c);
      continue;
    }
    const m = c.met;
    while (!c.counted && m.spared < AGGR.spare.at.length && s.tick >= m.at + AGGR.spare.every * m.d * AGGR.spare.at[m.spared] * TICKS_PER_S) {
      m.spared++;
      // (As good as dead, it counts as a kill where a gnome of the player's is near, else not at all. Its hit points are
      // the original's own scale, 0 to 1.)
      if (c.hp < AGGR.kill.dead) {
        killed(s, c);
        continue;
      }
      add(s, -AGGR.spared.scale * ((AGGR.spared.factor * (AGGR.kill.top - aggrOf(s))) / (m.d + AGGR.spared.plus)));
    }
  }
}

/**
 * A monster dead in a fight (genericfight.tcl fight_checkhp, pflanzen.tcl: adjust_player_aggr), before it is gone:
 * with a gnome of the player's within 8 the value rises by how dangerous it was and how soon after the meeting
 * (`10^((met − now) / 1800)`: a kill half an hour on counts a tenth); once.
 */
export function killed(s: State, c: Creature) {
  if (!kept(s) || c.counted || !AGGR.counted.includes(c.kind) || !playerNear(s, c, AGGR.kill.near)) return;
  // (A fight begun and over within the second: it met the player as the fight began.)
  if (!c.met && atFoe(s, c)) meet(s, c);
  c.counted = true;
  const pa = aggrOf(s);
  // (Never met: the default dangerousness 1 and the meeting at 0, the game's start, so the kill counts next to nothing.)
  const d = c.met?.d ?? 1;
  const met = (c.met?.at ?? 0) / TICKS_PER_S - (c.attacked ? 0 : AGGR.kill.unattacked);
  add(s, AGGR.kill.factor * d * (AGGR.kill.top - pa) * Math.pow(10, (met - s.tick / TICKS_PER_S) / AGGR.kill.decade) * AGGR.kill.scale);
}

/** A gnome dying (z_events.tcl, in the campaign) with a monster or a gnome at war with its clan within 8. */
export function gnomeDied(s: State, g: Gnome) {
  if (!kept(s)) return;
  const near = (at: number, dx: number) => dist(s, at, dx, g.at, g.dx) <= AGGR.death.near;
  const foe = s.creatures.some((c) => MONSTERS.includes(c.kind) && c.hp > 0 && near(c.at, c.dx)) || s.gnomes.some((o) => o !== g && o.hp > 0 && o.owner !== g.owner && atWar(s, o.owner, g.owner) && near(o.at, o.dx));
  if (!foe) return;
  add(s, g.owner < CLAN0 ? AGGR.death.own : AGGR.death.clan);
}

/**
 * The trolls the old castle sends (infoobjs.tcl Info_Pos_TrollSpeier activate): none below 0.4; above, one troll for
 * each entry of its value's row, each with its weapon, shield and a club in its pockets (`+Keule`); the skin (`5`, `2`:
 * texture) is the original's too. Highest rows first.
 */
export const SPAWNED: [above: number, trolls: { weapon?: string; shield?: string; spare?: string; skin?: number }[]][] = [
  [0.9, [{ weapon: "Dolch_1", skin: 5 }, { weapon: "Lanze_2", skin: 2 }, { weapon: "Krumsaebel", shield: "Trollschild_1", skin: 2 }, { weapon: "Hellebarde", skin: 2 }, { weapon: "Streitkolben", shield: "Trollschild_1", skin: 2 }]],
  [0.85, [{ weapon: "Dolch_1", skin: 5 }, { weapon: "Lanze_2", skin: 2 }, { weapon: "Dolch_1", shield: "Trollschild_1", skin: 5 }, { weapon: "Hellebarde", skin: 2 }, { weapon: "Streitkolben", skin: 2 }]],
  [0.8, [{ weapon: "Keule", spare: "Keule" }, { weapon: "Lanze_1", skin: 5 }, { weapon: "Dolch_1", shield: "Trollschild_1", skin: 5 }, { weapon: "Lanze_2", skin: 2 }, { weapon: "Streitkolben", skin: 2 }]],
  [0.75, [{ weapon: "Keule", spare: "Keule" }, { weapon: "Dolch_1", shield: "Trollschild_1", skin: 5 }, { weapon: "Lanze_2", skin: 2 }, { weapon: "Streitkolben", skin: 2 }]],
  [0.7, [{}, { weapon: "Lanze_1", skin: 5 }, { weapon: "Dolch_1", shield: "Trollschild_1", skin: 5 }, { weapon: "Lanze_2", skin: 2 }]],
  [0.65, [{ weapon: "Keule", spare: "Keule" }, { weapon: "Lanze_1", skin: 5 }, { weapon: "Dolch_1", shield: "Trollschild_1", skin: 5 }]],
  [0.6, [{}, { weapon: "Keule", spare: "Keule" }, { weapon: "Lanze_1", skin: 5 }]],
  [0.55, [{ weapon: "Keule", spare: "Keule" }, { weapon: "Dolch_1", shield: "Trollschild_1", skin: 5 }]],
  [0.5, [{ weapon: "Dolch_1" }, { weapon: "Lanze_1", skin: 5 }]],
  [0.45, [{ weapon: "Keule", spare: "Keule" }, { weapon: "Dolch_1" }]],
  [0.4, [{}, { weapon: "Keule", spare: "Keule" }]],
];

/** The trolls the castle sends at this value (none below 0.4: `if {$pa<0.4} {del this}`). */
export function trollsSent(pa: number): { weapon?: string; shield?: string; spare?: string; skin?: number }[] {
  if (pa < 0.4) return [];
  // (Each row is the script's `$pa > n`; at 0.4 itself its last branch, the plain `else`.)
  return SPAWNED.find(([above]) => pa > above)?.[1] ?? SPAWNED[SPAWNED.length - 1][1];
}
