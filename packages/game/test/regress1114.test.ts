// Regression tests for the fixes of 2026-11-14 that went in without one: a tunnel's column is one digger's, the news
// has no line per dig mark but one for a finished cave, books of service, metal and energy teach and say by how much,
// food in the pockets before food on the ground, the Peacers' two keep to their camp, the cave stamp's own rule.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "../src/jungle/rules.ts";
import { decide } from "../src/jungle/brain.ts";
import { tell } from "../src/jungle/journal.ts";
import { digPartner } from "../src/jungle/world.ts";
import { hangs } from "../src/jungle/creatures.ts";
import { CLAN0, type State, addGnome, addItem, caveFaults, caveLips, caveTiles } from "../src/jungle/state.ts";

const scene = (id = "item:Stein") => rules.create(rules.scenes!.find((x) => x.id === id)!.setup as never) as State;
const FOODS = ["Grillpilz", "Grillhamster", "Raupensuppe", "Pilzbrot"];

test("dig: a tile's column partner is the tile right over or under it, and its partner is the tile again", () => {
  const s = scene();
  for (let y = 2; y < s.h - 2; y++) {
    const t = y * s.w + 10;
    const p = digPartner(s, t);
    assert.equal(Math.abs(p - t), s.w, `row ${y}`);
    assert.equal(digPartner(s, p), t, `row ${y} pairs both ways`);
  }
});

test("news: a dig mark is no line in the co-op newsticker, a planned cave is", () => {
  const s = scene();
  assert.equal(tell(s, { command: { c: "dig", x: 10, y: 10 } as never }), null);
  assert.equal(tell(s, { command: { c: "undig", x: 10, y: 10 } as never }), null);
  const cave = tell(s, { command: { c: "cave", x: 10, y: 10, size: 1 } as never });
  assert.equal(cave?.at, 10 * s.w + 10);
});

test("news: a finished cave is one line, at its tile", () => {
  const s = scene();
  const told = tell(s, { event: { e: "caveDone", tile: 123, seat: 0 } });
  assert.equal(told?.title, "A cave is finished.");
  assert.equal(told?.at, 123);
});

/** A gnome reads a book lying where it stands; the read event it gives. */
function readBook(gain: [string, number], prep?: (s: State, g: State["gnomes"][number]) => void) {
  const s = scene();
  const g = s.gnomes.find((x) => x.owner === 0)!;
  prep?.(s, g);
  const it = addItem(s, "Schatzbuch", g.at);
  it.gain = gain;
  g.job = { j: "read", item: it.id };
  g.busy = 0;
  for (let k = 0; k < 400; k++) {
    const e = (rules.tick(s) as { e: string; gnome?: number; points?: number; gain?: [string, number] }[]).find((x) => x.e === "read" && x.gnome === g.id);
    if (e) return { s, g, e };
  }
  assert.fail("it never read the book");
}

for (const skill of ["Service", "Metall", "Energie"] as const) {
  test(`books: a book of ${skill} teaches it and the news tells the points`, () => {
    let before = 0;
    const { s, g, e } = readBook([`exp_${skill}`, 0.2], (_s, g) => ((g.xp[skill] = 0.1), (before = 0.1)));
    assert.ok(Math.abs(g.xp[skill] - (before + 0.2)) < 1e-9, `${skill} ${g.xp[skill]}`);
    assert.equal(e.points, 20);
    assert.ok(!s.items.some((i) => i.kind === "Schatzbuch" && i.gain?.[0] === `exp_${skill}`), "the book is used up");
  });
}

test("books: a skill already near full gains only up to full, and the news says the true points", () => {
  const { g, e } = readBook(["exp_Holz", 0.5], (_s, g) => (g.xp.Holz = 0.75));
  assert.equal(g.xp.Holz, 1);
  assert.equal(e.points, 25);
});

test("eat: food in the pocket comes before food on the ground", () => {
  const s = scene();
  s.mushrooms = [];
  const g = s.gnomes.find((x) => x.owner === 0)!;
  g.nutrition = 0.02;
  // At leisure the whole day, its plan to eat first.
  g.shift = { ...g.shift, len: 0 };
  g.agenda = ["eat"];
  g.agendaAt = s.tick;
  addItem(s, "Grillpilz", g.at + 1);
  const mine = { id: s.nextId++, kind: "Grillpilz" as const };
  g.inv.push(mine as never);
  const j = decide(s, g) as { j: string; item?: number; inv?: boolean } | null;
  assert.equal(j?.j, "eat");
  assert.equal(j?.inv, true);
  assert.equal(j?.item, mine.id);
});

test("eat: a fed gnome leaves the food in its pocket", () => {
  const s = scene();
  s.items = s.items.filter((i) => !FOODS.includes(i.kind));
  const g = s.gnomes.find((x) => x.owner === 0)!;
  g.nutrition = 1;
  g.inv.push({ id: s.nextId++, kind: "Grillpilz" } as never);
  for (let k = 0; k < 600; k++) rules.tick(s);
  assert.equal(g.inv.filter((i) => i.kind === "Grillpilz").length, 1);
});

test("Peacers: one of the two met at the camp who strayed walks back while the clan sleeps, and not once it wakes", () => {
  const s = scene();
  // The Peacers' clan as first contact makes it (scenes.ts story:ErsterKontakt), its AI still asleep.
  s.clans[0] = { name: "Voodoo", controller: "ai", marks: [], known: ["Feuerstelle", "Zelt", "Grillpilz"] } as unknown as State["clans"][number];
  const clan = s.clans[0] as { active?: boolean };
  clan.active = false;
  const me = s.gnomes.find((x) => x.owner === 0)!;
  // A Peacer at the player's camp, its own camp twelve tiles along the floor (the strayed one of a game from before).
  let camp = me.at;
  for (let k = 1; k <= 14 && s.tiles[me.at + k] === 0 && s.tiles[me.at + k + s.w] !== 0; k++) camp = me.at + k;
  assert.ok(camp - me.at > 10, "floor enough");
  const p = addGnome(s, CLAN0, me.at, 0.5, false);
  p.camp = camp;
  s.players[0].fog?.fill(255);
  const j = decide(s, p) as { j: string; to?: number } | null;
  assert.deepEqual(j, { j: "walk", to: camp });
  clan.active = true;
  const k = decide(s, p) as { j: string; to?: number } | null;
  assert.ok(!(k?.j === "walk" && k.to === camp), "awake: the camp no longer holds it");
});

test("caves: a stamp's lips are the two ends of its mouth's two rows, inside its tiles", () => {
  const s = scene();
  for (const size of [0, 1, 2]) {
    const all = caveTiles(s, size, 20, 20);
    if (!all) continue;
    const lips = caveLips(s, size, 20, 20);
    assert.equal(lips.length, 4, `size ${size}`);
    for (const t of lips) assert.ok(all.includes(t), `size ${size}: lip ${t} in the stamp`);
    assert.equal(new Set(lips.map((t) => Math.floor(t / s.w))).size, 2, "two rows");
  }
});

test("caves: a stamp in untouched rock with no dug mouth is refused, and off the map's edge too", () => {
  const s = scene();
  // Deep in the rock under the start: no tunnel dug to it, the mouth's rows not open ground.
  const bad = caveFaults(s, 0, 1, 20, s.h - 6);
  assert.ok(bad && bad.length > 0, "faults in rock");
  const edge = caveFaults(s, 0, 1, 1, s.h - 6);
  assert.ok(edge === null || edge.length > 0, "the edge is refused");
});

test("fight: a gnome standing on its floor does not hang", () => {
  const s = scene();
  const g = s.gnomes.find((x) => x.owner === 0)!;
  assert.equal(hangs(s, g.at), false);
});
