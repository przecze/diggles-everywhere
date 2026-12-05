// A clan at war raids its enemy's buildings too (std_ai.tcl target_search: `-type {production energy store protection
// gnome}`; order_attack → evt_task_attack on the building): with no gnome to go for, the party is told to raze one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "../src/jungle/rules.ts";
import { clanAi, clanAiTick, startWar } from "../src/jungle/clan.ts";
import { CLAN0, type State } from "../src/jungle/state.ts";
import { readGameFile } from "../../client/gameFiles.ts";

test("clan: a raid goes for a building when that is what is there", async () => {
  const setup = await (rules as unknown as { prepare: (o: unknown, f: unknown) => Promise<unknown> }).prepare({ seed: 1, players: [{ name: "A", controller: "human" }], options: {} }, readGameFile);
  const s = rules.create(setup as never) as State;
  // A clan of two beside us (as the scenes stage one).
  s.clans[0] = { name: "Voodoo", controller: "ai", marks: [], known: ["Feuerstelle"] } as unknown as State["clans"][number];
  const clan = 0;
  const seat = CLAN0;
  for (const g of s.gnomes.slice(0, 2)) s.gnomes.push({ ...structuredClone(g), id: s.nextId++, owner: seat, job: null, path: [] });
  const g0 = s.gnomes.find((x) => x.owner === 0)!;
  const b = { ...s.buildings[0], id: s.nextId++, owner: 0, kind: "Hauklotz", x: g0.at % s.w, y: Math.floor(g0.at / s.w), w: 2, built: true, progress: 1e9, have: {}, order: null, worker: 0 } as unknown as State["buildings"][number];
  s.buildings = s.buildings.filter((x) => x.owner !== 0).concat(b);
  // No gnome of ours to go for.
  for (const g of s.gnomes) if (g.owner === 0) g.hp = 0.005;
  startWar(s, seat, 0);
  clanAi(s.clans[clan]).lastRaid = -1e9;
  for (const g of s.gnomes) if (g.owner === seat) g.xp.Kampf = Math.max(g.xp.Kampf ?? 0, 2);
  let razed = 0;
  for (let k = 0; k < 40 && !razed; k++)
    clanAiTick(
      s,
      seat,
      (g, c) => {
        if (c.c !== "tell") return;
        // Told to walk, it is there at once (the walking is not what is tested).
        if (c.act === "walk") g.at = c.y * s.w + c.x;
        if (c.act === "raze") razed = c.target ?? 0;
      },
      () => {},
    );
  assert.equal(razed, b.id, "told to raze our building");
});
