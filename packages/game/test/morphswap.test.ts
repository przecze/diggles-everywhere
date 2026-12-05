// The caterpillar's crawl changes between two meshes of another shape (a 43- and a 39-vertex body, the one not shown
// collapsed to a point): a frame never blends into the other shape, so no half-collapsed body is ever drawn (the owner
// 2026-11-13 21:41 "raupe anim feels jittery", "look weird and flat"). level3d.ts noBlendAcrossShapes.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { noBlendAcrossShapes } from "../src/view/level3d.ts";

const FILE = new URL("../../../game-assets/models/raupe01.glb", import.meta.url);

test("the caterpillar's crawl is one whole body at every moment", { skip: !existsSync(FILE) }, async () => {
  // (GLTFLoader reads its texture through `self`, a browser global.)
  (globalThis as { self?: unknown }).self ??= globalThis;
  const buf = readFileSync(FILE);
  const warn = console.warn;
  console.warn = () => {};
  const g = await new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((ok, no) =>
    new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "", ok as never, no),
  ).finally(() => (console.warn = warn));
  for (const a of g.animations) for (const t of a.tracks) t.setInterpolation(THREE.InterpolateLinear);
  for (const a of g.animations) for (const t of a.tracks) noBlendAcrossShapes(g.scene, t);
  const clip = g.animations.find((a) => a.name === "kriechen")!;
  const mixer = new THREE.AnimationMixer(g.scene);
  mixer.clipAction(clip).play();
  const meshes: THREE.Mesh[] = [];
  g.scene.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
  const length = (m: THREE.Mesh) => {
    const p = m.geometry.attributes.position!;
    const ts = m.geometry.morphAttributes.position!;
    let lo = Infinity;
    let hi = -Infinity;
    for (let v = 0; v < p.count; v++) {
      let x = p.getX(v);
      ts.forEach((t, j) => (x += t.getX(v) * m.morphTargetInfluences![j]!));
      lo = Math.min(lo, x);
      hi = Math.max(hi, x);
    }
    return hi - lo;
  };
  for (let i = 0; i <= 50; i++) {
    mixer.setTime(i * 0.01);
    const shown = meshes.map(length).filter((l) => l > 1);
    assert.equal(shown.length, 1, `at ${i * 0.01}s: ${meshes.map(length).map((l) => l.toFixed(0))}`);
    assert.ok(shown[0]! > 85, `at ${i * 0.01}s the body is ${shown[0]!.toFixed(0)} long`);
  }
});
