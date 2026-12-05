// The chat lines' choice (z_spare_talk.tcl sparetime_talk_phrase, sparetime_talk_loop).
import { test } from "node:test";
import assert from "node:assert/strict";
import { type TalkEntry, loadTalk, talkFits, talkTurns } from "../src/view/story.ts";

const SRC = `smalltalk add "smt" {yamm wthr}
smalltalk add "yamm" {15 7 0.0 50.0 0.12 0.4 1.0
"Do you like hamsters?"
":Sure!"
":Of course!"
"I don't."
"I'm a vegetarian!"
":Oh."
}
smalltalk add "amng" {6 7 0.0 50.0 0.0 0.0 1.0 0.5
"Men!"
}
`;
const load = () => loadTalk(async (f) => (f.endsWith("smalltalk_en.tcl") ? new TextEncoder().encode(SRC) : Promise.reject(new Error("none"))));

test("talk: the list of small talk issues is no entry, a header's numbers are read", async () => {
  const t = await load();
  assert.equal(t.get("smt"), undefined);
  const e = t.get("yamm")![0];
  assert.deepEqual([e.gen, e.pat, e.value, e.civ[0], e.lo, e.hi], [15, 7, [0, 50], 0.12, 0.4, 1]);
  assert.equal(t.get("amng")![0].civ[1], 0.5);
});

test("talk: an entry fits by gender, civ_state and mood", async () => {
  const t = await load();
  const y = t.get("yamm")![0];
  const a = t.get("amng")![0];
  assert.equal(talkFits(y, false, false, 1, 4, 0.2, 0.6), true);
  assert.equal(talkFits(y, false, false, 1, 4, 0.05, 0.6), false, "too early a colony");
  assert.equal(talkFits(y, false, false, 1, 4, 0.2, 0.2), false, "too sad");
  assert.equal(talkFits(a, true, true, 1, 4, 0.2, 0.6), true);
  assert.equal(talkFits(a, false, true, 1, 4, 0.2, 0.6), false, "a woman's line");
  assert.equal(talkFits(a, true, false, 1, 4, 0.2, 0.6), false, "among women only");
  assert.equal(talkFits(a, true, true, 1, 4, 0.8, 0.6), false, "no longer said by a grown colony");
});

test("talk: one of a turn's choices is said, the two taking turns", async () => {
  const e: TalkEntry = (await load()).get("yamm")![0];
  for (const seed of [0, 1, 5, 12, 99]) {
    const turns = talkTurns(e, seed);
    assert.deepEqual(turns.map((x) => x.lead), [true, false, true, false]);
    assert.equal(turns[0].text, "Do you like hamsters?");
    assert.ok(["Sure!", "Of course!"].includes(turns[1].text));
    assert.ok(["I don't.", "I'm a vegetarian!"].includes(turns[2].text));
    assert.equal(turns[3].text, "Oh.");
  }
});
