// The jungle drawn from the original files: the level's blocks (BlockDB) as three.js meshes in chunks with the original
// ground textures, the template's scenery models, and the dug-out tunnels re-drawn with the game's own wall and floor
// blocks as the rules open tiles (the block for each pattern of open corners: terrain.ts cornerBlocks).
import { pixelsOf } from "./pixels.ts";
import * as THREE from "three";
import { type GLTF, GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MAP, stoneAt, stoneBands } from "../world/growth.ts";
import { type Stamp, composeLevel, matStone, nodeGrid, stampObjects } from "../world/level.ts";
import { DRESS_SCENERY } from "../jungle/dress.ts";
import { ruledThings } from "../jungle/state.ts";
import {
  type Bdb,
  GROUND_LAYERS,
  type World,
  buildMesh,
  cornerBlocks,
  parseL2m,
  parsePmp,
  type Pmp,
  stampInto,
  templateLayer2,
  templatePmp,
} from "../world/terrain.ts";

type Files = (name: string) => Promise<Uint8Array | null>;

/** Which model draws each class (re/tools/classmodels.py) and the models (db3.py). */
/**
 * Every material writes its colour as the screen takes it (encoded), into the scene's own picture too: the last
 * passes (post.ts: the glow, the tint, the gamma) work on the picture as the original's did, and what is see-through
 * blends as it always has here. (three leaves a picture that is not the screen in linear light.)
 */
THREE.ShaderChunk.colorspace_fragment = "gl_FragColor = sRGBTransferOETF( gl_FragColor );";

const CLASSES = "models/classes.json";
/** Model units to tiles (game-assets/loadtest/manifest.json). */
export const MODEL_SCALE = 0.005;

/**
 * A turn of the engine's (a template object's `rot` and tilts, a script's set_roty or set_rot) on a thing drawn without
 * a walker's half turn (the scenery; jungle3d's `actor(…, turns = false)`: doors, switches, the worlds' machines,
 * what a scene summons): the upright turn against three's. Taken with three's own sense until 2026-12-03, everything
 * turned other than straight on or straight back stood mirrored: odin_001's bedroom showed the backs of the crystal
 * wall pieces closing it on the right (rot 1.571) and its shield and crossed halberds faced into the rock, and the hand
 * of god set to the angles of its places (Info_Pos_Troll 1.353) reached back past the camera. A gnome's turn (π − roty
 * on its half turn) had always been the engine's. The tilts as the scenery's were settled (Ry·Rx·Rz, x against
 * three's: the riddle dungeon's vault); z's sense is unsettled.
 */
export function engineTurn(obj: THREE.Object3D, roty: number, tilt?: readonly number[]) {
  if (tilt) obj.rotation.set(-tilt[0], -roty, tilt[1], "YXZ");
  else obj.rotation.set(0, -roty, 0);
}
/** Classes the rules own (drawn from the state, not as scenery), beyond what the rules' ruledThings says they make
 * their own (doors, switches, lifts, items lying about, creatures: state.ts stateDrawn). */
const LIVE = new Set(["Zwerg", "Pilz", "Pilzhut", "Pilzstamm", "Stein", "Grillpilz", "Steinbrocken", "Schatztonne", "Schmetterling", "Hamster", "Raupe", "Troll", "Wuker", "Schatzkiste", "Ring_Des_Lebens", "Leiter", "Schwert_2"]);
const CHUNK = 12;

/** Textures kept beside the models, by path: one blob URL each, however many models use it. */
const texUrls = new Map<string, Promise<string | null>>();

/** The image URIs a GLB's JSON names (its textures kept outside it), none when they are inside. */
function glbImageUris(bytes: Uint8Array): string[] {
  try {
    const len = new DataView(bytes.buffer, bytes.byteOffset + 12, 4).getUint32(0, true);
    const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + len))) as { images?: { uri?: string }[] };
    return (json.images ?? []).map((i) => i.uri).filter((u): u is string => !!u && !u.startsWith("data:"));
  } catch {
    return [];
  }
}

/**
 * The ground a building lays under itself. A workshop's model carries its own floor: flat pieces a hair over its
 * origin (2 of 256 units) with the floor textures (`Trollh_Boden_b*`, `Zwerge_Boden_*`: a middle, edges and corners
 * that break off raggedly). The original's ground under a building is level with it; ours rolls a little, so the
 * terrain covered the pieces (2026-11-13: "missing the original texture that is applied on the ground under the
 * building. Or maybe it is applied but below the ground's own texture"). They are drawn as what they are, paint on the
 * ground: after the terrain and the meadow's ground pieces (their renderOrder -2, these -1, a standing building's -0.5), tested against it half a tile nearer the eye, and
 * writing no depth, so whatever stands on them is drawn over them whole.
 */
const PATCH_BIAS = 0.5;
const patchMats = new WeakMap<THREE.Material, THREE.Material>();
function groundPatches(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const m = mesh.material as THREE.Material | undefined;
    if (!mesh.isMesh || !m || Array.isArray(m) || !/_boden_/i.test(m.name)) return;
    // The meadow's own ground (the surface's `obw_4_boden_*` pieces) is ground like the terrain: drawn with it.
    if (/^obw_/i.test(m.name)) return void (mesh.renderOrder = -2);
    mesh.geometry.boundingBox ?? mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox!;
    if (box.max.y - box.min.y > 4) return;
    let patch = patchMats.get(m);
    if (!patch) {
      patch = m.clone();
      patch.userData = { ...m.userData, lit: false };
      patch.depthWrite = false;
      // Its ragged edge is blended (the engine's shader 3), yet it is drawn in its place among the solid things, never
      // with the see-through ones after them all: there, tested nearer the eye as it is, it lay over whatever stood or
      // lay on it: the fireplace's own stones, a log before the chopping block, the feet of the gnome at work (the owner
      // 2026-11-22 "campfire carpet rendered too high covers parts of campfire model", "covering the feet"). A
      // material that blends by its own rule and does not call itself transparent stays in the solid list.
      if (patch.transparent) {
        patch.transparent = false;
        patch.blending = THREE.CustomBlending;
        patch.blendSrc = THREE.SrcAlphaFactor;
        patch.blendDst = THREE.OneMinusSrcAlphaFactor;
        patch.blendSrcAlpha = THREE.OneFactor;
        patch.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
      }
      patch.onBeforeCompile = (sh) => {
        // Along its own line of sight: the same place on screen, nearer in depth.
        sh.vertexShader = sh.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>\nmvPosition.xyz *= 1.0 - ${PATCH_BIAS.toFixed(2)} / max(${PATCH_BIAS.toFixed(2)} * 2.0, length(mvPosition.xyz));\ngl_Position = projectionMatrix * mvPosition;`);
      };
      patch.customProgramCacheKey = () => "ground-patch";
      lit(patch);
      patchMats.set(m, patch);
    }
    mesh.material = patch;
    mesh.renderOrder = -1;
  });
}

/**
 * A device short of memory: an iPhone or iPad (Safari kills a page that holds too much, without a word: a player's
 * iPhone 13 restarting in a co-op room, 2026-11-14), or a browser that says it has 4 GB or less.
 */
export function lowMemory(): boolean {
  if (typeof navigator === "undefined") return false;
  const n = navigator as Navigator & { deviceMemory?: number };
  return /iPhone|iPad|iPod/.test(n.userAgent) || (n.maxTouchPoints > 1 && /Macintosh/.test(n.userAgent)) || (n.deviceMemory !== undefined && n.deviceMemory <= 4);
}

/** Each cut-out picture's bled pixels, by its name (the same picture comes with many models). */
const bled = new Map<string, { data: Uint8Array<ArrayBuffer>; w: number; h: number } | null>();

/**
 * The cut-outs' pictures (alpha test: the mushrooms' gills, leaves, grass) have black in their see-through pixels, and
 * the filtering and the smaller mipmaps mix it into the edge that stays: a dark rim round every leaf (2026-11-15,
 * 11-17: "pilze edges"). The colour of the nearest opaque pixels is spread 8 pixels into the see-through ones (their
 * alpha kept), as a texture tool's edge padding does, so the edge mixes with its own colour. (As raw pixels: a canvas
 * keeps no colour in a pixel with no alpha.) A device short of memory gets them at half size, as the rest.
 */
function bleedCutouts(scene: THREE.Object3D) {
  if (typeof document === "undefined") return;
  const made = new Map<THREE.Texture, THREE.Texture>();
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    for (const mat of m ? (Array.isArray(m) ? m : [m]) : []) {
      const std = mat as THREE.MeshStandardMaterial;
      const v = std.map;
      // (Not a cut-out turned round, shader 9: its drawn pixels are the see-through ones of a plain cut-out.)
      if (!v || !(mat.alphaTest > 0) || mat.userData.invcut || v.userData.bled) continue;
      const got = made.get(v);
      if (got) {
        std.map = got;
        continue;
      }
      const img = v.image as (CanvasImageSource & { width: number; height: number; close?: () => void }) | undefined;
      if (!img?.width || !img.height) continue;
      const key = `${v.name}|${img.width}x${img.height}`;
      let p = bled.get(key);
      if (p === undefined) bled.set(key, (p = bleed(img, lowMemory())));
      if (!p) continue;
      const t = new THREE.DataTexture(p.data, p.w, p.h, THREE.RGBAFormat);
      t.name = v.name;
      t.colorSpace = v.colorSpace;
      t.wrapS = v.wrapS;
      t.wrapT = v.wrapT;
      t.magFilter = v.magFilter;
      t.minFilter = v.minFilter;
      t.anisotropy = v.anisotropy;
      t.generateMipmaps = true;
      t.flipY = false;
      t.userData.bled = true;
      t.needsUpdate = true;
      img.close?.();
      made.set(v, t);
      std.map = t;
    }
  });
}

function bleed(img: CanvasImageSource & { width: number; height: number }, halve: boolean): { data: Uint8Array<ArrayBuffer>; w: number; h: number } | null {
  // (Its colours as stored: through a 2D canvas a half see-through edge comes back rounded and tinted.)
  let got = pixelsOf(img as TexImageSource & { width: number; height: number });
  if (!got) {
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    got = ctx.getImageData(0, 0, c.width, c.height);
  }
  const px = got.data;
  const w = got.width;
  const h = got.height;
  const n = w * h;
  // 0 not reached yet, 1 its colour is set (opaque, or filled in by an earlier ring), 2 filled in this ring, 3 queued.
  const done = new Uint8Array(n);
  let ring: number[] = [];
  for (let i = 0; i < n; i++) if (px[i * 4 + 3] >= 128) done[i] = 1;
  for (let i = 0; i < n; i++) {
    if (done[i]) continue;
    const x = i % w;
    const y = (i - x) / w;
    if ((x > 0 && done[i - 1]) || (x < w - 1 && done[i + 1]) || (y > 0 && done[i - w]) || (y < h - 1 && done[i + w])) ring.push(i);
  }
  for (let step = 0; step < 8 && ring.length; step++) {
    const fill: number[] = [];
    for (const i of ring) {
      const x = i % w;
      const y = (i - x) / w;
      let r = 0;
      let g = 0;
      let b = 0;
      let k = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if ((!dx && !dy) || xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const j = yy * w + xx;
          if (done[j] !== 1) continue;
          r += px[j * 4];
          g += px[j * 4 + 1];
          b += px[j * 4 + 2];
          k++;
        }
      if (k) (px[i * 4] = r / k), (px[i * 4 + 1] = g / k), (px[i * 4 + 2] = b / k), (done[i] = 2), fill.push(i);
    }
    const next: number[] = [];
    for (const i of fill) {
      done[i] = 1;
      const x = i % w;
      const y = (i - x) / w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) if (j >= 0 && !done[j]) (done[j] = 3), next.push(j);
    }
    for (const j of next) done[j] = 0;
    ring = next;
  }
  if (!halve || w <= 64 || h <= 64) return { data: new Uint8Array(px), w, h };
  const hw = w >> 1;
  const hh = h >> 1;
  const out = new Uint8Array(hw * hh * 4);
  for (let y = 0; y < hh; y++)
    for (let x = 0; x < hw; x++)
      for (let ch = 0; ch < 4; ch++) {
        const at = (yy: number, xx: number) => px[(yy * w + xx) * 4 + ch];
        out[(y * hw + x) * 4 + ch] = (at(2 * y, 2 * x) + at(2 * y, 2 * x + 1) + at(2 * y + 1, 2 * x) + at(2 * y + 1, 2 * x + 1)) >> 2;
      }
  return { data: out, w: hw, h: hh };
}

/**
 * A model's pictures at half their size, a quarter of the memory (the jungle's scenery is some 470 pictures of
 * 256 x 256: 160 MB on the graphics card with their mipmaps, 40 MB halved). On a phone's screen a model is a few
 * dozen pixels tall, so the 128 x 128 picture still has more texels than the screen shows.
 */
function halveTextures(scene: THREE.Object3D) {
  const done = new Set<THREE.Texture>();
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    for (const mat of m ? (Array.isArray(m) ? m : [m]) : [])
      for (const v of Object.values(mat)) {
        if (!(v instanceof THREE.Texture) || done.has(v) || (v as THREE.DataTexture).isDataTexture) continue;
        done.add(v);
        const img = v.image as (CanvasImageSource & { width: number; height: number; close?: () => void }) | undefined;
        if (!img || !(img.width > 64) || !(img.height > 64) || typeof document === "undefined") continue;
        const c = document.createElement("canvas");
        c.width = img.width >> 1;
        c.height = img.height >> 1;
        const ctx = c.getContext("2d");
        if (!ctx) continue;
        // (A glTF texture is uploaded unflipped, flipY false, from a bitmap or a canvas alike: the picture keeps its way up.)
        ctx.drawImage(img, 0, 0, c.width, c.height);
        img.close?.();
        v.image = c;
        v.needsUpdate = true;
      }
  });
}

/** More morph targets than this and a mesh is morphed on the CPU (jungle3d.ts cpuMorph, which says why). */
export const GPU_MORPHS = 256;

/**
 * A heavy flip-book mesh's frames in one buffer of 16-bit numbers (a value is `data[frame * size + i] * scale`): the
 * shapes of a mesh with more than GPU_MORPHS targets, which only the CPU reads (jungle3d.ts cpuMorph). As the loader
 * leaves them a gnome's 6 000 frames are 55 000 attributes of floats of their own, 47 MB a gnome model and as much
 * again in the objects round them; a phone with little memory dropped the page.
 */
export interface Packed {
  data: Int16Array;
  scale: number;
  /** Numbers a frame (three a vertex). */
  size: number;
  count: number;
}

function packFrames(g: GLTF) {
  let packed = false;
  g.scene.traverse((o) => {
    const geo = (o as THREE.Mesh).isMesh ? ((o as THREE.Mesh).geometry as THREE.BufferGeometry) : null;
    const targets = geo?.morphAttributes.position as THREE.BufferAttribute[] | undefined;
    if (!geo || !targets || targets.length <= GPU_MORPHS || geo.userData.packed) return;
    const size = targets[0]!.array.length;
    let most = 0;
    for (const t of targets) for (let i = 0, a = t.array; i < size; i++) most = Math.max(most, Math.abs(a[i]!));
    const scale = (most || 1) / 32767;
    const data = new Int16Array(size * targets.length);
    targets.forEach((t, j) => {
      for (let i = 0, a = t.array, at = j * size; i < size; i++) data[at + i] = Math.round(a[i]! / scale);
    });
    geo.userData.packed = { data, scale, size, count: targets.length } satisfies Packed;
    delete geo.morphAttributes.position;
    delete geo.morphAttributes.normal;
    packed = true;
  });
  if (!packed) return;
  // What is left of such a model lets go of the file: the loader's arrays are windows into the file's buffer views (a
  // gnome's one view of 37 MB), which stayed whole for the few points, faces and key times still read from it.
  const own = <T extends { buffer: ArrayBufferLike; byteLength: number; slice(): T }>(a: T): T => (a.buffer.byteLength > a.byteLength ? a.slice() : a);
  g.scene.traverse((o) => {
    const geo = (o as THREE.Mesh).isMesh ? ((o as THREE.Mesh).geometry as THREE.BufferGeometry) : null;
    if (!geo) return;
    for (const a of [...Object.values(geo.attributes), ...(geo.index ? [geo.index] : []), ...Object.values(geo.morphAttributes).flat()]) {
      const at = a as THREE.BufferAttribute;
      if (at.isBufferAttribute && !(at as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute) at.array = own(at.array as Float32Array);
    }
  });
  for (const c of g.animations)
    for (const t of c.tracks) {
      t.times = own(t.times as Float32Array);
      t.values = own(t.values as Float32Array);
    }
}

/** A morphed mesh's normals frame by frame (jungle3d.ts cpuMorph reads them): sphere.dat's directions and a byte per
 * vertex per frame. */
export type FrameNormals = { sphere: Float32Array; idx: Uint8Array; count: number };

/**
 * Each morph frame's own normals (db3.py frame_normals: the 3db keeps a normal per vertex per frame, an index into
 * sphere.dat). Without them every frame was lit with the first frame's: a hamster's or a caterpillar's moving body
 * went light and dark as it moved, a building's moving parts kept their resting light (2026-11-17 "audit the
 * normal handling on all anim models"). A mesh the GPU morphs gets them as its targets' normals; a CPU-morphed one
 * keeps the bytes (`userData.frameNormals`) and blends the two frames it shows.
 */
async function frameNormals(g: GLTF) {
  const table = (g.userData as { sphere?: number[] }).sphere;
  if (!table) return;
  const sphere = Float32Array.from(table);
  const jobs: Promise<void>[] = [];
  g.scene.traverse((o) => {
    const geo = (o as THREE.Mesh).isMesh ? ((o as THREE.Mesh).geometry as THREE.BufferGeometry) : null;
    const spec = geo?.userData.normals as { view: number; count: number } | undefined;
    const targets = geo?.morphAttributes.position as THREE.BufferAttribute[] | undefined;
    const base = geo?.attributes.normal as THREE.BufferAttribute | undefined;
    if (!geo || !spec || !targets?.length || !base || geo.userData.frameNormals) return;
    jobs.push(
      (g.parser.getDependency("bufferView", spec.view) as Promise<ArrayBuffer>).then((buf) => {
        const idx = new Uint8Array(buf);
        const n = spec.count;
        if (idx.length < n * targets.length) return;
        geo.userData.frameNormals = { sphere, idx, count: n } satisfies FrameNormals;
        if (targets.length > GPU_MORPHS) return;
        // glTF targets are relative: each frame's normal less the base's.
        const b = base.array as Float32Array;
        geo.morphAttributes.normal = targets.map((_, j) => {
          const d = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) {
            const k = idx[j * n + i] * 3;
            d[i * 3] = sphere[k] - b[i * 3];
            d[i * 3 + 1] = sphere[k + 1] - b[i * 3 + 1];
            d[i * 3 + 2] = sphere[k + 2] - b[i * 3 + 2];
          }
          return new THREE.BufferAttribute(d, 3);
        });
      }),
    );
  });
  await Promise.all(jobs);
}

/**
 * A flip-book clip of a model with many frames (the gnomes' 6091, the trolls' 1386): which frame each of its keys shows.
 * The export has such a clip as a weights track, a number per frame of the model per key, and three kept it so:
 * `keys × frames` floats a clip and mesh, 600 MB for the two gnome models, and a buffer of every frame's weight in
 * each of an actor's 582 actions besides (the heap of 1.2 GB on the owner's Mac, 2026-11-14; a small phone's tab died of
 * it). Here the track never reaches three: the keys' times and frames are read from the file's sparse rows, the clip
 * keeps its length, and the view writes the two frames' weights a moment needs itself (jungle3d.ts stepFlips).
 */
export interface Flip {
  /** The node the clip moves, by its name in the file (the loader keeps it as `userData.name`): every morphed mesh under it. */
  node: string;
  times: Float32Array;
  frames: Uint16Array;
}
export const FLIPS = new WeakMap<THREE.AnimationClip, Flip[]>();

interface GlbJson {
  nodes?: { name?: string; mesh?: number }[];
  meshes?: { primitives: { targets?: unknown[] }[] }[];
  accessors?: { bufferView?: number; byteOffset?: number; componentType: number; count: number; sparse?: { count: number; indices: { bufferView: number; byteOffset?: number; componentType: number }; values: { bufferView: number; byteOffset?: number } } }[];
  bufferViews?: { byteOffset?: number; byteLength: number }[];
  animations?: { channels: { sampler: number; target: { node?: number; path: string } }[]; samplers: { input: number; output: number }[] }[];
}

/**
 * The file without its heavy weights channels, and those channels as flip tables by the animation's place in the file.
 * A file that has none comes back as it is.
 */
function takeFlips(bytes: Uint8Array): { buf: ArrayBuffer; flips: Map<number, Flip[]> } {
  const flips = new Map<number, Flip[]>();
  const whole = () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  try {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (dv.getUint32(0, true) !== 0x46546c67) return { buf: whole(), flips };
    const len = dv.getUint32(12, true);
    const bin = 20 + len + 8;
    const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + len))) as GlbJson;
    const acc = json.accessors ?? [];
    const views = json.bufferViews ?? [];
    const at = (view: number, off = 0) => bin + (views[view]!.byteOffset ?? 0) + off;
    (json.animations ?? []).forEach((a, ai) => {
      const kept: typeof a.channels = [];
      for (const c of a.channels) {
        const node = c.target.node === undefined ? undefined : json.nodes?.[c.target.node];
        const n = node?.mesh === undefined ? 0 : (json.meshes?.[node.mesh]?.primitives[0]?.targets?.length ?? 0);
        const sm = a.samplers[c.sampler];
        const inp = sm && acc[sm.input];
        const out = sm && acc[sm.output];
        if (c.target.path !== "weights" || n <= GPU_MORPHS || !node?.name || !inp || inp.bufferView === undefined || !out?.sparse || out.bufferView !== undefined || out.count !== inp.count * n) {
          kept.push(c);
          continue;
        }
        const keys = inp.count;
        const times = new Float32Array(keys);
        for (let k = 0; k < keys; k++) times[k] = dv.getFloat32(at(inp.bufferView, inp.byteOffset ?? 0) + k * 4, true);
        const frames = new Uint16Array(keys);
        const best = new Float32Array(keys);
        const sp = out.sparse;
        const wide = sp.indices.componentType === 5125 ? 4 : sp.indices.componentType === 5123 ? 2 : 1;
        const io = at(sp.indices.bufferView, sp.indices.byteOffset ?? 0);
        const vo = at(sp.values.bufferView, sp.values.byteOffset ?? 0);
        for (let i = 0; i < sp.count; i++) {
          const idx = wide === 4 ? dv.getUint32(io + i * 4, true) : wide === 2 ? dv.getUint16(io + i * 2, true) : dv.getUint8(io + i);
          const v = dv.getFloat32(vo + i * 4, true);
          const k = Math.floor(idx / n);
          if (k < keys && v > best[k]!) (best[k] = v), (frames[k] = idx - k * n);
        }
        let list = flips.get(ai);
        if (!list) flips.set(ai, (list = []));
        list.push({ node: node.name, times, frames });
      }
      a.channels = kept;
    });
    if (!flips.size) return { buf: whole(), flips };
    // The file again with the lighter list: its header, the new JSON (padded with spaces to four), the same binary chunk.
    const text = new TextEncoder().encode(JSON.stringify(json));
    const pad = (4 - (text.length % 4)) % 4;
    const rest = bytes.subarray(20 + len);
    const out = new Uint8Array(20 + text.length + pad + rest.length);
    const ov = new DataView(out.buffer);
    ov.setUint32(0, 0x46546c67, true);
    ov.setUint32(4, 2, true);
    ov.setUint32(8, out.length, true);
    ov.setUint32(12, text.length + pad, true);
    ov.setUint32(16, 0x4e4f534a, true);
    out.set(text, 20);
    out.fill(0x20, 20 + text.length, 20 + text.length + pad);
    out.set(rest, 20 + text.length + pad);
    return { buf: out.buffer, flips };
  } catch {
    flips.clear();
    return { buf: whole(), flips };
  }
}

/** models/shaders.json: per model, the engine shader of each material that isn't the plain cut-out (db3.py `shaders`). */
let shaderTable: Promise<Record<string, Record<string, number>>> | null = null;
const shaderRows = (files: Files): Promise<Record<string, Record<string, number>>> =>
  (shaderTable ??= files("models/shaders.json")
    .then((b) => (b ? (JSON.parse(new TextDecoder().decode(b)) as Record<string, Record<string, number>>) : {}))
    .catch(() => ({})));

/**
 * Every model the import exported, by its file's name in lower case without `.glb`: shaders.json has a row for each
 * (import.py writes it over every GLB; test/shaders.test.ts finds one without). What a scene's `set_anim` may draw a
 * thing with (the hat on the grave flickering between muetze_stein_a and muetze_stein_aus_a, the Lorelei's statue,
 * the closing's joints), so no hand-kept list of them is needed.
 */
export async function exportedModels(files: Files): Promise<Set<string>> {
  return new Set(Object.keys(await shaderRows(files)));
}

/**
 * The engine's "environment mapping" (shaders 5 and 7: gold, iron, crystals, the fountain's potion, the gnomes' worn
 * metal; The engine, the model renderer's vertex routine with `envmapenable`, option UseEnvMapping on by default):
 * no second picture, the material's own texture slides. A vertex's uv is its own plus its normal turned into the
 * camera's frame (x and y of it, a whole picture's width for a normal that lies sideways) plus a tenth of the
 * camera's place in x and y, so the picture runs over a round thing and swims as the view scrolls: the glint.
 */
function envMapped(x: THREE.Material) {
  const map = (x as THREE.MeshStandardMaterial).map;
  if (!map || x.userData.env) return;
  x.userData.env = true;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const prev = x.onBeforeCompile;
  x.onBeforeCompile = (sh, r) => {
    prev.call(x, sh, r);
    sh.vertexShader = sh.vertexShader.replace(
      "#include <defaultnormal_vertex>",
      `#include <defaultnormal_vertex>
#ifdef USE_MAP
vMapUv += vec2(transformedNormal.x, -transformedNormal.y) + vec2(cameraPosition.x, -cameraPosition.y) * 0.1;
#endif`,
    );
  };
  const key = x.customProgramCacheKey;
  x.customProgramCacheKey = () => key.call(x) + "|env";
}

/**
 * A material drawn as the engine's shader draws it (engine-re.md "model materials"). The exporter writes every
 * picture with alpha as a cut-out at half, which is shader 1 only: a potion's glass (shader 3, blended by its alpha)
 * was a hole to the floor behind it (2026-11-21 "model has a hole i can see ground through it").
 * 3, 4, 5: blended by the picture's alpha, any alpha above none drawn, depth written. 2, 6, 7: added over the
 * picture, no depth written; 2 unlit. 5 and 7 slide their texture by the normal (envMapped). (The glow outline of 4 and
 * 6 is drawn for the rings only.) 8 (alpha_light) and 11 (nolight_noalpha): opaque, the picture's alpha not looked at
 * (alphaenable and alphatestenable off: re/decomp/shaders-builtin.txt), 11 unlit: the lava world's walls, columns and
 * battlements, and its lava; as cut-outs at half most of a column was a hole (lava_seulen_128 is 79% below half). 8's
 * second texture stage (the light-map pair, stages 0xf and 0x10) is not read: the picture alone, lit as the rest.
 * 9 (model_solid_invalpha): the cut-out turned round, what has alpha of at most 127 drawn (the lava floors' rims).
 */
function engineShader(x: THREE.Material, flag: number | undefined): THREE.Material {
  if (flag === 8) {
    x.alphaTest = 0;
    x.transparent = false;
    return x;
  }
  if (flag === 11) {
    const m = new THREE.MeshBasicMaterial({ map: (x as THREE.MeshStandardMaterial).map, toneMapped: false });
    m.name = x.name;
    return m;
  }
  if (flag === 9) {
    if (!(x.alphaTest > 0)) return x;
    x.userData.invcut = true;
    const prev = x.onBeforeCompile;
    x.onBeforeCompile = (sh, r) => {
      prev.call(x, sh, r);
      sh.fragmentShader = sh.fragmentShader.replace("#include <alphatest_fragment>", "#ifdef USE_ALPHATEST\nif (diffuseColor.a > alphaTest) discard;\ndiffuseColor.a = 1.0;\n#endif");
    };
    const key = x.customProgramCacheKey;
    x.customProgramCacheKey = () => key.call(x) + "|invcut";
    return x;
  }
  if (flag === 5 || flag === 7) envMapped(x);
  if (flag === 3 || flag === 4 || flag === 5) {
    if (!(x.alphaTest > 0)) return x;
    x.transparent = true;
    x.alphaTest = 1 / 255;
    x.depthWrite = true;
    x.userData.blend = true;
    return x;
  }
  if (flag === 2 || flag === 6 || flag === 7) {
    const std = x as THREE.MeshStandardMaterial;
    const m = flag === 2 ? new THREE.MeshBasicMaterial({ map: std.map, toneMapped: false }) : x;
    m.name = x.name;
    m.transparent = true;
    m.alphaTest = 0;
    m.blending = THREE.AdditiveBlending;
    m.depthWrite = false;
    return m;
  }
  return x;
}

export async function gltf(files: Files, name: string): Promise<GLTF | null> {
  const bytes = await files(name).catch(() => null);
  if (!bytes) return null;
  const shaders = (await shaderRows(files))[name.slice(name.lastIndexOf("/") + 1).replace(/\.glb$/i, "").toLowerCase()];
  const { buf, flips } = takeFlips(bytes);
  // The deco's textures are shared files beside the models (models/tex/: re/tools/deco_models.py), fetched through the
  // asset slot like the models, once each.
  const manager = new THREE.LoadingManager();
  const uris = glbImageUris(bytes);
  if (uris.length) {
    const dir = name.slice(0, name.lastIndexOf("/") + 1);
    const map = new Map<string, string>();
    await Promise.all(
      uris.map(async (u) => {
        let url = texUrls.get(dir + u);
        if (!url) {
          url = files(dir + u)
            .then((b) => (b ? URL.createObjectURL(new Blob([b as BlobPart], { type: "image/png" })) : null))
            .catch(() => null);
          texUrls.set(dir + u, url);
        }
        const got = await url;
        if (got) map.set(u, got);
      }),
    );
    manager.setURLModifier((url) => map.get(url) ?? url);
  }
  const g = await new Promise<GLTF | null>((ok) => new GLTFLoader(manager).parse(buf, "", ok, () => ok(null)));
  // Each part of the model's first mesh marked with its submesh's number (one part a submesh, in their order: db3.py
  // build_mesh), which set_textureanimation <thing> <submesh> <frame> names (jungle3d.ts skin), and the scene's own
  // node marked as a model's top, so a thing riding another's link point (a hat, a tool, a clan's hair) is told from
  // the one it rides. The copies of the scene keep both (clone copies userData). (The loader knows which part a mesh
  // is only until its books go, below.)
  if (g) {
    const parts = (g.parser as unknown as { associations?: Map<THREE.Object3D, { meshes?: number; primitives?: number }> }).associations;
    g.scene.traverse((o) => {
      const at = (o as THREE.Mesh).isMesh ? parts?.get(o) : undefined;
      if (at?.meshes === 0) o.userData.submesh = at.primitives ?? 0;
    });
    g.scene.userData.model = true;
  }
  g?.scene.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    // A model the exporter wrote without normals (stein_00, the stone boulder) was lit as black all over (the owner
    // 2026-11-17 "black boulders"): its normals made from its faces.
    const geo = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if ((o as THREE.Mesh).isMesh && geo && !geo.attributes.normal) geo.computeVertexNormals();
    // A cut-out (leaves, grass: seen from both sides) is lit by the normal its file gives, as the engine lights a
    // vertex; turned to the side looked at, a canopy seen from below was black holes among its leaves
    // (original-start.png has none).
    // Back faces culled, as every model shader of the engine has them (engine-re.md "All model shaders"); drawn, a
    // mushroom's cap showed the inside of its rim as a black band under it (2026-11-17 "pilze black border"; the
    // original's own fly agarics in original-start.png have none). The files' cloth and leaves carry a layer for each
    // side where both are meant to be seen.
    if (!m) return;
    const drawn = (Array.isArray(m) ? m : [m]).map((x: THREE.Material) => {
      const cut = x.alphaTest > 0;
      const y = shaders ? engineShader(x, shaders[x.name]) : x;
      y.side = THREE.FrontSide;
      return lit(y, cut);
    });
    (o as THREE.Mesh).material = Array.isArray(m) ? drawn : drawn[0];
  });
  if (g) await frameNormals(g);
  if (g) packFrames(g);
  if (g) groundPatches(g.scene);
  if (g) bleedCutouts(g.scene);
  if (g && lowMemory()) halveTextures(g.scene);
  // Frames blend into the next as the original draws them (AnimIpol, on by default: engine-re.md "Smooth animation
  // between logic ticks"); the exporter writes STEP keys, which made every clip judder at 10 fps (the owner 11-08 21:04).
  if (g)
    for (const [i, list] of flips) {
      const clip = g.animations[i];
      if (!clip) continue;
      FLIPS.set(clip, list);
      for (const f of list) clip.duration = Math.max(clip.duration, f.times[f.times.length - 1] ?? 0);
    }
  for (const a of g?.animations ?? []) for (const t of a.tracks) t.setInterpolation(THREE.InterpolateLinear);
  // (Only clips with such a node: a growing thing's frames out of a point blend as before.)
  if (g) for (const a of g.animations) if (a.tracks.some((t) => /_prop\d+\.morphTargetInfluences$/.test(t.name))) for (const t of a.tracks) noBlendAcrossShapes(g.scene, t);
  // The loader's own books go once the model is made: its parser keeps the whole file, a copy of every buffer view and
  // the file's list (33 000 accessors for a gnome), some 100 MB a gnome model that nothing reads again.
  if (g) (g as { parser: unknown }).parser = null;
  return g;
}

/**
 * The original blends a frame into the next only where the two are the same mesh (it lerps vertex by vertex,
 * engine-re.md "Smooth animation between logic ticks"); where a clip changes to a mesh of another shape (the
 * caterpillar's crawl alternates between a 43- and a 39-vertex body, a gnome's pipe comes into its hand) the
 * exporter shows the other one as a node of its own, the one not shown collapsed to a point. Blended, the one body
 * shrank to that point while the other grew out of its own, both half there (2026-11-13 21:41: "raupe anim feels
 * jittery", "look weird and flat"). So a key where a node goes from collapsed to shown, or back, is a step: the frame
 * before is held until the change.
 */
export function noBlendAcrossShapes(scene: THREE.Object3D, t: THREE.KeyframeTrack) {
  const m = /^(.*)\.morphTargetInfluences$/.exec(t.name);
  if (!m) return;
  const node = scene.getObjectByName(m[1]);
  let mesh: THREE.Mesh | undefined;
  node?.traverse((o) => (mesh ??= (o as THREE.Mesh).isMesh ? (o as THREE.Mesh) : undefined));
  const geo = mesh?.geometry;
  const pos = geo?.attributes.position as THREE.BufferAttribute | undefined;
  const targets = geo?.morphAttributes.position as THREE.BufferAttribute[] | undefined;
  if (!geo || !pos || !targets?.length) return;
  const keys = t.times.length;
  const n = t.values.length / keys;
  if (n !== targets.length || keys < 2) return;
  // How big the mesh is at a key (its one target on, or none): a point when collapsed.
  const size = (k: number) => {
    let on = -1;
    for (let i = 0; i < n; i++) if (t.values[k * n + i]! > 0.5) on = i;
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    const d = on >= 0 ? targets[on]! : null;
    for (let v = 0; v < pos.count; v++)
      for (let c = 0; c < 3; c++) {
        const x = pos.getComponent(v, c) + (d ? d.getComponent(v, c) - (geo.morphTargetsRelative ? 0 : pos.getComponent(v, c)) : 0);
        lo[c] = Math.min(lo[c]!, x);
        hi[c] = Math.max(hi[c]!, x);
      }
    return Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!);
  };
  const sizes = Array.from({ length: keys }, (_, k) => size(k));
  const big = Math.max(...sizes);
  const point = sizes.map((x) => x < big * 0.01);
  if (!point.some(Boolean) || point.every(Boolean)) return;
  const times: number[] = [];
  const values: number[] = [];
  for (let k = 0; k < keys; k++) {
    if (k > 0 && point[k] !== point[k - 1]) {
      // The frame before, held up to the change.
      times.push(t.times[k]! - Math.min(1e-4, (t.times[k]! - t.times[k - 1]!) / 2));
      values.push(...t.values.subarray((k - 1) * n, k * n));
    }
    times.push(t.times[k]!);
    values.push(...t.values.subarray(k * n, (k + 1) * n));
  }
  t.times = new Float32Array(times);
  t.values = new Float32Array(values);
}

/**
 * The level's light, one texel per rules tile, shared by every lit material (jungle3d.ts syncLight writes it):
 * `map`: rgb the point lights' sum there (each `c · exp(−2 d² / R²)`, c = colour × 31 / 2; a byte is a quarter),
 * alpha the grey fog's strength; `from`: xy where the light from the lights left of the texel comes from, as tiles
 * from the texel (their weighted middle; byte = (tiles + 8) × 16), z its depth (× 16), alpha the base light B halved
 * (baselight × 16 + 64: 384 under the sky, 128 underground); `side`: the same for the lights right of it (rgb), alpha
 * the left ones' share of the sum; `one`: red and green = how much of each side's light comes from one direction (1
 * for a single light, less where several light a tile from different sides: the length of their directions' weighted
 * sum). The two sides apart: the engine sums each light by its own angle, and one middle for all lumped a torch behind
 * a cave's wall with the one before it, so the cave's stepped edges facing the near torch got a tenth (the black
 * strips at its ceiling's corners, 2026-11-14). `rect` is the map's world rect: x0, y0 (the top edge's -y), w, h.
 */
export const LIGHT = {
  map: { value: new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1) as THREE.Texture },
  from: { value: new THREE.DataTexture(new Uint8Array([128, 128, 192, 192]), 1, 1) as THREE.Texture },
  side: { value: new THREE.DataTexture(new Uint8Array([128, 128, 192, 255]), 1, 1) as THREE.Texture },
  one: { value: new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1) as THREE.Texture },
  rect: { value: new THREE.Vector4(0, 0, 1, 1) },
  /**
   * The horizon zone the camera stands in (`horizon_set`, Diggles-Unity BACKDROP_PARALLAX_RE §3-4): rgb 0..1 and its
   * depth; depth 0 when none. A model behind the deepest floor (z < 0) melts into that colour with its distance
   * (the engine: f = clamp(−z / depth)), so the scenery seen through a cave's rear opening fades into the
   * backdrop.
   */
  zone: { value: new THREE.Vector4(0, 0, 0, 0) },
  /** Per tile corner (one texel more each way than `map`): red 1 where a never-seen tile touches the corner. */
  edge: { value: new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1) as THREE.Texture },
};
LIGHT.edge.value.needsUpdate = true;
LIGHT.map.value.needsUpdate = true;
LIGHT.from.value.needsUpdate = true;
LIGHT.side.value.needsUpdate = true;
LIGHT.one.value.needsUpdate = true;

/**
 * Lights a material as the original's engine lights a vertex, terrain and models alike (Diggles-Unity
 * RENDERING_LIGHTING_RESEARCH §2a, the engine / the engine; The owner 2026-11-13 17:07 "light casts shadows"):
 *   I = (B · sun(N) + 255 · Σ c · exp(−2 d² / R²) · max(N·L, 0.1)) × 0.1
 *   colour = texture · min(I, 255) / 255 + clamp(I − 255, 0, 64) / 255
 * with the fixed sun `3.6 − 2.546 nx − 2.546 ny` (the engine's y runs down; depth counts nothing), so a face turned
 * to a torch is bright, one turned away keeps a tenth, and many torches never blind (the cap). The lights' sum and
 * where it comes from are read per tile (LIGHT); a model takes the law at its vertices, the ground at every pixel. Once per material.
 * `asIs`: the normal is used as given (the ground's authored ones), not turned to the side that is looked at.
 * `ground`: a back wall takes the torch light as if flat (below). Only the ground: on a model (every cut-out model,
 * the gnomes too, had it with `asIs`) each face turned to the camera took the torch flat, and a gnome by a torch showed
 * every facet (2026-11-17 "blocky in direct torchlight").
 */
/** The light law at a point with a normal (see `lit`), for a vertex shader: the light, and the grey fog's strength. */
/** The ground lit at its vertices as the engine's (off: at every pixel, as before 2026-11-21). */
const VERTEX_GROUND = true;
const LIT_LAW = `vec3 litLaw(vec3 vLitPos, vec3 litN, out float litFog) {
vec2 litUv = vec2((vLitPos.x - lightRect.x) / lightRect.z, 1.0 - (-vLitPos.y - lightRect.y) / lightRect.w);
vec4 lm2 = texture2D(lightMap2, litUv);
lm2.rgb *= 255.0 / 4.0;
vec4 lf2 = texture2D(lightFrom, litUv) * 255.0;
lf2 = vec4(lf2.x / 16.0 - 8.0, lf2.y / 16.0 - 8.0, lf2.z / 16.0, lf2.a * 2.0);
float litSun = 3.6 - 2.546 * litN.x + 2.546 * litN.y;
vec4 ls2 = texture2D(lightSide, litUv);
vec3 lr2 = ls2.rgb * 255.0;
lr2 = vec3(lr2.x / 16.0 - 8.0, lr2.y / 16.0 - 8.0, lr2.z / 16.0);
vec4 lo2 = texture2D(lightOne, litUv);
vec3 litL = normalize(vec3(lf2.x, -lf2.y, lf2.z - vLitPos.z) + vec3(0.0, 0.0, 0.0001));
vec3 litR = normalize(vec3(lr2.x, -lr2.y, lr2.z - vLitPos.z) + vec3(0.0, 0.0, 0.0001));
// The engine's distance is the full one, depth too (docs/engine-re.md "A torch's light on the walls" 2): the tile's
// sum is over x and y, the fragment's own depth from the light takes the rest (exp(−2 dz² / R²), R the torch's 6).
float litDz = lf2.z - vLitPos.z;
float litDzR = lr2.z - vLitPos.z;
// Each side by its own angle (LIGHT.side), as the engine takes each light by its own.
// The ground's torch light on a back wall as if flat: the block files' leaning normals took a torch's grazing light
// at two tiles at 1.5 to 1.8 times the engine's, so the pools of a shaft's torches ran into one band; flat, the law
// gives the Let's Play's own values (docs/engine-re.md "Lighting against the Let's Play" 3). How flat goes by the
// rock's own normal, smoothly (fully flat within about 30 degrees of the camera, as authored past about 55): a switch
// per triangle by its face (11-15) lit every lump that stood in front of a torch as one dark square, its neighbours
// bright (2026-11-17 "weird square dark faces in back of natural cave"). Floors, roofs and side walls keep the
// rock's normals; the fixed sun keeps them everywhere (the rock's own shading).
vec3 litNT = litN;
float litA = ls2.a * exp(-litDz * litDz / 18.0) * max(dot(litNT, litL) * lo2.r, 0.1)
  + (1.0 - ls2.a) * exp(-litDzR * litDzR / 18.0) * max(dot(litNT, litR) * lo2.g, 0.1);
// The edge of the unknown (the engine: the corners' light scale S, −128 where a never-seen tile touches, doubled
// by the interpolation): below 0 the base light is × (1 + S/256) and no light counts, above it the lights × S. So an
// explored tile is black at the edge, its plain light by its middle, its torches' full light at its far side.
float litS = 1.0 - 2.0 * texture2D(lightEdge, vec2((vLitPos.x - lightRect.x + 0.5) / (lightRect.z + 1.0), 1.0 - (-vLitPos.y - lightRect.y + 0.5) / (lightRect.w + 1.0))).r;
vec3 litI = (lf2.a * litSun * clamp(1.0 + litS, 0.0, 1.0) + 255.0 * lm2.rgb * litA * max(litS, 0.0)) * (0.1 / 255.0);
litFog = lm2.a;
return litI;
}
`;

export function lit<M extends THREE.Material>(m: M, asIs = false, ground = false): M {
  if (m.userData.lit || (m as THREE.Material & { isMeshBasicMaterial?: boolean }).isMeshBasicMaterial) return m;
  m.userData.lit = true;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.uniforms.lightMap2 = LIGHT.map;
    sh.uniforms.lightFrom = LIGHT.from;
    sh.uniforms.lightOne = LIGHT.one;
    sh.uniforms.lightSide = LIGHT.side;
    sh.uniforms.lightRect = LIGHT.rect;
    sh.uniforms.horizonZone = LIGHT.zone;
    sh.uniforms.lightEdge = LIGHT.edge;
    // A model is lit at its vertices and the light runs between them, as the engine's (Gouraud: the engine lights
    // a vertex, the card does the rest): taken at every pixel the same law drew a sharp bright spot where a round
    // low-poly body turned to the torch (2026-11-17 "glossy and blocky when near light", "wuker weirdly glossy").
    // Both sides of a face are worked out, the one looked at is used. The ground keeps the law per pixel.
    const UNI = "uniform sampler2D lightMap2;\nuniform sampler2D lightFrom;\nuniform sampler2D lightOne;\nuniform sampler2D lightSide;\nuniform vec4 lightRect;\nuniform sampler2D lightEdge;";
    // The ground too, at its vertices (2026-11-21: the engine builds the terrain's vertex colours by this same law,
    // TUNNEL_TORCH_LIGHTING_RE "summed on top of the base while building vertex colours", and the card runs them
    // between; per pixel was ours). Its back walls keep the torch term as if flat (LIT_LAW's note).
    if (!ground || VERTEX_GROUND) {
      const law = ground ? LIT_LAW.replace("vec3 litNT = litN;", "vec3 litNT = normalize(mix(litN, vec3(0.0, 0.0, 1.0), smoothstep(0.55, 0.85, litN.z)));") : LIT_LAW;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", `#include <common>\nvarying vec3 vLitPos;\nvarying vec3 vLitI;\nvarying vec3 vLitIB;\nvarying float vLitFog;\n${UNI}\n${law}`)
        .replace(
          "#include <worldpos_vertex>",
          `#include <worldpos_vertex>
vLitPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vec3 litNW = normalize(inverseTransformDirection(transformedNormal, viewMatrix) + vec3(0.0, 0.0, 1e-6));
vLitI = litLaw(vLitPos, litNW, vLitFog);
float litFogB;
vLitIB = ${asIs ? "vLitI" : "litLaw(vLitPos, -litNW, litFogB)"};`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vLitPos;\nvarying vec3 vLitI;\nvarying vec3 vLitIB;\nvarying float vLitFog;\nuniform vec4 horizonZone;")
        .replace(
          "#include <opaque_fragment>",
          `vec3 litI = vLitI;
#ifdef DOUBLE_SIDED
litI = gl_FrontFacing ? vLitI : vLitIB;
#endif
vec4 lm2 = vec4(0.0, 0.0, 0.0, vLitFog);
// The engine multiplies the texture's bytes as they are (no linear light in 2001); three works in linear light and
// encodes at the end, which turned a fifth of the light into nearly half of the brightness: every cave flat grey, a
// torch's pool hardly brighter than the dark round it. So: the law on the encoded colour, then back to linear.
vec3 litC = pow(diffuseColor.rgb, vec3(1.0 / 2.2)) * clamp(litI, 0.0, 1.0) + clamp(litI - 1.0, 0.0, 64.0 / 255.0);
// Behind the deepest floor, into the horizon zone's colour (LIGHT.zone).
if (vLitPos.z < 0.0 && horizonZone.w > 0.0) litC = mix(litC, horizonZone.rgb, clamp(-vLitPos.z / horizonZone.w, 0.0, 1.0));
outgoingLight = pow(litC, vec3(2.2)) + totalEmissiveRadiance;
// The grey fog (FOG_OF_WAR_RE §4): a light veil (0xAA, 0xAA, 0x9B), about 4 % at the rock face (z 14.5) and all of
// it at the back (z 7); lights don't show through it.
float fogF = clamp((1.0 - (vLitPos.z - 7.0) * 0.1275) * lm2.a, 0.0, 1.0);
outgoingLight = mix(outgoingLight, vec3(0.667, 0.667, 0.608), fogF);
#include <opaque_fragment>`,
        );
      return;
    }
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLitPos;\nvarying vec3 vLitN;")
      .replace("#include <defaultnormal_vertex>", "#include <defaultnormal_vertex>\nvLitN = inverseTransformDirection(transformedNormal, viewMatrix);")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvLitPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLitPos;\nvarying vec3 vLitN;\nuniform sampler2D lightMap2;\nuniform sampler2D lightFrom;\nuniform sampler2D lightOne;\nuniform sampler2D lightSide;\nuniform vec4 lightRect;\nuniform vec4 horizonZone;\nuniform sampler2D lightEdge;")
      .replace(
        "#include <opaque_fragment>",
        `vec2 litUv = vec2((vLitPos.x - lightRect.x) / lightRect.z, 1.0 - (-vLitPos.y - lightRect.y) / lightRect.w);
vec4 lm2 = texture2D(lightMap2, litUv);
lm2.rgb *= 255.0 / 4.0;
vec4 lf2 = texture2D(lightFrom, litUv) * 255.0;
lf2 = vec4(lf2.x / 16.0 - 8.0, lf2.y / 16.0 - 8.0, lf2.z / 16.0, lf2.a * 2.0);
vec3 litN = normalize(vLitN);
#ifdef DOUBLE_SIDED
${asIs ? "" : "litN *= gl_FrontFacing ? 1.0 : -1.0;"}
#endif
float litSun = 3.6 - 2.546 * litN.x + 2.546 * litN.y;
vec4 ls2 = texture2D(lightSide, litUv);
vec3 lr2 = ls2.rgb * 255.0;
lr2 = vec3(lr2.x / 16.0 - 8.0, lr2.y / 16.0 - 8.0, lr2.z / 16.0);
vec4 lo2 = texture2D(lightOne, litUv);
vec3 litL = normalize(vec3(lf2.x, -lf2.y, lf2.z - vLitPos.z) + vec3(0.0, 0.0, 0.0001));
vec3 litR = normalize(vec3(lr2.x, -lr2.y, lr2.z - vLitPos.z) + vec3(0.0, 0.0, 0.0001));
// The engine's distance is the full one, depth too (docs/engine-re.md "A torch's light on the walls" 2): the tile's
// sum is over x and y, the fragment's own depth from the light takes the rest (exp(−2 dz² / R²), R the torch's 6).
float litDz = lf2.z - vLitPos.z;
float litDzR = lr2.z - vLitPos.z;
// Each side by its own angle (LIGHT.side), as the engine takes each light by its own.
// The ground's torch light on a back wall as if flat: the block files' leaning normals took a torch's grazing light
// at two tiles at 1.5 to 1.8 times the engine's, so the pools of a shaft's torches ran into one band; flat, the law
// gives the Let's Play's own values (docs/engine-re.md "Lighting against the Let's Play" 3). How flat goes by the
// rock's own normal, smoothly (fully flat within about 30 degrees of the camera, as authored past about 55): a switch
// per triangle by its face (11-15) lit every lump that stood in front of a torch as one dark square, its neighbours
// bright (2026-11-17 "weird square dark faces in back of natural cave"). Floors, roofs and side walls keep the
// rock's normals; the fixed sun keeps them everywhere (the rock's own shading).
${ground ? "vec3 litNT = normalize(mix(litN, vec3(0.0, 0.0, 1.0), smoothstep(0.55, 0.85, litN.z)));" : "vec3 litNT = litN;"}
float litA = ls2.a * exp(-litDz * litDz / 18.0) * max(dot(litNT, litL) * lo2.r, 0.1)
  + (1.0 - ls2.a) * exp(-litDzR * litDzR / 18.0) * max(dot(litNT, litR) * lo2.g, 0.1);
// The edge of the unknown (the engine: the corners' light scale S, −128 where a never-seen tile touches, doubled
// by the interpolation): below 0 the base light is × (1 + S/256) and no light counts, above it the lights × S. So an
// explored tile is black at the edge, its plain light by its middle, its torches' full light at its far side.
float litS = 1.0 - 2.0 * texture2D(lightEdge, vec2((vLitPos.x - lightRect.x + 0.5) / (lightRect.z + 1.0), 1.0 - (-vLitPos.y - lightRect.y + 0.5) / (lightRect.w + 1.0))).r;
vec3 litI = (lf2.a * litSun * clamp(1.0 + litS, 0.0, 1.0) + 255.0 * lm2.rgb * litA * max(litS, 0.0)) * (0.1 / 255.0);
// The engine multiplies the texture's bytes as they are (no linear light in 2001); three works in linear light and
// encodes at the end, which turned a fifth of the light into nearly half of the brightness: every cave flat grey, a
// torch's pool hardly brighter than the dark round it. So: the law on the encoded colour, then back to linear.
vec3 litC = pow(diffuseColor.rgb, vec3(1.0 / 2.2)) * clamp(litI, 0.0, 1.0) + clamp(litI - 1.0, 0.0, 64.0 / 255.0);
// Behind the deepest floor, into the horizon zone's colour (LIGHT.zone).
if (vLitPos.z < 0.0 && horizonZone.w > 0.0) litC = mix(litC, horizonZone.rgb, clamp(-vLitPos.z / horizonZone.w, 0.0, 1.0));
outgoingLight = pow(litC, vec3(2.2)) + totalEmissiveRadiance;
// The grey fog (FOG_OF_WAR_RE §4): a light veil (0xAA, 0xAA, 0x9B), about 4 % at the rock face (z 14.5) and all of
// it at the back (z 7); lights don't show through it.
float fogF = clamp((1.0 - (vLitPos.z - 7.0) * 0.1275) * lm2.a, 0.0, 1.0);
outgoingLight = mix(outgoingLight, vec3(0.667, 0.667, 0.608), fogF);
#include <opaque_fragment>`,
      );
  };
  // The patched shader is its own program (three caches programs by this key).
  const key = m.customProgramCacheKey;
  m.customProgramCacheKey = () => key.call(m) + (asIs ? "|lit10a" : "|lit10") + (ground ? "g" : "");
  return m;
}

export async function classModels(files: Files): Promise<Record<string, { model: string; clip: string }>> {
  // Tried a few times: without it every class's model (mushrooms, boxes, buildings) is a stand-in until a reload
  // (2026-11-08: "after a restart pilze and box are placeholders"; the gnomes, named directly, looked fine).
  for (let k = 0; k < 4; k++) {
    try {
      const b = await files(CLASSES);
      // Not there at all (no game files): the stand-ins, at once.
      if (!b) return {};
      const c = JSON.parse(new TextDecoder().decode(b)) as Record<string, { model: string; clip: string }>;
      if (Object.keys(c).length) return c;
    } catch (e) {
      console.warn(`classes.json, try ${k + 1}: ${e}`);
    }
    await new Promise((r) => setTimeout(r, 400 * 2 ** k));
  }
  return {};
}

/** The ground's textures as one array texture (GROUND_LAYERS order); a missing file stays mid grey. */
async function groundArray(files: Files): Promise<THREE.DataArrayTexture> {
  const S = 64;
  const data = new Uint8Array(S * S * 4 * GROUND_LAYERS.length).fill(128);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  await Promise.all(
    GROUND_LAYERS.map(async (name, i) => {
      const bytes = await files(name).catch(() => null);
      if (!bytes) return;
      const img = await createImageBitmap(new Blob([bytes as BlobPart], { type: "image/png" })).catch(() => null);
      if (!img) return;
      ctx.clearRect(0, 0, S, S);
      ctx.drawImage(img, 0, 0, S, S);
      data.set(ctx.getImageData(0, 0, S, S).data, i * S * S * 4);
    }),
  );
  const t = new THREE.DataArrayTexture(data, S, S, GROUND_LAYERS.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/**
 * The ground's material: Lambert lighting as the models get, with its colour from three layers per tile: stone and
 * earth blended by the per-vertex earth weight, then modulated twice over by the tile's moss detail.
 */
function groundMaterial(tex: THREE.DataArrayTexture): THREE.Material {
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.ground = { value: tex };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 tuv;\nattribute float earth;\nattribute vec3 layers;\nattribute float fade;\nvarying float vFade;\nvarying vec2 vTuv;\nvarying float vEarth;\nvarying float vDepth;\nflat varying vec3 vLayers;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvTuv = tuv; vFade = fade; vEarth = earth; vLayers = layers; vDepth = position.z;");
    // A roof takes the light a floor does (the original's ground is lit per corner by the level's light, not by the
    // way a face looks): from a cutscene's low camera a tunnel's roof was a black slab under the sky light's dark half.
    sh.fragmentShader = sh.fragmentShader.replace(
      "#include <normal_fragment_begin>",
      "#include <normal_fragment_begin>\nvec3 wnUp = inverseTransformDirection(normal, viewMatrix);\nwnUp.y = abs(wnUp.y);\nnormal = normalize((viewMatrix * vec4(wnUp, 0.0)).xyz);",
    );
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nprecision highp sampler2DArray;\nuniform sampler2DArray ground;\nvarying float vFade;\nvarying vec2 vTuv;\nvarying float vEarth;\nvarying float vDepth;\nflat varying vec3 vLayers;")
      .replace(
        "#include <map_fragment>",
        `vec4 gs = texture(ground, vec3(vTuv, vLayers.x));
vec4 ge = texture(ground, vec3(vTuv, vLayers.y));
vec4 gd = texture(ground, vec3(vTuv, vLayers.z));
// A ragged edge between stone and earth instead of a smooth fade: the stone's own light and dark pick the side.
float e = smoothstep(0.35, 0.65, vEarth + (dot(gs.rgb, vec3(0.333)) - 0.4) * 0.6);
// The two layers are multiplied as the engine does, on the textures' bytes as they are (encoded, not linear light:
// in linear light two mid greys times two came out a third darker, every wall near black under its torch).
const vec3 enc = vec3(1.0 / 2.2);
diffuseColor.rgb *= pow(clamp(mix(pow(gs.rgb, enc), pow(ge.rgb, enc), e) * pow(gd.rgb, enc) * 2.0, 0.0, 1.0), vec3(2.2));
// (No darkening of the rock's front face: the original has none; underground the per-tile base light does it, and on
// the surface it made the mountain's steps flat dark squares against the sky: the owner 11-08 21:02.)
// Toward the open sky the ground is cut away over its last half block (BACKDROP_PARALLAX_RE §4b: the engine
// packs the corners' bilinear into the diffuse alpha, and scape_solid draws it ALPHATEST GREATER 126, no blend): no
// rock band between the mountain or the meadow and the backdrop.
if (vFade * 255.0 <= 126.0) discard;`,
      );
  };
  return lit(m, true, true);
}

export class Terrain {
  readonly group = new THREE.Group();
  private chunks = new Map<number, THREE.Mesh>();
  private patterns: Int32Array;
  private orig: Uint32Array;
  private open: Uint8Array;
  private origOpen: Uint8Array;
  private material: THREE.Material;
  /** Corners open to the sky (open, above the first rock in their column): the ground is cut away toward them. */
  private sky: Uint8Array;
  readonly world: World;
  private bdb: Bdb;
  /** sphere.dat: 256 unit vectors the blocks' vertex normals index (null: not there, normals from the faces). */
  sphere: Float32Array | null = null;
  /** The original's cave templates (caves_1..4.pmp) and the caves laid, by the block they put where. */
  private caveTpl: (Pmp | null)[] = [];
  private caveBlock = new Map<number, number>();
  private caveKey = "";

  constructor(bdb: Bdb, world: World, origOpen: Uint8Array, material: THREE.Material) {
    this.bdb = bdb;
    this.world = world;
    this.orig = world.block.slice();
    this.origOpen = origOpen;
    this.open = origOpen.slice();
    this.material = material;
    this.patterns = cornerBlocks(bdb);
    // Better still, the blocks the level's own tunnels use for each pattern of open corners (the templates' look):
    // the most common block underground whose corners are that pattern, so a dug tunnel looks like a found one.
    const count = Array.from({ length: 16 }, () => new Map<number, number>());
    const { w, h } = world;
    // Underground: below the first rock in the column (the open air above it is the meadow and the sky).
    const top = new Int32Array(w).fill(h);
    for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) if (!origOpen[y * w + x]) (top[x] = y), (y = h);
    // The nodes open to the backdrop: the original's state 3, written from the templates' terrain alone.
    this.sky = new Uint8Array(w * h);
    this.skyNodes(0, 0, w, h);
    for (let y = 0; y + 1 < h; y++)
      for (let x = 0; x + 1 < w; x++) {
        const i = y * w + x;
        const b = this.orig[i];
        if (b >= bdb.count || y <= top[x] || y <= top[x + 1]) continue;
        const mask = (origOpen[i] ? 8 : 0) | (origOpen[i + 1] ? 4 : 0) | (origOpen[i + w] ? 2 : 0) | (origOpen[i + w + 1] ? 1 : 0);
        if (mask === 0) continue;
        let pure = 0;
        for (const [o, bit] of [[0, 8], [7, 4], [56, 2], [63, 1]] as const) {
          const v = bdb.aux[b * 89 + o];
          if (v < 13 === ((mask & bit) !== 0)) pure++;
        }
        if (pure === 4) count[mask].set(b, (count[mask].get(b) ?? 0) + 1);
      }
    count.forEach((m, mask) => {
      let best = -1;
      let n = 0;
      for (const [b, k] of m) if (k > n) (n = k), (best = b);
      if (best >= 0) this.patterns[mask] = best;
    });
    // The chunks are built as the camera comes to them (ensure): the whole map's width is far more than a screen.
  }

  /** Chunks drawn once (kept up to date as digging changes them; one never seen waits until it is). */
  private seen = new Set<number>();

  /**
   * Builds the chunks round a spot of the scene (x, -y as drawn) not built yet, `max` of them, nearest first: the
   * camera's view and a margin.
   */
  ensure(x: number, y: number, hw: number, hh: number, max = 3) {
    const bx = x - this.world.x0;
    const by = -y - this.world.y0;
    const c0 = Math.max(0, Math.floor((bx - hw) / CHUNK));
    const c1 = Math.min(Math.ceil(this.world.w / CHUNK) - 1, Math.floor((bx + hw) / CHUNK));
    const r0 = Math.max(0, Math.floor((by - hh) / CHUNK));
    const r1 = Math.min(Math.ceil(this.world.h / CHUNK) - 1, Math.floor((by + hh) / CHUNK));
    const todo: [number, number, number][] = [];
    for (let cy = r0; cy <= r1; cy++)
      for (let cx = c0; cx <= c1; cx++) if (!this.seen.has(cy * 1000 + cx)) todo.push([(cx + 0.5) * CHUNK - bx, (cy + 0.5) * CHUNK - by, cy * 1000 + cx]);
    todo.sort((a, b) => a[0] ** 2 + a[1] ** 2 - (b[0] ** 2 + b[1] ** 2));
    for (const [, , k] of todo.slice(0, max)) {
      this.seen.add(k);
      this.rebuild(k % 1000, Math.floor(k / 1000));
    }
  }

  /** A chunk drawn again (its blocks changed), if it was drawn before. */
  private redraw(cx: number, cy: number) {
    if (this.seen.has(cy * 1000 + cx)) this.rebuild(cx, cy);
  }

  /**
   * The world grown down to `h` rows (a level of the whole map's width, growth.ts): earth below, stone where the bands
   * put it (`stone`), nothing open, nothing drawn yet.
   */
  growRows(h: number, stone: (x: number, y: number) => boolean) {
    const W = this.world;
    if (h <= W.h) return;
    const n = W.w * h;
    const grow = <T extends Uint8Array | Uint16Array | Uint32Array>(a: T, make: (n: number) => T): T => {
      const b = make(n);
      b.set(a);
      return b;
    };
    W.block = grow(W.block, (k) => new Uint32Array(k));
    W.terrain = grow(W.terrain, (k) => new Uint8Array(k));
    W.cells = grow(W.cells, (k) => new Uint16Array(k));
    for (let y = W.h; y < h; y++) for (let x = 0; x < W.w; x++) if (stone(W.x0 + x, W.y0 + y)) W.terrain[y * W.w + x] = 4;
    this.orig = grow(this.orig, (k) => new Uint32Array(k));
    this.open = grow(this.open, (k) => new Uint8Array(k));
    this.origOpen = grow(this.origOpen, (k) => new Uint8Array(k));
    this.sky = grow(this.sky, (k) => new Uint8Array(k));
    // The chunks of the old last row reach into the new rows now.
    const last = Math.floor((W.h - 1) / CHUNK);
    W.h = h;
    for (let cx = 0; cx < Math.ceil(W.w / CHUNK); cx++) this.redraw(cx, last);
  }

  /**
   * A template stamped into the world as the rules did (growth.ts load_next: map_template over what is there): its
   * blocks, terrain and moss; the tiles it covers open as it makes them before any digging (`open`, by world tile);
   * the chunks round it drawn again.
   */
  stamp(st: { pmp: Pmp; x: number; y: number; l2m?: { w: number; h: number; cells: Uint16Array } | null }, open: (x: number, y: number) => boolean | null) {
    const W = this.world;
    stampInto(W, st);
    const x0 = Math.max(0, st.x - W.x0);
    const y0 = Math.max(0, st.y - W.y0);
    const x1 = Math.min(W.w, st.x - W.x0 + st.pmp.w);
    const y1 = Math.min(W.h, st.y - W.y0 + st.pmp.h);
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = y * W.w + x;
        this.orig[i] = W.block[i];
        const o = open(W.x0 + x, W.y0 + y);
        if (o !== null) this.origOpen[i] = o ? 1 : 0;
      }
    this.skyNodes(x0 - 1, y0 - 1, x1, y1);
    for (let cy = Math.floor(Math.max(0, y0 - 1) / CHUNK); cy <= Math.floor(y1 / CHUNK); cy++)
      for (let cx = Math.floor(Math.max(0, x0 - 1) / CHUNK); cx <= Math.floor(x1 / CHUNK); cx++) this.redraw(cx, cy);
  }

  /**
   * The rules' open tiles now (TILE.OPEN = 0). A tile is a block corner (level.ts nodeGrid): one that changed re-draws
   * the four blocks around it.
   */
  /** Whether a tile was rock as the level's templates laid it (before any digging). */
  wasRock(i: number): boolean {
    return this.origOpen[i] === 0;
  }

  sync(tiles: number[]) {
    const { w, h } = this.world;
    const dirty = new Set<number>();
    for (let i = 0; i < tiles.length && i < this.open.length; i++) {
      const o = tiles[i] === 0 ? 1 : 0;
      if (o === this.open[i]) continue;
      this.open[i] = o;
      const x = i % w;
      const y = (i - x) / w;
      for (let by = y - 1; by <= y; by++)
        for (let bx = x - 1; bx <= x; bx++) {
          if (bx < 0 || by < 0 || bx >= w || by >= h) continue;
          this.world.block[by * w + bx] = this.blockFor(bx, by);
          dirty.add(Math.floor(by / CHUNK) * 1000 + Math.floor(bx / CHUNK));
        }
    }
    for (const k of dirty) this.redraw(k % 1000, Math.floor(k / 1000));
  }

  /**
   * How far back the rock is behind a spot (world x, -y as drawn): the block's height map there as z (7 + h / 2, the
   * engine's `get_hmap` scale), the deepest of the sub-cells at that height and the one above. A gnome in a roofed
   * tunnel (h 11, z 12.5) stands in front of it, not inside the rock; one in a cave stands further back.
   */
  backAt(wx: number, wy: number): number | null {
    const fx = wx - this.world.x0;
    const fy = -wy - this.world.y0;
    const x = Math.floor(fx);
    const y = Math.floor(fy);
    if (x < 0 || y < 0 || x >= this.world.w || y >= this.world.h) return null;
    const b = this.world.block[y * this.world.w + x];
    if (b >= this.bdb.count) return null;
    const a = b * 89;
    const sx = Math.max(0, Math.min(7, Math.floor((fx - x) * 8)));
    const sy = Math.max(0, Math.min(7, Math.floor((fy - y) * 8)));
    let h = this.bdb.aux[a + sy * 8 + sx];
    if (sy > 0) h = Math.min(h, this.bdb.aux[a + (sy - 1) * 8 + sx]);
    return 7 + h * 0.5;
  }

  /**
   * The rock nearest in front behind a thing hung on or standing before the back wall, over the whole of what it covers
   * (world x from wx0 to wx1, -y from wy0 up to wy1), not at one point: the back wall of a natural cave is stepped, and
   * a torch seated on the deepest step at its middle stood inside the steps on either side of it (2026-11-17 "Torch
   * spawned inside cave wall here"). The engine's set_snaptowall settles a thing onto the face before it (the nearest of
   * the rock behind it, LADDER_ELEVATOR_DOOR_RE §1.5). Null where no rock is behind any of it.
   */
  backOver(wx0: number, wx1: number, wy0: number, wy1: number): number | null {
    let back: number | null = null;
    const nx = Math.max(1, Math.ceil((wx1 - wx0) * 8));
    const ny = Math.max(1, Math.ceil((wy1 - wy0) * 8));
    for (let i = 0; i <= nx; i++)
      for (let j = 0; j <= ny; j++) {
        const b = this.backAt(wx0 + ((wx1 - wx0) * i) / nx, wy0 + ((wy1 - wy0) * j) / ny);
        if (b != null && (back == null || b > back)) back = b;
      }
    return back;
  }

  /** A corner open now (off the map: as the nearest one inside). */
  private isOpen = (x: number, y: number) => this.open[Math.max(0, Math.min(this.world.h - 1, y)) * this.world.w + Math.max(0, Math.min(this.world.w - 1, x))] === 1;
  private changed = (x: number, y: number) => {
    const i = Math.max(0, Math.min(this.world.h - 1, y)) * this.world.w + Math.max(0, Math.min(this.world.w - 1, x));
    return this.open[i] !== this.origOpen[i];
  };

  /** The block drawn here now: as loaded unless digging changed one of its corners, else the one for its open corners. */
  private blockFor(x: number, y: number): number {
    const i = y * this.world.w + x;
    const mask = (this.isOpen(x, y) ? 8 : 0) | (this.isOpen(x + 1, y) ? 4 : 0) | (this.isOpen(x, y + 1) ? 2 : 0) | (this.isOpen(x + 1, y + 1) ? 1 : 0);
    // The original's carve first: the block this tile's own steps lead to for its corners' depths now.
    const walked = this.carved(x, y);
    if (walked >= 0) return walked;
    // No such step in the block database (scenery with a corner that can't go down): the older guesses. Inside a cave
    // laid there the cave template's own block when its open corners are those dug and every one of them is dug to the
    // cave's depth, else the cave's block for the corners dug so far.
    const c = this.caveBlock.get(i);
    if (c !== undefined) {
      const w = this.world.w;
      const corners: [number, number][] = [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]];
      if (corners.every(([cx, cy]) => !this.isOpen(cx, cy) || this.deep.has(cy * w + cx))) {
        if (this.maskOf(c) === mask) return c;
        const p = this.cavePatterns[mask];
        if (mask && p >= 0) return p;
      }
    }
    if (!this.changed(x, y) && !this.changed(x + 1, y) && !this.changed(x, y + 1) && !this.changed(x + 1, y + 1)) return this.orig[i];
    const b = this.patterns[mask];
    return b >= 0 ? b : this.orig[i];
  }

  /**
   * How deep a corner is dug now, as the original's levels (15 rock at the front, 11 a tunnel, 7, 3, 0 the deepest back
   * wall; drawn at z = level / 2 + 7): null where the colony dug nothing (the block as loaded stands). A tunnel is 11;
   * a corner dug to a cave's depth is the cave stamp's level there (Templates/cave0..3.tga: the smallest cave 3, the
   * others 0; docs/engine-re.md "Cave walls while digging").
   */
  private level(x: number, y: number): number | null {
    const { w, h } = this.world;
    if (x < 0 || y < 0 || x >= w || y >= h) return null;
    const i = y * w + x;
    if (this.open[i] !== 1) return null;
    const dug = this.open[i] !== this.origOpen[i];
    // A cave's tile on its way down (the rules' depth: 7 or 3), never past the cave's own level there.
    const part = this.depth.get(i);
    if (part !== undefined && !this.deep.has(i)) return Math.max(part, this.caveLevel.get(i) ?? 0);
    if (this.deep.has(i)) {
      const l = this.caveLevel.get(i);
      if (l !== undefined) return l;
      return dug ? 0 : null;
    }
    return dug ? 11 : null;
  }

  /**
   * The block the original's carve leaves here (dig_apply the engine, after Diggles-Unity DIGGING_MECHANIC.md §2, §4,
   * §6 and DiggableTerrain.StepCornerGated; docs/engine-re.md "Cave walls while digging"): depth is a level per corner
   * (15, 11, 7, 3, 0), and every block names, per corner (NW, NE, SW, SE), the block it becomes when that corner goes
   * one level down (aux +0x40 + 4 · corner) and each corner's level (the gate bytes +0x50..0x53). From the block as
   * loaded each dug corner steps down to its level. The 625 blocks reached from plain rock meet their neighbours edge
   * to edge whatever the depths beside each other, so walls stay closed and smooth where one spot is deeper than the
   * next (2026-11-11 19:59), and a shaft's wall is the same plain block all the way down (before: the level's
   * commonest block with those open corners, a notched variant, stacked into a saw's edge).
   * -1 where a step is missing.
   */
  private carved(x: number, y: number): number {
    let b = this.orig[y * this.world.w + x];
    const aux = this.bdb.aux;
    let stepped = false;
    for (const [c, cx, cy] of [[0, x, y], [1, x + 1, y], [2, x, y + 1], [3, x + 1, y + 1]] as const) {
      const to = this.level(cx, cy);
      if (to === null) continue;
      if (b >= this.bdb.count) return -1;
      // At most four steps a corner (15, 11, 7, 3, 0); scenery's in-between levels (14, 12, 9...) step onto them.
      for (let n = 0; n < 6 && aux[b * 89 + 0x50 + c] > to; n++) {
        const p = b * 89 + 0x40 + c * 4;
        const next = (aux[p] | (aux[p + 1] << 8) | (aux[p + 2] << 16) | (aux[p + 3] << 24)) >>> 0;
        if (next === b || next >= this.bdb.count) return -1;
        b = next;
        stepped = true;
      }
    }
    return stepped ? b : this.orig[y * this.world.w + x];
  }
  /** The corners inside the caves laid, by the level the cave's stamp digs them to. */
  private caveLevel = new Map<number, number>();

  /** A block's own open corners (its height map's corner cells: below 13 is open). */
  private maskOf(b: number): number {
    if (b >= this.bdb.count) return -1;
    let m = 0;
    for (const [o, bit] of [[0, 8], [7, 4], [56, 2], [63, 1]] as const) if (this.bdb.aux[b * 89 + o] < 13) m |= bit;
    return m;
  }

  /** The cave tiles on their way down, by tile: the level reached (the rules' `depth`). */
  private depth = new Map<number, number>();
  /** The rules' half-dug cave tiles: the blocks round any that changed are drawn again. */
  setDepth(depth: Record<number, number> | undefined) {
    const next = new Map<number, number>(Object.entries(depth ?? {}).map(([k, v]) => [Number(k), v]));
    const changed = [...new Set([...next.keys(), ...this.depth.keys()])].filter((t) => next.get(t) !== this.depth.get(t));
    this.depth = next;
    if (changed.length) this.redrawRound(changed);
  }
  /** Draws again the blocks whose corners these tiles are. */
  private redrawRound(tiles: number[]) {
    const { w, h } = this.world;
    const chunks = new Set<number>();
    const seen = new Set<number>();
    for (const t of tiles) {
      const x = t % w;
      const y = (t - x) / w;
      for (let by = y - 1; by <= y; by++)
        for (let bx = x - 1; bx <= x; bx++) {
          const b = by * w + bx;
          if (bx < 0 || by < 0 || bx >= w || by >= h || seen.has(b)) continue;
          seen.add(b);
          this.world.block[b] = this.blockFor(bx, by);
          chunks.add(Math.floor(by / CHUNK) * 1000 + Math.floor(bx / CHUNK));
        }
    }
    for (const k of chunks) this.redraw(k % 1000, Math.floor(k / 1000));
  }

  /** The tiles dug to a cave's depth (the rules' `deep`). */
  private deep = new Set<number>();
  /** The rules' deep tiles: the blocks round any that changed are drawn again. */
  setDeep(tiles: number[]) {
    const next = new Set(tiles);
    const { w, h } = this.world;
    const dirty = new Set<number>();
    for (const t of new Set([...next, ...this.deep])) {
      if (next.has(t) === this.deep.has(t)) continue;
      const x = t % w;
      const y = (t - x) / w;
      for (let by = y - 1; by <= y; by++)
        for (let bx = x - 1; bx <= x; bx++) if (bx >= 0 && by >= 0 && bx < w && by < h) dirty.add(by * w + bx);
    }
    this.deep = next;
    const chunks = new Set<number>();
    for (const b of dirty) {
      const bx = b % w;
      const by = (b - bx) / w;
      this.world.block[b] = this.blockFor(bx, by);
      chunks.add(Math.floor(by / CHUNK) * 1000 + Math.floor(bx / CHUNK));
    }
    for (const k of chunks) this.redraw(k % 1000, Math.floor(k / 1000));
  }

  /** The original's cave templates, Templates/caves_1..4.pmp (tool sizes 0..3). */
  setCaveTemplates(tpl: (Pmp | null)[]) {
    this.caveTpl = tpl;
    // The caves' own blocks for each pattern of open corners (the most common pure one among the four stencils): a
    // cave half dug is drawn with the cave's deep shell in the shape dug so far, not with a tunnel's shallow blocks
    // standing about as walls (the owner 11-09 01:16: "a continuous polygon shell with no hanging walls").
    const count = Array.from({ length: 16 }, () => new Map<number, number>());
    for (const t of tpl) {
      if (!t) continue;
      for (const b of t.block) {
        if (!b || b >= this.bdb.count) continue;
        const m = this.maskOf(b);
        if (m <= 0) continue;
        count[m].set(b, (count[m].get(b) ?? 0) + 1);
      }
    }
    this.cavePatterns = Int32Array.from(count, (m) => {
      let best = -1;
      let n = 0;
      for (const [b, k] of m) if (k > n) (n = k), (best = b);
      return best;
    });
  }
  private cavePatterns = new Int32Array(16).fill(-1);

  /**
   * The caves laid (the rules' stamps: size, the mouth's centre x and floor y). A dug cave is drawn with its template's
   * blocks where the dug corners match them (the owner 11-08 17:21: "cave dug has more depth than 2, that's the whole point
   * of the cave": the template's floor block 59 sits at the back, a tunnel's in front). The template's columns: the
   * stamp's leftmost dug corner is its corner 1; its rows: the last row of blocks is the floor under the stamp's row.
   */
  caves(stamps: { size: number; x: number; y: number }[], rows: (size: number) => number[] | undefined) {
    const key = JSON.stringify(stamps);
    if (key === this.caveKey) return;
    this.caveKey = key;
    this.caveBlock.clear();
    this.caveLevel.clear();
    const { w, h } = this.world;
    for (const st of stamps) {
      const tpl = this.caveTpl[st.size];
      const r = rows(st.size);
      // The stamp's corners (the rules' caveTiles: row k up from the floor row, r[k] wide round the mouth's centre) and
      // their level: the smallest cave's inside is 3, the others' 0 (cave0..3.tga).
      if (r)
        r.forEach((n, k) => {
          const y = st.y - k;
          for (let x = Math.floor(st.x - n / 2) - 1; x <= Math.ceil(st.x + n / 2) + 1; x++) if (x >= 0 && y >= 0 && x < w && y < h) this.caveLevel.set(y * w + x, st.size === 0 ? 3 : 0);
        });
      if (!tpl || !r) continue;
      let floor = tpl.h - 1;
      while (floor > 0 && !tpl.block.slice(floor * tpl.w, (floor + 1) * tpl.w).some((b) => b)) floor--;
      const ox = st.x - (r[0] + 2) / 2 - 1;
      const oy = st.y - floor;
      for (let ty = 0; ty < tpl.h; ty++)
        for (let tx = 0; tx < tpl.w; tx++) {
          const b = tpl.block[ty * tpl.w + tx];
          const x = ox + tx;
          const y = oy + ty;
          if (b && x >= 0 && y >= 0 && x < w && y < h) this.caveBlock.set(y * w + x, b);
        }
    }
    // Re-draw every block now (a cave laid after its tiles were dug, a reload).
    const all = Array.from(this.open, (o) => (o ? 0 : 1));
    this.open.fill(255);
    this.sync(all);
  }

  /**
   * The nodes open to the backdrop in a rect, as the original's map_template writes them (the engine phase B,
   * :293-344, after Diggles-Unity BACKDROP_PARALLAX_RE "the writer law"): a node takes the first non-zero terrain byte
   * of its own tile, the one south, east, south-east; byte 5 (the templates' sky and the mountain's sky-side blocks)
   * makes it state 3, anything else solid, and no digging ever changes it. Only these nodes cut the ground away
   * (the engine / the engine :218, the alpha test below). Before this the cut followed the open sub-cells, which
   * cut the mountain's receding slope blocks (27xxx, mostly low height maps) away too: the shell beside the start
   * showed the panorama through (2026-11-10 21:40).
   */
  private skyNodes(x0: number, y0: number, x1: number, y1: number) {
    const { w, h, terrain } = this.world;
    const t = (x: number, y: number) => (x < w && y < h ? terrain[y * w + x] & 0x7f : 0);
    for (let y = Math.max(0, y0); y < Math.min(h, y1); y++)
      for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) {
        const c = t(x, y) || t(x, y + 1) || t(x + 1, y) || t(x + 1, y + 1);
        this.sky[y * w + x] = c === 5 ? 1 : 0;
      }
  }

  /**
   * Per vertex, how solid the ground is: 1, except in a block with corners open to the sky, where it is the bilinear
   * of its corners (0 open, 1 not) at the vertex's place in the block (the block: the triangle's centre's).
   */
  private fades(P: Float32Array): Float32Array {
    const { w, h, x0, y0 } = this.world;
    const F = new Float32Array(P.length / 3).fill(1);
    const sky = (x: number, y: number) => this.sky[Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))];
    for (let t = 0; t < P.length; t += 9) {
      // World x, -y (backAt): block (x, y) spans x0 + x..x0 + x + 1, its corners are the nodes (x, y)..(x + 1, y + 1).
      const fx = (P[t] + P[t + 3] + P[t + 6]) / 3 - x0;
      const fy = -(P[t + 1] + P[t + 4] + P[t + 7]) / 3 - y0;
      const bx = Math.floor(fx);
      const by = Math.floor(fy);
      const a = sky(bx, by), b = sky(bx + 1, by), c = sky(bx, by + 1), d = sky(bx + 1, by + 1);
      // Every block with a corner open to the sky, cliffs and the mountain's steps too (the owner 11-08 14:18).
      if (!(a | b | c | d)) continue;
      for (let k = 0; k < 3; k++) {
        const u = Math.max(0, Math.min(1, P[t + k * 3] - x0 - bx));
        const v = Math.max(0, Math.min(1, -P[t + k * 3 + 1] - y0 - by));
        const open = (1 - u) * (1 - v) * a + u * (1 - v) * b + (1 - u) * v * c + u * v * d;
        F[t / 3 + k] = 1 - open;
      }
    }
    return F;
  }

  private rebuild(cx: number, cy: number) {
    const key = cy * 1000 + cx;
    const old = this.chunks.get(key);
    if (old) this.group.remove(old), old.geometry.dispose();
    const rect = { x0: cx * CHUNK, y0: cy * CHUNK, x1: Math.min(this.world.w, (cx + 1) * CHUNK), y1: Math.min(this.world.h, (cy + 1) * CHUNK) };
    const part = buildMesh(this.bdb, this.world, rect);
    if (!part.positions.length) return void this.chunks.delete(key);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(part.positions, 3));
    g.setAttribute("tuv", new THREE.BufferAttribute(part.uvs, 2));
    g.setAttribute("earth", new THREE.BufferAttribute(part.earth, 1));
    g.setAttribute("layers", new THREE.BufferAttribute(part.layers, 3));
    const fade = this.fades(part.positions);
    g.setAttribute("fade", new THREE.BufferAttribute(fade, 1));
    // Normals shared by the vertices at one point, the blocks one tile round the chunk counted in: the original
    // shades the ground by a luminance per vertex (the engine, Diggles-Unity DIGGING_MECHANIC §3), so a step
    // between two depths reads as a rounded edge, never as facets (2026-11-11: "more rounded").
    const wide = buildMesh(this.bdb, this.world, { x0: Math.max(0, rect.x0 - 1), y0: Math.max(0, rect.y0 - 1), x1: Math.min(this.world.w, rect.x1 + 1), y1: Math.min(this.world.h, rect.y1 + 1) });
    let normals = smoothNormals(part.positions, wide.positions);
    // Ours point into the rock (the blocks' winding); the material takes a normal as it is, so turned round.
    for (let i = 0; i < normals.length; i++) normals[i] = -normals[i];
    // The rock's own normals where the files have them: the engine lights each vertex with a normal the artists
    // gave it (a byte per vertex in the block database into sphere.dat's 256 unit vectors), never the face's: a flat
    // back wall's lean every way, which is why a torch lights a shaft's wall three tiles up and down
    // (docs/engine-re.md "Fight follow-ups and the terrain light's normals"). The engine's y runs down.
    if (this.sphere) {
      normals = new Float32Array(part.normals.length * 3);
      for (let i = 0; i < part.normals.length; i++) {
        const k = part.normals[i] * 3;
        (normals[i * 3] = this.sphere[k]), (normals[i * 3 + 1] = -this.sphere[k + 1]), (normals[i * 3 + 2] = this.sphere[k + 2]);
      }
    }
    g.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    const mesh = new THREE.Mesh(g, this.material);
    // Before everything that stands on it (the buildings' ground patches are drawn right after: groundPatches).
    mesh.renderOrder = -2;
    this.chunks.set(key, mesh);
    this.group.add(mesh);
  }
}

/**
 * A normal per vertex of a triangle soup, the same for all vertices at one point: the sum of the faces meeting there
 * (by their area), those of `around` (the same soup with its neighbours) counted in.
 */
export function smoothNormals(P: Float32Array | number[], around: Float32Array | number[]): Float32Array {
  const sum = new Map<string, [number, number, number]>();
  const key = (A: Float32Array | number[], i: number) => `${Math.round(A[i] * 500)},${Math.round(A[i + 1] * 500)},${Math.round(A[i + 2] * 500)}`;
  for (let t = 0; t + 8 < around.length; t += 9) {
    const ux = around[t + 3] - around[t], uy = around[t + 4] - around[t + 1], uz = around[t + 5] - around[t + 2];
    const vx = around[t + 6] - around[t], vy = around[t + 7] - around[t + 1], vz = around[t + 8] - around[t + 2];
    const n: [number, number, number] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (let k = 0; k < 3; k++) {
      const id = key(around, t + k * 3);
      const a = sum.get(id);
      if (a) (a[0] += n[0]), (a[1] += n[1]), (a[2] += n[2]);
      else sum.set(id, [n[0], n[1], n[2]]);
    }
  }
  const N = new Float32Array(P.length);
  for (let i = 0; i + 2 < P.length; i += 3) {
    const a = sum.get(key(P, i)) ?? [0, 0, 1];
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    N[i] = a[0] / l;
    N[i + 1] = a[1] / l;
    N[i + 2] = a[2] / l;
  }
  return N;
}

/**
 * Dark rock just behind the back walls, below the ground's top in each column: where a block has no back wall (an
 * open-scape tile, a gap in the table), the eye meets rock, not the sky.
 */
function backfill(world: World, open: Uint8Array, zones: HorizonZone[] = []): THREE.Mesh {
  const P: number[] = [];
  // Only under the ground line (the deepest column top, the meadow's floor): above it the original shows the backdrop
  // through any gap (BACKDROP_PARALLAX_RE, RIM_CUTOUT_RENDER_RE §5), and this dark plane showed through the mountain's
  // cut-away sides as flat brown steps (the owner 11-08 21:02 "internals sticking out and weird square textures").
  const tops: number[] = [];
  for (let x = 0; x < world.w; x++) {
    let top = 0;
    while (top < world.h && open[top * world.w + x]) top++;
    tops.push(top);
  }
  const ground = Math.max(...tops.filter((t) => t < world.h));
  for (let x = 0; x < world.w; x++) {
    let top = tops[x];
    if (top >= world.h) continue;
    top = Math.max(top, ground + 1);
    // A corner's column: half a block left of its block (level.ts nodeGrid).
    const x0 = world.x0 + x - 0.5;
    // A block below the top: the sky-facing half block is cut away (Terrain's alpha test), and this mustn't show there
    // (so from the row under it).
    // Not where a template set a horizon zone: there the original shows its colour through the rear openings, and the
    // scenery its authors set behind them (the main menu's cave: the swamp and the roots in blue haze, Info_Fog_Urw_d).
    const zoned = (row: number) => zones.some((z) => Math.hypot(z.x - (world.x0 + x), z.y - (world.y0 + row)) < z.size);
    for (let from = top + 1; from < world.h; ) {
      const inZone = zoned(from);
      let to = from;
      while (to < world.h && zoned(to) === inZone) to++;
      const ya = -(world.y0 + from);
      const yb = -(world.y0 + to);
      if (!inZone) P.push(x0, ya, 6.9, x0, yb, 6.9, x0 + 1, ya, 6.9, x0 + 1, ya, 6.9, x0, yb, 6.9, x0 + 1, yb, 6.9);
      from = to;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(P), 3));
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x241a12 }));
}

/**
 * How long a dug piece's pieces show: full, then fading (ticks of 0.1 s). The original's are 100 and 100 (below), but
 * there the pieces fall out of the picture long before; ours, held by the rock round them, hung there swollen for most
 * of that (2026-11-16: "should disappear or fall off the screen sooner"): 2.5 s and 2.5 s.
 */
const FULL = 25;
const FADE = 25;

/** The mesh destructors running now (the original lets 8 live at once). */
let shattering = 0;

/**
 * A piece of deco whose rock is dug away, as the original's mesh destructor does it (Engine/MeshDestructor.cpp;
 * docs/engine-re.md "Decorations dug away: the mesh destructor"): the piece is gone at once and a copy of its mesh
 * becomes loose triangles, cut until no edge is longer than 0.5 tile. Each corner flies away from the piece's origin
 * at a tenth of its offset per tick (the swelling) plus one random push for the whole piece (±0.1 in x and depth,
 * ±0.05 in y); at the 10 Hz tick a corner in the open moves, bounces off rock at half speed and takes gravity 0.125,
 * every speed within ±4; a triangle is dropped once two of its corners are more than 1.0 apart; full alpha for 100
 * ticks, a linear fade over the next 100. At most 8 at a time, otherwise the piece just vanishes. No spin, no
 * shrinking, no particles. (Not ported: only pieces on screen; ours runs for any.)
 */
function crumble(props: THREE.Group, o: THREE.Object3D, backAt: (x: number, y: number) => number | null) {
  if (shattering >= 8) return void props.remove(o);
  props.updateWorldMatrix(true, false);
  o.updateWorldMatrix(true, true);
  const toProps = new THREE.Matrix4().copy(props.matrixWorld).invert();
  const origin = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).applyMatrix4(toProps);
  const push = [(Math.random() * 2 - 1) * 0.1, (Math.random() * 2 - 1) * 0.05, (Math.random() * 2 - 1) * 0.1];
  const l1 = (p: number[], q: number[]) => Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]);
  const parts: { mesh: THREE.Mesh; pos: Float32Array; vel: Float32Array; alive: Uint8Array; mat: THREE.Material }[] = [];
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh || !m.geometry?.attributes.position) return;
    const g = m.geometry;
    const P = g.attributes.position;
    const U = g.attributes.uv;
    const M = new THREE.Matrix4().multiplyMatrices(toProps, m.matrixWorld);
    const v = new THREE.Vector3();
    const corner = (i: number) => {
      v.fromBufferAttribute(P, i).applyMatrix4(M);
      return [v.x, v.y, v.z, U ? U.getX(i) : 0, U ? U.getY(i) : 0];
    };
    // Every triangle with its own three corners, cut at its longest edge's middle until none is over 0.5.
    const tris: number[][][] = [];
    const n = g.index ? g.index.count : P.count;
    for (let i = 0; i + 2 < n; i += 3) tris.push([0, 1, 2].map((k) => corner(g.index ? g.index.getX(i + k) : i + k)));
    for (let k = 0; k < tris.length && tris.length < 6000; k++) {
      const t = tris[k];
      const e = [l1(t[0], t[1]), l1(t[1], t[2]), l1(t[2], t[0])];
      const j = e.indexOf(Math.max(...e));
      if (e[j] <= 0.5) continue;
      const a = t[j];
      const b = t[(j + 1) % 3];
      const c2 = t[(j + 2) % 3];
      const mid = a.map((x, q) => (x + b[q]) / 2);
      tris[k] = [a, mid, c2];
      tris.push([mid, b, c2]);
      k--;
    }
    const pos = new Float32Array(tris.length * 9);
    const uv = new Float32Array(tris.length * 6);
    const vel = new Float32Array(tris.length * 9);
    tris.forEach((t, k) =>
      t.forEach((c3, q) => {
        const at = k * 9 + q * 3;
        pos.set(c3.slice(0, 3), at);
        uv.set(c3.slice(3, 5), k * 6 + q * 2);
        // (y is up here, down in the engine: the push and the gravity are turned round with it.)
        vel[at] = (c3[0] - origin.x) * 0.1 + push[0];
        vel[at + 1] = (c3[1] - origin.y) * 0.1 + push[1];
        vel[at + 2] = (c3[2] - origin.z) * 0.1 + push[2];
      }),
    );
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    const mat = (Array.isArray(m.material) ? m.material[0] : m.material).clone();
    mat.transparent = true;
    mat.side = THREE.DoubleSide;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    props.add(mesh);
    parts.push({ mesh, pos, vel, alive: new Uint8Array(tris.length).fill(1), mat });
  });
  props.remove(o);
  if (!parts.length) return;
  shattering++;
  const open = (x: number, y: number, z: number) => {
    const back = backAt(x, y);
    // (A piece hung on the back wall has its corners at the wall or just behind it: those count as in the open, so
    // they fall instead of hanging there swollen until the fade, the owner 2026-11-16 23:2x: the tunnel's supports below a
    // shaft "stayed in this swell for way too long like 15 seconds".)
    return back === null || z > back - 0.5;
  };
  const clamp = (x: number) => Math.max(-4, Math.min(4, x));
  let ticks = 0;
  let last = performance.now();
  let owed = 0;
  const tick = () => {
    ticks++;
    for (const p of parts) {
      for (let i = 0; i < p.pos.length; i += 3) {
        if (!p.alive[Math.floor(i / 9)]) continue;
        if (!open(p.pos[i], p.pos[i + 1], p.pos[i + 2])) continue;
        const nx = p.pos[i] + p.vel[i];
        const ny = p.pos[i + 1] + p.vel[i + 1];
        const nz = p.pos[i + 2] + p.vel[i + 2];
        if (open(nx, ny, nz)) (p.pos[i] = nx), (p.pos[i + 1] = ny), (p.pos[i + 2] = nz);
        else (p.vel[i] *= 0.5), (p.vel[i + 2] *= 0.5), (p.vel[i + 1] *= -0.5);
        p.vel[i + 1] -= 0.125;
        p.vel[i] = clamp(p.vel[i]);
        p.vel[i + 1] = clamp(p.vel[i + 1]);
        p.vel[i + 2] = clamp(p.vel[i + 2]);
      }
      for (let k = 0; k < p.alive.length; k++) {
        if (!p.alive[k]) continue;
        const c = [0, 1, 2].map((q) => [p.pos[k * 9 + q * 3], p.pos[k * 9 + q * 3 + 1], p.pos[k * 9 + q * 3 + 2]]);
        if (l1(c[0], c[1]) > 1 || l1(c[1], c[2]) > 1 || l1(c[2], c[0]) > 1) {
          p.alive[k] = 0;
          // Dropped: folded onto one point, so it draws nothing.
          for (let q = 1; q < 3; q++) p.pos.set(c[0], k * 9 + q * 3);
        }
      }
      p.mesh.geometry.attributes.position.needsUpdate = true;
      p.mat.opacity = ticks <= FULL ? 1 : Math.max(0, 1 - (ticks - FULL) / FADE);
    }
  };
  const frame = () => {
    const now = performance.now();
    owed = Math.min(5, owed + (now - last) / 100);
    last = now;
    while (owed >= 1 && ticks < FULL + FADE) owed--, tick();
    if (ticks >= FULL + FADE || parts.every((p) => !p.alive.some((a) => a))) {
      for (const p of parts) props.remove(p.mesh), p.mesh.geometry.dispose(), p.mat.dispose();
      shattering--;
      return;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

export interface Scenery {
  terrain: Terrain;
  /** The template's scenery (trees, moss, grass, walls...) with their original models. */
  props: THREE.Group;
  /** The lights its templates' objects give (grows with the level). */
  lights: SceneLight[];
  /** The horizon zones its templates set (grows with the level). */
  zones: HorizonZone[];
  bounds: { x0: number; x1: number; y0: number; y1: number };
  /**
   * The world grown (a level of the whole map's width): rows added down to `h` first, then a template stamped where
   * the rules stamped it, its scenery with it; `open` the rules' tiles as the stamp left them (world tiles).
   */
  grow(h: number, st: Stamp | null, open: (x: number, y: number) => boolean | null): Promise<void>;
  /**
   * Tiles dug (world tiles): the templates' deco on the rock that is gone goes with it (moss, beams, a torch on the
   * wall: the DUMMYDES pass, the engine, kills a tunnel's deco as its rock is carved).
   */
  dug(tiles: [number, number][], quiet?: boolean, templatesOnly?: boolean): void;
  /** A dug tunnel dressed as one of the tunnel pieces (the rules' dress.ts): the piece's scenery at its rect. */
  dress(st: { name: string; x: number; y: number }): Promise<void>;
}

/** A class's own light (class_light {x y z} range {r g b}): where from the object, how far, its colour. */
export interface ClassLight {
  dx: number;
  dy: number;
  r: number;
  rgb: [number, number, number];
}
/** A light in the level (world tiles). */
export interface SceneLight {
  x: number;
  y: number;
  r: number;
  rgb: [number, number, number];
}
/**
 * A horizon zone (`horizon_set pos r g b depth size`, the `Info_Fog_*` classes of infoobjs.tcl, placed by templates):
 * while the camera's focus is nearer to it than `size` (the nearest such zone counts), the frame is cleared to its
 * colour (the backdrop seen through rear openings) and the scenery behind the deepest floor fades into it over
 * `depth` (BACKDROP_PARALLAX_RE §3: the engine). World tiles, y down.
 */
export interface HorizonZone {
  x: number;
  y: number;
  rgb: [number, number, number];
  depth: number;
  size: number;
}
/** The classes that set a horizon zone with fixed numbers (the one reading its numbers from the editor is left out). */
export async function classHorizons(files: Files): Promise<Map<string, Omit<HorizonZone, "x" | "y">>> {
  const out = new Map<string, Omit<HorizonZone, "x" | "y">>();
  const b = await files("data/scripts/classes/items/infoobjs.tcl").catch(() => null);
  if (!b) return out;
  let cls = "";
  for (const line of new TextDecoder("latin1").decode(b).split("\n")) {
    const c = /^def_class\s+(\w+)/.exec(line);
    if (c) cls = c[1];
    const m = /^\s*horizon_set\s+\[get_pos this\]\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(line);
    if (m && cls) out.set(cls, { rgb: [Number(m[1]), Number(m[2]), Number(m[3])], depth: Number(m[4]), size: Number(m[5]) });
  }
  return out;
}
/** The zone the camera's focus (world tiles, y down) is in: the nearest whose size reaches it; null for none. */
export function horizonAt(zones: HorizonZone[], x: number, y: number): HorizonZone | null {
  let best: HorizonZone | null = null;
  let bd = Infinity;
  for (const z of zones) {
    const d = Math.hypot(z.x - x, z.y - y);
    if (d < z.size && d < bd) (bd = d), (best = z);
  }
  return best;
}

const LIGHT_FILES = ["items/emitter", "deco/dummy_flusslandschaft", "deco/dummy_trollhausen", "deco/dummy_kristall"];
/** The classes that light (emitter.tcl's light sources, the deco with a flame), read from the original's scripts. */
export async function classLights(files: Files): Promise<Map<string, ClassLight>> {
  const out = new Map<string, ClassLight>();
  for (const f of LIGHT_FILES) {
    const b = await files(`data/scripts/classes/${f}.tcl`).catch(() => null);
    if (!b) continue;
    let cls = "";
    for (const line of new TextDecoder("latin1").decode(b).split("\n")) {
      const c = /^def_class\s+(\w+)/.exec(line);
      if (c) cls = c[1];
      const m = /^\s*class_light\s+\{\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*\}\s+([\d.]+)\s+\{\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\}/.exec(line);
      if (m && cls) out.set(cls, { dx: Number(m[1]), dy: Number(m[2]), r: Number(m[4]), rgb: [Number(m[5]), Number(m[6]), Number(m[7])] });
    }
  }
  return out;
}

/** The scenery by the tile it stands in (world tiles, "x,y"), for taking it away with its rock. */
/** The deco digging can take, each with its model's outline in x and y (world tiles, y down). */
type PropIndex = { obj: THREE.Object3D; x0: number; x1: number; y0: number; y1: number; dressed?: boolean }[];

/**
 * The butterflies and the fish (Schmetterling.tcl, Fisch.tcl: no game to them, not to be selected): each about the
 * place its template set it, on short ways of its own (`action this fly -range 3`, the fish `-swim 1 -around` its
 * start), the butterfly beating its wings (obw_schmetterling.standard), the fish swimming or drifting and now and then
 * a loop, a ring or a leap (fisch_a.schwimmen, treiben, looping, ringelrei, springen).
 */
const FLYERS: Record<string, { model: string }> = { Schmetterling: { model: "obw_schmetterling.glb" }, Fisch: { model: "fisch_a.glb" } };
interface Flyer {
  obj: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  clips: Map<string, THREE.AnimationClip>;
  home: THREE.Vector3;
  to: THREE.Vector3;
  rest: number;
  fish: boolean;
  playing: string;
  /** A one-off clip (a loop, a leap) runs until then (seconds of its own clock). */
  until: number;
}
/** A frame of the scenery's butterflies and fish. */
/**
 * `water(x, y)`: the water's surface (world y) at or below a place, null where there is none. A fish keeps under
 * it and to places that have it; where its water is gone (a pool that ran off) it isn't shown.
 */
export function stepFlyers(props: THREE.Group, dt: number, water?: (x: number, y: number) => number | null) {
  for (const f of (props.userData.flyers ?? []) as Flyer[]) {
    const play = (name: string, once = false) => {
      const clip = f.clips.get(name);
      if (!clip || f.playing === name) return;
      f.mixer.stopAllAction();
      const act = f.mixer.clipAction(clip);
      act.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
      act.clampWhenFinished = once;
      act.reset().play();
      f.playing = name;
      f.until = once ? clip.duration : 0;
    };
    f.mixer.update(dt);
    if (f.until > 0) {
      // A fish's figure, on the spot.
      f.until -= dt;
      if (f.until <= 0) play("schwimmen");
      continue;
    }
    const p = f.obj.position;
    const d = f.to.clone().sub(p);
    const far = d.length();
    if (far < 0.05) {
      f.rest -= dt;
      if (f.fish) play(f.rest > 0.6 ? "treiben" : "schwimmen");
      if (f.rest > 0) continue;
      f.rest = f.fish ? 1 + Math.random() * 3 : Math.random() * 1.5;
      // Its next way: a butterfly anywhere within three tiles of its place (never under it: the ground), a fish
      // along its water, hardly up or down.
      const r = f.fish ? 1.2 : 3;
      if (f.fish && water) {
        const top = water(f.home.x, f.home.y);
        f.obj.visible = top !== null;
        if (top === null) continue;
        if (f.home.y > top - 0.3) (f.home.y = top - 0.3), (p.y = Math.min(p.y, f.home.y));
      }
      f.to.set(f.home.x + (Math.random() * 2 - 1) * r, f.home.y + (f.fish ? (Math.random() - 0.5) * 0.3 : Math.random() * r * 0.6), f.home.z + (f.fish ? 0 : (Math.random() - 0.5) * 0.8));
      if (f.fish && water && water(f.to.x, f.to.y) === null) f.to.x = f.home.x;
      if (f.fish && Math.random() < 0.25) play(["looping", "ringelrei", "springen"][Math.floor(Math.random() * 3)], true);
      continue;
    }
    play(f.fish ? "schwimmen" : "standard");
    const v = f.fish ? 0.6 : 1.1;
    p.add(d.multiplyScalar(Math.min(1, (v * dt) / far)));
    // A butterfly bobs as it goes.
    if (!f.fish) p.y += Math.sin(performance.now() / 130 + f.home.x) * 0.012;
    // Turned the way it goes: the fish lies along x with its head at -x, the butterfly looks down -z.
    const right = f.to.x > p.x;
    const want = f.fish ? (right ? Math.PI : 0) : right ? -Math.PI / 2 : Math.PI / 2;
    let turn = want - f.obj.rotation.y;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    f.obj.rotation.y += turn * Math.min(1, dt * 6);
  }
}

/** The objects of templates as their scenery models (the rules' own things left out: they are drawn from the state). */
function sceneryOf(files: Files, classes: Record<string, { model: string }>, models: Map<string, Promise<GLTF | null>>, props: THREE.Group, objs: { cls: string; x: number; y: number; z: number; rot: number; tilt?: [number, number]; owner?: number; gains?: [string, number][]; horizon?: Omit<HorizonZone, "x" | "y"> }[], index?: PropIndex, lights?: { of: Map<string, ClassLight>; out: SceneLight[]; horizons?: Map<string, Omit<HorizonZone, "x" | "y">>; zones?: HorizonZone[] }) {
  // The things the rules own wherever the template put them (in a barrel, an item lying about), drawn from the state.
  const ruled = ruledThings(objs);
  return Promise.all(
    objs.map(async (o) => {
      // A horizon zone's marker (Info_Fog_*: the editor's cross, deleted outside the editor once its zone is set).
      // (Info_Fog: the zone's numbers its own, from the editor.)
      const hz = o.horizon ?? lights?.horizons?.get(o.cls);
      if (hz) return void lights?.zones?.push({ x: o.x, y: o.y, ...hz });
      // What the class lights by itself (class_light): the caves' light sources, the trolls' fire bowls and lamps.
      const light = lights?.of.get(o.cls);
      if (light && lights) lights.out.push({ x: o.x + light.dx, y: o.y + light.dy, r: light.r, rgb: light.rgb });
      // (A light source's own model is the map editor's mark: `if {[get_mapedit]} {class_defaultanim lscr_a.standard}`.)
      if (classes[o.cls]?.model.startsWith("lscr_")) return;
      // (A clan's fire and tent were drawn twice, the template's model and the rules' building: the owner 11-09 01:37.)
      const fl = FLYERS[o.cls];
      if (fl) {
        if (!models.has(fl.model)) models.set(fl.model, gltf(files, "models/" + fl.model));
        const m = await models.get(fl.model)!;
        if (!m) return;
        const obj = m.scene.clone(true);
        obj.scale.set(MODEL_SCALE, MODEL_SCALE, -MODEL_SCALE);
        const home = new THREE.Vector3(o.x, -o.y, o.z * 0.5 + 7);
        obj.position.copy(home);
        const mixer = new THREE.AnimationMixer(obj);
        const clips = new Map(m.animations.map((c) => [c.name, c]));
        props.add(obj);
        ((props.userData.flyers ??= []) as Flyer[]).push({ obj, mixer, clips, home, to: home.clone(), rest: Math.random() * 2, fish: o.cls === "Fisch", playing: "", until: 0 });
        return;
      }
      if (LIVE.has(o.cls) || ruled(o)) return;
      const k = classes[o.cls];
      if (!k) return;
      if (!models.has(k.model)) models.set(k.model, gltf(files, "models/" + k.model));
      const g = await models.get(k.model)!;
      if (!g) return;
      const obj = g.scene.clone(true);
      // The fairies' tree's light points (Dummy_Lichtpunkt_a: glints on black) are light added to the picture, not
      // black cards hung in the tree.
      if (k.model.startsWith("lichtpunkt"))
        obj.traverse((m) => {
          const mesh = m as THREE.Mesh;
          const old = mesh.material as THREE.MeshStandardMaterial | undefined;
          if (mesh.isMesh && old) mesh.material = new THREE.MeshBasicMaterial({ map: old.map, side: THREE.DoubleSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
        });
      // Front to back as the original: the exporter's z comes out mirrored against the templates' (see MIRROR).
      obj.scale.set(MODEL_SCALE, MODEL_SCALE, -MODEL_SCALE);
      // A template's z is the engine's height axis in fill units (0 the back, 15 the front plane): drawn at
      // z · 0.5 + 7 (the engine; Diggles-Unity COORDINATE_SYSTEM.md §3.3), the terrain's own scale (7..14.5).
      // Raw, the meadow's lawn pieces stood twice as far apart in depth: the leftmost (z 13) too far back with a gap
      // and a seam against its neighbours (z 15) (the owner 11-08 21:01, 22:41).
      obj.position.set(o.x, -o.y, o.z * 0.5 + 7);
      // The template's three angles as the engine composes them (Diggles-Unity COORDINATE_SYSTEM.md §3.4: M = Ry·Rx·Rz,
      // The engine / the engine): the riddle dungeon's walls "5.49744 0 0" lean out over it as its vault, the
      // roots set upside down hang from the ceiling (before 2026-11-14 only the upright turn was kept), and the upright
      // turn is the engine's since 2026-12-03 (engineTurn).
      engineTurn(obj, o.rot, o.tilt);
      // Its model and clip by name, for what goes by them (view/shadows.ts: the thrown shadow).
      obj.userData.db = k.model.replace(/\.glb$/, "");
      obj.userData.clip = (k as { clip?: string }).clip ?? "standard";
      // And its class, for a scene that finds it by class (jungle3d castFind: Fenris's chair in fenris_43a).
      obj.userData.cls = o.cls;
      props.add(obj);
      // Underground deco only (the surface's trees and lawns stay whatever is dug below them).
      if (index && /^(Dummy_|Misc_Light)|LightSrc/.test(o.cls)) {
        const box = new THREE.Box3().setFromObject(obj);
        index.push({ obj, x0: box.min.x, x1: box.max.x, y0: -box.max.y, y1: -box.min.y });
      }
    }),
  );
}

/**
 * The level's look from the owner's files: the world its templates make, its open tiles as they were before any
 * digging (the dug ones re-drawn by Terrain.sync), the templates' scenery; null when the files aren't there.
 */
export async function loadScenery(files: Files, level: { stamps?: Stamp[]; x0: number; y0: number; w: number; h: number; stone?: number; funnel?: false; era?: number; mat?: [number, number, number, number][] }, fallback: Stamp[]): Promise<Scenery | null> {
  const stamps = level.stamps ?? fallback;
  // Drawn on the level's own window, always: the terrain's tiles are the rules' tiles one for one (Terrain.sync,
  // wasRock, the depths all index both alike). A growing level has stone bands, a wiped map (the end's: finale.ts)
  // blank rock wherever nothing was stamped. Until 2026-12-03 a level not growing was drawn on its stamps' own box,
  // which is its window only when the rules composed it so: the surface's (500 across from 0, its stamps' box 400 from
  // 24) and the start screen's (64 by 64) came out skewed, the digging drawn rows and columns away from where it was
  // and three quarters of the surface's scenery swept as if dug (the tournament's stands, the trees, the standees).
  const seed = level.stone;
  // The border's bands and, but on a sandbox's level, the start's funnel (growth.ts stoneBands).
  const bands = stoneBands(MAP.h, level.funnel !== false);
  // (A multiplayer map's stone is its own `mat` rects: world/multi.ts.)
  const c = await composeLevel(files, stamps, () => ({ x0: level.x0, y0: level.y0, w: level.w, h: level.h }), level.mat?.length ? matStone(level.mat) : level.era ? "all" : seed !== undefined ? (x, y) => stoneAt(seed, x, y, bands) : undefined);
  if (!c) return null;
  const { bdb, world } = c;
  const grid = nodeGrid(bdb, world);
  const origOpen = grid.open;
  const terrain = new Terrain(bdb, world, origOpen, groundMaterial(await groundArray(files)));
  const sph = await files("data/sphere.dat").catch(() => null);
  if (sph && sph.byteLength >= 3072) terrain.sphere = new Float32Array(sph.slice(0, 3072).buffer);
  const props = new THREE.Group();
  const classes = await classModels(files);
  const models = new Map<string, Promise<GLTF | null>>();
  const index: PropIndex = [];
  const zones: HorizonZone[] = [];
  const lights = { of: await classLights(files), out: [] as SceneLight[], horizons: await classHorizons(files), zones };
  const objs = c.parts.flatMap((p) => stampObjects(p.tcl, p.st.x, p.st.y));
  // The zones first: the dark plane behind the back walls leaves their places open (backfill).
  await sceneryOf(files, classes, models, props, objs.filter((o) => lights.horizons.has(o.cls) || o.horizon), index, lights);
  const back = backfill(world, grid.open, zones);
  terrain.group.add(back);
  terrain.setCaveTemplates(await Promise.all([1, 2, 3, 4].map(async (n) => {
    const b = await files(`data/templates/caves_${n}.pmp`).catch(() => null);
    return b ? parsePmp(b) : null;
  })));
  await sceneryOf(files, classes, models, props, objs.filter((o) => !lights.horizons.has(o.cls) && !o.horizon), index, lights);
  const scenery: Scenery = {
    terrain,
    props,
    lights: lights.out,
    zones,
    bounds: { x0: world.x0, x1: world.x0 + world.w, y0: -(world.y0 + world.h), y1: 0 },
    async grow(h, st, open) {
      // The dark rock behind the back walls reaches the new rows too, and leaves a new zone's place open.
      const refill = () => {
        back.geometry.dispose();
        Object.assign(back, { geometry: backfill(world, nodeGrid(bdb, world).open, zones).geometry });
      };
      if (h > world.h) {
        terrain.growRows(h, (x, y) => seed !== undefined && stoneAt(seed, x, y, bands));
        scenery.bounds.y0 = -(world.y0 + world.h);
        refill();
      }
      if (!st) return;
      const t = await loadTemplate(files, st.name);
      if (!t) return;
      terrain.stamp({ pmp: t.pmp, l2m: t.l2m, x: st.x, y: st.y }, open);
      const before = zones.length;
      await sceneryOf(files, classes, models, props, stampObjects(t.tcl, st.x, st.y), index, lights);
      if (zones.length > before) refill();
    },
    async dress(st) {
      const t = await loadTemplate(files, st.name);
      if (!t) return;
      const from = index.length;
      await sceneryOf(files, classes, models, props, stampObjects(t.tcl, st.x, st.y).filter((o) => DRESS_SCENERY.test(o.cls)), index, lights);
      // (Marked: these came into a tunnel already dug; `dug`'s look back at old digging leaves them.)
      for (const o of index.slice(from)) o.dressed = true;
    },
    dug(tiles, quiet, templatesOnly) {
      // The original's test (the engine): the piece's box in x and y against the changed rectangle, depth not
      // looked at; a dug tile is a grid node, the half tile round it changes. So a dig under a piece, behind it or
      // in front of a wall board takes it.
      for (const [x, y] of tiles)
        for (let k = index.length - 1; k >= 0; k--) {
          const o = index[k];
          // (Ours: a piece that only stands on the dug rock's top edge, its roots a third of a tile in, stays: the
          // trees over the first shaft. Whether the original takes them there is not checked.)
          if (!(o.x0 < x + 0.5 && x - 0.5 < o.x1 && o.y0 < y + 0.5 && y - 0.15 < o.y1)) continue;
          if (templatesOnly && o.dressed) continue;
          index.splice(k, 1);
          // (Quiet: a game opened again, what was dug before: gone without the burst.)
          if (quiet) props.remove(o.obj);
          else crumble(props, o.obj, (wx, wy) => terrain.backAt(wx, wy));
        }
    },
  };
  return scenery;
}

/** A template's files: its script (data/templates/<name>.tcl), its blocks (pmp) and moss (l2m); null when absent. */
export async function loadTemplate(files: Files, name: string) {
  const tb = await files(`data/templates/${name}.tcl`).catch(() => null);
  if (!tb) return null;
  const tcl = new TextDecoder().decode(tb);
  const pn = templatePmp(tcl);
  const pb = pn ? await files(pn).catch(() => null) : null;
  if (!pb) return null;
  const ln = templateLayer2(tcl);
  const lb = ln ? await files(ln).catch(() => null) : null;
  return { tcl, pmp: parsePmp(pb), l2m: lb ? parseL2m(lb) : null };
}
