// The black veil over the never-seen tiles (jungle3d.ts syncFog): `r` texels a tile each way, two bytes a texel (the
// second, green, is the alpha a MeshBasicMaterial's alphaMap reads), rows bottom-up as a texture's. The unknown is a
// set of tiles, and drawn tile by tile it was a staircase of hard squares (2026-11-19 21:58 "Black fog of war too
// blocky"). So the veil is the tiles' black blurred (a gaussian of SIGMA tiles) and cut again, softly, at half: a
// staircase becomes a slope, a corner a curve; deep in the unknown it is all black, in the open nothing.

/** The blur (tiles), and the soft cut round the half. */
export const SIGMA = 0.6;
const CUT = [0.32, 0.6] as const;

/** The share of a unit gaussian of SIGMA in [a, b] (the error function, Abramowitz-Stegun 7.1.26). */
function share(a: number, b: number): number {
  const erf = (x: number) => {
    const s = Math.sign(x);
    const t = 1 / (1 + 0.3275911 * Math.abs(x));
    return s * (1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x));
  };
  const k = 1 / (SIGMA * Math.SQRT2);
  return 0.5 * (erf(b * k) - erf(a * k));
}

export function blackVeil(out: Uint8Array, black: Uint8Array, w: number, h: number, r: number): void {
  const W = w * r;
  const reach = 2;
  // Per sub-texel offset within a tile, the share of the blur that falls on the tile `d` tiles away (each axis).
  const wt: number[][] = [];
  for (let s = 0; s < r; s++) {
    const p = (s + 0.5) / r;
    wt.push([-2, -1, 0, 1, 2].map((d) => share(d - p, d + 1 - p)));
  }
  const b = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? (black[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))] ?? 0) : black[y * w + x]);
  for (let ty = 0; ty < h; ty++)
    for (let tx = 0; tx < w; tx++) {
      // All the same round it: all black or all clear.
      const own = b(tx, ty);
      let mixed = false;
      for (let dy = -reach; dy <= reach && !mixed; dy++) for (let dx = -reach; dx <= reach && !mixed; dx++) if (b(tx + dx, ty + dy) !== own) mixed = true;
      for (let sy = 0; sy < r; sy++)
        for (let sx = 0; sx < r; sx++) {
          let a = own;
          if (mixed) {
            let f = 0;
            for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) if (b(tx + dx, ty + dy)) f += wt[sx][dx + reach] * wt[sy][dy + reach];
            const t = Math.min(1, Math.max(0, (f - CUT[0]) / (CUT[1] - CUT[0])));
            a = t * t * (3 - 2 * t);
          }
          out[((h * r - 1 - (ty * r + sy)) * W + tx * r + sx) * 2 + 1] = Math.round(a * 255);
        }
    }
}
