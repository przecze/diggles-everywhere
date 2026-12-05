// A blow's damage by the engine's law (docs/engine-re.md "Fight damage, the choice of moves...") over init/fight.tcl.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BLOWS, bestWeapon, blow, drawMove } from "../src/jungle/data.ts";

const first = () => 0;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test("a blow: fists at fists, a ward, a club, skill against defence, no chance in the damage", () => {
  const wiggle = { skill: 0, life: BLOWS.life.gnome };
  // Fists at a troll: its first row 0.5, nothing warded (a creature has no ward rows), over the troll's 2.3.
  const troll = { table: "Troll", skill: 0, life: BLOWS.life.Troll };
  near(blow(wiggle, troll, first).damage, (0.2 * 0.5 * 0.6) / 2.3);
  // A troll's slap (0.6) at a gnome that wards it (pick 0 is the ward row): 0.9 of it, over the gnome's 2.0.
  const slap = blow(troll, wiggle, first);
  assert.equal(slap.clip, "stehen_watschen");
  assert.equal(slap.warded, true);
  near(slap.damage, (0.2 * 0.9 * 0.6 * 0.6) / 2.0);
  // Not warded: the whole of it; the same pick, the same damage, every time.
  const open = [0, 0.5];
  const whole = blow(troll, wiggle, () => open.shift()!);
  assert.equal(whole.warded, false);
  near(whole.damage, (0.2 * 0.6 * 0.6) / 2.0);
  // A club against fists: the root of 0.65 / 0.2, with the sword rows' 0.32.
  near(blow({ weapon: "Keule", skill: 0, life: 2 }, troll, first).damage, (Math.sqrt(0.65 / 0.2) * 0.2 * 0.32 * 0.6) / 2.3);
  // Skill opens better rows and adds to the blow; the defender's defence takes from it.
  // A shield is the defender's one class (engine-re.md "Shields in a blow"): the blow is measured against its 0.3,
  // whatever the other hand holds, and its block takes 0.23 off; a slingshot in the hand defends as fists.
  const club = { weapon: "Keule", skill: 0, life: 2 };
  near(blow(club, { weapon: "Keule", shield: "Schild", skill: 0, life: 2 }, first).damage, (Math.sqrt(0.65 / 0.3) * 0.2 * (1 - 0.23) * 0.32 * 0.6) / 2);
  near(blow(club, { weapon: "Steinschleuder", skill: 0, life: 2 }, first).damage, (Math.sqrt(0.65 / 0.2) * 0.2 * (1 - 0.1) * 0.32 * 0.6) / 2);
  const master = blow({ skill: 0.4, life: 2 }, { skill: 0.1, table: "Wuker", life: BLOWS.life.Wuker }, () => 0.999);
  assert.equal(master.clip, "kungfu_meisterkick_oben");
  // The last row of the pool is the hit that counts twice.
  near(master.damage, (0.2 * 3.0 * 2 * (1 + 0.4 - 0.1) * 0.6) / 1.3);
});

test("the weapon drawn: what shoots from afar, the strongest in the hand near by, none without the skill", () => {
  const none = () => 0;
  assert.equal(bestWeapon(["Pilzhut", "Keule", "Steinschleuder"], none, true), "Steinschleuder");
  assert.equal(bestWeapon(["Pilzhut", "Keule", "Steinschleuder"], none, false), "Keule");
  assert.equal(bestWeapon(["Steinschleuder"], none, false), null);
  // The bow (fight.tcl 0.75, least skill 0.04) over the slingshot for one who can; its own row (ZBow2).
  assert.equal(bestWeapon(["Steinschleuder", "PfeilUndBogen"], () => 0.05, true), "PfeilUndBogen");
  assert.equal(bestWeapon(["Steinschleuder", "PfeilUndBogen"], none, true), "Steinschleuder");
  assert.equal(drawMove({ weapon: "PfeilUndBogen", skill: 0.1, life: 2 }, () => 0), "schiessen_bogen_loop");
  assert.equal(drawMove({ weapon: "Steinschleuder", skill: 0.1, life: 2 }, () => 0), "schiessen_katschi");
  // The axe takes 0.02 of sword skill: without it the club, with it the axe.
  assert.equal(bestWeapon(["Keule", "Axt_1"], none, false), "Keule");
  assert.equal(bestWeapon(["Keule", "Axt_1"], (p) => (p === "F_Sword" ? 0.05 : 0), false), "Axt_1");
  assert.equal(bestWeapon([], none, true), null);
});

test("a blow: the one that would leave the struck under 0.01 lands 0.1 harder", () => {
  const wiggle = { skill: 0, life: BLOWS.life.gnome };
  const full = (0.2 * 0.5) / 2.3;
  near(blow(wiggle, { table: "Troll", skill: 0, life: BLOWS.life.Troll, hp: 0.5 }, first).damage, full * 0.6);
  near(blow(wiggle, { table: "Troll", skill: 0, life: BLOWS.life.Troll, hp: full }, first).damage, (full + 0.1) * 0.6);
});
