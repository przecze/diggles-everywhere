// The music the story leaves in the game: the primary theme and the music markers, as the original's scripts set them
// with `adaptive_sound` (Scripts/init/adaptiveinit.tcl's themes; the exe's manager in docs/engine-re.md "The adaptive
// music"). The view plays them (view/index.ts music, view/sound.ts): every 5 s the marker nearest the camera whose
// radius holds it, else the primary, is the theme the next piece goes on with. A scene's own lines (its themes while it
// plays, its volume) the cutscene player runs as they come; what they leave behind is kept here, so a game loaded, or
// a partner's screen, plays the same.
//
// Three kinds of setters: the sequences (their lines, during and `+`, in order: a skipped scene runs every line but a
// `-` one, sequencer.tcl parse_next, so its last `changethemenow` or `primary` is the primary after it, the engine
// setting the primary too); the things that set one where they stand as they are made (obj_init); and the
// Trigger_soundmarker* triggers, set off by a gnome coming near.
import { zoneAt } from "../world/growth.ts";
import { CAUGHT, TICKS_PER_S } from "./data.ts";
import { CLAN0, type Gnome, type State } from "./state.ts";

/** A marker: its theme, where from its setter's place (tiles; y down as the scripts'), its radius (the default 50). */
type Mark = [theme: string, dx: number, dy: number, r?: number];

/**
 * What each sequence leaves the music (keys in lower case, as the engine finds a script): the primary, the markers at
 * its trigger (`[get_pos this]`, `TriggerPos`, a pen moved from it), or at the place of the marker a thing of that
 * class set (`on`), and the markers it deletes, by the class that set them (`delmarker [get_pos <that thing>]`).
 * A sequence whose lines only `changetheme` (fenris_43a, lav_200, extro_470, odin_001, the tournament's 2110, 2120,
 * 2150, 2160) leaves nothing: that theme plays one piece and the primary goes on.
 */
export const SEQ_MUSIC: Record<string, { primary?: string; marks?: Mark[]; on?: string; del?: string[] }> = {
  // ---- The jungle (sequences/Urwald) ----
  // changethemenow atmooberwelt; +changethemenow start, +primary start.
  urw_3: { primary: "start" },
  // changethemenow gleipnir, changetheme cave; +changethemenow cave, +marker cave [get_pos this] 1000: the whole jungle.
  urw_6a: { primary: "cave", marks: [["cave", 0, 0, 1000]] },
  // markerdisable, changethemenow firstcontact (einsiedlerauftrag); +markerenable, +changethemenow cave.
  ersterkontakt: { primary: "cave" },
  urw_22: { primary: "cave" },
  // changethemenow atmourwald.
  urw_23b: { primary: "atmourwald" },
  urw_025: { primary: "atmourwald" },
  urw_025b: { primary: "atmourwald" },
  wusch: { primary: "atmourwald" },
  wusch2: { primary: "atmourwald" },
  urw_040_a: { primary: "atmourwald" },
  // changethemenow atmourwald; +marker peacer [parse_pos Pos1] 40: the voodoo village's bar + (2, 0), 1.6 left of the
  // trigger.
  zweiterkontakt: { primary: "atmourwald", marks: [["peacer", -1.6, 0, 40]] },
  // changethemenow trolle; +marker trolle [parse_pos Pos5]: TriggerPos + (30, 0), in the trolls' fortress.
  troll_005_karte_erhalten: { primary: "trolle", marks: [["trolle", 30, 0]] },
  troll_005_karte_n_erhalten: { primary: "trolle", marks: [["trolle", 30, 0]] },
  // changethemenow feen; +marker feen [get_pos this]: the fairies' tree.
  clip_008: { primary: "feen", marks: [["feen", 0, 0]] },
  // changethemenow twopen; +marker metall [get_pos this]; +changethemenow atmometall, a theme adaptiveinit.tcl hasn't:
  // the piece stops and nothing else changes.
  urw_040_b: { primary: "twopen", marks: [["metall", 0, 0]] },
  // changethemenow s045; +marker metall [get_pos this]; changethemenow metall.
  urw_045: { primary: "metall", marks: [["metall", 0, 0]] },
  // +changethemenow metall; +marker metall [parse_pos Tor] 1000: the metal world from the giant gate on.
  urw_040_c: { primary: "metall", marks: [["metall", 0, 0, 1000]] },

  // ---- The metal world (sequences/Schwefel) ----
  // changethemenow atmoschwefel; +changethemenow metall.
  swf_703: { primary: "metall" },
  swf_702: { primary: "metall" },
  // changethemenow s072; +changetheme schwefelseen: the primary stays the scene's.
  swf_072: { primary: "s072" },
  // changethemenow atmoschwefel (s085 with the markers off); +changethemenow schwefelseen.
  swf_071: { primary: "schwefelseen" },
  swf_068: { primary: "schwefelseen" },
  swf_090: { primary: "schwefelseen" },
  swf_073: { primary: "schwefelseen" },
  swf_085: { primary: "schwefelseen" },
  // changethemenow atmoschwefel; +changethemenow titanic.
  swf_121: { primary: "titanic" },
  swf_120: { primary: "titanic" },
  // changethemenow s701; +changethemenow metall; +marker metall [get_pos this].
  swf_701: { primary: "metall", marks: [["metall", 0, 0]] },
  // +changethemenow schwefelseen; +marker schwefelseen [parse_pos MusicPos]: TriggerPos + (20, 0).
  swf_092: { primary: "schwefelseen", marks: [["schwefelseen", 20, 0]] },
  // +changethemenow Swf_116, +changethemenow metall, +primary metall.
  swf_116: { primary: "metall" },
  // changethemenow atmoschwefel; +changethemenow knockers.
  swf_118: { primary: "knockers" },
  // changethemenow atmoschwefel; +marker titanic at Music1Pos..Music4Pos along the sunken ship.
  swf_090b: { primary: "atmoschwefel", marks: [["titanic", 26.5, -1, 20], ["titanic", 67.75, -13, 20], ["titanic", 61.65, 3, 50], ["titanic", 115.75, -9, 40]] },
  // +changethemenow knockers; +marker knockers at music1..music7 over the Knockers' village.
  swf_095: { primary: "knockers", marks: [["knockers", 12, 0, 20], ["knockers", 39, 0, 30], ["knockers", 125, 0, 51], ["knockers", 129, 28, 51], ["knockers", 144, 50, 51], ["knockers", 109, 72, 20], ["knockers", 45, 20, 70]] },
  // changethemenow atmoschwefel; +changethemenow kristall; +marker kristall [parse_pos DropPos] 1000: the crystal world
  // from the bridge's fall on.
  swf_704: { primary: "kristall", marks: [["kristall", 0, 0, 1000]] },

  // ---- The crystal world (sequences/Kristall) ----
  // changethemenow atmokristall; +changetheme brains.
  brains_erfindung_a_145: { primary: "atmokristall" },
  brains_hebel_a_147: { primary: "atmokristall" },
  brains_hebel_b_148: { primary: "atmokristall" },
  // changethemenow atmokristall; +changethemenow kristall; +marker kristall [parse_pos loreleimusicmarker]: the siren's
  // place; +delmarker [get_pos <the laser collector>].
  kri_144: { primary: "kristall", on: "Lorelei", marks: [["kristall", 0, 0]], del: ["Lasercollector"] },
  // changethemenow atmokristall; +changethemenow atmolava; +marker lavawelt [parse_pos Tormusic] 1000: the lava world
  // from the crystal gate on.
  kri_160: { primary: "atmolava", marks: [["lavawelt", 0, 0, 1000]] },
  // changethemenow s139, its volume down and up (volfact); +changethemenow brains.
  brains_139_betreten: { primary: "brains" },
  // changethemenow s140.
  kri_140: { primary: "s140" },
  // changethemenow brains_disco; +changetheme brains; +marker brains [get_pos this].
  brains_erfindung_b_146: { primary: "brains_disco", marks: [["brains", 0, 0]] },
  // changethemenow s137; +changethemenow kristall.
  kri_137: { primary: "kristall" },
  // changethemenow s135; +marker wigglesburg at marker1..marker3; +changethemenow wigglesburg.
  kri_135: { primary: "wigglesburg", marks: [["wigglesburg", -22.3, 0], ["wigglesburg", 54, -23], ["wigglesburg", 100.5, 16]] },

  // ---- The lava world (sequences/Lava) ----
  // changethemenow s400a.
  fenris_400b: { primary: "s400a" },
  // changethemenow s177; +marker mauls at marker1..marker3; +changethemenow mauls.
  lav_177: { primary: "mauls", marks: [["mauls", 14.87, 0], ["mauls", 55.12, 13], ["mauls", 43.5, 32]] },
  // changetheme s170; +marker drachenhoehle [parse_pos musicPos] 30: TriggerPos - (10, 0); +changetheme drachenhoehle.
  // (lav_170b's same line names a musicPos it never sets: no marker, parse_pos finds none.)
  lav_170: { marks: [["drachenhoehle", -10, 0, 30]] },
  // changethemenow s131a, changethemenow titanic.
  fenris_131a: { primary: "titanic" },
  // changethemenow brains_disco; +changetheme fenris, +primary fenris.
  lav_450: { primary: "fenris" },
  // changethemenow s340 (s350, s360 with its volume, s370); +changethemenow fenris.
  fenris_340: { primary: "fenris" },
  fenris_350: { primary: "fenris" },
  fenris_360: { primary: "fenris" },
  fenris_370: { primary: "fenris" },
  // changethemenow s144a; +changetheme kristall: the primary stays the scene's.
  fenris_144a: { primary: "s144a" },
  // changethemenow s200a; +changethemenow lavawelt.
  fenris_200a: { primary: "lavawelt" },
  // changethemenow s175c; +changethemenow drachenhoehle.
  lav_175c: { primary: "drachenhoehle" },
  // changethemenow s135a; +changethemenow wigglesburg.
  fenris_135a: { primary: "wigglesburg" },
  // changethemenow s300a; +changethemenow kathedrale.
  fenris_300a: { primary: "kathedrale" },
  // +changethemenow s650, brains_disco twice, metall; +primary metall.
  unq_ende: { primary: "metall" },

  // ---- The surface (sequences/Oberwelt) and the closing (sequences/Menue) ----
  // changethemenow s460; +changethemenow walhalla; +marker walhalla [get_pos this] 1000.
  riesenelfe_460a: { primary: "walhalla", marks: [["walhalla", 0, 0, 1000]] },
  // changethemenow gameover; +primary menue.
  gameover: { primary: "menue" },
  // The credits: abspann, then abspann2 as the primary with its marker at the scene's place, deleted for brains_disco's,
  // the primary brains_disco; then the music stops (the view's manager, `adaptive_sound stop`).
  st019_end_2: { primary: "brains_disco", marks: [["brains_disco", 0, 0]] },
  // The tutorial's (Tut_1100's marker, 300 at its signpost - 30, waits for the tutorial) and the tournament's.
  tut_1100: { primary: "tutorial" },
  tut_2015: { primary: "tutorial" },
  tourn_2100: { primary: "tournstart", marks: [["tournament", 0, 0]] },
  tourn_2125: { primary: "atmotourn" },
  tourn_2135: { primary: "atmotourn" },
  tourn_2137: { primary: "atmotourn" },
  tourn_2138: { primary: "atmotourn" },
  tourn_2140: { primary: "atmotourn" },
  tourn_2170: { primary: "odin" },
};

/**
 * The things that set a marker where they stand as they are made (obj_init): the siren in her crystal (Lorelei.tcl
 * Lorelei: sirenen 99), the laser collector (Lasercollector: sirenen), Fenris's chair (Lavawelt.tcl Fenris_Stuhl:
 * fenris 70; in his hidden throne room too).
 */
export const MADE_MUSIC: Record<string, [theme: string, r: number]> = { Lorelei: ["sirenen", 99], Lasercollector: ["sirenen", 50], Fenris_Stuhl: ["fenris", 70] };

/**
 * The sound marker triggers: a gnome (the player's, where `owner` says so) within `range` sets these markers off its
 * place (`trigger create this any_object set_music`; a marker already there with that theme isn't set twice).
 */
export const NEAR_MUSIC: Record<string, { range: number; ours: boolean; marks: Mark[] }> = {
  // Trigger_Crystal.tcl: the Brains' halls.
  Trigger_soundmarker_brains: { range: 5, ours: true, marks: [["brains", 0, 0, 20], ["brains", -10, -24.875, 50], ["brains", -30, -52.875, 90], ["brains", -66.5, -12.875, 90]] },
  // Trigger_Crystal.tcl: the crystal world's troll fortress (any gnome: no target owner).
  Trigger_soundmarker: { range: 20, ours: false, marks: [["trollfestung", 0, 0, 30], ["trollfestung", 20, -12.5, 70], ["trollfestung", 45, -12.5, 70]] },
  // Lavawelt.tcl: the cathedral.
  Trigger_soundmarker_kathedrale: { range: 20, ours: true, marks: [["kathedrale", 0, 0, 20], ["kathedrale", 28.5, 0, 70]] },
};

/** The first world themes of the per-world starts (CampaignMet.tcl, CampaignKris.tcl, CampaignLava.tcl, SandboxUrw.tcl:
 * marker <theme> 1000 and changethemenow), by zone: a visit lands in one of them. */
export const WORLD_THEME: Record<string, string> = { Urwald: "cave", Metall: "metall", Kristall: "kristall", Lava: "lavawelt" };

/** The world a row of the map lies in (sm_get_zone): the jungle above the metal gate's bound, then the catalog's zones. */
export function zoneName(s: State, row: number): string {
  // (A skirmish's map is one world: sm_force_zone $Zone.)
  if (s.versus) return s.versus.zone;
  if (!s.growth) return "Urwald";
  const [zi] = zoneAt(s.growth, row + s.level.y0);
  return zi === 0 ? "Urwald" : (s.catalog?.zones?.[zi - 1]?.name ?? "");
}

/** `marker <theme> <pos> <radius>` (the engine): added unless one of that theme is there already. */
export function addMarker(s: State, theme: string, x: number, y: number, r = 50, cls?: string) {
  const list = (s.story.music ??= []);
  if (list.some((m) => m.theme === theme && Math.hypot(m.x - x, m.y - y) < 0.01)) return;
  list.push({ theme, x, y, r, ...(cls ? { cls } : {}) });
}

/** A sequence told (rules.ts staged: every scene goes through it), at its trigger's tile: the music it leaves. */
export function sceneMusic(s: State, seq: string, tile: number | undefined, dx?: number) {
  const m = SEQ_MUSIC[seq.toLowerCase()];
  if (!m) return;
  if (m.primary) s.story.primary = m.primary;
  const own = m.on ? s.story.music?.find((x) => x.cls === m.on) : undefined;
  const [x, y] = own ? [own.x, own.y] : tile !== undefined ? [(tile % s.w) + (dx ?? 0.5), Math.floor(tile / s.w) + 0.5] : [NaN, NaN];
  if (Number.isFinite(x)) for (const [theme, mx, my, r] of m.marks ?? []) addMarker(s, theme, x + mx, y + my, r);
  if (m.del && s.story.music) s.story.music = s.story.music.filter((x) => !x.cls || !m.del!.includes(x.cls));
}

/** A thing of the level placed (state.ts placeObjects): its marker, or its sound marker trigger waiting for a gnome. */
export function objectMusic(s: State, o: { cls: string; x: number; y: number }) {
  const made = MADE_MUSIC[o.cls];
  if (made) addMarker(s, made[0], o.x, o.y, made[1], o.cls);
  if (NEAR_MUSIC[o.cls]) (s.story.soundmarks ??= []).push({ cls: o.cls, x: o.x, y: o.y });
}

/** Once a second: a sound marker trigger with a gnome near sets its markers and is done. */
export function musicTick(s: State) {
  if (s.tick % TICKS_PER_S) return;
  // (An older game's cathedral trigger, kept by the lava world before: the same trigger.)
  const lava = s.story.lava as { music?: { x: number; y: number; set?: boolean }[] } | undefined;
  if (lava?.music) {
    for (const m of lava.music) if (!m.set) (s.story.soundmarks ??= []).push({ cls: "Trigger_soundmarker_kathedrale", x: m.x, y: m.y });
    delete lava.music;
  }
  const marks = s.story.soundmarks;
  if (!marks?.length) return;
  s.story.soundmarks = marks.filter((t) => {
    const n = NEAR_MUSIC[t.cls];
    if (!n) return false;
    const near = s.gnomes.some((g) => g.hp > 0 && (!n.ours || g.owner === 0) && Math.hypot((g.at % s.w) + g.dx - t.x, Math.floor(g.at / s.w) + 0.5 - t.y) <= n.range);
    if (!near) return true;
    for (const [theme, mx, my, r] of n.marks) addMarker(s, theme, t.x + mx, t.y + my, r);
    return false;
  });
}

/**
 * The map moved on past a gate (grow.ts mapMoved): a marker now over its top is gone (the engine drops those outside
 * the map, 4 from its edge), so the world left behind plays no more.
 */
export function mapMusic(s: State) {
  const top = (s.growth?.off ?? 0) - s.level.y0 + 4;
  if (s.story.music) s.story.music = s.story.music.filter((m) => m.y >= top);
}

/** The clans' fight themes, by the original's owner (genericfight.tcl fight_music_handling: 1 the Voodoos, 2 the
 * Knockers, 3 the Brains, 4 the Vampires). */
export const CLAN_FIGHT: Record<number, string> = { 1: "peacer", 2: "knockers", 3: "brains", 4: "mauls" };
/** A monster's, by the zone the fighter is in. (The script's fourth case, meant for the lava world, says "Urwald"
 * again: a monster fought in the lava world has no fight music.) */
export const ZONE_FIGHT: Record<string, string> = { Urwald: "trolle", Metall: "metalltrolle", Kristall: "trollfestung" };

/**
 * The theme of one of ours fighting (genericfight.tcl fight_music_handling, every round of its fight), or null: Fenris's
 * feet his, the giant fairy's wings Valhalla's, another clan's gnome that clan's, a monster its world's.
 */
export function fightTheme(s: State, g: Gnome): string | null {
  const job = g.job;
  if (job?.j === "brawl") {
    const foe = s.gnomes.find((q) => q.id === job.gnome);
    return foe ? (CLAN_FIGHT[foe.owner - CLAN0 + 1] ?? null) : null;
  }
  // (Catching a hamster is the original's pickup, z_procs.tcl: no fight and no fight music, the owner 11-10 18:38.)
  if (job?.j !== "fight" || job.catch) return null;
  const c = s.creatures.find((q) => q.id === job.creature);
  if (!c || CAUGHT.includes(c.kind)) return null;
  if (c.kind === "FenrisFuss") return "fenris";
  if (c.kind.startsWith("ElfenFluegel")) return "walhalla";
  return ZONE_FIGHT[zoneName(s, Math.floor(g.at / s.w))] ?? null;
}
