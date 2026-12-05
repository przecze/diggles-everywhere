// Regression tests for the owner's playthrough of 2026-11-15: a lane two wide goes down both sides level, two gnomes digging
// it together; the voodoo camp's handsaw is scenery, not an item.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "../src/jungle/rules.ts";
import { digCell, digPartner } from "../src/jungle/world.ts";
import { type State, addCreature, addItem } from "../src/jungle/state.ts";

const scene = (id = "item:Stein") => rules.create(rules.scenes!.find((x) => x.id === id)!.setup as never) as State;

test("dig: a tile's cell is four tiles, the same from each of them, its column partner among them", () => {
  const s = scene();
  for (let y = 2; y < s.h - 2; y++)
    for (const x of [9, 10, 11]) {
      const t = y * s.w + x;
      const c = digCell(s, t).sort((a, b) => a - b);
      assert.equal(new Set(c).size, 4, `${x},${y}`);
      assert.ok(c.includes(t) && c.includes(digPartner(s, t)), `${x},${y}`);
      for (const u of c) assert.deepEqual(digCell(s, u).sort((a, b) => a - b), c, `${x},${y} from ${u}`);
    }
});

// A two-wide lane in plain earth, dug by `n` gnomes standing at its mouth: how long, the widest gap between its two
// sides on the way, and how many tiles each dug.
function digLane(kind: "shaft" | "tunnel", n: number) {
  const s = scene();
  const w = s.w;
  const mine = s.gnomes.filter((g) => g.owner === 0);
  const [gx, gy] = [mine[0].at % w, Math.floor(mine[0].at / w)];
  const lane: number[] = [];
  if (kind === "shaft") {
    for (let y = gy + 1; y < gy + 16; y++) for (let x = gx - 4; x <= gx + 5; x++) s.tiles[y * w + x] = 1;
    for (let y = gy + 1; y < gy + 13; y++) for (const x of [gx, gx + 1]) lane.push(y * w + x);
  } else {
    for (let y = gy - 3; y <= gy + 2; y++) for (let x = gx + 2; x < gx + 20; x++) s.tiles[y * w + x] = 1;
    for (let x = gx + 2; x < gx + 16; x++) for (const y of [gy - 1, gy]) lane.push(y * w + x);
  }
  s.players[0].marks = [...lane];
  for (const [i, g] of mine.entries()) {
    g.path = [];
    if (i < n) Object.assign(g, { at: gy * w + gx - (kind === "shaft" ? 0 : 1) - (i % 2), job: null, told: false, nutrition: 100, alertness: 100 });
    else Object.assign(g, { at: gy * w + 2, job: { j: "sleep", building: 0, t: 1e9 } });
  }
  const along = (t: number) => (kind === "shaft" ? Math.floor(t / w) : t % w);
  const across = (t: number) => (kind === "shaft" ? t % w : Math.floor(t / w));
  const sides = [...new Set(lane.map(across))];
  const depth = (a: number) => {
    let d = 0;
    for (const t of lane.filter((t) => across(t) === a).sort((p, q) => along(p) - along(q))) if (s.tiles[t] === 0) d++; else break;
    return d;
  };
  const by = new Map<number, number>();
  let gap = 0;
  const start = s.tick;
  for (let k = 0; k < 20000 && !lane.every((t) => s.tiles[t] === 0); k++) {
    const at = new Map(s.gnomes.filter((x) => x.job?.j === "dig").map((x) => [(x.job as { tile: number }).tile, x.id]));
    rules.tick(s);
    for (const t of lane) if (s.tiles[t] === 0 && !by.has(t) && at.has(t)) by.set(t, at.get(t)!);
    const [a, b] = sides.map(depth);
    gap = Math.max(gap, Math.abs(a - b));
  }
  const left = lane.filter((t) => s.tiles[t] !== 0).length;
  const counts = [...by.values()].reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map<number, number>());
  return { ticks: s.tick - start, gap, left, counts: [...counts.values()] };
}

test("dig: a lane two wide is never dug two deep on one side, and two gnomes both dig it (the owner 11-15)", () => {
  for (const kind of ["shaft", "tunnel"] as const)
    for (const n of [1, 2, 3]) {
      const r = digLane(kind, n);
      assert.equal(r.left, 0, `${kind} by ${n}: all dug`);
      assert.ok(r.gap <= 1, `${kind} by ${n}: a side ${r.gap} ahead`);
      // "only one is allowed at a time and other waits": with two, each digs a fair share.
      if (n > 1) assert.ok(Math.min(...r.counts) >= 8, `${kind} by ${n}: tiles each ${r.counts}`);
    }
});

test("dig: two dig a tunnel faster than one (the owner 11-15: \"digging in group should be faster\")", () => {
  const one = digLane("tunnel", 1).ticks, two = digLane("tunnel", 2).ticks;
  assert.ok(two < one * 0.75, `one ${one} ticks, two ${two}`);
});

test("items: the handsaw lying in an old game goes (a dummy class, the camp's scenery)", () => {
  const s = scene();
  const g = s.gnomes.find((x) => x.owner === 0)!;
  addItem(s, "Fuchsschwanz", g.at);
  g.inv.push({ id: s.nextId++, kind: "Fuchsschwanz" });
  const u = (rules as unknown as { upgrade: (s: unknown) => State }).upgrade(JSON.parse(JSON.stringify(s)));
  assert.ok(!u.items.some((i) => i.kind === "Fuchsschwanz"));
  assert.ok(!u.gnomes.some((x) => x.inv.some((h) => h.kind === "Fuchsschwanz")));
});

test("every item has its model (a club found in a barrel lay as a stand-in box)", async () => {
  const { readFileSync, existsSync } = await import("node:fs");
  const { ITEMS } = await import("../src/jungle/data.ts");
  const path = new URL("../../../game-assets/models/classes.json", import.meta.url);
  if (!existsSync(path)) return;
  const classes = JSON.parse(readFileSync(path, "utf8")) as Record<string, { model?: string }>;
  const own = ["Schatzbuch"]; // its colour's model (buch_<colour>.glb), picked by jungle3d
  assert.deepEqual(ITEMS.filter((k) => !own.includes(k) && !classes[k]?.model), []);
});


test("a thing in a treasure barrel is the rules' alone: the scenery never draws it beside the closed barrel too", async () => {
  const { ruledThings, placeObjects } = await import("../src/jungle/state.ts");
  const o = (cls: string, x: number, extra: object = {}) => ({ cls, x, y: 8, z: 0, rot: 0, ...extra });
  const barrel = o("Schatztonne", 10.5);
  const inside = o("Schatzbuch", 10.52, { gains: [["exp_Holz", 0.03]] as [string, number][] });
  const lying = o("Schatzbuch", 14.5, { gains: [["exp_Holz", 0.03]] as [string, number][] });
  const ring = o("Ring_Der_Luft", 18.5);
  const tree = o("Baum_a", 20.5);
  const plant = o("Fresspflanze", 24.5);
  const objs = [barrel, inside, lying, ring, tree, plant];
  const ruled = ruledThings(objs);
  assert.deepEqual(objs.map((x) => ruled(x)), [false, true, true, false, false, true]);
  // And the rules agree: the book inside is the barrel's, the other one lies about, once each.
  const s = scene();
  const books = () => s.items.filter((i) => i.kind === "Schatzbuch").length;
  const before = books();
  placeObjects(s, objs.filter((x) => x !== plant));
  const b = s.barrels[s.barrels.length - 1];
  assert.deepEqual(b.contents.map((c) => c.kind), ["Schatzbuch"]);
  assert.equal(books() - before, 1);
});

test("a book is picked up as any thing, keeps its lesson in the inventory, and is read from there (eventgen.tcl: pickup, Alt readit)", () => {
  const s = scene();
  const g = s.gnomes.find((x) => x.owner === 0)!;
  const give = (c: Parameters<typeof rules.apply>[2]) => (rules.validate(s, 0, c), rules.apply(s, 0, c));
  const until = (what: () => unknown, most: number) => {
    for (let t = 0; t < most && !what(); t++) rules.tick(s);
    return !!what();
  };
  const book = addItem(s, "Schatzbuch", g.at);
  book.gain = ["exp_Holz", 0.05];
  g.inv = [];
  give({ c: "tell", gnomes: [g.id], act: "pickup", x: 0, y: 0, target: book.id });
  assert.ok(until(() => g.inv.some((h) => h.id === book.id), 2000), "picked up");
  assert.deepEqual(g.inv.find((h) => h.id === book.id)?.gain, ["exp_Holz", 0.05], "with what it teaches");
  const was = g.xp.Holz;
  give({ c: "tell", gnomes: [g.id], act: "open", x: 0, y: 0, target: book.id });
  assert.ok(until(() => !s.items.some((i) => i.id === book.id) && !g.inv.some((h) => h.id === book.id), 2000), "read and used up");
  assert.ok(g.xp.Holz > was, "and learnt from");
});

test("a hamster is caught, never struck: a slingshot paralyzes it first (z_procs.tcl pickup, shoot_result), bare hands walk up", () => {
  for (const sling of [true, false]) {
    const s = scene();
    const g = s.gnomes.find((x) => x.owner === 0)!;
    s.gnomes = [g];
    g.inv = sling ? [{ id: s.nextId++, kind: "Steinschleuder" }] : [];
    g.xp.Kampf = 1;
    const ham = addCreature(s, "Hamster", g.at + 4);
    const hp = ham.hp;
    rules.validate(s, 0, { c: "tell", gnomes: [g.id], act: "catch", x: 0, y: 0, target: ham.id });
    rules.apply(s, 0, { c: "tell", gnomes: [g.id], act: "catch", x: 0, y: 0, target: ham.id });
    let limp = false;
    for (let t = 0; t < 4000 && s.creatures.includes(ham); t++) {
      rules.tick(s);
      limp ||= ham.paralyzed !== undefined;
      assert.equal(ham.hp, hp, "never hurt");
    }
    if (sling) assert.ok(limp, "shot limp first");
    else assert.ok(!limp, "no slingshot, no shot");
    if (sling) assert.ok(g.inv.some((h) => h.kind === "Hamster"), "then in the inventory");
  }
});
