// A clan at war goes for its enemy's doors and buildings inside its base, and a neutral's door that splits its base
// is war (std_ai.tcl fight_ai: EnemyDoorsList, EnemyProdList, is_splitting_my_base; filter_prods). A wooden door has
// three times a workshop's hit points (items/tueren.tcl).
import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "../src/jungle/rules.ts";
import { atWar, clanAi, clanAiTick, startWar } from "../src/jungle/clan.ts";
import { CLAN0, type Command, type State } from "../src/jungle/state.ts";
import { readGameFile } from "../../client/gameFiles.ts";

async function village() {
  const setup = await (rules as unknown as { prepare: (o: unknown, f: unknown) => Promise<unknown> }).prepare({ seed: 1, players: [{ name: "A", controller: "human" }], options: {} }, readGameFile);
  const s = rules.create(setup as never) as State;
  s.clans[0] = { name: "Voodoo", controller: "ai", marks: [], known: ["Feuerstelle"] } as unknown as State["clans"][number];
  const g0 = s.gnomes.find((x) => x.owner === 0)!;
  const x = g0.at % s.w;
  const y = Math.floor(g0.at / s.w);
  for (const g of s.gnomes.slice(0, 2)) s.gnomes.push({ ...structuredClone(g), id: s.nextId++, owner: CLAN0, job: null, path: [] });
  const put = (kind: string, owner: number, dx: number) => {
    const b = { ...s.buildings[0], id: s.nextId++, owner, kind, x: x + dx, y, w: kind === "Holztuer" ? 1 : 2, built: true, progress: 1e9, have: {}, order: null, worker: 0 } as unknown as State["buildings"][number];
    delete b.hp;
    s.buildings.push(b);
    return b;
  };
  const template = s.buildings[0];
  s.buildings = [template];
  const left = put("Hauklotz", CLAN0, -6);
  const right = put("Feuerstelle", CLAN0, 6);
  s.buildings = s.buildings.filter((b) => b !== template);
  // Our gnomes out of the way: the buildings are what is tested.
  for (const g of s.gnomes) if (g.owner === 0) g.hp = 0.005;
  clanAi(s.clans[0]).lastRaid = 1e9;
  const told: Command[] = [];
  const tick = () => clanAiTick(s, CLAN0, (g, c) => (c.c === "tell" && c.act === "walk" ? (g.at = c.y * s.w + c.x) : 0, void told.push(c)), () => {});
  return { s, put, tick, told, left, right };
}

test("clan: a neutral's door between two of its buildings is war, and its gnomes go at it", async () => {
  const { s, put, tick, told } = await village();
  const door = put("Holztuer", 0, 0);
  assert.equal(atWar(s, CLAN0, 0), false);
  const ev = tick();
  assert.equal(atWar(s, CLAN0, 0), true, "war");
  assert.ok(ev.some((e) => e.e === "clan" && e.msg === "Clantoenemy"), "told");
  assert.ok(told.some((c) => c.c === "tell" && c.act === "raze" && c.target === door.id), "sent at the door");
});

test("clan: a neutral's door beside its base is left alone; at war the enemy's door in its base is struck, then its workshop", async () => {
  const { s, put, tick, told } = await village();
  const door = put("Holztuer", 0, 12);
  const shop = put("Hauklotz", 0, 10);
  tick();
  assert.equal(atWar(s, CLAN0, 0), false, "no war over a door at its edge");
  assert.equal(told.filter((c) => c.c === "tell" && c.act === "raze").length, 0);
  startWar(s, CLAN0, 0);
  tick(), tick();
  assert.ok(told.some((c) => c.c === "tell" && c.act === "raze" && c.target === door.id), "the door first");
  s.buildings = s.buildings.filter((b) => b !== door);
  tick(), tick();
  assert.ok(told.some((c) => c.c === "tell" && c.act === "raze" && c.target === shop.id), "sent at the workshop");
});
