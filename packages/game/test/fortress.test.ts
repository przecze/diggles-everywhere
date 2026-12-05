// The trolls' fortress entered (Trigger_urw_unq_troll_005_Betreten): its scene shows the nearest troll within 20 of
// the gnome that came in walking on into the fortress, and that troll is gone at the scene's end (troll_005_Karte_erhalten
// and _n_erhalten: `sq_actor find Troll 20 1`, then `call_method [Actor 1] destroy`); one farther off stays.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "../src/index.ts";
import { type State, addCreature, at } from "../src/jungle/state.ts";

const FLOOR = 10;
const scene = rules.scenes.find((x) => x.id === "story:Urw_025")!;

test("the fortress's scene takes the troll it shows out of the world at its end, not one farther off", () => {
  const s = rules.create(scene.setup as never) as unknown as State;
  const near = addCreature(s, "Troll", at(s, 36, FLOOR));
  near.occ = "sleep";
  const far = addCreature(s, "Troll", at(s, 46, FLOOR));
  far.occ = "sleep";
  rules.apply(s as never, 0, { c: "tell", gnomes: [1], act: "walk", x: 22, y: FLOOR } as never);
  let sc: NonNullable<State["scenes"]>["on"][number] | undefined;
  for (let t = 0; t < 600 && !sc; t++) {
    rules.tick(s as never);
    sc = s.scenes?.on.find((x) => x.seq.startsWith("troll_005"));
  }
  assert.ok(sc, "the fortress was never entered");
  assert.deepEqual(sc.gone, [near.id]);
  assert.ok(s.creatures.includes(near), "gone only at the scene's end");
  rules.apply(s as never, 0, { c: "sceneEnd", n: sc.n } as never);
  assert.ok(!s.creatures.includes(near), "the troll it showed is gone");
  assert.ok(s.creatures.includes(far), "one farther than 20 off stays");
});
