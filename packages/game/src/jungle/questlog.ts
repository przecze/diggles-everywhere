// The quest log as the original keeps it: CampaignInit.tcl's `newslist`, a table of what each trigger does to the log
// (`new` gives a quest, `ful` fulfils it, `del` strikes it, `upd` only refreshes it; a fourth word lists events that
// cancel a given quest, or quests already done that keep it from being given). Ours is keyed by the scene a trigger
// plays (every trigger in the list plays one), so every world's story feeds the log through one door: rules.ts
// `staged` hands each `story` event of a tick to `questlog` and the event carries what changed (the newsticker's lines).
// The jungle's triggers set their quests themselves as well (rules.ts, written before this table); both agree, and a
// quest given or fulfilled twice is a no-op here.
import type { Event, State } from "./state.ts";

type Op = { new?: string[]; ful?: string[]; del?: string[] };

/**
 * The newslist by the scene each trigger plays (CampaignInit.tcl lines 733-785; the trigger's name in the comment).
 * `QL_Find_Six_Rings` stays open from the opening to the Ring of Fire.
 */
export const QUESTLOG: Record<string, Op> = {
  urw_3: { new: ["QL_Find_Six_Rings"] }, // Trigger_Urw_006
  ErsterKontakt: { new: ["QL_Free_Gatekeeper"] }, // Trigger_FirstContact
  urw_22: { new: ["QL_Bring_Hamsters"] }, // Trigger_Einsiedler_1
  urw_23b: { ful: ["QL_Bring_Hamsters"] }, // Trigger_Einsiedler_2
  clip_008: { new: ["QL_Save_the_Fairys"] }, // Trigger_Urw_unq_feen_Start
  clip_010: { ful: ["QL_Save_the_Fairys"] }, // Trigger_Urw_unq_feen_End
  Urw_025: { ful: ["QL_Free_Gatekeeper"], del: ["QL_Bring_Hamsters"], new: ["QL_Find_Ring_of_Life", "QL_Open_Gate"] }, // Trigger_urw_unq_troll_005_Befreien
  Urw_025b: { ful: ["QL_Free_Gatekeeper"], del: ["QL_Bring_Hamsters"], new: ["QL_Open_Gate"] }, // the same with the ring found ({QL_Find_Ring_of_Life_done})
  Urw_040_b: { ful: ["QL_Open_Gate"], new: ["QL_Gate_Closing"] }, // Trigger_urw_unq_metalltor_oeffnen
  urw_040_c: { ful: ["QL_Gate_Closing"] }, // Trigger_urw_040_c
  // The metal world (Trigger_Schwefel.tcl).
  swf_085: { new: ["QL_Dragon_Cave"] }, // Trigger_swf_unq_drache_auftrag
  swf_071: { ful: ["QL_Dragon_Cave"] }, // Trigger_swf_unq_drache_graben, the last of its three scenes
  swf_116: { new: ["QL_Dragon_Egg"] }, // Trigger_Swf_116
  swf_701: { new: ["QL_Brigde_1"] }, // Trigger_Swf_unq_bruecke "Pilzstaemme"
  swf_702: { new: ["QL_Brigde_2"], ful: ["QL_Brigde_1"] }, // Trigger_Swf_unq_bruecke "Eisen"
  swf_703: { new: ["QL_Bridge_closing"], ful: ["QL_Brigde_2"] }, // Trigger_Swf_unq_bruecke "Umzug"
  swf_704: { ful: ["QL_Bridge_closing"] }, // Trigger_swf_704_Bruecke_Einsturz
  // The crystal world (Trigger_Crystal.tcl).
  kri_140: { new: ["QL_Free_males"] }, // Trigger_Crystal_Lorelei_Entfuehrung
  kri_144: { del: ["QL_Free_males"], new: ["QL_Cave_Closing"] }, // Trigger_Crystal_Lorelei_Vernichtung (`del 140 QL_Free_males_done`)
  kri_160: { ful: ["QL_Cave_Closing"] }, // Trigger_Crystal_160_Hol_Einsturz
  // The lava world (Trigger_Lava.tcl).
  lav_175: { ful: ["QL_Dragon_Egg"] }, // Trigger_Lava_175_220_Drachenbaby
  lav_175b: { ful: ["QL_Dragon_Egg"] }, // Trigger_Lava_175_220_Drachenbaby, the egg brought instead of the baby
  lav_300: { ful: ["QL_Find_Six_Rings"], new: ["QL_Forge_Gleipnir"] }, // Trigger_Lava_300_Feuerring
  lav_200: { ful: ["QL_Forge_Gleipnir"], new: ["QL_Catch_Fenris"] }, // Trigger_Lava_Amboss_200
  fenris_400a: { ful: ["QL_Catch_Fenris"] }, // Trigger_Lava_400a
  fenris_400b: { ful: ["QL_Catch_Fenris"] }, // Trigger_Lava_400b
};

/** Events that strike a given quest (the fourth word of a `new`): Drache_angegriffen ends the dragon's quests. */
export const QUEST_CANCELS: Record<string, string[]> = { Drache_angegriffen: ["QL_Dragon_Cave", "QL_Dragon_Egg"] };

/** A scene played: the log changed as the newslist says. Returns the quests given and the one fulfilled. */
export function questlog(s: State, seq: string): { quests: string[]; done?: string } {
  const op = QUESTLOG[seq];
  if (!op) return { quests: [] };
  const done = (s.story.done ??= []);
  const given: string[] = [];
  let ful: string | undefined;
  for (const q of op.ful ?? []) {
    if (!done.includes(q)) (done.push(q), (ful = q));
    s.story.quests = s.story.quests.filter((x) => x !== q);
  }
  for (const q of op.del ?? []) s.story.quests = s.story.quests.filter((x) => x !== q);
  for (const q of op.new ?? []) {
    if (done.includes(q) || s.story.quests.includes(q)) continue;
    s.story.quests.push(q);
    given.push(q);
  }
  return { quests: given, ...(ful ? { done: ful } : {}) };
}

/** Struck by an event of the story (QUEST_CANCELS); call when the event happens. */
export function questCancel(s: State, event: string) {
  for (const q of QUEST_CANCELS[event] ?? []) s.story.quests = s.story.quests.filter((x) => x !== q);
}

/** A tick's events: each story scene's changes to the log go onto the event (what the newsticker says). */
export function logScenes(s: State, ev: Event[]): Event[] {
  for (const e of ev) {
    if (e.e !== "story") continue;
    const before = new Set([...(e.quests ?? (e.quest ? [e.quest] : []))]);
    const { quests, done } = questlog(s, e.seq);
    const all = [...before, ...quests.filter((q) => !before.has(q))];
    if (all.length) (e.quests = all), (e.quest = all[0]);
    if (done && !e.done) e.done = done;
  }
  return ev;
}
