// What changed between two JSON values, small enough to send instead of the whole (a room's game state is hundreds of
// kilobytes and is published several times a second; most of it, the level above all, stays as it was).
// A change is `{ r: value }` (replaced), `{ o: { key: change }, x?: [keys gone] }` (an object) or
// `{ a: { index: change }, n: length }` (an array); nothing changed is `undefined`.

export type Delta = { r: unknown } | { o: Record<string, Delta>; x?: string[] } | { a: Record<number, Delta>; n: number };

const plain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function diff(from: unknown, to: unknown): Delta | undefined {
  if (from === to) return undefined;
  if (Array.isArray(from) && Array.isArray(to)) {
    const a: Record<number, Delta> = {};
    let any = from.length !== to.length;
    for (let i = 0; i < to.length; i++) {
      const d = i < from.length ? diff(from[i], to[i]) : { r: to[i] };
      if (d) ((a[i] = d), (any = true));
    }
    return any ? { a, n: to.length } : undefined;
  }
  if (plain(from) && plain(to)) {
    const o: Record<string, Delta> = {};
    const x: string[] = [];
    let any = false;
    for (const k of Object.keys(to)) {
      const d = k in from ? diff(from[k], to[k]) : { r: to[k] };
      if (d) ((o[k] = d), (any = true));
    }
    for (const k of Object.keys(from)) if (!(k in to)) x.push(k);
    return any || x.length ? { o, ...(x.length ? { x } : {}) } : undefined;
  }
  return { r: to };
}

/** `from` with the change made: a new value that shares what didn't change (`from` itself is left as it was). */
export function patch(from: unknown, d: Delta | undefined): unknown {
  if (!d) return from;
  // (A value replaced by nothing arrives as `{}`: JSON has no undefined.)
  if ("r" in d || !("a" in d || "o" in d)) return (d as { r?: unknown }).r;
  if ("a" in d) {
    const out = (Array.isArray(from) ? from : []).slice(0, d.n);
    for (const [i, c] of Object.entries(d.a)) out[Number(i)] = patch(out[Number(i)], c);
    return out;
  }
  const out: Record<string, unknown> = { ...(plain(from) ? from : {}) };
  for (const k of d.x ?? []) delete out[k];
  for (const [k, c] of Object.entries(d.o)) out[k] = patch(out[k], c);
  return out;
}
