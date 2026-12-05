// The workshops' own particle sources, as their scripts set them up (`change_particlesource this <slot> <type> {offset}
// {direction} <most alive> <a frame> 0 <link> [radius]`) and switch them (`set_particlesource this <slot> 0|1|5`), all
// of them in one table by the script's slot: the fires and torches that burn while a workshop stands, its chimney's
// smoke, the chips, dust, sparks, steam and smoke its methods turn on while a piece is made (`prod_call_method set_chips
// 1`, `set_sparks`, `set_steam`, `set_smoke`...: the plan's steps, workplan.ts), a bath's water while a bather's clip
// has it, a fire's burst, a machine's beat. And the things' own lights (`change_light`, `set_light`: OWN_LIGHTS below).
// The link is the model's own point (re/tools/db3.py link_point of its `standard` frame, the exporter's units: y up).
import type { BuildingKind } from "../jungle/data.ts";

type V3 = [number, number, number];
export interface Source {
  type: number;
  /** The model's link point (model units, y up; none: the workshop's origin). */
  link?: V3;
  /** The script's offset and direction (tiles a particle frame; The engine's y runs down). */
  off: V3;
  dir: V3;
  /** At most so many alive, so many a particle frame. */
  most: number;
  rate: number;
  /** Its particles die further than this from it (the script's ninth word; the types whose law has a radius). */
  radius?: number;
  /**
   * What has it on besides the plan's "spray=" and "burst=" steps, a bather's clip and a scene's switch: "built" while
   * the workshop stands (its init's `set_particlesource this N 1`); "chips" / "dust" while the making's set_chips /
   * set_dust are on (workplan.ts "chips=1" both, "dust=1" the dust alone); "guest" while anybody uses the place (the
   * medieval bath's fires); "steam" while a steam engine is drawn from (dampfmaschine.tcl set_steam).
   */
  on?: "built" | "chips" | "dust" | "guest" | "steam";
  /**
   * The same slot set up again by a method while the workshop is in a state (its `change_particlesource` of the slot):
   * a fire's burst (the plan's "alt=burst": set_fireburst 1), a steam engine at work ("steam"), a smelter's fire
   * one, two or three stems big ("1", "2", "3": set_firesize).
   */
  alt?: Record<string, Partial<Source>>;
}

/** The link points the sources use (each model's `standard` frame: re/tools/db3.py link_point). */
const L = {
  feuerstelle: { 2: [-4.5, 0.5, -154.5] },
  hauklotz: { 8: [-0.75, 111.75, -0.25] },
  steinmetz: { 9: [-12.75, 114.25, -0.25] },
  schreinerei: { 22: [-68.0, 84.25, -36.25] },
  moebeltischlerei: { 14: [-33.25, 102.75, 0] },
  brauerei: { 4: [128.0, -1.25, -157.0], 8: [0.0, 29.25, 103.25], 9: [-563.0, -1.25, 237.25], 10: [-554.0, 160.0, 237.25], 11: [-59.5, 591.5, 52.25] },
  schmiede: { 9: [-12.5, 101.25, -13.75], 10: [-386.25, 33.75, 61.75], 11: [416.25, 33.75, -13.5] },
  mittel_kueche: { 0: [-24.0, 0, -124.5], 6: [-45.25, 3.5, 270.5], 8: [-358.25, 318.75, 82.25], 9: [440.75, 292.25, 82.25], 10: [-99.0, 995.25, 281.5] },
  labor: { 14: [242.75, 122.25, 97.5], 15: [-2.0, 91.0, 97.5] },
  dampfhammer: { 9: [323.5, 5.5, -302.25], 13: [-221.0, 108.5, -15.25], 14: [-633.25, 29.75, -51.75] },
  waffenschmiede: { 2: [3.75, -1.25, -163.75], 7: [-551.0, 157.75, -0.25], 13: [549.75, 161.5, -0.25], 15: [-0.75, 21.0, -0.25] },
  dampfmaschine: { 10: [-212.5, 985.5, 155.75], 11: [-321.75, 378.75, -45.25], 12: [-436.0, 345.75, -108.5], 13: [-326.0, -1.25, -51.75], 14: [-493.75, -1.25, 180.5], 15: [388.5, -1.25, 183.25] },
  hochofen: { 11: [-140.5, 893.75, -10.25], 12: [-533.75, 18.5, -3.75], 13: [-178.5, 1014.5, 1.0], 14: [-253.0, 578.0, -110.25], 15: [-168.5, 1.25, 4.25] },
  indust_kueche: { 8: [801.75, 790.25, 244.0], 9: [100.5, 0, 83.25], 12: [1080.75, 330.5, -297.5], 13: [1067.75, 314.25, 288.25], 14: [-1255.25, 314.25, 286.75], 15: [-1255.25, 314.25, -296.75] },
  golden_kueche: { 13: [-484.0, 103.5, 101.5] },
  tempel: { 4: [418.5, 704.5, -27.5], 7: [0.5, 405.0, -36.5], 12: [-196.0, 521.5, 170.5], 13: [-196.0, 521.5, -209.0], 14: [178.75, 521.5, -209.0], 15: [178.75, 521.5, 171.25], 30: [-434.25, 697.5, -27.5] },
  saegewerk: { 8: [54.0, 110.75, -35.0], 9: [54.0, 125.0, -35.0], 28: [-200.75, 126.5, -39.5] },
  dreherei: { 10: [113.0, 111.25, -52.25] },
  schleiferei: { 10: [-187.5, 146.75, -108.5], 11: [167.25, 140.0, -108.5], 12: [-147.75, 213.5, -10.75], 13: [124.25, 214.25, -10.75], 14: [12.25, 156.75, -153.25], 15: [-38.0, 155.75, -153.25] },
  kristallschmiede: { 6: [-0.75, 42.25, 25.75], 7: [-0.75, 42.25, 3.5], 8: [196.5, 838.25, 14.0], 9: [816.75, 813.0, -7.75], 10: [1035.5, 802.5, 301.75] },
  waffenfabrik: { 9: [-625.75, 603.5, 12.5], 10: [-468.5, 604.75, 12.5], 11: [468.5, 604.75, 12.5], 12: [626.25, 604.75, 12.5], 13: [-466.5, 1006.5, 261.75], 14: [-210.75, 1193.0, 261.75], 15: [455.5, 732.25, 261.75] },
  mittel_bad: { 0: [68.25, 0.75, -187.0], 9: [211.25, 192.75, -163.25], 10: [-128.0, 192.75, -163.25] },
  indust_bad: { 9: [57.0, 249.25, 167.75], 12: [-470.75, 138.25, -124.5] },
  golden_bad: { 8: [-576.25, 59.5, 101.0], 10: [164.75, 60.0, 316.25] },
} satisfies Record<string, Record<number, V3>>;

const O: V3 = [0, 0, 0];
const DUST: V3 = [0.5, 0.5, 0.5];
/** A slot of a type at a link, the script's numbers after it. */
const at = (type: number, link: V3 | undefined, off: V3, dir: V3, most: number, rate: number, more: Partial<Source> = {}): Source => ({ type, ...(link ? { link } : {}), off, dir, most, rate, ...more });
const built = { on: "built" } as const;
const chips = { on: "chips" } as const;
const dust = { on: "dust" } as const;

/** Each workshop's sources by the script's slot (a scene's set_particlesource switches the same slot). */
export const SOURCES: Partial<Record<BuildingKind, Record<number, Source>>> = {
  // feuerstelle.tcl init.
  Feuerstelle: {
    0: at(0, undefined, [0, -0.1, 0], O, 32, 1, built),
    1: at(19, L.feuerstelle[2], [0, 0, 0.5], DUST, 32, 2, dust),
    2: at(26, L.feuerstelle[2], [0, -0.2, 0.2], O, 64, 1, chips),
  },
  // hauklotz.tcl init.
  Hauklotz: {
    0: at(19, L.hauklotz[8], [0, 0, 0.5], DUST, 64, 4, dust),
    1: at(26, L.hauklotz[8], [0, -0.1, 0.2], O, 64, 1, chips),
  },
  // steinmetz.tcl init: the stone's dust (dust_on), the wood's shavings (chips_on, type 17).
  Steinmetz: {
    0: at(19, L.steinmetz[9], [0, 0, 0.5], DUST, 32, 4, dust),
    1: at(17, L.steinmetz[9], [0, -0.1, 0.2], O, 64, 1, chips),
  },
  // schreinerei.tcl init: its sparks (set_sparks, slots 2 and 3) fly where iron is hammered (prod_actions_Eisen).
  Schreinerei: {
    0: at(17, L.schreinerei[22], O, [0, -0.2, 0], 32, 1, chips),
    1: at(19, L.schreinerei[22], [0.2, 0, 0], DUST, 32, 1, dust),
    2: at(18, L.schreinerei[22], O, [-0.05, 0, 0], 32, 2),
    3: at(18, L.schreinerei[22], O, [0.05, 0, 0], 32, 2),
  },
  // moebeltischlerei.tcl init: the dust, the chips, the sparks (set_sparks 2; set_welding 2 and 3).
  Tischlerei: {
    0: at(19, L.moebeltischlerei[14], [0, 0, 0.5], DUST, 64, 4, dust),
    1: at(17, L.moebeltischlerei[14], O, [-0.2, -0.3, 0], 256, 4, chips),
    2: at(18, L.moebeltischlerei[14], O, [-0.07, -0.07, 0], 256, 24),
    3: at(18, L.moebeltischlerei[14], O, [0.07, -0.07, 0], 256, 24),
  },
  // brauerei.tcl init: the fire under the kettle, the chimney's and the kettle's smoke, the steam; dust and chips.
  Brauerei: {
    0: at(0, L.brauerei[9], O, O, 32, 1, built),
    1: at(6, L.brauerei[10], [0, -0.5, 0], O, 255, 16, built),
    2: at(6, L.brauerei[8], [0, -0.6, 0], O, 32, 2, built),
    3: at(11, L.brauerei[11], [0, -0.3, 0], O, 255, 16, { radius: 2, on: "built" }),
    4: at(19, L.brauerei[4], [0, 0, 0.5], DUST, 32, 2, dust),
    5: at(26, L.brauerei[4], [0, -0.1, 0.2], O, 64, 1, chips),
  },
  // schmiede.tcl init: the forge's fire and its smoke (bursting, set_fireburst, when a stem goes in), the water bath's
  // smoke (set_smoke), the anvil's sparks (set_sparks) and dust (set_dust).
  Schmiede: {
    0: at(0, L.schmiede[11], O, O, 256, 4, { on: "built", alt: { burst: { type: 3, dir: [0, -0.3, 0], rate: 8 } } }),
    1: at(6, L.schmiede[11], [0, -1, 0], [0, -0.1, 0], 128, 1, { on: "built", alt: { burst: { dir: O, rate: 8 } } }),
    2: at(6, L.schmiede[10], O, [0, -0.1, 0], 128, 16),
    3: at(18, L.schmiede[9], [0, -0.2, 0.5], [0.05, 0, 0], 32, 2),
    4: at(18, L.schmiede[9], [0, -0.2, 0.5], [-0.05, 0, 0], 32, 2),
    5: at(19, L.schmiede[9], [0, 0, 0.5], DUST, 32, 4, dust),
  },
  // waffenschmiede.tcl init: its fire and smoke (set_fireburst), its steam (set_steam: 2, 3 and 6), dust and chips.
  Waffenschmiede: {
    0: at(0, L.waffenschmiede[15], O, O, 256, 1, { on: "built", alt: { burst: { type: 3, rate: 8 } } }),
    1: at(6, L.waffenschmiede[15], [0, -1, 0], [0, -0.1, 0], 128, 1, { on: "built", alt: { burst: { rate: 8 } } }),
    2: at(11, L.waffenschmiede[7], O, [-0.2, -0.2, 0], 32, 1),
    3: at(11, L.waffenschmiede[13], O, [0.2, -0.2, 0], 32, 1),
    4: at(19, L.waffenschmiede[2], [0, -0.1, 0], DUST, 64, 4, dust),
    5: at(26, L.waffenschmiede[2], [0, -0.1, 0.2], O, 64, 1, chips),
    6: at(11, undefined, O, O, 32, 1),
  },
  // dampfhammer.tcl init: its fire and smoke (fireburst), the tub's smoke (smoke), the anvil's sparks (the machine's
  // beat: BEATS) and dust (dust).
  Dampfhammer: {
    0: at(0, L.dampfhammer[9], O, O, 256, 4, { on: "built", alt: { burst: { type: 3, dir: [0, -0.03, 0], rate: 8 } } }),
    1: at(6, L.dampfhammer[9], [0, -1, 0], [0, -0.1, 0], 128, 1, { on: "built", alt: { burst: { rate: 8 } } }),
    2: at(6, L.dampfhammer[14], O, [0, -0.1, 0], 128, 16),
    3: at(18, L.dampfhammer[13], O, [0.05, -0.04, 0], 64, 32),
    4: at(18, L.dampfhammer[13], O, [-0.05, -0.04, 0], 64, 32),
    5: at(19, L.dampfhammer[13], [0, 0, 0.5], DUST, 32, 4, dust),
  },
  // dampfmaschine.tcl init and set_steam (evt_timer0: while something draws from it): its fire and chimney, moved and
  // stronger at work, and its four jets of steam.
  Dampfmaschine: {
    0: at(3, L.dampfmaschine[13], O, O, 128, 4, { radius: 0.8, on: "built", alt: { steam: { link: L.dampfmaschine[15] } } }),
    1: at(6, L.dampfmaschine[10], [0, -0.3, 0], O, 16, 1, { radius: 2, on: "built", alt: { steam: { link: L.dampfmaschine[12], dir: [0, -0.15, 0], most: 256, rate: 32, radius: undefined } } }),
    2: at(11, L.dampfmaschine[10], O, [0, -0.04, 0.02], 32, 2, { radius: 1.5, on: "steam" }),
    3: at(11, L.dampfmaschine[11], O, [0, -0.04, 0.02], 16, 1, { radius: 2, on: "steam" }),
    4: at(11, L.dampfmaschine[13], O, O, 32, 2, { radius: 1.5, on: "steam" }),
    5: at(12, L.dampfmaschine[14], O, O, 16, 1, { radius: 1.5, on: "steam" }),
  },
  // schmelze.tcl init and set_firesize: its mouth's fire and its chimney's smoke, bigger with each stem fed (0 to 3).
  Schmelze: {
    0: at(3, undefined, [1.15, -0.2, 0.5], O, 128, 1, { on: "built", alt: { 1: { rate: 2 }, 2: { rate: 3 }, 3: { rate: 4 } } }),
    1: at(6, undefined, [1.14, -3.5, 0], O, 256, 4, { on: "built", alt: { 1: { rate: 8 }, 2: { rate: 12 }, 3: { rate: 16 } } }),
  },
  // hochofen.tcl init: its fire; the valves' steam (set_steam), the chimney (set_smoke) while it runs; the tub's steam
  // and its flash as the metal runs in (set_melting: slot 5 fired once).
  Hochofen: {
    0: at(0, L.hochofen[15], [0, 0, 0.15], O, 32, 1, built),
    1: at(11, L.hochofen[14], O, O, 32, 1),
    2: at(11, L.hochofen[11], O, O, 32, 1),
    3: at(6, L.hochofen[13], O, O, 128, 64),
    4: at(11, L.hochofen[12], O, O, 32, 1),
    5: at(3, L.hochofen[12], O, O, 32, 32),
  },
  // reaktor.tcl init: its glow.
  Reaktor: { 0: at(0, undefined, [0, 0, 0.1], O, 32, 1, built) },
  // labor.tcl init: its fire and smoke always; the tube's magic dust, white cloud and flame and the potion's dust,
  // each fired once (magicdust_burst...: `set_particlesource this N 5`).
  Labor: {
    0: at(6, L.labor[15], [0, -2, 0], [0, -0.3, 0], 128, 5, built),
    1: at(0, L.labor[15], O, O, 128, 4, built),
    2: at(13, L.labor[15], [0, -4.6, 0], [0, -0.1, 0], 256, 128),
    3: at(11, L.labor[15], [0, -4.5, 0], O, 256, 128),
    4: at(3, L.labor[15], [0, -4.5, 0], O, 256, 128),
    5: at(13, L.labor[14], [0, 0.3, 0], [0, -0.06, 0], 64, 64),
  },
  // mittelalterkueche.tcl init: its two torches and the hearth; the chimney's smoke while it cooks (set_smoke), the
  // accident's (set_smokeaccident); dust and chips (set_dust, set_chips, at link 0).
  Mittelalterkueche: {
    0: at(2, L.mittel_kueche[8], [0, -0.1, 0.2], O, 32, 1, built),
    1: at(2, L.mittel_kueche[9], [0, -0.1, 0.2], O, 32, 1, built),
    2: at(0, L.mittel_kueche[6], [0, -0.1, 0], O, 32, 1, built),
    3: at(6, L.mittel_kueche[10], O, [0, -0.1, 0], 64, 2),
    4: at(6, L.mittel_kueche[6], [0, -0.7, 0], [-0.3, 0, 0.2], 128, 16),
    5: at(19, L.mittel_kueche[0], [0, 0, 0.5], DUST, 32, 2, dust),
    6: at(26, L.mittel_kueche[0], [0, -0.2, 0.2], O, 64, 1, chips),
  },
  // industriekueche.tcl init: the stove's smoke (set_smoke) and its accident's (set_smokeaccident); four lamps alight.
  Industriekueche: {
    0: at(6, L.indust_kueche[8], O, [0, -0.1, 0], 64, 2),
    1: at(6, L.indust_kueche[9], [0, -0.7, -1.5], [0.3, 0, 0.2], 128, 16),
    2: at(2, L.indust_kueche[12], [0, -0.1, 0.2], O, 32, 1, built),
    3: at(2, L.indust_kueche[13], [0, -0.1, 0.2], O, 32, 1, built),
    4: at(2, L.indust_kueche[14], [0, -0.1, 0.2], O, 32, 1, built),
    5: at(2, L.indust_kueche[15], [0, -0.1, 0.2], O, 32, 1, built),
  },
  // luxuskueche.tcl init: the accident's smoke (set_smokeaccident) and the stove's (set_smoke).
  Luxuskueche: {
    0: at(6, L.golden_kueche[13], O, [0.3, 0, 0.2], 128, 16),
    1: at(12, L.golden_kueche[13], O, [0, -0.1, 0], 32, 1),
  },
  // tempel.tcl init: the altar's four bowls (set_fire), its blood rain (set_bloodrain) and blood (set_blood).
  Tempel: {
    0: at(2, L.tempel[12], [0, -0.2, 0], O, 32, 1),
    1: at(2, L.tempel[13], [0, -0.2, 0], O, 32, 1),
    2: at(2, L.tempel[14], [0, -0.2, 0], O, 32, 1),
    3: at(2, L.tempel[15], [0, -0.2, 0], O, 32, 1),
    4: at(8, L.tempel[30], O, O, 32, 4),
    5: at(8, L.tempel[4], O, O, 32, 4),
    6: at(8, L.tempel[7], [-0.3, 0, -0.5], [0, -0.2, 0], 64, 4),
  },
  // saegewerk.tcl init: the saw's chips both ways (chips_saw_on), the bench's (chips_bank_on), the dust (dust_on).
  Saegewerk: {
    0: at(17, L.saegewerk[9], O, [0.2, -0.3, 0], 256, 4),
    1: at(17, L.saegewerk[8], O, [-0.2, -0.3, 0], 256, 4),
    2: at(17, L.saegewerk[28], O, [0, -0.1, 0], 64, 1),
    3: at(19, L.saegewerk[28], [0, 0, 0.5], DUST, 32, 4),
  },
  // dreherei.tcl init: the welding's sparks (set_welding), the lathe's chips (set_chips), the dust (set_dust).
  Dreherei: {
    0: at(18, L.dreherei[10], [0, -0.1, 0], [0.05, -0.07, 0], 128, 8),
    1: at(18, L.dreherei[10], [0, -0.1, 0], [-0.05, -0.07, 0], 128, 8),
    2: at(17, L.dreherei[10], [0, -0.1, 0], [0.05, -0.07, 0], 64, 2),
    3: at(17, L.dreherei[10], [0, -0.1, 0], [-0.05, -0.07, 0], 64, 2),
    4: at(19, L.dreherei[10], [0, 0, 0.5], DUST, 64, 4),
  },
  // schleiferei.tcl init: the wheel's sparks (sparks_on: 0, 1, 6, 7) and its steam (steam_on: 2 to 5).
  Schleiferei: {
    0: at(18, L.schleiferei[14], O, [0.1, -0.1, 0], 256, 24),
    1: at(18, L.schleiferei[15], O, [-0.1, -0.1, 0], 256, 24),
    2: at(11, L.schleiferei[12], O, [-0.07, -0.07, 0], 32, 2),
    3: at(11, L.schleiferei[10], O, [-0.07, -0.07, 0], 32, 2),
    4: at(11, L.schleiferei[11], O, [0.07, -0.07, 0], 32, 2),
    5: at(11, L.schleiferei[13], O, [0.07, -0.07, 0], 32, 2),
    6: at(18, L.schleiferei[14], O, [0.07, -0.07, 0], 256, 24),
    7: at(18, L.schleiferei[15], O, [-0.07, -0.07, 0], 256, 24),
  },
  // kristallschmiede.tcl init: its three chimneys' steam (set_steam) and the hammer's sparks (the machine's beat).
  Kristallschmiede: {
    0: at(11, L.kristallschmiede[8], O, O, 32, 1),
    1: at(11, L.kristallschmiede[9], O, O, 32, 1),
    2: at(11, L.kristallschmiede[10], O, O, 32, 1),
    3: at(18, L.kristallschmiede[6], O, [0.1, -0.1, 0], 256, 32),
    4: at(18, L.kristallschmiede[7], O, [-0.1, -0.1, 0], 256, 32),
  },
  // waffenfabrik.tcl init: its seven chimneys (set_smoke).
  Waffenfabrik: {
    0: at(6, L.waffenfabrik[13], O, [0, -0.1, 0], 64, 2),
    1: at(6, L.waffenfabrik[14], O, [0, -0.1, 0], 64, 2),
    2: at(6, L.waffenfabrik[15], O, [0, -0.1, 0], 64, 2),
    3: at(6, L.waffenfabrik[9], O, [0, -0.05, 0], 64, 2),
    4: at(6, L.waffenfabrik[10], O, [0, -0.05, 0], 64, 2),
    5: at(6, L.waffenfabrik[11], O, [0, -0.05, 0], 64, 2),
    6: at(6, L.waffenfabrik[12], O, [0, -0.05, 0], 64, 2),
  },
  // Mittelalterbad.tcl init: the shower's water (set_water) and the basin's (set_handwash), both a bather's clip's
  // (data.ts BATH); its two fires while anybody bathes (set_fire 1 as each starts, off as the last leaves:
  // remove_from_bath).
  Mittelalterbad: {
    0: at(21, L.mittel_bad[0], [0.1, -1, -3], O, 64, 4),
    1: at(21, L.mittel_bad[0], [-0.5, -0.6, -1], O, 16, 4),
    2: at(2, L.mittel_bad[10], [0, -0.15, 0.1], O, 64, 1, { on: "guest" }),
    3: at(2, L.mittel_bad[9], [0, -0.15, 0.1], O, 64, 1, { on: "guest" }),
  },
  // Industriebad.tcl init: the basin's water (set_handwash) and the tub's (set_water).
  Industriebad: {
    0: at(21, L.indust_bad[12], O, O, 16, 4),
    1: at(21, L.indust_bad[9], O, [0, 0.05, 0], 16, 4),
  },
  // Luxusbad.tcl init: the basin's water (set_handwash) and the golden tub's (set_water).
  Luxusbad: {
    0: at(21, L.golden_bad[10], O, O, 16, 4),
    1: at(21, L.golden_bad[8], [0, -0.1, 0.4], O, 25, 16),
  },
};

/**
 * A worker's own fire and then its smoke in a fire accident (z_work_prod.tcl prod_fireaccident: `change_particlesource
 * this 4 27 {0 0 0} {0 0 0} 256 16 0 0 0 1` and `... 5 6 ... 32 1 0 0 0 1`), each born all over its body (the last 1);
 * the plan's moves say which is on (workplan.ts `burn`).
 */
export const BURNING: Record<"fire" | "smoke", { slot: number; type: number; most: number; rate: number }> = {
  fire: { slot: 4, type: 27, most: 256, rate: 16 },
  smoke: { slot: 5, type: 6, most: 32, rate: 1 },
};

/**
 * A machine's own beat while its clip runs (`prod_machineanim <clip> start` calls the workshop's activate_anim_timer,
 * `... stop` its stop_anim_timer): these slots fired once (`set_particlesource this N 5`) at these seconds into the
 * clip and again every `every` seconds after each: the steam hammer's sparks as it strikes twice a round
 * (dampfhammer.tcl), the crystal smithy's hammer's (kristallschmiede.tcl).
 */
export const BEATS: Partial<Record<BuildingKind, { clip: string; at: number[]; every: number; slots: number[] }>> = {
  Dampfhammer: { clip: "ani", at: [1.6, 3.7], every: 3.9, slots: [3, 4] },
  Kristallschmiede: { clip: "anim", at: [0.8], every: 1.1, slots: [3, 4] },
};

/** What has a workshop's slots on now (jungle3d.ts works it out from the plan, the bathers and the rules). */
export interface SourceState {
  /** The plan's sources ("spray=") and the bathers' (their clips'). */
  on: number[];
  chips: boolean;
  dust: boolean;
  guest: boolean;
  /** Its state's name: an `alt` of its slots and an `on` of theirs. */
  state?: string;
  /** Slots fired once at the next particle frame ("burst=", a beat). */
  fire: number[];
}

/** Whether a slot is on in a state (a scene's switch aside), and how it is set up then. */
export function sourceNow(so: Source, slot: number, st: SourceState): { on: boolean; so: Source } {
  const alt = st.state !== undefined ? so.alt?.[st.state] : undefined;
  const on = so.on === "built" || (so.on === "chips" && st.chips) || (so.on === "dust" && st.dust) || (so.on === "guest" && st.guest) || (!!so.on && so.on === st.state) || st.on.includes(slot);
  return { on, so: alt ? { ...so, ...alt } : so };
}

/**
 * The rings' own sources (Ringe.tcl `reset`, the magic ring's in Lorelei.tcl: `change_particlesource this 0 <type>
 * {0 0 0} <dir> <most> <a frame> 0`), from the ring's middle while it lies in the world: the water ring's mist, the
 * fire ring's flames, the air ring's smoke, the magic ring's stars. The life and the earth ring only switch their
 * source on, their type's line commented out in the script: a source never set up gives nothing (Diggles-Unity
 * ParticleSystemState.SetActive).
 */
export const RING_SOURCES: Record<string, { type: number; dir: [number, number, number]; most: number; rate: number }> = {
  Ring_Des_Wassers: { type: 21, dir: [0, 0, 0], most: 64, rate: 2 },
  Ring_Des_Feuers: { type: 27, dir: [0, 0, 0], most: 64, rate: 2 },
  Ring_Der_Luft: { type: 11, dir: [0, 0, 0], most: 32, rate: 1 },
  Ring_Der_Magie: { type: 13, dir: [0, -0.07, 0], most: 128, rate: 2 },
};

/**
 * The scenery's own sources, by its model (the classes' `class_particle <type> <off> <dir> <most> <a frame>`,
 * dummy_trollhausen.tcl): the trolls' fire bowls (Dummy_Feuerkelch_a / _b: the torch's flame, twice a torch's) and
 * their hanging light (Dummy_Haengelicht: the big flame, 1.6 under its hook). Offsets in tiles, y down. The torches
 * (Misc_Light) and the sulphur sources have their own code in jungle3d.ts; the cave's drip (Misc_DropSrc_c, type 10)
 * has no model to hang on and is not drawn yet.
 */
export const SCENERY_SOURCES: Record<string, { type: number; off: [number, number, number]; most: number; rate: number }> = {
  feuerkelch_a: { type: 2, off: [0, -0.45, 0.4], most: 64, rate: 2 },
  feuerkelch_b: { type: 2, off: [0, -0.2, 0.6], most: 64, rate: 2 },
  haengelicht: { type: 3, off: [0, 1.6, 0], most: 128, rate: 4 },
};

/**
 * A thing's own light, as its script sets it (`change_light this <where> <radius> {r g b}`, then `set_light this 1`):
 * from its place by a link of its model (`[get_linkpos this N]`, model units, y up) or by an offset (tiles, the
 * engine's y down, its depth in the engine's units: drawn at half), reaching so far (tiles), in its colour. A light
 * pool as a torch's (jungle3d.ts syncLight). The workshops' come on with their `method init`, which genericprod.tcl
 * calls as they stand (evt_timer_init, unpackfrombox at the setup's end), and go off as they are taken down
 * (prepare_packtobox, packtobox) or destroyed (destroy: prepare_packtobox): `set_light this 0`.
 */
export interface OwnLight {
  link?: V3;
  off: V3;
  r: number;
  rgb: V3;
}
const NONE: V3 = [0, 0, 0];
const FIRE: V3 = [1, 0.9, 0.8];
export const OWN_LIGHTS: Record<string, OwnLight> = {
  // feuerstelle.tcl:279.
  Feuerstelle: { off: [0, -0.1, 0], r: 4, rgb: [1, 0.9, 0.7] },
  // mittelalterkueche.tcl:304: its hearth, and no further than a tile.
  Mittelalterkueche: { link: L.mittel_kueche[6], off: NONE, r: 1, rgb: FIRE },
  // schmiede.tcl:314: the forge's fire.
  Schmiede: { link: L.schmiede[11], off: NONE, r: 4, rgb: FIRE },
  // schmelze.tcl:253: its mouth.
  Schmelze: { off: [1.15, -0.2, 0.5], r: 4, rgb: FIRE },
  // labor.tcl:266.
  Labor: { link: L.labor[15], off: NONE, r: 4, rgb: FIRE },
  // dampfhammer.tcl:403: its fire.
  Dampfhammer: { link: L.dampfhammer[9], off: NONE, r: 4, rgb: FIRE },
  // waffenschmiede.tcl:225.
  Waffenschmiede: { link: L.waffenschmiede[15], off: NONE, r: 4, rgb: FIRE },
  // misc_items.tcl:17-18: the scenes' fireplace (lav_450's feast), on from its obj_init.
  Fake_Feuerstelle: { off: [0, -0.1, 0], r: 1, rgb: FIRE },
  // misc_items.tcl:115: a treasure chest, gold shining out of it once it is opened (release_content: set_light this 1).
  Schatzkiste: { off: [0, -0.5, 0], r: 1.2, rgb: [0.6, 0.6, 0.2] },
};
