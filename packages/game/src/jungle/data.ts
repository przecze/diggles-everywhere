// The jungle's numbers, from the original scripts (cited per line; Scripts/ = game-assets/data/Scripts). One tick is
// a tenth of a second; the scripts count in seconds (gettime), so "per second" values are divided by TICKS_PER_S.

import { CLIP_FRAMES, TECH_BUILDINGS, TECH_ITEMS, TECH_SERVICES } from "./tech.ts";

/** The later tech tree's buildings and things (tech.ts: their numbers, written from the scripts and models). */
export type TechKind = keyof typeof TECH_BUILDINGS;
export type TechItem = keyof typeof TECH_ITEMS;
/** What a workplace does rather than makes (a training, a lesson, a show): switched on and off like a product. */
export type TechService = keyof typeof TECH_SERVICES;
export const isService = (item: string): item is TechService => item in TECH_SERVICES;
interface TechBuilding {
  def: BuildingDef;
  dummy: Record<number, [number, number]>;
  height: Record<number, number>;
  buildUp: [clip: string, x: number, y: number, z: number, rot: number][];
  damage: [number, number, number][];
  flag: [number, number];
  box: { l: number; r: number; h: number; back: number; front: number };
  influence: Partial<Record<Skill, number>>;
  invent: Partial<Record<Skill, number>>;
  gains: Partial<Record<Skill, number>>;
  fog: number;
  category: "food" | "wood" | "stone" | "metal" | "none";
  use?: { cls: number; job: number };
  source?: { cls: number; range: number; max: number; yield: number };
}
interface TechThing {
  product: ProductDef;
  influence: Partial<Record<Skill, number>>;
  gains: Partial<Record<Skill, number>>;
  category: "food" | "wood" | "stone" | "metal" | "none";
}
/** One of tech.ts's columns as a table by kind (left out where a building has none). */
export function tech<T>(pick: (t: TechBuilding) => T | undefined): Partial<Record<TechKind, T>> {
  const out: Partial<Record<TechKind, T>> = {};
  for (const [k, t] of Object.entries(TECH_BUILDINGS)) {
    const v = pick(t as unknown as TechBuilding);
    if (v !== undefined) out[k as TechKind] = v;
  }
  return out;
}
function techItems<T>(pick: (t: TechThing) => T): Partial<Record<TechItem, T>> {
  const out: Partial<Record<TechItem, T>> = {};
  for (const [k, t] of Object.entries(TECH_ITEMS)) out[k as TechItem] = pick(t as unknown as TechThing);
  return out;
}

export const TICK_MS = 100;
export const TICKS_PER_S = 1000 / TICK_MS;

// ---- items -----------------------------------------------------------------------------------------------

/** Things that lie about, are carried and stored: the original's class names. */
const BASE_ITEMS = ["Pilzhut", "Pilzstamm", "Stein", "Grillpilz", "Hamster", "Grillhamster", "Raupe", "Keule", "Steinschleuder", "Bier", "Kleiner_Heiltrank", "Holzkiepe", "Kiste", "Zipfelmuetze", "Schatzbuch", "Ring_Der_Luft", "Ring_Der_Erde", "Karte", "Ring_Des_Lebens", "Schwert_2", "Raupensuppe", "Axt_1", "Axt_2", "Axt_unq_1", "Schwert_1", "Fuchsschwanz", "Gold", "Golderz", "Heiltrank", "Jungbrunnentrank", "Pilzbrot", "Reithamster", "Kohle", "Eisenerz", "Kristallerz", "Eisen", "Schild", "Streitaxt", "Schwert", "Metallschild", "PfeilUndBogen",
  // What only lies in caves and is never made (waffen.tcl SetWeaponClasses, magie.tcl): the jungle's studded shield,
  // dagger and large potion, the metal world's arms and the amulet.
  "Schild_1", "Dolch_2", "Grosser_Heiltrank", "Schild_2", "Schild_unq_1", "Schild_unq_2", "Schwert_3", "Axt_3", "Axt_unq_2", "Amulett_1",
  // The metal world's story things: the ring from the sunken ship's chest (Ringe.tcl), the dragon's egg (drache.tcl).
  "Ring_Des_Wassers", "Drachen_Ei",
  // The crystal world's finds (waffen.tcl SetWeaponClasses: the trolls' castle's shield, sword, axe and amulets) and
  // story things: the Ring of Magic in the Brains' machine (Lorelei.tcl), the gallery's eight pictures (Kristallwelt.tcl).
  "Schild_3", "Schwert_4", "Axt_unq_3", "Amulett_2", "Amulett_3", "Ring_Der_Magie", "Bild1", "Bild2", "Bild3", "Bild4", "Bild5", "Bild6", "Bild7", "Bild8",
  // The lava world's finds (waffen.tcl SetWeaponClasses: the great axe and the Vampires' war axe) and story things: the
  // Ring of Fire (Ringe.tcl), the dragon mother's hammer and the chain forged with it (Lavawelt.tcl GleipnirHammer,
  // Gleipnir).
  "Axt_4", "Axt_unq_4", "Ring_Des_Feuers", "GleipnirHammer", "Gleipnir",
  // CounterDiggles' guns (waffen.tcl SetWeaponClasses: kampf.3db's ak, mp5...), only ever in its barrels (mpinfoobjs.tcl
  // CS_OP_<gun>, versus.ts).
  "AK47", "MP5", "M4", "Para", "M3_super_90", "Duals", "Awp", "Deagle"] as const;
/** With the later tech tree's things (tech.ts). */
export const ITEMS: readonly ItemKind[] = [...new Set<ItemKind>([...BASE_ITEMS, ...(Object.keys(TECH_ITEMS) as TechItem[])])];
export type ItemKind = (typeof BASE_ITEMS)[number] | TechItem;
/** What a workshop makes that is no item: the farm's mushroom, planted beside it (farm.tcl recreate_pilz: new Pilz). */
export type ProductKind = ItemKind | TechService | "Pilz" | "Energie" | "Energie_" | "Energie__" | "Energie___" | "Titanic_abpumpen" | "Eisen_" | "Barbetrieb" | "Wiederbelebung" | KitchenDish;
/**
 * The medieval kitchen's dishes (mittelalterkueche.tcl def_class Grillpilz_, Grillhamster_, Raupensuppe_: the same
 * food as the fireplace's, with the kitchen's own recipe, numbers and invention; what comes out is the name without
 * the underscore).
 */
export type KitchenDish = "Grillpilz_" | "Grillhamster_" | "Raupensuppe_" | "Grillpilz__" | "Grillhamster__" | "Raupensuppe__" | "Pilzbrot__" | "Raupenschleimkuchen__" | "Raupensuppe___" | "Pilzbrot___" | "Raupenschleimkuchen___" | "Gourmetsuppe___" | "Hamstershake___";
/** What a product is as an item: a kitchen dish its plain food. */
export const dishOf = (item: string) => item.replace(/_+$/, "");

/** What eating one gives (Scripts/misc/sparetimetunes.tcl stt_eatgain_*). Raw mushroom caps aren't food there. */
export const EAT_GAIN: Partial<Record<ItemKind, number>> = { Grillpilz: 0.19, Grillhamster: 0.24, Raupensuppe: 0.31, Pilzbrot: 0.14, Raupenschleimkuchen: 0.35, Hamstershake: 0.27, Gourmetsuppe: 0.7 };
export const FOOD: ItemKind[] = ["Grillpilz", "Grillhamster", "Raupensuppe", "Pilzbrot", "Raupenschleimkuchen", "Hamstershake", "Gourmetsuppe"];
/**
 * What is drunk, not eaten (rohstoffe.tcl Bier and magie.tcl Kleiner_Heiltrank: method use → drinkpotion, then method
 * reaction): beer's stt_Bier_reaction {atr_Hitpoints -0.01} {atr_Mood 0.1} {atr_Nutrition 0.02} {atr_Alertness -0.1}
 * (sparetimetunes.tcl), the small healing potion's add_attrib atr_Hitpoints 0.15.
 */
export const DRINK: Partial<Record<ItemKind, { hp?: number; mood?: number; nutrition?: number; alertness?: number; youth?: boolean; /** Seconds unseen (set_invisibility) or unhurt (set_invulnerability). */ cloak?: number; immune?: number; love?: boolean; fertile?: boolean }>> = {
  Bier: { hp: -0.01, mood: 0.1, nutrition: 0.02, alertness: -0.1 },
  Kleiner_Heiltrank: { hp: 0.15 },
  // magie.tcl Heiltrank reaction: atr_Hitpoints 0.4; Jungbrunnentrank: the drinker is a baby again (gnome_to_baby:
  // its name, working time, needs and experience kept). Found in the trolls' caves, not brewed in the jungle.
  Heiltrank: { hp: 0.4 },
  // Grosser_Heiltrank reaction: add_attrib atr_Hitpoints 1.0 (a full life, whatever was left).
  Grosser_Heiltrank: { hp: 1 },
  Jungbrunnentrank: { youth: true },
  // The crystal world's (sparetimetunes.tcl stt_Schnaps_reaction; magie.tcl: Unsichtbarkeitstrank set_invisibility 1
  // 180, Unverwundbarkeitstrank set_invulnerability 1 30, Liebestrank become_lovecrazed, Fruchtbarkeitstrank
  // become_fertile).
  Pilzschnaps: { hp: -0.05, mood: 0.4, nutrition: 0.02, alertness: -0.3 },
  Unsichtbarkeitstrank: { cloak: 180 },
  Unverwundbarkeitstrank: { immune: 30 },
  Liebestrank: { love: true },
  Fruchtbarkeitstrank: { fertile: true },
};
/**
 * How a drink sits in the drinker's hand: drinkpotion (z_procs.tcl) links it to the gnome's link 0 and calls its
 * set_animation drink, which is bier.krug for beer (rohstoffe.tcl Bier) and <model>.trinken for every other
 * (Pilzschnaps there, the potions in magie.tcl).
 */
export const drinkPose = (kind: ItemKind) => (kind === "Bier" ? "krug" : "trinken");
/** What a gnome can use with Alt (the classes with a method use: food eaten, drinks drunk). */
export const usable = (kind: ItemKind) => !!(EAT_GAIN[kind] || DRINK[kind]);

// ---- the clock ---------------------------------------------------------------------------------------------

/**
 * The clock (GNOME_BEHAVIOR_COMPLETE_RE §7.1; the manual's "Clock"): 12 hours on one hand, no day and night; a
 * Diggles day is 30 minutes (the manual), so an hour is 150 s. Each gnome has its working time (the yellow arc), the
 * rest is leisure; a new gnome gets 6 hours from 0 or from 6, whichever fewer of the colony have (baby.tcl
 * `favourite_worktimes`; observed shifts 6.0).
 */
export const CLOCK = { hours: 12, hourTicks: 150 * TICKS_PER_S, shift: 6 };
/**
 * A game of seats against each other (GameObserver.tcl, versus.ts): who is still in is looked at once a second (its
 * state's `wait_time 1`), the first 8 looks skipped (CheckPlayersLivingMinCount); outside the campaign every gain of
 * experience counts twice (z_procs.tcl multi_exp_factor). Capture the Flag's flags look round every half second
 * (Flagge's `wait_time 0.5`) for gnomes within 2 tiles (`obj_query -range 2`). CounterDiggles' sides have 10 gnomes at
 * most, 3 a person at most (InitPlayerData: CWMaxGnomesPerTeam, CWOptGnomesPerTeam).
 */
export const VERSUS = { every: 1, skip: 8, xp: 2, flagEvery: 0.5, flagRange: 2, cwSide: 10, cwEach: 3 };

/**
 * Leisure is when needs recover (the tutorial: "The condition can ONLY be improved during LEISURE TIME"): a gnome
 * at leisure eats below `eat` and sleeps below `sleep` (to THRESHOLD.wake). In working time it eats or sleeps only
 * when it would otherwise start to come to harm (THRESHOLD.hungry, THRESHOLD.tired): our own guard, so a player's
 * 12-hour shift wears gnomes down without killing them outright.
 */
export const LEISURE = { eat: 0.75, sleep: 0.55 };

/**
 * A leisure's plan (z_spare_main.tcl, sparetime's start: `sparetime_future` by the hours of leisure left): 1 hour eat or
 * sleep, 2 eat sleep eat, 3 eat fun sleep, 4 eat fun sleep eat, more eat fun sleep (bath) eat; the bath only with a
 * wish for one (no baths in the jungle yet). Each in turn: to eat below `eat`, to sleep below `sleep` (:528, to full
 * as any sleep), to have fun (stroll, chat) for `funHours`; one not needed is passed over.
 */
export const AGENDA = { eat: 0.8, sleep: 0.9, funHours: 1 };

// ---- the gnome ---------------------------------------------------------------------------------------------

/**
 * Needs per second (Scripts/classes/zwerg/z_events.tcl evt_zwerg_attribupdate_proc, every second): working costs
 * nutrition 0.00025 and alertness 0.00022, anything else 0.000195 and 0.00017.
 */
export const NEED = {
  workNutrition: 0.00025 / TICKS_PER_S,
  workAlertness: 0.00022 / TICKS_PER_S,
  restNutrition: 0.000195 / TICKS_PER_S,
  restAlertness: 0.00017 / TICKS_PER_S,
  /** Sleep regained: on the ground, in a tent (sparetimetunes.tcl stt_slpgain_0 / _Zelt, "2-Sekunden-Abstand": once
   * every two sleep clips, sparetime_slp_loop's two schlafen_boden_loop of 11 frames, × gf 1.1). */
  sleepGround: (0.004 * 1.1) / 22,
  sleepTent: (0.006 * 1.1) / 22,
  /** In a bed (stt_slpgain_Mittelalterschlafzimmer, gf 1.2, two schlafen_bett_a_loop of 12 frames). */
  sleepBed: (0.008 * 1.2) / 24,
  /** In an industrial bedroom's bed (stt_slpgain_Industrieschlafzimmer 0.009, gf 1.2). */
  sleepBedIndustrial: (0.009 * 1.2) / 24,
  /** In the luxury bedroom's double bed (stt_slpgain_Luxusschlafzimmer 0.010, gf 1.2). */
  sleepBedLuxury: (0.01 * 1.2) / 24,
  /** Starving or exhausted hurts (z_events.tcl: (Nu - 0.2) * 0.004 per second below 0.2; (Al - 0.1) * 0.002). */
  starveHurt: 0.004 / TICKS_PER_S,
  tiredHurt: 0.002 / TICKS_PER_S,
  /** Healing when fed and awake ((min(Nu,.6) - .2) * .0006 + (min(Al,.5) - .1) * .0004 per second). */
  heal: 1 / TICKS_PER_S,
};

/**
 * The colony brain's thresholds (new design, not the original's: docs and the design doc's "Gnome behaviour").
 * Below `eat` a gnome stops what it does to eat; below `sleep` to sleep. They eat to full and sleep to `wake`.
 */
export const THRESHOLD = { eat: 0.35, hungry: 0.2, sleep: 0.25, wake: 0.95, tired: 0.1 };

/** A new gnome's needs (genattribs.tcl: atr_Nutrition and atr_Alertness default 0.9). */
export const START_NEEDS = 0.9;

/** What cheers a gnome by being in its pockets (z_spare_main.tcl sparetime_check_funitems: Gold, Amulett_1..3; the
 * amulets aren't in the jungle). */
export const FUN_ITEMS: readonly string[] = ["Gold", "Amulett_1", "Amulett_2", "Amulett_3"];

/** Experience kinds the jungle uses (Scripts/misc/genattribs.tcl exp_*). */
export const SKILLS = ["Stein", "Holz", "Nahrung", "Transport", "Kampf", "Service", "Metall", "Energie"] as const;
export type Skill = (typeof SKILLS)[number];

// ---- mood ------------------------------------------------------------------------------------------------

/**
 * A gnome's mood (genattribs.tcl atr_Mood: 0..1, a new gnome's 0.8) as z_events.tcl evt_zwerg_attribupdate_proc
 * changes it once a second: hungry below 0.4 by (max(Nu, 0.2) - 0.4) × `hungry`, tired below 0.4 by (max(Al, 0.2) - 0.4)
 * × `tired`, `work` at a job (current_occupation "work"), `rest` otherwise, and its leisure's disappointment
 * (mood.ts); a computer clan's gnome (is_human 0) half of all that, as of its hunger and tiredness.
 * Its disturbances (sparetimetunes.tcl stt_dst_*; z_procs.tcl stop_prod, at most once in `every` seconds): an order at
 * leisure, making love, in a chat, at work, idle; its tent gone from under it while it sleeps (`bed`).
 * Its strike (z_spare_main.tcl event_sparewish_update, z_work_strike.tcl): looked at every `wish` seconds, and over at
 * `strikeEnd` or its leisure, `strikeGain` better after every `strikeWalks` walks about of `strikeRange` tiles.
 */
export const MOOD = {
  start: 0.8,
  hungry: 0.0006,
  tired: 0.0003,
  work: 0.00012,
  rest: 0.00004,
  disturb: { spare: -0.01, sex: -0.05, talk: -0.02, work: -0.005, idle: 0, bed: -0.02 },
  every: 5,
  wish: 10,
  strikeEnd: 0.35,
  strikeGain: 0.02,
  strikeWalks: 6,
  strikeRange: 10,
};

/**
 * The leisure's losses and gains (sparetimetunes.tcl): where it ate and slept (stt_eatciv_*, stt_slpciv_*: on the
 * ground, at the fireplace, in a tent), the fun a meal gives (stt_fungain_*), the fun relief of an activity
 * (sparetime_fun_relief: an activity by itself 0.02), the idle loss between them (stt_fun_idleloss), the losses'
 * weights (sparetime_update_disapp: moodfactor 0.003, × -0.1 a second).
 */
export const LEISURE_FUN = {
  eatCiv: { ground: -0.1, Feuerstelle: 0.1, Mittelalterkueche: 0.3, Industriekueche: 0.4, Luxuskueche: 0.5 } as Record<string, number>,
  slpCiv: { ground: -0.1, Zelt: 0, Mittelalterschlafzimmer: 0.2, Industrieschlafzimmer: 0.35, Luxusschlafzimmer: 0.5 } as Record<string, number>,
  /** stt_bthciv_0 / _Mittelalterbad, stt_homeciv_Mittelalterwohnzimmer; where a gnome starts (funloss_bthquality 0.1,
   * funloss_homequality 0.2). */
  bthCiv: { ground: -0.1, Mittelalterbad: 0.25, Industriebad: 0.4, Luxusbad: 0.55 } as Record<string, number>,
  homeCiv: { Mittelalterwohnzimmer: 0.25, Industriewohnzimmer: 0.4, Luxuswohnzimmer: 0.55 } as Record<string, number>,
  bthStart: 0.1,
  homeStart: 0.2,
  /** sparetime_home_relief: a loop's fun × 1.3 × its fun's portion. */
  homeRelief: 0.02 * 1.3,
  funGain: { Grillpilz: 0.01, Grillhamster: 0.03, Raupensuppe: 0, Pilzbrot: 0.02, Raupenschleimkuchen: 0.01, Hamstershake: 0.15, Gourmetsuppe: 0.12 } as Partial<Record<ItemKind, number>>,
  relief: 0.02,
  idleLoss: 0.0001,
  factor: 0.003,
  /** Fun activities without a chat before it counts as had (sparetime_find_talker: spt_talkfind_counter > 29). */
  talkGiveUp: 30,
  /** Thinks (half seconds) it stands about before an activity (sparetime_fun_loop "none": four standing poses and three
   * fidgets, about nine seconds). */
  idle: 18,
};

/**
 * What a gnome at leisure does by itself between standing about (z_spare_fun.tcl sparetime_fun_loop "self": sptfun_*),
 * as the clips it plays one after another (name, frames, times; a frame a tick): its pipe (smokepipestart, loop 5,
 * stop, cough), press-ups (start, loop 8, stop, tired), skipping (jumproping 7, wait, tired), the footbag (start, a a b
 * c a a c b c a, stop), cartwheels (3, facing the camera, with room beside it: sptfun_check_wheeling) and writing on the
 * back wall (boardwrite 4, facing it, underground: sptfun_check_writing).
 */
export type FunAct = "pipe" | "pressup" | "rope" | "footbag" | "cartwheel" | "write" | HomeAct;
/** At a living room's seats (Mittelalterwohnzimmer.tcl next_guest_action): the rocking chair, the spinning wheel, the
 * bow at the target, the couch; eight loops each (the couch six). */
export type HomeAct = "rock" | "spin" | "bow" | "couch" | "plane" | "sofa" | "tinker" | "gramophone" | "deckchair" | "chair" | "phone" | "piano" | "tv";
export const FUN_ACTS: Record<FunAct, [string, number, number][]> = {
  pipe: [["pfeife_rauchen_start", 5, 1], ["pfeife_rauchen_loop", 10, 5], ["pfeife_rauchen_end", 3, 1], ["raeuspern", 8, 1]],
  pressup: [["liegestuetze_start", 5, 1], ["liegestuetze_loop", 7, 8], ["liegestuetze_end", 5, 1], ["erschoepft", 15, 1]],
  rope: [["seilspringen", 8, 7], ["warten", 15, 1], ["erschoepft", 15, 1]],
  footbag: [["sacki_start", 5, 1], ["sacki_a", 9, 2], ["sacki_b", 9, 1], ["sacki_c", 9, 1], ["sacki_a", 9, 2], ["sacki_c", 9, 1], ["sacki_b", 9, 1], ["sacki_c", 9, 1], ["sacki_a", 9, 1], ["sacki_end", 5, 1]],
  cartwheel: [["radschlagen", 25, 3]],
  write: [["tafel_schreiben", 13, 4]],
  rock: [["schaukelstuhl_start", 4, 1], ["schaukelstuhl_loop", 15, 8], ["schaukelstuhl_end", 5, 1]],
  spin: [["spinnrad_start", 4, 1], ["spinnrad_loop", 9, 8], ["spinnrad_end", 4, 1]],
  bow: [["schiessen_bogen", 23, 8]],
  couch: [["hinsetzen_sofa", 10, 1], ["sitzen_sofa_loop", 11, 1], ["sitzen_sofa_loop_c", 11, 1], ["sitzen_sofa_loop_b", 11, 1], ["sitzen_sofa_loop", 11, 1], ["sitzen_sofa_loop_d", 11, 1], ["sitzen_sofa_loop_b", 11, 1], ["aufstehen_sofa", 6, 1]],
  // Industriewohnzimmer.tcl next_guest_action: the plane at its bench, the couch (six loops of four at random: ours
  // in a fixed order), tinkering on the floor, the gramophone switched on and danced to (twelve loops of disco a, c
  // and d by the dice: ours a fixed round), the deck chair, a chair.
  plane: [["hobeln_start", 3, 1], ["hobeln_loop", 7, 8], ["hobeln_end", 4, 1]],
  sofa: [["hinsetzen_sofa", 10, 1], ["sitzen_sofa_loop", 11, 1], ["sitzen_sofa_loop_b", 11, 1], ["sitzen_sofa_loop_c", 11, 1], ["sitzen_sofa_loop_d", 11, 1], ["sitzen_sofa_loop", 11, 1], ["sitzen_sofa_loop_c", 11, 1], ["aufstehen_sofa", 6, 1]],
  tinker: [["werkeln_boden", 21, 4]],
  gramophone: [["schalten_normal", 9, 1], ["disco_a", 16, 3], ["disco_c", 16, 2], ["disco_d", 7, 1], ["disco_a", 16, 2], ["disco_c", 16, 3], ["disco_d", 7, 1], ["schalten_normal", 9, 1]],
  deckchair: [["indust_wohn_liege_start", 5, 1], ["indust_wohn_liege_loop", 7, 8], ["indust_wohn_liege_end", 5, 1]],
  chair: [["hinsetzen_stuhl", 11, 1], ["sitzen_stuhl_loop", 11, 8], ["aufstehen_stuhl", 6, 1]],
  // Luxuswohnzimmer.tcl next_guest_action: the telephone (a scratch of the head, a scratch, an angry word, a shrug;
  // the shrug turned to 4.9 in the script, ours as it stood), the piano (eight loops), the television (eight), the
  // music box (the gramophone's round), the armchair and the sofa (the couch's six).
  phone: [["kopf_kratzen", 17, 1], ["kratzen", 13, 1], ["dialog_ac_negativ_c", 21, 1], ["weissnich", 17, 1]],
  piano: [["klavier_start", 5, 1], ["klavier_loop", 6, 8], ["klavier_end", 6, 1]],
  tv: [["fernsehen_start", 6, 1], ["fernsehen_loop", 9, 8], ["fernsehen_end", 6, 1]],
};
/** How many loops of fun an activity at home is (sparetime_home_relief once a loop). */
/** (The industrial room's loops give 0.02, the floor's 0.03, the gramophone's 0.015, a chair's 0.01: counted here in
 * loops of 0.02.) */
export const HOME_LOOPS: Record<HomeAct, number> = { rock: 8, spin: 8, bow: 8, couch: 6, plane: 8, sofa: 6, tinker: 6, gramophone: 9, deckchair: 8, chair: 4, phone: 6, piano: 8, tv: 8 };
/**
 * A living room (sparetime "home"; z_spare_fun.tcl sparetime_home_start / _loop / _change_seat): its seats (the room's
 * links 7 9 1 3 6 5, x across and toward the camera from its middle), the way the gnome turns there (rotate_toangle 0.9
 * and 3.67, toback, toright, tofront) and what it does; after each it takes another free seat (never the couch twice
 * running), six in all.
 */
export const HOME: Partial<Record<BuildingKind, { x: number; z: number; angle: number; act: HomeAct }[]>> = {
  Mittelalterwohnzimmer: [
    { x: 1.24, z: -0.03, angle: 0.9, act: "rock" },
    { x: -2.86, z: 0.89, angle: 3.67, act: "spin" },
    { x: 2.83, z: 1.07, angle: 3.14, act: "bow" },
    { x: -0.48, z: -0.2, angle: 4.71, act: "couch" },
    { x: -0.09, z: -0.64, angle: 0, act: "couch" },
    { x: 0.45, z: -0.64, angle: 0, act: "couch" },
  ],
  // Industriewohnzimmer.tcl: links 1 2 3 4 8 5 6 7 (to front, 1.95, to back, to back, 0.65, the chairs' 1.745 4.31 5.12).
  Industriewohnzimmer: [
    { x: 2.9, z: 1.31, angle: 0, act: "plane" },
    { x: 2.97, z: -0.28, angle: 1.95, act: "sofa" },
    { x: 2.4, z: -0.46, angle: 3.14, act: "tinker" },
    { x: 1.36, z: -0.46, angle: 3.14, act: "gramophone" },
    { x: -5.53, z: 0.59, angle: 0.65, act: "deckchair" },
    { x: 0.38, z: 0.45, angle: 1.745, act: "chair" },
    { x: -1.65, z: -0.51, angle: 4.31, act: "chair" },
    { x: -1.31, z: -1.27, angle: 5.12, act: "chair" },
  ],
  // Luxuswohnzimmer.tcl: links 1 2 3 21 5 7 8 9 (the telephone to the left, the piano to the left, the television at
  // 2.3, the music box to the back, the armchair at 0.8 and the sofa's three at 1.57 1.57 0).
  Luxuswohnzimmer: [
    { x: -3.09, z: 1.79, angle: 1.57, act: "phone" },
    { x: -3.02, z: 0.73, angle: 1.57, act: "piano" },
    { x: -1.91, z: 0.12, angle: 2.3, act: "tv" },
    { x: -2.12, z: -0.65, angle: 3.14, act: "gramophone" },
    { x: -0.4, z: 0.6, angle: 0.8, act: "sofa" },
    { x: 3.86, z: 0.81, angle: 1.57, act: "sofa" },
    { x: 3.86, z: 0.16, angle: 1.57, act: "sofa" },
    { x: 3.37, z: 0.16, angle: 0, act: "sofa" },
  ],
};
/** The first of a room's seats that are never taken one after another (get_seat_random: the medieval couch's three,
 * `$i>2&&$last>2`; the industrial room's chairs, `$i>4&&$last>4`). */
export const HOME_SAME: Partial<Record<BuildingKind, number>> = { Mittelalterwohnzimmer: 3, Industriewohnzimmer: 5, Luxuswohnzimmer: 5 };
export const HOME_VISIT = { seats: 6, range: 20 };
/**
 * The bar (classes/sparetime/bar.tcl, a sparetime "fun" place): four seats at two tables (the model's links 4 5 at
 * the table by link 9, 6 7 at the one by link 8) and three places to wait at (links 3 2 1), x across and toward the
 * camera from its middle. A guest waits for the keeper (`noKeeper` rounds at most), then to be shown a seat (`unseated`
 * rounds; `called` for a seat to be free once shown), sits and orders (`unserved` rounds without a beer; a round's
 * order is worth `ask` of its fun's portion), and drinks each beer in `sips` rounds, each worth `sip` of its fun's
 * portion; past `most` sips it has had enough, past `had` the bar counts as a fun place had this leisure. The keeper
 * (the slot Barbetrieb on) keeps up to `stock` beers behind the counter.
 */
export const BAR = {
  seats: [
    { x: 2.23, z: 0.18, angle: 5.47, table: 1 },
    { x: 2.9, z: 2.42, angle: 2.39, table: 1 },
    { x: -3.64, z: 1.44, angle: 4.11, table: 0 },
    { x: -1.3, z: 1.38, angle: 0.99, table: 0 },
  ],
  waits: [
    { x: 0.44, z: 2.87 },
    { x: -0.59, z: 2.85 },
    { x: -2.5, z: 3.45 },
  ],
  /** Where the keeper stands to serve a table (links 8 and 9; prod_turnangle 3.6 and 5.5). */
  tables: [
    { x: -2.14, z: 1.96, angle: 3.6 },
    { x: 2.08, z: 1.77, angle: 5.5 },
  ],
  stock: 8,
  /** A guest's round (four or five loops of standing or sitting), sitting down, and the keeper's pieces of work. */
  round: 6 * TICKS_PER_S,
  sit: 2 * TICKS_PER_S,
  tap: 3 * TICKS_PER_S,
  walk: 3 * TICKS_PER_S,
  serve: 4 * TICKS_PER_S,
  show: 4 * TICKS_PER_S,
  clean: 8 * TICKS_PER_S,
  laze: 5 * TICKS_PER_S,
  noKeeper: 10,
  unseated: 30,
  called: 10,
  unserved: 30,
  sips: 4,
  most: 5,
  had: 2,
  ask: 0.05,
  sip: 0.3,
  /** prod_exp: the keeper's experience for a beer served (each further one of a round × 0.6), a seat shown, a clean. */
  xp: { serve: 0.6, show: 0.2, clean: 0.05 },
};
/**
 * A bath (sparetime "bath"; z_spare_procs.tcl sparetime_bth_*, Mittelalterbad.tcl get_bath_actions): dirt gathers
 * every ten seconds by what the gnome works at (`dirt`, never over `most`); with `wish` of it a long leisure plans a
 * bath, and one with nothing left to do takes one above `must`. At the bath house: the privy and washing its hands at
 * its first place, the shower at its second (each takes `off` of the dirt; the second only while `again` is left), a
 * third to wait at. Without one it rubs its face three times, which cleans nothing.
 */
export const BATH = {
  dirt: { food: 0.04, wood: 0.1, stone: 0.25, fight: 0.4, metal: 0.15, transport: 0.03, none: 0.01 } as Record<string, number>,
  most: 10,
  wish: 3,
  must: 6,
  off: 5,
  again: 2,
  face: 21,
  wait: 100,
  /**
   * A bath house's places (prod_guest addlink: the privy, the shower or tub, the place to wait), x across and toward the
   * camera from its middle, and the way the gnome turns there (rotate_toangle; the medieval one's rotate_tofront). Where
   * the hands are washed at a basin of their own after the privy (walk_dummy, rotate_toangle), that is `basin`.
   */
  seats: {
    Mittelalterbad: [{ x: -0.29, z: -0.43, angle: 0 }, { x: 0.52, z: -0.63, angle: 0 }, { x: 0.34, z: 0.94, angle: 0 }],
    // Industriebad.tcl: the privy at link 1 (0.5), the tub at 5 (0.655), waiting at 0; the basin at 2 (1.82).
    Industriebad: [{ x: -1.07, z: -0.69, angle: 0.5, basin: { x: -2.12, z: 0.74, angle: 1.82 } }, { x: 1.02, z: -1.25, angle: 0.655 }, { x: -0.51, z: 1.49, angle: 0 }],
    // Luxusbad.tcl: the privy at link 2 (0.5), the golden tub at 5 (4.0), waiting at 0; the basin at 3 (to the back).
    Luxusbad: [{ x: 1.94, z: -0.61, angle: 0.5, basin: { x: 0.87, z: -1.09, angle: 3.14 } }, { x: 0.07, z: 0.8, angle: 4 }, { x: 0.38, z: 1.49, angle: 0 }],
  } as Partial<Record<BuildingKind, { x: number; z: number; angle: number; basin?: { x: number; z: number; angle: number } }[]>>,
  /**
   * The clips (name, frames, times; a fourth: the house's particle source on while it plays, view/sources.ts by its
   * slot): mittelbad_klo_* (the loop 8 s), mittelbad_haende (its basin's water, set_handwash: slot 1); hut_ab_*,
   * superman, duschen_* (the shower's, set_water: slot 0, from the first shower clip to the last: Mittelalterbad.tcl
   * get_bath_actions). A walk (gehen_loop) takes the gnome from its place to the basin (`basin`).
   */
  acts: [
    [["mittelbad_klo_start", 4, 1], ["mittelbad_klo_loop", 12, 7], ["mittelbad_klo_end", 5, 1], ["mittelbad_haende", 25, 1, 1]],
    [["hut_ab_kopf", 5, 1], ["hut_ab_hand", 5, 1], ["hut_ab_weg", 6, 1], ["superman", 31, 1], ["duschen_a", 17, 1, 0], ["duschen_b", 17, 3, 0], ["duschen_a", 17, 1, 0], ["duschen_b", 17, 3, 0], ["superman", 31, 1]],
  ] as BathClip[][],
  /**
   * A bath house with clips of its own (Industriebad.tcl, Luxusbad.tcl get_bath_actions): the privy's five loops, a
   * few steps to the basin and the hands washed there (set_handwash: its particle source 0); the tub's loops between
   * the hat off and the superman, its water on through them (set_water: source 1).
   */
  actsOf: {
    Industriebad: [
      [["indust_bad_klo_start", 8, 1], ["indust_bad_klo_loop", 8, 5], ["indust_bad_klo_end", 17, 1], ["gehen_loop", 10, 1], ["indust_bad_haende", 25, 1, 0]],
      [["hut_ab_kopf", 5, 1], ["hut_ab_hand", 5, 1], ["hut_ab_weg", 6, 1], ["superman", 31, 1], ["baden_start", 13, 1], ["baden_loop", 16, 5, 1], ["baden_end", 12, 1], ["superman", 31, 1]],
    ],
    Luxusbad: [
      [["indust_bad_klo_start", 8, 1], ["indust_bad_klo_loop", 8, 5], ["indust_bad_klo_end", 17, 1], ["gehen_loop", 10, 1], ["indust_bad_haende", 25, 1, 0]],
      [["hut_ab_kopf", 5, 1], ["hut_ab_hand", 5, 1], ["hut_ab_weg", 6, 1], ["superman", 31, 1], ["gold_baden_start_a", 15, 1], ["gold_baden_loop", 3, 12, 1], ["gold_baden_end", 11, 1], ["superman", 31, 1]],
    ],
  } as Partial<Record<BuildingKind, BathClip[][]>>,
};
/** A bath's clip: its name, frames, how many times, and the particle source on while it plays. */
type BathClip = [string, number, number, number?];
const bathActs = (k: number, kind?: BuildingKind): BathClip[] => (kind && BATH.actsOf[kind]?.[k]) || BATH.acts[k];
export const bathTicks = (k: number, kind?: BuildingKind) => bathActs(k, kind).reduce((n, [, f, t]) => n + f * t, 0);
/** Where a bath is `t` ticks into its place's clips: the clip, how far into it (0 to 1), whether the gnome is at the
 * basin or on its way there (past the walk: `basin` 1; on it: the share of the way), and the particle source on. */
export function bathAt(k: number, t: number, kind?: BuildingKind): { clip: string; basin: number; spray?: number } {
  const acts = bathActs(k, kind);
  let basin = 0;
  for (const [clip, f, n, spray] of acts) {
    if (t < f * n) return { clip, basin: clip === "gehen_loop" ? t / (f * n) : basin, spray };
    if (clip === "gehen_loop") basin = 1;
    t -= f * n;
  }
  return { clip: acts[acts.length - 1][0], basin };
}
export const bathClip = (k: number, t: number, kind?: BuildingKind): string => bathAt(k, t, kind).clip;

export const funTicks = (act: FunAct) => FUN_ACTS[act].reduce((n, [, f, k]) => n + f * k, 0);
/** The clip of an activity `t` ticks into it. */
export function funClip(act: FunAct, t: number): string {
  for (const [clip, f, k] of FUN_ACTS[act]) {
    if (t < f * k) return clip;
    t -= f * k;
  }
  return FUN_ACTS[act][FUN_ACTS[act].length - 1][0];
}

/**
 * What a gnome idle at work does now and then (z_work_prodfill.tcl: after ten seconds idle, a chance in four each
 * second, prodfill_random): by its colony's workshop near it (4 across, 7 up, 5 down; set up, not boxed, no other gnome
 * within 2 of it) one of that workshop's fillers (PRODFILL), else one of the defaults; then a few steps about
 * (walk_around). Each its clips (name, frames, times; a frame a tick), its spot at the workshop (`at`: the dummy's x from
 * the workshop's middle, produktionsstaetten.3db's link points; sitting on the farm's fence 1.5 left of it) and which
 * way it turns there (rotate_to*).
 */
export type FillAct = "warmbutt" | "sniffatfood" | "jumpfire" | "cleanfloor" | "pullup" | "lean" | "vaultover" | "sitfence" | "standsleep" | "stretch" | "carve" | "knit" | "handstand" | "smokepipe" | "teeter" | "scratch" | "jumpbend" | "impatient";
export const FILLS: Record<FillAct, { clips: [string, number, number][]; dummy?: number; face?: "front" | "back" | "left" | "right" }> = {
  warmbutt: { clips: [["popo_waermen", 25, 1], ["warten", 15, 1]], dummy: 2, face: "back" },
  sniffatfood: { clips: [["schnuppern_essen", 15, 2], ["hungrig", 15, 1]], dummy: 0, face: "right" },
  jumpfire: { clips: [["warten", 15, 1], ["hopsen_a", 9, 1], ["feuer_springen", 22, 1], ["warten", 15, 1]], dummy: 6, face: "front" },
  cleanfloor: { clips: [["wischen_boden_start", 4, 1], ["wischen_boden_loop", 6, 6], ["wischen_boden_end", 5, 1], ["erschoepft", 15, 1]], dummy: 1, face: "front" },
  pullup: { clips: [["klimmzuege_start", 4, 1], ["klimmzuege_loop", 8, 6], ["klimmzuege_end", 6, 1], ["naseabstreifen", 8, 1]], dummy: 6, face: "left" },
  lean: { clips: [["anlehnen_start", 4, 1], ["anlehnen_loop", 6, 18], ["anlehnen_end", 3, 1], ["warten", 15, 1]], dummy: 5, face: "front" },
  vaultover: { clips: [["hopsen_a", 9, 1], ["bockspringen", 19, 1], ["warten", 15, 1]], dummy: 7, face: "left" },
  sitfence: { clips: [["sitzen_zaun_start", 4, 1], ["sitzen_zaun_loop", 6, 4], ["sitzen_zaun_end", 5, 1], ["recken", 17, 1]], dummy: -1, face: "front" },
  standsleep: { clips: [["stehend_schlafen_start", 4, 1], ["stehend_schlafen_loop", 9, 8], ["stehend_schlafen_end", 4, 1], ["recken", 17, 1]], face: "front" },
  stretch: { clips: [["recken", 17, 1], ["warten", 15, 1], ["raeuspern", 8, 1]] },
  carve: { clips: [["schnitzen_start", 3, 1], ["schnitzen_loop", 6, 5], ["schnitzen_end", 4, 1], ["warten", 15, 1]], face: "front" },
  knit: { clips: [["stricken_start", 3, 1], ["stricken_loop", 8, 5], ["stricken_end", 4, 1], ["raeuspern", 8, 1]], face: "front" },
  handstand: { clips: [["handstand_start", 9, 1], ["handstand_loop", 2, 5], ["handstand_end", 8, 1], ["warten", 15, 1]] },
  smokepipe: { clips: [["pfeife_rauchen_start", 5, 1], ["pfeife_rauchen_loop", 10, 5], ["pfeife_rauchen_end", 3, 1], ["raeuspern", 8, 1]], face: "front" },
  teeter: { clips: [["verlegen", 11, 1], ["kopf_kratzen", 17, 1], ["naseabstreifen", 8, 1]] },
  scratch: { clips: [["kratzen", 13, 1], ["wippen", 5, 1], ["aufatmen", 13, 1]] },
  jumpbend: { clips: [["hopsen_b", 17, 1], ["kniebeuge", 13, 1], ["blicken_rechts_links", 9, 1]] },
  impatient: { clips: [["zuhoeren_a_start", 4, 1], ["zuhoeren_a_loop", 5, 5], ["zuhoeren_a_end", 4, 1], ["zuhoeren_b_start", 4, 1], ["zuhoeren_b_loop", 5, 5], ["zuhoeren_b_end", 4, 1], ["ungeduldig", 19, 1]] },
};
export const PRODFILL: Partial<Record<BuildingKind, FillAct[]>> = {
  Feuerstelle: ["warmbutt", "sniffatfood", "jumpfire"],
  Hauklotz: ["cleanfloor", "pullup", "lean"],
  Steinmetz: ["lean", "vaultover", "cleanfloor"],
  Farm: ["sitfence"],
};
export const FILL_DEFAULT: FillAct[] = ["standsleep", "stretch", "carve", "knit", "handstand", "smokepipe", "teeter", "scratch", "jumpbend", "impatient"];
/**
 * The workshops' dummies from their middle (tiles across, and toward the camera; produktionsstaetten.3db link points,
 * their z turned as the view turns the models: the hauklotz's work dummy 2, where a gnome works it turned to its back,
 * lies in front of it), the farm's fence spot.
 */
/** How high a workshop's bench dummies lie (tiles; the same links' height): the piece being worked lies there. */
export const BENCH_Y: Partial<Record<BuildingKind, number>> = { Hauklotz: 0.56, Steinmetz: 0.57, Schreinerei: 0.42, Feuerstelle: 0, Brauerei: 0 };
/** A later workshop's link points that lie above the floor: how high (tiles), by link (tech.ts height). */
export const LINK_Y: Partial<Record<BuildingKind, Record<number, number>>> = tech((t) => t.height);
export const DUMMY: Partial<Record<BuildingKind, Record<number, [number, number]>>> = {
  Feuerstelle: { 0: [-0.95, 0.02], 1: [-0.69, 0.62], 2: [-0.02, 0.77], 3: [0.57, 0.53], 6: [0, -1.21] },
  // (0, 3 and 4 the bench's sides, 8 and 9 on it: produktionsstaetten.3db's links, read 2026-11-17.)
  Hauklotz: { 0: [-0.97, -0.09], 1: [-0.63, 0.53], 2: [0, 0.81], 3: [0.7, 0.48], 4: [0.88, -0.08], 5: [1.65, 0.51], 6: [1.7, -0.34], 8: [0, 0] },
  Steinmetz: { 0: [-1.03, 0.04], 1: [-0.74, 0.66], 2: [0, 0.84], 3: [0.8, 0.56], 4: [0.97, -0.01], 5: [-0.7, 1.29], 7: [1.65, -0.11], 8: [0.12, 0], 9: [-0.06, 0] },
  // farm.tcl sows at work dummy 3 (inside the fence, on the bed) and goes back to 0 (produktionsstaetten.3db's links,
  // read 2026-11-21: the owner 2026-11-19 21:49 "seeding anim should be inside the farm"); -1 our fence spot.
  Farm: { [-1]: [-1.5, 0], 0: [-0.55, 1.95], 3: [-1.41, -0.54] },
  // schreinerei.tcl works at dummies 0..4 (the product at 2), brauerei.tcl at 0..4, 6 and 13 (the product at 1).
  // (22 on its bench, where the stem is sawn: produktionsstaetten.3db's link, read 11-17.)
  Schreinerei: { 0: [-0.76, 0.74], 1: [0, -0.82], 2: [0.01, 0.8], 3: [-1.0, 0.01], 4: [1.08, -0.01], 22: [-0.34, 0.18] },
  // mittelalterkueche.tcl: the cook at the stove at dummy 3, tastes at 4, the dishes at 2, a fireplace's box at 21.
  Mittelalterkueche: { 0: [-0.12, 0.62], 2: [1.5, 0.26], 3: [-0.26, -0.94], 4: [1.28, -0.86], 21: [0.67, 0.4] },
  // moebeltischlerei.tcl: the empty box at dummy 5, the machine at 2, the product at 3.
  Tischlerei: { 2: [-0.02, 1.45], 3: [0.57, 2.04], 5: [2.27, -0.02] },
  // schmiede.tcl: the water bath at dummy 1, the fire at 3, the anvil's front (and the product) at 6.
  Schmiede: { 1: [-1.07, 0.02], 2: [2.11, 0.8], 3: [0.89, 0], 6: [-0.02, 0.8] },
  // schmelze.tcl: the machine's kick at dummy 0, the ore worked at 2, the product at 3, the fire fed at 4, the box at 5.
  Schmelze: { 0: [-0.95, 1.04], 2: [1.1, 0.91], 3: [1.31, 1.76], 4: [2.06, 0.07], 5: [2.75, 0.3] },
  // laufrad.tcl feeds the wheel at dummy 2 (prod_go_near_workdummy 2).
  Laufrad: { 0: [-1.23, 0.02], 2: [0.17, 1.31] },
  // waffenschmiede.tcl: the wood worked at dummy 1, the fire and the machine (and the product) at 2, the empty box at 4.
  Waffenschmiede: { 0: [-0.68, 1.32], 1: [0.69, 0.77], 2: [0.02, 0.82], 4: [-2.43, 1.16] },
  // dampfhammer.tcl: the cooling tub at dummy 0, the anvil under the hammer at 1, the empty box near 3, the product
  // at 6, the fire at 9.
  Dampfhammer: { 0: [-2.2, 0.39], 1: [-1.18, 0.99], 3: [-3.27, 1.85], 6: [-0.41, 2.01], 9: [1.62, 1.51] },
  // hochofen.tcl: the tub's rope at dummy 0, the door's button (and the product) at 1, the machine's kick at 2.
  Hochofen: { 0: [-2.76, 1.09], 1: [-0.89, 1.34], 2: [1.12, 1.35] },
  // dampfmaschine.tcl prod_actions_Kohle: the fire door at dummy 0.
  Dampfmaschine: { 0: [-1.74, 1.45] },
  // The sunken ship's pump (titanic_pumpe, metalltech.3db: its one work place, link 0).
  TitanicPumpe: { 0: [-2.37, 2.42] },
  // wachhaus.tcl stands its guard at dummies 0 and 1 by turns.
  Wachhaus: { 0: [0.67, 1.84], 1: [-0.46, 1.84] },
  // bar.tcl: the keeper behind the counter at dummy 0 (freizeit.3db bar's link points).
  Bar: { 0: [-0.16, 1.45] },
  Brauerei: { 0: [-0.75, 0.11], 1: [0, 0.67], 2: [0.91, -0.5], 3: [-1.09, -0.49], 4: [0.64, 0.79], 6: [-1.14, 0.8], 13: [0.67, 0.08] },
  ...tech((t) => t.dummy),
};
/**
 * Where an inventor stands, in front of the workshop (z_work_common.tcl: `walk_dummy $current_workplace` the class's
 * prod_get_invention_dummy, dummy 2 when it has none, then prod_turnleft and the invent_* clips there).
 */
export const INVENT_DUMMY: Partial<Record<BuildingKind, number>> = {
  Dampfhammer: 1, Farm: 3, Schreinerei: 2, Schmiede: 6, Waffenschmiede: 2, Brauerei: 1, Mittelalterkueche: 0,
};
/** The dummy a workshop's product is made at (prod_goworkdummy before prod_createproduct_rndrot): 2 unless said here. */
export const PRODUCT_DUMMY: Partial<Record<BuildingKind, number>> = {
  Industriekueche: 19, Brauerei: 1, Tischlerei: 3, Schmelze: 3, Schmiede: 6, Dampfhammer: 6, Hochofen: 1,
  // The crystal world's: kristallschmiede.tcl at 1, waffenfabrik.tcl at 3, labor.tcl (prod_putdown) and
  // luxuskueche.tcl at 0.
  Kristallschmiede: 1, Waffenfabrik: 3, Labor: 0, Luxuskueche: 0,
};
/**
 * Setting a box up step by step (z_work_common.tcl prod_buildup_rep, genericprod.tcl get_buildupanim): step 0 digs at
 * the opened box (digdownstone); step k at the building's link point build_dummys[k-1] (x across, height, toward the
 * camera, from its middle; produktionsstaetten.3db / zelt_a's first frame), turned its link's y + pi (set_roty), playing
 * buidup_anis[k-1] (z_anims.tcl: unten_rechtsholz = aufbauen_rechts_u_holz...). Zelt: zelt.tcl, Hauklotz:
 * hauklotz.tcl, Steinmetz: steinmetz.tcl.
 */
export const BUILD_UP: Partial<Record<BuildingKind, [clip: string, x: number, y: number, z: number, rot: number][]>> = {
  // The elevator's drive (transport.tcl Aufzug: build_dummys 16 17 18 19, buidup_anis unten_rechtsholz oben_linksholz
  // oben_rechtsholz oben_rechtsholz), from the drive over the shaft's head.
  Aufzug: [
    ["aufbauen_rechts_u_holz", 0.175, 0.126, 0.925, 0],
    ["aufbauen_links_o_holz", -0.78, 0.744, 1.359, 0],
    ["aufbauen_rechts_o_holz", 0.761, 1.282, 1.359, 0],
    ["aufbauen_rechts_o_holz", -0.124, 0.09, 1.359, 0],
  ],
  // feuerstelle.tcl: build_dummys 16 16 17, buidup_anis unten_rechtsstein unten_rechtsholz unten_linksholz. The
  // fireplace's model has no links 16 and 17 (get_linkpos gives its middle, in the fire); we stand the builder at the
  // front of the ring instead, left of the middle working right, then right of it working left.
  Feuerstelle: [
    ["aufbauen_rechts_u_stein", -0.45, 0, 0.75, 0],
    ["aufbauen_rechts_u_holz", -0.45, 0, 0.75, 0],
    ["aufbauen_links_u_holz", 0.45, 0, 0.75, 0],
  ],
  Zelt: [
    ["aufbauen_rechts_u_holz", 0.571, 0, 1.19, -0.785],
    ["aufbauen_rechts_o_holz", 0.141, 1.804, 0.899, -0.208],
    ["aufbauen_links_u_holz", -1.302, 0, 1.19, -5.777],
  ],
  Hauklotz: [
    ["aufbauen_rechts_u_holz", 1.095, 0, 0.909, 0],
    ["aufbauen_rechts_u_holz", 1.095, 0, -0.614, 0],
    ["aufbauen_links_u_holz", -1.177, 0, -0.562, 0],
    ["aufbauen_rechts_u_holz", -0.048, 0, 0.598, 0],
    ["aufbauen_links_o_holz", -1.27, 1.804, -0.79, 0],
    ["aufbauen_rechts_o_holz", 1.095, 1.886, -0.944, 0],
    ["aufbauen_links_o_holz", -1.201, 1.675, 1.249, 0],
    ["aufbauen_rechts_o_holz", 0.421, 1.81, 1.41, 0],
  ],
  Steinmetz: [
    ["aufbauen_rechts_u_stein", 0.28, 0, 0.564, 0],
    ["aufbauen_links_u_stein", 1.429, 0, 1.615, 0],
    ["aufbauen_links_u_stein", -1.239, 0, -0.64, 0],
    ["aufbauen_rechts_u_stein", -1.184, 0, 1.656, -5.829],
    ["aufbauen_rechts_o_holz", 1.055, 1.979, -0.876, 0],
    ["aufbauen_rechts_o_stein", 1.073, 1.488, 1.615, 0],
    ["aufbauen_links_o_holz", -1.696, 1.258, 1.107, -0.881],
    ["aufbauen_rechts_o_holz", 0.309, 1.755, 1.615, 0],
  ],
  // schreinerei.tcl build_dummys 12..19, brauerei.tcl 12..18.
  Schreinerei: [
    ["aufbauen_rechts_u_holz", 1.24, 0, 1.639, 0],
    ["aufbauen_links_u_holz", 0.535, 0, -0.823, 0],
    ["aufbauen_rechts_u_holz", -0.459, 0, 0.735, 0],
    ["aufbauen_rechts_u_holz", 1.166, 0, -0.835, 0],
    ["aufbauen_links_o_holz", 1.22, 1.569, 0.508, 0],
    ["aufbauen_rechts_o_holz", -1.216, 1.785, 0.134, 0],
    ["aufbauen_links_o_holz", -1.238, 1.601, 0.925, 0],
    ["aufbauen_rechts_o_holz", 0.474, 1.724, 1.639, 0],
  ],
  // schmiede.tcl build_dummys 12..19, buidup_anis unten_rechtsholz unten_linksholz unten_linksholz unten_rechtsholz
  // oben_rechtsholz unten_rechtsholz oben_linksholz oben_rechtsholz.
  Schmiede: [
    ["aufbauen_rechts_u_holz", 0.986, -0.006, -0.723, 0],
    ["aufbauen_links_u_holz", 1.169, -0.006, 1.657, 0],
    ["aufbauen_links_u_holz", -1.204, -0.006, -0.764, 0],
    ["aufbauen_rechts_u_holz", -1.471, -0.006, 0.109, -5.524],
    ["aufbauen_rechts_o_holz", -0.994, 0.868, 1.505, 0],
    ["aufbauen_rechts_u_holz", -0.338, 1.504, 1.252, -1.641],
    ["aufbauen_links_o_holz", 0.566, 2.458, 0.869, -4.851],
    ["aufbauen_rechts_o_holz", -1.411, 1.855, 1.189, -1.258],
  ],
  // schmelze.tcl build_dummys 12..18, buidup_anis unten_rechtsstein x2, unten_linksstein, oben_rechtsholz x2,
  // oben_linksholz x2.
  Schmelze: [
    ["aufbauen_rechts_u_stein", 1.584, -0.006, 0.665, -5.603],
    ["aufbauen_rechts_u_stein", 0.58, -0.006, 1.511, 0],
    ["aufbauen_links_u_stein", -1.663, -0.006, 0.058, -1.545],
    ["aufbauen_rechts_o_holz", -2.516, 1.083, 0.179, 0],
    ["aufbauen_rechts_o_holz", 0.064, 1.803, 0.784, -0.594],
    ["aufbauen_links_o_holz", 1.72, 2.511, 0.078, -5.366],
    ["aufbauen_links_o_holz", -1.7, 2.111, 0.743, 0],
  ],
  // moebeltischlerei.tcl build_dummys 16 17 18 19 19 20 20 21 22 22.
  Tischlerei: [
    ["aufbauen_links_u_holz", -2.021, 0.01, -0.888, 0],
    ["aufbauen_links_o_holz", -1.724, 1.754, 1.853, 0],
    ["aufbauen_rechts_o_holz", 2.021, 2.111, 1.924, 0],
    ["aufbauen_rechts_u_holz", 0.573, 0.01, -0.401, 0],
    ["aufbauen_links_u_holz", 0.573, 0.01, -0.401, 0],
    ["aufbauen_links_u_holz", 0.764, 0.01, 0.789, 0],
    ["aufbauen_rechts_u_holz", 0.764, 0.01, 0.789, 0],
    ["aufbauen_links_o_holz", -1.276, 1.009, 0.585, 0],
    ["aufbauen_rechts_u_holz", 0.074, 3.205, 1.004, 0],
    ["aufbauen_rechts_u_holz", 0.074, 3.205, 1.004, 0],
  ],
  // mittelalterkueche.tcl build_dummys 16..22, buidup_anis unten_linksstein unten_rechtsholz oben_rechtsholz
  // oben_rechtsholz oben_linksholz unten_rechtsholz oben_rechtsholz.
  Mittelalterkueche: [
    ["aufbauen_links_u_stein", -1.389, 0, -1.035, -4.712],
    ["aufbauen_rechts_u_holz", 1.808, 0, -1.095, -4.712],
    ["aufbauen_rechts_o_holz", 1.887, 1.429, 1.2, -4.712],
    ["aufbauen_rechts_o_holz", -1.335, 1.59, 1.445, -4.712],
    ["aufbauen_links_o_holz", -0.763, 3.172, 0.489, -4.621],
    ["aufbauen_rechts_u_holz", 0.67, 0, 0.398, -4.712],
    ["aufbauen_rechts_o_holz", 0.766, 3.681, 0.539, -4.712],
  ],
  // Mittelalterwohnzimmer.tcl build_dummys 16..23, buidup_anis unten_rechts oben_links oben_rechts oben_rechts
  // oben_rechts unten_rechts unten_links unten_links.
  Mittelalterwohnzimmer: [
    ["aufbauen_rechts_unten", 1.404, 0.079, -0.8, -5.498],
    ["aufbauen_links_oben", -0.948, 0.993, -1.292, -4.712],
    ["aufbauen_rechts_oben", -1.314, 1.576, 1.231, -4.712],
    ["aufbauen_rechts_oben", 0.782, 1.866, 1.319, -4.712],
    ["aufbauen_rechts_oben", 1.399, 3.374, 0.229, -4.451],
    ["aufbauen_rechts_unten", -1.945, 0.079, 0.424, -4.302],
    ["aufbauen_links_unten", -0.427, 0.079, 0.531, -4.712],
    ["aufbauen_links_unten", 2.781, 0.035, -0.375, -4.712],
  ],
  // Mittelalterbad.tcl build_dummys 16..22, buidup_anis unten_rechts unten_rechts unten_links unten_rechts
  // unten_rechts oben_links oben_rechts.
  Mittelalterbad: [
    ["aufbauen_rechts_unten", -0.63, 0.004, 1.12, -4.712],
    ["aufbauen_rechts_unten", 0.986, 0.004, 1.12, -4.712],
    ["aufbauen_links_unten", 0.666, 0.001, -0.527, -5.672],
    ["aufbauen_rechts_unten", -0.805, 0.025, -0.51, -4.712],
    ["aufbauen_rechts_unten", 0.083, 0.004, 0.086, -4.712],
    ["aufbauen_links_oben", 1.134, 2.756, 0.509, -3.117],
    ["aufbauen_rechts_oben", -1.234, 2.59, 0.644, -0.175],
  ],
  // Mittelalterschlafzimmer.tcl build_dummys 16..22, buidup_anis unten_links unten_links oben_rechts oben_rechts
  // oben_links unten_rechts unten_rechts (the plain ones, not the wood's).
  Mittelalterschlafzimmer: [
    ["aufbauen_links_unten", 1.143, 0.079, -1.066, -5.515],
    ["aufbauen_links_unten", -1.226, 0.076, -1.009, -4.014],
    ["aufbauen_rechts_oben", -0.001, 2.393, 0.184, -4.539],
    ["aufbauen_rechts_oben", 0.245, 2.496, 0.811, -4.712],
    ["aufbauen_links_oben", -1.526, 0.906, 1.245, -4.712],
    ["aufbauen_rechts_unten", -0.527, 0.077, -0.701, -4.712],
    ["aufbauen_rechts_unten", 0.49, 0.079, 0.794, -4.983],
  ],
  // waffenschmiede.tcl build_dummys 16..22, buidup_anis unten_rechtsholz unten_linksholz oben_rechtsmetall
  // oben_rechtsmetall oben_rechtsmetall unten_rechtsmetall unten_linksmetall.
  Waffenschmiede: [
    ["aufbauen_rechts_u_holz", 2.794, -0.006, -0.464, 0],
    ["aufbauen_links_u_holz", -2.43, -0.006, -0.671, 0],
    ["aufbauen_rechts_o_metall", 0.395, 1.998, 1.601, -0.064],
    ["aufbauen_rechts_o_metall", 1.003, 2.946, 0.013, -1.315],
    ["aufbauen_rechts_o_metall", -1.233, 2.434, 0.599, 0],
    ["aufbauen_rechts_u_metall", 2.553, -0.006, 0.54, 0],
    ["aufbauen_links_u_metall", -2.576, -0.006, 0.568, 0],
  ],
  // dampfhammer.tcl build_dummys 12..18 (of its build stills: the standing model numbers its links anew),
  // buidup_anis unten_rechtsstein unten_linksstein oben_rechtsmetall unten_rechtsstein oben_rechtsmetall
  // oben_linksholz oben_linksholz.
  Dampfhammer: [
    ["aufbauen_rechts_u_stein", 2.728, 0.028, 1.816, 0],
    ["aufbauen_links_u_stein", -1.37, 0.028, 0.7, 0],
    ["aufbauen_rechts_o_metall", 0.396, 1.496, 1.958, 0],
    ["aufbauen_rechts_u_stein", -3.266, 0.028, 0.936, 0],
    ["aufbauen_rechts_o_metall", -0.029, 2.671, 1.458, -4.512],
    ["aufbauen_links_o_holz", -2.181, 2.809, 0.481, -1.056],
    ["aufbauen_links_o_holz", -2.283, 1.764, 2.515, 0],
  ],
  // hochofen.tcl build_dummys 16..23, buidup_anis oben_rechtsstein oben_rechtsmetall unten_linksmetall
  // oben_linksmetall unten_rechtsmetall unten_linksmetall oben_rechtsmetall unten_linksstein (a ninth is listed).
  Hochofen: [
    ["aufbauen_rechts_o_stein", -0.763, 1.066, 1.058, 0],
    ["aufbauen_rechts_o_metall", -1.834, 0.908, 1.49, 0],
    ["aufbauen_links_u_metall", -3.964, -0.006, 1.715, 0],
    ["aufbauen_links_o_metall", -2.973, 2.309, 1.415, 0],
    ["aufbauen_rechts_u_metall", 1.74, -0.006, 0.99, -1.484],
    ["aufbauen_links_u_metall", 0.043, -0.006, 1.763, 0],
    ["aufbauen_rechts_o_metall", 1.123, 2.363, 1.348, 0],
    ["aufbauen_links_u_stein", -3.138, -0.006, 0.863, 0],
  ],
  // dampfmaschine.tcl build_dummys 14..22, buidup_anis unten_linksmetall unten_rechtsmetall unten_rechtsmetall
  // oben_rechtsmetall oben_linksmetall unten_rechtsstein unten_rechtsholz oben_rechtsstein oben_linksstein.
  Dampfmaschine: [
    ["aufbauen_links_u_metall", -2.469, -0.006, -0.903, 0],
    ["aufbauen_rechts_u_metall", 1.943, -0.006, -0.916, 0],
    ["aufbauen_rechts_u_metall", 0.141, -0.006, 1.229, 0],
    ["aufbauen_rechts_o_metall", -0.888, 1.138, 1.093, 0],
    ["aufbauen_links_o_metall", -1.059, 4.145, -0.326, 0],
    ["aufbauen_rechts_u_stein", -3.031, -0.006, 1.466, -1.501],
    ["aufbauen_rechts_u_holz", 1.795, -0.006, 2.164, 0],
    ["aufbauen_rechts_o_stein", 1.795, 2.383, 2.621, 0],
    ["aufbauen_links_o_stein", -2.279, 2.383, 2.621, 0],
  ],
  // laufrad.tcl build_dummys 12..16, buidup_anis unten_rechtsholz unten_linksholz unten_linksholz oben_rechtsholz oben_linksholz.
  Laufrad: [
    ["aufbauen_rechts_u_holz", 0.989, 0, 0.198, -4.747],
    ["aufbauen_links_u_holz", -0.143, 0.16, -0.245, 0],
    ["aufbauen_links_u_holz", -0.338, 0, 0.886, 0],
    ["aufbauen_rechts_o_holz", 0.334, 0.753, 0.43, 0],
    ["aufbauen_links_o_holz", -0.156, 0.888, 0.65, 0],
  ],
  // wachhaus.tcl build_dummys 16 17 18, buidup_anis unten_linksholz unten_rechtsholz oben_rechtsholz.
  Wachhaus: [
    ["aufbauen_links_u_holz", 0.671, 0, 0.61, -0.75],
    ["aufbauen_rechts_u_holz", -0.465, 0, 1.48, 0],
    ["aufbauen_rechts_o_holz", 0.03, 1.65, 1.37, 0],
  ],
  // bar.tcl build_dummys 24..29, buildup_anis unten_rechtsholz oben_rechtsholz oben_linksholz unten_rechtsholz x 3.
  Bar: [
    ["aufbauen_rechts_u_holz", 0.378, 0.53, 0.601, 0],
    ["aufbauen_rechts_o_holz", 0.696, 3.401, 1.479, 0],
    ["aufbauen_links_o_holz", -0.63, 1.46, 0.389, 0],
    ["aufbauen_rechts_u_holz", 0.311, 0.365, 2.627, 0],
    ["aufbauen_rechts_u_holz", -2.355, 0.62, 1.655, 0],
    ["aufbauen_rechts_u_holz", 2.632, 0.615, 1.41, 0],
  ],
  Brauerei: [
    ["aufbauen_links_u_holz", -0.55, 0, -0.907, 0],
    ["aufbauen_rechts_u_holz", 0.671, 0, 0.077, -5.62],
    ["aufbauen_rechts_u_holz", 1.195, 0, 0.65, 0],
    ["aufbauen_rechts_o_holz", -1.034, 1.436, 0.801, 0],
    ["aufbauen_links_o_holz", -1.465, 1.91, -0.886, -1.275],
    ["aufbauen_rechts_o_holz", -2.766, 2.147, -0.856, 0],
    ["aufbauen_rechts_u_holz", -3.248, 0, -0.718, -0.672],
  ],
  ...tech((t) => t.buildUp),
};
/** The fillers' pace: idle thinks before one (idletimeout > 10 s) and the chance a think (a chance in four a second). */
export const FILL = { idle: 20, chance: 1 - Math.sqrt(0.75) };
export const fillTicks = (act: FillAct) => FILLS[act].clips.reduce((n, [, f, k]) => n + f * k, 0);
/** The clip of a filler `t` ticks into it. */
export function fillClip(act: FillAct, t: number): string {
  for (const [clip, f, k] of FILLS[act].clips) {
    if (t < f * k) return clip;
    t -= f * k;
  }
  return FILLS[act].clips[FILLS[act].clips.length - 1][0];
}

/**
 * How well a gnome works a thing (genericprod.tcl prod_getgnomeexper): each experience the thing asks for
 * (techtreetunes.tcl tttinfluence_*) up to its mark, averaged, × 0.7, and its mood × 0.3; the work's loops go from the
 * most at 0 to the fewest at 1 (prod_anim_loop_expinfl).
 */
export const INFLUENCE: Record<string, Partial<Record<Skill, number>>> = {
  // techtreetunes.tcl tttinfluence_Barbetrieb {exp_Service 0.7}.
  Barbetrieb: { Service: 0.7 },
  Grillpilz: { Nahrung: 0.2 },
  Grillhamster: { Nahrung: 0.2 },
  Hamster: { Nahrung: 0.5 },
  Pilz: { Nahrung: 0.5, Transport: 0.5 },
  Raupe: { Nahrung: 0.5 },
  Keule: { Stein: 0.3 },
  Steinschleuder: { Stein: 0.2 },
  Plattmachfalle: { Stein: 0.3 },
  // tttinfluence_SteinfalleMedusa {{exp_Stein 0.4}}.
  SteinfalleMedusa: { Stein: 0.4 },
  Grenzstein: { Stein: 0.2 },
  Grabstein: { Stein: 0.3 },
  Feuerstelle: { Holz: 0.5, Nahrung: 0.5, Stein: 0.5 },
  Zelt: { Holz: 0.2 },
  Hauklotz: { Holz: 0.2 },
  Steinmetz: { Holz: 0.1, Stein: 0.2 },
  Farm: { Holz: 0.3, Nahrung: 0.1 },
  Lager: { Holz: 0.3 },
  Leiter: { Holz: 0.2 },
  Schreinerei: { Holz: 0.4 },
  Holzkiepe: { Holz: 0.2 },
  // tttinfluence_Reithamster {exp_Holz 0.3}.
  Reithamster: { Holz: 0.3 },
  Holztuer: { Holz: 0.2 },
  Metalltuer: { Metall: 0.3 },
  // tttinfluence_Aufzug {exp_Holz 0.3}.
  Aufzug: { Holz: 0.3 },
  Brauerei: { Holz: 0.2, Nahrung: 0.3 },
  // tttinfluence_Bar {{exp_Holz 0.4} {exp_Nahrung 0.2}}.
  Bar: { Holz: 0.4, Nahrung: 0.2 },
  Wachhaus: { Holz: 0.4 },
  Laufrad: { Holz: 0.3 },
  Dampfmaschine: { Metall: 0.3 },
  Dampfhammer: { Metall: 0.3 },
  // tttinfluence_Waffenschmiede {exp_Metall 0.2}, _Schwert 0.4, _Metallschild 0.3.
  Waffenschmiede: { Metall: 0.2 },
  Schwert: { Metall: 0.4 },
  Metallschild: { Metall: 0.3 },
  // tttinfluence_PfeilUndBogen {{exp_Holz 0.1} {exp_Metall 0.1}}.
  PfeilUndBogen: { Holz: 0.1, Metall: 0.1 },
  Hochofen: { Metall: 0.3 },
  Tischlerei: { Holz: 0.5 },
  // tttinfluence_Schmelze {exp_Stein 0.3} {exp_Metall 0.1}; tttinfluence_Eisen {exp_Metall 0.2}.
  Schmelze: { Stein: 0.3, Metall: 0.1 },
  // tttinfluence_Schmiede {exp_Stein 0.4} {exp_Metall 0.1}; _Leiter_Metall {exp_Metall 0.2}.
  Schmiede: { Stein: 0.4, Metall: 0.1 },
  Leiter_Metall: { Metall: 0.2 },
  // tttinfluence_Leiter_Kristall, tttinfluence of the luxury kitchen's dishes (food 0.5 each).
  Leiter_Kristall: { Stein: 0.4 },
  Raupensuppe___: { Nahrung: 0.5 }, Pilzbrot___: { Nahrung: 0.5 }, Raupenschleimkuchen___: { Nahrung: 0.5 }, Gourmetsuppe___: { Nahrung: 0.5 }, Hamstershake___: { Nahrung: 0.5 },
  // tttinfluence_Schild {exp_Metall 0.2}; _Streitaxt {exp_Metall 0.3}.
  Schild: { Metall: 0.2 },
  Streitaxt: { Metall: 0.3 },
  Eisen: { Metall: 0.2 },
  // tttinfluence_Eisen_ {{exp_Metall 0.3}}, tttinfluence_Gold {{exp_Metall 0.35}}.
  Eisen_: { Metall: 0.3 },
  Gold: { Metall: 0.35 },
  Mittelalterschlafzimmer: { Holz: 0.3 },
  Mittelalterkueche: { Holz: 0.4 },
  Mittelalterwohnzimmer: { Holz: 0.3 },
  Mittelalterbad: { Holz: 0.3 },
  Grillpilz_: { Nahrung: 0.3 },
  Grillhamster_: { Nahrung: 0.3 },
  Raupensuppe_: { Nahrung: 0.3 },
  // tttinfluence of the industrial kitchen's dishes: food 0.4 each.
  Grillpilz__: { Nahrung: 0.4 }, Grillhamster__: { Nahrung: 0.4 }, Raupensuppe__: { Nahrung: 0.4 }, Pilzbrot__: { Nahrung: 0.4 }, Raupenschleimkuchen__: { Nahrung: 0.4 },
  Bier: { Nahrung: 0.3 },
  Kleiner_Heiltrank: { Nahrung: 0.3 },
  // tttinfluence_Wiederbelebung {{exp_Energie 0.1} {exp_Service 0.1}}.
  Wiederbelebung: { Energie: 0.1, Service: 0.1 },
  ...tech((t) => t.influence), ...techItems((t) => t.influence),
};

// ---- moving ----------------------------------------------------------------------------------------------

/**
 * Ticks per tile: walking on a floor, climbing a wall or shaft, falling. Walking and climbing go at the speed of the
 * gnome's own clips (the engine moves by each clip's root motion × 0.25 a tick, Diggles-Unity
 * ORIGINAL_PATHFINDING_RE.md §4.2, re_parts/walkfloor.md; GNOME_BEHAVIOR_COMPLETE_RE.md: wall climb 0.4155 wu/s):
 * a walk 0.81 tiles a second (12 ticks: gehen_loop), a climb 0.42 (24: kletter_hoch_loop); running (the run animset:
 * laufen_schnell_loop 6, kletter_hoch_schnell 13). A tile is one world unit.
 * The walk as the engine's floor mover runs it (Diggles-Unity EntityActions.cs MetaWalkAction, from the engine,
 * The engine): a walk breaks into a run after `promote` ticks in stride (speedtype 0's 0x14), unless the
 * gnome is tired (alertness under `tired`: the tired walk forbids running, z_dignwalk.tcl walk_action) or carries a
 * box; fleeing and an order given again run at once (speedtype 2, event_repeat). A heading off by π/4 or more stops it
 * to turn on the spot first, by the turn clip's own rotation a tick: a quarter turn (drehen_links/rechts, 30°) in
 * `quarter` ticks, a half (drehen_ganz, 45°) in `half`. On strike it walks with its sign (ANIMSET_WALKSTRIKE:
 * gehen_streiken_loop, |vecA| 11.8: `strike` ticks a tile), never running.
 */
export const MOVE = { walk: 12, box: 16, climb: 24, run: 6, climbRun: 13, fall: 2, swim: 14, promote: 20, tired: 0.5, quarter: 3, half: 4, strike: 17 };

// ---- barrels -------------------------------------------------------------------------------------------

/** Treasure barrels (misc_items.tcl Schatztonne): ticks of the kick (z_procs.tcl open_box: one `play_anim kickb`,
 * mann.treten_b, ten frames at ten a second, then release_content), between two things coming out (0.2 s), and from
 * the last until it is gone (5 s). */
/**
 * A gnome's age (z_procs.tcl calc_age, z_events.tcl evt_zwerg_attribupdate_proc "Altersschwaeche", z_methods.tcl init),
 * in days of 1800 s: the colony's first five begin 7, 6, 4, 3 and 1 days old, any other 1200 s; past 22 days its hair
 * greys (a woman's by her colour, a man's white: `hair`), it tires a little faster and hungers a little less; 300 s
 * before its 24th day the colony is told it is very old; past 24 days it loses a hundredth of its life a second.
 * Clean work keeps it young, dirty work ages it (z_spare_main.tcl: every ten seconds its birth moves by
 * (min(dirt, 0.1) - 0.05) x -10 s).
 */
export const AGE = {
  day: 1800 * TICKS_PER_S,
  first: [7, 6, 4, 3, 1],
  other: 1200 * TICKS_PER_S,
  grey: 22,
  white: 23,
  dies: 24,
  warn: 300 * TICKS_PER_S,
  alertness: 0.0001,
  nutrition: 0.0001,
  hurt: 0.01,
  hair: [15, 6, 14, 16, 16, 6, 6, 16, 16, 15, 14, 16, 14, 6],
};
/**
 * A gnome brought back at the temple (z_methods.tcl ressurection, z_work_prod.tcl prod_ressurection): 900 s younger
 * than it died, its name, gender, working time, experience and how far it could learn kept, and barely alive:
 * nutrition 0.25, alertness 0.1, mood 0.1, life 0.1.
 */
export const REVIVE = { younger: 900 * TICKS_PER_S, nutrition: 0.25, alertness: 0.1, mood: 0.1, hp: 0.1 };
/**
 * Boulders (rohstoffe.tcl Steinbrocken, items/calls/brocken.tcl; z_procs.tcl mine / mine_rep). A boulder holds 30
 * stones (`content`) unless the level's editor says otherwise (the start's holds 8). A click with gnomes selected
 * mines it (eventgen.tcl: `*brocken` gives evt_task_mine, the pickaxe pointer): `mine $item 30`, as many stones as the
 * order asks or the boulder has; the colony's own work asks for 3 (evt_autoprod_mine_new). The gnome takes its pickaxe
 * and the stone cap, walks up to 0.7 of it (walk_near_item), and each stone is one swing of mann.buddeln_unten_stein
 * for 1.2 × int((0.5 - min(exp_Stein, 0.4)) × 11) seconds: 6 s for a fresh gnome, 1.2 s from 0.4 up. The stone lands
 * within 0.6 of the gnome and gives it exp_Stein 0.002 (add_expattrib); after one in ten it catches its breath
 * (play_anim tired). The boulder shrinks through ten looks (setanim: stein_00.standard's frames by content) and is
 * gone with its last stone; the gnome then goes on at another within 10 if its order has stones left.
 */
export const BOULDER = { content: 30, order: 30, auto: 3, reach: 0.7, near: 10, drop: 0.6, gain: 0.002, tired: 0.1, tiredTicks: 20, next: 10 };
/**
 * The other boulders (rohstoffe.tcl Kohlebrocken, Eisenerzbrocken, Golderzbrocken, Kristallerzbrocken: the same
 * brocken.tcl): what a swing knocks out (the class without "brocken"), the experience it gives (expincr) and the skill
 * that speeds the swing (mine_rep: exp_Metall for iron and gold ore, exp_Stein for the rest).
 */
export const BOULDERS = {
  Stein: { gain: ["Stein", 0.002], swing: "Stein" },
  Kohle: { gain: ["Energie", 0.002], swing: "Stein" },
  Eisenerz: { gain: ["Metall", 0.003], swing: "Metall" },
  Golderz: { gain: ["Metall", 0.004], swing: "Metall" },
  Kristallerz: { gain: ["Stein", 0.002], swing: "Stein" },
} as const satisfies Record<string, { gain: readonly [Skill, number]; swing: Skill }>;
export type BoulderKind = keyof typeof BOULDERS;
/**
 * What a dug tile leaves, when it leaves something (z_dignwalk.tcl :333-365: the campaign's zone by the story's
 * events, then one roll against the zone's mix): stone alone in the jungle; past the gate 0.7 stone, 0.2 iron ore, 0.1
 * coal; with the ship's pump running 0.5 stone, 0.16 iron ore, 0.28 coal, the rest gold ore; past the sulphur bridge
 * 0.3 stone, 0.15 iron ore, 0.25 coal, 0.1 gold ore, the rest crystal ore.
 */
export const DIG_FINDS: { after: string | null; mix: [number, ItemKind][] }[] = [
  { after: null, mix: [[1.1, "Stein"]] },
  { after: "Uebergang_Urw_Met", mix: [[0.7, "Stein"], [0.9, "Eisenerz"], [1.1, "Kohle"]] },
  { after: "Titanic_Pumpe_aktiviert", mix: [[0.5, "Stein"], [0.66, "Eisenerz"], [0.94, "Kohle"], [1.1, "Golderz"]] },
  { after: "Uebergang_Met_Kris", mix: [[0.3, "Stein"], [0.45, "Eisenerz"], [0.7, "Kohle"], [0.8, "Golderz"], [1.1, "Kristallerz"]] },
];
/** Ticks one stone takes a gnome of this stone skill (mine_rep's `action this wait`). */
export const boulderSwing = (stone: number) => Math.round(1.2 * Math.floor((0.5 - Math.min(stone, 0.4)) * 11 + 1e-9) * TICKS_PER_S);
/** The look (stein_00.standard's frame 0..9) of a boulder with this many stones left (brocken.tcl setanim). */
export const boulderLook = (content: number) => (content <= 2 ? 9 : content <= 3 ? 8 : content <= 4 ? 7 : content <= 5 ? 6 : content <= 7 ? 5 : content <= 10 ? 4 : content <= 13 ? 3 : content <= 16 ? 2 : content <= 20 ? 1 : 0);
/**
 * A boulder's box by its look, as the original tests it against a building being placed (brocken.tcl `set_collision
 * this 1`; docs/engine-re.md "Placing a building from its box" §5: the display mesh's box, all three axes): how far it
 * reaches left and right of its middle and up, in tiles, and back and forward, in depth slabs (rohstoffe.3db stein_00's
 * ten `standard` frames).
 */
export const BOULDER_BOX: { l: number; r: number; h: number; half: number }[] = [
  { l: 1.19, r: 1.3, h: 1.89, half: 2.16 },
  { l: 1.11, r: 1.23, h: 1.81, half: 2.02 },
  { l: 1.03, r: 1.17, h: 1.6, half: 1.89 },
  { l: 0.96, r: 1.11, h: 1.35, half: 1.76 },
  { l: 0.88, r: 1.05, h: 1.15, half: 1.62 },
  { l: 0.8, r: 0.99, h: 0.99, half: 1.49 },
  { l: 0.72, r: 0.93, h: 0.93, half: 1.35 },
  { l: 0.64, r: 0.86, h: 0.88, half: 1.22 },
  { l: 0.57, r: 0.8, h: 0.81, half: 1.09 },
  { l: 0.49, r: 0.74, h: 0.73, half: 0.95 },
];

/** `near`: the last steps up to it (open_box: walk_near_item 0.6 0.2), `reach`: how far from it the kick lands. */
export const BARREL = { near: 10, reach: 0.6, kick: 10, release: 2, gone: 50 };
/**
 * What the opening (sequences/Urwald/urw_3.tcl) brings on stage itself: the elf's two rings (`sq_object summon
 * Ring_Der_Luft`, `Ring_Der_Erde`) and the fireplace's box the last gnome sets down. The rules lay them out from the
 * game's start (rules.ts startBoxes, openingEnd: the scene's `+` lines run even when it is skipped); the view keeps
 * them out of sight from the opening's first picture until the scene summons them (2026-11-15: after a restart the
 * rings and the fireplace were there before the scene brought them, while its files loaded).
 */
export const OPENING_SUMMONS = ["Ring_Der_Luft", "Ring_Der_Erde", "Feuerstelle"];

/**
 * Leisure chats (z_spare_talk.tcl sparetime_talk_find / _start / _loop): a gnome at leisure now and then walks over to
 * another within `range` tiles that is idle at leisure too, they face each other and talk for `ticks` (min..max), the
 * one leading, the other listening; neither talks again for `rest` ticks. The topic as the original's with no issue
 * of its own (sparetime_talk_next): one of the small talk list (`smalltalk add "smt"`, smalltalk_en.tcl), "amng" too
 * when both are of one gender, none of its last ten, and its hunger (below 0.6), tiredness (below 0.5) or wounds
 * (below 0.8) beside them; the lines from the game's talk texts (the view's). The original has no filter by where they
 * stand: the lines about the weather up there are said down in the caves too. One looking for a chat likes one that
 * is going on (sparetime_talk_find: check_is_talking adds to the wish, "Der redet ja schon! Da will ich mitmachen"): it
 * comes to listen while the chat has `joinLeft` ticks to go, up to `group` in all (talk_partner holds three others).
 * A chat goes round (sparetime_talk_change after every telling): whoever has the greatest urge speaks next, the one
 * after it is spoken to; the urge is the root of all it has to tell times what it would tell next (a small talk
 * counts `small4`: sparetime_talk_next's 4.0), doubled for every telling since it last spoke (sparetime_talk_urge),
 * and under 1 nobody speaks: the chat is over. It also ends when the one spoken to has less than `enough` to tell
 * after more than rounds[0] tellings (sparetime_talk_loop); rounds[1] is our own end, so no chat holds a colony up.
 */
export const TALK = { chance: 0.35, range: 8, ticks: [80, 140] as [number, number], rest: 600, small: ["yamm", "wthr", "ston", "frgt", "user", "elfe"], needs: ["hun", "tir", "ill"], memory: 10, group: 4, joinLeft: 50, small4: 4, enough: 3, rounds: [3, 8] as [number, number] };
/**
 * What a gnome has to talk about (z_spare_talk.tcl event_talkissue_update, every 5 s; sparetimetunes.tcl's weights,
 * 1 where it names none): each issue is a number that grows by `gain` while its reason holds: at a job in working
 * time the work itself (wtm), hurt (wil, life under 0.8), hungry (whu, under 0.4), tired (wti, under 0.5), in a bad
 * mood (wmm, under 0.6); fighting (fgt), expecting (prgn), old (old, by how old: 1 greying, 2 white, 3 very old). An
 * order breaking in on it (stop_prod) is an event, counted twice its weight: at work ubw, at leisure wis; so is a
 * blow gone wrong at work (an accident clip: uqw). At the end
 * of a leisure every issue keeps `keep` of itself (stt_issue_reduce). In a chat the leader tells its heaviest issue of
 * `tell` or more (sparetime_talk_next; one told lately counts less: `fade`), else small talk; telling takes at least
 * `relief` off it. The lines are worktalk's and socialtalk's.
 */
export const ISSUES = {
  every: 5 * TICKS_PER_S,
  gain: { wtm: 0.02, wil: 1, whu: 1, wti: 0.2, wmm: 0.2, fgt: 1, prgn: 0.5, old: 0.5, ubw: 0.1, wis: 1, uqw: 0.2, wal: 0.1, tlw: 0.05, asw: 0.05, ocw: 1.5, npw: 0.03 } as Record<string, number>,
  /** A way longer than this (tiles across and up, as planned) is one to tell of (z_dignwalk.tcl note_pathlength). */
  way: 5,
  keep: 0.7,
  tell: 3,
  relief: 2,
  most: 50,
};

/**
 * Books (misc_items.tcl Schatzbuch, z_procs.tcl open_box / read_book): a gnome sent to one reads it (mann.lesen) and
 * gains (or loses) the experience it holds; the book is used up. Their attributes onto our skills, atr_Mood onto its
 * mood; the brain's size (atr_ExpMax, one book) waits for that system. The newsticker tells what it came to.
 */
export const BOOK = { read: 30, skill: { exp_Holz: "Holz", exp_Stein: "Stein", exp_Nahrung: "Nahrung", exp_Transport: "Transport", exp_Kampf: "Kampf", exp_F_Kungfu: "Kampf", exp_F_Sword: "Kampf", exp_F_Defense: "Kampf", exp_F_Twohanded: "Kampf", exp_F_Ballistic: "Kampf", exp_Service: "Service", exp_Metall: "Metall", exp_Energie: "Energie" } as Record<string, Skill> };

// ---- light ----------------------------------------------------------------------------------------------

/** The sky line, in the original map's rows (Campaign.tcl set_light_begin 33). */
export const SKY_BEGIN = 33;
/** Base light under the sky line: 4 of 20 (TUNNEL_TORCH_LIGHTING_RE §6). */
export const BASELIGHT = { under: 4 / 20 };
/**
 * The torches gnomes leave underground (Misc_Light, emitter.tcl: class_light r 6 {0.9 0.9 0.8}; TUNNEL_TORCH_LIGHTING_RE
 * §2-4): each gnome asks once every 16 ticks; none within √(6 + 4) ≈ 3.16 tiles of another light; never above the sky
 * line; a torch stays for good.
 */
export const TORCH = { every: 16, radius: 6, spacing2: 6 + 4 };

// ---- digging --------------------------------------------------------------------------------------------

/**
 * A dig is swings of the pickaxe (z_dignwalk.tcl dig_anim, dig_execute): one swing is the clip's 13 frames
 * (mann.buddeln_vorn, _oben_normal, _unten: 1.3 s), and it bites when rand() < digcount × material × 0.7 (digBite
 * below; material earth 2, sand 1: a fresh gnome's earth swing bites 7 times in 10, its sand swing 7 in 20). A gnome
 * with less stone experience than `failmax` (tttfailmax_dig 0.2) digging up or down fumbles before every swing
 * (dig_anim: `accident > 0` puts digupaccident or digdownaccident before the swing; none to the front, none with the
 * pneumatic hammer): mann.buddeln_oben_norm_unfall 29 frames, buddeln_unten_unfall 31. From `failmax` on a swing
 * that bit goes on to the next spot in reach with half the chance, and half again (the loop's `digcount * 0.5`).
 * `wait`: ours, the ticks a digger waits on the spot for the one beside it in a two-wide lane (brain.ts digBlockers),
 * about two bites, before it looks for other work.
 */
/**
 * `crew`: how many gnomes dig one tile at once. The original has no lock on a tile at all (z_dignwalk.tcl dig_continue:
 * each digger takes its own `dig_next`, the nearest marked cell, and swings at it, so a crowd works one face); ours
 * kept one gnome to a tile, so a tunnel's face (two tiles) took two diggers and the rest of a group stood by (the owner
 * 2026-11-19 22:04: "at most two dig at the same time, in original you could order larger group"). Two to a tile by
 * the colony's own choice, up to four sent there together by the player (`group`), each swing with its own chance to
 * bite: a group digs faster, without ten gnomes on one tile.
 */
export const DIG = { swing: 13, failmax: 0.2, slip: { up: 29, down: 31 }, wait: 150, crew: 2, group: 4 };
/** A dug tile gives a stone now and then (z_dignwalk.tcl:328: rand() < 0.01 in the campaign, 0.04 elsewhere; the jungle has only stone). */
export const DIG_STONE = 0.01;
/**
 * Experience one dig swing gives (techtreetunes.tcl tttgain_dig: exp_Stein 0.0008, z_dignwalk.tcl dig_execute adds it
 * per dig_apply). A swing takes a grid node down one level of 15, 11, 7, 3, 0 (engine-re.md "One dig swing"): a tunnel's
 * tile is one swing, a cave's four from rock and three from a tunnel (rules.ts dig, State.depth). (It was 0.008 a tile, ten times the original's:
 * The owner 2026-11-11 "a couple of tiles dug and the mining increases several points".)
 */
export const DIG_XP = 0.0008;
/**
 * The chance a swing bites (dig_execute: rand() < digcount × material × 0.7, digcount = max(0.5, sqrt(exp ×
 * tttinfluence_dig 10)), exp halved without the pneumatic hammer; material earth 2, sand 1), halved for each spot
 * the same swing already took (`more`).
 */
export const digBite = (xp: number, sand: boolean, more = 0, hammer = false) => Math.min(1, (Math.max(0.5, Math.sqrt(xp * (hammer ? 2 : 0.5) * 10)) * (sand ? 1 : 2) * 0.7) / 2 ** more);
/**
 * The jackhammer (werkzeuge.tcl Presslufthammer; z_dignwalk.tcl dig_anim, dig_execute): in a digger's inventory it is
 * what it digs with. Its experience counts whole and twice over where the pickaxe's counts half (`airhammer 2`), so
 * the bite's chance is twice the pickaxe's; a bite is tried after int(max(4.8 - exp × 5, 1)) loops of the hammer's
 * clip (ten frames each: a beginner rattles four seconds a try, a master one), and there is no fumble before it.
 */
export const HAMMER = { kind: "Presslufthammer" as ItemKind, loop: 10 };
export const hammerTicks = (xp: number) => HAMMER.loop * Math.max(1, Math.floor(4.8 - xp * 5));
/**
 * The crystal beam drill (werkzeuge.tcl Kristallstrahl; z_dignwalk.tcl dig_continue, dig_anim, dig_execute): in a
 * digger's inventory it is what digs a tile no lower than its feet while it stands on a floor (a tile under its feet,
 * or one dug hanging on a wall, goes by the pickaxe or the jackhammer). It doesn't walk to the tile's edge while that
 * edge is within 10 of where it stands (`nonewwalk 10.0`): it beams the tile from there. Every beam bites (`$laser ||
 * rand() < ...`), one tile a beam, after int(max(max(4.8 - exp × 5, 1) - 1.5, 1) × 1.6) × 0.8 s of the beam's loop
 * (laserbohrer_oben_loop when the tile is steeply above it, (its height - 0.7 - the tile's) / the way > 0.7, else
 * laserbohrer_vorne_loop): a beginner 4 s, from stone experience 0.45 on 0.8 s.
 */
export const LASER = { kind: "Kristallstrahl" as ItemKind, reach: 10, steep: 0.7 };
export const laserTicks = (xp: number) => Math.round(Math.floor(Math.max(Math.max(4.8 - xp * 5, 1) - 1.5, 1) * 1.6) * 0.8 * TICKS_PER_S);

/**
 * The cave tools (BOTTOM_MENU_RE §2-3; the shapes of data/templates/cave0..3.tga, described here, not copied): each
 * row's width from the mouth up, centred on the pointer, the mouth's two rows one wider on each side; unlocked by the
 * best gnome's stone experience (enable_digbrushes, techtreetunes.tcl tttexp_digbrush2..4).
 */
export const CAVES: { icon: string; xp: number; rows: number[] }[] = [
  { icon: "BuddelnH0", xp: 0, rows: [8, 8, 8, 6, 4] },
  { icon: "BuddelnH1", xp: 0.15, rows: [12, 12, 12, 10, 8] },
  { icon: "BuddelnH2", xp: 0.3, rows: [16, 16, 16, 16, 16, 16, 14, 12, 10] },
  { icon: "BuddelnH3", xp: 0.7, rows: [12, 12, 12, 12, 12, 12, 12, 12, 10, 8, 6, 4] },
];

// ---- mushrooms ---------------------------------------------------------------------------------------------

/**
 * Scripts/classes/items/pilz.tcl: a mushroom grows through ages 1..3; felled it drops caps and stems by age (1: one
 * cap; 2: a cap and a stem; 3: two caps and a stem) and leaves its mycelium, which grows a new one after about
 * `plzstarttimer` 200 s × (0.8 .. 1.25), longer each time (sqrt of the count).
 */
export const MUSHROOM = {
  yield: { 1: { Pilzhut: 1, Pilzstamm: 0 }, 2: { Pilzhut: 1, Pilzstamm: 1 }, 3: { Pilzhut: 2, Pilzstamm: 1 } } as Record<number, { Pilzhut: number; Pilzstamm: number }>,
  regrow: 200 * TICKS_PER_S,
  /** Seconds from one age to the next (the aging timer; our choice until its interval is read from the exe). */
  age: 90 * TICKS_PER_S,
};
/**
 * How a gnome fells a mushroom (z_procs.tcl harvest): the swing's start, blows of the axe, its end, by how fit it is:
 * all of health, food, sleep and mood from 0.8 up the brisk swing (hacken_fit_*: 1..4.4 blows, the wood skill's mark
 * at 4), else the plain one (hacken_*: 1..5.4, mark 5), under 0.4 sleep the weary one (hacken_muede_*: 3..9.4, mark
 * 10, tttinfluence_Pilz); blows = min + (1 + PilzAge) / 4 × (max - min) × (1 - wood skill / mark). The clips' frames
 * are ticks (ten a second): the start 3, 4, 3, a blow 8, the end 2, 3, 2. A blow but the last slips with a chance of
 * blows / 15 (hackaccidenta: hacken_unfall_a, 22 frames in the blow's place): `slips` are those blows, rolled when the
 * felling starts.
 */
export function fellPlan(g: { hp: number; nutrition: number; alertness: number; mood?: number; xp: Record<Skill, number>; inv?: { kind: string }[] }, age: number) {
  // With a chainsaw in its pockets one cut does it, whoever holds it (harvest's other branch: `set loops 1`, the clips
  // sawhorstart / sawhorloop / sawhorend of 7, 10 and 4 frames; nothing slips, the saw is in the clips themselves).
  if (g.inv?.some((h) => h.kind === "Kettensaege")) return { clip: "saege_horizontal", start: 7, blows: 1, blow: 10, end: 4, ticks: 21 };
  const fit = g.alertness < 0.4 ? 0 : [g.hp, g.nutrition, g.alertness, g.mood ?? 1].some((v) => v < 0.8) ? 1 : 2;
  const [min, max, mark, start, end] = [[3, 9.4, 10, 3, 2], [1, 5.4, 5, 4, 3], [1, 4.4, 4, 3, 2]][fit];
  const blows = Math.max(1, Math.round(min + (Math.max(1, Math.min(3, age)) / 4) * (max - min) * (1 - Math.min(mark, g.xp.Holz ?? 0) / mark)));
  return { clip: ["hacken_muede", "hacken", "hacken_fit"][fit], start, blows, blow: 8, end, ticks: start + blows * 8 + end };
}
export const FELL_SLIP = { chance: 15, ticks: 22 };
/** Where a felling is after `busy` ticks: its clip, the blow it is at (0 before the first, blows + 1 after the last), and all its ticks. */
export function fellAt(p: ReturnType<typeof fellPlan>, busy: number, slips: number[] = []): { clip: string; blow: number; ticks: number } {
  let t = p.start;
  let at: { clip: string; blow: number } | null = busy < t ? { clip: `${p.clip}_start`, blow: 0 } : null;
  for (let i = 0; i < p.blows; i++) {
    const slip = slips.includes(i);
    t += slip ? FELL_SLIP.ticks : p.blow;
    if (!at && busy < t) at = { clip: slip ? "hacken_unfall_a" : `${p.clip}_loop`, blow: i + 1 };
  }
  t += p.end;
  return { ...(at ?? { clip: `${p.clip}_end`, blow: p.blows + 1 }), ticks: t };
}

// ---- buildings and products -------------------------------------------------------------------------------

export type BuildingKind = TechKind | "TitanicPumpe" | "Feuerstelle" | "Zelt" | "Hauklotz" | "Steinmetz" | "Farm" | "Lager" | "Grenzstein" | "Grabstein" | "Leiter" | "Plattmachfalle" | "SteinfalleMedusa" | "Schreinerei" | "Brauerei" | "Bar" | "Aufzug" | "Holztuer" | "Wachhaus" | "Laufrad" | "Schmelze" | "Schmiede" | "Leiter_Metall" | "Leiter_Kristall" | "Dampfmaschine" | "Dampfhammer" | "Hochofen" | "Waffenschmiede" | "Metalltuer" | "Tischlerei" | "Mittelalterschlafzimmer" | "Mittelalterkueche" | "Mittelalterwohnzimmer" | "Mittelalterbad";

export interface BuildingDef {
  /** What goes into building it (techtreetunes.tcl tttmaterial_*). */
  material: Partial<Record<ItemKind, number>>;
  /** Width in tiles on the floor. */
  w: number;
  /** Seconds a workshop takes to make its box (Halbzeug_kiste) from the material (our pick: the exe times it). */
  build: number;
  /** Set-up stages (the class's `build_dummys`): a gnome hammers through stages 0..steps, then it works. */
  steps: number;
  /** Products made here (tttitems_*), and those known from the start (tttpreinv_*). */
  items: (ProductKind | BuildingKind | (string & {}))[];
  preinv: (ProductKind | BuildingKind | (string & {}))[];
  /** Experience that makes it faster, up to this much (tttinfluence_*). */
  skill: Skill;
}

/**
 * Where a building's owner's flag stands (class_flagoffset x height, work/*.tcl, sparetime/zelt.tcl): x across from the
 * building's place, height on the engine's depth axis (CScapeIconMgr draws it as an overlay, so deeper shows higher;
 * Diggles-Unity BuildingClanFlag.cs, the engine).
 */
/**
 * Taking a building by its flag (z_work_common.tcl conquer, conquer_callback; eventgen.tcl evt_task_buildingconquer:
 * production, store and energy buildings, never elevators or protection): every gnome told stands within `near` of
 * the flag and pulls its rope, each on its own (the more, the quicker); each pull moves the owner's
 * hold by 1 / the building's set-up steps / 6, another's down to `lost` (then the building is the puller's, its orders
 * gone, a tenth of its life lost) and its own up to `firm` (then whole: its life back if it has over 0.85 of it, else a
 * tenth more and mended on). Under `mend` the owner's gnomes pull it back up before they work there or mend it
 * (prod_autorepair), so a taking left half done is finished by the next of them. A pull is one play of the rope's
 * clip (prod_anim pullrope: mann.strippe_ziehen, its frames a tick each).
 */
/**
 * A building under blows (genericfight.tcl "production"; docs/engine-re.md "Fight follow-ups"): the blow's damage at a
 * tenth, the attacker's experience at a tenth too; a fighter that neither wards nor dodges; told to its owner at most
 * every `told` ticks.
 */
/**
 * A building under blows: the engine's damage and the attacker's experience x 0.1; the wreck stands 120 s (genericprod.tcl
 * destroy: evt_timer_delete); a gnome sent to a building under 0.99 mends it (z_events.tcl evt_autoprod_unpack), 0.01 a
 * blow of the hammer (prod_repair_rep).
 */
export const RAZE = {
  damage: 0.1, xp: 0.1, told: 60 * TICKS_PER_S, wreck: 120 * TICKS_PER_S, mended: 0.99, mend: 0.01,
  /** A door's hit points, as many times a workshop's 1 (items/tueren.tcl `set_attrib this hitpoints`: Holztuer 3,
   * Steintuer 5, Metalltuer 7, Kristalltuer 15): a blow takes that much less of it. */
  life: { Holztuer: 3, Metalltuer: 7, Kristalltuer: 15 } as Record<string, number>,
};
/**
 * Where a damaged building burns (genericprod.tcl show_damage: the class's damage_dummys, one fire more for each
 * part of its hit points gone): the link points in the model's units (re/tools/db3.py link_point of the standard
 * still). The fireplace, the doors, the ladder and the stones have none.
 */
export const DAMAGE_DUMMY: Partial<Record<BuildingKind, [number, number, number][]>> = {
  Zelt: [[176, -1, -201], [82, 410, -139], [-304, -1, -100], [-125, 154, -3], [184, 24, 244]],
  Hauklotz: [[250, 72, -124], [237, 72, 209], [-230, 64, 182], [66, 75, -24], [-258, 417, 228], [274, 470, 246], [-270, 436, -217], [44, 416, -126]],
  Steinmetz: [[98, 53, -3], [289, 66, -222], [-197, 80, 188], [-256, 81, -260], [292, 415, 236], [254, 426, -230], [-244, 343, -223], [-16, 403, -96]],
  Farm: [[-284, 54, -235], [-230, 123, 294], [218, 70, 336], [381, 74, -272], [194, 78, -305], [-20, 312, 181], [401, 142, 181]],
  Lager: [[-739, 104, 108], [-23, 244, 22], [722, 642, 42], [810, 786, -329], [-753, 834, -324], [244, 786, -329], [-546, 964, -352], [76, 116, -371]],
  Grabstein: [[-118, 5, -139], [145, 4, -42], [-148, 4, 84], [2, 4, -208]],
  Schreinerei: [[256, 74, -246], [107, 108, 224], [-68, 84, -36], [260, 96, 238], [222, 421, -13], [-264, 439, -8], [-199, 452, -92], [127, 376, -195]],
  Brauerei: [[-134, 114, 291], [89, 54, 183], [250, 101, -35], [-79, 343, -123], [-160, 458, 183], [-544, 508, 254], [-525, 1, 72], [245, 331, -87], [360, -1, 210]],
  Bar: [[-514, -1, -404], [468, -1, -346], [76, 106, -120], [139, 680, -296], [-126, 292, -78], [62, 73, -526]],
  Wachhaus: [[182, 78, -34], [-93, 48, -222], [86, 368, -166]],
  Laufrad: [[111, 30, 68], [-78, 23, 119], [-68, 24, -107], [44, 262, -31], [-99, 225, -80]],
  Schmelze: [[298, -1, -14], [-395, 132, -209]],
  Schmiede: [[240, 106, 228], [-168, 394, -257]],
  Dampfmaschine: [[-527, 27, 309], [-484, 596, -426]],
  Dampfhammer: [[510, 90, -209], [344, 99, -105]],
  Waffenschmiede: [[621, 99, 174], [-525, 55, -32]],
  Hochofen: [[-628, -1, -173], [50, 54, -240]],
  Tischlerei: [[-436, 116, 288], [-435, 411, -304], [448, 541, -322], [204, 74, 122], [35, 74, 122], [90, 2, -81], [234, 78, -55], [-295, 289, -46], [-139, 587, -170]],
  Mittelalterbad: [[-114, 83, -158], [237, 101, -125], [197, 80, 186], [-174, 78, 188], [16, 90, 76], [127, 592, -129], [-124, 592, -129]],
  Mittelalterkueche: [[-305, 85, 304], [400, 92, 317], [395, 387, -204], [-244, 434, -184], [-223, 721, 13], [134, 120, -16], [191, 842, -10]],
  Mittelalterschlafzimmer: [[-106, 16, 140], [98, 16, -159], [281, 74, 289], [-281, 16, 283], [-44, 544, 40], [153, 533, -125], [-369, 242, -181], [-70, 84, 206], [174, 58, -118]],
  Mittelalterwohnzimmer: [[-389, 16, -85], [-86, 16, -106], [556, 7, 75], [339, 116, 244], [-263, 280, 265], [-218, 418, -172], [156, 491, -234], [156, 751, 31], [-430, 70, 2], [-153, 89, -13], [530, 131, 177]],
  Aufzug: [[62, 16, -80], [-216, 211, -192], [215, 329, -195]],
  ...tech((t) => t.damage),
};
/** The doors a side builds across a tunnel (items/tueren.tcl: one script for all, calls/tueren.tcl). */
/** An elevator's drive (transport.tcl Aufzug, Dampfaufzug, Kristallaufzug). */
export const isLift = (kind: string) => kind === "Aufzug" || kind === "Dampfaufzug" || kind === "Kristallaufzug";
export const isDoor = (kind: string) => kind === "Holztuer" || kind === "Metalltuer" || kind === "Kristalltuer";
export const CONQUER = { hurt: 0.1, near: 0.6, per: 6, lost: 0.01, firm: 0.9, mend: 0.95, whole: 0.85, pull: CLIP_FRAMES.strippe_ziehen ?? 9, never: ["TitanicPumpe", "Leiter", "Leiter_Metall", "Leiter_Kristall", "Aufzug", "Dampfaufzug", "Kristallaufzug", "Abfluss", "Holztuer", "Metalltuer", "Kristalltuer", "Plattmachfalle", "SteinfalleMedusa", "Grenzstein", "Grabstein", "Wachhaus"] as string[] };
export const FLAG_OFFSET: Record<BuildingKind, [number, number]> = {
  TitanicPumpe: [0, 0],
  Feuerstelle: [-1, -1],
  Zelt: [1.5, -2.0],
  Hauklotz: [1.3, 2.3],
  Steinmetz: [1.3, 3.0],
  Farm: [1.3, 3.7],
  Lager: [3.8, 3.9],
  Grenzstein: [0, 0],
  Grabstein: [0, -3.2],
  Leiter: [0, 0],
  Plattmachfalle: [0, 0],
  SteinfalleMedusa: [0, 0],
  Schreinerei: [1.2, 3.25],
  Brauerei: [1.8, 1.5],
  Bar: [1.4, 0.0],
  Wachhaus: [-1.0, 1.7],
  Laufrad: [1.2, 1.5],
  Tischlerei: [2.1, 4.0],
  Schmelze: [2.1, 2.6],
  Schmiede: [2.6, 1.8],
  Dampfmaschine: [2.1, 4.1],
  Dampfhammer: [2.8, 3.5],
  Waffenschmiede: [2.0, 1.2],
  Hochofen: [2.1, 3.8],
  Leiter_Metall: [0, 0],
  Leiter_Kristall: [0, 0],
  Mittelalterschlafzimmer: [1.6, 2.5],
  Mittelalterkueche: [1.8, 2.5],
  Mittelalterwohnzimmer: [1.8, 2.5],
  Mittelalterbad: [1.3, 1.9],
  Holztuer: [0, 0],
  Metalltuer: [0, 0],
  Aufzug: [0, 0],
  ...(tech((t) => t.flag) as Record<TechKind, [number, number]>),
};

export const BUILDINGS: Record<BuildingKind, BuildingDef> = {
  Feuerstelle: { material: { Pilzstamm: 2, Stein: 2 }, w: 2, build: 12, steps: 3, items: ["Grillpilz", "Grillhamster", "Zelt", "Hauklotz", "Steinmetz", "Feuerstelle"], preinv: ["Grillpilz", "Zelt", "Feuerstelle"], skill: "Nahrung" },
  Zelt: { material: { Pilzstamm: 2, Pilzhut: 1 }, w: 2, build: 10, steps: 3, items: [], preinv: [], skill: "Holz" },
  Hauklotz: { material: { Pilzstamm: 4, Pilzhut: 1 }, w: 2, build: 15, steps: 8, items: ["Holzkiepe", "Leiter", "Farm", "Brauerei", "Schreinerei", "Holztuer"], preinv: ["Leiter"], skill: "Holz" },
  Steinmetz: { material: { Stein: 4, Pilzstamm: 2 }, w: 3, build: 18, steps: 8, items: ["Grenzstein", "Steinschleuder", "Grabstein", "Keule", "Plattmachfalle", "Schmiede", "Schmelze"], preinv: ["Grenzstein"], skill: "Stein" },
  Farm: { material: { Pilzstamm: 4 }, w: 4, build: 20, steps: 6, items: ["Hamster", "Pilz", "Raupe"], preinv: ["Hamster"], skill: "Holz" },
  Lager: { material: { Pilzstamm: 8, Pilzhut: 1 }, w: 4, build: 25, steps: 8, items: [], preinv: [], skill: "Holz" },
  /** The border stone (wachhaus.tcl, techtreetunes "Grenzstein"): one stone, no set-up stages, lights 24 tiles. */
  Grenzstein: { material: { Stein: 1 }, w: 1, build: 6, steps: 0, items: [], preinv: [], skill: "Stein" },
  /**
   * The tombstone (sparetime/grabstein.tcl, techtreetunes "Grabstein"): three stones and a dead gnome's cap, no
   * experience to invent (tttinvent {}), four set-up stages (build_dummys 6 2 3 3), the cap on top.
   */
  Grabstein: { material: { Stein: 3, Zipfelmuetze: 1 }, w: 1, build: 8, steps: 3, items: [], preinv: [], skill: "Stein" },
  /** The ladder (transport.tcl Leiter, tttmaterial_Leiter): made as a box at the chopping block, stood up in a shaft. */
  Leiter: { material: { Pilzstamm: 2 }, w: 1, build: 8, steps: 0, items: [], preinv: [], skill: "Holz" },
  /** The squash trap (fallen.tcl Plattmachfalle, tttmaterial {Stein ×5 Pilzstamm}): made at the stonemason's, put
   * up in a tunnel under its ceiling; it drops on monsters (TRAP). */
  Plattmachfalle: { material: { Stein: 5, Pilzstamm: 1 }, w: 1, build: 8, steps: 0, items: [], preinv: [], skill: "Stein" },
  /** The Medusa trap (fallen.tcl SteinfalleMedusa, tttmaterial {Stein Kristall Kristall Gold}): made at the crystal
   * smithy, hung on a tunnel's back wall; it turns enemies passing in front of it to stone (MEDUSA). */
  SteinfalleMedusa: { material: { Stein: 1, Kristall: 2, Gold: 1 }, w: 1, build: 8, steps: 0, items: [], preinv: [], skill: "Stein" },
  /**
   * The carpenter's (work/schreinerei.tcl; tttmaterial_Schreinerei seven stems, tttitems {Wachhaus Laufrad Aufzug
   * Reithamster Lager Bar Saegewerk Tischlerei}: here those the game has so far), made at the chopping block.
   */
  Schreinerei: { material: { Pilzstamm: 7 }, w: 3, build: 22, steps: 8, items: ["Wachhaus", "Laufrad", "Aufzug", "Reithamster", "Lager", "Bar", "Saegewerk", "Tischlerei"], preinv: ["Laufrad"], skill: "Holz" },
  /**
   * The treadmill (work/laufrad.tcl; three stems and a hamster, known with the carpenter's: tttpreinv_Schreinerei): the
   * first source of energy (ENERGY). It asks for caps by itself whenever its store has room for one's worth.
   */
  Laufrad: { material: { Pilzstamm: 3, Hamster: 1 }, w: 2, build: 12, steps: 5, items: ["Energie"], preinv: ["Energie"], skill: "Holz" },
  /**
   * The joiner's (work/moebeltischlerei.tcl; four stems, a stone and a cap; tttitems the furnished rooms: here those the
   * game has so far, the medieval ones known with it: tttpreinv_Tischlerei). It runs on energy (ENERGY_USE).
   */
  /**
   * The smelter (work/schmelze.tcl; tttmaterial_Schmelze two stems and five stones; thought out at the stonemason's:
   * tttitems_Steinmetz ends "Schmiede Schmelze"). It makes iron (tttpreinv_Schmelze {Eisen}) and runs on energy.
   */
  /**
   * The smithy (work/schmiede.tcl; three stems, two stones and a bar of iron, thought out at the stonemason's). Of its
   * things (tttitems_Schmiede {Schild Streitaxt Taucherglocke Leiter_Metall Waffenschmiede Dampfhammer Dampfmaschine})
   * here those the game has so far. No energy (tttenergyclass_Schmiede 0).
   */
  Schmiede: { material: { Pilzstamm: 3, Stein: 2, Eisen: 1 }, w: 4, build: 24, steps: 8, items: ["Schild", "Streitaxt", "Taucherglocke", "Leiter_Metall", "Waffenschmiede", "Dampfhammer", "Dampfmaschine"], preinv: ["Schild"], skill: "Stein" },
  /**
   * The steam engine (work/dampfmaschine.tcl; two stones, five bars of iron and two stems, thought out at the
   * smithy with metals 0.1): the second source of energy (ENERGY: class 2, as far as 60 tiles, 2000 in its store),
   * fed coal, a lump for 400 (tttmaterial_Energie__ {Kohle}).
   */
  /**
   * The steam hammer (work/dampfhammer.tcl; three stems, three stones and four bars of iron, thought out at the
   * smithy with metals 0.15). It runs on the steam engine's kind of energy (ENERGY_USE: class 2, 100 a job). Of its
   * things (tttitems_Dampfhammer {Abfluss Dampfaufzug Hochofen Schleiferei Metalltuer Kristallschmiede}) the one the
   * game has so far.
   */
  /**
   * The weapon smithy (work/waffenschmiede.tcl; two stems, two stones and five bars of iron, thought out at the
   * smithy with metals 0.05 and fighting 0.1; class 1 energy, 50 a job). Of its things (tttitems_Waffenschmiede
   * {Schwert PfeilUndBogen Metallschild Waffenfabrik}) the sword, known with it, the bow and the metal shield.
   */
  Waffenschmiede: { material: { Pilzstamm: 2, Stein: 2, Eisen: 5 }, w: 5, build: 26, steps: 7, items: ["Schwert", "PfeilUndBogen", "Metallschild", "Waffenfabrik"], preinv: ["Schwert"], skill: "Metall" },
  Dampfhammer: { material: { Pilzstamm: 3, Stein: 3, Eisen: 4 }, w: 5, build: 26, steps: 7, items: ["Abfluss", "Dampfaufzug", "Hochofen", "Schleiferei", "Metalltuer", "Kristallschmiede"], preinv: ["Abfluss"], skill: "Metall" },
  /**
   * The blast furnace (work/hochofen.tcl; five bars of iron, four stones and two stems, thought out at the steam
   * hammer with metals 0.25 and energy 0.05; class 2 energy, 20 a job). It smelts iron with coal, three bars a
   * charge, and gold (tttitems_Hochofen {Eisen_ Gold}, the iron known with it).
   */
  Hochofen: { material: { Eisen: 5, Stein: 4, Pilzstamm: 2 }, w: 5, build: 26, steps: 8, items: ["Eisen_", "Gold"], preinv: ["Eisen_"], skill: "Metall" },
  Dampfmaschine: { material: { Stein: 2, Eisen: 5, Pilzstamm: 2 }, w: 6, build: 26, steps: 9, items: ["Energie__"], preinv: ["Energie__"], skill: "Metall" },
  /** The sunken ship's pump (Metallwelt.tcl TitanicPumpe; tttitems_TitanicPumpe {Titanic_abpumpen}): the story's, never
   * built, packed or taken; the player's from swf_090b until it runs (rules.ts shipPump). */
  TitanicPumpe: { material: {}, w: 7, build: 1, steps: 1, items: ["Titanic_abpumpen"], preinv: ["Titanic_abpumpen"], skill: "Metall" },
  /** The crystal ladder (transport.tcl Leiter_Kristall: one crystal; set_ladderrange 40), a thing of the crystal smithy. */
  Leiter_Kristall: { material: { Kristall: 1 }, w: 1, build: 12, steps: 0, items: [], preinv: [], skill: "Stein" },
  /** The metal ladder (transport.tcl Leiter_Metall: a bar of iron; reaches 32 tiles up its shaft, the wooden one 22). */
  Leiter_Metall: { material: { Eisen: 1 }, w: 1, build: 12, steps: 0, items: [], preinv: [], skill: "Metall" },
  Schmelze: { material: { Pilzstamm: 2, Stein: 5 }, w: 4, build: 24, steps: 7, items: ["Eisen"], preinv: ["Eisen"], skill: "Stein" },
  Tischlerei: { material: { Pilzstamm: 4, Stein: 1, Pilzhut: 1 }, w: 4, build: 26, steps: 10, items: ["Mittelalterkueche", "Mittelalterbad", "Mittelalterwohnzimmer", "Mittelalterschlafzimmer", "Industriekueche", "Industriebad", "Industriewohnzimmer", "Industrieschlafzimmer", "Luxuskueche", "Luxusbad", "Luxuswohnzimmer", "Luxusschlafzimmer"], preinv: ["Mittelalterkueche", "Mittelalterbad", "Mittelalterwohnzimmer", "Mittelalterschlafzimmer"], skill: "Holz" },
  /**
   * The medieval kitchen (work/mittelalterkueche.tcl; four stems and three stones; tttitems {Grillpilz_ Grillhamster_
   * Raupensuppe_ Feuerstelle}, the grilled mushroom known with it): a stove that runs on energy and a table to eat at
   * (EAT_AT).
   */
  Mittelalterkueche: { material: { Pilzstamm: 4, Stein: 3 }, w: 3, build: 20, steps: 7, items: ["Grillpilz_", "Grillhamster_", "Raupensuppe_", "Feuerstelle"], preinv: ["Grillpilz_", "Feuerstelle"], skill: "Holz" },
  /** The medieval living room (sparetime/Mittelalterwohnzimmer.tcl; five stems and two caps): fun at home (HOME). */
  Mittelalterwohnzimmer: { material: { Pilzstamm: 5, Pilzhut: 2 }, w: 4, build: 22, steps: 8, items: [], preinv: [], skill: "Holz" },
  /** The medieval bath (sparetime/Mittelalterbad.tcl; three stems and two stones): a privy and a shower (BATH). */
  Mittelalterbad: { material: { Pilzstamm: 3, Stein: 2 }, w: 2, build: 16, steps: 7, items: [], preinv: [], skill: "Holz" },
  /** The medieval bedroom (sparetime/Mittelalterschlafzimmer.tcl; four stems, a cap and two hamsters): two beds (BEDS). */
  Mittelalterschlafzimmer: { material: { Pilzstamm: 4, Pilzhut: 1, Hamster: 2 }, w: 3, build: 20, steps: 7, items: [], preinv: [], skill: "Holz" },
  /** The guard house (work/wachhaus.tcl; two stems; its three switches, GUARD). */
  Wachhaus: { material: { Pilzstamm: 2 }, w: 2, build: 8, steps: 3, items: [], preinv: [], skill: "Holz" },
  /**
   * The wooden door (items/tueren.tcl, calls/tueren.tcl; tttmaterial_Holztuer three stems and a stone): made at the
   * chopping block, set up across a tunnel in four stages (build_dummys 27 27 24 19). Its three switches (DOOR_MODES).
   */
  Holztuer: { material: { Pilzstamm: 3, Stein: 1 }, w: 1, build: 10, steps: 4, items: [], preinv: [], skill: "Holz" },
  /** The metal door (items/tueren.tcl Metalltuer: the same door, hit points 7 for the wooden one's 3; tttmaterial_Metalltuer
   * a lump of coal and three bars of iron, thought out at the steam hammer with metals 0.179). */
  Metalltuer: { material: { Kohle: 1, Eisen: 3 }, w: 1, build: 10, steps: 4, items: [], preinv: [], skill: "Metall" },
  /**
   * The elevator (items/transport.tcl Aufzug; tttmaterial_Aufzug four stems): made at the carpenter's as a box, its
   * drive set up over a shaft's head (four build dummies), its cabin riding the shaft below (ELEVATOR). No energy.
   */
  Aufzug: { material: { Pilzstamm: 4 }, w: 1, build: 16, steps: 4, items: [], preinv: [], skill: "Holz" },
  /** The brewery (work/brauerei.tcl; six stems; tttitems {Bier Kleiner_Heiltrank Heiltrank}, beer known from the start). */
  /** The bar (classes/sparetime/bar.tcl; tttmaterial_Bar six stems and two caps), made at the carpenter's. */
  Bar: { material: { Pilzstamm: 6, Pilzhut: 2 }, w: 7, build: 24, steps: 6, items: ["Barbetrieb"], preinv: ["Barbetrieb"], skill: "Holz" },
  Brauerei: { material: { Pilzstamm: 6 }, w: 4, build: 20, steps: 7, items: ["Bier", "Kleiner_Heiltrank", "Heiltrank"], preinv: ["Bier"], skill: "Holz" },
  ...(tech((t) => t.def) as Record<TechKind, BuildingDef>),
};

/**
 * A building's box round the middle of its floor: how far it reaches left and right and its height, in tiles (the
 * models' boxes × 0.005), and how far to the back and to the front, in depth slabs (× 0.01; game-assets/models,
 * measured 2026-11-11). The original fits this box, not a row of tiles, into the place (docs/engine-re.md "Placing
 * a building from its box").
 */
export const BOX: Partial<Record<BuildingKind, { l: number; r: number; h: number; back: number; front: number }>> = {
  Feuerstelle: { l: 1.21, r: 1.21, h: 0.77, back: 2.41, front: 2.41 },
  Zelt: { l: 2.24, r: 1.87, h: 3.37, back: 3.85, front: 2.87 },
  Hauklotz: { l: 1.93, r: 1.96, h: 2.66, back: 4.74, front: 3.33 },
  Steinmetz: { l: 2.83, r: 2.7, h: 2.55, back: 4.22, front: 4.12 },
  Farm: { l: 2.92, r: 2.5, h: 2.14, back: 4.02, front: 4.1 },
  Lager: { l: 4.77, r: 4.67, h: 5.11, back: 2.03, front: 4.93 },
  Grenzstein: { l: 0.64, r: 0.65, h: 0.58, back: 0.85, front: 0.81 },
  Grabstein: { l: 1.0, r: 1.12, h: 0.94, back: 2.04, front: 2.0 },
  Schreinerei: { l: 2.1, r: 2.09, h: 3.29, back: 3.87, front: 3.96 },
  Brauerei: { l: 4.23, r: 2.38, h: 3.83, back: 5.35, front: 2.05 },
  Bar: { l: 3.64, r: 3.45, h: 4.63, back: 0.38, front: 6.89 },
  Laufrad: { l: 1.26, r: 1.32, h: 1.5, back: 2.62, front: 1.34 },
  Tischlerei: { l: 3.02, r: 3.31, h: 4.63, back: 5.11, front: 3.99 },
  Schmelze: { l: 3.19, r: 3.44, h: 3.39, back: 4.38, front: 3.27 },
  Schmiede: { l: 2.79, r: 3.42, h: 3.3, back: 3.75, front: 2.93 },
  Dampfmaschine: { l: 4.69, r: 4.16, h: 5.54, back: 6.14, front: 4.33 },
  TitanicPumpe: { l: 5.08, r: 5.4, h: 7.66, back: 4.85, front: 5.34 },
  Dampfhammer: { l: 3.6, r: 3.8, h: 4.25, back: 4.4, front: 4.19 },
  Waffenschmiede: { l: 3.86, r: 3.85, h: 5.13, back: 4.0, front: 4.02 },
  Hochofen: { l: 4.8, r: 3.11, h: 5.87, back: 4.19, front: 4.0 },
  Mittelalterschlafzimmer: { l: 2.55, r: 2.56, h: 6.06, back: 3.73, front: 3.74 },
  Mittelalterkueche: { l: 2.7, r: 2.7, h: 5.85, back: 3.87, front: 3.88 },
  Mittelalterwohnzimmer: { l: 3.34, r: 3.33, h: 4.73, back: 4.3, front: 3.78 },
  Mittelalterbad: { l: 1.73, r: 1.72, h: 4.44, back: 2.67, front: 2.67 },
  Wachhaus: { l: 1.39, r: 1.55, h: 2.99, back: 4.18, front: 1.37 },
  ...tech((t) => t.box),
};
/**
 * Depth, in the original's slabs: 0 the back wall of the deepest cave, 15 the front. A building's front must stay
 * behind slab 13 (engine-re.md "Placing a building from its box" §3); where no depth was picked it stands at 9.
 */
export const DEPTH = { front: 13, usual: 9, mushroom: 8.4, mushroomHalf: 1.9 };
/** The deepest a building of this kind may stand to the front: the last whole slab with its front behind 13. */
export function frontMost(kind: BuildingKind): number {
  return Math.ceil(DEPTH.front - (BOX[kind]?.front ?? 2)) - 1;
}
/** Where a building stands in depth: as picked, else the usual place, as far as its box allows. */
export function depthOf(b: { kind: BuildingKind; z?: number }): number {
  return b.z ?? Math.min(DEPTH.usual, frontMost(b.kind));
}
/**
 * A standing mushroom's box by its age, as the original tests a building's box against it (the engine: the box of
 * the first frame of the clip it shows, unturned; pilz.tcl shows pilz.wachsen02 at age 1, wachsen03 at 2, standard
 * grown): left and right of its foot and its height in tiles, back and front in depth slabs (pilz.3db, × 0.005 and
 * × 0.01). A young one is not a shrunk grown one: at age 1 it is already two thirds as wide.
 */
export const MUSHROOM_BOX: Record<number, { l: number; r: number; h: number; back: number; front: number }> = {
  1: { l: 0.575, r: 0.615, h: 1.09, back: 1.1, front: 1.31 },
  2: { l: 0.551, r: 0.691, h: 1.38, back: 1.29, front: 1.3 },
  3: { l: 0.819, r: 1.011, h: 1.6, back: 1.86, front: 1.99 },
};
/**
 * A felled wild mushroom's mycelium grows the next (pilz.tcl PilzMyzel nachwuchs_pilz), but not near a building: none
 * of the production, store or energy kinds standing (not boxed) within 4 tiles across, 1 up or down and 6 slabs in
 * depth; the fireplace, tent, treadmill, tombstone and boundary stone only within 1.5 across and from 4 slabs behind
 * to 5 in front. Not with 3 mushrooms within 5 tiles already. The new one stands at a random free spot within 2 tiles
 * of the old (get_place -circle 2 -random 1 -walldist 4 -rimdist 2; The engine halves both and counts them in
 * eighths: no wall within 2 tiles beside it, no drop within 1). Found none: of the caps and stems lying within 3, more
 * than 8 are thinned (a cap taken where they outnumber the stems by more than 5, else a stem where those outnumber the
 * caps by more than 2). Blocked or not, it tries again later.
 */
export const MYCELIUM = {
  near: { x: 4, y: 1, z: 6 },
  small: { x: 1.5, back: 4, front: 5, kinds: ["Feuerstelle", "Zelt", "Laufrad", "Grabstein", "Grenzstein"] as string[] },
  /** Not production, store or energy (the ladders and the elevator are `elevator`, the doors `tool`, the trap a trap). */
  ignore: ["Leiter", "Leiter_Metall", "Leiter_Kristall", "Aufzug", "Dampfaufzug", "Kristallaufzug", "Abfluss", "Holztuer", "Metalltuer", "Kristalltuer", "Plattmachfalle", "SteinfalleMedusa"] as string[],
  crowd: { range: 5, most: 3 },
  place: { circle: 2, wall: 2, rim: 1 },
  litter: { range: 3, most: 8, caps: 5, stems: 2 },
};
/**
 * A built door's switches (calls/tueren.tcl evt_btn_on: _Offen → set_doorproperties open, _Verschlossen → closed,
 * _Automatisch → openforfriends, the one a new door has; docs/engine-re.md "Doors a player builds"): open lets
 * everyone through, locked nobody, automatic the owner's gnomes and those not at war with it, never a monster. A door
 * being packed stands open.
 */
/**
 * The store (work/lager.tcl): five switches (tttitems_Lager: boxes, food, mushrooms, raw minerals, minerals), each for
 * its kinds of goods (get_classes_to_store; ours: those the game has). 24 shelf places (four rows of six), three things
 * in one, all of a kind, a box alone. It looks about every two minutes and takes in only what lay there the time
 * before as well (evt_timer_search, interval 120). Stored things stay where everyone finds them (set_instore).
 */
export const STORE_KINDS = ["boxes", "food", "mushrooms", "raw", "minerals"] as const;
export type StoreKind = (typeof STORE_KINDS)[number];
export const STORE = {
  slots: 24,
  per: 3,
  look: 120 * TICKS_PER_S,
  of: { boxes: ["Kiste"], food: ["Grillpilz", "Grillhamster", "Raupensuppe", "Bier"], mushrooms: ["Pilzstamm", "Pilzhut"], raw: ["Eisenerz", "Golderz", "Kristallerz"], minerals: ["Stein", "Eisen", "Gold", "Kohle"] } as Record<StoreKind, ItemKind[]>,
  /** The shelf places from the store's middle (slotx, across) and above its floor (sloty). */
  x: [-2.67, -1.84, -0.9, 0.98, 1.81, 2.73],
  y: [0.4, 1.15, 1.9, 2.6],
};
/**
 * The guard house's three switches (wachhaus.tcl _Bewachen_nah, _mittel, _weit; one at a time): its guard stands at the
 * house, or walks out 5 or 10 tiles to either side by turns, and at each stop peers the way it faces (scout); an enemy
 * within `see` tiles that way on its level is attacked (prod_feind_suchen: boundingbox 10 across, 1 up and down), and
 * on its rounds any within `near` (prod_bewachen_trigger: range 6). Ten stops a shift (the action list's ten rounds).
 */
/**
 * Energy (docs/engine-re.md "Energy", Diggles-Unity ENERGY_SYSTEM_RE): a source has a class, a range, a store and its
 * most (tttenergy*_Laufrad: class 1, range 20, 400, a cap's worth 200); a workplace that uses energy (ENERGY_USE: its
 * class and what one job takes) gets work only while one source of its owner, built, of its class or better, within
 * the source's range across, holds a whole portion; the job takes it from the fullest such source.
 */
export const ENERGY: Partial<Record<BuildingKind, { cls: number; range: number; max: number; cap?: number; product?: "Energie" | "Energie__" | "Energie___"; yield?: number }>> = {
  // The sources no gnome feeds: the water wheel in water, tttenergyyield a turn. (First, so that a fed source's own
  // line below wins: tech.ts reads the reactor's tttenergyyield, a crystal's worth, as such a yield, and spread last it
  // took the reactor's product away; it never asked for a crystal and never filled.)
  ...tech((t) => t.source),
  Laufrad: { cls: 1, range: 20, max: 400, cap: 200, product: "Energie" },
  // tttenergy*_Dampfmaschine: class 2, range 60, 2000, a lump of coal's worth 400.
  Dampfmaschine: { cls: 2, range: 60, max: 2000, cap: 400, product: "Energie__" },
  // tttenergy*_Reaktor: class 3, range 100, 4000, a crystal's worth 500.
  Reaktor: { cls: 3, range: 100, max: 4000, cap: 500, product: "Energie___" },
};
/** tttenergyclass_Tischlerei 1, tttenergycons_Tischlerei 100; _Mittelalterkueche 1 and 10; _Schmelze 1 and 10. */
export const ENERGY_USE: Partial<Record<BuildingKind, { cls: number; job: number }>> = { Tischlerei: { cls: 1, job: 100 }, Mittelalterkueche: { cls: 1, job: 10 }, Schmelze: { cls: 1, job: 10 }, Dampfhammer: { cls: 2, job: 100 }, Waffenschmiede: { cls: 1, job: 50 }, Hochofen: { cls: 2, job: 20 }, ...tech((t) => t.use) };
/**
 * Where a gnome eats better than where it stands (z_spare_procs.tcl sparetime_eat_loop: with its food in hand it
 * takes a free seat at an eating place within 20, walks to the seat's link and eats there): the seats (x across and
 * toward the camera from the building's middle: prod_guest addlink, the fireplace's 5 6 7 0 1 2 3 4, the kitchen's
 * 1 2 0), and at a table the way it sits (get_dummy_rot: 4.71 1.57 3.14) on a chair (sitdown_chair, sitchaireat,
 * standup_chair: hinsetzen_stuhl 11 frames, sitzen_stuhl_essen 17, aufstehen_stuhl 6); at a fire it sits on the floor.
 */
export const EAT_AT: Partial<Record<BuildingKind, { table: boolean; seats: { x: number; z: number; angle?: number }[] }>> = {
  Feuerstelle: { table: false, seats: [{ x: 0.65, z: -1.16 }, { x: 0, z: -1.21 }, { x: -0.95, z: -0.96 }, { x: -0.95, z: 0.02 }, { x: -0.69, z: 0.62 }, { x: -0.02, z: 0.77 }, { x: 0.57, z: 0.53 }, { x: 0.65, z: -0.66 }] },
  Mittelalterkueche: { table: true, seats: [{ x: -0.89, z: -0.63, angle: 4.71 }, { x: 1.5, z: 0.26, angle: 1.57 }, { x: -0.12, z: 0.62, angle: 3.14 }] },
  // industriekueche.tcl: links 6 5 4 are its seats (prod_guest_seats 3; get_dummy_rot 3.14 for a link over 2). The
  // table's other side (links 1 2 3) is only waited at, as the script has it.
  Industriekueche: { table: true, seats: [{ x: -0.7, z: 0.39, angle: 3.14 }, { x: 0.28, z: 0.39, angle: 3.14 }, { x: 1.25, z: 0.39, angle: 3.14 }] },
  // luxuskueche.tcl: links 1 2 0 its seats (prod_guest addlink 1, 2, prod_guest_seats 3, then 0), turned by
  // get_dummy_rot's {1.57 4.71}; the third has no turn of its own there.
  Luxuskueche: { table: true, seats: [{ x: 1.18, z: 1.46, angle: 1.57 }, { x: -1.4, z: 0.7, angle: 4.71 }, { x: 1.71, z: 1.85 }] },
};
export const EAT = { range: 20, floor: 30, sit: 11, chair: 34, up: 6 };
/**
 * Where a gnome sleeps better than on the ground (z_spare_procs.tcl sparetime_slp_start / _loop): what a tick of sleep
 * gives there, and its beds: the place's link the gnome walks to (x across and toward the camera from the building's
 * middle: prod_guest addlink, the bedroom's 2 then 1), the way it lies (rotate_toangle: 5.05 and 1.65) and its bed's
 * clips (bedastart..: schlafen_bett_a_*, the second bed's _b_; a tent's: on the floor beside it).
 */
export const BEDS: Partial<Record<BuildingKind, { gain: number; beds: { x: number; z: number; angle: number; clip: "a" | "b" }[] }>> = {
  Zelt: { gain: NEED.sleepTent, beds: [] },
  Mittelalterschlafzimmer: { gain: NEED.sleepBed, beds: [{ x: -0.177, z: -0.893, angle: 5.05, clip: "a" }, { x: 2.027, z: -0.224, angle: 1.65, clip: "b" }] },
  // Luxusschlafzimmer.tcl: the double bed's two sides at links 3 and 4 (z_spare_procs.tcl: angles 1.57 4.71, clips
  // bed b a).
  Luxusschlafzimmer: { gain: NEED.sleepBedLuxury, beds: [{ x: 2.13, z: -0.77, angle: 1.57, clip: "b" }, { x: -2.11, z: -0.77, angle: 4.71, clip: "a" }] },
  // Industrieschlafzimmer.tcl: six beds at links 2 to 7 (z_spare_procs.tcl: angles 4.71 1.57 5.40 2.10 1.06 4.22,
  // clips bed a b a b b a).
  Industrieschlafzimmer: {
    gain: NEED.sleepBedIndustrial,
    beds: [
      { x: -1.34, z: -0.94, angle: 4.71, clip: "a" }, { x: 0.81, z: -0.71, angle: 1.57, clip: "b" }, { x: 2.22, z: -1.2, angle: 5.4, clip: "a" },
      { x: 3.83, z: 0.15, angle: 2.1, clip: "b" }, { x: -2.58, z: -0.8, angle: 1.06, clip: "b" }, { x: -4.63, z: -0.26, angle: 4.22, clip: "a" },
    ],
  },
};
/** A bed's clips in ticks (mann.3db schlafen_bett_a_start 15 frames, _end 14, at 10 a second); `ground` getting up
 * from the ground or in a tent (sparetime_slp_end: sleeptostand, mann.schlafen_zu_stand, 7 frames). */
export const BED_TICKS = { start: 15, end: 14, ground: 7 };
export const GUARD_MODES = ["near", "mid", "far"] as const;
export type GuardMode = (typeof GUARD_MODES)[number];
export const GUARD = { out: { near: 0, mid: 5, far: 10 } as Record<GuardMode, number>, see: 10, near: 6, stops: 10, scout: 20 };
export const DOOR_MODES = ["auto", "open", "closed"] as const;
export type DoorMode = (typeof DOOR_MODES)[number];
/** The farm's mushrooms (farm.tcl pilzplaces, across from its middle and in depth off it; `if {$pl<3}`: three at most). */
export const FARM_PILZ = { places: [-0.5, 0.8, -0.9, 1.2], /** Each place's depth off the farm's (pilzplaces' z). */ deep: [-1.7, -1.7, 0.6, 0.6], most: 3 };
/**
 * The farm breeds on by itself once a gnome has sown there (farm.tcl event0, its timer every 3 s): while fewer than
 * `most` of the kind are at the farm and at least `least` (two hamsters as parents, one caterpillar), a counter goes
 * up a step; past `due[0] − material · due[1] + rand · 5` steps one more comes and the counter starts over. The
 * material is 2 on the surface (above row 31), the ground's below it (ours: 1).
 */
export const FARM = {
  every: 30,
  surface: 31,
  due: { Pilz: [70, 15], Hamster: [60, 10], Raupe: [60, 12] },
  most: { Pilz: 3, Hamster: 5, Raupe: 6 },
  least: { Pilz: 0, Hamster: 2, Raupe: 1 },
} as const;
export type FarmKind = keyof typeof FARM.due;

/**
 * The squash trap's law (fallen.tcl): it looks every 3 s for enemies within 5 and then every 0.3 s for one right
 * under it (±0.5 across); it drops on it (attackpoints_sr 0.35, the victim trapped 3 s: get_trapped splat), rises
 * again after 3 s, drops again no sooner than 5 s after (RELOADTIME). In ticks.
 */
export const TRAP = { look: 3, damage: 0.35, rise: 30, reload: 50, kinds: ["Wuker", "Schwefelwuker", "Troll", "Spinne", "Kristallbrut", "Lavabrut", "Riesenhamster"] as string[] };

/**
 * The Medusa trap (fallen.tcl SteinfalleMedusa; its help page: it "turns every enemy trying to get past it into stone",
 * and "if a victim survives this attack, the medusa's spell will vanish after a while"). It hangs on the back wall
 * (set_placesnapmode 1), looks every 3 s for an enemy within 5 (enemies_near: gnomes of a clan at war, wukers, sulphur
 * wukers, trolls, crystal and lava brood; not the spider or the giant hamster) and, while one is near, every 0.3 s for
 * one right in front of it (its box ±0.5 across, ±1 up or down): its touch (attackpoints_sr 0.05) and get_trapped
 * petrify, then 3 s before the next (RELOADTIMEALL). One it turned is safe from it while it stays in front of it
 * (last_victims). An invisible gnome isn't found (no -cloaked 1). In ticks and tiles.
 */
export const MEDUSA = { look: 30, every: 3, near: 5, across: 0.5, up: 1, damage: 0.05, reload: 30, kinds: ["Wuker", "Schwefelwuker", "Troll", "Kristallbrut", "Lavabrut"] as string[] };

/**
 * Trapped (get_trapped splat by a squash trap or a piston, petrify by a Medusa trap; each kind's `state trapped`): the
 * victim's errand is gone (zwerg.tcl: gnome_failed_work, tasklist_clear) and nothing can be asked of it (the event
 * generator answers nothing for a trapped one) while it goes down (its clip to the frame it holds), lies or stands so
 * (3 s squashed, 30 s as stone: trap_time) and gets up. Petrified it is drawn as stone while it holds (a gnome's
 * set_stoned_textures, a creature's stone texture frame). Each kind's phases in ticks, from its script and clips:
 * - a gnome (zwerg.tcl): squashed plattmachfalle_aufstehen to frame 6 (wait 0.6), held, on from frame 7 (wait 1.0);
 *   stone medusa_tot to frame 6 (0.6), held, medusa_weiter from frame 13 (wait 1.4);
 * - the troll (troll.tcl): play_anim stehen_plattmach_tot (13 frames), stehen_plattmach_reanim (16) after; stone
 *   stehen_versteinert_tot to frame 30 (wait 3.0), held, and straight back (no clip);
 * - the wukers (wuker.tcl): hinten_get_schwer_b to frame 13 (wait 1.3), held, on from it (0.9); stone versteinert_a to
 *   frame 8 (0.8), held, straight back;
 * - the brood (brut.tcl): plattmach_tot (5 frames), plattmach_reanim (5); stone versteinert_tot (4), its _reanim (6);
 * - the spider (spinne.tcl): stehen_plattmach_tot (13), stehen_plattmach_reanim (7);
 * - the giant hamster (riesenhamster.tcl: its trap clip `dieminea` is none of its own): only the 3 s.
 */
export type TrapHow = "splat" | "petrify";
export interface TrapPhases { down: number; hold: number; up: number }
const SQUASHED = 30, STONE = 300;
export const TRAPPED: Record<TrapHow, Record<string, TrapPhases>> = {
  splat: {
    Zwerg: { down: 6, hold: SQUASHED, up: 10 },
    Troll: { down: 13, hold: SQUASHED, up: 16 },
    Wuker: { down: 13, hold: SQUASHED, up: 9 },
    Schwefelwuker: { down: 13, hold: SQUASHED, up: 9 },
    Kristallbrut: { down: 5, hold: SQUASHED, up: 5 },
    Lavabrut: { down: 5, hold: SQUASHED, up: 5 },
    Spinne: { down: 13, hold: SQUASHED, up: 7 },
    Riesenhamster: { down: 0, hold: SQUASHED, up: 0 },
  },
  petrify: {
    Zwerg: { down: 6, hold: STONE, up: 14 },
    Troll: { down: 30, hold: STONE, up: 0 },
    Wuker: { down: 8, hold: STONE, up: 0 },
    Schwefelwuker: { down: 8, hold: STONE, up: 0 },
    Kristallbrut: { down: 4, hold: STONE, up: 6 },
    Lavabrut: { down: 4, hold: STONE, up: 6 },
  },
};
/** A kind's phases (a gnome's for one without its own). */
export const trapPhases = (kind: string, how: TrapHow): TrapPhases => TRAPPED[how][kind] ?? TRAPPED[how].Zwerg;
export const trappedTicks = (kind: string, how: TrapHow) => {
  const p = trapPhases(kind, how);
  return p.down + p.hold + p.up;
};
/** Where a trapped one is: going down, held (as stone, if petrified), or getting up. */
export function trapPhase(kind: string, trapped: { how: TrapHow; t: number }): "down" | "hold" | "up" {
  const p = trapPhases(kind, trapped.how);
  return trapped.t < p.down ? "down" : trapped.t < p.down + p.hold ? "hold" : "up";
}
/** The traps a side puts up (fallen.tcl): set up at once, never struck down by a raid nor taken by its flag. */
export const isTrap = (kind: string) => kind === "Plattmachfalle" || kind === "SteinfalleMedusa";

/**
 * The sunken ship's pistons (Metallwelt.tcl TitanicKolben): the first starts a second after the level, each next one
 * a second later (init_timer); a round is the stamp's clip (titanic_kolben.stampfen, 1.2 s); a gnome within 1.2
 * across and 1 up or down (the query's box) loses 0.3. In ticks and tiles.
 */
export const PISTON = { first: 10, apart: 10, round: 12, across: 1.2, up: 1, damage: 0.3 };

/** The tick's place in a piston's round: 0 as it starts its stamp (the view runs the clip from it). */
export function pistonPhase(tick: number, k: number): number {
  const n = (tick - PISTON.first - k * PISTON.apart) % PISTON.round;
  return tick < PISTON.first + k * PISTON.apart ? -1 : n;
}

/**
 * Ladders (Diggles-Unity LADDER_ELEVATOR_DOOR_RE §1, GNOME_BEHAVIOR_COMPLETE_RE B.2): a ladder stands at the bottom of a
 * shaft and reaches up it while the shaft goes on, at most `range` tiles (set_ladderrange 22); one needs a shaft at
 * least `minSpan` high. On it a gnome climbs up 3.4 times as fast as up a bare
 * wall (leiter_hoch_loop 1.41 against the wall climb's 0.42 tiles a second) and slides down faster still (down to
 * 2.5 tiles a second). Our ticks per tile: `up`, `down`.
 */
// The owner, 2026-11-12 08:09: "You should be allowed to build ladder in short shafts", "Ladder has maximum length not
// minimum": the shortest of the nine (leiter_a, the rung table's slot 0) stands in any shaft from two tiles up, against
// Diggles-Unity's reading of the engine (slot 1 at least, a span of 8.296).
export const LADDER = { range: 22, minSpan: 2, up: 7, down: 2 };
/** The ladders by how far they reach (transport.tcl set_ladderrange: Leiter 22, Leiter_Metall 32; the crystal one 40). */
export const LADDERS: Record<string, number> = { Leiter: 22, Leiter_Metall: 32, Leiter_Kristall: 40 };
export const isLadder = (kind: string) => kind in LADDERS;
/**
 * The original's nine ladders (transport.3db leiter_a..i: each one's own model, never one stretched), their lengths in
 * tiles (the models' height × 0.005). A shaft's ladder is the first that reaches span + 1, cut at the shaft's top by
 * the view (the engine: the first entry of the height table above height + 1, docs/engine-re.md "Ladder length"; the
 * longest within span + 1.5, Diggles-Unity's reading, left a twelve-tile shaft with a ladder of ten: the owner 2026-11-15 "You
 * sure original wood ladder so short?").
 */
export const LADDER_LENGTHS = [5.431, 9.796, 13.764, 17.731, 21.699, 25.666, 29.634, 33.602, 37.57];
/** Which of the nine (0 = leiter_a) a ladder in a shaft of that span is. */
export function ladderSlot(span: number): number {
  const k = LADDER_LENGTHS.findIndex((l) => l >= span + 1);
  return k < 0 ? LADDER_LENGTHS.length - 1 : k;
}

/**
 * An elevator (transport.tcl Aufzug: its drive at a shaft's head, its cabin riding the shaft below; set_elevatorproperties
 * 1000 0 2.0: linear, 2 units a second, LADDER_ELEVATOR_DOOR_RE §2): ticks a tile, riding or fetched.
 */
export const ELEVATOR = {
  tile: 5,
  /**
   * The crystal elevator's (Kristallaufzug: set_elevatorproperties 1000 0 100.0 100.0 1, the same linear mode at 100
   * units a second): tiles a tick, fetched or ridden; a step on the way is still a tick at least, the rest of a tick's
   * tiles are gone at once.
   */
  beam: 10,
  /**
   * The steam elevator's (Dampfaufzug: set_elevatorproperties 1000 1 0.2 0.4; "much faster than a regular one" in its
   * help page): the engine's accelerating mode (the engine, docs/engine-re.md "The steam elevator's cabin"). Each
   * logic tick the cabin's speed (tiles a second) grows by `gain` while it could still stop before its floor, else
   * drops by `brake`, never under `crawl` (brake / 2 + 0.01) on its way; there is no top speed. `nominal` is the
   * ticks a tile a way's cost counts (a ten-tile ride, start to stop, takes 39 ticks, a thirty-tile one 67; the
   * wooden cabin 50 and 150; over one tile the steam cabin is the slower, 12 ticks to 5).
   */
  steam: { gain: 0.2, brake: 0.4, crawl: 0.21, nominal: 4 },
  /** Open tiles a shaft needs under the drive (the placement's least span, DAT_00737428 = 3.0). */
  minSpan: 3,
};
/**
 * One logic tick of a steam cabin at height `y` going `v` tiles a second towards `target` (the engine's mode 1):
 * faster while the way it would still need to stop (its speed and each lesser one down the brake's steps, a tick
 * each) is shorter than what is left, slower else; at its floor when it has passed it or is within a tick's tenth
 * and down at the crawl.
 */
export function steamTick(y: number, v: number, target: number): [number, number] {
  const { gain, brake, crawl } = ELEVATOR.steam;
  const dt = TICK_MS / 1000;
  if (y === target && v === 0) return [y, 0];
  const dir = v >= 0 ? 1 : -1;
  const want = target < y ? -1 : 1;
  let speedUp = false;
  if (dir === want) {
    let left = Math.abs(v) + gain;
    let way = left * dt;
    while (left > 0) (left = Math.max(0, left - brake)), (way += left * dt);
    speedUp = way < Math.abs(target - y);
  }
  if (speedUp) v += gain * dir;
  else if (Math.abs((v -= brake * dir)) < crawl) v = crawl * want;
  y += v * dt;
  if (((y <= target ? 1 : -1) !== want || Math.abs(target - y) < dt) && Math.abs(v) <= crawl) return [target, 0];
  return [y, v];
}


/**
 * Setting a box up (Scripts/classes/zwerg/z_work_common.tcl prod_buildup_rep, get_buildanim_count): each of the
 * stages 0..steps takes (1 - e) × (8 + steps × 0.7) hammer blows, e the gnome's exp_Transport plus 0.3 × its skill in
 * the building's material, held to 0.1..0.8. Packing walks the stages back (prod_builddown_rep). A blow's length is
 * The engine's: `blow` seconds is our pick. Each stage gives tttgain_buildup 0.0018 exp_Transport.
 */
export const SETUP = { blow: 0.5, gain: 0.0018 };

/**
 * After a direct order (docs/original-gameplay.md, Controls): for `shield` seconds no automatic attacks
 * (z_events.tcl evt_task_attack, "recent userevent", 15 s); done, it stands `rest` seconds (our pick)
 * before the colony's jobs may take it, so a series of hand orders isn't interrupted.
 */
/**
 * The original's pace of handing out work (the planner CProdPlannerMgr, decompiled: docs/engine-re.md "The
 * dispatcher's timing"): a gnome's cooldown is 2 ticks (0.2 s) after a job and at least 20 (2 s) when its task list
 * runs empty, so it lingers `linger` ticks (min..max) before it looks for the next; and a dig mark has no radius (the
 * allocator's `need² · 500 + 20` is always replaced by FLT_MAX: the best path wins at any distance). What makes the
 * original's colony slow is elsewhere: the dig swing's chance, the walk, the scripts' own pauses and the gnomes' spare
 * time (the owner 11-08 20:59 "they hang around, do their thing, and sometimes get round to what you want").
 */
// (The radius is for the jobs the planner does bound, felling a marked mushroom: 12 tiles, a tile more per half second
// idle. A dig mark has none, as the original's.)
export const DISPATCH = { linger: [2, 20] as [number, number], radius: 12, grow: 1 };

export const USER = { shield: 15 * TICKS_PER_S, rest: 5 * TICKS_PER_S };
export const setupTicks = (kind: BuildingKind) => {
  const n = BUILDINGS[kind].steps;
  return Math.round((n + 1) * (8 + n * 0.7) * SETUP.blow * TICKS_PER_S);
};

export interface ProductDef {
  material: Partial<Record<ItemKind, number>>;
  /** How many one making gives (tttnumber2produce_*; kitchens and fireplaces only). */
  count: number;
  /** Seconds to make. */
  time: number;
  skill: Skill;
  /** Experience needed before it can be invented here (tttinvent_*); none: known once the building stands. */
  invent?: Partial<Record<Skill, number>>;
}

export const PRODUCTS: Partial<Record<ProductKind, ProductDef>> = {
  // The bar's running (techtreetunes.tcl tttmaterial_Barbetrieb {Bier x8}, tttgain {exp_Service 0.01}): never done, it
  // makes nothing; its material is the beer behind the counter (bar.ts).
  Barbetrieb: { material: { Bier: 8 }, count: 0, time: 1, skill: "Service" },
  Grillpilz: { material: { Pilzhut: 1 }, count: 2, time: 8, skill: "Nahrung" },
  Grillhamster: { material: { Hamster: 1 }, count: 2, time: 10, skill: "Nahrung", invent: { Nahrung: 0.039 } },
  // The kitchen's (tttnumber2produce_Grillpilz_ 3, _Grillhamster_ 3, _Raupensuppe_ 2; tttinvent_Grillhamster_ 0.039,
  // _Raupensuppe_ 0.139): three from what the fire makes two of.
  Grillpilz_: { material: { Pilzhut: 1 }, count: 3, time: 8, skill: "Nahrung" },
  Grillhamster_: { material: { Hamster: 1 }, count: 3, time: 10, skill: "Nahrung", invent: { Nahrung: 0.039 } },
  Raupensuppe_: { material: { Raupe: 1 }, count: 2, time: 10, skill: "Nahrung", invent: { Nahrung: 0.139 } },
  // The industrial kitchen's (tttnumber2produce 3 3 2, Pilzbrot__ 4, Raupenschleimkuchen__ 2; tttinvent_Pilzbrot__
  // 0.25, _Raupenschleimkuchen__ 0.3).
  Grillpilz__: { material: { Pilzhut: 1 }, count: 3, time: 8, skill: "Nahrung" },
  Grillhamster__: { material: { Hamster: 1 }, count: 3, time: 10, skill: "Nahrung", invent: { Nahrung: 0.039 } },
  Raupensuppe__: { material: { Raupe: 1 }, count: 2, time: 10, skill: "Nahrung", invent: { Nahrung: 0.139 } },
  Pilzbrot__: { material: { Pilzhut: 1 }, count: 4, time: 8, skill: "Nahrung", invent: { Nahrung: 0.25 } },
  Raupenschleimkuchen__: { material: { Raupe: 1, Pilzhut: 1 }, count: 2, time: 10, skill: "Nahrung", invent: { Nahrung: 0.3 } },
  Keule: { material: { Pilzstamm: 2, Stein: 1 }, count: 1, time: 12, skill: "Stein", invent: { Stein: 0.009, Kampf: 0.009 } },
  Steinschleuder: { material: { Pilzstamm: 1, Stein: 1 }, count: 1, time: 12, skill: "Stein", invent: { Stein: 0.039 } },
  Hamster: { material: { Hamster: 2 }, count: 3, time: 30, skill: "Nahrung" },
  // farm.tcl: tttmaterial_Pilz {Pilzhut} (try_pilzinitial takes a cap), a gnome sows (farmsow) and a mushroom comes up
  // at one of the farm's four places, three at most; tttmaterial_Raupe {Raupe}: the one worm stays and another comes.
  // tttmaterial_Energie {Pilzhut}: a cap fed to the wheel's hamster (prod_actions_Pilzhut: workatfire one to three times).
  Energie: { material: { Pilzhut: 1 }, count: 1, time: 6, skill: "Nahrung" },
  // tttmaterial_Energie__ {Kohle}: a lump of coal into the steam engine's fire (dampfmaschine.tcl prod_actions_Kohle).
  Energie__: { material: { Kohle: 1 }, count: 1, time: 8, skill: "Metall" },
  // tttmaterial_Energie___ {Kristall}: a crystal into the reactor (reaktor.tcl).
  Energie___: { material: { Kristall: 1 }, count: 1, time: 8, skill: "Energie" },
  // The luxury kitchen's (luxuskueche.tcl; tttnumber2produce as the industrial kitchen's; tttinvent_*___).
  Raupensuppe___: { material: { Raupe: 1 }, count: 2, time: 10, skill: "Nahrung", invent: { Nahrung: 0.139 } },
  Pilzbrot___: { material: { Pilzhut: 1 }, count: 4, time: 8, skill: "Nahrung", invent: { Nahrung: 0.25 } },
  Raupenschleimkuchen___: { material: { Raupe: 1, Pilzhut: 1 }, count: 2, time: 10, skill: "Nahrung", invent: { Nahrung: 0.3 } },
  Gourmetsuppe___: { material: { Hamster: 1, Raupe: 1, Pilzhut: 1, Golderz: 1 }, count: 3, time: 10, skill: "Nahrung", invent: { Nahrung: 0.35 } },
  Hamstershake___: { material: { Hamster: 1 }, count: 2, time: 10, skill: "Nahrung", invent: { Nahrung: 0.4 } },
  // tttmaterial_Titanic_abpumpen "[Xmal Kohle 30]": thirty lumps of coal start the sunken ship's pump.
  Titanic_abpumpen: { material: { Kohle: 30 }, count: 1, time: 8, skill: "Metall" },
  // The temple's bringing back (tttmaterial_Wiederbelebung {Zipfelmuetze Hamster Gold Gold Gold Gold Kristallerz
  // Kristallerz}, tttinvent {{exp_Energie 0.35} {exp_Service 0.2} {exp_Transport 0.15}}): no product, the cap's gnome
  // stands up again (tempel.tcl, z_work_prod.tcl prod_ressurection).
  Wiederbelebung: { material: { Zipfelmuetze: 1, Hamster: 1, Gold: 4, Kristallerz: 2 }, count: 0, time: 14, skill: "Energie", invent: { Energie: 0.35, Service: 0.2, Transport: 0.15 } },
  // The smelter's iron (tttmaterial_Eisen: three stems for the fire and two lumps of iron ore; tttinvent_Eisen {}).
  Eisen: { material: { Pilzstamm: 3, Eisenerz: 2 }, count: 1, time: 30, skill: "Metall" },
  // The blast furnace's (tttmaterial_Eisen_ {Kohle Kohle Eisenerz Eisenerz Eisenerz}, tttnumber2produce_Eisen_ 3:
  // three bars of the same iron; tttmaterial_Gold {Golderz Golderz Kohle}).
  Eisen_: { material: { Kohle: 2, Eisenerz: 3 }, count: 3, time: 30, skill: "Metall" },
  // tttinvent_Gold {{exp_Metall 0.3} {exp_Energie 0.04}}.
  Gold: { material: { Golderz: 2, Kohle: 1 }, count: 1, time: 30, skill: "Metall", invent: { Metall: 0.3, Energie: 0.04 } },
  // The smithy's arms (tttmaterial_Schild {Stein Eisen}, tttinvent_Schild {}: known with the smithy, tttpreinv_Schmiede;
  // tttmaterial_Streitaxt {Pilzstamm Eisen Eisen}, tttinvent_Streitaxt {exp_Metall 0.04} {exp_Kampf 0.12}).
  Schild: { material: { Stein: 1, Eisen: 1 }, count: 1, time: 14, skill: "Metall" },
  Streitaxt: { material: { Pilzstamm: 1, Eisen: 2 }, count: 1, time: 14, skill: "Metall", invent: { Metall: 0.04, Kampf: 0.12 } },
  // The weapon smithy's (tttmaterial_Schwert {Kohle Eisen Kohle Eisen Eisen}, tttinvent_Schwert {}: known with it;
  // tttmaterial_Metallschild {Kohle Eisen Eisen Eisen}, tttinvent_Metallschild {exp_Metall 0.15} {exp_Kampf 0.15}).
  Schwert: { material: { Kohle: 2, Eisen: 3 }, count: 1, time: 14, skill: "Metall" },
  Metallschild: { material: { Kohle: 1, Eisen: 3 }, count: 1, time: 14, skill: "Metall", invent: { Metall: 0.15, Kampf: 0.15 } },
  // tttmaterial_PfeilUndBogen {Pilzstamm Pilzstamm Eisen}, tttinvent_PfeilUndBogen {exp_Holz 0.059} {exp_Metall 0.039} {exp_Kampf 0.069}.
  PfeilUndBogen: { material: { Pilzstamm: 2, Eisen: 1 }, count: 1, time: 14, skill: "Metall", invent: { Holz: 0.059, Metall: 0.039, Kampf: 0.069 } },
  Pilz: { material: { Pilzhut: 1 }, count: 1, time: 30, skill: "Nahrung", invent: { Holz: 0.119, Nahrung: 0.089 } },
  Raupe: { material: { Raupe: 1 }, count: 2, time: 30, skill: "Nahrung", invent: { Nahrung: 0.179 } },
  // brauerei.tcl prod_item_actions: beer comes out twice (prod_createproduct_rndrot twice "if {$item==\"Bier\"}").
  // tttmaterial_Holzkiepe {Pilzstamm}, tttinvent {{exp_Holz 0.059} {exp_Transport 0.059}}: at the chopping block.
  Holzkiepe: { material: { Pilzstamm: 1 }, count: 1, time: 10, skill: "Holz", invent: { Holz: 0.059, Transport: 0.059 } },
  // tttmaterial_Reithamster {Hamster Pilzhut Pilzstamm}, tttinvent {{exp_Holz 0.109} {exp_Transport 0.119}}: at the
  // carpenter's.
  Reithamster: { material: { Hamster: 1, Pilzhut: 1, Pilzstamm: 1 }, count: 1, time: 12, skill: "Holz", invent: { Holz: 0.109, Transport: 0.119 } },
  Bier: { material: { Pilzhut: 2, Pilzstamm: 1 }, count: 2, time: 14, skill: "Nahrung" },
  Kleiner_Heiltrank: { material: { Pilzhut: 2, Raupe: 1, Pilzstamm: 1 }, count: 1, time: 16, skill: "Nahrung", invent: { Nahrung: 0.08, Kampf: 0.05 } },
  ...techItems((t) => t.product),
  ...(Object.fromEntries(Object.entries(TECH_SERVICES).map(([k, t]) => [k, t.product])) as unknown as Record<TechService, ProductDef>),
};

// What a workshop's list names but the game doesn't have yet is left out of it (the lists come whole from the
// tech tree: tech.ts), so an order can only ever name a thing that can be made.
for (const d of Object.values(BUILDINGS)) {
  // (Nor a thing made of what the game hasn't: the hoverboard's crystal comes with the crystal world.)
  const makeable = (k: string) => k in BUILDINGS || (k in PRODUCTS && Object.keys((PRODUCTS as Record<string, ProductDef>)[k].material).every((m) => (ITEMS as readonly string[]).includes(m)));
  d.items = d.items.filter(makeable).filter((k) => !(k in BUILDINGS) || Object.keys(BUILDINGS[k as BuildingKind].material).every((m) => (ITEMS as readonly string[]).includes(m)));
  d.preinv = d.preinv.filter((k) => k in BUILDINGS || k in PRODUCTS);
}

/** Inventing a building at the fireplace (tttinvent_Hauklotz {{exp_Holz 0.008}}, tttinvent_Steinmetz {{exp_Stein 0.026}}). */
export const INVENT: Partial<Record<BuildingKind, Partial<Record<Skill, number>>>> = {
  Hauklotz: { Holz: 0.008 },
  Steinmetz: { Stein: 0.026 },
  // tttinvent_Plattmachfalle {{exp_Stein 0.089} {exp_Kampf 0.019}}.
  Plattmachfalle: { Stein: 0.089, Kampf: 0.019 },
  // tttinvent_SteinfalleMedusa {{exp_Stein 0.4} {exp_Kampf 0.4}}.
  SteinfalleMedusa: { Stein: 0.4, Kampf: 0.4 },
  Farm: { Holz: 0.049, Nahrung: 0.029 },
  Schreinerei: { Holz: 0.129 },
  Holztuer: { Holz: 0.079 },
  Metalltuer: { Metall: 0.179 },
  // tttinvent_Aufzug {{exp_Holz 0.25} {exp_Transport 0.1}}.
  Aufzug: { Holz: 0.25, Transport: 0.1 },
  Brauerei: { Holz: 0.069, Nahrung: 0.15 },
  // tttinvent_Bar {{exp_Holz 0.25} {exp_Nahrung 0.05}}.
  Bar: { Holz: 0.25, Nahrung: 0.05 },
  Wachhaus: { Holz: 0.049, Kampf: 0.009 },
  Tischlerei: { Holz: 0.17 },
  // tttinvent_Schmelze {exp_Stein 0.19} {exp_Metall 0.019}.
  Schmelze: { Stein: 0.19, Metall: 0.019 },
  // tttinvent_Schmiede {exp_Stein 0.069} {exp_Metall 0.049}; _Leiter_Metall {exp_Metall 0.099} {exp_Transport 0.049}.
  Schmiede: { Stein: 0.069, Metall: 0.049 },
  // tttinvent_Dampfhammer {{exp_Metall 0.15}}; tttinvent_Hochofen {{exp_Metall 0.25} {exp_Energie 0.05}}.
  Dampfhammer: { Metall: 0.15 },
  // tttinvent_Waffenschmiede {{exp_Metall 0.05} {exp_Kampf 0.1}}.
  Waffenschmiede: { Metall: 0.05, Kampf: 0.1 },
  Hochofen: { Metall: 0.25, Energie: 0.05 },
  // tttinvent_Dampfmaschine {{exp_Metall 0.1}}.
  Dampfmaschine: { Metall: 0.1 },
  Leiter_Metall: { Metall: 0.099, Transport: 0.049 },
  // tttinvent_Leiter_Kristall {exp_Stein 0.30} {exp_Transport 0.149}.
  Leiter_Kristall: { Stein: 0.3, Transport: 0.149 },
  Mittelalterwohnzimmer: {},
  Mittelalterbad: {},
  // tttinvent_Mittelalterkueche {} (and the living room's, the bath's).
  Mittelalterkueche: {},
  // tttinvent_Mittelalterschlafzimmer {}.
  Mittelalterschlafzimmer: {},
  // tttinvent_Laufrad {}: no experience needed.
  Laufrad: {},
  Lager: { Holz: 0.179, Transport: 0.109 },
  // tttinvent_Grabstein {}: invented like the rest, but anyone can.
  Grabstein: {},
  ...tech((t) => t.invent),
};
/**
 * How an invention is thought out (z_work_common.tcl prod_invent): the gnome plays erfinden_a/b/c (31 frames each)
 * in the order the string at its experience says, then erfinden_geschafft (28 frames), at the engine's 10 frames a
 * second (CAnimCtrl::GetFrameIdx, Diggles-Unity ANIMATION_CONTROLLER.md). Experience = how far its skills are past
 * what the invention needs, summed, times 80, at most 10; with no need, 4.
 */
export const INVENT_PLANS = ["aabaacaba", "aabaacaba", "abaacaba", "aabaaca", "aabaca", "abaca", "aaba", "aba", "aa", "a", "a"];
export const INVENT_FRAMES = { think: 31, done: 28 };

// ---- hats ------------------------------------------------------------------------------------------------

/** The hats a gnome wears (classes/items/muetzen.tcl: Dummy_Muetze_<hat>_a for men, _b for women; "" the plain one). */
export const HATS = ["", "dienstleistung", "stein", "holz", "metall", "nahrung", "energiemagie", "arbeitslos", "kampf_01", "kampf_02", "kampf_03"] as const;
export type Hat = (typeof HATS)[number];
/**
 * What a thing is (def_class's category: rohstoffe.tcl, transport.tcl, work/*.tcl; weapons are metal by
 * SetWeaponClasses; Pilzstamm and the box none): making it wears that category's hat.
 */
export const CATEGORY: Record<string, "food" | "wood" | "stone" | "metal" | "none"> = {
  Pilz: "food", Pilzhut: "food", Grillpilz: "food", Grillhamster: "food", Hamster: "food", Raupe: "food", Stein: "stone",
  Keule: "metal", Steinschleuder: "wood", Pilzstamm: "none", Kiste: "none", Bier: "food", Kleiner_Heiltrank: "none", Holzkiepe: "wood", Reithamster: "wood",
  Axt_1: "metal", Axt_2: "metal", Axt_unq_1: "metal", Schwert_1: "metal", Schwert_2: "metal", Fuchsschwanz: "stone", Gold: "metal", Golderz: "stone", Kohle: "stone", Eisenerz: "stone", Kristallerz: "stone", Eisen: "metal", Schild: "metal", Streitaxt: "metal", Schwert: "metal", Metallschild: "metal", PfeilUndBogen: "wood", Waffenschmiede: "metal", Heiltrank: "none", Jungbrunnentrank: "none", Pilzbrot: "food",
  Schild_1: "metal", Dolch_2: "metal", Schild_2: "metal", Schild_unq_1: "metal", Schild_unq_2: "metal", Schwert_3: "metal", Axt_3: "metal", Axt_unq_2: "metal", Amulett_1: "metal", Grosser_Heiltrank: "none", Ring_Des_Wassers: "none", Drachen_Ei: "none",
  Schild_3: "metal", Schwert_4: "metal", Axt_unq_3: "metal", Amulett_2: "metal", Amulett_3: "metal", Ring_Der_Magie: "none", Bild1: "none", Bild2: "none", Bild3: "none", Bild4: "none", Bild5: "none", Bild6: "none", Bild7: "none", Bild8: "none",
  Axt_4: "metal", Axt_unq_4: "metal", Ring_Des_Feuers: "none", GleipnirHammer: "none", Gleipnir: "none",
  Feuerstelle: "wood", Zelt: "wood", Hauklotz: "wood", Steinmetz: "stone", Farm: "wood", Lager: "wood", Grenzstein: "stone", Grabstein: "stone", Leiter: "metal", Plattmachfalle: "stone", SteinfalleMedusa: "stone", Schreinerei: "wood", Brauerei: "wood", Bar: "wood", Aufzug: "wood", Wachhaus: "wood", Laufrad: "wood", Energie: "none", Energie__: "none", Eisen_: "metal", Dampfmaschine: "metal", Dampfhammer: "metal", Hochofen: "metal", Metalltuer: "metal", Tischlerei: "wood", Schmelze: "metal", Schmiede: "metal", Leiter_Metall: "metal", Mittelalterschlafzimmer: "wood", Mittelalterkueche: "wood", Mittelalterwohnzimmer: "wood", Mittelalterbad: "wood", Raupensuppe: "food", Grillpilz_: "food", Grillhamster_: "food", Raupensuppe_: "food", Holztuer: "metal", Zipfelmuetze: "none",
  ...tech((t) => t.category), ...techItems((t) => t.category),
};
/** get_nameofmuetze_proc's table: a category's hat (none: the plain one, "MuetzeWarning"). */
export const CATEGORY_HAT: Record<string, Hat> = { food: "nahrung", wood: "holz", stone: "stein", metal: "metall", none: "" };
/** The fighting helmet by fighting experience (exp_Kampf under 0.15, under 0.30, more). */
export const fightHat = (kampf: number): Hat => (kampf < 0.15 ? "kampf_01" : kampf < 0.3 ? "kampf_02" : "kampf_03");
/**
 * A change of hats (prod_change_muetze: muetze_ab then muetze_auf) in ticks, at 10 frames a second: on the floor
 * hut_ab_kopf 5 + hut_ab_hand 5 + hut_auf_weg 7 + hut_auf_hand 4 + hut_auf_kopf 5 frames; on a wall or ladder
 * wand_muetze_ab 9 + wand_muetze_auf 9. The old hat goes with the first clip, the new one comes with the last.
 */
export const HAT_CHANGE = {
  ground: [5, 5, 7, 4, 5].map((f) => (f * TICKS_PER_S) / 10),
  wall: [9, 9].map((f) => (f * TICKS_PER_S) / 10),
};
/** Idle this long (half-second thinks) in working time and it puts on the jobless cap (z_work_states, idletimeout > 10). */
export const JOBLESS_THINKS = 20;

/** The bar keeper's experience a round served (tttgain_Barbetrieb {exp_Service 0.01}). */
export const GAIN = 0.01;

/**
 * Experience a making gives its maker (techtreetunes.tcl tttgain_<thing>, ours of its skills: exp_Energie and
 * exp_Metall are not in the jungle), a building's when its box is made; felling a mushroom gives tttgain_Pilz.
 */
export const GAINS: Record<string, Partial<Record<Skill, number>>> = {
  Feuerstelle: { Holz: 0.01, Stein: 0.01 }, Zelt: { Holz: 0.02 }, Hauklotz: { Holz: 0.03 }, Steinmetz: { Holz: 0.01, Stein: 0.03 }, Farm: { Holz: 0.04 },
  Lager: { Holz: 0.1 }, Grenzstein: { Stein: 0.005 }, Grabstein: { Stein: 0.03 }, Leiter: { Holz: 0.02 }, Plattmachfalle: { Stein: 0.02 }, SteinfalleMedusa: { Stein: 0.03 }, Schreinerei: { Holz: 0.06 },
  Dampfmaschine: { Metall: 0.05, Energie: 0.05 }, Dampfhammer: { Metall: 0.07 }, Hochofen: { Metall: 0.1, Energie: 0.05 }, Eisen_: { Metall: 0.02, Energie: 0.006 }, Gold: { Metall: 0.02, Energie: 0.015 }, Energie__: {}, Titanic_abpumpen: { Metall: 0.005 }, Wiederbelebung: { Energie: 0.05, Service: 0.02 },
  Schmiede: { Stein: 0.03 }, Leiter_Metall: { Metall: 0.02 }, Leiter_Kristall: { Stein: 0.01 }, Energie___: { Energie: 0.1 }, Raupensuppe___: { Nahrung: 0.015 }, Pilzbrot___: { Nahrung: 0.01 }, Raupenschleimkuchen___: { Nahrung: 0.015 }, Gourmetsuppe___: { Nahrung: 0.03 }, Hamstershake___: { Nahrung: 0.015 }, Schild: { Metall: 0.01 }, Streitaxt: { Metall: 0.02 }, Waffenschmiede: { Metall: 0.05 }, Schwert: { Metall: 0.04 }, Metallschild: { Metall: 0.02 }, PfeilUndBogen: { Holz: 0.01, Metall: 0.03 },
  Schmelze: { Stein: 0.04, Energie: 0.02 }, Eisen: { Metall: 0.016, Energie: 0.004 },
  Laufrad: {}, Tischlerei: { Holz: 0.12 }, Mittelalterkueche: { Holz: 0.1 }, Mittelalterwohnzimmer: { Holz: 0.12 }, Mittelalterbad: { Holz: 0.07 },
  Mittelalterschlafzimmer: { Holz: 0.1 }, Wachhaus: { Holz: 0.03 }, Holztuer: { Holz: 0.03 }, Metalltuer: { Metall: 0.05 }, Aufzug: { Holz: 0.04 }, Bar: { Holz: 0.1 }, Brauerei: { Holz: 0.05 },
  Grillpilz: { Nahrung: 0.012 }, Grillhamster: { Nahrung: 0.018 }, Grillpilz_: { Nahrung: 0.015 }, Grillhamster_: { Nahrung: 0.02 }, Raupensuppe_: { Nahrung: 0.022 },
  Grillpilz__: { Nahrung: 0.015 }, Grillhamster__: { Nahrung: 0.02 }, Raupensuppe__: { Nahrung: 0.02 }, Pilzbrot__: { Nahrung: 0.01 }, Raupenschleimkuchen__: { Nahrung: 0.02 },
  Keule: { Stein: 0.01 }, Steinschleuder: { Stein: 0.01 }, Hamster: { Nahrung: 0.002 }, Energie: {}, Pilz: { Holz: 0.01 }, Raupe: { Nahrung: 0.002 },
  Holzkiepe: { Holz: 0.012 }, Reithamster: { Holz: 0.01, Nahrung: 0.005 }, Bier: { Nahrung: 0.003, Service: 0.002 }, Kleiner_Heiltrank: {},
  ...tech((t) => t.gains), ...techItems((t) => t.gains),
};
/**
 * The gains of making `item` given to a gnome (z_work_prod.tcl prod_exp): each × its clan's factor (clan_exp_factor;
 * 1 in the campaign for the player's own), and only while the skill is under a hundred times that gain: a thing
 * teaches up to its own level (a boundary stone's 0.005 no further than 0.5, a hamster's 0.002 than 0.2). Felling
 * (z_procs.tcl, `capped` false) has no such limit.
 */
export function gainFrom(xp: Record<Skill, number>, item: string, factor: Partial<Record<Skill, number>> = {}, capped = true) {
  for (const [k, v] of Object.entries(GAINS[item] ?? {}) as [Skill, number][]) {
    const gain = v * (factor[k] ?? 1);
    if (!capped || (xp[k] ?? 0) < gain * 100) learn(xp, k, gain);
  }
}
/**
 * A gnome's experience is one budget (the engine's add_expattrib, docs/engine-re.md "Skill growth"): the skill grows,
 * and when all of them together pass atr_ExpMax (genattribs.tcl: 1 by default) every one is scaled down to fit, so a
 * gnome that learns one thing past its budget forgets a little of the others. Our one fighting skill stands for the
 * original's five exp_F_*, which are in the budget (their sum is its exp_Kampf, 0..2).
 */
export const EXP_MAX = 1;
/** A gnome's own budget: a child's is the larger of its parents' and 0.2 more, up to the attribute's 2
 * (z_spare_reprod.tcl store_parents_attribs: hmax + 0.2; genattribs.tcl `def_attrib atr_ExpMax 0 2 1`), kept beside
 * the skills in the same record, as the fighting parts are. */
export const EXP_BRED = { more: 0.2, most: 2 };
export const expMax = (xp: Record<Skill, number>) => (xp as unknown as Record<string, number>).Max ?? EXP_MAX;
export function learn(xp: Record<Skill, number>, k: Skill, v: number) {
  practise(xp, k, v);
  const max = expMax(xp);
  let sum = 0;
  for (const s of SKILLS) sum += xp[s] ?? 0;
  if (sum > max) for (const s of SKILLS) if (xp[s] > 0) xp[s] *= max / sum;
}
/**
 * The original's five fighting skills (genattribs.tcl exp_F_Kungfu, exp_F_Sword, exp_F_Twohanded, exp_F_Defense,
 * exp_F_Ballistic), each trained by the weapon in hand (init/fight.tcl fight_weapon: none kungfu, Keule sword,
 * Steinschleuder ballistic); exp_Kampf is their sum. Ours keeps the sum as the skill the rules count with and the
 * parts beside it in the same record, for the lists (2026-11-13: bare hands train Kung-fu, not "Walka").
 */
export const FIGHT_PARTS = ["F_Kungfu", "F_Sword", "F_Twohanded", "F_Defense", "F_Ballistic"] as const;
export type FightPart = (typeof FIGHT_PARTS)[number];
export const WEAPON_PART: Record<string, FightPart> = { none: "F_Kungfu", Keule: "F_Sword", Steinschleuder: "F_Ballistic", Axt_1: "F_Sword", Schwert_1: "F_Sword", Axt_unq_1: "F_Sword", Schwert_2: "F_Twohanded", Axt_2: "F_Twohanded", Streitaxt: "F_Twohanded", Schwert: "F_Sword", PfeilUndBogen: "F_Ballistic", Dolch_2: "F_Sword", Axt_3: "F_Sword", Axt_unq_2: "F_Twohanded", Schwert_3: "F_Twohanded", Schwert_4: "F_Sword", Axt_unq_3: "F_Sword", Buechse: "F_Ballistic", Lichtschwert: "F_Twohanded", Axt_4: "F_Twohanded", Axt_unq_4: "F_Twohanded", AK47: "F_Ballistic", MP5: "F_Ballistic", M4: "F_Ballistic", Para: "F_Ballistic", M3_super_90: "F_Ballistic", Duals: "F_Ballistic", Awp: "F_Ballistic", Deagle: "F_Ballistic" };
/** A blow's (or a book's) fighting experience: into the sum, and as much into the weapon's own skill. */
export function learnFight(xp: Record<Skill, number>, part: FightPart, v: number) {
  const parts = xp as unknown as Record<string, number>;
  // A gnome from before the parts: what it knows was learnt with its hands, mostly.
  if (xp.Kampf > 0 && !FIGHT_PARTS.some((k) => parts[k] > 0)) parts.F_Kungfu = xp.Kampf;
  parts[part] = Math.max(0, (parts[part] ?? 0) + v);
  learn(xp, "Kampf", v);
}
/** The five as the lists show them: in the proportions learnt, together the sum (the budget may have scaled it). */
export function fightParts(xp: Record<Skill, number>): Record<FightPart, number> {
  const parts = xp as unknown as Record<string, number>;
  const raw = FIGHT_PARTS.map((k) => parts[k] ?? 0);
  const sum = raw.reduce((a, b) => a + b, 0);
  const out = {} as Record<FightPart, number>;
  FIGHT_PARTS.forEach((k, i) => (out[k] = sum > 0 ? Math.min(1, (raw[i] / sum) * xp.Kampf) : k === "F_Kungfu" ? Math.min(1, xp.Kampf) : 0));
  return out;
}
/** The engine's plain add_attrib (a dug piece's exp_Stein in dig_execute, a setting-up step's exp_Transport in
 * prod_buildup_rep): the skill grows within its own range and the budget is not looked at until the next `learn`. */
export function practise(xp: Record<Skill, number>, k: Skill, v: number) {
  xp[k] = Math.max(0, Math.min(k === "Kampf" ? 2 : 1, (xp[k] ?? 0) + v));
}
/**
 * What each clan learns faster and slower, by race (techtreetunes.tcl ttt_<clan>_clanexp, z_procs.tcl clan_exp_factor:
 * the gnome's own clanname, z_methods.tcl init): the Wiggles (the colony's, ttt_clanexp) all alike, the Voodoos food,
 * the Knockers stone and metal, the Brains energy and service, the Vampires fighting. Until 2026-12-03 every computer
 * clan learnt as the Voodoos.
 */
export const CLAN_EXP: readonly Partial<Record<Skill, number>>[] = [{}, { Nahrung: 1.3, Holz: 1.1, Kampf: 0.9 }, { Stein: 1.2, Metall: 1.1 }, { Energie: 1.2, Service: 1.1 }, { Kampf: 1.2, Nahrung: 0.8 }];
/** techtreetunes.tcl tttgain_supply (z_procs.tcl exp_transp_increase): exp_Transport for a material handed into a
 * workplace (z_work_common.tcl) and for a box carried to where it is set up (unpack_pos_unfixed). */
export const SUPPLY_GAIN = 0.003;

// ---- the colony brain's stock targets (new design) --------------------------------------------------------

/** Cooked food to keep per gnome, and caps to keep for cooking. */
export const STOCK = { foodPerGnome: 2, caps: 2 };

// ---- creatures and fights -----------------------------------------------------------------------------------

/**
 * The player's aggressivity at the start (init/classinit.tcl `def_attrib PlayerAggressivity 0 1 0.5`). A monster a
 * template places shows up only when it is inside the monster's editor range (misc/aggr_events.tcl
 * evt_timer_aggrcheck): the jungle's placed trolls ask for 0.75 and more, so a new colony meets none of them. In the
 * campaign it moves as the colony fights (aggr.ts).
 */
export const START_AGGRESSIVITY = 0.5;

export const CREATURE_KINDS = ["Hamster", "Raupe", "Troll", "Wuker", "Schwefelwuker", "Alienpflanze", "Fresspflanze", "Krake", "Drache", "Drachenbaby", "Spinne", "Kristallbrut", "Riesenhamster", "Lavabrut", "Fenris", "FenrisFuss", "Riesenelfe", "ElfenFluegelA", "ElfenFluegelB", "ElfenFluegelC", "ElfenFluegelD", "Holzpuppe", "Trainingspuppe"] as const;
export type CreatureKind = (typeof CREATURE_KINDS)[number];

/** The ones that fight gnomes (genericfight.tcl, fight.tcl's kungfu tables): the others run off or crawl. */
/** (The octopus is one; the dragon fights only who strikes it and its baby is the colony's: neither is.) */
/** (The crystal world's spider and brood; the Brains' giant hamster once it is out of its wheel.) */
/** (Fenris's feet: the gnomes' foe while he stands, never striking themselves; Fenris strikes in fenris.ts. The giant
 * fairy's wings likewise: her lightning strikes, finale.ts. A chase after one is never given up.) */
export const MONSTERS: readonly CreatureKind[] = ["Troll", "Wuker", "Schwefelwuker", "Alienpflanze", "Fresspflanze", "Krake", "Spinne", "Kristallbrut", "Riesenhamster", "Lavabrut", "FenrisFuss", "ElfenFluegelA", "ElfenFluegelB", "ElfenFluegelC", "ElfenFluegelD"];

/**
 * The living food a gnome picks up instead of fighting it: the hamster and the caterpillar are items that move
 * (hamster.tcl, raupe.tcl: `def_class ... food material 0 {reproduces lives moves}`), and the gnome's pickup
 * (z_procs.tcl) takes them as it takes anything (a hamster, which runs, is walked after until it is within 1.0). A
 * click on one is that pickup (the owner 11-08 for the hamster, 11-15 "same as hamster" for the caterpillar).
 */
/**
 * Workshops whose products are switches, on or off, one at a time (set_prod_switchmode 1 with set_prod_exclusivemode:
 * farm.tcl, bar.tcl): a click turns a product on or off, not one more of it; their icons carry the state light.
 */
export const SWITCHED: readonly BuildingKind[] = ["Farm", "Bar", "Dojo", "Schule", "Theater", "Bordell"];
/**
 * The dojo's trainings (dojo.tcl, z_work_prod.tcl prod_Dojo_anfaenger): each round of one adds 0.002 to its own
 * fighting skill (`add_expattrib this exp_F_<kind> 0.002`).
 */
/**
 * The theatre (theater.tcl): its five seats (guest links 7 6 8 9 5) and two places to stand (0 1); a guest goes after
 * twenty turns of the same or its third cheer; looking about before an empty stage cheers a little (0.02), a show's
 * end a lot (hmax(quality × 0.1 + 0.02, 0.12), three times); boo, applaud or cheer by int(quality × 2.6).
 */
export const THEATRE = { seats: [7, 6, 8, 9, 5], waits: [0, 1], patience: 20, cheers: 2, relief: 0.02, cheer: 0.12, verdict: ["ausbuhen", "applaudieren", "jubeln"] };
/**
 * The brothel (bordell.tcl; z_spare_fun.tcl sparetime_sex_find, _relief): a guest comes when its desire is over 80, to
 * the door (link 0); the worker waits at link 22; the bed's two sides are links 1 and 3 with the man's waiting place
 * at 16 and 17. Ticks: the way to the bed (bordell_a, the walk, the turn), getting in (bordell_c_start and a loop),
 * a turn in the bed (bordell_c_loop), getting out (bordell_c_end). The guest's mood gains hmax(exper - 0.4, 0.05).
 * The bed, opened, shuts by itself five seconds later (open_bed: `timer_event this auto_close -attime +5`); its
 * opening and shutting clips (bordell.oeffnen, .schliessen) are eight frames.
 */
export const BROTHEL = { door: 0, stand: 22, sides: [{ bed: 1, wait: 16 }, { bed: 3, wait: 17 }], desire: 80, go: 45, start: 15, loop: 6, out: 6, off: 0.4, least: 0.05, shut: 5 * TICKS_PER_S, swing: 8 };
/**
 * The places a gnome visits by itself with nobody working there (bowlingbahn.tcl, fitnessstudio.tcl): the guest links
 * that are seats and those to stand and wait at. The bowling alley: its lane's link 0; a guest goes after thirty turns
 * of the same or its third hit; a throw hits when rand() is not over exp_Kampf + exp_F_Ballistic + 0.4, a hit cheers by
 * 0.3 and a miss by 0.05, watching one by 0.02. The gym: its stations (links 2 3 7 to kick and punch the air, 4 the
 * dumbbell, 6 the punchball; one of the first and one of the last two a visit), two guests at the stations at most,
 * strength = exp_Kampf × 5 + 5 rounds a station.
 */
export const VISIT: Partial<Record<BuildingKind, { seats: number[]; waits: number[] }>> = {
  Bowlingbahn: { seats: [1, 2, 3], waits: [6, 7] },
  Fitnessstudio: { seats: [8, 9, 10, 11], waits: [] },
  // disco.tcl: five guests (prod_guest addlink 9 to 13, their chairs); krankenhaus.tcl: four patients waiting (7 to 10).
  Disco: { seats: [9, 10, 11, 12, 13], waits: [] },
  Krankenhaus: { seats: [7, 8, 9, 10], waits: [] },
};
/**
 * The disco (classes/sparetime/disco.tcl get_next_action, decide_dance): the one at work plays records at its desk
 * (link 14). A guest comes in, turns to it, then now and then (each round once it has stood, else after three rounds
 * at a chance of a half) decides what next: sit on its chair (the link it came by, turned `sit`), lean at one of three
 * places (`lean`, turned `leanAt`), dance on one of seven spots (`dance`; from leaning, where it leans). With records
 * on, four times in ten it sits (lc = dc = 1.11); else the better the music the more it dances: past `dance[music]` a
 * roll dances, past `lean[music]` leans, else sits (where no place to lean is free: `danceAlone`); sitting adds a
 * tenth to dancing's mark, leaning takes a tenth off both, dancing adds a tenth to leaning's. A round sitting is three
 * loops on the chair and a bored one (each loop `sitCheer` of its fun's portion); leaning two loops (`leanCheer`);
 * dancing a turn by steps of `step` radians toward another gnome near (a chance of `look`, when it is within `toward`
 * of the way it faces) or by `turn` at random, each step disco_c, the round worth `danceCheer`. Past `patience`
 * rounds without a change, or `dances` dances, it goes; more than one dance and the disco was a fun place had, none
 * after its patience with nobody at work and it tells of it (dns). The music (decide_music): the records' player's
 * experience × 3, plus a fifth of the digits of a roll under a thousand added up, less 3; 0 to 2.
 */
export const DISCO = {
  desk: 14,
  sit: [2.32, 5.37, 5.82, 3.01, 1.47],
  lean: [3, 5, 6],
  leanAt: [5.85, 3, 2.9],
  dance: [1, 7, 4, 5, 2, 3, 6],
  sitDecide: 0.4,
  leanMark: [0.6, 0.3, 0.1],
  danceMark: [0.8, 0.5, 0.2],
  danceAlone: [0.7, 0.5, 0.3],
  patience: 15,
  dances: 5,
  sitCheer: 0.002,
  leanCheer: 0.01,
  danceCheer: 0.2,
  step: 0.2,
  turn: [0.6, 1.3],
  look: 0.3,
  toward: 0.6,
};
/**
 * The hospital (work/krankenhaus.tcl; z_work_prod.tcl prod_heilen, prod_elektoschok, prod_ill_leicht, prod_leerlauf;
 * z_spare_procs.tcl sparetime_ill_*): a gnome at leisure under `ill` of health goes to one of its colony within `range`
 * (set up, its healing switched on, a place free) before anything else, waits at its place (links 7 to 10, turned to
 * the left) and is well at `well`. The doctor takes the patient who has waited longest for how ill it is (the waits
 * over the health). Up to `heavy` the heavy cure: the table up, the patient on it (link 1, to the back), the trolley
 * kicked in at the controls (link 3), at the patient (link 11) shock after shock (round(10 + (1 − health) × 5) − the
 * doctor's service experience × 5 of them, each a share of what is missing), a breath, tired, the trolley kicked out
 * at its end (link 4) and the table down. Over it the light one: the doctor at the patient (link 11, to the right),
 * the patient at the bench (link 19, to the left) breathing in, each breath `breath` of health, the doctor at it
 * (heilen_b) until it is over `shot`, then a last look (heilen_a, the patient krank_leicht) and the shot, which makes
 * it whole. Done, the patient gets up (krank_end) and leaves by link 3. With nobody to treat the doctor stands about
 * at links 2 3 4 0 (a look about, left and right, a scratch of the head, a cough, a rock on its heels).
 */
export const CURE = { ill: 0.97, well: 0.98, range: 40, heavy: 0.5, breath: 0.1, shot: 0.8, table: 1, controls: 3, at: 11, trolley: 4, bench: 19, out: 3, idle: [2, 3, 4, 0] };
export const BOWL = { lane: 0, patience: 30, hits: 2, base: 0.4, hit: 0.3, miss: 0.05, watch: 0.02 };
export const GYM = { patience: 20, stations: [2, 3, 4, 6, 7], last: [4, 6], users: 2 };
export const DOJO: Record<string, FightPart> = { _Kungfu: "F_Kungfu", _Schwertkampf: "F_Sword", _Zweihandkampf: "F_Twohanded", _Verteidigung: "F_Defense", _Schusswaffen: "F_Ballistic" };
export const DOJO_GAIN = 0.002;
/**
 * The school (work/schule.tcl, baby.tcl, z_work_prod.tcl school_knowledge_transfer): a baby with nothing to do asks
 * every 200 s for a school of its colony within 50 tiles whose lessons are on and that has a free seat (six: the
 * model's links 2 to 7), sits down there (schule_hinsetzen) and stays, playing its eight seated clips round and
 * round. The teacher's lesson ends with each pupil getting a fifth of what the teacher knows, shared out by what the
 * pupil knows already (each skill's share of its own knowledge, a tenth at least), the fighting skills by fighting's
 * share.
 */
export const SCHOOL = {
  ask: 200 * TICKS_PER_S,
  range: 50,
  links: [2, 3, 4, 5, 6, 7],
  part: 0.2,
  least: 0.1,
  sit: ["schule_hinsetzen", 13] as const,
  clips: [["schule_sitzen_traeumen", 15], ["schule_sitzen_stand", 2], ["schule_sitzen_zappeln", 15], ["schule_sitzen_standani", 15], ["schule_sitzen_melden", 15], ["schule_sitzen_nicken", 15], ["schule_sitzen_stand", 2], ["schule_sitzen_standani", 15]] as [string, number][],
};
/** A pupil's clip after `t` ticks on its seat. */
export function schoolClip(t: number): string {
  if (t < SCHOOL.sit[1]) return SCHOOL.sit[0];
  let k = (t - SCHOOL.sit[1]) % SCHOOL.clips.reduce((n, c) => n + c[1], 0);
  for (const [clip, f] of SCHOOL.clips) {
    if (k < f) return clip;
    k -= f;
  }
  return "schule_sitzen_stand";
}
export const CAUGHT: readonly CreatureKind[] = ["Hamster", "Raupe"];
/** A hamster shot with a slingshot lies limp this many seconds (hamster.tcl do_paralyzed: evt_timer_wakeup at +1800). */
export const CATCH = { paralyzed: 1800 };

/**
 * Hit points (classes/characters/*.tcl `set_attrib this hitpoints`: hamster and caterpillar 0.02, troll 1), ticks per
 * tile walked, how far it notices a gnome (tiles), whether it climbs, what it leaves when killed. A hamster flees
 * gnomes and eats caps lying about (hamster.tcl test_escape, eat_check); a caterpillar crawls; a troll attacks a
 * gnome it sees (t_procs.tcl scan_for_enemy) and goes back home when one gets away. Walking speeds kept in the same
 * ratio to a gnome's as before gnomes slowed to their clips' own pace (MOVE, 2026-11-08: ×2.4), the hamster a little
 * slower than a gnome so a chase ends (it used to win only by luck in the camp's corner); their own clips' root motion
 * is still to be read (unity-port-audit.md, Walking).
 *
 * A wuker (wuker.tcl, w_procs.tcl) is neutral and never still: four times in five it walks a few steps about
 * (walk_random 2-3), else it scratches, shakes itself, hops or bites the air. A gnome within 13 tiles makes it sniff
 * about (sniff_range, animset 2), one within 7 it runs at and fights (scan_range, fight_startfight; only where a
 * player sees it: find_enemy's `get_max_fow this < 10`), and it lets go of one that gets more than 10 away
 * (fight_doapproach maxfollowdist). Its speeds are its clips' own root motion (a clip's |vecA| × 0.05 tiles a
 * second, Diggles-Unity MoveSpeedTests: the gnome's gehen_loop gives its 0.81): walking gehen_loop 0.84, running
 * lauf_a_loop 1.34, sniffing schnueffeln_b_loop 0.65, climbing (kletter_*, a quarter of their sum) 0.31; `run`,
 * `sniff` and `climb` are those in ticks a tile.
 */
export const CREATURE: Record<CreatureKind, { hp: number; walk: number; scan: number; climbs: boolean; drops: ItemKind | null; run?: number; sniff?: number; climb?: number; jump?: number }> = {
  Hamster: { hp: 0.02, walk: 13, scan: 3, climbs: false, drops: "Hamster" },
  Raupe: { hp: 0.02, walk: 34, scan: 0, climbs: false, drops: "Raupe" },
  Troll: { hp: 1, walk: 17, scan: 5, climbs: true, drops: null },
  Wuker: { hp: 1, walk: 12, scan: 7, climbs: true, drops: null, run: 7, sniff: 15, climb: 32 },
  // The metal world's wuker (wuker.tcl: one class body for both, the sulphur one in its other skin; it bites harder
  // and takes more: BLOWS.moves, BLOWS.life).
  Schwefelwuker: { hp: 1, walk: 12, scan: 7, climbs: true, drops: null, run: 7, sniff: 15, climb: 32 },
  // The alien plant never moves (pflanzen.tcl: scan_range 2; PLANT below).
  Alienpflanze: { hp: 1, walk: 0, scan: 2, climbs: false, drops: null },
  Fresspflanze: { hp: 1, walk: 0, scan: 3.5, climbs: false, drops: null },
  // The metal world's (metal.ts): the octopus and the dragon sit where they are; the baby walks at a hamster's pace and
  // goes up a wall hovering (drachenb.tcl: its climb anims stehen_schweben_*, no -canclimb 0). Their scripts give each
  // atr_Hitpoints 4.0 (Krake.tcl, drache.tcl, drachenb.tcl), but the engine keeps every attribute within its def_attrib
  // range (set_attrib's setter the engine clamps it, as add_attrib's the engine does), and atr_Hitpoints is 0..1
  // (misc/genattribs.tcl): so 1.0, as everyone's. Until 2026-12-04 ours were 4, four times as hard to kill.
  Krake: { hp: 1, walk: 0, scan: 15, climbs: false, drops: null },
  Drache: { hp: 1, walk: 0, scan: 3.5, climbs: false, drops: null },
  Drachenbaby: { hp: 1, walk: 13, scan: 5, climbs: true, drops: null },
  // The crystal world's (SPIDER, BROOD below). The spider (spinne.tcl: scan_range 6, hitpoints 1; it climbs) creeps
  // (stehen_gehen 0.34 tiles a second), runs at a foe (stehen_laufen 0.95), leaps (stehen_springen_weit 1.86) and
  // climbs (klettern_auf 0.24). The crystal brood (brut.tcl: scan_range 10; it never climbs, -canclimb 0) sneaks where
  // it walks about (schleichen_loop 0.40) and runs at a foe (laufen_loop 1.76).
  Spinne: { hp: 1, walk: 30, scan: 6, climbs: true, drops: null, run: 11, climb: 41, jump: 5 },
  Kristallbrut: { hp: 1, walk: 25, scan: 10, climbs: false, drops: null, run: 6 },
  // The lava brood (the same class body, brut.tcl: scan_range 25; its walk is the crystal brood's run, laufen_loop 1.76
  // tiles a second, and it rolls at a foe, rollen_loop 1.71: their clips' speed, vecA / 20).
  Lavabrut: { hp: 1, walk: 6, scan: 25, climbs: false, drops: null, run: 6 },
  // The Brains' giant hamster (riesenhamster.tcl: scan_range 15, atr_Hitpoints 1.0): in its wheel till the wheel breaks.
  Riesenhamster: { hp: 1, walk: 13, scan: 15, climbs: false, drops: null, run: 8 },
  // The lava world's Fenris (fenris.tcl; fenris.ts has his ways): he walks at his gehen_loop's 2.5 tiles a second and is
  // never struck himself (set_hoverable 0); his two feet are (FenrisFuss: atr_Hitpoints 1.0, linked to his model's
  // dummies 15 and 14, they never move on their own nor strike).
  Fenris: { hp: 1, walk: 4, scan: 0, climbs: false, drops: null },
  FenrisFuss: { hp: 1, walk: 0, scan: 0, climbs: false, drops: null },
  // The giant elf on the surface (riesenelfe.tcl; finale.ts flies her): never struck herself (set_hoverable 0), her four
  // wings are (ElfenFluegelA..D: atr_Hitpoints 1.0, class_fightdist 6, flown with her at their places, never striking).
  Riesenelfe: { hp: 1, walk: 0, scan: 0, climbs: false, drops: null },
  ElfenFluegelA: { hp: 1, walk: 0, scan: 0, climbs: false, drops: null },
  ElfenFluegelB: { hp: 1, walk: 0, scan: 0, climbs: false, drops: null },
  ElfenFluegelC: { hp: 1, walk: 0, scan: 0, climbs: false, drops: null },
  ElfenFluegelD: { hp: 1, walk: 0, scan: 0, climbs: false, drops: null },
  // The Introduction's training dummies (misc_items.tcl Holzpuppe, Trainingspuppe: monsters that never move nor start a
  // fight; PUPPET below).
  Holzpuppe: { hp: 1, walk: 0, scan: 0, climbs: false, drops: null },
  Trainingspuppe: { hp: 1, walk: 0, scan: 0, climbs: false, drops: null },
};

/**
 * The training dummies (misc_items.tcl Holzpuppe, Trainingspuppe): struck, they are whole again at once (state idle:
 * `set_attrib this atr_Hitpoints 1.0`) and strike back at a foe within 2.2 (`fight_setactions_strikeback this 2.2`), a
 * blow of their one row (fight.tcl PBeat1 0.02, PBeat2 0.04: obw_puppe_a/b.anim) at a gnome's pace.
 */
export const PUPPETS: readonly CreatureKind[] = ["Holzpuppe", "Trainingspuppe"];
export const PUPPET = { reach: 2.2 };

/**
 * The trolls' doors (tuerundtor.tcl Trolltuer, Trolltor_links and Trolltor_rechts, the trolls' castles' gates of the
 * crystal and lava worlds: each a `stone protection` with genericprod.tcl and `create_doorlogic`, `openforclasses
 * Troll`): shut to all but trolls, beaten down by gnomes told to smash them (a gnome's life, genericprod's maxhitpoints
 * 1), a gap once smashed (destroy: its zerstoert or kaputt, its door logic gone). Until 2026-12-03 only the Trolltuer
 * was one: the castles' gates stood shut to the trolls themselves and could not be smashed.
 */
export const TROLL_DOORS: ReadonlySet<string> = new Set(["Trolltuer", "Trolltor_links", "Trolltor_rechts"]);

/**
 * Whom each monster goes for: its script's enemy classes ("Zwerg" a gnome, the rest creatures' kinds). The troll
 * (t_procs.tcl get_enemy_classes; its doors Holztuer, Steintuer, Metalltuer and Kristalltuer are not in), the wuker
 * (wuker.tcl enemy_classes), the spider (spinne.tcl), the crystal and lava broods (brut.tcl), the giant hamster
 * (rh_procs.tcl find_enemy: `-class Zwerg -owner 0`, a player's gnomes only) and both plants (pflanzen.tcl). So a spider
 * and a brood in one cave fight each other, as a wuker fights a troll it comes upon; the dragon's baby has its own.
 */
export const ENEMIES: Readonly<Record<string, readonly string[]>> = {
  Troll: ["Zwerg", "Wuker", "Spinne"],
  Wuker: ["Zwerg", "Spinne", "Drachenbaby", "Troll", "Lavabrut", "Kristallbrut"],
  Schwefelwuker: ["Zwerg", "Spinne", "Drachenbaby", "Troll", "Lavabrut", "Kristallbrut"],
  Spinne: ["Troll", "Zwerg", "Wuker", "Schwefelwuker", "Drachenbaby", "Kristallbrut", "Lavabrut"],
  Kristallbrut: ["Zwerg", "Drachenbaby", "Wuker", "Schwefelwuker", "Troll", "Spinne"],
  Lavabrut: ["Zwerg", "Drachenbaby", "Wuker", "Schwefelwuker", "Troll", "Spinne"],
  Riesenhamster: ["Zwerg"],
  Alienpflanze: ["Zwerg", "Wuker", "Schwefelwuker", "Troll", "Drachenbaby", "Spinne", "Kristallbrut", "Lavabrut"],
  Fresspflanze: ["Zwerg", "Wuker", "Schwefelwuker", "Troll", "Drachenbaby", "Spinne", "Kristallbrut", "Lavabrut"],
};
/** The creatures a plant poisons or spits at besides gnomes (its ENEMIES line without the gnome). */
const plantBeasts = (plant: string) => ENEMIES[plant].filter((k) => k !== "Zwerg");

/**
 * The crystal world's spider (spinne.tcl). Its template gives it a way (`type`): stray (the default: it wanders a
 * little, now and then spins itself in three times, and goes for any foe within 6), still (it waits where it stands
 * and, every 2 s, leaps at a foe on its floor within 6 and no more than 3 rows off: more than 3 away with a long jump,
 * nearer at a run), hang (from a ceiling it looks every 2 s at the ground under it, `baserange` (5) down and, by its
 * `fallon`, as far to either side (approach, the default), within 0.4 of that (under), or for one that went from one
 * side to the other between two looks (passed), and lets itself drop), dead (it lies as dead until a foe comes within
 * 1.5 on its floor, or strikes it from as near: a shot from further off doesn't wake it) or explore (from its base, an
 * Info_Pos_Spinne within baserange, without one it is a still one: it walks toward the colony, to the reachable one
 * of the places every 8 tiles within `explorerange` (40) of its base that is nearest the middle of the players'
 * gnomes and buildings; meeting a foe within 5 on the way (3 where nobody sees it) it runs back to its base and waits
 * there as a still one; arrived, it goes for a foe that comes within 1.5 on its floor). Hurt under 0.8 in a fight,
 * with others of its kind fighting within 7 that have fewer hit points together than it has, and the gnomes fighting
 * within 8 half again as many as those, it plays dead (after_fight). Killed it falls (drohen_get_tot_a) and leaves its
 * body (Spinne_tot), which a gnome's kick (the barrel's release_content) has fall apart (tot_a_zu_tod_b) into the
 * crystal ore of its shell, drawn as the shell (spinne.panzer_b); three times in ten it falls apart by itself a second
 * after it lies there (`apart`: its init erz). Squashed to death it is that ore at once. A Medusa trap can't turn it to
 * stone (get_trapped: "Spinne ist aus Kristall"). Times in ticks; `clips` are its own (spinne.3db) at the engine's ten
 * frames a second.
 */
export const SPIDER = {
  scan: 6, range: 5, under: 0.4, explore: 40, grid: 8, place: 10, look: 20, contact: 10, met: { seen: 5, dark: 3 }, close: 1.5, row: 0.5,
  still: { look: 12, rows: 3, reach: 6, leap: 3 }, hurt: 0.8, friends: 7, foes: 8, odds: 1.5, shell: 0.3, apart: 10, spin: 3, idle: 10, rest: 30,
  clips: { haengen_zu_fallen: 7, fallen_zu_stehen: 5, stehen_einspinnen: 15, tot_a_zu_drohen: 2, tot_a_zu_stehen: 7, stehen_zu_drohen: 7, drohen_get_tot_a: 9, tot_a_zu_tod_b: 18 },
};
export type SpiderWay = "stray" | "still" | "hang" | "dead" | "explore";

/** A gnome alight (z_methods.tcl burn, z_events.tcl attribupdate): it burns 3 s, losing 0.1 a second, unless fluid
 * stands 0.3 over its feet. */
export const BURN = { time: 3, hurt: 0.1, quench: 0.3 };

/**
 * The crystal brood (brut.tcl, one class body with the lava brood's). A foe within 2 on its floor (a row up or down)
 * it fights at once; else one within its scan_range across (10; the lava brood's 25) from 3 rows up to 2 down, or one
 * another brood told it of within twice that: it tells every brood of its kind within 10 of it (call_others,
 * implant_enemy), roars and goes for it at a run (laufen; the lava brood rolls); it gives it up once it is more than
 * twice its scan_range away. Idle it does one of eight things, each played out before the next: a few steps about (2
 * to 6, sneaking: schleichen; the lava brood walks), stamping restlessly (trappeln), waiting one of three ways
 * (warten_a, b, c), roaring one of two (bruellen_a, b), and one time in three of the eighth it pees (pinkeln start,
 * loop, end). Turned to stone it stands 30 s (data.ts TRAPPED). Times in ticks; `clips` its own (brut.3db).
 * The lava brood that finds no way to its foe leaps (try_reach_enemy, check_hmap, salto_forward): each try without a
 * way (`every` ticks apart, ours) lets the foe be a tile further off (current_enemydist); once it is less than `near`
 * further than that, with its own column and the next toward the foe open in its row and the one above, it leaps
 * there in a salto (salto_vor, `ticks`): 1 to `across` tiles toward the foe, `up` row up to `down` rows down, an
 * `arc` of a tile over the way (get_place -rect 1..3.5, 4 rows up or down).
 */
export const BROOD = {
  near: 2, rows: 1, scan: { Kristallbrut: 10, Lavabrut: 25 } as Record<string, number>, up: 3, down: 2, call: 10, steps: [2, 6], pee: 3,
  leap: { near: 2, every: 5, ticks: 12, across: 3, up: 1, down: 4, arc: 1 },
  idle: [["trappeln"], ["warten_a"], ["warten_b"], ["warten_c"], ["bruellen_a"], ["bruellen_b"]] as string[][],
  roar: [["bruellen_a"], ["bruellen_b"]] as string[][],
  peeing: ["pinkeln_start", "pinkeln_loop", "pinkeln_end"],
  clips: { trappeln: 12, warten_a: 10, warten_b: 10, warten_c: 26, bruellen_a: 18, bruellen_b: 27, pinkeln_start: 19, pinkeln_loop: 14, pinkeln_end: 20 } as Record<string, number>,
};

/**
 * The alien plant of the world under the gate (classes/characters/pflanzen.tcl Alienpflanze): it looks about every
 * 1.6 s for gnomes and the beasts its class fights (ENEMIES: wukers, trolls, dragon babies, spiders, broods) nearer
 * than 2; with one there it opens, the look after it sprays, and from then
 * on each look and each beat between (evt_accelerator, the same 1.6 s) takes 0.08 × its poison × (2 − the distance,
 * 1 at most) off everyone in reach, half off who holds a shield up. Who it finds a third look running runs away
 * (cause_fleeing), unless fighting. Every 0.8 s its poison wanes (0.015 spraying, 0.001 else, not under 0.1) and it
 * heals 0.002; shut, after loss × 20 + 7 − hp × 5 seconds of rest it pulses loss × 9 + 1 times, 0.05 poison a pulse.
 * With nobody there it sprays four looks longer, stops, then shuts. Under 0.01 hit points it is gone.
 */
export const PLANT = { look: 1.6, beat: 0.8, reach: 2, damage: 0.08, shield: 0.5, wane: [0.015, 0.001], least: 0.1, heal: 0.002, pulse: 0.05, rest: [20, 7, 5], linger: 4, kinds: plantBeasts("Alienpflanze") };

/**
 * The spitting plant of the jungle's caves (classes/characters/pflanzen.tcl Fresspflanze; 15 of the urw_hol templates
 * place one). Every 1.3 s (evt_targetting) it looks for gnomes and the beasts its class fights (ENEMIES): none nearer
 * than 3.5 and it shuts if
 * open, else turns toward the nearest within 6; one nearer than 3.5 and it opens, the look after it spits at the one
 * its mouth points at most nearly (within 0.5 rad), aiming at where that one stands (particle 15). Each look first
 * settles the shot of two looks before: still within 0.8 of where it was aimed, the target takes 0.06 (0.03 with its
 * shield out), and hit twice running a gnome runs (cause_fleeing) unless fighting. It turns 0.02 a state step shut,
 * 0.03 open (rotate_cont); heals 0.002 a second; under 0.01 hit points it is gone.
 */
export const FRESS = { look: 1.3, near: 3.5, far: 6, hit: 0.8, damage: 0.06, shielded: 0.03, aim: 0.5, still: 0.2, turn: [0.02, 0.03], heal: 0.002, kinds: plantBeasts("Fresspflanze") };

/**
 * A fight as blows. The pace is ours (ticks between blows); what a blow takes off is the engine's law
 * (docs/engine-re.md "Fight damage, the choice of moves...", the engine) over init/fight.tcl's tables: BLOWS below.
 */
export const FIGHT = {
  /** How many strike a creature from one tile beside it, and where on the tile each stands, from the tile's far edge
   * (ours: the engine's get_attack_pos, which sets attackers round the target, is not decompiled). */
  perSpot: 3,
  apart: [0.8, 0.45, 0.1],
  blow: 12,
  range: { Steinschleuder: 6, PfeilUndBogen: 9, Buechse: 15, AK47: 8, MP5: 6, M4: 10, Para: 3.5, M3_super_90: 3, Duals: 6, Awp: 50, Deagle: 11 } as Record<string, number>,
  troll: { blow: 15, leash: 12 },
  /**
   * A troll's eyes by what it does (t_procs.tcl get_act_scanrange): standing its scanrange (5), lying asleep 2, asleep
   * in bed 3.8, sitting at dice or cards four fifths, alert after a fight 9; its wait after a fight, in cycles of
   * about 3 s before it goes back to work (standard_wake_time: guard and salut 4, dice and cards 5, sleepers 8), and
   * the ticks getting up from lying, bed or seat (liegen_zu_stehen, bett_*_zu_stehen, sitzen_zu_stehen).
   */
  trollEyes: { lying: 2, bed: 3.8, sitting: 0.8, alert: 9, wake: { guard: 4, salut: 4, dicing: 5, cards: 5, sleep: 8, sleepbed: 8 } as Record<string, number>, cycle: 30, rise: { sleep: 22, sleepbed: 30, dicing: 13, cards: 13 } as Record<string, number> },
  /**
   * A troll guard on its round (t_procs.tcl TR_*, troll_alert, initiate_alarm; the clips' frames from troll.3db, ten a
   * second): what it plays at a point, and the alarm: frightened, at its alarm point (run to when it is `near` or
   * further) it raises it and every troll within `wakes` comes for the gnome at a run, from as far as `called`; only when one lies or sits within
   * `sleepers` of the point, else it goes for the gnome itself.
   */
  guard: {
    clips: { stehen_gaehnen: 39, stehen_jucken: 39, stehen_spaehen: 25, stehen_umschauen_a: 16, stehen_umschauen_b: 11, stehen_umschauen_c: 16, stehen_salutieren: 24, stehen_zu_liegen: 27, stehen_schlafen: 17, liegen_zu_stehen: 22, stehen_zu_bett_a: 21, stehen_zu_bett_b: 41, stehen_zu_bett_c: 51, bett_a_schlafen: 16, bett_b_schlafen: 16, bett_c_schlafen: 16, bett_a_zu_stehen: 21, bett_b_zu_stehen: 35, bett_c_zu_stehen: 41, stehen_zu_sitzen: 16, sitzen_fressen: 13, sitzen_saufen_b: 18, sitzen_abwischen: 18, sitzen_zu_stehen: 13, stehen_erschrecken: 10, stehen_alarm_start: 17, stehen_alarm_loop_a: 17, stehen_alarm_loop_b: 11, stehen_alarm_loop_d: 11, stehen_alarm_end: 9, stehen_quetschen: 11, stehen_warten_a: 15 } as Record<string, number>,
    near: 6,
    sleepers: 6,
    wakes: 10,
    look: 10,
    called: 30,
  },
  /** A wuker's blows (fight.tcl WBeat1-4: 0.5, 0.5, 0.5, 0.45, against the troll's 0.5-0.6), how near a gnome makes it
   * sniff, how far it follows one, the fog it needs to look at all (get_max_fow). */
  wuker: { blow: 15, sniff: 13, follow: 10, fog: 10 },
  /** A landed blow's experience (the engine, docs/engine-re.md "Skill growth"): the weapon's attrib-val (init/fight.tcl
   * fight_weapon: fists and the club 2.5, the sling 2) × 0.0004 for who strikes, × 0.0002 for who is struck. */
  xp: { none: 0.001, Keule: 0.001, Steinschleuder: 0.0008, Axt_1: 0.00092, Schwert_1: 0.00088, Axt_unq_1: 0.0008, Schwert_2: 0.0008, Axt_2: 0.00092, Streitaxt: 0.001, Schwert: 0.0008, PfeilUndBogen: 0.0006, Dolch_2: 0.00096, Axt_3: 0.0006, Axt_unq_2: 0.0006, Schwert_3: 0.00068, Schwert_4: 0.00048, Axt_unq_3: 0.0004, Buechse: 0.0004, Lichtschwert: 0.0006, Axt_4: 0.00052, Axt_unq_4: 0.0004, AK47: 0.0004, MP5: 0.0004, M4: 0.0004, Para: 0.0004, M3_super_90: 0.0004, Duals: 0.0004, Awp: 0.0004, Deagle: 0.0004 } as Record<string, number>,
  /** A blow at a door or another building: ours (the original scales a blow at a building by 0.1; its doors' life
   * isn't known), by the weapon as a blow's damage is (the root of its strength over the fists'). */
  door: 0.05,
  xpStruck: 0.5,
  /** A gnome this hurt stops fighting and runs home (fight.tcl def_hp_ratio Zwerg 0: escape 0.15, genericfight.tcl
   * fight_escape adds 0.025 × the foe's fratio, 1 by default); not one the player sent to fight (fight_user). */
  flee: 0.175,
  /** Farther than this from its foe a gnome draws what shoots (set_weapons: dist > 2.2). */
  far: 2.2,
  /** How far a fleeing gnome looks for what it runs from (Manhattan tiles). */
  help: 8,
  /**
   * A gnome in a fight calls its colony's gnomes near it to help (genericfight.tcl fight_help, from fight_dispatch
   * for as long as the fight goes on, every fifth pass): those within 4 tiles to either side and 2 up or down of it
   * (`-boundingbox {-4 -2 -10 4 2 10}`), not fighting already, with more life than they would run at
   * (get_escape_value), each once (help_list); evt_task_attack, which a gnome ignores within 15 s of the player's
   * order to it. `every`: ticks between calls (our fight passes are a blow's length).
   */
  call: { x: 4, y: 2, every: 12 },
  /** Seconds a gnome chases a creature that keeps away before it gives up. */
  chase: 40,
};
/**
 * init/fight.tcl as the blows read it. `weapon`: fight_weapon's attack value, pose and the least skill with its kind
 * that it takes to use it (fists `none` 0.2; get_best_weapon passes over a weapon the gnome hasn't the skill for). `moves`: the
 * attack rows a fighter on the floor facing its foe can pick (fight_action beat / stab / throw: clip, attack value,
 * the least skill with that weapon, height u s d); a troll's and a wuker's are their fist rows. `ward`: a pose's ward
 * rows, one per height (kungfu 0.1, sword 0.21, two-handed 0.23). `dodge`: its dodge rows (heights, least defence
 * skill; value 0.0, so no less damage). `hits`: the rows of just being hit at one height (leicht, mittel, schwer),
 * beside the one with −1 (tot) that doubles the blow.
 * `life`: def_hp_ratio (Wiggles 2.0, the Peacers 1.7, troll 2.3, wuker 1.3; 1 by default), which the blow's damage is
 * divided by (the engine, docs/engine-re.md "Fight follow-ups..."). `scale` 0.2 and `hurt` 0.6 are the
 * engine's two factors (the hurt event carries damage × 0.6).
 */
export const BLOWS = {
  scale: 0.2,
  hurt: 0.6,
  weapon: { none: [0.2, "kungfu", 0], Keule: [0.65, "sword", 0], Steinschleuder: [0.3, "ballist", 0], Schwert_2: [1.4, "twohand", 0.02], Axt_1: [0.75, "sword", 0.02], Schwert_1: [0.8, "sword", 0.03], Axt_unq_1: [0.82, "sword", 0.05], Axt_2: [1.5, "twohand", 0.03], Streitaxt: [1.2, "twohand", 0], Schwert: [1.0, "sword", 0.07], PfeilUndBogen: [0.75, "ballist", 0.04],
    // Found, never forged (the metal world's caves).
    Axt_3: [1.5, "sword", 0.08], Axt_unq_2: [1.7, "twohand", 0.07], Schwert_3: [1.9, "twohand", 0.08],
    // The crystal world's: found in the trolls' castle (Schwert_4, Axt_unq_3), made at the weapon factory (fight.tcl
    // fight_weapon Buechse 1.2, range 15, flinte; Lichtschwert 2.2).
    Schwert_4: [2.0, "sword", 0.12], Axt_unq_3: [2.5, "sword", 0.18], Buechse: [1.2, "ballist", 0.1], Lichtschwert: [2.2, "twohand", 0.12],
    // The lava world's (found in its caves and the Vampires' settlement: fight_weapon Axt_4 2.5, Axt_unq_4 2.7).
    Axt_4: [2.5, "twohand", 0.15], Axt_unq_4: [2.7, "twohand", 0.2],
    // CounterDiggles' guns (fight_weapon AK47 3.0, MP5 1.0, M4 2.0, Para 5.5, M3_super_90 100.0, Duals 1.0, Awp 100.0,
    // Deagle 5.0; no experience needed).
    AK47: [3.0, "ballist", 0], MP5: [1.0, "ballist", 0], M4: [2.0, "ballist", 0], Para: [5.5, "ballist", 0], M3_super_90: [100.0, "ballist", 0], Duals: [1.0, "ballist", 0], Awp: [100.0, "ballist", 0], Deagle: [5.0, "ballist", 0],
    // The trolls' own (troll_init's weapon from the template; fight.tcl fight_weapon).
    Dolch_1: [1.0, "sword", 0], Dolch_2: [0.7, "sword", 0.01], Streitkolben: [1.5, "sword", 0], Krumsaebel: [2.0, "sword", 0], Lanze_1: [0.75, "twohand", 0], Lanze_2: [1.7, "twohand", 0], Hellebarde: [2.7, "twohand", 0] } as Record<string, [strength: number, pose: string, minexp: number]>,
  /** The shields (fight_weapon's def value and the least defence skill): a record keeps one strength, a shield's is
   * its def (the engine, docs/engine-re.md "Shields in a blow"). */
  shield: { Schild: [0.3, 0], Schild_1: [0.35, 0], Schild_2: [0.4, 0.01], Metallschild: [0.45, 0.03], Schild_unq_1: [0.57, 0.07], Schild_unq_2: [0.6, 0.08], Schild_3: [0.5, 0.04], Kristallschild: [0.55, 0.06], Trollschild_1: [0.3, 0], Trollschild_2: [0.55, 0], Trollschild_3: [0.65, 0] } as Record<string, [strength: number, minexp: number]>,
  moves: {
    kungfu: [["kungfu_faust_oben", 0.5, 0, "u"], ["kungfu_faust_mitte", 0.5, 0, "s"], ["kungfu_hand_oben_gerade", 0.6, 0.03, "u"], ["kungfu_hand_mitte_gerade", 0.6, 0.03, "s"], ["kungfu_fuss_unten_gerade", 0.67, 0.05, "d"], ["kungfu_fuss_mitte_gerade", 0.7, 0.1, "s"], ["kungfu_sprung_unten", 0.7, 0.13, "d"], ["kungfu_sprung_mitte", 0.72, 0.15, "d"], ["kungfu_sprung_oben", 0.74, 0.19, "d"], ["kungfu_fuss_oben_dreh", 1.0, 0.2, "u"], ["kungfu_meisterkick_oben", 3.0, 0.39, "u"]],
    sword: [["schwert_oben_hieb", 0.32, 0, "u"], ["schwert_oben_stech", 0.32, 0, "u"], ["schwert_mitte_hieb", 0.32, 0, "s"], ["schwert_mitte_stech", 0.32, 0, "s"], ["schwert_unten_hieb", 0.32, 0, "d"], ["schwert_unten_stech", 0.32, 0, "d"], ["schwert_rauf_hieb", 0.37, 0.19, "s"], ["schwert_runter_hieb", 0.37, 0.19, "s"], ["schwert_oben_meisterhieb", 0.9, 0.39, "u"]],
    twohand: [["zweihand_oben_hieb", 0.36, 0, "u"], ["zweihand_mitte_hieb", 0.36, 0, "s"], ["zweihand_unten_hieb", 0.36, 0, "d"], ["zweihand_rauf_hieb", 0.41, 0.19, "s"], ["zweihand_runter_hieb", 0.41, 0.19, "s"], ["zweihand_oben_drehhieb", 0.9, 0.39, "u"]],
    ballist: [["schiessen_katschi", 0.3, 0, "s"]],
    // fight.tcl ZBow2 (the bow's aniident "bogen"), ZBow3 (the rifle's, Buechse: "flinte").
    bogen: [["schiessen_bogen_loop", 0.3, 0, "s"]],
    flinte: [["schiessen_flinte_loop", 0.3, 0, "s"]],
    // fight.tcl ZBow4: the guns' (their aniidents ak, mp5, m4, para, m3_super_90, duals, awp, deagle).
    ak: [["schiessen_ak_loop", 0.3, 0, "s"]], mp5: [["schiessen_mp5_loop", 0.3, 0, "s"]], m4: [["schiessen_m4_loop", 0.3, 0, "s"]], para: [["schiessen_para_loop", 0.3, 0, "s"]],
    m3_super_90: [["schiessen_m3_super_90_loop", 0.3, 0, "s"]], duals: [["schiessen_duals_loop", 0.3, 0, "s"]], awp: [["schiessen_awp_loop", 0.3, 0, "s"]], deagle: [["schiessen_deagle_loop", 0.3, 0, "s"]],
    Troll: [["stehen_watschen", 0.6, 0, "u"], ["stehen_faustschlag", 0.55, 0, "s"], ["stehen_fusstritt", 0.6, 0, "d"]],
    // fight.tcl TBeat4-10: an armed troll's blows, by its weapon's pose.
    "Troll:sword": [["schwert_oben", 0.3, 0, "u"], ["schwert_mitte", 0.3, 0, "s"], ["schwert_unten", 0.3, 0, "d"]],
    "Troll:twohand": [["speer_oben", 0.2, 0, "u"], ["speer_mitte_a", 0.2, 0, "s"], ["speer_mitte_b", 0.2, 0, "s"], ["speer_mitte_c", 0.2, 0, "d"]],
    Wuker: [["beissen_mitte", 0.5, 0, "s"], ["boxen_oben", 0.5, 0, "u"], ["treten_oben", 0.5, 0, "u"], ["schlagen_oben", 0.45, 0, "u"]],
    // fight.tcl SWBeat1-4: the sulphur wuker's same blows, harder.
    // fight.tcl KBeat1 (krake.standard 1.0), DBeat1 (sitzen_vorbeugen 1.0), the baby's bite DBBeat1 (stehen_beissen 1.0).
    Krake: [["standard", 1.0, 0, "s"]], Drache: [["sitzen_vorbeugen", 1.0, 0, "s"]], Drachenbaby: [["stehen_beissen", 1.0, 0, "s"]],
    Schwefelwuker: [["beissen_mitte", 0.7, 0, "s"], ["boxen_oben", 0.6, 0, "u"], ["treten_oben", 0.7, 0, "u"], ["schlagen_oben", 0.5, 0, "u"]],
    // fight.tcl SBeat1 (drohen_beissen 0.9), KBBeat1 / 2 (brut.beissen_a 2.5, hornstoss 2.0 from an experience of
    // 0.001), RHBeat1 (riesenhamster.schlagen 2.5).
    Spinne: [["drohen_beissen", 0.9, 0, "s"]], Kristallbrut: [["beissen_a", 2.5, 0, "s"], ["hornstoss", 2.0, 0.001, "s"]],
    // fight.tcl LBBeat1-5: the lava brood's three bites, its kick and its leaping bite.
    Lavabrut: [["beissen_a", 3.0, 0, "s"], ["beissen_b", 4.0, 0, "s"], ["beissen_c", 4.0, 0, "s"], ["fusstritt", 3.0, 0.001, "s"], ["sprung_beissen", 4.5, 0.002, "s"]], Riesenhamster: [["schlagen", 2.5, 0, "s"]],
    // fight.tcl PBeat1, PBeat2: the training dummies' one swing each (PUPPET).
    Holzpuppe: [["anim", 0.02, 0, "u"]], Trainingspuppe: [["anim", 0.04, 0, "u"]],
  } as Record<string, [clip: string, atk: number, minexp: number, height: string][]>,
  ward: { kungfu: 0.1, sword: 0.21, twohand: 0.23, shield: 0.23 } as Record<string, number>,
  /** A pose with more than one ward row at a height (the shield's schild_mitte_blo and stand_schild_blo). */
  wards: { shield: { s: 2 } } as Record<string, Record<string, number>>,
  dodge: {
    kungfu: [["usd", 0], ["u", 0.04], ["usd", 0.01], ["usd", 0.02], ["usd", 0.03], ["d", 0.07]],
    sword: [["usd", 0.01], ["u", 0.05], ["d", 0.1]],
    twohand: [["d", 0.1], ["d", 0.05]],
    shield: [["u", 0.05]],
  } as Record<string, [heights: string, minexp: number][]>,
  hits: 3,
  /** The lethal blow: what it leaves the struck under, and how much harder it lands. */
  lethal: [0.01, 0.1],
  life: { gnome: 2.0, Troll: 2.3, Wuker: 1.3, Schwefelwuker: 1.8, Alienpflanze: 1.2, Fresspflanze: 0.5, /* def_hp_ratio Krake_ 2.0, Drache 10.8, Drachenbaby 2.5 */ Krake: 2.0, Drache: 10.8, Drachenbaby: 2.5, /* Spinne 1.5, Kristallbrut 1.0, Riesenhamster 10.0, Lavabrut 1.7, Fenris 10.0, FenrisFuss 20.0 */ Spinne: 1.5, Kristallbrut: 1.0, Riesenhamster: 10.0, Lavabrut: 1.7, Fenris: 10.0, FenrisFuss: 20.0, /* ElfenFluegelA..D 5.0 */ ElfenFluegelA: 5.0, ElfenFluegelB: 5.0, ElfenFluegelC: 5.0, ElfenFluegelD: 5.0 } as Record<string, number>,
  /**
   * A gnome's by its clan, the templates' owner (fight.tcl `def_hp_ratio Zwerg <owner>`): the player's 2.0, the Voodoo
   * 1.7, the Knockers 2.2, the Brains 1.5, the Vampires 2.4, the rest 2.0. (Every clan's gnome took the Voodoo's 1.7
   * until 2026-12-02; the spitting plant's 0.5 was 1.2.)
   */
  clans: [2.0, 1.7, 2.2, 1.5, 2.4, 2.0, 2.0, 2.0] as readonly number[],
};
/** One side of a blow: what it holds, its skill with that (the attacker) or at defence (the defender), its fight
 * table (a creature's kind; a gnome's is its weapon's pose) and its def_hp_ratio. */
export type Fighter = { weapon?: string | null; shield?: string | null; skill: number; table?: string; life: number; hp?: number; /** Hanging on a wall or in a shaft (fight.tcl's vdir w rows). */ wall?: boolean };
/**
 * The weapon a gnome draws for a fight from what it carries (genericfight.tcl set_weapons, get_best_weapon): farther
 * than `FIGHT.far` from its foe the strongest one that shoots, else (or with none) the strongest for the hand; only
 * those it has the skill for (fight.tcl's least experience). Null: its fists.
 */
export function bestWeapon(kinds: string[], skill: (part: FightPart) => number, far: boolean): string | null {
  const able = kinds.filter((k) => BLOWS.weapon[k] && k !== "none" && skill(WEAPON_PART[k] ?? "F_Kungfu") >= BLOWS.weapon[k][2]);
  const best = (list: string[]) => list.reduce<string | null>((b, k) => (!b || BLOWS.weapon[k][0] > BLOWS.weapon[b][0] ? k : b), null);
  return (far ? best(able.filter((k) => BLOWS.weapon[k][1] === "ballist")) : null) ?? best(able.filter((k) => BLOWS.weapon[k][1] !== "ballist"));
}
/**
 * The shield a gnome holds up beside its weapon (get_best_weapon's second element): the strongest it carries and has
 * the defence skill for; none with a two-handed weapon (the hands are full; std_ai.tcl puts the shields down for a
 * Streitaxt) or one that shoots.
 */
export function bestShield(kinds: string[], defence: number, weapon: string | null): string | null {
  const pose = (BLOWS.weapon[weapon ?? "none"] ?? BLOWS.weapon.none)[1];
  if (pose === "twohand" || pose === "ballist") return null;
  return kinds.filter((k) => BLOWS.shield[k] && defence >= BLOWS.shield[k][1]).reduce<string | null>((b, k) => (!b || BLOWS.shield[k][0] > BLOWS.shield[b][0] ? k : b), null);
}
/** The rows a weapon's blows come from: its own where it has some (fight_weapon's aniident: the bow's, the rifle's,
 * the guns'), else its pose's. */
const SHOTS: Record<string, string> = { PfeilUndBogen: "bogen", Buechse: "flinte", AK47: "ak", MP5: "mp5", M4: "m4", Para: "para", M3_super_90: "m3_super_90", Duals: "duals", Awp: "awp", Deagle: "deagle" };
/**
 * When a weapon that shoots looses its shots (fight.tcl fight_weapon's last list, the frames of its clip a shot leaves
 * at: the slingshot's `{13}`, the bow's `{9}`, the rifle's `{-1 4}`, the AK's `{-1 1 3 5 7 9 11}`; The engine lays a
 * shot's path as the clip's time reaches each, docs/engine-re.md "Shots in flight"). The −1 the rifle and the guns lead
 * with we read as a mark, no shot (the rifle's one shot a loop, the shotgun's and the AWP's one). A frame is a tick.
 */
const SHOT_FRAMES: Record<string, number[]> = { Steinschleuder: [13], PfeilUndBogen: [9], Buechse: [4], AK47: [1, 3, 5, 7, 9, 11], MP5: [1, 3, 5, 7, 9], M4: [1, 4, 7], Para: [1, 4, 7, 10, 13, 16, 19, 22, 25, 28], M3_super_90: [1], Duals: [1, 4, 7, 10, 13, 16], Awp: [1], Deagle: [1, 9] };
/**
 * A fighter's beat: a blow every FIGHT.blow ticks by hand; a weapon that shoots as its clip shoots (its loop's frames,
 * mann.3db: the bow's and the rifle's 12, the AK's 29, the shotgun's 57), a shot at each of its frames (frame f, f ticks
 * into the loop). `len` the ticks of one round, `at` the ticks into it (1..len) a blow lands.
 */
export function beat(weapon: string | null | undefined): { len: number; at: number[] } {
  const clip = shotClip(weapon);
  const at = weapon ? SHOT_FRAMES[weapon] : undefined;
  if (!clip || !at) return { len: FIGHT.blow, at: [FIGHT.blow] };
  return { len: Math.max(CLIP_FRAMES[clip] ?? FIGHT.blow, ...at), at };
}
/** The clip a weapon that shoots is fired with (its rows' first: the weapon is part of the clip, z_procs.tcl "Ballisic
 * Waffen sind in die Anim gemerged"); null for one held in the hand. */
export function shotClip(weapon: string | null | undefined): string | null {
  if (!weapon || BLOWS.weapon[weapon]?.[1] !== "ballist") return null;
  return (BLOWS.moves[SHOTS[weapon] ?? "ballist"] ?? BLOWS.moves.ballist)[0][0];
}
/**
 * On a wall (fight.tcl's rows with vdir w): a gnome hanging there has one punch and one kick whatever it holds
 * (ZBeat16: kletter_schlagen_a 0.25, kletter_treten_a 0.31, for kungfu, sword and twohand alike), a wuker the same two
 * (WBeat5/6 0.4 and 0.4, SWBeat5/6 0.4 and 0.5). Struck there, each has two rows, one of them the doubled one (ZHit25,
 * WHit13/14 with 0 and −1); the wuker's are kletter_runterfallen: it comes off the wall. That a fighter uses its w
 * rows exactly while it hangs is our reading of the table (the engine's choice of vdir is not decompiled).
 */
export const WALL_BLOWS: Record<string, [clip: string, atk: number, minexp: number, height: string][]> = {
  gnome: [["kletter_schlagen_a", 0.25, 0, "w"], ["kletter_treten_a", 0.31, 0, "w"]],
  Wuker: [["kletter_schlagen_a", 0.4, 0, "w"], ["kletter_treten_a", 0.4, 0, "w"]],
  Schwefelwuker: [["kletter_schlagen_a", 0.4, 0, "w"], ["kletter_treten_a", 0.5, 0, "w"]],
  // fight.tcl SBeat1's wall row (0.8).
  Spinne: [["drohen_beissen", 0.8, 0, "w"]],
};
const rowsOf = (a: Fighter, pose: string) => {
  const wall = a.wall && pose !== "ballist" ? WALL_BLOWS[a.table ?? "gnome"] : undefined;
  return wall ?? (a.table ? BLOWS.moves[`${a.table}:${pose}`] : undefined) ?? BLOWS.moves[a.table ?? SHOTS[a.weapon ?? ""] ?? pose] ?? BLOWS.moves.kungfu;
};
/** The move a fighter swings next: drawn as the swing starts, so the screen shows the move that then lands. */
export function drawMove(a: Fighter, pick: () => number): string {
  const rows = rowsOf(a, (BLOWS.weapon[a.weapon ?? "none"] ?? BLOWS.weapon.none)[1]).filter((r) => r[2] <= a.skill);
  return rows[Math.min(rows.length - 1, Math.floor(pick() * rows.length))][0];
}
/**
 * One blow by the engine's law: the attacker's move is one of its rows it has the skill for, the defender's response
 * one of the rows that fit the move's height (its ward, the dodges it has the skill for, being hit), each picked evenly
 * (`pick` gives 0..1); damage = √(the weapons' strengths' ratio) × 0.2 × (1 − ward) × the move's value × (1 + the
 * attacker's skill − the defender's defence), × 0.6 on the way to the hurt event, over the defender's hp ratio. No
 * random term in the damage itself. A creature defends with no rows of its own but being hit.
 */
export function blow(a: Fighter, d: Fighter, pick: () => number, move?: string): { damage: number; clip: string; warded: boolean } {
  const [strength, pose] = BLOWS.weapon[a.weapon ?? "none"] ?? BLOWS.weapon.none;
  const rows = rowsOf(a, pose).filter((r) => r[2] <= a.skill);
  const [clip, atk, , height] = rows.find((r) => r[0] === move) ?? rows[Math.min(rows.length - 1, Math.floor(pick() * rows.length))];
  // The defender's one class (the engine): its shield if it holds one, else its weapon (one that shoots counts as
  // fists). That class's strength is the divisor and its pose's rows are the only responses; with a shield the
  // weapon in the other hand counts for nothing in defence.
  const held = BLOWS.weapon[d.weapon ?? "none"] ?? BLOWS.weapon.none;
  const [guard, stance] = d.shield && BLOWS.shield[d.shield] ? [BLOWS.shield[d.shield][0], "shield"] : held[1] === "ballist" ? BLOWS.weapon.none : held;
  // The response: one pool of the ward, the dodges and the hit rows at the move's height, drawn evenly (the normal
  // blow's mask takes them all); a dodge takes nothing off (there is no miss), and the hit row that carries −1 (the
  // heavy fall, `get_tot`) makes 1 − (−1): the blow counts twice.
  const ward = !d.table && BLOWS.ward[stance] !== undefined ? (BLOWS.wards[stance]?.[height] ?? 1) : 0;
  const dodges = d.table ? 0 : (BLOWS.dodge[stance] ?? []).filter((r) => r[0].includes(height) && r[1] <= d.skill).length;
  // (Hanging on a wall: no ward and no dodge, the two hit rows only.)
  const hung = !!d.wall && (!d.table || d.table in WALL_BLOWS);
  const n = hung ? 2 : ward + dodges + BLOWS.hits + 1;
  const drawn = Math.min(n - 1, Math.floor(pick() * n));
  const warded = !hung && drawn < ward;
  const base = (drawn === n - 1 ? 2 : 1 - (warded ? BLOWS.ward[stance] : 0)) * atk;
  let full = (Math.sqrt(strength / guard) * BLOWS.scale * base * (1 + a.skill - d.skill)) / d.life;
  // The blow that would leave the struck under 0.01 is the lethal one and lands 0.1 harder (the engine).
  if (d.hp !== undefined && d.hp - full < BLOWS.lethal[0]) full += BLOWS.lethal[1];
  return { damage: full * BLOWS.hurt, clip, warded };
}
export const WEAPONS: ItemKind[] = ["Keule", "Steinschleuder", "Schwert_2", "Axt_1", "Axt_2", "Axt_unq_1", "Schwert_1", "Streitaxt", "Schwert", "PfeilUndBogen", "Dolch_2", "Axt_3", "Axt_unq_2", "Schwert_3", "Schwert_4", "Axt_unq_3", "Buechse", "Lichtschwert", "Axt_4", "Axt_unq_4", "AK47", "MP5", "M4", "Para", "M3_super_90", "Duals", "Awp", "Deagle"];

/**
 * A gnome's inventory: 6 slots (InvGetSize the engine; worn baskets and barrows add more), one item per slot, no
 * stacking. Putting down at a spot: walk near it, bend (benda), the item appears, straighten (bendb)
 * (z_procs.tcl putdown); our bend is the one exported clip, buecken, 8 frames.
 */
export const INV = { slots: 6, bend: 8, apart: 0.45 };
/**
 * The back-basket (transport.tcl Holzkiepe; docs/engine-re.md "Baskets and carts"): in the inventory it adds 4 slots
 * (the engine's table) and takes one of the six itself; the gnome's own slots fill first. With something in it
 * (is_wearing_pannier) the gnome walks the basket walk (gehen_kiepe_loop, 0.75 tiles a second against 0.81) and doesn't
 * run; it is then seen on its back (link point 5).
 */
/**
 * The riding hamster (transport.tcl Reithamster; docs/engine-re.md "Riding"): in a gnome's inventory it is its fast
 * gait (z_dignwalk.tcl ANIMSET_HAMSTERRIDE, speed type 3): a stretch of floor of `stretch` tiles or more is ridden, at
 * `ride` ticks a tile (hamster_loop's 2.93 tiles a second); shorter ones are walked, walls climbed on foot. Not when
 * tired (unless sent twice), nor with a filled basket, a box, or on strike.
 */
export const MOUNT = { kind: "Reithamster" as ItemKind, stretch: 5, ride: 10 / 2.93 };
/**
 * The hoverboard (transport.tcl Hoverboard): the same rule as the riding hamster and before it where a gnome has both
 * (z_dignwalk.tcl: ANIMSET_HOVERBOARD first), at board_loop's own pace, 5.08 tiles a second (mann.3db: 101.59 a
 * second of root motion against the walk's 16.22 for 0.81).
 */
export const BOARD = { kind: "Hoverboard" as ItemKind, ride: 10 / 5.08 };
export const PANNIER = { kind: "Holzkiepe" as ItemKind, slots: 4, walk: 13 };
/** The baskets and their slots (the engine's table, the engine: Holzkiepe 4, Grosse_Holzkiepe 8) with their models. */
export const PANNIERS: Partial<Record<ItemKind, { slots: number; model: string }>> = { Holzkiepe: { slots: PANNIER.slots, model: "holzkiepe" }, Grosse_Holzkiepe: { slots: 8, model: "big_holzkiepe" } };
/** The basket that counts: only one of two does (the engine uses the big one unless the small one already holds
 * something; ours, with one list of things, the big one). */
export const pannierOf = (inv: { kind: ItemKind }[]) => (inv.some((h) => h.kind === "Grosse_Holzkiepe") ? PANNIERS.Grosse_Holzkiepe! : inv.some((h) => h.kind === "Holzkiepe") ? PANNIERS.Holzkiepe! : null);
export const invSlots = (inv: { kind: ItemKind }[]) => INV.slots + (pannierOf(inv)?.slots ?? 0);
export const wearsPannier = (inv: { kind: ItemKind }[]) => inv.length > INV.slots && !!pannierOf(inv);

/**
 * A building made at a workshop goes into its box as the original's (feuerstelle.tcl, hauklotz.tcl, steinmetz.tcl
 * prod_item_actions for BOXED_CLASSES): an empty open box (Halbzeug_kiste, kiste_offen) set down beside
 * the workshop (benda, bendb), each material worked and its piece put into the box (put: ablegen, once or twice, fewer
 * with experience: prod_anim_loop_expinfl put 1 2); then the box closed (puta, putb), taken up (takeboxa, takeboxb: no
 * inventory slot, it rides the hand as kiste_tragen), carried before the workshop (walk_dummy_with_box: gehen_kiste_*)
 * and set down there as the building's box (putboxa, putboxb, bendb); last, a tired sigh (tired). Ticks: the mann.3db
 * clips' frames at 10 a second (z_anims.tcl: benda buecken_a 6, bendb buecken_b 2, put ablegen 11, puta ablegen_a 6,
 * putb ablegen_b 5, takeboxa kiste_nehmen_ohne 3, takeboxb kiste_nehmen_mit 2, putboxa kiste_ablegen_mit 2, putboxb
 * kiste_ablegen_ohne 3, tired erschoepft 15). `over`: the steps from the workshop's spot back to the box before a
 * piece goes in (prod_go_near_workdummy; ours two tiles' walk, the farthest a dummy stands from it).
 */
export const BOXING = { benda: 6, bendb: 2, over: 2 * MOVE.walk, put: 11, puta: 6, putb: 5, takea: 3, takeb: 2, downa: 2, downb: 3, tired: 15 };
