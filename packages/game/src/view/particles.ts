// The original's particles (Engine/Particle.cpp) as Diggles-Unity ports them (Runtime/Engine/Particles:
// ParticleTypeTable.cs, the generic CpuParticleEmitter path, ParticlePresenter's calibration): a source gives `num`
// particles of a type a particle frame, a temporary one (`create_particlesource <type> <pos> <dir> <num> <time>`, the
// cutscenes' `do_particle create`) for its time, at most 6 s and 64 alive, one on a thing (change_particlesource,
// jungle3d sceneParticles) while it is on (docs/engine-re.md "Particle sources"); each particle spawned round the
// place by the type's shape, moving by the source's direction plus the type's jitter, pulled by its gravity, slowed
// by its drag, lifted a while if buoyant, its size and colour by its age, gone at the type's age cap; stepped at 12
// frames a second (fpsRef: the per-frame constants in wall time), drawn as additive billboards from the type's atlas
// (Texture/Misc/particle_*.tga), native sizes × 0.25.
import * as THREE from "three";
import { TGALoader } from "three/examples/jsm/loaders/TGALoader.js";

type Files = (name: string) => Promise<Uint8Array | null>;
type V3 = [number, number, number];

/** A type's facts (ParticleTypeTable.cs). Vectors per frame; gravity in our up-is-up space (negative falls). */
interface PType {
  tex: string;
  grid: number;
  alpha: number;
  shape: "point" | "box" | "sphere";
  spread?: number;
  box?: V3;
  jitter?: V3;
  /** Atlas cells: a fixed one, or random from rows [first, count] (whole grid when absent). */
  cell?: [number, number];
  rows?: [number, number];
  /** With rows: the columns [first, count] (the whole row when absent). */
  cols?: [number, number];
  /** A flip book by age: the atlas row and how many of its cells the particle goes through in its life. */
  flip?: [row: number, frames: number];
  colour: "white" | "grey" | "warm" | number;
  /** A glyph's gentle bob to the sides as it rises (the sleeper's Z; the port's Sway, 0.03 by the cosine of age / 4). */
  sway?: boolean;
  /** The type's own law, where the engine's function for it is read (below): the generic fields above then rest. */
  law?: Law;
  size: number;
  sizeJitter?: number;
  grow?: "grow" | "shrink";
  gravity?: number;
  drag?: number;
  buoyant?: number;
  age: number;
  /** Drawn as an ordinary blend (the original's mode 0x0f), not added (0x10): engine-re.md "particle modes". */
  blend?: boolean;
  /** Stopped by the ground it was given (the original's ground-collision integrator): it falls and lies. */
  ground?: boolean;
}

/** One particle. Place and speed in our space (up is up, depth halved); the rest as the engine keeps it. */
interface P {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  /** The generic types: the size it was born with (its age scales it). A law's: its size now. */
  base: number;
  cell: [number, number];
  type: PType;
  floor?: number;
  /** A law's particle: its source, its colour (what the texture is multiplied by) and its bright core (added). */
  src?: Src;
  col?: V3;
  spec?: V3;
  spin?: number;
  /** A trail's spark it follows, a stored push, and gone before its age says so. */
  parent?: P;
  aux?: THREE.Vector3;
  dead?: boolean;
  /** The ground family: it lies where it landed; the bounces it has left. */
  lain?: boolean;
  left?: number;
}

/** A source as a law sees it: where it is, its own small random walk (the engine's emitter +0x24..0x2c, y down),
 *  the kick all of one frame's particles share, how many of its particles live. */
interface Src {
  at: THREE.Vector3;
  drift: THREE.Vector3;
  kick: V3;
  walk?: [number, number, number, number];
  alive: number;
  used: number;
  /** The kill radius, squared, in the engine's units (change_particlesource's tenth word: a particle of a law that
   *  honours it dies once it is further from the source; 0 none). */
  kill?: number;
}

/**
 * A type's own law: the engine's function for it (Particle.cpp's per-type update, as Diggles-Unity's
 * CpuParticleEmitter reads each one; The engine checked here against the decompile). `born` places a new particle
 * of a source's frame, `step` moves it one frame on and ages it. Vectors of the original (y down) go through `w`.
 */
interface Law {
  /** The source's random walk: the divisors of its three steps and what it keeps of itself a frame. */
  walk?: [number, number, number, number];
  /** A frame gives one less, as many or one more than asked (the engine's num - 1 + rand % 3). */
  about?: boolean;
  /** The most of a source's particles alive when the caller names none (the scripts' pool size). */
  most?: number;
  /** Each of a frame's tries gives a particle only by this chance (type 22: a quarter). */
  chance?: number;
  /** A particle further from its source than the source's kill radius dies (the engine's `+0x60` test). */
  radius?: boolean;
  born(p: P, dir: V3, s: Src): void;
  step(p: P, s: Src, add: (child: P) => void): void;
}

const n = (m: number) => Math.floor(Math.random() * m);
const s16 = () => n(16) - 8;
const w = (x: number, y: number, z: number) => new THREE.Vector3(x, -y, z * 0.5);
const byte = (v: number) => Math.max(0, Math.min(255, v)) / 255;
/** A smoke's age at birth: the engine's (rand & 7) + rand % 12, so a source's puffs don't pulse together. */
const young = () => n(8) + n(12);
const turn = (p: P, by: number) => (p.spin = (p.spin ?? 0) + ((p.spin ?? 0) >= 0 ? by : -by));

/**
 * Fire (types 0, 2, 3: the engine): born on a disc of (0..99)/`ring` round the source,
 * rising by (0..9)/`rise[0]` + `rise[1]` a frame, pulled back to the source's column by 8 % a frame, swayed by the
 * source's walk × `couple`, lifted for its first `lift` frames. With `rows` its picture runs along the atlas row it
 * drew (one of the first `rows`) from column 7 to 0 by its age squared, a bright ball shrinking to an ember; without,
 * one of the first row's four. White by the texture, a little less red and green and a blue core while young and
 * near the column, faded out over its second half. Its size never changes.
 */
function fire(ring: number, rise: [number, number], lift: number, couple: number, rows: number, size?: number): Law {
  return {
    walk: [8200, 9500, 8200, 0.9],
    radius: true,
    born(p, dir, s) {
      const ang = (n(360) / 180) * Math.PI;
      const rad = n(100) / ring;
      p.pos.add(w(Math.cos(ang) * rad, n(10) / 200, Math.sin(ang) * rad));
      const more = rows === 3 ? 1 + Math.random() : 1;
      p.vel = w(dir[0] * more + s16() / 800, dir[1] * more - (n(10) / rise[0] + rise[1]), dir[2] * more + s16() / 800);
      p.base = size ?? (rows === 3 ? 1.15 : 2.15);
      p.cell = rows ? [7, n(rows)] : [n(4), 0];
    },
    step(p, s) {
      p.pos.add(p.vel);
      p.pos.x = (s.at.x * 8 + p.pos.x * 92) / 100;
      p.pos.z = (s.at.z * 8 + p.pos.z * 92) / 100;
      if (rows) p.cell = [Math.max(0, Math.min(15, (31 - ((p.age * p.age) >> 5)) >> 2)), p.cell[1]];
      p.vel.add(w(s.drift.x, s.drift.y, s.drift.z).multiplyScalar(couple));
      if (p.age < lift) p.vel.y += (0.5 + Math.random() * 0.5) * 0.0008;
      const near = (0.1 - Math.min(0.1, Math.abs(p.pos.x - s.at.x))) * 8;
      const i = Math.round(Math.max(0, Math.min(5, 16 - p.age)) * near);
      const d = 1 - Math.max(0, Math.min(1, (p.age - 16) / 16));
      p.col = [((255 - 20 * i) / 255) * d, ((255 - 20 * i) / 255) * d, d];
      p.spec = [0, 0, byte(30 * i)];
      p.age++;
    },
  };
}

/**
 * Smoke (types 6, 9, 11, 12: the engine): white puffs that walk their
 * atlas row by age (the fading is drawn into the row), born at the source's point (11: on a disc of (0..79)/`disc`)
 * a little into their life, moving by the source's direction (with `kick` plus the frame's shared kick of ±8/140
 * and their own ±8/400), then each frame slowed to 90/`out` of their speed and pushed by four times the source's
 * walk with a lift of `lift` (12 instead only takes `couple` of the walk), growing by `grow`, turning ever faster.
 */
function smoke(o: { walk: [number, number, number, number]; kick?: boolean; disc?: number; size: number; grow: number; out?: number; lift?: number; couple?: number; spin: number; young?: number; cell: (age: number) => [number, number] }): Law {
  return {
    walk: o.walk,
    about: true,
    radius: true,
    born(p, dir, s) {
      if (o.disc) {
        const ang = (n(360) / 180) * Math.PI;
        const rad = n(80) / o.disc;
        p.pos.add(w(Math.sin(ang) * rad, n(10) / 200, Math.cos(ang) * rad));
      }
      p.vel = o.kick ? w(dir[0] + s.kick[0] + s16() / 400, dir[1] + s.kick[1] + s16() / 400, dir[2] + s.kick[2] + s16() / 400) : w(dir[0], dir[1], dir[2]);
      p.base = o.size;
      p.age = o.young ? n(o.young) : young();
      p.spin = o.kick ? -s.kick[0] : -s16() / 140;
      p.cell = o.cell(p.age);
    },
    step(p, s) {
      p.pos.add(p.vel);
      if (o.out) p.vel.multiplyScalar(90).add(w(s.drift.x * 4, s.drift.y * 4 - (o.lift ?? 0), s.drift.z * 4).multiplyScalar(10)).divideScalar(o.out);
      else p.vel.add(w(s.drift.x, s.drift.y, s.drift.z).multiplyScalar(o.couple ?? 0));
      p.base += o.grow;
      turn(p, o.spin);
      p.cell = o.cell(p.age);
      p.age++;
    },
  };
}

const GOLD: V3 = [1, 0xe0 / 255, 0x60 / 255];
/**
 * The magic's sparks with their trails (type 13, the engine): a spark flies from the source's point by the
 * direction plus a random throw of up to 49/850, sinks a little, and for its 24 frames goes from white through
 * magenta to purple, leaving a small golden spark behind each frame; those are drawn after it, twinkle out by
 * chance (about 9 % a frame) and are gone at 65.
 */
const SPARKLE: Law = {
  most: 128,
  born(p, dir) {
    const th = (n(360) / 180) * Math.PI;
    const ph = (n(180) / 180) * Math.PI;
    const r = n(50) / 850;
    p.vel = w(Math.sin(th) * r + dir[0], Math.sin(ph) * r + dir[1], Math.cos(th) * r + dir[2]);
    p.base = 2;
    p.age = n(10);
    p.cell = [2, 3];
    p.col = GOLD;
  },
  step(p, _s, add) {
    turn(p, 0.08);
    p.vel.add(w(s16() / 6000, (n(16) - 10) / 6000, s16() / 6000));
    p.pos.add(p.vel);
    if (p.parent) {
      const g = byte((64 - p.age) * 20);
      p.spec = [g, g, g];
      if (!p.parent.dead && p.parent.age > 0 && p.parent.age < 24) p.vel.multiplyScalar(0.8).add(p.parent.pos.clone().sub(p.pos).multiplyScalar(0.2));
      if (Math.random() < 3000 / 32768) (p.age = 63), (p.base = 0.3), (p.spec = [1, 1, 1]);
    }
    p.col = GOLD;
    p.age++;
    if (p.age < 24) {
      const g = byte((32 - p.age) * 25);
      p.spec = [g, g, g];
      p.vel.y -= 0.005;
      p.col = [byte((24 - p.age) * 32), byte((8 - p.age) * 32), byte((24 - p.age) * 16)];
      add({ pos: p.pos.clone(), vel: new THREE.Vector3(), age: 25, base: 0.3, cell: [2, 3], type: p.type, parent: p, col: GOLD, spec: [0, 0, 0], spin: 0 });
    } else if (p.age === 24) p.dead = true;
  },
};

/**
 * The shimmering cloud (type 14, the engine): born in a ball as wide as the direction is long, a small throw that
 * leans up, slowed by 2 % a frame, slowly growing, its picture scanning the atlas (a column every 4 frames, a row
 * every 16); its grey core is the byte of (64 - age) × 25, and the byte's wrapping is the shimmer.
 */
const SHIMMER: Law = {
  born(p, dir) {
    const u = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(Math.random() * Math.hypot(dir[0], dir[1], dir[2]));
    p.pos.add(w(u.x, u.y, u.z));
    p.vel = w(s16() / 500, (n(16) - 16) / 500, s16() / 500);
    p.base = 2;
    p.age = young();
    p.spin = p.vel.x;
  },
  step(p) {
    p.pos.add(p.vel);
    p.vel.multiplyScalar(0.98);
    p.base += 0.015;
    turn(p, 0.002);
    p.cell = [(p.age >> 2) % 4, p.age >> 4];
    const g = (((64 - p.age) * 25) & 255) / 255;
    p.spec = [g, g, g];
    p.age++;
  },
};

/**
 * A workshop's dust (type 19, "Staub", the engine): it stands where it is born, in a box the direction spans
 * (up from the source by its y), any size up to 3.5, swelling by 3 % a frame for its first 48 frames; after that it
 * spreads outward from the source while near its level, else sinks. One of the three grey swirls, slowly turning.
 */
const DUST: Law = {
  about: true,
  born(p, dir, s) {
    p.pos.add(w(dir[0] * (Math.random() - 0.5), -dir[1] * Math.random(), dir[2] * (Math.random() - 0.5)));
    p.base = Math.random() * 3.5;
    p.age = young();
    p.spin = Math.random() * Math.PI * 2;
    p.cell = [n(3), 1];
    const to = p.pos.clone().sub(s.at);
    const f = Math.hypot(to.x, to.z) / 100;
    p.aux = new THREE.Vector3(f * to.x, 0, f * to.z);
  },
  step(p, s) {
    turn(p, 0.01);
    p.age++;
    if (p.age < 49) p.base *= 1.03;
    else if (p.pos.y <= s.at.y + 0.5) p.pos.add(p.aux!);
    else p.pos.y -= 0.005;
  },
};

/** The brown cloud of dirt (type 20, the engine): a box of ±0.4, thrown ±0.04, shrinking, slowed by 5 % a frame. */
const DIRT: Law = {
  about: true,
  born(p, dir) {
    p.pos.add(w(s16() / 20, s16() / 20, s16() / 20));
    p.vel = w(dir[0] + s16() / 200, dir[1] + s16() / 200, dir[2] + s16() / 200);
    p.base = 1.7;
    p.age = young();
    p.spin = Math.random() * Math.PI * 2;
    p.col = [0x7f / 255, 0x75 / 255, 0x3f / 255];
    p.cell = [n(2), 2];
  },
  step(p) {
    p.pos.add(p.vel);
    p.base = Math.max(0, p.base - 0.03);
    p.vel.multiplyScalar(0.95);
    turn(p, 0.01);
    p.age++;
  },
};

/**
 * Spray (type 21, the baths' and the water ring's mist, the engine): thrown up out of a small box (up by 1..16
 * of 185ths a frame, sideways ±8/180), then pulled down by 0.01 a frame; one of the two rows of splashes, walked a
 * column every 4 frames; born anywhere in its 32 frames of life.
 */
const MIST: Law = {
  born(p, dir) {
    p.pos.add(w(s16() / 180, s16() / 180, s16() / 180));
    p.vel = w(dir[0] + s16() / 180, dir[1] + (n(16) - 16) / 185, dir[2] + s16() / 180);
    p.base = 2.5;
    p.age = n(32);
    p.spin = Math.random() * Math.PI * 2;
    p.cell = [p.age >> 2, n(2)];
  },
  step(p) {
    turn(p, 0.06);
    p.pos.add(p.vel);
    p.cell = [p.age >> 2, p.cell[1]];
    p.vel.y -= 0.01;
    p.age++;
  },
};

/**
 * The ground family (types 1, 8, 10, 15, 17, 18, 26: the engine,
 * The engine, as Diggles-Unity's CpuParticleEmitter reads them): what flies until it
 * meets the ground and then lies there or bounces. The engine tests its terrain's height map; here the ground is the
 * floor the caller names (a workshop's, a digger's), and the pull down and the dull bounce (0.3) are the port's, which
 * stand for the rough rock that catches a chip there. With no floor named it flies till its age ends it.
 */
const landed = (p: P) => p.floor !== undefined && p.pos.y <= p.floor;
const lie = (p: P) => ((p.pos.y = p.floor!), p.vel.set(0, 0, 0), (p.lain = true));
/** Off the floor again while it has bounces and speed left, else it lies. True once it lies. */
function bounce(p: P): boolean {
  if (!landed(p)) return false;
  if ((p.left ?? 0) > 0 && p.vel.lengthSq() > 0.01) {
    p.vel.y = -p.vel.y;
    p.vel.multiplyScalar(0.3);
    p.left!--;
    p.pos.y = p.floor! + 0.01;
    return false;
  }
  lie(p);
  return true;
}
/** The tail three of them share: shrinking by 2 % a frame after its 50th. */
const dwindle = (p: P) => {
  if (p.age > 50) p.base *= 0.98;
  p.age++;
};

/**
 * Crumbs of rock (type 1): pieces out of a box, turning by their speed, falling to the ground. The engine's own are
 * big (2.5), thrown hard (±0.27 a frame) and stick to the rock they meet for the rest of their 100 frames; on our flat
 * floor that was a heap of big grey lumps lying about after every tile (2026-11-22 "the big gray grains dropping
 * on dig look terrible"). So by his eye: small ones, thrown gently, gone within a few frames of landing.
 */
const CRUMB: Law = {
  born(p, dir) {
    p.pos.add(w(s16() / 60, s16() / 60, s16() / 60));
    p.vel = w(dir[0] + s16() / 130, dir[1] + s16() / 130, dir[2] + s16() / 160);
    p.base = 0.7 + n(8) / 16;
    p.age = n(32);
    p.spin = 0;
    p.cell = [n(8), 0];
  },
  step(p) {
    if (!p.lain) {
      p.spin = (p.spin ?? 0) + p.vel.length();
      p.vel.y -= 0.01;
      p.pos.add(p.vel);
      if (landed(p)) lie(p);
      p.age++;
    } else {
      p.base *= 0.8;
      p.age = p.base < 0.15 ? 1000 : p.age + 1;
    }
  },
};

/** Settling dust (type 8) and the slow drip (type 10, one a frame): small, sinking by their throw alone, sticking. */
function settle(drip: boolean): Law {
  return {
    born(p, dir) {
      if (drip) p.vel = w(dir[0] + s16() / 450, dir[1], dir[2] + s16() / 450);
      else {
        const a = (n(360) / 180) * Math.PI;
        const b = (n(360) / 180) * Math.PI;
        p.pos.add(w(Math.sin(a) * 0.02, Math.sin(b) * 0.02, Math.cos(a) * 0.02));
        p.vel = w(dir[0] + s16() / 180, dir[1] + (20 - n(16)) / 180, dir[2] + s16() / 180);
      }
      p.base = 0.4;
      p.age = n(32);
      p.spin = 0;
      p.cell = drip ? [n(6), 6] : [n(16), n(4)];
    },
    step(p) {
      if (!p.lain) {
        p.spin = (p.spin ?? 0) + p.vel.length();
        p.pos.add(p.vel);
        if (landed(p)) lie(p);
      }
      dwindle(p);
    },
  };
}

/** A glob (type 15, the spitting plant's): a drop falling as it was thrown, splattering a little, a splat where it lands. */
const GLOB: Law = {
  born(p, dir) {
    const a = (n(360) / 180) * Math.PI;
    const b = (n(360) / 180) * Math.PI;
    const r = n(5) / 180;
    p.pos.add(w(Math.sin(a) * r, Math.sin(b) * r, Math.cos(a) * r));
    p.vel = w(dir[0], dir[1], dir[2]);
    p.base = 0.6;
    p.age = n(32);
    p.spin = 0;
    p.cell = [8 + n(6), 6];
  },
  step(p) {
    if (!p.lain) {
      p.pos.add(p.vel);
      p.vel.x += Math.random() * 0.01;
      p.vel.z += Math.random() * 0.005;
      p.spin = (p.spin ?? 0) + p.vel.length();
      if (landed(p)) lie(p), (p.cell = [14 + n(2), 6]);
    }
    dwindle(p);
  },
};

/** Sparks (type 18): yellow, drawn along their flight, pulled down, off the ground up to four times; they fade to red. */
const SPARK: Law = {
  born(p, dir) {
    p.pos.x += s16() / 128;
    p.vel = w(dir[0] + s16() / 430, dir[1] + s16() / 435, dir[2] + s16() / 337);
    p.base = 0.6;
    p.age = n(32);
    p.spin = Math.PI / 4;
    p.col = [1, 1, 0];
    p.cell = [1, 4];
    p.left = 4;
  },
  step(p) {
    if (!p.lain) {
      p.pos.add(p.vel);
      p.vel.y -= 0.01;
      p.spin = Math.PI / 4 - Math.atan2(p.vel.y, p.vel.x);
      bounce(p);
    }
    const y = byte((32 - p.age) * 7);
    p.col = [y, y, 0];
    p.spec = [n(64) / 255, 0, 0];
    p.age++;
  },
};

/**
 * Shavings and chips (types 17 and 26): thrown in a cone about the direction, each its own size and turn, pulled
 * down, off the ground four times (17) or once (26), then lying a quarter smaller.
 */
function shavings(bounces: number, cell: () => [number, number]): Law {
  return {
    born(p, dir) {
      const f17 = s16() / 80;
      const f22 = (s16() / 87) * Math.sqrt(Math.max(0, 1 - f17 * 10));
      const ang = Math.atan2(dir[2], dir[0]) + Math.PI;
      const sn = Math.sin(ang);
      const cs = Math.cos(ang);
      p.vel = w(sn * f17 - f22 * cs + dir[0], dir[1] + s16() / 85, 2 * (f22 * sn + cs * f17) + dir[2]);
      p.base = n(10) / 25 + 0.8;
      p.age = n(32);
      p.spin = Math.random() * 1.38;
      p.cell = cell();
      p.left = bounces;
    },
    step(p) {
      if (!p.lain) {
        p.pos.add(p.vel);
        p.vel.y -= 0.01;
        if (bounce(p)) p.base *= 0.75;
      }
      p.age++;
    },
  };
}

/**
 * A wisp of blue fire (type 28, the engine): born at the source's point, rising by (0..9)/600 + 0.006 a frame with
 * a throw of ±8/800 to the sides, swayed by a tenth of the source's walk, lifted for its first 16 frames; small (0.15)
 * and growing by 0.072 a frame, turning by 0.2; one of the first row's first three pictures, the fire's colours over a
 * blue core that never fades (the fire's own core is blue only near its column).
 */
const WISP: Law = {
  walk: [8200, 9500, 8200, 0.9],
  radius: true,
  born(p, dir) {
    p.vel = w(dir[0] + s16() / 800, dir[1] - (n(10) / 600 + 0.006), dir[2] + s16() / 800);
    p.base = 0.15;
    p.spin = n(32768) / 5215;
    p.cell = [n(3), 0];
  },
  step(p, s) {
    p.pos.add(p.vel);
    turn(p, 0.2);
    p.vel.add(w(s.drift.x, s.drift.y, s.drift.z).multiplyScalar(0.1));
    if (p.age < 16) p.vel.y += (0.5 + Math.random() * 0.5) * 0.0008;
    p.base += 0.071875;
    const near = (0.1 - Math.min(0.1, Math.abs(p.pos.x - s.at.x))) * 8;
    const i = Math.round(Math.max(0, Math.min(5, 16 - p.age)) * near);
    const d = 1 - Math.max(0, Math.min(1, (p.age - 16) / 16));
    p.col = [((255 - 20 * i) / 255) * d, ((255 - 20 * i) / 255) * d, d];
    p.spec = [0, 0, 1];
    p.age++;
  },
};

/**
 * Falling rock (type 22, the engine): a quarter of a frame's tries give one, born up to a tile about the
 * source (±1 across and up, ±1.6 deep), thrown by the direction ±8/540 (±8/340 up and down) and falling by 0.008 a
 * frame more; big (5.5), half grey with a half grey core, its picture going up the atlas's lower half and down again
 * (cells 7 to 0 in its first 16 frames, then 0 to 7). No kill radius: it dies at 33 frames.
 */
const RUBBLE: Law = {
  chance: 0.25,
  born(p, dir) {
    p.pos.add(w(s16() * 0.125, s16() * 0.125, s16() * 0.2));
    p.vel = w(dir[0] + s16() / 540, dir[1] + s16() / 340, dir[2] + s16() / 540);
    p.base = 5.5;
    p.spin = Math.PI / 4;
    p.col = [0.5, 0.5, 0.5];
    p.spec = [0.5, 0.5, 0.5];
    p.cell = [3, 3];
  },
  step(p) {
    p.pos.add(p.vel);
    p.vel.y -= 0.008;
    const k = p.age < 16 ? 7 - (p.age >> 1) : Math.min(7, (p.age - 16) >> 1);
    p.cell = [k & 3, (k >> 2) + 2];
    p.age++;
  },
};

const GREY = 0x7f7f7f7f;
/** The types the jungle uses (the cutscenes' 7, 13, 14, 23, 33; the torch's 2). */
const TYPES: Record<number, PType> = {
  // The fire ball of a burning building (ParticleTypeTable 0: a disc of 0.25, any cell of the sparks' first row, the
  // warm ramp, growing, rising 12 frames, 32 frames old).
  0: { tex: "particle_e_256.tga", grid: 4, alpha: 100, shape: "point", colour: "white", size: 1, age: 32, law: fire(350, [600, 0.006], 16, 0.1, 0) },
  // A carved tile's crumbs: they fall and land (ParticleTypeTable 1, the ground integrator; engine-re.md "Dust while
  // digging": the dig slot's lasting source).
  1: { tex: "particle_a_256d.tga", grid: 8, alpha: 255, shape: "point", colour: "white", size: 1, age: 101, blend: true, law: CRUMB },
  8: { tex: "particle_b_128d.tga", grid: 16, alpha: 255, shape: "point", colour: "white", size: 1, age: 96, blend: true, law: settle(false) },
  10: { tex: "particle_b_128d.tga", grid: 16, alpha: 255, shape: "point", colour: "white", size: 1, age: 96, blend: true, law: settle(true) },
  2: { tex: "particle_a_128d.tga", grid: 16, alpha: 180, shape: "point", colour: "white", size: 1, age: 32, law: fire(850, [600, 0.008], 6, 0.1, 3) },
  // The smith's fire (type 3: the torch's flame wider, rising harder, lifted longer)
  // and a chimney's smoke (6: the smoke cells, growing, drag 0.9, buoyant 4 frames, 32 old; its spawn at the mesh's
  // points is here a small ball round the source): the smelter's two sources (schmelze.tcl set_firesize).
  3: { tex: "particle_a_128d.tga", grid: 16, alpha: 170, shape: "point", colour: "white", size: 1, age: 32, law: fire(180, [130, 0.006], 16, 0.12, 4) },
  6: { tex: "particle_a_128d.tga", grid: 16, alpha: 255, shape: "point", colour: "white", size: 1, age: 32, blend: true, law: smoke({ walk: [3200, 5500, 3200, 0.98], kick: true, size: 2.5, grow: 0.15, out: 100, lift: 0.05, spin: 0.2, cell: (a) => [4 + (a >> 3), 15] }) },
  // A sulphur source's fume (ParticleTypeTable 9, "smoke puff, drag + buoyancy, age/7 flipbook": a ball of 0.2, the
  // warm ramp, growing, drag 0.9, buoyant 8 frames, 111 frames old). Its cells are the atlas's row of a puff that
  // swells and thins, sixteen of them, one every seven frames (the port's table names rows 0..1, which are the
  // blood splats; its own note and the 111 / 7 = 16 cells say the puff row).
  9: { tex: "particle_b_128d.tga", grid: 16, alpha: 255, shape: "point", colour: "white", size: 1, age: 112, blend: true, law: smoke({ walk: [3200, 5500, 3200, 0.3], size: 1.5, grow: 0, out: 130, lift: 0.05, spin: 0.1, young: 20, cell: (a) => [Math.floor(a / 7), 5] }) },
  // The spitting plant's glob (pflanzen.tcl Fresspflanze: create_particlesource 15, four at once, thrown at its victim).
  // Type 15's row in the engine's table is not read yet: drawn as the alien plant's poison's cell, bigger and greener,
  // falling, lying where it lands.
  15: { tex: "particle_b_128d.tga", grid: 16, alpha: 200, shape: "point", colour: "white", size: 1, age: 96, blend: true, law: GLOB },
  // The "Z" over a sleeper's head (z_spare_procs.tcl sparetime_start_sleep, t_procs.tcl: `change_particlesource this
  // 1 4 {0 0 0} {0 0 0} 2 1 0 10`). ParticleTypeTable 4: one glyph from a point, now and then (the caller's gate, 2 in
  // a hundred frames), rising slowly for eight frames, growing, 64 old. Its gentle sway is not drawn.
  4: { tex: "particle_b_128d.tga", grid: 8, alpha: 255, shape: "point", cell: [0, 4], colour: "white", size: 1.5, grow: "grow", buoyant: 8, age: 64, blend: true, sway: true },
  // The fire ring's flames and the spitting plant where it is hurt (Ringe.tcl Ring_Des_Feuers, pflanzen.tcl
  // Fresspflanze check_damage: change_particlesource 27). ParticleTypeTable 27, "small fire sphere": warm, added,
  // growing, rising for its first ten frames, 32 old. (Until 2026-11-21 a green drop of our own guess.)
  27: { tex: "particle_a_128d.tga", grid: 16, alpha: 180, shape: "sphere", spread: 0.2, rows: [0, 4], cols: [4, 4], colour: "warm", size: 2.0, sizeJitter: 0.2, grow: "grow", buoyant: 10, age: 32 },
  // The alien plant's poison (ParticleTypeTable 18, "Funken": a yellow spark from a point, falling, lying, 32 old).
  18: { tex: "particle_b_128d.tga", grid: 8, alpha: 170, shape: "point", colour: "white", size: 1, age: 33, law: SPARK },
  7: { tex: "particle_d_256d.tga", grid: 4, alpha: 200, shape: "box", box: [0.1, 0.1, 0.1], jitter: [0.03, 0.02, 0.03], cell: [0, 2], colour: GREY, size: 4.5, gravity: -0.015, age: 32, blend: true },
  // The air ring's smoke cloud: appears, slowly rises, grows, fades (ParticleTypeTable 11: a disc of 0.35, the atlas's
  // rows 14..15, the grey ramp, drag 0.95, buoyant 24 frames, 48 frames old).
  11: { tex: "particle_a_128d.tga", grid: 16, alpha: 255, shape: "point", colour: "white", size: 1, age: 64, blend: true, law: smoke({ walk: [6200, 5500, 6200, 0.98], kick: true, disc: 180, size: 2.5, grow: 0.15, out: 140, lift: 0.12, spin: 0.02, cell: (a) => [4 + (a >> 4), 15] }) },
  13: { tex: "particle_c_256d.tga", grid: 4, alpha: 180, shape: "point", colour: "white", size: 1, age: 65, law: SPARKLE },
  14: { tex: "particle_c_256d.tga", grid: 4, alpha: 70, shape: "point", colour: "white", size: 1, age: 64, law: SHIMMER },
  23: { tex: "particle_d_256d.tga", grid: 8, alpha: 200, shape: "box", box: [0.4, 0.02, 0.4], cell: [0, 2], colour: GREY, size: 1.2, sizeJitter: 0.5, buoyant: 32, age: 32, blend: true },
  33: { tex: "particle_c_256d.tga", grid: 4, alpha: 180, shape: "sphere", spread: 0.5, colour: 0xffb0a8ff, size: 1.6, sizeJitter: 0.5, grow: "shrink", gravity: -0.012, age: 48 },
  // Wood shavings (ParticleTypeTable 17 and 26, "Späne": a cone from the source, brown chips of rows 5..6, they fall
  // and lie): 26 flies from the axe at a mushroom (z_procs.tcl harvest: change_particlesource this 8 26), 17 from the
  // sower's hand at a farm (z_work_prod.tcl prod_sowparticles).
  17: { tex: "particle_b_128d.tga", grid: 8, alpha: 255, shape: "point", colour: "white", size: 1, age: 101, blend: true, law: shavings(4, () => [n(8), 5]) },
  26: { tex: "particle_b_128d.tga", grid: 8, alpha: 255, shape: "point", colour: "white", size: 1, age: 101, blend: true, law: shavings(1, () => [n(6), 6]) },
  // A workshop's dust (Staub, ParticleTypeTable 19: a small box, a slow fall, a long life), a waterfall's mist (21)
  // and the drifting smoke puff that grows where it is (12).
  19: { tex: "particle_e_256.tga", grid: 4, alpha: 100, shape: "point", colour: "white", size: 1, age: 128, blend: true, law: DUST },
  20: { tex: "particle_c_256d.tga", grid: 4, alpha: 255, shape: "point", colour: "white", size: 1, age: 32, blend: true, law: DIRT },
  21: { tex: "particle_d_256d.tga", grid: 8, alpha: 170, shape: "point", colour: "white", size: 1, age: 32, blend: true, law: MIST },
  12: { tex: "particle_a_128d.tga", grid: 16, alpha: 255, shape: "point", colour: "white", size: 1, age: 64, blend: true, law: smoke({ walk: [6200, 6200, 6200, 0.98], size: 0.5, grow: 0.15, couple: 0.05, spin: 0.2, cell: (a) => [4 + (a >> 4), 15] }) },
  // A carved tile's puff of dust (engine-re.md: one burst of type 42 a tile; the port's table: a small sphere of
  // beige dust that grows and fades).
  42: { tex: "particle_e_256.tga", grid: 4, alpha: 150, shape: "sphere", spread: 0.3, jitter: [0.01, 0.01, 0.01], rows: [1, 1], colour: 0xffa89880, size: 1.5, sizeJitter: 0.3, grow: "grow", drag: 0.9, age: 63, blend: true },
  // The scenes' own (2026-12-03, each from its function in the engine, the atlas and blend from the port's table: its
  // render facts are read from Particle.cpp): the rocks that fall on the trolls in fenris_131a (22), the magic fire over
  // a gnome's head in the end (unq_ende, 28), a fire ball three times the fire's (34: the engine is type 0's
  // function with a size of 6.45) and a big smoke (35: the engine is the chimney's smoke, type 6, at 4.5).
  22: { tex: "particle_d_256d.tga", grid: 4, alpha: 200, shape: "point", colour: "white", size: 1, age: 33, blend: true, law: RUBBLE },
  28: { tex: "particle_e_256.tga", grid: 4, alpha: 170, shape: "point", colour: "white", size: 1, age: 32, law: WISP },
  34: { tex: "particle_e_256.tga", grid: 4, alpha: 170, shape: "point", colour: "white", size: 1, age: 32, law: fire(350, [600, 0.006], 16, 0.1, 0, 6.45) },
  35: { tex: "particle_a_128d.tga", grid: 16, alpha: 200, shape: "point", colour: "white", size: 1, age: 32, blend: true, law: smoke({ walk: [3200, 5500, 3200, 0.98], kick: true, size: 4.5, grow: 0.15, out: 100, lift: 0.05, spin: 0.2, cell: (a) => [4 + (a >> 3), 15] }) },
};
const FPS = 12;
const SIZE = 0.25;
const GRAVITY = 2.5;
const BUOYANCY = 0.003;
const MAX = 1500;

/** One texture's particles: a Points cloud with its atlas. */
class Layer {
  points: THREE.Points;
  private geo = new THREE.BufferGeometry();
  private pos = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 4);
  private core = new Float32Array(MAX * 4);
  private size = new Float32Array(MAX);
  private cell = new Float32Array(MAX * 2);
  list: P[] = [];
  constructor(tex: THREE.Texture, grid: number, blend = false) {
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute("colour", new THREE.BufferAttribute(this.col, 4));
    this.geo.setAttribute("core", new THREE.BufferAttribute(this.core, 4));
    this.geo.setAttribute("psize", new THREE.BufferAttribute(this.size, 1));
    this.geo.setAttribute("cell", new THREE.BufferAttribute(this.cell, 2));
    // A particle is its texture times its colour plus its core (the engine's diffuse and specular), in its cell's
    // shape, turned by its spin (core.w) inside its square.
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, grid: { value: grid }, scale: { value: 600 }, blend: { value: blend ? 1 : 0 } },
      vertexShader: `attribute vec4 colour; attribute vec4 core; attribute float psize; attribute vec2 cell;
        varying vec4 vC; varying vec4 vCore; varying vec2 vCell;
        uniform float scale;
        void main() { vC = colour; vCore = core; vCell = cell; vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = psize * scale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; uniform float grid; uniform float blend;
        varying vec4 vC; varying vec4 vCore; varying vec2 vCell;
        void main() { vec2 pc = gl_PointCoord;
          if (vCore.w != 0.0) { float c = cos(vCore.w), s = sin(vCore.w); pc = mat2(c, -s, s, c) * (pc - 0.5) + 0.5;
            if (pc.x < 0.0 || pc.x > 1.0 || pc.y < 0.0 || pc.y > 1.0) discard; }
          vec2 uv = grid > 1.5 ? vec2((vCell.x + pc.x) / grid, 1.0 - (vCell.y + pc.y) / grid) : pc;
          vec4 t = texture2D(map, uv); vec3 rgb = t.rgb * vC.rgb + vCore.rgb;
          gl_FragColor = blend > 0.5 ? vec4(rgb, t.a * vC.a) : vec4(rgb * t.a * vC.a * 1.4, 1.0); }`,
      transparent: true,
      depthWrite: false,
      blending: blend ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  /** The particles as drawn now. */
  draw() {
    const n = Math.min(this.list.length, MAX);
    for (let k = 0; k < n; k++) {
      const p = this.list[k];
      this.pos.set([p.pos.x, p.pos.y, p.pos.z], k * 3);
      const ty = p.type;
      const cap = ty.alpha / 255;
      if (ty.law) {
        // A law's particle carries its own looks.
        const c = p.col ?? [1, 1, 1];
        const s = p.spec ?? [0, 0, 0];
        this.col.set([c[0], c[1], c[2], cap], k * 4);
        this.core.set([s[0], s[1], s[2], p.spin ?? 0], k * 4);
        this.size[k] = p.base * SIZE;
        this.cell.set(p.cell, k * 2);
        continue;
      }
      const t = Math.min(1, p.age / ty.age);
      let c: [number, number, number, number];
      if (ty.colour === "warm") {
        const [a, b] = t < 0.5 ? [[1, 0.95, 0.75], [1, 0.55, 0.18]] : [[1, 0.55, 0.18], [0.5, 0.15, 0.04]];
        const f = t < 0.5 ? t / 0.5 : (t - 0.5) / 0.5;
        c = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, (1 - t) * cap];
      } else if (ty.colour === "grey") c = [0.85, 0.85, 0.85, (t < 0.2 ? t / 0.2 : (1 - t) / 0.8) * cap];
      else if (ty.colour === "white") c = [1, 1, 1, (1 - t) * cap];
      else {
        const v = ty.colour;
        c = [((v >>> 16) & 255) / 255, ((v >>> 8) & 255) / 255, (v & 255) / 255, ((v >>> 24) / 255) * (1 - t) * cap];
      }
      this.col.set(c, k * 4);
      this.core.set([0, 0, 0, 0], k * 4);
      const mul = ty.grow === "grow" ? 0.5 + 0.8 * t : ty.grow === "shrink" ? 1 - 0.9 * t : 1;
      this.size[k] = p.base * mul * SIZE;
      this.cell.set(ty.flip ? [Math.min(ty.flip[1] - 1, Math.floor(t * ty.flip[1])), ty.flip[0]] : p.cell, k * 2);
    }
    this.geo.setDrawRange(0, n);
    for (const a of ["position", "colour", "core", "psize", "cell"]) (this.geo.getAttribute(a) as THREE.BufferAttribute).needsUpdate = true;
  }
}

/** The types a source can give from all over a body (change_particlesource's eleventh word: the engine's functions of
 * the fire ball 0, the smoke 6, the fire 27, 34 and the big smoke 35 call the engine for their particles' places,
 * the others are born at the source alone). */
export const BODY_TYPES = new Set([0, 6, 27, 34, 35]);
/** The ground family (types 1, 8, 10, 15, 17, 18, 26: `landed` above): what flies till it meets the floor it is given. */
export const GROUND_TYPES = new Set([1, 8, 10, 15, 17, 18, 26]);

export class Particles {
  private scene: THREE.Scene;
  private files: Files;
  private layers = new Map<string, Layer>();
  private acc = 0;
  /** Sources that run a while (`create_particlesource ... <num> <time>`): `num` a frame for `time` seconds, at most
   *  `most` alive (the engine's pool of 64 for such a source, the engine). */
  private streams: { type: number; at: THREE.Vector3; dir: V3; num: number; frames: number; floor?: number; tight: number; most?: number; id: string }[] = [];
  private streamed = 0;
  private rnd = Math.random;
  /** The laws' sources, by type and place (a source that moves a little stays itself: places to a tenth). */
  private sources = new Map<string, Src>();
  private step = 0;
  /** Told of an atlas the files don't have (its particles are then soft dots: the live server had none until 2026-11-21). */
  private missing: (name: string) => void;
  constructor(scene: THREE.Scene, files: Files, missing: (name: string) => void = () => {}) {
    this.scene = scene;
    this.files = files;
    this.missing = missing;
  }

  /** The type's atlas layer (its TGA from the owner's files; a soft dot without them). */
  private layer(t: PType): Layer {
    const key = `${t.tex}:${t.blend ? 1 : 0}`;
    let l = this.layers.get(key);
    if (!l) {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const g = c.getContext("2d")!;
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, "rgba(255,255,255,1)");
      grad.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      const dot = new THREE.CanvasTexture(c);
      l = new Layer(dot, 1, t.blend);
      const layer = l;
      void this.files(`data/texture/misc/${t.tex}`).then((b) => {
        if (!b) return void this.missing(t.tex);
        // (TGALoader.parse gives the decoded pixels, not a texture, whatever its typings say.)
        const tex = new TGALoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer) as unknown as { data: Uint8Array<ArrayBuffer>; width: number; height: number; flipY?: boolean };
        const texture = new THREE.DataTexture(tex.data, tex.width, tex.height, THREE.RGBAFormat);
        texture.flipY = tex.flipY ?? true;
        // The atlas's alpha is each cell's shape (its colours fill the whole cell); smoothed, not 8 px blocks.
        texture.magFilter = THREE.LinearFilter;
        texture.minFilter = THREE.LinearFilter;
        texture.needsUpdate = true;
        const m = layer.points.material as THREE.ShaderMaterial;
        m.uniforms.map.value = texture;
        m.uniforms.grid.value = t.grid;
      });
      this.layers.set(key, l);
      this.scene.add(l.points);
    }
    return l;
  }

  /**
   * How many a particle frame a source gives: what its script says for a type with a law (its pool of `most` holds
   * the rest back, as the engine's does), else so many that no more than `most` are alive at once.
   */
  rate(type: number, rate: number, most: number): number {
    const t = TYPES[type];
    return !t ? 0 : t.law ? rate : Math.min(rate, most / Math.max(1, t.age));
  }

  /**
   * One frame of a source of a type at a place (world units): `num` particles moving by `dir` (the original's
   * per-frame vector, y down). A type with a law of its own is born and moved by it, at most `most` of the source's
   * alive at once (the scripts' `change_particlesource ... <most> <a frame>`); for the others `tight` narrows where
   * they start and how they scatter (a class's own source is a point, a burst a cloud).
   * `o.id` names the source (a thing's slot that walks with it stays one source, its pool and its walk its own; else a
   * source is its type and place), `o.kill` is its kill radius squared, `o.from` the points its particles are born at
   * one by one instead of its place (a body's: change_particlesource's eleventh word, the engine).
   */
  burst(type: number, at: THREE.Vector3, dir: V3, num: number, floor?: number, tight = 1, most?: number, o: { id?: string; kill?: number; from?: THREE.Vector3[] } = {}) {
    const t = TYPES[type];
    if (!t || num <= 0) return;
    const l = this.layer(t);
    const start = (k: number) => (o.from?.length ? o.from[k % o.from.length] : at);
    if (t.law) {
      const law = t.law;
      const s = this.source(o.id ?? `${type}:${at.x.toFixed(1)},${at.y.toFixed(1)},${at.z.toFixed(1)}`, at, law.walk);
      s.kick = [s16() / 140, s16() / 140, s16() / 140];
      s.kill = o.kill || undefined;
      const cap = most ?? law.most ?? MAX;
      const count = law.about ? Math.max(0, num - 1 + n(3)) : num;
      for (let k = 0; k < count && l.list.length < MAX && s.alive < cap; k++) {
        if (law.chance !== undefined && Math.random() >= law.chance) continue;
        const p: P = { pos: start(k).clone(), vel: new THREE.Vector3(), age: 0, base: 1, cell: [0, 0], type: t, src: s, ...(floor !== undefined ? { floor } : {}) };
        law.born(p, dir, s);
        l.list.push(p);
        s.alive++;
      }
      return;
    }
    // (A named source of a type without a law keeps its pool too.)
    const own = o.id !== undefined && most !== undefined ? this.source(o.id, at) : null;
    const sym = () => (Math.floor(this.rnd() * 16) - 8) / 8;
    for (let k = 0; k < num && l.list.length < MAX && (!own || own.alive < most!); k++) {
      let off = new THREE.Vector3();
      if (t.shape === "box" && t.box) off.set(sym() * t.box[0], sym() * t.box[1], sym() * t.box[2]);
      else if (t.shape === "sphere") off = new THREE.Vector3(sym(), sym(), sym()).normalize().multiplyScalar((t.spread ?? 0) * tight * this.rnd());
      const j = t.jitter ?? [0, 0, 0];
      const vel = new THREE.Vector3(dir[0] + sym() * j[0] * tight, -dir[1] + sym() * j[1] * tight, (dir[2] + sym() * j[2] * tight) * 0.5);
      const cell: [number, number] = t.cell
        ? t.cell
        : [t.cols ? t.cols[0] + Math.floor(this.rnd() * t.cols[1]) : Math.floor(this.rnd() * t.grid), t.rows ? t.rows[0] + Math.floor(this.rnd() * t.rows[1]) : Math.floor(this.rnd() * t.grid)];
      const base = t.size * (1 + (t.sizeJitter ? (this.rnd() * 2 - 1) * t.sizeJitter : 0));
      l.list.push({ pos: start(k).clone().add(off), vel, age: 0, base, cell, type: t, ...(own ? { src: own } : {}), ...(t.ground && floor !== undefined ? { floor } : {}) });
      if (own) own.alive++;
    }
  }

  /** A source by its name: made the first time, moved to its place now, fed this frame. */
  private source(key: string, at: THREE.Vector3, walk?: [number, number, number, number]): Src {
    let s = this.sources.get(key);
    if (!s) this.sources.set(key, (s = { at: at.clone(), drift: new THREE.Vector3(), kick: [0, 0, 0], ...(walk ? { walk } : {}), alive: 0, used: this.step }));
    s.at.copy(at);
    s.used = this.step;
    return s;
  }

  /**
   * A source that runs a while: `num` particles each of the original's frames for `secs` seconds (a source emits
   * every frame: engine-re.md "the elf", the engine's sources, 2 a frame each; `create_particlesource 15 ... 4 1`
   * is the spitting plant's glob, four a frame for a second).
   */
  stream(type: number, at: THREE.Vector3, dir: V3, num: number, secs: number, floor?: number, tight = 1, most?: number) {
    if (!TYPES[type] || num <= 0 || secs <= 0) return;
    this.streams.push({ type, at: at.clone(), dir, num, frames: Math.round(secs * FPS), ...(floor !== undefined ? { floor } : {}), tight, ...(most !== undefined ? { most } : {}), id: `stream:${this.streamed++}` });
  }

  /** On by some seconds: the particles stepped at the original's frames, then drawn. */
  frame(dt: number, height = 640) {
    if (!this.layers.size && !this.streams.length) return;
    // A particle's size on screen goes by the picture's real height in pixels (a point's size is in pixels): at a
    // fixed number a phone's or a dense screen's flames were a third or a quarter of their size, small dots (the owner
    // 2026-11-21 "still old particles"; the probes' 640 rows were what the number was set by).
    for (const l of this.layers.values()) ((l.points.material as THREE.ShaderMaterial).uniforms.scale.value = (600 * height) / 640);
    this.acc += dt;
    let steps = 0;
    while (this.acc >= 1 / FPS && steps < 6) (this.acc -= 1 / FPS), steps++;
    for (let s = 0; s < steps && this.streams.length; s++) {
      for (const e of this.streams) this.burst(e.type, e.at, e.dir, e.num, e.floor, e.tight, e.most, e.most !== undefined ? { id: e.id } : {}), e.frames--;
      this.streams = this.streams.filter((e) => e.frames > 0);
    }
    for (let s = 0; s < steps; s++) {
      this.step++;
      for (const [key, src] of this.sources) {
        // A source nobody feeds any more is forgotten once its last particles are gone.
        if (this.step - src.used > 8 && src.alive <= 0) this.sources.delete(key);
        else if (src.walk) src.drift.set((src.drift.x + s16() / src.walk[0]) * src.walk[3], (src.drift.y + s16() / src.walk[1]) * src.walk[3], (src.drift.z + s16() / src.walk[2]) * src.walk[3]);
      }
      for (const l of this.layers.values()) {
        const born: P[] = [];
        for (const p of l.list) {
          const t = p.type;
          if (t.law && p.src) {
            const src = p.src;
            t.law.step(p, src, (child) => {
              if (src.alive >= (t.law!.most ?? MAX) || l.list.length + born.length >= MAX) return;
              child.src = src;
              src.alive++;
              born.push(child);
            });
            // Further from its source than the source's kill radius: gone (the engine's distance in its own units, the
            // depth drawn at half).
            if (src.kill && t.law.radius && p.age < p.type.age) {
              const dx = p.pos.x - src.at.x, dy = p.pos.y - src.at.y, dz = (p.pos.z - src.at.z) * 2;
              if (dx * dx + dy * dy + dz * dz > src.kill) p.dead = true;
            }
            continue;
          }
          p.pos.add(p.vel);
          if (t.sway) p.pos.x += Math.cos(p.age * 0.25) * 0.03;
          if (p.floor !== undefined && p.pos.y <= p.floor) (p.pos.y = p.floor), p.vel.set(0, 0, 0);
          if (t.gravity) p.vel.y += t.gravity * GRAVITY;
          if (t.buoyant && p.age < t.buoyant) p.vel.y += BUOYANCY;
          if (t.drag) p.vel.multiplyScalar(t.drag);
          p.age++;
        }
        const keep: P[] = [];
        for (const p of l.list) {
          if (p.age < p.type.age && !p.dead) keep.push(p);
          else if (((p.dead = true), p.src)) p.src.alive--;
        }
        l.list = born.length ? keep.concat(born) : keep;
      }
    }
    for (const l of this.layers.values()) l.draw();
  }
}
