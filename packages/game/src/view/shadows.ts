// The original's thrown shadows (docs/engine-re.md "Thrown shadows"): no shadow map, a picture laid on the floor.
// Every model file (.3db) has up to two soft 32x32 silhouettes, and every frame of every clip names one of them and
// a rectangle on the floor under the object (re/tools/db3.py `shadows` writes both to models/shadows.json). The
// renderer (CModelRenderer::RenderShadowMeshPro, the engine; its caller the engine) lays that picture on the
// floor once for every light near the object, pushed away from the light and stretched by how flat the light comes
// in, and once for the sun where the object stands in daylight. All of them go out here in one draw call.
import * as THREE from "three";

type Files = (name: string) => Promise<Uint8Array | null>;

/** models/shadows.json: the pictures (base64, a byte a pixel) and, per model and clip, [img, x0, x1, z0, z1] once or a frame. */
interface Table {
  img: string[];
  obj: Record<string, Record<string, number[]>>;
}

/** A light a shadow can be thrown from, in the scene's axes (y up, z the render depth). */
export interface Lamp {
  x: number;
  y: number;
  z: number;
  r: number;
}

/** What throws one: a model at a place, at a frame of a clip. */
export interface Caster {
  db: string;
  clip: string;
  /** The clip's time in seconds (20 frames a second, as exported). */
  time: number;
  x: number;
  y: number;
  z: number;
}

/** The engine's numbers (the engine; the addresses of the constants read from the exe). */
export const SHADOW = {
  /** Model units to tiles (0x736fcc), as MODEL_SCALE. */
  scale: 0.005,
  /** The quad's height over the object's origin, in model units (every corner's y is set to -12, y down). */
  lift: 12,
  /** And a little more, in tiles: the call's 0.01 plus 0x736ff4. */
  bias: 0.01 + 0.025,
  /** The far edge's shift by the light's side, in model units per tile of dx (0x73760c). */
  lean: 100,
  /** The far edge's width: 1.5 (0x7371c0) over how flat the light comes in, that never under 0.1 (0x737034). */
  widen: 1.5,
  flatMin: 0.1,
  /** The far edge's depth: its z times (flatness + 0.5) (0x73708c). */
  reach: 0.5,
  /** Lights further than this in the picture's plane throw none (MaxShadowLightDist, 0x76836c). */
  lightDist: 8,
  /** The sun's shadow: its strength (the ordinary call's 1.85; 1.75 is the picked object's, the engine) and where the
   *  sun stands from the object (one tile left and up, two behind). */
  sun: 1.85,
  sunFrom: [1, 1, 2],
  /** Nothing of a shadow is drawn in front of the level's front plane (0x737564). */
  front: 14.5,
  /** `set_light_begin 33` (Campaign.tcl, oberwelt.tcl): daylight, and with it the sun's shadow, down to this row. */
  lightBegin: 33,
  /** The exported clips' frames a second. */
  fps: 20,
  /**
   * false: one shadow a light, as the exe draws them (below). true: only the strongest light's, at a lone light's
   * strength, which was ours for a day (2026-11-22) and wrong twice over: between a near and a far light the engine's
   * byte wraps, so the NEAR light's shadow is the faint one and the far one's shows (the original's camp picture,
   * original-peacers-camp-hud.png: each gnome's one soft blot lies away from the
   * light further off).
   */
  one: false as boolean,
} as const;

/**
 * The quad a shadow lies on, in model units round the object: the near edge as the frame has it, the far edge moved
 * by where the light stands (d = the object minus the light, in tiles and render depth).
 * The engine: `far.x = x · 1.5 / max(0.1, flat) + dx · 100`, `far.z = z · (flat + 0.5)`.
 */
export function throwQuad(rect: readonly [x0: number, x1: number, z0: number, z1: number], dx: number, dy: number, dz: number): { near: [number, number, number]; far: [number, number, number] } {
  const dist = Math.hypot(dx, dy, dz);
  const flat = dist > 0 ? Math.hypot(dx / dist, dz / dist) : 0;
  const k = SHADOW.widen / Math.max(SHADOW.flatMin, flat);
  const [x0, x1, z0, z1] = rect;
  return { near: [x0, x1, z0], far: [x0 * k + dx * SHADOW.lean, x1 * k + dx * SHADOW.lean, z1 * (flat + SHADOW.reach)] };
}

/** A strength as the engine hands it on: times 255, cut to a whole number, its low byte (so 2.0 comes out as 254). */
export function strengthByte(strength: number): number {
  return Math.trunc(strength * 255) & 0xff;
}

/**
 * How strong each near light's shadow is. The ordinary objects' renderer is the engine (CDisplay::DrawObjects,
 * The engine, calls it for everything but the picked or marked object, which goes through its twin the engine;
 * we read the twin first and took it for the rule). A light counts when it is less than 8 away in the picture's
 * plane; each gets `1 / (d + 1)` of its full distance d, over the sum of `0.5 / (d + 1)` of all that count, times how
 * far the spot is out of the fog (`(fog - 128) / 128`, never under 0; the local player's fog byte, the most of the
 * four tiles round the spot, the engine). The engine then keeps the low byte of strength x 255: one light alone
 * comes to 1.98 (249), two as near to 0.99 each (252), and of a near and a far one the near one's passes 1 and wraps
 * to a faint one while the far one's shows.
 */
export function lampStrengths(lamps: readonly Lamp[], x: number, y: number, z: number, fog = 255): { lamp: Lamp; alpha: number }[] {
  const near: { lamp: Lamp; w: number }[] = [];
  let sum = 0;
  for (const lamp of lamps) {
    const flat = Math.hypot(lamp.x - x, lamp.y - y);
    // The tile's own light list holds the lights that reach it; of those, the ones within MaxShadowLightDist.
    if (flat >= SHADOW.lightDist || flat >= lamp.r) continue;
    const w = 1 / (Math.hypot(flat, lamp.z - z) + 1);
    near.push({ lamp, w });
    sum += 0.5 * w;
  }
  const clear = Math.max(0, (fog - 128) / 128);
  return near.map(({ lamp, w }) => ({ lamp, alpha: strengthByte((w / sum) * clear) / 255 }));
}

/** The frame's row of a clip's numbers: [img, x0, x1, z0, z1], null when that frame throws none. */
export function frameRect(rows: number[], time: number): [number, number, number, number, number] | null {
  const n = rows.length / 5;
  const f = n > 1 ? Math.floor(Math.max(0, time) * SHADOW.fps + 1e-6) % n : 0;
  const r = rows.slice(f * 5, f * 5 + 5) as [number, number, number, number, number];
  return r[0] < 0 ? null : r;
}

// The quad as the engine cuts it: its corners, its edges' middles and its centre, eight triangles (the same split
// in the same order, so the picture bends over a quad that is no parallelogram as it did there).
// 0 near left, 1 near right, 2 far left, 3 far right, 4 near middle, 5 left middle, 6 right middle, 7 far middle, 8 centre.
const TRIS = [0, 4, 5, 4, 8, 5, 4, 1, 8, 1, 6, 8, 5, 8, 2, 8, 7, 2, 8, 6, 7, 6, 3, 7];
const UV = [0, 0, 1, 0, 0, 1, 1, 1, 0.5, 0, 0, 0.5, 1, 0.5, 0.5, 1, 0.5, 0.5];

export class Shadows {
  readonly mesh: THREE.Mesh;
  private table: Table | null = null;
  private geo = new THREE.BufferGeometry();
  private pos = new Float32Array(0);
  private uvw = new Float32Array(0);
  private alpha = new Float32Array(0);
  private cap = 0;
  private mat: THREE.ShaderMaterial;
  /** Quads drawn last frame (the probes read it). */
  count = 0;

  constructor(files: Files) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: null }, cells: { value: 1 }, front: { value: SHADOW.front } },
      // shadow_blend (the engine's render state 25): depth tested, never written, source alpha over the picture,
      // the alpha test "greater"; no light on it.
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `
        attribute vec3 uvw;
        attribute float alpha;
        varying vec3 vUvw;
        varying float vAlpha;
        varying float vZ;
        void main() {
          vUvw = uvw;
          vAlpha = alpha;
          vZ = position.z;
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D map;
        uniform float cells;
        uniform float front;
        varying vec3 vUvw;
        varying float vAlpha;
        varying float vZ;
        void main() {
          // Cut at the front plane (the engine clips the triangles there).
          if (vZ > front) discard;
          // The pictures side by side, each 32 wide with a column of its own edge on either side (so the smoothing
          // at a picture's edge never reaches its neighbour).
          float a = texture2D(map, vec2((vUvw.z * 34.0 + 1.0 + vUvw.x * 32.0) / (cells * 34.0), vUvw.y)).r;
          // The engine's texture of a picture (the engine): black, its alpha the byte less 64, never under 0.
          a = max(0.0, a - 64.0 / 255.0) * vAlpha;
          if (a <= 0.0) discard;
          gl_FragColor = vec4(0.0, 0.0, 0.0, a);
        }`,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    // Before the other see-through things (water, particles, flames): a shadow lies under them.
    this.mesh.renderOrder = -1;
    this.mesh.name = "shadows";
    void files("models/shadows.json")
      .then((b) => {
        if (!b) return;
        const t = JSON.parse(new TextDecoder().decode(b)) as Table;
        const n = t.img.length;
        if (!n) return;
        const w = n * 34;
        const data = new Uint8Array(w * 32 * 4);
        t.img.forEach((s, i) => {
          const raw = atob(s);
          // The file's first row is the object's top, and lies at the quad's far edge (the feet stay at the object:
          // the near edge is just behind it). The texture's first row is v = 0, the near edge: the rows turned over.
          for (let y = 0; y < 32; y++)
            for (let x = -1; x <= 32; x++) data.fill(raw.charCodeAt(y * 32 + Math.max(0, Math.min(31, x))), ((31 - y) * w + i * 34 + 1 + x) * 4, ((31 - y) * w + i * 34 + 2 + x) * 4);
        });
        const tex = new THREE.DataTexture(data, w, 32, THREE.RGBAFormat, THREE.UnsignedByteType);
        tex.minFilter = tex.magFilter = THREE.LinearFilter;
        tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.needsUpdate = true;
        this.mat.uniforms.map.value = tex;
        this.mat.uniforms.cells.value = n;
        this.table = t;
      })
      .catch(() => {});
  }

  /** Whether the model throws any (so the scene keeps only those in its lists). */
  has(db: string): boolean {
    return !!this.table?.obj[db];
  }

  get ready(): boolean {
    return !!this.table;
  }

  private room(quads: number) {
    if (quads <= this.cap) return;
    this.cap = Math.max(64, this.cap * 2, quads);
    const grow = (old: Float32Array, per: number) => {
      const a = new Float32Array(this.cap * 9 * per);
      a.set(old);
      return a;
    };
    this.pos = grow(this.pos, 3);
    this.uvw = grow(this.uvw, 3);
    this.alpha = grow(this.alpha, 1);
    const idx = new Uint32Array(this.cap * 24);
    for (let q = 0; q < this.cap; q++) for (let k = 0; k < 24; k++) idx[q * 24 + k] = q * 9 + TRIS[k];
    this.geo.dispose();
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("uvw", new THREE.BufferAttribute(this.uvw, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("alpha", new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mesh.geometry = this.geo;
  }

  private put(c: Caster, r: readonly [number, number, number, number, number], dx: number, dy: number, dz: number, alpha: number) {
    if (alpha <= 0) return;
    this.room(this.count + 1);
    const q = throwQuad([r[1], r[2], r[3], r[4]], dx, dy, dz);
    const s = SHADOW.scale;
    const y = c.y + SHADOW.lift * s + SHADOW.bias;
    const cx = [q.near[0], q.near[1], q.far[0], q.far[1]];
    const cz = [q.near[2], q.near[2], q.far[2], q.far[2]];
    // The edges' middles and the centre (the middle of the four middles).
    const px = [...cx, (cx[0] + cx[1]) / 2, (cx[0] + cx[2]) / 2, (cx[1] + cx[3]) / 2, (cx[2] + cx[3]) / 2, 0];
    const pz = [...cz, (cz[0] + cz[1]) / 2, (cz[0] + cz[2]) / 2, (cz[1] + cz[3]) / 2, (cz[2] + cz[3]) / 2, 0];
    px[8] = (px[4] + px[5] + px[6] + px[7]) / 4;
    pz[8] = (pz[4] + pz[5] + pz[6] + pz[7]) / 4;
    const o = this.count * 9;
    for (let k = 0; k < 9; k++) {
      this.pos[(o + k) * 3] = c.x + px[k] * s;
      this.pos[(o + k) * 3 + 1] = y;
      this.pos[(o + k) * 3 + 2] = c.z + pz[k] * s;
      this.uvw[(o + k) * 3] = UV[k * 2];
      this.uvw[(o + k) * 3 + 1] = UV[k * 2 + 1];
      this.uvw[(o + k) * 3 + 2] = r[0];
      this.alpha[o + k] = alpha;
    }
    this.count++;
  }

  /** This frame's shadows: every caster's, from the lights near it and from the sun where it stands in daylight. */
  update(casters: Iterable<Caster>, lamps: readonly Lamp[]) {
    this.count = 0;
    const t = this.table;
    if (!t) return;
    for (const c of casters) {
      const clips = t.obj[c.db];
      if (!clips) continue;
      // The clip's own rows: a climbing or falling gnome's clips carry no shadow in the model file, and a clip the
      // table doesn't know throws none (falling back to the standing clip's laid a dark bar under a climber, the owner
      // 2026-11-21). Only a thing with no clip of its own named (scenery) takes its standing one.
      const rows = clips[c.clip] ?? (c.clip === "" || c.clip === "standard" ? (clips.standard ?? clips.stand_anim_a ?? Object.values(clips)[0]) : undefined);
      const r = rows && frameRect(rows, c.time);
      if (!r) continue;
      // The sun: the engine's rows run down, the scene's y up.
      const sun = Math.round(-c.y) <= SHADOW.lightBegin;
      if (sun) this.put(c, r, SHADOW.sunFrom[0], SHADOW.sunFrom[1], SHADOW.sunFrom[2], strengthByte(SHADOW.sun) / 255);
      const thrown = lampStrengths(lamps, c.x, c.y, c.z);
      if (SHADOW.one) {
        // Only one: the sun's in daylight, else the strongest light's (of equals the nearest in the picture's plane)
        // at a lone light's strength.
        if (sun || !thrown.length) continue;
        const flat = (l: Lamp) => Math.hypot(l.x - c.x, l.y - c.y);
        const top = thrown.reduce((a, b) => (b.alpha > a.alpha || (b.alpha === a.alpha && flat(b.lamp) < flat(a.lamp)) ? b : a));
        this.put(c, r, c.x - top.lamp.x, c.y - top.lamp.y, c.z - top.lamp.z, strengthByte(2) / 255);
        continue;
      }
      for (const { lamp, alpha } of thrown) this.put(c, r, c.x - lamp.x, c.y - lamp.y, c.z - lamp.z, alpha);
    }
    this.mesh.visible = this.count > 0;
    this.geo.setDrawRange(0, this.count * 24);
    for (const name of ["position", "uvw", "alpha"]) {
      const a = this.geo.getAttribute(name) as THREE.BufferAttribute | undefined;
      if (a) (a.clearUpdateRanges(), a.addUpdateRange(0, this.count * 9 * a.itemSize), (a.needsUpdate = true));
    }
  }

  dispose() {
    this.geo.dispose();
    (this.mat.uniforms.map.value as THREE.Texture | null)?.dispose();
    this.mat.dispose();
  }
}
