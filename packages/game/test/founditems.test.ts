// What lies in the caves is the game's to pick up (2026-11-21: content world by world, each world whole): every
// weapon, shield and potion a template of the jungle or the metal world lays out is an item the rules know, with the
// original's strength (init/fight.tcl fight_weapon), so none of them is left as scenery nobody can take.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { BLOWS, DRINK, ITEMS, WEAPONS } from "../src/jungle/data.ts";
import { rules } from "../src/jungle/rules.ts";
import type { State } from "../src/jungle/state.ts";
import { NAMES as ITEM_NAMES } from "../src/names.ts";

const file = (p: string) => new URL(`../../../game-assets/${p}`, import.meta.url);
const have = existsSync(file("world/urwald.json")) && existsSync(file("data/Scripts/init/fight.tcl"));

/** fight.tcl's rows: name, attack, defence, reach, pose, skill, attrib-val, least experience. */
const table = () =>
  readFileSync(file("data/Scripts/init/fight.tcl"), "latin1")
    .split("\n")
    .filter((l) => /^fight_weapon\s/.test(l))
    .map((l) => l.trim().split(/\s+/))
    .map((c) => ({ name: c[1], atk: +c[2], def: +c[3], pose: c[5], min: +c[8] }));

test("every weapon, shield and potion lying in the two worlds is an item with the original's numbers", { skip: !have && "no game-assets" }, () => {
  const rows = new Map(table().map((r) => [r.name, r]));
  const potions = [...readFileSync(file("data/Scripts/classes/items/magie.tcl"), "latin1").matchAll(/^def_class (\w*[Tt]rank)\b/gm)].map((m) => m[1]);
  const missing = new Set<string>();
  let checked = 0;
  for (const world of ["urwald", "metall"]) {
    const lying = new Set([...readFileSync(file(`world/${world}.json`), "utf8").matchAll(/\["(\w+)",-?[\d.]+,/g)].map((m) => m[1]));
    for (const cls of lying) {
      if (!rows.has(cls) && !potions.includes(cls) && !/^Amulett_/.test(cls)) continue;
      checked++;
      if (!(ITEMS as readonly string[]).includes(cls)) missing.add(`${world}: ${cls}`);
      else if (!ITEM_NAMES[cls]) missing.add(`${cls} has no name`);
      const r = rows.get(cls);
      if (!r || !(ITEMS as readonly string[]).includes(cls)) continue;
      if (r.pose === "shield") assert.deepEqual(BLOWS.shield[cls], [r.def, r.min], cls);
      else {
        assert.deepEqual(BLOWS.weapon[cls], [r.atk, r.pose, r.min], cls);
        assert.ok((WEAPONS as string[]).includes(cls), `${cls} is a weapon to take`);
      }
    }
    for (const p of potions) if (lying.has(p)) assert.ok(DRINK[p as keyof typeof DRINK], `${p} can be drunk`);
  }
  assert.deepEqual([...missing], []);
  assert.ok(checked >= 10, `only ${checked} classes checked`);
});

test("the large healing potion fills a gnome's life", () => {
  const s = rules.create(rules.scenes!.find((x) => x.id === "item:Stein")!.setup as never) as State;
  const g = s.gnomes[0];
  g.hp = 0.2;
  s.items.push({ id: 9900, kind: "Grosser_Heiltrank", at: g.at, dx: 0.5, claim: 0 });
  rules.apply!(s, 0, { c: "tell", gnomes: [g.id], act: "use", x: 0, y: 0, target: 9900 } as never);
  for (let k = 0; k < 400 && g.hp < 0.99; k++) rules.tick!(s);
  assert.ok(g.hp >= 0.99, `life ${g.hp}`);
});
