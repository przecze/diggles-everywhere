// What a gnome has to tell (z_spare_talk.tcl's talk issues): gathered by weight, the heaviest told, lighter after.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ISSUES, SKILLS } from "../src/jungle/data.ts";
import { heaviestIssue, issue, leisureEnds, moodWish, noteIssues } from "../src/jungle/mood.ts";
import type { Gnome, State } from "../src/jungle/state.ts";

test("talk issues: hunger at work outweighs the work itself, a told one fades, a day lightens all", () => {
  const g = { hp: 1, nutrition: 0.3, alertness: 0.9, mood: 0.9 } as Gnome;
  assert.equal(heaviestIssue(g), null);
  // Two five-second looks at work, hungry: not yet a thing to tell (under ISSUES.tell).
  noteIssues(g, true, false, 0);
  noteIssues(g, true, false, 0);
  assert.equal(heaviestIssue(g), null);
  noteIssues(g, true, false, 0);
  assert.equal(heaviestIssue(g), "whu");
  assert.ok(g.talk!.wtm < 0.1);
  // An order breaking in at leisure, twice: more to tell than the hunger.
  issue(g, "wis", 2);
  issue(g, "wis", 2);
  assert.equal(heaviestIssue(g), "wis");
  // Told as the last thing but not the oldest of its history: weighed down, the hunger first again.
  g.issues = ["yamm", "wis"];
  assert.equal(heaviestIssue(g), "whu");
  // Fighting and old age are things to tell too; a day gone takes three tenths of each.
  for (let i = 0; i < 4; i++) noteIssues(g, false, true, 2);
  assert.equal(g.talk!.fgt, 4);
  assert.equal(g.talk!.old, 4);
  leisureEnds(g);
  assert.ok(Math.abs(g.talk!.fgt - 4 * ISSUES.keep) < 1e-9);
});

test("talk issues: long ways and the workplace", () => {
  const g = { hp: 1, nutrition: 0.9, alertness: 0.9, mood: 0.9, ways: { to: -1, sum: 40 } } as Gnome;
  // Ways of 40 tiles since the last look: the root, 6, at the ways' weight; then forgotten.
  noteIssues(g, true, false, 0, { workplace: 7 });
  assert.ok(Math.abs(g.talk!.wal - 6 * ISSUES.gain.wal) < 1e-9);
  assert.equal(g.ways!.sum, 0);
  // A first workplace is another one (1.5); the same again hardly counts; not the one it was given, a little.
  assert.equal(g.talk!.ocw, ISSUES.gain.ocw);
  noteIssues(g, true, false, 0, { workplace: 7, preferred: 9 });
  assert.equal(g.talk!.ocw, ISSUES.gain.ocw);
  assert.equal(g.talk!.asw, ISSUES.gain.asw);
  assert.equal(g.talk!.npw, ISSUES.gain.npw);
  // Sent from one workplace to another and back: enough to tell.
  noteIssues(g, true, false, 0, { workplace: 8 });
  assert.equal(heaviestIssue(g), "ocw");
  // At leisure a long way is the way to its fun.
  g.ways!.sum = 16;
  noteIssues(g, false, false, 0, { leisure: true });
  assert.ok(Math.abs(g.talk!.tlw - 4 * ISSUES.gain.tlw) < 1e-9);
});

test("talk issues: what its leisure lacks in a grown colony is told of (the bed first), nothing in a young one", () => {
  const SK = Object.fromEntries(SKILLS.map((k) => [k, 0])) as Gnome["xp"];
  const mk = (xp: number) => ({ id: 1, owner: 0, hp: 1, mood: 0.8, nutrition: 1, alertness: 1, xp: { ...SK, Holz: xp } }) as unknown as Gnome;
  const young = mk(0);
  const state = (g: Gnome) => ({ tick: 0, gnomes: [g], buildings: [] }) as unknown as State;
  moodWish(state(young), young);
  assert.deepEqual(young.talk ?? {}, {});
  // A colony with 60 points of experience (civ_state 0.6): the ground it sleeps on (0.1) weighs twice, its
  // bath (0.1) and the one-sided meals after.
  const grown = mk(60);
  for (let i = 0; i < 4; i++) moodWish(state(grown), grown);
  assert.ok(Math.abs(grown.talk!.slp - 4 * 2 * 0.5) < 1e-9);
  assert.ok(Math.abs(grown.talk!.bth - 4 * 0.5) < 1e-9);
  assert.ok(grown.talk!.eat > 0 && grown.talk!.fun > 0);
  assert.equal(heaviestIssue(grown), "slp");
});
