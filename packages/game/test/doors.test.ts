// The doors' own ways (tuerundtor.tcl, doors.tcl): the trolls' castles' gates are trolls' doors as the Trolltuer is
// (shut to gnomes, open to trolls, smashed by gnomes told to), and a door opened by a switch or a script swings the
// way its opener stands (side a when it stood to the door's right), which picks its clips in the view.
import assert from "node:assert/strict";
import { test } from "node:test";
import { TROLL_DOORS } from "../src/jungle/data.ts";
import { openDoor, pressSwitch } from "../src/jungle/doors.ts";
import { rules } from "../src/jungle/rules.ts";
import { passable, shut } from "../src/jungle/world.ts";
import { type Door, type State, at } from "../src/jungle/state.ts";

/** The camp's floor row (the scene's open box is x 8..39, rows 0..10). */
const FLOOR = 10;
const scene = () => rules.create(rules.scenes!.find((x) => x.id === "item:Stein")!.setup as never) as State;

for (const cls of ["Trolltor_links", "Trolltor_rechts"])
  test(`the trolls' castle gate ${cls} is a trolls' door: shut to gnomes, open to trolls, smashed by a gnome told to`, () => {
    assert.ok(TROLL_DOORS.has(cls));
    const s = scene();
    const door: Door = { id: s.nextId++, cls, at: at(s, 26, FLOOR), dx: 0.5, z: 10, rot: 0, open: false, hp: 1 };
    (s.doors ??= []).push(door);
    assert.ok(shut(s, door.at) && !shut(s, door.at, true), "shut to all but trolls");
    assert.ok(!passable(s, door.at), "no way through it for gnomes");
    const g = s.gnomes.find((x) => x.owner === 0)!;
    g.at = at(s, 22, FLOOR);
    rules.validate(s, 0, { c: "tell", gnomes: [g.id], act: "smash", x: 0, y: 0, target: door.id } as never);
    rules.apply(s, 0, { c: "tell", gnomes: [g.id], act: "smash", x: 0, y: 0, target: door.id } as never);
    for (let t = 0; t < 1200 && !door.broken; t++) rules.tick!(s);
    assert.ok(door.broken, "smashed");
    assert.ok(passable(s, door.at) && !shut(s, door.at), "the way through it is free");
  });

test("a door swings the way its opener stands: side a for a switch to its right, b to its left, b for its own init open", () => {
  const s = scene();
  const make = (x: number): Door => {
    const d: Door = { id: s.nextId++, cls: "Tuer_kaserne", at: at(s, x, FLOOR), dx: 0.5, z: 10, rot: 0, open: false };
    (s.doors ??= []).push(d);
    return d;
  };
  const right = make(20);
  openDoor(s, right, -1, 22.5);
  assert.equal(right.side, "a");
  const left = make(30);
  openDoor(s, left, -1, 27.5);
  assert.equal(left.side, "b");
  const own = make(34);
  openDoor(s, own, -1, (own.at % s.w) + own.dx);
  assert.equal(own.side, "b");
  // A lever pressed opens its door from where the lever is.
  const d = make(14);
  const sw = { id: s.nextId++, cls: "Schalter_hebel_holz_up", at: at(s, 17, FLOOR), dx: 0.5, on: false, mode: "once" as const, door: d.id };
  (s.switches ??= []).push(sw);
  pressSwitch(s, sw);
  assert.ok(d.open && d.side === "a", "the lever to its right: side a");
});
