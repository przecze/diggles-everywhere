// The dig marks and the dig tool's brush, drawn as the original's engine draws them (class DigMark, read from
// Diggles.exe 2026-11-27: the cell builder at 0x56ae30, its pieces at 0x568410, the marks at 0x56af90, the brush at
// 0x56d0b0). No texture: a translucent, vertex-coloured mesh just in front of the rock.
//
// How the engine shapes it. Every tile carries a nibble (0 = no mark); the mesh is built cell by cell over the grid
// of tile centres, each cell looking at its four corner tiles. A corner with bit 8 set belongs to the second pass
// (the brush: a refused tile; the marks: a tile of a planned cave), the others to the first, and each pass of a cell
// is shaped by its own corners:
//   one corner     a quarter disc of radius 0.49 round it (four steps);
//   two, side by side  a strip 0.49 deep along their side;
//   two, across    a quarter disc at each, the same as one corner (squared off: two steps, the middle one pushed
//                  out by the square root of 2, where the cell's other pass marks more of it);
//   three          the cell but a square notch 0.51 deep at the empty corner;
//   four           the whole cell.
// Each piece has a rim on its inner edge (0.30 to 0.49 from a marked tile's centre), drawn over the fill, so the
// marks show a brighter line along their border; the brush's hover (outline) draws only the rims.
// Every frame each point wobbles (x by sin(y + t), y by sin(x + t)) and its colour pulses with sin(3x + 3y + t), t being
// the game's logic tick (game+0x6c) times 0.25: the shapes ripple slowly and stand still while the game is paused.
import * as THREE from "three";

/** The engine's constants for the shapes (its .rdata): radii in tiles. */
const R_RIM = 0.3; // the rim's inner edge, from a marked tile's centre
const R_EDGE = 0.49; // a piece's outer edge, from a marked tile's centre
const R_NOTCH = 0.51; // a notch's edge, from the empty corner
const R_NOTCH_RIM = 0.7; // the notch's rim, from the empty corner
const SQRT2 = Math.SQRT2;

/**
 * A colour as the engine computes it each frame: each channel `mul x (base + 7 sin(phase)) / 64`, clamped to 255,
 * with a fixed alpha. `fixed` is a colour that doesn't pulse.
 */
export interface Palette {
  mul?: [number, number, number];
  base?: number;
  fixed?: [number, number, number];
  a: number;
}

/** The palettes (the engine's numbers: 0x56af90 for the marks, 0x56d0b0 for the brush). */
export const MARK = {
  /** A dig mark, and a tile the brush may mark. */
  plan: { mul: [56.064, 87.04, 43.008], base: 135, a: 0x33 },
  /** A planned cave's tiles among the marks. */
  depth: { mul: [140.288, 144.384, 260.096], base: 45, a: 0xb3 },
  /** A tile the brush can't mark. */
  bad: { mul: [122.88, 26.112, 12.032], base: 135, a: 0xaf },
  /** The eraser's brush. */
  erase: { fixed: [150, 150, 150], a: 0xc8 },
} satisfies Record<string, Palette>;

/** One built mesh: points in tile units (a tile's centre at its whole coordinates), each point's pass, triangles. */
interface Built {
  xy: number[];
  pass: number[];
  index: number[];
}

/** Writes the points and triangles of one pass's piece, its triangles by the piece's own point numbers. */
class Piece {
  private first: number;
  private out: Built;
  private pass: number;
  constructor(out: Built, pass: number) {
    this.out = out;
    this.pass = pass;
    this.first = out.pass.length;
  }
  point(x: number, y: number) {
    this.out.xy.push(x, y);
    this.out.pass.push(this.pass);
  }
  tris(...local: number[]) {
    for (const i of local) this.out.index.push(this.first + i);
  }
}

/** The four corners of a cell, in the engine's order: top left, top right, bottom left, bottom right. */
const CORNERS: [number, number][] = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
];
/** Where a quarter round a corner starts (it sweeps a quarter turn into the cell; y grows downwards). */
const START = [-Math.PI / 2, -Math.PI, 0, Math.PI / 2];

/** A quarter disc of radius 0.49 round corner `k`, its rim 0.30 in; `square` takes two steps and squares it off. */
function quarter(p: Piece, x: number, y: number, k: number, square: boolean, outline: boolean) {
  const [cx, cy] = [x + CORNERS[k][0], y + CORNERS[k][1]];
  const steps = square ? 2 : 4;
  p.point(cx, cy);
  for (let i = 0; i <= steps; i++) {
    const a = START[k] + ((Math.PI / 2) * i) / steps;
    const r = square && i === 1 ? SQRT2 : 1;
    const [dx, dy] = [Math.cos(a) * r, -Math.sin(a) * r];
    p.point(cx + dx * R_EDGE, cy + dy * R_EDGE); // 1 + 2i
    p.point(cx + dx * R_RIM, cy + dy * R_RIM); // 2 + 2i
  }
  for (let i = 0; i < steps; i++) {
    const [e0, r0, e1, r1] = [1 + 2 * i, 2 + 2 * i, 3 + 2 * i, 4 + 2 * i];
    if (!outline) p.tris(0, e0, e1);
    p.tris(e0, e1, r1, e0, r0, r1);
  }
}

/**
 * A strip along the side two neighbouring corners share: `side` 0 top, 1 left, 2 bottom, 3 right. Points: the rim's
 * inner line, the edge line, the cell's own side.
 */
function strip(p: Piece, x: number, y: number, side: number, outline: boolean) {
  const lines = [R_RIM, R_EDGE, 0];
  for (const d of lines) {
    // (Measured from the side the marked corners are on, into the cell.)
    if (side === 0) p.point(x, y + d), p.point(x + 1, y + d);
    if (side === 1) p.point(x + d, y), p.point(x + d, y + 1);
    if (side === 2) p.point(x, y + 1 - d), p.point(x + 1, y + 1 - d);
    if (side === 3) p.point(x + 1 - d, y), p.point(x + 1 - d, y + 1);
  }
  p.tris(0, 1, 2, 1, 2, 3);
  if (!outline) p.tris(2, 3, 4, 3, 4, 5);
}

/** The cell but a square notch at the empty corner `k`: three rays out of it at 0.51, 0.70 and the far corners. */
function notch(p: Piece, x: number, y: number, k: number, outline: boolean) {
  const [cx, cy] = [x + CORNERS[k][0], y + CORNERS[k][1]];
  for (let i = 0; i < 3; i++) {
    const a = START[k] + (Math.PI / 4) * i;
    const r = i === 1 ? SQRT2 : 1;
    const [dx, dy] = [Math.cos(a) * r, -Math.sin(a) * r];
    p.point(cx + dx * R_NOTCH, cy + dy * R_NOTCH); // 3i: the notch's edge
    p.point(cx + dx * R_NOTCH_RIM, cy + dy * R_NOTCH_RIM); // 3i + 1: its rim
    p.point(cx + dx, cy + dy); // 3i + 2: the cell's far corner
  }
  if (!outline) p.tris(0, 2, 3, 2, 5, 3, 3, 5, 8, 3, 6, 8);
  p.tris(0, 1, 3, 1, 4, 3, 3, 4, 7, 3, 7, 6);
}

/** One pass of one cell: which of its corners are marked (top left, top right, bottom left, bottom right). */
function cellPass(out: Built, pass: number, x: number, y: number, on: boolean[], square: boolean, outline: boolean) {
  const n = on.filter(Boolean).length;
  if (!n) return;
  const across = n === 2 && on[0] === on[3];
  if (n === 4) {
    if (outline) return;
    const p = new Piece(out, pass);
    for (const [dx, dy] of CORNERS) p.point(x + dx, y + dy);
    p.tris(0, 1, 2, 1, 2, 3);
  } else if (n === 3) notch(new Piece(out, pass), x, y, on.indexOf(false), outline);
  else if (n === 1 || across) {
    for (let k = 0; k < 4; k++) if (on[k]) quarter(new Piece(out, pass), x, y, k, square, outline);
  } else {
    // Side by side: top (0, 1), left (0, 2), bottom (2, 3), right (1, 3).
    const side = on[0] && on[1] ? 0 : on[0] && on[2] ? 1 : on[2] && on[3] ? 2 : 3;
    strip(new Piece(out, pass), x, y, side, outline);
  }
}

/** The mesh of a field of marked tiles (tile index to nibble; bit 8 the second pass) on a map `w` wide. */
export function buildMarks(field: Map<number, number>, w: number, outline: boolean): Built {
  const out: Built = { xy: [], pass: [], index: [] };
  if (!field.size) return out;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const i of field.keys()) {
    const [x, y] = [i % w, Math.floor(i / w)];
    [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  }
  const at = (x: number, y: number) => (x < 0 || x >= w ? 0 : (field.get(y * w + x) ?? 0));
  for (let y = y0 - 1; y <= y1; y++)
    for (let x = x0 - 1; x <= x1; x++) {
      const v = CORNERS.map(([dx, dy]) => at(x + dx, y + dy));
      if (!v.some(Boolean)) continue;
      // (A quarter is squared off where the cell as a whole, both passes counted, has more than two marked corners or
      // two side by side: the engine weighs the shape once for the cell, then builds each pass.)
      const n = v.filter(Boolean).length;
      const square = n > 2 || (n === 2 && (v[0] !== 0) !== (v[3] !== 0));
      cellPass(out, 1, x, y, v.map((n) => (n & 8) !== 0), square, outline);
      cellPass(out, 0, x, y, v.map((n) => n !== 0 && (n & 8) === 0), square, outline);
    }
  return out;
}

/** The engine's own clock for both the wobble and the pulse (DAT_00737058): a quarter radian a logic tick. */
const PHASE_PER_TICK = 0.25;

const vertexShader = /* glsl */ `
  attribute vec2 tile;
  attribute float pass;
  uniform float phase;
  uniform float wobble;
  uniform vec3 mulA; uniform float baseA; uniform float alphaA; uniform float fixedA;
  uniform vec3 mulB; uniform float baseB; uniform float alphaB; uniform float fixedB;
  uniform vec2 origin;
  uniform float z;
  uniform float pending;
  varying vec4 tint;
  void main() {
    // The wobble, in tile units (y down), then onto the scene (a tile's centre at origin + its index + 0.5, y up).
    vec2 p = tile + wobble * vec2(sin(tile.y + phase), sin(tile.x + phase));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(origin.x + p.x + 0.5, -(origin.y + p.y + 0.5), z, 1.0);
    bool second = pass > 0.5;
    float lum = ((second ? baseB : baseA) + 7.0 * sin(3.0 * (tile.x + tile.y) + phase)) / 64.0;
    vec3 mul = second ? mulB : mulA;
    vec3 rgb = (second ? fixedB : fixedA) > 0.5 ? mul : clamp(floor(mul * lum + 0.5), 0.0, 255.0);
    tint = vec4(rgb / 255.0, (second ? alphaB : alphaA) / 255.0 * (pending > 0.5 ? 0.5 : 1.0));
  }
`;
const fragmentShader = /* glsl */ `
  varying vec4 tint;
  void main() { gl_FragColor = tint; }
`;

/** One layer of marks (the planned digs, or the tool's brush): its mesh, rebuilt when its tiles change. */
export class DigMarkLayer {
  readonly mesh: THREE.Mesh;
  private material: THREE.ShaderMaterial;
  private key = "";

  /** `wobble` in tiles (the engine: 0.03 for the marks, 0.06 for the brush); `order` among transparent things. */
  constructor(wobble: number, order: number) {
    const u = (v: unknown) => ({ value: v });
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        phase: u(0),
        wobble: u(wobble),
        pending: u(0),
        origin: u(new THREE.Vector2()),
        z: u(0),
        mulA: u(new THREE.Vector3()),
        baseA: u(0),
        alphaA: u(0),
        fixedA: u(0),
        mulB: u(new THREE.Vector3()),
        baseB: u(0),
        alphaB: u(0),
        fixedB: u(0),
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.renderOrder = order;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Shown fainter while the order waits (a held finger on a phone). Ours: the original has no such state. */
  pending(on: boolean) {
    this.material.uniforms.pending.value = on ? 1 : 0;
  }

  /**
   * The wobble's and the pulse's phase at the game's logic tick, as the engine takes it each frame (the tick at
   * game+0x6c times 0.25, read 2026-12-03). Until then the page's clock since load was added to the phase every
   * frame, so the shapes jumped by a different, large step each frame (2026-12-03: "cave stamp weirdly wobbly").
   */
  at(tick: number) {
    this.material.uniforms.phase.value = (tick * PHASE_PER_TICK) % (Math.PI * 2);
  }

  /** The tiles to mark (index to nibble), the two passes' colours, rims only or filled, and where the map sits. */
  set(field: Map<number, number>, w: number, first: Palette, second: Palette, outline: boolean, ox: number, oy: number, z: number) {
    const u = this.material.uniforms;
    for (const [p, s] of [
      [first, "A"],
      [second, "B"],
    ] as const) {
      (u[`mul${s}`].value as THREE.Vector3).fromArray(p.fixed ?? p.mul ?? [0, 0, 0]);
      u[`base${s}`].value = p.base ?? 0;
      u[`alpha${s}`].value = p.a;
      u[`fixed${s}`].value = p.fixed ? 1 : 0;
    }
    (u.origin.value as THREE.Vector2).set(ox, oy);
    u.z.value = z;
    const key = `${w}|${outline}|${[...field].join(",")}`;
    if (key === this.key) return;
    this.key = key;
    const m = buildMarks(field, w, outline);
    const g = new THREE.BufferGeometry();
    g.setAttribute("tile", new THREE.Float32BufferAttribute(m.xy, 2));
    g.setAttribute("pass", new THREE.Float32BufferAttribute(m.pass, 1));
    // (A position for three.js's own bookkeeping; the shader places the points from `tile`.)
    g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(m.pass.length * 3), 3));
    g.setIndex(m.index);
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
    this.mesh.visible = m.index.length > 0;
  }
}
