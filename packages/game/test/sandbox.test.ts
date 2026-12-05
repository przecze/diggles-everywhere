// The Sandbox (world/sandbox.ts, jungle/sandbox.ts): one of the campaign's worlds with no story and no clans, as
// GameScripts/sandbox_<world>.tcl and story.tcl's load_sandbox make it. On the installer's own scripts and templates.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import type { GameSetup } from "@app/kit";
import { TICKS_PER_S } from "../src/jungle/data.ts";
import { rules } from "../src/jungle/rules.ts";
import { type State, growRows, raceOf } from "../src/jungle/state.ts";
import { campAt } from "../src/jungle/fog.ts";
import { growDown } from "../src/jungle/grow.ts";
import { prepare } from "../src/prepare.ts";
import { TILE } from "../src/world/level.ts";
import { SANDBOX, SANDBOX_DIGCOUNT, SANDBOX_WORLDS, parseSandbox, sandboxScenario } from "../src/world/sandbox.ts";

const ROOT = new URL("../../../game-assets/", import.meta.url).pathname;
const real = existsSync(ROOT + "data/GameScripts/sandbox_Kristall.tcl") && existsSync(ROOT + "world/kristall.json") && existsSync(ROOT + "data/BlockDB1.BDB");
const index = new Map<string, string>();
const files = async (name: string) => {
  if (!index.size) for (const dir of ["data", "world"]) for (const f of readdirSync(ROOT + dir, { recursive: true }) as string[]) index.set(`${dir}/${f}`.toLowerCase().replace(/\\/g, "/"), `${ROOT}${dir}/${f}`);
  const hit = index.get(name.toLowerCase());
  return hit ? new Uint8Array(readFileSync(hit)) : null;
};
const setupOf = (scenario: string): GameSetup => ({ seed: 5, players: [{ name: "Ann", controller: "human" }], scenario });
const begin = async (scenario: string) => rules.create(await prepare(setupOf(scenario), files));
const prefix = { Urwald: "urw_", Metall: "swf_", Kristall: "kris_", Lava: "lava_" } as const;

test("the window's sandbox as a scenario and back: the world, the Zwerge, the player's clan", () => {
  assert.deepEqual(parseSandbox("sandbox:Kristall"), { world: "Kristall", gnomes: 5, race: 0 });
  assert.equal(sandboxScenario({ world: "Schwefel", gnomes: 8, race: 3 }), "sandbox:Schwefel:8:3");
  assert.deepEqual(parseSandbox("sandbox:Schwefel:8:3"), { world: "Schwefel", gnomes: 8, race: 3 });
  assert.equal(parseSandbox("sandbox:Metall"), null, "the window lists the scripts' names: Schwefel, not the zone");
  assert.deepEqual([...SANDBOX_WORLDS], ["Kristall", "Lava", "Schwefel", "Urwald"], "the GameScripts folder's order");
});

test("each sandbox begins as its script leaves it: its world's start, the Zwerge kept, a campfire in its box, no story, no clans", { skip: !real }, async () => {
  for (const world of SANDBOX_WORLDS) {
    const s = await begin(`sandbox:${world}:6:2`);
    const plan = SANDBOX[world];
    assert.deepEqual(s.sandbox, { world }, world);
    assert.deepEqual(s.level.stamps?.map((t) => t.name), plan.stamps.map((t) => t.name), `${world}: its level's templates`);
    // The jungle's start has five gnomes (none go at six); the others' ten, of which four go.
    assert.equal(s.gnomes.filter((g) => g.owner === 0).length, world === "Urwald" ? 5 : 6, `${world}: the gnomes kept`);
    assert.ok(s.gnomes.every((g) => g.owner === 0), `${world}: nobody else's gnomes`);
    assert.equal(raceOf(s, 0), 2, `${world}: the player's clan as the window set it`);
    assert.equal(s.items.filter((i) => i.kind === "Kiste" && i.holds === "Feuerstelle" && i.owner === 0).length, 1, `${world}: one campfire, in its box`);
    assert.ok(!s.story.triggers.some((t) => t.kind === "Trigger_Urw_006" || t.kind === "Trigger_Gleipnir"), `${world}: no opening, no Gleipnir`);
    assert.equal(s.clans.length, 0, `${world}: no clans`);
    assert.equal(s.story.quests.length, 0, `${world}: no quests`);
    assert.equal(s.story.primary, plan.music.theme, `${world}: its world's music`);
    assert.ok(s.players[0].known.includes("Laufrad"), `${world}: the energy workshops known as any preinvention (no story keeps them)`);
    const g = s.growth!;
    assert.equal(g.digcount, SANDBOX_DIGCOUNT, `${world}: SandboxInit's digcount`);
    assert.equal(s.catalog?.temps.length, 0, `${world}: no story caves to grow`);
    assert.ok(s.catalog?.zones?.every((z) => z.temps.length === 0), `${world}: none in the lower worlds either`);
    const camp = campAt(s);
    assert.deepEqual(camp, [plan.fog[0] - s.level.x0, plan.fog[1] - s.level.y0], `${world}: the script's fog remover over the camp`);
    // Every cave grows of its world (sm_force_zone): a shaft dug down from the camp grows only its world's pieces (two
    // tiles wide over a cell's middle, which the breakthrough's start piece needs planned).
    const before = s.level.stamps!.length;
    growDown(s, (plan.fog[0] & ~3) + 1, 200);
    const grown = s.level.stamps!.slice(before).map((t) => t.name);
    assert.ok(grown.length > 10, `${world}: caves grow as the colony digs (${grown.length} pieces)`);
    assert.ok(grown.every((n) => n.startsWith(prefix[plan.zone])), `${world}: of its own world: ${grown.join(" ")}`);
    s.tick = 0;
    for (let k = 0; k < 30 * TICKS_PER_S; k++) rules.tick(s);
    assert.equal(rules.invariant!(s), null, `${world}: half a minute played`);
  }
});

test("a sandbox's stone is the border's alone: the campaign's funnel is not there", { skip: !real }, async () => {
  const stone = (s: State, x0: number, x1: number, y0: number, y1: number) => {
    let n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) n += s.tiles[(y - s.level.y0) * s.w + (x - s.level.x0)] === TILE.GRANITE ? 1 : 0;
    return n;
  };
  const sand = await begin("sandbox:Kristall");
  const camp = await begin("");
  // The funnel's left wedge between the border and the start (rows 16 on, thinning toward x 200): in the level as
  // composed and in the rows grown under it.
  assert.ok(stone(camp, 40, 120, 36, 50) > 500, `the campaign's funnel: ${stone(camp, 40, 120, 36, 50)}`);
  assert.equal(stone(sand, 40, 120, 36, 50), 0, "no funnel in the sandbox's level");
  growRows(sand, 100);
  growRows(camp, 100);
  assert.ok(stone(camp, 40, 120, 60, 70) > 300, `the campaign's funnel further down: ${stone(camp, 40, 120, 60, 70)}`);
  assert.equal(stone(sand, 40, 120, 60, 70), 0, "nor in the rows grown under it");
  // The border is there in both.
  for (const s of [sand, camp]) assert.ok(stone(s, 0, 24, 36, 50) > 200 && stone(s, 0, 24, 60, 70) > 150, "the border");
});
