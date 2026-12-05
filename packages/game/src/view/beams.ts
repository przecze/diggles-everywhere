// The engine's beams (docs/engine-re.md "Beams: laser, laserbeam, lightning"): one effect with three looks, each made
// by a script command (CTclObjMethods: `laser` the engine, `laserbeam` the engine, `lightning` the engine; gone
// with `delete_laserbeams` the engine / `delete_lightning` the engine). The path is made once (the engine):
// from the start an eighth of a tile at a time, first along the beam's own direction and turning toward its end
// (the start's direction weighs 1 for eight steps, then 8/n), a side an eighth of a tile across at each point. Each
// frame draws it as quads in the particles' batch (the engine): the bright texel of particle_a_128d
// (0.46, 0.031) times the diffuse colour plus the specular one, added to the picture.
//   - lightning: sways (each point by sin(phase + y), then by sin(phase + x), as far as a tile at its middle and none
//     at its ends; the phase a quarter radian a logic tick, round in 25), each side a random 0 to 2 eighths wide every
//     frame; its colour, plus white as strong as the seconds it has left in its last one.
//   - laserbeam: a straight ribbon an eighth wide (0.4 of the side each way), its inside points waving 0.05 by the
//     same sines; for 5 ticks of every 20 its widths flicker at random (0 to 1.64 of the side); its colour twice.
//   - laser (the crystal beam drill's): sways and flickers as lightning; dark at the drill and brightening to white
//     at its end, yellowish green between (diffuse grey, specular half red, all green, a fifth blue).
// Places here are the scripts' (x across, y down, z in the engine's depth); the view's own come from `world`.
import * as THREE from "three";

export type Vec3 = [number, number, number];
export type BeamKind = "laser" | "laserbeam" | "lightning";

const STEP = 0.125;
/** The vertex array's slots (points and sides alike): 0x1800. */
const SLOTS = 0x1800;
/** The texel the quads take (particle_a_128d.tga at 0.46, 0.031: 255 255 204, alpha 244). */
const TEXEL: Vec3 = [1, 1, 0.8];
/**
 * What each adds, as the particles' additive batches (the beams' batch is one: the engine draws it with the settings
 * 0x10 and 240, which the engine gives the fire's particles too, additive with an alpha of 240; particles.ts): the
 * colour times the texel's alpha and that alpha.
 */
const ADD = (244 / 255) * (240 / 255);

export interface Beam {
  kind: BeamKind;
  /** The path: a point (x, y, engine z) then its side (x, y, 0), in turn; the last point three times over. */
  v: Float32Array;
  rgb: Vec3;
  /** When it goes (seconds of `now`); Infinity for one that stays until taken away. */
  until: number;
  seed: number;
  /** Whose it is (a tag for taking it away: the crystal world's, a scene's, a gnome's drill). */
  tag: string;
  /** Drawn only while this says so (its place seen). */
  seen?: () => boolean;
}

/** The engine: the path from `from` to `to`, leaving along `dir` (a vector, any length; none: straight on). */
export function beamPath(from: Vec3, to: Vec3, dir: Vec3): Float32Array {
  const out: number[] = [];
  const push = (x: number, y: number, z: number) => {
    if (out.length / 3 < SLOTS) out.push(x, y, z);
  };
  // The command keeps the direction an eighth long.
  const dl = Math.hypot(dir[0], dir[1], dir[2]);
  const d0: Vec3 = dl > 0 ? [(dir[0] / dl) * STEP, (dir[1] / dl) * STEP, (dir[2] / dl) * STEP] : [0, 0, 0];
  let [x, y, z] = from;
  let side: [number, number] = [0, 0];
  // (Every step turns it toward the end, so it always arrives; the count is only a guard.)
  for (let n = 1; n < 100000; n++) {
    if (Math.abs(x - to[0]) < STEP && Math.abs(y - to[1]) < STEP && Math.abs(z - to[2]) < STEP) break;
    let [dx, dy, dz] = [to[0] - x, to[1] - y, to[2] - z];
    const l = Math.hypot(dx, dy, dz);
    if (l > 0) (dx /= l), (dy /= l), (dz /= l);
    const w = Math.min(1, 1 / (n * STEP));
    const sx = dx * STEP * (1 - w) + d0[0] * w;
    const sy = dy * STEP * (1 - w) + d0[1] * w;
    push(x, y, z);
    // Across the step: its direction an eighth long (the first point's an eighth of that), turned a quarter.
    const sl = Math.hypot(sx, sy);
    let [ax, ay] = sl > 0 ? [(sx / sl) * STEP, (sy / sl) * STEP] : [0, 0];
    if (n === 1) (ax *= STEP), (ay *= STEP);
    side = [ay, -ax];
    push(side[0], side[1], 0);
    x += sx;
    y += sy;
    z += dz * STEP * (1 - w) + d0[2] * w;
  }
  for (let k = 0; k < 3; k++) push(to[0], to[1], to[2]), push(side[0], side[1], 0);
  return new Float32Array(out);
}

/** The beams alive, drawn as one mesh of quads every frame. */
export class Beams {
  readonly mesh: THREE.Mesh;
  private list: Beam[] = [];
  private geo = new THREE.BufferGeometry();
  private pos = new Float32Array(0);
  private col = new Float32Array(0);

  private world: (x: number, y: number, z: number) => THREE.Vector3;

  constructor(world: (x: number, y: number, z: number) => THREE.Vector3) {
    this.world = world;
    this.mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  /** A beam from now on, for `secs` (the command's duration; Infinity: until taken away). */
  add(kind: BeamKind, from: Vec3, to: Vec3, dir: Vec3, secs: number, rgb: Vec3, now: number, tag = "", seen?: () => boolean): Beam {
    const b: Beam = { kind, v: beamPath(from, to, dir), rgb, until: now + secs, seed: Math.floor(Math.random() * 0x40000000), tag, seen };
    this.list.push(b);
    return b;
  }

  /** Taken away: every one of a kind (delete_laserbeams, delete_lightning) or of a tag. */
  remove(test: (b: Beam) => boolean) {
    this.list = this.list.filter((b) => !test(b));
  }

  get count() {
    return this.list.length;
  }

  /** This frame's quads. `tick` is the logic's (ten a second): the sway's phase and the laserbeam's flicker go by it. */
  draw(now: number, tick: number) {
    this.list = this.list.filter((b) => b.until > now);
    const quads: number[] = [];
    const cols: number[] = [];
    const corner = (x: number, y: number, z: number) => {
      const p = this.world(x, y, z);
      quads.push(p.x, p.y, p.z);
    };
    for (const b of this.list) {
      if (b.seen && !b.seen()) continue;
      // The colour the quad adds: the texel times the diffuse, plus the specular (bytes, as the engine packs them).
      const fade = Math.max(0, Math.min(1, b.until - now));
      const quad = (c: number[][], diffuse: Vec3, specular: Vec3) => {
        // Two triangles: c0 c1 c2, c2 c1 c3.
        for (const k of [0, 1, 2, 2, 1, 3]) corner(c[k][0], c[k][1], c[k][2]);
        const rgb = [0, 1, 2].map((i) => Math.min(1, ((TEXEL[i] * diffuse[i] + specular[i]) / 255) * ADD));
        for (let k = 0; k < 6; k++) cols.push(rgb[0], rgb[1], rgb[2]);
      };
      this.quads(b, tick, fade, quad);
    }
    const n = quads.length / 3;
    if (this.pos.length < quads.length) {
      this.pos = new Float32Array(Math.max(quads.length, this.pos.length * 2, 3 * 600));
      this.col = new Float32Array(this.pos.length);
      this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
      this.geo.setAttribute("color", new THREE.BufferAttribute(this.col, 3));
    }
    this.pos.set(quads);
    this.col.set(cols);
    this.geo.setDrawRange(0, n);
    if (n) {
      (this.geo.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
      (this.geo.getAttribute("color") as THREE.BufferAttribute).needsUpdate = true;
    }
    this.mesh.visible = n > 0;
  }

  /** The engine: one beam's quads, each four corners (two at the last point drawn, two at this one) and its colours. */
  private quads(b: Beam, tick: number, fade: number, quad: (c: number[][], diffuse: Vec3, specular: Vec3) => void) {
    const v = b.v;
    const N = v.length / 3;
    if (N - 4 <= 0) return;
    const at = (i: number) => [v[i * 3], v[i * 3 + 1], v[i * 3 + 2]];
    const byte = (f: number) => Math.floor(f * 255) & 0xff;
    const rgb: Vec3 = [byte(b.rgb[0]), byte(b.rgb[1]), byte(b.rgb[2])];
    const phase = ((b.seed + tick) % 25) * 0.25;
    const rnd = () => Math.floor(Math.random() * 0x8000);
    if (b.kind === "laserbeam") {
      let prev = at(0);
      let [wa0, wb0] = [0, 0];
      for (let i = 0; ; i += 2) {
        const p = at(i);
        if (2 < i && i < N - 6) {
          p[0] += Math.sin(p[1] + phase) * 0.05;
          p[1] += Math.sin(p[0] + phase) * 0.05;
        }
        const [wa, wb] = tick % 20 < 15 ? [0.4, 0.4] : [rnd() / 20000, rnd() / 20000];
        const s = at(i + 3);
        const s0 = at(i + 1);
        quad(
          [
            [prev[0] + s0[0] * wa0, prev[1] + s0[1] * wa0, prev[2]],
            [prev[0] - s0[0] * wb0, prev[1] - s0[1] * wb0, prev[2]],
            [p[0] + s[0] * wa, p[1] + s[1] * wa, p[2]],
            [p[0] - s[0] * wb, p[1] - s[1] * wb, p[2]],
          ],
          rgb,
          rgb,
        );
        prev = p;
        [wa0, wb0] = [wa, wb];
        if (N - 4 <= i + 2) break;
      }
      return;
    }
    // Lightning and the drill's laser: the sway, strongest at the middle point.
    const K = 2 / N;
    let half = Math.trunc(N / 2);
    let prev = at(0);
    let [wa0, wb0] = [0, 0];
    for (let i = 3; ; i += 2) {
      const p = at(i - 3);
      const amp = 1 - Math.abs(half) * K;
      p[0] += Math.sin(phase + p[1]) * amp;
      p[1] += Math.sin(phase + p[0]) * amp;
      const wa = rnd() * 6.1035156e-5;
      const wb = rnd() * 6.1035156e-5;
      const s = at(i);
      const s0 = at(i - 2);
      const c = [
        [prev[0] + s0[0] * wa0, prev[1] + s0[1] * wa0, prev[2]],
        [prev[0] - s0[0] * wb0, prev[1] - s0[1] * wb0, prev[2]],
        [p[0] + s[0] * wa, p[1] + s[1] * wa, p[2]],
        [p[0] - s[0] * wb, p[1] - s[1] * wb, p[2]],
      ];
      if (b.kind === "lightning") {
        const g = Math.round(fade * 255);
        quad(c, rgb, [g, g, g]);
      } else {
        // Dark at the drill, bright at its end: (255 - (N - i + 3) * 255 / N) by what is left of the last second.
        const g = Math.round((255 - Math.trunc(((N - i + 3) * 255) / N)) * fade);
        quad(c, [g, g, g], [Math.trunc(g / 2), g, Math.trunc(g / 5)]);
      }
      prev = p;
      [wa0, wb0] = [wa, wb];
      half -= 2;
      if (N - 4 <= i - 1) break;
    }
  }
}
