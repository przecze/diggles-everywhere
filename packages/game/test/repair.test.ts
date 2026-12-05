// A damaged building is hammered whole again by one of its clan (z_events.tcl evt_autoprod_unpack: hit points under
// 0.99 make the task a repair; z_work_common.tcl prod_repair_rep), and a wreck is taken away after its two minutes
// (genericprod.tcl destroy).
import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "../src/jungle/rules.ts";
import { RAZE } from "../src/jungle/data.ts";
import type { State } from "../src/jungle/state.ts";
import { readGameFile } from "../../client/gameFiles.ts";

test("repair: a damaged building of ours is mended, a wreck goes after its time", async () => {
  const setup = await (rules as unknown as { prepare: (o: unknown, f: unknown) => Promise<unknown> }).prepare({ seed: 1, players: [{ name: "A", controller: "human" }], options: {} }, readGameFile);
  const s = rules.create(setup as never) as State;
  const g = s.gnomes.find((x) => x.owner === 0)!;
  const b = { ...s.buildings[0], id: s.nextId++, owner: 0, kind: "Hauklotz", x: (g.at % s.w) - 1, y: Math.floor(g.at / s.w), w: 2, built: true, progress: 1e9, have: {}, order: null, worker: 0, hp: 0.9 } as unknown as State["buildings"][number];
  s.buildings.push(b);
  s.wrecks = [{ b: { ...b, id: s.nextId++ }, until: s.tick + RAZE.wreck }];
  let seen = false;
  for (let k = 0; k < 12000 && b.hp !== undefined; k++) {
    rules.tick(s);
    seen ||= s.gnomes.some((x) => x.job?.j === "repair" && x.job.building === b.id);
  }
  assert.ok(seen, "a gnome took the repair");
  assert.equal(b.hp, undefined, "whole again");
  for (let k = 0; k < RAZE.wreck && s.wrecks?.length; k++) rules.tick(s);
  assert.equal(s.wrecks?.length ?? 0, 0, "the wreck is gone");
});
