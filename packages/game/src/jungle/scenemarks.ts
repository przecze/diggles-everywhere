/**
 * What the story scenes leave on the things that outlive them (state.ts SceneMark): kept in the game, as the engine
 * keeps a thing's particle slots, light and texture frames with the object, in a save too. A screen plays the scene
 * (view/cutscene.ts) and sends what it left with the scene's end (the sceneEnd command's `marks`); here it is cleaned,
 * merged over what earlier scenes left, and what no longer has its thing is let go. The view puts it back on the things
 * whenever it draws them (jungle3d.ts applyMarks): after a reload, on another screen of a shared colony.
 */
import type { SceneMark, SceneSource, State } from "./state.ts";

/** At most so many things marked at once (the oldest marks go first), so many in one scene's end. */
const MOST = { things: 400, sent: 64, slots: 16, submeshes: 16 };
const KEY = /^(?:[gbcr]\d{1,9}|p[\w.@:,-]{1,60}|[wklf][\w.@:,-]{1,60}|this@-?[\d.]+,-?[\d.]+,-?[\d.]+|t:\w{1,60}@-?[\d.]+,-?[\d.]+,-?[\d.]+)$/;

const num = (v: unknown, lo: number, hi: number): number | undefined => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
const int = (v: unknown, lo: number, hi: number): number | undefined => (typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : undefined);
const vec = (v: unknown, lim: number): [number, number, number] | undefined => {
  if (!Array.isArray(v) || v.length !== 3) return undefined;
  const out = v.map((x) => num(x, -lim, lim));
  return out.every((x) => x !== undefined) ? (out as [number, number, number]) : undefined;
};
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** A source's set-up as change_particlesource gives it, or undefined where it isn't one. */
function source(v: unknown): SceneSource | undefined {
  const o = obj(v);
  if (!o) return undefined;
  const type = int(o.type, 0, 255);
  const off = vec(o.off, 1000);
  const dir = vec(o.dir, 1000);
  const most = int(o.most, 0, 100000);
  const rate = num(o.rate, 0, 10000);
  const link = int(o.link, -1, 255);
  const radius = num(o.radius, 0, 10000);
  const part = int(o.part, -1, 255);
  if (type === undefined || !off || !dir || most === undefined || rate === undefined || link === undefined || radius === undefined || part === undefined) return undefined;
  return { type, off, dir, most, rate, fog: o.fog === true, link, radius, body: o.body === true, part };
}

/** One thing's mark as a screen sent it, cleaned: what isn't one of a mark's parts is left out. */
function clean(v: unknown): SceneMark | null {
  const o = obj(v);
  if (!o) return null;
  const m: SceneMark = {};
  const so = obj(o.sources);
  if (so)
    for (const [k, x] of Object.entries(so)) {
      const slot = int(Number(k), 0, MOST.slots - 1);
      const e = obj(x);
      if (slot === undefined || !e) continue;
      const one: { on?: boolean; src?: SceneSource | null } = {};
      if (typeof e.on === "boolean") one.on = e.on;
      if (e.src === null) one.src = null;
      else if (e.src !== undefined) {
        const src = source(e.src);
        if (src) one.src = src;
      }
      if (Object.keys(one).length) (m.sources ??= {})[slot] = one;
    }
  const li = obj(o.light);
  if (li) {
    const light: NonNullable<SceneMark["light"]> = {};
    const off = vec(li.off, 1000);
    const rgb = vec(li.rgb, 1000);
    const r = num(li.r, 0, 1000);
    if (off) light.off = off;
    if (rgb) light.rgb = rgb;
    if (r !== undefined) light.r = r;
    if (typeof li.on === "boolean") light.on = li.on;
    if (Object.keys(light).length) m.light = light;
  }
  const sk = obj(o.skins);
  if (sk)
    for (const [k, x] of Object.entries(sk)) {
      const sub = int(Number(k), 0, MOST.submeshes - 1);
      const frame = int(x, 0, 255);
      if (sub !== undefined && frame !== undefined) (m.skins ??= {})[sub] = frame;
    }
  if (typeof o.hidden === "boolean") m.hidden = o.hidden;
  return Object.keys(m).length ? m : null;
}

/** Whether the thing a mark is on is still in the game (the scenery, the story's people and the things at a trigger
 * are the level's: always). */
function there(s: State, key: string): boolean {
  const id = Number(key.slice(1));
  switch (key[0]) {
    case "g":
      return s.gnomes.some((g) => g.id === id);
    case "b":
      // (A razed building's wreck is the same thing until it is taken away: destroy keeps the object.)
      return s.buildings.some((b) => b.id === id) || s.items.some((i) => i.id === id) || !!s.wrecks?.some((w) => w.b.id === id);
    case "c":
      return s.creatures.some((c) => c.id === id);
    case "r":
      return s.barrels.some((b) => b.id === id);
    default:
      return true;
  }
}

/** What a scene left (the sceneEnd command's `marks`), kept over what earlier scenes left; the marks of things gone let
 * go. */
export function keepMarks(s: State, sent: unknown) {
  const o = obj(sent);
  if (!o) return;
  const left: Record<string, SceneMark> = { ...(s.scenes?.left ?? {}) };
  for (const [key, v] of Object.entries(o).slice(0, MOST.sent)) {
    if (!KEY.test(key)) continue;
    const m = clean(v);
    if (!m) continue;
    const was = left[key] ?? {};
    const both: SceneMark = { ...was };
    if (m.sources) both.sources = { ...was.sources, ...m.sources };
    if (m.light) both.light = { ...was.light, ...m.light };
    if (m.skins) both.skins = { ...was.skins, ...m.skins };
    if (m.hidden !== undefined) both.hidden = m.hidden;
    // (Last touched, last in the order: the oldest go first when there are too many.)
    delete left[key];
    left[key] = both;
  }
  for (const key of Object.keys(left)) if (!there(s, key)) delete left[key];
  const keys = Object.keys(left);
  for (const key of keys.slice(0, Math.max(0, keys.length - MOST.things))) delete left[key];
  (s.scenes ??= { n: 0, on: [] }).left = left;
}

/**
 * A building being taken down or destroyed (genericprod.tcl prepare_packtobox, called at the takedown's first step,
 * z_work_common.tcl prod_builddown_rep, and by destroy: `set_light this 0` and its sixteen particle sources freed): what
 * the scenes set there goes, its looks stay (nothing there resets a texture). The view follows the game's marks
 * (jungle3d applyLeft): until 2026-12-03 it let a scene's light go only while the building was still in the game's
 * list (a razed one's wreck kept it) and never the smoke and sparks a scene left on it.
 */
export function takeDown(s: State, id: number) {
  const left = s.scenes?.left;
  const m = left?.[`b${id}`];
  if (!left || !m || (!m.light && !m.sources)) return;
  const { light: _l, sources: _s, ...rest } = m;
  if (Object.keys(rest).length) left[`b${id}`] = rest;
  else delete left[`b${id}`];
}
