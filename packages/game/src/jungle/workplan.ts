// How a gnome works a product at its workshop: the sequence of moves, and through it how long the product takes.
//
// The original has no production times. A workshop's script lists what the worker does for each material of the
// product (classes/work/<workshop>.tcl prod_actions_<material>, strung together by its prod_item_actions): walks
// between the workshop's dummies, single clips, and loops whose count runs from the most for a gnome who can't do it
// to the fewest for one who can (z_work_prod.tcl prod_anim_loop_expinfl: round((max - min) * (1 - exp_infl) + min)),
// with extra fumbling for the unskilled (a look, a scratch of the head, an accident) and coin-flip variants. exp_infl
// is the gnome's experience against the product's marks and its mood (genericprod.tcl prod_getgnomeexper; mood.ts
// expInfl). A fresh gnome grills a mushroom in about half a minute, a practised cook in a quarter of one.
//
// The lists below say the same in our own terms: one list per workshop and material. A step is a clip's name
// ("hungrig"), a clip looped by skill ("kurbeln_loop*3-9"), a walk to a dummy ("walk:2"; "walk" where the script
// only fetches the material), a tool taken or put away ("tool=axt", "tool="), the workshop's chips and dust on or off
// ("chips=1": set_chips and set_dust; "dust=1": set_dust alone, a stone's), the workshop's own machine clip started or
// stopped ("machine=saegen", "machine="), its particle sources on ("spray=0,1", "spray=": view/sources.ts, by the
// script's slot) or fired once as the next move begins ("burst=2,3": `set_particlesource this N 5`), its sources set up
// another way meanwhile ("alt=burst", "alt=": a fire's burst), the worker itself afire or smoking ("burn=fire",
// "burn=smoke", "burn=": its own sources 4 and 5, z_work_prod.tcl prod_fireaccident), the piece riding along its bench while the worker stands by ("glide:TICKS:FROM:TO", in
// tiles from the piece's dummy), one clip of several picked by the roll and played some times ("one:a|b|c*6"), a
// shield on its left arm ("shield=schild", "shield="), a wait while the workshop's machine does the work ("wait:10", or
// by skill "wait:20-100"; prod_waittime), the material being worked laid down as the piece ("piece=*@7"), or a branch: `dumb` (the roll is over its exp_infl), `deft` (under it), `shaky` (half a roll over it:
// `[random 0.5] > $exp_infl`), `clumsy` (exp_infl under a half), `{ under: x }` (exp_infl under x), `coin`, or a chance. The rules count the plan's ticks (a clip's frames at the engine's 10 a second), the view
// plays the same plan, so what is seen is what takes the time.
import { BROTHEL, type BuildingKind } from "./data.ts";
import { CLIP_FRAMES } from "./tech.ts";

export type Step = string | { when: "dumb" | "unsure" | "shaky" | "deft" | "clumsy" | "coin" | number | { under: number }; then: Step[]; else?: Step[] };

/** Frames of the gnome's clips the plans use (mann.3db; frau.3db has the same). */
export const FRAMES: Record<string, number> = { ...CLIP_FRAMES, ablegen: 11, ablegen_a: 6, ablegen_b: 5, akkuschrauber_end: 3, akkuschrauber_loop: 11, akkuschrauber_start: 3, buecken_a: 6, buecken_b: 2, erschoepft: 15, farm_streuen: 31, fuchsschwanz_end: 4, fuchsschwanz_loop: 8, fuchsschwanz_start: 5, gehen_loop: 10, haemmern_end: 3, haemmern_loop_holz: 8, haemmern_loop_stein: 8, haemmern_start: 2, haemmern_unfall_a: 25, hobeln_end: 4, hobeln_loop: 7, hobeln_start: 3, hungrig: 15, kontrolle: 9, kopf_kratzen: 17, kurbeln_end: 4, kurbeln_loop: 8, kurbeln_start: 3, meisseln_stehend_end: 4, meisseln_stehend_loop: 7, meisseln_stehend_start: 3, mittelkueche_a_end: 3, mittelkueche_a_loop: 9, mittelkueche_a_start: 5, mittelkueche_b_end: 4, mittelkueche_b_start: 13, pusten_feuer: 15, ruehren: 13, ruehren_end: 3, ruehren_loop: 7, ruehren_start: 3, schreck: 10, schalten_normal: 9, schalten_hoch: 9, treten_maschine: 11, weissnich: 17, werkeln_boden: 21, knopf_druecken: 11, haende_waermen: 25, strippe_ziehen: 9, werkeln_metall: 21, werkeln_stein: 21, werkeln_boden_holz: 21, werkeln_boden_stein: 21, werkeln_feuer: 17, werkeln_holz: 21, werkeln_boden_metall: 21, haemmern_loop_metall: 8, werkeln: 21, ungeduldig: 19, warten: 15, blicken_rechts_links: 9, buecken: 8 };
/** A walk between two dummies of a workshop: about a tile at a gnome's pace (an estimate: the engine walks the path). */
export const WALK_TICKS = 8;

// Pieces several workshops share.
// (The stone's dust from the first blow to the last: hauklotz.tcl, steinmetz.tcl, schreinerei.tcl prod_actions_Stein
// set_dust 1 and 0.)
const hammerStone: Step[] = ["tool=hammer", "haemmern_start", "haemmern_loop_stein", "dust=1", "haemmern_loop_stein*2-7", "haemmern_loop_stein*1-3", { when: "clumsy", then: ["haemmern_unfall_a"] }, "haemmern_loop_stein*1-3", "dust=0", "haemmern_end"];
const carveStone: Step[] = ["tool=hammer", "meisseln_stehend_start", "meisseln_stehend_loop", "dust=1", "meisseln_stehend_loop*2-7", "meisseln_stehend_loop*1-3", { when: "clumsy", then: ["haemmern_unfall_a"] }, "meisseln_stehend_loop*1-3", "dust=0", "meisseln_stehend_end"];
// hauklotz.tcl, steinmetz.tcl, schreinerei.tcl prod_actions_Stein: laid on the block, hammered or chiselled, taken off.
const stone: Step[] = ["walk", "walk:2", "ablegen_a", "ablegen_b", { when: "coin", then: hammerStone, else: carveStone }, "tool=", "ablegen_a", "ablegen_b", "walk:2"];
// steinmetz.tcl / hauklotz.tcl prod_actions_Stein and _Pilzstamm: from dummy 2 one of three places by the bench, a
// third each (`random 3.0`): turned back at 2, round by 1 to 0 turned right, or by 3 to 4 turned left; the piece laid
// on the bench (prod_beam_itemtype_to_dummypos: the stonemason's 9, or 8 from the left; the chopping block's 8),
// worked there, taken off again, back to 2. Before, it stood at 2 facing us and worked the air at its feet (the owner
// 2026-11-17: "sawing anim completely messed up in front of stone masson", "no stand").
const bench = (piece: string, d: number, left: number, work: Step[], places = true): Step[] => [
  "walk", "walk:2",
  places
    ? { when: 1 / 3, then: ["face=back", "ablegen_a", `piece=${piece}@${d}`], else: [{ when: 0.5, then: ["walk:1", "walk:0", "face=right", "ablegen_a", `piece=${piece}@${d}`], else: ["walk:3", "walk:4", "face=left", "ablegen_a", `piece=${piece}@${left}`] }] }
    : { when: 1, then: ["face=back", "ablegen_a", `piece=${piece}@${d}`] },
  "ablegen_b", ...work, "tool=", "ablegen_a", "piece=", "ablegen_b", "face=", "walk:2",
];
// schreinerei.tcl prod_actions_Pilzstamm at one of its three places: `go` there from 2, turned `face`; `back` the way
// to the same side again for the whittling.
const carpenter = (go: Step[], face: "back" | "right" | "left", back: Step[]): Step[] => [
  "walk", "walk:2", ...go, `face=${face}`, "ablegen_a", "piece=Pilzstamm@22", "ablegen_b",
  "fuchsschwanz_start", "fuchsschwanz_loop", "chips=1", "fuchsschwanz_loop*2-5", "fuchsschwanz_loop*3-6", "chips=0", "fuchsschwanz_end",
  "ablegen_a", "ablegen_b", "walk:2", "face=", "buecken_a", "buecken_b",
  {
    when: "coin",
    then: ["tool=akuschrauber", "akkuschrauber_start", "akkuschrauber_loop*3-10", "akkuschrauber_end", "tool="],
    else: [...back, `face=${face}`, "werkeln_holz", "chips=1", "werkeln_holz*2-5", "werkeln_holz*2-6", "chips=0", { when: "dumb", then: ["tool=hammer", "haemmern_start", "haemmern_loop_holz*2-5", "haemmern_unfall_a", "haemmern_loop_holz*2-5", "haemmern_end", "tool="] }],
  },
  "walk:2", "face=back", "ablegen_a", "piece=", "ablegen_b", "face=", "buecken_a", "buecken_b",
];
const saw = (a: string, b: string): Step[] => ["fuchsschwanz_start", "fuchsschwanz_loop", "chips=1", { when: 0.4, then: [`fuchsschwanz_loop*${a}`], else: [`fuchsschwanz_loop*${b}`, `fuchsschwanz_loop*${b}`] }, "chips=0", "fuchsschwanz_end"];
// feuerstelle.tcl prod_actions_Pilzstamm / _Stein: at dummy 1 turned right, the piece laid on the floor at 2
// (prod_beam_itemtype_to_dummypos), worked there, a scratch of the head and a shrug where it doesn't know, worked on,
// taken away. (`piece` empty: worked with nothing laid down, the cap's prod_walk_and_hide_itemtype.) Wood throws chips
// and dust, a stone its dust alone (set_chips and set_dust; set_dust).
const floor = (clip: string, piece: string, unsure = true): Step[] => {
  const on = piece === "Stein" ? "dust" : "chips";
  return [
    "walk", "walk:1", "face=right", "buecken_a", ...(piece ? [`piece=${piece}@2`] : []), "buecken_b", clip, `${on}=1`, `${clip}*1-4`,
    ...(unsure ? [{ when: "dumb" as const, then: [`${on}=0`, "kopf_kratzen", "weissnich", `${on}=1`, `${clip}*1-2`] }] : []),
    ...(unsure ? [`${clip}*1-4`] : []), `${on}=0`, "piece=", "face=", "walk",
  ];
};
// feuerstelle.tcl prod_actions_Pilzhut (Grillpilz) / _Hamster: a hungry look, the fire blown up (more puffs the less it
// knows: 5 under 0.1, else 1 + int(0.5 / exp_infl)), the piece on the spit, turned, seen to once more.
// At 0 facing us, then turned right to the fire; at 2 and 3 turned to it, its back to us.
const grill: Step[] = ["walk:0", "face=", "hungrig", "face=right", "pusten_feuer*fire", "face=", "walk", "walk:2", "face=back", "werkeln_feuer*1-3", "walk:3", "face=back", "kurbeln_start", "kurbeln_loop*3-9", "kurbeln_end", "walk:2", "face=back", "werkeln_feuer", "face="];
// moebeltischlerei.tcl: the machine kicked on (twice by one who doesn't know), running while the piece is worked at it
// (prod_machineanim moebeltischlerei.anim, its chips and dust on: a stone's dust alone), kicked off; then by hand
// unless it is deft (the axe's dust, the saw's chips).
const machine = (on: "chips" | "dust", hand: Step[]): Step[] => [
  "walk", "walk:2", "ablegen_a", "ablegen_b", "treten_maschine", { when: "dumb", then: ["kopf_kratzen", "treten_maschine"] },
  "machine=anim", `${on}=1`, "werkeln_holz*1-5", "treten_maschine", "machine=", `${on}=0`, ...hand, "ablegen_a", "ablegen_b", "erschoepft",
];
const machineWood = machine("chips", [{ when: "deft", then: [], else: [{ when: "coin", then: ["tool=axt", "haemmern_start", "dust=1", { when: "dumb", then: ["haemmern_unfall_a"] }, "haemmern_loop_holz*2-5", "dust=0", "tool="], else: saw("3-10", "2-5") }] }]);

// z_work_prod.tcl prod_fireaccident: the worker catches fire (its own source 4: particle 27 all over its body, 16 a
// frame, at most 256), waits a breath, starts, runs to the workshop's dummy and beats the flames out
// (fireaccident_start, four loops); the fire out, it smokes (its source 5: particle 6) through a loop more and the end,
// then a tired sigh. Where the scripts call it: the weapon smithy's and the steam hammer's fire fed, the blast furnace's
// coal, the smelter's stem (`[random 0.5] > $exp_infl` and one time in ten), the steam engine's coal (exp_infl under
// 0.4, one time in five).
const fireAccident = (dummy: number): Step[] => [
  "burn=fire", "warten", "schreck", `walk:${dummy}`, "flammen_loeschen_start", "flammen_loeschen_loop*4-4",
  "burn=smoke", "flammen_loeschen_loop", "flammen_loeschen_end", "burn=", "erschoepft",
];
const mayBurn = (dummy: number): Step => ({ when: "shaky", then: [{ when: 0.1, then: fireAccident(dummy) }] });
// waffenschmiede.tcl prod_actions_Kohle: laid into the fire and waited by while it bursts (set_fireburst 1 from the
// first second to the end); or, for one unsure of it one time in ten, it catches fire there instead.
const fuelWait: Step[] = ["walk:1", "warten", "alt=burst", "ungeduldig", "warten"];
const fuel: Step[] = ["walk", "walk:2", "buecken_a", "buecken_b", { when: "shaky", then: [{ when: 0.1, then: fireAccident(1), else: fuelWait }], else: fuelWait }, "warten*2-2", "alt="];
// dampfhammer.tcl prod_actions_Eisen / _Stein, up to the piece laid aside: the hammer runs from the kick that starts
// it to the one that stops it (prod_machineanim dampfhammer.ani start / .standard stop), the anvil's dust with it.
const hammered = (work: string, loop: string): Step[] => [
  "walk", "walk:1", "tool=hammer", "haemmern_start", "haemmern_loop_metall*1-5", "haemmern_end", "tool=", "walk:1", "treten_maschine",
  { when: "dumb", then: ["kopf_kratzen", "weissnich", "treten_maschine"] },
  "machine=ani", "dust=1", "walk:1", `${work}*1-5`,
  { when: "dumb", then: ["kontrolle", "kopf_kratzen", "tool=hammer", "haemmern_start", `${loop}*1-5`, "haemmern_end", "tool="] },
  "walk:1", "treten_maschine", "dust=0", "machine=", "walk:1", "ablegen_a", "ablegen_b",
];
// dampfhammer.tcl prod_actions_Kohle (a stem the same): laid into the fire, a step back, the fire bursts from a second
// on to the end (fireburst 1, fireburst 0); one unsure of it may catch fire after two seconds of it.
const stoke: Step[] = ["walk", "walk:9", "buecken_a", "buecken_b", "walk:9", "warten", "alt=burst", "warten", mayBurn(6), "warten", "alt="];

/** A workshop's moves for one piece of a material ("default": any other). */
/** Turned any of the four ways (dojo.tcl: `prod_turn` front, left, right or back). */
const anyWay: Step[] = [{ when: 0.25, then: ["face=left"], else: [{ when: 1 / 3, then: ["face=right"], else: [{ when: "coin", then: ["face=back"], else: ["face="] }] }] }];
const lathe = (piece: string, before: Step[], work: Step[], after: Step[]): Step[] => [
  "walk", "walk:1", "face=back", "ablegen_a", `piece=${piece}@10`, "ablegen_b", ...before,
  "walk:18", "face=back", "treten_maschine", { when: "dumb", then: ["kopf_kratzen", "werkeln", "treten_maschine"] }, "machine=anim", "spray=4",
  "walk:1", "face=back", ...work, "walk:18", "face=back", "treten_maschine", "spray=", "machine=", ...after,
  "walk:1", "face=back", "ablegen_a", "piece=", "ablegen_b",
];
const rowPause: Step[] = [{ when: 0.3, then: [], else: ["one:raeuspern|buecken|kratzen|blicken_rechts_links|aufatmen|naseabstreifen"] }];
const pupilTurn = "one:kontrolle|dialog_ac_negativ_b|dialog_gruss_positiv|dialog_re_negativ_b|dialog_re_neutral_c|dialog_re_positiv_a|erfinden_b|erfinden_c|wippen|aufatmen";
const nap: Step[] = ["stehend_schlafen_start", "one:stehend_schlafen_loop*4", "stehend_schlafen_end"];
export const PLANS: Partial<Record<BuildingKind, Record<string, Step[]>>> = {
  Feuerstelle: {
    Grill: grill,
    Pilzstamm: floor("werkeln_boden_holz", "Pilzstamm"),
    Stein: floor("werkeln_boden_stein", "Stein"),
    // prod_actions_Pilzhut for anything but a grilled mushroom (and prod_actions_default): worked on the floor.
    default: floor("werkeln_boden_holz", "Pilzhut", false),
  },
  Hauklotz: {
    // hauklotz.tcl prod_actions_Pilzstamm: split with the axe, the unsure one looks it over and whittles, then
    // hammered or sawn into boards.
    Pilzstamm: bench("Pilzstamm", 8, 8, [
      "tool=axt", "haemmern_start", "haemmern_loop_holz", "chips=1", "haemmern_loop_holz*3-15", "haemmern_loop_holz*2-5", "chips=0", "haemmern_end", "tool=",
      { when: "dumb", then: ["kontrolle", "kopf_kratzen", "werkeln_holz", "chips=1", "werkeln_holz*1-3", "chips=0", "kontrolle"] },
      { when: "coin", then: ["tool=hammer", "haemmern_start", "haemmern_loop_holz", { when: 0.4, then: ["haemmern_loop_holz*3-10"], else: ["haemmern_loop_holz*2-5", "haemmern_loop_holz*2-5"] }, "haemmern_end"], else: saw("3-10", "2-5") },
    ]),
    Stein: bench("Stein", 8, 8, [{ when: "coin", then: hammerStone, else: carveStone }]),
  },
  Steinmetz: {
    Stein: bench("Stein", 9, 8, [{ when: "coin", then: hammerStone, else: carveStone }]),
    // steinmetz.tcl prod_actions_Pilzstamm: turned back at dummy 2 (its only place), planed or whittled on the bench.
    Pilzstamm: bench("Pilzstamm", 9, 9, [{ when: "coin", then: ["tool=hobel", "hobeln_start", "hobeln_loop", "chips=1", "hobeln_loop*2-8", "hobeln_loop*2-7", "chips=0", "hobeln_end", "tool="], else: ["werkeln_holz", "chips=1", "werkeln_holz*2-5", "werkeln_holz*2-5", "chips=0"] }], false),
  },
  Schreinerei: {
    // schreinerei.tcl prod_actions_Pilzstamm: one of three places by the bench, a third each (`random 3.0`, kept for
    // the whole piece): at 2 turned back, by 3 turned right, or by 4 turned left; the piece laid on the bench (near
    // dummy 22), sawn in two, one board laid down in front at 2; then screwed together there, or back at the place
    // (by 1 to 0, or by 3 to 4) whittled and, by the unsure, hammered; both boards picked up at 2.
    Pilzstamm: [
      { when: 1 / 3, then: carpenter([], "back", []), else: [{ when: 0.5, then: carpenter(["walk:3"], "right", ["walk:1", "walk:0"]), else: carpenter(["walk:4"], "left", ["walk:3", "walk:4"]) }] },
    ],
    Stein: stone,
    Pilzhut: ["walk", "walk:2", "ablegen_a", "ablegen_b", "tool=hammer", "haemmern_start", "haemmern_loop_holz", "haemmern_loop_holz*2-7", "haemmern_loop_holz*1-3", { when: "clumsy", then: ["haemmern_unfall_a"] }, "haemmern_loop_holz*1-3", "haemmern_end", "tool=", "ablegen_a", "ablegen_b"],
  },
  Brauerei: {
    // brauerei.tcl prod_actions_Pilzhut (a caterpillar and the rest the same): at the vat from one of three places
    // (at 1 turned back, by 0 to 3 turned right, by 13 to 2 turned left), put in, stirred; the unsure goes back to 1
    // and looks at us hungry.
    default: [
      "walk", "walk:1",
      { when: 1 / 3, then: ["face=back"], else: [{ when: 0.5, then: ["walk:0", "walk:3", "face=right"], else: ["walk:13", "walk:2", "face=left"] }] },
      "ablegen", "ruehren_start", "ruehren_loop*3-15", "ruehren_end", "face=",
      { when: "dumb", then: ["walk:1", "hungrig"] },
    ],
    // prod_actions_Pilzstamm: at 1 turned right, the stem laid on the floor at 4, worked into a board, taken.
    Pilzstamm: ["walk", "walk:1", "face=right", "buecken_a", "piece=Pilzstamm@4", "buecken_b", "chips=1", "werkeln_boden_holz*1-6", "werkeln_boden_holz*1-6", "chips=0", "piece=", "face=", "walk"],
  },
  // laufrad.tcl prod_actions_Pilzhut: the cap fed to the wheel's hamster.
  // (prod_go_near_workdummy 2, turned back to the wheel.)
  Laufrad: { default: ["walk", "walk:2", "face=back", "werkeln_feuer*1-3", "face="] },
  // waffenschmiede.tcl: coal laid into the fire and waited by (its burst); a stem burnt the same or, as likely, worked
  // into a board; iron, ore and stone worked at the running machine, its steam on (set_steam).
  Waffenschmiede: {
    Kohle: fuel,
    Pilzstamm: [{ when: "coin", then: fuel, else: ["walk", "walk:1", "chips=1", "werkeln_holz*1-5", "werkeln_holz*1-5", "chips=0", "walk"] }],
    default: ["walk", "walk:2", "machine=anim", "spray=2,3,6", "werkeln_metall*2-6", "spray=", "machine=", "erschoepft"],
  },
  // dampfhammer.tcl: the piece hammered on the anvil, the steam hammer kicked on (twice by one who doesn't know),
  // worked under it, looked over and hammered again by the unsure, the hammer kicked off; iron is then cooled in the
  // tub, smoking (smoke 1). Coal and stems go into its fire (the fire's burst, and the unsure one's fire accident).
  Dampfhammer: {
    Eisen: [...hammered("werkeln_metall", "haemmern_loop_metall"), "walk:0", "spray=2", "warten", "spray=", "ablegen_a", "ablegen_b"],
    Stein: hammered("werkeln_stein", "haemmern_loop_stein"),
    Kohle: stoke,
    Pilzstamm: stoke,
    default: [...hammered("werkeln_metall", "haemmern_loop_metall"), "walk:0", "spray=2", "warten", "spray=", "ablegen_a", "ablegen_b"],
  },
  // dampfmaschine.tcl prod_actions_Kohle: the coal to the fire door, bent down and worked in on the floor; one unsure
  // of it (exp_infl under 0.4) catches fire one time in five, else scratches its head and kicks the machine.
  Dampfmaschine: { default: ["walk", "walk:0", "buecken", "werkeln_boden*1-5", { when: { under: 0.4 }, then: [{ when: 0.2, then: fireAccident(10), else: ["kopf_kratzen", "treten_maschine"] }] }, "erschoepft"] },
  // schmiede.tcl: a stem burnt in the fire (a start at its burst: set_fireburst); a stone hammered on the anvil (its
  // dust); the iron into the fire, waited for, hammered on the anvil, sparks flying (set_sparks; an accident for the
  // unsure), then cooled in the water bath, smoking (set_smoke).
  Schmiede: {
    Pilzstamm: ["walk", "walk:3", "buecken_a", "buecken_b", "warten", "alt=burst", "schreck", "warten*3-3", "alt="],
    Stein: ["walk", "walk:6", "ablegen_a", "ablegen_b", "tool=hammer", "haemmern_start", "haemmern_loop_stein", "dust=1", "haemmern_loop_stein*2-10", { when: "clumsy", then: ["haemmern_unfall_a"] }, "haemmern_loop_stein*2-10", "dust=0", "haemmern_end", "tool=", "ablegen_a", "ablegen_b", "walk:6"],
    Eisen: [
      "walk", "walk:3", "buecken_a", "buecken_b", "warten", "ungeduldig", "warten", "buecken_a", "buecken_b", { when: "coin", then: [], else: ["walk:6"] },
      "ablegen_a", "ablegen_b", "tool=hammer", "haemmern_start", "haemmern_loop_metall", "spray=3,4", "haemmern_loop_metall*2-8", "haemmern_loop_metall*1-4", { when: "clumsy", then: ["haemmern_unfall_a"] }, "haemmern_loop_metall*1-4", "spray=", "haemmern_end", "tool=",
      "ablegen_a", "ablegen_b", "walk:6", "walk:1", "ablegen_a", "ablegen_b", "spray=2", "werkeln", "warten*7-7", "spray=", "ablegen_a", "ablegen_b", "walk:6",
    ],
  },
  // schmelze.tcl prod_item_actions: the stems (and coal) into the fire one by one, the machine kicked on, each lump
  // of ore laid before it and worked on the floor; the piece's end (the machine off, a look about, worn out) rides on
  // the last lump's list here.
  Schmelze: {
    Pilzstamm: ["walk", "walk:4", "buecken_a", "buecken_b", "warten*0-4", mayBurn(3)],
    Eisenerz: ["walk", "walk:0", "treten_maschine", "walk:2", "buecken_a", "buecken_b", "warten", "werkeln_boden_metall*1-5", "walk:0", "buecken", "walk:2", "blicken_rechts_links", "walk:3", "erschoepft"],
  },
  // saegewerk.tcl: a stem is laid on the saw's bed, the saw switched on, and the stem rides through it (25 half
  // seconds, the chips flying while the blade is in it); switched off, the piece is taken to the bench, where one for
  // whom it didn't come out right looks it over and takes the axe to it. Stone, iron and caps are worked at the bench.
  Saegewerk: {
    Pilzstamm: [
      "walk", "walk:3", "face=left", "ablegen_a", "piece=Pilzstamm@29", "ablegen_b", "walk:2", "walk:1", "face=back", "schalten_normal", "machine=saegen",
      "glide:25:0:-0.5", "spray=0,1", "glide:90:-0.5:-2.3", "spray=", "glide:10:-2.3:-2.5", "schalten_normal", "machine=", "walk:0", "walk:13", "face=right",
      { when: "dumb", then: ["kontrolle", "kopf_kratzen", "schreck", "tool=axt", "haemmern_start", "haemmern_loop_holz", "spray=2", "haemmern_loop_holz*2-5", "haemmern_loop_holz*2-5", "spray=", "haemmern_end", "tool="] },
      "ablegen_a", "piece=", "ablegen_b",
    ],
    Stein: [
      "walk", "walk:0", "walk:13", "face=right", "ablegen_a", "piece=Stein@28", "ablegen_b", "tool=hammer",
      { when: "coin", then: ["haemmern_start", "haemmern_loop_stein", "spray=3", "haemmern_loop_stein*2-8", { when: "dumb", then: ["haemmern_unfall_a"] }, "haemmern_loop_stein*2-10", "spray=", "haemmern_end"], else: ["meisseln_stehend_start", "meisseln_stehend_loop", "spray=3", "meisseln_stehend_loop*2-7", "meisseln_stehend_loop*1-3", { when: "clumsy", then: ["haemmern_unfall_a"] }, "meisseln_stehend_loop*1-3", "spray=", "meisseln_stehend_end"] },
      "tool=", "ablegen_a", "piece=", "ablegen_b", "walk:0",
    ],
    Eisen: ["walk", "walk:0", "walk:13", "face=right", "ablegen_a", "piece=Eisen@28", "ablegen_b", "tool=hammer", "haemmern_start", "haemmern_loop_metall", "spray=3", "haemmern_loop_metall*2-8", { when: "dumb", then: ["haemmern_unfall_a"] }, "haemmern_loop_metall*2-10", "spray=", "haemmern_end", "tool=", "ablegen_a", "piece=", "ablegen_b", "walk:0"],
    Pilzhut: [
      "walk", "walk:0", "walk:13", "face=right", "ablegen_a", "piece=Pilzhut@28", "ablegen_b",
      { when: "coin", then: ["hobeln_start", "hobeln_loop", "spray=2", "hobeln_loop*5-20", "spray=", "hobeln_end"], else: ["tool=axt", "haemmern_start", "haemmern_loop_holz", "spray=2", "haemmern_loop_holz*1-6", { when: "dumb", then: ["haemmern_unfall_a"] }, "haemmern_loop_holz*1-6", "spray=", "haemmern_end", "tool="] },
      "ablegen_a", "piece=", "ablegen_b", "walk:0",
    ],
    default: ["walk", "werkeln_boden*5-25", "walk:6"],
    end: ["tool=", "walk:2", "face=", "ungeduldig"],
  },
  // dojo.tcl prod_item_actions with z_work_prod.tcl prod_Dojo_anfaenger: at a run to the mat's middle, turned any
  // way, one move of the training's own picked and done six times (the sword of wood in hand, the shield on the arm);
  // the archer shoots from the mat's front and then goes to look: mostly a miss.
  Dojo: {
    _Kungfu: ["walk:0", ...anyWay, "stand_zu_kungfustand", "kungfu_standanim", "one:kungfu_mitte_blo|kungfu_oben_blo|kungfu_unten_blo|kungfu_taenzel_a|kungfu_ausw_jump|kungfu_ausw_seite|kungfu_ausw_zurueck*6"],
    _Schwertkampf: ["walk:0", ...anyWay, "tool=schwert", "one:schwert_ausw_duck|schwert_ausw_jump|schwert_ausw_zurueck|schwert_mitte_blo|schwert_mitte_hieb|schwert_mitte_stech|schwert_oben_blo|schwert_oben_hieb|schwert_oben_stech|schwert_rauf_hieb|schwert_runter_hieb|schwert_unten_blo|schwert_unten_hieb*6", "tool="],
    _Zweihandkampf: ["walk:0", ...anyWay, "tool=schwert", "one:zweihand_ausw_jump|zweihand_mitte_blo|zweihand_mitte_hieb|zweihand_oben_blo|zweihand_oben_hieb|zweihand_oben_runterblock|zweihand_rauf_hieb|zweihand_runter_hieb|zweihand_unten_blo|zweihand_unten_hieb*6", "tool="],
    _Verteidigung: ["walk:0", ...anyWay, "shield=schild", "one:stand_schild_blo|schild_mitte_blo|schild_oben_blo|schild_unten_blo*6", "shield="],
    _Schusswaffen: ["walk:2", "face=back", "one:schiessen_bogen*6", "walk:5", "face=", { when: 0.25, then: ["jubeln"], else: ["bowl_verlieren"] }],
  },
  // dreherei.tcl: every piece is laid on the lathe's bed, the machine kicked on from its side (one unsure of it
  // scratches its head, fiddles and kicks again) and the piece worked while it turns, dust in the air (sparks from
  // metal, chips from wood); kicked off, and one for whom it didn't come out right (`random 1.5 > exp_infl`: "unsure")
  // goes over it by hand: iron welded, stone and gold hammered. Wood is sawn by hand first by the unsure.
  Dreherei: {
    Eisen: lathe("Eisen", [], ["spray=0,1,4", "werkeln_metall*1-5", "werkeln_metall*1-5", "spray=4"], [
      { when: "unsure", then: ["walk:1", "face=", "schweissbrille_auf", "tool=handschweissgeraet", "face=back", "schweissen_start", "spray=0,1", "schweissen_loop*1-10", "spray=", "schweissen_end", "face=", "tool=", "schweissbrille_ab"] },
    ]),
    Stein: lathe("Stein", [], ["werkeln_stein*1-5", "werkeln_stein*1-5"], [{ when: "unsure", then: ["walk:1", "face=", "tool=hammer", "face=back", "haemmern_start", "spray=4", "haemmern_loop_stein*1-10", "spray=", "haemmern_end", "face=", "tool="] }]),
    Pilzstamm: lathe(
      "Pilzstamm",
      [{ when: "unsure", then: ["fuchsschwanz_start", "fuchsschwanz_loop", "spray=2,3,4", { when: 0.4, then: ["fuchsschwanz_loop*3-10"], else: ["fuchsschwanz_loop*2-5", "fuchsschwanz_loop*2-5"] }, "spray=", "fuchsschwanz_end"] }],
      ["spray=2,3,4", "werkeln_holz*1-5", "werkeln_holz*1-5", "spray=4"],
      [],
    ),
    Pilzhut: lathe("Pilzhut", [{ when: "unsure", then: ["fuchsschwanz_start", "fuchsschwanz_loop", "spray=2,3,4", "fuchsschwanz_loop*1-10", "spray=", "fuchsschwanz_end"] }], ["spray=2,3,4", "werkeln_holz*1-6", "spray=4"], []),
    Hamster: ["walk", "walk:1", "face=back", "ablegen_a", "piece=Hamster@10", "ablegen_b", "werkeln*1-6", "ablegen_a", "piece=", "ablegen_b"],
    Gold: lathe("Gold", [], ["spray=0,1,4", "werkeln_metall*1-8", "spray=4"], [{ when: "unsure", then: ["walk:1", "face=", "tool=hammer", "face=back", "haemmern_start", "spray=4", "haemmern_loop_metall*1-10", "spray=", "haemmern_end", "face=", "tool="] }]),
    end: ["tool=", "walk:0"],
  },
  // theater.tcl prod_item_actions: at the curtain's rope (dummy 3) it is drawn open, a cough to the front, the show
  // (its start, the two scenes in the script's order, its bow), the curtain drawn shut and a breath of relief.
  Theater: {
    _Theatervorstellung: [
      "walk:3", "face=left", "werkeln", "machine=vorhang_oeffnen!", "glide:20:0:0", "face=", "raeuspern", "face=left", "machine=vorhang_auf",
      "buehne_start", "buehne_a", "buehne_b", "buehne_a", "buehne_a", "buehne_b", "buehne_a", "buehne_b", "buehne_end",
      "face=left", "werkeln", "machine=vorhang_schliess!", "glide:20:0:0", "face=", "aufatmen", "machine=",
    ],
  },
  // disco.tcl prod_item_actions: at the desk (dummy 14), the machine on (disco.anim, a loop), to the front, a record
  // put on, then ten turns of the records: scratched (dj_c) three times in ten, else one hand high (dj_high).
  Disco: {
    _Auflegen: ["walk:14", "machine=anim", "face=", "dj_a", ...Array<Step>(10).fill({ when: 0.3, then: ["dj_c"], else: ["dj_high"] })],
  },
  // schule.tcl prod_item_actions: with pupils on the seats the teacher talks at the desk, writes on the board three
  // times, walks down the rows with a pause at each (a cough, a look about...), turns to the pupils row by row on the
  // way back, has an idea, a last word at the desk, and nods off standing; with nobody there only an impatient look
  // and the nap.
  Schule: {
    _Unterricht: [
      "walk:0", "face=right", "dialog_pa_neutral_c", "dialog_ac_neutral_b", "walk:1", "face=right", "dialog_pa_neutral_c", "face=back", "one:tafel_schreiben*3", "face=right", "dialog_ac_neutral_b",
      "walk:3", "face=right", ...rowPause, "walk:5", "face=right", ...rowPause, "walk:7", "face=right", ...rowPause, pupilTurn, "walk:5", pupilTurn, "walk:3", pupilTurn, "erfinden_b",
      "walk:0", "face=right", "dialog_re_negativ_a", ...nap,
    ],
    "_Unterricht:empty": ["walk:0", "face=right", "ungeduldig", ...nap],
  },
  Tischlerei: {
    Pilzstamm: machineWood,
    Pilzhut: machineWood,
    Stein: machine("dust", ["tool=hammer", "haemmern_start", "dust=1", { when: "dumb", then: ["haemmern_unfall_a"] }, "haemmern_loop_stein*0-3", "dust=0", "tool="]),
  },
  // schleiferei.tcl prod_actions_Kristallerz (every material alike): the ore fetched, the machine switched on at its
  // button (dummy 1), the piece planed against its wheel there while sparks and steam fly (the unsure one's accident,
  // a scratch of the head and a fresh start), a tired sigh, the machine switched off; the product laid down at 2.
  Schleiferei: {
    default: [
      "walk:2", "walk", "walk:1", "face=back", "knopf_druecken", "machine=anim", "spray=0,1,6,7,2,3,4,5", "hobeln_start", "hobeln_loop*1-7",
      { when: "dumb", then: ["hobeln_unfall", "hobeln_end", "kopf_kratzen", "hobeln_start"] },
      "hobeln_loop*1-7", "hobeln_end", "spray=", "erschoepft", "knopf_druecken", "machine=",
    ],
    end: ["walk:2", "face="],
  },
  // kristallschmiede.tcl prod_item_actions, the crane for every material: its button pressed at dummy 11 (one unsure of
  // it, one time in five, waits, scratches its head and kicks the machine); the crane goes down outside, lifts the
  // piece, swings in and sets it down inside (dummy 7); the machine pounds it, steaming, sparks at each blow (sources.ts BEATS), the longer the
  // less the worker knows (prod_actions_default: 10 - 8 exp_infl s); the button again, the crane swings out, and the
  // piece is taken up at 7. The product is laid down at 1.
  Kristallschmiede: {
    default: [
      "walk:11", "face=back", "knopf_druecken", { when: "clumsy", then: [{ when: 0.2, then: ["warten", "kopf_kratzen", "treten_maschine"] }] },
      "machine=heben_runter!", "wait:10", "machine=heben_rauf!", "wait:10", "machine=einschwenk!", "wait:14", "machine=heb_innen_runter!", "wait:10",
      "piece=*@7", "machine=heb_innen_rauf!", "wait:10", "machine=anim", "spray=0,1,2", "wait:20-100", "spray=", "machine=heb_innen",
      "knopf_druecken", "machine=ausschwenk!", "wait:14", "machine=", "walk:7", "face=back", "buecken_a", "piece=", "buecken_b",
    ],
    end: ["walk:1", "face="],
  },
  // labor.tcl prod_actions_default (every material): at the desk (dummy 4) the crane called (one unsure of it, one
  // time in five, waits, scratches its head and kicks the machine); it swings out and down, the material is fetched and
  // hung on its hook at dummy 0, the button again: the crane swings in and drops it into the tube, which flashes (magic
  // dust or a flame, and a white cloud), and the crane swings home. One who doesn't know what it does, two times in
  // five, then reckons on its calculator and shrugs (at 3), or puts something down at 6, looks about, takes a drug and
  // cheers. The end: the potion comes out below (its dust), is carried from 6 and set down at 0, an impatient look.
  Labor: {
    default: [
      "walk:4", "face=back", "knopf_druecken", { when: "clumsy", then: [{ when: 0.2, then: ["warten", "kopf_kratzen", "treten_maschine"] }] },
      "machine=ausschwenk!", "wait:20", "machine=kran_unten", "walk", "walk:0", "face=right", "buecken_a", "buecken_b",
      "walk:4", "face=back", "knopf_druecken", "machine=einschwenk!", "wait:18", { when: "coin", then: ["burst=2,3"], else: ["burst=4,3"] }, "wait:10",
      "machine=einschwenk_b!", "wait:20", "machine=",
      { when: "dumb", then: [{ when: 0.2, then: ["walk:3", "face=back", "taschenrechner", "kopf_kratzen", "face=right", "weissnich"], else: [{ when: 0.25, then: ["walk:6", "face=back", "ablegen", "face=", "blicken_rechts_links", "drogen_nehmen", "jubeln"] }] }] },
    ],
    end: ["walk:0", "face=back", "burst=5", "walk:6", "face=back", "ablegen_a", "ablegen_b", "walk:0", "face=", "ungeduldig"],
  },
  // reaktor.tcl prod_actions_Kristall: the crystal fetched and put in on the floor at dummy 2 (turned to it), turned
  // left the lever thrown up (one unsure of it scratches its head, throws it again and looks it over turned right);
  // back to 0. Nothing more at its end.
  Reaktor: {
    default: ["walk", "walk:2", "face=back", "werkeln_boden*1-3", "face=left", "schalten_hoch", { when: "dumb", then: ["kopf_kratzen", "schalten_hoch", "face=right", "kontrolle"] }, "face=", "walk:0"],
    end: [],
  },
};
// (dreherei.tcl prod_actions_default is the iron's way, prod_actions_Kristall the gold's.)
PLANS.Dreherei!.default = PLANS.Dreherei!.Eisen;
PLANS.Dreherei!.Kristall = PLANS.Dreherei!.Gold;
const drives = (steps: Step[]): boolean => steps.some((st) => (typeof st === "string" ? st.startsWith("machine=") : drives(st.then) || drives(st.else ?? [])));
/** The workshops whose plans run their machine's clip ("machine=", prod_machineanim): the view plays it as they say. */
export const MACHINE_PLANS = new Set((Object.keys(PLANS) as BuildingKind[]).filter((k) => Object.values(PLANS[k]!).some(drives)));
/**
 * mittelalterkueche.tcl prod_item_actions: a dish is one sequence for all its materials: fetched, a hungry look, the
 * pan (or the soup's pot, stirred) on the stove, an accident for the unsure, tasted at the table.
 */
const KITCHEN = (soup: boolean, materials: number): Step[] => [
  // (At the stove facing us for the hungry look, then turned to it; the shrug after a scare turned left; at 4 turned
  // to the shelf, then to us for the sigh: mittelalterkueche.tcl prod_item_actions' turns.)
  // (The chimney smokes from the pan's going on to the dish's taking off, set_smoke; the accident's own smoke with it,
  // set_smokeaccident.)
  ...Array<Step>(materials).fill("walk"), "walk:3", "face=", "hungrig", "face=back", "spray=3", "ablegen_a", "ablegen_b",
  ...(soup ? ["ruehren*2-15"] : ["mittelkueche_a_start", "mittelkueche_a_loop*4-30", "mittelkueche_a_end"]),
  { when: "dumb", then: ["spray=3,4", "schreck", "mittelkueche_a_loop*4-15", "face=left", "weissnich", "spray=3", "face=back"] },
  "ablegen_a", "ablegen_b", "spray=", "walk:4", "face=back", "mittelkueche_b_start", "mittelkueche_b_end", "face=", "erschoepft", "walk:2",
];

/**
 * industriekueche.tcl prod_item_actions: as the medieval kitchen's, at its own places: the stove at dummy 9 (smoking
 * while it cooks), the dish tasted at 7 (four to eight loops), set out at 19.
 */
const KITCHEN_INDUSTRIAL = (soup: boolean, materials: number): Step[] => [
  ...Array<Step>(materials).fill("walk"), "walk:9", "face=", "hungrig", "face=back", "spray=0",
  ...(soup ? ["ruehren*2-15"] : ["indust_kueche_a_start", "indust_kueche_a_loop*4-30", "indust_kueche_a_end"]),
  { when: "dumb", then: ["spray=0,1", "schreck", "indust_kueche_a_loop*4-15", "face=left", "weissnich", "spray=0", "face=back"] },
  "spray=", "walk:7", "face=back", "indust_kueche_b_start", "indust_kueche_b_loop*4-8", "indust_kueche_b_end", "face=", "erschoepft", "walk:19",
];

/**
 * hochofen.tcl prod_item_actions: a charge is one sequence. The coal first, each lump worked into the fire (the unsure
 * one scratches its head and warms its hands); the door opened by its button, the ore laid in, the door shut; the
 * machine kicked on and waited by, the longer the less the worker knows (int(4 * (1 - exp_infl)) waits, a shrug
 * between them); kicked off, the rope pulled so the metal runs into the tub, waited for and taken out.
 */
const FURNACE = (materials: string[], e: number): Step[] => {
  const steps: Step[] = [];
  for (const m of materials) if (m === "Kohle") steps.push("walk", "walk:1", { when: "dumb", then: ["kopf_kratzen", "haende_waermen"] }, "buecken", "werkeln_boden_holz*1-3", mayBurn(1));
  steps.push("walk:1", "knopf_druecken", "warten");
  for (const m of materials) if (m !== "Kohle") steps.push("walk", "walk:1", "ablegen");
  // (While it runs its valves steam and its chimney smokes: set_steam, set_smoke. The metal running into the tub flashes
  // there and puffs steam, set_melting and set_steam, at once taken back: fired once.)
  steps.push("walk:1", "knopf_druecken", "walk:2", "treten_maschine", "spray=1,2,3");
  const waits = Math.floor(4 * (1 - e));
  for (let i = 0; i < waits; i++) steps.push({ when: "coin", then: ["walk:2"], else: ["walk:0"] }, "warten", "walk:1", ...(i < waits - 1 ? ["weissnich"] : []));
  steps.push("walk:2", "treten_maschine", "spray=", "walk:0", "strippe_ziehen", "burst=5,4,1,2", "warten*1-3", "ablegen_a", "walk:1", "erschoepft");
  return steps;
};

/**
 * waffenfabrik.tcl prod_item_actions: each material fetched and fed in at the top (dummy 3: waffenfabrik_a up the
 * steps, _b down again); at one of its two panels (dummy 0 or 6, a coin) the machine is switched on (one unsure of it,
 * one time in five, waits, scratches its head and kicks it) and runs int((1.1 - exp_infl) * 20) turns of the
 * worker's, each one of five: over to a panel, a look at it and pressed buttons, a look about and a kick, a dropped
 * bowl, or nothing (the script's two waits never get into its list: `lappend $rlst`); switched off at a panel, and
 * the product taken out at the top.
 */
const WEAPONFACTORY = (materials: number, e: number): Step[] => {
  const panel: Step[] = [{ when: "coin", then: ["walk:0"], else: ["walk:6"] }, "face=back"];
  const press: Step[] = ["knopf_druecken", { when: "clumsy", then: [{ when: 0.2, then: ["warten", "kopf_kratzen", "treten_maschine"] }] }];
  const steps: Step[] = [];
  for (let k = 0; k < materials; k++) steps.push("walk", "walk:3", "face=", "waffenfabrik_a", "waffenfabrik_b");
  steps.push(...panel, ...press, "machine=anim", "spray=0,1,2,3,4,5,6");
  for (let i = 0, n = Math.floor((1.1 - e) * 20); i < n; i++) {
    steps.push({
      when: 0.2,
      then: panel,
      else: [{ when: 0.25, then: [], else: [{ when: 1 / 3, then: ["kontrolle", "kopf_kratzen", "knopf_druecken", "kontrolle", "knopf_druecken"], else: [{ when: 0.5, then: ["kontrolle", "kopf_kratzen", "blicken_rechts_links", "treten_maschine"], else: ["bowl_verlieren"] }] }] }],
    });
  }
  steps.push(...panel, ...press, "spray=", "machine=", "walk:3", "face=", "waffenfabrik_a", "waffenfabrik_b");
  return steps;
};

/**
 * tempel.tcl prod_item_actions: the altar kicked up out of the floor at dummy 1 (its four bowls alight); every
 * offering carried up the steps (dummy 16: tempelwalkup) and laid on the altar (7), and down again; the altar kicked
 * on at 3, it swings and bleeds while the worker prays at the steps, the longer the less it knows; the altar sinks
 * back, and the product is laid down at 2. (Bringing a gnome back, its cap among the offerings: rules.ts revive.)
 */
const TEMPLE = (materials: string[]): Step[] => [
  "walk:1", "face=back", "treten_maschine", "machine=ausfahren!", "wait:13", "spray=0,1,2,3", "machine=oben",
  ...materials.flatMap((m): Step[] => ["walk", "walk:16", "face=", "tempel_a", `piece=${m}@7`, "tempel_b"]),
  "walk:3", "face=back", "treten_maschine", "machine=einschalt!", "wait:13", "machine=pendeln", "spray=0,1,2,3,4,5,6",
  "walk:16", "face=back", "beten_start", "beten_loop*3-7", "piece=", "spray=0,1,2,3", "beten_end", "spray=", "machine=einfahren!", "wait:15", "machine=", "walk:2", "face=",
];

/**
 * luxuskueche.tcl prod_item_actions: every material fetched; one unsure of it first scratches its head and puts things
 * about at the shelf (dummy 5); at the stove (3) a hungry look, then turned to it: a soup stirred in its pot, anything
 * else cooked on the stove, smoking; the unsure one's accident (a scare in the smoke, cooked on, a shrug); tasted with
 * its back to us, a tired sigh; the dishes set out at 0.
 */
const KITCHEN_LUXURY = (soup: boolean, materials: number): Step[] => [
  ...Array<Step>(materials).fill("walk"),
  { when: "dumb", then: ["walk:5", "face=back", "kopf_kratzen", "ablegen*2-4"] },
  "walk:3", "face=", "hungrig", "face=left",
  ...(soup ? ["ablegen_a", "ablegen_b", "ruehren*2-15", "ablegen_a", "ablegen_b"] : ["indust_kueche_a_start", "spray=1", "indust_kueche_a_loop*4-30", "spray=", "indust_kueche_a_end"]),
  { when: "dumb", then: ["spray=0", "schreck", "indust_kueche_a_loop*4-15", "face=left", "weissnich", "spray=", "face=back"] },
  "face=back", "indust_kueche_b_start", "indust_kueche_b_loop*4-8", "indust_kueche_b_end", "face=", "erschoepft", "walk:0",
];

export interface Move {
  clip: string;
  ticks: number;
  /** The tool in its hand ("" none). */
  tool: string;
  chips: boolean;
  /** A walk: to this dummy of the workshop (-1: off to the material and back). */
  walk?: number;
  /** The dummy it stands at. */
  at: number;
  /** Turned to the bench from where it stands (prod_turnback / _turnright / _turnleft); none: the usual, a little to us. */
  face?: "back" | "right" | "left" | number;
  /** The piece being worked, laid on the workshop's bench at this dummy (prod_beam_itemtype_to_dummypos): its kind. */
  piece?: { kind: string; at: number; dx?: number; to?: number };
  /** The workshop's own clip that runs meanwhile (prod_machineanim); none: its standard. */
  machine?: string;
  /** The shield on its left arm meanwhile (prod_changetool <shield> 1). */
  shield?: string;
  /** The workshop's particle sources that are on (set_particlesource this N 1; view/sources.ts SOURCES, by slot). */
  spray?: number[];
  /** The making's dust on (set_dust: with the chips, or alone where a stone is worked). */
  dust?: boolean;
  /** The workshop's sources set up another way meanwhile (view/sources.ts `alt`: "burst", a fire's burst). */
  alt?: string;
  /** Its sources fired once as this move begins (`set_particlesource this N 5`). */
  burst?: number[];
  /** The worker itself afire, or smoking after (prod_fireaccident: its own sources 4 and 5; view/sources.ts BURNING). */
  burn?: "fire" | "smoke";
}
export interface Plan {
  moves: Move[];
  ticks: number;
}

/**
 * The moves for one making of `item` at a workshop: `materials` as the product lists them (each as often as it is
 * needed), `infl` the worker's exp_infl, `seed` the making's own roll (the same plan for the rules and every view).
 * `boxed`: a building made into its box, whose box steps and last sigh the rules count themselves (data.ts BOXING).
 */
/**
 * The doctor's round (z_work_prod.tcl prod_heilen, prod_leerlauf; krankenhaus.tcl prod_item_actions: with no patient yet
 * to dummy 0 first): with nobody to treat to one of dummies 2 3 4 0 and a look about, left and right, a scratch of the
 * head, a cough or a rock on its heels; the table up (tisch_oben once); a second's wait on the patient (the table still
 * up while it lies down); the shocks: to the controls (dummy 3) turned left, the trolley kicked in (instr_rollrein
 * once, then at the table), to the patient (11) turned back, a shock after another (heilen_elektro), a second, a sigh,
 * to the trolley's end (4) turned right, kicked out (instr_rollraus) and the table down (tisch_runter); the light cure:
 * to the patient (11) turned right, at it (heilen_b) round after round, a last look (heilen_a), the shot (heilen_spritze,
 * the syringe in hand).
 */
function CURE_PLAN(what: string): Step[] {
  const [name, n] = what.split(":");
  const right: Step[] = ["walk:11", "face=right"];
  switch (name) {
    case "lift":
      return ["walk:0", "machine=tisch_oben", "wait:6"];
    case "wait-up":
      return ["machine=tisch_oben", "wait:10"];
    case "wait":
      return [...right, "wait:10"];
    case "shock":
      return [
        "machine=tisch_oben", "walk:3", "face=left", "treten_b", "machine=instr_rollrein!", "wait:8", "machine=instr_tisch", "walk:11", "face=back",
        ...Array<Step>(Math.max(1, Number(n) || 1)).fill("heilen_elektro"),
        "wait:10", "erschoepft", "walk:4", "face=right", "treten_b", "machine=instr_rollraus!", "wait:8", "machine=tisch_runter!", "wait:6", "machine=",
      ];
    case "light":
      return ["walk:0", ...right];
    case "heal-b":
      return [...right, "heilen_b"];
    case "heal-a":
      return [...right, "heilen_a"];
    case "shot":
      return [...right, "tool=spritze", "heilen_spritze", "tool="];
    default:
      return ["walk:0", { when: 0.25, then: ["walk:2"], else: [{ when: 1 / 3, then: ["walk:3"], else: [{ when: "coin", then: ["walk:4"], else: [] }] }] }, "face=", "one:spaehen|blicken_rechts_links|kopf_kratzen|raeuspern|wippen"];
  }
}

export function workPlan(kind: BuildingKind, item: string, materials: string[], infl: number, seed: number, boxed = false, v?: string): Plan {
  let r = (seed >>> 0) || 1;
  const roll = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let k = 0; k < 3; k++) roll(); // (neighbouring seeds part ways)
  const e = Math.max(0, Math.min(1, infl));
  const moves: Move[] = [];
  let tool = "";
  let chips = false;
  let at = 2;
  let face: Move["face"];
  let piece: Move["piece"];
  let machine: string | undefined;
  let spray: number[] | undefined;
  let shield: string | undefined;
  let dust = false;
  let alt: string | undefined;
  let burst: number[] | undefined;
  let burn: Move["burn"];
  // (What every move carries of the sources: the dust, the state, a burst only on the first move after its step, the
  // worker's own fire.)
  const more = (): Pick<Move, "dust" | "alt" | "burst" | "burn"> => {
    const b = burst;
    burst = undefined;
    return { ...(chips || dust ? { dust: true } : {}), ...(alt ? { alt } : {}), ...(b ? { burst: b } : {}), ...(burn ? { burn } : {}) };
  };
  // The material whose moves these are ("piece=*").
  let mat = "";
  const run = (steps: Step[]) => {
    for (const st of steps) {
      if (typeof st !== "string") {
        const w = st.when;
        const yes = typeof w === "object" ? e < w.under : w === "dumb" ? roll() > e : w === "unsure" ? roll() * 1.5 > e : w === "shaky" ? roll() * 0.5 > e : w === "deft" ? roll() < e : w === "clumsy" ? e < 0.5 : roll() < (w === "coin" ? 0.5 : w);
        run(yes ? st.then : (st.else ?? []));
      } else if (st.startsWith("tool=")) tool = st.slice(5);
      else if (st.startsWith("face=@")) face = Number(st.slice(6));
      else if (st.startsWith("face=")) face = (st.slice(5) || undefined) as Move["face"];
      else if (st.startsWith("piece=")) {
        const [kind, d] = st.slice(6).split("@");
        piece = kind ? { kind: kind === "*" ? mat : kind, at: Number(d) } : undefined;
      }
      else if (st.startsWith("wait:")) {
        const [lo, hi] = st.slice(5).split("-").map(Number);
        const n = hi === undefined ? lo : Math.round((hi - lo) * (1 - e) + lo);
        if (n > 0) moves.push({ clip: "stand_anim_a", ticks: n, tool, chips, at, face, piece, machine, spray, shield, ...more() });
      }
      else if (st.startsWith("chips=")) chips = st.endsWith("1");
      else if (st.startsWith("dust=")) dust = st.endsWith("1");
      else if (st.startsWith("alt=")) alt = st.slice(4) || undefined;
      else if (st.startsWith("burn=")) burn = (st.slice(5) || undefined) as Move["burn"];
      else if (st.startsWith("burst=")) burst = [...(burst ?? []), ...st.slice(6).split(",").map(Number)];
      else if (st.startsWith("machine=")) machine = st.slice(8) || undefined;
      else if (st.startsWith("spray=")) spray = st.length > 6 ? st.slice(6).split(",").map(Number) : undefined;
      else if (st.startsWith("shield=")) shield = st.slice(7) || undefined;
      else if (st.startsWith("one:")) {
        const [list, n] = st.slice(4).split("*");
        const clips = list.split("|");
        const clip = clips[Math.min(clips.length - 1, Math.floor(roll() * clips.length))];
        moves.push({ clip, ticks: Number(n ?? 1) * (FRAMES[clip] ?? 10), tool, chips, at, face, piece, machine, spray, shield, ...more() });
      } else if (st.startsWith("glide:")) {
        const [ticks, from, to] = st.slice(6).split(":").map(Number);
        moves.push({ clip: "stand_anim_a", ticks, tool: "", chips, at, face, piece: piece && { ...piece, dx: from, to }, machine, spray, ...more() });
        if (piece) piece = { ...piece, dx: to };
      }
      else if (st.startsWith("walk")) {
        const to = st.includes(":") ? Number(st.slice(5)) : -1;
        if (to >= 0 && to === at) continue;
        if (to >= 0) at = to;
        moves.push({ clip: "gehen_loop", ticks: to < 0 ? 2 * WALK_TICKS : WALK_TICKS, tool: "", chips, walk: to, at, piece, machine, spray, ...more() });
      } else {
        const [clip, loop] = st.split("*") as [string, string | undefined];
        const [lo, hi] = loop === "fire" ? [0, 0] : (loop?.split("-").map(Number) ?? [1, 1]);
        const n = loop === "fire" ? (e < 0.1 ? 5 : 1 + Math.floor(0.5 / e)) : loop ? Math.round((hi! - lo!) * (1 - e) + lo!) : 1;
        if (n > 0) moves.push({ clip, ticks: n * (FRAMES[clip] ?? 10), tool, chips, at, face, piece, machine, spray, shield, ...more() });
      }
    }
  };
  const base = item.replace(/_+$/, "");
  const table = PLANS[kind];
  if (kind === "Mittelalterkueche" && !boxed) run(KITCHEN(base === "Raupensuppe", materials.length));
  else if (kind === "Industriekueche" && !boxed) run(KITCHEN_INDUSTRIAL(base === "Raupensuppe", materials.length));
  else if (kind === "Hochofen" && !boxed) run(FURNACE(materials, e));
  else if (kind === "Waffenfabrik" && !boxed) run(WEAPONFACTORY(materials.length, e));
  else if (kind === "Tempel" && !boxed) run(TEMPLE(materials));
  else if (kind === "Luxuskueche" && !boxed) run(KITCHEN_LUXURY(base === "Raupensuppe" || base === "Gourmetsuppe", materials.length));
  // The hospital's healing: a round by how far its cure is (places.ts cureRound), from where the last one left it.
  else if (kind === "Krankenhaus" && item === "_Heilen") {
    const [what, from] = (v ?? "idle@0").split("@");
    at = Number(from) || 0;
    run(CURE_PLAN(what));
  }
  // bordell.tcl prod_item_actions with no guest: at its place (dummy 22) to the front, the come-on, a knee bend, a
  // scratch (a man) or a breath (a woman), the come-on again. With a guest the bed has it (places.ts). After a pair
  // the worker first gets out at the bed's side it had (dummy 1, turned right; 3, left): tired after a visit
  // (get_next_action 5: brothelcstop, tired; its getting out was the visit's end), out of the bed and impatient after
  // a guest who went half way (worker_break: brothelcstop, impatient); then back to its place. `v`: who works ("f" a
  // woman), and what the pair left it doing at which side (places.ts brothelRound: "m@impatient@1").
  else if (kind === "Bordell" && item === "_Liebesdienst") {
    const [who, after, side] = (v ?? "").split("@");
    const bed = BROTHEL.sides[side === "1" ? 1 : 0];
    const turned = `face=${bed.bed === 1 ? "right" : "left"}`;
    const first: Step[] = after === "tired" ? [turned, "erschoepft"] : after === "impatient" ? [turned, "bordell_c_end", "ungeduldig"] : [];
    at = first.length ? bed.bed : BROTHEL.stand;
    run([...first, `walk:${BROTHEL.stand}`, "face=", "bordell_a", "kniebeuge", who === "f" ? "aufatmen" : "kratzen", "bordell_a"]);
  }
  // Metallwelt.tcl TitanicPumpe prod_item_actions: to its work place, and it is started (`pumpe_activate`).
  else if (kind === "TitanicPumpe") run(["walk:0"]);
  else if (kind === "Farm") {
    // farm.tcl prod_item_actions: round the bed sowing, 6 - int(exp_infl * 5.2) turns (one at least) and one more,
    // turned a step further each time (prod_turnangle from 3.6 - 0.3 a turn up to 6.2, its back to us at the end).
    const turns = Math.max(1, 6 - Math.floor(e * 5.2));
    const from = 3.6 - turns * 0.3;
    const sweep: Step[] = [];
    for (let k = 0; k <= turns; k++) sweep.push(`face=@${from + (k * (6.2 - from)) / turns}`, "farm_streuen");
    run(["walk:3", "chips=1", ...sweep, "chips=0", "face=", "walk:0"]);
  } else if (item.startsWith("_") && !boxed) {
    // A service (the scripts' `_Name` classes: a training, a lesson, a show): its own list, whole; `v` is the case it
    // found as it began (a school with nobody in it).
    // Round follows round, so it stands where its list first sends it (no walk from the product's dummy each time).
    const list = table?.[v ? `${item}:${v}` : item] ?? table?.[item] ?? ["walk:0", "ungeduldig"];
    const first = list.find((x): x is string => typeof x === "string" && x.startsWith("walk:"));
    if (first) at = Number(first.slice(5));
    run(list);
  } else {
    for (const m of materials) {
      mat = m;
      const grilled = kind === "Feuerstelle" && (base === "Grillpilz" || base === "Grillhamster");
      run(table?.[grilled ? "Grill" : m] ?? table?.default ?? ["walk", "walk:2", "ablegen_a", "ablegen_b", "werkeln_holz*2-6"]);
    }
    // prod_item_actions' end: back to the product's dummy, the product there, a tired sigh.
    // (A workshop whose script ends another way says so itself: its `end`.)
    if (!boxed) run(table?.end ?? ["tool=", "walk:2", ...(moves.at(-1)?.clip === "erschoepft" ? [] : ["erschoepft"])]);
  }
  return { moves, ticks: moves.reduce((n, m) => n + m.ticks, 0) };
}

/** The plan of a making under way: the materials as the product lists them, the worker's exp_infl and roll as kept on the workshop. */
export function planOf(kind: BuildingKind, item: string, material: Partial<Record<string, number>>, p: { infl: number; seed: number; v?: string }, boxed = false): Plan {
  const key = `${kind}:${item}:${p.infl}:${p.seed}:${boxed}:${p.v ?? ""}`;
  let plan = CACHE.get(key);
  if (!plan) {
    if (CACHE.size > 200) CACHE.clear();
    CACHE.set(key, (plan = workPlan(kind, item, Object.entries(material).flatMap(([k, n]) => Array<string>(n ?? 0).fill(k)), p.infl, p.seed, boxed, p.v)));
  }
  return plan;
}
const CACHE = new Map<string, Plan>();

/** The move a making is at after `t` ticks of it, and how far into that move. */
export function moveAt(plan: Plan, t: number): { move: Move; into: number; index: number } | null {
  let k = 0;
  for (const [index, move] of plan.moves.entries()) {
    if (t < k + move.ticks) return { move, into: t - k, index };
    k += move.ticks;
  }
  return null;
}
