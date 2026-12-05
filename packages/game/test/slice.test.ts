// The vertical slice as one game on the real jungle (the tracker's checklist): the camp set up from its box, tent,
// chopping block and stonemason invented and built, the way down into the first cave, the wuker there fought, a thing
// picked up and put down, wood from the cave's mushrooms, a shaft dug, the first ladder made and stood up in it. The
// orders are a player's (the camp's by the sims' seat, which gives the same ones). The places are seed 1's: other seeds put
// granite where this shaft goes. Skipped without the game's files.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { rules } from "../src/index.ts";
import { type Command, type State, placeable } from "../src/jungle/rules.ts";
import { seen } from "../src/jungle/fog.ts";
import { inventable } from "../src/jungle/state.ts";
import { reach, stand } from "../src/jungle/world.ts";
import { loadLevel } from "../src/world/level.ts";

const D = new URL("../../../game-assets/data/", import.meta.url).pathname;
const C = new URL("../../../game-assets/world/urwald.json", import.meta.url).pathname;
const have = existsSync(D + "BlockDB1.BDB") && existsSync(C);
const index = new Map<string, string>();
const files = async (name: string) => {
  if (!index.size) for (const f of readdirSync(D, { recursive: true }) as string[]) index.set("data/" + f.toLowerCase(), D + f);
  return index.has(name.toLowerCase()) ? new Uint8Array(readFileSync(index.get(name.toLowerCase())!)) : null;
};

test("the slice in one game: camp, workshops, the first cave, its wuker, wood, a shaft and the first ladder", { skip: !have && "no game-assets" }, async () => {
  const level = await loadLevel(files as never, 1);
  assert.ok(level, "the jungle loads");
  const s = rules.create({ seed: 1, players: [{ name: "Ann", controller: "human" }], options: { level, catalog: JSON.parse(readFileSync(C, "utf8")), collide: JSON.parse(readFileSync(new URL("../../../game-assets/world/collide.json", import.meta.url), "utf8")) } } as never) as State;
  const give = (c: Command) => (rules.validate(s, 0, c), rules.apply(s, 0, c));
  const run = (ticks: number, camp = false) => {
    for (let t = 0; t < ticks; t++) {
      if (camp && s.tick % rules.aiEvery === 0) {
        for (const c of rules.ai(s, 0)) give(c);
        // A player's colony invents nothing by itself: the question mark is pressed once a gnome knows enough.
        const fire = s.buildings.find((b) => b.owner === 0 && b.kind === "Feuerstelle" && b.built);
        const next = ["Hauklotz", "Steinmetz"].find((k) => !side().known.includes(k));
        if (fire && next && !(next in fire.slots) && inventable(s, 0, next)) give({ c: "order", building: fire.id, item: next, count: 1 });
      }
      rules.tick(s);
    }
  };
  const until = (what: () => unknown, most: number, camp = false) => {
    for (let t = 0; t < most && !what(); t += 100) run(100, camp);
    return !!what();
  };
  const xy = (i: number) => [i % s.w, Math.floor(i / s.w)] as const;
  const mine = () => s.gnomes.filter((g) => g.owner === 0);
  const stands = (kind: string) => s.buildings.some((b) => b.owner === 0 && b.kind === kind && b.built);

  // The first cave's fight: its own carnivorous plant where its template has one (2026-11-15), else our wuker.
  const wuker = (s.creatures.find((c) => c.kind === "Fresspflanze") ?? s.creatures.find((c) => c.kind === "Wuker"))!;
  assert.ok(wuker, "a monster in the first cave");
  const wy = xy(wuker.at)[1];

  // The camp: the fireplace out of its box, a tent, then the chopping block and the stonemason's once thought out.
  // (20000 since 2026-11-22: the sims' seat waits for its own cooked food before a box, no longer counting the
  // Peacers' at their fires, stockOf.)
  assert.ok(until(() => ["Feuerstelle", "Zelt", "Hauklotz", "Steinmetz"].every(stands), 20000, true), `the camp: ${s.buildings.map((b) => b.kind + (b.built ? "" : "?")).join(" ")}`);
  assert.ok(side().known.includes("Leiter"), "the chopping block brings the ladder");
  const block = s.buildings.find((b) => b.kind === "Hauklotz")!;
  give({ c: "order", building: block.id, item: "Leiter", count: 1 });

  // Down into the first cave, right of the start: its wuker is fought by three.
  const team = mine().slice(0, 3).map((g) => g.id);
  const fire = s.buildings.find((b) => b.owner === 0 && b.kind === "Feuerstelle")!;
  const down = Array.from({ length: 80 }, (_, k) => s.w * wy + fire.x + (k % 2 ? -1 : 1) * (k >> 1)).find((i) => stand(s, i))!;
  if (!reach(s, mine()[0].at).has(down)) give({ c: "dig", x: fire.x + 8, y: fire.y + 1, w: 2, h: wy - fire.y - 2 });
  assert.ok(until(() => reach(s, mine()[0].at).has(down), 20000), `a way down into the cave to ${xy(down)} from ${xy(mine()[0].at)} (left: ${side().marks.map((i) => xy(i).join(",")).join(" ")})\n${map()}`);
  give({ c: "tell", gnomes: team, act: "walk", x: xy(down)[0], y: wy });
  // (The wuker runs at the first one down: a fight may begin before the order for it, and one may turn back.)
  assert.ok(until(() => s.gnomes.filter((g) => team.includes(g.id) && xy(g.at)[1] === wy).length >= 2, 3000), `the three get down to ${xy(down)}: ${s.gnomes.filter((g) => team.includes(g.id)).map((g) => `${xy(g.at)} ${g.job?.j ?? "-"}${g.sleeping ? " asleep" : ""} hp ${g.hp.toFixed(2)}`).join("; ")}\n${map()}`);
  const w = s.creatures.find((c) => c.id === wuker.id);
  if (w) give({ c: "tell", gnomes: team, act: "attack", x: xy(w.at)[0], y: xy(w.at)[1], target: w.id });
  assert.ok(until(() => !s.creatures.some((c) => c.id === wuker.id), 3000), `the ${wuker.kind} is beaten`);
  assert.equal(s.gnomes.filter((g) => team.includes(g.id) && g.hp > 0).length, 3, "and nobody died of it");

  // Picked up and put down again a few steps on.
  const g = s.gnomes.find((x) => x.id === team[0])!;
  const cap = s.items.filter((i) => !i.claim && i.kind !== "Kiste" && seen(s, 0, i.at) && reach(s, g.at).has(i.at)).sort((a, b) => Math.abs(a.at - g.at) - Math.abs(b.at - g.at))[0];
  assert.ok(cap, "something lies about");
  give({ c: "tell", gnomes: [g.id], act: "pickup", x: xy(cap.at)[0], y: xy(cap.at)[1], target: cap.id });
  assert.ok(until(() => g.inv.some((h) => h.id === cap.id), 3000), `${cap.kind} goes into the inventory`);
  const [gx, gy] = xy(g.at);
  // (A few steps to whichever side the floor goes on: what lies nearest may lie at a wall.)
  const reachable = reach(s, g.at);
  const dropX = [gx + 3, gx - 3, gx + 2, gx - 2].find((x) => reachable.has(gy * s.w + x))!;
  give({ c: "drop", gnome: g.id, items: [cap.id], x: dropX, y: gy });
  assert.ok(until(() => s.items.some((i) => i.id === cap.id), 1000), "and lies on the ground again");
  assert.ok(Math.abs(xy(s.items.find((i) => i.id === cap.id)!.at)[0] - dropX) <= 1, "where it was told");

  // Wood from the cave's mushrooms, and a shaft on the tunnels' lattice up from the cave.
  for (const m of s.mushrooms.filter((m) => m.age === 3 && xy(m.at)[1] === wy)) give({ c: "fell", mushroom: m.id });
  const sx = fire.x + 40;
  give({ c: "dig", x: sx, y: wy - 11, w: 2, h: 10 });
  assert.ok(side().marks.length >= 10, "the shaft is planned");
  assert.ok(until(() => s.items.some((i) => i.kind === "Kiste" && i.holds === "Leiter"), 20000), "the ladder's box is made");
  assert.ok(until(() => !side().marks.length, 30000), `the shaft is dug (left: ${side().marks.map((i) => xy(i).join(",")).join(" ")})\n${mine().map((x) => `${xy(x.at)} ${JSON.stringify(x.job)} idle ${x.idle}${x.sleeping ? " asleep" : ""} hp ${x.hp.toFixed(2)} food ${x.nutrition.toFixed(2)}`).join("\n")}\n${map()}`);

  // The ladder goes to the shaft's foot and stands (the too low or the wrong column refused).
  const box = s.items.find((i) => i.kind === "Kiste" && i.holds === "Leiter")!;
  const foot = [sx, sx + 1].find((x) => !placeable(s, "Leiter", x, wy));
  assert.ok(foot !== undefined, `a place for it: ${placeable(s, "Leiter", sx, wy)} / ${placeable(s, "Leiter", sx + 1, wy)}`);
  give({ c: "unpack", item: box.id, x: foot!, y: wy });
  assert.ok(until(() => stands("Leiter"), 5000), "the ladder stands");
  assert.ok(mine().every((x) => x.hp > 0) && mine().length >= 5, "and the colony is alive");

  /** The ground round the camp, for a failure's message. */
  function map() {
    const f = s.buildings.find((b) => b.owner === 0 && b.kind === "Feuerstelle")!;
    const rows: string[] = [];
    for (let y = f.y - 2; y < f.y + 16; y++) rows.push(String(y).padStart(3) + " " + Array.from({ length: 76 }, (_, k) => (s.gnomes.some((g) => g.at === y * s.w + f.x - 24 + k) ? "G" : s.tiles[y * s.w + f.x - 24 + k] || " ")).join(""));
    return rows.join("\n");
  }
  function side() {
    return s.players[0];
  }
});
