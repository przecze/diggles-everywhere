// The levers and buttons that work doors, and the doors they work (Scripts/classes/items/calls/switcher.tcl and
// doors.tcl, shared by Schalter_hebel_holz_up/down, Schalter_knopf_stein and _metall, and by the doors Tuer_kaserne,
// Tuer_metall, Tuer_verlies, Tuer_kristall, Tuer_LavaK and the prison bars).
//
// A switch is pressed (druecken): if it is up, or flips both ways (toggle), it goes down and does its press (its door
// opened for good, its `multi` list's doors opened and shut, its first press's scene), or, down and a toggle, comes up
// and does its release (its door shut). Once (the doors' default) it stays down for good; held (`hold 5`, the bare
// switch's own `hold 0`) it springs back after that many seconds and does its release.
//
// A door a second after it is placed (doors.tcl evt_timer0) takes the nearest switch within 5 (switcherrange,
// switchercnt 1; by name with a switcherlist, from anywhere) unless its script works it (`swc 1`): the switch is set to
// the door's mode (`once` unless the door says otherwise) where the editor gave it none, and its press opens the door it
// was given first (var1: its target, else the first door that took it) and its release shuts that door.
import { TICKS_PER_S } from "./data.ts";
import type { Building, Door, Event, State, Switch } from "./state.ts";
import type { LevelObject } from "../world/level.ts";

/** The switches that are switcher.tcl's alone (the lore levers, the lava world's buttons, the laser emitters and the
 * Brains' machine have scripts of their own, which keep their own flip). */
const PLAIN = /^Schalter_(hebel_holz_(up|down)|knopf_(stein|metall))$/;
/** The doors that pair with switches (the classes that call doors.tcl). */
const PAIRS = /^(Tuer_kaserne|Tuer_metall|Tuer_verlies|Tuer_kristall|Tuer_LavaK|Gefaengnis_gitter_[ab])$/;
/** doors.tcl's defaults: switcherrange 5, switchercnt 1, remotemode once. */
const RANGE = 5;

/** A door's open and close clips (tuer_kaserne.oeffnen_a 0.2 s, schliessen_a 0.7 s): a door opened for a while
 * (oeffnen with a time) lets a gnome by from its opening until its closing clip is over (status open from the end of
 * the one to the end of the other, doors.tcl). */
export const DOOR_CLIPS: Record<string, [number, number]> = { Tuer_kaserne: [0.2, 0.7] };

/** A switch's mode from the editor's words (switcher.tcl set_switchmode): nohold is a hold of none. */
function modeOf(words: string | undefined): Pick<Switch, "mode" | "hold"> | null {
  if (!words) return null;
  const [m, n] = words.split(/\s+/);
  if (m === "once" || m === "toggle") return { mode: m };
  if (m === "hold") return { mode: "hold", hold: Number(n) || 0 };
  if (m === "nohold") return { mode: "hold", hold: 0 };
  return null;
}

/**
 * The level's switches and doors as their editor settings leave them, then each door's pairing (evt_timer0): the switches
 * and doors that placeObjects made from these objects, in their order.
 */
export function setUpDoors(s: State, made: { o: LevelObject; sw?: Switch; door?: Door }[]) {
  // switcher.tcl obj_init: `hold` with an opentime of 0; the editor's switchmode (or its multi list's `hold 5`) makes
  // it predefined, kept when a door takes it.
  const predefined = new Set<Switch>();
  for (const { o, sw, door } of made) {
    // (`init open`: oeffnen this -1, the door its own opener.)
    if (door && o.startOpen) openDoor(s, door, -1, (door.at % s.w) + door.dx);
    if (!sw || !PLAIN.test(sw.cls)) continue;
    const m = modeOf(o.mode);
    Object.assign(sw, m ?? { mode: "hold", hold: 0 });
    if (m) predefined.add(sw);
    if (o.ops?.length) sw.ops = o.ops;
    if (o.fseq) sw.first = o.fseq;
    if (o.dry) sw.dry = true;
  }
  const switches = made.filter((m) => m.sw && PLAIN.test(m.sw.cls));
  for (const { o, door } of made) {
    if (!door || !PAIRS.test(door.cls) || o.swc) continue;
    const named = o.switchers?.length ? o.switchers : null;
    const range = named ? 1000 : (o.reachSw ?? RANGE);
    const count = named ? named.length : (o.countSw ?? 1);
    const near = switches
      .map((m) => ({ sw: m.sw!, d: Math.hypot(m.o.x - o.x, m.o.y - o.y, m.o.z - o.z) }))
      .filter((x) => x.d <= range && (!named || (!!x.sw.name && named.includes(x.sw.name))))
      .sort((a, b) => a.d - b.d)
      .slice(0, count);
    for (const { sw } of near) {
      // Not predefined: the door's own mode (remotemode, `once` unless the door's editor says otherwise).
      if (!predefined.has(sw)) {
        delete sw.hold;
        Object.assign(sw, modeOf(o.mode) ?? { mode: "once" });
      }
      // var1: the door it was given first (its target, else the first door that took it).
      if (!sw.target && sw.door === undefined) sw.door = door.id;
      // set_actiononpress / set_actiononrelease: that door's schalten and schliessen, whatever it did before.
      delete sw.ops;
      delete sw.dry;
    }
  }
}

/** The doors a switch works: the one it was paired with or named (find_door: the first of that name). */
function doorOf(s: State, sw: Switch): Door | undefined {
  if (sw.door !== undefined) return s.doors?.find((d) => d.id === sw.door);
  if (sw.target) return s.doors?.find((d) => d.name === sw.target);
  return undefined;
}
const byRef = (s: State, ref: string | number) => (typeof ref === "number" ? s.doors?.find((d) => d.id === ref) : s.doors?.find((d) => d.name === ref));

/**
 * doors.tcl oeffnen: a shut door opens, for good (time −1) or for `time` seconds and its clips; `by` is where who opened
 * it stands across (its x in tiles: the switch, the trigger, the clan's chopping block), which way it swings
 * (`get_posx $requestor > get_posx this`: side a, else b, the door itself's own `init open` among them).
 */
export function openDoor(s: State, d: Door, time = -1, by?: number) {
  if (d.open || d.broken) return;
  d.open = true;
  d.side = by !== undefined && by > (d.at % s.w) + d.dx ? "a" : "b";
  if (time < 0) delete d.until;
  else {
    const [opening, closing] = DOOR_CLIPS[d.cls] ?? [0, 0];
    d.until = s.tick + Math.round((opening + time + closing) * TICKS_PER_S);
  }
}
/** The x of the building of a kind nearest a door (`obj_query $door -class C -owner N -limit 1`, a door's opener), if any. */
export function nearestOf(s: State, d: Door, which: (b: Building) => boolean): number | undefined {
  const [x, y] = [d.at % s.w, Math.floor(d.at / s.w)];
  const b = s.buildings.filter(which).sort((p, q) => Math.hypot(p.x - x, p.y - y) - Math.hypot(q.x - x, q.y - y))[0];
  return b && b.x + b.w / 2;
}

/** doors.tcl schliessen. */
export function shutDoor(d: Door) {
  if (d.broken) return;
  d.open = false;
  delete d.until;
}

/** What a press does (pressaction): its door opened for good, or its list's doors opened and shut; the switch is who
 * opens them (`schalten [get_ref this]`). */
function pressAction(s: State, sw: Switch) {
  const by = (sw.at % s.w) + sw.dx;
  if (sw.ops) {
    for (const [op, ref, time] of sw.ops) {
      const d = byRef(s, ref);
      if (d) op === "open" ? openDoor(s, d, time ?? -1, by) : shutDoor(d);
    }
    return;
  }
  const d = doorOf(s, sw);
  if (d) openDoor(s, d, -1, by);
}
/** What its release does (releaseaction): its door shut. */
function releaseAction(s: State, sw: Switch) {
  if (sw.ops) return;
  const d = doorOf(s, sw);
  if (d) shutDoor(d);
}

/**
 * A switch pressed (switcher.tcl druecken), whatever pressed it. Down already and not a toggle: nothing. `under` says
 * whether it stands in water (Tit_heck's button works only dry, then for good). Returns the scene its first press plays.
 */
export function pressSwitch(s: State, sw: Switch, under = false): string | null {
  const mode = sw.mode ?? "toggle";
  if (sw.on && mode !== "toggle") return null;
  let scene: string | null = null;
  if (!sw.on) {
    sw.on = true;
    if (sw.first) (scene = sw.first), delete sw.first;
    else if (sw.dry) {
      if (!under) pressAction(s, sw), (sw.mode = "once"), delete sw.hold, delete sw.dry;
    } else pressAction(s, sw);
  } else {
    sw.on = false;
    releaseAction(s, sw);
  }
  if (sw.mode === "hold") sw.back = s.tick + Math.round((sw.hold ?? 0) * TICKS_PER_S);
  return scene;
}

/** A tick: held switches spring back (and do their release), doors opened for a while shut. */
export function doorsTick(s: State, _ev: Event[]) {
  for (const sw of s.switches ?? []) {
    if (sw.back === undefined || s.tick < sw.back) continue;
    delete sw.back;
    if (sw.on) (sw.on = false), releaseAction(s, sw);
  }
  for (const d of s.doors ?? []) if (d.until !== undefined && s.tick >= d.until) (d.open = false), delete d.until;
}
