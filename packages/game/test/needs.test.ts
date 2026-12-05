// A gnome's needs and mood once a second as the original keeps them (z_events.tcl evt_zwerg_attribupdate_proc,
// z_spare_main.tcl sparetime_check_funitems): the audit of 2026-11-14 against the scripts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MOOD, NEED, TICKS_PER_S } from "../src/jungle/data.ts";
import { moodSecond, moodWish, needsDrain } from "../src/jungle/mood.ts";
import { CLAN0, type Gnome, type State } from "../src/jungle/state.ts";

const gnome = (o: Partial<Gnome> = {}) => ({ owner: 0, hp: 1, nutrition: 0.9, alertness: 0.9, mood: 0.8, inv: [], xp: {}, ...o }) as unknown as Gnome;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-12;

test("needs: work drains faster than anything else, sleep still tires, a computer clan's gnome half", () => {
  const g = gnome();
  for (let t = 0; t < TICKS_PER_S; t++) needsDrain(g, true);
  assert.ok(near(0.9 - g.nutrition, 0.00025) && near(0.9 - g.alertness, 0.00022), "at work: 0.00025 and 0.00022 a second");
  const r = gnome({ sleeping: true } as Partial<Gnome>);
  for (let t = 0; t < TICKS_PER_S; t++) needsDrain(r, false);
  assert.ok(near(0.9 - r.nutrition, 0.000195) && near(0.9 - r.alertness, 0.00017), "otherwise, asleep too: 0.000195 and 0.00017");
  const c = gnome({ owner: CLAN0 });
  for (let t = 0; t < TICKS_PER_S; t++) needsDrain(c, true);
  assert.ok(near(0.9 - c.nutrition, 0.000125) && near(0.9 - c.alertness, 0.00011), "a computer clan's: half");
  assert.ok(NEED.sleepGround * TICKS_PER_S > NEED.restAlertness * 5, "sleeping on the ground still rests it");
});

test("mood: gold in its pockets halves the mood's fall", () => {
  const s = { gnomes: [] as Gnome[], buildings: [], tick: 0 } as unknown as State;
  const plain = gnome({ nutrition: 0.3 });
  const rich = gnome({ nutrition: 0.3, inv: [{ id: 1, kind: "Gold" }] } as Partial<Gnome>);
  s.gnomes.push(plain, rich);
  moodWish(s, plain);
  moodWish(s, rich);
  moodSecond(plain, true);
  moodSecond(rich, true);
  const lost = (g: Gnome) => MOOD.start - g.mood;
  assert.ok(lost(plain) > 0);
  assert.ok(near(lost(rich), lost(plain) / 2), `${lost(rich)} vs ${lost(plain)}`);
});
