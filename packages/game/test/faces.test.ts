// The gnomes' faces (z_faceanim.tcl): moods, flip books, blinks, clips' own faces.
import { test } from "node:test";
import assert from "node:assert/strict";
import { commonMood, express, newFace, parseClipFaces, startFace, stepFace, eyeFocus, lipFrames } from "../src/view/faces.ts";

const well = { mood: 0.9, nutrition: 0.9, alertness: 0.9, hp: 1, sleeping: false };

test("faces: the mood by its attributes (z_events.tcl:1781)", () => {
  assert.equal(commonMood(well), "good_awake");
  assert.equal(commonMood({ ...well, mood: 0.5 }), "normal_awake");
  assert.equal(commonMood({ ...well, hp: 0.4 }), "bad_awake");
  assert.equal(commonMood({ ...well, alertness: 0.5 }), "good_dizzy");
  assert.equal(commonMood({ ...well, alertness: 0.25 }), "good_tired");
  assert.equal(commonMood({ ...well, sleeping: true }), "good_sleep");
});

test("faces: its mood's face, a blink now and then, back to the mood after", () => {
  const f = newFace();
  assert.deepEqual(stepFace(f, 0.05, well, () => 1), [6, 12]);
  f.next = 0;
  assert.deepEqual(stepFace(f, 0.05, well, () => 0), [6, 12], "the blink starts with open eyes");
  let shut = 0;
  for (let k = 0; k < 25; k++) if (stepFace(f, 0.1, well, () => 1)[1] === 9) shut++;
  assert.equal(shut, 3);
  assert.deepEqual(stepFace(f, 0.1, well, () => 1), [6, 12]);
});

test("faces: a scene's flip books and expression", () => {
  const f = newFace();
  express(f, "good_normal");
  startFace(f, "face", ["c", "4", "4", "c"]);
  startFace(f, "eyes", ["l", "o", "9"]);
  const seen: number[][] = [];
  for (let k = 0; k < 5; k++) seen.push(stepFace(f, 0.1, well, () => 1));
  // The first frame shows until a tenth of a second is over.
  assert.deepEqual(seen, [[4, 20], [4, 9], [6, 0], [6, 0], [6, 0]]);
  assert.deepEqual(stepFace(newFace(), 0, null, () => 1), [0, 0]);
  express(f, null);
  assert.deepEqual(stepFace(f, 0.1, well, () => 1), [6, 12], "its own mood again");
});

test("faces: a clip's own face from z_anims.tcl", () => {
  const t = parseClipFaces("set_class_anim dontknow\t\tmann.weissnich {eyes c c o o c}\nset_class_anim carveloop mann.schnitzen_loop {face 11 15 c}\nset_class_anim washface mann.gesicht_reiben\n");
  assert.deepEqual(t.get("dontknow"), { mesh: "eyes", list: ["c", "c", "o", "o", "c"] });
  assert.deepEqual(t.get("carveloop"), { mesh: "face", list: ["11", "15", "c"] });
  assert.equal(t.has("washface"), false);
});

test("faces: the eyes go to the one it talks with (adjust_eye_focus)", () => {
  assert.equal(eyeFocus(0.3, 0.1), null, "about in front: straight ahead");
  assert.equal(eyeFocus(2.5, 0), null, "behind: straight ahead");
  assert.equal(eyeFocus(0.8, 0.1), "l");
  assert.equal(eyeFocus(-0.8, 0.1), "r");
  assert.equal(eyeFocus(0.2, 0.6), "u", "lower than it");
  assert.equal(eyeFocus(0.2, -0.6), "o", "higher than it");
  assert.equal(eyeFocus(-5.5, 0), "l", "the angle wrapped");
  const f = newFace();
  f.focus = "r";
  // Awake eyes to the right: 14 + 0 + 1 (set_fanim's map).
  assert.deepEqual(stepFace(f, 0.1, well, () => 1), [6, 15]);
  f.focus = null;
  f.next = 0;
  assert.deepEqual(stepFace(f, 0.1, well, () => 1), [6, 12]);
});

test("a spoken line's mouth follows its letters (the engine's speech icon)", () => {
  const f = lipFrames("mama o.", 1);
  assert.equal(f.length, 10);
  assert.equal(f[0], 13); // m
  assert.ok(f.includes(9)); // a
  assert.ok(f.includes(14)); // o
  assert.equal(lipFrames("", 2).length, 0);
  // A capital and a letter beyond a-z leave the mouth as it was.
  assert.deepEqual([...new Set(lipFrames("AAA", 0.5))], [0]);
});
