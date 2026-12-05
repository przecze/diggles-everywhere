// The crystal world's traps and tools beside their scenes: one trapped state for gnomes and creatures (fallen.tcl's
// traps, z_methods.tcl get_trapped, each kind's own clips' time), the Medusa trap (fallen.tcl SteinfalleMedusa), the
// crystal beam drill (z_dignwalk.tcl dig_execute with laser), the crystal elevator (transport.tcl Kristallaufzug) and
// the rifle's own shot (fight.tcl ZBow3).
import assert from "node:assert/strict";
import { test } from "node:test";
import { startWar } from "../src/jungle/clan.ts";
import { BLOWS, MEDUSA, TRAP, shotClip, trapPhase, trappedTicks } from "../src/jungle/data.ts";
import { rules } from "../src/jungle/rules.ts";
import { type State, addCreature, at, clanOf } from "../src/jungle/state.ts";

const FLOOR = 10;
const scene = (id: string) => rules.create(rules.scenes!.find((x) => x.id === id)!.setup as never) as State;
const run = (s: State, n: number) => {
  for (let k = 0; k < n; k++) rules.tick!(s);
};
/** Ticks until `done` holds, up to `max`; -1 if it never does. */
const until = (s: State, max: number, done: () => boolean) => {
  for (let k = 0; k < max; k++) {
    if (done()) return k;
    rules.tick!(s);
  }
  return done() ? max : -1;
};

/** The Medusa trap's scene (the trap in the cave under the camp) with one gnome of ours left, the trap a clan's at war
 * with us. */
function medusa() {
  const s = scene("building:SteinfalleMedusa");
  s.creatures = [];
  s.gnomes = s.gnomes.slice(0, 1);
  const g = s.gnomes[0];
  g.auto = false;
  const trap = s.buildings.find((b) => b.kind === "SteinfalleMedusa")!;
  trap.owner = clanOf(s, 1);
  startWar(s, trap.owner, 0);
  return { s, g, trap };
}

test("the Medusa trap turns an enemy gnome in front of it to stone: touched, its errand dropped, answering nothing for 30 s", () => {
  const { s, g, trap } = medusa();
  g.at = at(s, trap.x, trap.y);
  g.path = [];
  const took = until(s, MEDUSA.look + MEDUSA.every * 2, () => !!g.trapped);
  assert.ok(took >= 0, "turned to stone");
  assert.equal(g.trapped!.how, "petrify");
  assert.ok(g.hp < 1 && g.hp > 0.9, `touched: ${g.hp}`);
  assert.equal(g.job, null);
  assert.throws(() => rules.validate(s, 0, { c: "tell", gnomes: [g.id], act: "walk", x: 14, y: trap.y }), { name: "Refusal" });
  // Its own clips' time (medusa_tot, the stone, medusa_weiter): 6 + 300 + 14 ticks.
  assert.equal(trappedTicks("Zwerg", "petrify"), 320);
  assert.equal(trapPhase("Zwerg", { how: "petrify", t: 3 }), "down");
  assert.equal(trapPhase("Zwerg", { how: "petrify", t: 100 }), "hold");
  assert.equal(trapPhase("Zwerg", { how: "petrify", t: 310 }), "up");
  run(s, 319 - g.trapped!.t);
  assert.ok(g.trapped, "still stone");
  run(s, 2);
  assert.equal(g.trapped, undefined, "free again");
  rules.validate(s, 0, { c: "tell", gnomes: [g.id], act: "walk", x: 14, y: trap.y });
});

test("the Medusa trap spares one it turned while it stays in front of it, and takes it again once it has gone and come back", () => {
  const { s, g, trap } = medusa();
  g.at = at(s, trap.x, trap.y);
  g.path = [];
  assert.ok(until(s, 60, () => !!g.trapped) >= 0);
  run(s, trappedTicks("Zwerg", "petrify") + 1);
  assert.equal(g.trapped, undefined);
  run(s, 90);
  assert.equal(g.trapped, undefined, "spared while it stands there");
  g.at = at(s, trap.x - 4, trap.y);
  run(s, MEDUSA.reload + MEDUSA.every * 2);
  g.at = at(s, trap.x, trap.y);
  assert.ok(until(s, 60, () => !!g.trapped) >= 0, "taken again");
});

test("the Medusa trap doesn't see an invisible gnome, nor a spider, but turns a wuker to stone for its own clips' time", () => {
  const { s, g, trap } = medusa();
  g.at = at(s, trap.x, trap.y);
  g.path = [];
  g.cloak = s.tick + 10000;
  run(s, 90);
  assert.equal(g.trapped, undefined, "an invisible one walks past");
  g.at = at(s, 14, trap.y);
  const spider = addCreature(s, "Spinne", at(s, trap.x, trap.y));
  spider.path = [];
  spider.home = spider.at;
  run(s, 60);
  assert.equal(spider.trapped, undefined, "not one of its kinds");
  assert.ok(!MEDUSA.kinds.includes("Spinne"));
  s.creatures = [];
  const wuker = addCreature(s, "Wuker", at(s, trap.x, trap.y));
  wuker.home = wuker.at;
  wuker.path = [];
  assert.ok(until(s, 60, () => !!wuker.trapped) >= 0, "the wuker turned");
  assert.equal(wuker.trapped!.how, "petrify");
  assert.equal(wuker.path.length, 0);
  const left = trappedTicks("Wuker", "petrify") - wuker.trapped!.t;
  run(s, left - 2);
  assert.ok(wuker.trapped, "still stone");
  run(s, 3);
  assert.equal(wuker.trapped, undefined, "itself again");
});

test("the squash trap holds a troll for its own clips' time, and never a plant (fallen.tcl's list)", () => {
  const s = scene("building:Plattmachfalle");
  const trap = s.buildings.find((b) => b.kind === "Plattmachfalle")!;
  const troll = s.creatures.find((c) => c.kind === "Troll")!;
  troll.at = at(s, trap.x, trap.y);
  troll.path = [];
  troll.home = troll.at;
  assert.ok(until(s, 30, () => !!troll.trapped) >= 0, "squashed");
  assert.equal(troll.trapped!.how, "splat");
  assert.ok(troll.hp < 1);
  // stehen_plattmach_tot, lying squashed, stehen_plattmach_reanim: 13 + 30 + 16 ticks.
  assert.equal(trappedTicks("Troll", "splat"), 59);
  run(s, 59 - troll.trapped!.t - 1);
  assert.ok(troll.trapped, "still down");
  // (The block back up and resting, so it doesn't drop on the troll again the moment it is up.)
  trap.snap = s.tick;
  run(s, 2);
  assert.equal(troll.trapped, undefined, "up again");

  const t = scene("building:Plattmachfalle");
  t.creatures = [];
  const trap2 = t.buildings.find((b) => b.kind === "Plattmachfalle")!;
  addCreature(t, "Fresspflanze", at(t, trap2.x, trap2.y));
  run(t, 80);
  assert.equal(trap2.snap, undefined, "a plant isn't squashed");
  assert.ok(!TRAP.kinds.includes("Fresspflanze") && TRAP.kinds.includes("Spinne") && TRAP.kinds.includes("Riesenhamster"));
});

test("the crystal beam drill beams only up to its digger's feet: a tile below them is walked to and dug as ever", () => {
  const s = scene("item:Kristallstrahl");
  const g = s.gnomes[0];
  // Below the camp's floor, in the earth strip under it (x 30-32): no beam reaches down there.
  rules.apply(s, 0, { c: "dig", x: 30, y: FLOOR + 1, w: 1, h: 1 });
  let beamed = false;
  const took = until(s, 1500, () => {
    if (g.job?.j === "dig" && g.job.beam) beamed = true;
    return s.tiles[at(s, 30, FLOOR + 1)] === 0;
  });
  assert.ok(took >= 0, "dug");
  assert.equal(beamed, false, "never beamed downwards");
  assert.ok(Math.abs((g.at % s.w) - 30) <= 2, `dug from beside it: at ${g.at % s.w}`);
});

test("the crystal elevator's cabin is at its rider's floor at once and takes it down ten tiles a tick", () => {
  const time = (beam: boolean) => {
    const s = scene("action:elevator");
    const lift = s.elevators!.find((e) => e.id === 9200)!;
    if (beam) lift.beam = true;
    const g = s.gnomes.find((x) => x.id === 1)!;
    rules.apply(s, 0, { c: "tell", gnomes: [1], act: "walk", x: 39, y: FLOOR + 10 });
    let fetched = -1;
    let rode = -1;
    const took = until(s, 2000, () => {
      if (fetched < 0 && lift.rider === g.id) fetched = s.tick;
      if (rode < 0 && Math.floor(g.at / s.w) === FLOOR + 10) rode = s.tick;
      return Math.floor(g.at / s.w) === FLOOR + 10 && Math.abs((g.at % s.w) - 39) <= 1;
    });
    return { took, rode, fetched, cab: lift.cab };
  };
  const wood = time(false);
  const crystal = time(true);
  assert.ok(wood.took > 0 && crystal.took > 0, `${wood.took} ${crystal.took}`);
  assert.equal(crystal.cab, FLOOR + 10);
  // The wooden cabin goes a tile in 5 ticks: five up to fetch it, ten down with the rider, 75 ticks; the crystal one
  // a tick or two each way.
  assert.ok(wood.took - crystal.took >= 65, `wood ${wood.took}, crystal ${crystal.took}`);
  assert.ok(crystal.rode - crystal.fetched <= 3, `the crystal ride took ${crystal.rode - crystal.fetched}`);
});

test("the rifle fires its own clip, the bow its own, a blade none", () => {
  assert.equal(shotClip("Buechse"), "schiessen_flinte_loop");
  assert.equal(shotClip("PfeilUndBogen"), BLOWS.moves.bogen[0][0]);
  assert.equal(shotClip("Lichtschwert"), null);
  assert.equal(shotClip(null), null);
});
