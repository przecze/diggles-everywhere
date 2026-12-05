// The trolls' fortress (2026-11-21: "i'm not even sure if all the jungle stuff was properly implemented ... that
// troll fortress"): a guard walks the round its template gives it and does what its points say, and one that sees a
// gnome raises the alarm at its alarm point, which brings the sleepers (t_procs.tcl handle_guard, troll_alert).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { rules } from "../src/jungle/rules.ts";
import { type State, addCreature, addGnome } from "../src/jungle/state.ts";
import { stampObjects } from "../src/world/level.ts";

const scene = () => rules.create(rules.scenes!.find((x) => x.id === "item:Stein")!.setup as never) as State;
const run = (s: State, n: number, each?: () => void) => {
  for (let k = 0; k < n; k++) rules.tick!(s), each?.();
};
const tpl = new URL("../../../game-assets/data/Templates/urw_unq_troll_001_a.tcl", import.meta.url);
const have = existsSync(tpl);

test("the template's guard gets its round and alarm point, its points their walks and acts", { skip: !have && "no game-assets" }, () => {
  const objs = stampObjects(readFileSync(tpl, "latin1"), 0, 0);
  const guard = objs.find((o) => o.cls === "Troll" && o.name === "T001_Wache")!;
  assert.equal(guard.occ, "guard");
  const points = objs.filter((o) => o.cls === "Info_Pos_Troll" && o.name === "T001_Wache");
  assert.ok(points.length >= 5, "its points");
  const five = points.find((p) => p.nr === 5)!;
  assert.deepEqual(five.walk, [[100, 4]]);
  assert.deepEqual(five.acts, [[100, "sleep_bed", 1, 4, 8, "back"]]);
  assert.ok(objs.some((o) => o.cls === "Info_Alarm_Troll" && o.name === "T001_Wache"), "its alarm point");
});

test("a guard walks its round point to point and plays each point's act", () => {
  const s = scene();
  const floor = Math.floor(s.gnomes[0].at / s.w);
  const x0 = s.gnomes[0].at % s.w;
  // (One gnome far off: a colony without gnomes is over.)
  s.gnomes = [];
  addGnome(s, 0, floor * s.w + x0 + 25, 0.5);
  const t = addCreature(s, "Troll", floor * s.w + x0);
  t.occ = "guard";
  t.round = [
    { nr: 1, at: floor * s.w + x0, reach: 0, walk: [], acts: [[100, "gaehnen"]] },
    { nr: 2, at: floor * s.w + x0 + 4, reach: 0, walk: [[100, 1]], acts: [[100, "scout"]] },
  ];
  t.order = [1, 2];
  t.post = 1;
  const seen = new Set<string>();
  const at = new Set<number>();
  run(s, 600, () => {
    if (t.act) seen.add(t.act.seq[0][0]);
    if (!t.path.length && t.act) at.add(t.at);
  });
  assert.deepEqual([...seen].sort(), ["stehen_gaehnen", "stehen_spaehen"]);
  assert.deepEqual([...at].sort((a, b) => a - b), [floor * s.w + x0, floor * s.w + x0 + 4]);
});

test("a guard that sees a gnome raises the alarm and the sleeper by its alarm point comes too; without a sleeper it fights alone", () => {
  for (const sleeper of [true, false]) {
    const s = scene();
    const floor = Math.floor(s.gnomes[0].at / s.w);
    const x0 = s.gnomes[0].at % s.w;
    s.gnomes = [];
    const guard = addCreature(s, "Troll", floor * s.w + x0);
    guard.occ = "guard";
    guard.alarms = [floor * s.w + x0 - 3];
    const bed = sleeper ? addCreature(s, "Troll", floor * s.w + x0 - 5) : null;
    if (bed) bed.occ = "sleep";
    const g = addGnome(s, 0, floor * s.w + x0 + 4, 0.5);
    g.hp = 1;
    let alarmed = false;
    let ranAt: number | null = null;
    run(s, 200, () => {
      if (guard.alarm) alarmed = true;
      if (bed?.target === g.id && ranAt === null) ranAt = s.tick;
    });
    assert.equal(alarmed, sleeper, sleeper ? "the alarm is raised" : "nobody to wake: no alarm");
    if (sleeper) assert.ok(ranAt !== null, "the sleeper comes for the gnome");
    assert.ok(guard.target === g.id || g.hp < 1, "the guard goes for it");
  }
});

test("a troll in the black fog looks for nobody (find_enemy: get_max_fow under 10)", () => {
  const s = scene();
  const g = s.gnomes[0];
  const t = addCreature(s, "Troll", g.at + 3);
  for (const p of s.players) if (p.fog) p.fog.fill(0);
  // (One look without the fog's own update: the tick after it would light the gnome's surroundings again.)
  const fogged = s.players.every((p) => !p.fog || p.fog[t.at] < 10);
  assert.ok(fogged);
  const before = t.target;
  s.tick = Math.ceil(s.tick / 4) * 4;
  rules.tick!(s);
  assert.equal(t.target, before, "no enemy picked in the dark");
  run(s, 60);
  assert.ok(t.target !== undefined && t.target !== null, "picked once the gnome's light is on it");
});
