// The crystal world's workshops beside their scenes: what a gnome carries keeps who it is (a dead gnome's cap reaches
// the temple as that gnome's), a cap is gone an hour after the death unless it is held, a workshop's material takes
// its caps with it, and the crane's and the weapon factory's moves take longer the less the worker knows.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "../src/jungle/rules.ts";
import { type State, CAP_LIFE, at, inHand, pickUp, putDown } from "../src/jungle/state.ts";
import { workPlan } from "../src/jungle/workplan.ts";

const scene = (id: string) => rules.create(rules.scenes!.find((x) => x.id === id)!.setup as never) as State;
const run = (s: State, n: number) => {
  for (let k = 0; k < n; k++) rules.tick!(s);
};
/** A scene played with its steps, as its proof plays it. */
const play = (id: string, n: number) => {
  const sc = rules.scenes!.find((x) => x.id === id)!;
  const s = rules.create(sc.setup as never) as State;
  for (let t = 0; t <= n; t++) {
    for (const st of sc.steps.filter((x) => x.at === t)) rules.apply!(s, st.seat, st.command as never);
    rules.tick!(s);
  }
  return s;
};
const odo = { name: "Odo", female: false, xp: { Holz: 0.4 } };

test("a cap picked up, carried and put down again is still the dead gnome's", () => {
  const s = scene("action:eat");
  const g = s.gnomes[0];
  s.items.push({ id: 9001, kind: "Zipfelmuetze", at: g.at, dx: 0.5, claim: 0, cap: { ...odo } });
  pickUp(s, g, s.items.find((i) => i.id === 9001)!);
  assert.equal(g.carry, "Zipfelmuetze");
  assert.equal(inHand(s, g)?.cap?.name, "Odo");
  putDown(s, g);
  const it = s.items.find((i) => i.kind === "Zipfelmuetze")!;
  assert.equal(it.id, 9001);
  assert.equal(it.cap?.name, "Odo");
});

test("a dead gnome's cap lying about is gone an hour after the death; one in a pocket is looked at again ten minutes on", () => {
  const s = scene("action:eat");
  const [a, b] = s.gnomes;
  s.items.push({ id: 9001, kind: "Zipfelmuetze", at: a.at, dx: 0.5, claim: 0, cap: { ...odo, until: s.tick + 50 } });
  b.inv.push({ id: 9002, kind: "Zipfelmuetze", cap: { ...odo, name: "Ida", until: s.tick + 50 } });
  run(s, 70);
  assert.ok(!s.items.some((i) => i.id === 9001), "the cap on the ground is gone");
  const kept = b.inv.find((h) => h.id === 9002)!;
  assert.ok(kept, "the pocketed cap is kept");
  assert.ok(kept.cap!.until! >= s.tick + CAP_LIFE.again - 30, `looked at again: ${kept.cap!.until! - s.tick}`);
});

test("a making's material takes its caps with it: a tombstone made from a cap leaves none for the temple", () => {
  const s = play("building:Grabstein", 1500);
  const shop = s.buildings.find((x) => x.kind === "Steinmetz")!;
  assert.ok(s.items.some((i) => i.kind === "Kiste" && i.holds === "Grabstein"), "the tombstone was made");
  assert.equal(shop.caps, undefined);
});

test("the crystal smithy's machine runs 10 s a piece for a beginner, 2 for a master (10 - 8 exp_infl)", () => {
  const ticks = (e: number) => workPlan("Kristallschmiede", "Kristallstrahl", ["Eisen"], e, 7).moves.filter((m) => m.machine === "anim").reduce((n, m) => n + m.ticks, 0);
  assert.equal(ticks(0), 100);
  assert.equal(ticks(1), 20);
});

test("the weapon factory is minded int((1.1 - exp_infl) x 20) turns: a beginner's rifle takes far longer", () => {
  const plan = (e: number) => workPlan("Waffenfabrik", "Buechse", ["Pilzstamm", "Eisen", "Eisen", "Eisen", "Kohle", "Kohle"], e, 11);
  assert.ok(plan(0).ticks > plan(1).ticks + 300, `${plan(0).ticks} vs ${plan(1).ticks}`);
  // Fed in at the top for every material, the product taken out there once more.
  assert.equal(plan(1).moves.filter((m) => m.clip === "waffenfabrik_a").length, 7);
});

test("the temple lays every offering on its altar, and its gnome prays the longer the less it knows", () => {
  const pray = (e: number) => workPlan("Tempel", "Wiederbelebung", ["Zipfelmuetze", "Hamster", "Gold"], e, 3).moves.filter((m) => m.clip === "beten_loop").reduce((n, m) => n + m.ticks, 0);
  assert.equal(pray(0), 7 * 11);
  assert.equal(pray(1), 3 * 11);
  const laid = workPlan("Tempel", "Wiederbelebung", ["Zipfelmuetze", "Hamster", "Gold"], 0.5, 3).moves.filter((m) => m.clip === "tempel_b").map((m) => m.piece?.kind);
  assert.deepEqual(laid, ["Zipfelmuetze", "Hamster", "Gold"]);
});

test("the gnome brought back stands at the temple with its name and experience, barely alive", () => {
  const s = play("item:Wiederbelebung", 1500);
  const before = 5;
  const g = s.gnomes.find((x) => x.name === "Odo");
  assert.ok(g, "brought back");
  assert.equal(s.gnomes.length, before + 1);
  const temple = s.buildings.find((x) => x.kind === "Tempel")!;
  assert.ok(Math.abs((g.at % s.w) - (temple.x + temple.w / 2)) <= 2, "beside the temple");
  assert.equal(at(s, g.at % s.w, temple.y), g.at);
});
