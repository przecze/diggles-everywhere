// A chat going on draws listeners: up to four in a round (z_spare_talk.tcl sparetime_talk_find, check_is_talking).
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { rules } from "../src/index.ts";
import { type State } from "../src/jungle/rules.ts";
import { TALK } from "../src/jungle/data.ts";
import { loadLevel } from "../src/world/level.ts";

const D = new URL("../../../game-assets/data/", import.meta.url).pathname;
const C = new URL("../../../game-assets/world/urwald.json", import.meta.url).pathname;
const have = existsSync(D + "BlockDB1.BDB") && existsSync(C);
const index = new Map<string, string>();
const files = async (name: string) => {
  if (!index.size) for (const f of readdirSync(D, { recursive: true }) as string[]) index.set("data/" + f.toLowerCase(), D + f);
  return index.has(name.toLowerCase()) ? new Uint8Array(readFileSync(index.get(name.toLowerCase())!)) : null;
};

test("leisure chats: one looking for a chat joins a round going on, never more than four", { skip: !have && "no game-assets" }, async () => {
  const level = await loadLevel(files as never, 1);
  const s = rules.create({ seed: 1, players: [{ name: "Ann", controller: "human" }], options: { level, catalog: JSON.parse(readFileSync(C, "utf8")) } } as never) as State;
  let joined = 0;
  let most = 0;
  // The word goes round (sparetime_talk_change): who leads a telling, by the chat it belongs to.
  let passed = 0;
  let longest = 0;
  const seen = new Set<string>();
  const topics = new Set<string>();
  for (let t = 0; t < 30000; t++) {
    for (const e of rules.tick(s)) if (e.e === "talk") topics.add(e.topic);
    for (const g of s.gnomes) {
      if (g.job?.j !== "talk") continue;
      if (g.job.lead && (g.job.round ?? 1) > 1 && g.job.led === g.job.round && !seen.has(`r${g.id}:${g.job.until}`)) (seen.add(`r${g.id}:${g.job.until}`), passed++);
      longest = Math.max(longest, g.job.round ?? 1);
      if (g.job.lead) most = Math.max(most, 1 + s.gnomes.filter((x) => x.job?.j === "talk" && x.job.with === g.id).length);
      else if (g.job.join && !seen.has(`${g.id}:${g.job.until}`)) (seen.add(`${g.id}:${g.job.until}`), joined++);
    }
  }
  assert.ok(joined > 0, "somebody joined a chat");
  assert.ok(passed > 0, "the word went round");
  assert.ok(longest > 1 && longest <= TALK.rounds[1], `a chat of ${longest} tellings`);
  assert.ok(!s.gnomes.every((g) => g.job?.j === "talk"), "not everybody talks for ever");
  // What work left them with is told too (event_talkissue_update: worktalk's issues).
  assert.ok([...topics].some((t) => ["wtm", "whu", "wti", "wmm", "wil", "prgn", "fgt", "old", "wis", "ubw", "uqw"].includes(t)), `topics: ${[...topics].join(" ")}`);
  assert.ok(most >= 3 && most <= TALK.group, `rounds of ${most}`);
});

test("a story scene is the game's: numbered when it starts, dismissed once for the colony", { skip: !have && "no game-assets" }, async () => {
  const level = await loadLevel(files as never, 1);
  const s = rules.create({ seed: 1, players: [{ name: "Ann", controller: "human" }], options: { level, catalog: JSON.parse(readFileSync(C, "utf8")) } } as never) as State;
  let n: number | undefined;
  for (let t = 0; t < 400 && n === undefined; t++) for (const e of rules.tick(s)) if (e.e === "story") n = e.n;
  assert.ok(n !== undefined && s.scenes?.on.some((x) => x.n === n), "the opening is on show");
  // A screen plays it: the game stands still; played to its end there, the others get a moment, then it is over.
  rules.apply(s, 0, { c: "scene", n: n! });
  const at = s.tick;
  for (let t = 0; t < 50; t++) rules.tick(s);
  assert.equal(s.tick, at, "held");
  assert.deepEqual(rules.apply(s, 0, { c: "sceneEnd", n: n!, wait: true }), []);
  let over = 0;
  for (let t = 0; t < 100 && !over; t++) over = rules.tick(s).some((e) => e.e === "sceneEnd") ? t + 1 : 0;
  assert.equal(over, 80, "the others' moment");
  rules.tick(s);
  assert.equal(s.tick, at + 1, "runs on");
  (s.scenes!.on = [{ n: n!, seq: "urw_3", seat: 0, at: 0 }]);
  rules.validate(s, 0, { c: "sceneEnd", n: n! });
  const ev = rules.apply(s, 0, { c: "sceneEnd", n: n! });
  assert.equal(ev[0]?.e, "sceneEnd");
  assert.equal(s.scenes!.on.length, 0);
  assert.throws(() => rules.validate(s, 0, { c: "sceneEnd", n: n! }), /over/);
});
