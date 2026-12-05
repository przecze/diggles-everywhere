// Another clan's baby (eventgen.tcl evtgen_gnome on subtype baby): never attacked; Alt sends a gnome to pick it up
// (evt_task_convert; z_procs.tcl convert: walk_near_item, play_anim_pickup, set_item_owner), at war or not, the adults
// around it or not; it is ours from then on.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "../src/jungle/rules.ts";
import { CLAN0, type State } from "../src/jungle/state.ts";
import { readGameFile } from "../../client/gameFiles.ts";

async function scene() {
  const setup = await (rules as unknown as { prepare: (o: unknown, f: unknown) => Promise<unknown> }).prepare({ seed: 1, players: [{ name: "A", controller: "human" }], options: {} }, readGameFile);
  const s = rules.create(setup as never) as State;
  s.clans[0] = { name: "Voodoo", controller: "ai", marks: [], known: ["Feuerstelle"] } as unknown as State["clans"][number];
  const g = s.gnomes.find((x) => x.owner === 0)!;
  // A grown gnome of the clan beside it, alive: the baby is taken all the same.
  const adult = { ...structuredClone(g), id: s.nextId++, owner: CLAN0, job: null, path: [] };
  const baby = { ...structuredClone(g), id: s.nextId++, owner: CLAN0, job: null, path: [], baby: s.tick + 1e6, at: g.at + 2, inv: [] };
  s.gnomes.push(adult, baby);
  for (const o of s.gnomes) if (o.owner === 0 && o !== g) o.at = g.at - 30;
  return { s, g, baby, adult };
}

test("baby: an attack on another clan's baby is refused; Alt takes it into our clan", async () => {
  const { s, g, baby, adult } = await scene();
  const [x, y] = [baby.at % s.w, Math.floor(baby.at / s.w)];
  assert.throws(() => rules.validate(s, 0, { c: "tell", gnomes: [g.id], act: "attack", x, y, target: baby.id }), { name: "Refusal" });
  rules.validate(s, 0, { c: "tell", gnomes: [g.id], act: "convert", x, y, target: baby.id });
  rules.apply(s, 0, { c: "tell", gnomes: [g.id], act: "convert", x, y, target: baby.id });
  assert.equal(g.job?.j, "convert");
  let ev: { e: string }[] = [];
  for (let t = 0; t < 400 && baby.owner !== 0; t++) ev = ev.concat(rules.tick(s) as { e: string }[]);
  assert.equal(baby.owner, 0, "the baby is ours");
  assert.equal(adult.owner, CLAN0, "its clan's grown gnome stays theirs");
  assert.ok(ev.some((e) => e.e === "converted"));
  // Ours now: no second taking.
  assert.throws(() => rules.validate(s, 0, { c: "tell", gnomes: [g.id], act: "convert", x, y, target: baby.id }), { name: "Refusal" });
});

test("baby: a gnome with a full inventory can't take it (convert's inv_check)", async () => {
  const { s, g, baby } = await scene();
  g.inv = Array.from({ length: 12 }, (_, k) => ({ id: 90000 + k, kind: "Stein" })) as typeof g.inv;
  rules.apply(s, 0, { c: "tell", gnomes: [g.id], act: "convert", x: 0, y: 0, target: baby.id });
  assert.equal(g.job?.j, "shrug");
  for (let t = 0; t < 200; t++) rules.tick(s);
  assert.equal(baby.owner, CLAN0);
});
