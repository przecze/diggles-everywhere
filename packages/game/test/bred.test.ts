// A gnome's budget of experience (atr_ExpMax) and what a child gets of it (z_spare_reprod.tcl store_parents_attribs).
import assert from "node:assert/strict";
import { test } from "node:test";
import { EXP_BRED, EXP_MAX, expMax, learn, SKILLS, type Skill } from "../src/jungle/data.ts";

const blank = () => Object.fromEntries(SKILLS.map((k) => [k, 0])) as Record<Skill, number>;
const sum = (xp: Record<Skill, number>) => SKILLS.reduce((n, k) => n + xp[k], 0);

test("experience: a bred child's larger budget holds more than a first gnome's", () => {
  const plain = blank();
  const bred = blank();
  (bred as unknown as Record<string, number>).Max = EXP_MAX + EXP_BRED.more;
  assert.equal(expMax(plain), EXP_MAX);
  for (const xp of [plain, bred])
    for (let i = 0; i < 200; i++) {
      learn(xp, "Holz", 0.01);
      learn(xp, "Stein", 0.01);
    }
  assert.ok(Math.abs(sum(plain) - EXP_MAX) < 1e-9);
  assert.ok(Math.abs(sum(bred) - (EXP_MAX + EXP_BRED.more)) < 1e-9);
});
