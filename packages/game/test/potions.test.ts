// The crystal world's potions beside their scenes (magie.tcl's reactions; z_procs.tcl become_lovecrazed and
// become_fertile): their spells wear off in any world, every blow goes through one path that invulnerability stops,
// and an invisible gnome stays unseen until it strikes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "../src/jungle/rules.ts";
import { type State, at, cloaked, wound } from "../src/jungle/state.ts";

const scene = (id: string) => rules.create(rules.scenes!.find((x) => x.id === id)!.setup as never) as State;
const run = (s: State, n: number) => {
  for (let k = 0; k < n; k++) rules.tick!(s);
};

test("invisibility and invulnerability wear off in the jungle too, not only in the crystal world", () => {
  const s = scene("action:eat");
  assert.equal(s.story.crystal, undefined);
  const g = s.gnomes[0];
  g.cloak = s.tick + 15;
  g.immune = s.tick + 15;
  run(s, 5);
  assert.ok(cloaked(s, g) && g.immune !== undefined);
  run(s, 30);
  assert.equal(g.cloak, undefined);
  assert.equal(g.immune, undefined);
});

test("a blow on an invulnerable gnome takes nothing; on any other it takes its damage", () => {
  const s = scene("action:eat");
  const [a, b] = s.gnomes;
  a.immune = s.tick + 100;
  assert.equal(wound(s, a, 0.3), 0);
  assert.equal(a.hp, 1);
  assert.equal(wound(s, b, 0.3), 0.3);
  assert.ok(Math.abs(b.hp - 0.7) < 1e-9);
});

test("a troll doesn't see an invisible gnome beside it; the gnome that strikes it is seen again", () => {
  const s = scene("creature:Troll");
  const troll = s.creatures.find((c) => c.kind === "Troll")!;
  for (const g of s.gnomes) g.cloak = s.tick + 10000;
  const g = s.gnomes[0];
  g.at = at(s, (troll.at % s.w) - 1, Math.floor(troll.at / s.w));
  run(s, 100);
  assert.ok(s.gnomes.every((x) => x.hp === 1 && x.hit === 999), "nobody struck");
  // (set_invisibility 0 0 before every fight_startfight.)
  rules.apply!(s, 0, { c: "tell", gnomes: [g.id], act: "attack", x: 0, y: 0, target: troll.id });
  run(s, 300);
  assert.equal(g.cloak, undefined);
  assert.ok(g.hit < 999 || !s.creatures.includes(troll), "the troll fought back");
});
