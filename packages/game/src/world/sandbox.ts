// The original's Sandbox (New game → Skirmish mode, Modus Sandkasten; the manual's "Freies Spiel": the campaign's world
// with no story and no clans): one of the campaign's worlds, its caves growing as the colony digs, nobody else in it but
// its creatures. GameScripts/sandbox_<world>.tcl makes a StoryMgr and calls its `load_sandbox <level>` (story.tcl:
// `net initplayers`, Scripts/gameplay/SandboxInit.tcl, the level's own script, then of the gnomes there the first ones
// destroyed until the window's Zwerge are left), and but for the jungle `sm_force_zone`: every cave grows of that world.
//
// - SandboxInit.tcl: the map 512 by 640, `sm_set_digcount 44`, the campaign's four zones, the three crossings' events;
//   none of CampaignInit.tcl's story caves (`sm_add_temp`, `sm_def_temp_group`: so no gate is ever placed and the
//   crossings never come), its clans' diplomacy and computers (`set_diplomacy`, `ai init`), its quests.
// - The levels: the jungle's SandboxUrw.tcl (the campaign's start, urw_unq_start at 208 0, its campfire boxed at 246.8
//   30.5 and the story's two triggers by it deleted: no opening, no Gleipnir); the other three the lower worlds' own
//   test levels CampaignKris.tcl, CampaignLava.tcl and CampaignMet.tcl (the Schwefel sandbox's), each world's
//   `*_unq_start_skirm` with ten gnomes and a campfire in its box. `sm_draw_stone -border` alone (Campaign.tcl's
//   `-funnel` is not there); a FogRemover over the camp (`fog_remove 0 46 22`); the camera (`set_view`) by the start.
// - What is the StoryMgr's stays as the campaign has it: the experience at the campaign's rate and its caps
//   (z_methods.tcl init, z_procs.tcl multi_exp_factor: `is_storymgr`), the player's aggressivity (aggr_events.tcl).
import { type Files, GROW_MARGIN, type Level, type Stamp, composeLevel, levelOf } from "./level.ts";
import { MAP, stoneAt, stoneBands } from "./growth.ts";
import type { Zone } from "./multi.ts";

/** The worlds, as the window lists them: the GameScripts files `sandbox_<name>.tcl` by name (the engine). */
export const SANDBOX_WORLDS = ["Kristall", "Lava", "Schwefel", "Urwald"] as const;
export type SandboxWorld = (typeof SANDBOX_WORLDS)[number];

export interface SandboxPlan {
  /** Its level script's templates in order (`set temppos {x y}; call templates/tcl/<name>.tcl`), world tiles. */
  stamps: Stamp[];
  /** `sm_force_zone` (the jungle's script has none: the jungle is the first zone). */
  zone: Zone;
  /** `sm_set_temp`: the story's caves the level counts as placed. */
  placed: [string, number, number][];
  /** The FogRemover over the camp (world tiles; `fog_remove 0 46 22`). */
  fog: [number, number];
  /** A campfire the script itself puts down in its box, owner 0 (SandboxUrw: `set_boxed $fs 1`, `set_pos $fs {246.8
   * 30.5 9.8}`); the other worlds' starts have theirs in their templates. */
  fire?: [number, number, number];
  /** The story's triggers the script deletes (SandboxUrw: the opening's and the Gleipnir's, by the campfire). */
  drop: string[];
  /** The music's theme (`adaptive_sound primary`, `changethemenow`) and its marker's place (`marker <theme> {x y z}
   * 1000`), world tiles. */
  music: { theme: string; at: [number, number] };
}

export const SANDBOX: Record<SandboxWorld, SandboxPlan> = {
  Urwald: { stamps: [{ name: "urw_unq_start", x: 208, y: 0 }], zone: "Urwald", placed: [], fog: [239, 14], fire: [246.8, 30.5, 9.8], drop: ["Trigger_Urw_006", "Trigger_Gleipnir"], music: { theme: "cave", at: [280, 14] } },
  Kristall: { stamps: [{ name: "kris_unq_start_skirm", x: 256, y: 16 }, { name: "kris_gng_024_a", x: 260, y: 12 }], zone: "Kristall", placed: [["swf_uebergang_kris", 256, 16]], fog: [280, 14], drop: [], music: { theme: "kristall", at: [280, 14] } },
  Lava: { stamps: [{ name: "lava_unq_start_skirm", x: 256, y: 20 }, { name: "lava_gng_024_a", x: 280, y: 16 }], zone: "Lava", placed: [["lava_unq_start", 256, 16]], fog: [280, 14], drop: [], music: { theme: "lavawelt", at: [280, 18] } },
  Schwefel: {
    stamps: [
      { name: "swf_unq_start_skirm", x: 260, y: 28 },
      { name: "swf_unq_start2", x: 312, y: 32 },
      { name: "swf_gng_022_c", x: 368, y: 44 },
      { name: "swf_gng_024_a", x: 304, y: 24 },
    ],
    zone: "Metall",
    placed: [["urw_uebergang_swf", 256, 4]],
    fog: [280, 14],
    drop: [],
    music: { theme: "metall", at: [280, 14] },
  },
};

/** SandboxInit.tcl `sm_set_digcount 44` (the campaign's 32): how much digging asks for the next cave. */
export const SANDBOX_DIGCOUNT = 44;

export interface Sandbox {
  world: SandboxWorld;
  /** The window's Zwerge: the gnomes kept of the start's (load_sandbox's NumGnomes). */
  gnomes: number;
  /** The player's clan (the window's first row: `net initplayers` gives the gnomes its looks). */
  race: number;
}

/** The window's choice as a new game's scenario ("sandbox:<world>:<gnomes>:<race>"), kept in the save. */
export const sandboxScenario = (k: Sandbox) => `sandbox:${k.world}:${k.gnomes}:${k.race}`;

/** A sandbox's settings from its scenario, or null when it is none (gnomes and clan left out: five, Wiggle). */
export function parseSandbox(scenario: string | undefined): Sandbox | null {
  const m = /^sandbox:(\w+)(?::(\d+))?(?::([0-4]))?$/.exec(scenario ?? "");
  if (!m || !(SANDBOX_WORLDS as readonly string[]).includes(m[1])) return null;
  return { world: m[1] as SandboxWorld, gnomes: Math.max(1, Math.min(10, Number(m[2] ?? 5) || 5)), race: Number(m[3] ?? 0) };
}

/** The zone a sandbox forces, as the growth counts them (0 the jungle, then the catalog's zones: Metall, Kristall, Lava). */
export const sandboxZone = (world: SandboxWorld) => (["Urwald", "Metall", "Kristall", "Lava"] as Zone[]).indexOf(SANDBOX[world].zone);

/**
 * A sandbox's level from the owner's files: its script's templates on the 512 wide map, the border's stone (no funnel),
 * the script's own campfire among its objects; it grows downwards as caves are generated. Null without the files.
 */
export async function sandboxLevel(files: Files, world: SandboxWorld, seed: number): Promise<Level | null> {
  const plan = SANDBOX[world];
  const bands = stoneBands(MAP.h, false);
  const c = await composeLevel(files, plan.stamps.map((st) => ({ ...st })), (st) => ({ x0: 0, y0: 0, w: MAP.w, h: Math.max(...st.map((t) => t.y + (t.h ?? 0))) + GROW_MARGIN }), (x, y) => stoneAt(seed, x, y, bands));
  if (!c) return null;
  const level = levelOf(c);
  // (Into the level's tiles as levelOf puts the templates' objects: the corner grid is half a block left and above.)
  if (plan.fire) level.objects.push({ cls: "Feuerstelle", x: plan.fire[0] - level.x0 + 0.5, y: plan.fire[1] - level.y0 + 0.5, z: plan.fire[2], rot: 0, boxed: true });
  return { ...level, stone: seed, funnel: false };
}
