// The jungle drawn side-on in 3D from the rules' state: the level's terrain (level3d.ts, re-drawn as tunnels are dug),
// the template's scenery, and the live things the rules own: gnomes with the original's animations for what they
// do, mushrooms growing by age, items lying about, buildings rising as they are built, the player's dig marks.
//
// Without the owner's files (tests, probes, a fresh checkout) the generated level is drawn with boxes and capsules.
import { pixelsOf } from "./pixels.ts";
import * as THREE from "three";
import { DigMarkLayer, MARK } from "./digmark.ts";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { TECH_BUILDINGS } from "../jungle/tech.ts";
import { wheelWet } from "../jungle/rules.ts";
import { showClip, trystAt, visitClip, VISIT_WALK } from "../jungle/places.ts";
import { BROOD, VISIT, THEATRE, BROTHEL, HAMMER, LASER, BOARD, trapPhase, shotClip, LINK_Y, SCHOOL, schoolClip, AGE, BLOWS, pannierOf, pistonPhase, isDoor, isLift, ENERGY, ENERGY_USE, DAMAGE_DUMMY, BAR, BARREL, BOULDER, OPENING_SUMMONS, boulderLook, BATH, bathAt, bathClip, HOME, BEDS, BED_TICKS, EAT, EAT_AT, BOXING, BUILD_UP, BUILDINGS, type BuildingKind, CAVES, CREATURE, DIG, DRINK, drinkPose, DUMMY, BENCH_Y, FIGHT, TROLL_DOORS, PUPPETS, FILLS, FLAG_OFFSET, HAT_CHANGE, HATS, LADDER_LENGTHS, type Hat, INVENT_DUMMY, INVENT_FRAMES, MOVE, MUSHROOM, PRODUCTS, STORE, TICKS_PER_S, TORCH, fellAt, fellPlan, fillClip, funClip, ladderSlot, setupTicks, wearsPannier, isLadder, LADDERS } from "../jungle/data.ts";
import { type Building, CLAN0, WORLD_OWNER, standing, type Creature, type Gnome, type Item, type SceneMark, type State, type StoryPerson, caveDug, caveTiles, inventPlan, isOpen as openTile, oldOf, ownerSide, raceOf, side as sideOf, sideOwner, sides, bannerOf } from "../jungle/state.ts";
import { CRYSTAL, emitterTurn } from "../jungle/crystal.ts";
import { FENRIS, GRIP_LINKS } from "../jungle/fenris.ts";
import { FINALE, rayAt } from "../jungle/finale.ts";
import { METAL } from "../jungle/metal.ts";
import { MACHINE_PLANS, moveAt, planOf } from "../jungle/workplan.ts";
import { LORE, lorePlace } from "../jungle/lore.ts";
import { Post } from "./post.ts";
import { baseLight, gnomeDepth, grounded, ladderAt, ladderMiddle, ladderSpan, liftAt, onLadder, shut, stand, submerged, surface } from "../jungle/world.ts";
import { unpackTiles } from "../world/growth.ts";
import { FOG, apparent, sceneSeen } from "../jungle/fog.ts";
import { blackVeil } from "./fogveil.ts";
import { FAMILY, fussClip } from "../jungle/family.ts";
import { START, TILE } from "../world/level.ts";
import { Panorama } from "./panorama.ts";
import { BODY_TYPES, GROUND_TYPES, Particles } from "./particles.ts";
import { Beams, type Beam, type BeamKind, type Vec3 } from "./beams.ts";
import { Shadows, type Caster, type Lamp } from "./shadows.ts";
import { BEATS, BURNING, OWN_LIGHTS, type OwnLight, RING_SOURCES, SCENERY_SOURCES, SOURCES, type SourceState, sourceNow } from "./sources.ts";
import type { Sounding } from "./sound.ts";
import { type Face, express, eyeFocus, newFace, startFace, stepFace } from "./faces.ts";
import { clipFacesByClip } from "./story.ts";
import { STATE_METHODS, type CamCurve, type SceneSource } from "./cutscene.ts";
import { FLIPS, GPU_MORPHS, LIGHT, MODEL_SCALE, engineTurn, type Flip, type Packed, type FrameNormals, type HorizonZone, type Scenery, type Terrain, classModels, exportedModels, gltf, horizonAt, lit, loadScenery, lowMemory, stepFlyers } from "./level3d.ts";

type Files = (name: string) => Promise<Uint8Array | null>;

/** Depth of the things the rules own (the terrain spans z 7..14.5; the template's gnomes stand at about 12.5). */
/** A planned tunnel's blue-green (2026-11-08 12:02), and a plan being drawn, brighter. */
/** The original's three tents (zelt.tcl). */
const TENTS = ["zelt_a.glb", "zelt_b.glb", "zelt_c.glb"];
/** Each tent's place for its guest: link 0 of its standard still (re/tools/db3.py link_point, model units x 0.005,
 * the depth mirrored as the models are) and the way the guest lies. */
const TENT_GUEST: Record<string, { x: number; z: number; angle: number }> = {
  "zelt_a.glb": { x: 0.45, z: 0.11, angle: 5.5 },
  "zelt_b.glb": { x: 0.65, z: 0.49, angle: 0 },
  "zelt_c.glb": { x: 0.01, z: 0.76, angle: 0.78 },
};
/**
 * Which of the three a tent is: by where it stands, so its shadow under the finger, the planned tent and the built
 * one are the same model with the same footprint (2026-11-21 22:40: "pick the model earlier and commit to
 * it"; by the building's number the plan's shadow was always zelt_a and the tent became another).
 */
const tentAt = (x: number, y: number) => TENTS[(((x * 31 + y * 17) % TENTS.length) + TENTS.length) % TENTS.length];
/** A depth slab of the original (0..15) in the view's units: the rock's own scale (level3d backAt). */
const slabZ = (slab: number) => 7 + slab * 0.5;

/**
 * The box of what a model shows as it stands: its visible meshes' vertices as posed now (morphs too), not the clips'
 * props. A gnome's model carries every clip's props as meshes of their own (db3.py --props: the pipe, the knitting, a
 * tool), each a point in the rest pose until its clip moves it out, and those points lie far about (a few tiles):
 * boxed with them the tournament's king came out a speck in the corner of his own picture. A gnome-shaped figure is
 * boxed by its own body alone.
 */
/** The model drawn under a thing's root (level3d.ts gltf marks a model's top): its own, not what rides it. */
function modelTop(root: THREE.Object3D): THREE.Object3D | null {
  const queue = [root];
  for (let i = 0; i < queue.length; i++) {
    if (queue[i].userData.model) return queue[i];
    queue.push(...queue[i].children);
  }
  return null;
}

function drawnBox(o: THREE.Object3D): THREE.Box3 {
  o.updateWorldMatrix(true, true);
  const box = new THREE.Box3();
  const body = new THREE.Box3();
  const v = new THREE.Vector3();
  o.traverseVisible((x) => {
    const mesh = x as THREE.Mesh;
    if (!mesh.isMesh || /_prop\d+$/.test(mesh.name)) return;
    const pos = mesh.geometry.getAttribute("position");
    if (!pos) return;
    // (A gnome's own body, its Z*_ textures: the king in bed's model has his bed and its things around him.)
    const own = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).some((m) => /^Z(Mann|Frau)_/i.test(m?.name ?? ""));
    for (let i = 0; i < pos.count; i++) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      box.expandByPoint(v);
      if (own) body.expandByPoint(v);
    }
  });
  return body.isEmpty() ? box : body;
}
/** A barrel's model shown as `want` (zu, ani0..7, auf) once it has loaded. */
function barrelLook(g: THREE.Object3D, want: string) {
  const model = g.userData.model as THREE.Object3D | undefined;
  if (!model || g.userData.state === want) return;
  g.userData.state = want;
  // The base mesh is the closed barrel; the "auf" still is the broken one (the "zu" still repeats the base).
  model.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    let still = "";
    for (let q: THREE.Object3D | null = o; q && q !== model; q = q.parent) if (q.userData.still) still = q.name;
    o.visible = want === "zu" ? still === "" : still === want;
  });
}

/** A mushroom's depth: its template's z as the boulders and barrels have theirs, kept off the back wall. */
const pilzZ = (m: { z?: number }) => (m.z !== undefined ? Math.min(Z.item, Math.max(10, m.z * 0.5 + 7)) : Z.mushroom);
const Z = { gnome: 12.4, creature: 12.2, item: 12.7, building: 11.6, mushroom: 11.2, face: 14.5 };
/**
 * The original's lens (engine-re.md "Camera lens": set_fov 0.8, the engine): 0.8 rad across a 4:3 screen, so about
 * 35° high; a wider screen sees more across, not less up and down (three.js's fov is the height, as here).
 */
/**
 * The pictures over a thing (docs/engine-re.md "Info and work icons over objects", the engine and
 * CScapeIconMgr::Draw): centred over the top of its box, the info icons (health, the needs' symbols) in a row 0.3 over
 * it, the work icons in a row 0.8 over it, 0.3 apart in a row; an icon's half-size on screen is 196.35 / distance px
 * at 800 across with the 0.8 rad lens, which is 0.415 of a tile across. A gnome's box is about 1.05 high.
 */
const ICONS = { size: 0.415, step: 0.3, top: 1.05, info: 0.3, work: 0.8 };
const FOV = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(0.4) * 0.75));
/** `look.dist` is how far a 35° lens would stand (what the zoom works in); another lens stands this much further. */
const LENS = Math.tan(THREE.MathUtils.degToRad(17.5)) / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
/**
 * The original's zoom (Diggles-Unity DigglesCameraController, from RV_VIEW): the camera stands R = zoom · 16 − 10
 * from the spot it looks at, zoom 1..2.5 (R 6..30), 1.35 at the start (R 11.6).
 */
const ZOOM = { min: 6, max: 30, start: 1.35 * 16 - 10 };
/** A book's cover by what it teaches (misc_items.tcl Schatzbuch Editor_Set_Info: fighting red, stone and metal blue,
 * food, service and transport green, wood, brain, mood and alchemy brown). */
const BOOK_COVER: Record<string, string> = {
  ...Object.fromEntries(["F_D0", "F_K0", "F_B0", "F_T0", "F_S0"].map((k) => [k, "rot"])),
  ...Object.fromEntries(["Nah0", "Ser0", "Tra0"].map((k) => [k, "gruen"])),
  ...Object.fromEntries(["Exp0", "Hol0", "Moo0", "Ene0"].map((k) => [k, "braun"])),
};
export function bookColour(gain?: [string, number]): string {
  // The skill's three letters after "exp_" and whether the book takes away; anything unlisted is blue.
  const key = gain && gain[0].slice(4, 7) + (gain[1] < 0 ? "1" : "0");
  return (key && BOOK_COVER[key]) || "blau";
}

/** A soft round glow for a torch's flame (the original's particle 2 stands in). */
function flameTexture(): THREE.Texture {
  const n = 32;
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const dx = (x + 0.5) / n - 0.5;
      const dy = ((y + 0.5) / n - 0.4) * 0.8;
      const a = Math.max(0, 1 - Math.hypot(dx, dy) * 2.4);
      const o = (y * n + x) * 4;
      d[o] = d[o + 1] = d[o + 2] = 255;
      d[o + 3] = Math.round(255 * a * a);
    }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
  t.needsUpdate = true;
  return t;
}

const SEAT_COLOR = [0xe0b040, 0x5aa0e0, 0xd06060, 0x70c070];
const STAND_IN: Record<string, number> = { Kiste: 0x9a7040, Pilzhut: 0xc06040, Pilzstamm: 0xe0d0b0, Stein: 0x909090, Grillpilz: 0x8a4a20, Raupensuppe: 0x7a9a40, Leiter: 0xa07040, Keule: 0x806040, Steinschleuder: 0x907050, Hamster: 0xc09060, Grillhamster: 0x804020, Raupe: 0x70b040 };
/** Stand-ins for the creatures without the owner's files: colour, width, height. */
/** The engine's fluids that pour (CFluid's media: 1 water, 2 sulphur, 3 lava and 4 the lava world's lava-water, drawn
 * as lava). */
type Medium = "water" | "sulfur" | "lava";
const FLUIDS = ["water", "sulfur", "lava"] as const;
/**
 * How each is drawn (docs/engine-re.md "Water, sulphur and lava materials"): the texture, the vertices' constant
 * colours of the surface and the front wall (water 0x7f5f5fff / 0x5f1f1f4f in the engine, sulphur 0x7f5f5f5f /
 * 0x5f3f3f3f in the engine), the waves' pace, height, texture circle and how the phase travels across the tiles;
 * `plain` and `alpha` are what shows until the texture is in.
 */
const MEDIA: Record<Medium, { texture: string; surface: number[]; wall: number[]; pace: number; bob: number; wobble: number; travel: number; plain: number; alpha: number; opaque?: true }> = {
  water: { texture: "wasser_env.png", surface: [0x5f, 0x5f, 0xff], wall: [0x1f, 0x1f, 0x4f], pace: 1, bob: 0.0625, wobble: 0.1, travel: 0, plain: 0x4f8fb0, alpha: 0.3 },
  sulfur: { texture: "schwef_nahtlos.png", surface: [0x5f, 0x5f, 0x5f], wall: [0x3f, 0x3f, 0x3f], pace: 0.7, bob: -0.03125, wobble: 0.05, travel: 0.5, plain: 0xc0a020, alpha: 0.55 },
  // Lava (the engine, shader lava_blend: src ONE, dest ZERO, alpha-tested): opaque, with sulphur's waves; its
  // vertex constants not read (sulphur's greys here).
  lava: { texture: "lava_nahtlos.png", surface: [0x5f, 0x5f, 0x5f], wall: [0x3f, 0x3f, 0x3f], pace: 0.7, bob: -0.03125, wobble: 0.05, travel: 0.5, plain: 0xc04010, alpha: 1, opaque: true },
};
/** A wet tile's medium as the view draws it (water.ts media; a save from before them: its sulphur tiles). */
const mediumOf = (w: State["water"], k: number): Medium => {
  const m = w?.media?.[k] ?? (w?.sulfur?.[k] ? 2 : 1);
  return m === 2 ? "sulfur" : m >= 3 ? "lava" : "water";
};
/** Fenris's figures in his hidden halls and the loop each plays while no scene moves him (fenris.tcl obj_init); Odin in
 * his hall before the lessons (odin.tcl Odin: class_defaultanim odin.d_2170_warten, set_viewinfog 0). */
const FIGURE_LOOP: Record<string, string> = { Fenris_001: "stand_anim", Fenris_002: "thron_sitzen", Fenris_003: "bad_stand_anim", Odin: "d_2170_warten" };
/**
 * The opening's figures (the prologue's map: unq_fenris_first's Fenris in odin_001, Odin in his hall in tourn_2170), each
 * drawn with a model of only the clips the opening plays on it (models.json fenrir_first, odin_2170: their loops, class
 * defaults and the scene's own): a new game fetched Fenris's whole figure of his halls (fenrir_001, 37 MB) for three
 * clips of it, and all of Odin's (15 MB) with the end's; now 5 and 9 MB. The halls' and Valhalla's are their classes'.
 */
const OPENING_FIGURES: Record<string, string> = { Fenris_001: "fenrir_first.glb", Odin: "odin_2170.glb" };

/** A story person's key among the drawn: its kind and its place (two spectators on the stands share a tile). */
const personKey = (p: StoryPerson) => `${p.kind}:${p.at}:${Math.round(p.dx * 100)}`;
/** Where a story person's feet are (level tiles down): its template's place on the scenery, else the floor under it. */
const personY = (s: State, p: StoryPerson) => p.y ?? surface(s, p.at);

/**
 * A story person drawn as a gnome (actors.tcl: a mann or a frau with its clothes and hair by set_textureanimation:
 * submesh 0 the lower body, 1 the upper, 2 the hair, 4 the eyes, each an index into the gnomes' texture lists), what
 * rides its head on link 4, and how it rests while no scene moves it: a clip it loops, or the clips its idle state
 * picks one after the other, each played once.
 */
interface Figure {
  /** Its own model where it isn't the plain gnome's (the king in bed's koenig_im_bett: mann.3db with his clips). */
  model?: string;
  female: boolean;
  lower: number;
  upper: number;
  hair: number;
  eyes?: number;
  head: string[];
  rest: string | (() => string[]);
}
const pickOne = <T,>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)];
/** A computer clan's cap by race (get_nameofmuetze_proc: `Dummy_$clanname\Muetze_$endung`; muetzen.tcl's models). */
const CLAN_CAPS = ["muetze", "voodoo_muetze", "knocker_helm", "brain_muetze", "vampir_kaputze"];
const clanCap = (race: number, female: boolean) => `${CLAN_CAPS[race] ?? "muetze"}_${female ? "b" : "a"}.glb`;
/** What a clan's gnome wears on its head besides its cap (z_methods.tcl init: the voodoo clan's hair, Dummy_Voodoo_haare_a
 * or _b in the gnome's own hair colour; a Brain man's glasses, Dummy_Brain_Brille). */
const clanHead = (race: number, female: boolean): string[] => (race === 1 ? [`voodoo_haare_${female ? "b" : "a"}.glb`] : race === 3 && !female ? ["brain_brille.glb"] : []);
/** A spectator's idle state (actors.tcl Zuschauer: behaviour_ratio {6 1 0 0 0 0}, its `standactions` / `sitactions`'
 * first two lists; `knit 3` is the start, three loops and the end). */
const SITTING = { idle: ["publikum_langweilen", "publikum_standloop"], glad: ["publikum_gucken", "publikum_hand", "publikum_winken"] };
const STANDING = {
  idle: ["stand_anim_a", "stand_anim_a", "stand_anim_b", "stand_anim_c"],
  glad: ["stand_anim_d", "warten", "hopsen_a", "hopsen_b", "verlegen", "kratzen", "aufatmen", "recken", "stricken 3", "schnitzen 2", "raeuspern", "wippen", "naseabstreifen", "kniebeuge", "pfeife_rauchen 4"],
};
const idleOf = (acts: { idle: string[]; glad: string[] }) => (): string[] => {
  const [clip, n] = pickOne(Math.random() < 6 / 7 ? acts.idle : acts.glad).split(" ");
  return n ? [`${clip}_start`, ...Array.from({ length: Number(n) }, () => `${clip}_loop`), `${clip}_end`] : [clip];
};
const hexDigit = (c: string | undefined) => parseInt(c ?? "0", 16) || 0;
function figureOf(s: State, p: StoryPerson): Figure | null {
  switch (p.kind) {
    // The hermit: the settler's clothes and grey hair (set_textureanimation 0 12, 1 13, 2 5), his big beard
    // Dummy_Bigbart on link 4, on his sofa (sitzen_sofa_loop).
    case "Einsiedler":
      return { female: false, lower: 12, upper: 13, hair: 5, head: ["bigbart.glb"], rest: "sitzen_sofa_loop" };
    // The gatekeeper: a voodoo woman (the frau's clips, set_textureanimation 5 on all three, Dummy_Voodoo_haare_b and
    // _Muetze_b on her head), asleep on the floor of her cell until she is freed (schlafen_boden_loop).
    case "Torwaechterin":
      return { female: true, lower: 5, upper: 5, hair: 5, head: ["voodoo_haare_b.glb", "voodoo_muetze_b.glb"], rest: p.lower === undefined && !s.story.events?.includes("Torwaechterin_befreit") ? "schlafen_boden_loop" : "stand_anim_a" };
    // The king in his bed before the lessons (actors.tcl Koenig_im_Bett: set_textureanimation 1 12, 0 11; idle_anim
    // empty), asleep (odin_001's first: kingbedloopb). His bed and its things are his model's own.
    case "Koenig_im_Bett":
      return { model: "koenig_im_bett.glb", female: false, lower: 11, upper: 12, hair: 0, head: [], rest: "koenig_bett_loop_b" };
    // The king on the tribune: his robe (set_textureanimation 1 18, 0 4), his crown (Dummy_Krone on link 4), and his
    // idle state: publikum_standloop, one time in ten a wave (publikum_winken).
    case "Koenig":
      return { female: false, lower: 4, upper: 18, hair: 0, head: ["krone.glb"], rest: () => [Math.random() < 0.1 ? "publikum_winken" : "publikum_standloop"] };
    // A trumpeter: set_textureanimation 0 4, 1 4, 2 3, 4 8; a fighter's first helmet (Dummy_Muetze_kampf_01_a on link
    // 4); its idle anims standstill and standloopa to d, one after the other.
    case "Trompeter":
      return { female: false, lower: 4, upper: 4, hair: 3, eyes: 8, head: ["muetze_kampf_01_a.glb"], rest: () => [pickOne(["stand_anim_a", "stand_anim_a", "stand_anim_b", "stand_anim_c", "stand_anim_d"])] };
    // A spectator: dressed as its clan (state.ts spectator), no cap of its own, sitting on the stands or standing.
    case "Zuschauer": {
      const race = p.race ?? 0;
      const female = !!p.female;
      return { female, lower: hexDigit(p.look?.cloth[0]), upper: hexDigit(p.look?.cloth[1]), hair: p.look?.hair ?? 0, head: clanHead(race, female), rest: idleOf(p.sit ? SITTING : STANDING) };
    }
  }
  return null;
}
const CREATURE_BOX: Record<string, [number, number, number]> = { Hamster: [0xc09060, 0.3, 0.2], Raupe: [0x70b040, 0.35, 0.12], Troll: [0x6a7a50, 0.6, 1.1], Wuker: [0x8a6a4a, 0.5, 0.6], Schwefelwuker: [0xa0a040, 0.5, 0.6], Alienpflanze: [0x508040, 0.5, 0.7], Fresspflanze: [0x608030, 0.5, 0.7], Krake: [0x904050, 3, 3], Drache: [0xa03020, 3, 2.5], Drachenbaby: [0xb04030, 0.5, 0.5], Fenris: [0x806050, 2, 6] };
/** A wuker's fidgets (wuker.tcl state idle: scratcha/b, scratchc, shakea, looking, jumping, bitea; ours the exported few). */
const WUKER_FIDGETS = ["kratzen_a", "kratzen_a", "kratzen_a", "schuetteln_a", "stand_atmen_a", "hopser_a", "beissen_a"];
/** Which building a product is made at decides the gnome's work: fire, wood or stone. */
/** An elevator on the rock's face (its template depth 15.01, in the view's units). */
const LIFT_Z = 15 * 0.5 + 7;
/**
 * Each elevator's drive and cabin, class and model (transport.tcl: Aufzug with Aufzugkabine, Dampfaufzug with
 * Dampfaufzugkabine, Kristallaufzug with Kristallaufzugkabine).
 */
const LIFT_LOOK = {
  wood: { drive: ["Aufzug", "aufzugantrieb.glb"], cab: ["Aufzugkabine", "aufzugfahrkorb.glb"] },
  steam: { drive: ["Dampfaufzug", "dampfaufzugantrieb.glb"], cab: ["Dampfaufzugkabine", "dampfaufzugfahrkorb.glb"] },
  crystal: { drive: ["Kristallaufzug", "kristallaufzug.glb"], cab: ["Kristallaufzugkabine", "kristallfahrkorb.glb"] },
} as const;
const WORK_CLIP: Partial<Record<BuildingKind, string>> = {
  TitanicPumpe: "werkeln_boden",
  Feuerstelle: "werkeln_feuer",
  Zelt: "haemmern_loop_holz",
  Hauklotz: "werkeln_boden_holz",
  Steinmetz: "werkeln_stein",
  Farm: "werkeln_boden_holz",
  Lager: "haemmern_loop_holz",
  Grenzstein: "werkeln_stein",
  Grabstein: "werkeln_stein",
  Leiter: "haemmern_loop_holz",
  Plattmachfalle: "werkeln_stein",
  SteinfalleMedusa: "werkeln_stein",
  // schreinerei.tcl workholz (mann.werkeln_holz), brauerei.tcl stirloop (mann.ruehren_loop).
  Schreinerei: "werkeln_holz",
  Holztuer: "haemmern_loop_holz",
  Metalltuer: "haemmern_loop_metall",
  Aufzug: "haemmern_loop_holz",
  Dampfaufzug: "haemmern_loop_metall",
  Brauerei: "ruehren_loop",
  Bar: "barkeeper",
  Wachhaus: "haemmern_loop_holz",
  // laufrad.tcl prod_actions_Pilzhut: workatfire (the cap fed to the wheel's hamster).
  Laufrad: "werkeln_feuer",
  Waffenschmiede: "werkeln_metall",
  // dampfhammer.tcl prod_actions_Eisen: workmetall under the hammer.
  Dampfhammer: "werkeln_metall",
  Hochofen: "werkeln_metall",
  // dampfmaschine.tcl prod_actions_Kohle: workatfloor.
  Dampfmaschine: "werkeln_boden",
  // moebeltischlerei.tcl prod_actions_Pilzstamm: workholz at the machine.
  Tischlerei: "werkeln_holz",
  // schmiede.tcl prod_actions_Eisen: hammerloopmetall at the anvil.
  Schmiede: "haemmern_loop_metall",
  Leiter_Metall: "haemmern_loop_metall",
  // schmelze.tcl prod_actions_Eisenerz: workfloormetall.
  Schmelze: "werkeln_boden_metall",
  Mittelalterschlafzimmer: "haemmern_loop_holz",
  // mittelalterkueche.tcl prod_item_actions: cookmiddlealoop at the stove.
  Mittelalterkueche: "mittelkueche_a_loop",
  Mittelalterwohnzimmer: "haemmern_loop_holz",
  Mittelalterbad: "haemmern_loop_holz",
  // industriekueche.tcl prod_item_actions: the cooking at its stove.
  Industriekueche: "indust_kueche_a_loop",
  Industrieschlafzimmer: "haemmern_loop_metall",
  Industriewohnzimmer: "haemmern_loop_metall",
  Industriebad: "haemmern_loop_metall",
};

interface Actor {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
  clips: Map<string, THREE.AnimationAction>;
  playing: string;
}

/** A link point per morph target (re/tools/db3.py --links): x, y, z in the model's units, then the Euler X, Y, Z. */
type Link = number[] | null;
interface Links {
  base: Link;
  targets: Link[];
}
/** What rides a gnome's head (link point 4, the original's link_obj ... 4): its hat; and its right hand (link 0): a tool. */
interface Head {
  model: THREE.Object3D;
  mesh: THREE.Mesh;
  links: Links;
  hat: THREE.Object3D | null;
  wearing: string | null;
  /** What else rides link 4 besides the hat, by model (a clan's hair or glasses, the hermit's beard, the king's crown). */
  things?: Map<string, THREE.Object3D | null>;
  hand: Links | null;
  tool: THREE.Object3D | null;
  holding: string | null;
  /** Its back (link 5): a back-basket that holds something (the engine's the engine, docs/engine-re.md). */
  back: Links | null;
  basket: THREE.Object3D | null;
  /** Its left hand (link 1): the shield held up in a fight (z_procs.tcl shld_out: link_obj <shield> this 1). */
  left: Links | null;
  shield: THREE.Object3D | null;
  shielding: string | null;
}

/**
 * The model of the weapon drawn in a fight (z_procs.tcl wpn_out: link_obj <weapon> this 0; waffen.tcl
 * SetWeaponClasses names the models). The slingshot is part of its clip (weapon_shield_takeout: "Ballisic Waffen sind
 * in die Anim gemerged").
 */

/**
 * The tool in a gnome's right hand by what it does (z_procs.tcl change_tool → link_obj <tool> this 0): the pick to dig
 * (z_dignwalk.tcl, also on a wall), the axe to fell (z_procs.tcl:814), the hammer to set up and in the workshops
 * (z_work_common.tcl prod_changetool Hammer; hauklotz.tcl and steinmetz.tcl use it most). werkzeuge.3db's models.
 */
/** The nine ladders by length (transport.3db leiter_a..i; data.ts LADDER_LENGTHS, ladderSlot). */
/**
 * Where a finished cave's wooden pieces stand (the original's own cave templates, Templates/urw_caves_<size>_<variant>
 * .tcl over caves_<size>.pmp: `new Dummy_Urw_caves_1_c_a "" "5.99999 4.01999 15.01"`): each detail's model, across
 * from the middle of the template's opening, up from its floor, and its depth in the engine's units (15 the rock's
 * front face; the fence of 4_a is set at the back, 1.81, by itself, the others carry their back pieces in the model).
 * The beams (a) are the template's high detail, the boards and fence (b) medium, c low.
 */
const CAVE_SKIN: Record<string, [detail: string, dx: number, up: number, z: number][]> = {
  "1_a": [["a", 0.5, 2.9, 14.85], ["b", 0.7, 2.96, 14.51]],
  "1_b": [["a", 0.58, 2.96, 15.01], ["b", 0.58, 2.96, 15.01]],
  "1_c": [["a", 0.5, 2.98, 15.01], ["b", 0.5, 2.98, 15.01]],
  "2_a": [["a", 0.6, 2.84, 15.01], ["b", 0.6, 2.84, 15.01], ["c", 0.6, 2.84, 15.01]],
  "2_b": [["a", 0.4, 2.78, 15.01], ["b", 0.4, 2.78, 15.01], ["c", 0.4, 2.78, 15.01]],
  "2_c": [["a", 0.44, 2.78, 15.01], ["b", 0.44, 2.78, 15.01], ["c", 0.44, 2.78, 15.01]],
  "3_a": [["a", 0.66, 4.74, 15.65], ["b", 0, 4.8, 16.11], ["c", 0.46, 4.8, 16.11]],
  "3_b": [["a", 0.48, 4.8, 15.01], ["b", 0.48, 4.8, 15.01], ["c", 0.48, 4.8, 15]],
  "3_c": [["a", 0.6, 4.8, 15.01], ["b", 0.6, 4.8, 15.01], ["c", 0.6, 4.8, 15.01]],
  "4_a": [["a", 0.6, 6.9, 15.81], ["b", 0.6, 6.66, 1.81]],
  "4_b": [["a", 0.5, 6.9, 14.51], ["b", 0.74, 7, 14.61]],
  "4_c": [["a", 0.7, 6.9, 14.51], ["b", 0.6, 6.5, 14.39]],
};
const LADDER_MODELS = [..."abcdefghi"].map((c) => `leiter_${c}.glb`);
/** How much of its ladder a shaft shows: the ladder is cut to the shaft's height, never stretched or squeezed (the owner,
 * 2026-11-12: "ladder has maximum length not minimum"). */
const ladderFit = (span: number) => Math.min(1, (span + 1) / LADDER_LENGTHS[ladderSlot(span)]!);
/**
 * A shaft shorter than its ladder shows the ladder cut off at the shaft's top, its rungs their own size, never
 * squeezed (2026-11-13 "squashed"): the actor's materials, its own copies, are clipped above world height `top`.
 */
function ladderCut(root: THREE.Object3D, top: number | null) {
  let plane = root.userData.cut as THREE.Plane | undefined;
  if (top === null && !plane) return;
  if (!plane) {
    plane = root.userData.cut = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const own = (x: THREE.Material) => Object.assign(x.clone(), { clippingPlanes: [plane!] });
      const base = (m.userData.mat ?? m.material) as THREE.Material | THREE.Material[];
      m.material = Array.isArray(base) ? base.map(own) : own(base);
      // The planned site's see-through copy is made from this one later; one made before is dropped.
      m.userData.mat = undefined;
      m.userData.ghostMat = undefined;
    });
    root.userData.ghost = undefined;
  }
  plane.constant = top ?? 1e9;
}

const TOOL_BY_CLIP: [RegExp, string][] = [
  [/^(buddeln_|kletter_hack_)/, "spitzhacke"],
  [/^pressluft_/, "presslufthammer"],
  // The crystal beam drill (z_dignwalk.tcl: change_tool Kristallstrahl for the laserbohrer_* clips).
  [/^laserbohrer_/, "kristallstrahl"],
  [/^hacken_(loop|start|end|fit_|muede_|unfall)/, "axt"],
  [/^(haemmern_|aufbauen_|werkeln_stein|werkeln_boden_holz)/, "hammer"],
  // A building's box being carried from the workshop (prod_link_itemtype_to_hand Halbzeug_kiste: look "tragen").
  [/^(gehen_kiste_|kiste_stand|kiste_nehmen_mit|kiste_ablegen_mit)/, "kiste_tragen"],
  // On strike its sign (z_work_strike.tcl strike_start: change_tool Streikschild, muetzen.3db streik).
  [/^(gehen_streiken_|streiken_standanim|drehen_streiken)/, "streik"],
];
/** What a clip itself carries, kept by a cutscene's actors too (the opening's box: urw_3.tcl link_obj Halbzeug_kiste, the
 * walk with it gehen_kiste_loop); a cast actor holds no work tool (the owner 11-15: no tools in the opening). */
const CLIP_PROPS = TOOL_BY_CLIP.filter(([, tool]) => tool === "kiste_tragen" || tool === "streik");
type GnomeActor = Actor & { carry: THREE.Object3D | null; carrying: string | null; head: Head | null; walked?: number; fidget?: { clip: string; until: number; once: boolean } };

/**
 * What a gnome standing about plays (z_procs.tcl set_idle_anim: stand_anim_a..d; z_spare_main.tcl
 * sparetime_activities: jumpa, scratch, breathe, teeter_t, wait, scout, wipenose, cough, teeter_w, kneebend, as the
 * mann.* clips actors.tcl names them), by weight: the standing poses most of the time.
 */
const IDLE_POOL: [string, number][] = [
  ["stand_anim_a", 4], ["stand_anim_b", 4], ["stand_anim_c", 4], ["stand_anim_d", 4],
  ["hopsen_a", 1], ["kratzen", 1], ["aufatmen", 1], ["verlegen", 1], ["warten", 1], ["spaehen", 1],
  ["naseabstreifen", 1], ["raeuspern", 1], ["wippen", 1], ["kniebeuge", 1],
];
function pickIdle(clips: Map<string, THREE.AnimationAction>): string {
  const have = IDLE_POOL.filter(([c]) => clips.has(c));
  if (!have.length) return "stand_anim_a";
  let r = Math.random() * have.reduce((n, [, w]) => n + w, 0);
  for (const [c, w] of have) if ((r -= w) < 0) return c;
  return have[0][0];
}

/**
 * Every clip plays at the engine's own 10 frames a second (CAnimCtrl::GetFrameIdx, Diggles-Unity
 * ANIMATION_CONTROLLER.md); the exporter wrote them at 20, so they run at half speed. Walking and climbing speeds in the
 * rules (data.ts MOVE) come from the same clips, so feet don't slide.
 */
const ENGINE_SPEED = 0.5;
/** The bath's plug pulled out of its tub (Lavawelt.tcl Fenris_Stoepsel pullout: kette.rausziehen, then .liegen), ticks. */
const PLUG_PULL = 20;
/** The stone every petrified model wears (txtinit.tcl: Urwald_stein_256, the last frame of each skin's list). */
const STONE_TEXTURE = "urwald_stein_256.png";
/** The ladders' skins past the wooden one (transport.tcl: set_textureanimation this 0 {1} / {2}; txtinit.tcl def_texture
 * leiter_holz: leiter_stahl, leiter_kristall). */
const LADDER_SKIN: Record<string, number> = { Leiter_Metall: 1, Leiter_Kristall: 2 };
/**
 * A trapped creature's clips (data.ts TRAPPED has the ticks): `down` from its start, held at frame `hold` (else played
 * through and held at its end), `up` from frame `upFrom` (none: it simply stands again). From t_globals.tcl (splat,
 * splatgetup, petrified), w_globals.tcl (splattrap, petrified), brut.tcl and spinne.tcl (gettrapped, trappedtostand,
 * getstoned, stonedtostand) and their `state trapped`.
 */
/**
 * Each door's clips as tuerundtor.tcl names them: its set_class_anim opena / closea (side `a`, doors.tcl oeffnen when
 * who opened it stood to its right: Door.side) and openb / closeb, and its standanim; the paddock gate Zauntor_a's own
 * oeffnen / schliessen; Lavawelt.tcl Tuer_LavaK's. The trolls' doors (TROLL_DOORS) open toward the side a troll comes
 * from (the door logic's opening_r / opening_l, `a` for the right) and smashed show their zerstoert (a still of its own)
 * or kaputt (genericprod.tcl destroy); the laser riddle's door is gone once the laser breaks it (Lorelei.tcl
 * Laserraetseltuer destroy: destruct, del). Until 2026-12-03 every door not named in the drawing played the barracks
 * door's oeffnen_a, which the paddock gate hasn't (it stood shut while the lessons and the tournament opened it), a
 * barracks door always swung one way, a crystal door opened its left leaf alone, and the trolls' castles' gates stood still.
 */
const DOOR_CLIPS: Record<string, { a?: [open: string, shut: string]; b?: [open: string, shut: string]; stand: string; broken?: string | null }> = {
  Zauntor_a: { a: ["oeffnen", "schliessen"], stand: "standard" },
  Tuer_kaserne: { a: ["oeffnen_a", "schliessen_a"], b: ["oeffnen_b", "schliessen_b"], stand: "standard" },
  Tuer_verlies: { a: ["oeffnen_a", "schliessen_a"], b: ["oeffnen_b", "schliessen_b"], stand: "standard" },
  Tuer_metall: { a: ["oeffnen", "schliessen"], stand: "zu" },
  Tuer_kristall: { a: ["links_oeffnen", "links_schliessen"], b: ["rechts_oeffnen", "rechts_schliessen"], stand: "standard" },
  Tuer_LavaK: { a: ["oeffnen", "schliessen"], stand: "standard" },
  Gefaengnis_gitter_a: { a: ["hoch", "runter"], stand: "standard" },
  Gefaengnis_gitter_b: { a: ["hoch", "runter"], stand: "standard" },
  Trolltuer: { a: ["oeffnen_rechts", "schliessen_rechts"], b: ["oeffnen_links", "schliessen_links"], stand: "standard", broken: "zerstoert" },
  Trolltor_links: { a: ["hoch", "runter"], stand: "standard", broken: "kaputt" },
  Trolltor_rechts: { a: ["hoch", "runter"], stand: "standard", broken: "kaputt" },
  Laserraetseltuer: { stand: "standard", broken: null },
};

/**
 * A troll's skin (t_procs.tcl troll_init: troll_texturetype on its body and its head, txtinit.tcl Troll001 and
 * Troll_Kopf001: the plain one, then Character_Troll_Koerper_b to _f and _Kopf_b to _f): its template's own (`texture`:
 * the crystal world's troll castle's), else a guard's the plain one, a sleeper's the third (_c), the others' the plain
 * one or the fifth (_e) by chance (irandom 2; ours by its id, the same on every screen).
 */
export function trollSkin(skin: number | undefined, occ: string | undefined, id: number): number {
  if (skin !== undefined) return skin;
  if (occ === "guard") return 0;
  if (occ === "sleep" || occ === "sleepbed") return 2;
  return (Math.imul(id + 1, 0x9e3779b1) >>> 16) & 1 ? 4 : 0;
}

const TRAP_CLIPS: Record<string, Partial<Record<"splat" | "petrify", { down: string; hold?: number; up?: string; upFrom?: number }>>> = {
  Troll: { splat: { down: "stehen_plattmach_tot", up: "stehen_plattmach_reanim" }, petrify: { down: "stehen_versteinert_tot", hold: 30 } },
  Wuker: { splat: { down: "hinten_get_schwer_b", hold: 13, up: "hinten_get_schwer_b", upFrom: 13 }, petrify: { down: "versteinert_a", hold: 8 } },
  Schwefelwuker: { splat: { down: "hinten_get_schwer_b", hold: 13, up: "hinten_get_schwer_b", upFrom: 13 }, petrify: { down: "versteinert_a", hold: 8 } },
  Kristallbrut: { splat: { down: "plattmach_tot", up: "plattmach_reanim" }, petrify: { down: "versteinert_tot", up: "versteinert_reanim" } },
  Lavabrut: { splat: { down: "plattmach_tot", up: "plattmach_reanim" }, petrify: { down: "versteinert_tot", up: "versteinert_reanim" } },
  Spinne: { splat: { down: "stehen_plattmach_tot", up: "stehen_plattmach_reanim" } },
};
/**
 * A creature's fall when it is killed: its fight.tcl death row (the hit whose last column is -1; THit, WHit11, KBHit4,
 * RHHit4, DBHit5, the dragon's DHit5). The spider leaves its body (syncBarrels: Spinne_tot, drohen_get_tot_a first); the others go at once.
 */
const DEATH_CLIPS: Record<string, string> = {
  Troll: "vorne_mitte_get_tot",
  Wuker: "mitte_get_tot",
  Schwefelwuker: "mitte_get_tot",
  Kristallbrut: "vorne_get_tot",
  Lavabrut: "vorne_get_tot",
  Riesenhamster: "sterben",
  Drachenbaby: "stehen_get_vorne_toetlich",
  Drache: "sitzen_get_toetlich",
};
/** The clips whose last frame has been given its time (actor()). */
const HELD = new WeakSet<THREE.AnimationClip>();

/** The morph target a flip-book track shows at key `k` (its heaviest weight). */
function frameAt(tr: THREE.KeyframeTrack, k: number): number {
  const n = tr.values.length / tr.times.length;
  let best = 0;
  for (let i = 1; i < n; i++) if (tr.values[k * n + i]! > tr.values[k * n + best]!) best = i;
  return best;
}

/** Whether a flip-book clip is a cycle: its last frame's shape is about a frame's step from its first ("cycle"), or
 * its last frame is its first shape again ("closed": schacht_gucken_loop, frames 2028 and 2036 alike). */
function cycles(a: THREE.AnimationClip, obj: THREE.Object3D, cpu: Map<THREE.Mesh, CpuMorph>): "cycle" | "closed" | false {
  const flip = FLIPS.get(a)?.find((f) => f.times.length > 2);
  const tr = flip ? undefined : a.tracks.find((t) => t.name.endsWith("morphTargetInfluences") && t.times.length > 2);
  if (!tr && !flip) return false;
  const n = tr ? tr.values.length / tr.times.length : 0;
  let targets: THREE.BufferAttribute[] | undefined;
  let packed: Packed | undefined;
  (flip ? flipMeshes(obj, flip) : [obj]).forEach((top) =>
    top.traverse((o) => {
      const m = o as THREE.Mesh;
      if (targets || packed || !m.isMesh) return;
      const c = cpu.get(m);
      if (c?.packed) return void (packed = c.packed);
      const t = c?.targets ?? (m.geometry.morphAttributes.position as THREE.BufferAttribute[] | undefined);
      if (t && (flip || t.length === n)) targets = t;
    }),
  );
  if (!targets && !packed) return false;
  const far = (i: number, j: number) => {
    let d = 0;
    if (packed) {
      const { data, size, scale } = packed;
      for (let k = 0; k < size; k += 3) d += Math.abs(data[i * size + k]! - data[j * size + k]!);
      return d * scale;
    }
    const p = targets![i]!.array;
    const q = targets![j]!.array;
    for (let k = 0; k < p.length; k += 3) d += Math.abs(p[k]! - q[k]!);
    return d;
  };
  const keys = flip ? flip.times.length : tr!.times.length;
  const frames = flip ? Array.from(flip.frames) : Array.from({ length: keys }, (_, k) => frameAt(tr!, k));
  let step = 0;
  for (let k = 1; k < keys; k++) step = Math.max(step, far(frames[k - 1]!, frames[k]!));
  const seam = far(frames[keys - 1]!, frames[0]!);
  return seam <= step * 0.05 ? "closed" : seam <= step * 1.5 ? "cycle" : false;
}

/** The meshes a flip clip moves in a copy of its model: the morphed ones under the node of its name. */
function flipMeshes(obj: THREE.Object3D, flip: Flip): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  obj.traverse((o) => {
    if (o.userData.name !== flip.node) return;
    o.traverse((q) => {
      const m = q as THREE.Mesh;
      if (m.isMesh && m.morphTargetInfluences && !out.includes(m)) out.push(m);
    });
  });
  return out;
}

/** A flip clip's first key again after its last, as closeLoop does for a track. */
function closeFlip(f: Flip, step: number) {
  const keys = f.times.length;
  const times = new Float32Array(keys + 1);
  times.set(f.times);
  times[keys] = f.times[keys - 1]! + step;
  const frames = new Uint16Array(keys + 1);
  frames.set(f.frames);
  frames[keys] = f.frames[0]!;
  f.times = times;
  f.frames = frames;
}

/**
 * A flip clip at a time, written into its meshes' weights at a strength: the frame of the key before and the one
 * after, by how far the time is between them (what three's mixer made of the export's weights track, level3d.ts
 * FLIPS). `touched` notes the weights written, to clear them before the next frame's.
 */
function flipPose(meshes: readonly THREE.Mesh[], f: Flip, time: number, weight: number, touched?: number[]) {
  const t = f.times;
  const last = t.length - 1;
  if (last < 0) return;
  let k = 0;
  if (time >= t[last]!) k = last;
  else {
    let lo = 0;
    let hi = last;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (t[mid]! <= time) lo = mid;
      else hi = mid;
    }
    k = lo;
  }
  const next = Math.min(last, k + 1);
  const span = t[next]! - t[k]!;
  const part = span > 0 ? Math.min(1, Math.max(0, (time - t[k]!) / span)) : 0;
  const a = f.frames[k]!;
  const b = f.frames[next]!;
  for (const m of meshes) {
    const w = m.morphTargetInfluences!;
    if (a < w.length) (w[a]! += weight * (1 - part)), touched?.push(a);
    if (part > 0 && b < w.length) (w[b]! += weight * part), touched?.push(b);
  }
}

/** An actor whose clips are flip tables: its running actions' frames are written each frame (stepFlips). */
interface FlipActor {
  top: THREE.Object3D;
  acts: { act: THREE.AnimationAction; flip: Flip; meshes: THREE.Mesh[] }[];
  meshes: Set<THREE.Mesh>;
  touched: number[];
}

/** The first key again after the last, a frame later: the loop's seam blends as the frames between do. */
function closeLoop(tr: THREE.KeyframeTrack, step: number) {
  const keys = tr.times.length;
  const n = tr.values.length / keys;
  const times = new Float32Array(keys + 1);
  times.set(tr.times);
  times[keys] = tr.times[keys - 1]! + step;
  const values = new Float32Array((keys + 1) * n);
  values.set(tr.values);
  values.set(tr.values.subarray(0, n), keys * n);
  tr.times = times;
  tr.values = values;
}
/** A walk's start and stop steps by its loop (z_anims.tcl's animsets: walk_start, walk_stop), and the route's length (tiles)
 * from which a walk has them (the engine: 96 sub-cell units, 12 world units, else one plain stretch). */
const WALK_ENDS: Record<string, [string, string]> = {
  gehen_loop: ["gehen_start", "gehen_end"],
  gehen_streiken_loop: ["gehen_streiken_start", "gehen_streiken_end"],
  laufen_schnell_loop: ["laufen_schnell_start", "laufen_schnell_end"],
  gehen_muede_loop: ["gehen_muede_start", "gehen_muede_end"],
};
const WALK_LONG = 12;
/**
 * When the fog last changed, standing in for comparing the whole array (the whole map's width is tens of thousands of
 * tiles a frame): the rules change it on their fog ticks (fog.ts: every FOG.every ticks), and when a story's fog remover
 * is put up between two (fog.ts fogRemover lifts at once: the scene it is for holds the clock, no fog tick comes).
 */
const fogStamp = (s: State) => `${Math.floor(s.tick / FOG.every)}:${s.players.length}:${s.w * s.h}:${s.story.fog?.length ?? 0}`;

/** The convex hull of points (monotone chain), counter-clockwise. */
function convexHull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: [number, number][] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** What the pointer picked (pickAt): its kind and id (a story person's by its key), whether the point is on its drawn
 * outline or only in the glow's band round it, its outline's area on the screen, and how far from the eye it is drawn there. */
export type Picked = { kind: "gnome" | "creature" | "person" | "item" | "building" | "mushroom" | "barrel" | "boulder" | "switch" | "door"; id: number; key: string; inside: boolean; area: number; depth: number };

/** How far a point is outside a convex hull (counter-clockwise), in its units; 0 or less inside. */
function hullDistance(hull: [number, number][], x: number, y: number): number {
  let inside = true;
  let best = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const [ax, ay] = hull[i];
    const [bx, by] = hull[(i + 1) % hull.length];
    const ex = bx - ax, ey = by - ay;
    if (ex * (y - ay) - ey * (x - ax) < 0) inside = false;
    const l = ex * ex + ey * ey || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / l));
    best = Math.min(best, Math.hypot(x - ax - t * ex, y - ay - t * ey));
  }
  return inside ? 0 : best;
}

/** A polygon's area. */
function hullArea(hull: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < hull.length; i++) {
    const [ax, ay] = hull[i];
    const [bx, by] = hull[(i + 1) % hull.length];
    a += ax * by - bx * ay;
  }
  return Math.abs(a) / 2;
}

/** More morph targets than this and a mesh is morphed on the CPU (cpuMorph). Three's shader keeps a float uniform per
 * target and loops over all of them: the gnomes' 1708 frames (1beca0c's 60 more clips) passed what a phone's GPU links,
 * the shader failed and the gnomes vanished, only their hats and contour left (the owner 11-09 07:49). The trolls' 354 still
 * worked; 256 keeps every big one off the GPU's limits. */
type CpuMorph = { base: Float32Array; targets: THREE.BufferAttribute[] | null; /** Its frames in one buffer (level3d.ts Packed), where it has more than GPU_MORPHS. */ packed: Packed | null; relative: boolean; key: string; smooth: Smooth | null; nbase: Float32Array | null; frames: FrameNormals | null };

/**
 * A morphed mesh's normals, made again from its shape each frame and smooth across its seams. The export keeps only
 * its first frame's normals (the 3db has a normal per vertex per frame, 256 directions, db3.py) and the gnomes' are
 * split at every edge (copies of one point about 90° apart): the light broke at each face and did not follow a moving
 * body (2026-11-16 23:53: "3d models feel more blocky than in original", "esp diggles elf hamsters").
 * `group`: each vertex's point (copies at one place, a texture seam, share one); `tris`: the triangles' corners.
 */
type Smooth = { group: Int32Array; points: number; tris: Uint32Array | Uint16Array | Int32Array; flip: Int8Array; acc: Float32Array };

function smoothOf(g: THREE.BufferGeometry): Smooth | null {
  let pos = g.attributes.position as THREE.BufferAttribute | undefined;
  const nrm = g.attributes.normal as THREE.BufferAttribute | undefined;
  if (!pos || !nrm) return null;
  // A shape that grows out of a point (a clip's frames of another vertex count, as the caterpillar's crawl: db3.py
  // --flip) has every vertex at one place in its base: its points and faces are read from its first frame. Read from
  // the base, all its copies were one point, the crawl's middle frames were lit as one flat colour and the caterpillar
  // went light and dark as it crawled (2026-11-17).
  const t0 = (g.morphAttributes.position as THREE.BufferAttribute[] | undefined)?.[0];
  if (t0 && t0.count === pos.count) {
    let spread = 0;
    for (let i = 1; i < pos.count && !spread; i++) spread = Math.abs(pos.getX(i) - pos.getX(0)) + Math.abs(pos.getY(i) - pos.getY(0)) + Math.abs(pos.getZ(i) - pos.getZ(0));
    if (spread < 1e-6) {
      const own = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
      for (let i = 0; i < pos.count; i++) {
        const [bx, by, bz] = g.morphTargetsRelative ? [pos.getX(i), pos.getY(i), pos.getZ(i)] : [0, 0, 0];
        own.setXYZ(i, bx + t0.getX(i), by + t0.getY(i), bz + t0.getZ(i));
      }
      pos = own;
    }
  }
  const n = pos.count;
  const group = new Int32Array(n);
  // Copies at one place share a point unless their own normals face apart (a double-sided cloth's two layers: summed,
  // they cancel and the cloth went black).
  const at = new Map<string, number[]>();
  const first: number[] = [];
  for (let i = 0; i < n; i++) {
    const k: string = `${Math.round(pos.getX(i) * 1000)},${Math.round(pos.getY(i) * 1000)},${Math.round(pos.getZ(i) * 1000)}`;
    const here: number[] = at.get(k) ?? [];
    if (!here.length) at.set(k, here);
    let p = -1;
    for (const q of here) {
      const v = first[q];
      if (nrm.getX(v) * nrm.getX(i) + nrm.getY(v) * nrm.getY(i) + nrm.getZ(v) * nrm.getZ(i) > -0.5) {
        p = q;
        break;
      }
    }
    if (p < 0) (p = first.length), first.push(i), here.push(p);
    group[i] = p;
  }
  const tris = g.index ? (g.index.array as Uint32Array | Uint16Array) : Int32Array.from({ length: n }, (_, i) => i);
  // Each face's way out, as its own normals have it in the first frame (the windings are not all alike).
  const flip = new Int8Array(Math.floor(tris.length / 3));
  for (let t = 0; t + 2 < tris.length; t += 3) {
    const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]];
    const ux = pos.getX(b) - pos.getX(a), uy = pos.getY(b) - pos.getY(a), uz = pos.getZ(b) - pos.getZ(a);
    const vx = pos.getX(c) - pos.getX(a), vy = pos.getY(c) - pos.getY(a), vz = pos.getZ(c) - pos.getZ(a);
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    let d = 0;
    for (const v of [a, b, c]) d += fx * nrm.getX(v) + fy * nrm.getY(v) + fz * nrm.getZ(v);
    flip[t / 3] = d < 0 ? -1 : 1;
  }
  return { group, points: first.length, tris, flip, acc: new Float32Array(first.length * 3) };
}

/**
 * A still model's normals made smooth once (the hats: the exporter writes each face its own normal, and in the sun a
 * red cap showed every facet, the owner 2026-11-17 "still blocky in direct sunlight"), as the gnomes' bodies are each frame.
 */
/** A model held at its clip's last frame (its morph weights there), never played. */
function poseAtEnd(root: THREE.Object3D, clip: THREE.AnimationClip) {
  for (const t of clip.tracks) {
    const m = /^(.*)\.morphTargetInfluences$/.exec(t.name);
    root.getObjectByName(m?.[1] ?? "")?.traverse((o) => {
      const w = (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).morphTargetInfluences : undefined;
      if (!w?.length) return;
      for (let i = 0, at = t.values.length - w.length; i < w.length; i++) w[i] = t.values[at + i] ?? 0;
    });
  }
}

function smoothStatic<T extends { scene: THREE.Object3D } | null>(g: T): T {
  g?.scene.traverse((o) => {
    const geo = (o as THREE.Mesh).isMesh ? ((o as THREE.Mesh).geometry as THREE.BufferGeometry) : null;
    if (!geo || geo.userData.smooth || geo.userData.packed || geo.morphAttributes.position?.length) return;
    geo.userData.smooth = true;
    const sm = smoothOf(geo);
    const nrm = geo.attributes.normal as THREE.BufferAttribute | undefined;
    if (sm && nrm) (smoothNormals(sm, geo.attributes.position.array as Float32Array, nrm.array as Float32Array), (nrm.needsUpdate = true));
  });
  return g;
}

/** The normals of `p` (positions) into `out`: each point's faces' normals summed (weighted by their area), unit. */
function smoothNormals(sm: Smooth, p: Float32Array, out: Float32Array) {
  const { group, tris, flip, acc } = sm;
  acc.fill(0);
  for (let t = 0; t + 2 < tris.length; t += 3) {
    const a = tris[t] * 3, b = tris[t + 1] * 3, c = tris[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const f = flip[t / 3];
    const nx = (uy * vz - uz * vy) * f, ny = (uz * vx - ux * vz) * f, nz = (ux * vy - uy * vx) * f;
    for (const v of [tris[t], tris[t + 1], tris[t + 2]]) {
      const q = group[v] * 3;
      acc[q] += nx;
      acc[q + 1] += ny;
      acc[q + 2] += nz;
    }
  }
  for (let i = 0; i < group.length; i++) {
    const q = group[i] * 3;
    const l = Math.hypot(acc[q], acc[q + 1], acc[q + 2]) || 1;
    out[i * 3] = acc[q] / l;
    out[i * 3 + 1] = acc[q + 1] / l;
    out[i * 3 + 2] = acc[q + 2] / l;
  }
}

/** Moves a heavy morph mesh to the CPU: its own position buffer (the rest of the geometry shared), its bounds over all
 * frames kept for culling and picking, the targets out of the shader. Its morphTargetInfluences stay, the mixer still
 * writes them; morphOnCpu turns them into positions every frame. */
function cpuMorph(mesh: THREE.Mesh, always = false): CpuMorph | null {
  const g = mesh.geometry;
  const packed = (g.userData.packed as Packed | undefined) ?? null;
  const targets = packed ? null : ((g.morphAttributes.position as THREE.BufferAttribute[] | undefined) ?? null);
  // (`always`: a creature's or the elf's, few frames, on the CPU too for its normals.)
  if (!mesh.morphTargetInfluences || (!packed && (!targets || (!always && targets.length <= GPU_MORPHS) || targets.length < 2))) return null;
  if (!g.boundingSphere) g.computeBoundingSphere();
  if (!g.boundingBox) g.computeBoundingBox();
  const own = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(g.attributes)) own.setAttribute(k, k === "position" || k === "normal" ? (a as THREE.BufferAttribute).clone() : a);
  own.setIndex(g.index);
  for (const gr of g.groups) own.addGroup(gr.start, gr.count, gr.materialIndex);
  own.boundingSphere = g.boundingSphere!.clone();
  own.boundingBox = g.boundingBox!.clone();
  mesh.geometry = own;
  const base = new Float32Array((g.attributes.position as THREE.BufferAttribute).array);
  // Each frame's own normals where the file has them (level3d.ts frameNormals), blended as the positions are; made
  // again from the shape (smoothOf) only for a file exported without them.
  const frames = (g.userData.frameNormals as FrameNormals | undefined) ?? null;
  const nrm = g.attributes.normal as THREE.BufferAttribute | undefined;
  const hasN = !!nrm && !!frames;
  return { base, targets, packed, relative: g.morphTargetsRelative, key: "", smooth: hasN ? null : smoothOf(g), nbase: hasN ? new Float32Array(nrm!.array) : null, frames: hasN ? frames : null };
}

/**
 * A shadow's look: the thing itself seen through, its own textures (their cut-outs too: a tent's cloth, a plant's
 * leaves) under one tint.
 */
function seeThrough(mesh: THREE.Mesh, mats: THREE.MeshBasicMaterial[]) {
  const one = (m: THREE.Material) => {
    const o = m as THREE.MeshStandardMaterial;
    // The cut-out's threshold is met by the texture's alpha times the shadow's own 0.45: scaled with it, or a model with
    // a cut-out material (the box: threshold 0.5) would not be drawn at all.
    const g = new THREE.MeshBasicMaterial({ color: 0xffffff, map: o.map ?? null, transparent: true, opacity: 0.45, alphaTest: (o.alphaTest || (o.transparent ? 0.3 : 0)) * 0.45, side: o.side, depthWrite: false, clippingPlanes: o.clippingPlanes ?? undefined });
    mats.push(g);
    return g;
  };
  mesh.material = Array.isArray(mesh.material) ? mesh.material.map(one) : one(mesh.material);
}

/** A farm's animal on its way about the farm: where it is and goes (world x), its rest, the farm's ends, its facing. */
interface Roam {
  x: number;
  to: number;
  rest: number;
  lo: number;
  hi: number;
  face: number;
}

/** A torch's flame: where its embers start over the torch's foot (tiles), how many a second, and how near the
 *  picture's middle a torch must be to burn (the particles are shared by the whole scene). */
// The original's place (emitter.tcl Misc_Light: `class_particle 2 {0 -0.1 0.2}`): a tenth of a tile over the torch's
// own point, which is its head (licht.3db fackel hangs below its origin: -0.43 to 0.06), and 0.2 before it in the
// engine's depth, which draws at half. It stood at 0.42 up: a gap between the holder and its flame, and over a low
// cave's back wall the flame burnt on the rock above it (2026-11-22 "flame detached from the torch model").
const TORCH_FLAME = { up: 0.1, front: 0.1, fps: 12, near: 22, tight: 0.3 };

/** The alien plant's eight nozzles (pflanzen.tcl particle_vecs / particle_rots: x, z of the place, x, z of the way). */
const PLANT_SPRAY: [number, number, number, number][] = [[0, -0.3, 0, 0.2], [0.15, 0, 0.1, 0], [0, 0.3, 0, -0.2], [-0.15, 0, 0.1, 0], [0.1, -0.21, -0.07, 0.14], [0.1, 0.21, -0.07, -0.14], [-0.1, 0.21, 0.07, -0.14], [-0.1, -0.21, 0.07, 0.14]];

/** The most puffs a sulphur source keeps alive, by its class's letter (emitter.tcl class_particle's count). */
const VENT: Record<string, number> = { a: 8, b: 10, c: 50 };

/** How far a torch keeps from the rock beside it, in tiles (its flame and holder are about half a tile wide). */
const TORCH_CLEAR = 0.6;
/** What a torch covers round its foot, in tiles: half its width, and from its foot (0.2 over the floor tile's foot point
 *  y, as it hangs 0.7 up) to its flame, kept inside its own tile row (the row over it may be rock). */
const TORCH_SIZE = { half: 0.2, foot: 0.45, head: 0.95 };

export class JungleScene {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  // A long lens from further off, as the original's camera: little parallax between the rock's face and the gnomes.
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 900);
  private clock = new THREE.Clock();
  private files: Files;
  private classes: Record<string, { model: string; clip: string }> = {};
  private models = new Map<string, GLTF | null>();
  /** The meshes morphed on the CPU (cpuMorph), rewritten before each render. */
  private cpuMorphed = new Map<THREE.Mesh, CpuMorph>();
  /** The actors whose clips are flip tables (level3d.ts FLIPS), their weights written before each render. */
  private flipActors = new Set<FlipActor>();
  private scenery: Scenery | null = null;
  private terrain: Terrain | null = null;
  /** The stand-in rock when there are no files. */
  private boxes: THREE.InstancedMesh | null = null;
  private tileKey = "";
  // The original's dig marks (DigMark: the planned tunnels green, caves steel-blue) and the dig tool's brush.
  private marks = new DigMarkLayer(0.03, 2);
  private brush = new DigMarkLayer(0.06, 3);
  private ghost: THREE.Mesh;
  /** The placement ghosts by kind (null: no model), and the one showing. */
  private ghosts = new Map<string, THREE.Object3D | null>();
  private placed: THREE.Object3D | null = null;
  /** What a site waiting for its box is drawn with. */
  private gnomes = new Map<number, GnomeActor>();
  /** Each built building's owner's flag, and the flags' pictures by colour. */
  private flags = new Map<number, THREE.Group>();
  private flagModel: Promise<GLTF | null> | null = null;
  /** Hat models by file, loaded when first worn. */
  private hats = new Map<string, GLTF | null>();
  private things = new Map<number, Actor & { kind: string }>();
  /** Creatures, and for a little while the ones just killed (playing their death). */
  private creatures = new Map<number, Actor & { kind: string; gone: number }>();
  /** The story's own people (state.story.actors: the hermit), by where they stand. */
  private people = new Map<string, GnomeActor>();
  private s: State | null = null;
  /** The shine round what is selected or under the pointer (the manual: white a gnome, red an enemy to attack, blue
   * an item to pick up, green a facility to assign to): a soft halo behind each, as the original's glow. */
  /** The seat whose fog is drawn, and the fog's veil over the level: one texel per tile (fog.ts). */
  seat = 0;
  private fog: { mesh: THREE.Mesh; tex: THREE.DataTexture; data: Uint8Array; key: string; black: Uint8Array } | null = null;
  /** The black veil's texels a tile (each way). */
  private static readonly FOG_SUB = 3;
  private ray = new THREE.Raycaster();
  /** The point the camera looks at (world units: x right, y up) and its distance. */
  /** Where the camera looks, how far back it stands, and its angle (the original's Ctrl + move: yaw turns it round the
   * spot, pitch looks down from above or up from below; 0, 0 is straight on). */
  readonly look = { x: 20, y: -8, dist: ZOOM.start, yaw: 0, pitch: 0 };
  static readonly ZOOM = ZOOM;
  /** The original looks down on the floor at 0.25 rad (DigglesCameraController Dx), at the depth 14 (AtHeight). */
  static readonly TILT = 0.25;
  /** How far from where a scene's camera looks a thing it brings on stage may be for an upright picture to go over to it, tiles (showPlace). */
  static readonly NEAR = 4;
  /** How far a place the script points at may be for an upright picture to go over to it (showPlace), tiles. */
  static readonly SHOWN = 12;
  static readonly AT_DEPTH = 14;
  /** How far the view angle turns either way (radians). */
  static readonly ANGLE = { yaw: 0.6, pitchUp: 0.5, pitchDown: 0.25 };
  /** Where a screen point (0..1) meets the actors' plane, in tiles (fractional, not clamped to the map). */
  private tileAtFrac(fx: number, fy: number): [number, number] | null {
    const p = this.pointAt(fx, fy, Z.gnome);
    return p ? [p.x - this.ox, -p.y - this.oy] : null;
  }
  /** The tiles the camera sees at the actors' depth: [x0, y0, x1, y1] in tiles (fractional), or null. */
  viewRect(): [number, number, number, number] | null {
    const a = this.tileAtFrac(0, 0);
    const b = this.tileAtFrac(1, 1);
    return a && b ? [a[0], a[1], b[0], b[1]] : null;
  }
  /** A tile's middle in world units (for the camera to look at). */
  tileCentre(x: number, y: number): [number, number] {
    return [this.ox + x + 0.5, -(this.oy + y + 0.5)];
  }
  /** Where the camera looks, in tiles (fractional). */
  focusTile(): [number, number] {
    return [this.look.x - this.ox, -this.look.y - this.oy];
  }
  /** Turns the view angle by this much (clamped). */
  turn(dyaw: number, dpitch: number) {
    const A = JungleScene.ANGLE;
    this.look.yaw = Math.max(-A.yaw, Math.min(A.yaw, this.look.yaw + dyaw));
    this.look.pitch = Math.max(-A.pitchDown, Math.min(A.pitchUp, this.look.pitch + dpitch));
  }
  private ox = 0;
  private oy = 0;

  constructor(canvas: HTMLCanvasElement, files: Files) {
    // For agents probing the picture (scripts in the browser): the scene, by a name no game code reads.
    (globalThis as { __digScene?: unknown }).__digScene = this;
    this.files = files;
    this.particles = new Particles(this.scene, files, (name) => this.odd("file", `no particle atlas ${name}: its particles are dots`, new THREE.Vector3(this.look.x, this.look.y, 0), `file:${name}`));
    this.scene.add(this.fx.mesh);
    this.shadows = new Shadows(files);
    this.scene.add(this.shadows.mesh);
    // The canvas itself is smoothed only where the last passes are missing: with them the scene is drawn into its own
    // smoothed picture (post.ts) and the canvas takes one full-screen quad, where a second smoothing only costs.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.post, preserveDrawingBuffer: false });
    // A ladder taller than its shaft is cut off at the shaft's top (ladderCut).
    this.renderer.localClippingEnabled = true;
    // For the page's telemetry: what the renderer holds (textures, geometries, the last frame's draw calls).
    (globalThis as { __renderInfo?: () => Record<string, unknown> }).__renderInfo = () => ({ textures: this.renderer.info.memory.textures, geometries: this.renderer.info.memory.geometries, calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, programs: this.renderer.info.programs?.length ?? 0, ...texSizes(this.scene) });
    // A phone short of memory draws at 1.5 pixels a point, not 2 (or its own 3): the drawing buffers with their
    // antialiasing are ~45 MB at 2 on a sideways iPhone 13, ~25 MB at 1.5 (a player's tab was killed, 2026-11-14).
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, lowMemory() ? 1.5 : 2));
    this.scene.background = new THREE.Color(0x8fb0d0);
    this.scene.add(new THREE.HemisphereLight(0xfff4e0, 0x303040, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(20, 40, 50);
    this.scene.add(sun);
    // The plans and the brush as the original draws them (digmark.ts).
    this.scene.add(this.marks.mesh, this.brush.mesh);
    this.ghost = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x80ff80, transparent: true, opacity: 0.3, depthTest: false }));
    this.ghost.visible = false;
    this.ghost.renderOrder = 3;
    this.scene.add(this.ghost);
  }

  /** Loads the level's look and the models the live things need; the first state says which level. */
  /** The meadow's backdrop (panorama.ts) from Texture/Misc/Panorama_layer_0..6, kept as ground/panorama/. */
  private panorama: Panorama | null = null;
  private async loadPanorama(s: State) {
    const texs = await Promise.all(
      [0, 1, 2, 3, 4, 5, 6].map(async (i) => {
        const bytes = await this.files(`ground/panorama/layer_${i}.png`).catch(() => null);
        if (!bytes) return null;
        const t = new THREE.Texture(await createImageBitmap(new Blob([bytes as BlobPart], { type: "image/png" })));
        // The layers are drawn raw by their own shader; the carpet through the usual material.
        if (i === 6) t.colorSpace = THREE.SRGBColorSpace;
        t.needsUpdate = true;
        return t;
      }),
    );
    if (texs.every((t) => !t)) return;
    // The ground line: the commonest first solid row over the start's columns (a shaft dug from the meadow doesn't
    // move it). Not under the first gnome: a game reloaded with it down a shaft put the carpet underground and the
    // trees floated over nothing (2026-11-10 21:43).
    const start = s.level.stamps?.find((t) => t.name === "urw_unq_start");
    const xa = start ? Math.max(0, start.x - s.level.x0) : 0;
    const xb = start ? Math.min(s.w, xa + (start.w ?? 60)) : s.w;
    const votes = new Map<number, number>();
    for (let x = xa; x < xb; x++) {
      let r = 0;
      while (r < s.h && s.tiles[r * s.w + x] === TILE.OPEN) r++;
      if (r > 0 && r < s.h) votes.set(r, (votes.get(r) ?? 0) + 1);
    }
    let row = 0;
    let best = 0;
    for (const [r, n] of votes) if (n > best) (best = n), (row = r);
    // Half a row under the meadow's floor (BACKDROP_PARALLAX_RE §5.1: the port's ground line lands the carpet half a
    // row under the floor face): level with it the two fought for the same pixels and the seam flickered as the
    // camera moved (the owner 11-08 21:02).
    this.panorama = new Panorama(texs, this.oy + row + 0.5, this.ox, this.ox + s.w);
    this.scene.add(this.panorama.group);
  }

  async load(s: State): Promise<void> {
    // (A game that opens in a wiped map, a save from the end, is drawn as that map at once.)
    this.era = s.level.era ?? 0;
    // A file level's tiles are the blocks' corners, half a block left of and above the blocks (level.ts nodeGrid).
    const half = s.level.source === "files" ? 0.5 : 0;
    this.ox = s.level.x0 - half;
    this.oy = s.level.y0 - half;
    [this.classes, this.exported] = await Promise.all([classModels(this.files), exportedModels(this.files)]);
    // The creatures' models only of those living here now: one that comes later (a grown cave's, the lava world's
    // Fenris, 37 MB of clips) is fetched when it comes (syncCreatures), never by every game at its start.
    const wanted = new Set(["mann.glb", "frau.glb", "kiste_offen.glb", ...LADDER_MODELS, ...TENTS, ...["Pilz", "Pilzhut", "Pilzstamm", "Stein", "Grillpilz", "Leiter", "Keule", "Steinschleuder", "Grillhamster", "Kiste", ...new Set(s.creatures.map((c) => c.kind)), ...Object.keys(BUILDINGS)].map((c) => this.classes[c]?.model).filter((m): m is string => !!m)]);
    // Each model tried a few times, and one still missing tried again in the background: a fetch that fails while the
    // server restarts (its gate answers for a moment) left that object a stand-in for the whole game (the owner 11-08 18:07,
    // "I keep getting stand-ins"). Without the owner's files (no model table) there is nothing to wait for.
    const tries = Object.keys(this.classes).length ? 3 : 1;
    const missing = new Set<string>();
    // (A new world, the end's: the models already here stay.)
    await Promise.all(
      [...wanted].filter((m) => !this.models.get(m)).map(async (m) => {
        for (let k = 0; k < tries; k++) {
          const g = await gltf(this.files, "models/" + m);
          if (g) return void this.models.set(m, g);
          if (k + 1 < tries) await new Promise((r) => setTimeout(r, 300 * 2 ** k));
        }
        if (tries > 1) (missing.add(m), console.warn(`model not loaded: models/${m}`));
      }),
    );
    if (missing.size) void this.lateModels(missing);
    if (s.level.source === "files") {
      // The level as it was before any digging (a save may already have tunnels): the files say.
      this.scenery = await loadScenery(this.files, s.level, [START]).catch(() => null);
      this.grownRows = s.h;
      this.grownStamps = s.level.stamps?.length ?? 0;
    }
    if (this.scenery) {
      this.terrain = this.scenery.terrain;
      this.scene.add(this.terrain.group, this.scenery.props);
      // Redraw from the terrain at the next update (the stand-ins and their back wall go then).
      this.tileKey = "";
      void this.loadPanorama(s);
    } else this.scene.background = new THREE.Color(0x6a8fb8);
    // Start over the colony (a skirmish's at its campfire: GameObserver SetStartView, else one of its gnomes); nobody
    // of it there yet, the Introduction's opening: its first picture (startseqs.tcl set_view, prologue.ts).
    const fire = s.versus ? s.buildings.find((b) => b.owner === this.seat && b.kind === "Feuerstelle" && b.built) : undefined;
    const g = s.gnomes.find((x) => x.owner === this.seat) ?? s.gnomes[0];
    if (fire) {
      const [x, y] = this.spot(s, fire.y * s.w + fire.x + Math.floor(fire.w / 2), 0.5);
      Object.assign(this.look, { x, y: y + 1 });
    } else if (g) {
      const [x, y] = this.spot(s, g.at, g.dx);
      Object.assign(this.look, { x, y: y + 1 });
    } else if (s.prologue) this.viewTo(s.prologue.view, undefined, false);
    // (The opening's people are its whole show, its scenes one after the other: their models fetched from the start,
    // not as each scene begins: the king in bed's, Fenris's for the first, Odin's for the second.)
    if (s.prologue)
      for (const p of s.story.actors ?? []) {
        const m = this.personModel(s, p);
        if (m) void this.modelOf(m).catch(() => null);
      }
  }

  /** Models that didn't come at the start, tried again now and then; one that comes replaces its stand-ins. */
  private async lateModels(missing: Set<string>) {
    for (let k = 0; k < 8 && missing.size; k++) {
      await new Promise((r) => setTimeout(r, 4000 * (k + 1)));
      let got = false;
      for (const m of [...missing]) {
        const g = await gltf(this.files, "models/" + m);
        if (g) (this.models.set(m, g), missing.delete(m), (got = true));
      }
      if (got) this.dropStandIns();
    }
  }

  /** Forgets every actor drawn as a stand-in: the next update makes it again, with its model if there is one now. */
  private dropStandIns() {
    for (const map of [this.things, this.creatures, this.gnomes] as Map<number, Actor>[])
      for (const [id, a] of map)
        if (a.root.userData.standIn) (this.scene.remove(a.root), map.delete(id));
    if (this.s) this.update(this.s);
  }

  /** World coordinates of a point on a tile's floor (dx across it). */
  /** The middle of a shaft's open row through tile i (level x), when it is a shaft there: 1 to 3 tiles wide. */
  private shaftMid(s: State, i: number): number | null {
    const x = i % s.w;
    const row = i - x;
    let l = x;
    let r = x;
    while (l > 0 && x - l < 3 && s.tiles[row + l - 1] === TILE.OPEN) l--;
    while (r < s.w - 1 && r - x < 3 && s.tiles[row + r + 1] === TILE.OPEN) r++;
    if (r - l + 1 > 3 || (l > 0 && s.tiles[row + l - 1] === TILE.OPEN) || (r < s.w - 1 && s.tiles[row + r + 1] === TILE.OPEN)) return null;
    return (l + r + 1) / 2;
  }

  /**
   * Where across the map a torch hangs: within half a tile of where the gnome stood, never snapped to a shaft's or a
   * tunnel's middle (the original: the gnome's x + random -0.5..0.5, only the depth is snapped; docs/engine-re.md
   * "Torch x"; The owner 2026-11-13 16:28 "then we don't need to, but yours were overlapping with walls"). The rules keep
   * only the tile, so the offset is the tile's own, always the same; and it stays `TORCH_CLEAR` off the rock on both
   * sides of its row's open run, so no torch hangs in a wall.
   */
  private torchX(s: State, t: number): number {
    const x = t % s.w;
    const row = t - x;
    let a = x;
    let b = x;
    while (a > 0 && x - a < 3 && openTile(s, row + a - 1)) a--;
    while (b < s.w - 1 && b - x < 3 && openTile(s, row + b + 1)) b++;
    const h = Math.sin(t * 12.9898) * 43758.5453;
    const want = x + 0.5 + (h - Math.floor(h) - 0.5);
    const lo = a + TORCH_CLEAR;
    const hi = b + 1 - TORCH_CLEAR;
    return lo > hi ? (a + b + 1) / 2 : Math.min(hi, Math.max(lo, want));
  }
  /**
   * The depth a torch hangs at with its foot at (x, y): just before the rock over all it covers (its holder and flame,
   * about 0.4 across and from the foot 0.7 below its middle to its head), never in a step of a cave's wall.
   */
  private torchZ(x: number, y: number): number {
    const back = this.terrain?.backOver(x - TORCH_SIZE.half, x + TORCH_SIZE.half, y + TORCH_SIZE.foot, y + TORCH_SIZE.head);
    return (back ?? Z.gnome - 1) + 0.05;
  }
  private spot(s: State, i: number, dx = 0.5): [number, number] {
    return [this.ox + (i % s.w) + dx, -(this.oy + surface(s, i))];
  }

  resize(width: number, height: number) {
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  /** When the last tick arrived and how long ticks last now (ms). */
  private tickAt = 0;
  private tickMs = 100;
  /** How far into the current tick the picture is (0..1): the original's blend factor t. */
  private tickT() {
    return Math.min(1, Math.max(0, (performance.now() - this.tickAt) / this.tickMs));
  }

  /** The tiles as last drawn (to see which were dug since). */
  private lastTiles: number[] | null = null;
  private tilesSeen: number[] | null = null;
  private deepSeen: State["deep"] | null = null;
  private depthSeen: State["depth"] | null = null;
  /** The cave tiles' levels as last drawn (deep 0, half-dug 7 or 3), to see which back walls moved. */
  private lastDepth: Map<number, number> | undefined;
  private lastDepthKey = "";
  /** The world drawn so far of a growing level: its rows and the stamps in it (the rules' s.h, s.level.stamps). */
  private grownRows = 0;
  private grownStamps = 0;
  private drawnDressed = 0;
  /** The scenery grew (new templates' deco): what is dug there already is taken from it at the next look. */
  private sweepDeco = false;
  private swept: unknown = null;
  private growing: Promise<void> = Promise.resolve();

  /** The world grew in the rules (grow.ts): the new rows and the new templates drawn, one after another. */
  private syncGrowth(s: State) {
    const stamps = s.level.stamps ?? [];
    // The dug tunnels dressed since (the rules' dress.ts): their beams, boards and moss.
    const dressed = s.level.dressed ?? [];
    if (this.scenery && dressed.length > this.drawnDressed) {
      const sc = this.scenery;
      for (const st of dressed.slice(this.drawnDressed)) this.growing = this.growing.then(() => sc.dress(st)).then(() => void ((this.sweepDeco = true), (this.tileKey = ""))).catch(() => {});
      this.drawnDressed = dressed.length;
    }
    if (!this.scenery || (s.h <= this.grownRows && stamps.length <= this.grownStamps)) return;
    const h = s.h;
    const todo = stamps.slice(this.grownStamps);
    this.grownRows = h;
    this.grownStamps = stamps.length;
    const sc = this.scenery;
    for (const st of todo.length ? todo : [null]) {
      // The tiles a piece makes, as its own (the catalog's: open or not, before any digging); a transparent one keeps
      // what was there.
      const p = st && s.catalog?.pieces.find((x) => x.n === st.name);
      const tiles = p ? unpackTiles(p.t) : null;
      const open = (x: number, y: number) => {
        if (!st || !p || !tiles) return null;
        const t = tiles[(y - st.y) * p.w + (x - st.x)];
        return t ? t.tile === TILE.OPEN : null;
      };
      this.growing = this.growing.then(() => sc.grow(h, st, open)).then(() => void ((this.sweepDeco = true), (this.tileKey = ""))).catch(() => {});
    }
  }

  /** Which wiped map is drawn (the end's reset_map, finale.ts: 1 the giant elf's castle, 2 Valhalla; 0 none), and
   * while the new one's look is still loading. */
  private era = 0;
  private worldLoading = false;
  /** Whether a new world is being built (newWorld) and can't be shown yet. */
  get building(): boolean {
    return this.worldLoading;
  }
  /** Told as a new world begins to be built and when it is (newWorld): the view holds the clock and shows the original's
   * loading screen meanwhile (index.ts worldBuilt). */
  onWorld?: (building: boolean) => void;

  /**
   * The map wiped and another stamped over it (the end's reset_map, finale.ts; the Introduction's opening over, its
   * lessons on the surface: prologue.ts): the old world's look taken down (its terrain, scenery, backdrop, fog, light,
   * water) and the new one built as a game's start is. The things in it go by the state as ever: the old ones' ids are
   * gone from it.
   */
  private newWorld(s: State) {
    this.era = s.level.era ?? 0;
    const sc = this.scenery;
    if (sc) {
      this.scene.remove(sc.terrain.group, sc.props);
      // (The terrain's meshes are its own; the scenery's models share theirs with the loaded models.)
      sc.terrain.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    }
    this.scenery = null;
    this.terrain = null;
    if (this.panorama) this.scene.remove(this.panorama.group), (this.panorama = null);
    if (this.boxes) this.scene.remove(this.boxes), this.boxes.dispose(), (this.boxes = null);
    const wall = this.scene.getObjectByName("backwall");
    if (wall) this.scene.remove(wall);
    if (this.fog) this.scene.remove(this.fog.mesh), this.fog.tex.dispose(), (this.fog = null);
    for (const m of FLUIDS) {
      const old = this.fluids[m];
      if (old) this.scene.remove(old.mesh), old.mesh.geometry.dispose(), delete this.fluids[m];
    }
    this.waterKey = "";
    this.fx.remove(() => true);
    this.crystalBeams = "";
    // (What the scenes left on the last world's things: its keys name other things here.)
    this.sceneSources.clear();
    this.sceneLights.clear();
    this.lit = null;
    this.lightKey = "";
    this.tileKey = "";
    this.lastTiles = this.tilesSeen = null;
    this.deepSeen = this.depthSeen = null;
    this.lastDepth = undefined;
    this.lastDepthKey = "";
    this.grownRows = this.grownStamps = this.drawnDressed = 0;
    this.sweepDeco = false;
    this.swept = null;
    this.growing = Promise.resolve();
    this.terrainBuilt = false;
    this.sceneFlamesOf = this.sceneCastersOf = -1;
    if (this.plainSky) this.scene.background = this.plainSky;
    this.zoneNow = null;
    // The old world's things taken down at once (no death clips, no fades: the map is wiped under them); the syncs
    // make the new world's from the state. The colony's gnomes keep their actors.
    const drop = (o: THREE.Object3D | null | undefined) => void (o && this.scene.remove(o));
    for (const m of [this.things, this.creatures, this.switchActors, this.lavaActors, this.crystalActors, this.finaleActors] as Map<unknown, Actor>[]) {
      for (const a of m.values()) drop(a.root);
      m.clear();
    }
    this.drills.clear();
    for (const m of [this.boulders, this.barrels, this.torches, this.flags, this.skins] as Map<unknown, THREE.Object3D>[]) {
      for (const o of m.values()) drop(o);
      m.clear();
    }
    for (const l of this.lifts.values()) drop(l.cab.root), drop(l.drive?.root);
    this.lifts.clear();
    if (this.lore) for (const a of [this.lore.cart, ...this.lore.wagons, ...this.lore.signs]) drop(a?.root);
    this.lore = null;
    for (const a of this.pistons) drop(a.root);
    this.pistons = [];
    for (const f of this.fairies) drop(f);
    this.fairies = [];
    this.elfRay = "";
    this.skinSig = "";
    this.spiderFell.clear();
    this.walkFrom.clear();
    this.worldLoading = true;
    this.onWorld?.(true);
    void this.load(s)
      .catch(() => {})
      .then(() => {
        this.worldLoading = false;
        this.onWorld?.(false);
        // Nobody of the colony in it yet (the end's gate holds them until its scene): the camera on the story's place.
        const t = this.s?.story.triggers[0];
        if (this.s && !this.s.gnomes.some((g) => g.owner === this.seat) && t) {
          const [x, y] = this.spot(this.s, t.at, t.dx ?? 0.5);
          Object.assign(this.look, { x, y: y + 1 });
        }
        if (this.s) this.update(this.s);
      });
  }

  update(s: State) {
    if ((s.level.era ?? 0) !== this.era) this.newWorld(s);
    this.syncGrowth(s);
    // How long a tick lasts now (game speed, pauses): the time between the last ticks seen, for drawing between them.
    if (s.tick !== this.s?.tick) {
      const now = performance.now();
      if (this.s && s.tick === this.s.tick + 1) this.tickMs += (Math.min(1000, Math.max(20, now - this.tickAt)) - this.tickMs) * 0.3;
      this.tickAt = now;
    }
    if (s.tick !== this.s?.tick) this.shavings(s);
    this.s = s;
    // (A state comes as what changed, put onto the last one: tiles untouched are the same array as before, and
    // nothing of them is looked at again. Turning 200 000 tiles into a text ten times a second held a phone up.)
    const same = s.tiles === this.tilesSeen && s.deep === this.deepSeen && s.depth === this.depthSeen;
    this.tilesSeen = s.tiles;
    this.deepSeen = s.deep;
    this.depthSeen = s.depth;
    const depthKey = same ? this.lastDepthKey : (s.deep ?? []).join(",") + "|" + JSON.stringify(s.depth ?? {});
    const key = same ? this.tileKey : s.tiles.join("") + "|" + depthKey;
    if (key !== this.tileKey) {
      this.tileKey = key;
      // Rock dug since: the deco on it goes too (a grown window's new rows are no digging).
      if (this.scenery && this.lastTiles) {
        const dug: [number, number][] = [];
        for (let i = 0; i < Math.min(this.lastTiles.length, s.tiles.length); i++)
          if (s.tiles[i] === TILE.OPEN && this.lastTiles[i] !== TILE.OPEN) dug.push([(i % s.w) + s.level.x0, Math.floor(i / s.w) + s.level.y0]);
        // A cave's tile taken a level down: its back wall moved, what hung on it goes as well (2026-11-11 21:57).
        if (this.lastDepth !== undefined && depthKey !== this.lastDepthKey) {
          const was = this.lastDepth;
          const now = new Map<number, number>([...(s.deep ?? []).map((t) => [t, 0] as [number, number]), ...Object.entries(s.depth ?? {}).map(([k, v]) => [Number(k), v] as [number, number])]);
          for (const [t, l] of now) if (was.get(t) !== l) dug.push([(t % s.w) + s.level.x0, Math.floor(t / s.w) + s.level.y0]);
          this.lastDepth = now;
        }
        if (dug.length && dug.length < 64) this.scenery.dug(dug);
        // (Another game's state all at once: looked over as a game opened again, below.)
        else if (dug.length) this.sweepDeco = true;
      }
      // A game opened again (or the level grown, a tunnel dressed): the scenery is the templates' once more, so what
      // was dug before is taken from it again, quietly: every tile open now that the templates laid as rock, and
      // the players' caves' tiles dug deeper than a tunnel (2026-11-13: "cave: old supports still there").
      if (this.scenery && this.terrain && (this.swept !== this.scenery || this.sweepDeco)) {
        this.sweepDeco = false;
        this.swept = this.scenery;
        let gone: [number, number][] = [];
        const at = (i: number): [number, number] => [(i % s.w) + s.level.x0, Math.floor(i / s.w) + s.level.y0];
        // (A dug tunnel's own dressing came after its digging: it stays.)
        for (let i = 0; i < s.tiles.length; i++) if (s.tiles[i] === TILE.OPEN && this.terrain.wasRock(i)) gone.push(at(i));
        if (gone.length) this.scenery.dug(gone, true, true);
        gone = [];
        const deep = new Set(s.deep ?? []);
        for (const p of sides(s))
          for (const c of p.caveStamps ?? [])
            for (const i of caveTiles(s, c.size, c.x, c.y) ?? []) if (s.tiles[i] === TILE.OPEN && (deep.has(i) || (s.depth?.[i] ?? 11) < 11)) gone.push(at(i));
        if (gone.length) this.scenery.dug(gone, true);
      }
      this.lastTiles = s.tiles.slice();
      this.lastDepth ??= new Map<number, number>([...(s.deep ?? []).map((t) => [t, 0] as [number, number]), ...Object.entries(s.depth ?? {}).map(([k, v]) => [Number(k), v] as [number, number])]);
      this.lastDepthKey = depthKey;
      if (this.terrain) {
        this.terrain.caves(sides(s).flatMap((p) => p.caveStamps ?? []), (k) => CAVES[k]?.rows), this.terrain.sync(s.tiles), this.terrain.setDeep(s.deep ?? []), this.terrain.setDepth(s.depth);
        // The stand-in boxes and their dark back wall, drawn before the level's terrain came: gone for good. (The back
        // wall stayed behind the real terrain and showed through every gap as flat brown squares: the owner 11-08 21:02.)
        if (this.boxes) this.scene.remove(this.boxes), this.boxes.dispose(), (this.boxes = null);
        const wall = this.scene.getObjectByName("backwall");
        if (wall) this.scene.remove(wall);
      } else if (!this.worldLoading) this.rebuildBoxes(s);
    }
    // The player's own marks only (the engine reads the local player's nibbles); cave cells in the second pass.
    const me = s.players[this.seat];
    const caves = new Set(me?.caves ?? []);
    this.marks.set(new Map((me?.marks ?? []).map((i) => [i, caves.has(i) ? 9 : 1])), s.w, MARK.plan, MARK.depth, false, this.ox, this.oy, Z.face + 0.1);
    this.applyLeft(s);
    this.syncThings(s);
    this.syncBoxWays(s);
    this.syncGnomes(s);
    this.syncCreatures(s);
    this.syncPeople(s);
    this.syncFog(s);
    this.syncLight(s);
    this.syncCaveSkins(s);
    this.syncBarrels(s);
    this.syncBoulders(s);
    this.syncSwitches(s);
    this.syncLifts(s);
    this.syncLore(s);
    this.syncCtf(s);
    this.syncPump(s);
    this.syncPistons(s);
    this.syncCrystal(s);
    this.syncLava(s);
    this.syncFinale(s);
    this.syncWater(s);
    this.syncFairies(s);
  }

  /**
   * The boulders drawn (rohstoffe.3db stein_00: the ten frames of its `standard` clip are ten sizes, brocken.tcl
   * setanim picks one by the stones left; models/stein_00.glb keeps them as the stills standard0..9).
   */
  private boulders = new Map<number, THREE.Group>();
  /** By what they are made of (rohstoffe.3db stein_00, kohle_00, eisenerz_00, golderz_00: brocken.tcl's `$ani_00`). */
  private boulderModels = new Map<string, Promise<GLTF | null>>();
  private syncBoulders(s: State) {
    const all = s.boulders ?? [];
    const modelOf = (kind: string) => {
      let m = this.boulderModels.get(kind);
      if (!m) this.boulderModels.set(kind, (m = gltf(this.files, `models/${kind.toLowerCase()}_00.glb`)));
      return m;
    };
    const f = this.fogOf(s);
    for (const b of all) {
      let g = this.boulders.get(b.id);
      if (!g) {
        const root = new THREE.Group();
        g = root;
        // Until the model is there (or without the game's files): a grey lump of about its size.
        const lump = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshStandardMaterial({ color: 0x8a8a84, roughness: 1 }));
        lump.position.y = 0.6;
        lump.userData.lump = true;
        root.add(lump);
        void modelOf(b.gives ?? "Stein").then((m) => {
          if (!m) return;
          root.clear();
          const o = m.scene.clone(true);
          o.scale.set(MODEL_SCALE, MODEL_SCALE, -MODEL_SCALE);
          root.add(o);
          root.userData.model = o;
          root.userData.db = (b.gives ?? "Stein").toLowerCase() + "_00";
          root.userData.look = -1;
        });
        const [x, y] = this.spot(s, b.at, b.dx);
        // At its own depth (the template's z), as the barrels.
        root.position.set(x, y, b.z !== undefined ? Math.min(Z.item, b.z * 0.5 + 7) : Z.mushroom);
        this.scene.add(root);
        this.boulders.set(b.id, root);
      }
      // Under the grey fog as last seen (a dummy, as the barrels).
      g.visible = !f || f[b.at] > 0;
      const look = boulderLook(b.content);
      const model = g.userData.model as THREE.Object3D | undefined;
      const lump = g.children[0];
      if (!model && lump?.userData.lump) lump.scale.setScalar(1.1 - look * 0.07), (lump.position.y = 0.6 * (1.1 - look * 0.07));
      if (model && g.userData.look !== look) {
        g.userData.look = look;
        const want = `standard${look}`;
        let low = Infinity;
        model.traverse((o) => {
          if (!(o as THREE.Mesh).isMesh) return;
          let still = "";
          for (let q: THREE.Object3D | null = o; q && q !== model; q = q.parent) if (q.userData.still) still = q.name;
          o.visible = still === want;
          // Seated on the floor by the bottom of this look's box, not by its origin (docs/engine-re.md "Lying
          // objects": the smaller looks reach under the model's origin).
          if (o.visible) {
            const geo = (o as THREE.Mesh).geometry;
            geo.boundingBox ?? geo.computeBoundingBox();
            low = Math.min(low, geo.boundingBox!.min.y);
          }
        });
        if (Number.isFinite(low)) model.position.y = -low * MODEL_SCALE;
      }
    }
    for (const [id, g] of this.boulders) if (!all.some((b) => b.id === id)) this.scene.remove(g), this.boulders.delete(id);
  }

  /** The treasure barrels drawn (trollhausen.3db tonne: its closed and open stills). */
  private barrels = new Map<number, THREE.Group>();
  private barrelModel: Promise<GLTF | null> | null = null;
  /** Whether the barrels were drawn before (a dead spider's body new since is one that just fell). */
  private barrelsDrawn = false;
  private syncBarrels(s: State) {
    this.barrelModel ??= gltf(this.files, "models/tonne.glb");
    const f = this.fogOf(s);
    for (const b of s.barrels) {
      let g = this.barrels.get(b.id);
      // (One of a scene's cast is the scene's until it lets it go: swf_131's chest.)
      if (g?.userData.cast) continue;
      // A dead spider (Spinne_tot, spinne.3db): lying as dead (its obj_init: tot_a_stellen's first frame held), or, one
      // that just fell in a fight, its fall first (fight.tcl SHit4 drohen_get_tot_a), where and as it was turned; kicked
      // open (or of itself, its init erz) it falls apart (deadb: tot_a_zu_tod_b) into the ore of its shell (syncThings).
      if (b.kind === "Spinne_tot") {
        if (!g) {
          // (Its model fetched where no spider lived at the start; the bodies drawn as stand-ins made again with it.)
          this.lazyModel(this.classes.Spinne?.model ?? null, () => {
            for (const [id, x] of this.barrels) if ((x.userData.actor as Actor | undefined)?.root.userData.standIn) this.scene.remove(x), this.barrels.delete(id);
            if (this.s) this.syncBarrels(this.s);
          });
          const a = this.actor("Spinne", this.classes.Spinne?.model ?? null, () => this.box(CREATURE_BOX.Spinne?.[0] ?? 0x8090c0, 0.5, 0.15), true);
          const fell = [...this.spiderFell.entries()].find(([, p]) => Math.abs(p.x - this.spot(s, b.at, b.dx)[0]) < 1.5 && Math.abs(p.y - this.spot(s, b.at, b.dx)[1]) < 1.5);
          if (fell) this.spiderFell.delete(fell[0]);
          const [x, y] = this.spot(s, b.at, b.dx);
          const root = new THREE.Group();
          this.scene.remove(a.root);
          root.add(a.root);
          a.root.position.set(0, 0, 0);
          a.root.rotation.y = fell?.[1].turn ?? Math.PI * 0.9;
          root.position.set(x, y, b.z !== undefined ? Math.min(Z.creature, b.z * 0.5 + 7) : Z.creature);
          root.userData.actor = a;
          root.userData.fell = this.barrelsDrawn || undefined;
          this.scene.add(root);
          this.barrels.set(b.id, (g = root));
        }
        g.visible = !f || f[b.at] > 0;
        const a = g.userData.actor as Actor;
        if (b.open >= 0) this.play(a, "tot_a_zu_tod_b", true);
        else if (g.userData.fell) this.play(a, "drohen_get_tot_a", true);
        else this.play(a, "tot_a_stellen", false, { frame: 0, hold: true });
        continue;
      }
      // A treasure chest (Schatzkiste: goldkiste, its clips zu, oeffnen, auf).
      if (b.kind === "Schatzkiste") {
        let chest = g;
        this.lazyModel(this.classes.Schatzkiste?.model ?? null, () => {
          for (const [id, x] of this.barrels) if ((x.userData.actor as Actor | undefined)?.root.userData.standIn) this.scene.remove(x), this.barrels.delete(id);
        });
        if (!chest) {
          const a = this.actor("Schatzkiste", this.classes.Schatzkiste?.model ?? null, () => this.box(0xb08020, 0.4, 0.3));
          const [x, y] = this.spot(s, b.at, b.dx);
          a.root.position.set(x, y, Z.item);
          const root = new THREE.Group();
          this.scene.remove(a.root);
          root.add(a.root);
          a.root.position.set(0, 0, 0);
          root.position.set(x, y, Z.item);
          root.userData.actor = a;
          this.scene.add(root);
          chest = root;
          this.barrels.set(b.id, chest);
        }
        // Under the grey fog as last seen, like the things round it (below).
        chest.visible = !f || f[b.at] > 0;
        this.play(chest.userData.actor as Actor, b.open >= 0 ? "oeffnen" : "zu", b.open >= 0);
        continue;
      }
      if (!g) {
        const root = new THREE.Group();
        g = root;
        root.add(this.box(0x8a5a2a, 0.35, 0.45));
        void this.barrelModel.then((m) => {
          if (!m) return;
          root.clear();
          const o = m.scene.clone(true);
          o.scale.set(MODEL_SCALE, MODEL_SCALE, -MODEL_SCALE);
          root.add(o);
          root.userData.model = o;
          root.userData.db = "tonne";
          root.userData.state = "";
          // (Brought to its look at once: with the clock held no later sync may come, and a barrel left with every
          // still on showed as a heap of staves, the owner 2026-11-27 "exploded barrels".)
          barrelLook(root, (root.userData.want as string | undefined) ?? "zu");
        });
        const [x, y] = this.spot(s, b.at, b.dx);
        // At its own depth (the template's z): the start's two barrels stand far back (z 4.7, 3.1), behind the elf's rings
        // (z 10.8), not on the rings in front (the owner 11-10 "the first two rings visible").
        root.position.set(x, y, b.z !== undefined ? Math.min(Z.item, b.z * 0.5 + 7) : Z.item);
        root.rotation.y = (b.id % 9) * 0.7;
        root.userData.y0 = y;
        this.scene.add(root);
        this.barrels.set(b.id, root);
      }
      // Once seen it stays under the grey fog as last seen (the original's dummies, engine-re.md "Dummies"): hidden
      // there, a barrel left the book lying behind it on show alone (2026-11-11 21:00). A barrel only changes
      // with one of the colony's gnomes at it, so what it is now is what was last seen.
      g.visible = !f || f[b.at] > 0;
      // Emptied it sinks into the ground and is gone (misc_items.tcl evt_timer1: set_physic 0, set_vel {0 0.05 0}, del
      // after 5 s): standing whole until it popped away, it had the book hovering inside it (2026-11-14).
      if (g.userData.y0 !== undefined) g.position.y = (g.userData.y0 as number) - ((b.emptied ?? 0) / BARREL.gone) * 0.8;
      // Kicked open while in sight: it falls apart frame by frame (release_content: `action this anim tonne.ani`, eight
      // frames at the engine's ten a second, each a mesh of its own: the stills ani0..ani7), then lies open (tonne.auf).
      const ANI = 8;
      if (b.open >= 0 && g.userData.state === "zu" && g.visible) g.userData.fall = performance.now();
      const frame = g.userData.fall !== undefined ? Math.floor((performance.now() - (g.userData.fall as number)) / 100) : ANI;
      if (frame >= ANI) g.userData.fall = undefined;
      const want = b.open < 0 ? "zu" : frame < ANI ? `ani${frame}` : "auf";
      g.userData.want = want;
      barrelLook(g, want);
    }
    for (const [id, g] of this.barrels) if (!s.barrels.some((b) => b.id === id)) this.scene.remove(g), this.barrels.delete(id);
    this.barrelsDrawn = true;
  }

  /**
   * The water and the sulphur (water.ts) as the original draws a fluid cell (WATER_PHASE1_RE §2 and "Recovered
   * material law"; docs/engine-re.md "Water surface", "Water, sulphur and lava materials"; The engine water,
   * The engine sulphur): a front wall at render depth 14.4 and a surface of depth strips from the tile's back, up to
   * its fill; the medium's texture repeating every 4 tiles; unlit, in the vertices' own constant colour; only where
   * the seat has seen. One mesh a medium, the same builder for both. The waves: `waterFrame`.
   */
  private fluids: Partial<Record<Medium, { mesh: THREE.Mesh; base: Float32Array; uv: Float32Array; phase: Float32Array }>> = {};
  private fluidMats: Partial<Record<Medium, THREE.MeshBasicMaterial>> = {};
  private waterKey = "";
  private waterTime = 0;
  /** Added to the phase of the front wall's top vertices, to tell them from the surface's. */
  private static readonly WATER_WALL = 2000;
  private fluidMat(m: Medium): THREE.MeshBasicMaterial {
    const have = this.fluidMats[m];
    if (have) return have;
    const look = MEDIA[m];
    // Unlit, as the engine's (water_blend, sulfur_blend: lighting off): the colour is the vertices' own constant.
    const mat = (this.fluidMats[m] = look.opaque
      ? new THREE.MeshBasicMaterial({ color: look.plain, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.5 })
      : new THREE.MeshBasicMaterial({ color: look.plain, vertexColors: true, transparent: true, opacity: look.alpha, depthWrite: false, side: THREE.DoubleSide }));
    void this.texture(look.texture).then((t) => {
      if (!t) return;
      const map = t.clone();
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.needsUpdate = true;
      mat.map = map;
      // water_mt1 (sulfur_mt1 is a copy of it): MODULATE2X, the texture's colour doubled over the vertex colour; the
      // engine multiplies the screen's values, so the 2 is 2^2.2 among linear ones. The alpha is now the texture's own.
      mat.color.setRGB(4.6, 4.6, 4.6);
      mat.opacity = 1;
      mat.needsUpdate = true;
    });
    return mat;
  }
  private syncWater(s: State) {
    const w = s.water;
    const f = this.fogOf(s);
    const cells = w ? Object.entries(w.cells).filter(([k]) => !f || f[Number(k)] > 0) : [];
    let sum = 0;
    const count: Record<Medium, number> = { water: 0, sulfur: 0, lava: 0 };
    for (const [k, v] of cells) (sum += v), count[mediumOf(w, Number(k))]++;
    const key = `${cells.length}:${count.sulfur}:${count.lava}:${Math.round(sum * 200)}`;
    if (key === this.waterKey) return;
    this.waterKey = key;
    for (const m of FLUIDS) {
      const old = this.fluids[m];
      if (old) this.scene.remove(old.mesh), old.mesh.geometry.dispose(), delete this.fluids[m];
      const mine = cells.filter(([k]) => mediumOf(w, Number(k)) === m);
      if (mine.length) this.fluids[m] = this.fluidMesh(s, mine, m);
    }
    this.waterFrame(0);
  }
  private fluidMesh(s: State, cells: [string, number][], m: Medium) {
    const P: number[] = [];
    const U: number[] = [];
    const C: number[] = [];
    const F: number[] = []; // a vertex's phase, or −1 where it doesn't move
    const I: number[] = [];
    // Each surface vertex's own phase, from a hash of its place in half tiles (so neighbours share theirs).
    const phase = (x2: number, z2: number) => {
      let h = Math.imul(x2, 0x9e3779b1) ^ Math.imul(z2, 0x85ebca6b);
      h ^= h >>> 15;
      h = Math.imul(h, 0x2c1b3c6d);
      h ^= h >>> 12;
      return ((h >>> 0) & 1023) / 10;
    };
    const FRONT = 14.4;
    const WALL = JungleScene.WATER_WALL;
    // The vertices' colours are constants in the engine's functions, never the terrain's light.
    const grey = (v: number[]) => new THREE.Color().setRGB(v[0] / 255, v[1] / 255, v[2] / 255, THREE.SRGBColorSpace);
    const SURFACE = grey(MEDIA[m].surface);
    const WALLC = grey(MEDIA[m].wall);
    for (const [k, fill] of cells) {
      const i = Number(k);
      const x = i % s.w;
      const y = Math.floor(i / s.w);
      const h = Math.max(0.03, Math.min(1, fill));
      const back = (s.floor[i] ?? 8) * 0.5 + 7;
      const bottom = -(this.oy + y) - 1;
      const top = bottom + h;
      const x0 = this.ox + x;
      // The fill's alpha law never reaches the screen (docs/engine-re.md "Water, sulphur and lava materials": the
      // second stage's alpha is the medium texture's own), so the vertex alpha is full.
      const alpha = 1;
      const zs: number[] = [];
      for (let z = back; z < FRONT - 0.05; z += 0.5) zs.push(z);
      zs.push(FRONT);
      if (zs.length < 2) zs.unshift(FRONT - 0.2);
      const vert = (px: number, py: number, pz: number, u: number, v: number, ph: number, c = SURFACE) => {
        P.push(px, py, pz), U.push(u, v), C.push(c.r, c.g, c.b, alpha), F.push(ph);
        return P.length / 3 - 1;
      };
      // The surface: three vertices across, a row every half unit of depth.
      const rows = zs.map((z) => [0, 0.5, 1].map((dx) => vert(x0 + dx, top, z, (x0 + dx) * 0.25, z * 0.25, phase(Math.round((x0 + dx) * 2), Math.round(z * 2)))));
      for (let r = 0; r + 1 < rows.length; r++)
        for (let c = 0; c < 2; c++) I.push(rows[r][c], rows[r + 1][c], rows[r + 1][c + 1], rows[r][c], rows[r + 1][c + 1], rows[r][c + 1]);
      // The front wall: its top edge moves with the surface's front row.
      const up = [0, 0.5, 1].map((dx) => vert(x0 + dx, top, FRONT, (x0 + dx) * 0.25, -top * 0.25, WALL + phase(Math.round((x0 + dx) * 2), Math.round(FRONT * 2)), WALLC));
      const low = [0, 0.5, 1].map((dx) => vert(x0 + dx, bottom, FRONT, (x0 + dx) * 0.25, -bottom * 0.25, -1, WALLC));
      for (let c = 0; c < 2; c++) I.push(low[c], low[c + 1], up[c + 1], low[c], up[c + 1], up[c]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(P), 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(U), 2));
    geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(C), 4));
    geo.setIndex(I);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, this.fluidMat(m));
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    this.scene.add(mesh);
    return { mesh, base: new Float32Array(P), uv: new Float32Array(U), phase: new Float32Array(F) };
  }
  /** The water's surface (world y) in the tile of a place or within three tiles under it; null: none there. */
  private waterTop(s: State, x: number, y: number): number | null {
    const col = Math.floor(x - this.ox);
    const row = Math.floor(-y - this.oy);
    for (let r = row; r <= row + 3 && r < s.h; r++) {
      const fill = s.water?.cells[r * s.w + col] ?? 0;
      if (fill > 0.3) return -(this.oy + r) - 1 + Math.min(1, fill);
      if (r >= 0 && s.tiles[r * s.w + col] !== 0) break;
    }
    return null;
  }
  /**
   * The waves. Water (the engine): every surface vertex on its own phase φ + t (a period of 2π seconds) bobs between
   * its level and an eighth of a tile above it, (1 − sin) · 0.0625, and its texture point circles with radius 0.1.
   * Sulphur (the engine) is thicker: the time runs at 0.7, the bob is half as high, the circle half as wide and
   * its phase runs along x and the depth by 0.5 a tile, so a slow ripple crosses it. No steady scroll in either.
   */
  private waterFrame(dt: number) {
    this.waterTime += dt;
    for (const m of FLUIDS) {
      const w = this.fluids[m];
      if (!w) continue;
      const { pace, bob, wobble, travel } = MEDIA[m];
      const pos = w.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
      const uv = w.mesh.geometry.getAttribute("uv") as THREE.BufferAttribute;
      const p = pos.array as Float32Array;
      const u = uv.array as Float32Array;
      for (let i = 0; i < w.phase.length; i++) {
        const ph = w.phase[i];
        if (ph < 0) continue;
        const wall = ph >= JungleScene.WATER_WALL;
        const a = (wall ? ph - JungleScene.WATER_WALL : ph) + this.waterTime * pace;
        p[i * 3 + 1] = w.base[i * 3 + 1] + (1 - Math.sin(a)) * bob;
        // The front wall's top edge keeps its own texture point (its v is its height).
        if (wall) continue;
        const ax = a + w.base[i * 3] * travel;
        const az = a + w.base[i * 3 + 2] * travel;
        (u[i * 2] = w.uv[i * 2] + wobble * Math.sin(ax)), (u[i * 2 + 1] = w.uv[i * 2 + 1] + wobble * Math.cos(az));
      }
      pos.needsUpdate = true;
      uv.needsUpdate = true;
    }
  }

  /** The fairies (fee.tcl: a light, particle 25, circling its place at radius about 1, now and then turning about). */
  private fairies: THREE.Sprite[] = [];
  private syncFairies(s: State) {
    const fs = s.story.fairies ?? [];
    if (this.fairies.length === fs.length) return;
    for (const f of this.fairies) this.scene.remove(f);
    this.fairies = fs.map((f, k) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: (this.fairyTex ??= flameTexture()), color: 0xbfe8ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      sp.scale.set(0.35, 0.35, 1);
      sp.userData = { x: f.x - s.level.x0, y: f.y - s.level.y0, z: f.z * 0.5 + 7, phase: k * 1.7, dir: k % 2 ? 1 : -1 };
      this.scene.add(sp);
      return sp;
    });
  }
  private fairyTex: THREE.Texture | null = null;

  /**
   * A scene's first actor's model, in before the scene plays (castFind's class: Fenris's figures in his halls, whose
   * model no game loads at its start). Resolves at once for a class without a model or one already in.
   */
  castModel(cls: string): Promise<void> {
    // (A story person's own where it has one: the king in bed's figure.)
    const p = this.s?.story.actors?.find((x) => x.kind === cls);
    const model = (p && this.s ? this.personModel(this.s, p) : null) ?? this.modelFile(cls);
    if (!model) return Promise.resolve();
    // (Made now, not at the next update, whether the model came just now or a while ago: the scene takes him into its
    // cast as it starts, and the game stands still under it. Its first actor was a gnome when he wasn't made yet.)
    return this.modelOf(model).then(() => void (this.s && this.syncPeople(this.s)));
  }

  /** A model a scene's set_anim lines name (castAnim draws a thing with it), in before the scene plays. */
  sceneModel(model: string): Promise<void> {
    return this.knownModel(model) ? this.modelOf(model).then(() => undefined) : Promise.resolve();
  }

  /** A model by its file, fetched once however many ask for it (a figure's 37 MB were fetched twice). */
  private fetching = new Map<string, Promise<GLTF | null>>();
  private modelOf(model: string): Promise<GLTF | null> {
    const m = this.models.get(model);
    if (m) return Promise.resolve(m);
    let p = this.fetching.get(model);
    if (!p) {
      p = gltf(this.files, "models/" + model).then((g) => {
        if (g) this.models.set(model, g);
        return g;
      });
      this.fetching.set(model, p);
    }
    return p;
  }

  /** A model not loaded at the start: fetched once, `loaded` called when it is in (to make its stand-ins again). */
  private lazyModel(model: string | null, loaded: () => void) {
    if (!model || this.models.has(model)) return;
    this.models.set(model, null);
    // (Then the state drawn again at once: its stand-in gone, a thing stood as nothing until the next state came, and
    // none comes while the clock is held. The sulphur bridge was missing that way under a held clock, 2026-12-03.)
    void this.modelOf(model).then((m) => m && (loaded(), this.s && this.update(this.s)));
  }

  /** The level's switches and doors and the metal gate, drawn from the state (they are LIVE: not the scenery's). */
  private switchActors = new Map<string, Actor>();
  private syncSwitches(s: State) {
    const seen = new Set<string>();
    const f = this.fogOf(s);
    const put = (key: string, cls: string, at: number, dx: number, z: number | null, rot: number, model = this.classes[cls]?.model ?? null, place?: [number, number, number]) => {
      seen.add(key);
      let a = this.switchActors.get(key);
      // Its model fetched on first sight (not among the start's), the stand-in made again with it then.
      this.lazyModel(model, () => {
        for (const [k, x] of this.switchActors) if (x.root.name === cls && x.root.userData.standIn) this.scene.remove(x.root), this.switchActors.delete(k);
      });
      // Drawn with another model than the state's now (a scene's set_anim gave it one, castRemodel; the bridge mended):
      // made again with the state's, once no scene has it.
      if (a && !a.root.userData.cast && (a.root.userData.db as string) !== (model?.replace(/\.glb$/, "") ?? "")) this.scene.remove(a.root), (a = undefined);
      if (!a) {
        a = this.actor(cls, model, () => this.box(0x6a5a40, 0.3, 0.6));
        const [x, y] = place ? [this.ox + place[0], -(this.oy + place[1])] : this.spot(s, at, dx);
        // At the template's own depth (z · 0.5 + 7) where it has one; a switch on the wall at it, a door across the way.
        a.root.position.set(x, y, z === null ? Z.item : z * 0.5 + 7);
        engineTurn(a.root, rot);
        this.switchActors.set(key, a);
      }
      a.root.visible = !f || f[at] >= 0x80;
      return a;
    };
    // A switch: up off, flipped down on (Schalter_hebel_holz_up: press schalter_b.runter, release .rauf; the button rein, raus).
    for (const w of s.switches ?? []) {
      // (The lava world's things a gnome works, his jug, the plug, the toy, the gate and the anvil, are drawn where they
      // stand by syncLava; their switch is only where the gnome works them from.)
      if (w.hall) continue;
      const a = put(`s${w.id}`, w.cls, w.at, w.dx, w.z ?? 11.02, 0);
      // A laser emitter turned toward the collector and an eighth a push (Laseremitter rotate: set_roty), its one clip
      // looping (kris_laser_a.standard); the Brains' lever up while their machine runs, down once it is off
      // (Brainmaschine_Schalter: kris_maschineschalter.an, then .aus).
      if (w.cls === "Laseremitter") {
        engineTurn(a.root, emitterTurn(s, w));
        this.play(a, "standard");
        continue;
      }
      if (w.cls === "Brainmaschine_Schalter") {
        this.play(a, w.on ? "aus" : "an");
        continue;
      }
      // (The rail cave's levers have the one clip: Schalter_hebel_lore_n, press and release lore_schalter_x.standard.)
      if (w.cls.startsWith("Schalter_hebel_lore")) {
        this.play(a, "standard", true);
        continue;
      }
      // The lava world's spring back by themselves (switchmode hold 0): a valve turns while a gnome works it
      // (Schalter_knopf_lava_5, _6: lava_ventil.anim), a button stands (_1.._4: lava_schalter_a.standard, its press
      // and its release).
      if (w.cls.startsWith("Schalter_knopf_lava_")) {
        const turning = Number(w.cls.slice(-1)) >= 5 && s.gnomes.some((g) => g.job?.j === "switch" && g.job.sw === w.id && g.busy > 0 && !g.path.length);
        this.play(a, turning ? "anim" : "standard", true);
        continue;
      }
      const knopf = w.cls.includes("knopf");
      // (The metal button has the one clip: Schalter.tcl Schalter_knopf_metall, press and release met_schalter_a.standard.)
      this.play(a, w.cls === "Schalter_knopf_metall" ? "standard" : w.on ? (knopf ? "rein" : "runter") : knopf ? "standard" : "rauf", true);
    }
    // A door, each with its own clips (DOOR_CLIPS): bars up when open, down shut; the barracks', crystal and trolls' doors
    // swing the way they opened.
    for (const d of s.doors ?? []) {
      const a = put(`d${d.id}`, d.cls, d.at, d.dx, d.z, d.rot);
      // (A scene's: it opens and swings it itself, the tournament's barracks doors.)
      if (a.root.userData.cast) continue;
      const c = DOOR_CLIPS[d.cls] ?? DOOR_CLIPS[d.cls.startsWith("Gefaengnis") ? "Gefaengnis_gitter_a" : "Tuer_kaserne"];
      const model = a.root.children[0];
      // Smashed: its still of that name alone, or its clip of that name held; or (null) gone.
      if (d.broken && c.broken !== undefined) {
        if (c.broken === null) {
          a.root.visible = false;
          continue;
        }
        const still = model?.children.some((o) => o.userData.still && o.name === c.broken);
        if (model) for (const o of model.children) o.visible = o.userData.still ? !!still && o.name === c.broken : !still;
        if (!still) this.play(a, c.broken, true);
        continue;
      }
      if (model && c.broken) for (const o of model.children) o.visible = !o.userData.still;
      // A trolls' door opens for a troll beside it (its door logic: openforclasses Troll), toward the side it comes from.
      const troll = TROLL_DOORS.has(d.cls);
      const [tx, ty] = [d.at % s.w, Math.floor(d.at / s.w)];
      const near = troll ? s.creatures.find((x) => x.kind === "Troll" && Math.floor(x.at / s.w) === ty && Math.abs((x.at % s.w) + x.dx - (tx + d.dx)) < 1.6) : undefined;
      const isOpen = d.open || !!near;
      const side = near ? ((near.at % s.w) + near.dx > tx + d.dx ? "a" : "b") : (d.side ?? "b");
      // Swung shut the way it opened (doors.tcl schliessen: close$side), else standing as it is.
      const was = a.root.userData.open as boolean | undefined;
      const how = (k: "a" | "b") => (k === "b" ? (c.b ?? c.a) : (c.a ?? c.b));
      a.root.userData.open = isOpen;
      if (isOpen) a.root.userData.side = side;
      const open = how(side)?.[0];
      const shut = how((a.root.userData.side as "a" | "b" | undefined) ?? side)?.[1];
      if (isOpen) {
        if (open) this.play(a, open, true);
      } else if (was && shut && a.clips.has(shut)) this.play(a, shut, true);
      else if (was !== false) this.play(a, c.stand);
    }
    // The metal gate (Riesentor): shut under its ivy (riesentor.standard), open (offen) once the gatekeeper's ring opened
    // it (Urw_040_b: efeu, the ivy falling, then oeffnen, both played there), shut again without it (zu) once it closed
    // behind the colony (urw_040_c: schliessen, then zu); each from the scene's own line on (said).
    const gate = s.story.gate;
    if (gate) {
      const a = put("gate", "Riesentor", gate.at, gate.dx, gate.z, 0);
      this.play(a, this.said("wgate", gate.open) ? "offen" : s.story.done?.includes("QL_Gate_Closing") ? "zu" : "standard");
    }
    // The sulphur bridge (Schwefelbruecke): broken as the template has it (swf_bruecke_a.standard), whole once mended
    // (swf_703's swf_bruecke.ganz, held), fallen once the colony crossed it (swf_704's swf_bruecke.einsturz, held on its
    // last frame), each from the scene's own line on (said). A model of its own for the last two: the scenes give the
    // bridge another object's clips (castRemodel), and the original keeps the look its last set_anim gave it.
    const br = s.story.bridge;
    if (br) {
      const whole = this.said("wbridge", br.whole);
      const fell = !whole && (br.fell ?? br.phase >= 3);
      const [bx, by, bz] = br.place ?? [br.x + 0.5, br.y + 0.5, 16.21];
      const col = Math.max(0, Math.min(s.w - 1, Math.floor(bx)));
      const a = put("bridge", "Schwefelbruecke", Math.max(0, Math.min(s.h - 1, Math.floor(by - 0.01))) * s.w + col, bx - col, bz, 0, whole || fell ? "swf_bruecke.glb" : (this.classes.Schwefelbruecke?.model ?? null), [bx, by, bz]);
      if (whole) this.play(a, "ganz", false, { frame: 0, hold: true });
      else if (fell) this.play(a, "einsturz", false, { frame: 150, hold: true });
      else this.play(a, "standard", false, { frame: 0, hold: true });
    }
    // The golden hamster (Dummy_Obw_goldhamster) where the tournament has it (tournament.ts Tour.hamster): in its
    // trophy cave, gone with the thief, on the tribune at the end; taken from the picture where a scene deletes it.
    const ham = s.intro?.tour?.hamster;
    if (ham) {
      const key = `hamster:${ham[0]}:${ham[1]}`;
      const x = Math.floor(ham[0]);
      const a = put(key, "Dummy_Obw_goldhamster", Math.max(0, Math.floor(ham[1] - 0.01)) * s.w + x, ham[0] - x, ham[2], 0);
      if (this.sceneGone.has(`w${key}`)) a.root.visible = false;
    }
    // (The sunken ship's pump is syncPump's.)
    if (s.story.pump && !s.story.pump.building) seen.add("pump");
    for (const [key, a] of this.switchActors) if (!seen.has(key)) this.scene.remove(a.root), this.switchActors.delete(key), this.sceneGone.delete(`w${key}`);
  }
  /** What a scene deleted of what the state draws (`del [Getobjref ...]`), hidden until the state lets it go. */
  private sceneGone = new Set<string>();

  /**
   * The lava world's things as the rules have them (lava.ts; Lavawelt.tcl): the cathedral's arrows (Lava_DisplayK:
   * lava_pfeil.auf or .ab for their 4 s, else .standard) and the anvil, dry (lava_amboss_b) until its lava comes
   * (LavaReady: lava_amboss.standard, the lava running round), the flamethrowers (lava_flammenwerfer; their fire is
   * drawn with the other particles in `frame`).
   */
  private lavaActors = new Map<string, Actor>();
  private syncLava(s: State) {
    const L = s.story.lava;
    if (!L) return;
    const seen = new Set<string>();
    const tile = (x: number, y: number) => Math.max(0, Math.min(s.tiles.length - 1, Math.floor(y - 0.01) * s.w + Math.max(0, Math.min(s.w - 1, Math.floor(x)))));
    const get = (key: string, cls: string, model: string, x: number, y: number, z: number, rot = 0) => {
      seen.add(key);
      this.lazyModel(model, () => {
        for (const [k, a] of this.lavaActors) if (a.root.userData.standIn && a.root.userData.db === model.replace(/\.glb$/, "")) this.scene.remove(a.root), this.lavaActors.delete(k);
      });
      let a = this.lavaActors.get(key);
      if (a && a.root.userData.db !== model.replace(/\.glb$/, "")) this.scene.remove(a.root), this.lavaActors.delete(key), (a = undefined);
      if (!a) {
        a = this.actor(cls, model, () => this.box(0x9a5030, 0.4, 0.6));
        a.root.userData.db = model.replace(/\.glb$/, "");
        // (The rules' places are the window's tiles: the scene's x is ox + x, as spot's.)
        a.root.position.set(this.ox + x, -(this.oy + y), slabZ(z));
        engineTurn(a.root, rot);
        this.lavaActors.set(key, a);
      }
      a.root.visible = this.sees(tile(x, y));
      return a;
    };
    L.arrows?.forEach((r, k) => this.play(get(`arrow${k}`, "Lava_DisplayK", "lava_pfeil.glb", r.x, r.y, r.z), r.dir === "up" ? "auf" : r.dir === "down" ? "ab" : "standard", true));
    // The flamethrowers' nozzles, turned as their templates turn them.
    L.flamers?.forEach((f, k) => this.play(get(`flamer${k}`, "FlammenwerferK", "lava_flammenwerfer.glb", f.x, f.y, f.z, f.rot), "standard"));
    // The anvil, keyed by its switch (a gnome is sent to it by a tap on it: the pick's `sw<id>`).
    const A = L.anvil;
    if (A) this.play(get(`sw${A.sw ?? "anvil"}`, "Amboss", A.ready ? "lava_amboss.glb" : "lava_amboss_b.glb", A.x, A.y, A.z, A.rot), "standard");
    // Fenris's hall (Lavawelt.tcl): his jug on the table (fenris_krug.standard; not there while he drinks from it), the
    // bath's plug on its chain (kette.drin; pulled, kette.rausziehen once and then .liegen), the squeaky toy
    // (quitschewiggle.standard), turned as their templates turn them; each keyed by its switch.
    for (const t of L.things ?? []) {
      const file = t.cls === "Fenris_Krug" ? "fenris_krug.glb" : t.cls === "Fenris_Stoepsel" ? "kette.glb" : "quitschewiggle.glb";
      const a = get(`sw${t.sw}`, t.cls, file, t.x, t.y, t.z, t.rot);
      // (Tilted as its template tilts it, the scenery's way: level3d.ts.)
      if (t.tilt) engineTurn(a.root, t.rot, t.tilt);
      if (t.hidden) a.root.visible = false;
      if (t.cls !== "Fenris_Stoepsel") this.play(a, "standard");
      else if (t.out === undefined) this.play(a, "drin");
      else if (s.tick - t.out < PLUG_PULL) this.play(a, "rausziehen", true);
      else this.play(a, "liegen");
    }
    // The hammer's stone in the dragon mother's cave (lav_170: Lava_Hammer_Stein), till the hammer is out of it.
    if (L.stone) this.play(get("stone", "Lava_Hammer_Stein", "lava_hammer_stein.glb", L.stone.x, L.stone.y, L.stone.z), "standard");
    // The dimension gate (lav_450: Dimensionstor, dimensionstor.standard looping), turned a little to the room, keyed by
    // its switch: a tap on it sends gnomes through.
    const G = L.gate;
    if (G && !G.gone) this.play(get(`sw${G.sw}`, "Dimensionstor", "dimensionstor.glb", G.x, G.y, G.z, G.rot), "standard");
    for (const [k, a] of this.lavaActors) if (!seen.has(k)) this.scene.remove(a.root), this.lavaActors.delete(k);
  }

  /** The elevators: the drive at the shaft's head (aufzugantrieb: its wheel turning while the cabin moves) and the
   * cabin (aufzugfahrkorb) where the rules have it, with its rider between ticks. */
  private lifts = new Map<number, { drive: Actor | null; cab: Actor; last: number }>();
  /**
   * The Knockers' steam cart, its wagons and the signs at its points (lore.ts; Lorenbahn.tcl): the cart puffs along
   * (dampflore.fahren, smoke) or stands steaming (standanim), a wagon rolls (anhaenger_b.fahren) and is the empty
   * one once wrecked (anhaenger), a sign shows its point's way (lore_schild_x.standard straight, .still off).
   */
  private lore: { cart: Actor; wagons: Actor[]; empty: boolean; signs: (Actor | null)[]; from: number[][]; to: number[][] } | null = null;
  private syncLore(s: State) {
    const l = s.lore;
    if (!l || !l.home[0]) return;
    const wagon = l.wrecked ? "anhaenger.glb" : "anhaenger_b.glb";
    if (!this.lore || this.lore.empty !== !!l.wrecked) {
      if (this.lore) for (const a of [this.lore.cart, ...this.lore.wagons, ...this.lore.signs]) if (a) this.scene.remove(a.root);
      for (const m of ["dampflore.glb", wagon, ...["a", "b", "c", "d"].map((k) => `lore_schild_${k}.glb`)])
        this.lazyModel(m, () => {
          if (this.lore) for (const a of [this.lore.cart, ...this.lore.wagons, ...this.lore.signs]) if (a) this.scene.remove(a.root);
          this.lore = null;
        });
      const bare = (a: Actor) => {
        for (const o of a.root.children[0]?.children ?? []) if (o.userData.still) o.visible = false;
        return a;
      };
      this.lore = {
        cart: bare(this.actor("Dampflore", "dampflore.glb", () => this.box(0x5a5048, 1.2, 0.9))),
        wagons: Array.from({ length: l.wagons }, () => bare(this.actor("Lorenwaggon", wagon, () => this.box(0x4a4038, 1, 0.6)))),
        empty: !!l.wrecked,
        signs: l.signals.map((p, k) => {
          if (!p) return null;
          const a = this.actor(`Weichensignal_${k + 1}`, `lore_schild_${"abcd"[k]}.glb`, () => this.box(0x8a3020, 0.3, 0.8));
          a.root.position.set(this.ox + p[0] - s.level.x0, -(this.oy + p[1] - s.level.y0), p[2] * 0.5 + 7);
          return a;
        }),
        from: [],
        to: [],
      };
    }
    const v = this.lore;
    v.from = v.to;
    v.to = [0, ...v.wagons.map((_, k) => (k + 1) * LORE.trail)].map((back) => {
      const p = lorePlace(s, back)!;
      return [this.ox + p.x - s.level.x0, -(this.oy + p.y - s.level.y0), p.z * 0.5 + 7, p.ry, p.rz];
    });
    const rolling = l.moving && (l.power || l.pos === "start");
    this.play(v.cart, rolling ? "fahren" : "standanim");
    for (const w of v.wagons) {
      this.play(w, l.wrecked ? "standard" : "fahren");
      if (w.mixer) w.mixer.timeScale = rolling || l.wrecked ? 1 : 0;
    }
    v.signs.forEach((a, k) => {
      const turned = l.sw[k] === 1;
      for (const o of a?.root.children[0]?.children ?? []) if (o.userData.still) o.visible = o.name === (turned ? "still" : "standard");
      if (a) a.root.visible = this.sees(Math.max(0, Math.min(s.tiles.length - 1, Math.floor(l.signals[k]![1] - 0.01) * s.w + Math.floor(l.signals[k]![0]))));
    });
  }
  /**
   * The sunken ship's pump while it is nobody's (Metallwelt.tcl TitanicPumpe: titanic_pumpe.standard; running,
   * titanic_pumpe.anim as Swf_Unq_Tit_PumpeD sets it); the player's, it is drawn with the buildings. Among the state's
   * drawn things (switchActors "pump"), so a scene finds it by its class (swf_068: `set_anim [obj_query 0 -class
   * TitanicPumpe] titanic_pumpe.anim 0 2`).
   */
  private syncPump(s: State) {
    const p = s.story.pump;
    const old = this.switchActors.get("pump");
    if (!p || p.building) return void (old && (this.scene.remove(old.root), this.switchActors.delete("pump")));
    this.lazyModel("titanic_pumpe.glb", () => {
      const was = this.switchActors.get("pump");
      if (was) this.scene.remove(was.root), this.switchActors.delete("pump");
    });
    let a = old;
    if (!a) {
      a = this.actor("TitanicPumpe", "titanic_pumpe.glb", () => this.box(0x5a6058, 4, 3));
      a.root.position.set(this.ox + p.x - s.level.x0, -(this.oy + p.y - s.level.y0), slabZ(p.z));
      this.switchActors.set("pump", a);
    }
    a.root.visible = this.sees(Math.max(0, Math.min(s.tiles.length - 1, Math.floor(p.y - 0.01) * s.w + Math.floor(p.x))));
    this.play(a, p.on ? "anim" : "standard");
  }

  /** The sunken ship's pistons (TitanicKolben): each runs its stamp from the tick its round starts (`pistonPhase`). */
  private pistons: Actor[] = [];
  private pistonRound: number[] = [];
  private syncPistons(s: State) {
    const all = s.story.pistons;
    if (!all?.length) return;
    this.lazyModel("titanic_kolben.glb", () => {
      for (const a of this.pistons) this.scene.remove(a.root);
      this.pistons = [];
    });
    all.forEach((p, k) => {
      let a = this.pistons[k];
      if (!a) {
        a = this.pistons[k] = this.actor("TitanicKolben", "titanic_kolben.glb", () => this.box(0x5a6058, 2, 4));
        a.root.position.set(this.ox + p.x - s.level.x0, -(this.oy + p.y - s.level.y0), slabZ(p.z));
        this.pistonRound[k] = -1;
      }
      a.root.visible = this.sees(Math.max(0, Math.min(s.tiles.length - 1, Math.floor(p.y - 0.01) * s.w + Math.floor(p.x))));
      const phase = pistonPhase(s.tick, k);
      const round = phase < 0 ? -1 : s.tick - phase;
      if (round === this.pistonRound[k]) return;
      this.pistonRound[k] = round;
      a.playing = "";
      this.play(a, round < 0 ? "standard" : "stampfen", true);
    });
  }

  /**
   * The crystal world's own things as the rules have them (crystal.ts; Lorelei.tcl, Kristallwelt.tcl): the beams
   * (Lasercollector updateall: laserbeam in its emitter's colour, the chain's from the collector on), the Ring of Magic
   * hung in the collector as its mirror (snap_obj, still turning: magiering.drehen), the siren's crystal and the
   * crystal gate (kris_lorelei_kris, kris_tor: standing, broken open in kri_144, sealed in kri_160: their stills
   * durchbruch and versperrt), the men she holds, each frozen in a crystal of its own (Lorelei abduct_males:
   * Lorelei_freez, the man held in one of eight poses), the Brains' machine running (kris_maschine.betrieb) or still,
   * its wheel turning with the giant hamster in it (kris_riesenlaufrad.drehen; put_in_wheel: riesenhamster.laufrad,
   * 0.2 left and 1.2 up, facing right) or burst (zerstoert).
   */
  private crystalActors = new Map<string, Actor>();
  /** The crystal world's beams as last drawn (their places and colours). */
  private crystalBeams = "";
  private syncCrystal(s: State) {
    const C = s.story.crystal;
    if (!C) return;
    const seen = new Set<string>();
    const tile = (x: number, y: number) => Math.max(0, Math.min(s.tiles.length - 1, Math.floor(y - 0.01) * s.w + Math.max(0, Math.min(s.w - 1, Math.floor(x)))));
    const where = (x: number, y: number, z: number) => new THREE.Vector3(this.ox + x - s.level.x0, -(this.oy + y - s.level.y0), slabZ(z));
    const get = (key: string, cls: string, model: string, x: number, y: number, z: number, rot = 0) => {
      seen.add(key);
      this.lazyModel(model, () => {
        for (const [k, a] of this.crystalActors) if (a.root.userData.standIn && a.root.userData.db === model.replace(/\.glb$/, "")) this.scene.remove(a.root), this.crystalActors.delete(k);
      });
      let a = this.crystalActors.get(key);
      if (!a) {
        a = this.actor(cls, model, () => this.box(0x8aa0c0, 0.4, 0.8));
        a.root.userData.db = model.replace(/\.glb$/, "");
        a.root.position.copy(where(x, y, z));
        engineTurn(a.root, rot);
        this.crystalActors.set(key, a);
      }
      a.root.visible = this.sees(tile(x, y));
      return a;
    };
    // A still of its own shown alone, or (null) the model as it stands; a scene's as the scene has it.
    const still = (a: Actor, show: string | null) => {
      if (a.root.userData.cast) return;
      for (const o of a.root.children[0]?.children ?? []) o.visible = o.userData.still ? o.name === show : show === null;
    };
    const L = C.siren;
    if (L) still(get("siren", "Lorelei", "kris_lorelei_kris.glb", L.x, L.y, L.z), C.gate?.sealed ? "versperrt" : L.gone ? "durchbruch" : null);
    const G = C.gate;
    if (G) {
      const [x, y] = [(G.at % s.w) + G.dx, Math.floor(G.at / s.w) + 0.5];
      // (Broken through from kri_144's own line on: said.)
      still(get("gate", "Kristalltor", "kris_tor.glb", x, y, G.z), G.sealed ? "versperrt" : this.said("kgate", G.open) ? "durchbruch" : null);
    }
    const col = C.collector;
    if (col?.mirror) this.play(get("mirror", "Ring_Der_Magie", "magiering.glb", col.x, col.y - CRYSTAL.laser.lift.collector, col.z), "drehen");
    const M = C.machine;
    if (M) this.play(get("machine", "Brainmaschine", "kris_maschine.glb", M.x, M.y, M.z), M.off || M.stolen ? "standard" : "betrieb");
    const W = C.wheel;
    if (W) {
      const a = get("wheel", "Riesenlaufrad", "kris_riesenlaufrad.glb", W.x, W.y, W.z);
      still(a, W.broken ? "zerstoert" : null);
      if (!W.broken) this.play(a, W.hamster ? "drehen" : "standard");
      if (W.hamster) this.play(get("hamster", "Riesenhamster", "riesenhamster.glb", W.x - 0.2, W.y - 1.2, W.z, 4.71), "laufrad");
    }
    // Her men: each where she put him (a place of its own, 5 right to 12 left of her and up to 10 before her: base
    // `{5.0 0 -10.0}`, random 17 and 10; ours by the gnome's id, in the open of her cave), in a crystal turned at random.
    const POSES: [string, number][] = [["aufbauen_links_u_metall", 0], ["applaudieren", 6], ["verlegen", 2], ["werkeln_feuer", 3], ["weissnich", 2], ["stand_anim_a", 0], ["ablegen_a", 0], ["anlehnen_start", 0]];
    for (const g of L?.held ?? []) {
      // (A number of its own per gnome and draw: an integer hash, the sine one gave neighbouring ids the same place.)
      const r = (n: number) => {
        let h = (Math.imul(g.id, 0x9e3779b1) + Math.imul(n, 0x85ebca6b)) >>> 0;
        h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
        h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
      };
      // On a floor near the place drawn (get_place -rect -4 0 4 5: up to 4 aside and 5 down), else at her feet.
      const want = L!.x + 5 - r(1) * 17;
      const row = Math.floor(L!.y - 0.01);
      const floorAt = (i: number) => openTile(s, i) && i + s.w < s.tiles.length && !openTile(s, i + s.w);
      let place = tile(L!.x, L!.y);
      search: for (const dx of [0, -1, 1, -2, 2, -3, 3, -4, 4])
        for (let dy = 0; dy <= 5; dy++) {
          const tx = Math.floor(want) + dx;
          if (tx < 0 || tx >= s.w || row + dy >= s.h) continue;
          if (floorAt((row + dy) * s.w + tx)) {
            place = (row + dy) * s.w + tx;
            break search;
          }
        }
      // (Standing on that floor as a gnome does: spot's surface, in the templates' rows.)
      const [px, py] = [(place % s.w) + (want - Math.floor(want)) + s.level.x0, surface(s, place) + s.level.y0];
      const z = Math.max(0, Math.min(15, L!.z - 10 + r(2) * 10));
      const key = `held${g.id}`;
      const fresh = !this.crystalActors.has(key);
      const man = get(key, "Zwerg", g.female ? "frau.glb" : "mann.glb", px, py, z, r(3) * 6);
      if (fresh && man.clips.size) {
        this.dress(man.root, g, oldOf(s, g));
        // Held in its pose: the clip's frame, never played (`set_anim $gnome mann.applaudieren 6 0`: ANIM_STILL).
        const [clip, frame] = POSES[g.id % POSES.length];
        this.play(man, clip, true);
        const act = man.clips.get(clip);
        if (act) (act.time = frame / 20), (act.paused = true);
      }
      get(`freez${g.id}`, "Lorelei_freez", `lorelei_freez_${"abc"[g.id % 3]}.glb`, px, py, z, r(4) * 6);
    }
    for (const [k, a] of this.crystalActors) if (!seen.has(k)) this.scene.remove(a.root), this.crystalActors.delete(k);
    // The beams, made again when the rules' change (they look once a second): the engine's laserbeam (view/beams.ts),
    // straight on (Lorelei.tcl: from an emitter along its way, from the collector on along each link), for as long as
    // they stand (LASERDURATION 100000; delete_laserbeams before each look), each seen while one of its ends is.
    const beams = C.beams ?? [];
    const key = beams.map((b) => b.map((v) => Math.round(v * 100)).join(",")).join(";");
    if (this.crystalBeams !== key) {
      this.crystalBeams = key;
      this.fx.remove((b) => b.tag === "crystal");
      const now = performance.now() / 1000;
      for (const [x0, y0, z0, x1, y1, z1, c] of beams) {
        const [from, to] = [[x0 - s.level.x0, y0 - s.level.y0, z0], [x1 - s.level.x0, y1 - s.level.y0, z1]] as [number, number, number][];
        const ends = [tile(x0, y0 + 0.01), tile(x1, y1 + 0.01)];
        const rgb = CRYSTAL.laser.colours[c] ?? CRYSTAL.laser.colours[4];
        this.fx.add("laserbeam", from, to, [to[0] - from[0], to[1] - from[1], to[2] - from[2]], Infinity, [rgb[0], rgb[1], rgb[2]], now, "crystal", () => ends.some((i) => this.sees(i)));
      }
    }
  }

  /** The cart between two ticks (it rides up to 17 tiles a second: `set_forceipol this 1`), its smoke and its fire. */
  private stepLore(s: State | null, dt: number) {
    const v = this.lore;
    if (!v || !s?.lore) return;
    const t = this.tickT();
    [v.cart, ...v.wagons].forEach((a, k) => {
      const to = v.to[k];
      const from = v.from[k] ?? to;
      if (!to) return;
      const far = Math.hypot(to[0] - from[0], to[1] - from[1]) > 4;
      const at = far ? to : to.map((x, i) => (i < 3 ? from[i] + (x - from[i]) * t : x));
      a.root.position.set(at[0], at[1], at[2]);
      a.root.rotation.set(0, at[3], at[4]);
      // Behind the back wall (the stretches that lead round: depth under 0) it isn't to be seen.
      a.root.visible = at[2] > 7.5 && this.sees(Math.max(0, Math.min(s.tiles.length - 1, Math.floor(-at[1] - this.oy + s.level.y0 - 0.01) * s.w + Math.floor(at[0] - this.ox + s.level.x0))));
      a.mixer?.update(dt);
    });
    for (const a of v.signs) a?.mixer?.update(dt);
    const p = v.cart.root.position;
    if (!v.cart.root.visible) return;
    // Its smoke while it has steam (change_particlesource this 0 11 {0 -0.5 0}), its fire on the last stretch (1 3).
    if (s.lore.power && s.lore.moving) this.particles.burst(11, new THREE.Vector3(p.x, p.y + 1.3, p.z), [0, 0.3, 0], 1);
    if (s.lore.crashed) this.particles.burst(3, new THREE.Vector3(p.x, p.y + 0.6, p.z), [0, 0, 0], 2);
  }

  /**
   * Capture the Flag's flags and corners (mpinfoobjs.tcl). A seat's flag (Flagge: capturetheflag.wehen, its cloth the
   * seat's banner, fahne_mp_<colour>, in place of the model's blue) stands at its point or where its carrier fell, or
   * rides its carrier's link point 7 (Flagge's scan and z_procs.tcl's CaptureTheFlag hack: `link_obj this $gnome 7`),
   * hung in the carrier's model as a tool in its hand is. At each seat's rescue point its mark on the floor
   * (CF_FlagRescuePoint: rescuepoint.standard) and the corner stone made there (CF_Ecke: ecke_verlies_a.standard).
   */
  private ctf: { flags: { a: Actor; obj: THREE.Object3D | null }[]; corners: Actor[] } | null = null;
  private dropCtf() {
    for (const f of this.ctf?.flags ?? []) f.obj?.removeFromParent(), this.scene.remove(f.a.root);
    for (const a of this.ctf?.corners ?? []) this.scene.remove(a.root);
    this.ctf = null;
  }
  private syncCtf(s: State) {
    const v = s.versus;
    if (v?.mode !== "CF" || !v.flags) return void (this.ctf && this.dropCtf());
    const corners = v.corners ?? [];
    if (!this.ctf || this.ctf.flags.length !== v.flags.length || this.ctf.corners.length !== corners.length * 2) {
      this.dropCtf();
      for (const m of ["capturetheflag.glb", "rescuepoint.glb", "ecke_verlies_a.glb"]) this.lazyModel(m, () => this.dropCtf());
      const flags = v.flags.map((f) => {
        const a = this.actor("Flagge", "capturetheflag.glb", () => this.box(0x8a2a20, 0.15, 1.6));
        const obj = a.root.userData.standIn ? null : (a.root.children[0] ?? null);
        const banner = bannerOf(s, ownerSide(s, f.owner));
        obj?.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          const m = mesh.material as THREE.MeshStandardMaterial;
          if (m.name !== "fahne_mp_blue" || banner === "fahne_mp_blue") return;
          const own = m.clone();
          own.userData = { ...m.userData, lit: false, own: true };
          lit(own);
          mesh.material = own;
          void this.texture(`${banner}.png`).then((t) => t && ((own.map = t), (own.needsUpdate = true)));
        });
        this.play(a, "wehen");
        return { a, obj };
      });
      this.ctf = {
        flags,
        corners: corners.flatMap((c) => {
          const [x, y] = this.spot(s, c.at, c.dx);
          const z = c.z !== undefined ? c.z * 0.5 + 7 : Z.building;
          return [
            this.actor("CF_FlagRescuePoint", "rescuepoint.glb", () => this.box(0x806040, 1, 0.02)),
            this.actor("CF_Ecke", "ecke_verlies_a.glb", () => this.box(0x606060, 0.5, 0.2)),
          ].map((a) => (a.root.position.set(x, y, z), this.play(a, "standard"), a));
        }),
      };
    }
    corners.forEach((c, k) => {
      for (const a of this.ctf!.corners.slice(k * 2, k * 2 + 2)) a.root.visible = this.sees(c.at);
    });
  }
  /** The flags each frame: one carried rides its carrier's link point 7 as the carrier moves; one lying waves there. */
  private stepCtf(s: State | null, dt: number) {
    const v = s?.versus;
    if (!this.ctf || !s || !v?.flags) return;
    v.flags.forEach((f, k) => {
      const d = this.ctf!.flags[k];
      if (!d) return;
      const carrier = f.carrier !== undefined ? this.gnomes.get(f.carrier) : undefined;
      const link = carrier && d.obj ? this.linkLocal(carrier, "7") : null;
      if (link && d.obj) {
        if (d.obj.parent !== link.model) link.model.add(d.obj), d.obj.scale.set(1, 1, 1);
        d.obj.position.set(link.p[0], link.p[1], link.p[2]);
        d.obj.rotation.set(-link.p[3], -link.p[4], -link.p[5], "YXZ");
        d.a.root.visible = false;
      } else {
        if (d.obj && d.obj.parent !== d.a.root) d.a.root.add(d.obj), d.obj.position.set(0, 0, 0), d.obj.rotation.set(0, 0, 0), d.obj.scale.set(MODEL_SCALE, MODEL_SCALE, -MODEL_SCALE);
        const [x, y] = this.spot(s, f.at, f.dx);
        d.a.root.position.set(x, y, f.z !== undefined ? f.z * 0.5 + 7 : Z.building);
        d.a.root.visible = this.sees(f.at);
      }
      d.a.mixer?.update(dt);
    });
    for (const a of this.ctf.corners) a.mixer?.update(dt);
  }

  private syncLifts(s: State) {
    const seen = new Set<number>();
    for (const e of s.elevators ?? []) {
      seen.add(e.id);
      let l = this.lifts.get(e.id);
      if (!l) {
        const look = LIFT_LOOK[e.fast ? "steam" : e.beam ? "crystal" : "wood"];
        for (const m of [look.drive[1], look.cab[1]])
          this.lazyModel(m, () => {
            const old = this.lifts.get(e.id);
            if (old && (old.drive?.root.userData.standIn || old.cab.root.userData.standIn)) this.dropLift(old), this.lifts.delete(e.id);
          });
        // (A colony's own drive is its building, drawn with the buildings.)
        const drive = e.building ? null : this.actor(look.drive[0], look.drive[1], () => this.box(0x7a6a50, 0.8, 0.5));
        const cab = this.actor(look.cab[0], look.cab[1], () => this.box(0x8a7a60, 0.9, 0.15));
        const [x, y] = this.spot(s, e.at, 0.5);
        drive?.root.position.set(x, y, LIFT_Z);
        cab.root.position.set(x, y - 1, LIFT_Z);
        if (drive) this.play(drive, "standard");
        this.play(cab, "standard");
        l = { drive, cab, last: e.cab };
        this.lifts.set(e.id, l);
      }
      const show = this.sees(e.at);
      l.cab.root.visible = show;
      // Its drive runs while the cabin moves or carries (lift_up / lift_down: the wooden and steam drives' anim; the
      // crystal one's is its standard), a colony's own drive too.
      const drive = l.drive ?? (e.building !== undefined ? this.things.get(e.building) : undefined);
      if (l.drive) l.drive.root.visible = show;
      if (drive && drive.clips.has("anim")) this.play(drive, Math.abs(e.cab - l.last) > 1e-6 || e.rider !== null ? "anim" : "standard");
      l.last = e.cab;
    }
    for (const [id, l] of this.lifts) if (!seen.has(id)) this.dropLift(l), this.lifts.delete(id);
  }
  private dropLift(l: { drive: Actor | null; cab: Actor }) {
    if (l.drive) this.scene.remove(l.drive.root);
    this.scene.remove(l.cab.root);
  }

  /** The cabins this frame: under their rider (between ticks), else at their row. */
  private liftFrame(s: State) {
    for (const e of s.elevators ?? []) {
      const l = this.lifts.get(e.id);
      if (!l) continue;
      const rider = e.rider !== null ? this.gnomes.get(e.rider) : undefined;
      const g = e.rider !== null ? s.gnomes.find((x) => x.id === e.rider) : undefined;
      let y: number;
      if (rider && g && liftAt(s, g.at) === e && g.stepLen && !g.pivot) y = rider.root.position.y;
      else y = -(this.oy + e.cab + 1);
      l.cab.root.position.y += (y - l.cab.root.position.y) * 0.5;
    }
  }

  /** The cave skins put up (by stamp), and the skin models by file (null while loading or missing). */
  private firePuff = 0;
  private skins = new Map<string, THREE.Group>();
  private skinModels = new Map<string, Promise<GLTF | null>>();
  private skinSig = "";

  /**
   * Cave skins (Diggles-Unity DIGGING_MECHANIC.md §9 A, the map beautifier; dummy_auskleidung.tcl): when the last cell
   * of a stamped cave is dug out, the jungle's skin set for its size (Urw_caves_<size>_<variant>_<detail>, details
   * a, b, c, one variant for all) goes up where the original's own cave templates stand each piece
   * (`CAVE_SKIN`): the beams' frame round the opening on the rock's front face, the boards and fence on the back wall.
   */
  private syncCaveSkins(s: State) {
    // The finished caves (dug out to the cave's depth, the lips a tunnel: state.ts caveDug). One grown into a bigger
    // one loses its skin: its beams and boards stood on inside the new cave (2026-11-17 20:47 "old supports
    // should disappear").
    const dug = sides(s).flatMap((p) => (p.caveStamps ?? []).filter((c) => caveDug(s, c.size, c.x, c.y)));
    const sig = dug.map((c) => `${c.size},${c.x},${c.y}`).join(";");
    if (sig === this.skinSig) return;
    this.skinSig = sig;
    const tiles = dug.map((c) => new Set(caveTiles(s, c.size, c.x, c.y) ?? []));
    const live = dug.filter((c, i) => !dug.some((o, k) => k !== i && (o.size > c.size || (o.size === c.size && k > i)) && [...tiles[i]].some((t) => tiles[k].has(t))));
    const keys = new Set(live.map((c) => `${c.size},${c.x},${c.y}`));
    for (const [key, group] of this.skins) if (!keys.has(key)) this.scene.remove(group), this.skins.delete(key);
    {
      for (const c of live) {
        const key = `${c.size},${c.x},${c.y}`;
        if (this.skins.has(key)) continue;
        const group = new THREE.Group();
        // One variant for the whole set (the engine's shared pick), from where the cave is.
        const variant = "abc"[(((c.x * 31 + c.y * 17) % 3) + 3) % 3];
        for (const [detail, dx, up, z] of CAVE_SKIN[`${c.size + 1}_${variant}`] ?? []) {
          const file = `models/urw_caves_${c.size + 1}_${variant}_${detail}.glb`;
          const put = (m: GLTF | null) => {
            if (!m) return;
            const o = m.scene.clone(true);
            o.scale.set(MODEL_SCALE, MODEL_SCALE, -MODEL_SCALE);
            // From the opening's middle and its floor (the stamp's x, the row under its y), at the template's depth.
            o.position.set(s.level.x0 + c.x + dx - 0.5, -(s.level.y0 + c.y + 1 - up), z * 0.5 + 7);
            group.add(o);
          };
          if (!this.skinModels.has(file)) this.skinModels.set(file, gltf(this.files, file));
          void this.skinModels.get(file)!.then(put);
        }
        this.scene.add(group);
        this.skins.set(key, group);
      }
    }
  }

  /** The light texture's key (the tiles and the torches it was made for), and the torches drawn. */
  private lightKey = "";
  /** The light textures, for probes to read. */
  readonly light = LIGHT;
  private torchModel: GLTF | null | undefined;
  private torches = new Map<number, THREE.Object3D>();
  private flame = flameTexture();
  private torchPuff = 0;

  /**
   * The level's light (TUNNEL_TORCH_LIGHTING_RE §0, §6): every tile's base light (the sky above the sky line, a fifth
   * below it) plus each torch's (class_light r 6, {0.9 0.9 0.8}, half a tile above it), falling off to nothing at 6
   * tiles; into LIGHT, which every lit material multiplies in. And the torches themselves (licht.3db fackel) on the
   * back wall, with a flame.
   */
  /** The lights' map as last made (its pools' key), kept so the fog alone moving rewrites only its veil. */
  private lit: { key: string; w: number; h: number; data: Uint8Array; tex: THREE.Texture } | null = null;
  private edgeOurs: THREE.DataTexture | null = null;
  private syncLight(s: State) {
    const fog = this.fogOf(s);
    const placed = this.scenery?.lights ?? [];
    // Two halves: the lights' pools (the tiles, the torches, the templates' lights: they change with digging and
    // building) and the fog over them (its bytes change every fog tick). The fog alone moving redoes only the veil's
    // strength and the black's edge, into the textures there are: all of it again at every fog tick, with five new
    // textures, was the page's biggest single piece of work in a grown colony (2026-11-22, the owner's S22).
    // (A reflector whose crystal the beam lights shines: Reflektor change_light at its link, 3.0, {0.1 0.3 1.0}.)
    const shining = (s.story.crystal?.reflectors ?? []).filter((r) => r.lit);
    // The things' own lights (a campfire, a workshop's fire, an opened chest; what a scene's change_light makes of them).
    const own = this.ownLights(s);
    const poolKey = this.tileKey + "|" + s.torches.join(",") + "|" + placed.length + "|" + shining.map((r) => `${r.x},${r.y}`).join(";") + "|" + own.map((l) => [l.x, l.y, l.z, l.r, ...l.rgb].map((v) => v.toFixed(2)).join(",")).join(";");
    const key = poolKey + "|" + (fog ? this.fogKey(s) : "");
    if (key === this.lightKey) return;
    this.lightKey = key;
    const { w, h } = s;
    // The grey fog's strength (alpha; lit() turns it into the original's veil, deeper = greyer).
    const veil = (fb: number) => (fb === 0 || fb >= 0xe3 ? 0 : fb < 0x80 ? 255 : 255 - 2 * Math.min(128, Math.floor((fb - 0x80) * 1.3)));
    const lit = this.lit;
    if (lit && lit.key === poolKey && lit.w === w && lit.h === h && lit.tex === LIGHT.map.value) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) lit.data[((h - 1 - y) * w + x) * 4 + 3] = fog ? veil(fog[y * w + x]) : 0;
      lit.tex.needsUpdate = true;
    } else {
    // Per tile: the lights' sum (the engine's law, level3d.ts lit: c · exp(−2 d² / R²), c = colour × 31 / 2, cut off
    // at R) and where it comes from (the lights' middle, weighted by what each gives), over the tiles within each
    // light's radius only (the whole map's width times every torch was too much to light tile by tile).
    const sum = new Float32Array(w * h * 3);
    // Two of each below: the lights left of the tile's middle, and those right of it (LIGHT.side says why).
    const from = new Float32Array(w * h * 8);
    // And how much of it comes from one side: the lights' directions added up, each by what it gives, seen from the
    // tile's own back wall. One torch: all of it. Between two torches the back wall is lit at a flat angle by both,
    // never as if one hung right before it (the lights' middle would say so: a shaft with torches every few tiles was
    // one white stripe).
    const dir = new Float32Array(w * h * 6);
    const back = new Float32Array(w * h).fill(NaN);
    const backOf = (i: number) => {
      if (Number.isNaN(back[i])) back[i] = this.terrain?.backAt(this.ox + (i % w) + 0.5, -(this.oy + Math.floor(i / w) + 0.5)) ?? Z.gnome - 1;
      return back[i];
    };
    this.lamps = [];
    const pool = (lx: number, ly: number, lz: number, R: number, rgb: readonly [number, number, number]) => {
      this.lamps.push({ x: this.ox + lx, y: -(this.oy + ly), z: lz, r: R });
      const c = rgb.map((v) => Math.floor(v * 31) * 0.5);
      for (let y = Math.max(0, Math.floor(ly - R)); y <= Math.min(h - 1, Math.ceil(ly + R)); y++)
        for (let x = Math.max(0, Math.floor(lx - R)); x <= Math.min(w - 1, Math.ceil(lx + R)); x++) {
          const d = Math.hypot(x + 0.5 - lx, y + 0.5 - ly);
          if (d >= R) continue;
          const k = Math.exp((-2 * d * d) / (R * R));
          const i = y * w + x;
          (sum[i * 3] += c[0] * k), (sum[i * 3 + 1] += c[1] * k), (sum[i * 3 + 2] += c[2] * k);
          const wgt = (c[0] + c[1] + c[2]) * k;
          const f = i * 8 + (lx - x - 0.5 < 0 ? 0 : 4);
          (from[f] += (lx - x - 0.5) * wgt), (from[f + 1] += (ly - y - 0.5) * wgt), (from[f + 2] += lz * wgt), (from[f + 3] += wgt);
          const dz = lz - backOf(i);
          const n = wgt / (Math.hypot(d, dz) || 1);
          const e = i * 6 + (lx - x - 0.5 < 0 ? 0 : 3);
          (dir[e] += (lx - x - 0.5) * n), (dir[e + 1] += (ly - y - 0.5) * n), (dir[e + 2] += dz * n);
        }
    };
    // A torch's light: class_light {0 -0.5 1.0} 6 {0.9 0.9 0.8}: half a tile over the torch and half a tile out from
    // the wall it hangs on (the engine halves a light's depth: 0.505 render units before the wall face, docs/engine-re.md
    // "A torch's light on the walls").
    for (const t of s.torches) {
      const lx = this.torchX(s, t);
      const [wx, wy] = this.spot(s, t, lx - (t % w));
      pool(lx, Math.floor(t / w) + 0.5 - 0.7 - 0.5, this.torchZ(wx, wy) + 0.455, TORCH.radius, [0.9, 0.9, 0.8]);
    }
    // The templates' own lights (class_light: a cave's light sources, the trolls' fire bowls), a pool as a torch's.
    // Before the rock behind them, as a torch (at the gnomes' depth they were behind a shallow cave's back wall, which
    // then took a tenth of their light and of every torch's near them).
    for (const p of placed) pool(p.x - this.ox, p.y - this.oy, Math.max(Z.gnome, (this.terrain?.backAt(p.x, -p.y) ?? Z.gnome - 1) + 0.505), p.r, p.rgb as [number, number, number]);
    for (const r of shining) pool(r.x - s.level.x0, r.y - s.level.y0 - CRYSTAL.laser.lift.reflector, slabZ(r.z), 3, [0.1, 0.3, 1.0]);
    for (const l of own) pool(l.x - this.ox, -l.y - this.oy, l.z, l.r, l.rgb);
    // Packed into bytes (level3d.ts LIGHT says how), so the textures stay small and smooth on every phone.
    const data = new Uint8Array(w * h * 4);
    const dirs = new Uint8Array(w * h * 4);
    const one = new Uint8Array(w * h * 4).fill(255);
    const sides = new Uint8Array(w * h * 4);
    const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const o = ((h - 1 - y) * w + x) * 4;
        data[o] = byte(sum[i * 3] * 4);
        data[o + 1] = byte(sum[i * 3 + 1] * 4);
        data[o + 2] = byte(sum[i * 3 + 2] * 4);
        data[o + 3] = fog ? veil(fog[i]) : 0;
        // Each side's middle (a side without lights takes the other's, so the texture blends smoothly into it).
        const wl = from[i * 8 + 3];
        const wr = from[i * 8 + 7];
        const mid = (g: number, k: number) => {
          const b = from[i * 8 + g * 4 + 3] ? g : 1 - g;
          const wg = from[i * 8 + b * 4 + 3];
          return wg ? from[i * 8 + b * 4 + k] / wg : k === 2 ? Z.gnome : 0;
        };
        dirs[o] = byte((mid(0, 0) + 8) * 16);
        dirs[o + 1] = byte((mid(0, 1) + 8) * 16);
        dirs[o + 2] = byte(mid(0, 2) * 16);
        sides[o] = byte((mid(1, 0) + 8) * 16);
        sides[o + 1] = byte((mid(1, 1) + 8) * 16);
        sides[o + 2] = byte(mid(1, 2) * 16);
        sides[o + 3] = byte((wl + wr ? wl / (wl + wr) : 1) * 255);
        if (wl) one[o] = byte((Math.hypot(dir[i * 6], dir[i * 6 + 1], dir[i * 6 + 2]) / wl) * 255);
        if (wr) one[o + 1] = byte((Math.hypot(dir[i * 6 + 3], dir[i * 6 + 4], dir[i * 6 + 5]) / wr) * 255);
        // The base light B: baselight × 16 + 64 (20 under the sky, 4 underground), halved.
        dirs[o + 3] = byte((baseLight(s, i) * 20 * 16 + 64) / 2);
      }
    const olds = [LIGHT.map.value, LIGHT.from.value, LIGHT.side.value, LIGHT.one.value];
    const texOf = (d: Uint8Array<ArrayBuffer>) => {
      const tex = new THREE.DataTexture(d, w, h, THREE.RGBAFormat);
      tex.magFilter = tex.minFilter = THREE.LinearFilter;
      tex.needsUpdate = true;
      return tex;
    };
    LIGHT.map.value = texOf(data);
    LIGHT.from.value = texOf(dirs);
    LIGHT.side.value = texOf(sides);
    LIGHT.one.value = texOf(one);
    for (const o of olds) o.dispose();
    this.lit = { key: poolKey, w, h, data, tex: LIGHT.map.value };
    }
    // Per tile corner: 255 where a never-seen tile meets it (the engine's corner light scale −128, the engine's S < 0
    // branch), filtered across the tiles, so an explored tile fades to black at the edge of the unknown.
    const edgeOld = LIGHT.edge.value as THREE.DataTexture;
    const edgeFits = edgeOld.image.width === w + 1 && edgeOld.image.height === h + 1 && this.edgeOurs === edgeOld;
    const edge = edgeFits ? (edgeOld.image.data as Uint8Array<ArrayBuffer>).fill(0) : new Uint8Array((w + 1) * (h + 1) * 4);
    if (fog)
      for (let cy = 0; cy <= h; cy++)
        for (let cx = 0; cx <= w; cx++) {
          let dark = false;
          for (const [dx, dy] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) {
            const x = cx + dx;
            const y = cy + dy;
            if (x >= 0 && y >= 0 && x < w && y < h && fog[y * w + x] === 0) dark = true;
          }
          if (dark) edge[((h - cy) * (w + 1) + cx) * 4] = 255;
        }
    if (edgeFits) edgeOld.needsUpdate = true;
    else {
      const edgeTex = new THREE.DataTexture(edge, w + 1, h + 1, THREE.RGBAFormat);
      edgeTex.magFilter = edgeTex.minFilter = THREE.LinearFilter;
      edgeTex.needsUpdate = true;
      LIGHT.edge.value = this.edgeOurs = edgeTex;
      edgeOld.dispose();
    }
    LIGHT.rect.value.set(this.ox, this.oy, w, h);
    // The torches.
    if (this.torchModel === undefined) {
      this.torchModel = null;
      // (The torches hung before it came stood as stand-in sticks for good: a loaded game's every torch. They are
      // made again with it.)
      gltf(this.files, "models/fackel.glb").then((m) => {
        this.torchModel = m;
        if (m) for (const root of this.torches.values()) this.scene.remove(root);
        if (m) this.torches.clear();
        this.lightKey = "";
        if (this.s) this.syncLight(this.s);
      });
    }
    for (const t of s.torches) {
      if (this.torches.has(t)) continue;
      const root = new THREE.Group();
      if (this.torchModel) {
        const m = this.torchModel.scene.clone(true);
        m.scale.set(MODEL_SCALE, MODEL_SCALE, -MODEL_SCALE);
        root.add(m);
      } else root.add(this.box(0x6a4a2a, 0.06, 0.3));
      // The flame (the original's particle 2 over the torch head) and the warm glow it throws on the wall round it.
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flame, color: 0xff9030, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.45 }));
      glow.scale.set(2.2, 2.2, 1);
      glow.position.set(0, TORCH_FLAME.up, 0.05);
      root.add(glow);
      root.userData.glow = glow;
      // On the back wall of its tile, 0.2 to 1.2 tiles above the feet (the glow drop), snapped onto the face.
      const [x, y] = this.spot(s, t, this.torchX(s, t) - (t % s.w));
      root.position.set(x, y + 0.7, this.torchZ(x, y));
      this.scene.add(root);
      this.torches.set(t, root);
    }
    for (const [t, root] of this.torches) {
      if (!s.torches.includes(t)) {
        this.scene.remove(root);
        this.torches.delete(t);
        continue;
      }
      // The shaft may have been one tile wide when the torch was hung: its place follows the digging.
      const tx = this.spot(s, t, this.torchX(s, t) - (t % s.w))[0];
      if (Math.abs(root.position.x - tx) > 0.01) root.position.x = tx;
      // Its wall dug further back (a cave through its tunnel): it settles onto the new face, as the original's
      // torch does every 16th picture (set_snaptowall's z-settle, LADDER_ELEVATOR_DOOR_RE §4), instead of hanging in
      // the air where the tunnel's wall was (2026-11-11: "decorative elements from tunnel left over after cave dug").
      if (this.terrain) root.position.z = this.torchZ(root.position.x, root.position.y - 0.7);
    }
  }

  /**
   * The fog as the original draws it (FOG_OF_WAR_RE §4): black where never seen, a grey haze where seen before, clear
   * in sight, the haze thinning over the fade's upper half (fogFactor); smooth across tile edges (the texture's
   * bilinear filter, as the original's per-corner values). What lies in the fog isn't shown (objects render at 128+).
   */
  private syncFog(s: State) {
    const f = this.fogOf(s);
    if (!f) {
      if (this.fog) this.fog.mesh.visible = false;
      return;
    }
    const R = JungleScene.FOG_SUB;
    if (!this.fog || this.fog.tex.image.width !== s.w * R || this.fog.tex.image.height !== s.h * R) {
      if (this.fog) this.scene.remove(this.fog.mesh), this.fog.tex.dispose();
      const data = new Uint8Array(s.w * R * s.h * R * 2);
      const tex = new THREE.DataTexture(data, s.w * R, s.h * R, THREE.RGFormat);
      // Opaque black over every never-seen tile, as the engine's black quads (FOG_OF_WAR_RE §1), and from there a
      // soft fall to nothing over half a tile of the explored side, R texels a tile, filtered: one texel a tile drawn
      // nearest was a staircase of hard squares (2026-11-19 21:58 "Black fog of war too blocky"). The unknown tile
      // itself stays all black (a filtered texel a tile let half of each edge tile's rock show through, 2026-11-12).
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearFilter;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: tex, transparent: true, depthTest: false, depthWrite: false }));
      mesh.position.set(this.ox + s.w / 2, -(this.oy + s.h / 2), Z.face + 0.05);
      mesh.renderOrder = 1.5;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.fog = { mesh, tex, data, key: "", black: new Uint8Array(0) };
    }
    const fog = this.fog;
    fog.mesh.visible = true;
    const key = this.fogKey(s);
    if (key !== fog.key) {
      fog.key = key;
      // Redrawn only when the black changed (the fog's bytes change every fog tick, its black seldom).
      const black = new Uint8Array(s.w * s.h);
      for (let i = 0; i < black.length; i++) black[i] = f[i] === 0 ? 1 : 0;
      if (black.length !== fog.black.length || black.some((v, i) => v !== fog.black[i])) {
        fog.black = black;
        blackVeil(fog.data, black, s.w, s.h, R);
        fog.tex.needsUpdate = true;
      }
    }
    const show = (tile: number) => f[tile] >= 0x80;
    // The rings are seen in the grey veil too (Ringe.tcl obj_init: set_viewinfog 1; FOG_OF_WAR_RE: such an object is
    // drawn at any fog above black).
    // Items and mushrooms are drawn as the seat knows them (syncThings: `apparent`): in the grey veil as last seen
    // (they are viewinfog objects: the original keeps their ghosts, FOG_OF_WAR_RE §4 CDummyObjMgr).
    for (const b of s.buildings) if (b.owner !== this.seat) this.things.get(b.id)?.root && (this.things.get(b.id)!.root.visible = show(b.y * s.w + b.x));
    for (const c of s.creatures) this.creatures.get(c.id)?.root && (this.creatures.get(c.id)!.root.visible = show(c.at));
    for (const g of s.gnomes) if (g.owner !== this.seat) this.gnomes.get(g.id)?.root && (this.gnomes.get(g.id)!.root.visible = show(g.at));
    // A torch is drawn only where the seat sees now (an object renders at 0x80 and up, its flame at 0x81: FOG_OF_WAR_RE
    // §1; The owner 11-08 22:28 "don't show glowing torches behind the veil").
    for (const [t, root] of this.torches) root.visible = f[t] >= 0x80;
  }

  /** Whether the seat sees a tile now (picking takes only what is shown). */
  sees(tile: number): boolean {
    const f = (this.s ? this.fogOf(this.s) : undefined);
    return !f || f[tile] >= 0x80;
  }

  /** The dig tool's cursor over these tiles (rules' coordinates): green where a mark goes, red where it can't; or none. */
  showBrush(cells: { x: number; y: number; ok: boolean; erase?: boolean }[] | null, outline = false, pending = false) {
    const list = cells ?? [];
    this.brush.pending(pending && list.length > 0);
    const w = this.s?.w ?? 1;
    // The original's hover is the green ring (the engine outline mode), a drag fills; refused cells red-orange;
    // the eraser a grey brush.
    const erase = list.some((b) => b.erase);
    this.brush.set(new Map(list.map((b) => [b.y * w + b.x, b.ok ? 1 : 9])), w, erase ? MARK.erase : MARK.plan, erase ? MARK.erase : MARK.bad, outline && !erase, this.ox, this.oy, Z.face + 0.15);
  }

  /**
   * The things to shine (by id: a gnome, creature, item, mushroom or building) and in which colour: the original's
   * aura (the SelHoverGlow pass, CDisplay_DrawObjects the engine; Diggles-Unity AuraBandRenderer): the
   * model's current frame projected to the screen, the 2D convex hull of it, and a soft band round the hull, the hull
   * line in the colour fading to nothing 20 px outside and 10 px inside (600-line pixels), added over everything
   * (the owner 11-09 01:09: "a 2d convex contour around the cast of the 3d model to the camera plane"); a selected gnome also
   * shows its health over its head (22:27).
   */
  showGlow(list: { id: number; color: number }[]) {
    const key = list.map((g) => `${g.id}:${g.color}`).join();
    if (key === this.glowKey) return;
    this.glowKey = key;
    this.auraColors = new Map(list.map((g) => [g.id, g.color]));
    this.glowing = new Set(this.auraColors.keys());
    this.placeHalos();
    this.placeWork();
    this.placeSigns();
  }
  private glowKey = "";
  private glowing = new Set<number>();
  private auraColors = new Map<number, number>();
  /** The aura's own screen-space scene (pixels, y up), drawn over the picture. */
  private aura = (() => {
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
    const geo = new THREE.BufferGeometry();
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
    mesh.frustumCulled = false;
    scene.add(mesh);
    return { scene, camera, mesh };
  })();

  /**
   * An actor's glow envelope on the screen: the convex hull of what is drawn of it this frame (its vertices as the morph
   * targets blend now), in the canvas's pixels (y up), and the width of the glow's band round it. The aura draws it,
   * and the pointer picks by it (pickAt): what shines when hovered is exactly what a click there takes (2026-11-19
   * "Way too big hitboxes for stuff. Can be the size of glow envelope or model itself").
   */
  private envelope(root: THREE.Object3D, width: number, height: number, hat: THREE.Object3D | null = null): { hull: [number, number][]; band: number } | null {
    const k = height / 600;
    const v = new THREE.Vector3();
    const t = new THREE.Vector3();
    // The current frame's vertices (the morph targets as they blend now), a few hundred of them, on the screen.
    const pts: [number, number][] = [];
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (o as THREE.Sprite).isSprite || !m.visible) return;
      // The clips' prop points (one moving vertex each: where a tool or a partner goes) are no part of the body:
      // they pulled the band out into a wide triangle around the gnome.
      if (/_prop\d+$/.test(m.name)) return;
      // Only what is drawn: a hat or tool put away is hidden by its holder, not by itself (2026-11-11: "glow
      // contour still broken with the miner hat").
      let onHat = false;
      for (let q: THREE.Object3D | null = o; q && q !== root; q = q.parent) {
        if (q !== o && !q.visible) return;
        if (q === hat) onHat = true;
      }
      const pos = m.geometry.getAttribute("position");
      if (!pos) return;
      const morphs = m.geometry.morphAttributes.position;
      const infl = m.morphTargetInfluences;
      const step = Math.max(1, Math.floor(pos.count / 160));
      for (let i = 0; i < pos.count; i += step) {
        v.fromBufferAttribute(pos, i);
        // A hat counts as far as it sits on the head: the miner's helmet has its lamp's light a tile out in front
        // (muetze_stein: a part reaching 202 units forward), which is no part of the gnome's outline.
        if (onHat && v.z < -100) continue;
        if (morphs && infl)
          for (let j = 0; j < morphs.length; j++) {
            if (!infl[j]) continue;
            t.fromBufferAttribute(morphs[j], i);
            if (m.geometry.morphTargetsRelative) v.addScaledVector(t, infl[j]);
            else v.lerp(t, infl[j]);
          }
        v.applyMatrix4(m.matrixWorld).project(this.camera);
        if (v.z < 1) pts.push([((v.x + 1) / 2) * width, ((v.y + 1) / 2) * height]);
      }
    });
    if (pts.length < 3) return null;
    const hull = convexHull(pts);
    if (hull.length < 3) return null;
    // The band in step with the thing's size on screen, not fixed pixels: zoomed out a gnome is small, and a
    // 20-pixel glow buried it (the owner 11-09 08:15 "way too much glow around diggle esp on zoom out").
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of hull) (lo = Math.min(lo, p[1])), (hi = Math.max(hi, p[1]));
    return { hull, band: Math.min(14 * k, (hi - lo) * 0.12) };
  }

  /** The aura band of every shining actor, as triangles in the canvas's pixels; false when there is none. */
  private buildAura(width: number, height: number): boolean {
    const P: number[] = [];
    const C: number[] = [];
    const k = height / 600;
    for (const [id, color] of this.auraColors) {
      const a = this.actorOf(id);
      if (!a || !a.root.visible) continue;
      const env = this.envelope(a.root, width, height, (a as GnomeActor).head?.hat ?? null);
      if (!env) continue;
      const hull = env.hull;
      const n = hull.length;
      const c = new THREE.Color(color);
      // Outward normals at the hull's corners (counter-clockwise hull: the edge's right side is outside).
      const norm = hull.map((p, i) => {
        const a0 = hull[(i + n - 1) % n];
        const b0 = hull[(i + 1) % n];
        const e1 = [p[0] - a0[0], p[1] - a0[1]];
        const e2 = [b0[0] - p[0], b0[1] - p[1]];
        const n1 = [e1[1], -e1[0]];
        const n2 = [e2[1], -e2[0]];
        const l1 = Math.hypot(n1[0], n1[1]) || 1;
        const l2 = Math.hypot(n2[0], n2[1]) || 1;
        const x = n1[0] / l1 + n2[0] / l2;
        const y = n1[1] / l1 + n2[1] / l2;
        const l = Math.hypot(x, y) || 1;
        return [x / l, y / l];
      });
      const at = (i: number, d: number) => [hull[i][0] + norm[i][0] * d, hull[i][1] + norm[i][1] * d];
      const quad = (a0: number[], b0: number[], b1: number[], a1: number[], alpha0: number, alpha1: number) => {
        for (const [p, al] of [[a0, alpha0], [b0, alpha0], [b1, alpha1], [a0, alpha0], [b1, alpha1], [a1, alpha1]] as [number[], number][]) {
          P.push(p[0], p[1], 0);
          C.push(c.r, c.g, c.b, al);
        }
      };
      // Mostly outside the gnome and not at full strength: the inner band washed its body white.
      const out = env.band;
      const inn = Math.min(4 * k, env.band / 3);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        quad(hull[i], hull[j], at(j, out), at(i, out), 0.75, 0);
        quad(hull[i], hull[j], at(j, -inn), at(i, -inn), 0.75, 0);
      }
    }
    if (!P.length) return false;
    const g = this.aura.mesh.geometry;
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(P), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(C), 4));
    g.computeBoundingSphere();
    const cam = this.aura.camera;
    if (cam.right !== width || cam.top !== height) (cam.right = width), (cam.top = height), cam.updateProjectionMatrix();
    return true;
  }

  private actorOf(id: number): Actor | undefined {
    // A treasure barrel too: its glow on hover and while a gnome is told to kick it (the owner 11-10 18:57).
    const barrel = this.barrels.get(id) ?? this.boulders.get(id);
    return this.gnomes.get(id) ?? this.creatures.get(id) ?? this.things.get(id) ?? (barrel ? ({ root: barrel } as unknown as Actor) : undefined);
  }

  /**
   * A gnome's health over its head: the engine's own info icon (docs/engine-re.md "Icon atlases": type 0,
   * Texture/Misc/hearts.tga, 16 steps of a tube from red over yellow to green, cell round(hitpoints · 15)), which it
   * shows for ten seconds when the gnome is added to the selection and when it is hurt.
   */
  private bars = new Map<number, THREE.Sprite>();
  private barUntil = new Map<number, number>();
  private barSeen = new Map<number, { glow: boolean; hp: number }>();
  private energy: Promise<THREE.Texture | null> | null = null;
  private placeHalos() {
    const s = this.s;
    // A creature in a fight too: its health over it while it glows red (2026-11-10 21:48 "it should have the health
    // bar showing during the fight").
    const red = (id: number) => this.creatures.has(id) && this.auraColors.get(id) === 0xff0000;
    // Ten seconds from its selection and from each hurt (the manual, en-12, has it float over a hurt gnome).
    const now = performance.now();
    const hurt = new Set<number>();
    if (s && !this.cutscene)
      for (const g of s.gnomes) {
        if (g.owner !== this.seat || g.baby || g.hp <= 0 || !this.gnomes.get(g.id)?.root.visible) continue;
        const was = this.barSeen.get(g.id);
        const glow = this.glowing.has(g.id);
        if ((glow && !was?.glow) || (was && g.hp < was.hp - 0.001)) this.barUntil.set(g.id, now + 10000);
        this.barSeen.set(g.id, { glow, hp: g.hp });
        if ((this.barUntil.get(g.id) ?? 0) > now) hurt.add(g.id);
      }
    const shown = (id: number) => hurt.has(id) || (this.glowing.has(id) && red(id));
    for (const [id, b] of this.bars) if (!shown(id)) this.scene.remove(b), this.bars.delete(id);
    if (!s) return;
    this.energy ??= this.files("gui/misc/hearts.png")
      .then(async (b) => {
        if (!b) return null;
        const t = new THREE.Texture(await createImageBitmap(new Blob([b as BlobPart], { type: "image/png" }), { imageOrientation: "flipY" }));
        t.colorSpace = THREE.SRGBColorSpace;
        t.flipY = false;
        t.needsUpdate = true;
        return t;
      })
      .catch(() => null);
    for (const id of new Set([...[...this.glowing].filter(red), ...hurt])) {
      const c = red(id) ? s.creatures.find((x) => x.id === id) : undefined;
      const a = c ? this.creatures.get(id) : this.gnomes.get(id);
      const g = c ? { hp: c.hp / CREATURE[c.kind].hp } : s.gnomes.find((x) => x.id === id && x.owner === this.seat);
      if (!a || !g) continue;
      let b = this.bars.get(id);
      if (!b) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true }));
        sp.renderOrder = 4;
        sp.visible = false;
        this.scene.add(sp);
        this.bars.set(id, sp);
        b = sp;
        void this.energy.then((t) => {
          if (!t) return;
          sp.material.map = t.clone();
          sp.material.map.repeat.set(0.25, 0.25);
          sp.material.needsUpdate = true;
          sp.visible = true;
          sp.userData.frame = -1;
        });
      }
      const p = a.root.position;
      // The first of its info row: the needs' symbols sit beside it (placeSigns).
      const beside = c || !("id" in g) ? 0 : this.infoCells(g as Gnome, performance.now()).length;
      b.position.set(p.x - (beside / 2) * ICONS.step, p.y + (c ? (c.kind === "Troll" ? 2.3 : 1.25) : ICONS.top + ICONS.info), p.z);
      b.scale.set(ICONS.size, ICONS.size, 1);
      // The frame for its health: 0..15 as the list's (round(hp · 15)), 4 to a row from the top.
      const life = Math.max(0, Math.min(15, Math.round(g.hp * 15)));
      const map = b.material.map;
      if (map && b.userData.frame !== life) {
        b.userData.frame = life;
        map.offset.set((life % 4) * 0.25, 1 - (Math.floor(life / 4) + 1) * 0.25);
      }
    }
  }

  /**
   * What a gnome is working at, as a row of the HUD's icons over it (the original's set_objworkicons, z_events.tcl:
   * `arrow_up <thing>` going to pick a thing up, `arrow_down` putting it down, `Axt <thing>` at a mushroom,
   * `Spitzhacke` digging, `Hammer <workplace>` setting one up, `<workplace> Hammer <product>` at work there,
   * `question <workplace>` thinking a thing out, `<thing> arrow_right <workplace>` carrying to it). The engine draws
   * them over every gnome in sight for as long as the task runs, selected or not (docs/engine-re.md "Info and work
   * icons over objects").
   */
  private workRows = new Map<number, { key: string; sprites: THREE.Sprite[] }>();
  private workIcons(s: State, g: Gnome): string[] {
    const j = g.job;
    if (!j) return [];
    const kindOf = (id: number) => {
      const it = s.items.find((i) => i.id === id);
      return it ? [it.kind === "Kiste" && it.holds ? it.holds : it.kind] : [];
    };
    const place = (id: number) => s.buildings.find((b) => b.id === id);
    if (j.j === "dig") return ["Spitzhacke"];
    // evt_task_mine: set_objworkicons this Spitzhacke Stein.
    // (mine_rep: set_objworkicons this Spitzhacke <the boulder's class without "brocken">.)
    if (j.j === "mine") return ["Spitzhacke", s.boulders?.find((b) => b.id === j.boulder)?.gives ?? "Stein"];
    if (j.j === "fell") return ["Axt", "Pilz"];
    if (j.j === "fetch" || j.j === "haul" || j.j === "arm") return ["arrow_up", ...kindOf(j.item)];
    if (j.j === "build" || j.j === "repair") return ["Hammer", ...(place(j.building) ? [place(j.building)!.kind] : [])];
    if (j.j === "deliver") return [...(g.carry && g.carry !== "Kiste" ? [g.carry] : []), "arrow_right", ...(place(j.building) ? [place(j.building)!.kind] : [])];
    if (j.j === "make") {
      const b = place(j.building);
      if (!b) return [];
      return b.order ? [b.kind, "Hammer", b.order.item] : [b.kind, "Hammer"];
    }
    return [];
  }
  private placeWork() {
    const s = this.s;
    const seen = new Set<number>();
    if (s && !this.cutscene)
      for (const g of s.gnomes) {
        const id = g.id;
        const a = this.gnomes.get(id);
        if (!a || !a.root.visible || g.baby || g.hp <= 0) continue;
        const icons = this.workIcons(s, g);
        if (!icons.length) continue;
        seen.add(id);
        const key = icons.join();
        let row = this.workRows.get(id);
        if (row?.key !== key) {
          for (const sp of row?.sprites ?? []) this.scene.remove(sp), sp.material.dispose();
          row = { key, sprites: icons.map((name) => {
            const sp = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true }));
            sp.renderOrder = 4;
            sp.visible = false;
            this.scene.add(sp);
            void this.symbolTexture(name).then((t) => t && ((sp.material.map = t), (sp.material.needsUpdate = true), (sp.visible = true)));
            return sp;
          }) };
          this.workRows.set(id, row);
        }
        const p = a.root.position;
        row.sprites.forEach((sp, k) => (sp.position.set(p.x + (k - (icons.length - 1) / 2) * ICONS.step, p.y + ICONS.top + ICONS.work, p.z), sp.scale.set(ICONS.size, ICONS.size, 1)));
      }
    for (const [id, row] of this.workRows) {
      if (seen.has(id)) continue;
      for (const sp of row.sprites) this.scene.remove(sp), sp.material.dispose();
      this.workRows.delete(id);
    }
  }

  /**
   * The symbols over our gnomes' heads (the manual, en-12: red a lack, grey an activity; Texture/Misc/events.tga, four
   * 32 px cells a row: hammer, bed, mushroom, couch, their red twins with the red smiley fourth). The original sets
   * them with `set_objicon this -1 1 <cell> 5` (five seconds each): once a second while a need is under 0.3
   * (z_events.tcl 1937-1939: hungry 6, tired 5, in a bad mood 7), and once as it goes to eat (z_spare_procs.tcl 212:
   * 2) or lies down to sleep (547: 1).
   */
  private signs = new Map<number, THREE.Sprite[]>();
  private signSheet: Promise<THREE.Texture | null> | null = null;
  private signSince = new Map<number, { j: string; t: number }>();
  /** The symbols a gnome of ours shows now (events.tga's cells), in their order. */
  private infoCells(g: Gnome, now: number): number[] {
    const cells: number[] = [];
    if (g.owner !== this.seat || g.baby || g.hp <= 0) return cells;
    if (g.nutrition < 0.3) cells.push(6);
    if (g.alertness < 0.3) cells.push(5);
    if ((g.mood ?? 1) < 0.3) cells.push(7);
    const j = g.job?.j ?? "";
    const since = this.signSince.get(g.id);
    if (since?.j !== j) this.signSince.set(g.id, { j, t: now });
    else if (now - since.t < 5000 && (j === "eat" || j === "sleep")) cells.push(j === "eat" ? 2 : 1);
    return cells;
  }
  private placeSigns() {
    const s = this.s;
    const now = performance.now();
    const seen = new Set<number>();
    if (s && !this.cutscene)
      for (const g of s.gnomes) {
        const a = this.gnomes.get(g.id);
        if (!a || !a.root.visible || g.owner !== this.seat || g.baby || g.hp <= 0) continue;
        const cells = this.infoCells(g, now);
        if (!cells.length) continue;
        seen.add(g.id);
        let row = this.signs.get(g.id);
        if (!row) this.signs.set(g.id, (row = []));
        this.signSheet ??= this.files("gui/misc/events.png")
          .then(async (b) => {
            if (!b) return null;
            const t = new THREE.Texture(await createImageBitmap(new Blob([b as BlobPart], { type: "image/png" }), { imageOrientation: "flipY" }));
            t.colorSpace = THREE.SRGBColorSpace;
            t.flipY = false;
            t.needsUpdate = true;
            return t;
          })
          .catch(() => null);
        while (row.length < cells.length) {
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true }));
          sp.renderOrder = 4;
          sp.visible = false;
          sp.userData.cell = -1;
          this.scene.add(sp);
          row.push(sp);
          void this.signSheet.then((t) => {
            if (!t) return;
            sp.material.map = t.clone();
            sp.material.map.repeat.set(0.25, 0.25);
            sp.material.needsUpdate = true;
            sp.userData.ready = true;
          });
        }
        const p = a.root.position;
        // In the info row over the cap, after its health where that shows.
        const first = this.bars.has(g.id) ? 1 : 0;
        const n = cells.length + first;
        row.forEach((sp, k) => {
          const cell = cells[k];
          sp.visible = cell !== undefined && !!sp.userData.ready;
          if (cell === undefined) return;
          sp.position.set(p.x + (k + first - (n - 1) / 2) * ICONS.step, p.y + ICONS.top + ICONS.info, p.z);
          sp.scale.set(ICONS.size, ICONS.size, 1);
          if (sp.userData.cell !== cell && sp.material.map) (sp.userData.cell = cell), sp.material.map.offset.set((cell % 4) * 0.25, 1 - (Math.floor(cell / 4) + 1) * 0.25);
        });
      }
    for (const [id, row] of this.signs) {
      if (seen.has(id)) continue;
      for (const sp of row) this.scene.remove(sp), sp.material.map?.dispose(), sp.material.dispose();
      this.signs.delete(id);
    }
  }

  /**
   * Shows where a building would stand, or nothing: its own model see-through, pale where it fits, red where it
   * doesn't (the native placement ghost, the engine); a plain rectangle without the owner's files.
   */
  showGhost(at: { x: number; y: number; w: number; ok: boolean; kind?: BuildingKind; /** The depth picked, in slabs. */ z?: number; /** Things put down: a low shadow that wide. */ items?: number; /** Those things' classes: their own shadows. */ things?: string[] } | null) {
    // A ladder's shadow is the ladder its shaft would take, standing in the shaft's middle (the original's hover ghost
    // is the selected leiter_a..i, LADDER_ELEVATOR_DOOR_RE §1.6).
    const rung = at?.kind && isLadder(at.kind) && this.s ? LADDER_MODELS[ladderSlot(ladderSpan(this.s, at.x, at.y, LADDERS[at.kind]))] : undefined;
    const own = rung ?? (at?.kind === "Zelt" ? tentAt(at.x, at.y) : undefined);
    const model = at?.kind ? this.ghostModel(at.kind, own && this.models.has(own) ? own : undefined) : at?.things?.length ? this.ghostThings(at.things) : null;
    if (this.placed && this.placed !== model) this.placed.visible = false;
    this.placed = model;
    this.ghost.visible = !!at && !model;
    if (!at || !this.s) return;
    const s = this.s;
    const y = surface(s, at.y * s.w + at.x);
    // The original's shadow is the thing itself seen through, pale where it can go and red where it can't (the owner
    // 2026-11-11 "white or red, not green or red"; The engine's own tint isn't read yet).
    const colour = at.ok ? 0xffffff : 0xff5050;
    if (model) {
      model.visible = true;
      if (!at.kind) {
        model.position.set(this.ox + at.x + 0.5, -(this.oy + y), at.z !== undefined ? Math.min(Z.item, slabZ(at.z)) : Z.item);
        if (at.z !== undefined) this.depth(model.position, model.position.z, 1);
        for (const m of model.userData.mats as THREE.MeshBasicMaterial[]) m.color.set(colour);
        return;
      }
      const z = at.z !== undefined ? slabZ(at.z) : Z.building;
      model.position.set(this.ox + (isLadder(at.kind) ? ladderMiddle(s, at.x, at.y) : at.x + at.w / 2), -(this.oy + y), z);
      if (isLadder(at.kind)) {
        const span = ladderSpan(s, at.x, at.y, LADDERS[at.kind]);
        const cut = ((model.userData.cutPlane as THREE.Plane | undefined) ??= new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e9));
        for (const m of model.userData.mats as THREE.MeshBasicMaterial[]) m.clippingPlanes = [cut];
        cut.constant = ladderFit(span) < 1 ? -(this.oy + y) + span + 0.9 : 1e9;
      }
      // A ladder's shadow stands where the ladder will: flat on its shaft's back wall (at a house's depth it stood
      // out of the wall before the shaft, the owner 2026-11-22 "feels like it sticks out of the wall visually").
      const flush = isLadder(at.kind) ? this.ladderFlush(model.position.x, model.position.y, ladderSpan(s, at.x, at.y, LADDERS[at.kind])) : null;
      if (flush != null) model.position.z = flush;
      else this.depth(model.position, z, 1);
      for (const m of model.userData.mats as THREE.MeshBasicMaterial[]) m.color.set(colour);
      return;
    }
    const h = at.items ? 0.35 : 1.2;
    this.ghost.scale.set(at.items ? Math.max(0.5, at.items * 0.45) : at.w, h, 1);
    this.ghost.position.set(this.ox + at.x + at.w / 2, -(this.oy + y) + h / 2, Z.gnome);
    (this.ghost.material as THREE.MeshBasicMaterial).color.set(colour);
  }

  /**
   * The boxes on their way to be put down as boxes (rules.ts unpack with `box`: a lying box's `to`, or the lay job of
   * the gnome carrying or fetching it): the box's own pale shadow stays at the spot till it lies there, as a planned
   * building's shadow stays while its box is carried to it (2026-11-08 14:15).
   */
  private boxWays = new Map<number, THREE.Object3D>();
  private syncBoxWays(s: State) {
    const want = new Map<number, number>();
    for (const i of s.items) if (i.kind === "Kiste" && i.to !== undefined && i.at !== i.to) want.set(i.id, i.to);
    // (Its gnome's own errand, or the one waiting behind its getting up: rules.ts wayOut.)
    for (const g of s.gnomes)
      for (const j of [g.job, g.after]) {
        if (j?.j === "lay" && g.box) want.set(g.box.id, j.to);
        else if (j?.j === "fetch" && j.then.j === "lay") want.set(j.item, j.then.to);
      }
    for (const [id, o] of this.boxWays) if (!want.has(id)) this.scene.remove(o), this.boxWays.delete(id);
    for (const [id, to] of want) {
      let o = this.boxWays.get(id);
      if (!o) {
        const made = this.boxShadow();
        if (!made) continue;
        this.boxWays.set(id, (o = made));
      }
      if (o.parent !== this.scene) this.scene.add(o);
      o.position.set(this.ox + (to % s.w) + 0.5, -(this.oy + surface(s, to)), Z.item);
      o.visible = this.sees(to);
    }
  }

  /** A box's pale see-through shadow of its own (the pointer's is shared: ghostThings); null till its model is here. */
  private boxShadow(): THREE.Object3D | null {
    const file = this.classes.Kiste?.model ?? "";
    const m = this.models.get(file);
    if (!m) return this.lazyModel(file || null, () => {}), null;
    const root = new THREE.Group();
    const mats: THREE.MeshBasicMaterial[] = [];
    const obj = m.scene.clone(true);
    obj.scale.set(MODEL_SCALE, MODEL_SCALE, -MODEL_SCALE);
    obj.traverse((o) => {
      if (o.userData.still) o.visible = false;
      if ((o as THREE.Mesh).isMesh) seeThrough(o as THREE.Mesh, mats);
    });
    root.add(obj);
    root.userData.mats = mats;
    root.renderOrder = 3;
    return root;
  }

  /** Things put down, as their own see-through models side by side (one group per set, made once); null without them. */
  private ghostThings(kinds: string[]): THREE.Object3D | null {
    const key = "things:" + kinds.join(",");
    const have = this.ghosts.get(key);
    if (have !== undefined) return have;
    // (`@file`: a thing whose model isn't its class's, a book by its colour.)
    const files = kinds.map((k) => (k.startsWith("@") ? k.slice(1) : (this.classes[k]?.model ?? "")));
    const models = files.map((f) => this.models.get(f));
    // Not cached while a model is still missing: it is fetched and shows on a later move of the pointer (a book's
    // shadow stayed the plain block).
    for (const f of files) this.lazyModel(f || null, () => {});
    if (models.some((m) => !m)) return null;
    const root = new THREE.Group();
    const mats: THREE.MeshBasicMaterial[] = [];
    models.forEach((m, k) => {
      const obj = m!.scene.clone(true);
      obj.scale.set(MODEL_SCALE, MODEL_SCALE, -MODEL_SCALE);
      obj.position.x = (k - (kinds.length - 1) / 2) * 0.45;
      obj.traverse((o) => {
        if (o.userData.still) o.visible = false;
        if ((o as THREE.Mesh).isMesh) seeThrough(o as THREE.Mesh, mats);
      });
      root.add(obj);
    });
    root.userData.mats = mats;
    root.renderOrder = 3;
    root.visible = false;
    this.scene.add(root);
    this.ghosts.set(key, root);
    return root;
  }

  /** A building's model drawn as its see-through ghost (one per kind, made once), or null without the files. */
  private ghostModel(kind: BuildingKind, file?: string): THREE.Object3D | null {
    const key = file ?? kind;
    const have = this.ghosts.get(key);
    if (have !== undefined) return have;
    const g = this.models.get(file ?? this.classes[kind]?.model ?? "");
    if (!g) return this.ghosts.set(key, null), null;
    const root = new THREE.Group();
    const obj = g.scene.clone(true);
    obj.scale.set(MODEL_SCALE, MODEL_SCALE, -MODEL_SCALE);
    const mats: THREE.MeshBasicMaterial[] = [];
    obj.traverse((o) => {
      if (o.userData.still) o.visible = false;
      if ((o as THREE.Mesh).isMesh) seeThrough(o as THREE.Mesh, mats);
    });
    // As it stands when built: its standing clip's first frame (the model's rest shape is its first clip's, often a
    // building stage or a heap of parts).
    const stand = g.animations.find((c) => c.name === (this.classes[kind]?.clip ?? "standard")) ?? g.animations.find((c) => c.name === "standard");
    if (stand) {
      obj.traverse((o) => {
        const c = (o as THREE.Mesh).isMesh ? cpuMorph(o as THREE.Mesh) : null;
        if (c) this.cpuMorphed.set(o as THREE.Mesh, c);
      });
      const mixer = new THREE.AnimationMixer(obj);
      mixer.clipAction(stand).play();
      mixer.setTime(0);
      for (const f of FLIPS.get(stand) ?? []) flipPose(flipMeshes(obj, f), f, 0, 1);
    }
    root.add(obj);
    root.userData.mats = mats;
    root.renderOrder = 3;
    root.visible = false;
    this.scene.add(root);
    this.ghosts.set(key, root);
    return root;
  }

  private rebuildBoxes(s: State) {
    if (this.boxes) this.scene.remove(this.boxes), this.boxes.dispose();
    const solid = s.tiles.map((t, i) => (t === TILE.OPEN ? -1 : i)).filter((i) => i >= 0);
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 7), new THREE.MeshLambertMaterial(), Math.max(1, solid.length));
    // (Ground: before the buildings' ground patches, as the terrain's chunks.)
    mesh.renderOrder = -2;
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    const col: Record<number, number> = { [TILE.EARTH]: 0x7a5a3a, [TILE.SAND]: 0xc0a060, [TILE.GRANITE]: 0x5a5a64 };
    solid.forEach((i, k) => {
      mesh.setMatrixAt(k, m.makeTranslation(this.ox + (i % s.w) + 0.5, -(this.oy + Math.floor(i / s.w)) - 0.5, 11));
      mesh.setColorAt(k, c.set(col[s.tiles[i]] ?? 0x888888));
    });
    mesh.count = solid.length;
    mesh.frustumCulled = false;
    this.boxes = mesh;
    this.scene.add(mesh);
    // Behind the open tiles: a dark back wall.
    if (!this.scene.getObjectByName("backwall")) {
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(s.w + 40, s.h + 40), new THREE.MeshLambertMaterial({ color: 0x3a2c22 }));
      wall.name = "backwall";
      wall.position.set(this.ox + s.w / 2, -(this.oy + s.h / 2), 7.4);
      this.scene.add(wall);
    }
  }

  /** An actor for a class (its original model, or a stand-in) with the clips it plays. */
  /** `turns`: a gnome or creature that turns to face its way (its facing angles kept as they were tuned, see below). */
  private actor(cls: string, model: string | null, standIn: () => THREE.Object3D, turns = false): Actor {
    const g = model ? this.models.get(model) : null;
    const root = new THREE.Group();
    const clips = new Map<string, THREE.AnimationAction>();
    let mixer: THREE.AnimationMixer | null = null;
    let flipped: FlipActor | null = null;
    if (g) {
      const obj = g.scene.clone(true);
      // Front to back as the original (level3d.ts: the exporter's z is mirrored against the templates'). One that
      // turns gets the half turn too (a mirror in x): it faces the way it did, now with its own handedness, so a
      // gnome walking along a tunnel has its near arm in front, not in the back wall.
      if (turns) obj.scale.set(-MODEL_SCALE, MODEL_SCALE, MODEL_SCALE);
      else obj.scale.set(MODEL_SCALE, MODEL_SCALE, -MODEL_SCALE);
      root.add(obj);
      obj.traverse((o) => {
        const c = (o as THREE.Mesh).isMesh ? cpuMorph(o as THREE.Mesh, true) : null;
        if (c) this.cpuMorphed.set(o as THREE.Mesh, c);
      });
      mixer = new THREE.AnimationMixer(obj);
      for (const a of g.animations) {
        // The clips are flip books (one morph target a frame, stepped): a clip's length is its last frame's time, so
        // a loop went back to the first frame the moment the last came up and never showed it, a hitch every cycle
        // (2026-11-11 23:17 the walk, the knitting, the rings, the hamster's hop). Each clip gets its last frame's
        // own time, once (the clips are shared by every actor of the model).
        // A held last frame still snapped to the first one (no blend across the seam: the owner 2026-11-12 07:27 "walk and
        // knitting animations still had a jump between cycles", "the ring animations feel jittery"): a clip that ends
        // where it began (a cycle: its last frame as near its first as its frames are to each other) gets its first
        // frame again as a closing key, so the last frame blends into the first as every other pair does.
        if (!HELD.has(a)) {
          const flips = FLIPS.get(a);
          const t = flips?.[0]?.times ?? a.tracks[0]?.times;
          const step = t && t.length > 1 ? t[1] - t[0] : 0.05;
          // A clip that ends on its first shape already closes: its last key is the seam, and a step more (or the
          // first frame again) showed that pose twice, a hitch every cycle (2026-11-16 23:02: the lean over the
          // shaft "still jittery", schacht_gucken_loop).
          const cyc = cycles(a, obj, this.cpuMorphed);
          if (cyc === "cycle") {
            for (const tr of a.tracks) closeLoop(tr, step);
            for (const f of flips ?? []) closeFlip(f, step);
          }
          if (cyc !== "closed") a.duration += step;
          HELD.add(a);
        }
        const act = mixer.clipAction(a);
        act.timeScale = ENGINE_SPEED;
        // Out of step with each other (the look only; the rules never see it).
        act.time = Math.random() * a.duration;
        clips.set(a.name, act);
        for (const flip of FLIPS.get(a) ?? []) {
          flipped ??= { top: root, acts: [], meshes: new Set(), touched: [] };
          const meshes = flipMeshes(obj, flip);
          for (const m of meshes) flipped.meshes.add(m);
          flipped.acts.push({ act, flip, meshes });
        }
      }
      if (flipped) this.flipActors.add(flipped);
    } else root.add(standIn());
    root.userData.standIn = !g;
    // (Whether its model has the half turn: a scene turns it as it does a gnome all the same, turnOf.)
    root.userData.turns = turns;
    // Its animation database (the model's name: feuerstelle, tuer_kaserne), whose clips' frame sounds it makes.
    root.userData.db = model?.replace(/\.glb$/, "") ?? "";
    root.name = cls;
    this.scene.add(root);
    const made: Actor = { root, mixer, clips, playing: "" };
    this.casters.add(made);
    return made;
  }

  /**
   * Plays a clip: looped, or `once` and held on its last frame; `from` a frame of its own (the engine's `set_anim obj
   * anim frame mode`), held there (ANIM_STILL), played on once from it, or looped from it (ANIM_LOOP), the same clip
   * going on without a fade. A new `key` plays it again from there (a creature's act: the same clip twice in a row, each
   * from its start). A thing in a scene's cast plays only what the scene gives it (`scene`): the state's syncs, which play
   * their clips every frame, had kept the metal gate shut, the barracks doors still and the bridge whole through every
   * scene's set_anim.
   */
  private play(a: Actor, name: string, once = false, from?: { frame: number; hold?: boolean; loop?: boolean; key?: string }, scene = false) {
    if (a.root.userData.cast && !scene) return;
    const at = from ? `${from.frame}${from.hold ? "=" : from.loop ? "~" : "+"}${from.key ?? ""}` : "";
    const had = (a.root.userData.at as string | undefined) ?? "";
    if (a.playing === name && had === at) return;
    if (a.clips.size && !a.clips.has(name) && name !== "idle") this.odd("clip", `${a.root.name || "actor"} has no clip ${name}`, a.root.position, `clip:${a.root.name}:${name}`);
    const next = a.clips.get(name) ?? a.clips.get("stand_anim_a") ?? a.clips.get("standard");
    const prev = a.clips.get(a.playing);
    a.playing = name;
    a.root.userData.at = at;
    // For the shadow (castersNow): on the root, since a gnome's or a creature's actor is a copy of the one made here
    // (the copy's `playing` was never seen there, so every gnome threw its standing shadow whatever it did: the owner
    // 2026-11-21 "floating shadow on climb").
    a.root.userData.playing = name;
    if (!next || (next === prev && !from && !had)) return;
    if (next !== prev) {
      prev?.fadeOut(0.15);
      next.reset();
      next.fadeIn(0.15).play();
    } else (next.enabled = true), (next.paused = false), next.play();
    // Its loop mode every time: a clip once played through and held (a cutscene's, a fidget's) loops again when a job
    // asks for it as a loop, never stays frozen on its last frame.
    if ((once || from) && !from?.loop) (next.setLoop(THREE.LoopOnce, 1), (next.clampWhenFinished = true));
    else (next.setLoop(THREE.LoopRepeat, Infinity), (next.clampWhenFinished = false));
    if (from) (next.time = Math.min(from.frame / 20, next.getClip().duration)), (next.paused = !!from.hold);
  }

  /**
   * A model all of stone, or itself again: petrified, every texture of it is the stone's (zwerg.tcl set_stoned_textures,
   * the troll's, wukers' and brood's stone texture frames: txtinit.tcl's last frame of each, Urwald_stein_256 for all).
   */
  private stoneMats = new WeakMap<THREE.Material, THREE.Material>();
  private stone(root: THREE.Object3D, on: boolean) {
    if (!!root.userData.stoned === on) return;
    const tex = this.texNow.get(STONE_TEXTURE);
    if (on && !tex) return void this.texture(STONE_TEXTURE);
    root.userData.stoned = on || undefined;
    const swap = (m: THREE.Material) => {
      let st = this.stoneMats.get(m);
      if (!st) {
        const c = m.clone() as THREE.MeshStandardMaterial;
        // (Another name, so a face or clothes put on meanwhile go to the gnome's own materials, never on the stone.)
        c.name = `${m.name}#stone`;
        c.userData = { ...m.userData, lit: false, own: false };
        if ("map" in c) c.map = tex!;
        lit(c);
        this.stoneMats.set(m, (st = c));
      }
      return st;
    };
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (on) (mesh.userData.unstoned = mesh.material), (mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material));
      else if (mesh.userData.unstoned) (mesh.material = mesh.userData.unstoned as THREE.Material), (mesh.userData.unstoned = undefined);
    });
  }

  // ---- oddities: what looks wrong, noticed by the scene itself and sent along for the agents (2026-11-12: "you
  // could gather a lot to quickly find these issues i describe with positioning, models, overlap, movement
  // animations") ------------------------------------------------------------------------------------------------
  /** The newest oddities (at most 60): the tick, the kind, the words, the tile. */
  readonly oddities: { tick: number; kind: string; what: string; x: number; y: number }[] = [];
  private oddSeen = new Map<string, number>();
  private odd(kind: string, what: string, at: THREE.Vector3, key: string) {
    const now = performance.now();
    // The same thing again only after a while.
    if (now - (this.oddSeen.get(key) ?? -1e9) < 20000) return;
    this.oddSeen.set(key, now);
    this.oddities.push({ tick: this.s?.tick ?? 0, kind, what, x: Math.floor(at.x - this.ox), y: Math.floor(-at.y - this.oy), });
    if (this.oddities.length > 60) this.oddities.shift();
  }

  /** Clips in which a walker changes place by itself. */
  private static MOVING = /geh|lauf|kletter|leiter|schwimm|fall|hoppel|kriech|hops|radschlag|rolle|spring|hamster|drehen|stolper|sterben|get_tot|flieg|galopp/;
  private watched = new Map<string, { x: number; y: number; z: number; slid: number; stuck: number }>();
  /**
   * Looks the walkers over once a frame: one that changes place while its clip stands still (a slide), one that
   * stands inside a grown mushroom, one at work far from the thing it works at.
   */
  private watch(s: State, dt: number) {
    if (dt <= 0 || dt > 0.2) return;
    const look = (key: string, a: Actor, name: string, moving: boolean, busyAt: THREE.Vector3 | null) => {
      const p = a.root.position;
      const w = this.watched.get(key);
      if (!w) return void this.watched.set(key, { x: p.x, y: p.y, z: p.z, slid: 0, stuck: 0 });
      const v = Math.hypot(p.x - w.x, p.y - w.y) / dt;
      const sliding = v > 0.6 && v < 30 && !JungleScene.MOVING.test(a.playing) && a.root.visible;
      w.slid = sliding ? w.slid + dt : 0;
      if (w.slid > 0.35) this.odd("slide", `${name} moves ${v.toFixed(1)} tiles/s while its clip is ${a.playing}${moving ? "" : " (the rules have it standing)"}`, p, `slide:${key}`), (w.slid = 0);
      // Standing in a grown mushroom's stem: the same depth, the same place.
      let inside = "";
      if (!moving && v < 0.05)
        for (const m of s.mushrooms) {
          if (m.age < 2) continue;
          const t = this.things.get(m.id)?.root.position;
          if (t && Math.abs(t.x - p.x) < 0.3 && Math.abs(t.y - p.y) < 1 && Math.abs(t.z - p.z) < 0.5) inside = `mushroom ${m.id}`;
        }
      w.stuck = inside ? w.stuck + dt : 0;
      if (w.stuck > 1.5) this.odd("inside", `${name} stands inside ${inside} (clip ${a.playing})`, p, `inside:${key}`), (w.stuck = 0);
      if (busyAt && !moving && v < 0.05 && !JungleScene.MOVING.test(a.playing) && (Math.abs(busyAt.x - p.x) > 1.6 || Math.abs(busyAt.z - p.z) > 1.2)) this.odd("far", `${name} plays ${a.playing} ${Math.abs(busyAt.x - p.x).toFixed(1)} tiles across and ${Math.abs(busyAt.z - p.z).toFixed(1)} deep from what it works at`, p, `far:${key}:${a.playing}`);
      w.x = p.x;
      w.y = p.y;
      w.z = p.z;
    };
    for (const g of s.gnomes) {
      const a = this.gnomes.get(g.id);
      if (!a || this.cast.has(`g${g.id}`)) continue;
      const j = g.job as { j: string; mushroom?: number; item?: number; creature?: number; barrel?: number; boulder?: number } | null;
      const target = !j || !g.busy ? null : j.boulder !== undefined ? (this.boulders.get(j.boulder)?.position ?? null) : j.barrel !== undefined ? (this.barrels.get(j.barrel)?.position ?? null) : j.mushroom !== undefined ? (this.things.get(j.mushroom)?.root.position ?? null) : j.creature !== undefined ? (this.creatures.get(j.creature)?.root.position ?? null) : null;
      look(`g${g.id}`, a, `${g.name} (${j?.j ?? "idle"})`, g.path.length > 0, target);
    }
    for (const c of s.creatures) {
      const a = this.creatures.get(c.id);
      if (a) look(`c${c.id}`, a, `${c.kind} ${c.id}`, c.path.length > 0, null);
    }
  }

  private box(color: number, w: number, h: number, d = 0.3): THREE.Object3D {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lit(new THREE.MeshLambertMaterial({ color })));
    mesh.position.y = h / 2;
    return mesh;
  }

  /** Where a thing's icon is among the owner's GUI files (index.ts's ICON table), set by the view. */
  iconPath: (kind: string) => string = (k) => `icons/${k}`;
  private symbols = new Map<string, Promise<THREE.Texture | null>>();
  /** A building's symbol as a texture (gui/<icon>.png), loaded once. */
  private symbolTexture(kind: string): Promise<THREE.Texture | null> {
    let t = this.symbols.get(kind);
    if (!t) {
      t = this.files(`gui/${this.iconPath(kind)}.png`)
        .then(async (b) => {
          if (!b) return null;
          // The HUD's icons are half see-through, made for the parchment (the glyph about 65% opaque, its white halo
          // 20-50%): on the wood they hardly showed (the owner 11-09 01:01 "needs to be more visible"), so the box's copy is
          // drawn denser. Through a canvas, which WebGL flips as an image (an ImageBitmap it doesn't: upside down, the owner
          // 11-08 21:01).
          const bmp = await createImageBitmap(new Blob([b as BlobPart], { type: "image/png" }), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
          const c = document.createElement("canvas");
          c.width = bmp.width;
          c.height = bmp.height;
          const g = c.getContext("2d", { willReadFrequently: true });
          if (!g) return null;
          // (The colours as stored: a 2D canvas rounds them where the glyph is faint, and the denser alpha shows it.)
          const img = pixelsOf(bmp) ?? (g.drawImage(bmp, 0, 0), g.getImageData(0, 0, c.width, c.height));
          for (let i = 3; i < img.data.length; i += 4) img.data[i] = Math.min(255, img.data[i] * 1.8);
          g.putImageData(img, 0, 0);
          const tex = new THREE.CanvasTexture(c);
          tex.colorSpace = THREE.SRGBColorSpace;
          return tex;
        })
        .catch(() => null);
      this.symbols.set(kind, t);
    }
    return t;
  }

  /** Items, mushrooms and buildings: one actor each, kept in step with the state. */
  /** A frame of the farms' animals: short ways inside the farm, a rest between them (hamster.tcl hoppel_random's
   *  hop, raupe.tcl's crawl). */
  private roamStep(dt: number) {
    for (const a of this.things.values()) {
      const r = a.root.userData.roam as Roam | undefined;
      if (!r || !a.root.visible) continue;
      const hamster = a.kind === "Hamster";
      const d = r.to - r.x;
      if (Math.abs(d) < 0.03) {
        this.play(a, hamster ? "stand_anim" : "standard");
        if ((r.rest -= dt) > 0) continue;
        r.rest = 1.5 + Math.random() * 4;
        r.to = Math.min(r.hi, Math.max(r.lo, r.x + (Math.random() * 2 - 1) * (hamster ? 1.6 : 0.8)));
        continue;
      }
      r.x += Math.sign(d) * Math.min(Math.abs(d), dt * (hamster ? 0.9 : 0.25));
      // The hamster looks down -z and turns to its side; the caterpillar's model lies along x, its head at -x.
      r.face = hamster ? (d > 0 ? -Math.PI / 2 : Math.PI / 2) : d < 0 ? Math.PI : 0;
      a.root.position.x = r.x;
      a.root.rotation.y = r.face;
      this.play(a, hamster ? "hoppeln_loop" : "kriechen");
    }
  }

  private syncThings(s: State) {
    const seen = new Set<number>();
    const get = (id: number, kind: string, make: () => Actor) => {
      seen.add(id);
      let a = this.things.get(id);
      if (!a || a.kind !== kind) {
        if (a) this.scene.remove(a.root);
        a = { ...make(), kind };
        this.things.set(id, a);
      }
      return a;
    };
    const known = apparent(s, this.seat);
    for (const it of known.items) {
      // Crystal ore that was a spider's shell lies as that shell (spinne.tcl: `set_anim $ore spinne.panzer_b 0 0`, its
      // first frame held).
      const shell = it.shell && it.kind === "Kristallerz";
      const model = shell ? (this.classes.Spinne?.model ?? null) : it.kind === "Schatzbuch" ? `buch_${bookColour(it.gain)}.glb` : it.cap?.female ? "muetze_b.glb" : (this.classes[it.kind]?.model ?? null);
      const key = shell ? "Kristallerz:shell" : it.kind;
      // A model not loaded at the start (a book's colour, the rings, a female's cap...): fetched now, its stand-ins
      // made again with it on the next update (the elf's rings lay as grey boxes: the owner's 01:10 start).
      if (model && !this.models.has(model)) {
        this.models.set(model, null);
        void gltf(this.files, "models/" + model).then((m) => {
          if (!m) return;
          this.models.set(model, m);
          for (const [id, a] of this.things) if (a.kind === key && a.root.userData.standIn) this.scene.remove(a.root), this.things.delete(id);
        });
      }
      const a = get(it.id, key, () => this.actor(shell ? "Spinne" : it.kind, model, () => this.box(STAND_IN[it.kind] ?? 0xaaaaaa, 0.25, 0.18)));
      // One of a scene's cast (gameover's two stones, made gravestones) is the scene's until it lets it go: where it
      // stands, how it is turned, what it shows.
      if (a.root.userData.cast) continue;
      if (shell) this.play(a, "panzer_b", false, { frame: 0, hold: true });

      const [x, y] = this.spot(s, it.at, it.dx);
      // At its own depth where the level (or its barrel) gave it one, as the barrels are; else at the front.
      a.root.position.set(x, y, it.z !== undefined ? Math.min(Z.item, it.z * 0.5 + 7) : Z.item);
      // On a store's shelf: at its place there (lager.tcl store_item: slotx across from the store's middle, sloty up,
      // a little off at random), in the store's depth.
      const shelf = it.store !== undefined && it.slot !== undefined ? s.buildings.find((b) => b.id === it.store && b.built && !b.pack) : undefined;
      if (shelf) {
        const [bx, by] = this.spot(s, shelf.y * s.w + shelf.x, 0);
        a.root.position.set(bx + shelf.w / 2 + STORE.x[it.slot! % 6]! + ((it.id % 7) - 3) * 0.05, by + STORE.y[Math.floor(it.slot! / 6)]!, (shelf.z !== undefined ? slabZ(shelf.z) : Z.building) + 0.25);
      }
      // What a cutscene brings in itself (the elf's rings, the fireplace's box set down) is its own while it plays.
      a.root.visible = !this.standsIn(it, a.root.position);
      a.root.rotation.y = (it.id % 7) * 0.9;
      // A farm's animal moves about in its farm (farm.tcl: the bred hamsters and caterpillars live there; `roamStep`).
      const farm = it.farm !== undefined && !shelf && (it.kind === "Hamster" || it.kind === "Raupe") ? s.buildings.find((b) => b.id === it.farm && b.built) : undefined;
      if (farm) {
        const [fx] = this.spot(s, farm.y * s.w + farm.x, 0);
        const r = ((a.root.userData.roam as Roam | undefined) ??= { x, to: x, rest: (it.id % 5) * 0.6, lo: 0, hi: 0, face: 0 });
        // Inside the pen (recreate_hamster: get_place -rect -1.7 -2.5 1.7 2.5 about the farm), each at a depth of its own.
        (r.lo = fx + farm.w / 2 - 1.7), (r.hi = fx + farm.w / 2 + 1.7);
        a.root.position.x = r.x = Math.min(r.hi, Math.max(r.lo, r.x));
        a.root.position.z = (farm.z !== undefined ? slabZ(farm.z) : Z.building) + (((it.id * 7) % 11) / 10 - 0.5) * 1.2;
        a.root.rotation.y = r.face;
      } else if (a.root.userData.roam) {
        a.root.userData.roam = undefined;
        this.play(a, it.kind === "Hamster" ? "stand_anim" : "standard");
      }
      // A book out of its barrel hovers over the ground, its pages turning (misc_items.tcl Schatzbuch initiate:
      // evt_timer_schweben sets buch_<colour>.schweben; the model itself hangs a third of a tile over its origin).
      if (it.kind === "Schatzbuch") this.play(a, "schweben");
      // The rings turn where they lie (Ringe.tcl reset: set_anim <ring>.drehen). The model hangs below its origin and
      // the clip tumbles it about its middle, so it is set down on its lowest point (set_physic 1: it
      // lies on the ground): lifted by a fixed half tile it hung in the air whenever it lay flat (2026-11-11
      // "rings when not in inventory floating").
      if (it.kind.startsWith("Ring_")) {
        this.play(a, "drehen");
        // Seated once, by the frame shown as it is set down, and the clip then plays in place: the original's ring
        // doesn't bob (engine-re.md "How fast a clip plays"; re-seated every frame its middle rose and fell).
        if (a.root.userData.lift === undefined) {
          const lift = this.restLift(a.root);
          if (lift !== null) a.root.userData.lift = lift;
        }
        a.root.position.y += (a.root.userData.lift as number | undefined) ?? 0.5;
        // The air ring's glass (enviro_glas, the model's shader 6, engine-re.md "Lying objects, model materials,
        // particle modes"): added over the picture by its alpha, no depth written; not a see-through grey skin. The
        // earth ring's stone (shader 4) is an ordinary blend. Both carry the white outline (the view's glow()).
        if (!a.root.userData.glass) {
          a.root.userData.glass = true;
          a.root.traverse((o) => {
            const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
            if (!(o as THREE.Mesh).isMesh || !m || !/^enviro_glas$/i.test(m.name)) return;
            const g = new THREE.MeshBasicMaterial({ map: m.map, side: THREE.DoubleSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
            g.name = m.name;
            (o as THREE.Mesh).material = g;
          });
        }
      }
      // Any other lying thing whose model hangs below its origin (a found weapon out of a barrel, its grip the origin:
      // The owner 2026-11-21 "renders below ground so not visible but pickable") rests on its lowest point too, as the
      // engine's lying objects do (engine-re.md "How a set_physic 1 object comes to rest: by its mesh box"). Only
      // ever raised: what stands on its origin stays as it is.
      else if (!shelf && !a.root.userData.roam && it.kind !== "Schatzbuch" && !shell) {
        if (a.root.userData.lift === undefined && !a.root.userData.standIn) {
          const lift = this.restLift(a.root);
          if (lift !== null) a.root.userData.lift = lift;
        }
        const lift = (a.root.userData.lift as number | undefined) ?? 0;
        if (lift > 0.03) a.root.position.y += lift;
      }
      // A building's box faces the camera with the building's symbol over it (the owner 11-08 12:50; the original's
      // object icon, set_objicon / CScapeIconMgr).
      if (it.kind === "Kiste" && it.holds) {
        a.root.rotation.y = 0;
        if (a.root.userData.symbol !== it.holds) {
          (a.root.userData.symbolSprite as THREE.Object3D | undefined)?.removeFromParent();
          // On the box's front face (the owner 11-08 21:01: not floating over it), facing the camera with the box: 80% of the
          // face (Diggles-Unity BoxContentIcon, FaceFill; kiste.glb's face is 0.42 square, its front at z 0.2), the
          // icon whole with its soft white halo that makes the grey glyph stand out on the wood (the owner 11-09 01:01 "needs
          // to be more visible": an alpha cut-off had left only the dark glyph).
          const sp = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }));
          sp.position.set(0.004, 0.211, 0.215);
          a.root.add(sp);
          a.root.userData.symbol = it.holds;
          a.root.userData.symbolSprite = sp;
          // Shown once its picture is in (a white square stood there while it loaded).
          sp.visible = false;
          void this.symbolTexture(it.holds).then((t) => t && ((sp.material.map = t), (sp.material.needsUpdate = true), (sp.visible = true)));
        }
      }
    }
    // A building being made into its box: the box beside the workshop, open while the pieces go in, then shut
    // (Halbzeug_kiste: kiste_offen, kiste; carried, it rides the gnome's hand: TOOL_BY_CLIP). Turned a little at
    // random, as the original sets it down (prod_create_itemtype_ppinv_hidden: roty random 3 - 1.5).
    for (const b of s.buildings) {
      const h = b.half;
      if (!h || h.look === "carried") {
        this.boxDepth.delete(b.id);
        continue;
      }
      const kind = h.look === "open" ? "Halbzeug_kiste_offen" : "Halbzeug_kiste";
      const a = get(-(b.id * 100 + 50), kind, () => this.actor(kind, h.look === "open" ? "kiste_offen.glb" : (this.classes.Kiste?.model ?? null), () => this.box(0x9a6a3a, 0.4, 0.4)));
      const [x, y] = this.spot(s, h.at, h.dx);
      // At the depth of the gnome that set it down, so it bends over the box and not beside it, and there it stays
      // until it is carried off (2026-11-15: "open preparation box skids back and forth"): between its puts the
      // filler works at the workshop's own spot, a step or two away and at another depth, and a box that followed
      // its depth slid to and fro with each walk.
      let z = this.boxDepth.get(b.id);
      if (z === undefined) {
        const filler = s.gnomes.find((g) => g.job?.j === "make" && g.job.building === b.id && (g.job.step === "set" || g.job.step === "put") && g.at === h.at);
        z = (filler && this.gnomes.get(filler.id)?.root.position.z) ?? Z.item;
        this.boxDepth.set(b.id, z);
      }
      a.root.position.set(x, y, z);
      a.root.rotation.y = (((b.id * 7) % 11) / 10 - 0.5) * 1.2;
    }
    // The piece being worked, on the workshop's bench while it is worked there (prod_beam_itemtype_to_dummypos: the
    // material itself, Halbzeug_holz / _stein's first look, werkzeuge.tcl; The owner 2026-11-17 "no stand").
    for (const b of s.buildings) {
      const piece = b.built && b.order ? this.workMove(b)?.move.piece : undefined;
      const root = this.things.get(b.id)?.root;
      const d = piece && DUMMY[b.kind]?.[piece.at];
      if (!piece || !root || !d) continue;
      const a = get(-(b.id * 100 + 60), `piece:${piece.kind}`, () => this.actor(piece.kind, this.classes[piece.kind]?.model ?? null, () => this.box(STAND_IN[piece.kind] ?? 0xaaaaaa, 0.3, 0.15)));
      // (On a saw's bed it rides along: the move's glide, from `dx` to `to` over its ticks.)
      const cur = this.workMove(b)!;
      const dx = (piece.dx ?? 0) + (piece.to !== undefined ? ((piece.to - (piece.dx ?? 0)) * cur.into) / Math.max(1, cur.move.ticks) : 0);
      a.root.position.set(root.position.x + d[0] + dx, root.position.y + (LINK_Y[b.kind]?.[piece.at] ?? BENCH_Y[b.kind] ?? 0.5), root.position.z + d[1]);
      a.root.rotation.y = Math.PI / 2;
    }
    // A workshop's inventory lies in front of it (genericprod: materials brought are placed before the bench).
    for (const b of s.buildings) {
      let k = 0;
      for (const [kind, n] of Object.entries(b.have)) {
        for (let i = 0; i < (n ?? 0) && k < 12; i++, k++) {
          const a = get(-(b.id * 100 + k), kind, () => this.actor(kind, this.classes[kind]?.model ?? null, () => this.box(STAND_IN[kind] ?? 0xaaaaaa, 0.25, 0.18)));
          const at = b.y * s.w + b.x + (k % b.w);
          const [x, y] = this.spot(s, at, 0.25 + 0.5 * ((k >> 1) % 2) + 0.1 * Math.floor(k / b.w / 2));
          a.root.position.set(x, y, Z.item + 0.6);
          a.root.rotation.y = k * 1.3;
          a.root.visible = this.sees(at);
        }
      }
    }
    for (const m of known.mushrooms) {
      const a = get(m.id, "Pilz", () => {
        const b = this.actor("Pilz", this.classes.Pilz?.model ?? null, () => this.box(0xd0a070, 0.5, 1.2, 0.5));
        this.play(b, "standard");
        return b;
      });
      const [x, y] = this.spot(s, m.at, m.dx);
      a.root.position.set(x, y, pilzZ(m));
      // Growing: the young ones are the model's own growth stills (pilz.tcl evt_pilz_aging: agephase 0, 1, 2 show
      // pilz.wachsen01, 02, 03 as ANIM_STILL; grown, pilz.standard), not a shrunk grown one. The
      // mycelium alone shows nothing. Without the model, the stand-in grows by scale.
      a.root.visible = m.age > 0;
      if (a.clips.size) {
        const clip = m.age >= 3 ? "standard" : `wachsen0${Math.max(1, m.age + 1)}`;
        if (a.playing !== clip) {
          this.play(a, clip);
          const act = a.clips.get(clip);
          if (act && clip !== "standard") (act.time = 0), (act.paused = true);
        }
      } else a.root.scale.setScalar(Math.max(0.25, m.age >= 3 ? 1 : (m.age + (1 - m.grow / MUSHROOM.age)) / 3));
      a.root.rotation.y = (m.id % 5) * 1.3;
    }
    // (A wreck stands as the building did, no one's, until it is taken away: genericprod.tcl destroy.)
    const wrecks = new Set((s.wrecks ?? []).map((w) => w.b));
    for (const b of [...s.buildings, ...wrecks]) {
      // A ladder is the one of the original's nine that its shaft takes (never one stretched), in the shaft's middle.
      const rung = isLadder(b.kind) ? LADDER_MODELS[ladderSlot(ladderSpan(s, b.x, b.y))] : null;
      // A tent is one of the original's three (zelt.tcl obj_init: zelt_[abc], irandom 3), ours by its place.
      const tent = b.kind === "Zelt" ? tentAt(b.x, b.y) : null;
      const long = rung && this.models.has(rung) ? rung : tent && this.models.has(tent) ? tent : null;
      const a = get(b.id, long ?? b.kind, () => {
        const c = this.classes[b.kind];
        const x = this.actor(b.kind, long ?? c?.model ?? null, () => this.box(SEAT_COLOR[b.owner % SEAT_COLOR.length], b.w * 0.8, 1.2, 1));
        this.play(x, b.kind === "Feuerstelle" ? "standard" : c?.clip ?? "standard");
        // Its ground patch over any floor the level laid there (level3d.ts groundPatches).
        x.root.traverse((o) => {
          if (o.renderOrder === -1) o.renderOrder = -0.5;
        });
        // A metal or crystal ladder is the wooden one's model in its own skin (transport.tcl Leiter_Metall,
        // Leiter_Kristall: set_textureanimation this 0 {1} / {2}, txtinit.tcl leiter_holz's frames).
        const skin = long && rung ? LADDER_SKIN[b.kind] : undefined;
        if (skin) this.skin(x.root, 0, skin);
        return x;
      });
      const [x, y] = this.spot(s, b.y * s.w + b.x, 0);
      // As far back as the player put it (the depth picked with the cursor), else the usual place.
      const bz = b.z !== undefined ? slabZ(b.z) : Z.building;
      a.root.position.set(isLadder(b.kind) ? this.ox + ladderMiddle(s, b.x, b.y) : x + b.w / 2, y, bz);
      // In front of the rock behind it, as a gnome: a building in a roofed tunnel isn't hidden in the back wall.
      this.depth(a.root.position, bz, 1);
      // An elevator's drive hangs over its shaft's head, on the rock's face (placed at depth 15), two tiles over the
      // floor it is set up from; its box waits on the floor beside the shaft.
      if (isLift(b.kind)) {
        if (b.built || b.progress > 0) a.root.position.set(x + 0.5, -(this.oy + b.y - 1), LIFT_Z);
        else {
          const beside = b.y * s.w + b.x + (grounded(s, b.y * s.w + b.x + 1) ? 1 : -1);
          a.root.position.x = this.spot(s, beside)[0];
          a.root.position.y = this.spot(s, beside)[1];
        }
      }
      // A standing ladder leans flat against its shaft's back wall (transport.tcl set_snaptowall 1: the z-settle seats
      // it on the wall's face, the nearest of the rock behind it, Diggles-Unity LADDER_ELEVATOR_DOOR_RE §1.5), its
      // rails a hand's breadth thick before it; held half a tile out as a house is, it stuck out of the wall into the
      // shaft (2026-11-14: "doesn't seem to be flushed to the wall", "sticking out").
      if (isLadder(b.kind) && (b.built || b.progress > 0 || !b.box)) {
        const p = a.root.position;
        // The wall's face is what most of the shaft's back is (the middle of the depths along it): by the nearest
        // rock anywhere along it, a lip at the shaft's head or foot held the whole ladder out before the wall (the owner's
        // note 2026-11-17 19:09 "how they are ended", "stick out too much from the wall").
        const flush = this.ladderFlush(p.x, p.y, ladderSpan(s, b.x, b.y));
        if (flush != null) a.root.position.z = flush;
      }
      // The Medusa trap hangs on the back wall (fallen.tcl set_placesnapmode 1, "wall"), its face a little over a
      // gnome's middle (it looks ±1 up and down), its back (the model's z −19) on the rock behind.
      if (b.kind === "SteinfalleMedusa" && (b.built || b.progress > 0 || !b.box)) {
        const p = a.root.position;
        p.y += 0.7;
        const back = this.terrain?.backOver(p.x - 0.25, p.x + 0.25, p.y - 0.25, p.y + 0.25);
        if (back != null) p.z = back + 19.25 * MODEL_SCALE + 0.02;
      }
      this.buildingLook(a, b);
      if (isLadder(b.kind) && b.built && !long) this.ladderReach(a, ladderSpan(s, b.x, b.y));
      // (Only a ladder: a tent's own model, picked the same way, lost its tip to the ladder's cut: the owner 2026-11-22.)
      if (long && rung) {
        // Set up from the foot up as the gnome works (never squeezed: the owner 2026-11-15 "just one compressed segment on
        // the bottom of the shaft"); whole and see-through while it waits for its gnome (buildingLook).
        const span = ladderSpan(s, b.x, b.y);
        const up = b.built || b.progress <= 0 ? 1 : Math.min(1, b.progress / setupTicks(b.kind));
        ladderCut(a.root, up < 1 ? a.root.position.y + 0.3 + (span + 0.6) * up : ladderFit(span) < 1 ? a.root.position.y + span + 0.9 : null);
      }
      // A ladder is a means of transport (transport.3db), not a house: no clan banner over it.
      // Nor over the world's own things (the templates' owner 6: the hermit's farm, the riddle's and the gate's pieces):
      // they are nobody's clan, and no clan's banner flies there (2026-11-14: "hermits' farm should [not] have the
      // hippie flag").
      if (!isLadder(b.kind) && !wrecks.has(b) && b.owner !== WORLD_OWNER) this.flag(b, x + b.w / 2, y, this.sees(b.y * s.w + b.x));
      // Its fires (show_damage: of the class's damage dummies, as many burn as the part of its hit points gone).
      const dummies = DAMAGE_DUMMY[b.kind];
      a.root.userData.fires = dummies && b.built ? dummies.slice(0, Math.floor((1 - Math.max(0, b.hp ?? 1)) * dummies.length)) : undefined;
      // Its own sources (view/sources.ts), as what goes on there has them now (sourceState).
      a.root.userData.sources = standing(b) && SOURCES[b.kind] ? this.sourceState(s, b, a) : undefined;
    }
    for (const [id, f] of this.flags) if (!s.buildings.some((b) => b.id === id && (b.built || b.progress > 0))) this.scene.remove(f), this.flags.delete(id);
    for (const [id, a] of this.things) if (!seen.has(id)) this.scene.remove(a.root), this.things.delete(id);
  }

  /** A box being set up grows out of the floor stage by stage (and sinks back when packed); a fireplace burns. */
  /**
   * A building's owner's flag: the original's standard (produktionsstaetten.3db `fahne`: a wooden pole with a
   * spike and a crossbar, turnier_standarten, hanging the clan's banner fahne_blau; the campaign's player is blue, the owner
   * 2026-11-08 12:47 with his screenshot), standing to the side at the class's flag offset (class_flagoffset's x) and
   * behind the building, so it never covers the building or a gnome (the owner 14:26). The engine draws it as an overlay
   * at the offset's "height" on the depth axis (CScapeIconMgr, the engine); ours stands in the scene, depth-tested.
   */
  private flag(b: Building, x: number, y: number, visible: boolean) {
    // Up as soon as the setting up begins, the first thing of it to show (2026-11-16 23:30: "building setup anim
    // flag is the first thing to show not the last one").
    if (!b.built && !(b.progress > 0)) return;
    let f = this.flags.get(b.id);
    // Taken by another clan: its banner from then on.
    if (f && f.userData.owner !== b.owner) (this.scene.remove(f), this.flags.delete(b.id), (f = undefined));
    if (!f) {
      f = new THREE.Group();
      f.userData.owner = b.owner;
      this.flags.set(b.id, f);
      this.scene.add(f);
      const root = f;
      if (!this.flagModel) this.flagModel = gltf(this.files, "models/fahne.glb").catch(() => null);
      void this.flagModel.then((g) => {
        if (!g) return;
        const obj = g.scene.clone(true);
        obj.scale.set(MODEL_SCALE, MODEL_SCALE, -MODEL_SCALE);
        root.add(obj);
        // The cloth by itself: it comes down the pole as the flag is pulled (below).
        const cloth: THREE.Mesh[] = [];
        obj.traverse((o) => (o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material).name === "fahne_blau" && cloth.push(o as THREE.Mesh));
        for (const c of cloth) c.userData.y0 = c.position.y;
        root.userData.cloth = cloth;
        // Its side's banner (state.ts bannerOf, the engine's list: the colony's blue is the model's own; the voodoo
        // clan's green, the owner 11-09 01:37 "should have the hippie flag not mine"; Texture/m064/fahne_<colour>.tga, the size
        // texlevels.txt gives it, never Texture/Gray's washed-out copy).
        const banner = this.s ? bannerOf(this.s, b.owner) : "fahne_blau";
        if (banner !== "fahne_blau")
          obj.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (!mesh.isMesh) return;
            const m = mesh.material as THREE.MeshStandardMaterial;
            if (m.name !== "fahne_blau") return;
            const own = m.clone();
            own.userData = { ...m.userData, lit: false, own: true };
            lit(own);
            mesh.material = own;
            void this.texture(`${banner}.png`).then((t) => t && ((own.map = t), (own.needsUpdate = true)));
          });
      });
    }
    // The class's flag offset: x across, z in depth (fill units: · 0.5; the workshops' are in front of them, the fire's
    // and the tent's behind; The owner 11-09 01:32 "the chopping block's flag too far behind it, not visible").
    const [dx, dz] = FLAG_OFFSET[b.kind];
    // (From where the building stands in depth: a clan's bar deep in its cave has its flag there, not out in front.)
    f.position.set(x + dx, y, (b.z !== undefined ? slabZ(b.z) : Z.building) + dz * 0.5);
    f.visible = visible;
    // Pulled at (z_work_common.tcl conquer: the flag's height is what is left of it): the cloth that far down its pole.
    for (const c of (f.userData.cloth as THREE.Mesh[] | undefined) ?? []) c.position.y = (c.userData.y0 as number) - (1 - (b.flag ?? 1)) * (1.0 / MODEL_SCALE);
  }

  /**
   * A building as far as it stands: set up or packed, its stage's own model (genericprod.tcl buildup_step: stage n
   * of 0..steps shows `bau_a`, `bau_b`, ... `bau_i`, `bau_k`; past the last, `standard`); waiting for its box, its
   * green ghost. Without stage models (the stand-ins) it grows out of the floor.
   */
  /**
   * A standing ladder reaches from its foot up the shaft (the engine's span, up to LADDER.range). The original picks
   * one of nine stills by length (leiter_a..i in transport.3db); ours stretches the one model to the span.
   */
  private ladderReach(a: Actor, span: number) {
    if (a.root.userData.h === undefined) {
      const sy = a.root.scale.y;
      a.root.scale.y = 1;
      a.root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(a.root);
      a.root.userData.h = Math.max(0.1, box.max.y - box.min.y);
      a.root.scale.y = sy;
    }
    a.root.scale.y = Math.max(1, span + 1) / a.root.userData.h;
  }

  private doorOpen(s: State, b: Building): boolean {
    const mode = b.pack ? "open" : (b.door ?? "auto");
    if (mode !== "auto") return mode === "open";
    return s.gnomes.some((g) => g.hp > 0 && Math.floor(g.at / s.w) === b.y && Math.abs((g.at % s.w) + g.dx - (b.x + 0.5)) < 1.2 && !shut(s, b.y * s.w + b.x, false, g.owner));
  }

  /**
   * A door's leaf (tueren.tcl's class anims for every door: opening_r / open_r / closing_r and the same to the left):
   * it swings open away from the one it lets through, holds open while anyone is at it or it is switched open, and
   * swings shut the way it opened. The leaf of `rechts_offen` lies at +x (einrichtung.3db: the open frame reaches 37 to
   * 139 units further right, `links_offen` as far left), so one coming from the left opens it to the right. Every door
   * swung in one frame before (a still of its open look; the crystal door, whose open look is a clip, vanished open).
   */
  private doorSwing(a: Actor, s: State, b: Building) {
    const open = this.doorOpen(s, b);
    const d = (a.root.userData.door ??= { side: "rechts" }) as { side: "rechts" | "links" };
    if (open && !a.playing.endsWith("_oeffnen")) {
      const cx = b.x + 0.5;
      const by = s.gnomes
        .filter((g) => g.hp > 0 && Math.floor(g.at / s.w) === b.y && Math.abs((g.at % s.w) + g.dx - cx) < 1.2)
        .sort((p, q) => Math.abs((p.at % s.w) + p.dx - cx) - Math.abs((q.at % s.w) + q.dx - cx))[0];
      d.side = !by || (by.at % s.w) + by.dx <= cx ? "rechts" : "links";
      this.play(a, `${d.side}_oeffnen`, true);
    } else if (!open && a.playing.endsWith("_oeffnen")) this.play(a, `${d.side}_schliessen`, true);
  }

  private buildingLook(a: Actor, b: Building) {
    // (A scene's: what its set_anim shows, gameover's fireplace going out.)
    if (a.root.userData.cast) return;
    const model = a.root.children[0];
    const stills = model?.children.filter((o) => o.userData.still) ?? [];
    const total = setupTicks(b.kind);
    const steps = BUILDINGS[b.kind].steps;
    const stage = b.built && !b.pack ? steps + 1 : Math.floor((Math.min(b.progress, total - 1) / total) * (steps + 1));
    // (A ladder's site with no work on it yet shows the whole ladder seen through, as its plan did.)
    const ghost = !b.built && (!!b.box || (isLadder(b.kind) && b.progress <= 0));
    if (!stills.length) {
      // The whole shape as the ghost while it waits (the owner 11-08 14:15: the planned building's shadow stays shown).
      // (A ladder rises by its cut instead, rungs their own size.)
      a.root.scale.set(1, stage > steps || ghost || isLadder(b.kind) ? 1 : Math.max(0.08, Math.min(1, b.progress / total)), 1);
    } else {
      let show = stage > steps || ghost ? null : `bau_${"abcdefghik"[stage]}`;
      // (A class with fewer stage models than build steps keeps its last one for the rest.)
      if (show && !stills.some((o) => o.name === show)) show = stills.filter((o) => o.name.startsWith("bau_")).map((o) => o.name).sort().pop() ?? show;
      // A tombstone's look, one of four at random (grabstein.tcl: typ_a..d by irandom 4); ours by its id.
      const typ = `typ_${"abcd"[b.id % 4]}`;
      if (show === null && !ghost && stills.some((o) => o.name === typ)) show = typ;
      // A door stands open when switched open or packed, and swings away while one it lets through is at it
      // (tueren.tcl open_r: holztuer.rechts_offen; the mover registers with the door, docs/engine-re.md).
      if (show === null && !ghost && isDoor(b.kind) && this.s) {
        if (a.clips.has("rechts_oeffnen")) this.doorSwing(a, this.s, b);
        else if (this.doorOpen(this.s, b)) show = "rechts_offen";
      }
      // A living room's rocking chair and spinning wheel go with the gnome that sits at them (Mittelalterwohnzimmer.tcl
      // set_animstate: mittel_wohn.ohneschaukel, .ohnespinn, .ohnebeides).
      if (show === null && !ghost && b.kind === "Mittelalterwohnzimmer" && this.s) {
        const used = (k: number) => this.s!.gnomes.some((g) => g.id === b.guests?.[k] && g.job?.j === "fun" && g.job.building === b.id && g.busy > 0 && !g.path.length);
        const [rock, spin] = [used(0), used(1)];
        if (rock || spin) show = rock && spin ? "ohnebeides" : rock ? "ohneschaukel" : "ohnespinn";
      }
      // A wreck: the class's destroyed look where it has one (genericprod.tcl destroy: `set_anim this $cname.zerstoert`).
      if (b.hp !== undefined && b.hp <= 0 && stills.some((o) => o.name === "zerstoert")) show = "zerstoert";
      for (const o of model.children) o.visible = o.userData.still ? o.name === show : show === null;
    }
    if (a.root.userData.ghost !== ghost) {
      a.root.userData.ghost = ghost;
      a.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.userData.mat ??= m.material;
        if (!ghost) return void (m.material = m.userData.mat);
        // The thing itself seen through, as the shadow under the cursor is (seeThrough keeps each texture and its
        // cut-out: one plain material for all turned a ladder, whose rungs are cut out of flat sheets, into a slab).
        if (!m.userData.ghostMat) {
          seeThrough(m, []);
          m.userData.ghostMat = m.material;
        }
        m.material = m.userData.ghostMat;
      });
    }
    if (b.kind === "Feuerstelle" && b.built) this.play(a, "brennt");
    // A workshop's machine runs while its plan says so (prod_machineanim <class>.<clip> ... <class>.standard:
    // workplan.ts "machine="): the later ones' and those of the first worlds whose plans drive it (MACHINE_PLANS: the
    // furniture workshop, the weapon smithy, the steam hammer). Its particle sources: view/sources.ts, sourceState.
    // (Not a door's or a lift's drive, in the table too: their looks are their own, doorSwing and syncLifts; this put
    // them back to standard every frame, the door never swinging and the steam drive never running.)
    if ((b.kind in TECH_BUILDINGS || MACHINE_PLANS.has(b.kind)) && b.built && !b.pack && !ENERGY[b.kind] && !isDoor(b.kind) && !isLift(b.kind)) {
      const mv = b.order ? this.workMove(b)?.move : undefined;
      // (A clip with "!" runs once and holds: prod_machineanim ... once; the brothel's bed is its guest's, places.ts.)
      const guests = this.s && visitClip(this.s, b);
      const clip = b.kind === "Bordell" ? this.bedClip(b) : (guests ?? mv?.machine ?? "standard");
      this.play(a, clip.replace("!", ""), clip.endsWith("!"));
    }
    // The water wheel turns while the water is at it or something draws from it (wasserrad.tcl evt_timer0:
    // isunderwater or get_energysourceload over 0 plays wasserrad.drehen).
    if (b.kind === "Wasserrad" && b.built && !b.pack && this.s) {
      const e = ENERGY[b.kind]!;
      const drawn = this.s.buildings.some((o) => o.owner === b.owner && ENERGY_USE[o.kind]?.cls === e.cls && o.built && o.work > 0 && !!o.order && Math.abs(o.x + o.w / 2 - (b.x + b.w / 2)) < e.range);
      this.play(a, wheelWet(this.s, b) || drawn ? "drehen" : "standard");
    }
    // The blast furnace (hochofen.tcl prod_item_actions' prod_machineanim): its door opens at the first press of the
    // button and shuts at the second, the machine runs between the kicks, the wheel turns once the rope is pulled.
    if (b.kind === "Hochofen" && b.built && !b.pack) {
      const [clip, once] = this.furnace(b);
      this.play(a, clip, once);
    }
    // The steam engine and the reactor run while somebody draws from them (dampfmaschine.tcl and reaktor.tcl
    // evt_timer0: get_energysourceload over 0 plays their anim, the engine's steam on; ours: a workplace of their
    // class at work within their range).
    if ((b.kind === "Dampfmaschine" || b.kind === "Reaktor") && b.built && !b.pack) this.play(a, this.drawnFrom(b) ? "anim" : "standard");
    // The smelter: its machine runs from the kick to the bend that stops it (schmelze.tcl prod_machineanim
    // schmelze.ani start / schmelze.standard stop), and its fire is as big as the stems fed to it (set_firesize).
    if (b.kind === "Schmelze" && b.built && !b.pack) this.play(a, this.smelting(b).on ? "ani" : "standard");
    // The squash trap: up and armed (oben); dropping (runter) and down for 3 s after a drop, then rising (hoch).
    if (b.kind === "Plattmachfalle" && b.built && this.s) {
      const since = this.s.tick - (b.snap ?? -999);
      this.play(a, since < 3 ? "runter" : since < 30 ? "standard" : since < 38 ? "hoch" : "oben", since < 38);
    }
    if (b.kind === "Grabstein" && model) this.tombCap(model, b.built && !b.pack);
  }

  /** The dead gnome's cap on its tombstone (grabstein.tcl: Dummy_Muetze_a linked at link point 0). */
  private tombCap(model: THREE.Object3D, show: boolean) {
    const file = "muetze_a.glb";
    let cap = model.userData.cap as THREE.Object3D | undefined;
    if (!cap && show) {
      const m = this.hats.get(file);
      if (m === undefined) {
        this.hats.set(file, null);
        gltf(this.files, "models/" + file).then((x) => this.hats.set(file, smoothStatic(x))).catch(() => {});
      }
      if (!m) return;
      let at: number[] | undefined;
      model.traverse((o) => (at ??= (o.userData as { links?: Record<string, Links> }).links?.["0"]?.base ?? undefined));
      if (!at) return;
      cap = m.scene.clone(true);
      cap.position.set(at[0], at[1], at[2]);
      cap.rotation.set(at[3], at[4], at[5]);
      model.add(cap);
      model.userData.cap = cap;
    }
    if (cap) cap.visible = show;
  }

  private syncGnomes(s: State) {
    const seen = new Set<number>();
    for (const g of s.gnomes) {
      seen.add(g.id);
      // A baby grown up: made again as the gnome it is now.
      const had = this.gnomes.get(g.id);
      if (had && had.root.userData.baby !== !!g.baby) this.scene.remove(had.root), this.gnomes.delete(g.id);
      if (this.gnomes.has(g.id)) continue;
      if (g.baby) {
        this.lazyModel("baby.glb", () => {
          for (const [id, x] of this.gnomes) if (x.root.userData.baby && x.root.userData.standIn) this.scene.remove(x.root), this.gnomes.delete(id);
        });
        const b = this.actor("Baby", "baby.glb", () => this.box(0xd0a080, 0.2, 0.35), true);
        b.root.userData.baby = true;
        const [x, y] = this.spot(s, g.at, g.dx);
        b.root.position.set(x, y, Z.gnome);
        this.gnomes.set(g.id, { ...b, carry: null, carrying: null, head: null });
        continue;
      }
      const a = this.actor("Zwerg", g.female ? "frau.glb" : "mann.glb", () => {
        const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.4), new THREE.MeshLambertMaterial({ color: SEAT_COLOR[g.owner % SEAT_COLOR.length] }));
        mesh.position.y = 0.35;
        return mesh;
      }, true);
      const [x, y] = this.spot(s, g.at, g.dx);
      a.root.position.set(x, y, Z.gnome);
      a.root.userData.baby = false;
      this.gnomes.set(g.id, { ...a, carry: null, carrying: null, head: this.headOf(a) });
      this.dress(a.root, g, oldOf(s, g));
    }
    for (const g of s.gnomes) {
      const a = this.gnomes.get(g.id);
      if (a && !g.baby && a.root.userData.baby === false && (a.root.userData.old ?? 0) !== oldOf(s, g)) this.dress(a.root, g, oldOf(s, g));
    }
    for (const [id, a] of this.gnomes) if (!seen.has(id)) this.scene.remove(a.root), this.gnomes.delete(id);
    for (const [id, beam] of this.drills) if (!seen.has(id)) this.fx.remove((b) => b === beam.b), this.drills.delete(id);
  }

  /**
   * The story's people where their template put them (state.ts PEOPLE): Fenris's figures in his halls, and those drawn
   * as gnomes (figureOf: the hermit, the gatekeeper, the tournament's king, trumpeters and spectators), at the
   * template's depth (z · 0.5 + 7) and turn, on its floor or where the template has them on the scenery.
   */
  private syncPeople(s: State) {
    const seen = new Set<string>();
    for (const p of s.story.actors ?? []) {
      const key = personKey(p);
      seen.add(key);
      let a = this.people.get(key);
      // One a scene took into its cast before its model was in (castActor) is made again with it, where the scene has it.
      if (a?.root.userData.standIn && this.models.get(this.personModel(s, p) ?? "")) a = this.remakePerson(s, p, key, a);
      a ??= this.makePerson(s, p, key, false) ?? undefined;
      if (!a) continue;
      // (A scene's own show it or not: set_visibility, its fog lifted round it.)
      const cast = this.cast.has(`p${key}`);
      a.root.visible = !p.lower && (cast ? !this.castHidden.has(`p${key}`) : this.sees(p.at));
      a.root.userData.person = p;
      a.root.userData.goneAt = undefined;
      // (Back to his loop once a scene has moved him.)
      const figure = FIGURE_LOOP[p.kind];
      if (figure && !this.cutscene) this.play(a, figure);
    }
    // One the rules took away stays a moment, and through a cutscene: the gatekeeper is freed (and gone from the
    // rules) the moment her scene begins, and leaves in it (Urw_025: `call_method [Actor 0] destroy` at its end).
    const now = performance.now();
    for (const [key, a] of this.people) {
      if (seen.has(key)) continue;
      a.root.userData.goneAt ??= now;
      if (!this.keepPeople && now - a.root.userData.goneAt > 600) this.scene.remove(a.root), this.people.delete(key);
    }
  }

  /** The model a story person is drawn with (its figure's, or its class's), null for none. */
  private personModel(s: State, p: StoryPerson): string | null {
    if (FIGURE_LOOP[p.kind]) return (s.prologue && OPENING_FIGURES[p.kind]) || (this.classes[p.kind]?.model ?? "fenrir.glb");
    const f = figureOf(s, p);
    return f ? (f.model ?? (f.female ? "frau.glb" : "mann.glb")) : null;
  }

  /**
   * A story person made: Fenris's figures in his halls and Odin in his hall (FIGURE_LOOP: set_viewinfog 0, made once
   * seen, their big models fetched then and never at a game's start, no stand-in meanwhile: an interlude waits for its
   * first actor's, castModel), the others drawn as gnomes (figureOf: the hermit, the gatekeeper, the tournament's king,
   * trumpeters and spectators, the king in bed), at the template's depth (z · 0.5 + 7) and turn, on its floor or where
   * the template has them on the scenery. `force`: a scene takes it into its cast now (odin_001 finds Fenris in his far
   * cave before it lifts the fog there): made unseen, and while its model is still on its way an empty stand-in that is
   * made again once it comes (syncPeople), so the scene's actors keep their numbers.
   */
  private makePerson(s: State, p: StoryPerson, key: string, force: boolean): GnomeActor | null {
    const model = this.personModel(s, p);
    if (!model) return null;
    const figure = FIGURE_LOOP[p.kind];
    if (figure && !force && !this.sees(p.at)) return null;
    const ready = !!this.models.get(model);
    if (!ready) this.lazyModel(model, () => {});
    if (!ready && !force) return null;
    const f = figure ? null : figureOf(s, p);
    const made = this.actor(p.kind, ready ? model : null, () => new THREE.Group(), true);
    const a: GnomeActor = { ...made, carry: null, carrying: null, head: f && ready ? this.headOf(made) : null };
    this.people.set(key, a);
    if (figure) {
      const [x, y] = this.spot(s, p.at, p.dx);
      a.root.position.set(x, y, slabZ(p.z));
    } else a.root.position.set(this.ox + (p.at % s.w) + p.dx, -(this.oy + personY(s, p)), slabZ(p.z));
    a.root.rotation.y = Math.PI - p.rot;
    a.root.userData.person = p;
    if (!ready) return a;
    if (figure) this.play(a, figure);
    else if (f) {
      this.clothe(a.root, f);
      a.root.userData.figure = f;
      // (Its loop at once; an idle state's clips one after the other from the next frame: restPeople.)
      if (typeof f.rest === "string") this.play(a, f.rest);
    }
    return a;
  }

  /** A person's stand-in made again now that its model is in: where it stands, as seen, and in a scene's cast its clip. */
  private remakePerson(s: State, p: StoryPerson, key: string, old: GnomeActor): GnomeActor | undefined {
    this.people.delete(key);
    const a = this.makePerson(s, p, key, true);
    if (!a) return void this.people.set(key, old);
    this.carrySkin(old.root, a.root);
    this.scene.remove(old.root);
    a.root.position.copy(old.root.position);
    a.root.rotation.copy(old.root.rotation);
    a.root.visible = old.root.visible;
    const c = this.cast.get(`p${key}`);
    if (c) {
      c.a = a;
      if (c.clip && a.clips.has(c.clip)) this.play(a, c.clip, !c.once);
    }
    return a;
  }

  /**
   * The people drawn as gnomes, each frame: what rides their heads seated as they move, and while no scene has them
   * in its cast, their rest: an idle state's next clip once the last has played (the king's watching and his wave, a
   * spectator's fidgets). Their first rest (a loop: the hermit on his sofa) is played as they are made, and only then,
   * as before: a scene that moved one leaves it as it left it.
   */
  private restPeople() {
    for (const [key, a] of this.people) {
      const f = a.root.userData.figure as Figure | undefined;
      if (!f) continue;
      // (And what a scene puts in its hand: tourn_2100's trumpets, `link_obj [Object 0] [Actor 11] 0`.)
      const on = this.worn.get(a);
      if (a.head) this.wearThings(a.head, on ? [...f.head, on] : f.head), this.holdTool(a.playing, a.head, this.handProp.get(a) ?? "");
      if (typeof f.rest === "string" || this.cast.has(`p${key}`) || !a.clips.size) continue;
      const act = a.clips.get(a.playing);
      const u = a.root.userData as { restN?: number; restClip?: string; restQueue?: string[] };
      // (A scene's clip on it, or none yet: the idle state's next; its own: once it has played through.)
      if (act && a.playing === u.restClip && act.time < act.getClip().duration - 0.01) continue;
      const queue = u.restQueue?.length ? u.restQueue : f.rest();
      const clip = queue.shift()!;
      u.restQueue = queue;
      u.restClip = clip;
      u.restN = (u.restN ?? 0) + 1;
      this.play(a, clip, true, { frame: 0, key: `rest${u.restN}` });
    }
  }
  private keepPeople = false;
  /** A cutscene begins: the story's people stay for it, whatever the rules did with them meanwhile. */
  castKeep() {
    // The elf's model on its way from a scene's first moment (a loaded game's first scene with her).
    this.elfActor();
    this.keepPeople = true;
  }

  /** The texture variants (def_texture lists, re/tools/texture_lists.py: models/tex/tex.json), loaded once each. */
  private texTable: Promise<Record<string, (string | null)[]> | null> | null = null;
  private texCache = new Map<string, Promise<THREE.Texture | null>>();
  private texNow = new Map<string, THREE.Texture>();
  private texList: Record<string, (string | null)[]> | null = null;
  private texLists(): Promise<Record<string, (string | null)[]> | null> {
    return (this.texTable ??= this.files("models/tex/tex.json")
      .then((b) => (this.texList = b ? (JSON.parse(new TextDecoder().decode(b)) as Record<string, (string | null)[]>) : null))
      .catch(() => null));
  }

  /** What set_textureanimation gave a thing's submeshes (skin): the frame each shows, by the thing's root. */
  private skinWant = new WeakMap<THREE.Object3D, Map<number, number>>();
  /** A thing's own copies of its model's materials, by its root: one for each submesh and material of the model. */
  private skinMats = new WeakMap<THREE.Object3D, Map<string, THREE.MeshStandardMaterial>>();
  /** The model's own material behind such a copy. */
  private skinOf = new WeakMap<THREE.Material, THREE.Material>();

  /**
   * One submesh of a thing in a frame of its texture list, as the engine's set_textureanimation <thing> <submesh>
   * <frames> (the engine into the engine: the thing's own frame list for that submesh, held in mode 0) and
   * set_texturevariation <thing> <frame of submesh 0> <of 1>... (the engine, a still frame each) show it: the part's
   * material shows that frame of its texture's def_texture list (txtinit.tcl: models/tex/tex.json, texture_lists.py),
   * on a copy of its own, so no other thing of the model changes with it. What else under the thing wears that material
   * by its name wears the copy too: the model's other shapes (a frame of another shape, db3.py), a clan's hair riding
   * its head (Dummy_Voodoo_haare's own `set_textureanimation $myhairs 0 $haircolor`, wearThings). Every look a script
   * gives a model comes this way: a gnome's clothes, hair, face and eyes, a troll's skin, the sulphur wuker's, the lava
   * brood's, the dragon mother's, a ladder's metal, the giant elf's struck wings, what a scene puts on its cast. Until
   * 2026-12-03 each of those had a swap of its own by the material's name, and a scene's set_textureanimation lines
   * none: the credits' fighters stood in plain clothes, the trolls round the dragon's lair unrotted.
   */
  private skin(root: THREE.Object3D, submesh: number, frame: number) {
    let want = this.skinWant.get(root);
    if (!want) this.skinWant.set(root, (want = new Map()));
    const was = want.get(submesh);
    want.set(submesh, frame);
    // (The first frame of each list is the model's own texture: a part never changed wears it already.)
    if (was === undefined && frame === 0) return;
    this.showSkin(root, submesh);
  }

  /** What skin gave a thing, onto another drawing of it (made again: its model in after a stand-in, another model). */
  private carrySkin(from: THREE.Object3D, to: THREE.Object3D) {
    const want = this.skinWant.get(from);
    if (!want || from === to) return;
    for (const [sub, frame] of want) this.skin(to, sub, frame);
  }

  private showSkin(root: THREE.Object3D, submesh: number) {
    const frame = this.skinWant.get(root)?.get(submesh);
    if (frame === undefined) return;
    // The model's top under the thing (a stand-in has none: what it wants is shown once its model is in, carrySkin).
    const top = modelTop(root);
    const name = top && this.partName(top, submesh);
    if (!top || !name) return;
    if (!this.texList) return void this.texLists().then((t) => t && this.showSkin(root, submesh));
    // (A frame the list hasn't, or names NULL: the part stays as it is.)
    const file = this.texList[name]?.[frame];
    if (!file) return;
    const tex = this.texNow.get(file);
    if (!tex) return void this.texture(file).then((t) => t && this.showSkin(root, submesh));
    let mats = this.skinMats.get(root);
    if (!mats) this.skinMats.set(root, (mats = new Map()));
    const ownOf = (cur: THREE.Material): THREE.Material => {
      const src = this.skinOf.get(cur) ?? cur;
      const key = `${submesh}|${src.uuid}`;
      let own = mats.get(key);
      if (!own) {
        own = (src as THREE.MeshStandardMaterial).clone();
        own.userData = { ...src.userData, lit: false, own: true };
        lit(own);
        mats.set(key, own);
        this.skinOf.set(own, src);
      }
      if (own.map !== tex) (own.map = tex), (own.needsUpdate = true);
      // (By its name for what rides the thing later: wearThings.)
      (root.userData.own ??= {})[src.name] = own;
      return own;
    };
    // Its part (the parts of its own model with that number), and by the material's name what has no number of its
    // own model (its other shapes) or rides it (another model's parts).
    const walk = (o: THREE.Object3D, inTop: boolean) => {
      const mine = o === top ? true : o.userData.model ? false : inTop;
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        // (Turned to stone, the stone stays on it: what it covers changes, shown once it is flesh again.)
        const held = mesh.userData.unstoned as THREE.Material | THREE.Material[] | undefined;
        const cur = held ?? mesh.material;
        const sub = mesh.userData.submesh as number | undefined;
        const pick = (m: THREE.Material) => ((mine && sub !== undefined ? sub === submesh : (this.skinOf.get(m) ?? m).name === name) ? ownOf(m) : m);
        const now = Array.isArray(cur) ? cur.map(pick) : pick(cur);
        if (held) mesh.userData.unstoned = now;
        else mesh.material = now;
      }
      for (const c of o.children) walk(c, mine);
    };
    walk(root, false);
  }

  /** The name of a submesh's material in a model (its texture's, which names its def_texture list). */
  private partName(top: THREE.Object3D, submesh: number): string | null {
    const stack = [top];
    while (stack.length) {
      const o = stack.pop()!;
      // (Under the stone, if it is stone now: stone.)
      const m = (o.userData.unstoned ?? (o as THREE.Mesh).material) as THREE.Material | THREE.Material[] | undefined;
      if ((o as THREE.Mesh).isMesh && o.userData.submesh === submesh && m && !Array.isArray(m)) return (this.skinOf.get(m) ?? m).name;
      // (Not into what rides it: a hat's parts have numbers of their own.)
      for (const c of o.children) if (!c.userData.model) stack.push(c);
    }
    return null;
  }

  // ---- faces (faces.ts) --------------------------------------------------------------------------------------------

  private faces = new Map<string, Face>();

  /**
   * A talking gnome's eyes go to the one it talks with (z_spare_talk.tcl: the leader's set_eye_focus $talk_listener,
   * the listener's $talk_leader; z_faceanim.tcl adjust_eye_focus: within 10, from mouth to mouth, by the angle from
   * the way it faces and the angle up or down).
   */
  private eyesTo(g: Gnome, a: Actor) {
    const f = this.faces.get(`g${g.id}`);
    if (!f) return;
    // (In a cutscene the one the scene names: sq_actor focus.)
    const named = this.focusOf.get(`g${g.id}`);
    const other = named ? this.cast.get(named)?.a ?? (named[0] === "g" ? this.gnomes.get(Number(named.slice(1))) : undefined) : g.job?.j === "talk" ? this.gnomes.get(g.job.with) : undefined;
    if (!other?.root.visible) return void (f.focus = null);
    const d = other.root.position.clone().sub(a.root.position);
    if (d.length() >= 10) return void (f.focus = null);
    // The way it faces (face 0 into the wall, pi to the camera, -pi / 2 to the right) and the way to the other, on
    // the floor's plane, positive to its own right (faces.ts eyeFocus).
    const face = a.root.rotation.y;
    const angle = face - Math.atan2(-d.x, -d.z);
    const flat = Math.hypot(d.x, d.z);
    f.focus = eyeFocus(Math.atan2(Math.sin(angle), Math.cos(angle)), flat > 0.01 ? Math.atan(-d.y / flat) : 0);
  }

  /** A step of an actor's face: what its flip books show now onto its face and eyes materials (submeshes 3 and 4). */
  private faceStep(key: string, root: THREE.Object3D, dt: number, g: Gnome | null) {
    let who = root.userData.who as string | undefined;
    if (who === undefined) {
      who = "";
      root.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        for (const x of Array.isArray(m) ? m : m ? [m] : []) if (/^Z(Mann|Frau)_Gesicht_normal$/.test(x.name)) who = x.name.slice(0, 5);
      });
      root.userData.who = who;
      void this.texLists();
    }
    if (!who || !this.texList) return;
    let f = this.faces.get(key);
    if (!f) this.faces.set(key, (f = newFace()));
    // A fight's face (z_procs.tcl weapon_shield_takeout: `set_special_feeling_fanim fight_v[irandom 4]` as the weapon
    // comes out; genericfight.tcl state_leave fight_dispatch: reset_fanim_feeling). Outside a cutscene, which names
    // its actors' faces itself.
    if (g && !this.cast.has(key)) {
      const fights = g.hp > 0 && ((g.job?.j === "fight" && !g.job.catch) || g.job?.j === "brawl");
      if (fights && !root.userData.fightFace) (root.userData.fightFace = true), express(f, `fight_v${Math.floor(Math.random() * 4)}`);
      else if (!fights && root.userData.fightFace) (root.userData.fightFace = false), express(f, null);
    }
    const now = stepFace(f, dt, g, Math.random);
    // CounterDiggles' men keep their side's face (dress: the face texture is the outfit's), the eyes blinking on.
    if (g?.cw !== undefined) now[0] = 16 + g.cw;
    // The eyes a script holds on one out of play (state.ts Gnome.out.eyes: the tournament's parked two asleep, the
    // fallen Brains), kept with no blink; a scene that takes it shows its own (sequencer.tcl: set_textureanimation
    // $actor 4 0 as it is cast).
    if (g?.out?.eyes !== undefined && !this.cast.has(key)) now[1] = g.out.eyes;
    const shown = (root.userData.face ??= [0, 0]) as [number, number];
    // The mouth shapes of a spoken line (faces 9 to 15) are fetched ahead: a flip book shows each a tenth of a second.
    if (this.cast.has(key) && !root.userData.mouths) {
      root.userData.mouths = true;
      for (let n = 9; n <= 15; n++) {
        const file = this.texList[`${who}_Gesicht_normal`]?.[n];
        if (file && !this.texNow.has(file)) void this.texture(file);
      }
    }
    // On its face and its eyes (submeshes 3 and 4), as the face animation's own set_textureanimation calls put them.
    for (const k of [0, 1] as const) if (shown[k] !== now[k]) (shown[k] = now[k]), this.skin(root, 3 + k, now[k]);
  }

  /** The clips with a face of their own (story.ts clipFacesByClip), once loaded. */
  private clipFaces: Map<string, { mesh: "face" | "eyes"; list: string[] }> | null = null;
  private clipFacesLoading = false;
  /** A clip that brings its own face (smoking, carving, a stumble) starts it as the clip starts, in play too. */
  private clipFace(key: string, a: Actor) {
    if (!this.clipFaces) {
      if (!this.clipFacesLoading) (this.clipFacesLoading = true), void clipFacesByClip(this.files).then((m) => (this.clipFaces = m));
      return;
    }
    if (a.root.userData.faceClip === a.playing) return;
    a.root.userData.faceClip = a.playing;
    const fa = this.clipFaces.get(a.playing);
    if (fa) this.castFace(key, fa.mesh === "face" ? "mouth" : "eyes", fa.list);
  }

  /** A scene's word on where a cast member looks (sq_actor focus), until it is let go or the scene ends. */
  private focusOf = new Map<string, string>();
  castFocus(key: string, to: string | null) {
    if (to) this.focusOf.set(key, to);
    else this.focusOf.delete(key);
  }

  /** A scene's word on a cast member's face (sq_actor express / mouth / eyes; a clip's own face). */
  castFace(key: string, what: "express" | "mouth" | "eyes", list: string[]) {
    let f = this.faces.get(key);
    if (!f) this.faces.set(key, (f = newFace()));
    if (what === "express") express(f, list[0] ?? null);
    else startFace(f, what === "mouth" ? "face" : "eyes", list);
  }
  private texture(file: string): Promise<THREE.Texture | null> {
    let t = this.texCache.get(file);
    if (!t) {
      t = this.files("models/tex/" + file)
        .then(async (b) => {
          if (!b) return null;
          // As a glTF texture: the image as it is, not flipped (GLTFLoader's flipY false), so the models' UVs fit.
          const tex = new THREE.Texture(await createImageBitmap(new Blob([b as BlobPart], { type: "image/png" })));
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.flipY = false;
          tex.needsUpdate = true;
          this.texNow.set(file, tex);
          return tex;
        })
        .catch(() => null);
      this.texCache.set(file, t);
    }
    return t;
  }

  /**
   * A gnome's clothes and hair (set_textureanimation on submeshes 0, 1, 2: the lower body by the clothing code's first
   * digit, the upper by its second, the hair by its colour; z_methods.tcl init), its own copies of those materials.
   */
  private dress(root: THREE.Object3D, g: Gnome, old = 0) {
    // CounterDiggles' men in their side's outfit (Zwerg init's `is_counterwiggle`: set_textureanimation 0, 1, 2 and 3 to
    // style + 13, + 14, + 6 and + 16: ZMann's cw_counter1, cw_counter2, cw_terror1, cw_terror2 clothes, hair and face).
    if (g.cw !== undefined) {
      this.clothe(root, { lower: 13 + g.cw, upper: 14 + g.cw, hair: 6 + g.cw });
      this.skin(root, 3, 16 + g.cw);
      root.userData.old = old;
      this.leftSkinned.delete(root);
      return;
    }
    if (!g.look) return;
    // Greying (calc_age: past 22 days a woman's hair by her colour, a man's white; past 23 white).
    const look = old ? { cloth: g.look.cloth, hair: old > 1 || !g.female ? 5 : (AGE.hair[g.look.hair] ?? 5) } : g.look;
    root.userData.old = old;
    this.clothe(root, { lower: parseInt(look.cloth[0], 16), upper: parseInt(look.cloth[1], 16), hair: look.hair });
    // (What a scene left on it is put on again over its own: applyLeft.)
    this.leftSkinned.delete(root);
  }

  /**
   * Clothes, hair and eyes by their places in the gnomes' texture lists (set_textureanimation on submeshes 0, 1, 2, 4:
   * skin). A thing on its head that wears the head's hair (a clan's) takes the copy.
   */
  private clothe(root: THREE.Object3D, f: { lower: number; upper: number; hair: number; eyes?: number }) {
    ([f.lower, f.upper, f.hair] as const).forEach((n, sub) => this.skin(root, sub, n));
    if (f.eyes !== undefined) this.skin(root, 4, f.eyes);
  }

  /**
   * A creature's skin as its class's script puts it on (skin): the sulphur wuker's second (wuker.tcl: set_textureanimation
   * this 0 1 0 0; txtinit.tcl def_texture wuker01: wuker01, swf_wuker), the lava brood's red (brut.tcl obj_init:
   * set_texturevariation this 0 1, then this 1 1, so both its submeshes; fenbrut_gruen: fenbrut_gruen, fenbrut_rot),
   * the dragon mother's dark (drache.tcl: set_texturevariation this 1, her first submesh only; Character_Drache_b_256:
   * _b_256, _b_dunkel), a troll's by what it does (trollSkin, on both its submeshes).
   */
  private creatureSkin(a: Actor, c: Creature) {
    if (c.kind === "Schwefelwuker") this.skin(a.root, 0, 1);
    else if (c.kind === "Lavabrut") this.skin(a.root, 0, 1), this.skin(a.root, 1, 1);
    else if (c.kind === "Drache" && c.mama) this.skin(a.root, 0, 1);
    else if (c.kind === "Troll") {
      const t = trollSkin(c.skin, c.occ, c.id);
      this.skin(a.root, 0, t), this.skin(a.root, 1, t);
    }
  }

  private syncCreatures(s: State) {
    const seen = new Set<number>();
    for (const c of s.creatures) {
      // (Fenris's feet are his model's, never drawn of their own: fenris.ts hallDrawn.)
      if (c.kind === "FenrisFuss") continue;
      seen.add(c.id);
      if (this.creatures.has(c.id)) continue;
      // A kind first seen now: its model fetched (load wants only those living at the start), its stand-ins made again.
      const model = this.classes[c.kind]?.model ?? null;
      this.lazyModel(model, () => this.dropStandIns());
      const a = this.actor(c.kind, model, () => {
        const [color, w, h] = CREATURE_BOX[c.kind] ?? [0xaaaaaa, 0.3, 0.3];
        return this.box(color, w, h);
      }, true);
      this.creatureSkin(a, c);
      const t = this.creatureSpot(s, c);
      a.root.position.set(t.x, t.y, Z.creature);
      this.creatures.set(c.id, { ...a, kind: c.kind, gone: 0 });
    }
    // Killed: a fighter falls (its death in a fight: DEATH_CLIPS), the small ones are replaced by their body at once
    // (an item now), and so is a spider (its body, Spinne_tot, falls in its place: syncBarrels).
    for (const [id, a] of this.creatures) {
      if (seen.has(id) || a.gone) continue;
      if (a.kind === "Spinne") this.spiderFell.set(id, { x: a.root.position.x, y: a.root.position.y, turn: a.root.rotation.y });
      const death = DEATH_CLIPS[a.kind ?? ""];
      if (death && a.clips.has(death)) {
        a.gone = performance.now();
        this.play(a, death, true);
        // Down, then gone soon after (the original: the death clip, `wait 3`, destroy; ours lay there 4 s after the
        // fall's start and vanished at once, the owner 2026-11-16 23:2x "wuker fix death anim", "see wuker"): it fades out
        // over half a second once the clip has played.
        const act = a.clips.get(death)!;
        a.root.userData.deadFor = Math.min(3000, (act.getClip().duration / Math.max(0.01, Math.abs(act.getEffectiveTimeScale() || 1))) * 1000 + 300);
        // Struck down on a wall or in a shaft it falls to the ground under it (the original's physics; The owner
        // 2026-11-12: "wuker just defeated floating one tile in the air").
        const x = Math.floor(a.root.position.x - this.ox);
        let y = Math.floor(-a.root.position.y - this.oy - 0.01);
        let drop = 0;
        if (x >= 0 && x < s.w && y >= 0)
          while (y + 1 < s.h && s.tiles[y * s.w + x] === 0 && !grounded(s, y * s.w + x) && s.tiles[(y + 1) * s.w + x] === 0) y++, drop++;
        if (drop) a.root.userData.fallTo = a.root.position.y - drop;
      } else this.scene.remove(a.root), this.creatures.delete(id);
    }
  }

  /** Where each walker set off from (its key: g<id>, c<id>): the first step starts there, not at its tile's middle. */
  private walkFrom = new Map<string, { at: number; x: number; y: number; t: number; long: boolean }>();

  /** Where the spiders were last drawn and turned as they died: their bodies fall there (syncBarrels). */
  private spiderFell = new Map<number, { x: number; y: number; turn: number }>();

  /**
   * Where a creature is drawn now: as it walks (walker); a spider on its ceiling (and letting go of it) where its
   * template hangs it, half a tile under the rock over its tile (the templates' hanging spiders are within a tenth of
   * that; haengen_warten draws it from 0.3 to 0.8 over its origin, its legs on the rock).
   */
  private creatureSpot(s: State, c: Creature, now?: THREE.Vector3) {
    const t = this.walker(s, c, now ? `c${c.id}` : "", now);
    const sp = c.spider;
    if (c.kind === "Spinne" && sp && (sp.way === "hang" || (sp.drop && !c.falls && c.act?.seq[0]?.[0] === "haengen_zu_fallen"))) t.y = -(this.oy + Math.floor(c.at / s.w) + 0.5);
    // A lava brood's leap (brut.tcl salto_forward: its salto flown at a velocity; ours over an arc of a tile).
    if (c.gait === "leap" && c.path.length && c.stepLen) {
      const f = Math.min(1, (c.step + this.tickT()) / c.stepLen);
      t.y += BROOD.leap.arc * 4 * f * (1 - f);
    }
    return t;
  }

  /**
   * The clip a creature's act has it play now (a spider's or a brood's play_anim, clip after clip; data.ts SPIDER,
   * BROOD), each from its first frame; none once they are played, or once a blow since they began broke them off (the
   * one that set them off, as a spider's getting up when struck, doesn't).
   */
  private actNow(c: Creature, s?: State): { clip: string; key: string } | null {
    const act = c.act;
    if (!act || !s || c.hit < s.tick - act.t) return null;
    let t = s.tick - act.t;
    for (let k = 0; k < act.seq.length; k++) {
      const [clip, f] = act.seq[k];
      if (t < f) return { clip, key: `${act.t}.${k}` };
      t -= f;
    }
    return null;
  }

  /**
   * Where the rules have a walker (a gnome or a creature) now, between its tile and the next, and which way it goes. A
   * walk sets off from where the walker stood (`from`: where it is drawn when it starts) and its last step ends on the
   * spot it will stand on (its dx in the last tile), so neither end jumps to a tile's middle.
   */
  private walker(s: State, w: { at: number; dx: number; path: number[]; step: number; stepLen: number; pivot?: unknown }, key = "", now?: THREE.Vector3): { x: number; y: number; dir: "left" | "right" | "up" | "down" | null } {
    const next = w.path[0];
    if (next === undefined || !w.stepLen || w.pivot) {
      this.walkFrom.delete(key);
      const [ax, ay] = this.spot(s, w.at, w.path.length ? 0.5 : w.dx);
      return { x: ax, y: ay, dir: null };
    }
    let from = key ? this.walkFrom.get(key) : undefined;
    if (key && !from && now) this.walkFrom.set(key, (from = { at: w.at, x: now.x, y: now.y, t: performance.now(), long: w.path.length >= WALK_LONG }));
    const [ax, ay] = from && from.at === w.at ? [from.x, from.y] : this.spot(s, w.at, 0.5);
    const [bx, by] = this.spot(s, next, w.path.length === 1 ? w.dx : 0.5);
    // Dead reckoning between ticks as the original draws (pos + vel·t, engine-re.md "Smooth animation"): the step goes
    // on by how far we are into the current tick, so a walk is smooth at any frame rate and never lags behind.
    const f = Math.min(1, (w.step + this.tickT()) / w.stepLen);
    const d = next - w.at;
    // (Up or down a stair, world.ts stair: walked to the side.)
    const side = (next % s.w) - (w.at % s.w);
    const dir = side > 0 ? "right" : side < 0 ? "left" : d > 0 ? "down" : "up";
    // Up or down a narrow shaft: down its middle, not along the tile's own centre beside one wall (a gnome in a shaft
    // two wide climbed half inside its left wall: the owner 2026-11-10 21:15 "when diggles climb down sometimes they overlap
    // with shaft side walls").
    if (dir === "up" || dir === "down") {
      const mid = (i: number, x: number) => {
        const c = this.shaftMid(s, i);
        return c === null ? x : this.ox + c;
      };
      const mx = mid(w.at, ax);
      const nx = mid(next, bx);
      return { x: mx + (nx - mx) * f, y: ay + (by - ay) * f, dir };
    }
    return { x: ax + (bx - ax) * f, y: ay + (by - ay) * f, dir };
  }

  /**
   * A plant's clips as the original plays them (pflanzen.tcl obj_init, open_myself, close_myself, both plants): shut
   * it holds zu_loop's first frame (`set_anim this $stillanim 0 $ANIM_STILL`), which runs as a loop only while it is
   * `busy` (the alien plant gathering poison, the spitting plant turning); opening plays oeffnen_ani once and then
   * auf_loop, shutting schliessen_ani once and then the held frame.
   */
  private plantClip(a: Actor, open: boolean, busy: boolean) {
    const u = a.root.userData as { plantOpen?: boolean; plantTurn?: string };
    // (As it is first seen, no turn is played.)
    u.plantOpen ??= open;
    if (u.plantOpen !== open) {
      u.plantOpen = open;
      u.plantTurn = open ? "oeffnen_ani" : "schliessen_ani";
      if (a.clips.has(u.plantTurn)) return void this.play(a, u.plantTurn, true);
      u.plantTurn = undefined;
    }
    if (u.plantTurn) {
      if (a.clips.get(u.plantTurn)?.isRunning()) return;
      u.plantTurn = undefined;
    }
    this.play(a, open ? "auf_loop" : "zu_loop");
    const shut = open ? undefined : a.clips.get("zu_loop");
    if (!shut) return;
    if (busy) shut.paused = false;
    else (shut.time = 0), (shut.paused = true);
  }

  /** The clip for what a creature does now (hamster.glb, troll.glb; the caterpillar has one). */
  private creatureClip(c: Creature, dir: string | null, s?: State): { clip: string; face: number; from?: { frame: number; hold?: boolean; key?: string }; keep?: true } {
    // The alien plant: shut and still (zu_loop held), pulsing as it gathers poison, open while someone is near
    // (pflanzen.tcl set_class_anim pulse / openloop).
    // (Shut is zu_loop, never `standard`, the model's own pose with its head out: the owner 2026-11-22 "plant should be
    // folded rest shape egg like ... only when you approach it opens up"; plantClip holds and turns it.)
    if (c.kind === "Alienpflanze") return { clip: c.plant?.open ? "auf_loop" : "zu_loop", face: Math.PI };
    // The spitting plant: open while someone is near (openloop), else shut and still; turned as its mouth points (its
    // model's roty is the aim + 0.4, pflanzen.tcl rotate_cont).
    if (c.kind === "Fresspflanze") return { clip: c.fress?.open ? "auf_loop" : "zu_loop", face: (c.fress?.aim ?? 0) + 0.4 };
    // The octopus on its stairs (Krake.tcl: krake.warten, its swings, treffer when struck), out of the picture.
    if (c.kind === "Krake") return { clip: c.act ? c.act.seq[0][0] : c.hit < 6 ? "treffer" : "warten", face: Math.PI };
    // The dragon (drache.tcl: liegen_schlafen while it is buried, sitzen_warten_a.. after, sitzen_vorbeugen for its blow,
    // its fire's clips, its turn about), turned as its template turns it (both lava and metal: roty 4.71, to the right,
    // the way its fire goes; ours is pi less the engine's), each clip of its from the start.
    if (c.kind === "Drache") {
      // (The dragon mother is awake from the start: drache.tcl state_triggerfresh this idle, never the metal dragon's sleep.)
      const st = c.mama ? undefined : s?.story.dragon?.state;
      const face = c.rot !== undefined ? Math.PI - c.rot : Math.PI;
      if (c.act) return { clip: c.act.seq[0][0], face, from: { frame: 0, key: String(c.act.t) } };
      return { clip: c.hit < 6 ? "sitzen_get_vorne_leicht" : st === "asleep" || st === "asked" ? "liegen_schlafen" : "sitzen_warten_a", face };
    }
    // The training dummies (misc_items.tcl Holzpuppe, Trainingspuppe): standing still as their template turned them
    // (set_anim ... standard ANIM_STILL), their one clip (obw_puppe_a / _b.anim, a second long: fight.tcl's PAusw
    // dodge and PBeat beat) played from its start as a blow lands on them and as they strike back.
    if (PUPPETS.includes(c.kind)) {
      const face = Math.PI - (c.rot ?? 0);
      if (!s) return { clip: "standard", face, from: { frame: 0, hold: true } };
      const last = Math.max(s.tick - c.hit, c.cool > 0 ? s.tick - (FIGHT.blow - c.cool) : -Infinity);
      if (s.tick - last < TICKS_PER_S) return { clip: "anim", face, from: { frame: 0, key: String(last) } };
      return { clip: "standard", face, from: { frame: 0, hold: true } };
    }
    const side = dir === "right" ? -Math.PI / 2 : dir === "left" ? Math.PI / 2 : c.face > 0 ? -Math.PI / 2 : Math.PI / 2;
    // The dragon baby (drachenb.tcl; metal.ts babyRound): what its round plays (its waits, gnawing, a look about, its
    // tail, trampling, a scratch, its changes of pose), each from its start, toward us; its fire (sitzen_ or
    // stehen_speien) turned to what it burns. Struck stehen_get_vorne_leicht (fight.tcl DBHit1), at a foe its bite
    // (DBBeat1 stehen_beissen, one a blow) and stehen_warten between (kungfustillani). Its walks are its animset 0's
    // (stehen_laufen_loop), up and down a wall hovering (climbup stehen_schweben_oben_loop, climbdown _unten_loop, along
    // it stehen_schweben_loop); at rest it sits (sitzen_warten_a) or stands (stehen_warten) as its last pose left it.
    if (c.kind === "Drachenbaby") {
      const act = this.actNow(c, s);
      if (act) return { clip: act.clip, face: act.clip.includes("speien") ? side : Math.PI * 0.9, from: { frame: 0, key: act.key } };
      if (c.hit < 6) return { clip: "stehen_get_vorne_leicht", face: side };
      if (c.target && !dir && s) return { clip: "stehen_beissen", face: side, from: { frame: 0, key: `bite${s.tick - (METAL.baby.blow - c.cool)}` } };
      if (dir === "up") return { clip: "stehen_schweben_oben_loop", face: 0 };
      if (dir === "down") return { clip: "stehen_schweben_unten_loop", face: 0 };
      if (dir && s && !grounded(s, c.at) && (c.path[0] === undefined || !grounded(s, c.path[0]))) return { clip: "stehen_schweben_loop", face: side };
      if (dir) return { clip: "stehen_laufen_loop", face: side };
      return { clip: c.idle?.sits ? "sitzen_warten_a" : "stehen_warten", face: c.target ? side : Math.PI * 0.9 };
    }
    // Trapped (data.ts TRAPPED, its `state trapped`), turned as it was: its clip down to the frame it holds (or played
    // through and held at its end), its getting up from where its script starts it; petrified, as stone meanwhile.
    if (c.trapped) {
      const how = TRAP_CLIPS[c.kind]?.[c.trapped.how];
      const ph = trapPhase(c.kind, c.trapped);
      if (how && ph !== "up") return { clip: how.down, face: side, from: ph === "hold" && how.hold !== undefined ? { frame: how.hold, hold: true } : { frame: 0 }, keep: true };
      if (how?.up) return { clip: how.up, face: side, from: { frame: how.upFrom ?? 0 }, keep: true };
    }
    if (c.kind === "Troll") {
      if (c.hit < 6) return { clip: "vorne_mitte_get_leicht", face: side };
      // Getting up from its bed, the floor or its seat; at work at its place, its occupation's clips (t_procs.tcl:
      // salut_warten, sitzen_wuerfeln, the cards, liegen_schlafen, bett_*_schlafen by its bed's floor).
      const bed = "abc"[Math.max(0, Math.min(2, (c.bed ?? 1) - 1))];
      // At its place it is turned as its template turned it (its bed and its table stand by that), ours being pi less
      // the original's angle; one made without a template looks out of the picture.
      const placed = c.rot !== undefined ? Math.PI - c.rot : Math.PI * 0.9;
      // On its round: what it plays at a point, clip after clip; the alarm's fright (its call is such a row too).
      if (c.act && s && !c.target) {
        let t = s.tick - c.act.t;
        const turned = c.act.face === "back" ? 0 : c.act.face === "right" ? -Math.PI / 2 : c.act.face === "left" ? Math.PI / 2 : c.act.face === "front" ? Math.PI : c.alarm ? side : Math.PI * 0.9;
        for (const [clip, f] of c.act.seq) {
          if (t < f) return { clip, face: turned };
          t -= f;
        }
      }
      if (c.alarm?.step === "fright") return { clip: "stehen_erschrecken", face: side };
      if (c.rising !== undefined && s && c.rising > s.tick) return { clip: c.occ === "sleep" ? "liegen_zu_stehen" : c.occ === "sleepbed" ? `bett_${bed}_zu_stehen` : "sitzen_zu_stehen", face: c.at === c.home ? placed : Math.PI * 0.9 };
      if (!dir && !c.target && c.alert === undefined && c.occ && c.occ !== "guard" && c.at === c.home) {
        const t = s ? Math.floor(s.tick / 60) : 0;
        const clip = c.occ === "salut" ? `salut_warten_${"ab"[t % 2]}` : c.occ === "dicing" ? "sitzen_wuerfeln" : c.occ === "cards" ? ["sitzen_kartenmischen", "sitzen_kartenausspielen", "sitzen_kartenwarten"][(t + c.id) % 3] : c.occ === "sleep" ? "liegen_schlafen_a" : `bett_${bed}_schlafen`;
        return { clip, face: placed };
      }
      // Armed (its template's weapon, t_procs.tcl troll_init): its weapon's pose's blows and its stand in a fight
      // (fight.tcl TBeat4-10; t_globals.tcl swordstillani schwert_warten_a, twohandstillani speer_warten_a).
      const pose = c.weapon ? BLOWS.weapon[c.weapon]?.[1] : undefined;
      const armed = pose === "sword" ? (["schwert_oben", "schwert_mitte", "schwert_unten"] as const) : pose === "twohand" ? (["speer_oben", "speer_mitte_a", "speer_mitte_b", "speer_mitte_c"] as const) : null;
      if (c.target && c.cool > FIGHT.troll.blow - 10) return { clip: c.swing ?? (armed ? armed[c.id % armed.length] : c.id % 2 ? "stehen_faustschlag" : "stehen_watschen"), face: side };
      if (dir) return { clip: c.gait === "run" && dir !== "up" && dir !== "down" ? "stehen_laufen_loop" : "stehen_gehen_loop", face: dir === "up" || dir === "down" ? 0 : side };
      if (c.target && armed) return { clip: pose === "sword" ? "schwert_warten_a" : "speer_warten_a", face: side };
      return { clip: "stehen_warten_a", face: c.target ? side : Math.PI * 0.9 };
    }
    if (c.kind === "Wuker" || c.kind === "Schwefelwuker") {
      // w_globals.tcl's animsets: 0 walk (gehen), 1 run (lauf_a), 2 sniff (schnueffeln_b); on a wall kletter_*; its
      // blows and hits from fight.tcl (WBeat1-4, WHit2).
      // On a wall (fight.tcl WBeat5/6, WHit13/14): struck it comes off (kletter_runterfallen) and drops; its blows from
      // there are kletter_schlagen_a and kletter_treten_a, and it hangs in kletter_standanim.
      const wall = !!s && !grounded(s, c.at);
      if (c.falls) return { clip: "kletter_runterfallen", face: 0 };
      if (wall && c.target && !dir) return { clip: c.cool > FIGHT.wuker.blow - 10 ? (c.id % 2 ? "kletter_schlagen_a" : "kletter_treten_a") : "kletter_standanim", face: 0 };
      if (wall && !dir) return { clip: "kletter_standanim", face: 0 };
      if (c.hit < 6) return { clip: "mitte_get_leicht", face: side };
      if (c.target && !dir && c.cool > FIGHT.wuker.blow - 10) return { clip: c.swing ?? ["beissen_mitte", "boxen_oben", "treten_oben", "schlagen_oben"][c.id % 4], face: side };
      if (dir === "up") return { clip: "kletter_hoch", face: 0 };
      if (dir === "down") return { clip: "kletter_runter", face: 0 };
      if (dir && s && !grounded(s, c.at) && (c.path[0] === undefined || !grounded(s, c.path[0]))) return { clip: dir === "right" ? "kletter_rechts" : "kletter_links", face: 0 };
      if (dir) return { clip: c.gait === "run" ? "lauf_a_loop" : c.gait === "sniff" ? "schnueffeln_b_loop" : "gehen_loop", face: side };
      if (c.fidget !== undefined) return { clip: WUKER_FIDGETS[c.fidget % WUKER_FIDGETS.length], face: Math.PI * 0.9 };
      return { clip: "stand_atmen_a", face: c.target ? side : Math.PI * 0.9 };
    }
    if (c.kind === "Hamster") {
      // Shot with a slingshot it lies limp until picked up or awake (hamster.tcl wait_time: hamster.getroffen held).
      if (c.hit < 6 || c.paralyzed !== undefined) return { clip: "getroffen", face: side };
      // hamster.tcl: about its place it hops two to four tiles (hoppel_random: animset 1, hoppeln); further, to food
      // or away from a gnome, it runs (walk_random 5, walk_pos: animset 0, laufen). Its gallop (animset 2) is the
      // ridden hamster's.
      if (dir) return { clip: c.path.length > 4 || c.gait === "run" ? "laufen_loop" : "hoppeln_loop", face: side };
      return { clip: c.wait > 30 && c.id % 2 ? "putzen_loop" : "stand_anim", face: side };
    }
    // The crystal brood and the lava brood (brut.tcl, one class body; data.ts BROOD): what it plays through first (its
    // idle things, its roar), each from its start; struck vorne_get_leicht (fight.tcl KBHit1, LBHit1), its blows the
    // ones the rules drew (KBBeat1, 2: beissen_a, hornstoss; LBBeat1-5: beissen_a, b, c, fusstritt, sprung_beissen);
    // the crystal brood walks sneaking and runs at a foe (its walk_animset 2, schleichen; run_animset 0, laufen), the
    // lava brood walks so and rolls at it (0, laufen; 1, rollen), and leaps in a salto (salto_vor, once); at rest
    // warten_a's first frame held (obj_init: set_anim this brut.warten_a 0 $ANIM_STILL, its kungfustillani too).
    if (c.kind === "Kristallbrut" || c.kind === "Lavabrut") {
      const lava = c.kind === "Lavabrut";
      const turned = c.target ? side : Math.PI * 0.9;
      const act = this.actNow(c, s);
      if (act) return { clip: act.clip, face: turned, from: { frame: 0, key: act.key } };
      if (c.gait === "leap" && c.path.length) return { clip: "salto_vor", face: side, from: { frame: 0, key: `leap${c.path[0]}` } };
      if (c.hit < 6) return { clip: "vorne_get_leicht", face: side };
      if (c.target && !dir && c.cool > FIGHT.wuker.blow - 10) return { clip: c.swing ?? (c.id % 2 ? "hornstoss" : "beissen_a"), face: side };
      if (dir) return { clip: c.gait === "run" ? (lava ? "rollen_loop" : "laufen_loop") : lava ? "laufen_loop" : "schleichen_loop", face: side };
      return { clip: "warten_a", face: turned, from: { frame: 0, hold: true } };
    }
    // The giant hamster let out of its wheel (riesenhamster.tcl standanim; fight.tcl RHBeat1 schlagen, RHHit1
    // get_vorn_leicht; its walk gehen_loop).
    if (c.kind === "Riesenhamster") {
      if (c.hit < 6) return { clip: "get_vorn_leicht", face: side };
      if (c.target && !dir && c.cool > FIGHT.wuker.blow - 10) return { clip: "schlagen", face: side };
      if (dir) return { clip: "gehen_loop", face: side };
      return { clip: "standanim", face: c.target ? side : Math.PI * 0.9 };
    }
    // The spider (spinne.tcl; data.ts SPIDER). Its model's frames are two shapes, so it is a flip book (models.json
    // "flip"). What it plays through first (letting go of its ceiling, landing, spinning itself in, getting up from
    // playing dead, falling as dead), each from its start; on its ceiling haengen_warten's first frame held, falling
    // fallen_loop, playing dead tot_a_stellen's first frame held (its obj_init, state deceiving); in a fight drohen,
    // its bite drohen_beissen, struck drohen_get_vorne_leicht (fight.tcl SIdl1, SBeat1, SHit1); its walks by its
    // animsets: 0 stehen_gehen, 1 its run stehen_laufen, 2 its leap stehen_springen_weit; on a wall klettern_* and
    // klettern_auf's first frame at rest there (idle_anim); waiting still stehen_warten_a's first frame held (state
    // waiting), else its idle stehen_warten_b (idleb, looped).
    if (c.kind === "Spinne") {
      const sp = c.spider;
      const act = this.actNow(c, s);
      if (act) return { clip: act.clip, face: side, from: { frame: 0, key: act.key } };
      if (sp?.way === "hang") return { clip: "haengen_warten", face: Math.PI * 0.9, from: { frame: 0, hold: true } };
      if (c.falls) return { clip: "fallen_loop", face: side };
      if (sp?.way === "dead") return { clip: "tot_a_stellen", face: side, from: { frame: 0, hold: true } };
      if (c.hit < 6) return { clip: "drohen_get_vorne_leicht", face: side };
      if (c.target && !dir && c.cool > FIGHT.wuker.blow - 10) return { clip: "drohen_beissen", face: side };
      if (dir === "up") return { clip: "klettern_auf", face: 0 };
      if (dir === "down") return { clip: "klettern_ab", face: 0 };
      if (dir && s && !grounded(s, c.at) && (c.path[0] === undefined || !grounded(s, c.path[0]))) return { clip: dir === "right" ? "klettern_rechts" : "klettern_links", face: 0 };
      if (dir) return { clip: c.gait === "jump" ? "stehen_springen_weit" : c.gait === "run" ? "stehen_laufen" : "stehen_gehen", face: side };
      if (s && !grounded(s, c.at)) return { clip: "klettern_auf", face: 0, from: { frame: 0, hold: true } };
      if (c.target) return { clip: "drohen", face: side };
      return sp?.way === "still" ? { clip: "stehen_warten_a", face: Math.PI * 0.9, from: { frame: 0, hold: true } } : { clip: "stehen_warten_b", face: Math.PI * 0.9 };
    }
    // The caterpillar crawls (raupe.tcl: set_anim raupe<n>.kriechen looped while it moves, .standard still).
    // Its model lies along x, the head at +x (the other animals look down -z): it crawled sideways (2026-11-12),
    // then backwards with the head taken for -x (2026-11-13).
    const along = side < 0 ? 0 : Math.PI;
    if (c.kind === "Raupe") return { clip: dir ? "kriechen" : "standard", face: along };
    return { clip: "standard", face: side };
  }

  /** Where the rules have a gnome now, between its tile and the next (world units), and which way it goes. */
  private gnomeTarget(s: State, g: Gnome) {
    // Walking through a tile, down its middle; standing, where in it the rules put it.
    return this.walker(s, g, `g${g.id}`, this.gnomes.get(g.id)?.root.position);
  }

  /** A cook at its fire, once there (the rules have it beside the fire): its work dummy 2's place, world units. */
  private cookSpot(s: State, g: Gnome): { x: number; z: number } | null {
    const j = g.job;
    if (j?.j !== "make" || g.path.length || !g.busy) return null;
    const b = s.buildings.find((x) => x.id === j.building);
    // (Still there for the sigh after the last one, the order done.)
    if (!b || (b.kind !== "Feuerstelle" && !b.order) || (!b.order && j.step !== "tired")) return null;
    const root = this.things.get(b.id)?.root;
    // At the dummy its move has it at (workplan.ts; the workshops' dummies we know, data.ts DUMMY), the fire's cook
    // at dummy 2 otherwise.
    // (Setting the empty box down, putting a piece in and closing it, it stands by the box where the rules have it,
    // turned to it: feuerstelle.tcl prod_go_near_workdummy 3 0.5, prod_turnright, the box beamed a step further.
    // Drawn at the fire's dummy 2 all the while, it bent over nothing with its back to the box: the owner 2026-11-14.)
    if (j.step === "set" || j.step === "put" || j.step === "close") return null;
    // Inventing, it stands at the invention dummy all the while, in front of the workshop, and thinks there (it
    // walked the making's moves round the stonemason through the block: the owner's notes 2026-11-17 06:19-06:20).
    const inventing = b.order && !sideOf(s, g.owner).known.includes(b.order.item);
    const at = j.step && j.step !== "work" ? undefined : inventing ? (INVENT_DUMMY[b.kind] ?? 2) : this.workMove(b)?.move.at;
    const d = (at !== undefined ? DUMMY[b.kind]?.[at] : undefined) ?? (b.kind === "Feuerstelle" ? DUMMY.Feuerstelle![2] : undefined);
    if (!root || !d) return null;
    const here = { x: root.position.x + d[0], z: root.position.z + d[1] };
    const off = !inventing && (!j.step || j.step === "work") ? this.fetchWalk(s, b) : null;
    return off ? { x: here.x + (off.x - here.x) * off.f, z: here.z + (off.z - here.z) * off.f } : here;
  }

  /**
   * A worker off to the material and back (workplan.ts `walk`: prod_walk to the next piece lying before the workshop,
   * then to its dummy again): where the material lies and how far of the way it is (0 at its dummy, 1 there), and
   * which way it goes. Drawn at its dummy all the while, it walked on the spot (2026-11-22: "walks to the side,
   * stuck in place i think idea is she brings the next log?").
   */
  private fetchWalk(s: State, b: Building): { x: number; z: number; f: number; out: boolean } | null {
    const m = b.order ? this.workMove(b) : null;
    if (!m || m.move.walk !== -1) return null;
    const [x] = this.spot(s, b.y * s.w + b.x, 0.25);
    const f = m.into / Math.max(1, m.move.ticks);
    return { x, z: Z.item + 0.6, f: f < 0.5 ? f * 2 : 2 - f * 2, out: f < 0.5 };
  }

  /**
   * A gnome setting a box up, at it: the step it is on (as the rules count them) and, past the first, the building's
   * build dummy for it (data.ts BUILD_UP; prod_buildup_rep's set_pos / set_roty), in world units.
   */
  private buildStep(s: State, g: Gnome): { clip: string; face: number; x?: number; y?: number; z?: number } | null {
    const j = g.job;
    if (j?.j !== "build" || g.path.length || !g.busy) return null;
    const b = s.buildings.find((x) => x.id === j.building);
    const steps = b && BUILD_UP[b.kind];
    if (!b || !steps) return null;
    const k = Math.min(steps.length, Math.floor((b.progress / setupTicks(b.kind)) * (BUILDINGS[b.kind].steps + 1)));
    const root = this.things.get(b.id)?.root;
    // Step 0 digs at the opened box, which lies where the building stands: beside it in front, in its depth (drawn on
    // the gnome's own lane a tile off, it dug behind the camp's tree: the owner's note 2026-11-16 22:23).
    if (k === 0) return root ? { clip: "buddeln_unten_stein", face: Math.PI, x: root.position.x - 0.55, y: root.position.y, z: root.position.z + 0.7 } : { clip: "buddeln_unten_stein", face: Math.PI };
    const [clip, x, y, z, rot] = steps[k - 1];
    // The original turns the gnome to its link's y + pi: its 0 looks at the camera (ours is pi there, depth mirrored),
    // so the builder stands before its link with its back to the camera, looking at the building it hammers on.
    // (pi - rot left the pi out and had it hammer at the air in front: the owner's note 2026-11-21 22:42.)
    const face = -rot;
    return root ? { clip, face, x: root.position.x + x, y: root.position.y + y, z: root.position.z + z } : { clip, face };
  }

  /** A gnome at a flag's rope: beside the flag as it is drawn (the class's flag offset), in its depth. */
  private ropeSpot(s: State, g: Gnome): { x: number; z: number } | null {
    const j = g.job;
    if (j?.j !== "conquer" || g.path.length) return null;
    const f = this.flags.get(j.building);
    const b = s.buildings.find((x) => x.id === j.building);
    if (!f || !b || Math.abs(f.position.x - this.gnomeTarget(s, g).x) > 2.5) return null;
    return { x: f.position.x - 0.35, z: f.position.z + 0.1 };
  }

  /** A gnome eating at its seat by a fireplace or a kitchen's table: the seat's link, and at a table the way it sits. */
  private eatSpot(s: State, g: Gnome): { x: number; z: number; angle?: number } | null {
    const j = g.job;
    if (j?.j !== "eat" || j.building === undefined || j.seat === undefined || g.path.length || !g.busy) return null;
    const b = s.buildings.find((x) => x.id === j.building);
    const seat = b && EAT_AT[b.kind]?.seats[j.seat];
    const root = b && this.things.get(b.id)?.root;
    return seat && root ? { x: root.position.x + seat.x, z: root.position.z + seat.z, angle: seat.angle } : null;
  }

  /** A gnome at a living room's seat or a bath's place, once there: the place's link, and the way it turns. */
  private seatSpot(s: State, g: Gnome): { x: number; z: number; angle: number } | null {
    const j = g.job;
    if (j?.j === "school" && !g.path.length && g.busy) {
      const sb = s.buildings.find((x) => x.id === j.building);
      const d = sb && DUMMY[sb.kind]?.[SCHOOL.links[j.seat]];
      const r = sb && this.things.get(sb.id)?.root;
      return d && r ? { x: r.position.x + d[0], z: r.position.z + d[1], angle: 3.14 } : null;
    }
    if ((j?.j !== "fun" && j?.j !== "bathe") || j.building === undefined || j.seat === undefined || g.path.length || !g.busy) return null;
    const b = s.buildings.find((x) => x.id === j.building);
    const seat = b && (j.j === "fun" ? HOME[b.kind]?.[j.seat] : BATH.seats[b.kind]?.[j.seat]);
    const root = b && this.things.get(b.id)?.root;
    if (!seat || !root) return null;
    const spot = { x: root.position.x + seat.x, z: root.position.z + seat.z, angle: seat.angle };
    // After the privy a few steps to the basin, the hands washed there (Industriebad.tcl, Luxusbad.tcl: walk_dummy,
    // rotate_toangle).
    const basin = j.j === "bathe" && "basin" in seat ? seat.basin : undefined;
    const f = basin ? bathAt(j.seat, j.t, b.kind).basin : 0;
    if (!basin || !f) return spot;
    const to = { x: root.position.x + basin.x, z: root.position.z + basin.z };
    if (f >= 1) return { ...to, angle: basin.angle };
    // (On its way: turned the way it walks; ours is pi minus the engine's.)
    return { x: spot.x + (to.x - spot.x) * f, z: spot.z + (to.z - spot.z) * f, angle: Math.PI - Math.atan2(spot.x - to.x, spot.z - to.z) };
  }

  /**
   * The brothel's bed (bordell.tcl open_bed, shake_bed, auto_close): open as the two get in, shut and shaking, open
   * again as they get out, and shut by itself five seconds after it opened (places.ts keeps when: `b.bed`).
   */
  private bedClip(b: Building): string {
    const s = this.s;
    const t = s && trystAt(s, b)?.j;
    if (t?.st === "in") return t.t < BROTHEL.swing ? "schliessen!" : "bett_anim";
    if (t?.st === "start" || t?.st === "out") return "oeffnen!";
    const since = s && b.bed ? s.tick - b.bed.open : Infinity;
    return since < BROTHEL.shut ? "oeffnen!" : since < BROTHEL.shut + BROTHEL.swing ? "schliessen!" : "standard";
  }

  /**
   * A gnome at the theatre or the brothel, once there (places.ts): a guest of the theatre at its seat's or standing
   * place's link, turned to the stage; at the brothel the guest and the one at work by the bed's links (bordell.tcl:
   * the man by the waiting place first, the two turned to the bed at its side), unseen while the bed shakes.
   */
  private placeSpot(s: State, g: Gnome): { x: number; z: number; clip: string; face: number; hide?: boolean } | null {
    const j = g.job;
    if ((j?.j !== "show" && j?.j !== "tryst" && j?.j !== "visit" && j?.j !== "make") || g.path.length) return null;
    const b = s.buildings.find((x) => x.id === j.building);
    const root = b && this.things.get(b.id)?.root;
    if (!b || !root || (b.kind !== "Theater" && b.kind !== "Bordell" && !VISIT[b.kind])) return null;
    const link = (k: number) => ({ x: root.position.x + (DUMMY[b.kind]?.[k]?.[0] ?? 0), z: root.position.z + (DUMMY[b.kind]?.[k]?.[1] ?? 0) });
    if (j.j === "visit") {
      // At the bowling alley or the gym: at its link, or between two of them; turned as its act has it.
      if (g.at !== j.to || !g.busy) return null;
      const to = link(j.at);
      if (j.from !== undefined) {
        const a = link(j.from);
        const f = 1 - Math.max(0, j.left - 1) / VISIT_WALK;
        return { x: a.x + (to.x - a.x) * f, z: a.z + (to.z - a.z) * f, clip: "gehen_loop", face: to.x > a.x ? -Math.PI / 2 : Math.PI / 2 };
      }
      // ("@" an angle as the script turns it: rotate_toangle, the view's face pi less it.)
      const face = j.face?.[0] === "@" ? Math.PI - Number(j.face.slice(1)) : j.face === "back" ? 0 : j.face === "left" ? Math.PI / 2 : j.face === "right" ? -Math.PI / 2 : Math.PI * 0.9;
      return { ...to, clip: j.clip, face };
    }
    if (VISIT[b.kind]) return null;
    if (j.j === "show") {
      if (g.at !== j.to || !g.busy) return null;
      return { ...link(j.place < THEATRE.seats.length ? THEATRE.seats[j.place] : THEATRE.waits[j.place - THEATRE.seats.length]), clip: showClip(j), face: 0 };
    }
    if (b.kind !== "Bordell") return null;
    // (A guest called away from the shaking bed gets out of it as no longer the brothel's guest: by its own visit.)
    const pair = j.j === "tryst" ? { g, j } : trystAt(s, b);
    if (!pair || (j.j === "tryst" && g.at !== j.to)) return null;
    const t = pair.j;
    const guest = j.j === "tryst";
    const front = Math.PI * 0.9;
    if (t.st === "wait") return guest ? { ...link(BROTHEL.door), clip: t.t % 22 < 17 ? "spaehen" : "wippen", face: front } : null;
    if (!guest && !g.busy) return null;
    const side = BROTHEL.sides[t.side];
    const bed = link(side.bed);
    // (prod_turnright at the bed's link 1, prod_turnleft at 3.)
    const turned = t.side === 0 ? -Math.PI / 2 : Math.PI / 2;
    if (t.st === "go") {
      const from = link(guest ? BROTHEL.door : BROTHEL.stand);
      const wait = link(side.wait);
      const walk = (a: { x: number; z: number }, c: { x: number; z: number }, f: number) => ({ x: a.x + (c.x - a.x) * f, z: a.z + (c.z - a.z) * f, clip: "gehen_loop", face: c.x > a.x ? -Math.PI / 2 : Math.PI / 2 });
      const w = 16;
      if (!g.female) {
        // The man: to the waiting place, a moment there, then to the bed.
        if (t.t < w) return walk(from, wait, t.t / w);
        if (t.t < BROTHEL.go - w) return { ...wait, clip: "wippen", face: turned };
        return walk(wait, bed, (t.t - (BROTHEL.go - w)) / w);
      }
      // The woman: the come-on where she stands (the guest's "play_anim brothela"), then to the bed.
      if (guest && t.t < 21) return { ...from, clip: "bordell_a", face: front };
      const t0 = guest ? 21 : 0;
      if (t.t < t0 + w) return walk(from, bed, (t.t - t0) / w);
      return { ...bed, clip: t.t < t0 + w + 9 ? "bordell_c_start" : "bordell_c_loop", face: turned };
    }
    if (t.st === "start") return { ...bed, clip: t.t < 9 ? "bordell_c_start" : "bordell_c_loop", face: turned };
    if (t.st === "in") return { ...bed, clip: "bordell_c_loop", face: turned, hide: true };
    return { ...bed, clip: "bordell_c_end", face: turned };
  }

  /**
   * A gnome at the bar, once at its place (bar.tcl; data.ts BAR): a guest at its waiting place or on its chair (sitting
   * down, ordering, its beer taken up, a sip a round), the keeper behind the counter (tapping: prod_anim barkeeper;
   * showing a seat: showleft, showright; wiping), on its way with the tray (walkbox) or at a table (trayserve a b c;
   * cleanfloor). Where it is by the bar's links, the clip and the way it turns.
   */
  private barSpot(s: State, g: Gnome): { x: number; z: number; clip: string; face: number } | null {
    const j = g.job;
    const place = this.placeSpot(s, g);
    if (place) return place;
    if ((j?.j !== "bar" && j?.j !== "make") || g.path.length) return null;
    const b = s.buildings.find((x) => x.id === j.building);
    const root = b?.kind === "Bar" ? this.things.get(b.id)?.root : undefined;
    if (!b || !root) return null;
    const at = (p: { x: number; z: number }) => ({ x: root.position.x + p.x, z: root.position.z + p.z });
    const sec = TICKS_PER_S;
    if (j.j === "bar") {
      if (g.at !== j.to) return null;
      if (j.place >= BAR.seats.length) return { ...at(BAR.waits[j.place - BAR.seats.length]), clip: "idle", face: Math.PI * 0.9 };
      const seat = BAR.seats[j.place];
      const face = Math.PI - seat.angle;
      if (j.t < 0) return { ...at(seat), clip: "hinsetzen_stuhl", face };
      if (j.st === "drink") return { ...at(seat), clip: j.n === 0 && j.t < 2 * sec ? "trinken_start" : j.t >= BAR.round - 2.5 * sec ? "trinken_loop" : "trinken_stand_loop", face };
      return { ...at(seat), clip: j.since !== undefined && j.t >= BAR.round / 2 && j.t < BAR.round / 2 + 2 * sec ? "sitzen_stuhl_bestellen" : "sitzen_stuhl_loop", face };
    }
    const k = j.bar;
    if (!k) return null;
    const counter = { x: DUMMY.Bar![0][0], z: DUMMY.Bar![0][1] };
    const front = Math.PI;
    const between = (a: { x: number; z: number }, c: { x: number; z: number }, f: number, clip: string) => ({ ...at({ x: a.x + (c.x - a.x) * f, z: a.z + (c.z - a.z) * f }), clip, face: c.x > a.x ? -Math.PI / 2 : Math.PI / 2 });
    const table = k.table !== undefined ? BAR.tables[k.table] : undefined;
    const from = k.from !== undefined ? BAR.tables[k.from] : counter;
    if (k.act === "tap") return { ...at(counter), clip: "barkeeper", face: front };
    if (k.act === "show") return { ...at(counter), clip: k.t < BAR.show / 2 ? "zeigen_links" : "zeigen_rechts", face: front };
    if (k.act === "serve" && table) {
      if (k.t < BAR.walk) return between(from, table, k.t / BAR.walk, "gehen_kiste_loop");
      const part = Math.min(2, Math.floor(((k.t - BAR.walk) / BAR.serve) * 3));
      return { ...at(table), clip: `tablett_servieren_${"abc"[part]}`, face: Math.PI - table.angle };
    }
    if (k.act === "clean") {
      if (!table) return { ...at(counter), clip: "wischen_boden_loop", face: front };
      if (k.t < BAR.walk) return between(counter, table, k.t / BAR.walk, "gehen_loop");
      // (prod_turnangle 2.2 at the table by link 8, 4.1 at the other.)
      return { ...at(table), clip: "wischen_boden_loop", face: Math.PI - (k.table === 0 ? 2.2 : 4.1) };
    }
    // Back behind the counter from a table, or standing there.
    if (k.from !== undefined) return between(from, counter, Math.min(1, 1 - (BAR.laze - k.t) / BAR.walk), "gehen_loop");
    return { ...at(counter), clip: "idle", face: front };
  }

  /** A gnome in a bedroom's bed (or getting into or out of it): the bed's link by the room, and which bed. */
  private bedSpot(s: State, g: Gnome): { x: number; z: number; clip: "a" | "b"; angle: number } | null {
    const j = g.job;
    if (j?.j !== "sleep" || j.bed === undefined || g.path.length || !(g.sleeping || j.up !== undefined)) return null;
    const b = s.buildings.find((x) => x.id === j.building);
    const bed = b && BEDS[b.kind]?.beds[j.bed];
    const root = b && this.things.get(b.id)?.root;
    return bed && root ? { x: root.position.x + bed.x, z: root.position.z + bed.z, clip: bed.clip, angle: bed.angle } : null;
  }

  /**
   * A gnome asleep in a tent: at the tent's own place for a guest (zelt.tcl `prod_guest addlink this 0`, the model's
   * link 0, by which of the three tents it is), lying the way that tent has it (z_spare_procs.tcl sparetime_slp_start:
   * a 5.5, b 0, c 0.78), inside the tent, not on the floor beside it or in the cave's wall (2026-11-22).
   */
  private tentSpot(s: State, g: Gnome): { x: number; z: number; angle: number } | null {
    const j = g.job;
    if (j?.j !== "sleep" || !j.building || g.path.length || !(g.sleeping || j.up !== undefined)) return null;
    const b = s.buildings.find((x) => x.id === j.building);
    if (!b || b.kind !== "Zelt") return null;
    const root = this.things.get(b.id)?.root;
    const lies = TENT_GUEST[tentAt(b.x, b.y)];
    return root && lies ? { x: root.position.x + lies.x, z: root.position.z + lies.z, angle: lies.angle } : null;
  }

  /** A gnome at its filler's spot by a workshop: how far toward the camera (the workshop's depth and its dummy's). */
  private fillDepth(s: State, g: Gnome): number | null {
    const f = g.fill;
    if (!f || f.b === undefined || g.path.length) return null;
    const b = s.buildings.find((x) => x.id === f.b);
    const d = FILLS[f.act].dummy;
    const z = b && d !== undefined ? DUMMY[b.kind]?.[d]?.[1] : undefined;
    const root = b ? this.things.get(b.id)?.root : undefined;
    return z !== undefined && root ? root.position.z + z : null;
  }

  /**
   * The depth of the thing a gnome's job is about (the mushroom it fells and cuts up, the thing it fetches, the
   * creature it fights): it walks to it and works at it there, a step in front, not on its own lane further back or
   * in front (2026-11-11: "cutting up a pilz where you stand too much to the back"). The original walks to the
   * object's own position, depth and all.
   */
  /** A gnome standing where a grown mushroom's stem is, at the stem's depth, stands a step before it instead (the owner
   * 2026-11-12 15:24: "ready to cartwheel overlapping with standing mushroom stem"). */
  private clearOfStem(s: State, g: Gnome, z: number): number {
    if (g.path.length) return z;
    const x = (g.at % s.w) + g.dx;
    const y = Math.floor(g.at / s.w);
    // (Lying asleep on the ground it is a tile long: the game's own report, 2026-11-12, "(sleep) stands inside mushroom".)
    const reach = g.sleeping ? 0.9 : 0.4;
    const stem = s.mushrooms.find((m) => m.age >= 2 && Math.abs(z - pilzZ(m)) <= 0.4 && Math.floor(m.at / s.w) === y && Math.abs((m.at % s.w) + m.dx - x) < reach);
    return stem ? pilzZ(stem) + 0.45 : z;
  }

  private thingDepth(g: Gnome): number | null {
    const j = g.job as { j: string; mushroom?: number; item?: number; creature?: number; barrel?: number; boulder?: number } | null;
    if (!j) return null;
    // At a boulder to knock stones out (z_procs.tcl mine: walk_near_item 0.7): before it, clear of its bulk.
    if (j.j === "mine" && j.boulder !== undefined) {
      const b = this.boulders.get(j.boulder);
      return b ? Math.min(Z.face - 0.6, b.position.z + 1.15 - ((b.userData.look as number | undefined) ?? 0) * 0.07) : null;
    }
    // At a barrel to kick it open (z_procs.tcl open_box: walk_near_item 0.6 0.2, in depth too): just before it.
    if (j.j === "open" && j.barrel !== undefined) {
      const z = this.barrels.get(j.barrel)?.position.z;
      return z === undefined ? null : z + 0.35;
    }
    if (j.mushroom !== undefined) {
      const z = this.things.get(j.mushroom)?.root.position.z;
      return z === undefined ? null : z + 0.35;
    }
    if (j.creature !== undefined) return this.creatures.get(j.creature)?.root.position.z ?? null;
    if (j.item !== undefined && (j.j === "fetch" || j.j === "eat" || j.j === "haul" || j.j === "arm" || j.j === "read")) return this.things.get(j.item)?.root.position.z ?? null;
    return null;
  }

  /** The clip for what a gnome does now. */
  private gnomeClip(s: State, g: Gnome, dir: string | null): { clip: string; face: number; from?: { frame: number; hold?: boolean }; keep?: true } {
    let side = g.face < 0 ? Math.PI / 2 : -Math.PI / 2;
    // Holding on to Fenris (fenris.tcl add_guest: set_anim fenrishold), turned as its grip's link (holdOn).
    if (g.onFenris !== undefined) return { clip: "fenrir_hauen_loop", face: 0, keep: true };
    // Out of play (state.ts Gnome.out): the clip a script gave it (looped, or still at a frame: set_anim ... ANIM_STILL),
    // turned as it set it (set_roty; the sequencer's own turn: castTurn).
    if (g.out) return { clip: g.out.clip, face: g.out.rot !== undefined ? Math.PI - g.out.rot : Math.PI * 0.9, ...(g.out.from !== undefined ? { from: { frame: g.out.from, hold: true } } : {}), keep: true };
    // Trapped (data.ts TRAPPED, zwerg.tcl state trapped), turned as it was: squashed it goes down into frame 6 of
    // plattmachfalle_aufstehen, lies so and gets up from its frame 7; petrified it stiffens into frame 6 of medusa_tot,
    // stands as stone (stone()) and comes back with medusa_weiter from its frame 13.
    if (g.trapped && g.hp > 0) {
      const ph = trapPhase("Zwerg", g.trapped);
      const splat = g.trapped.how === "splat";
      if (ph === "up") return { clip: splat ? "plattmachfalle_aufstehen" : "medusa_weiter", face: side, from: { frame: splat ? 7 : 13 }, keep: true };
      return { clip: splat ? "plattmachfalle_aufstehen" : "medusa_tot", face: side, from: { frame: ph === "hold" ? 6 : 0, hold: ph === "hold" }, keep: true };
    }
    // A baby (baby.tcl's clips: laufen, kletter_*_loop, schlafen_loop, stand_anim).
    if (g.baby) {
      // At school, on its seat (baby.tcl learn_school's round of clips), its face to the board.
      if (g.job?.j === "school" && !g.path.length && g.busy) return { clip: schoolClip(g.job.t), face: 0 };
      const mood = g.job?.j === "fuss" ? fussClip(g.job) : null;
      if (mood) return { clip: mood, face: mood === "rolle_vorwaerts" || mood === "nach_vorn_fallen" ? side : Math.PI * 0.9 };
      if (dir === "up") return { clip: "kletter_hoch_loop", face: 0 };
      if (dir === "down") return { clip: "kletter_runter_loop", face: 0 };
      const off = !grounded(s, g.at) && !onLadder(s, g.at);
      if (dir && off) return { clip: dir === "right" ? "kletter_rechts_loop" : "kletter_links_loop", face: 0 };
      if (dir) return { clip: g.crawl ? "krabbeln_loop" : "laufen_loop", face: dir === "right" ? -Math.PI / 2 : Math.PI / 2 };
      if (off) return { clip: "kletterstand_anim", face: 0 };
      // set_idle_anim: stand_anim on the floor, kletterstand_anim on a wall.
      return { clip: "stand_anim", face: Math.PI * 0.9 };
    }
    // Off with its partner (the floor clips: sex_boden_a), a birth (hinsetzen, aufstehen).
    const fj = g.job;
    if (fj?.j === "love" && g.busy > 0 && !dir) {
      if (fj.t >= FAMILY.act) return { clip: g.female ? "wippen" : "verlegen", face: Math.PI * 0.9 };
      // (Both halves by her count, so they start and end together.)
      const o = g.female ? undefined : s.gnomes.find((x) => x.id === fj.with);
      const ft = o?.job?.j === "love" && o.job.t < FAMILY.act ? o.job.t : fj.t;
      return { clip: `sex_boden_${fj.set}_${ft < 6 ? "start" : ft < 6 + 48 ? "loop" : "end"}`, face: side };
    }
    if (fj?.j === "birth") return { clip: fj.t < 10 ? "hinsetzen" : "aufstehen", face: Math.PI * 0.9 };
    // Drowned (evt_zwerg_die: is_underwater; on a wall `swimwalldrown`, else `swimdrown`: mann.ertrinken).
    if (g.hp <= 0) return { clip: !g.drowning ? "sterben" : grounded(s, g.at) ? "ertrinken" : "schwimmen_wand_ertrinken", face: grounded(s, g.at) ? side : 0 };
    // Under water it goes its way with the swim gait (docs/engine-re.md "Swimming": ANIMSET_SWIM, schwimmen_loop for
    // the walk and the turns, schwimmen_hoch for every climb but down, schwimmen_runter; still on a wall
    // schwimmen_wand_stand; a box carried or a strike keep their own walks). Ladders stay the ladder's clips.
    if (submerged(s, g.at) && !(g.job?.j === "make" && g.job.step === "carry") && g.job?.j !== "strike") {
      const wall = !grounded(s, g.at) && !onLadder(s, g.at);
      const nx = g.path[0];
      const rungs = onLadder(s, g.at) && nx !== undefined && onLadder(s, nx);
      if (dir === "down" && !rungs) return { clip: "schwimmen_runter", face: 0 };
      if (dir === "up" && !rungs) return { clip: "schwimmen_hoch", face: 0 };
      if ((dir === "left" || dir === "right") && (wall || (nx !== undefined && !grounded(s, nx)))) return { clip: "schwimmen_hoch", face: 0 };
      if (dir === "left" || dir === "right" || g.pivot) return { clip: "schwimmen_loop", face: (dir ? dir === "right" : g.pivot!.dir > 0) ? -Math.PI / 2 : Math.PI / 2 };
      if (wall && g.busy <= 0) return { clip: "schwimmen_wand_stand", face: 0 };
    }
    // Asleep on the floor it lies across the picture, not into it (z_spare_procs.tcl sparetime_slp_start: rotate_toangle
    // 1.57 at a wall, random 1.3..1.9 at a mushroom; ours is pi minus the engine's, castTurn).
    // In a bed (sparetime_slp_start / _loop / _end: bedastart, bedaloop, bedastop; the way it lies: rotate_toangle).
    const bed = this.bedSpot(s, g);
    if (bed && g.job?.j === "sleep") return { clip: `schlafen_bett_${bed.clip}_${g.job.up !== undefined ? "end" : (g.job.t ?? 99) < BED_TICKS.start ? "start" : "loop"}`, face: Math.PI - bed.angle };
    const tent = g.sleeping || (g.job?.j === "sleep" && g.job.up !== undefined) ? this.tentSpot(s, g) : null;
    // Getting up where it lay, off the ground or in its tent (sparetime_slp_end: sleeptostand, mann.schlafen_zu_stand).
    if (!bed && g.job?.j === "sleep" && g.job.up !== undefined) return { clip: "schlafen_zu_stand", face: Math.PI - (tent ? tent.angle : g.job.mushroom !== undefined ? 1.3 + ((g.id * 7) % 7) * 0.1 : 1.57) };
    if (tent) return { clip: "schlafen_boden_loop", face: Math.PI - tent.angle };
    if (g.sleeping) return { clip: "schlafen_boden_loop", face: Math.PI - (g.job?.j === "sleep" && g.job.mushroom !== undefined ? 1.3 + ((g.id * 7) % 7) * 0.1 : 1.57) };
    // Turning on the spot before it walks (the animset's turn slots: drehen_links/rechts a quarter, drehen_ganz and
    // _links a half), toward the way it goes.
    if (g.pivot) {
      const p = g.pivot;
      // On strike: its sign's own turn (ANIMSET_WALKSTRIKE turn_*: drehen_streiken).
      if (g.job?.j === "strike") return { clip: "drehen_streiken", face: p.dir > 0 ? -Math.PI / 2 : Math.PI / 2 };
      return { clip: p.half ? (p.dir < 0 ? "drehen_ganz" : "drehen_ganz_links") : p.dir > 0 ? "drehen_links" : "drehen_rechts", face: p.dir > 0 ? -Math.PI / 2 : Math.PI / 2 };
    }
    // Off the floor (across a shaft's mouth, along a wall) a gnome climbs the wall, facing it (kletter_links/rechts;
    // The owner 11-08 14:10: not walking on the air over an open shaft).
    const hangs = !grounded(s, g.at) && !onLadder(s, g.at);
    const next = g.path[0];
    // The gait's own clips (z_anims.tcl's animsets): running (laufen_schnell, kletter_*_schnell), tired (gehen_muede),
    // else the walk (gehen, kletter_*_loop); up a standing ladder its rungs (leiter_hoch/runter_loop).
    const run = !!g.run;
    const tired = !run && g.alertness < MOVE.tired;
    if (dir === "left" || dir === "right") {
      // (Off a ladder's top rung onto the floor beside the shaft too, or onto it: the traverse climb, never a walk on
      // the air over the shaft: the owner 2026-11-15 "They walk in the air to reach ladder from the edge instead of
      // traverse climb".)
      if (hangs || !grounded(s, g.at) || (next !== undefined && !grounded(s, next))) return { clip: `kletter_${dir === "right" ? "rechts" : "links"}_${run ? "schnell" : "loop"}`, face: 0 };
      // On its riding hamster (ANIMSET_HAMSTERRIDE: mann.hamster_loop, the hamster in the gnome's own frames).
      if (g.riding && g.inv.some((h) => h.kind === BOARD.kind)) return { clip: "board_loop", face: dir === "right" ? -Math.PI / 2 : Math.PI / 2 };
      if (g.riding) return { clip: "hamster_loop", face: dir === "right" ? -Math.PI / 2 : Math.PI / 2 };
      // Carrying a building's box from the workshop: the box walk (walkbox: gehen_kiste_loop).
      const boxed = g.job?.j === "make" && g.job.step === "carry";
      // On strike: the strike walk with its sign (ANIMSET_WALKSTRIKE).
      const strike = g.job?.j === "strike";
      // A filled basket on its back: the basket walk (z_dignwalk.tcl WALKWITHPANNIER: gehen_kiepe_loop).
      if (!boxed && !strike && wearsPannier(g.inv)) return { clip: "gehen_kiepe_loop", face: dir === "right" ? -Math.PI / 2 : Math.PI / 2 };
      return { clip: boxed ? "gehen_kiste_loop" : strike ? "gehen_streiken_loop" : run ? "laufen_schnell_loop" : tired ? "gehen_muede_loop" : "gehen_loop", face: dir === "right" ? -Math.PI / 2 : Math.PI / 2 };
    }
    // In an elevator's cabin: standing, facing the camera, while it rides.
    if ((dir === "up" || dir === "down") && next !== undefined && liftAt(s, g.at) && liftAt(s, g.at) === liftAt(s, next)) return { clip: "stand_anim_a", face: Math.PI * 0.9 };
    const ladder = onLadder(s, g.at) && next !== undefined && onLadder(s, next);
    if (dir === "up") return { clip: ladder ? "leiter_hoch_loop" : run ? "kletter_hoch_schnell" : "kletter_hoch_loop", face: 0 };
    if (dir === "down") return { clip: ladder ? "leiter_runter_loop" : run ? "kletter_runter_schnell" : "kletter_runter_loop", face: 0 };
    if (!stand(s, g.at) || g.falls) return { clip: "fallen_loop", face: Math.PI };
    if (g.hatting) return { clip: hatPhase(g).clip, face: g.hatting.wall ? 0 : Math.PI * 0.9 };
    const j = g.job;
    // A club or the fairies' sword: the sword's clips (a two-handed blow).
    // One that shoots: its own clip, the weapon part of it (z_procs.tcl "Ballisic Waffen sind in die Anim gemerged").
    const shot = shotClip(g.weapon);
    const blade = !!g.weapon && !shot;
    // The move the rules drew for this swing (fight.tcl's row by the gnome's skill), where the model has the clip.
    const drawn = g.swing && this.gnomes.get(g.id)?.clips.has(g.swing) ? g.swing : null;
    // Hanging on a wall or in a shaft (fight.tcl's vdir w rows): struck it keeps hanging (ZHit25: kletterstand_anim), and
    // it fights with one punch and one kick from there whatever it holds (ZBeat16: kletter_schlagen_a, kletter_treten_a;
    // The owner 2026-11-14 "on combat in shaft they levitate standing up").
    const wallFight = hangs && !shot && (j?.j === "fight" || j?.j === "brawl") && !dir;
    if (wallFight) return { clip: g.busy > FIGHT.blow / 2 ? (drawn ?? "kletter_schlagen_a") : "kletterstand_anim", face: 0 };
    if (g.hit < 6) return hangs ? { clip: "kletterstand_anim", face: 0 } : { clip: blade ? "schwert_mitte_get_leicht" : "kungfu_mitte_get_leicht", face: side };
    if (j?.j === "brawl" && !dir) {
      // Another gnome: its weapon's blow toward it (as at a creature).
      const o = s.gnomes.find((x) => x.id === j.gnome);
      const face = o ? ((o.at % s.w) + o.dx > (g.at % s.w) + g.dx ? -Math.PI / 2 : Math.PI / 2) : side;
      if (shot) return { clip: shot, face };
      if (blade) return { clip: g.busy > FIGHT.blow / 2 ? (drawn ?? "schwert_mitte_hieb") : "schwert_standanim", face };
      return { clip: g.busy > FIGHT.blow / 2 ? (drawn ?? (g.id % 2 ? "kungfu_faust_mitte" : "kungfu_fuss_mitte_gerade")) : "kungfu_standanim", face };
    }
    // At a flag's rope, turned to the flag, pulling it down pull after pull (z_work_common.tcl conquer: rotate_towards
    // the flag, then prod_anim pullrope, mann.strippe_ziehen; The owner 2026-12-03 "pulls down not crank": the crank's turn
    // had stood in for it).
    if (j?.j === "conquer" && !dir && !g.path.length) return { clip: "strippe_ziehen", face: side };
    // At a lava door: a kick or a press of its button (Lavawelt.tcl Tuer_LavaK objaction: kickmachine, pressbutton).
    if (j?.j === "door" && g.busy > 0 && !dir) return { clip: j.kick ? "treten_maschine" : "knopf_druecken", face: side };
    // The jump onto Fenris on his knees (Fenris_greifen objaction: play_anim fenrisjump, mann.fenrir_hauen_start), at him.
    if (j?.j === "grip" && g.busy > 0 && !dir) return { clip: "fenrir_hauen_start", face: side };
    // At a thing of his hall (fenris.ts hallPlan): the step it is at (the poison poured, a scratch of the head and a
    // shrug, bent to the plug's chain, the toy pressed, the step into the gate), facing the wall, the plug or the toy.
    if (j?.j === "switch" && j.how?.length && g.busy > 0 && !dir) {
      const step = j.how[Math.min(j.k ?? 0, j.how.length - 1)];
      return { clip: step[0] || "stand_anim_a", face: j.face === "right" ? -Math.PI / 2 : j.face === "toward" ? side : 0 };
    }
    if ((j?.j === "smash" || j?.j === "raze") && g.busy > 0 && !dir) {
      // At the trolls' door: blow after blow with what it holds (a club or the sword two-handed, else fists and feet).
      const hit = j.t % FIGHT.blow > FIGHT.blow / 2;
      if (blade) return { clip: hit ? "schwert_mitte_hieb" : "schwert_standanim", face: side };
      return { clip: hit ? (g.id % 2 ? "kungfu_faust_mitte" : "kungfu_fuss_mitte_gerade") : "kungfu_standanim", face: side };
    }
    if (j?.j === "fight") {
      // At the creature: the weapon's blow (a club swung like a sword, the slingshot drawn, else fists and feet).
      if (shot) return { clip: shot, face: side };
      if (blade) return { clip: g.busy > FIGHT.blow / 2 ? (drawn ?? "schwert_mitte_hieb") : "schwert_standanim", face: side };
      return { clip: g.busy > FIGHT.blow / 2 ? (drawn ?? (g.id % 2 ? "kungfu_faust_mitte" : "kungfu_fuss_mitte_gerade")) : "kungfu_standanim", face: side };
    }
    // At the bar: a guest at its place, the keeper at its work.
    const bar = dir ? null : this.barSpot(s, g);
    if (bar) return { clip: bar.clip, face: bar.face };
    // On strike, standing between its walks: the sign held up (streiken_standanim).
    // A shake of the head (dontknow: mann.weissnich, 17 frames), after its look left and right (leftright, 9 frames).
    if (j?.j === "shrug" && !dir) return { clip: j.look && j.t > 17 ? "blicken_rechts_links" : "weissnich", face: Math.PI };
    if (j?.j === "strike" && !dir) return { clip: "streiken_standanim", face: Math.PI * 0.9 };
    // Fun by itself at leisure (z_spare_fun.tcl sptfun_*: data.ts FUN_ACTS by the ticks into it): to the camera,
    // writing on the wall turned to it (rotate_toback).
    if (j?.j === "fun" && !dir && (j.to === undefined || g.at === j.to)) {
      // At home: turned as its seat has it (rotate_toangle; ours is pi minus the engine's).
      const seat = this.seatSpot(s, g);
      return { clip: funClip(j.act, j.t), face: seat ? Math.PI - seat.angle : j.act === "write" ? 0 : Math.PI * 0.9 };
    }
    // A bath: at the bath house its place's clips, to the front (rotate_tofront); waiting or with none, its face rubbed.
    if (j?.j === "bathe" && !dir) {
      // (Turned as its place has it: rotate_toangle, the medieval one's rotate_tofront.)
      const seat = j.seat !== undefined && j.seat < 2 && g.busy ? this.seatSpot(s, g) : null;
      return { clip: seat ? bathClip(j.seat!, j.t, s.buildings.find((b) => b.id === j.building)?.kind) : j.building === undefined ? "gesicht_reiben" : "idle", face: seat ? Math.PI - seat.angle : Math.PI };
    }
    // A leisure chat: the leader talks with its hands (mann.unterhalten_*), the other listens (zuhoeren), turned to
    // each other three-quarters to the camera.
    if (j?.j === "talk" && j.until > 0 && !(j.join && dir)) {
      // Turned to where the other stands, not the way it last walked (2026-11-13: "chatting diggles still don't
      // face each other"); on one spot, the leader to the right and the other to the left.
      const o = s.gnomes.find((x) => x.id === j.with);
      const d = o ? (o.at % s.w) + o.dx - ((g.at % s.w) + g.dx) : 0;
      const right = Math.abs(d) > 0.05 ? d > 0 : o ? j.lead : g.face > 0;
      const face = right ? -Math.PI * 0.75 : Math.PI * 0.75;
      // The original's chat clips (z_spare_talk.tcl sparetime_talk_anim): the speaker's dialog_ac_<mood>_<a|b|c>, the
      // listener's dialog_re_<mood>_<a|b|c>, the mood by the gnome's (under 0.4 negativ, under 0.7 neutral), a new
      // phrase every three seconds; each sounds by its phrase's last sign (_punkt mostly, _frage, _ruf: the db's
      // dialog_*_frage|punkt|ruf carry the voices; The owner 2026-11-16 "chatter should have diggle talking sounds"). The
      // listener answers now and then (sparetime_talk_listen: a short wait answers the leader's sign). Where the export
      // lacks the clip, the old hands-and-listening clips.
      const a = this.gnomes.get(g.id);
      const m = g.mood ?? 0.8;
      const mood = m < 0.4 ? "negativ" : m < 0.7 ? "neutral" : "positiv";
      const n = j.seed + Math.floor(s.tick / 30);
      const step = j.lead ? "ac" : "re";
      const have = ["a", "b", "c"].map((v) => `dialog_${step}_${mood}_${v}`).filter((c) => a?.clips.has(c));
      const pick = (n * 7) % 10;
      const sign = pick < 6 ? "punkt" : pick < 8 ? "frage" : "ruf";
      if (a) a.root.userData.sayAs = have.length && (j.lead || n % 3 === 0) ? `${have[n % have.length]}_${sign}` : undefined;
      if (have.length) return { clip: have[n % have.length], face };
      if (!j.lead) return { clip: "zuhoeren_a_loop", face };
      return { clip: `unterhalten_${"abcdef"[n % 6]}`, face };
    }
    // Bent over a thing it picks up, or another clan's baby it takes in (play_anim_pickup: bend).
    if ((j?.j === "fetch" || j?.j === "convert") && j.bent && !dir) return { clip: "buecken", face: side };
    if (j && g.busy > 0) {
      if (j.j === "dig") {
        const d = j.tile - g.at;
        // With the crystal beam drill, from where it stands (z_dignwalk.tcl dig_anim): laserbohrer_oben_loop when the
        // tile lies steeply above its chest (its height − 0.7 − the tile's, over the way, > 0.7), else
        // laserbohrer_vorne_loop, turned to the tile (rotate_toangle $digdir); the beam itself is drillBeam's.
        if (j.beam) {
          const up = surface(s, g.at) - 0.7 - (Math.floor(j.tile / s.w) + 0.5);
          const across = (j.tile % s.w) + 0.5 - ((g.at % s.w) + g.dx);
          const steep = up / Math.max(0.1, Math.hypot(up, across)) > LASER.steep;
          return { clip: steep ? "laserbohrer_oben_loop" : "laserbohrer_vorne_loop", face: Math.abs(across) < 0.3 ? Math.PI : across > 0 ? -Math.PI / 2 : Math.PI / 2 };
        }
        // Hanging on the wall, it hacks from there (kletter_hack_oben/unten/links/rechts).
        // With the jackhammer (z_anims.tcl airhamm*: mann.pressluft_*_loop, on the wall pressluft_wand_*).
        if (g.inv.some((h) => h.kind === HAMMER.kind)) {
          if (hangs) return { clip: `pressluft_wand_${d === s.w ? "unten" : d === -s.w ? "oben" : d > 0 ? "rechts" : "links"}_loop`, face: 0 };
          return d === s.w ? { clip: "pressluft_unten_loop", face: Math.PI } : d === -s.w ? { clip: "pressluft_oben_loop", face: Math.PI } : { clip: "pressluft_vorne_loop", face: d > 0 ? -Math.PI / 2 : Math.PI / 2 };
        }
        if (hangs) return { clip: d === s.w ? "kletter_hack_unten" : d === -s.w ? "kletter_hack_oben" : d > 0 ? "kletter_hack_rechts" : "kletter_hack_links", face: 0 };
        // A beginner's fumble before the swing, up or down (z_dignwalk.tcl dig_anim: digupaccident, digdownaccident).
        const fumbles = !!j.slip && (j.left ?? 0) > DIG.swing;
        if (d === s.w) return { clip: fumbles ? "buddeln_unten_unfall" : "buddeln_unten_stein", face: Math.PI };
        if (d === -s.w) return { clip: fumbles ? "buddeln_oben_norm_unfall" : "buddeln_oben_normal", face: Math.PI };
        return { clip: "buddeln_vorn", face: d > 0 ? -Math.PI / 2 : Math.PI / 2 };
      }
      // A drink is drunk standing (z_procs.tcl drinkpotion: mann.heiltrank), food eaten sitting.
      if (j.j === "eat") {
        if (g.carry && DRINK[g.carry]) return { clip: "heiltrank", face: Math.PI };
        // At a table on its chair (sparetime_eat "table": sitdown_chair, sitchaireat or sitchairsoup, standup_chair),
        // else on the floor (sitflooreat, sitfloorsoup).
        const soup = g.carry === "Raupensuppe";
        const seat = this.eatSpot(s, g);
        if (seat?.angle !== undefined) return { clip: g.busy <= EAT.sit ? "hinsetzen_stuhl" : g.busy <= EAT.sit + EAT.chair ? (soup ? "sitzen_stuhl_suppe" : "sitzen_stuhl_essen") : "aufstehen_stuhl", face: Math.PI - seat.angle };
        return { clip: soup ? "sitzen_boden_suppe" : "sitzen_boden_essen", face: Math.PI };
      }
      // Putting things down where it was told: bent over the spot (putdown: benda, the things out, bendb; mann.buecken).
      if (j.j === "drop") return { clip: "buecken", face: side };
      // The swing by how fit it is: its start, the blows, its end (z_procs.tcl harvest: hack<fit|tired>start, loop, end).
      if (j.j === "fell") {
        const p = fellPlan(g, s.mushrooms.find((m) => m.id === j.mushroom)?.age ?? 1);
        return { clip: fellAt(p, g.busy, j.slips).clip, face: side };
      }
      // On guard, at a stop: peering the way it faces (wachhaus.tcl prod_anim scout: mann.spaehen).
      if (j.j === "guard") {
        // Looking at a wall it turns to the front (z_work_prod.tcl prod_check_wall: rock four ahead, prod_turnfront).
        const wall = [1, 2, 3, 4].some((k) => !openTile(s, g.at + k * j.face));
        return { clip: "spaehen", face: wall ? 0 : j.face > 0 ? -Math.PI / 2 : Math.PI / 2 };
      }
      // One kick at the barrel (z_procs.tcl open_box: play_anim kickb = mann.treten_b).
      // (The last steps up to it first, walk_near_item: the rules' BARREL.near.)
      // At a boulder (z_procs.tcl mine_rep): the last steps up to it, then mann.buddeln_unten_stein a stone, turned
      // to it from where it stands before it; a breath now and then (play_anim tired).
      if (j.j === "mine" && g.busy <= BOULDER.near) return { clip: "gehen_loop", face: side };
      if (j.j === "mine") return j.t < 0 ? { clip: "erschoepft", face: Math.PI * 0.9 } : { clip: ["Eisenerz", "Golderz"].includes(s.boulders?.find((b) => b.id === j.boulder)?.gives ?? "") ? "buddeln_unten_metall" : "buddeln_unten_stein", face: g.face < 0 ? Math.PI * 0.8 : -Math.PI * 0.8 };
      if (j.j === "open" && g.busy < BARREL.near) return { clip: "gehen_loop", face: side };
      if (j.j === "open") return { clip: this.gnomes.get(g.id)?.clips.has("treten_b") ? "treten_b" : "kungfu_fuss_mitte_gerade", face: side };
      if (j.j === "read") return { clip: "lesen", face: Math.PI * 0.9 };
      // A switch flipped: a lever pulled down (switchup: schalten_hoch), a button pressed (switchnorm), facing the wall.
      if (j.j === "switch") return { clip: s.switches?.find((x) => x.id === j.sw)?.cls.includes("knopf") ? "schalten_normal" : "schalten_hoch", face: 0 };
      const up = this.buildStep(s, g);
      if (up) return { clip: up.clip, face: up.face };
      if (j.j === "build" || j.j === "pack" || j.j === "repair") {
        // Toward the building it hammers on, turned a little to the camera (the owner 11-08 14:20).
        const b = s.buildings.find((x) => x.id === j.building);
        const right = b ? b.x + b.w / 2 > (g.at % s.w) + g.dx : g.face > 0;
        return { clip: "haemmern_loop_holz", face: right ? -Math.PI * 0.6 : Math.PI * 0.6 };
      }
      if (j.j === "make" && j.step && j.step !== "work") {
        // A building into its box (data.ts BOXING: benda/bendb, put, puta/putb, takeboxa/b, the box walk, putboxa/b).
        const T = BOXING;
        const t = j.t ?? 0;
        // Turned to the box it fills, wherever it came back from.
        const half = s.buildings.find((x) => x.id === j.building)?.half;
        if (half && half.at === g.at && j.step !== "carry" && j.step !== "down") side = half.dx < g.dx ? Math.PI / 2 : -Math.PI / 2;
        if (j.step === "set") return { clip: t < T.benda ? "buecken_a" : "buecken_b", face: side };
        if (j.step === "put") return { clip: t < 0 ? "standard" : "ablegen", face: side };
        if (j.step === "close") return { clip: t < T.puta ? "ablegen_a" : t < T.puta + T.putb ? "ablegen_b" : t < T.puta + T.putb + T.takea ? "kiste_nehmen_ohne" : "kiste_nehmen_mit", face: side };
        if (j.step === "carry") return { clip: "kiste_stand", face: side };
        if (j.step === "down") return { clip: t < T.downa ? "kiste_ablegen_mit" : t < T.downa + T.downb ? "kiste_ablegen_ohne" : "buecken_b", face: side };
        return { clip: "erschoepft", face: Math.PI * 0.9 };
      }
      if (j.j === "make") {
        const b = s.buildings.find((x) => x.id === j.building);
        // Inventing: erfinden_a/b/c in the order its experience gives, then erfinden_geschafft (prod_invent).
        if (b?.order && !sideOf(s, g.owner).known.includes(b.order.item)) {
          const plan = inventPlan(g, b.order.item);
          const k = Math.floor(b.work / INVENT_FRAMES.think);
          return { clip: k < plan.length ? `erfinden_${plan[k]}` : "erfinden_geschafft", face: Math.PI * 0.85 };
        }
        // Cooking (feuerstelle.tcl prod_actions_Pilzhut / _Hamster): it blows the fire turned right (fire: pusten_feuer),
        // then works over it with its back to us (turnback, workatfire: werkeln_feuer) and turns the spit (windstart,
        // windloop, windend: kurbeln_*), and works over it once more (the owner's note 11-09 08:25: "lean over the fire").
        // The making's own moves (workplan.ts: the workshop's script for each material), as the rules count them.
        const m = b && this.workMove(b);
        if (m) {
          this.workTool.set(g.id, m.move.tool);
          this.workShield.set(g.id, m.move.shield ?? "");
          const c = m.move.clip;
          // Blowing the fire it is turned to it from the left; over the fire, the spit, the stove with its back to
          // us (prod_turnright, prod_turnback); a look of its own to the front; else at the bench, a little to us.
          // A piece worked on the fireplace's floor: at dummy 1 turned right, to the piece laid at dummy 2 before the
          // fire (feuerstelle.tcl prod_actions_Pilzhut / _Pilzstamm / _Stein: prod_goworkdummy 1, prod_turnright, benda,
          // prod_beam_itemtype_to_dummypos 2, bendb, workfloor*). Turned to us at the fire's middle it bent away from
          // the fire (2026-11-14: "leans over away from fire").
          const floorAtFire = b.kind === "Feuerstelle" && /^(buecken|werkeln_boden)/.test(c);
          // Turned to the bench where its script turns it (prod_turnback / _turnright / _turnleft; workplan.ts bench).
          // (A number: the engine's own angle, prod_turnangle; 0 its back to us, as `back`.)
          const f = m.move.face;
          const turned = f !== undefined && c !== "gehen_loop" ? (typeof f === "number" ? f : { back: 0, right: -Math.PI / 2, left: Math.PI / 2 }[f]) : undefined;
          const face = turned !== undefined ? turned : c === "pusten_feuer" || floorAtFire ? -Math.PI / 2 : /^(werkeln_feuer|kurbeln_|mittelkueche_|ruehren)/.test(c) ? 0 : /^(hungrig|erschoepft|kopf_kratzen|weissnich|kontrolle)/.test(c) ? Math.PI * 0.95 : c === "gehen_loop" ? (g.face > 0 ? -Math.PI / 2 : Math.PI / 2) : Math.PI * 0.85;
          // Off to the material and back: turned the way it goes.
          const fw = this.fetchWalk(s, b);
          const dummyX = (this.things.get(b.id)?.root.position.x ?? 0) + (DUMMY[b.kind]?.[m.move.at]?.[0] ?? 0);
          if (fw && Math.abs(fw.x - dummyX) > 0.2) return { clip: c, face: fw.x > dummyX === fw.out ? -Math.PI / 2 : Math.PI / 2 };
          return { clip: c, face };
        }
        return { clip: (b && WORK_CLIP[b.kind]) || "werkeln_boden_holz", face: Math.PI * 0.85 };
      }
    }
    if (hangs) return { clip: g.idle > 30 && g.id % 2 ? "kletterstand_anim" : "kletterstand", face: 0 };
    // Idle at work, a filler (z_work_prodfill.tcl, data.ts FILLS) at its spot: its clips, turned as it says.
    if (g.fill && !dir && !g.job) {
      const f = FILLS[g.fill.act].face;
      return { clip: fillClip(g.fill.act, g.fill.t), face: f === "back" ? 0 : f === "left" ? Math.PI / 2 : f === "right" ? -Math.PI / 2 : Math.PI * 0.9 };
    }
    if (g.nutrition < 0.2) return { clip: "hungrig", face: Math.PI * 0.9 };
    if (g.alertness < 0.1) return { clip: "erschoepft", face: Math.PI * 0.9 };
    // Standing about: the original's idle poses and fidgets, drawn one after another in frame() (IDLE_POOL).
    return { clip: "idle", face: Math.PI * 0.9 };
  }

  /**
   * To where the rules draw an actor this frame. A walk is already smooth (walker draws between ticks), so it is
   * followed exactly; a small jump that isn't a walk (a new spot in a tile, a fight's rank) is eased over ~0.15 s,
   * a far one (a fall's landing, a load) taken at once.
   */
  private glide(p: THREE.Vector3, t: { x: number; y: number; dir: string | null }, dt: number) {
    const d = Math.hypot(t.x - p.x, t.y - p.y);
    if (d > 2.5 || (t.dir && d < 0.35)) return void p.set(t.x, t.y, p.z);
    const k = 1 - Math.exp(-dt * 20);
    p.x += (t.x - p.x) * k;
    p.y += (t.y - p.y) * k;
  }

  /**
   * An actor's depth: in front of the rock behind it, so a gnome in a roofed tunnel or a narrow shaft isn't hidden in
   * the rock face (the original's actors stand on the terrain's own depth); at least `base`, at most just inside the face.
   */
  /** The depth a couple meets at, by her id, while they are at it. */
  private loveDepth = new Map<number, number>();

  /**
   * A couple at it (the floor clips, sex_boden_a/b, each partner's own half): in the original they stand 0.9 apart
   * at her place, turned to each other (z_spare_reprod.tcl sparetime_reprod_loop: `abs(dist - 0.9) < 0.2`, rotate_towards,
   * the angle checked before the clips start), so the two halves meet. Ours stood a tile apart at their own walking
   * depths, one a step behind the other, the halves rolling about in two places (2026-11-15, tracker #5): both now
   * at her depth, 0.9 apart about their middle.
   */
  private loveSpot(s: State, g: Gnome): { x?: number; z: number } | null {
    const j = g.job;
    if (j?.j !== "love") return null;
    const o = s.gnomes.find((x) => x.id === j.with);
    // (Her depth is where she walks to at her place, the walkers' own: not a moment's glide.)
    const her = g.female ? g : (o ?? g);
    let z = this.loveDepth.get(her.id);
    if (z === undefined) this.loveDepth.set(her.id, (z = this.clearOfStem(s, her, gnomeDepth(her))));
    // (After it each finishes its own clip where it lay, then walks off.)
    if (j.t >= FAMILY.act || !o || o.job?.j !== "love") return { z };
    // (On its way to her it already walks at her depth; the step apart once both are there.)
    if (g.busy <= 0 || g.path.length || o.path.length) return { z };
    const mine = this.gnomeTarget(s, g).x, theirs = this.gnomeTarget(s, o).x;
    const mid = (mine + theirs) / 2;
    const left = mine < theirs || (mine === theirs && g.female);
    return { x: mid + (left ? -0.45 : 0.45), z };
  }

  /** Where each workshop's half-made box stands in depth, from when it is set down until it is carried off. */
  private boxDepth = new Map<number, number>();

  private depth(p: THREE.Vector3, base: number, dt: number, rate = 10, speed = 0, ahead = 0) {
    // The rock nearest in front over its whole height (feet to head): a climber against a back wall that bulges at its
    // chest or head sank into it when only one height was asked (the owner 11-09 01:27 "gnomes sink into the wall sometimes
    // during the climb").
    const back = this.terrain?.backOver(p.x, p.x, p.y + 0.15, p.y + 1.15) ?? null;
    const want = back == null ? base || Z.gnome : Math.min(Z.face - 0.3, Math.max(base, back + 0.45));
    // At most `speed` units a second (a gnome's own walk across the floor's depth); out of the rock at once.
    if (speed) p.z += Math.max(-speed * dt, Math.min(speed * dt, want - p.z));
    else p.z += (want - p.z) * Math.min(1, dt * rate);
    if (back != null && p.z < back + 0.45 && back + 0.45 <= Z.face - 0.3) p.z = back + 0.45;
    // Across its own width too: a cave's back wall comes forward toward its sides, and one standing far back by the
    // side had a shoulder in it (2026-11-22 "standing in the back of the cave, clipping through the cave walls").
    // Solid rock beside it is no back wall.
    for (const d of [-0.3, 0.3]) {
      const b = back != null ? (this.terrain?.backOver(p.x + d, p.x + d, p.y + 0.15, p.y + 1.15) ?? null) : null;
      if (b != null && b + 0.45 <= Z.face - 0.3 && p.z < b + 0.45) p.z = b + 0.45;
    }
    // Walking, the back wall of where it is going counts too (`ahead`, tiles along its way): it comes forward on a
    // slant, two units of depth a tile, so it is before that wall when it gets there. Out of a cave into a tunnel it
    // kept the cave's depth up to the cave's side wall, walked into it and jumped to the front (2026-11-21
    // 22:43 "way too deep then disappeared into the wall of the cave"). Solid rock ahead is no back wall.
    for (let d = 0.125; back != null && d <= Math.abs(ahead); d += 0.125) {
      const x = p.x + Math.sign(ahead) * d;
      const b = this.terrain?.backOver(x, x, p.y + 0.15, p.y + 1.15) ?? null;
      if (b != null && b + 0.45 <= Z.face - 0.3 && p.z < b + 0.45 - d * 2) p.z = b + 0.45 - d * 2;
    }
  }

  /** How far up a model must go to rest on its lowest point as it is now (its current frame), or null without a mesh. */
  private restLift(root: THREE.Object3D): number | null {
    let mesh: THREE.Mesh | null = null;
    root.traverse((o) => {
      if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh;
    });
    const m = mesh as THREE.Mesh | null;
    if (!m) return null;
    const pos = m.geometry.attributes.position as THREE.BufferAttribute;
    const targets = m.geometry.morphAttributes.position as THREE.BufferAttribute[] | undefined;
    const infl = m.morphTargetInfluences;
    let min = Infinity;
    if (!targets || !infl) {
      // Morphed on the CPU (or not at all): the buffer is the frame.
      for (let i = 0; i < pos.count; i++) min = Math.min(min, pos.getY(i));
    } else {
      let sum = 0;
      for (const w of infl) sum += w;
      const k = m.geometry.morphTargetsRelative ? 1 : 1 - sum;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) * k;
        for (let j = 0; j < infl.length; j++) if (infl[j]) y += targets[j].getY(i) * infl[j];
        min = Math.min(min, y);
      }
    }
    return Number.isFinite(min) ? -min * Math.abs(m.getWorldScale(new THREE.Vector3()).y) : null;
  }

  /** A gnome model's head: the mesh whose morph weights say where link point 4 is now. */
  private headOf(a: Actor): Head | null {
    const model = a.root.children[0];
    let mesh: THREE.Mesh | null = null;
    let links: Links | null = null;
    let hand: Links | null = null;
    let back: Links | null = null;
    let left: Links | null = null;
    model?.traverse((o) => {
      const all = (o.userData as { links?: Record<string, Links> }).links;
      if (all?.["4"]) links = all["4"];
      if (all?.["0"]) hand = all["0"];
      if (all?.["5"]) back = all["5"];
      if (all?.["1"]) left = all["1"];
      if (!mesh && (o as THREE.Mesh).isMesh && (o as THREE.Mesh).morphTargetInfluences) mesh = o as THREE.Mesh;
    });
    return model && mesh && links ? { model, mesh, links, hat: null, wearing: null, hand, tool: null, holding: null, back, basket: null, left, shield: null, shielding: null } : null;
  }

  /** Where a link point is now: the base pose's point moved as the morph targets move the vertices (and its turn,
   * where the link has one: a side file's have their place only). */
  private linkPose(mesh: THREE.Mesh, links: Links): number[] {
    const w = mesh.morphTargetInfluences!;
    const b = links.base!;
    const p = b.slice(0, 6);
    for (let i = 0; i < w.length; i++) {
      const t = links.targets[i];
      if (!w[i] || !t) continue;
      // Angles the short way round: a turn from 179° to -179° is 2°, not 358° (else the hat spins round the head).
      for (let k = 0; k < p.length; k++) p[k] += w[i] * (k < 3 ? t[k] - b[k] : Math.atan2(Math.sin(t[k] - b[k]), Math.cos(t[k] - b[k])));
    }
    return p;
  }

  /** A gnome at a making: the tool its move says ("" none), over the clip's own. */
  private workTool = new Map<number, string>();
  /** The shield on its arm at a making (a dojo's defence training). */
  private workShield = new Map<number, string>();
  /** The move a workshop's making is at (workplan.ts), by the plan the rules fixed as it began. */
  /** The plan of the making at a workshop (workplan.ts planOf: the same the rules count its time by). */
  private workPlanOf(b: Building) {
    const item = b.order?.item;
    if (!item || !b.plan) return null;
    const boxed = item in BUILDINGS;
    const material = boxed ? BUILDINGS[item as BuildingKind].material : (PRODUCTS[item as keyof typeof PRODUCTS]?.material ?? {});
    return planOf(b.kind, item, material, b.plan, boxed);
  }
  private workMove(b: Building) {
    const plan = this.workPlanOf(b);
    return plan && moveAt(plan, b.work);
  }

  /**
   * A smelter's fire (0 to 3) and whether its machine runs, read off the piece it is at (schmelze.tcl: each stem
   * laid at dummy 4 makes the fire one bigger, `set_firesize "+1"`, three at most; the piece's end sets it to 0;
   * the machine is kicked on after the fuel and bent to and switched off at dummy 0 when the ore is worked).
   */
  /** The blast furnace's clip for where its charge is in the plan. */
  private furnace(b: Building): [string, boolean] {
    const plan = b.order && !(b.order.item in BUILDINGS) ? this.workPlanOf(b) : null;
    const cur = plan && moveAt(plan, b.work);
    if (!plan || !cur) return ["standard", false];
    const done = plan.moves.slice(0, cur.index).map((m) => m.clip);
    const count = (c: string) => done.filter((x) => x === c).length;
    if (count("strippe_ziehen")) return ["rad_dreh", false];
    if (count("treten_maschine") === 1) return ["anim", false];
    if (count("treten_maschine") > 1) return ["standard", false];
    if (count("knopf_druecken") === 1) return ["tuer_oeffnen", true];
    if (count("knopf_druecken") > 1) return ["tuer_schliess", true];
    return ["standard", false];
  }

  /**
   * Whether an engine is drawn from (dampfmaschine.tcl and reaktor.tcl evt_timer0: get_energysourceload over 0 plays
   * their anim, the steam engine's steam on; ours: a workplace of its class or a lower one at work within its range).
   */
  private drawnFrom(b: Building): boolean {
    const e = ENERGY[b.kind];
    return !!e && b.built && !b.pack && !!this.s?.buildings.some((o) => o.owner === b.owner && (ENERGY_USE[o.kind]?.cls ?? 99) <= e.cls && o.built && o.work > 0 && !!o.order && Math.abs(o.x + o.w / 2 - (b.x + b.w / 2)) < e.range);
  }

  /**
   * What has a workshop's own sources on now (view/sources.ts): the move of the making its worker is at (its "spray=",
   * "chips=", "dust=", "alt=", and its "burst=" fired once as it begins), the machine's beat while the plan runs its
   * clip (BEATS: the seconds since that clip started), the bathers' clips and anybody bathing there, and what the rules
   * say of it (a steam engine drawn from, a smelter's fire as big as the stems fed to it).
   */
  private sourceState(s: State, b: Building, a: Actor): SourceState {
    const u = a.root.userData as { sources?: SourceState; moveAt?: number; beats?: number };
    // (Fired slots the particle frame has not taken yet wait for it.)
    const st: SourceState = { on: [], chips: false, dust: false, guest: false, fire: u.sources?.fire ?? [] };
    const working = !!b.order && b.work > 0 && s.gnomes.some((g) => g.job?.j === "make" && (g.job as { building?: number }).building === b.id && g.busy > 0 && !g.path.length);
    const at = working ? this.workMove(b) : null;
    if (at) {
      const m = at.move;
      st.on.push(...(m.spray ?? []));
      st.chips = m.chips;
      st.dust = !!m.dust;
      if (m.alt) st.state = m.alt;
      if (u.moveAt !== at.index && m.burst) st.fire.push(...m.burst);
      u.moveAt = at.index;
      const beat = BEATS[b.kind];
      if (beat && m.machine === beat.clip) {
        // (How long the clip has run: the moves back to the one that started it.)
        const plan = this.workPlanOf(b)!;
        let t = at.into;
        for (let k = at.index - 1; k >= 0 && plan.moves[k].machine === beat.clip; k--) t += plan.moves[k].ticks;
        const secs = t / TICKS_PER_S;
        const n = beat.at.reduce((c, x) => c + (secs >= x ? 1 + Math.floor((secs - x) / beat.every) : 0), 0);
        if (u.beats !== undefined && n > u.beats) st.fire.push(...beat.slots);
        u.beats = n;
      } else u.beats = undefined;
    } else (u.moveAt = undefined), (u.beats = undefined);
    if (BATH.seats[b.kind])
      for (const g of s.gnomes) {
        const j = g.job;
        if (j?.j !== "bathe" || j.building !== b.id || j.seat === undefined || j.seat >= 2 || !g.busy || g.path.length) continue;
        st.guest = true;
        const k = bathAt(j.seat, j.t, b.kind).spray;
        if (k !== undefined) st.on.push(k);
      }
    if (b.kind === "Dampfmaschine" && this.drawnFrom(b)) st.state = "steam";
    if (b.kind === "Schmelze") {
      const fire = this.smelting(b).fire;
      if (fire > 0) st.state = String(fire);
    }
    return st;
  }

  private smelting(b: Building): { fire: number; on: boolean } {
    const plan = this.workPlanOf(b);
    const cur = plan && moveAt(plan, b.work);
    if (!plan || !cur) return { fire: 0, on: false };
    const done = plan.moves.slice(0, cur.index);
    const kicked = done.some((m) => m.clip === "treten_maschine");
    return { fire: Math.min(3, done.filter((m) => m.clip === "buecken_b" && m.at === 4).length), on: kicked && !done.some((m) => m.clip === "buecken" && m.at === 0) };
  }

  /**
   * The tool a gnome keeps in its hand on the way to its work: the original takes it up before it walks there
   * (z_procs.tcl mine: `change_tool Spitzhacke` then `walk_near_item`; fell: `change_tool Axt` then `walk_dummy`) and
   * puts it away only when the work is over (`if {$toolchange} {change_tool 0}`), so a digger stepping to its next
   * tile doesn't lose its pickaxe (2026-11-13). Undefined: the clip's own tool.
   */
  /**
   * The drink in the drinker's hand while it is drunk (z_procs.tcl drinkpotion: link_obj potion this 0, its
   * set_animation drink, then the gnome's drinkpotion clip, mann.heiltrank): its own model at its drink pose.
   */
  private drinkInHand(g: Gnome, clip: string): string | undefined {
    if (g.job?.j !== "eat" || !g.carry || !DRINK[g.carry] || clip !== "heiltrank") return undefined;
    const model = this.classes[g.carry]?.model?.replace(/\.glb$/, "");
    return model ? `${model}.${drinkPose(g.carry)}` : undefined;
  }

  private toolOnTheWay(g: Gnome, clip: string): string | undefined {
    if (g.hp <= 0 || g.sleeping || (g.job?.j !== "dig" && g.job?.j !== "fell" && g.job?.j !== "mine")) return undefined;
    if (!/^(gehen_loop|gehen_muede_loop|laufen_|drehen_|standard|stand_)/.test(clip)) return undefined;
    // (`change_tool Kettensaege` for the one who has it; the cut's own clips carry the saw themselves.)
    return g.job.j === "fell" ? (g.inv.some((h) => h.kind === "Kettensaege") ? "kettensaege" : "axt") : g.job.j === "dig" && g.job.beam ? "kristallstrahl" : g.inv.some((h) => h.kind === HAMMER.kind) ? "presslufthammer" : "spitzhacke";
  }

  /**
   * The crystal beam drill's beam while it melts a tile (z_dignwalk.tcl: `laser this 12 {digpos} time`, again at each
   * of the dig clip's rounds and lasting it and half a second more): the engine's laser (view/beams.ts), from the
   * gnome's link 12 (the drill's tip; the tool's place without it) to the tile, made again as the hand moves (the
   * engine follows the object's link every tick). Once the digging stops it fades for the half second it had left.
   */
  private drills = new Map<number, { b: Beam; from: THREE.Vector3; tile: number }>();
  private drillBeam(s: State, g: Gnome, a: Actor & { head?: Head | null }) {
    const j = g.job;
    const on = j?.j === "dig" && !!j.beam && g.busy > 0 && !g.path.length && g.hp > 0 && !g.trapped;
    const now = performance.now() / 1000;
    let d = this.drills.get(g.id);
    if (!on || !j || j.j !== "dig") {
      if (d && d.b.until > now + 0.5) d.b.until = now + 0.5;
      if (d && d.b.until <= now) this.drills.delete(g.id);
      return;
    }
    const from = this.linkAt(a, "12") ?? (a.head?.tool ? a.head.tool.getWorldPosition(new THREE.Vector3()) : a.root.position.clone().add(new THREE.Vector3(0, 0.7, 0)));
    const [fx, fy, fz] = this.orig(from);
    const to: [number, number, number] = [(j.tile % s.w) + 0.5, Math.floor(j.tile / s.w) + 0.5, fz];
    if (!d || d.b.until <= now || d.tile !== j.tile || d.from.distanceTo(from) > 0.01) {
      if (d) this.fx.remove((b) => b === d!.b);
      const b = this.fx.add("laser", [fx, fy, fz], to, [to[0] - fx, to[1] - fy, 0], Infinity, [1, 1, 1], now, "drill", () => this.sees(g.at));
      d = { b, from: from.clone(), tile: j.tile };
      this.drills.set(g.id, d);
    }
    d.b.until = now + 1.5;
  }

  /**
   * What a gnome holds for a weapon or a shield: the thing's own model (classes.json, as a troll's: trollArms), every
   * one alike; none for one that shoots (its clip carries it: shotClip).
   */
  private handModel(kind: string): string | undefined {
    if (shotClip(kind)) return undefined;
    return this.classes[kind]?.model?.replace(/\.glb$/, "");
  }

  /**
   * The tool in the right hand for the clip it plays (TOOL_BY_CLIP), seated on link point 0 as the hand moves. `own`
   * names it as the original's scripts do, model or model.clip: a thing held in one of its own poses (a drink at its
   * set_animation drink, bier.krug).
   */
  private holdTool(clip: string, head: Head, own?: string) {
    if (!head.hand) return;
    const name = own !== undefined ? own || null : (TOOL_BY_CLIP.find(([re]) => re.test(clip))?.[1] ?? null);
    const [model, pose] = name ? name.split(".") : [];
    const file = model ? `${model}.glb` : null;
    if (head.holding !== name) {
      const m = file ? this.hats.get(file) : null;
      if (file && m === undefined) {
        this.hats.set(file, null);
        gltf(this.files, "models/" + file).then((x) => this.hats.set(file, smoothStatic(x))).catch(() => {});
      }
      if (!file || m) {
        if (head.tool) head.model.remove(head.tool);
        head.tool = m ? m.scene.clone(true) : null;
        if (head.tool) head.model.add(head.tool);
        // A weapon that comes out as it is drawn is held so (waffen.tcl Lichtschwert get_out: lichtschwert.raus once,
        // kept while it is out; z_procs.tcl wpn_out).
        const at = m?.animations.find((c) => c.name === (pose ?? "raus"));
        if (head.tool && at) poseAtEnd(head.tool, at);
        head.holding = name;
      }
    }
    if (!head.tool) return;
    const p = this.linkPose(head.mesh, head.hand);
    head.tool.position.set(p[0], p[1], p[2]);
    head.tool.rotation.set(-p[3], -p[4], -p[5], "YXZ");
  }

  /**
   * A troll's weapon in its right hand (link point 0) and its shield in its left (1) while it has them out
   * (t_procs.tcl weapon_takeout: link_obj weapon this 0, shield this 1): a guard and a saluting troll all the time
   * (troll_init), the others from the moment they go for a gnome until they are back at work (2026-11-19: the
   * fortress's guard had no spear).
   */
  private trollArms(a: Actor, c: Creature) {
    const out = c.trapped === undefined && (c.occ === "guard" || c.occ === "salut" || !!c.target || c.alert !== undefined);
    const u = a.root.userData as { arms?: Record<string, { file: string | null; obj: THREE.Object3D | null }>; armMesh?: THREE.Mesh | null; armLinks?: Record<string, Links> | null };
    if (u.armMesh === undefined) {
      u.armMesh = null;
      u.armLinks = null;
      a.root.children[0]?.traverse((o) => {
        const all = (o.userData as { links?: Record<string, Links> }).links;
        if (all && !u.armLinks) u.armLinks = all;
        if (!u.armMesh && (o as THREE.Mesh).isMesh && (o as THREE.Mesh).morphTargetInfluences) u.armMesh = o as THREE.Mesh;
      });
      // (The model may still be loading: look again next frame.)
      if (!u.armMesh || !u.armLinks) u.armMesh = undefined;
    }
    const mesh = u.armMesh;
    const links = u.armLinks;
    if (!mesh || !links) return;
    const model = a.root.children[0];
    for (const [slot, kind] of [["0", c.weapon], ["1", c.shield]] as const) {
      const file = out && kind ? (this.classes[kind]?.model ?? null) : null;
      const held = ((u.arms ??= {})[slot] ??= { file: null, obj: null });
      if (held.file !== file) {
        const m = file ? this.hats.get(file) : null;
        if (file && m === undefined) {
          this.hats.set(file, null);
          gltf(this.files, "models/" + file).then((x) => this.hats.set(file, smoothStatic(x))).catch(() => {});
        }
        if (!file || m) {
          if (held.obj) model.remove(held.obj);
          held.obj = m ? m.scene.clone(true) : null;
          if (held.obj) model.add(held.obj);
          held.file = file;
        }
      }
      if (!held.obj || !links[slot]) continue;
      const p = this.linkPose(mesh, links[slot]);
      held.obj.position.set(p[0], p[1], p[2]);
      held.obj.rotation.set(-p[3], -p[4], -p[5], "YXZ");
    }
  }

  /** The back-basket on link point 5 while it holds something (shown and linked only then; empty it stays hidden). */
  private wearBasket(head: Head, which: string | null) {
    if (!head.back) return;
    const on = !!which;
    // (Another basket than the one drawn, the big one for the small: the old one off first.)
    if (head.basket && head.basket.userData.which !== which) head.model.remove(head.basket), (head.basket = null);
    if (on && !head.basket) {
      const file = `${which}.glb`;
      const m = this.hats.get(file);
      if (m === undefined) {
        this.hats.set(file, null);
        gltf(this.files, "models/" + file).then((x) => this.hats.set(file, smoothStatic(x))).catch(() => {});
      }
      if (m) head.model.add((head.basket = m.scene.clone(true))), (head.basket.userData.which = which);
    } else if (!on && head.basket) {
      head.model.remove(head.basket);
      head.basket = null;
    }
    if (!head.basket) return;
    const p = this.linkPose(head.mesh, head.back);
    head.basket.position.set(p[0], p[1], p[2]);
    head.basket.rotation.set(-p[3], -p[4], -p[5], "YXZ");
  }

  /** The shield on link point 1, the left hand, while the gnome holds one up (shld_out). */
  private holdShield(head: Head, name: string | null) {
    if (!head.left) return;
    const file = name ? `${name}.glb` : null;
    if (head.shielding !== file) {
      const m = file ? this.hats.get(file) : null;
      if (file && m === undefined) {
        this.hats.set(file, null);
        gltf(this.files, "models/" + file).then((x) => this.hats.set(file, smoothStatic(x))).catch(() => {});
      }
      if (!file || m) {
        if (head.shield) head.model.remove(head.shield);
        head.shield = m ? m.scene.clone(true) : null;
        if (head.shield) head.model.add(head.shield);
        head.shielding = file;
      }
    }
    if (!head.shield) return;
    const p = this.linkPose(head.mesh, head.left);
    head.shield.position.set(p[0], p[1], p[2]);
    head.shield.rotation.set(-p[3], -p[4], -p[5], "YXZ");
  }

  /**
   * What rides a head on link point 4 besides its hat (link_obj ... 4: the hermit's beard Dummy_Bigbart, the king's
   * crown, a clan's hair or glasses): these models, each made once, seated as the head moves. A hair of the head's own
   * (Dummy_Voodoo_haare: `set_textureanimation $myhairs 0 $haircolor`) wears the head's own hair material (clothe).
   */
  private wearThings(head: Head, files: readonly string[]) {
    const have = (head.things ??= new Map());
    for (const [file, obj] of have) if (!files.includes(file)) (obj && head.model.remove(obj), have.delete(file));
    let p: number[] | null = null;
    for (const file of files) {
      let obj = have.get(file);
      if (!obj) {
        const m = this.hats.get(file);
        if (m === undefined) {
          this.hats.set(file, null);
          gltf(this.files, "models/" + file).then((x) => this.hats.set(file, smoothStatic(x))).catch(() => {});
        }
        if (!m) continue;
        const made: THREE.Object3D = m.scene.clone(true);
        obj = made;
        const own = head.model.parent?.userData.own as Record<string, THREE.Material | null> | undefined;
        made.traverse((o: THREE.Object3D) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh || !own) return;
          const take = (x: THREE.Material) => own[x.name] ?? x;
          mesh.material = Array.isArray(mesh.material) ? mesh.material.map(take) : take(mesh.material);
        });
        head.model.add(obj);
        have.set(file, obj);
      }
      p ??= this.linkPose(head.mesh, head.links);
      obj.position.set(p[0], p[1], p[2]);
      obj.rotation.set(-p[3], -p[4], -p[5], "YXZ");
    }
  }

  /** The hat a gnome shows now (none while it is between hats), seated on link point 4 as the head moves. */
  private wearHat(g: Gnome, head: Head) {
    // In a cutscene's cast it keeps its hat on (the rules go on behind the scene and would have it change hats for
    // jobs it isn't seen doing: the owner 2026-11-11 23:50, a Peacer's hat coming and going).
    const hat: Hat | null = this.cast.has(`g${g.id}`) ? (this.castHats.get(`g${g.id}`) ?? g.hat ?? "") : g.hatting ? hatPhase(g).hat : g.hat;
    // A computer clan's gnomes always wear their clan's cap (get_nameofmuetze_proc: `Dummy_$clanname\Muetze_$endung`
    // for any gnome not a person's, `im_a_human`: the voodoo clan's, the Knockers' helmet, the Brains', the Vampires'
    // hood, a skirmish's Wiggles the plain cap), a seat's the hat of its job whatever its clan, and what z_methods.tcl
    // init puts on their heads besides by race (clanHead: the voodoo clan's hair, a Brain man's glasses), a seat's too.
    // Until 2026-12-03 every clan wore the voodoo clan's.
    const race = this.s ? raceOf(this.s, g.owner) : g.owner >= CLAN0 ? g.owner - CLAN0 + 1 : 0;
    // (Under its diving bell no cap: taucherglocke_a / _b by gender, on the same link point.)
    // (CounterDiggles' men wear none, ever: prod_change_muetze, fight_hat_out.)
    const file = hat === null || g.hp <= 0 || g.cw !== undefined ? null : g.bell !== undefined ? `taucherglocke_${g.female ? "b" : "a"}.glb` : g.owner >= CLAN0 ? clanCap(race, g.female) : `muetze${hat ? "_" + hat : ""}_${g.female ? "b" : "a"}.glb`;
    if (race) this.wearThings(head, clanHead(race, g.female));
    if (head.wearing !== file) {
      const m = file ? this.hats.get(file) : null;
      if (file && m === undefined) {
        this.hats.set(file, null);
        gltf(this.files, "models/" + file).then((x) => this.hats.set(file, smoothStatic(x))).catch(() => {});
      }
      if (!file || m) {
        if (head.hat) head.model.remove(head.hat);
        head.hat = m ? m.scene.clone(true) : null;
        if (head.hat) head.model.add(head.hat);
        head.wearing = file;
        // Its colour (z_methods.tcl init's `hatcolor`, create_muetze's `set_textureanimation <cap> 0 $hatcolor`): in a
        // game of seats its seat's colour, the frame after it in the caps' list (helme_huete_a: huete_multiplayer_rot,
        // _blau, _gruen... in the seats' order, SEAT_COLOURS); where a StoryMgr runs (the campaign, a sandbox) and in
        // the Introduction the caps' own, frame 0. (A cap of another texture has no such frames and stays itself.)
        if (head.hat && this.s?.versus) this.skin(head.hat, 0, sideOwner(g.owner) + 1);
      }
    }
    if (!head.hat) return;
    const p = this.linkPose(head.mesh, head.links);
    head.hat.position.set(p[0], p[1], p[2]);
    head.hat.rotation.set(-p[3], -p[4], -p[5], "YXZ");
  }

  /** The carried item, held up in front (a basket of it). */
  private carry(a: GnomeActor, kind: string | null) {
    if (a.carrying === kind) return;
    if (a.carry) a.root.remove(a.carry);
    a.carry = null;
    a.carrying = kind;
    if (!kind) return;
    const m = this.models.get(this.classes[kind]?.model ?? "");
    const obj = m ? m.scene.clone(true) : this.box(STAND_IN[kind] ?? 0xaaaaaa, 0.2, 0.15);
    if (m) obj.scale.set(MODEL_SCALE * 0.8, MODEL_SCALE * 0.8, -MODEL_SCALE * 0.8);
    obj.position.set(0, 0.55, 0.15);
    a.carry = obj;
    a.root.add(obj);
  }

  /**
   * Fenris as his hall has him (fenris.ts: the place he stands and his depth, his turn, the clip he plays and its first
   * tick): his feet on his floor, eased between his ticks' steps, put at once where his scene beams him (his bath).
   */
  private fenrisFrame(s: State, c: Creature, a: Actor, dt: number) {
    const h = s.story.lava?.hall;
    const p = a.root.position;
    const [, y] = this.spot(s, c.at, c.dx);
    const x = this.ox + (h ? h.x : (c.at % s.w) + c.dx);
    if (Math.hypot(x - p.x, y - p.y) > 2 || !a.root.userData.placed) p.set(x, y, slabZ(h?.z ?? c.z ?? FENRIS.walk.z)), (a.root.userData.placed = true);
    else (p.x += (x - p.x) * Math.min(1, dt * 10)), (p.y += (y - p.y) * Math.min(1, dt * 10));
    this.depth(p, slabZ(h?.z ?? c.z ?? FENRIS.walk.z), dt);
    // His rest loops and his walk loop; any other clip once from its start (a new `from` a new clip of his list).
    const clip = h?.clip ?? "sitzen_standanim";
    const looped = !h || clip === h.loop || clip === "gehen_loop";
    this.play(a, clip, false, looped ? undefined : { frame: 0, key: String(h.from) });
    let r = Math.PI - (h ? h.rot : (c.rot ?? 0)) - a.root.rotation.y;
    r = Math.atan2(Math.sin(r), Math.cos(r));
    a.root.rotation.y += r * Math.min(1, dt * 12);
  }

  /**
   * A flyer (the giant fairy and her wings, finale.ts) where the rules have it in the air: across, its place's height
   * (a standing thing's feet are half a tile under it) and its depth (the templates' z), facing the camera. She plays her
   * clips by what she does (riesenelfe.tcl: standanim on her round; laser_spreadfire's blitze_start, blitze_loop while
   * her rays fall, blitze_end); her wings (riesenelfe_dummy2_a..d) their standard.
   */
  private flyerFrame(s: State, c: Creature, a: Actor, dt: number) {
    const f = c.fly!;
    const p = a.root.position;
    const x = this.ox + f.x;
    const y = -(this.oy + f.y + 0.5);
    const z = slabZ(f.z);
    // (Placed the first time and after a jump; else followed smoothly between the ticks, as she flies 0.3 a tick.)
    if (Math.hypot(x - p.x, y - p.y, z - p.z) > 3 || !a.root.userData.placed) p.set(x, y, z), (a.root.userData.placed = true);
    else (p.x += (x - p.x) * Math.min(1, dt * 10)), (p.y += (y - p.y) * Math.min(1, dt * 10)), (p.z += (z - p.z) * Math.min(1, dt * 10));
    a.root.rotation.y = Math.PI;
    a.root.visible = this.sees(c.at);
    if (c.kind !== "Riesenelfe") return void this.play(a, "standard");
    // Her wings as they are struck (report_wing_status: her texture slots 4, 3, 5, 6 are the wings a to d, shown by the
    // wing's hit points: under 0.9 variation 1, under 0.6 2, under 0.3 3, broken 4; txtinit.tcl def_texture
    // feenfluegel: variations 1 to 4 are feenfluegel_damage_3 to _0).
    const E = s.story.finale?.elf;
    E?.wings.forEach((id, k) => {
      const hp = id ? (s.creatures.find((x) => x.id === id)?.hp ?? 0) : 0;
      this.wingLook(a, [4, 3, 5, 6][k], hp < 0.01 ? 4 : hp < 0.3 ? 3 : hp < 0.6 ? 2 : hp < 0.9 ? 1 : 0);
    });
    const d = E?.do;
    if (d?.k !== "fire") return void this.play(a, "standanim");
    const since = (s.tick - d.t0) / TICKS_PER_S;
    const F = FINALE.fire;
    if (since < F.start) this.play(a, "blitze_start", true, { frame: 0, key: `s${d.t0}` });
    else if (since < F.start + d.n * F.ray) this.play(a, "blitze_loop");
    else this.play(a, "blitze_end", true, { frame: 0, key: `e${d.t0}` });
  }

  /** One of her wings in its variation (riesenelfe.tcl report_wing_status: set_textureanimation this <submesh> {variation};
   * txtinit.tcl def_texture feenfluegel: feenfluegel, then feenfluegel_damage_3 to _0), once it changes. */
  private wingLook(a: Actor, slot: number, v: number) {
    if ((this.skinWant.get(a.root)?.get(slot) ?? 0) !== v) this.skin(a.root, slot, v);
  }

  /**
   * Her lightning (riesenelfe.tcl state spreadfire), at each of her rays: three bolts, each from one of her hands
   * (links 5 and 4, as likely) to the ray's place jittered half a tile across and two in depth, leaving toward the
   * place itself (`lightning $sourcepos $jittered_targetpos [vector_sub $targetpos $sourcepos] 0.3 0.1 0.2
   * [random 0.3 0.8]`: 0.3 s, blue; view/beams.ts), and a flash where each strikes (`create_particlesource 3
   * $jittered_targetpos {0 0 0} 1 1`).
   */
  private elfRay = "";
  private lightning(s: State | null) {
    const d = s?.story.finale?.elf?.do;
    const E = s?.story.finale?.elf;
    const elf = E && this.creatures.get(E.id);
    const since = d?.k === "fire" ? (s!.tick - d.t0) / TICKS_PER_S - FINALE.fire.start : -1;
    if (!s || !elf || d?.k !== "fire" || since < 0 || since > d.n * FINALE.fire.ray) return;
    const k = Math.min(d.n - 1, Math.floor(since / FINALE.fire.ray));
    const ray = `${d.t0}:${k}`;
    if (ray === this.elfRay) return;
    this.elfRay = ray;
    const [rx, ry] = rayAt(d, k);
    const rz = d.z ?? FINALE.walkZ;
    const target: [number, number, number] = [rx, ry + 0.5, rz];
    const now = performance.now() / 1000;
    for (let n = 0; n < 3; n++) {
      const hand = this.linkAt(elf, Math.random() > 0.5 ? "5" : "4") ?? elf.root.position.clone().add(new THREE.Vector3(0, 4, 0));
      const from = this.orig(hand);
      const hit: [number, number, number] = [target[0] + (Math.random() - 0.5), target[1], target[2] + (Math.random() * 4 - 2)];
      this.fx.add("lightning", from, hit, [target[0] - from[0], target[1] - from[1], target[2] - from[2]], 0.3, [0.1, 0.2, 0.3 + Math.random() * 0.5], now, "fairy", () => elf.root.visible);
      if (elf.root.visible) this.particle(3, hit, [0, 0, 0], 1, 1);
    }
  }

  /** The end's things (finale.ts): the dimension gate where it stands in the castle (Info_Pos_Uebergang_Endkampf), done. */
  private finaleActors = new Map<string, Actor>();
  private syncFinale(s: State) {
    const G = s.story.finale?.gate;
    const keep = G && s.story.finale?.stage !== "valhalla";
    for (const [k, a] of this.finaleActors) if (!keep || k !== "gate") this.scene.remove(a.root), this.finaleActors.delete(k);
    if (!keep) return;
    let a = this.finaleActors.get("gate");
    if (!a) {
      this.lazyModel("dimensionstor.glb", () => {
        const old = this.finaleActors.get("gate");
        if (old?.root.userData.standIn) this.scene.remove(old.root), this.finaleActors.delete("gate");
      });
      a = this.actor("Dimensionstor", "dimensionstor.glb", () => this.box(0x9a5030, 0.6, 1.2));
      a.root.position.set(this.ox + G.x, -(this.oy + G.y + 0.5), slabZ(G.z));
      a.root.rotation.y = FENRIS.gate.rot;
      this.finaleActors.set("gate", a);
    }
    a.root.visible = this.sees(Math.max(0, Math.min(s.tiles.length - 1, Math.floor(G.y) * s.w + Math.floor(G.x))));
    this.play(a, "standard");
  }

  /** Where a link point of a creature's model is now (world units), or null without its model or that link. */
  private linkAt(a: Actor, link: string): THREE.Vector3 | null {
    const l = this.linkLocal(a, link);
    if (!l) return null;
    l.model.updateMatrixWorld(true);
    return l.model.localToWorld(new THREE.Vector3(l.p[0], l.p[1], l.p[2]));
  }
  /** A link point of a creature's model now, in the model's own units (its place and turn: linkPose), with the model. */
  private linkLocal(a: Actor, link: string): { model: THREE.Object3D; p: number[] } | null {
    const model = a.root.children[0];
    const u = a.root.userData as { linkMesh?: THREE.Mesh | null; linkPoints?: Record<string, Links> | null };
    if (!model) return null;
    if (u.linkMesh === undefined) {
      u.linkMesh = null;
      u.linkPoints = null;
      model.traverse((o) => {
        const all = (o.userData as { links?: Record<string, Links> }).links;
        if (all && !u.linkPoints) u.linkPoints = all;
        if (!u.linkMesh && (o as THREE.Mesh).isMesh && (o as THREE.Mesh).morphTargetInfluences) u.linkMesh = o as THREE.Mesh;
      });
      // (The model may still be loading: looked for again next time.)
      if (!u.linkMesh || !u.linkPoints) u.linkMesh = undefined;
    }
    const l = u.linkPoints?.[link];
    if (!u.linkMesh || !l) return null;
    return { model, p: this.linkPose(u.linkMesh, l) };
  }

  /**
   * The gnomes holding on to Fenris (fenris.tcl Fenris_greifen add_guest: link_obj gnome Fenris dummy, set_anim
   * fenrishold), each at its grip's link of his (7, 8, 9, 11, 12, 13) as he moves, turned as the link is (its turn in his
   * model, mirrored as both models are: the yaw and roll the other way round).
   */
  private holdOn(s: State) {
    const h = s.story.lava?.hall;
    if (!h?.grips?.some((id) => id)) return;
    const f = this.creatures.get(h.id);
    const model = f?.root.children[0];
    if (!f || !model) return;
    const u = f.root.userData as { gripMesh?: THREE.Mesh | null; gripLinks?: Record<string, Links> | null };
    if (u.gripMesh === undefined) {
      u.gripMesh = null;
      u.gripLinks = null;
      model.traverse((o) => {
        const all = (o.userData as { links?: Record<string, Links> }).links;
        if (all && !u.gripLinks) u.gripLinks = all;
        if (!u.gripMesh && (o as THREE.Mesh).isMesh && (o as THREE.Mesh).morphTargetInfluences) u.gripMesh = o as THREE.Mesh;
      });
      if (!u.gripMesh || !u.gripLinks) u.gripMesh = undefined;
    }
    const mesh = u.gripMesh;
    const links = u.gripLinks;
    if (!mesh || !links) return;
    model.updateMatrixWorld(true);
    for (const g of s.gnomes) {
      if (g.onFenris === undefined || this.cast.has(`g${g.id}`)) continue;
      const a = this.gnomes.get(g.id);
      const l = links[String(GRIP_LINKS[g.onFenris])];
      if (!a || !l) continue;
      const q = this.linkPose(mesh, l);
      a.root.position.copy(model.localToWorld(new THREE.Vector3(q[0], q[1], q[2])));
      a.root.rotation.set(-q[3], f.root.rotation.y + q[4], q[5], "YXZ");
      a.root.userData.held = true;
    }
  }

  /** One frame: gnomes glide to where the rules have them, animations run, the camera follows `look`. */
  frame() {
    const dt = Math.min(this.clock.getDelta(), 0.1);
    const s = this.s;
    this.castFrame(dt);
    this.particles.frame(dt, this.renderer.getDrawingBufferSize(new THREE.Vector2()).y);
    {
      const now = performance.now() / 1000;
      this.fx.draw(now, Math.floor(now * TICKS_PER_S));
    }
    this.waterFrame(dt);
    this.roamStep(dt);
    if (s) this.liftFrame(s);
    // A barrel falling apart: its frames between the state's updates too.
    if (s && [...this.barrels.values()].some((b) => b.userData.fall !== undefined)) this.syncBarrels(s);
    if (s) for (const id of this.loveDepth.keys()) if (s.gnomes.find((x) => x.id === id)?.job?.j !== "love") this.loveDepth.delete(id);
    if (s)
      for (const g of s.gnomes) {
        const a = this.gnomes.get(g.id);
        if (a?.root.visible) {
          this.eyesTo(g, a);
          this.clipFace(`g${g.id}`, a);
          this.faceStep(`g${g.id}`, a.root, dt, g);
        }
        if (a && this.veil && !this.cast.has(`g${g.id}`)) a.root.visible = false;
        if (!a || this.cast.has(`g${g.id}`)) continue;
        // Holding on to Fenris (fenris.tcl add_guest: set_anim fenrishold): its hold, at his grip's link (holdOn, once
        // his own clip has moved this frame).
        if (g.onFenris !== undefined) {
          this.play(a, "fenrir_hauen_loop");
          continue;
        }
        // Let go: upright again (holdOn turned it as its link was).
        if (a.root.userData.held) a.root.rotation.set(0, a.root.rotation.y, 0, "XYZ"), (a.root.userData.held = undefined);
        const t = this.gnomeTarget(s, g);
        // Fighting: in a row behind each other when several share a tile, back from the creature on its own tile.
        if (g.job?.j === "fight" && !t.dir) {
          const foe = s.creatures.find((c) => c.id === (g.job as { creature: number }).creature);
          const rank = s.gnomes.filter((o) => o.at === g.at && o.job?.j === "fight" && o.id < g.id).length;
          t.x -= g.face * ((foe?.at === g.at ? 0.45 : 0) + rank * 0.28);
        }
        // A couple at it: side by side at her depth, a step apart (below, loveSpot).
        const pair = this.loveSpot(s, g);
        if (pair?.x !== undefined) t.x = pair.x;
        const p = a.root.position;
        const x0 = p.x;
        // Cooking: at the fireplace's work dummy 2, in front of the fire over it (feuerstelle.tcl prod_goworkdummy 2).
        const cook = this.placeSpot(s, g) ?? this.cookSpot(s, g) ?? this.ropeSpot(s, g) ?? this.buildStep(s, g) ?? this.bedSpot(s, g) ?? this.tentSpot(s, g) ?? this.eatSpot(s, g) ?? this.seatSpot(s, g) ?? this.barSpot(s, g);
        if (cook?.x !== undefined) t.x = cook.x;
        // In the brothel's shut bed: not to be seen (switch_visibility).
        const hid = !!(cook && "hide" in cook && cook.hide);
        if (hid) (a.root.visible = false), (a.root.userData.hid = true);
        else if (a.root.userData.hid) (a.root.visible = true), (a.root.userData.hid = false);
        if (cook && "y" in cook && cook.y !== undefined) t.y = cook.y;
        // On a ladder's rungs: at the ladder, which stands in its shaft's middle.
        const rungs = !grounded(s, g.at) ? ladderAt(s, g.at) : undefined;
        if (rungs) t.x = this.ox + ladderMiddle(s, rungs.x, rungs.y);
        // Where the rules have it, drawn between ticks (walker); only a jump of its own (a fight's rank, a job's
        // spot) is eased so it doesn't pop.
        // Just out of a cutscene: it walks from where the scene left it to where the rules have it, never a jump.
        const back = this.released.has(`g${g.id}`) ? t.x - p.x : 0;
        if (Math.abs(back) > 0.3 && Math.abs(back) < 30 && Math.abs(t.y - p.y) < 3) {
          p.x += Math.sign(back) * Math.min(Math.abs(back), dt * (10 / 6));
          p.y += (t.y - p.y) * Math.min(1, dt * 6);
        } else {
          this.released.delete(`g${g.id}`);
          // A step aside on the floor (to its work's spot, off a building site, to face a chat) is walked, never slid
          // (2026-11-12 15:23: "skidded backwards without anim"); a fight's lunge, a seat, a bed keep the glide.
          const shift = t.x - p.x;
          const was = a.root.userData.shifting as boolean | undefined;
          const j = g.job?.j;
          const afoot = !t.dir && g.hp > 0 && !g.sleeping && !g.baby && j !== "fight" && j !== "brawl" && j !== "love" && grounded(s, g.at) && !onLadder(s, g.at) && !this.bedSpot(s, g) && !this.eatSpot(s, g) && !this.seatSpot(s, g) && !this.barSpot(s, g);
          const shifting = afoot && Math.abs(shift) > (was ? 0.04 : 0.15) && Math.abs(shift) < 2.5 && Math.abs(t.y - p.y) < 0.3;
          a.root.userData.shifting = shifting ? Math.sign(shift) : undefined;
          if (shifting) (p.x += Math.sign(shift) * Math.min(Math.abs(shift), dt * (TICKS_PER_S / MOVE.walk))), (p.y += (t.y - p.y) * Math.min(1, dt * 6));
          else this.glide(p, t, dt);
        }
        // In depth: where its walk goes on the floor (gnomes pass each other by it); on a wall or a ladder, up against
        // the rock, as the original steps to the wall's support depth before it climbs.
        // At a filler's spot by a workshop: the dummy's depth from the workshop's own (data.ts DUMMY).
        // To its mushroom to sleep: behind the stem, not through it (sparetime_slp_start: the mushroom's place plus
        // {0.1 0 -0.6}, 0.6 engine units toward the wall; The owner 2026-11-12 07:23 "stems going through their heads").
        const under = g.job?.j === "sleep" && g.job.mushroom !== undefined && !g.job.building ? pilzZ(s.mushrooms.find((m) => m.id === (g.job as { mushroom: number }).mushroom) ?? {}) - 0.3 : undefined;
        // At a room's seat, bed or place: the link's own depth, inside the room (never pushed out before the rock the
        // room stands in).
        const seated = this.placeSpot(s, g) ?? this.bedSpot(s, g) ?? this.tentSpot(s, g) ?? this.eatSpot(s, g) ?? this.seatSpot(s, g) ?? this.barSpot(s, g);
        // The first picture of it (a game opened, a reload) has it at its depth at once: it drifted there from the
        // front through what stood between (2026-11-12 18:30 "after reload female diggle floated back through a
        // pilz").
        const fresh = !a.root.userData.placed;
        a.root.userData.placed = true;
        const z0 = p.z;
        if (seated) p.z += (seated.z - p.z) * Math.min(1, fresh ? 1 : dt * 6);
        else if (pair) this.depth(p, pair.z, dt, 10, pair.x === undefined ? 0.8 : 3);
        // Lying asleep on the floor it stays where it lay down: it slid to its walking depth on its back (the owner
        // 2026-11-22 "laid to sleep next to fireplace and floated backwards").
        else if (g.sleeping && !fresh && under === undefined && !g.path.length) this.depth(p, p.z, dt);
        // Out of play at the depth its script put it (the tournament's two asleep behind the stands, the fallen Brains):
        // the original's depth as get_pos gives it, drawn at z · 0.5 + 7 like every other. Taken raw until 2026-12-03,
        // the parked two stood 9 units back as 1 and 2 and were pushed out of the rock behind into one spot, one inside
        // the other, in a tent's door.
        else if (g.out?.z !== undefined) this.depth(p, slabZ(g.out.z), fresh ? 10 : dt, 10);
        else this.depth(p, under ?? cook?.z ?? this.fillDepth(s, g) ?? (grounded(s, g.at) && !onLadder(s, g.at) && (t.dir !== "up" && t.dir !== "down") ? (this.thingDepth(g) ?? this.clearOfStem(s, g, gnomeDepth(g))) : 0), fresh ? 10 : dt, fresh ? 10 : 0, fresh ? 0 : g.job?.j === "open" ? 2.4 : cook && !seated ? 1.8 : 0.8, g.path.length ? Math.max(-3, Math.min(3, (g.path[g.path.length - 1] % s.w) + 0.5 - ((g.at % s.w) + g.dx))) : 0);
        // A step into the floor's depth or out of it, standing, is walked too (toward the wall its back to us).
        const dz = fresh || dt <= 0 ? 0 : (p.z - z0) / dt;
        // (To its work's dummy too, at a walk's pace: Marco blew the fire while drifting three units back to it, the owner
        // 2026-11-13 "floated backwards in process".)
        const deepNow = !seated && !(cook && "clip" in cook) && !t.dir && g.hp > 0 && !g.sleeping && !g.baby && grounded(s, g.at) && !onLadder(s, g.at) && Math.abs(dz) > 0.3;
        if (deepNow) (a.root.userData.deep = Math.sign(dz)), (a.root.userData.deepUntil = performance.now() + 200);
        else if ((a.root.userData.deepUntil ?? 0) < performance.now()) a.root.userData.deep = undefined;
        const look = this.gnomeClip(s, g, t.dir);
        let { clip, face } = look;
        // (Trapped it stays turned as it was, and never steps aside meanwhile; out of play, as its script turned it.)
        if (look.keep && !g.out) face = a.root.rotation.y;
        if (this.released.has(`g${g.id}`)) (clip = this.walkClip(a, "run")), (face = back > 0 ? -Math.PI / 2 : Math.PI / 2);
        const aside = look.keep ? undefined : (a.root.userData.shifting as number | undefined);
        if (aside) (clip = this.walkClip(a, g.carry === "Kiste" ? "transport" : "walk")), (face = aside > 0 ? -Math.PI / 2 : Math.PI / 2);
        const deep = look.keep ? undefined : (a.root.userData.deep as number | undefined);
        if (deep && !aside && !this.released.has(`g${g.id}`) && !g.job?.j.match(/^(fight|brawl|love|open)$/)) (clip = this.walkClip(a, g.carry === "Kiste" ? "transport" : "walk")), (face = deep > 0 ? Math.PI : 0);
        // Walking, it faces the way it goes on the floor, depth and all: a walk along the floor that also steps toward
        // the wall or the front turns that way a little, a step mostly in depth faces into it (2026-11-15:
        // "skidding on deep z axis commands": it walked sideways while sliding a tile toward the camera, or faced the
        // wall while the walk along the floor had already begun). The way is this frame's own move, eased.
        if (dt > 0 && !fresh && /^(gehen|laufen|stehen_gehen|hoppeln)/.test(clip) && !t.dir?.match(/^(up|down)$/)) {
          const v = (a.root.userData.vel as { x: number; z: number } | undefined) ?? { x: 0, z: 0 };
          const k = Math.min(1, dt * 12);
          // (A jump, out of the rock at once or onto a new spot, is not a step.)
          const jx = Math.abs(p.x - x0) > 0.3, jz = Math.abs(p.z - z0) > 0.2;
          v.x += ((jx ? v.x * dt : p.x - x0) / dt - v.x) * k;
          v.z += ((jz ? v.z * dt : p.z - z0) / dt - v.z) * k;
          a.root.userData.vel = v;
          if (Math.hypot(v.x, v.z) > 0.25) face = Math.atan2(-v.x, -v.z);
        } else a.root.userData.vel = undefined;
        // In a chat each turns to where the other is drawn, depth and all (z_spare_talk.tcl: `rotate_towards
        // $talk_listener` / `$talk_leader`), not a three-quarter turn by which side the other's tile is on: two at one
        // tile, or one well in front of the other, looked past each other (2026-11-15: "still don't face each
        // other when chatter").
        if (g.job?.j === "talk" && g.job.until > 0 && !/^(gehen|laufen)/.test(clip)) {
          const o = this.gnomes.get(g.job.with);
          if (o) {
            const vx = o.root.position.x - p.x, vz = o.root.position.z - p.z;
            if (Math.hypot(vx, vz) > 0.1) face = Math.atan2(-vx, -vz);
          }
        }
        // A long walk (12 tiles or more: the engine's arc split) starts and stops with its gait's own steps
        // (walk_start, walk_stop: gehen_start/_end, laufen_schnell_start/_end, gehen_muede_start/_end).
        const ends = WALK_ENDS[clip];
        const from = this.walkFrom.get(`g${g.id}`);
        if (ends && from?.long) {
          if (g.path.length === 1 && g.stepLen - g.step <= 4) clip = ends[1];
          else if (performance.now() - from.t < 300) clip = ends[0];
        }
        // Between one walk and the next step or job a gnome stands for a tick or two: keep walking that way a moment
        // rather than turn to the camera and back (2026-11-08: a one-frame glance at the camera after every walk).
        const now = performance.now();
        if (t.dir) a.walked = now;
        else if (clip === "idle" && a.walked !== undefined && now - a.walked < 250) (clip = a.playing), (face = a.root.rotation.y);
        let once = clip === "sterben" || /^schlafen_bett_._(start|end)$|^(hinsetzen|aufstehen)_stuhl$|^trinken_start$|^zeigen_(links|rechts)$|^tablett_servieren_[abc]$/.test(clip);
        if (clip === "idle") {
          // set_idle_anim and sparetime_activities (z_procs.tcl, z_spare_main.tcl): a standing pose held a few
          // seconds, now and then a one-off fidget (scratching, a sigh, a cough, wiping the nose, peering about...).
          if (!a.fidget || now > a.fidget.until) {
            const pick = pickIdle(a.clips);
            const dur = (a.clips.get(pick)?.getClip().duration ?? 2) / ENGINE_SPEED;
            const stand = pick.startsWith("stand_anim");
            a.fidget = { clip: pick, until: now + (stand ? (3 + Math.random() * 4) * 1000 : dur * 1000), once: !stand };
            // The same fidget again: from its start, not held on its last frame.
            if (pick === a.playing) a.playing = "";
          }
          clip = a.fidget.clip;
          once = a.fidget.once;
        } else a.fidget = undefined;
        this.play(a, clip, once, clip === look.clip ? look.from : undefined);
        this.stone(a.root, !!g.trapped && g.trapped.how === "petrify" && trapPhase("Zwerg", g.trapped) === "hold");
        // Turning: quickly, the short way round.
        let r = face - a.root.rotation.y;
        r = Math.atan2(Math.sin(r), Math.cos(r));
        a.root.rotation.y += r * Math.min(1, dt * 12);
        // What it carries rides in its inventory, not in its hands (the owner 11-08 14:16 for boxes, 19:10 for everything).
        this.carry(a, null);
      }
    if (s)
      for (const c of s.creatures) {
        const a = this.creatures.get(c.id);
        if (!a || this.cast.has(`c${c.id}`)) continue;
        if (c.kind === "Fenris") {
          this.fenrisFrame(s, c, a, dt);
          continue;
        }
        if (c.fly) {
          this.flyerFrame(s, c, a, dt);
          continue;
        }
        const t = this.creatureSpot(s, c, a.root.position);
        const p = a.root.position;
        this.glide(p, t, dt);
        // (At its template's depth where it keeps one, the dragons: the mother deep in her cave.)
        this.depth(p, c.z !== undefined ? slabZ(c.z) : Z.creature, dt);
        // A hamster keeps the gait it set off with to the end of its way (a long way run, a short one hopped).
        // Under a cutscene the game stands still, and so does an animal caught mid-way: it stands, as the gnomes the
        // sequencer parks, instead of running on the spot (2026-11-22: "hamster in the back stuck in running anim").
        if (this.cutscene) t.dir = null;
        if (!t.dir) a.root.userData.far = undefined;
        else a.root.userData.far ??= c.path.length > 4;
        const look = this.creatureClip(c, t.dir, s);
        const face = look.keep ? a.root.rotation.y : look.face;
        let clip = look.clip;
        if (c.kind === "Hamster" && t.dir && (clip === "laufen_loop" || clip === "hoppeln_loop")) clip = a.root.userData.far || c.gait === "run" ? "laufen_loop" : "hoppeln_loop";
        if (c.kind === "Alienpflanze") this.plantClip(a, !!c.plant?.open, !!c.plant?.pulses);
        else if (c.kind === "Fresspflanze") {
          // (Shut, it moves only while it turns: pflanzen.tcl rotate_to plays zu_loop as a loop, rotate_stop holds it.)
          const aim = c.fress?.aim ?? 0;
          const turns = a.root.userData.aim !== undefined && a.root.userData.aim !== aim;
          a.root.userData.aim = aim;
          if (turns) a.root.userData.turned = performance.now();
          this.plantClip(a, !!c.fress?.open, performance.now() - ((a.root.userData.turned as number | undefined) ?? -1e9) < 400);
        } else this.play(a, clip, clip === "getroffen" || clip === "vorne_mitte_get_leicht" || clip === "mitte_get_leicht", clip === look.clip ? look.from : undefined);
        this.stone(a.root, c.trapped?.how === "petrify" && trapPhase(c.kind, c.trapped) === "hold");
        if (c.kind === "Troll") this.trollArms(a, c);
        let r = face - a.root.rotation.y;
        r = Math.atan2(Math.sin(r), Math.cos(r));
        a.root.rotation.y += r * Math.min(1, dt * 12);
      }
    this.lightning(s ?? null);
    const now = performance.now();
    for (const a of this.creatures.values()) {
      const to = a.root.userData.fallTo as number | undefined;
      if (a.gone && to !== undefined) a.root.position.y = Math.max(to, a.root.position.y - 8 * dt);
    }
    for (const [id, a] of this.creatures) {
      if (!a.gone) continue;
      const lie = (a.root.userData.deadFor as number | undefined) ?? 2500;
      const t = (now - a.gone - lie) / 500;
      if (t >= 1) {
        this.scene.remove(a.root), this.creatures.delete(id);
        continue;
      }
      if (t > 0) {
        // Its own copies of its materials, made see-through once.
        if (!a.root.userData.fading) {
          a.root.userData.fading = true;
          a.root.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            m.material = Array.isArray(m.material) ? m.material.map((x) => Object.assign(x.clone(), { transparent: true })) : Object.assign(m.material.clone(), { transparent: true });
          });
        }
        a.root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) for (const x of Array.isArray(m.material) ? m.material : [m.material]) x.opacity = 1 - t;
        });
      }
    }
    for (const a of this.gnomes.values()) a.mixer?.update(dt);
    // (An actor of a cutscene holds only what the scene hands it, sq_actor's link_obj: the clip and the job it had
    // don't put a tool in its hand; The owner 2026-11-15: "in original opening cutscene no tools in hand".)
    if (s) for (const g of s.gnomes) {
      const a = this.gnomes.get(g.id);
      // (Trapped, its tools hidden: zwerg.tcl state trapped hide_tools.)
      if (a?.head && !g.baby) this.wearHat(g, a.head), this.holdTool(g.hp > 0 && !g.sleeping ? a.playing : "", a.head, g.trapped ? "" : this.handProp.has(a) ? this.handProp.get(a) : this.cast.has(`g${g.id}`) ? (CLIP_PROPS.find(([re]) => re.test(a.playing))?.[1] ?? "") : this.drinkInHand(g, a.playing) ?? (g.job?.j === "make" && !g.job.step && g.busy && !g.path.length ? this.workTool.get(g.id) : g.weapon && g.hp > 0 && this.handModel(g.weapon) ? this.handModel(g.weapon) : this.toolOnTheWay(g, a.playing))), this.wearBasket(a.head, wearsPannier(g.inv) ? pannierOf(g.inv)!.model : null), this.holdShield(a.head, g.trapped ? null : g.job?.j === "make" && !g.job.step && g.busy && !g.path.length && this.workShield.get(g.id) ? this.workShield.get(g.id)! : g.shield && g.hp > 0 ? (this.handModel(g.shield) ?? null) : null);
      if (a && !g.baby) this.drillBeam(s, g, a);
    }
    for (const a of this.things.values()) a.mixer?.update(dt);
    if (this.scenery) stepFlyers(this.scenery.props, dt, s ? (x, y) => this.waterTop(s, x, y) : undefined);
    // The rings' own sources (view/sources.ts RING_SOURCES; The owner 2026-11-13 "in original they are literally smoking",
    // 11-21 "one of the rings is still not smoking": only the air ring's was drawn), from the middle of the ring as
    // it is drawn, never more alive than the script's most.
    this.ringPuff += dt;
    if (this.ringPuff > 1 / 12) {
      this.ringPuff = 0;
      for (const a of this.things.values()) {
        const so = a.kind ? RING_SOURCES[a.kind] : undefined;
        if (!so || !a.root.visible || a.root.parent !== this.scene) continue;
        const u = a.root.userData as { ringOwed?: number };
        u.ringOwed = (u.ringOwed ?? 0) + this.particles.rate(so.type, so.rate, so.most);
        const n = Math.floor(u.ringOwed);
        if (n < 1) continue;
        u.ringOwed -= n;
        const box = new THREE.Box3().setFromObject(a.root);
        this.particles.burst(so.type, box.isEmpty() ? a.root.position.clone().add(new THREE.Vector3(0, 0.15, 0)) : box.getCenter(new THREE.Vector3()), so.dir, n, undefined, 1, so.most);
      }
      // A sleeper's "Z" (particle 4 from the head's link, at most two alive: the type's own gate lets one out in fifty
      // particle frames), and one a script set snoring out of play (Gnome.out.snore: the tournament's parked two), not
      // while a scene has it (sequencer.tcl: set_particlesource $actor 1 0 as it is cast).
      if (s)
        for (const g of s.gnomes) {
          if (!(g.sleeping || (g.out?.snore && !this.cast.has(`g${g.id}`))) || g.hp <= 0 || Math.random() >= 0.02) continue;
          const a = this.gnomes.get(g.id);
          if (!a?.root.visible || !a.head) continue;
          this.particles.burst(4, a.head.model.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.15, 0)), [0, 0, 0], 1);
        }
      // A worker afire in its fire accident, then smoking (workplan.ts `burn`, sources.ts BURNING): its own sources,
      // born all over its body as it beats the flames out.
      if (s)
        for (const g of s.gnomes) {
          const j = g.job;
          if (j?.j !== "make" || !g.busy || g.path.length) continue;
          const b = s.buildings.find((x) => x.id === j.building);
          const burn = b?.order && b.work > 0 ? this.workMove(b)?.move.burn : undefined;
          const a = burn && this.gnomes.get(g.id);
          if (!burn || !a || !a.root.visible) continue;
          const so = BURNING[burn];
          const u = a.root.userData as { burnOwed?: number };
          u.burnOwed = (u.burnOwed ?? 0) + this.particles.rate(so.type, so.rate, so.most);
          const n = Math.floor(u.burnOwed);
          if (n < 1) continue;
          u.burnOwed -= n;
          const from = this.bodyPoints(a, n, -1);
          this.particles.burst(so.type, a.root.position.clone(), [0, 0, 0], n, undefined, 1, so.most, { id: `g${g.id}:${so.slot}`, ...(from.length ? { from } : {}) });
        }
      // A sleeping troll's the same (t_procs.tcl particle_z: on while it sleeps on the floor or in its bunk).
      if (s)
        for (const c of s.creatures) {
          if ((c.occ !== "sleep" && c.occ !== "sleepbed") || (c.rising !== undefined && c.rising > s.tick) || c.hp <= 0 || Math.random() >= 0.02) continue;
          const a = this.creatures.get(c.id);
          if (a?.root.visible) this.particles.burst(4, a.root.position.clone().add(new THREE.Vector3(0, 0.6, 0)), [0, 0, 0], 1);
        }
    }
    // A damaged building burns at its damage dummies (genericprod.tcl show_damage: `change_particlesource this <15 - i>
    // 0 {0 0 0} {0 0 0} 32 1 0 <dummy>`: the fire ball, particle 0, one every particle frame, at most 32 alive each).
    this.firePuff += dt;
    if (this.firePuff > 1 / 12) {
      this.firePuff = 0;
      for (const [id, a] of this.things) {
        // A workshop's own sources (view/sources.ts, by the script's slot): on as its state has them (sourceState), a
        // fired one once; at most `most` alive, `rate` a particle frame (the engine's own cap: Particles.rate).
        const st = a.root.userData.sources as SourceState | undefined;
        const table = st && a.root.visible ? SOURCES[a.kind as BuildingKind] : undefined;
        if (st && (!table || Math.abs(a.root.position.x - this.look.x) >= 30 || Math.abs(a.root.position.y - this.look.y) >= 30)) st.fire.length = 0;
        else if (table && st) {
          const owed = ((a.root.userData.owed as Record<number, number> | undefined) ??= {});
          const p = a.root.position;
          const fired = st.fire.splice(0);
          for (const [key, base] of Object.entries(table)) {
            const k = Number(key);
            // (A scene's switch over its own, a scene's set-up or freeing instead of it: sceneSources.)
            const sc = this.sceneSources.get(`b${id}:${k}`);
            const { on: own, so } = sourceNow(base, k, st);
            const on = sc?.src === undefined && (sc?.on ?? own);
            const once = sc?.src === undefined && fired.includes(k);
            if (!on) owed[k] = 0;
            if (!on && !once) continue;
            const r = this.particles.rate(so.type, so.rate, so.most);
            let n = once ? Math.max(1, Math.floor(r)) : 0;
            if (on) {
              owed[k] = (owed[k] ?? 0) + r;
              const m = Math.floor(owed[k]);
              owed[k] -= m;
              n += m;
            }
            if (n < 1) continue;
            const [lx, ly, lz] = so.link ?? [0, 0, 0];
            // The link in the model's units (its z mirrored as the actor's), the script's offset in tiles (y down, the
            // depth drawn at half as every offset's: the dust and chips flew from a quarter tile too far forward); what
            // falls lies on the workshop's floor (the ground family).
            const at = new THREE.Vector3(p.x + lx * MODEL_SCALE + so.off[0], p.y + ly * MODEL_SCALE - so.off[1], p.z - lz * MODEL_SCALE + so.off[2] * 0.5);
            this.particles.burst(so.type, at, so.dir, n, GROUND_TYPES.has(so.type) ? p.y : undefined, 1, so.most, so.radius ? { kill: so.radius * so.radius } : {});
          }
        }
        const fires = a.root.userData.fires as [number, number, number][] | undefined;
        if (!fires?.length || !a.root.visible) continue;
        for (const [x, y, z] of fires) this.particles.burst(0, new THREE.Vector3(a.root.position.x + x * MODEL_SCALE, a.root.position.y + y * MODEL_SCALE, a.root.position.z - z * MODEL_SCALE), [0, 0, 0], 1);
      }
      // A lava world flamethrower while it burns (FlammenwerferK: `change_particlesource this 0 0 {0 0 0} {∓0.15 0.02 0}
      // 64 2 2`, the fire ball blown to its side), and a gnome alight (z_methods.tcl burn: `change_particlesource this 4
      // 27 {0 0 0} {0 0 0} 256 16`, the fire's puffs on it, as long as it burns).
      if (s) {
        for (const f of s.story.lava?.flamers ?? []) {
          if (!f.lit || !this.sees(Math.max(0, Math.floor(f.y - 0.01)) * s.w + Math.max(0, Math.floor(f.x)))) continue;
          this.particles.burst(0, new THREE.Vector3(this.ox + f.x, -(this.oy + f.y), slabZ(f.z)), [0.15 * f.dir, 0.02, 0], 2, undefined, 1, 64);
        }
        for (const g of s.gnomes) {
          if (g.burning === undefined || g.hp <= 0) continue;
          const a = this.gnomes.get(g.id);
          if (a?.root.visible) this.particles.burst(27, a.root.position.clone().add(new THREE.Vector3(0, 0.5, 0)), [0, 0, 0], Math.max(1, Math.floor(this.particles.rate(27, 16, 256))), undefined, 1, 256);
        }
        // A dragon's fire (drache.tcl burnstart: `change_particlesource this 0 27 {0 0 0} [getfdir] 511 16 0 3`, the
        // fire ball from its mouth's link 3 toward where its foe stood, a 32nd of the way a particle frame; from a
        // tenth of a second into its breath's loop to its end, burnend).
        // The dragon baby's (drachenb.tcl burn_sd: `change_particlesource this 0 28 {0 0 0} [getfdir] 511 8 0 4`, from its
        // mouth's link 4 toward the stone or mushroom, from burnstart to evt_burnstop), and the thing burning its last
        // second (affect_enemies: `change_particlesource $enemy 4 27 {0 0 0} {0 0 0} 256 16`).
        for (const c of s.creatures) {
          const b = c.breath;
          if (c.kind !== "Drachenbaby" || b?.end === undefined || b.x === undefined || b.y === undefined) continue;
          const a = this.creatures.get(c.id);
          // (The thing lies where the baby walks, at its depth.)
          const at = new THREE.Vector3(this.ox + b.x, -(this.oy + b.y) + 0.2, a?.root.position.z ?? 0);
          if (b.burnt) {
            if (this.sees(Math.floor(b.y) * s.w + Math.floor(b.x))) this.particles.burst(27, at, [0, 0, 0], Math.max(1, Math.floor(this.particles.rate(27, 16, 256))), undefined, 1, 256);
            continue;
          }
          if (!a?.root.visible || s.tick < (b.from ?? 0)) continue;
          const mouth = this.linkAt(a, "4") ?? a.root.position.clone().add(new THREE.Vector3(0, 0.4, 0));
          const dir: [number, number, number] = [(at.x - mouth.x) / 32, (at.y - mouth.y) / 32, 0];
          this.particles.burst(28, mouth, dir, Math.max(1, Math.floor(this.particles.rate(28, 8, 511))), undefined, 1, 511);
        }
        for (const c of s.creatures) {
          const b = c.breath;
          if (c.kind !== "Drache" || b?.end === undefined || b.x === undefined || b.y === undefined || !c.act || s.tick < c.act.t + 1 || s.tick >= b.end) continue;
          const a = this.creatures.get(c.id);
          if (!a?.root.visible) continue;
          const mouth = this.linkAt(a, "3") ?? a.root.position.clone().add(new THREE.Vector3(0, 1.5, 0));
          const dir: [number, number, number] = [(b.x - (mouth.x - this.ox)) / 32, (b.y - (-mouth.y - this.oy)) / 32, 0];
          this.particles.burst(27, mouth, dir, Math.max(1, Math.floor(this.particles.rate(27, 16, 511))), undefined, 1, 511);
        }
      }
    }
    // The scenes' particle sources (castSource), a particle frame at a time.
    this.scenePuff += dt;
    if (this.scenePuff > 1 / 12) {
      this.scenePuff = 0;
      this.sceneParticles();
    }
    for (const a of this.creatures.values()) a.mixer?.update(dt);
    if (s) this.holdOn(s);
    for (const a of this.switchActors.values()) a.mixer?.update(dt);
    for (const a of this.lavaActors.values()) a.mixer?.update(dt);
    this.stepLore(s, dt);
    this.stepCtf(s, dt);
    for (const a of this.pistons) a.mixer?.update(dt);
    for (const a of this.crystalActors.values()) a.mixer?.update(dt);
    for (const a of this.props.values()) a.mixer?.update(dt);
    this.elf?.mixer?.update(dt);
    {
      const t = performance.now() / 1000;
      for (const f of this.fairies) {
        const u = f.userData as { x: number; y: number; z: number; phase: number; dir: number };
        const a = t * 0.9 * u.dir + u.phase;
        f.position.set(this.ox + u.x + Math.cos(a) * 0.9, -(this.oy + u.y) + 0.6 + Math.sin(a * 1.3) * 0.4, u.z + Math.sin(a) * 0.4);
        f.visible = !!s && this.sees(Math.max(0, Math.min(s.tiles.length - 1, Math.floor(u.y) * s.w + Math.floor(u.x))));
      }
    }
    for (const g of this.barrels.values()) (g.userData.actor as Actor | undefined)?.mixer?.update(dt);
    for (const a of this.people.values()) a.mixer?.update(dt);
    this.restPeople();
    this.placeHalos();
    this.placeWork();
    this.placeSigns();
    if (s && !this.cutscene) this.watch(s, dt);
    const secs = performance.now() / 1000;
    // The torches' flames: the original's own particles (emitter.tcl Misc_Light: `class_particle 2 {0 -0.1 0.2}
    // {0 0 0} 32 1`, one warm ember a frame from the torch's head, each living 32 frames and rising), not a still
    // glow (2026-11-13 16:33: "torches are less flamey than in original"). Only those near the picture's middle.
    this.torchPuff += dt;
    const emit = this.torchPuff >= 1 / TORCH_FLAME.fps;
    if (emit) this.torchPuff = Math.min(this.torchPuff - 1 / TORCH_FLAME.fps, 1 / TORCH_FLAME.fps);
    for (const [t, root] of this.torches) {
      const k = 0.85 + 0.15 * Math.sin(secs * 13 + t) * Math.sin(secs * 7.3 + t * 0.7);
      (root.userData.glow as THREE.Sprite).material.opacity = 0.38 + 0.1 * k;
      if (!emit || !root.visible || Math.abs(root.position.x - this.look.x) > TORCH_FLAME.near || Math.abs(root.position.y - this.look.y) > TORCH_FLAME.near) continue;
      this.particles.burst(2, new THREE.Vector3(root.position.x, root.position.y + TORCH_FLAME.up, root.position.z + TORCH_FLAME.front), [0, 0, 0], 1, undefined, TORCH_FLAME.tight);
    }
    // The scenery's own flames (view/sources.ts SCENERY_SOURCES: the trolls' fire bowls and hanging lights), as the
    // torches': only those near the picture's middle.
    const sprops = this.scenery?.props;
    if (sprops && sprops.children.length !== this.sceneFlamesOf) {
      this.sceneFlamesOf = sprops.children.length;
      this.sceneFlames = sprops.children.filter((o) => SCENERY_SOURCES[o.userData.db as string]);
    }
    if (emit) {
      const at = new THREE.Vector3();
      for (const o of this.sceneFlames) {
        if (!o.visible || !o.parent?.visible) continue;
        o.getWorldPosition(at);
        if (Math.abs(at.x - this.look.x) > TORCH_FLAME.near || Math.abs(at.y - this.look.y) > TORCH_FLAME.near) continue;
        const so = SCENERY_SOURCES[o.userData.db as string];
        const owed = ((o.userData.flameOwed as number | undefined) ?? 0) + this.particles.rate(so.type, so.rate, so.most);
        const n = Math.floor(owed);
        o.userData.flameOwed = owed - n;
        if (n > 0) this.particles.burst(so.type, new THREE.Vector3(at.x + so.off[0], at.y - so.off[1], at.z + so.off[2] * 0.5), [0, 0, 0], n, undefined, 1, so.most);
      }
    }
    // An alien plant sprays (pflanzen.tcl set_particle_strength: eight sources of particle 18 round its head, one
    // spark a frame each, flying out and down).
    if (emit && s) for (const c of s.creatures) {
      if (c.kind !== "Alienpflanze" || !c.plant?.firing) continue;
      const a = this.creatures.get(c.id);
      if (!a?.root.visible) continue;
      for (const [x, z, dx, dz] of PLANT_SPRAY) this.particles.burst(18, new THREE.Vector3(a.root.position.x + x, a.root.position.y + 0.6, a.root.position.z - z), [dx, 0.2, -dz], 1, a.root.position.y);
    }
    // A spitting plant spits (pflanzen.tcl find_victims: create_particlesource 15 at its foot + {0 -0.5 0}, the glob's
    // way by the distance, four of them), once for each spit of the rules.
    // (A source of the original runs a second, four globs a frame: Particles.stream; it was one burst of four,
    // which landed at once and could hardly be seen, the owner 2026-11-15 "shooting plant missing particle effects".)
    // Hurt, it bleeds its sap (check_damage: source 0 of type 27, more the harder the blow; under 0.6 of its life a
    // steady trickle, source 1).
    if (s) for (const c of s.creatures) {
      if (c.kind !== "Fresspflanze") continue;
      const a = this.creatures.get(c.id);
      if (!a?.root.visible) continue;
      const at = (up: number) => new THREE.Vector3(a.root.position.x, a.root.position.y + up, a.root.position.z);
      if (c.fress?.spat !== undefined && c.fress.dir && a.root.userData.spat !== c.fress.spat) {
        a.root.userData.spat = c.fress.spat;
        this.particles.stream(15, at(0.5), c.fress.dir, 4, 1, a.root.position.y);
      }
      const had = a.root.userData.hp as number | undefined;
      a.root.userData.hp = c.hp;
      if (had !== undefined && c.hp < had - 0.001) this.particles.stream(27, at(0.6), [0, -0.04, 0], Math.min(6, 2 << Math.floor(Math.min(had - c.hp, 0.2) * 40)), 0.5, a.root.position.y);
      const now = performance.now();
      if (c.hp > 0 && c.hp < 0.6 && now > ((a.root.userData.drip as number | undefined) ?? 0)) {
        a.root.userData.drip = now + 1000;
        this.particles.stream(27, at(0.6), [0, -0.02, 0], Math.min(3, Math.max(1, (2 << Math.floor(6 - c.hp * 10)) >> 3)), 0.3, a.root.position.y);
      }
    }
    // The sulphur sources fume (emitter.tcl Misc_SchwefelSrc_a/b/c: `class_particle 9 {0 0 0} {0 0 0} <8 10 50>
    // <2 1 2>`: at most that many puffs alive, each 111 frames old, so a new one as often as one dies). Only those
    // seen and near the picture's middle.
    if (emit && s?.story.vents) for (const v of s.story.vents) {
      const x = this.ox + v.x - s.level.x0, y = -(this.oy + v.y - s.level.y0);
      if (Math.abs(x - this.look.x) > TORCH_FLAME.near || Math.abs(y - this.look.y) > TORCH_FLAME.near) continue;
      if (Math.random() >= VENT[v.k] / 111 || !this.sees(Math.max(0, Math.min(s.tiles.length - 1, Math.floor(v.y - s.level.y0 - 0.01) * s.w + Math.floor(v.x - s.level.x0))))) continue;
      this.particles.burst(9, new THREE.Vector3(x, y, v.z * 0.5 + 7), [0, 0, 0], 1);
    }
    this.marks.at(s?.tick ?? 0);
    this.brush.at(s?.tick ?? 0);
    this.render();
  }

  /** The first frame builds every chunk in view at once; later ones a few a frame. */
  private terrainBuilt = false;

  /**
   * The flip actors' weights now: each one's scheduled actions with any weight (a clip fading out and the one fading
   * in, a held last frame) put their two frames in, as the mixer did from the weights tracks.
   */
  private stepFlips() {
    for (const fa of this.flipActors) {
      let top: THREE.Object3D = fa.top;
      while (top.parent) top = top.parent;
      if (top !== this.scene) {
        this.flipActors.delete(fa);
        continue;
      }
      if (!fa.top.visible) continue;
      if (fa.touched.length) {
        for (const m of fa.meshes) {
          const w = m.morphTargetInfluences!;
          for (const i of fa.touched) w[i] = 0;
        }
        fa.touched.length = 0;
      }
      for (const { act, flip, meshes } of fa.acts) {
        if (!act.enabled || !act.isScheduled()) continue;
        const weight = act.getEffectiveWeight();
        if (weight > 0) flipPose(meshes, flip, act.time, weight, fa.touched);
      }
    }
  }

  /** The CPU-morphed meshes' positions from their influences now (only those shown, only when they changed). */
  private morphOnCpu() {
    for (const [m, c] of this.cpuMorphed) {
      let top: THREE.Object3D = m;
      let shown = true;
      while (top.parent) (shown &&= top.visible), (top = top.parent);
      if (top !== this.scene) {
        this.cpuMorphed.delete(m);
        continue;
      }
      if (!shown) continue;
      const infl = m.morphTargetInfluences!;
      let key = "";
      for (let j = 0; j < infl.length; j++) if (infl[j]) key += `${j}:${infl[j]},`;
      if (key === c.key) continue;
      c.key = key;
      const pos = m.geometry.attributes.position as THREE.BufferAttribute;
      const out = pos.array as Float32Array;
      let sum = 0;
      for (let j = 0; j < infl.length; j++) sum += infl[j];
      const k = c.relative ? 1 : 1 - sum;
      for (let i = 0; i < out.length; i++) out[i] = c.base[i] * k;
      for (let j = 0; j < infl.length; j++) {
        const w = infl[j];
        if (!w) continue;
        if (c.packed) {
          const { data, size } = c.packed;
          const ws = w * c.packed.scale;
          for (let i = 0, at = j * size; i < out.length; i++) out[i] += data[at + i]! * ws;
          continue;
        }
        const t = c.targets![j].array;
        for (let i = 0; i < out.length; i++) out[i] += t[i] * w;
      }
      pos.needsUpdate = true;
      const nrm = m.geometry.attributes.normal as THREE.BufferAttribute | undefined;
      if (c.frames && c.nbase && nrm) {
        // The frames' own normals by the same weights (absolute: what the weights leave is the base's).
        const n = nrm.array as Float32Array;
        const { sphere, idx, count } = c.frames;
        const rest = Math.max(0, 1 - sum);
        for (let i = 0; i < n.length; i++) n[i] = c.nbase[i] * rest;
        for (let j = 0; j < infl.length; j++) {
          const w = infl[j];
          if (!w) continue;
          for (let i = 0, o = j * count; i < count; i++) {
            const q = idx[o + i] * 3;
            n[i * 3] += sphere[q] * w;
            n[i * 3 + 1] += sphere[q + 1] * w;
            n[i * 3 + 2] += sphere[q + 2] * w;
          }
        }
        nrm.needsUpdate = true;
      } else if (c.smooth && nrm) (smoothNormals(c.smooth, out, nrm.array as Float32Array), (nrm.needsUpdate = true));
    }
  }

  /** The picture's last passes (the glow, the tint, the gamma); none where the device can't. */
  private post: Post | null = (() => {
    try {
      return new Post();
    } catch {
      return null;
    }
  })();

  /** The sky's colour when no horizon zone holds the camera (the constructor's, or the stand-in level's). */
  private plainSky: THREE.Color | null = null;
  private zoneNow: HorizonZone | null = null;
  /**
   * The horizon zone at the camera's focus (world tiles, y down): its colour behind everything (the frame's clear,
   * The engine) and in the scenery behind the deepest floor (LIGHT.zone); out of every zone, the sky as before.
   */
  private horizon(x: number, y: number) {
    const z = this.scenery?.zones.length ? horizonAt(this.scenery.zones, x, y) : null;
    if (z === this.zoneNow) return;
    this.zoneNow = z;
    if (z) {
      if (!this.plainSky && this.scene.background instanceof THREE.Color) this.plainSky = this.scene.background.clone();
      this.scene.background = new THREE.Color().setRGB(z.rgb[0], z.rgb[1], z.rgb[2], THREE.SRGBColorSpace);
      LIGHT.zone.value.set(z.rgb[0], z.rgb[1], z.rgb[2], z.depth);
    } else {
      if (this.plainSky) this.scene.background = this.plainSky;
      LIGHT.zone.value.set(0, 0, 0, 0);
    }
  }

  render() {
    this.stepFlips();
    this.morphOnCpu();
    this.shadows.update(this.castersNow(), this.lamps);
    const s = this.s;
    if (s) {
      // Not further off the map than its edge.
      this.look.x = Math.max(this.ox, Math.min(this.ox + s.w, this.look.x));
      // Past a gate the view begins 16 rows above its marker (story.tcl check_uebergang: `set_view_begin py - 16`, the
      // map's offset being py - 32; The engine keeps the look-at's y at or below it, engine-re.md "Camera top limit").
      const off = s.growth?.off;
      const top = off ? -(this.oy + off + 16 - s.level.y0) : -this.oy + 2;
      this.look.y = Math.max(-(this.oy + s.h), Math.min(top, this.look.y));
    }
    const z0 = JungleScene.AT_DEPTH;
    const [vx, vy] = this.vibeNow();
    // (The lessons' framing on an upright screen moves the picture only: frameLessons.)
    const x = this.look.x + vx + this.fit.dx;
    const y = this.look.y + vy;
    const dist = this.look.dist * LENS * this.stepBack(this.camera.aspect) * this.fit.k;
    this.fitSeen = [this.look.x, this.look.y, this.look.dist, this.look.yaw, this.look.pitch];
    // Round the spot by the view angle: up by the pitch, then round by the yaw.
    const { yaw, pitch } = this.look;
    const up = JungleScene.TILT + pitch;
    this.camera.position.set(x + dist * Math.cos(up) * Math.sin(yaw), y + dist * Math.sin(up), z0 + dist * Math.cos(up) * Math.cos(yaw));
    this.camera.lookAt(x, y, z0);
    this.camera.updateMatrixWorld();
    // The terrain's chunks in view built (a few a frame; the whole map's width is far more than a screen).
    const half = dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) + 6;
    if (this.terrain) {
      this.terrain.ensure(x, y, half * Math.max(1, this.camera.aspect) + 6, half + 6, this.terrainBuilt ? 3 : 64);
      this.terrainBuilt = true;
    }
    this.panorama?.update(this.camera, this.look);
    this.horizon(x, -y);
    // Into the scene's own picture, for the last passes (post.ts); its plain background as the screen would take it.
    const post = this.post;
    const sky = this.scene.background;
    if (post) {
      post.begin(this.renderer);
      if (sky instanceof THREE.Color) this.scene.background = sky.clone().convertLinearToSRGB();
    }
    if (this.panorama?.visible) {
      // The backdrop first, the scene over it (its own background would paint the backdrop over).
      const bg = this.scene.background;
      this.scene.background = null;
      this.renderer.autoClear = false;
      this.renderer.clear();
      this.renderer.render(this.panorama.backdrop, this.camera);
      this.renderer.render(this.scene, this.camera);
      this.renderer.autoClear = true;
      this.scene.background = bg;
    } else this.renderer.render(this.scene, this.camera);
    // The aura over everything (additive, no depth).
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    if (this.auraColors.size && this.buildAura(size.x, size.y)) {
      this.renderer.autoClear = false;
      this.renderer.render(this.aura.scene, this.aura.camera);
      this.renderer.autoClear = true;
    }
    if (post) {
      this.scene.background = sky;
      post.end(this.renderer);
    }
  }

  /**
   * The rules' tile under a point of the canvas (fractions 0..1 of its size), as x, y; null off the map: the rock the
   * ray meets first (its front face or the top of a floor, a little way into it), else where it crosses `z`.
   */
  tileAt(fx: number, fy: number, z = Z.face): [number, number] | null {
    if (!this.s) return null;
    this.ray.setFromCamera(new THREE.Vector2(fx * 2 - 1, 1 - fy * 2), this.camera);
    const rock = this.terrain?.group ?? this.boxes;
    const hit = rock ? this.ray.intersectObject(rock, true)[0] : undefined;
    const p = hit ? hit.point.clone().addScaledVector(this.ray.ray.direction, 0.05) : this.pointAt(fx, fy, z);
    if (!p) return null;
    const x = Math.floor(p.x - this.ox);
    const y = Math.floor(-p.y - this.oy);
    return x >= 0 && y >= 0 && x < this.s.w && y < this.s.h ? [x, y] : null;
  }

  /**
   * The depth under a point of the canvas, in the original's slabs (0 the deepest back wall, 15 the front): where the
   * pointer's ray enters the rock, as the original's placement cursor (engine-re.md "Placing a building from its
   * box" §1); null without the level's own rock.
   */
  slabAt(fx: number, fy: number): number | null {
    if (!this.terrain) return null;
    this.ray.setFromCamera(new THREE.Vector2(fx * 2 - 1, 1 - fy * 2), this.camera);
    const hit = this.ray.intersectObject(this.terrain.group, true)[0];
    return hit ? Math.round((hit.point.z - 7) / 0.5) : null;
  }

  /**
   * The open tile in front of the rock under a point of the canvas: the tile over a floor the pointer is on, however
   * far back or forward on it (the gnomes' plane alone gave the row below for the floor's front half); null without
   * the level's own rock or off it.
   */
  spotAt(fx: number, fy: number): [number, number] | null {
    if (!this.terrain || !this.s) return null;
    this.ray.setFromCamera(new THREE.Vector2(fx * 2 - 1, 1 - fy * 2), this.camera);
    const hit = this.ray.intersectObject(this.terrain.group, true)[0];
    if (!hit) return null;
    const p = hit.point.clone().addScaledVector(this.ray.ray.direction, -0.05);
    const x = Math.floor(p.x - this.ox);
    const y = Math.floor(-p.y - this.oy);
    return x >= 0 && y >= 0 && x < this.s.w && y < this.s.h ? [x, y] : null;
  }

  /** Where a ladder standing at world x, y with this span lies flat on its shaft's back wall (world z), or null. */
  private ladderFlush(x: number, y: number, span: number): number | null {
    const backs: number[] = [];
    for (let dy = 0.3, top = Math.max(1, span) - 0.3; dy <= top; dy += 0.125) {
      const at = this.terrain?.backAt(x, y + dy) ?? null;
      if (at != null) backs.push(at);
    }
    backs.sort((u, v) => u - v);
    return backs.length ? Math.min(Z.face - 0.3, backs[backs.length >> 1]! + 0.03) : null;
  }

  /** The back wall's depth in slabs behind a building's box standing on tile row `y` with its middle at `cx`. */
  backSlab(cx: number, y: number, half: number): number | null {
    if (!this.terrain) return null;
    let back: number | null = null;
    for (const dx of [-0.7 * half, 0, 0.7 * half]) {
      const b = this.terrain.backAt(this.ox + cx + dx, -(this.oy + y + 0.5));
      if (b != null && (back == null || b > back)) back = b;
    }
    return back == null ? null : (back - 7) / 0.5;
  }

  /**
   * The depth of the floor under a point of the canvas, in slabs (0 the back wall, 15 the front): where a walk or a
   * thing put down is sent to, as the original's click picks a point of the ground. Null where the pointer isn't on a
   * floor's top (a wall, the open).
   */
  floorSlab(fx: number, fy: number): number | null {
    if (!this.terrain) return null;
    this.ray.setFromCamera(new THREE.Vector2(fx * 2 - 1, 1 - fy * 2), this.camera);
    const hit = this.ray.intersectObject(this.terrain.group, true)[0];
    if (!hit?.face) return null;
    const up = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    if (up.y < 0.5) return null;
    return Math.max(0, Math.min(15, Math.round((hit.point.z - 7) * 20) / 10));
  }

  /** The tile under a point where the gnomes stand (buildings, mushrooms, a building's place). */
  floorAt(fx: number, fy: number): [number, number] | null {
    const p = this.pointAt(fx, fy, Z.gnome);
    if (!p || !this.s) return null;
    const x = Math.floor(p.x - this.ox);
    const y = Math.floor(-p.y - this.oy);
    return x >= 0 && y >= 0 && x < this.s.w && y < this.s.h ? [x, y] : null;
  }

  /** The world point under a canvas point, on the gnomes' plane. */
  pointAt(fx: number, fy: number, z = Z.gnome): THREE.Vector3 | null {
    this.ray.setFromCamera(new THREE.Vector2(fx * 2 - 1, 1 - fy * 2), this.camera);
    const hit = new THREE.Vector3();
    return this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -z), hit) ? hit : null;
  }

  /** Whether a thing (a building, an item, a mushroom) has its model drawn. */
  drawn(id: number): boolean {
    return !!this.things.get(id)?.root.visible;
  }

  /**
   * Everything drawn under a canvas point, the likeliest first: the one hit test for every thing the pointer can mean
   * (gnomes, creatures, the story's people, lying things, buildings, mushrooms, barrels, boulders, switches, the
   * trolls' door). A thing is under the pointer where its glow envelope is (envelope: its drawn outline this frame and
   * the glow's band round it; a finger gets a few pixels more for a small thing); never a fixed distance from its
   * middle or a tile row, which made a box's or a building's catch far bigger than the thing (2026-11-16 "box
   * hitbox way to big", 11-17 "it can just be the square of the box", 11-19 "can be the size of glow envelope or model
   * itself"). Of several, the one in front wins, as the original's pick takes what is drawn under the mouse (its hover
   * is the drawn dummy, engine-re.md "Picking"; The owner 2026-11-21 "Shouldn't the thing in front win when two overlap"):
   * the nearest the pointer's ray meets drawn first; the ones it misses (the empty inside of an outline, a finger's
   * few pixels off) after them, the smaller first. A finger is wider than the mouse's pixel: a thing within its reach
   * at a quarter of the size of the one drawn under it comes first (a mace lying before the stonemason is the mace,
   * The owner 2026-11-17 "stonemason was capturing the taps"). Fog-hidden things are left out.
   */
  pickAt(s: State, fx: number, fy: number, finger: boolean): Picked[] {
    const W = this.renderer.domElement.clientWidth || 1;
    const H = this.renderer.domElement.clientHeight || 1;
    const px = fx * W;
    const py = (1 - fy) * H;
    const slop = finger ? 8 : 2;
    const out: Picked[] = [];
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    const test = (kind: Picked["kind"], id: number, root: THREE.Object3D | undefined, hat: THREE.Object3D | null = null, key = "") => {
      if (!root?.visible) return;
      // First the thing's box on the screen (measured now and then: cheap), then its outline.
      const u = root.userData as { box?: THREE.Box3; boxAt?: number };
      const now = performance.now();
      if (!u.box || now - (u.boxAt ?? 0) > 300) (u.box = new THREE.Box3().setFromObject(root)), (u.boxAt = now);
      if (u.box.isEmpty()) return;
      box.copy(u.box);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k < 8; k++) {
        v.set(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z).project(this.camera);
        const sx = ((v.x + 1) / 2) * W, sy = ((v.y + 1) / 2) * H;
        (x0 = Math.min(x0, sx)), (x1 = Math.max(x1, sx)), (y0 = Math.min(y0, sy)), (y1 = Math.max(y1, sy));
      }
      const reach = Math.max(slop, 14 * (H / 600));
      if (px < x0 - reach || px > x1 + reach || py < y0 - reach || py > y1 + reach) return;
      const env = this.envelope(root, W, H, hat);
      if (!env) return;
      const near = Math.max(env.band, slop);
      const d = hullDistance(env.hull, px, py);
      if (d > near) return;
      // How far from the eye: where the ray meets its drawn triangles, else its middle (cached box).
      this.ray.setFromCamera(new THREE.Vector2(fx * 2 - 1, 1 - fy * 2), this.camera);
      const hit = this.ray.intersectObject(root, true).find((h) => {
        if (!(h.object as THREE.Mesh).isMesh || /_prop\d+$/.test(h.object.name)) return false;
        for (let q: THREE.Object3D | null = h.object; q && q !== root; q = q.parent) if (!q.visible) return false;
        return true;
      });
      out.push({ kind, id, key, inside: d <= 0, area: hullArea(env.hull), depth: hit ? hit.distance : Infinity });
    };
    for (const g of s.gnomes) {
      const a = this.gnomes.get(g.id);
      if (a) test("gnome", g.id, a.root, a.head?.hat ?? null);
    }
    for (const c of s.creatures) {
      const a = this.creatures.get(c.id);
      if (a && !a.gone && this.sees(c.at)) test("creature", c.id, a.root);
    }
    for (const [key, a] of this.people) test("person", -1, a.root, a.head?.hat ?? null, key.split(":")[0]);
    for (const it of s.items) if (this.sees(it.at)) test("item", it.id, this.things.get(it.id)?.root);
    for (const b of s.buildings) test("building", b.id, this.things.get(b.id)?.root);
    for (const m of s.mushrooms) if (m.age > 0 && this.sees(m.at)) test("mushroom", m.id, this.things.get(m.id)?.root);
    for (const [id, g] of this.barrels) if (g.userData.state !== "auf") test("barrel", id, g);
    for (const [id, g] of this.boulders) test("boulder", id, g);
    // (A thing of the lava world a gnome works is drawn by syncLava, under its switch's key.)
    for (const w of s.switches ?? []) test("switch", w.id, (w.hall ? this.lavaActors.get(`sw${w.id}`) : this.switchActors.get(`s${w.id}`))?.root);
    // (The trolls' door to smash; a lava door to open by hand: Tuer_LavaK objaction.)
    for (const d of s.doors ?? []) if ((TROLL_DOORS.has(d.cls) && !d.broken) || d.cls === "Tuer_LavaK") test("door", d.id, this.switchActors.get(`d${d.id}`)?.root);
    // Drawn under the pointer: the nearest first; then the ones the ray misses (inside their outline, else only near),
    // the smaller first.
    out.sort((p, q) => p.depth - q.depth || Number(q.inside) - Number(p.inside) || p.area - q.area);
    // A finger is wider than a pixel: a thing much smaller than the one drawn under it, within the finger's reach,
    // is the one meant (the mace before the stonemason when the finger lands on the bench behind it).
    const front = out[0];
    if (finger && front && front.depth < Infinity) {
      const small = out.filter((p) => p.depth === Infinity && p.area * 4 < front.area).sort((p, q) => p.area - q.area);
      return [...small, ...out.filter((p) => !small.includes(p))];
    }
    return out;
  }

  /** What may sound this frame (view/sound.ts): every gnome and creature with its clip and where in it. */
  *soundThings(): Generator<Sounding> {
    const s = this.s;
    if (!s) return;
    const fog = this.fogOf(s);
    const sees = (t: number) => !fog || fog[t] > 0x78;
    for (const g of s.gnomes) {
      const a = this.gnomes.get(g.id);
      if (!a) continue;
      const act = a.clips.get(a.playing);
      // (A chat's clip sounds under its phrase's name, gnomeClip.)
      const say = a.root.userData.sayAs as string | undefined;
      const clip = say?.startsWith(`${a.playing}_`) && g.job?.j === "talk" ? say : a.playing;
      yield { key: `g${g.id}`, db: g.baby ? "baby" : g.female ? "frau" : "mann", clip, time: act?.time ?? 0, x: a.root.position.x, y: a.root.position.y, seen: sees(g.at) };
    }
    for (const c of s.creatures) {
      const a = this.creatures.get(c.id);
      if (!a) continue;
      const act = a.clips.get(a.playing);
      yield { key: `c${c.id}`, db: c.kind.toLowerCase(), clip: a.playing, time: act?.time ?? 0, x: a.root.position.x, y: a.root.position.y, seen: sees(c.at) };
    }
    // The buildings' own clips (feuerstelle.brennt: the fire's crackle) and the doors' (tuer_kaserne: open, shut).
    for (const b of s.buildings) {
      const a = this.things.get(b.id);
      if (!a?.playing) continue;
      yield { key: `b${b.id}`, db: a.root.userData.db as string, clip: a.playing, time: a.clips.get(a.playing)?.time ?? 0, x: a.root.position.x, y: a.root.position.y, seen: sees(b.y * s.w + b.x) };
    }
    for (const d of s.doors ?? []) {
      const a = this.switchActors.get(`d${d.id}`);
      if (!a?.playing) continue;
      yield { key: `d${d.id}`, db: a.root.userData.db as string, clip: a.playing, time: a.clips.get(a.playing)?.time ?? 0, x: a.root.position.x, y: a.root.position.y, seen: sees(d.at) };
    }
  }

  /** Where the sound is heard from: the camera's spot (world units) and its zoom (the original's 1..2.5). */
  listener(): { x: number; y: number; zoom: number } {
    return { x: this.look.x, y: this.look.y, zoom: (this.look.dist + 10) / 16 };
  }

  /** Where a little above any actor (gnome, creature, thing) is on the canvas, or null when it isn't drawn. */
  actorOnScreen(id: number): [number, number] | null {
    const a = this.actorOf(id);
    if (!a || !a.root.visible) return null;
    const v = a.root.getWorldPosition(new THREE.Vector3());
    v.y += this.gnomes.has(id) ? 1.6 : 0.9;
    v.project(this.camera);
    if (v.z > 1) return null;
    return [(v.x + 1) / 2, (1 - v.y) / 2];
  }

  /** Where a gnome's head is on the canvas (fractions of its size), or null when it isn't drawn. */
  headOnScreen(id: number): [number, number] | null {
    const a = this.gnomes.get(id);
    if (!a || !a.root.visible) return null;
    const v = a.root.position.clone();
    v.y += 1.45;
    v.project(this.camera);
    if (v.z > 1) return null;
    return [(v.x + 1) / 2, (1 - v.y) / 2];
  }

  /** Where a point of the rules' map (tiles) is on the canvas, in fractions of its size. */
  toScreen(x: number, y: number): [number, number] {
    const v = new THREE.Vector3(this.ox + x, -(this.oy + y), Z.gnome).project(this.camera);
    return [(v.x + 1) / 2, (1 - v.y) / 2];
  }

  /** World units per CSS pixel on the gnomes' plane (for dragging). */
  unitsPerPixel(height: number): number {
    return (2 * this.camera.position.distanceTo(new THREE.Vector3(this.look.x, this.look.y, Z.gnome)) * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) / Math.max(1, height);
  }

  // ---- a cutscene's cast and camera (view/cutscene.ts) ----------------------------------------------------------

  /** The original's particles (view/particles.ts): the cutscenes' sparkles, dust and drops. */
  private particles: Particles;
  /** The engine's beams (view/beams.ts): the scenes' lightning and laser beams, the crystal world's, the giant
   * fairy's lightning, the crystal beam drill's laser. */
  readonly fx = new Beams((x, y, z) => this.world([x, y, z]));
  // ---- thrown shadows (view/shadows.ts) ----
  private shadows: Shadows;
  /** Every actor made (the ones off the scene are skipped, and dropped once they have been off it a while). */
  private casters = new Set<Actor>();
  /** The lights of syncLight, in the scene's axes: what a shadow is thrown from. */
  private lamps: Lamp[] = [];
  /** The scenery's models that throw one (trees, mushrooms, stones), listed again when the scenery grows. */
  private sceneFlames: THREE.Object3D[] = [];
  private sceneFlamesOf = -1;
  private sceneCasters: THREE.Object3D[] = [];
  private sceneCastersOf = -1;
  private *castersNow(): Generator<Caster> {
    const at = new THREE.Vector3();
    // Only what the picture can show: the view's width and height round the look (as far as the camera stands back for
    // an upright screen, and as the lessons' framing has the picture), and a shadow's own reach.
    const half = this.look.dist * LENS * this.stepBack(this.camera.aspect) * this.fit.k * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) + 4;
    const wide = half * Math.max(1, this.camera.aspect) + 4;
    const cx = this.look.x + this.fit.dx;
    const seen = (o: THREE.Object3D) => {
      for (let p: THREE.Object3D | null = o; p; p = p.parent) {
        if (!p.visible) return false;
        if (p === this.scene) return Math.abs(o.getWorldPosition(at).x - cx) < wide && Math.abs(at.y - this.look.y) < half;
      }
      return false;
    };
    for (const a of this.casters) {
      const db = a.root.userData.db as string;
      if (!a.root.parent) {
        // Off the scene: gone for good after ten seconds (a barrel's actor is hung under its own root meanwhile).
        const since = (a.root.userData.offSince ??= performance.now()) as number;
        if (performance.now() - since > 10_000) this.casters.delete(a);
        continue;
      }
      a.root.userData.offSince = undefined;
      // (A thing carried or worn hangs under its bearer: no shadow of its own.)
      if (!this.shadows.has(db) || a.root.userData.noShadow || a.root.parent !== this.scene || !seen(a.root)) continue;
      const clip = (a.root.userData.playing as string | undefined) ?? a.playing;
      yield { db, clip, time: a.clips.get(clip)?.time ?? 0, x: at.x, y: at.y, z: at.z };
    }
    const props = this.scenery?.props;
    if (props && props.children.length !== this.sceneCastersOf && this.shadows.ready) {
      this.sceneCastersOf = props.children.length;
      this.sceneCasters = props.children.filter((o) => this.shadows.has(o.userData.db as string));
    }
    for (const o of this.sceneCasters) if (seen(o)) yield { db: o.userData.db as string, clip: (o.userData.clip as string) ?? "standard", time: 0, x: at.x, y: at.y, z: at.z };
    for (const g of [this.boulders, this.barrels]) for (const o of g.values()) if (o.userData.model && seen(o)) yield { db: o.userData.db as string, clip: g === this.barrels ? "zu" : "standard", time: 0, x: at.x, y: at.y, z: at.z };
  }
  private ringPuff = 0;

  /** A burst of the original's particle type at its place (create_particlesource: the type, the place, the way they
   * fly a frame, how many). */
  /**
   * Chips fly where wood is worked (the gnome's particle slots): five from each blow of the axe at a mushroom
   * (z_procs.tcl harvest: `set_particlesource this 8 5` a loop, type 26, half a step in front of it), and a trickle
   * from the sower's hand while a farm is sown (z_work_prod.tcl prod_sowparticles: type 17, on for the sowing).
   */
  private chopped = new Map<number, number>();
  private shavings(s: State) {
    for (const g of s.gnomes) {
      const j = g.job;
      const shop = j?.j === "make" && (!j.step || j.step === "work") && g.busy > 0 && !g.path.length ? s.buildings.find((b) => b.id === j.building) : undefined;
      // Sowing, the farm's seed trickles (type 17); at a bench the chips fly while its move has them on (type 26:
      // the workshops' set_chips; workplan.ts).
      const farm = shop?.kind === "Farm";
      // (A workshop with sources of its own lets them fly from its bench: view/sources.ts.)
      const bench = !!shop && !farm && !SOURCES[shop.kind] && !!this.workMove(shop)?.move.chips;
      if (!(j?.j === "fell" && g.busy > 0) && !farm && !bench) {
        this.chopped.delete(g.id);
        continue;
      }
      // A blow's chips as the axe lands (the loop's end); the sower's trickle four times a second.
      const p = farm || bench ? null : fellPlan(g, s.mushrooms.find((m) => m.id === (j as { mushroom: number }).mushroom)?.age ?? 1);
      const beat = p ? fellAt(p, g.busy, (j as { slips?: number[] }).slips).blow - 1 : Math.floor(s.tick / 4);
      if (this.chopped.get(g.id) === beat) continue;
      // (Before the first blow has landed, and after the last, nothing flies.)
      // (Nor from a blow that slipped.)
      const first = !this.chopped.has(g.id) || (!!p && (beat < 1 || beat > p.blows || !!(j as { slips?: number[] }).slips?.includes(beat - 1)));
      this.chopped.set(g.id, beat);
      const a = this.actorOf(g.id);
      if (first || !a?.root.visible || !this.sees(g.at)) continue;
      const at = a.root.getWorldPosition(new THREE.Vector3());
      const floor = at.y;
      // At a bench the chips fly where the worker is turned as drawn (a piece worked on the fireplace's floor lies
      // before it, toward the fire, and low).
      const turned = -Math.sin(a.root.rotation.y);
      const low = bench && !!this.workMove(shop!)?.move.clip.startsWith("werkeln_boden");
      at.x += farm ? 0 : bench ? 0.3 * (Math.abs(turned) > 0.9 ? Math.sign(turned) : g.face) * (low ? 1.5 : 1) : 0.5 * g.face;
      at.y += farm ? 0.7 : low ? 0.25 : bench ? 0.6 : 0.8;
      // (The chainsaw's cut throws the fine trickle, type 17, not the axe's chips.)
      this.particles.burst(farm || p?.clip === "saege_horizontal" ? 17 : 26, at, [0, -0.05, 0], farm ? 2 : bench ? 2 : p?.clip === "saege_horizontal" ? 8 : 5, floor);
    }
  }

  /**
   * A tile carved: the engine itself (no script) lets crumbs fall from it and puffs dust once (docs/engine-re.md
   * "Dust while digging": the engine, a burst of type 42 of 16..31 within a quarter tile of its middle, just in
   * front of the new rock face, and the dig slot's source of type 1).
   */
  digDust(tile: number) {
    const s = this.s;
    if (!s || !this.sees(tile)) return;
    const [x, y] = [this.ox + (tile % s.w) + 0.5, -(this.oy + Math.floor(tile / s.w)) - 0.5];
    const j = () => Math.random() * 0.5 - 0.25;
    this.particles.burst(42, new THREE.Vector3(x + j(), y + j(), Z.gnome + j()), [0, 0, 0], 16 + Math.floor(Math.random() * 16));
    this.particles.burst(1, new THREE.Vector3(x, y, Z.gnome), [0, 0, 0], 5, y - 0.5);
  }
  /** A scene's beam (cutscene.ts fxBeam: lightning / laserbeam), in the scripts' places. */
  castFxBeam(kind: BeamKind, from: Vec3, to: Vec3, dir: Vec3, secs: number, rgb: Vec3) {
    this.fx.add(kind, from, to, dir, secs, rgb, performance.now() / 1000, "scene");
  }
  /** delete_lightning / delete_laserbeams: every beam of the kind, whoever made it, as the engine's. */
  castFxOff(kind: BeamKind) {
    this.fx.remove((b) => b.kind === kind);
    // (The crystal world's come back at its next look, as Lorelei's updateall makes them again.)
    if (kind === "laserbeam") this.crystalBeams = "";
  }
  /** A source of its own that runs a while (create_particlesource: `num` a frame for `secs`, at most 64 alive and six
   * seconds, the engine). */
  particle(type: number, at: [number, number, number], dir: [number, number, number], num: number, secs: number) {
    this.particles.stream(type, this.world(at), dir, num, Math.min(secs, 6), undefined, 1, 64);
  }

  /**
   * The particle sources the scenes put on things (cutscene.ts SceneSource), by the thing's name in the scene and the
   * slot. Each gives its particles every particle frame while it is on, from its place on the thing as the thing moves
   * and turns (docs/engine-re.md "Particle sources"). They are the thing's: on a thing that outlives the scene they go
   * on after it (brains_hebel_b_148 leaves the Brains' machine smoking and sparking), on what the scene summoned they
   * go with it (castRelease). The thing is found by its name every frame, so a figure made again (its model in, a box
   * packed) keeps them; the scene's own thing (`this`) is found once, by its place. A slot keeps its switch apart from
   * what is set up in it, as the engine keeps both with the slot: switched on before it is set up, it gives once it is
   * (swf_704 turns the falling bridge's dust on, then sets it up: it was lost, and the dust never came). On a building
   * a slot is one of its own sources too (sources.ts SOURCES, by the script's slot): a scene's switch is over the
   * building's (gameover puts the campfire's fire out), what the scene sets up or frees there is instead of its own.
   * `src` undefined: the slot's own set-up (a building's, else none); null: freed (free_particlesource). `on` undefined:
   * its own switch (a building's, by what it does).
   */
  private sceneSources = new Map<string, { key: string; at?: Actor; on?: boolean; src?: SceneSource | null; slot?: number; mark?: string | null; held?: boolean }>();
  private scenePuff = 0;

  castSource(key: string, slot: number, src: SceneSource | null, trigger: [number, number, number]) {
    const at = key === "this" ? this.sourceThing(key, trigger) : null;
    if (key === "this" && !at) return;
    // (By the name the game keeps it under: a slot the game had from an earlier scene is the same slot.)
    const mark = this.leftKey(key, trigger);
    const id = `${mark ?? key}:${slot}`;
    // (Its model's side links asked for now, to be there when it is turned on: db3.py `side`.)
    const a = at ?? this.sourceThing(key, trigger);
    if (a && src && src.link >= 0) this.sideLinksOf(a);
    const was = this.sceneSources.get(id);
    this.sceneSources.set(id, { key, ...(at ? { at } : {}), ...(was?.on !== undefined ? { on: was.on } : {}), src, slot, mark });
    if (mark) this.leftTouched.add(mark);
  }

  /**
   * A scene's set_textureanimation on a thing of its cast (cutscene.ts): that submesh in that frame of its texture list
   * from now on (skin), kept after the scene as the engine keeps it. The face and the eyes of one with a face (a
   * gnome's model, submeshes 3 and 4) are its face's (faces.ts): held there as the scene's, under the mouths of its
   * spoken lines, until the scene lets its face go (castRelease: reset_fanim_feeling). Of a list of frames it shows the
   * one it starts at, played once the last (no scene has a list).
   */
  castTexture(key: string, submesh: number, frames: number[], start: number, mode: number, trigger: [number, number, number]) {
    const a = this.sourceThing(key, trigger);
    if (!a) return;
    const frame = frames[mode === 1 ? frames.length - 1 : Math.min(start, frames.length - 1)] ?? 0;
    const top = modelTop(a.root);
    const part = (top && this.partName(top, submesh))?.match(/_(Gesicht|Augen)_normal$/)?.[1];
    if (part) {
      let f = this.faces.get(key);
      if (!f) this.faces.set(key, (f = newFace()));
      f.auto = false;
      const k = part === "Gesicht" ? 0 : 1;
      f.common[k] = frame;
      if (k) f.eyes = [];
      else f.face = [];
      // (Shown at once, the face's steps agreeing: one the cast never takes has none.)
      ((a.root.userData.face ??= [0, 0]) as [number, number])[k] = frame;
    }
    this.skin(a.root, submesh, frame);
    // What it leaves on a thing that outlives it (not its face's, which the scene's end lets go): the game keeps it.
    const mark = part ? null : this.leftKey(key, trigger);
    if (mark) {
      let sk = this.leftSkins.get(mark);
      if (!sk) this.leftSkins.set(mark, (sk = new Map()));
      sk.set(submesh, frame);
      this.leftTouched.add(mark);
    }
  }

  castSourceOn(key: string, slot: number, on: boolean, trigger: [number, number, number]) {
    const at = key === "this" ? this.sourceThing(key, trigger) : null;
    if (key === "this" && !at) return;
    const mark = this.leftKey(key, trigger);
    const id = `${mark ?? key}:${slot}`;
    const so = this.sceneSources.get(id);
    if (so) Object.assign(so, { key, on, held: false, ...(at ? { at } : {}) });
    else this.sceneSources.set(id, { key, ...(at ? { at } : {}), on, slot, mark });
    if (mark) this.leftTouched.add(mark);
  }

  /** Every scene's source gone (the start screen's next scene, a world of its own), and every light it set. */
  dropSources() {
    this.sceneSources.clear();
    this.sceneLights.clear();
    this.leftSkins.clear();
    this.leftTouched.clear();
    this.leftSig = "";
  }

  /**
   * What the scenes leave on things that outlive them (state.ts SceneMark): the game keeps it, sent with the scene's end
   * (sceneLeft) and put back on the things from the game's state (applyLeft), so a reload or another screen of a shared
   * colony sees the Brains' machine smoking and the Brains in the clothes brains_hebel_b_148 and Brains_139_Betreten
   * left them in. A thing's name there: a stable one (leftKey), the scene's own `this` by its trigger, the level's
   * scenery by its class and place; what the scene summoned goes with it (null).
   */
  private leftTouched = new Set<string>();
  /** The frames of their texture lists the scenes left on things' parts, by the thing's mark name. */
  private leftSkins = new Map<string, Map<number, number>>();
  /** The game's marks last put on the things (as a text, to see them change). */
  private leftSig = "";
  /** Which drawing of a thing has the game's frames on it now. */
  private leftSkinned = new WeakMap<THREE.Object3D, string>();

  private leftKey(key: string, trigger: [number, number, number]): string | null {
    if (key === "this") return `this@${trigger.join(",")}`;
    if (key[0] === "o") return null;
    if (/^t\d+$/.test(key)) {
      const o = this.scenery?.props.getObjectById(Number(key.slice(1)));
      const cls = o?.userData.cls as string | undefined;
      if (!o || !cls || !/^\w+$/.test(cls)) return null;
      const at = this.orig(o.getWorldPosition(new THREE.Vector3())).map((v) => Math.round(v * 100) / 100);
      return `t:${cls}@${at.join(",")}`;
    }
    return key;
  }

  /** The level's scenery thing a `t:<class>@x,y,z` mark is on: that class's nearest that place. */
  private leftScenery = new Map<string, THREE.Object3D>();
  private leftMissed = new Map<string, number>();
  private sceneryThing(key: string): Actor | null {
    const m = /^t:(\w+)@(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)$/.exec(key);
    if (!m || !this.scenery) return null;
    let o = this.leftScenery.get(key);
    if (!o?.parent) {
      // (Not there, looked for again a second later, not every particle frame over the level's whole scenery.)
      const now = performance.now();
      if ((this.leftMissed.get(key) ?? -Infinity) > now - 1000) return null;
      this.leftMissed.set(key, now);
      o = undefined;
      const want = [Number(m[2]), Number(m[3]), Number(m[4])];
      let near = 0.5;
      const v = new THREE.Vector3();
      for (const c of this.scenery.props.children) {
        if (c.userData.cls !== m[1]) continue;
        const p = this.orig(c.getWorldPosition(v));
        const d = Math.hypot(p[0] - want[0], p[1] - want[1], p[2] - want[2]);
        if (d < near) (near = d), (o = c);
      }
      if (!o) return null;
      this.leftScenery.set(key, o);
    }
    return { root: o, mixer: null, clips: new Map(), playing: "" };
  }

  /** The thing a mark the game keeps is on, as it is drawn now: none is made for it (a story's figure is drawn once it
   * is seen, castActor makes one only for a scene that plays). */
  private markThing(key: string): Actor | null {
    if (key[0] === "p") return this.cast.get(key)?.a ?? this.people.get(key.slice(1)) ?? null;
    if (!key.startsWith("this@")) return this.sourceThing(key, [0, 0, 0]);
    // (The thing at a scene's trigger found once, by its place, as while the scene played: castSource's `at`.)
    const had = this.leftThis.get(key);
    if (had?.root.parent) return had;
    const a = this.sourceThing(key, [0, 0, 0]);
    if (a) this.leftThis.set(key, a);
    return a;
  }
  private leftThis = new Map<string, Actor>();

  /** What the scene now ending left on the things it touched, for the game to keep (the sceneEnd command's `marks`). */
  sceneLeft(): Record<string, SceneMark> {
    const out: Record<string, SceneMark> = {};
    const of = (k: string) => (out[k] ??= {});
    for (const so of this.sceneSources.values()) {
      if (!so.mark || so.slot === undefined || !this.leftTouched.has(so.mark)) continue;
      (of(so.mark).sources ??= {})[so.slot] = { ...(so.on !== undefined ? { on: so.on } : {}), ...(so.src !== undefined ? { src: so.src } : {}) };
    }
    for (const li of this.sceneLights.values()) {
      if (!li.mark || !this.leftTouched.has(li.mark)) continue;
      const { off, r, rgb, on } = li;
      of(li.mark).light = { ...(off ? { off } : {}), ...(r !== undefined ? { r } : {}), ...(rgb ? { rgb } : {}), ...(on !== undefined ? { on } : {}) };
    }
    for (const mark of this.leftTouched) {
      const sk = this.leftSkins.get(mark);
      if (sk?.size) of(mark).skins = Object.fromEntries(sk);
      if (mark[0] === "w") of(mark).hidden = this.sceneGone.has(mark);
    }
    return out;
  }

  /**
   * The game's marks (State.scenes.left) on the things: the sources and lights into the scenes' own (held: they wait
   * for their thing to be drawn), the frames onto each drawing of the thing, hidden what was. The game's word is over
   * what earlier scenes left on this screen (this screen sent it, or another's scene since said otherwise); a scene
   * playing here keeps its own say on what it touches.
   */
  private applyLeft(s: State) {
    const left = s.scenes?.left;
    const sig = left ? JSON.stringify(left) : "";
    if (sig !== this.leftSig) {
      this.leftSig = sig;
      const mine = (mark: string | null | undefined) => !!mark && this.leftTouched.has(mark);
      for (const [id, so] of this.sceneSources) if (so.mark && !mine(so.mark)) this.sceneSources.delete(id);
      for (const [id, li] of this.sceneLights) if (li.mark && !mine(li.mark)) this.sceneLights.delete(id);
      for (const [mark, m] of Object.entries(left ?? {})) {
        if (mine(mark)) continue;
        for (const [slot, so] of Object.entries(m.sources ?? {}))
          this.sceneSources.set(`${mark}:${slot}`, { key: mark, ...(so.on !== undefined ? { on: so.on } : {}), ...(so.src !== undefined ? { src: so.src } : {}), slot: Number(slot), mark, held: true });
        if (m.light) this.sceneLights.set(mark, { ...m.light, mark, held: true });
        if (m.skins) {
          const sk = this.leftSkins.get(mark) ?? new Map<number, number>();
          for (const [sub, frame] of Object.entries(m.skins)) sk.set(Number(sub), frame);
          this.leftSkins.set(mark, sk);
        }
        if (m.hidden !== undefined && mark[0] === "w") m.hidden ? this.sceneGone.add(mark) : this.sceneGone.delete(mark);
      }
    }
    // Each drawing of a marked thing wears its frames once (one made again, its model in after a stand-in: carrySkin).
    for (const [mark, sk] of this.leftSkins) {
      const a = this.markThing(mark);
      if (!a) continue;
      const want = JSON.stringify([...sk]);
      if (this.leftSkinned.get(a.root) === want) continue;
      this.leftSkinned.set(a.root, want);
      for (const [sub, frame] of sk) this.skin(a.root, sub, frame);
    }
  }

  /**
   * The lights the scenes set on things (cutscene.ts `light`, `lightOn`: change_light, set_light), by the thing's name
   * in the scene: from where on it, how far and in what colour, and on or off; each over the thing's own (sources.ts
   * OWN_LIGHTS) where it says. The thing's, as the engine keeps them with the object: after the scene too, until the
   * thing is taken down or destroyed (set_light 0; standing again, its init's change_light is its own again).
   */
  private sceneLights = new Map<string, { at?: Actor; off?: Vec3; r?: number; rgb?: Vec3; on?: boolean; mark?: string | null; held?: boolean }>();

  castLight(key: string, off: Vec3, r: number, rgb: Vec3, trigger: [number, number, number]) {
    this.sceneLight(key, trigger, { off, r, rgb });
  }

  castLightOn(key: string, on: boolean, trigger: [number, number, number]) {
    this.sceneLight(key, trigger, { on });
  }

  private sceneLight(key: string, trigger: [number, number, number], set: { off?: Vec3; r?: number; rgb?: Vec3; on?: boolean }) {
    const at = key === "this" ? this.sourceThing(key, trigger) : null;
    if (key === "this" && !at) return;
    const mark = this.leftKey(key, trigger);
    const id = mark ?? key;
    this.sceneLights.set(id, { ...this.sceneLights.get(id), ...set, ...(at ? { at } : {}), mark, held: false });
    if (mark) this.leftTouched.add(mark);
    // (At once: under a scene the game stands still, and nothing else makes the light map again.)
    if (this.s) this.syncLight(this.s);
  }

  /**
   * The things' own lights now (world units; z the light's depth), a pool each as a torch's: every standing workshop
   * that has one (sources.ts OWN_LIGHTS), an opened treasure chest, what a scene summoned with one (lav_450's
   * Fake_Feuerstelle, a fireplace of the scene's out of its box), and whatever the scenes' change_light and set_light
   * made of any thing's. From the thing's place by its link (model units, as its model is turned) or by the offset
   * (turned as the thing is, the depth at half: the engine's z · 0.5).
   */
  private ownLights(s: State): { x: number; y: number; z: number; r: number; rgb: Vec3 }[] {
    const out: { x: number; y: number; z: number; r: number; rgb: Vec3 }[] = [];
    const done = new Set<string>();
    const put = (key: string, a: Actor | null | undefined, own: OwnLight | undefined, lit: boolean) => {
      done.add(key);
      const sc = this.sceneLights.get(key);
      const rgb = sc?.rgb ?? own?.rgb;
      const thing = sc?.at ?? a;
      if (!thing?.root.parent || !rgb || !(sc?.on ?? lit)) return;
      const p = thing.root.getWorldPosition(new THREE.Vector3());
      // (A scene's offset is the whole of where: the class's link was its own change_light's word.)
      const link = sc?.off ? undefined : own?.link;
      if (link) p.add(new THREE.Vector3(link[0] * MODEL_SCALE, link[1] * MODEL_SCALE, -link[2] * MODEL_SCALE).applyQuaternion(thing.root.quaternion));
      const [x, y, z] = sc?.off ?? own?.off ?? [0, 0, 0];
      const r = engineYaw(thing);
      p.add(new THREE.Vector3(x * Math.cos(r) - z * Math.sin(r), -y, (x * Math.sin(r) + z * Math.cos(r)) * 0.5));
      out.push({ x: p.x, y: p.y, z: p.z, r: sc?.r ?? own?.r ?? 0.1, rgb });
    };
    for (const b of s.buildings) {
      const key = `b${b.id}`;
      if (!OWN_LIGHTS[b.kind] && !this.sceneLights.has(key)) continue;
      put(key, this.things.get(b.id), OWN_LIGHTS[b.kind], standing(b));
    }
    // A treasure chest shines once it is opened (Schatzkiste release_content).
    for (const b of s.barrels) if (b.kind === "Schatzkiste") put(`chest${b.id}`, this.barrels.get(b.id)?.userData.actor as Actor | undefined, OWN_LIGHTS.Schatzkiste, b.open >= 0);
    // What a scene summoned: lit from its start as its class's obj_init or init lights it, a building of the scene's
    // only out of its box (castPack), a chest only as the scene says.
    for (const [key, a] of this.props) {
      const cls = a.root.userData.cls as string;
      put(key, a, OWN_LIGHTS[cls], cls !== "Schatzkiste" && !a.root.userData.packs);
    }
    for (const [key, sc] of this.sceneLights) if (!done.has(key)) put(key, sc.at ?? (sc.held ? this.markThing(key) : this.sourceThing(key, [0, 0, 0])), undefined, false);
    return out;
  }

  /**
   * The thing a scene's source is on: one of the cast or summoned, a building, or the scene's own thing (`this`, the
   * one standing at its trigger: the Brains' machine in brains_hebel_b_148, `[get_ref this]`).
   */
  private sourceThing(key: string, trigger: [number, number, number]): Actor | null {
    if (key.startsWith("t:")) return this.sceneryThing(key);
    if (key === "this" || key.startsWith("this@")) {
      const at = this.world(key === "this" ? trigger : (key.slice(5).split(",").map(Number) as [number, number, number]));
      let best: Actor | null = null;
      let near = 3;
      for (const m of [this.crystalActors, this.lavaActors, this.switchActors, this.finaleActors, this.things] as Map<unknown, Actor>[])
        for (const a of m.values()) {
          const d = Math.hypot(a.root.position.x - at.x, a.root.position.y - at.y);
          if (d < near) (near = d), (best = a);
        }
      return best;
    }
    return this.cast.get(key)?.a ?? this.castActor(key);
  }

  /** The scenes' sources, a particle frame each. */
  private sceneParticles() {
    const s = this.s;
    for (const [id, so] of this.sceneSources) {
      const a = so.at ?? (so.held ? this.markThing(so.key) : this.sourceThing(so.key, [0, 0, 0]));
      // Gone from the picture (a summoned thing taken away, a gnome gone): its sources with it. Hidden, it goes on
      // (fenris_131a's rocks fall from a Stein nobody sees).
      if (!a?.root.parent) {
        // (One the game keeps waits for its thing to be drawn: a reload's first frames, a building's model coming in.)
        if (!so.held) this.sceneSources.delete(id);
        continue;
      }
      const src = so.src;
      if (!so.on || !src || src.rate <= 0) continue;
      // From its link point (the model's now, or the thing's place where the model has none) or the thing's place,
      // the script's offset turned as the thing is turned (the engine's x and depth; the depth drawn at half).
      let at: THREE.Vector3 | null | undefined = src.link >= 0 ? this.linkPlace(a, src.link) : null;
      if (at === undefined) continue;
      at ??= a.root.getWorldPosition(new THREE.Vector3());
      const r = engineYaw(a);
      const [x, y, z] = src.off;
      at.add(new THREE.Vector3(x * Math.cos(r) - z * Math.sin(r), -y, (x * Math.sin(r) + z * Math.cos(r)) * 0.5));
      // (Under the fog of war only one that says so: the types' own test of the source's tile.)
      if (!src.fog && s && !this.sees(Math.max(0, Math.min(s.tiles.length - 1, Math.floor(-at.y - this.oy) * s.w + Math.floor(at.x - this.ox))))) continue;
      const n = Math.floor(src.rate);
      const from = src.body && BODY_TYPES.has(src.type) ? this.bodyPoints(a, n, src.part) : undefined;
      this.particles.burst(src.type, at, src.dir, n, undefined, 1, src.most, { id: `scene:${id}`, kill: src.radius * src.radius, ...(from?.length ? { from } : {}) });
    }
  }

  /** So many points of a thing's body as it stands now (its model's corners, each alike likely: the engine), in the
   * world; `part` one of its meshes, -1 all of them. */
  private bodyPoints(a: Actor, n: number, part: number): THREE.Vector3[] {
    const main = a.root.children[0]?.children.find((c) => !c.userData.prop && !c.userData.still);
    const meshes: THREE.Mesh[] = [];
    main?.traverse((o) => void ((o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh)));
    const pool = part >= 0 ? meshes.slice(part, part + 1) : meshes;
    const count = (m: THREE.Mesh) => m.geometry.getAttribute("position")?.count ?? 0;
    const total = pool.reduce((t, m) => t + count(m), 0);
    if (!total) return [];
    a.root.updateMatrixWorld(true);
    const out: THREE.Vector3[] = [];
    for (let k = 0; k < n; k++) {
      let i = Math.floor(Math.random() * total);
      const m = pool.find((m) => (i -= count(m)) < 0)!;
      out.push(m.localToWorld(m.getVertexPosition(i + count(m), new THREE.Vector3())));
    }
    return out;
  }

  /**
   * Where a link point of a thing's model is now (world units): from the model's file, or for one that only a scene
   * names from its side file (models/<name>.links.json, db3.py `side`). Null when the model has none (the engine's
   * unused links lie at the model's origin), undefined while its side file is on its way.
   */
  private linkPlace(a: Actor, link: number): THREE.Vector3 | null | undefined {
    const got = this.linkAt(a, String(link));
    if (got) return got;
    const side = this.sideLinksOf(a);
    if (side === undefined) return undefined;
    const l = side?.[String(link)];
    const model = a.root.children[0];
    if (!l?.base || !model) return null;
    let mesh: THREE.Mesh | null = null;
    model.traverse((o) => void (!mesh && (o as THREE.Mesh).isMesh && (o as THREE.Mesh).morphTargetInfluences && (mesh = o as THREE.Mesh)));
    const q = mesh ? this.linkPose(mesh, l) : l.base;
    model.updateMatrixWorld(true);
    return model.localToWorld(new THREE.Vector3(q[0], q[1], q[2]));
  }

  /** Link points that only a scene names, by model (models/<name>.links.json): fetched the first time one is asked for;
   * null when the model has none. */
  private sideLinks = new Map<string, Record<string, Links> | null>();
  private sideAsked = new Set<string>();
  private sideLinksOf(a: Actor): Record<string, Links> | null | undefined {
    const db = a.root.userData.db as string | undefined;
    if (!db) return null;
    if (this.sideLinks.has(db)) return this.sideLinks.get(db);
    if (!this.sideAsked.has(db)) {
      this.sideAsked.add(db);
      const done = (v: Record<string, Links> | null) => void this.sideLinks.set(db, v);
      this.files(`models/${db}.links.json`).then(
        (b) => {
          try {
            done(b ? ((JSON.parse(new TextDecoder().decode(b)) as { links?: Record<string, Links> }).links ?? null) : null);
          } catch {
            done(null);
          }
        },
        () => done(null),
      );
    }
    return undefined;
  }

  /** The objects a cutscene moves instead of the rules (keys g<id>, c<id>, p<person>, o<name>): where each goes. */
  private cast = new Map<string, { a: Actor; move?: { from: THREE.Vector3; to: THREE.Vector3; t0: number; dur: number; clip: string }; face: number; clip: string; once: boolean; until: number; carry?: boolean; then?: string; beamed?: number; rest?: string; set?: { frame: number; mode: number; n: number }; glide?: THREE.Vector3 }>();
  /** Summoned props (sq_object summon) and the elf (elfe.glb), while a cutscene plays. */
  private props = new Map<string, Actor>();
  private elf: Actor | null = null;
  private elfMove: { from: THREE.Vector3; to: THREE.Vector3; t0: number; dur: number; then?: string } | null = null;
  private elfFace = Math.PI;
  private elfUntil = 0;
  /** What she goes on with once her gesture is over (her sleep's loop), else standing. */
  private elfThen: string | undefined;
  /** The camera's glide (sq_camera move): from, to, how fast; null when still. */
  private glideTo: { x: number; y: number; dist: number; yaw: number; pitch: number; rate: number; curve?: { from: { x: number; y: number; dist: number; yaw: number; pitch: number }; t0: number; rate: number; keys: { s: number; v: number; t: number }[] } } | null = null;
  /** A cutscene holds the camera: the player's drags and zoom wait. */
  cutscene = false;

  /** The original's world place (x across, y down, z deep) as ours. */
  private world([x, y, z]: [number, number, number]): THREE.Vector3 {
    return new THREE.Vector3(this.ox + x, -(this.oy + y), z * 0.5 + 7);
  }
  private orig(v: THREE.Vector3): [number, number, number] {
    return [v.x - this.ox, -v.y - this.oy, (v.z - 7) / 0.5];
  }

  /** The front plane's place under a point of the picture (fractions of its width and height), in the scripts' axes. */
  screenPlace(fx: number, fy: number): [number, number, number] {
    this.camera.updateMatrixWorld();
    const from = this.camera.position.clone();
    const dir = new THREE.Vector3(fx * 2 - 1, 1 - fy * 2, 0.5).unproject(this.camera).sub(from).normalize();
    const k = Math.abs(dir.z) > 1e-6 ? (14 - from.z) / dir.z : 0;
    return this.orig(from.addScaledVector(dir, k));
  }

  /**
   * The things the state draws, by the first letter of their cast keys: w the level's switches and doors, the metal
   * gate, the sulphur bridge, the nobody's pump, the tournament's golden hamster (switchActors); k the crystal world's
   * (crystalActors); l the lava world's (lavaActors); f the end's (finaleActors).
   */
  private drawnBy(prefix: string): Map<string, Actor> | null {
    return prefix === "w" ? this.switchActors : prefix === "k" ? this.crystalActors : prefix === "l" ? this.lavaActors : prefix === "f" ? this.finaleActors : null;
  }

  /**
   * A cast key's actor: g a gnome, c a creature, p a person, o a thing the scene summoned, t the level's scenery, b a
   * building or a thing lying about (an item: the same ids), r a barrel, a chest or a dead spider, w k l f a thing the
   * state draws (drawnBy), `this` the thing at the scene's trigger (brains_hebel_b_148's `[get_ref this]`, the Brains'
   * machine).
   */
  private castActor(key: string, trigger?: [number, number, number]): Actor | null {
    if (key === "this") return this.cast.get(key)?.a ?? (trigger ? this.sourceThing(key, trigger) : null);
    const drawn = this.drawnBy(key[0]);
    if (drawn) return drawn.get(key.slice(1)) ?? null;
    const id = Number(key.slice(1));
    if (key[0] === "g") return this.gnomes.get(id) ?? null;
    if (key[0] === "b") return this.things.get(id) ?? null;
    if (key[0] === "r") {
      // (Its group, where it stands in the world; a chest's or a body's clips its model's.)
      const g = this.barrels.get(id);
      const a = g?.userData.actor as Actor | undefined;
      return g ? { root: g, mixer: a?.mixer ?? null, clips: a?.clips ?? new Map(), playing: a?.playing ?? "" } : null;
    }
    if (key[0] === "c") return this.creatures.get(id) ?? null;
    if (key[0] === "p") {
      // (One the scene finds where nobody has seen it yet is made for it now: makePerson.)
      const had = this.people.get(key.slice(1));
      const p = had || !this.s ? null : this.s.story.actors?.find((x) => personKey(x) === key.slice(1));
      return had ?? (p && this.s ? this.makePerson(this.s, p, key.slice(1), true) : null);
    }
    if (key[0] === "o") return this.props.get(key) ?? null;
    if (key[0] === "t") {
      const o = this.scenery?.props.getObjectById(id);
      return o ? { root: o, mixer: null, clips: new Map(), playing: "" } : null;
    }
    return null;
  }

  /** A cast actor's class (a figure, a creature, a thing summoned or the level's own), for the words' box to picture it. */
  castClass(key: string): string | null {
    const id = Number(key.slice(1));
    if (key[0] === "p") return this.s?.story.actors?.find((x) => personKey(x) === key.slice(1))?.kind ?? (this.people.get(key.slice(1))?.root.userData.person as { kind?: string } | undefined)?.kind ?? null;
    if (key[0] === "c") return this.s?.creatures.find((c) => c.id === id)?.kind ?? null;
    if (key[0] === "o") return (this.props.get(key)?.root.userData.cls as string | undefined) ?? null;
    if (key[0] === "t" && key !== "this") return (this.scenery?.props.getObjectById(id)?.userData.cls as string | undefined) ?? null;
    if (key[0] === "r") {
      const b = this.s?.barrels.find((x) => x.id === id);
      return b ? (b.kind ?? "Schatztonne") : null;
    }
    // (A building, a thing the state draws: its actor's class, the barracks door's Tuer_kaserne, whose `openb` is
    // tuer_kaserne.oeffnen_b: tuerundtor.tcl set_class_anim.)
    if (key[0] === "b" || key === "this" || this.drawnBy(key[0])) return (this.cast.get(key)?.a ?? this.castActor(key))?.root.name || null;
    return null;
  }
  /** The model a class is drawn with now (models/classes.json; the opening's own figures in the opening: OPENING_FIGURES,
   * so a speaker's picture there doesn't fetch the whole figure, as Odin's 15 MB did for his lines in tourn_2170). */
  modelFile(cls: string): string | null {
    return (this.s?.prologue && OPENING_FIGURES[cls]) || (this.classes[cls]?.model ?? null);
  }

  /** The level's scenery a scene took into its cast, as the level has it: given back as it was when the scene ends. */
  private borrowed = new Map<THREE.Object3D, { p: THREE.Vector3; r: THREE.Euler; visible: boolean }>();

  /** Takes it into the cast: from now on the cutscene moves it. */
  castTake(key: string, trigger?: [number, number, number]): boolean {
    if (this.cast.has(key)) return true;
    const a = this.castActor(key, trigger);
    if (!a) return false;
    if (key[0] === "t" && key !== "this") this.borrowed.set(a.root, { p: a.root.position.clone(), r: a.root.rotation.clone(), visible: a.root.visible });
    // (A thing, summoned, the level's own or the state's, goes back to its own clip between the scene's: the fake
    // fireplace's hamsterdreh, never a figure's stand.)
    const thing = !"gcp".includes(key[0]) || key === "this";
    this.cast.set(key, { a, face: a.root.rotation.y, clip: key[0] === "g" ? "stand_anim_a" : a.playing || "stand_anim_a", once: false, until: 0, rest: thing ? a.playing || undefined : undefined });
    // (From now on it plays what the scene gives it, never what the state's syncs play: play's `scene`.)
    a.root.userData.cast = true;
    if (this.veil && key[0] === "g") a.root.visible = false;
    return true;
  }

  /** The classes a cutscene summons itself, of which the game has one lying there: hidden until the scene's summon. */
  /** The cast's own clock (ms), stepped with the sequencer's (index.ts cutTick), so a slow frame delays both alike. */
  /** Gnomes a cutscene just let go: they walk to where the rules have them. */
  private released = new Set<string>();
  private castClock = 0;
  private glideClock = 0;
  private fallClock = 0;
  castStep(dt: number) {
    this.castClock += dt * 1000;
  }

  /** The opening's gnomes are not there until the scene walks them in (its first beam): hidden from the game's start. */
  private veil = false;
  castVeil(on: boolean, state: State | null = this.s) {
    this.veil = on;
    // What the opening summons itself is not there before it does, from its first picture on (OPENING_SUMMONS); with
    // no scene to bring it (it never came, or it failed to load), it is simply there.
    if (on) this.castHide(OPENING_SUMMONS.map((cls) => ({ cls, at: null })), state);
    else if (!this.cutscene) {
      this.cutHide = [];
      for (const a of this.things.values()) a.root.visible = true;
    }
    if (!on) for (const a of this.gnomes.values()) a.root.visible = true;
  }

  /**
   * The game's own things a scene stands in for while it plays: of a class the scene summons, lying where it summons
   * it (what the rules put down for the scene to bring in: the opening's rings and the fireplace in its box, the
   * dragon's egg, the fairies' sword). The scene draws its own from its summon on (castSummon); the game's is not seen
   * from the scene's start to its end, so nothing is there twice and nothing before the scene brings it. Only there:
   * the rest of the colony's stones, beers and tools stay in sight (every one of a class had gone while a scene that
   * summons one played, and the scene's own was never drawn). `at` null: anywhere (the opening's, veiled from the
   * game's first picture, OPENING_SUMMONS).
   */
  private cutHide: { cls: string; at: THREE.Vector3 | null }[] = [];
  castHide(summons: { cls: string; at: [number, number, number] | null }[], s: State | null = this.s) {
    for (const h of summons) {
      const at = h.at ? this.world(h.at) : null;
      if (!this.cutHide.some((x) => x.cls === h.cls && (x.at && at ? x.at.distanceTo(at) < 0.01 : x.at === at))) this.cutHide.push({ cls: h.cls, at });
    }
    if (!s) return;
    for (const [id, a] of this.things) {
      const it = s.items.find((i) => i.id === id);
      if (it && this.standsIn(it, a.root.position)) a.root.visible = false;
    }
  }
  /** Whether a scene stands in for this lying thing now (castHide): its class (a box's building), its place. */
  private standsIn(it: Item, p: THREE.Vector3) {
    return this.cutHide.some((h) => JungleScene.covers(h, it, p));
  }
  private static covers(h: { cls: string; at: THREE.Vector3 | null }, it: Item, p: THREE.Vector3) {
    return h.cls === (it.kind === "Kiste" && it.holds ? it.holds : it.kind) && (!h.at || (Math.abs(h.at.x - p.x) < 1 && Math.abs(h.at.y - p.y) < 1.5));
  }

  /**
   * What the scene changes of the state's things at its own lines (`call_method <thing> set_open`, set_closed,
   * set_repaired, set_destroyed): the rules made the change when the scene was triggered, the picture makes it at the
   * line (Urw_040_b's metal gate shut with its ivy until the gatekeeper's ring opens it, swf_703's bridge broken until it
   * is mended, swf_704's whole until it falls, kri_144's crystal gate). Before its first such line a thing looks as before
   * the scene: the opposite of what the scene's last one leaves it (urw_040_c opens the gate at its start and shuts it at
   * its end: open). Keys as castFind's; read by the syncs (said), cleared when the scene ends.
   */
  private sceneSays = new Map<string, boolean>();
  castExpect(calls: { key: string; method: string }[]) {
    const last = new Map<string, boolean>();
    for (const c of calls) {
      const v = STATE_METHODS.get(c.method);
      if (v !== undefined) last.set(c.key, v);
    }
    for (const [key, v] of last) this.sceneSays.set(key, !v);
    this.resync();
  }
  castCall(key: string, method: string) {
    const v = STATE_METHODS.get(method);
    if (v !== undefined) this.sceneSays.set(key, v), this.resync();
  }
  /** The state's things drawn again as they are now (a scene holds the clock: no state comes to do it). */
  private resync() {
    if (this.s) this.syncSwitches(this.s), this.syncCrystal(this.s), this.syncLava(this.s), this.syncFinale(this.s);
  }
  /** A state's open or whole as the picture has it now (sceneSays), else the state's own. */
  private said(key: string, flag: boolean): boolean {
    return this.sceneSays.get(key) ?? flag;
  }

  /** The hats the scene's script put on its actors (do_change muetze), theirs until the scene ends. */
  private castHats = new Map<string, Hat>();
  castHat(key: string, category: string) {
    const hat = category === "sparetime" ? "" : category;
    if ((HATS as readonly string[]).includes(hat)) this.castHats.set(key, hat as Hat);
  }

  /** Lets the cast go back to the rules (the cutscene's end), the props and the elf gone. */
  castRelease() {
    this.castHats.clear();
    this.leftTouched.clear();
    for (const k of this.cast.keys()) if (k[0] === "g") this.released.add(k);
    // Back to what the state draws: its syncs play their clips again, and a door's swing starts over from its stand
    // (syncSwitches `open`: the tournament's barracks doors had stayed as the scene left them). The level's scenery a
    // scene made an actor of its own is the level's again (lent, borrowed).
    // (Its clip goes on until a sync plays another: play fades from what the scene left, held frames and all.)
    for (const c of this.cast.values()) (c.a.root.userData.cast = undefined), (c.a.root.userData.open = undefined);
    for (const a of this.lent) this.scene.remove(a.root);
    this.lent.clear();
    this.sceneSays.clear();
    // (The level's scenery where the level has it: fenris_43a beams Fenris's chair out of the way and back, and the
    // sequencer's beam puts a thing on the floor at the scene's own depth, a hair off the template's place.)
    for (const [o, was] of this.borrowed) o.position.copy(was.p), o.rotation.copy(was.r), (o.visible = was.visible);
    this.borrowed.clear();
    // Their faces their own again (sequencer.tcl's end: reset_fanim_feeling).
    for (const f of this.faces.values()) express(f, null), (f.face = []), (f.eyes = []);
    this.focusOf.clear();
    this.cast.clear();
    this.castHidden.clear();
    this.handProp.clear();
    this.worn.clear();
    this.keepPeople = false;
    this.castVeil(false);
    this.cutHide = [];
    for (const a of this.things.values()) a.root.visible = true;
    for (const a of this.props.values()) this.scene.remove(a.root);
    this.props.clear();
    // (What the scene summoned takes its sources along; a next scene's [Object 0] is another thing.)
    for (const [id, so] of this.sceneSources) if (so.key[0] === "o") this.sceneSources.delete(id);
    if (this.elf) this.elf.root.visible = false;
    this.elfMove = null;
    this.glideTo = null;
    // (sequencer.tcl shut_sequencer: `set_camerafollow -1`, the scene's follow ends with it.)
    this.followed = null;
    this.cutscene = false;
    this.resync();
  }

  castPos(key: string): [number, number, number] | null {
    if (key === "elf") return this.elf ? this.orig(this.elf.root.position) : null;
    const a = this.cast.get(key)?.a ?? this.castActor(key);
    return a ? this.orig(a.root.position) : null;
  }

  /** What a cast member walks with (its gait's loop): a gnome's walk or run, a creature's own. */
  private walkClip(a: Actor, gait: string): string {
    const has = (c: string) => a.clips.has(c);
    if (gait === "run" && has("laufen_schnell_loop")) return "laufen_schnell_loop";
    if (gait === "transport" && has("gehen_kiste_loop")) return "gehen_kiste_loop";
    for (const c of ["gehen_loop", "stehen_gehen_loop", "laufen_loop", "hoppeln_loop"]) if (has(c)) return c;
    return a.playing;
  }

  /** The floor under the original's place: its y on the nearest floor of its column (walkers stand on it). */
  private onFloor([x, y, z]: [number, number, number]): [number, number, number] {
    const s = this.s;
    if (!s) return [x, y, z];
    const col = Math.floor(x);
    if (col < 0 || col >= s.w) return [x, y, z];
    let best: number | null = null;
    for (let r = Math.floor(y) - 2; r <= Math.floor(y) + 3; r++) {
      if (r < 0 || r >= s.h) continue;
      const i = r * s.w + col;
      if (!stand(s, i) || !grounded(s, i)) continue;
      const f = surface(s, i);
      if (best === null || Math.abs(f - y) < Math.abs(best - y)) best = f;
    }
    return [x, best ?? y, z];
  }

  /** The original's depth (0 the back wall, 15 the front plane) as ours, kept on the ground a walker has. */
  private castDepth(z: number): number {
    // Our ground's slabs hold 8.5 to 14.2; the scripts place further out than that (urw_3: the two at the shaft at
    // Lagerplatz + 3.5 and + 8, one behind the other, the speaker in front). A hard clamp put both on the same spot
    // (2026-11-15: "not the leaning dwarf speaking but one in the back"), so the ends are squeezed softly: every
    // place keeps its order in depth, and those near the middle are untouched.
    const v = z * 0.5 + 7;
    const soft = (d: number, room: number) => room * Math.tanh(d / room);
    if (v > 12.5) return 12.5 + soft(v - 12.5, 1.7);
    if (v < 9.5) return 9.5 - soft(9.5 - v, 1);
    return v;
  }

  /** Walks it there in a straight line at its gait (gehen_loop 0.83 tiles a second, laufen_schnell 1.7): seconds. */
  castWalk(key: string, to: [number, number, number], gait: string): number {
    const c = this.cast.get(key);
    if (!c) return 0;
    const from = c.a.root.position.clone();
    const target = this.world(this.onFloor(to));
    // Beamed into the picture and sent off at once, it walks in from beyond the picture's edge instead: the scripts'
    // beams are placed for the original's 4:3 screen (urw_3.tcl: "the beaming is only needed for testing", then "the
    // START-WIGGLES come walking into the picture"), and a narrower or nearer view of ours showed them appear from thin
    // air a step from where they stop (2026-11-15). Every sequence's walk-ins, not only the opening's.
    if (c.beamed !== undefined && this.castClock - c.beamed < 1) this.offStage(from, Math.sign(from.x - target.x) || -1);
    c.beamed = undefined;
    // Its depth too (the scripts place the cast in depth: two at the shaft in front of its fence, the others further
    // back), within the ground's slabs.
    target.z = this.castDepth(to[2]);
    const d = Math.hypot(target.x - from.x, target.y - from.y, target.z - from.z);
    // (A box in its arms, gehen_kiste_loop: 0.59 tiles a second; the opening's carrier comes in after the others.)
    const speed = gait === "run" ? 10 / 6 : gait === "transport" ? 0.59 : 10 / 12;
    const dur = d / speed;
    const clip = this.walkClip(c.a, gait);
    c.move = { from, to: target, t0: this.castClock, dur: dur * 1000, clip };
    // (A walk is an action: what set_anim gave it ends.)
    c.set = undefined;
    // It turns the way it goes, in depth too (the engine's walk in the scene's plane): never a slide to the back
    // with its side to the way (the owner 11-12 07:24).
    if (Math.hypot(target.x - from.x, target.z - from.z) > 0.05) c.face = this.turnOf(c.a, Math.atan2(from.x - target.x, from.z - target.z));
    return dur;
  }

  /**
   * Puts it there at once (sequencer.tcl beam: `set_pos`). One that walks (a gnome, a creature, a person: an actor that
   * turns) lands on the ground it has there; a thing stays where it is put, as a summoned one does (castSummon):
   * odin_001's hand of god hangs over the king's bed at its places (Hand_Stupsen two rows up and four fill units out
   * in front) and the light Fifi turns into Fenris in rises three rows (`sq_object move 5 fump2`); both had been put
   * on the floor, the hand squeezed back to the ground's front edge.
   */
  castBeam(key: string, to: [number, number, number]) {
    // (One not in the cast yet is taken into it: fenris_144a's things put at TrollSource2 by set_pos, a summoned
    // thing moved by `sq_object beam`. The level's own is given back where it was when the scene ends.)
    if (!this.cast.has(key)) this.castTake(key);
    const c = this.cast.get(key);
    if (!c) return;
    const walks = !!c.a.root.userData.turns;
    const p = this.world(walks ? this.onFloor(to) : to);
    c.move = undefined;
    // (Put somewhere new, a thing with its physics on falls from there: the engine gives it a body at every set_pos.)
    c.a.root.userData.fall = undefined;
    c.a.root.position.set(p.x, p.y, walks ? this.castDepth(to[2]) : p.z);
    c.beamed = this.castClock;
    if (this.veil) c.a.root.visible = true;
  }

  /**
   * Puts a walk's start just beyond the picture's edge (side -1 left, 1 right): out of a picture that shows it, and in
   * from far beyond one that is narrower than the original's (a long walk unseen while the scene waits on it).
   */
  private offStage(at: THREE.Vector3, side: number) {
    this.camera.updateMatrixWorld();
    const seen = (v: THREE.Vector3) => Math.abs(v.clone().project(this.camera).x) < 1;
    const v = at.clone();
    if (seen(v)) for (let k = 0; k < 80 && seen(v); k++) v.x += side * 0.5;
    else for (let k = 0; k < 80 && !seen(v) && (v.x - at.x) * side > -40; k++) v.x -= side * 0.5;
    at.x = side > 0 ? Math.min(at.x, v.x + 1.5) : Math.max(at.x, v.x - 1.5);
    if (seen(at)) at.x = v.x + side * 1.5;
  }

  /**
   * The turn of an actor's root that faces it as a gnome turned `face` (the engine turns every object alike, set_roty or
   * a walk). A thing summoned or the level's own has no half turn in its model (actor `turns`), so it gets it here:
   * odin_001's hand of god, turned to its places' angles (Info_Pos_Troll's 1.35), had reached back past the camera
   * instead of into the king's bed, and Fifi walked to the camera backwards.
   */
  private turnOf(a: Actor, face: number): number {
    return a.root.userData.turns ? face : face + Math.PI;
  }

  /** Its turn as the original's get_roty gives it (castTurn's angle, 0 to 2π), or null when it isn't in the cast. */
  castYaw(key: string): number | null {
    const c = this.cast.get(key);
    if (!c) return null;
    const r = Math.PI - (c.a.root.userData.turns ? c.face : c.face - Math.PI);
    return ((r % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  }

  /** Turns it to the original's angle (0 the camera, 1.57 left, 4.71 right, 3.14 the wall): seconds. */
  castTurn(key: string, roty: number, keep = false): number {
    const c = this.cast.get(key);
    if (!c) return 0;
    // The engine's rotate is an action of its own (castHalt): the clip the actor was playing ends (a loop would go on
    // forever: the opening's gnome turned to the other still leaning over the shaft), a walk stops where it
    // has got to. Not set_roty (`keep`), the turn alone.
    if (!keep) this.castHalt(key);
    c.face = this.turnOf(c.a, Math.PI - roty);
    return 0.4;
  }

  /**
   * Ends what it is doing, as the engine's `action` ends the running action whenever it is given another (sequencer.tcl's
   * beam and setrot begin with `action $actor wait 0`; t_procs.tcl `action this wait 0.1 ;#break actions`): a walk stops
   * where it has got to, the clip or what set_anim gave it ends, and it stands. The opening's three turned to the camera
   * 2.5 s into their walk (urw_3: `do_action rotate front 0`) had slid on sideways to the walk's end, their faces to the
   * camera (2026-12-03: "during opening cutscene diggles moving sideways").
   */
  castHalt(key: string) {
    const c = this.cast.get(key);
    if (!c) return;
    this.stopWalk(c);
    (c.clip = ""), (c.once = false), (c.then = undefined), (c.set = undefined);
  }

  /** Its walk stopped where it has got to (castHalt): another action took its place. */
  private stopWalk(c: { a: Actor; move?: { from: THREE.Vector3; to: THREE.Vector3; t0: number; dur: number } }) {
    if (!c.move) return;
    c.a.root.position.lerpVectors(c.move.from, c.move.to, Math.min(1, (this.castClock - c.move.t0) / Math.max(1, c.move.dur)));
    c.move = undefined;
  }

  /**
   * Plays one of its clips once (`mann.lesen` or `lesen`; a `_loop` loops): seconds. `how`: as set_anim sets it
   * (CutsceneHost.anim): from its frame, held there, played once and held on its last frame, or looped, until the scene
   * gives it another (a walk, a turn, another anim); a thing's clip of another object (swf_bruecke.ganz on the bridge
   * drawn as swf_bruecke_a) draws it with that object's model from then on (castRemodel), and the level's scenery made
   * to play (tourn_2150's finish ribbon, ziel.anim) is drawn as an actor of its own while the scene has it.
   */
  castAnim(key: string, clip: string, how?: { frame: number; mode: number }): number {
    let c = this.cast.get(key);
    if (!c) return 0;
    const name = clip.includes(".") ? clip.slice(clip.indexOf(".") + 1) : clip;
    const obj = clip.includes(".") ? clip.slice(0, clip.indexOf(".")).toLowerCase() : "";
    const thing = !"gcp".includes(key[0]) || key === "this";
    if (thing && how) {
      const db = c.a.root.userData.db as string | undefined;
      if (obj && obj !== db && this.knownModel(`${obj}.glb`)) this.castRemodel(key, `${obj}.glb`);
      else if (key[0] === "t" && key !== "this" && !c.a.mixer && db) this.castRemodel(key, `${db}.glb`);
      c = this.cast.get(key)!;
    }
    if (how) {
      // (A model on its way: the clip is the scene's all the same, played once the model is in.)
      const len = c.a.clips.get(name)?.getClip().duration;
      if (len === undefined && !c.a.root.userData.standIn && !this.hasStill(c.a, name)) return 0;
      c.set = { frame: how.frame, mode: how.mode, n: (c.set?.n ?? 0) + 1 };
      c.clip = name;
      c.once = how.mode === 1;
      c.then = undefined;
      c.until = this.castClock + Math.max(0, ((len ?? 0) - how.frame / 20) / ENGINE_SPEED) * 1000;
      return how.mode === 1 ? (c.until - this.castClock) / 1000 : 0;
    }
    // (An action: a walk stops where it has got to, whatever the clip; castHalt.)
    this.stopWalk(c);
    if (!c.a.clips.has(name)) return 0;
    c.set = undefined;
    const dur = (c.a.clips.get(name)!.getClip().duration ?? 1) / ENGINE_SPEED;
    // A clip in three parts (schacht_gucken_start, _loop, _end): the loop waits for its start to play out, and an end
    // whose start or loop isn't playing is not played (the gnome already stands). The opening's script asks for the
    // loop 0.3 s into a 0.4 s start, and for one gnome's lean to end twice (2026-11-13 23:46: "the lean over shaft
    // looks jittery").
    const stem = /^(.*)_(start|loop|end)$/.exec(name);
    const was = /^(.*)_(start|loop|end)$/.exec(c.clip);
    if (stem?.[2] === "end" && !(was && was[1] === stem[1] && was[2] !== "end" && (was[2] === "loop" || this.castClock < c.until + 100))) return 0;
    if (stem?.[2] === "loop" && was?.[1] === stem[1] && was[2] === "start" && c.once && this.castClock < c.until) {
      c.then = name;
      return Math.max(0, (c.until - this.castClock) / 1000);
    }
    c.then = undefined;
    c.clip = name;
    c.once = !name.includes("loop");
    c.until = this.castClock + dur * 1000;
    // The same clip again: from its start, but a loop that is already going goes on (an action list of one loop over
    // and over, the knitting, never jumps back at each entry).
    if (c.a.playing === name && c.once) c.a.playing = "";
    // A loop too takes its length (the engine's `action anim` plays any clip through once, then the next action).
    return dur;
  }

  /**
   * An anim as set_anim sets it (the engine): its clip from the frame, held there (mode 0), played once and held on its
   * last frame (1) or looped (2); or the still of that name (a frame of another shape, exported as a node of its own: a
   * building's zerstoert) shown alone instead of the animated model.
   */
  private pose(a: Actor, name: string, how: { frame: number; mode: number; n: number }) {
    const model = a.root.children[0];
    const stills = model?.children.filter((o) => o.userData.still) ?? [];
    const still = stills.some((o) => o.name === name);
    if (stills.length) for (const o of model!.children) o.visible = o.userData.still ? o.name === name : !still;
    if (!still && a.clips.has(name)) this.play(a, name, how.mode === 1, { frame: how.frame, hold: how.mode === 0, loop: how.mode === 2, key: String(how.n) }, true);
  }
  private hasStill(a: Actor, name: string): boolean {
    return !!a.root.children[0]?.children.some((o) => o.userData.still && o.name === name);
  }

  /**
   * Whether a model file is among the game's: a class's (models/classes.json), one fetched or being fetched, or any the
   * import exported (level3d.ts exportedModels), as the scenes' set_anim lines name models no class is drawn with (the
   * sulphur bridge whole and falling, swf_bruecke, drawn so by the state after them too; gameover's hat on the grave;
   * the Lorelei's statue). Until 2026-12-03 a hand-kept list of one: the others never came.
   */
  private knownModel(model: string): boolean {
    return this.models.has(model) || this.fetching.has(model) || Object.values(this.classes).some((c) => c.model === model) || this.exported.has(model.replace(/\.glb$/i, "").toLowerCase());
  }
  /** Every exported model's name (level3d.ts exportedModels), in with the class table. */
  private exported = new Set<string>();

  /** The level's scenery a scene made an actor of its own (castRemodel), taken down when the scene ends. */
  private lent = new Set<Actor>();

  /**
   * A cast thing drawn with another model from now on (the engine draws an object by its anim's meshes: swf_703's
   * `set_anim [Getobjref Schwefelbruecke] swf_bruecke.ganz 0 0` on the bridge drawn as swf_bruecke_a): made again with
   * it where it stands, in its owner's place (the state's map, the summoned props, the buildings), so the scene's later
   * lines and its particle sources find it. The level's scenery (tourn_2150's finish ribbon) is hidden behind its new
   * actor until the scene ends (borrowed). A model still on its way stands in empty and is made again once it comes.
   */
  private castRemodel(key: string, model: string) {
    const c = this.cast.get(key);
    if (!c) return;
    const was = c.a;
    const db = model.replace(/\.glb$/, "");
    if (!this.models.get(model))
      this.lazyModel(model, () => {
        const n = this.cast.get(key);
        if (n?.a.root.userData.standIn && n.a.root.userData.db === db) this.castRemodel(key, model);
      });
    const a = this.actor(was.root.name, model, () => new THREE.Group(), !!was.root.userData.turns);
    this.carrySkin(was.root, a.root);
    a.root.position.copy(was.root.position);
    a.root.rotation.copy(was.root.rotation);
    a.root.visible = was.root.visible;
    a.root.userData.cls = was.root.userData.cls;
    a.root.userData.cast = true;
    if (key[0] === "t" && key !== "this") {
      if (!this.lent.has(was)) was.root.visible = false;
      else this.scene.remove(was.root), this.lent.delete(was);
      this.lent.add(a);
    } else this.scene.remove(was.root);
    const drawn = this.drawnBy(key[0]);
    if (drawn) drawn.set(key.slice(1), a);
    else if (key[0] === "o") this.props.set(key, a);
    else if (key[0] === "b") {
      const id = Number(key.slice(1));
      this.things.set(id, { ...a, kind: this.things.get(id)?.kind ?? was.root.name });
      c.a = this.things.get(id)!;
      return;
    }
    c.a = a;
  }

  /** A cast gnome with a box in its hands (the scene's link_obj): it stands and walks with it (kiste_stand, gehen_kiste_loop). */
  /** A cutscene's small prop in an actor's right hand (link_obj <prop> <actor> 0: the Peacers' joint), by its model. */
  private handProp = new Map<Actor, string>();
  /** A thing of a class into a cast actor's right hand, drawn with the class's model (models/classes.json: the axe Axt_3's
   * axt_03, the water ring's wasserring), else the class's own name less a Dummy_ (Dummy_Joint_a: joint_a); null empties it. */
  castHold(key: string, cls: string | null) {
    const a = this.cast.get(key)?.a;
    if (!a) return;
    const model = cls ? this.thingModel(cls) : null;
    if (model) this.handProp.set(a, model);
    else this.handProp.delete(a);
  }
  /** A small thing's model by its class (models/classes.json), else its class's name less a Dummy_ (without .glb). */
  private thingModel(cls: string): string {
    return this.classes[cls]?.model?.replace(/\.glb$/, "") ?? (/^Dummy_(.+)$/.exec(cls)?.[1] ?? cls).toLowerCase();
  }
  /** What a scene put on its people's heads (link point 4: odin_001's nightcap on the king in bed), by actor: model files. */
  private worn = new Map<Actor, string>();
  castWear(key: string, cls: string | null) {
    const a = this.cast.get(key)?.a;
    if (!a) return;
    if (cls) this.worn.set(a, `${this.thingModel(cls)}.glb`);
    else this.worn.delete(a);
  }

  castCarry(key: string, on: boolean) {
    const c = this.cast.get(key);
    if (c) c.carry = on;
  }

  castShow(key: string, on: boolean) {
    const a = this.cast.get(key)?.a ?? this.castActor(key);
    if (a) a.root.visible = on;
    if (on) this.castHidden.delete(key);
    else this.castHidden.add(key);
    // (What the state draws stays so: its sync would show it again.)
    if (key[0] === "w") on ? this.sceneGone.delete(key) : this.sceneGone.add(key);
    if (key[0] === "w") this.leftTouched.add(key);
  }

  /** The cast hidden by their scene (set_visibility 0): a hidden stand-in speaks for another (cutscene.ts voiceOf). */
  private castHidden = new Set<string>();
  castShown(key: string): boolean {
    return !this.castHidden.has(key);
  }

  /** A summoned prop (its class's model) at a place. */
  /**
   * The fog as drawn: the seat's, lifted round a cutscene's place while it plays (the owner 11-10, the vertical slice: the
   * Peacers' cave shown during the first contact and veiled again after; its actors never hidden by the fog).
   */
  private fogLifts: { x: number; y: number; sx: number; sy: number }[] = [];
  private lifted: { src: number[]; key: string; out: number[] } | null = null;
  fogOf(s: State): number[] | undefined {
    const f = s.players[this.seat]?.fog;
    if (!f || !this.fogLifts.length) return f;
    const key = this.fogKey(s);
    if (this.lifted?.src === f && this.lifted.key === key) return this.lifted.out;
    const out = f.slice();
    // (The scene's sight as the game marks it seen: fog.ts sceneSeen.)
    for (const L of this.fogLifts) sceneSeen(s, out, [L.x, L.y], L.sx, L.sy);
    this.lifted = { src: f, key, out };
    return out;
  }
  private fogKey(s: State): string {
    return fogStamp(s) + this.fogLifts.map((L) => `|${L.x}|${L.y}|${L.sx}|${L.sy}`).join("");
  }
  /** Lifts the fog round a place (the rules' tiles) for a cutscene as its sight goes (fog.ts sceneSeen: rays, `sx` across
   * and `sy` up and down), or puts it back (null); `more`: round one more place too (a FogRemover of the scene's own,
   * odin_001's fow_wech). */
  liftFog(at: { x: number; y: number; sx: number; sy: number } | null, more = false) {
    this.fogLifts = at ? [...(more ? this.fogLifts : []), at] : [];
    this.lifted = null;
    if (this.s) this.update(this.s);
  }

  /** A thing a scene makes appear just outside the picture (a narrow, upright screen): the camera goes over to it.
   * Never to one far off: urw_3 summons the fireplace's box at the camp while its camera is fixed on the two at the
   * shaft (`+sq_camera fix KameraSchachtPos`, then `+sq_object summon Feuerstelle DropPos`), and the original stays
   * there until `sq_camera move Elf1Pos` (2026-11-12 07:25: "it shifted to other diggles"; again 11-15 when this
   * was let loose on desktop windows too: a desktop keeps the script's camera, widened to the original's 4:3, stepBack;
   * and again 11-16 on an upright phone, "camera moves away from two dwarfs when their lines are spoken": how far off
   * was measured on the picture, and an upright picture is so narrow that the box 8.5 tiles off still counted as near).
   * Near is now in the world: a thing that just appears goes in only within a few tiles of where the script's camera
   * looks, never one the script framed out on purpose. A place the script points at (the elf looking at where she
   * makes the rings appear, Ring1Pos, about 7 tiles from RingKameraPos) is shown however far: that measure had kept
   * the rings off an upright picture (2026-11-16 22:45 "when elf reveals the two rings they need to be in camera
   * on mobile"). In the picture means well inside it, clear of the page's buttons at its sides. */
  private showPlace(p: THREE.Vector3, near = JungleScene.NEAR, wide = false) {
    const v = p.clone().project(this.camera);
    const g = this.glideTo;
    const L = this.look;
    if (!this.cutscene || Math.abs(p.x - (g?.x ?? L.x)) > near) return;
    if (this.camera.aspect >= 1) {
      // A wide picture keeps the script's camera, but for a place the script points at that lies just outside it: the
      // opening's camera stands 6.9 tiles right of the first ring (RingKameraPos: actor 1 at WiggleElfLook2Pos, less
      // 2), which put the ring a hair off the left edge (measured 2026-11-22; The owner: "first ring she drops is off screen
      // ... even on desktop"). Only as far as brings it in.
      // (Where it will be in the picture once the script's own glide has ended, taken from where it is now.)
      const from = g?.x ?? L.x;
      const then = Math.abs(p.x - L.x) > 0.01 ? (v.x * (p.x - from)) / (p.x - L.x) : v.x;
      if (!wide || Math.abs(then) < 0.9) return;
      const x = from + (p.x - from) * (1 - 0.72 / Math.abs(then));
      if (g) g.x = x;
      else this.glideTo = { x, y: L.y, dist: L.dist, yaw: L.yaw, pitch: L.pitch, rate: 2 };
      return;
    }
    if (Math.abs(v.x) < 0.6) return;
    this.glideTo = { x: p.x, y: g?.y ?? L.y, dist: g?.dist ?? L.dist, yaw: g?.yaw ?? L.yaw, pitch: g?.pitch ?? L.pitch, rate: 2 };
  }

  castSummon(cls: string, at: [number, number, number], name: string) {
    // The scene's own, always (sequencer.tcl: `sq_object summon` makes a new object); one of the game's lying there
    // (the rules' copy of what the scene brings in) is not seen beside it, where the scene's start had not told it.
    this.castHide([{ cls, at }]);
    const p = this.world(at);
    this.summoned(cls, name, p);
    // What the game keeps of it brought on stage (the elf's rings, the box set down): on an upright picture the camera
    // goes over to it.
    const h = { cls, at: p };
    if ([...this.things].some(([id, t]) => this.s?.items.some((it) => it.id === id && JungleScene.covers(h, it, t.root.position)))) this.showPlace(p);
  }

  /**
   * A summoned thing's figure under its name: made, or made again where it stands now as it is now (its model in after
   * a stand-in, a building packed into its box or out of it: castPack), the scene's hold on it kept (its cast place,
   * its clip, its sources: castSource finds it by name).
   */
  private summoned(cls: string, name: string, p: THREE.Vector3, was?: Actor) {
    const model = this.classes[cls]?.model ?? null;
    this.lazyModel(model, () => {
      const old = this.props.get(name);
      if (old?.root.userData.standIn && old.root.userData.cls === cls) this.summoned(cls, name, old.root.position.clone(), old);
    });
    // A dummy (Dummy_Joint_a: the Peacers' joint, a thing in a hand) is too small to stand in for with a box.
    const a = this.actor(cls, model, () => (cls.startsWith("Dummy_") ? new THREE.Group() : this.box(0x9a7a50, 0.4, 0.3)));
    a.root.position.copy(p);
    // (Its class, for the scene to find it again: castFind.)
    a.root.userData.cls = cls;
    this.props.set(name, a);
    // Falling water (Dummy_Urw_wasserfall_a's wasser_128, alpha 154 to 255) is seen through, not a painted slab.
    a.root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (!(o as THREE.Mesh).isMesh || !m || !/^wasser/i.test(m.name) || m.transparent) return;
      const w = m.clone();
      Object.assign(w, { transparent: true, depthWrite: false, side: THREE.DoubleSide });
      (o as THREE.Mesh).material = w;
    });
    if (this.classes[cls]?.clip) this.play(a, this.classes[cls]!.clip!);
    // (A summoned troll's own skin, as its troll_init gives one with no occupation: trollSkin, by its name.)
    if (cls === "Troll") {
      const t = trollSkin(undefined, undefined, Number(name.replace(/\D/g, "")) || 0);
      this.skin(a.root, 0, t), this.skin(a.root, 1, t);
    }
    // Whether it falls as it is put (castFall): as its class starts it (models/physic.json: a beer, a brewery, a
    // sword), until the scene's set_physic says otherwise; kept through a remodel.
    if (was) a.root.userData.phys = was.root.userData.phys;
    else void this.physOf(cls).then((on) => on && this.props.get(name) === a && a.root.userData.phys === undefined && (a.root.userData.phys = true));
    if (!was) return;
    this.carrySkin(was.root, a.root);
    this.scene.remove(was.root);
    a.root.rotation.copy(was.root.rotation);
    a.root.visible = was.root.visible;
    a.root.userData.packs = was.root.userData.packs;
    const c = this.cast.get(name);
    if (c?.a !== was) return;
    c.a = a;
    if (c.clip && a.clips.has(c.clip)) this.play(a, c.clip, !c.once);
  }

  /**
   * A summoned building packed into its box or out of it (`call_method <obj> packtobox` / `unpackfrombox`,
   * genericprod.tcl: `set_boxed this 1`): drawn as its box from then on (urw_3's fireplace set down in its box, the
   * one swf_704's gnome carries off).
   */
  castPack(name: string, packed: boolean) {
    const a = this.props.get(name);
    const cls = a?.root.userData.cls as string | undefined;
    const holds = a?.root.userData.packs as string | undefined;
    if (!a || !cls || packed === !!holds) return;
    a.root.userData.packs = packed ? cls : undefined;
    this.summoned(packed ? "Kiste" : holds!, name, a.root.position.clone(), a);
  }

  castRemove(name: string) {
    const a = this.props.get(name);
    if (a) this.scene.remove(a.root), this.props.delete(name);
    this.cast.delete(name);
  }

  /**
   * It glides at a speed from now on (set_vel: tiles a second in the original's axes, y down, depth in its slabs), its
   * clip going on, between its walks; a beam puts it elsewhere and it glides on from there, as the engine keeps an
   * object's velocity through a set_pos. {0 0 0} stops it where it is. Nothing holds it to the ground: st009_end_2's
   * dying gnome sinks through the floor at 2 tiles a second.
   */
  castVel(key: string, [vx, vy, vz]: [number, number, number]) {
    if (!this.cast.has(key)) this.castTake(key);
    const c = this.cast.get(key);
    if (c) c.glide = vx || vy || vz ? new THREE.Vector3(vx, -vy, vz * 0.5) : undefined;
  }

  /**
   * Tilts it (set_rotx / set_rotz: radians round the original's x axis or its depth axis). Our y points up where the
   * engine's points down, which turns a tilt round x or depth the other way: both are negated. Its foot is measured
   * again (castFall).
   */
  castTilt(key: string, axis: "x" | "z", angle: number) {
    const a = this.props.get(key) ?? this.cast.get(key)?.a ?? this.castActor(key);
    if (!a) return;
    a.root.rotation[axis] = -angle;
    a.root.userData.foot = undefined;
  }

  /** The things a scene summons that start with their physics on (models/physic.json, re/tools/class_physic.py). */
  private physTable: Promise<Record<string, number>> | null = null;
  private physOf(cls: string): Promise<boolean> {
    this.physTable ??= this.files("models/physic.json")
      .then((b) => (b ? (JSON.parse(new TextDecoder().decode(b)) as Record<string, number>) : {}))
      .catch(() => ({}));
    return this.physTable.then((t) => !!t[cls]);
  }

  /** Its physics on (it falls as it is put: castFall) or off (it stays where the scene puts it): set_physic. */
  castPhysic(key: string, on: boolean) {
    if (!this.props.has(key) && !this.cast.has(key)) this.castTake(key);
    const a = this.props.get(key) ?? this.cast.get(key)?.a;
    if (!a) return;
    a.root.userData.phys = on;
    if (!on) a.root.userData.fall = undefined;
  }

  /**
   * A thing let go of (link_obj <thing>): where the hand that held it was (the tool drawn in it), else half a tile over
   * the holder's feet; with its physics on it falls from there.
   */
  castDrop(key: string, holder: string) {
    const h = this.cast.get(holder)?.a ?? this.castActor(holder);
    const a = this.props.get(key) ?? this.cast.get(key)?.a;
    if (!h || !a) return;
    const tool = (h as Actor & { head?: Head | null }).head?.tool;
    if (tool) tool.getWorldPosition(a.root.position);
    else a.root.position.copy(h.root.position).add(new THREE.Vector3(0, 0.5, 0));
    a.root.userData.fall = undefined;
    const c = this.cast.get(key);
    if (c) c.move = undefined;
  }

  /**
   * A thing with its physics on falls as the engine drops it (docs/engine-re.md "How a dropped object falls",
   * The engine): at the 10 Hz tick its fall speed grows by 0.125 tiles up to 4 and it moves down by it, until its
   * box's foot meets rock (the first sub-cell on the way whose rock stands in front of its depth: level3d backAt), where
   * it stops dead, no bounce. One standing on rock or in it rests (the engine's body comes to rest at once). Where the
   * level has no block (the open sky over the surface) it falls on; 40 tiles down it ends, as the engine ends a body
   * near the map's edge. Held (hidden), walking or gliding, it doesn't fall.
   */
  private castFall(a: Actor, c: { move?: unknown; glide?: THREE.Vector3 } | undefined, dt: number) {
    const r = a.root;
    const t = this.terrain;
    if (!r.userData.phys || !r.visible || !t || c?.move || c?.glide || dt <= 0) return;
    // (How far its box reaches below its place, once: the engine rests a body on its box's corners, not its origin.)
    const below = (r.userData.foot ??= Math.max(0, r.position.y - drawnBox(r).min.y)) as number;
    const { x, z } = r.position;
    const inRock = (y: number) => {
      const b = t.backAt(x, y);
      return b !== null && z <= b;
    };
    const foot = r.position.y - below;
    let f = r.userData.fall as { v: number; from: number } | undefined;
    if (!f) {
      if (inRock(foot - 1 / 16) || inRock(foot)) return;
      f = r.userData.fall = { v: 0, from: foot };
    }
    const ticks = dt * 10;
    f.v = Math.min(4, f.v + 0.125 * ticks);
    let to = foot - f.v * ticks;
    for (let y = foot - 1 / 8; ; y -= 1 / 8) {
      const at = Math.max(y, to);
      if (inRock(at)) {
        // On rock: the top of its sub-cell (an eighth of a tile; y up here, down in the engine).
        to = -Math.floor(-at * 8) / 8;
        r.userData.fall = undefined;
        break;
      }
      if (at <= to) break;
    }
    if (f.from - to > 40) r.userData.fall = undefined;
    r.position.y = to + below;
  }

  /**
   * A model's picture, its upper half from the front (a speaker's face for the words' box: the elf has no picture of
   * her own among the original's, as the gnomes have docpix/mann_wiggles; The owner 2026-11-15 "elf has no model ... just a
   * placeholder"; again 11-16 "elf still gets placeholder text": its making threw on every device, so her name stood
   * in). Rendered once by the game's own renderer into a small target (no second WebGL context, which a phone may
   * refuse), read back onto a 2D canvas, kept by file.
   */
  private portraits = new Map<string, Promise<string | null>>();
  portrait(file: string, size = 96): Promise<string | null> {
    let p = this.portraits.get(file);
    if (!p) {
      // (The model the scene draws, not fetched again: Fenris's is 37 MB.)
      p = this.modelOf(file)
        .then((m) => {
          if (!m) return null;
          const o = m.scene.clone(true);
          o.scale.set(MODEL_SCALE, MODEL_SCALE, -MODEL_SCALE);
          return this.picture(o, size);
        })
        .catch((e) => (console.warn("portrait", e), null));
      this.portraits.set(file, p);
    }
    return p;
  }

  /**
   * One of the scene's actors' own picture as it stands now, from the front (one of the story's people drawn as a
   * gnome: the tournament's king in his robe and crown, which his class's model alone hasn't), kept by its key.
   */
  portraitOf(key: string, size = 96): Promise<string | null> {
    let p = this.portraits.get(`actor ${key}`);
    if (!p) {
      const a = this.castActor(key);
      if (!a) return Promise.resolve(null);
      const o = a.root.clone(true);
      // (Turned to the front: a turning actor's model is mirrored in x, the half turn undoes it.)
      o.position.set(0, 0, 0);
      o.rotation.set(0, Math.PI, 0);
      o.visible = true;
      try {
        p = Promise.resolve(this.picture(o, size));
      } catch (e) {
        console.warn("portrait", e);
        p = Promise.resolve(null);
      }
      this.portraits.set(`actor ${key}`, p);
    }
    return p;
  }

  /** A model's head and shoulders from the front, rendered once into a small target and read back (portrait). */
  private picture(o: THREE.Object3D, size: number): string | null {
    const r = this.renderer;
    const target = new THREE.WebGLRenderTarget(size, size, { colorSpace: r.outputColorSpace });
    const was = { target: r.getRenderTarget(), colour: r.getClearColor(new THREE.Color()), alpha: r.getClearAlpha(), clip: r.localClippingEnabled };
    const plain: THREE.Material[] = [];
    try {
      const scene = new THREE.Scene();
      // (A light's position is read-only to Object.assign: that threw here, so every portrait came out null.)
      const sun = new THREE.DirectionalLight(0xffffff, 1.8);
      sun.position.set(1, 2, 3);
      scene.add(new THREE.AmbientLight(0xffffff, 1.6), sun);
      // Its own plain lighting: the model's materials are the scene's (lit: the torches' light map by world place),
      // and at the picture's place that map is dark (a black silhouette).
      o.traverse((x) => {
        const mesh = x as THREE.Mesh;
        if (!mesh.isMesh) return;
        const one = (m: THREE.Material) => {
          const c = m.clone();
          c.onBeforeCompile = () => {};
          c.customProgramCacheKey = () => "portrait";
          c.userData = {};
          plain.push(c);
          return c;
        };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(one) : one(mesh.material);
      });
      scene.add(o);
      const box = drawnBox(o);
      const c = box.getCenter(new THREE.Vector3());
      const h = box.max.y - box.min.y;
      // The head and shoulders: the top half, seen from the front.
      const at = new THREE.Vector3(c.x, box.max.y - h * 0.28, c.z);
      const cam = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
      cam.position.set(at.x, at.y, at.z + h * 1.3);
      cam.lookAt(at);
      r.localClippingEnabled = false;
      r.setRenderTarget(target);
      r.setClearColor(0x000000, 0);
      r.clear();
      r.render(scene, cam);
      const px = new Uint8Array(size * size * 4);
      r.readRenderTargetPixels(target, 0, 0, size, size, px);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      const g = canvas.getContext("2d");
      if (!g) return null;
      const img = g.createImageData(size, size);
      // (GL's rows run bottom up.)
      for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
      g.putImageData(img, 0, 0);
      return canvas.toDataURL("image/png");
    } finally {
      for (const m of plain) m.dispose();
      r.setRenderTarget(was.target);
      r.setClearColor(was.colour, was.alpha);
      r.localClippingEnabled = was.clip;
      target.dispose();
    }
  }

  /** The elf (elfe.glb): shown, flying there (fliegen_*_norm_loop, about 3 tiles a second), then standing: seconds. */
  elfTo(to: [number, number, number]): number {
    const e = this.elfActor();
    const target = this.elfPlace(to);
    this.elfThen = undefined;
    if (!e.root.visible) return (e.root.position.copy(target), (e.root.visible = true), this.play(e, "standanim"), 0);
    const from = e.root.position.clone();
    const d = from.distanceTo(target);
    const dur = Math.max(0.4, d / 3);
    this.elfMove = { from, to: target, t0: this.castClock, dur: dur * 1000 };
    this.play(e, Math.abs(target.x - from.x) > Math.abs(target.y - from.y) ? (target.x > from.x ? "fliegen_rechts_norm_loop" : "fliegen_links_norm_loop") : target.y > from.y ? "fliegen_hoch_norm_loop" : "fliegen_runter_norm_loop");
    return dur;
  }

  /**
   * Where the elf is: she flies in front of the scene, before the gnomes (the scripts put her half a slab nearer than
   * her pen), never back among the trees where she was a speck (2026-11-11 23:17 "she looks smaller than the
   * Diggles").
   */
  private elfPlace(to: [number, number, number]): THREE.Vector3 {
    const p = this.world(to);
    p.z = Math.max(13.6, Math.min(15, p.z));
    return p;
  }

  elfBeam(to: [number, number, number]) {
    const e = this.elfActor();
    e.root.position.copy(this.elfPlace(to));
    e.root.visible = true;
    this.elfMove = null;
    this.elfThen = undefined;
    this.play(e, "standanim");
  }

  elfHide() {
    if (this.elf) this.elf.root.visible = false;
    this.elfMove = null;
  }

  /** `elf stop`: she stays where she is (a flight to a point of the picture broken off, or ended). */
  elfStop() {
    if (!this.elfMove) return;
    this.elfMove = null;
    if (this.elf) this.play(this.elf, "standanim");
  }

  /** Where she is in the scripts' axes, or null while she isn't there. */
  elfAt(): [number, number, number] | null {
    return this.elf?.root.visible ? this.orig(this.elf.root.position) : null;
  }

  /** One of the elf's clips once, then her standing: seconds. */
  elfAnim(clip: string): number {
    const e = this.elfActor();
    if (!e.clips.has(clip)) return 0;
    const dur = e.clips.get(clip)!.getClip().duration / ENGINE_SPEED;
    if (e.playing === clip) e.playing = "";
    this.play(e, clip, true);
    this.elfUntil = this.castClock + dur * 1000;
    this.elfThen = undefined;
    return dur;
  }

  /** `elf sleep`: she nods off where she hovers (schlafen_start, then its loop); `false` wakes her (schlafen_end). */
  elfSleep(on: boolean) {
    if (!this.elf?.root.visible) return;
    if (on) (this.elfMove = null), this.elfAnim("schlafen_start"), (this.elfThen = "schlafen_loop");
    else if (this.elf.playing.startsWith("schlafen") && this.elf.playing !== "schlafen_end") this.elfAnim("schlafen_end");
  }

  /** `do_elf crash`: she falls to a place and lands hard (abstuerzen_fall, then abstuerzen_aufprall): seconds until she
   * is down. */
  elfCrash(to: [number, number, number]): number {
    const e = this.elfActor();
    const target = this.elfPlace(to);
    if (!e.root.visible) e.root.position.set(target.x, target.y + 8, target.z), (e.root.visible = true);
    const from = e.root.position.clone();
    const dur = Math.max(0.4, from.distanceTo(target) / 6);
    this.elfMove = { from, to: target, t0: this.castClock, dur: dur * 1000, then: "abstuerzen_aufprall" };
    this.elfThen = undefined;
    this.play(e, "abstuerzen_fall");
    return dur;
  }

  /** She looks at it (or at the camera). */
  elfLook(key: string | null) {
    const e = this.elf;
    const p = key ? this.castPos(key) : null;
    if (!e || !p) return void (this.elfFace = Math.PI);
    const t = this.world(p);
    this.elfFace = t.x > e.root.position.x ? -Math.PI / 2 : Math.PI / 2;
  }

  /** Who says a scene's line is in an upright picture: the camera goes over to a speaker outside its middle, however far
   * (2026-11-16 23:02: "generally camera on mobile in cutscenes showing the important bit seems an issue"; the
   * original frames its shots for 4:3, and an upright phone sees about a third of that across). */
  showSpeaker(key: string) {
    const a = key === "elf" ? this.elf : this.cast.get(key)?.a;
    // (Not while the script's own camera move is on its way: it ends where the script wants the line seen.)
    if (a?.root.visible && !this.glideTo?.curve) this.showPlace(a.root.position.clone(), JungleScene.SHOWN);
  }

  /** The elf turns to a place; on an upright screen the camera goes over to it when it is outside the picture (the
   * rings she is about to make appear: the owner 2026-11-12 "camera shows them too late"). */
  elfLookAt(at: [number, number, number]) {
    const t = this.world(at);
    if (this.elf) this.elfFace = t.x > this.elf.root.position.x ? -Math.PI / 2 : Math.PI / 2;
    // (The rings lie six tiles from where she talks: a wide screen has both, an upright one goes over to them.)
    this.showPlace(t, JungleScene.SHOWN, true);
  }

  private elfActor(): Actor {
    if (!this.elf) {
      this.lazyModel("elfe.glb", () => {
        if (!this.elf?.root.userData.standIn) return;
        const pos = this.elf.root.position.clone();
        const vis = this.elf.root.visible;
        this.scene.remove(this.elf.root);
        this.elf = null;
        const e = this.elfActor();
        e.root.position.copy(pos);
        e.root.visible = vis;
      });
      // (Until her model is there she is not seen, rather than a pink box.)
      this.elf = this.actor("Elfe", "elfe.glb", () => new THREE.Group(), true);
      // Her size: at the models' common scale she stood shorter than the gnomes (2026-11-11 23:17 "she looks
      // smaller than the Diggles, that's bad"); The engine draws her model at scale 2.0 (docs/engine-re.md,
      // "The scripted camera" section's note on the elf).
      this.elf.root.scale.setScalar(2);
      this.elf.root.visible = false;
      this.play(this.elf, "standanim");
      // As the engine draws her (docs/engine-re.md "How the elf is drawn"): by her own routine with a fixed light, so
      // a cave never darkens her; her body a second time added on top (elfe.3db's third submesh, model_additive: no
      // depth write, unlit), which makes her glow.
      let k = 0;
      let mesh: THREE.Mesh | null = null;
      let hand: Links | null = null;
      const model = this.elf.root.children[0];
      model?.traverse((o) => {
        const all = (o.userData as { links?: Record<string, Links> }).links;
        if (all?.["1"]) hand = all["1"];
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if (!mesh && m.morphTargetInfluences) mesh = m;
        const map = (m.material as THREE.MeshStandardMaterial).map;
        m.material = k === 2 ? new THREE.MeshBasicMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }) : new THREE.MeshBasicMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
        if (k === 2) m.renderOrder = 3;
        k++;
      });
      this.elf.root.userData.sparks = model && mesh && hand ? { model, mesh, hand } : null;
    }
    return this.elf;
  }

  /**
   * The elf's sparkles (docs/engine-re.md "How the elf is drawn": the engine): two sources of particle type 13 she
   * carries (the model's link points 0 and 1: its origin and her hand), two particles a frame each, so she trails
   * them as she flies; they drift by her flight's clip (up while she hovers, back and up as she flies sideways).
   */
  private elfSparks = 0;
  private sparkle(e: Actor, dt: number) {
    this.elfSparks += dt * 12;
    if (this.elfSparks < 1) return;
    const n = Math.min(3, Math.floor(this.elfSparks));
    this.elfSparks -= Math.floor(this.elfSparks);
    const c = e.playing;
    const dir: [number, number, number] = c.startsWith("fliegen_links") ? [0.05, -0.05, 0] : c.startsWith("fliegen_rechts") ? [-0.05, -0.05, 0] : c.startsWith("fliegen_hoch") ? [0, 0, 0] : c.startsWith("fliegen_runter") ? [0, -0.1, 0] : [0, -0.05, 0];
    const at = [e.root.position.clone()];
    const sp = e.root.userData.sparks as { model: THREE.Object3D; mesh: THREE.Mesh; hand: Links } | null | undefined;
    if (sp) {
      const p = this.linkPose(sp.mesh, sp.hand);
      at.push(sp.model.localToWorld(new THREE.Vector3(p[0], p[1], p[2])));
    }
    for (const a of at) this.particles.burst(13, a, dir, 2 * n);
  }

  /**
   * How much farther the camera stands back for the window's shape. An upright screen sees fewer tiles across: a little
   * farther, so a tunnel still fits (a narrow phone in a cutscene goes over to what it summons instead, showPlace). A
   * cutscene on a screen narrower than the original's 4:3 sees as much across as the original did: its script frames
   * for that, and in a smaller desktop window the elf's rings appeared off the picture (2026-11-15).
   */
  private stepBack(a: number): number {
    const upright = Math.sqrt(Math.max(1, 1 / a));
    return this.cutscene && a >= 1 ? Math.max(upright, 4 / 3 / a) : upright;
  }

  /** The camera to a place (the original's set_viewpos: zoom 1..2.5 is R = zoom·16 − 10 off, dx its tilt, dy its turn):
   * at once, or gliding at `speed`. */
  /** Half the width the scripted camera sees at a zoom (sq_camera's R = zoom · 16 - 10), at its look-at, world units. */
  halfWidthAt(zoom: number): number {
    const a = this.camera.aspect || 16 / 9;
    const dist = Math.max(4, zoom * 16 - 10) * LENS * this.stepBack(a);
    return dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * a;
  }

  cameraTo(at: [number, number, number], zoom: number, dx: number, dy: number, speed: number | null, curve?: CamCurve) {
    this.cutscene = true;
    const p = this.world(at);
    // `at` is the place set_viewpos is given: the sequencer (sq_camera) has already taken 0.75 off its y, three
    // quarters of a tile above the actor's feet; set_viewpos itself adds no lift (the engine). Until 2026-12-03 we
    // lifted it here a second time, so every scene framed its actors 0.75 tile low, cut at the bottom with sky to
    // spare on top (the owner: "stuff cropped on the bottom and too much space on top"). The engine's view
    // (the engine, Diggles-Unity DigglesCameraController.ApplyToCamera, from the disassembly): it looks at the front
    // plane (height 14) whatever the place's depth, from R = zoom · 16 - 10, tilted by dx up and dy sideways, dy
    // turning the other way than a plain yaw (eye x = R · cos dx · -sin dy).
    // set_viewpos centres the point at its own depth, not the front plane's: the look-at is shifted by
    // (14 - z) · 1.5/π · tan of each angle (engine-re.md "The scripted camera: set_viewpos and the view matrix").
    const deep = (14 - Math.max(0, Math.min(14, at[2]))) * (1.5 / Math.PI);
    p.x -= deep * Math.tan(dy);
    p.y -= deep * Math.tan(dx);
    const target = { x: p.x, y: p.y, dist: Math.max(4, zoom * 16 - 10), yaw: -dy, pitch: -dx - JungleScene.TILT, rate: Math.max(0.2, speed ?? 1) * 1.2 };
    if (speed === null) {
      Object.assign(this.look, { x: target.x, y: target.y, dist: target.dist, yaw: target.yaw, pitch: target.pitch });
      this.glideTo = null;
    } else {
      // The engine's move (engine-re.md "The camera move"): a way-over-time curve of keys (way, speed), the speed
      // linear in time between keys, played at 2 · speed curve units a second: T / (2 · speed) seconds whatever the
      // distance (the default curve 4.10 units: fast, then creeping in; `inout` 2.86: at rest at both ends).
      const c = curve ?? { v0: 1, keys: [[0.5, 0.3], [1, 0]] as [number, number][] };
      const keys: { s: number; v: number; t: number }[] = [{ s: 0, v: c.v0, t: 0 }];
      for (const [s1, v1] of c.keys) {
        const k = keys[keys.length - 1];
        const t1 = k.t + (2 * (s1 - k.s)) / (k.v + v1);
        if (t1 > k.t && Number.isFinite(t1)) keys.push({ s: s1, v: v1, t: t1 });
      }
      const L = this.look;
      this.glideTo = { ...target, curve: { from: { x: L.x, y: L.y, dist: L.dist, yaw: L.yaw, pitch: L.pitch }, t0: this.castClock, rate: 2 * Math.max(0.001, speed), keys } };
    }
  }

  /**
   * The screen's shake (screenvibe; docs/engine-re.md "Cutscene effects the jungle uses"): its strength rises over
   * `att` seconds, holds `sus`, falls over `dec`; the look-at moves by sin(frx · now) · amx · strength across and
   * sin(fry · now) · amy · strength up, in tiles. A new one replaces the old.
   */
  private vibe: { t0: number; att: number; sus: number; dec: number; amx: number; frx: number; amy: number; fry: number } | null = null;
  shake(att: number, sus: number, dec: number, amx: number, frx: number, amy: number, fry: number) {
    this.vibe = { t0: this.castClock, att, sus, dec, amx, frx, amy, fry };
  }
  private vibeNow(): [number, number] {
    const v = this.vibe;
    if (!v) return [0, 0];
    const t = (this.castClock - v.t0) / 1000;
    if (t > v.att + v.sus + v.dec) return (this.vibe = null), [0, 0];
    const k = t < v.att ? t / v.att : t < v.att + v.sus ? 1 : 1 - (t - v.att - v.sus) / Math.max(1e-6, v.dec);
    const now = this.castClock / 1000;
    return [Math.sin(v.frx * now) * v.amx * k, Math.sin(v.fry * now) * v.amy * k];
  }

  /** A scene's `do_wait camera` waits on it (sequencer.tcl: `[get_camerafollowdist] > 4.0 || [get_cameramoving]`). */
  cameraBusy(): boolean {
    return this.glideTo !== null || this.followGap() > 4;
  }

  /**
   * The camera following a thing, as the engine does (read 2026-12-03: set_camerafollow the engine sets the thing
   * and the zoom, at once and at most 2.5; The engine moves the camera every drawn frame, 25 a second, while no
   * move is on): a damped spring towards the thing's place 0.8 tile above its feet plus a second of its own way
   * ahead (its speed a tick, times 10), the camera's speed kept to 0.85 a frame and pulled by 0.005 of the gap; and
   * the view leans into the camera's way (tilt -0.5 - 4.5 x its speed up, turn 4.5 x its speed across, each at most
   * 4, eased by 0.035 a frame, together at most 0.7). The one follow of a scene's `sq_camera follow`, F8 and the steam
   * cart's camera (`set_camerafollow this 1.75`). Until then F8 and the cart snapped the view onto the thing every
   * frame half a tile up, and a scene's follow glided once to where its actor stood, so a walking actor left the
   * picture (the fairies' first scene, clip_008, follows a gnome for nine seconds).
   */
  private followed: { at: () => THREE.Vector3 | null; vx: number; vy: number; last: THREE.Vector3 | null } | null = null;

  /** The camera follows the thing at `at` (its feet, ours; null while it can't be seen: the camera holds) from now on,
   * at `zoom` (0: as it is), or no longer (null). */
  follow(at: (() => THREE.Vector3 | null) | null, zoom = 0) {
    this.followed = at ? { at, vx: 0, vy: 0, last: null } : null;
    if (at && zoom > 0) this.look.dist = Math.max(4, Math.min(2.5, zoom) * 16 - 10);
  }

  /** A cast member followed by the scene's camera (sq_camera follow), or none (`null`: sq_camera stop, fix, move). */
  castFollow(key: string | null, zoom: number) {
    this.follow(key === null ? null : () => (key === "elf" ? this.elf : this.cast.get(key)?.a ?? this.castActor(key))?.root.position.clone() ?? null, zoom);
  }

  /** A gnome (or thing) of the state followed: F8. */
  followThing(id: number | null) {
    this.follow(id === null ? null : () => (this.gnomes.get(id) ?? this.things.get(id))?.root.position.clone() ?? null);
  }

  /** The steam cart followed at zoom 1.75 (its camera), or no longer; it is lost from view on its way round behind the wall. */
  followLore(on: boolean) {
    this.follow(on ? () => { const c = this.lore?.cart.root; return c && c.position.z > 7.5 ? c.position.clone() : null; } : null, 1.75);
  }

  /** How far the camera is from where it follows to (get_camerafollowdist), 0 when it follows nothing. */
  private followGap(): number {
    const p = this.followed?.at();
    return p ? Math.hypot(this.look.x - p.x, this.look.y - (p.y + 0.8)) : 0;
  }

  /** One step of the follow (the engine) over `dt` seconds, as that many of the engine's frames. */
  private followStep(dt: number) {
    const F = this.followed;
    if (!F || this.glideTo || dt <= 0) return;
    const p = F.at();
    if (!p) return void (F.last = null);
    const f = Math.min(5, dt * 25);
    // The thing's own way, a second ahead; a jump (a beam) is none.
    let [ax, ay] = [0, 0];
    if (F.last && Math.hypot(p.x - F.last.x, p.y - F.last.y) < 2) [ax, ay] = [(p.x - F.last.x) / dt, (p.y - F.last.y) / dt];
    F.last = p;
    const L = this.look;
    const keep = Math.pow(0.85, f);
    F.vx = F.vx * keep + (p.x + ax - L.x) * 0.005 * f;
    F.vy = F.vy * keep + (p.y + 0.8 + ay - L.y) * 0.005 * f;
    L.x += F.vx * f;
    L.y += F.vy * f;
    // (Ours: y up, the pitch past the camera's own tilt, the yaw the other way: viewNow.)
    const ease = 1 - Math.pow(1 - 0.035, f);
    const four = (v: number) => Math.max(-4, Math.min(4, v));
    let tilt = -(L.pitch + JungleScene.TILT);
    let turn = -L.yaw;
    tilt += (four(F.vy * 4.5 - 0.5) - tilt) * ease;
    turn += (four(F.vx * 4.5) - turn) * ease;
    const lean = Math.hypot(tilt, turn);
    if (lean > 0.7) (tilt *= 0.7 / lean), (turn *= 0.7 / lean);
    L.pitch = -tilt - JungleScene.TILT;
    L.yaw = -turn;
  }

  /** The camera as the original's get_view has it: the front plane's point it looks at (x, y), zoom, tilt, turn;
   * `target`, where its glide ends (get_view 1). */
  viewNow(target = false): [number, number, number, number, number] {
    const L = (target && this.glideTo) || this.look;
    return [L.x - this.ox, -L.y - this.oy, (L.dist + 10) / 16, -(L.pitch + JungleScene.TILT), -L.yaw];
  }

  /**
   * set_view outside a scene (the Introduction's lessons): the camera to a view, gliding there or at once; with a depth,
   * set_viewpos: the place itself centred at its depth, as cameraTo (the engine), without the sequencer's
   * three-quarter-tile lift. The player keeps the camera unless it is held (holdView).
   */
  viewTo([x, y, zoom, tilt, turn]: [number, number, number, number, number], z?: number, glide = true) {
    const p = this.world([x, y, 14]);
    if (z !== undefined) {
      const deep = (14 - Math.max(0, Math.min(14, z))) * (1.5 / Math.PI);
      p.x -= deep * Math.tan(turn);
      p.y -= deep * Math.tan(tilt);
    }
    const target = { x: p.x, y: p.y, dist: Math.max(4, zoom * 16 - 10), yaw: -turn, pitch: -tilt - JungleScene.TILT };
    if (glide) this.glideTo = { ...target, rate: 2.4 };
    else Object.assign(this.look, target), (this.glideTo = null), (this.heldLook = { ...this.look });
  }

  /**
   * viewlock: the player's camera held (the Introduction's lessons while the elf shows something). Whatever moved it
   * between two pictures (a drag, the wheel, a key, the map, a news line) is undone at the next; only the lessons'
   * own moves (viewTo) go on.
   */
  private viewHeld = false;
  private heldLook: { x: number; y: number; dist: number; yaw: number; pitch: number } | null = null;
  holdView(on: boolean) {
    if (on && !this.viewHeld) this.heldLook = { ...this.look };
    this.viewHeld = on;
  }

  /**
   * The Introduction's lessons on an upright screen. Their camera orders frame for the original's 4:3 picture (the elf
   * two tiles left of Charly, who wanders up to six tiles off while she teaches the camera), and an upright phone sees
   * less than half of that across: the two stood at its edges, and he walked out of it. While the camera is the
   * lessons' (from their last order, a scene's end or her next line until the player moves it), the picture is moved
   * across and stood back, never past the original's own picture, so that the elf and the lesson's gnome are in it
   * where the original's picture would have held them (the gnome first where both don't fit). Only the picture: `look`, which the lessons read back as the camera (their checks count its moves),
   * stays theirs; the player's first move takes the camera as it is shown (fitTaken). `who` null: no lessons (or a
   * scene, which frames for itself: showSpeaker), the framing gone.
   */
  private fit = { dx: 0, k: 1, on: false };
  private fitSeen: number[] | null = null;
  frameLessons(who: { gnome?: number; elf: boolean } | null, engage: boolean, dt: number) {
    const f = this.fit;
    if (!who) return void (Object.assign(f, { dx: 0, k: 1, on: false }), (this.fitSeen = null));
    // (A new start: what moved the camera before it, a scene's end putting it back say, is not the player's move.)
    if (engage) (f.on = true), (this.fitSeen = null);
    const a = this.camera.aspect || 1;
    let to = { dx: 0, k: 1 };
    if (f.on && a < 1) {
      const L = this.look;
      // Half the width seen now round the look, and the original's at this distance (0.8 rad across, set_fov).
      const half = L.dist * LENS * this.stepBack(a) * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * a;
      const orig = L.dist * Math.tan(0.4);
      const xs: number[] = [];
      const g = who.gnome !== undefined ? this.gnomes.get(who.gnome) : undefined;
      if (g?.root.visible) xs.push(g.root.position.x - L.x);
      if (who.elf && this.elf?.root.visible) xs.push(this.elf.root.position.x - L.x);
      // (Only what the original's picture held; in the middle four fifths, clear of the page's buttons.)
      const near = xs.filter((x) => Math.abs(x) <= orig);
      const fitTo = (xs: number[]) => {
        const lo = Math.min(...xs) - 0.7;
        const hi = Math.max(...xs) + 0.7;
        const k = Math.max(1, (hi - lo) / 2 / (0.8 * half));
        const H = 0.8 * half * k;
        return { dx: Math.max(hi - H, Math.min(lo + H, 0)), k };
      };
      const kMost = Math.max(1, orig / half);
      if (near.length) to = fitTo(near);
      if (to.k > kMost && near.length > 1) to = fitTo(near.slice(0, 1));
      to.k = Math.min(to.k, kMost);
    }
    const r = Math.min(1, dt * 2.5);
    f.dx += (to.dx - f.dx) * r;
    f.k += (to.k - f.k) * r;
  }

  /** The lessons' framing given up (the lessons over): the camera, as it is shown, is the player's. */
  fitFold() {
    const f = this.fit;
    const L = this.look;
    L.x += f.dx;
    L.dist = Math.max(ZOOM.min, Math.min(ZOOM.max, L.dist * f.k));
    Object.assign(f, { dx: 0, k: 1, on: false });
  }

  /** The player moved the camera since the last picture (a drag, the wheel, a key, the map, a name tapped): the
   * lessons' framing is theirs from now, as it is shown. */
  private fitTaken() {
    const L = this.look;
    const seen = this.fitSeen;
    if (!this.fit.on || !seen || this.cutscene) return;
    if (![L.x, L.y, L.dist, L.yaw, L.pitch].every((v, i) => Math.abs(v - seen[i]) < 1e-6)) this.fitFold();
  }

  private castFrame(dt: number) {
    const now = this.castClock;
    if (this.viewHeld && this.heldLook && !this.cutscene) Object.assign(this.look, this.heldLook);
    this.fitTaken();
    const g = this.glideTo;
    // The camera's way goes by the cast's clock, as the scene's lines do: a slow device's long frames don't leave it
    // behind its scene (a `do_wait camera` that outlasted the fairies' whole water scene at 4 pictures a second).
    const gdt = this.cutscene ? Math.min(1, Math.max(0, (now - this.glideClock) / 1000)) : dt;
    this.glideClock = now;
    // (The cast's glides and falls go by its clock too: castVel, castFall.)
    const cdt = Math.min(0.25, Math.max(0, (now - this.fallClock) / 1000));
    this.fallClock = now;
    if (g?.curve) {
      const c = g.curve;
      const p = ((now - c.t0) / 1000) * c.rate;
      const last = c.keys[c.keys.length - 1];
      let f = 1;
      if (p < last.t && last.s > 0) {
        const i = Math.max(1, c.keys.findIndex((k) => k.t > p));
        const a = c.keys[i - 1];
        const b = c.keys[i];
        const tau = p - a.t;
        const v = (b.v * tau + a.v * (b.t - a.t - tau)) / (b.t - a.t);
        f = (a.s + 0.5 * (a.v + v) * tau) / last.s;
      }
      const L = this.look;
      for (const key of ["x", "y", "dist", "yaw", "pitch"] as const) L[key] = c.from[key] + (g[key] - c.from[key]) * f;
      if (f >= 1) this.glideTo = null;
    } else if (g) {
      const k = 1 - Math.exp(-gdt * g.rate);
      const L = this.look;
      L.x += (g.x - L.x) * k;
      L.y += (g.y - L.y) * k;
      L.dist += (g.dist - L.dist) * k;
      L.yaw += (g.yaw - L.yaw) * k;
      L.pitch += (g.pitch - L.pitch) * k;
      // (Its turn and tilt come too: a correction of the angles alone was a jump.)
      if (Math.hypot(g.x - L.x, g.y - L.y) < 0.05 && Math.abs(g.dist - L.dist) < 0.1 && Math.abs(g.yaw - L.yaw) < 0.01 && Math.abs(g.pitch - L.pitch) < 0.01) Object.assign(L, { x: g.x, y: g.y, dist: g.dist, yaw: g.yaw, pitch: g.pitch }), (this.glideTo = null);
    }
    this.followStep(gdt);
    if (this.viewHeld) this.heldLook = { ...this.look };
    for (const [key, c] of this.cast) {
      // (A thing the state draws, made again meanwhile by its sync: its model came in.)
      if (this.drawnBy(key[0])) {
        const now = this.castActor(key);
        if (now && now !== c.a) c.a = now;
      }
      c.a.root.userData.cast = true;
      // (The faces of the rest of the cast: a figure, a gnome the scene summoned, as the credits' fighters.)
      if (key[0] !== "g" && c.a.root.visible) this.faceStep(key, c.a.root, dt, null);
      const p = c.a.root.position;
      // The glide set_vel gave it (castVel), between its walks.
      if (c.glide && !c.move) p.addScaledVector(c.glide, cdt);
      // What set_anim gave it: held at its frame, played once and held, or looped (castAnim `how`), until an action.
      if (c.set && !c.move) {
        this.pose(c.a, c.clip, c.set);
        let r = c.face - c.a.root.rotation.y;
        r = Math.atan2(Math.sin(r), Math.cos(r));
        c.a.root.rotation.y += r * Math.min(1, dt * 8);
        c.a.mixer?.update(0);
        continue;
      }
      if (c.then && c.once && now >= c.until) (c.clip = c.then), (c.once = false), (c.then = undefined);
      // A clip in three parts flows from its start into its loop: the scripts ask for the loop a beat after the start
      // has ended (urw_3: lookdownstart 3, lookdownstart 4, wait 0.3, then the loops, each `do_` line a tick), and the
      // stand between the two was a snap upright mid-lean (2026-11-15: "they lean for two frames or so then snap
      // back straight then lean").
      else if (c.once && now >= c.until && !c.move && /_start$/.test(c.clip) && c.a.clips.has(c.clip.replace(/_start$/, "_loop")))
        (c.clip = c.clip.replace(/_start$/, "_loop")), (c.once = false);
      let clip = c.once && now < c.until ? c.clip : c.clip.includes("loop") && !c.once ? c.clip : "";
      if (c.move) {
        const f = Math.min(1, (now - c.move.t0) / Math.max(1, c.move.dur));
        p.set(c.move.from.x + (c.move.to.x - c.move.from.x) * f, c.move.from.y + (c.move.to.y - c.move.from.y) * f, c.move.from.z + (c.move.to.z - c.move.from.z) * f);
        clip = c.move.clip;
        if (f >= 1) c.move = undefined;
      }
      if (c.carry && clip === "gehen_loop" && c.a.clips.has("gehen_kiste_loop")) clip = "gehen_kiste_loop";
      if (!clip && c.carry && c.a.clips.has("kiste_stand")) clip = "kiste_stand";
      if (!clip) clip = c.rest ?? (c.a.clips.has("stand_anim_a") ? "stand_anim_a" : c.a.clips.has("standard") ? "standard" : c.a.playing);
      this.play(c.a, clip, c.once && clip === c.clip, undefined, true);
      let r = c.face - c.a.root.rotation.y;
      r = Math.atan2(Math.sin(r), Math.cos(r));
      c.a.root.rotation.y += r * Math.min(1, dt * 8);
      c.a.mixer?.update(0);
    }
    // What falls: the scene's summoned things with their physics on, and whatever else it set so.
    for (const [key, a] of this.props) this.castFall(a, this.cast.get(key), cdt);
    for (const [key, c] of this.cast) if (!this.props.has(key)) this.castFall(c.a, c, cdt);
    const e = this.elf;
    if (e?.root.visible) {
      const m = this.elfMove;
      if (m) {
        const f = Math.min(1, (now - m.t0) / Math.max(1, m.dur));
        e.root.position.lerpVectors(m.from, m.to, f);
        // (Arrived: standing, or her landing's clip where she fell: do_elf crash.)
        if (f >= 1) (this.elfMove = null), m.then ? this.elfAnim(m.then) : this.play(e, "standanim");
      } else if (this.elfUntil && now > this.elfUntil) (this.elfUntil = 0), this.play(e, this.elfThen ?? "standanim");
      let r = (m ? e.root.rotation.y : this.elfFace) - e.root.rotation.y;
      r = Math.atan2(Math.sin(r), Math.cos(r));
      e.root.rotation.y += r * Math.min(1, dt * 6);
      this.sparkle(e, dt);
    }
  }

  /** The nearest objects of a class near the original's place (Getobjpos, Getobjref, sq_actor find): keys and places. */
  castFind(s: State, cls: string, near: [number, number, number], range: number, limit: number, owner?: number): { key: string; pos: [number, number, number] }[] {
    // The original's owners: 0 the player, n a clan (state.ts clanOf: CLAN0 + n - 1).
    const ours = (o: number) => owner === undefined || o === (owner === 0 ? this.seat : CLAN0 + owner - 1);
    const out: { key: string; pos: [number, number, number]; d: number }[] = [];
    const at = (i: number, dx = 0.5): [number, number, number] => [(i % s.w) + dx, surface(s, i), 10.8];
    const d = (p: [number, number, number]) => Math.hypot(p[0] - near[0], p[1] - near[1]);
    const push = (key: string, p: [number, number, number]) => d(p) <= range && out.push({ key, pos: p, d: d(p) });
    if (cls === "Zwerg" || cls === "PseudoZwerg") for (const g of s.gnomes) if (!g.baby && ours(g.owner)) push(`g${g.id}`, at(g.at, g.dx));
    for (const c of s.creatures) if (c.kind === cls) push(`c${c.id}`, at(c.at, c.dx));
    for (const p of s.story.actors ?? []) if (p.kind === cls) push(`p${personKey(p)}`, [(p.at % s.w) + p.dx, personY(s, p), p.z]);
    // (One kept for the scene after the rules let her go.)
    for (const [key, a] of this.people) {
      const p = a.root.userData.person as StoryPerson | undefined;
      if (p && p.kind === cls && !(s.story.actors ?? []).some((q) => personKey(q) === key)) push(`p${key}`, [(p.at % s.w) + p.dx, personY(s, p), p.z]);
    }
    for (const b of s.buildings) if (b.kind === cls) push(`b${b.id}`, [b.x + b.w / 2, surface(s, b.y * s.w + b.x), 10]);
    // The things lying about and the barrels and chests: the original's are objects of the world like any other, found
    // by class (obj_query -class -cloaked 1: gameover's two stones, made gravestones, Swf_Unq_Tit_PumpeD's coal, swf_131's
    // chest). Not found, every later actor's number was one off (gameover's hat on its stone took a stone's place). One
    // a scene brings in itself is not there yet (standsIn: the summoned stand-in is the one found).
    for (const it of s.items) {
      if (it.kind !== cls) continue;
      const drawn = this.things.get(it.id)?.root;
      if (!drawn || !this.standsIn(it, drawn.position)) push(`b${it.id}`, at(it.at, it.dx));
    }
    for (const b of s.barrels) if ((b.kind ?? "Schatztonne") === cls) push(`r${b.id}`, at(b.at, b.dx));
    // A template's named place (Info_Pos_Troll: Getobjpos in ErsterKontakt), where the template put it.
    if (cls.startsWith("Info_")) for (const p of s.story.infos ?? []) if (p.cls === cls) push(`i${cls}:${p.x}:${p.y}`, [p.x, p.y, p.z]);
    // What the state draws, by its class (its actor's): the level's doors and switches (clip_009: Getobjpos Tuer_kaserne,
    // the fairies' door the camera goes to first; the tournament's barracks doors its scenes open), the metal gate, the
    // sulphur bridge, the tournament's golden hamster (tourn_2140: `del [Getobjref Dummy_Obw_goldhamster]`), the crystal
    // world's (brains_hebel_b_148's `sq_actor find Riesenlaufrad`, kri_144's crystal gate), the lava world's, the end's.
    // (Only the doors, the switches, the gate and the hamster were found before 2026-12-03: a scene that looked for the
    // others took its next actor for that one, each after it one off.)
    for (const p of "wklf") for (const [k, a] of this.drawnBy(p)!) if (a.root.name === cls) push(`${p}${k}`, this.orig(a.root.position));
    // What the scene summoned (sq_object summon): the original's are objects of the world like any other, which its
    // scripts find again by class (sequencer.tcl sq_actor find: obj_query -class; fenris_43a summons five trolls at
    // Fenris's chair and takes them as actors 2 to 6 with `sq_actor find Troll 20 5`, then its gnome as actor 7).
    for (const [key, a] of this.props) if (a.root.userData.cls === cls) push(key, this.orig(a.root.position));
    // And the level's own scenery (fenris_43a: `Getobjpos Fenris_Stuhl`, the chair he is beamed to, and `sq_actor find
    // Fenris_Stuhl 20 1`, the chair taken as actor 1 and beamed out of his way). Not found, every later actor's
    // number was one off: the trolls stood where the script put none, and its hidden gnome hung in the air.
    const v = new THREE.Vector3();
    for (const o of this.scenery?.props.children ?? []) if (o.userData.cls === cls) push(`t${o.id}`, this.orig(o.getWorldPosition(v)));
    return out.sort((a, b) => a.d - b.d).slice(0, limit);
  }

  /** Follow a gnome: centre the camera on it. */
  /** Where a gnome is drawn on the canvas (its middle, as fractions of the canvas), or null when it isn't. */
  gnomeOnScreen(id: number): [number, number] | null {
    const a = this.gnomes.get(id);
    if (!a || !a.root.visible) return null;
    const v = a.root.position.clone();
    v.y += 0.4;
    v.project(this.camera);
    return [(v.x + 1) / 2, (1 - v.y) / 2];
  }

  centre(id: number) {
    const a = this.gnomes.get(id) ?? this.things.get(id);
    if (a) Object.assign(this.look, { x: a.root.position.x, y: a.root.position.y + 0.5 });
  }

  dispose() {
    this.renderer.dispose();
  }
}


/** An actor's turn as the engine has it (get_roty: 0 the camera, 1.57 left): how it is drawn turned, undone (castTurn;
 * a model without the half turn is turned by -roty, level3d.ts engineTurn). */
function engineYaw(a: Actor): number {
  const f = a.root.rotation.y;
  const r = a.root.userData.turns ? Math.PI - f : -f;
  return ((r % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
}

/** Where a gnome is in its change of hats (data.ts HAT_CHANGE): the clip, and the hat it shows (null: none). */
function hatPhase(g: Gnome): { clip: string; hat: Hat | null } {
  const h = g.hatting!;
  const clips = h.wall ? ["wand_muetze_ab", "wand_muetze_auf"] : ["hut_ab_kopf", "hut_ab_hand", "hut_auf_weg", "hut_auf_hand", "hut_auf_kopf"];
  const lens = h.wall ? HAT_CHANGE.wall : HAT_CHANGE.ground;
  let k = 0;
  for (let t = h.t; k < lens.length - 1 && t >= lens[k]; k++) t -= lens[k];
  // The old hat goes with the first clip (gone at once on a wall), the new one comes with the last.
  const hat = k === lens.length - 1 ? h.to : k === 0 && !h.wall ? g.hat : null;
  return { clip: clips[k], hat };
}

/**
 * What the scene's textures weigh on the graphics card (RGBA, a third more for the mipmaps), and how many of them are
 * the same picture uploaded again (one image file, several THREE.Textures): for the page's telemetry.
 */
function texSizes(scene: THREE.Object3D): { texMB: number; texUnique: number; texDupMB: number; texBySize: Record<string, number> } {
  const sizes: Record<string, number> = {};
  const seen = new Set<THREE.Texture>();
  const bySrc = new Map<string, number>();
  let bytes = 0;
  let dup = 0;
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    for (const mat of m ? (Array.isArray(m) ? m : [m]) : [])
      for (const v of Object.values(mat)) {
        if (!(v instanceof THREE.Texture) || seen.has(v)) continue;
        seen.add(v);
        const img = v.image as { width?: number; height?: number; src?: string } | undefined;
        const b = (img?.width ?? 0) * (img?.height ?? 0) * 4 * (v.generateMipmaps ? 4 / 3 : 1);
        bytes += b;
        const sz = `${img?.width}x${img?.height}`;
        sizes[sz] = (sizes[sz] ?? 0) + 1;
        const key = img?.src ?? `${img?.width}x${img?.height}:${v.uuid}`;
        if (bySrc.has(key)) dup += b;
        bySrc.set(key, (bySrc.get(key) ?? 0) + 1);
      }
  });
  return { texMB: Math.round(bytes / 1048576), texUnique: bySrc.size, texDupMB: Math.round(dup / 1048576), texBySize: sizes };
}
