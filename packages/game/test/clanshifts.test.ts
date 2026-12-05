// A computer clan staggers its gnomes' working times (std_ai.tcl economy_ai, every 120 AI ticks): couples and paired
// singles share a shift, the first begins seven hours from now, the next follow at the script's gaps.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "../src/jungle/rules.ts";
import { clanAi, clanAiTick } from "../src/jungle/clan.ts";
import { CLAN0, type State } from "../src/jungle/state.ts";
import { readGameFile } from "../../client/gameFiles.ts";

test("clan: working times laid out in shifts, man and woman together", async () => {
  const setup = await (rules as unknown as { prepare: (o: unknown, f: unknown) => Promise<unknown> }).prepare({ seed: 1, players: [{ name: "A", controller: "human" }], options: {} }, readGameFile);
  const s = rules.create(setup as never) as State;
  s.clans[0] = { name: "Voodoo", controller: "ai", marks: [], known: ["Feuerstelle"], active: true } as unknown as State["clans"][number];
  const g0 = s.gnomes[0];
  const add = (female: boolean, nutrition: number) => {
    const g = { ...structuredClone(g0), id: s.nextId++, owner: CLAN0, job: null, path: [], female, nutrition, alertness: 1, mood: 1, hp: 1, shift: { start: 0, len: 6 } };
    delete (g as { partner?: number }).partner;
    s.gnomes.push(g);
    return g;
  };
  // Three men, two women: two pairs (the hungriest man with the hungriest woman), one man alone.
  const [m1, m2, m3] = [add(false, 0.2), add(false, 0.6), add(false, 0.9)];
  const [w1, w2] = [add(true, 0.3), add(true, 0.8)];
  s.tick = 0;
  clanAi(s.clans[0]).tick = 123;
  clanAi(s.clans[0]).lastRaid = 1e9;
  clanAiTick(s, CLAN0, () => {}, () => {});
  // Three shifts: gaps 6 and 3 from hour 7.
  assert.deepEqual([m1.shift.start, w1.shift.start], [7, 7], "the neediest pair first");
  assert.deepEqual([m2.shift.start, w2.shift.start], [1, 1], "the second pair six hours on");
  assert.equal(m3.shift.start, 4, "the single three hours after that");
});
