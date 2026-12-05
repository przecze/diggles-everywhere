// The meadow's backdrop as the original draws it (Diggles-Unity Docs/BACKDROP_PARALLAX_RE.md): six screen-anchored
// parallax layers (Panorama_layer_0..5: the sky, clouds, two mountain ranges, the forest's edge, the hills), whose
// texture coordinates follow the camera's rays (the engine / the engine), drawn first and without depth, and the
// meadow's ground carpet (Panorama_layer_6, the engine): a floor ribbon from just under the slab out to the
// horizon, under the trees. Only near the surface: the camera's focus at most 20 rows under the ground line
// (the engine).
import * as THREE from "three";

/** depth D, scale S, offU, offV per layer, farthest first (the engine's float pool). */
const LAYERS: [number, number, number, number][] = [
  [21100, 0.53, 0, 0.75],
  [20500, 0.04, 0, 1.0],
  [11300, 0.11, 0, 0.5],
  [1000, 1.12, 0, -4.9],
  [200, 6.68, 0.7, -33.0],
  [100, 18.0, 1.0, -90.25],
];
const KU = 0.00075;
const KV = 0.0015;
const UV_BIAS = 5;
/** The 9×9 screen grid the rays are cast through. */
const GRID = 8;
/** Drawn while the camera's focus is at most this many rows under the ground line. */
const GATE = 20;
/** Before the first frame: a lens like the original's (the rays are the scene camera's from then on). */
const FOV = 35;

export class Panorama {
  /** The carpet, in the world: add to the scene. */
  readonly group = new THREE.Group();
  /** The screen-anchored layers: drawn in a pass of their own before the scene (`visible` says when). */
  readonly backdrop = new THREE.Scene();
  visible = false;
  private layers: { mesh: THREE.Mesh; uv: THREE.BufferAttribute; d: number; s: number; ou: number; ov: number }[] = [];
  private carpet: THREE.Mesh | null = null;
  private rays = new THREE.PerspectiveCamera(FOV, 1, 0.5, 1000);
  private near = new THREE.Vector3();
  private far = new THREE.Vector3();

  /**
   * `textures`: layers 0..6 (null where missing); `ground`: the meadow's floor line (the top of the first solid row
   * under the camp, map rows growing downward); `x0`, `x1`: the map's width in world x.
   */
  private ground: number;

  constructor(textures: (THREE.Texture | null)[], ground: number, x0: number, x1: number) {
    this.ground = ground;
    LAYERS.forEach(([d, s, ou, ov], i) => {
      const tex = textures[i];
      if (!tex) return;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.needsUpdate = true;
      const geo = new THREE.PlaneGeometry(2, 2, GRID, GRID);
      const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
      const mesh = new THREE.Mesh(
        geo,
        new THREE.ShaderMaterial({
          uniforms: { map: { value: tex } },
          vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.9999, 1.0); }",
          fragmentShader: "uniform sampler2D map; varying vec2 vUv; void main(){ vec4 c = texture2D(map, vUv); if (c.a < 0.02) discard; gl_FragColor = c; }",
          transparent: true,
          depthTest: false,
          depthWrite: false,
        }),
      );
      mesh.frustumCulled = false;
      mesh.renderOrder = -100 + i;
      this.layers.push({ mesh, uv, d, s, ou, ov });
      this.backdrop.add(mesh);
    });
    const tex = textures[6];
    if (tex) {
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.needsUpdate = true;
      // 20-wide chunks of 3×3 quads; rows at depth −60, −37.5, −15, +7.5, the far two dropped 0.75 and 0.25.
      const P: number[] = [];
      const U: number[] = [];
      const I: number[] = [];
      const zs = [-60, -37.5, -15, 7.5];
      const drop = [0.75, 0.25, 0, 0];
      for (let cx = Math.floor((x0 - 140) / 20) * 20; cx < x1 + 140; cx += 20) {
        const base = P.length / 3;
        for (let row = 0; row < 4; row++)
          for (let col = 0; col < 4; col++) {
            P.push(cx + (col * 20) / 3, -(ground + drop[row]), zs[row]);
            U.push(col * 0.33, row * 0.33);
          }
        for (let row = 0; row < 3; row++)
          for (let col = 0; col < 3; col++) {
            const a = base + row * 4 + col;
            I.push(a, a + 4, a + 1, a + 1, a + 4, a + 5);
          }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2));
      g.setIndex(I);
      this.carpet = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.1, side: THREE.DoubleSide }));
      this.carpet.renderOrder = -90;
      this.group.add(this.carpet);
    }
  }

  /** Each frame: the layers' coordinates from the rays through the screen (`look`: what the camera looks at). */
  update(camera: THREE.PerspectiveCamera, look: { x: number; y: number }) {
    const focusRow = -look.y;
    this.visible = this.group.visible = focusRow - GATE <= this.ground;
    if (!this.visible) return;
    // The scene camera's own rays: it is the original's camera now (lens, distance, tilt; jungle3d.ts ZOOM, TILT).
    const cam = this.rays;
    cam.copy(camera);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    const n = GRID + 1;
    for (let k = 0; k < n * n; k++) {
      const fx = (k % n) / GRID;
      const fy = Math.floor(k / n) / GRID;
      // PlaneGeometry's vertices run left to right, top to bottom.
      this.near.set(fx * 2 - 1, 1 - fy * 2, -1).unproject(cam);
      this.far.set(fx * 2 - 1, 1 - fy * 2, 1).unproject(cam);
      // The native frame: x east, y down (rows), z towards the eye.
      const dz = this.far.z - this.near.z;
      const slopeX = (this.far.x - this.near.x) / dz;
      const slopeY = (-this.far.y + this.near.y) / dz;
      for (const l of this.layers) {
        const d = l.d - 1;
        const uCore = KU * (slopeX * d - this.near.x) + UV_BIAS;
        const vCore = -KV * (slopeY * d + this.near.y) + UV_BIAS;
        l.uv.setXY(k, l.s * uCore + l.ou, l.s * vCore + l.ov);
      }
    }
    for (const l of this.layers) l.uv.needsUpdate = true;
  }
}
