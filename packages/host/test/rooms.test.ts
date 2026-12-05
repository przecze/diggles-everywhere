import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "@app/game";
import type { GameEvent, GameRules, RoomKind } from "@app/kit";
import { type Clock, patch } from "@app/server";
import type { HostServerMessage } from "../src/protocol.ts";
import { type HostTime, type Note, Rooms } from "../src/rooms.ts";

/** A host for the game's rules, as a co-op game of `coop` (none: a seat each), or with these kinds of room. */
function setup(coop?: number, kinds?: RoomKind[]) {
  let now = 0;
  const waits: { at: number; fn: () => void }[] = [];
  const time: HostTime = {
    now: () => now,
    after: (ms, fn) => {
      const w = { at: now + ms, fn };
      waits.push(w);
      return () => void waits.splice(waits.indexOf(w), 1);
    },
  };
  const ticks = new Set<() => void>();
  const clock: Clock = { every: (_ms, fn) => (ticks.add(fn), () => ticks.delete(fn)) };
  const notes: { key: string; note: Note }[] = [];
  const bugs: unknown[] = [];
  const rooms = new Rooms({ rules: { ...(rules as unknown as GameRules<unknown, unknown, GameEvent>), coop, rooms: kinds }, time, clock, code: () => "ROOM1", seed: () => 5, rate: null, onBug: (e) => bugs.push(e), notify: (key, note) => notes.push({ key, note }), goneMs: 1000 });
  const client = (key: string, name: string) => {
    const got: HostServerMessage[] = [];
    return { c: rooms.connect((m) => got.push(m), { key, name }), got };
  };
  /** Time passes: waits due run, and the room clocks tick `n` times. */
  const pass = (ms: number, n = 0) => {
    now += ms;
    for (const w of waits.filter((w) => w.at <= now)) (waits.splice(waits.indexOf(w), 1), w.fn());
    for (let i = 0; i < n; i++) for (const f of [...ticks]) f();
  };
  return { rooms, client, pass, notes, bugs };
}

const lastState = (m: HostServerMessage[]) => m.filter((x) => x.t === "game" && x.msg.t === "state").at(-1);

test("two players start a room, play, and the computer stands in for one who left", () => {
  const { rooms, client, pass, bugs } = setup();
  const ann = client("k-ann", "Ann");
  const bob = client("k-bob", "Bob");
  rooms.message(ann.c, { t: "mpCreate", name: "Ann", seats: 3, ai: 1 });
  rooms.message(bob.c, { t: "mpJoin", room: "room1", name: "Bob" });
  rooms.message(ann.c, { t: "mpStart" });
  pass(100, 40);
  assert.ok(lastState(bob.got), "Bob sees the game");
  rooms.message(bob.c, { t: "game", msg: { t: "cmd", command: { c: "dig", x: 26, y: 12 } } });
  // Not his to change: the clock's speed.
  rooms.message(bob.c, { t: "game", msg: { t: "speed", speed: 8 } });
  assert.equal(bob.got.at(-1)!.t, "mpError");
  rooms.disconnect(bob.c);
  pass(1500, 10);
  const room = rooms.rooms.get("ROOM1")!;
  assert.deepEqual(room.info.away, [1]);
  assert.equal(room.session!.controllerOf(1), "ai");
  // Back on another device: the seat is his again (by his account, whatever name he typed), with the game as it stands.
  const bob2 = client("k-bob", "Bob");
  rooms.message(bob2.c, { t: "mpJoin", room: "ROOM1", name: "whatever" });
  assert.equal(room.session!.controllerOf(1), "human");
  assert.ok(lastState(bob2.got));
  assert.deepEqual(bugs, []);
});

test("an empty room waits; what concerns a player away rings their devices and waits in their recap", () => {
  const { rooms, client, pass, notes, bugs } = setup();
  const ann = client("k-ann", "Ann");
  const bob = client("k-bob", "Bob");
  rooms.message(ann.c, { t: "mpCreate", name: "Ann", seats: 2 });
  rooms.message(ann.c, { t: "mpSettings", standIn: false });
  rooms.message(bob.c, { t: "mpJoin", room: "ROOM1", name: "Bob" });
  rooms.message(ann.c, { t: "mpStart" });
  const room = rooms.rooms.get("ROOM1")!;
  const tick = () => (room.session!.state as { tick: number }).tick;
  // (Both in from their game pages: the clock runs.)
  for (const [c, name] of [[ann.c, "Ann"], [bob.c, "Bob"]] as const) rooms.message(c, { t: "mpJoin", room: "ROOM1", name });
  pass(0, 20);
  assert.ok(tick() > 0);
  rooms.disconnect(ann.c);
  rooms.disconnect(bob.c);
  const at = tick();
  pass(0, 50);
  assert.equal(tick(), at, "nobody here: the game waits as it stands");
  // Bob comes back; Ann stays away while her colonists have nothing to do (nobody marked anything).
  const bob2 = client("k-bob", "Bob");
  rooms.message(bob2.c, { t: "mpJoin", room: "ROOM1", name: "Bob" });
  pass(0, 400);
  assert.ok(notes.some((n) => n.key === "k-ann" && /waits/.test(n.note.title)), JSON.stringify(notes));
  const ann2 = client("k-ann", "Ann");
  rooms.message(ann2.c, { t: "mpJoin", room: "ROOM1", name: "Ann" });
  const recap = ann2.got.find((m) => m.t === "mpRecap");
  assert.ok(recap && recap.t === "mpRecap" && recap.lines.length >= 1);
  assert.deepEqual(bugs, []);
});

test("nonsense from a browser is refused, not a bug", () => {
  const { rooms, client, bugs } = setup();
  const x = client("k-x", "X");
  for (const m of [null, 5, { t: "mpCreate" }, { t: "mpJoin", room: 4 }, { t: "game", msg: { t: "start", setup: {} } }, { t: "nope" }]) rooms.message(x.c, m as never);
  assert.ok(x.got.every((m) => m.t === "mpError"));
  assert.deepEqual(bugs, []);
});

test("a co-op game: everyone in the room plays the one seat, a third joins while it runs, and nobody's leaving hands it to the computer", () => {
  const { rooms, client, pass, bugs } = setup(3);
  {
    const ann = client("k-ann", "Ann");
    const bob = client("k-bob", "Bob");
    rooms.message(ann.c, { t: "mpCreate", name: "Ann", seats: 4, ai: 2 });
    rooms.message(bob.c, { t: "mpJoin", room: "room1", name: "Bob" });
    const room = rooms.rooms.get("ROOM1")!;
    assert.deepEqual([room.info.seats, room.info.ai, room.info.players.map((p) => p.seat)], [1, 0, [0, 0]]);
    rooms.message(ann.c, { t: "mpStart" });
    pass(100, 40);
    assert.ok(lastState(ann.got) && lastState(bob.got), "both see the colony");
    // Both give orders to the same colony.
    const before = bob.got.length;
    rooms.message(bob.c, { t: "game", msg: { t: "cmd", command: { c: "dig", x: 26, y: 12 } } });
    pass(100, 2);
    assert.ok(!bob.got.slice(before).some((m) => m.t === "mpError"), JSON.stringify(bob.got.slice(before).filter((m) => m.t === "mpError")));
    // A third comes in while it runs, a fourth finds it full.
    const cid = client("k-cid", "Cid");
    rooms.message(cid.c, { t: "mpJoin", room: "ROOM1", name: "Cid" });
    assert.ok(lastState(cid.got), "Cid sees the game as it stands");
    const dan = client("k-dan", "Dan");
    rooms.message(dan.c, { t: "mpJoin", room: "ROOM1", name: "Dan" });
    assert.equal(dan.got.at(-1)!.t, "mpError");
    // One leaves: the others play on, the computer takes nothing over.
    rooms.disconnect(bob.c);
    pass(1500, 10);
    assert.deepEqual(room.info.away ?? [], []);
    assert.equal(room.session!.controllerOf(0), "human");
    assert.deepEqual(bugs, []);
  }
});

test("a co-op game: what one player has done is told to the other at once, and to one who was away when they come back", () => {
  const { rooms, client, pass, bugs } = setup(3);
  const ann = client("k-ann", "Ann");
  const bob = client("k-bob", "Bob");
  rooms.message(ann.c, { t: "mpCreate", name: "Ann", seats: 1 });
  rooms.message(bob.c, { t: "mpJoin", room: "ROOM1", name: "Bob" });
  rooms.message(ann.c, { t: "mpStart" });
  pass(100, 20);
  // Two wukers to send the gnomes at (a dig mark is no line any more: too much noise for the newsticker).
  const state = rooms.rooms.get("ROOM1")!.session!.state as { nextId: number; gnomes: { at: number }[]; creatures: unknown[] };
  const spots = [0, 1].map(() => {
    const id = state.nextId++;
    const at = state.gnomes[0]!.at;
    state.creatures.push({ id, kind: "Wuker", at, dx: 0.5, path: [], step: 0, stepLen: 0, hp: 1, face: -1, home: at, target: 0, cool: 0, wait: 2, hunted: false, hit: 0 });
    return { creature: id };
  });
  rooms.message(bob.c, { t: "game", msg: { t: "cmd", command: { c: "attack", ...spots[0]! } } });
  const did = ann.got.filter((m) => m.t === "mpDid");
  assert.equal(did.length, 1);
  assert.deepEqual([did[0]!.from, did[0]!.line.by, did[0]!.line.body], ["Bob", "Bob", "sends gnomes to fight"]);
  assert.ok(!bob.got.some((m) => m.t === "mpDid"), "not told to the one who did it");
  // Ann goes; Bob marks more; Ann comes back and reads it, Bob's own doings are never read back to him.
  rooms.disconnect(ann.c);
  rooms.message(bob.c, { t: "game", msg: { t: "cmd", command: { c: "attack", ...spots[1]! } } });
  pass(100, 5);
  const ann2 = client("k-ann", "Ann");
  rooms.message(ann2.c, { t: "mpJoin", room: "ROOM1", name: "Ann" });
  const recap = ann2.got.find((m) => m.t === "mpRecap");
  assert.ok(recap && recap.lines.some((l) => l.by === "Bob" && l.body === "sends gnomes to fight"), JSON.stringify(recap));
  assert.equal(recap.lines.filter((l) => l.by === "Bob").length, 1, "only what she missed");
  rooms.disconnect(bob.c);
  const bob2 = client("k-bob", "Bob");
  rooms.message(bob2.c, { t: "mpJoin", room: "ROOM1", name: "Bob" });
  assert.ok(!bob2.got.some((m) => m.t === "mpRecap" && m.lines.some((l) => l.by === "Bob")));
  assert.deepEqual(bugs, []);
});

test("a browser that asks gets each state as what changed since the last, and it adds up to the same game", () => {
  const { rooms, client, pass } = setup();
  const ann = client("k-ann", "Ann");
  const bob = client("k-bob", "Bob");
  rooms.message(bob.c, { t: "mpDelta" });
  rooms.message(ann.c, { t: "mpCreate", name: "Ann", seats: 2, ai: 0 });
  rooms.message(bob.c, { t: "mpJoin", room: "room1", name: "Bob" });
  rooms.message(ann.c, { t: "mpStart" });
  for (const [c, name] of [[ann.c, "Ann"], [bob.c, "Bob"]] as const) rooms.message(c, { t: "mpJoin", room: "ROOM1", name });
  pass(100, 10);
  rooms.message(bob.c, { t: "game", msg: { t: "cmd", command: { c: "dig", x: 26, y: 12 } } });
  pass(100, 40);
  let state: unknown;
  let deltas = 0;
  let read = 0;
  const catchUp = () => {
    for (const m of bob.got.slice(read)) {
      if (m.t === "game" && m.msg.t === "state") state = m.msg.state;
      else if (m.t === "gameDelta") ((state = patch(state, m.d)), deltas++);
    }
    read = bob.got.length;
  };
  catchUp();
  // (A state goes out every other tick: on to one that did.)
  const room = rooms.rooms.get("ROOM1")!;
  const held = () => room.session!.state as never;
  for (let i = 0; i < 3 && (state as { tick: number }).tick !== rules.tickOf(held()); i++) (pass(100, 1), catchUp());
  assert.ok(deltas > 5, "changes were sent");
  const whole = bob.got.filter((m) => m.t === "game" && m.msg.t === "state").length;
  assert.equal(whole, 1, "the whole state once");
  // (Ann plays the other seat; what Bob has is his own seat's view as the host has it now.)
  assert.deepEqual(JSON.parse(JSON.stringify(state)), JSON.parse(JSON.stringify(rules.view(held(), 1))));
});

test("what a player is at goes to the others of the room, and its end when they leave", () => {
  const { rooms, client } = setup(4);
  const ann = client("k-ann", "Ann");
  const bob = client("k-bob", "Bob");
  rooms.message(ann.c, { t: "mpCreate", name: "Ann", seats: 1 });
  rooms.message(bob.c, { t: "mpJoin", room: "room1", name: "Bob" });
  rooms.message(ann.c, { t: "mpHere", data: { sel: [3, 4] } });
  assert.deepEqual(bob.got.at(-1), { t: "mpHere", from: "Ann", data: { sel: [3, 4] } });
  assert.ok(!ann.got.some((m) => m.t === "mpHere"), "not back to who said it");
  rooms.message(ann.c, { t: "mpHere", data: { big: "x".repeat(700) } });
  assert.equal(ann.got.at(-1)!.t, "mpError");
  rooms.disconnect(ann.c);
  assert.ok(bob.got.some((m) => m.t === "mpHere" && m.from === "Ann" && m.data === null));
});

test("in a shared colony anyone may pause the game and let it run on, never faster", () => {
  const { rooms, client, pass } = setup(4);
  const ann = client("k-ann", "Ann");
  const bob = client("k-bob", "Bob");
  rooms.message(ann.c, { t: "mpCreate", name: "Ann", seats: 1 });
  rooms.message(bob.c, { t: "mpJoin", room: "room1", name: "Bob" });
  rooms.message(ann.c, { t: "mpStart" });
  pass(100, 10);
  const room = rooms.rooms.get("ROOM1")!;
  const tick = () => (room.session!.state as { tick: number }).tick;
  rooms.message(bob.c, { t: "game", msg: { t: "speed", speed: 0 } });
  assert.equal(room.session!.speedNow(), 0);
  assert.deepEqual([room.chat!.at(-1)!.text, room.chat!.at(-1)!.args], ["%1 paused the game.", ["Bob"]]);
  rooms.message(bob.c, { t: "game", msg: { t: "speed", speed: 4 } });
  assert.equal(bob.got.at(-1)!.t, "mpError");
  assert.equal(room.session!.speedNow(), 0);
  rooms.message(ann.c, { t: "game", msg: { t: "speed", speed: 1 } });
  assert.equal(room.session!.speedNow(), 1);
  const before = tick();
  pass(100, 10);
  assert.ok(tick() > before);
});

test("a shared colony's chat: numbered lines, typing, reactions, a picture, and a ring for the player away", () => {
  const { rooms, client, pass, notes } = setup(2);
  const ann = client("k-ann", "Ann");
  const bob = client("k-bob", "Bob");
  rooms.message(ann.c, { t: "mpCreate", name: "Ann", seats: 1 });
  rooms.message(bob.c, { t: "mpJoin", room: "ROOM1", name: "Bob" });
  rooms.message(ann.c, { t: "mpStart" });
  rooms.message(ann.c, { t: "mpTyping" });
  assert.deepEqual(bob.got.at(-1), { t: "mpTyping", from: "Ann" });
  rooms.message(ann.c, { t: "mpChat", text: "hi", img: "abc-1.jpg" });
  const said = bob.got.filter((m) => m.t === "mpChat").at(-1);
  assert.ok(said?.t === "mpChat" && said.lines[0].n === 1 && said.lines[0].img === "abc-1.jpg");
  rooms.message(bob.c, { t: "mpReact", n: 1, emoji: "👍" });
  const reacted = ann.got.filter((m) => m.t === "mpChat").at(-1);
  assert.ok(reacted?.t === "mpChat" && reacted.lines[0].n === 1);
  assert.deepEqual(reacted.lines[0].react, { "👍": ["Bob"] });
  // Bob gone: Ann's words ring his devices (once a minute at most), with a link that opens the chat.
  rooms.disconnect(bob.c);
  pass(10);
  rooms.message(ann.c, { t: "mpChat", text: "where are you?" });
  rooms.message(ann.c, { t: "mpChat", text: "and now?" });
  const rung = notes.filter((n) => n.note.tag.startsWith("chat-"));
  assert.equal(rung.length, 1);
  assert.equal(rung[0].key, "k-bob");
  assert.ok(rung[0].note.url.endsWith("&chat"));
});

test("a shared colony's clock holds while nobody in the room is watching, and runs on when one is back", () => {
  const { rooms, client, pass } = setup(4);
  const ann = client("k-ann", "Ann");
  const bob = client("k-bob", "Bob");
  rooms.message(ann.c, { t: "mpCreate", name: "Ann", seats: 1, ai: 0 });
  rooms.message(bob.c, { t: "mpJoin", room: "room1", name: "Bob" });
  rooms.message(ann.c, { t: "mpStart" });
  pass(100, 5);
  const room = rooms.rooms.get("ROOM1")!;
  assert.equal(room.session!.speedNow(), 1);
  // One looks away: the other still plays.
  rooms.message(ann.c, { t: "mpAway", away: true });
  assert.equal(room.session!.speedNow(), 1);
  // Both: held.
  rooms.message(bob.c, { t: "mpAway", away: true });
  assert.equal(room.session!.speedNow(), 0);
  rooms.message(bob.c, { t: "mpAway", away: false });
  assert.equal(room.session!.speedNow(), 1);
  // The one watching leaves the room: only one who looks away is left.
  rooms.disconnect(bob.c);
  assert.equal(room.session!.speedNow(), 0);
  rooms.message(ann.c, { t: "mpAway", away: false });
  assert.equal(room.session!.speedNow(), 1);
  // A pause by hand stays a pause.
  rooms.message(ann.c, { t: "game", msg: { t: "speed", speed: 0 } });
  rooms.message(ann.c, { t: "mpAway", away: true });
  rooms.message(ann.c, { t: "mpAway", away: false });
  assert.equal(room.session!.speedNow(), 0);
});

test("a shared colony's chat says who joined and who left (a quick reconnect says nothing), and hands the doings over", () => {
  const { rooms, client, pass } = setup(2);
  const ann = client("k-ann", "Ann");
  rooms.message(ann.c, { t: "mpCreate", name: "Ann", seats: 1 });
  rooms.message(ann.c, { t: "mpStart" });
  const bob = client("k-bob", "Bob");
  rooms.message(bob.c, { t: "mpJoin", room: "ROOM1", name: "Bob" });
  const room = rooms.rooms.get("ROOM1")!;
  const texts = () => room.chat!.map((l) => `${l.text}|${(l.args ?? []).join()}`);
  assert.deepEqual(texts(), ["%1 joined the game.|Bob"]);
  // A blink of the connection: nothing.
  rooms.disconnect(bob.c);
  pass(5_000);
  const bob2 = client("k-bob", "Bob");
  rooms.message(bob2.c, { t: "mpJoin", room: "ROOM1", name: "Bob" });
  pass(40_000);
  assert.deepEqual(texts(), ["%1 joined the game.|Bob"]);
  rooms.disconnect(bob2.c);
  pass(31_000);
  assert.deepEqual(texts().at(-1), "%1 left the game.|Bob");
  // Back: the room's record of the doings comes with the game.
  (room.journal ??= {})[0] = [{ n: 1, at: 1, tick: 0, title: "", body: "marked rock", by: "Ann" }];
  const bob3 = client("k-bob", "Bob");
  rooms.message(bob3.c, { t: "mpJoin", room: "ROOM1", name: "Bob" });
  assert.ok(bob3.got.some((m) => m.t === "mpLog" && m.lines[0].body === "marked rock"));
});

test("a game's kinds of room: a shared colony, or a game of seats begun from what its host chose in the game's window", () => {
  const kinds: RoomKind[] = [
    { id: "coop", label: "Play together", coop: 4, scenario: "" },
    { id: "deathmatch", label: "Deathmatch", scenario: "dm:multi_dm_kris_4p_001", setup: true },
  ];
  {
    const { rooms, client, pass, bugs } = setup(undefined, kinds);
    const ann = client("k-ann", "Ann");
    const bob = client("k-bob", "Bob");
    rooms.message(ann.c, { t: "mpCreate", name: "Ann", seats: 2, kind: "nope" });
    assert.equal(ann.got.at(-1)!.t, "mpError", "a kind the game hasn't is refused");
    rooms.message(ann.c, { t: "mpCreate", name: "Ann", seats: 3, ai: 1, kind: "deathmatch" });
    const room = rooms.rooms.get("ROOM1")!;
    assert.deepEqual([room.info.kind, room.info.seats, room.info.ai], ["deathmatch", 3, 1], "a room of seats");
    rooms.message(bob.c, { t: "mpJoin", room: "ROOM1", name: "Bob" });
    // The host's choice from the game's window; a guest's is not taken.
    rooms.message(bob.c, { t: "mpSettings", scenario: "dm:multi_dm_lava_2p_001", about: "x" });
    assert.equal(room.info.scenario, undefined);
    rooms.message(ann.c, { t: "mpSettings", scenario: "dm:multi_dm_kris_4p_002:7:p10-p21-n32", about: "Death Match · 4P kristall n · Dwarves 7" });
    assert.deepEqual([room.info.scenario, room.info.about], ["dm:multi_dm_kris_4p_002:7:p10-p21-n32", "Death Match · 4P kristall n · Dwarves 7"]);
    rooms.message(ann.c, { t: "mpSettings", scenario: "" });
    assert.deepEqual([room.info.scenario, room.info.about], [undefined, undefined], "an empty one clears it: the kind's own again");
    rooms.message(ann.c, { t: "mpSettings", scenario: "dm:multi_dm_kris_4p_002:7:p10-p21-n32", about: "Death Match · 4P kristall n · Dwarves 7" });
    rooms.message(ann.c, { t: "mpStart" });
    const tick = () => (room.session!.state as { tick: number }).tick;
    // The game waits for its people to come in from their game pages (the original's "waiting for players...").
    pass(100, 5);
    assert.equal(tick(), 0, "nobody plays ahead");
    const ann2 = client("k-ann", "Ann");
    rooms.message(ann2.c, { t: "mpJoin", room: "ROOM1", name: "Ann" });
    pass(100, 5);
    assert.equal(tick(), 0, "Bob isn't in yet");
    const bob2 = client("k-bob", "Bob");
    rooms.message(bob2.c, { t: "mpJoin", room: "ROOM1", name: "Bob" });
    pass(100, 5);
    assert.ok(tick() > 0, "all in: the clock runs");
    const st = lastState(bob2.got);
    assert.ok(st && st.t === "game" && st.msg.t === "state");
    assert.equal((st.msg.state as { scenario: string }).scenario, "dm:multi_dm_kris_4p_002:7:p10-p21-n32-x0-x0-x0-x0-x0", "begun from the host's choice, the seats as the room had them");
    assert.deepEqual([0, 1, 2].map((k) => room.session!.controllerOf(k)), ["human", "human", "none"], "the computer's seat is the rules' own (a clan), not the platform's");
    // Where one looks is a shared colony's aid: an opponent never hears it.
    rooms.message(ann2.c, { t: "mpHere", data: { sel: [3] } });
    assert.ok(![...bob.got, ...bob2.got].some((m) => m.t === "mpHere" && m.data), "Bob doesn't see where Ann looks");
    assert.deepEqual(bugs, []);
  }
  {
    // The shared colony: one seat for all; no choice to make.
    const { rooms, client } = setup(undefined, kinds);
    const ann = client("k-ann", "Ann");
    rooms.message(ann.c, { t: "mpCreate", name: "Ann", seats: 3, kind: "coop" });
    const room = rooms.rooms.get("ROOM1")!;
    assert.deepEqual([room.info.kind, room.info.seats], ["coop", 1]);
    rooms.message(ann.c, { t: "mpSettings", scenario: "dm:multi_dm_kris_4p_001", about: "x" });
    assert.equal(room.info.scenario, undefined, "a kind that asks no choices takes none");
  }
});

test("a game of seats whose player never comes in from the game page begins anyway after a while", () => {
  const { rooms, client, pass } = setup();
  const ann = client("k-ann", "Ann");
  const bob = client("k-bob", "Bob");
  rooms.message(ann.c, { t: "mpCreate", name: "Ann", seats: 2 });
  rooms.message(bob.c, { t: "mpJoin", room: "ROOM1", name: "Bob" });
  rooms.message(ann.c, { t: "mpStart" });
  const room = rooms.rooms.get("ROOM1")!;
  const tick = () => (room.session!.state as { tick: number }).tick;
  rooms.message(ann.c, { t: "mpJoin", room: "ROOM1", name: "Ann" });
  pass(30_000, 5);
  assert.equal(tick(), 0, "waiting for Bob");
  pass(30_000, 5);
  assert.ok(tick() > 0, "a minute: on without him");
});
