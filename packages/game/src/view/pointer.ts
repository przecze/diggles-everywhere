// The original's mouse pointer: the hand of Interface.3db's model `mauszeiger`, one clip for each state (a symbol
// circling the hand: the foot to walk, the pickaxe to dig, the sword to attack ...). docs/engine-re.md "The mouse
// pointer": the scripts' event_generator names the state, the engine draws the model's clip for it.
import * as THREE from "three";
import { gltf } from "./level3d.ts";

type Files = (name: string) => Promise<Uint8Array | null>;

/** The engine's pointer states (the engine), by the name the scripts return; a state's clip is its number. */
export const POINTER = { select: 1, click: 2, use: 3, walk: 4, nowalk: 5, dig: 6, pickup: 7, putdown: 8, attack: 9, pack: 10, unpack: 11, assign: 12, wait: 13, zoom: 14, pan: 15 } as const;
export type PointerState = (typeof POINTER)[keyof typeof POINTER];

/**
 * The model's units to the page's pixels: the engine draws it in the world at a scale that follows the zoom, so it
 * keeps its size on screen, the hand (69 units across) about 25 px of an 800 px picture (docs/engine-re.md "The
 * pointer's clips and size"); and tilted 1.3208 rad about x.
 */
const scaleFor = (width: number) => Math.max(0.36, Math.min(1, ((width / 800) * 25) / 69));
const TILT = 1.3208;
/** The picture around the fingertip, in the model's units: the symbols fly well above and beside the hand. */
const BOX = { left: 100, right: 170, up: 110, down: 210 };

export class Pointer3d {
  readonly el = document.createElement("canvas");
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-BOX.left, BOX.right, BOX.up, -BOX.down, -1000, 1000);
  private clips = new Map<number, { root: THREE.Object3D; mixer: THREE.AnimationMixer | null } | null>();
  private state: number | null = null;
  private shown: number | null = null;
  private last = 0;
  private scale = 0;
  /** True once the hand itself is in: the page's own cursor can go. */
  ready = false;

  private files: Files;
  constructor(files: Files) {
    this.files = files;
    Object.assign(this.el.style, { position: "absolute", pointerEvents: "none", display: "none", zIndex: "60" });
    this.load(POINTER.select);
  }

  private load(n: number) {
    if (this.clips.has(n)) return;
    this.clips.set(n, null);
    void gltf(this.files, `models/mauszeiger_${String(n).padStart(3, "0")}.glb`).then((g) => {
      if (!g) return;
      const root = new THREE.Group();
      // The model lies in x (right) and -z (up the screen), the fingertip at its origin.
      g.scene.rotation.x = TILT;
      g.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const map = (m.material as THREE.MeshStandardMaterial).map;
        m.material = new THREE.MeshBasicMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
        m.frustumCulled = false;
      });
      root.add(g.scene);
      // The engine's world has y down and ours up: its turn about x, done on our exported model, drew the hand
      // mirrored top to bottom, fingers down and the pickaxe on its head (2026-11-14: "why is desktop cursor
      // upside down"). Mirrored back: the finger points up and to the left, the symbol flies below and right.
      root.scale.y = -1;
      root.visible = false;
      this.scene.add(root);
      let mixer: THREE.AnimationMixer | null = null;
      if (g.animations[0] && g.animations[0].duration > 0.11) {
        mixer = new THREE.AnimationMixer(g.scene);
        mixer.clipAction(g.animations[0]).play();
      }
      this.clips.set(n, { root, mixer });
      if (n === POINTER.select) this.ready = true;
    });
  }

  /**
   * The pointer at a place of the page's box (pixels of the HUD, the box that wide), in a state; null hides it.
   * Over a thing it glows round, it is a little see-through (the engine: alpha 180 of 255).
   */
  set(state: number | null, x = 0, y = 0, width = 800, over = false) {
    this.state = state;
    if (state === null) return void (this.el.style.display = "none");
    this.load(state);
    const k = scaleFor(width);
    if (k !== this.scale) {
      this.scale = k;
      Object.assign(this.el.style, { width: `${(BOX.left + BOX.right) * k}px`, height: `${(BOX.up + BOX.down) * k}px` });
      this.renderer?.setSize((BOX.left + BOX.right) * k, (BOX.up + BOX.down) * k, false);
      this.shown = null;
    }
    Object.assign(this.el.style, { display: this.ready ? "block" : "none", left: `${x - BOX.left * k}px`, top: `${y - BOX.up * k}px`, opacity: over ? "0.7" : "1" });
  }

  /** A frame: the state's clip moved on and drawn. */
  frame() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.state === null || !this.ready) return;
    // The state's own clip once it is in; the plain hand until then.
    const n = this.clips.get(this.state) ? this.state : POINTER.select;
    const clip = this.clips.get(n);
    if (!clip) return;
    if (!this.renderer) {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.el, alpha: true, antialias: true });
      this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      this.renderer.setSize((BOX.left + BOX.right) * this.scale, (BOX.up + BOX.down) * this.scale, false);
      this.renderer.setClearColor(0, 0);
    }
    if (this.shown !== n) {
      for (const [k, c] of this.clips) if (c) c.root.visible = k === n;
      clip.mixer?.setTime(0);
      this.shown = n;
    } else if (!clip.mixer) return;
    // The engine plays every clip at ten frames a second (docs/engine-re.md "How fast a clip plays"); the models are
    // exported at twenty, so half speed here as for the world's models (the symbols bobbed "way too fast").
    clip.mixer?.update(dt * 0.5);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.renderer?.dispose();
    this.el.remove();
  }
}
