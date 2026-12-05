import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "@app/game";
import { type Clock, GameSession, type ServerMessage, playReplay } from "../src/index.ts";

/** A clock moved by hand. */
function manual() {
  const fns = new Set<() => void>();
  const clock: Clock = { every: (_ms, fn) => (fns.add(fn), () => fns.delete(fn)) };
  return { clock, run: (n: number) => { for (let i = 0; i < n; i++) for (const f of [...fns]) f(); } };
}

test("a session runs the clock, refuses illegal commands and lets the computer play", () => {
  const { clock, run } = manual();
  const out: ServerMessage[] = [];
  const s = new GameSession(rules, (m) => out.push(m as ServerMessage), { clock });
  s.handle({ t: "start", setup: { seed: 3, players: [{ name: "Ann", controller: "human" }, { name: "Bob", controller: "ai" }] } });
  run(50);
  assert.equal(s.state!.tick, 50);
  s.handle({ t: "cmd", command: { c: "unpack", item: -1, x: 0, y: 0 } });
  assert.equal(out.at(-1)!.t, "error");
  assert.ok(!("bug" in out.at(-1)!));
  run(400);
  assert.ok(s.state!.buildings.filter((b) => b.owner === 1).length > 0, "the computer built something");
});

test("a paused session moves by the ticks it is told, and only when paused", () => {
  const { clock, run } = manual();
  const out: ServerMessage[] = [];
  const s = new GameSession(rules, (m) => out.push(m as ServerMessage), { clock });
  s.handle({ t: "start", setup: { seed: 3, players: [{ name: "Ann", controller: "human" }] } });
  run(5);
  s.handle({ t: "step", ticks: 3 });
  assert.equal(out.at(-1)!.t, "error", "refused while the clock runs");
  s.handle({ t: "speed", speed: 0 });
  run(5);
  assert.equal(s.state!.tick, 5);
  s.handle({ t: "step", ticks: 3 });
  assert.equal(s.state!.tick, 8);
  assert.equal(out.at(-1)!.t, "state");
});

test("a replay plays back to the same state", () => {
  const { clock, run } = manual();
  const s = new GameSession(rules, () => {}, { clock, replayTicks: 100 });
  s.handle({ t: "start", setup: { seed: 9, players: [{ name: "Ann", controller: "human" }, { name: "Bob", controller: "ai" }] } });
  run(130);
  s.handle({ t: "cmd", command: { c: "dig", x: 6, y: 3 } });
  run(170);
  s.handle({ t: "cmd", command: { c: "pack", building: 1 } });
  run(25);
  const r = s.replay()!;
  assert.ok(r.base.tick <= 225);
  assert.deepEqual(playReplay(rules, r), s.state);
});
