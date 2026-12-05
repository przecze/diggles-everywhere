// The jungle's screen: the level side-on in 3D (jungle3d.ts) and the original's icons over it, phone first.
// One finger does everything: drag to look around; the dock at the bottom picks a tool (dig, take marks back,
// build); with no tool a tap opens what is under it (a gnome, a building) or fells a mushroom; +/- zoom.
//
// The asset-loader slot: models, the level and the icons come through `ctx.file` (the owner's files, served from
// APP_DATA_DIRS at /res/); without them the generated level is drawn with stand-ins and the buttons with letters.
import { lipFrames } from "./faces.ts";
import type { GameView, GameViewModule, ScreenElement, ViewContext } from "@app/kit";
import { BLOWS, WEAPON_PART, BOX, CAUGHT, SWITCHED, isDoor, CONQUER, ENERGY, fightParts, dishOf, BUILDINGS, type BuildingKind, type DoorMode, type GuardMode, type StoreKind, CAVES, INVENT, type ItemKind, PRODUCTS, SKILLS, TICKS_PER_S, frontMost, invSlots, setupTicks, usable, DRINK, isLadder } from "../jungle/data.ts";
import { productMaterial } from "../jungle/brain.ts";
import { type Command, type Event, type State, placeable, rules } from "../jungle/rules.ts";
import { DOC_CSS, type DocPage, DocWindow } from "./docs.ts";
import { type Building, CLAN0, sideOwner, offers, energyOf, type Gnome, inventNeed, inventTicks, inventable, markable, raceOf, working, preferring, workplaceOf, caveTiles, caveRow, caveCol, caveFaults, digEnabled, side as sideOf, type SceneMark, stockOf } from "../jungle/state.ts";
import { SCENE_SIGHT, apparent, explored, sceneEye, seen } from "../jungle/fog.ts";
import { civState } from "../jungle/mood.ts";
import { grounded, stand, surface } from "../jungle/world.ts";
import { Clock } from "./clock.ts";
import { TILE } from "../world/level.ts";
import { fightTheme } from "../jungle/music.ts";
import { friendOfColony } from "../jungle/fenris.ts";
import { prepare, renew } from "../prepare.ts";
import { JungleScene, type Picked, bookColour } from "./jungle3d.ts";
import { POINTER, Pointer3d } from "./pointer.ts";
import { GameSound } from "./sound.ts";
import { type Line, type Sequence, bookSubjectKey, bookTitleKey, installedLocales, ownFont, ownLanguage, loadCutscene, loadDocPage, loadTextWin, loadLmsg, loadQuests, messagesIn, loadSequence, loadTalk, sceneWorld, type TalkEntry, talkFits, inGender, talkTurns } from "./story.ts";
import { type CutsceneHost, ELF_COLOUR, Sequencer, type Vec, type Voice } from "./cutscene.ts";
import { IntroScreen } from "./intro.ts";
import { slotOf } from "../jungle/intro.ts";
import { mountMenu } from "./menu.ts";
import { type Kft, drawLine, parseKft } from "./kft.ts";

/** How much bigger a phone draws the original's finder (Verdana_11 at 1.25: about 14 px, docs/layouts.md's smallest
 * readable size; The owner 11-15 22:33 "on mobile make it more compact takes way to much space"). */
const FINDER_ZOOM = 1.1;

/** How near a screen's edge the mouse moves the view (pixels): a wider strip at the top. */
const EDGE = { top: 14, side: 4 };
type Tool = "dig" | "undig" | "unpack" | "cave" | "frame" | null;

/** What a person can do from this screen. */
// (sceneEnd: a story scene clicked away, or played to its end: sceneOver.)
const OFFERS = ["dig", "cave", "undig", "unpack", "pack", "order", "demolish", "attack", "tell", "assign", "drop", "door", "store", "guard", "lore", "sceneEnd"];

/** The original's icon for each thing (gui/icons/<name>.png). */
const ICON: Record<string, string> = {
  dig: "icons/BuddelnG",
  undig: "icons/BuddelnUndo",
  tunnel: "icons/BuddelnG",
  mine: "icons/BuddelnG",
  mineShut: "icons/xoverlay_Crossout",
  frameSel: "docpix/mann_wiggles",
  eraser: "icons/BuddelnUndo",
  cave0: "icons/BuddelnH0",
  cave1: "icons/BuddelnH1",
  cave2: "icons/BuddelnH2",
  cave3: "icons/BuddelnH3",
  unpack: "icons/unpack",
  pack: "icons/packtobox",
  Kiste: "icons/Aufbau",
  gnomes: "docpix/mann_wiggles",
  gnomeWoman: "docpix/frau_wiggles",
  zoomIn: "buttons/Map_Zoomin",
  zoomOut: "buttons/Map_Zoomout",
  auto: "icons/Autoprod_On",
  autoOff: "icons/Autoprod_Off",
  stop: "icons/xoverlay_Crossout",
  demolish: "icons/xoverlay_Crossout",
  food: "icons/GrillPilz",
  sleep: "icons/Zelt",
  health: "icons/Heilen",
  Grillpilz: "icons/GrillPilz",
  Grillhamster: "icons/GrillHamster",
  quests: "icons/Schatzbuch",
  close: "icons/xoverlay_Crossout",
  crossout: "icons/xoverlay_Crossout",
  lock: "icons/S_Gelock",
  question: "icons/xoverlay_question",
  switchOn: "icons/xoverlay_switchon",
  switchOff: "icons/xoverlay_switchoff",
};

/**
 * What a click would do with gnomes selected (init/eventgen.tcl's table: rock → dig, Alt → walk; the ground → walk;
 * a mushroom → harvest, Alt → walk; a creature → attack; a facility → select, Alt → assign), and the glow it shows
 * (the manual: white a gnome, red an enemy, blue an item, green a facility to assign to).
 */
type Act = "select" | "walk" | "dig" | "fell" | "attack" | "catch" | "assign" | "building" | "box" | "pickup" | "use" | "read" | "open" | "mine" | "switch" | "smash" | "conquer" | "raze" | "convert";
/** What is under the pointer and what a click there does (target()). */
type Target = { act: Act; id?: number; tile?: [number, number]; glow?: number } | null;
/** The aura colours (the native cursor-id palette, Diggles-Unity SelectionAuraService: select white, use / dig / assign
 * green, attack red, pick up / put down / pack / unpack blue). */
const GLOW = { gnome: 0xffffff, enemy: 0xff0000, item: 0x0000ff, assign: 0x00ff00 };
/** The symbol beside the hand for each order (the original's set_objworkicons; attacking: a sword, the manual's "The
 * Mouse Pointer", en-11, not the club the owner 2026-11-15 found floating there). */
const ACT_ICON: Partial<Record<Act, string>> = { dig: "icons/Spitzhacke", fell: "icons/Axt", attack: "icons/Schwertkampf", catch: "icons/arrow_up", assign: "icons/Hammer", pickup: "icons/arrow_up", use: "icons/GrillPilz", read: "icons/Schatzbuch", open: "icons/Axt", mine: "icons/Spitzhacke", switch: "icons/arrow_down", conquer: "icons/packtobox", raze: "icons/Keule", smash: "icons/Keule", convert: "icons/arrow_up" };
/** How long a finger holds still for what the desktop shows on hover (holdTip), with the second order (Alt). */
const LONG_PRESS = 450;
/** How often a cutscene still playing here tells the game so (ms): the rules hold one at most 240 s without word. */
const SCENE_ALIVE = 60_000;
/**
 * The engine's movie bars over a story scene (docs/engine-re.md "The movie bars"; The engine "Movie Bars", sized in
 * The engine): black across the top and the bottom of its screen, each 76 of its 600 lines (screen height · 76 / 600),
 * so the original's 800 x 600 showed its scenes 800 x 448, wider than its screen (2026-12-03 "original letterbox for
 * cutscenes is wider than 3 4 tho? 3 4 was original screen and within this orignal screen cutscenes goot letterboxing").
 * They slide in 0.125 of their height a drawn frame, eight frames (here 8 / 60 s), and out at the scene's end.
 */
const MOVIE_BAR = 76 / 600;
// (A service's name starts with an underscore, a dish's ends with some: tttitems_Dojo {_Kungfu ...}, Grillpilz__.)
const icon = (k: string) => ICON[k] ?? ICON[dishOf(k)] ?? `icons/${dishOf(k).replace(/^_/, "")}`;
/** A computer clan's gnome's picture by its race: its clan's cap among the class icons, and the clan's name. */
const CLAN_PICTURES: Record<number, [string, string]> = { 1: ["Muetze_Peacer", "Voodoos"], 2: ["Muetze_Knockers", "Knockers"], 3: ["Muetze_Brains", "Brains"], 4: ["Muetze_DMauls", "Vampires"] };

import { NAMES } from "../names.ts";
import { INSTALLER_WORDS } from "./installerWords.ts";
import { LoadingScreen } from "./loading.ts";
import { Scroller } from "./scroller.ts";
import { adoptCss } from "./css.ts";
/** Co-op: the colour of what is another player's (their name tags, their view's frame, their newsticker lines). */
const PEER_COLOUR = "#8fc0ff";
const PEER_GLOW = 0x8fc0ff;
/** The page a newsticker line opens when pressed (follow): the quest log at a quest, or the tech tree's page of a class. */
type NewsGo = { quest: string } | { article: string };
/** The tech tree's page an invention's line opens: its own, but the farm's for what a farm breeds (z_work_common.tcl
 * prod_inventattribute's "special hacks": Pilz, Raupe, Hamster). */
const articleOf = (what: string) => (what === "Pilz" || what === "Raupe" || what === "Hamster" ? "Farm" : what);
// i18n-keys
const JOBS: Record<string, string> = {
  dig: "digging",
  fetch: "fetching",
  open: "opening a barrel",
  mine: "breaking up a boulder",
  read: "reading",
  deliver: "carrying",
  build: "setting up",
  repair: "repairing",
  pack: "packing",
  make: "making",
  fell: "felling a mushroom",
  eat: "eating",
  sleep: "sleeping",
  haul: "tidying up",
  stroll: "strolling",
  fight: "fighting",
  arm: "taking up a weapon",
  flee: "running home",
  walk: "walking",
  love: "with its partner",
  birth: "giving birth",
  switch: "pulling a lever",
  smash: "smashing a door",
  conquer: "taking a building",
  convert: "picking up a baby",
  raze: "attacking a building",
  talk: "chatting",
  fun: "having fun",
  strike: "on strike",
};
// i18n-keys
/** Its fun by itself at leisure (z_spare_fun.tcl sptfun_*). */
const FUN: Record<string, string> = {
  pipe: "smoking its pipe",
  pressup: "doing press-ups",
  rope: "skipping",
  footbag: "kicking a footbag",
  cartwheel: "turning cartwheels",
  write: "scribbling on the wall",
};
// i18n-keys
/** A baby's moods (baby.tcl loop_anim). */
const FUSS: Record<string, string> = {
  cry: "crying",
  tantrum: "throwing a tantrum",
  wriggle: "wriggling",
  roll: "rolling",
  wave: "waving",
  sleep: "napping",
  grow: "growing up",
};
// i18n-keys
const WAITS: Record<string, string> = {
  order: "Waiting at %1: nothing ordered",
  reach: "Can't get to %1: helping elsewhere",
  lack: "Waiting at %1: no %2 in sight",
};
const STOCK: ItemKind[] = ["Grillpilz", "Pilzhut", "Pilzstamm", "Stein"];

const CSS = `
.dg{position:absolute;inset:0;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none;background:#120d08;font:17px Georgia,serif;color:#eadfc4}
.dg canvas{position:absolute;inset:0;width:100%;height:100%}
.dg .hud{position:absolute;inset:0;pointer-events:none}
.dg .hud>*{pointer-events:auto}
.dg .btn{width:60px;height:60px;border-radius:50%;background:radial-gradient(#2a241e,#120f0c);border:2px solid #8d8474;display:grid;place-items:center;box-shadow:0 0 8px #000;padding:0;color:#eadfc4;font:bold 20px Georgia,serif;cursor:pointer}
.dg .btn img{width:44px;height:44px;pointer-events:none}
.dg .btn.on{border-color:#f2e2a6;box-shadow:0 0 12px #f2d27a}
.dg .small{width:48px;height:48px}
.dg .small img{width:32px;height:32px}
.dg .btn.bare{width:36px;height:36px;background:none;border:none;box-shadow:none;border-radius:0}
.dg .btn.bare img{width:28px;height:28px;filter:drop-shadow(0 0 3px #000)}
.dg .dock,.dg .side{position:absolute;display:flex;gap:12px}
.dg .side{flex-direction:column;gap:10px}
.dg .panel{position:absolute;background:rgba(16,14,12,.86);border:2px solid #8d8474;border-radius:10px;box-shadow:0 0 12px #000;padding:10px 12px}
.dg .stock{display:flex;gap:10px;align-items:center;padding:4px 10px;font-size:18px}
.dg .stock span{display:flex;align-items:center;gap:3px}
.dg .stock img{width:30px;height:30px}
.dg .row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dg .tool{width:56px;height:56px;display:grid;place-items:center;border-radius:10px;background:rgba(0,0,0,.35);border:1px solid #6d6558;position:relative;padding:0;color:#eadfc4;font:14px Georgia,serif;cursor:pointer}
.dg .tool img{width:46px;height:46px;pointer-events:none}
.dg .tool.on{border:2px solid #f2e2a6;box-shadow:0 0 10px #f2d27a}
.dg .classic{gap:0}
.dg .thumb .btn{background:none;border:none;box-shadow:none}
.dg .thumb .btn img{filter:drop-shadow(0 0 2px #000) drop-shadow(0 0 2px #000) drop-shadow(0 0 1px #000)}
.dg .thumb .btn.on img{filter:drop-shadow(0 0 4px #f2d27a) drop-shadow(0 0 5px #f2d27a)}
.dg .frame.thin .l,.dg .frame.thin .r,.dg .frame.thin .kl,.dg .frame.thin .kr{display:none}
.dg .thumb .btn,.dg .thumb .small{width:56px;height:56px}
.dg .thumb .btn img{width:48px;height:48px}
/* A phone's dig menu in rows within the room between the map and the clock, never over them (2026-11-19 "Organize
   dig menu in rows, overlaps with minimap and clock"): the tunnel, the eraser and the close mark on the bottom row,
   under the thumb; the caves the row above. */
.dg .caveRow.thumb{flex-wrap:wrap-reverse;justify-content:center;gap:6px 8px}
.dg .caveRow.thumb.rows [data-el^="cave"]{order:1}
.dg .frame.thin i{height:14px;background-size:auto 14px}
.dg .frame.thin .t{top:0}
.dg .frame.thin .b{left:0;right:0}
.dg .classic .btn,.dg .classic .tool{width:40px;height:40px;background:none;border:none;box-shadow:none;border-radius:0}
.dg .classic .btn img{width:34px;height:34px}
.dg .classic [data-el=eraser]{order:9}
.dg .classic .btn img,.dg .classic .tool img{filter:drop-shadow(0 0 2px #000) drop-shadow(0 0 2px #000)}
.dg .classic .btn.on img,.dg .classic .tool.on img{filter:drop-shadow(0 0 4px #f2d27a) drop-shadow(0 0 5px #f2d27a)}
.dg .tool.off{opacity:.45}
.dg .tool.red img:not([data-icon=question]){filter:sepia(1) saturate(6) hue-rotate(-50deg) brightness(.8)}
.dg .tool.yellow img:not([data-icon=question]){filter:sepia(1) saturate(4) hue-rotate(5deg) brightness(1.1)}
.dg .tool .prog{position:absolute;left:3px;bottom:3px;height:4px;background:#f2d27a;border-radius:2px}
.dg .tool img[data-icon=question]{position:absolute;inset:5px;width:46px;height:46px;filter:none}
/* A switch's state light over its icon (gui/icons xoverlay_switchon / _switchoff: green on, red off), as the original
   draws it on a switching building's icons (set_prod_switchmode: the farm, the bar, the store, doors, the guard house). */
.dg .tool img[data-icon^=switch],.dg .tool img[data-icon=crossout]{position:absolute!important;left:2px!important;top:2px!important;width:calc(100% - 4px)!important;height:calc(100% - 4px)!important;filter:none!important;pointer-events:none}
.dg .tool.red img[data-icon=question]{filter:sepia(1) saturate(6) hue-rotate(-50deg) brightness(.9)}
.dg .tool b{position:absolute;right:2px;bottom:0;font:bold 14px Georgia,serif;text-shadow:0 0 3px #000,0 0 3px #000}
.dg h3{margin:0 0 6px;font-weight:normal;font-size:20px;color:#f4e6b8}
.dg .bar{height:10px;background:#2a2018;border:1px solid #6d6558;border-radius:3px;position:relative;overflow:hidden;flex:1;min-width:90px}
.dg .bar i{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(#e0c060,#a07020)}
.dg .need{display:flex;align-items:center;gap:6px;margin:3px 0}
.dg .need img{width:26px;height:26px}
.dg .lbl{font-size:15px;color:#c8bca0}
.dg .tapmark{position:absolute;width:40px;height:40px;margin:-20px 0 0 -20px;border:3px solid #fff;border-radius:50%;pointer-events:none;box-shadow:0 0 8px #000,inset 0 0 6px rgba(0,0,0,.6);animation:dgtap 1s ease-in-out infinite}
.dg .tapmark::after{content:"";position:absolute;left:50%;top:50%;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;background:#fff;box-shadow:0 0 4px #000}
@keyframes dgtap{0%,100%{transform:scale(1);opacity:.95}50%{transform:scale(.72);opacity:.6}}
.dg .btn[data-el="frameSel"] img{outline:2px dashed #9be36b;outline-offset:-5px;border-radius:3px}
.dg .sel-frame{position:absolute;border:1px solid #9be36b;background:rgba(155,227,107,.08);pointer-events:none;z-index:3}
.dg .ping{position:absolute;width:44px;height:44px;margin:-22px 0 0 -22px;border:3px solid #f2d27a;border-radius:50%;pointer-events:none;box-shadow:0 0 8px #000;animation:dgping .7s ease-out forwards}
@keyframes dgping{from{transform:scale(.3);opacity:1}to{transform:scale(1.4);opacity:0}}
.dg .roster{position:absolute;width:250px;color:#fff;text-shadow:0 0 3px #000,0 1px 2px #000;font:bold 13px Verdana,Tahoma,sans-serif}
.dg .roster .tabs{display:flex;justify-content:flex-end;gap:2px;align-items:center}
.dg .roster .tabs button{background:none;border:none;padding:0;cursor:pointer;width:70px;height:34px;background-size:contain;background-repeat:no-repeat;background-position:center;opacity:.7;filter:drop-shadow(0 0 2px #000) drop-shadow(0 0 1px #000)}
.dg .roster .tabs button.on{opacity:1}
.dg .roster .tabs button.arrow{width:24px;height:24px;opacity:.9}
.dg .roster .list{background:rgba(20,18,14,.45);border:1px solid rgba(220,210,180,.45);max-height:46vh;overflow-y:auto}
.dg .roster.folded .list{display:none}
.dg .roster .r{display:flex;align-items:center;gap:6px;padding:2px 6px;border-bottom:1px solid rgba(220,210,180,.35);cursor:pointer;height:24px}
.dg .roster .r.f .n{color:#ffb9b0}
.dg .roster .r:hover .n{color:#7dff6a;text-decoration:underline}
.dg .roster .r.on{background:rgba(200,200,200,.5)}
.dg .roster .r .n{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dg .roster .r .sp{width:16px;height:16px;background-size:64px 64px;background-repeat:no-repeat;flex:none}
.dg .roster .r .sp.life{width:16px}
/* The desktop's list and stats as the original's ViWinSimpleFinder (docs/engine-re.md "The gnome list (top right)",
   re/decomp/hud-gnome-list.md): one window 170 px wide at the screen's right less 180, 40 down, black at alpha 150 with
   two thin outlines 5 and 6 px in and light corners (its canvas, .wf), rows 18 px apart (a 16 px band), the name at x 10
   in Verdana_11 drawn pixel for pixel (.kt), the life icon at x 90, the work icon at 107, the mood at 127, the lock or
   the gears-off X at 147, a dark line under each row, the selected one a grey bar (0xff787878) with its name in black.
   The selected gnome's stats continue the same window after a blank row (the info box below it). */
.dg .kt{display:inline-block;flex:none;font-size:0;line-height:0;background:currentColor;-webkit-mask:var(--kt) no-repeat 0 0/100% 100%;mask:var(--kt) no-repeat 0 0/100% 100%}
.dg .roster.orig{width:170px;height:auto;text-shadow:none;font:11px Verdana,Tahoma,sans-serif;color:#b4b4fa}
.dg .roster.orig .wf,.dg .info.orig .wf{position:absolute;left:0;top:40px;width:170px;pointer-events:none;z-index:-1}
.dg .roster.orig.pz,.dg .info.orig.pz{transform:scale(1.1);transform-origin:top right}
/* The phone's text in the page's Verdana at the finder's 11 px (smooth on a phone's dense screen). */
.dg .roster.orig.pz .r .n,.dg .roster.orig.pz .r.x .cnt,.dg .info.classic.orig.pz .ol > span{font:11px/18px Verdana,Tahoma,sans-serif;top:-1px;white-space:nowrap}
.dg .roster.orig.pz .r .n{left:10px}
.dg .info.classic.orig.pz > span.ol{font:11px/18px Verdana,Tahoma,sans-serif;padding-left:10px;white-space:nowrap;overflow:hidden}
.dg .info.classic.orig.pz .ol > span{left:10px}
.dg .info.classic.orig.pz .ol > span.val{left:120px}
/* A phone's finder is lighter (the owner 11-15 21:10), so its words and numbers stand on whatever the scene shows behind:
   a dark rim round each letter keeps a skill's number readable over grass or a lit wall ("the
   numbers are sometimes difficult to read because they blend in with the background"). */
.dg .info.classic.orig.pz .ol > span,.dg .roster.orig.pz .r .n,.dg .roster.orig.pz .r.x .cnt{text-shadow:0 0 2px #000,0 0 2px #000,0 0 1px #000}
/* A phone's finder, compact: the symbol and arrow smaller over a shorter top, no blank row before the stats. */
.dg .roster.orig.pz .tabs{height:24px}
.dg .roster.orig.pz .tabs button{width:46px;height:22px;left:56px;top:1px}
.dg .roster.orig.pz .tabs button.arrow{width:20px;height:20px;left:108px;top:3px}
.dg .roster.orig.pz .wf{top:24px}
.dg .info.classic.orig.pz{padding-top:2px}
.dg .roster.orig.only .r:not(.on){display:none}
.dg .info.classic.orig.pz.only > :first-child{display:none}
.dg .roster.orig.folded .list{display:none}
.dg .roster.orig .tabs{display:block;position:relative;height:40px}
.dg .roster.orig .tabs button{position:absolute;left:10px;top:0;width:88px;height:42px;opacity:1;filter:none;margin:0}
.dg .roster.orig .tabs button.arrow{left:100px;top:17px;width:32px;height:32px;z-index:1}
.dg .roster.orig .list{background:none;border:none;max-height:none;overflow:visible;padding:8px 0 4px}
.dg .roster.orig.joined .list{padding-bottom:0}
.dg .roster.orig .r{display:block;position:relative;height:18px;padding:0;gap:0;border:none;box-sizing:border-box}
.dg .roster.orig .r > *{position:absolute;top:0}
.dg .roster.orig .r::after{content:"";position:absolute;left:5px;width:155px;top:16px;height:1px;background:#323232}
.dg .roster.orig:not(.joined) .r:last-child::after{display:none}
.dg .roster.orig .r .n{left:8px;top:-1px;flex:none;margin:0;overflow:visible;display:flex}
.dg .roster.orig .r.f .n{color:#fab4b4}
.dg .roster.orig .r.baby .n{color:#bebef0}
.dg .roster.orig .r.baby.f .n{color:#f0bebe}
.dg .roster.orig .r.b .n{color:#b4b4b4}
.dg .roster.orig .r.b.busy .n{color:#96fa96}
.dg .roster.orig .r.b.blocked .n{color:#9696fa}
.dg .roster.orig .r.b.on .n{color:#000}
.dg .roster.orig .r.x{cursor:default}
.dg .roster.orig .r.x .n{left:18px;color:#c8c8c8}
.dg .roster.orig .r.x .cnt{left:118px;top:-1px;display:flex}
.dg .roster.orig .r.x.now .cnt{color:#32ff32}
.dg .roster.orig .r.x.ever .cnt{color:#fafa14}
.dg .roster.orig .r.x.wait .cnt{color:#ff6464}
.dg .roster.orig .r.x.job .n{color:#96fa96}
.dg .roster.orig .r.x:hover .n{color:#c8c8c8}
.dg .roster.orig .r.x:hover .n::after{display:none}
.dg .roster.orig .r:hover .n{color:#5aff5a;text-decoration:none}
.dg .roster.orig .r:hover .n::after{content:"";position:absolute;left:2px;right:2px;top:15px;height:1px;background:#5aff5a}
.dg .roster.orig .r.on::before{content:"";position:absolute;left:10px;width:150px;top:0;height:16px;background:#787878}
.dg .roster.orig .r.on .n{color:#000}
.dg .roster.orig .r .sp{width:16px;height:16px}
.dg .roster.orig .r .peer{left:auto;right:46px;top:1px;font-size:10px;padding:0 4px}
.dg .info.classic.orig{width:170px;box-sizing:border-box;padding:18px 0 4px 0;background:none;border:none;text-shadow:none;color:#c8c8c8}
.dg .info.classic.orig > *{margin:0}
.dg .info.orig.away{display:none!important}
.dg .info.classic.orig .ol{height:18px;display:block;position:relative}
.dg .info.classic.orig .ol > span{position:absolute;left:8px;top:-1px;display:flex}
.dg .info.classic.orig .ol .bg{position:absolute;left:115px;width:50px;top:14px;height:1px;background:#808080}
.dg .info.classic.orig .ol .fill{position:absolute;left:115px;top:10px;height:5px}
.dg .info.classic.orig .ol > span.val{left:118px}
.dg .info.classic.orig .face{pointer-events:auto;justify-content:flex-start;height:18px;padding-left:10px;font-size:11px}
.dg .roster .r .peer{flex:none;max-width:70px;overflow:hidden;text-overflow:ellipsis;padding:0 6px;border-radius:8px;background:rgba(20,40,70,.78);border:1px solid #8fc0ff;color:#d8ecff;font:bold 11px sans-serif;white-space:nowrap}
.dg .info{position:absolute;pointer-events:none;text-align:right;color:#f4e6b8;text-shadow:0 0 3px #000,0 1px 2px #000;width:min(46vw,210px)}
.dg .info h3{margin:0 0 2px;font-size:18px}
.dg .info .lbl{font-size:14px;color:#eadfc4}
.dg .info .need{margin:2px 0;gap:4px}
.dg .info .need img{width:20px;height:20px}
.dg .info .need .k{width:92px;text-align:left;font-size:14px}
.dg .info .need .v{width:30px;text-align:right;font-size:13px}
.dg .info .bar{height:6px;min-width:0;background:rgba(40,40,30,.6);border-color:rgba(200,200,170,.5)}
.dg .info .bar i{background:linear-gradient(#9be05a,#4d8a22)}
.dg .info .face{pointer-events:auto;justify-content:flex-end;font-size:14px}
.dg .inv{position:absolute;display:flex;gap:4px;flex-wrap:nowrap}
.dg .closeSel{position:absolute;width:30px;height:30px;padding:0;background:none;border:none;box-shadow:none;z-index:6}
.dg .closeSel img{width:26px;height:26px;filter:drop-shadow(0 0 2px #000) drop-shadow(0 0 2px #000)}
.dg .inv.classic{display:grid;grid-template-columns:repeat(3,40px);grid-auto-rows:40px;gap:0;--slot:40px;padding-bottom:18px}
.dg .inv.classic .slot,.dg .inv.classic .tool{width:40px;height:40px;border-radius:0;border:none;box-shadow:none;background:var(--slotimg) center/100% 100%}
.dg .inv.classic .tool.on{outline:2px solid #f2e2a6;outline-offset:-3px}
.dg .inv.classic .hand{position:absolute;left:4px;bottom:20px;width:20px;height:20px;pointer-events:none}
/* A phone's steps through the gnomes: the original's list arrow turned to point left and right, big for a thumb. */
/* On the name's line under the slots, either side of the name (beside the slots they met the map, the close mark and
   the gears: three things a thumb must not hit instead). */
.dg .inv .gstep{position:absolute;bottom:-1px;width:40px;height:34px;padding:0;border:none;background:center/22px 22px no-repeat;filter:drop-shadow(0 0 2px #000) drop-shadow(0 0 2px #000);cursor:pointer}
.dg .inv .gstep.prev{left:-6px;transform:rotate(-90deg)}
.dg .inv .gstep.next{right:-6px;transform:rotate(90deg)}
.dg .panel .row.stepped{align-items:center;flex-wrap:nowrap!important;justify-content:center;min-width:240px}
.dg .panel .row.stepped h3{flex:1 1 0!important;min-width:0;margin-left:0!important;text-align:center;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dg .panel .gstep{flex:none;width:40px;height:40px;padding:0;border:none;background:center/24px 24px no-repeat;filter:drop-shadow(0 0 2px #000) drop-shadow(0 0 2px #000);cursor:pointer}
.dg .panel .gstep.prev{transform:rotate(-90deg)}
.dg .panel .gstep.next{transform:rotate(90deg)}
.dg .inv.stepped .who{left:30px;right:30px;text-align:center;overflow:hidden;text-overflow:ellipsis}
.dg .inv.classic .who{position:absolute;left:10px;bottom:0;font:16px Georgia,serif;font-variant:small-caps;letter-spacing:1px;color:#f4e6b8;text-shadow:0 0 3px #000,0 0 3px #000;white-space:nowrap}
/* The desktop's building window as the original's ViWinProduction (PRODUCTION_PANEL_RE: the name and ONE row of bare
   40 px icons, white / red / ? / yellow, the count on the icon, the progress under it; no box, no text buttons). */
.dg .panel.classic{background:none;border:none;border-radius:0;box-shadow:none;padding:0 0 2px;display:flex;flex-direction:column-reverse;overflow:visible!important}
.dg .panel.classic h3{font:16px Georgia,serif;font-variant:small-caps;letter-spacing:1px;color:#f4e6b8;text-shadow:0 0 3px #000,0 0 3px #000;margin:2px 0 0 20px;font-size:18px}
.dg .panel.classic .row{gap:14px;padding-left:20px;flex-wrap:nowrap;align-items:flex-end}
.dg .panel.classic .tool{width:44px;height:44px;border:none;border-radius:0;background:none;box-shadow:none}
.dg .panel.classic .tool img{width:42px;height:42px}
.dg .panel.classic .tool img[data-icon=question]{inset:1px;width:42px;height:42px}
.dg .panel.classic .tool.on{outline:none;filter:drop-shadow(0 0 4px #f2d27a)}
.dg .panel.classic .tool .prog{left:2px;bottom:-5px;height:3px;border-radius:0}
.dg .panel.classic .tool b{right:1px;top:0;bottom:auto;font-size:13px}
.dg .panel.classic .mats,.dg .panel.classic .lbl,.dg .panel.classic .face{display:none}
.dg .panel.classic .bar{width:160px}
/* The original's not-yet-invented "?" glows orange (the owner 18:21 reference), not red. */
.dg .panel.classic .tool.red img[data-icon=question]{filter:sepia(1) saturate(5) hue-rotate(-18deg) brightness(1.05) drop-shadow(0 0 4px #e07020)}
.dg .panel.classic.big .row{gap:10px;padding-left:4px;flex-wrap:wrap}
.dg .panel.classic.big .tool{width:56px;height:56px}
.dg .panel.classic.big .tool img,.dg .panel.classic.big .tool img[data-icon=question]{width:52px;height:52px}
.dg .inv.classic.big{grid-template-columns:repeat(3,46px);grid-auto-rows:46px;--slot:46px}
.dg .inv.classic.big .slot,.dg .inv.classic.big .tool{width:46px;height:46px}
.dg .panel.classic.big{align-items:center}
.dg .panel.classic.big .row{justify-content:center}
.dg .panel.classic.big h3{font-size:20px;margin-left:4px}
.dg .panel.classic.aside{padding:0;max-height:none!important}
.dg .info.classic{text-align:left;width:250px;box-sizing:border-box;background:rgba(20,18,14,.45);border:1px solid rgba(220,210,180,.45);border-top:none;padding:10px 6px 4px;color:#fff}
.dg .info.classic h3{font-size:15px;font-weight:normal;margin:0}
.dg .info.classic .lbl{font-size:15px;margin-bottom:4px}
.dg .info.classic .need{margin:0;height:18px}
.dg .info.classic .need img{display:none}
.dg .info.classic .need .k{width:120px;font-size:15px}
.dg .info.classic .need{position:relative;gap:0}
.dg .info.classic .need .k{flex:1}
.dg .info.classic .need .v{order:3;width:70px;font-size:14px;line-height:14px;margin-top:-3px;padding-right:22px;box-sizing:border-box;color:#8fe07a}
.dg .info.classic .bar{position:absolute;right:0;bottom:1px;width:70px;height:2px;min-width:0;flex:none;border:none;border-radius:0;background:rgba(150,150,140,.55)}
.dg .info.classic .bar i{background:#58c040}
.dg .info.classic .need.xp .v,.dg .info.classic .need.sum .v{color:#9aa8ff}
.dg .info.classic .need.xp .bar i{background:#6c7ee0}
.dg .info.classic .need.sum .v{padding-right:0;border-bottom:2px solid #6c7ee0;line-height:13px}
.dg .info.classic,.dg .info.classic h3,.dg .info.classic .lbl,.dg .info.classic .need .k{font-family:Verdana,Tahoma,sans-serif;font-weight:bold;font-size:13px}
.dg .info.classic .face{justify-content:flex-start}
.dg .info.classic.clear{background:rgba(20,18,14,.22);width:min(60vw,250px)}
.dg .info.classic.clear .need .k{width:84px}
.dg .inv .tool{width:var(--slot);height:var(--slot)}
.dg .inv .tool img{width:80%;height:80%}
.dg .inv{--slot:min(48px,calc((100vw - 140px) / 6))}
.dg .inv .slot{width:var(--slot);height:var(--slot);border-radius:10px;background:rgba(0,0,0,.35);border:1px solid #6d6558;box-sizing:border-box}
.dg .mats{display:flex;gap:2px;justify-content:center;font-size:12px}
.dg .mats img{width:16px;height:16px}
.dg .story{position:absolute;left:50%;transform:translateX(-50%);width:min(760px,calc(100% - 24px));box-sizing:border-box;display:flex;gap:10px;align-items:flex-start;cursor:pointer;font-size:19px;line-height:1.35}
.dg .story .who{flex:none;width:44px;height:44px;display:grid;place-items:center;font-size:13px;color:#f4e6b8;text-align:center}
.dg .story .who img{width:44px;height:44px}
.dg .story .say{flex:1;min-height:44px}
.dg .story .say div{margin:1px 0}
.dg.cut .hud > *:not(.story):not(.skipCut){visibility:hidden}
.dg .skipCut{position:absolute;top:64px;right:16px;width:48px;height:48px;padding:6px;box-sizing:border-box;background:rgba(20,16,10,.55);border:1px solid rgba(220,210,180,.5);border-radius:50%;cursor:pointer;pointer-events:auto;display:none;color:#f4e6b8;font:22px Georgia,serif}
.dg.cut .skipCut{display:block}
/* The page's own cursor while a scene plays: the original's pointer (a model drawn by the game) is hidden with the HUD, and on a
   desktop the close button must be found with it (the owner, 2026-11-15: Escape leaves full screen, "you cannot point your cursor at X
   easily if hidden"). */
.dg.cut canvas{cursor:default !important}
/* Over the HUD the pointer is the original's hand too, never the page's (2026-11-21 "as soon as i hover over any
   clickable element cursor changes to generic symbol cursor"); the class hand is set while the model draws it there. */
.dg.hand:not(.cut) .hud,.dg.hand:not(.cut) .hud *{cursor:none !important}
.dg .skipCut img{width:100%;height:100%}
.dg .story .x{flex:none;width:40px;height:40px}
.dg .story .x img{width:28px;height:28px}
.dg .story.compact{font-size:15px;line-height:1.25;padding:6px 8px;gap:6px}
.dg .story.compact .who,.dg .story.compact .who img{width:32px;height:32px;font-size:11px}
.dg .story.compact .say{min-height:32px}
.dg .story.compact .x{width:36px;height:36px}
.dg .clock{position:absolute;width:150px;display:flex;flex-direction:column;align-items:center}
.dg .clock canvas{position:static;inset:auto;display:block;cursor:pointer;touch-action:none}
.dg .clock .gears{position:absolute;left:-16px;bottom:14px;width:44px;height:44px;background:none;border:none}
.dg .clock .gears img{width:40px;height:40px}
.dg .clock .date{font:14px Georgia,serif;color:#d8cfb6;text-shadow:0 0 3px #000;margin-top:-6px}
.dg .hoverline{position:absolute;left:42%;bottom:96px;font:15px Georgia,serif;color:#f4e6b8;text-shadow:0 0 3px #000,0 0 3px #000;white-space:pre;pointer-events:none;display:none;z-index:4}
.dg .holdtip{position:absolute;transform:translate(-50%,-100%);width:max-content;max-width:min(82vw,320px);box-sizing:border-box;padding:7px 12px;background:rgba(16,14,12,.9);border:2px solid #8d8474;border-radius:10px;box-shadow:0 0 12px #000;color:#f4e6b8;font:15px/1.3 Georgia,serif;text-shadow:0 1px 2px #000;white-space:pre-line;text-align:center;z-index:7;display:none;user-select:none;-webkit-user-select:none}
.dg .holdtip .acts{display:flex;gap:12px;justify-content:center;margin-top:7px}
.dg .picture{position:absolute;inset:0;z-index:8;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55);pointer-events:auto;cursor:pointer}
.dg .picture img{max-width:min(92vw,640px);max-height:86vh;box-shadow:0 0 18px #000}
.dg .quest.done{opacity:.55}
.dg .holdtip .acts button{width:46px;height:46px;padding:0;border:2px solid #8d8474;border-radius:8px;background:rgba(60,52,40,.95) center/36px no-repeat;cursor:pointer}
.dg .frame{position:absolute;inset:0;pointer-events:none;z-index:5;display:none}
/* The windows over the frame (the owner 18:09: the list's tabs were hidden behind the border). */
.dg .roster,.dg .info,.dg .panel,.dg .inv,.dg .caveRow{z-index:6}
.dg .frame i{position:absolute;background-repeat:repeat-x;background-size:auto 24px}
.dg .frame .t{left:0;right:0;top:10px;height:24px}
.dg .frame .b{left:150px;right:150px;bottom:0;height:24px;transform:scaleY(-1)}
.dg .frame .l,.dg .frame .r{top:20px;width:24px;background-repeat:repeat-y;background-size:24px auto}
.dg .frame .l{left:-4px;bottom:250px}
.dg .frame .r{right:-4px;bottom:190px;transform:scaleX(-1)}
.dg .frame .kl,.dg .frame .kr{top:6px;height:38px;width:42px;background-size:contain;background-repeat:no-repeat}
.dg .frame .kl{left:156px}
.dg .frame .kr{right:226px}
.dg .gmenuB{position:absolute;z-index:7;padding:0;border:none;box-shadow:none;background:none center/contain no-repeat;cursor:pointer}
.dg .gmenu{position:absolute;z-index:9;--gk:1;width:calc(160px * var(--gk));height:calc(235px * var(--gk));background:rgba(0,0,0,.588);box-sizing:border-box}
.dg .gmenu::before{content:"";position:absolute;inset:6px;border:1px solid rgba(225,225,225,.275);pointer-events:none}
.dg .gmenu button{position:absolute;left:calc(10px * var(--gk));width:calc(140px * var(--gk));height:calc(20px * var(--gk));padding:0;min-height:0;background:none;border:none;box-shadow:none;border-radius:0;color:rgba(200,200,200,.65);font:calc(8px * var(--gk) + 3px) Verdana,Geneva,"DejaVu Sans",sans-serif;text-align:center;cursor:pointer;transition:color .15s}
.dg .gmenu button:hover{color:rgba(255,255,50,.65)}
.dg .gmenu button:active{color:rgba(255,255,255,.65)}
.dg .ticker{position:absolute;z-index:6;left:195px;right:265px;top:18px;height:28px;background:rgba(20,20,20,.745);border:1px solid rgba(200,200,200,.47);box-sizing:border-box;display:none;font-size:16px;line-height:26px}
.dg .ticker .run{position:absolute;left:0;right:30px;top:0;bottom:0;overflow:hidden;white-space:nowrap}
.dg .ticker .run span{position:absolute;top:0;white-space:nowrap;cursor:pointer;will-change:transform}
.dg .ticker .run b{font-weight:normal;margin-right:48px}
.dg .ticker .more{position:absolute;right:2px;top:1px;width:24px;height:24px;border:none;padding:0;background:none center/contain no-repeat;cursor:pointer}
.dg .ticker .hist{position:absolute;left:-1px;right:-1px;top:27px;height:162px;overflow-y:auto;background:rgba(20,20,20,.92);border:1px solid rgba(200,200,200,.47);box-sizing:border-box;padding:2px 8px;display:none}
.dg .ticker .hist div{cursor:pointer;line-height:22px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dg .minimap{position:absolute;left:-50px;bottom:-40px;width:210px;height:210px;box-sizing:border-box;display:none;cursor:pointer;border-radius:50%;overflow:hidden;background:rgba(8,8,8,.82);border:4px double #a8a294;box-shadow:0 0 0 2px #2a2620,inset 0 0 10px #000}
.dg .minimap canvas{position:static;width:100%;height:100%;display:block}
.dg .mapClose{position:absolute;left:calc(50% + min(43vw,31vh) * .71 - 4px);bottom:calc(16px + min(43vw,31vh) * 1.71 - 30px);width:36px;height:36px;padding:0;border:none;background:rgba(16,14,12,.8);border-radius:50%;box-shadow:0 0 6px #000;z-index:10}
.dg .mapClose img{width:24px;height:24px}
/* A phone (the owner 11-08 17:57): the map really small in the bottom left; a tap makes it big over the bottom of the
   screen, a tap on the big map goes there and folds it again. */
.dg .minimap.small{width:120px;height:120px;left:-34px;bottom:-30px;border-width:3px}
.dg .minimap.big{width:min(86vw,62vh);height:min(86vw,62vh);left:50%;bottom:16px;transform:translateX(-50%);border-radius:50%;z-index:9}
.dg .ticker.phone{left:58px;right:58px;top:12px;height:26px;font-size:13px;line-height:24px}
.dg .ticker.phone .more{width:20px;height:20px}
.dg .roster.compact{width:178px;font-size:13px}
.dg .roster.compact .r{height:21px;padding:1px 4px;gap:4px}
.dg .roster.compact .tabs button{width:48px;height:26px}
/* Under a thumb (docs/layouts.md rule 4: text from 14 px, targets of 44 px where the room is): the list's rows and
   tabs taller, the zoom buttons, the close mark and the ticker's arrow with a thumb's hit area. */
body.touch .dg .roster.compact{width:164px;font-size:12px}
body.touch .dg .roster.compact .r{height:23px;padding:0 4px;gap:3px}
body.touch .dg .roster.compact .tabs button{height:30px;width:44px}
body.touch .dg .btn.bare{width:44px;height:44px}
body.touch .dg .btn.bare img{width:32px;height:32px}
body.touch .dg .closeSel{width:44px;height:44px;margin:-7px}
body.touch .dg .ticker .more::after{content:"";position:absolute;inset:-12px}
.dg .roster.compact .list{max-height:32vh}
.dg .bubble{position:absolute;white-space:pre-line;transform:translate(-50%,-100%);max-width:210px;padding:4px 10px;border-radius:14px;background:rgba(249,249,228,.66);border:2px solid rgba(251,251,250,.8);box-shadow:inset 0 0 0 1px rgba(196,196,180,.7);color:#1c1a12;font:bold 12px/1.25 Verdana,Geneva,sans-serif;white-space:pre-line;pointer-events:none;z-index:4;text-align:center}
.dg .bubble:after{content:"";position:absolute;left:50%;bottom:-8px;margin-left:-6px;border:6px solid transparent;border-bottom:0;border-top-color:rgba(251,251,250,.8)}
/* Its width is its line's own, never the room left between its place and the screen's edge: an absolute box sized
   to fit shrinks as it nears the right edge, so while the camera was dragged the line re-wrapped and the bubble
   jumped (the owner, 2026-11-15: "the speech bubble size changes and text gets different brakes and jumps around"). */
.dg .bubble{width:max-content}
.dg .bubble.off-left{transform:translate(0,-50%)}
.dg .bubble.off-right{transform:translate(-100%,-50%)}
.dg .bubble.off-up{transform:translate(-50%,0)}
.dg .bubble.off-left:after{left:-34px;top:50%;bottom:auto;margin:-6px 0 0;border:6px solid transparent;border-left:0;border-right:34px solid rgba(251,251,250,.8)}
.dg .bubble.off-right:after{left:auto;right:-34px;top:50%;bottom:auto;margin:-6px 0 0;border:6px solid transparent;border-right:0;border-left:34px solid rgba(251,251,250,.8)}
.dg .bubble.off-up:after{bottom:auto;top:-34px;border:6px solid transparent;border-top:0;border-bottom:34px solid rgba(251,251,250,.8)}
.dg .bubble.off-down:after{bottom:-34px;border-top-width:34px}
.dg .clockShade{position:absolute;inset:0;background:rgba(0,0,0,.55);z-index:8;display:none}
.dg .clock.big{z-index:9}
.dg .mapzoom{position:absolute;left:6px;bottom:176px;display:none;flex-direction:column;gap:2px}
.dg .mapzoom button{width:45px;height:30px;border:none;padding:0;background:none center/contain no-repeat;cursor:pointer;filter:drop-shadow(0 0 2px #000)}
.dg .tiltmark{position:absolute;width:64px;height:64px;margin:-32px 0 0 -32px;pointer-events:none;display:none;filter:drop-shadow(0 0 3px #000)}
.dg .pointer{position:absolute;width:36px;height:36px;pointer-events:none;display:none;filter:drop-shadow(0 0 3px #fff8d0) drop-shadow(0 0 2px #000)}
.dg .peerTag{position:absolute;display:none;transform:translateX(-50%);pointer-events:none;padding:1px 6px;border-radius:8px;background:rgba(20,40,70,.78);border:1px solid #8fc0ff;color:#d8ecff;font:bold 12px sans-serif;white-space:nowrap}
.dg.cut .peerTag{visibility:hidden}
.dg .peerView{position:absolute;display:none;box-sizing:border-box;pointer-events:none;border:2px dashed rgba(143,192,255,.75);border-radius:4px}
.dg .peerView.away{border-color:transparent}
.dg .peerView b{position:absolute;pointer-events:auto;cursor:pointer;padding:2px 8px;border-radius:9px;background:rgba(20,40,70,.78);border:1px solid #8fc0ff;color:#d8ecff;font:bold 12px sans-serif;white-space:nowrap}
.dg.cut .peerView{visibility:hidden}
.dg.boxed{background:#000}
.dg .bars{position:absolute;left:0;right:0;top:0;height:100%;pointer-events:none}
.dg .bars i{position:absolute;left:0;right:0;height:calc(100% * 76 / 600);background:#000;transform:scaleY(0);transition:transform .133s linear}
.dg .bars i:first-child{top:0;transform-origin:top}
.dg .bars i:last-child{bottom:0;transform-origin:bottom}
.dg.cut .bars i{transform:scaleY(1)}
.dg .face{display:flex;align-items:center;gap:6px;cursor:pointer}
.dg .face img{width:28px;height:28px}
.dg .quest{margin:6px 0 10px}
.dg .quest h4{margin:0 0 4px;font-weight:normal;font-size:18px;color:#f4e6b8}
.dg .quest p{margin:0;font-size:15px;line-height:1.35;color:#c8bca0}
`;

/** Sequences whose trigger is set off by someone other than a gnome: the class that becomes their first actor (the
 * freed gatekeeper; Fenris's figure in his hall, his interludes' trigger set_target_class). */
const STARTED_BY: Record<string, string> = { Urw_025: "Torwaechterin", Urw_025b: "Torwaechterin", fenris_43a: "Fenris_001", fenris_144a: "Fenris_001", fenris_131a: "Fenris_002", fenris_135a: "Fenris_003", odin_001: "Koenig_im_Bett" };
/** How long a scene waits for the models of who it finds and summons before it plays anyway (a late one comes in as it
 * is needed: jungle3d makePerson's stand-in, castSummon's box). */
const CAST_WAIT_MS = 8000;


/**
 * The music marker round the camera's spot (the engine, world tiles): of those whose radius holds it, the nearest; one
 * of radius 100 or less only where the seat has seen its place (the engine > 0). Null: none.
 */
export function markerTheme(state: State, [x, y]: [number, number], seat: number): string | null {
  const fog = state.players[seat]?.fog;
  let best: string | null = null;
  let bd = Infinity;
  for (const m of state.story.music ?? []) {
    const d = Math.hypot(m.x - x, m.y - y);
    if (d >= m.r || d >= bd) continue;
    if (m.r <= 100 && fog && !(fog[Math.floor(m.y) * state.w + Math.floor(m.x)] > 0)) continue;
    best = m.theme;
    bd = d;
  }
  return best;
}

export const view: GameViewModule<State, Command, Event> = {
  offers: OFFERS,
  /** The jungle from the owner's files goes into the setup (the rules stay pure; a save carries it). One colony. */
  prepare,
  /** An older save's catalog gets the climbable flat walls (prepare.ts renew). */
  renew,
  async mount(host, ctx) {
    return new JungleView(host, ctx);
  },
  /** The original's start screen: its cave with its scenes behind, the logo, its font (view/menu.ts). */
  menu: mountMenu,
  /** The installers' languages (story.ts), the first installer's first. */
  languages: (file) => installedLocales(file),
};

class JungleView implements GameView<State, Event> {
  readonly offers = OFFERS;
  readonly keys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "w", "a", "s", "d", "g", "Tab", "Escape", "+", "-"];
  private root = document.createElement("div");
  private canvas = document.createElement("canvas");
  private hud = document.createElement("div");
  private stock = document.createElement("div");
  private dock = document.createElement("div");
  private side = document.createElement("div");
  private panel = document.createElement("div");
  /** The selected gnome's stats, small over the scene at the top right (the original's place). */
  private info = document.createElement("div");
  /** The original's list at the top right (en-08, en-09): the cap shows every gnome, the house every building. */
  /** A phone's close mark on the bottom window: lets the selection go, as the original's right click on the background
   * (the manual en-12; The owner 2026-11-11 21:19: a second tap on the selected thing does the same). */
  private closeSel = document.createElement("button");
  /** A phone's building window's pack icon, on the side above the clock (2026-11-17 21:40 "six icons on the
   * bottom and boxing one on the side above the clock"): the window keeps two rows of products, not a third for it. */
  private aside = document.createElement("div");
  private roster = document.createElement("div");
  private rosterTab: "gnomes" | "buildings" = "gnomes";
  private rosterOpen = true;
  private rosterKey = "";
  /** A phone: the selection whose whole list was asked back (a tap on the one row left over its stats). */
  private rosterAll = "";
  /** The cave tools (BuddelnH0..3), over the dock while digging; the locked ones hidden (BOTTOM_MENU_RE §2). */
  private caveRow = document.createElement("div");
  private caveSize = 0;
  /** A finger's first tap shows the cave's stamp; a second on the same spot marks it. */
  private caveAt: string | null = null;
  /** The selected gnome's inventory, a row of six slots above the dock. */
  private inv = document.createElement("div");
  private clock: Clock;
  private sound: GameSound;
  private clockShade = document.createElement("div");
  /** A phone's clock opened big (true) or back small. */
  private clockOpened = 0;
  private clockBig(on: boolean) {
    if (on) this.clockOpened = performance.now();
    // One big thing at a time: the open map folds for the clock.
    if (on && this.minimap.classList.contains("big")) this.foldMap();
    this.clock.big = on;
    this.clock.el.classList.toggle("big", on);
    this.clockShade.style.display = on ? "block" : "none";
    this.relayout();
  }
  /** The story's lines over the game (story.ts): the sequence being told, its line, its voice. */
  private storyBox = document.createElement("div");
  private telling: { seq: Sequence; i: number; audio: HTMLAudioElement | null; url: string | null; timer: number } | null = null;
  private storyQueue: { name: string; female: boolean }[] = [];
  private questTexts: ReturnType<typeof loadQuests> | null = null;
  /** The page's language the game's own texts were read in (story.ts reads the installer's files in it). */
  private textsLang = "";
  /** The original's Verdana_11 (data/gui/fonts), for the desktop's list and stats; null until read or without it. */
  private font11: Kft | null = null;
  /** The desktop finder's window (fill, outlines, corners), behind its list and the stats under it. */
  private finderFrame = Object.assign(document.createElement("canvas"), { className: "wf" });
  private kCache = new Map<string, { url: string; w: number; h: number } | null>();
  /**
   * A line of text in the original's own font, pixel for pixel, on the desktop (a phone keeps the page's font: Verdana_11
   * is too small under a thumb). The span is coloured by its CSS colour; its text stays in it for search and probes.
   */
  private kText(text: string, cls = ""): HTMLElement {
    const el = document.createElement("span");
    el.className = cls;
    el.textContent = text;
    const f = this.font11;
    // (A phone draws the page's own Verdana: the bitmap scaled to a phone's pixels looks blocky, the owner 11-15 22:46.)
    if (!f || !this.classicHud()) return el;
    let m = this.kCache.get(text);
    if (m === undefined) {
      const l = drawLine(f, text);
      m = l ? { url: l.canvas.toDataURL(), w: l.width, h: l.height } : null;
      this.kCache.set(text, m);
    }
    if (!m) return el;
    const k = document.createElement("span");
    k.className = "kt";
    k.textContent = text;
    k.style.setProperty("--kt", `url(${m.url})`);
    k.style.width = `${m.w}px`;
    k.style.height = `${m.h}px`;
    el.replaceChildren(k);
    return el;
  }
  /** (Re)reads the original's texts when the page's language is not the one they were read in. */
  private loadTexts() {
    const l = document.documentElement.lang || "en";
    if (l === this.textsLang) return;
    this.textsLang = l;
    this.questTexts = null;
    this.talkTexts = null;
    // The HUD's text font (Verdana_11, the stats window's and the labels' default: engine-re.md "The HUD's fonts"), the
    // installer's of the page's language (its code page has that language's letters).
    void ownFont((f) => this.ctx.file(f), "gui/fonts/verdana_11.kft").then((f) => {
      this.font11 = f ? parseKft(f.bytes, f.codepage) : null;
      this.kCache.clear();
      this.rosterKey = this.panelKey = "";
      this.renderRoster();
      this.renderPanel();
    });
    void loadLmsg((f) => this.ctx.file(f)).then((m) => {
      this.lmsgs = m;
      this.messages = messagesIn(m);
      // The things' names in German, Polish and Russian as the original's translation has them (its messages.txt, keyed by the
      // class name: the Polish "Kloc do rąbania", not our own table's line), for every text that names them.
      for (const l of ["pl", "de", "ru"]) {
        const words: Record<string, string> = {};
        for (const [kind, en] of Object.entries(NAMES)) {
          const own = m.get(kind)?.[l]?.trim();
          // (Two things of one English name, Schwert and Schwert_2 "Sword": the first one's.)
          if (own && !(en in words)) words[en] = own;
        }
        // Every other text the installer has a line for (installerWords.ts): its line, not one of ours.
        for (const [en, key] of Object.entries(INSTALLER_WORDS)) {
          let own = m.get(key)?.[l]?.trim();
          if (!own || en in words) continue;
          if (en.includes("%1")) own = own.replace(/-[a-z0-9]+-/i, "%1");
          if (/^[A-Z]/.test(en)) own = own.charAt(0).toUpperCase() + own.slice(1);
          words[en] = own;
        }
        this.ctx.ownWords?.(l, words);
      }
      // What was drawn before the installer's words came is drawn again with them.
      this.panelKey = "";
    });
  }
  private s: State | null = null;
  private tool: Tool = null;
  /** The eraser's cells painted in this stroke. */
  private painted = new Set<string>();
  /** The tunnel being drawn (its anchor cell), and on a touch screen the stripe drawn, waiting for a tap to confirm. */
  private stroke: [number, number] | null = null;
  private plan: { x: number; y: number; w: number; h: number } | null = null;
  /** The last press was a finger's: its plan waits for a second tap (drawn lighter, the tap mark over it). */
  private byFinger = false;
  /** Where the plan waiting for its second tap is (tiles), for the tap mark. */
  private waitAt: [number, number] | null = null;
  private tapMark = document.createElement("div");
  /** The box being unpacked (its unpack icon), and where its shadow stands now. */
  private placing: { item?: number; kind?: BuildingKind; gnome?: number; drop?: number[] } | null = null;
  /**
   * Things a confirmed tap sent down, until the gnome has put them down: their slots stay lit and their shadows stay on
   * the spot, so the confirming tap reads as taken, not as a tap away (2026-11-16 23:33: "both shadows and inv
   * highlight disappear looks like you tapped away").
   */
  private shownGhost: Parameters<JungleScene["showGhost"]>[0] = null;
  private dropping: { gnome: number; items: number[]; at: Parameters<JungleScene["showGhost"]>[0]; until: number } | null = null;
  private ghostAt: { x: number; y: number } | null = null;
  /** When the last walk order was given (a double tap beside its goal runs there). */
  private walkTold = 0;
  /** What the panel shows: a building, a gnome, a box. */
  private open: { k: "building" | "gnome" | "box" | "lore"; id: number } | null = null;
  /** What was open when a cutscene began: open again at its end. */
  private cutOpen: { k: "building" | "gnome" | "box" | "lore"; id: number } | null = null;
  /** The steam cart's camera (its row's _Kamera: `set_camerafollow this 1.75` while it is selected). */
  private loreCam = false;
  /** The original's menu windows (docs.ts): Dwarfs, Techtree, Production, Pedigree, Questlog. */
  private doc!: DocWindow;
  private lmsgs = new Map<string, Record<string, string>>();
  /** Ctrl and a mouse button held: the drag that zooms (left) or moves the view (right). */
  private camDrag: { zoom: boolean; x: number; y: number } | null = null;
  private drag: { x: number; y: number; lx: number; ly: number; moved: boolean; tile: [number, number] | null; t: number; tilt?: { x: number; y: number }; held?: boolean; box?: boolean } | null = null;
  /** The frame a mouse drags over the map to select several gnomes (the manual, en-12: "drag a box"). */
  private selFrame: HTMLElement | null = null;
  /** The groups of gnomes under the digits (the manual, en-06: Ctrl+1..0 assigns, 1..0 selects). */
  private groups = new Map<string, number[]>();
  /**
   * The newsticker (ViWinNewsTicker, NEWSTICKER_RE): a dark strip at the top (logical 195, 18, 28 high, its right edge
   * 265 from the screen's), the messages scrolling through it; each lasts its time (3 minutes of game time, as the
   * gnomes' own: z_events.tcl), a click goes to what it is about and takes it off; the arrow opens the history (162 px).
   * On the desktop layouts; a phone keeps its short notes.
   */
  private ticker = document.createElement("div");
  private tickerRun = document.createElement("div");
  private tickerHist = document.createElement("div");
  /** The newsticker's lines; a line of ours is kept as what says it, so it follows a change of language. A press on one
   * goes to what it is about (`at`: a gnome or a place) or opens its page (`go`: follow). */
  private news: { id: number; text: string | (() => string); color: string; until: number; at: number | null; go?: NewsGo }[] = [];
  private newsHistory: { id: number; text: string | (() => string); color: string; at: number | null; go?: NewsGo; when: number }[] = [];
  private newsId = 1;
  private newsKey = "";
  /** Gnomes with a standing "very hungry" / "almost dead" message (z_events.tcl ntNutrMessage, ntHitMessage). */
  private newsFlags = new Map<string, number>();
  /**
   * The minimap (the manual en-10, en-11): a quarter disc in the bottom left corner over what the colony has seen, its
   * magnifiers above it (Map_Zoomout / Map_Zoomin) zoom it, a click jumps there. White your gnomes, green your items
   * and tunnel marks, yellow the creatures, blue the resources (mushrooms, stones) and cave marks.
   */
  /** The original's frame on the desktop: the Celtic key lines (GUI/deco) along the edges, the knots (LO_Halter) at
   * the newsticker's ends (the owner's screenshots of the peacers' camp and the start). */
  private border = document.createElement("div");
  /** The desktop's line of what's under the pointer, at the bottom centre (the original's: "Fiona (F) 2 seconds idle",
   * "HP:100% AL:60% NU:59% MO:70%"; "Stone"). */
  private hoverLine = document.createElement("div");
  private minimap = document.createElement("div");
  private mapClose = document.createElement("button");
  private mapCanvas = document.createElement("canvas");
  private mapZoom = document.createElement("div");
  /** Pixels a tile on the minimap. */
  private mapScale = 3;
  private mapDrawn = 0;
  /** The arrows shown where a held finger turns the view angle (EXTRAS holdTilt). */
  private tiltMark = document.createElement("div");
  private tilting = false;
  /**
   * The desktop's hover for a finger (the owner 11-09 01:40: "status lines for diggles... what desktop shows on cursor hover...
   * we need that on mobile too. Maybe hold"): a finger held still on the map or on an icon shows, in a box over it, what
   * the pointer's status line says there (a gnome's name, what it does and its HP, AL, NU; a box's building; a book's
   * title; a product's materials and what inventing it needs), with the orders a tap there gives the selected gnomes
   * and the second one the desktop gives with Alt, as their icons (a held product, one less: its right click). Letting
   * go does nothing more; the box stays a few seconds.
   */
  private holdTip = document.createElement("div");
  private holdTimer = 0;
  private holdHide = 0;
  private holdFrom: [number, number] = [0, 0];
  /** An icon was held for its status line: the click the finger's lifting makes is not a tap (by time: a panel drawn
   * again meanwhile has a new element under the finger). */
  private swallow = false;
  private swallowUntil = 0;
  /** The last pointer pressed on the HUD was a finger (its long press shows the status line, not the right click). */
  private touchDown = false;
  /** What a held product icon takes away (the desktop's right click on it). */
  private lessOf = new WeakMap<HTMLElement, () => void>();
  /** A HUD tile's held finger: its status line and its orders (an inventory slot: put down, and use where it can). */
  private holdOf = new WeakMap<HTMLElement, () => { text: string; acts: { icon: string; label: string; run: () => void }[] }>();
  /** The game's own texts (data/messages.txt): the books' titles. */
  private messages = new Map<string, string>();
  /** The gnomes selected (click; Shift adds or takes one away; right click on the background lets go). */
  private selected = new Set<number>();
  /** The order's symbol beside the pointer, and what it's over now. */
  private pointer = document.createElement("img");
  private hoverGlow: { id: number; color: number } | null = null;
  /**
   * The target of the last order given to gnomes (the owner 11-09 10:41 "on planned action for dwarf also highlight the target
   * object with right color of glow and show action icon"): it keeps the hover's glow and the order's icon over it while
   * a told gnome is still on it (a minute at most).
   */
  private ordered: { id: number; color: number; icon?: string; gnomes: number[]; t: number } | null = null;
  private orderMark = document.createElement("img");
  /** Co-op: what each other player of the room has selected (ctx.peers), and the name tags over those gnomes. */
  private peers = new Map<string, { sel: number[]; tag: HTMLElement[]; view: [number, number, number, number] | null; frame: HTMLElement | null }>();
  private peerSent = "";
  private peerAt = 0;
  private lastMove: PointerEvent | null = null;
  /** Alt held: the second order (walk instead of dig, assign instead of select). */
  private alt = false;
  /** The last tap on the map was a finger's (its second tap on the selected thing lets it go). */
  private lastFinger = false;
  private frame = 0;
  private loaded = false;
  /** The scene's level loading (from the first state), then its first update. */
  private sceneLoad: Promise<void> | null = null;
  private loading: LoadingScreen;
  private panelKey = "";
  private urls = new Map<string, Promise<string | null>>();
  private resize = new ResizeObserver(() => this.relayout());
  private readonly ctx: ViewContext<Command>;
  readonly scene: JungleScene;
  /**
   * The Introduction's elf on screen (view/intro.ts): her lines in the story box (a tap ends one: introTap), the
   * newsticker's task lines (introNews: their lines' ids), what a box in hand would do where it is (placeInfo: the
   * original's get_place_info, 1, fits, put down as a box), and once the lessons are over the campaign (introOver).
   */
  private intro: IntroScreen;
  private introTap: (() => void) | null = null;
  /**
   * A new world being built (the scene's newWorld: the surface after the Introduction's opening, the end's castle): the
   * original's loading screen over it and the clock held until it stands, as at a game's start. The game ran on unseen
   * under an empty sky before (2026-12-03: the lessons' first 13 s went by while the surface's files came).
   */
  private worldBuilt(building: boolean) {
    this.ctx.hold?.(building);
    if (building && !this.loading.open) {
      this.loading = new LoadingScreen((name) => this.ctx.file(name));
      this.root.append(this.loading.el);
    }
  }

  private introNews: number[] = [];
  private placeInfo: [number, number, number] | null = null;
  private introOver = false;
  private lastFrame = performance.now();

  constructor(host: HTMLElement, ctx: ViewContext<Command>) {
    this.ctx = ctx;
    // The original's loading screen over everything until the game can be seen (view/loading.ts); the scene's files
    // and the opening's are what it waits for.
    this.loading = new LoadingScreen((name) => ctx.file(name));
    this.scene = new JungleScene(this.canvas, (name) => this.loading.track(ctx.file(name)));
    this.scene.onWorld = (building) => this.worldBuilt(building);
    this.scene.iconPath = icon;
    // (A theme's stream by its data path, s470's voiced clip, in the page's language as the scenes' voices.)
    this.sound = new GameSound((name) => ctx.file(name), () => ctx.muted(), (path) => ownLanguage((name) => ctx.file(name), path));
    this.scene.seat = Math.max(0, ctx.seat);
    this.intro = new IntroScreen({
      scene: this.scene,
      send: (c) => ctx.send(c),
      file: (name) => ctx.file(name),
      muted: () => ctx.muted(),
      line: (l, onTap) => {
        this.introTap = l ? (onTap ?? null) : null;
        if (l) this.showLine(l, ELF_COLOUR);
        else this.storyBox.style.display = "none";
        // (Her lines beside the list, or across the top with the list under them: relayout.)
        this.relayout();
      },
      tasks: (lines) => {
        // (task_to_ticker: the newsticker's own lines, two hours each, until clear_ticker.)
        this.news = this.news.filter((n) => !this.introNews.includes(n.id));
        this.introNews = lines.map((text) => this.say(text, { color: "#ffd27a", secs: 7200 })).filter((id): id is number => typeof id === "number");
        this.renderTicker();
      },
      look: () => {
        const o = this.open;
        return { sel: [...this.selected], open: o && o.k !== "lore" ? { k: o.k === "box" ? "item" : o.k, id: o.id } : null, place: this.placing ? this.placeInfo : null };
      },
      cut: () => !!this.cut || this.cutLoading,
      tr: (text, ...args) => ctx.tr(text, ...args),
      touch: () => ctx.layout().touch,
    });
    this.root.className = "dg gameRoot";
    adoptCss(CSS + DOC_CSS, "view");
    this.hud.className = "hud";
    this.stock.className = "panel stock";
    this.stock.dataset.el = "stock";
    this.dock.className = "dock";
    this.side.className = "side";
    this.panel.className = "panel";
    this.panel.dataset.el = "panel";
    this.panel.style.display = "none";
    this.roster.className = "roster";
    this.roster.dataset.el = "roster";
    this.info.className = "info";
    this.info.dataset.el = "gnomeInfo";
    this.info.style.display = "none";
    this.caveRow.className = "dock caveRow";
    this.caveRow.dataset.el = "caveTools";
    this.caveRow.style.display = "none";
    // On a phone the dig tools sit here, under the one dig button (2026-11-08 12:15): the tunnel, the eraser, caves.
    this.caveRow.append(
      // A phone's row at rest is two buttons, the mining tools and the dwarf picker; the tunnel, the caves and the
      // eraser open from the first (2026-11-13 12:36: "don't show tunnel planner, eraser, multi-dwarf selector, and
      // cave stamp as independent buttons", "one button for Dwarf Picker and one button for the mining tools").
      this.button("mine", ctx.tr("Mining tools"), () => this.mineTools(!this.mineOpen), true),
      this.button("tunnel", ctx.tr("Dig: drag over earth to mark it"), () => this.pick("dig"), true),
      this.button("eraser", ctx.tr("Take dig marks back"), () => this.pick("undig"), true),
      // A phone's selection frame (2026-11-12 15:58: "an icon for that next to the tunnel planning tool, you tap
      // on it and then you drag for a rectangle"): the desktop's left drag, for a finger whose drag moves the view.
      this.button("frameSel", ctx.tr("Select several: drag a frame around them"), () => this.pick("frame"), true),
    );
    for (let k = 0; k < CAVES.length; k++)
      this.caveRow.append(this.button(`cave${k}`, ctx.tr(["Tiny cave", "Small cave", "Medium cave", "Huge cave"][k]), () => this.pickCave(k), true));
    this.caveRow.append(this.button("mineShut", ctx.tr("Put the mining tools away"), () => this.mineTools(false), true));
    this.inv.className = "inv";
    this.inv.dataset.el = "inventory";
    // A press on the inventory says, as one on the map does, whether the player has an Alt key at hand (noAlt).
    this.inv.addEventListener("pointerdown", (e) => (this.lastFinger = e.pointerType !== "mouse"), true);
    // A phone: a swipe across the slots steps to the gnome before or after (the arrows' gesture; settings gnomeStep).
    let swipe: { x: number; y: number } | null = null;
    this.inv.addEventListener("pointerdown", (e) => (swipe = e.pointerType === "touch" ? { x: e.clientX, y: e.clientY } : null));
    this.inv.addEventListener("pointerup", (e) => {
      const from = swipe;
      swipe = null;
      if (!from || !this.phone() || !this.extra("gnomeStep") || this.open?.k !== "gnome") return;
      const dx = e.clientX - from.x;
      if (Math.abs(dx) > 48 && Math.abs(dx) > 2 * Math.abs(e.clientY - from.y)) this.nextGnome(dx < 0 ? 1 : -1);
    });
    // The same swipe across a building's panel steps through the buildings.
    let pswipe: { x: number; y: number } | null = null;
    this.panel.addEventListener("pointerdown", (e) => (pswipe = e.pointerType === "touch" ? { x: e.clientX, y: e.clientY } : null));
    this.panel.addEventListener("pointerup", (e) => {
      const from = pswipe;
      pswipe = null;
      if (!from || !this.phone() || !this.extra("gnomeStep") || this.open?.k !== "building") return;
      const dx = e.clientX - from.x;
      if (Math.abs(dx) > 48 && Math.abs(dx) > 2 * Math.abs(e.clientY - from.y)) this.nextBuilding(dx < 0 ? 1 : -1);
    });
    this.inv.style.display = "none";
    // A cutscene's skip (sequencer.tcl's break: the rest at once, only what must be done), as Escape.
    this.skipCut.className = "skipCut";
    this.skipCut.dataset.el = "skipCutscene";
    this.skipCut.title = ctx.tr("Skip the scene");
    void this.url("close").then((u) => (u ? this.skipCut.append(Object.assign(document.createElement("img"), { src: u, alt: "" })) : (this.skipCut.textContent = "✕")));
    this.skipCut.addEventListener("click", (e) => (e.stopPropagation(), this.skipScene()));
    this.storyBox.className = "panel story";
    this.storyBox.dataset.el = "story";
    this.storyBox.style.display = "none";
    this.storyBox.addEventListener("click", () => !this.cut && (this.introTap ? this.introTap() : this.nextLine()));
    this.aside.className = "panel classic big aside";
    this.aside.dataset.el = "packAside";
    this.aside.style.display = "none";
    this.closeSel.className = "tool x closeSel";
    this.closeSel.dataset.el = "closeSelection";
    this.closeSel.title = ctx.tr("Let go of the selection");
    this.closeSel.style.display = "none";
    this.closeSel.append(this.img("close", this.closeSel.title));
    this.closeSel.addEventListener("click", (e) => (e.stopPropagation(), this.letGo()));
    this.dock.append(
      this.button("dig", ctx.tr("Dig: drag over earth to mark it"), () => (this.phone() && (this.tool === "cave" || this.tool === "undig") ? this.pick(null) : this.pick("dig"))),
      this.button("undig", ctx.tr("Take dig marks back"), () => this.pick("undig")),
      this.button("gnomes", ctx.tr("Next gnome"), () => this.nextGnome()),
    );
    this.side.append(
      this.button("quests", ctx.tr("Quests"), () => this.docToggle("questlog"), true),
      // Zoom floats bare, small, as the original's map buttons (2026-11-08 12:17: no bubble, much smaller).
      ...(["zoomIn", "zoomOut"] as const).map((k) => {
        const b = this.button(k, ctx.tr(k === "zoomIn" ? "Zoom in" : "Zoom out"), () => this.zoomBy(k === "zoomIn" ? 1.25 : 0.8), true);
        b.classList.add("bare");
        return b;
      }),
    );
    this.clock = new Clock((f) => ctx.file(f), (k, t) => this.img(k, t), ctx.tr, (c) => ctx.send(c));
    // A phone's small clock opens big over a shade; a tap on the shade closes it (the owner 11-08 17:57).
    this.clockShade.className = "clockShade";
    this.clockShade.dataset.el = "clockShade";
    // Not the same tap's own release (the shade appears under the finger that opened the clock).
    this.clockShade.addEventListener("click", () => performance.now() - this.clockOpened > 400 && this.clockBig(false));
    this.clock.onOpen = () => this.clockBig(true);
    this.pointer.className = "pointer";
    this.pointer.alt = "";
    this.tapMark.className = "tapmark";
    this.tapMark.dataset.el = "tapAgain";
    this.tapMark.style.display = "none";
    // Co-op: the others' selections (their newest only; gone with them).
    this.ctx.peers?.on((from, data) => {
      const sel = Array.isArray(data?.sel) ? (data.sel as unknown[]).filter((x): x is number => typeof x === "number").slice(0, 20) : [];
      const peer = this.peers.get(from) ?? { sel: [], tag: [], view: null, frame: null };
      peer.sel = sel;
      const v = data?.view;
      peer.view = Array.isArray(v) && v.length === 4 && v.every((n) => Number.isFinite(n)) ? (v as [number, number, number, number]) : null;
      if (data) this.peers.set(from, peer);
      else (peer.tag.forEach((t) => t.remove()), peer.frame?.remove(), this.peers.delete(from));
      this.renderRoster();
      this.glow();
    });
    // What another player of the shared colony just did (journal.ts tell), as a line of the newsticker in their colour.
    this.ctx.peers?.did?.((from, line) => {
      if (!this.extra("coopNews")) return;
      const tr = this.ctx.tr;
      this.say(() => `${from}: ${tr(line.body, ...(line.args ?? []).map((a) => tr(a)))}`, { color: PEER_COLOUR, at: line.at !== undefined ? -1 - line.at : null, secs: 120 });
    });
    this.orderMark.className = "pointer";
    this.orderMark.alt = "";
    this.orderMark.dataset.el = "orderMark";
    this.ticker.className = "ticker";
    this.ticker.dataset.el = "newsticker";
    this.tickerRun.className = "run";
    this.tickerHist.className = "hist";
    const more = document.createElement("button");
    more.className = "more";
    more.title = ctx.tr("Earlier messages");
    const arrow = () => void this.url(this.tickerHist.style.display === "block" ? "buttons/LO_Pfeil_up" : "buttons/LO_Pfeil_down").then((u) => u && (more.style.backgroundImage = `url(${u})`));
    arrow();
    more.addEventListener("click", () => {
      // A room with a chat: the arrow opens the conversation instead, the newsticker's lines among the players' words
      // (2026-11-14 "in newsticker on tap you see full history with chat msgs AND newssticker items").
      if (ctx.chat) return ctx.chat.toggle();
      this.tickerHist.style.display = this.tickerHist.style.display === "block" ? "none" : "block";
      arrow();
      this.renderHistory();
    });
    this.ticker.append(this.tickerRun, more, this.tickerHist);
    if (ctx.chat) {
      // The room's chat: one line under the newsticker; a tap on the strip (not on a message) opens the conversation.
      this.ticker.append(ctx.chat.line);
      this.ticker.addEventListener("click", (e) => {
        const t = e.target as HTMLElement;
        if (t === this.ticker || t === this.tickerRun || t === this.tickerRun.firstElementChild) ctx.chat!.toggle();
      });
      // (The other players' doings come from the room's own record: not again from the newsticker.)
      ctx.chat.news(
        () =>
          this.newsHistory
            .filter((n) => n.color !== PEER_COLOUR)
            .reverse()
            .map((n) => ({ text: typeof n.text === "string" ? n.text : n.text(), color: n.color, at: n.when, ...(n.at !== null || n.go ? { go: () => this.follow(n) } : {}) })),
        (tile) => this.goTo(-1 - tile),
      );
    }
    this.hoverLine.className = "hoverline";
    this.hoverLine.dataset.el = "hoverLine";
    this.holdTip.className = "holdtip";
    this.holdTip.dataset.el = "holdTip";
    this.loadTexts();
    this.doc = new DocWindow(
      {
        tr: (text, ...args) => ctx.tr(text, ...args),
        state: () => this.s,
        seat: () => this.seat,
        selected: () => (this.open?.k === "gnome" ? this.open.id : this.selected.size === 1 ? [...this.selected][0] : null),
        pick: (kind, id) => {
          this.scene.centre(id);
          if (kind === "gnome") this.selected = new Set([id]);
          else this.selected.clear();
          this.show({ k: kind, id });
        },
        gui: (path) => this.url(path),
        placed: () => this.relayout(),
        icon: (kind) => icon(kind),
        name: (kind) => this.name(kind),
        quest: (id) => this.questText(id),
        page: (name) => loadDocPage((f) => this.ctx.file(f), name),
        text: (name) => loadTextWin((f) => this.ctx.file(f), name),
        // The installer's own word where it has the language; Polish (which it hasn't) and the rest through tr().
        lmsg: (key) => this.lmsgs.get(key)?.[document.documentElement.lang || "en"] ?? null,
        send: (c) => ctx.send(c),
        help: () => (this.extra("controlsHelp") ? { title: ctx.tr("Controls"), lines: this.controlsHelp() } : null),
      },
      () => this.relayout(),
    );
    this.gameMenuB.className = "gmenuB";
    this.gameMenuB.dataset.el = "gameMenu";
    this.gameMenuB.title = ctx.tr("Main menu");
    this.gameMenuB.setAttribute("aria-label", this.gameMenuB.title);
    void this.url("buttons/LO_Main").then((u) => u && (this.gameMenuB.style.backgroundImage = `url(${u})`));
    this.gameMenuB.addEventListener("click", () => this.gameMenuOpen(this.gameMenu.style.display === "none"));
    this.gameMenu.className = "gmenu";
    this.gameMenu.dataset.el = "gameMenuList";
    this.gameMenu.style.display = "none";
    this.border.className = "frame";
    for (const [c, f] of [["t", "deco/deco_line_r_kachel"], ["b", "deco/deco_line_r_kachel"], ["l", "deco/deco_line_d_kachel"], ["r", "deco/deco_line_d_kachel"], ["kl", "buttons/LO_Halter_links"], ["kr", "buttons/LO_Halter_rechts"]]) {
      const i = document.createElement("i");
      i.className = c;
      void this.url(f).then((u) => u && (i.style.backgroundImage = `url(${u})`));
      this.border.append(i);
    }
    this.minimap.className = "minimap";
    this.minimap.dataset.el = "minimap";
    this.minimap.title = ctx.tr("Map: click to go there");
    this.mapCanvas.width = this.mapCanvas.height = 300;
    this.minimap.append(this.mapCanvas);
    // A phone: the small map opens big on a tap; on the big one a finger drags the view round (the owner 11-08 22:35 "allow
    // dragging over the open minimap"), and a tap without a drag goes there and folds it again.
    let mapDrag: { id: number; moved: boolean; x: number; y: number } | null = null;
    this.minimap.addEventListener("pointerdown", (e) => {
      if (!this.minimap.classList.contains("big")) return;
      e.stopPropagation();
      this.minimap.setPointerCapture(e.pointerId);
      mapDrag = { id: e.pointerId, moved: false, x: e.clientX, y: e.clientY };
      // The map holds still under the finger while it drags (the camera follows the finger over it).
      this.mapFrozen = this.mapCentre();
      this.mapJump(e);
    });
    this.minimap.addEventListener("pointermove", (e) => {
      if (!mapDrag || e.pointerId !== mapDrag.id) return;
      if (Math.hypot(e.clientX - mapDrag.x, e.clientY - mapDrag.y) > 8) mapDrag.moved = true;
      this.mapJump(e, mapDrag.moved);
    });
    this.minimap.addEventListener("pointerup", (e) => {
      if (!mapDrag || e.pointerId !== mapDrag.id) return;
      const moved = mapDrag.moved;
      mapDrag = null;
      this.mapFrozen = null;
      // A tap: there, and the map folds; after a drag it stays open to look further.
      if (!moved && this.phone()) setTimeout(() => this.foldMap(), 0);
    });
    this.minimap.addEventListener("click", (e) => {
      if (this.phone() && !this.minimap.classList.contains("big")) return void (this.minimap.classList.add("big"), this.minimap.classList.remove("small"), (this.mapClose.style.display = ""), this.drawMap(true));
      if (!this.phone()) this.mapJump(e);
    });
    // The big map's own close mark, at its upper right.
    this.mapClose.className = "tool x mapClose";
    this.mapClose.dataset.el = "map-close";
    this.mapClose.title = ctx.tr("Close the map");
    this.mapClose.style.display = "none";
    this.mapClose.append(this.img("close", this.mapClose.title));
    this.mapClose.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.mapClose.addEventListener("click", (e) => (e.stopPropagation(), this.foldMap()));
    this.mapZoom.className = "mapzoom";
    for (const [k, f, title] of [["Map_Zoomin", 1.5, ctx.tr("Map: closer")], ["Map_Zoomout", 1 / 1.5, ctx.tr("Map: further")]] as const) {
      const b = document.createElement("button");
      b.title = title;
      b.dataset.el = k === "Map_Zoomin" ? "map-in" : "map-out";
      void this.url(`buttons/${k}`).then((u) => u && (b.style.backgroundImage = `url(${u})`));
      b.addEventListener("click", () => ((this.mapScale = Math.max(1, Math.min(8, this.mapScale * f))), this.drawMap(true)));
      this.mapZoom.append(b);
    }
    this.tiltMark.className = "tiltmark";
    this.tiltMark.innerHTML = `<svg viewBox="-32 -32 64 64" width="64" height="64"><g fill="#f0e0b0" stroke="#3a2a10" stroke-width="2"><circle r="7"/>${[0, 90, 180, 270].map((a) => `<path transform="rotate(${a})" d="M0 -30 L9 -18 L3 -18 L3 -10 L-3 -10 L-3 -18 L-9 -18 Z"/>`).join("")}</g></svg>`;
    // The frame first: the list's tabs, the stats and the windows draw over it (the owner 18:09: "switches hidden behind hud border").
    this.hud.addEventListener("pointerover", (e) => this.statusOver(e));
    // A finger held on an icon: its status line (holdTip), and the click its lifting makes swallowed; not the
    // browser's own menu for a long press.
    this.hud.addEventListener("pointerdown", (e) => this.hudHold(e), true);
    this.hud.addEventListener("contextmenu", (e) => this.touchDown && e.preventDefault());
    this.hud.addEventListener("pointermove", (e) => Math.hypot(e.clientX - this.holdFrom[0], e.clientY - this.holdFrom[1]) > 10 && clearTimeout(this.holdTimer), true);
    for (const t of ["pointerup", "pointercancel"])
      this.hud.addEventListener(
        t,
        () => {
          clearTimeout(this.holdTimer);
          if (this.swallow) (this.swallow = false), (this.swallowUntil = performance.now() + 600);
        },
        true,
      );
    // (The lifting may not reach the HUD at all: an icon drawn again while held is no longer in the page.)
    this.hud.addEventListener("click", (e) => (this.swallow || performance.now() < this.swallowUntil) && !this.holdTip.contains(e.target as Node) && (e.stopPropagation(), e.preventDefault(), (this.swallow = false), (this.swallowUntil = 0)), true);
    this.hud.addEventListener("pointerout", (e) => {
      if ((e.target as HTMLElement | null)?.closest("[data-status], button[title]")) this.hoverLine.style.display = "none";
    });
    this.pointer3d = new Pointer3d((f) => ctx.file(f));
    this.hud.append(this.pointer3d.el, this.border, this.stock, this.panel, this.roster, this.info, this.inv, this.closeSel, this.aside, this.caveRow, this.dock, this.side, this.clock.el, this.storyBox, this.pointer, this.orderMark, this.tapMark, this.tiltMark, this.ticker, this.hoverLine, this.minimap, this.mapClose, this.mapZoom, this.clockShade, this.holdTip, this.skipCut, this.gameMenuB, this.gameMenu);
    // The original's hand as the pointer over the map.
    void this.url("Hand").then((u) => u && hand(u).then((c) => c && (this.canvas.style.cursor = c)));
    // The movie bars over the picture, under the fade, the credits and the HUD (CDisplay::Draw draws them before
    // FadeRect; the scroller and the lines are the GUI's, after).
    this.bars.className = "bars";
    this.bars.dataset.el = "movieBars";
    this.bars.append(document.createElement("i"), document.createElement("i"));
    this.root.append(this.canvas, this.bars, this.hud, this.doc.el, this.loading.el);
    // For the probes (tools/probes, "?agent=1"): the view itself, to read what the scene plays.
    if (new URLSearchParams(location.search).has("agent") || navigator.webdriver) (window as unknown as { __dg?: unknown }).__dg = this;
    host.append(this.root);
    this.canvas.addEventListener("pointerdown", this.onDown);
    this.canvas.addEventListener("pointermove", this.onMove);
    this.canvas.addEventListener("pointerup", this.onUp);
    this.canvas.addEventListener("pointercancel", (e) => (this.fingerUp(e), (this.drag = null), (this.camDrag = null), this.showTilt(null), this.scene.showBrush(null)));
    this.canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    // Off the map (onto the HUD): no pointer drawn there, not even when Alt is pressed over the inventory (the owner 11-15).
    this.canvas.addEventListener("pointerleave", () => ((this.lastMove = null), this.hover(null)));
    this.canvas.addEventListener("wheel", (e) => (e.preventDefault(), this.zoomBy(e.deltaY < 0 ? 1.1 : 0.9)), { passive: false });
    // On the HUD: the original's plain hand at the mouse (the engine draws its one pointer over everything), with the
    // click's clip while a button is down; the page's own cursor only where the model isn't (a scene, the help pages).
    const overHud = (e: PointerEvent) => {
      const on = e.pointerType === "mouse" && this.pointer3d.ready && !this.root.classList.contains("cut") && e.target !== this.canvas && this.hud.contains(e.target as Node);
      this.root.classList.toggle("hand", this.pointer3d.ready);
      if (e.target === this.canvas) return;
      if (!on) return this.pointer3d.set(null);
      const r = this.root.getBoundingClientRect();
      const k = this.root.clientWidth / (r.width || 1);
      this.pointer3d.set(e.buttons & 1 ? POINTER.click : POINTER.select, (e.clientX - r.left) * k, (e.clientY - r.top) * k, this.root.clientWidth);
    };
    this.root.addEventListener("pointermove", overHud);
    this.root.addEventListener("pointerdown", overHud);
    this.root.addEventListener("pointerup", overHud);
    this.root.addEventListener("pointerleave", () => this.pointer3d.set(null));

    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keydown", this.onAlt);
    window.addEventListener("pointermove", this.onEdge);
    document.addEventListener("mouseleave", this.onEdge);
    window.addEventListener("keyup", this.onAlt);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", () => ((this.alt = false), (this.ctrl = false), this.held.clear()));
    this.resize.observe(this.root);
    this.relayout();
    const loop = () => {
      this.frame = requestAnimationFrame(loop);
      // (A note being given holds the picture: freeze.)
      // Up once the game is drawn, and a new game's opening has its files (else the camp showed before the clan came).
      if (this.loading.open && this.loaded && !this.scene.building && !this.cutLoading && !(this.openVeil && !this.cut)) this.loading.done();
      this.keepDropping();
      this.pointerNow();
      const now = performance.now();
      const dt = Math.min(0.25, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      if (this.loaded && !this.frozen) this.cutTick(), this.credits?.frame(dt), this.intro.frame(dt), this.panByKeys(), this.pointer3d.frame(), this.scene.frame(), this.drawOrder(), this.drawMap(), this.drawChats(), this.sound.tick(this.scene.soundThings(), this.scene.listener());
    };
    loop();
  }

  // ---- icons -------------------------------------------------------------------------------------------------

  /** An original icon as a URL (a blob of the owner's file), or null without the files. */
  private url(name: string): Promise<string | null> {
    let u = this.urls.get(name);
    if (!u) {
      u = this.ctx
        .file(`gui/${name}.png`)
        .then((b) => (b ? URL.createObjectURL(new Blob([b as BlobPart], { type: "image/png" })) : null))
        .catch(() => null);
      this.urls.set(name, u);
    }
    return u;
  }

  /** An <img> of the thing's icon; until (or without) the file, its first letters. */
  private img(key: string, title: string): HTMLElement {
    const span = document.createElement("span");
    span.textContent = title.slice(0, 2);
    void this.url(icon(key)).then((u) => {
      if (!u) return;
      const im = new Image();
      im.src = u;
      im.alt = title;
      im.dataset.icon = key;
      span.replaceWith(im);
    });
    return span;
  }

  private button(id: string, title: string, onClick: () => void, small = false): HTMLButtonElement {
    const b = document.createElement("button");
    b.className = small ? "btn small" : "btn";
    b.dataset.el = id;
    b.title = title;
    b.setAttribute("aria-label", title);
    b.append(this.img(id, title));
    b.addEventListener("click", onClick);
    return b;
  }

  private tile(id: string, key: string, title: string, onClick: () => void, badge = "", cls = ""): HTMLButtonElement {
    const b = document.createElement("button");
    b.className = `tool ${cls}`;
    b.dataset.el = id;
    b.title = title;
    b.setAttribute("aria-label", title);
    b.append(this.img(key, title));
    if (badge) b.append(Object.assign(document.createElement("b"), { textContent: badge }));
    b.addEventListener("click", onClick);
    return b;
  }

  /** A switch's tile: the icon with its state light (green on, red off) over it. */
  private switchTile(id: string, key: string, title: string, on: boolean, onClick: () => void, cls = ""): HTMLButtonElement {
    const t = this.tile(id, key, title, onClick, "", [on ? "on" : "", cls].join(" "));
    t.append(this.img(on ? "switchOn" : "switchOff", ""));
    return t;
  }

  private name(kind: string): string {
    this.loadTexts();
    return this.ctx.tr(NAMES[kind] ?? NAMES[dishOf(kind)] ?? kind);
  }

  // ---- tools -------------------------------------------------------------------------------------------------

  private pick(t: Tool) {
    this.tool = this.tool === t ? null : t;
    if (this.tool !== "unpack") (this.placing = null), (this.ghostAt = null), this.scene.showGhost(null);
    if (this.tool === "dig" || this.tool === "undig" || this.tool === "cave") this.close();
    this.caveAt = null;
    this.plan = null;
    this.stroke = null;
    this.waitAt = null;
    this.scene.showBrush(null);
    this.mark();
  }

  /** A phone's mining tools opened (the tunnel brush in hand at once) or shut (any dig tool let go). */
  private mineOpen = false;
  /** The dig tools the seat had when the dig menu was last drawn (digEnabled). */
  private digKey = "";
  private mineTools(open: boolean) {
    this.mineOpen = open;
    if (open ? this.tool !== "dig" : this.tool === "dig" || this.tool === "undig" || this.tool === "cave") this.pick(open ? "dig" : this.tool);
    else this.mark();
  }

  /** Out of whatever tool is held: the free hand (a phone goes back to it after every confirmed plan). */
  private free() {
    if (this.tool) this.pick(this.tool);
  }

  private pickCave(k: number) {
    // The same cave again lets the whole dig planning go, not back to the tunnel brush (2026-11-11 23:25).
    if (this.tool === "cave" && this.caveSize === k) return this.free();
    this.caveSize = k;
    this.tool = null;
    this.pick("cave");
  }

  /** The cave's stamp under a point (`ok`: every tile can be dug), shown as the brush; its mouth's tile. */
  private caveStamp(fx: number, fy: number): [number, number] | null {
    const s = this.s;
    const at = s && this.scene.tileAt(fx, fy);
    if (!s || !at) return this.scene.showBrush(null), null;
    // The stamp snaps as the original's anchor does: two tiles across, the tunnel lattice's rows down (caveCol, caveRow).
    const t: [number, number] = [caveCol(s, at[0]), caveRow(s, at[1])];
    const tiles = caveTiles(s, this.caveSize, t[0], t[1]);
    if (!tiles) return this.scene.showBrush(null), null;
    let ok = true;
    try {
      rules.validate(s, this.seat, { c: "cave", size: this.caveSize, x: t[0], y: t[1] });
    } catch {
      ok = false;
    }
    // What can't be: only the cells that fail the original's test show red (its failure mask feeds the ghost,
    // BOTTOM_MENU_RE §3); with none of them to show (open ground isn't drawn), the whole.
    const bad = new Set(ok ? [] : (caveFaults(s, this.seat, this.caveSize, t[0], t[1]) ?? []).filter((i) => s.tiles[i] !== TILE.OPEN));
    this.waitAt = this.byFinger && ok ? [t[0], t[1] - 2] : null;
    this.scene.showBrush(tiles.filter((i) => s.tiles[i] !== TILE.OPEN).map((i) => ({ x: i % s.w, y: Math.floor(i / s.w), ok: ok || (bad.size > 0 && !bad.has(i)), erase: false })), false, this.byFinger && ok);
    return t;
  }

  /** The unpack icon (Tutorial 1271b-c): the box's green shadow follows the pointer until it is put down. */
  private unpack(item: number, kind: BuildingKind, gnome?: number) {
    this.placing = { item, kind, gnome };
    this.tool = "unpack";
    this.close();
    this.mark();
    this.ctx.toast(this.ctx.tr("Tap where the %1 should stand.", this.name(kind)));
  }

  /**
   * The inventory (ViWinInventory): a tap picks one of its things, more taps add more; the next tap on the ground puts
   * them there side by side (putdown with a position). A box alone is set up there when it can stand there
   * (evt_task_buildup), else put down, and its shadow shows which (init/eventgen.tcl: asprod, else putdown).
   */
  private invTapped: { id: number; t: number } | null = null;
  private invPick(g: Gnome, id: number) {
    // The same thing twice in a row, quickly: down at its feet (the manual, en-13: "double-click drops it at the
    // gnome's feet").
    const now = performance.now();
    const twice = this.invTapped?.id === id && now - this.invTapped.t < 450;
    this.invTapped = twice ? null : { id, t: now };
    const s = this.s;
    if (twice && s) {
      this.ctx.send({ c: "drop", gnome: g.id, items: [id], x: g.at % s.w, y: Math.floor(g.at / s.w) });
      this.pick(null);
      this.panelKey = "";
      return;
    }
    const was = this.placing?.gnome === g.id && this.placing.drop ? this.placing.drop : [];
    const drop = was.includes(id) ? was.filter((x) => x !== id) : [...was, id];
    this.ghostAt = null;
    this.scene.showGhost(null);
    if (!drop.length) {
      this.placing = null;
      this.tool = null;
    } else {
      const one = drop.length === 1 ? g.inv.find((h) => h.id === drop[0]) : undefined;
      this.placing = { gnome: g.id, drop, ...(one?.kind === "Kiste" && one.holds ? { item: one.id, kind: one.holds } : {}) };
      this.tool = "unpack";
      if (was.length === 0 && this.noAlt()) this.ctx.toast(this.ctx.tr("Tap where %1 should put it down, or tap it twice to drop it here.", g.name));
    }
    this.panelKey = "";
    this.renderPanel();
    this.mark();
  }

  private mark() {
    // The dock's tools; the panel's own tiles (the inventory's picked things) keep their own marks.
    for (const b of this.dock.querySelectorAll<HTMLButtonElement>("button")) if (!this.panel.contains(b) && !this.inv.contains(b)) b.classList.toggle("on", b.dataset.el === this.tool || (b.dataset.el === "dig" && this.tool === "cave"));
    // The dig tools the seat has (state.ts digEnabled: the original's digenable0..4, the tunnel and the four caves, by
    // the best gnome's stone experience or the Introduction's scripts): each button shown only while its tool is, the
    // eraser while any is (Diggles.exe the engine); a tool taken away is let go of (the engine resets the brush).
    const s = this.s;
    const can = s ? digEnabled(s, this.seat) : [true, true, false, false, false];
    const any = can.some(Boolean);
    if ((this.tool === "dig" && !can[0]) || (this.tool === "cave" && !can[1 + this.caveSize]) || (this.tool === "undig" && !any)) return this.pick(this.tool);
    if (!any) this.mineOpen = false;
    const phone = this.phone();
    const flat = this.classicHud();
    // The desktop's bottom window (BOTTOM_MENU_RE §1): one gnome selected shows its inventory instead of the dig menu.
    // A building's window takes the same place (PRODUCTION_PANEL_RE: the bottom building panel).
    // A phone the same (2026-11-11 21:18: no big dig and gnome buttons, they are not the original's): the dig menu
    // whenever nothing is selected.
    const invUp = (flat || phone) && (this.inv.style.display !== "none" || this.panel.style.display !== "none");
    this.caveRow.style.display = invUp || this.placing ? "none" : flat || phone || this.tool === "dig" || this.tool === "cave" ? "" : "none";
    this.closeSel.style.display = phone && invUp && !this.cut ? "" : "none";
    this.aside.style.display = phone && this.panel.style.display !== "none" && this.open?.k === "building" && this.aside.childElementCount && !this.cut ? "" : "none";
    // On the desktop a tool the seat hasn't leaves its slot empty, so the others stay where they are (the original's
    // buttons stand at fixed places: BOTTOM_MENU_RE §2, the engine); a phone's row closes up.
    this.caveRow.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
      const el = b.dataset.el ?? "";
      if (el === "mine" || el === "mineShut") {
        b.style.display = phone && any && this.mineOpen === (el === "mineShut") ? "" : "none";
        return;
      }
      if (el === "tunnel" || el === "eraser") {
        const has = el === "tunnel" ? can[0] : any;
        b.style.display = (phone && this.mineOpen && has) || flat ? "" : "none";
        b.style.visibility = has ? "" : "hidden";
        b.classList.toggle("on", this.tool === (el === "tunnel" ? "dig" : "undig"));
        return;
      }
      if (el === "frameSel") {
        b.style.display = phone && !this.mineOpen ? "" : "none";
        b.classList.toggle("on", this.tool === "frame");
        return;
      }
      const k = Number(el.slice(4));
      b.style.display = flat || (can[1 + k] && (!phone || this.mineOpen)) ? "" : "none";
      b.style.visibility = can[1 + k] ? "" : "hidden";
      b.classList.toggle("on", this.tool === "cave" && this.caveSize === k);
    });
    // The dock's dig buttons (a tablet held in one hand) by the same rule.
    for (const [el, has] of [["dig", any], ["undig", any]] as const) {
      const b = this.dock.querySelector<HTMLElement>(`[data-el="${el}"]`);
      if (b) b.style.visibility = has ? "" : "hidden";
    }
    // The one dig button stands lit while any dig tool is (a phone has no eraser of its own in the dock).
    this.dock.querySelector('[data-el="dig"]')?.classList.toggle("on", this.tool === "dig" || this.tool === "cave" || (phone && this.tool === "undig"));
  }

  /** The production slots the lessons or the tournament hold back (intro.ts `noSlot`: prodslot_override disable), by
   * prodslot_override's numbers (intro.ts slotOf; 31 the pack icon). */
  private heldSlots(s: State | null): number[] {
    const t = s?.intro;
    return t && (t.stage === "lessons" || t.stage === "tournament") ? t.noSlot : [];
  }

  /** A held slot's icon as the original draws it (the engine: a slot whose prodslot_override is `disable` gets the
   * Crossout overlay and its button's disabled state): the cross over it; a tap still says why (intro.ts introHeld). */
  private crossed(tile: HTMLButtonElement, held: boolean): HTMLButtonElement {
    if (held) tile.append(this.img("crossout", ""));
    return tile;
  }

  /** The desktop's HUD as the original's: nothing on screen the original hasn't but ☰ and Feedback (2026-11-08
   * 16:56); the dig menu one flat row of 40 px icons at x 195 (BOTTOM_MENU_RE §2: tunnel, the caves allowed, delete). */
  private classicHud(): boolean {
    return !this.phone() && !this.ctx.layout().hand;
  }

  /** The original's finder (the list and stats at the top right): the desktop's at its size, a phone's the same pieces
   * half as big again (FINDER_ZOOM) for a thumb and its eyes (the owner 11-15: "shared component ... why isn't it dry"). */
  private origHud(): boolean {
    return this.classicHud() || this.phone();
  }

  /**
   * No Alt key at hand: the last press was a finger's, or the layout is a phone's. Only then does the view offer the
   * original's modifier clicks as icons of their own (the inventory's eat and look icons); with a mouse they are
   * Alt-clicks, as in the original (the owner 11-15: "original doesn't do it. only clicks with modifier").
   */
  private noAlt(): boolean {
    return this.lastFinger || this.phone();
  }

  /** A phone's minimal HUD (upright or sideways). */
  private phone(): boolean {
    const k = this.ctx.layout().kind;
    return k === "phone" || k === "upright";
  }

  private zoomBy(f: number) {
    // A cutscene holds the camera.
    if (this.cut) return;
    const look = this.scene.look;
    look.dist = Math.max(JungleScene.ZOOM.min, Math.min(JungleScene.ZOOM.max, look.dist / f));
  }

  private gnomeIndex = -1;
  /** The next gnome of the list (or `by` -1, the one before), selected and the view brought to it (the original's F8). */
  private nextGnome(by = 1) {
    const s = this.s;
    if (!s) return;
    const mine = s.gnomes.filter((g) => g.owner === this.seat);
    if (!mine.length) return;
    // From the one selected now, wherever it was picked (the list, the map), else from the last stepped to.
    const now = this.selected.size === 1 ? mine.findIndex((g) => this.selected.has(g.id)) : -1;
    const from = now >= 0 ? now : this.gnomeIndex;
    this.gnomeIndex = (((from + by) % mine.length) + mine.length) % mine.length;
    const g = mine[this.gnomeIndex];
    this.scene.centre(g.id);
    this.show({ k: "gnome", id: g.id });
  }

  /** The building before or after the open one, in the list's order (the buildings' tab: one's own, seen), opened and the
   * view brought to it: the gnomes' arrows for buildings (2026-11-17 11:40 "same ergonomics for buildings"). */
  private nextBuilding(by = 1) {
    const s = this.s;
    const o = this.open;
    if (!s || o?.k !== "building") return;
    const list = s.buildings.filter((b) => b.owner === this.seat && explored(s, this.seat, b.y * s.w + b.x));
    if (!list.length) return;
    const now = list.findIndex((b) => b.id === o.id);
    const b = list[(((now < 0 ? 0 : now + by) % list.length) + list.length) % list.length];
    this.selected.clear();
    this.show({ k: "building", id: b.id });
    this.scene.centre(b.id);
  }

  /** A phone's arrow (the original's LO_Pfeil, turned) that steps through gnomes or buildings (settings gnomeStep). */
  private stepButton(by: -1 | 1, what: "gnome" | "building", go: () => void): HTMLButtonElement {
    const b = document.createElement("button");
    b.className = `gstep ${by < 0 ? "prev" : "next"}`;
    b.dataset.el = what + (by < 0 ? "Prev" : "Next");
    b.title = what === "gnome" ? (by < 0 ? this.ctx.tr("Previous gnome") : this.ctx.tr("Next gnome")) : by < 0 ? this.ctx.tr("Previous building") : this.ctx.tr("Next building");
    b.setAttribute("aria-label", b.title);
    void this.url("buttons/LO_Pfeil_up").then((u) => u && (b.style.backgroundImage = `url(${u})`));
    b.addEventListener("click", (e) => (e.stopPropagation(), go()));
    return b;
  }

  /** An interface addition beyond the original switched on (settings EXTRAS); on when the platform doesn't say. */
  private extra(key: string): boolean {
    return this.ctx.extra?.(key) ?? true;
  }

  private get seat() {
    return Math.max(0, this.ctx.seat);
  }

  // ---- the story ---------------------------------------------------------------------------------------------------

  /** Tells a sequence of the story (after the one being told); nothing without the owner's files. */
  /** A told scene's lines on their way (one scene at a time: the next waits its turn, see cutscene). */
  private tellLoading = false;
  private tell(name: string, female = false) {
    if (this.telling || this.tellLoading) return void this.storyQueue.push({ name, female });
    this.tellLoading = true;
    void loadSequence((f) => this.ctx.file(f), name, sceneWorld(name), female).catch(() => null).then((seq) => {
      this.tellLoading = false;
      // (Nothing of it to tell: over here, so the game it holds from its start runs on.)
      if (!seq || !this.sceneOn(name)) return this.sceneOver(name), this.tellNext();
      const url = seq.audio && !this.ctx.muted() ? URL.createObjectURL(new Blob([seq.audio as BlobPart], { type: "audio/mpeg" })) : null;
      const audio = url ? new Audio(url) : null;
      this.telling = { seq, i: -1, audio, url, timer: 0 };
      audio?.addEventListener("timeupdate", () => {
        const l = this.telling?.seq.lines[this.telling.i];
        if (l?.end != null && audio.currentTime >= l.end) this.nextLine();
      });
      this.nextLine();
    });
  }

  private tellNext() {
    const n = this.storyQueue.shift();
    if (n) this.tell(n.name, n.female);
    else if (this.cutQueue.length && !this.cut && !this.cutLoading) this.cutNext();
  }

  /** The next line (a tap on the box, the line's take ending, or its reading time up); after the last, done. */
  private nextLine() {
    const t = this.telling;
    if (!t) return;
    clearTimeout(t.timer);
    t.audio?.pause();
    t.i++;
    const l = t.seq.lines[t.i];
    if (!l) return this.endStory();
    this.showLine(l);
    // Each way on (the take's end, a timer) moves on from this line only.
    const at = t.i;
    const on = () => this.telling === t && t.i === at && this.nextLine();
    const read = Math.max(2500, l.text.join(" ").split(/\s+/).length * 380);
    if (t.audio && l.start != null && l.end != null) {
      t.audio.currentTime = l.start;
      // Without a gesture the browser may refuse to play: the words still come, on a reading clock.
      t.audio.play().catch(() => {
        clearTimeout(t.timer);
        t.timer = window.setTimeout(on, read);
      });
      t.timer = window.setTimeout(on, (l.end - l.start) * 1000 + 1500);
    } else t.timer = window.setTimeout(on, read);
  }

  private showLine(l: Line, colour?: string) {
    const tr = this.ctx.tr;
    const who = document.createElement("div");
    who.className = "who";
    // The speaker's own picture: a man's or a woman's (2026-11-12).
    if (l.speaker === "gnome") who.append(this.img(l.female ? "gnomeWoman" : "gnomes", tr("A gnome")));
    else if (l.speaker === "other" && (l.model || l.key)) {
      // Another of the scene's people (Fenris in his hall, a troll at his table, Odin): its own model's picture, as
      // the elf's (before, every one of them showed the Peacers' hat). Fenris's figures go by his name (Fenris_001).
      // One of the story's people drawn as a gnome (the tournament's king): the actor itself, in its robe and crown.
      const cls = l.cls ?? "";
      const name = this.name(NAMES[cls] ? cls : cls.replace(/_\d+$/, ""));
      void (l.key ? this.scene.portraitOf(l.key) : this.scene.portrait(l.model!)).then((u) => {
        if (!u) return;
        const im = new Image();
        im.src = u;
        im.alt = name;
        who.replaceChildren(im);
      });
    } else if (l.speaker === "other" && l.race !== undefined) {
      // A clan's gnome: its clan's cap (the class icons Muetze_Peacer, _Knockers, _Brains, _DMauls); until 2026-12-03
      // every one showed the Peacers' (the voodoo clan's), the tournament's Knockers and Brains too.
      const clan = CLAN_PICTURES[l.race] ?? CLAN_PICTURES[1];
      who.append(this.img(clan[0], tr(clan[1])));
    } else if (l.speaker === "other") {
      // Nobody to picture (a narrator, Offtext; a thing without a model): the words alone. Until 2026-12-03 the Peacers'
      // cap stood beside them.
      who.style.display = "none";
    }
    else {
      // The elf: her own model's picture (the original has none of her to draw), her name till it is there.
      who.textContent = tr("Elf");
      void this.scene.portrait("elfe.glb").then((u) => {
        if (!u) return;
        const im = new Image();
        im.src = u;
        im.alt = tr("Elf");
        who.replaceChildren(im);
      });
    }
    const say = document.createElement("div");
    say.className = "say";
    // The original's own words, in the installer's language.
    // (Its line breaks are for the original's box: ours wraps the words to its own width.)
    say.textContent = l.text.join(" ");
    // The speaker's colour (add_actor: ours green, the others paler; the elf pink).
    if (colour) say.style.color = colour;
    const x = document.createElement("button");
    x.className = "tool x";
    x.dataset.el = "storyClose";
    x.title = tr("Skip the scene");
    x.append(this.img("close", x.title));
    x.addEventListener("click", (e) => (e.stopPropagation(), this.introTap && !this.cut ? this.introTap() : this.skipScene()));
    this.storyBox.replaceChildren(who, say, x);
    this.storyBox.style.display = "";
    if (this.cut) this.placeCutLines();
  }

  /**
   * A scene's lines as a film's: in the black of the lower movie bar, just under the picture; where that bar is too low
   * for them (a short window, a sideways phone), they rise over the picture's foot, as the original's own subtitles
   * stood there (ViWinSpeechText: their top at 0.78 of the screen's height, the bar's at 0.87).
   */
  private placeCutLines() {
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    // Across the width between the page's edges, clear of a sideways phone's navigation bar (its right-hand 72 px).
    const { safe } = this.ctx.layout();
    const across = w - safe.left - safe.right;
    Object.assign(this.storyBox.style, { left: `${Math.round(safe.left + across / 2)}px`, width: `min(760px, ${across - 24}px)` });
    const foot = this.sceneBox.top + this.sceneBox.h * (1 - MOVIE_BAR);
    const lowest = h - safe.bottom - 6 - this.storyBox.offsetHeight;
    Object.assign(this.storyBox.style, { top: `${Math.round(Math.min(foot + 12, lowest))}px`, bottom: "" });
  }

  /** The story scene on screen: a cutscene's name, or a told sequence's. */
  private sceneName(): string | null {
    return this.cut?.name ?? this.telling?.seq.name ?? null;
  }

  /**
   * Skips the scene on screen (Escape, the close button). A scene is the game's (State.scenes), so the dismissal is a
   * command: it ends for everyone of a shared colony (2026-11-13 18:27 "as soon as one of us dismisses, it's
   * dismissed for both", 18:50 "what kind of game state is that"), and the event of it comes back here with `told` off.
   */
  private sceneN = new Map<string, number>();
  /** The scenes this screen has taken up (`<n> <seq>`): played, playing, waiting their turn or skipped. */
  private sceneTaken = new Set<string>();
  /**
   * What is on show is the game's (State.scenes), and the screen follows it whatever brought the state. A state put in
   * place whole carries no events of the scenes that began or ended before it (a page loaded mid-scene, a probe's
   * staged moment: app.resume), so here the scene on screen or waiting its turn that the game no longer has ends, and
   * one it has that this screen never took up plays from its start. Until 2026-12-03 only a page's first state was
   * read for them (2026-11-16 18:14: "after reload during cutscene ... two stuck diggles"): a moment resumed later
   * kept the old film on screen over a game that ran on under it, and never played the scene it had on.
   */
  private followScenes(state: State) {
    const on = (state.scenes?.on ?? []).filter((sc) => sc.seat === this.seat);
    const gone = (name: string) => {
      const n = this.sceneN.get(name);
      return n !== undefined && this.sceneTaken.has(`${n} ${name}`) && !on.some((x) => x.n === n && x.seq === name);
    };
    this.cutQueue = this.cutQueue.filter((q) => !gone(q.name));
    const now = this.sceneName();
    if (now && gone(now)) this.skipScene(false);
    for (const sc of on) {
      if (this.sceneTaken.has(`${sc.n} ${sc.seq}`)) continue;
      this.sceneTaken.add(`${sc.n} ${sc.seq}`);
      this.sceneN.set(sc.seq, sc.n);
      // (One staged before the scene kept who and where: played round the first of our gnomes.)
      const gnome = sc.gnome ?? (sc.tile === undefined ? state.gnomes.find((g) => g.owner === this.seat)?.id : undefined) ?? null;
      if (sc.tile !== undefined && sc.dx !== undefined) this.sceneDx.set(sc.tile, sc.dx);
      this.cutscene(sc.seq, gnome, !!state.gnomes.find((g) => g.id === gnome)?.female, sc.tile ?? null, sc.cast);
    }
  }
  private sceneOn(name: string): boolean {
    const n = this.sceneN.get(name);
    return n === undefined || !!this.s?.scenes?.on.some((x) => x.n === n);
  }
  /** Tells the game a scene is over here (once): dismissed, or with `wait` played to its end; with what it left on the
   * things that outlive it, for the game to keep (jungle3d sceneLeft, rules scenemarks.ts). */
  private sceneTold = new Set<number>();
  private sceneOver(name: string, wait = false, marks?: Record<string, SceneMark>) {
    const n = this.sceneN.get(name);
    if (n === undefined || this.sceneTold.has(n) || !this.sceneOn(name)) return;
    this.sceneTold.add(n);
    this.ctx.send({ c: "sceneEnd", n, ...(wait ? { wait } : {}), ...(marks && Object.keys(marks).length ? { marks } : {}) });
  }
  private skipScene(tell = true) {
    const name = this.sceneName();
    if (!name) return;
    if (this.cut) {
      // The rest of it at once (the `+` lines), then its end, which tells the game with what it left (cutTick): told
      // before, the things it leaves were not yet set.
      this.cut.skipped = true;
      this.cut.seq.skip();
      this.cutTick();
      return;
    }
    if (tell) this.sceneOver(name);
    this.endStory();
  }

  private endStory() {
    const t = this.telling;
    if (!t) return;
    clearTimeout(t.timer);
    t.audio?.pause();
    if (t.url) URL.revokeObjectURL(t.url);
    this.telling = null;
    // (A scene told in lines, its cutscene's files not there: held from the start like any, over here at its end.)
    this.sceneOver(t.seq.name, !!this.ctx.peers);
    this.storyBox.style.display = "none";
    this.tellNext();
  }

  // ---- cutscenes (view/cutscene.ts: the original's sequencer over the scene's script) ----------------------------

  /** The cutscene playing: its sequencer, its words and voice, the time of its last frame. */
  private skipCut = document.createElement("button");
  private gameMenuB = document.createElement("button");
  private gameMenu = document.createElement("div");
  /** Where the camera was before the cutscene (shut_sequencer: set_view $viewpos), put back at its end. */
  private cutView: { x: number; y: number; dist: number; yaw: number; pitch: number } | null = null;
  private cut: { name: string; seq: Sequencer; texts: Map<string, string>; marks: Map<string, [number, number]>; male: Map<string, [number, number]>; female: Map<string, [number, number]>; audio: HTMLAudioElement | null; url: string | null; last: number; lineTimer: number; alive: number; skipped?: boolean } | null = null;
  private openVeil = false;
  private cutQueue: { name: string; gnome: number | null; female: boolean; at: number | null; cast?: number[] }[] = [];
  /** Where in its tile a scene's trigger stands (the story event's `dx`), by tile. */
  private sceneDx = new Map<number, number>();
  private fadeEl: HTMLDivElement | null = null;
  /** The engine's movie bars (MOVIE_BAR), over the picture while a scene plays. */
  private bars = document.createElement("div");
  /** Where the picture stands on the page (relayout): all of it, or a scene's 4:3 across an upright screen. */
  private sceneBox = { top: 0, h: 0 };
  /** The engine's credits over the picture (`scroller start`), made at the first. */
  private credits: Scroller | null = null;

  /**
   * A story sequence as the original plays it: its script through the sequencer (the camera, the actors, the elf, the
   * words and voices); without its script, its lines over the game (tell). The opening (urw_3) in every new game, as the
   * original (the owner 11-10: in the vertical slice; it played only once per browser before, so a restarted game never
   * showed it); Escape or the close button skips the rest.
   */
  private cutLoading = false;
  private cutscene(name: string, gnome: number | null, female: boolean, at: number | null, preset?: number[]) {
    // One scene at a time, from the moment its files are asked for: two loading together (the end's extro_470 and
    // unq_ende, 2026-12-02) put the second over the first, which then never ended here and held the game its 240 s.
    if (this.cut || this.telling || this.cutLoading || this.tellLoading) return void this.cutQueue.push({ name, gnome, female, at, cast: preset });
    // The opening starts with nobody there: the gnomes come walking in from the side (2026-11-11 23:17), so they
    // are hidden from the game's first picture, not only once the script is read.
    if (name === "urw_3") this.scene.castVeil(true, this.s);
    this.scene.castKeep();
    // (While its files load the scene is on its way: the opening's veil is not lifted under it, however long a slow
    // phone or connection takes.)
    this.cutLoading = true;
    // And the game stands still from now, as the original's sequencer_activate parks everyone at once: a slow phone
    // loading the files let the game run on under the scene (the Introduction's lessons began under the elf's
    // crash-in, 2026-12-03). Played from its start, it is said again (its full time).
    const n0 = this.sceneN.get(name);
    if (n0 !== undefined && this.sceneOn(name)) (this.ctx.calm?.(), this.ctx.send({ c: "scene", n: n0 }));
    // (A file that fails to come is a scene without its script: its lines over the game, never a queue stuck on it.)
    // (And its first actor's model where no game has it from the start: Fenris in his halls.)
    // (And the stage itself: the scene's level and what stands in it, which come with the first state. A scene that
    // starts with the game, or on a page loaded while it was on show, took its actors before they were there: Fenris's
    // interlude began with his chair as its first actor, and everything after one number off.)
    const stage = this.sceneLoad ?? Promise.resolve();
    const cast = stage.then(() => (STARTED_BY[name] ? this.scene.castModel(STARTED_BY[name]) : undefined)).catch(() => undefined);
    void Promise.all([loadCutscene((f) => this.loading.track(this.ctx.file(f)), name, sceneWorld(name), female).catch(() => null), cast])
      .then(([files]) => (files ? this.castModels(files.script).then(() => files) : null))
      .then((files) => {
      this.cutLoading = false;
      const s = this.s;
      if (!files || !s) return this.scene.castVeil(false), this.tell(name, female);
      const url = files.audio && !this.ctx.muted() ? URL.createObjectURL(new Blob([files.audio as BlobPart], { type: "audio/mpeg" })) : null;
      const audio = url ? new Audio(url) : null;
      const g = gnome !== null ? s.gnomes.find((x) => x.id === gnome) : undefined;
      const tile = at ?? g?.at ?? null;
      // At the trigger's own depth where the template gave one (the riddle's overlook stands at 13.1, the front: at our
      // old 10.8 its gnome looked down from inside the back wall, 2026-11-14T13-25-17-974Z).
      const tz = (tile !== null && s.story.triggers.find((t) => t.at === tile && t.z !== undefined)?.z) || 10.8;
      // And where in its tile the template has it: from the tile's middle the opening stood a third of a tile left of
      // the rules' own places (rules.ts openingEnd), its two at the shaft short of the edge (2026-11-22 "standing
      // further away from the edge than the original").
      const tdx = (at !== null && this.sceneDx.get(at)) || 0.5;
      const trigger: Vec = tile !== null ? [(tile % s.w) + tdx, surface(s, tile), tz] : [0, 0, 10.8];
      // Who set the trigger off is the scene's first actor (sequencer.tcl sequencer_activate: trigger get_actuators):
      // a gnome, but the freed gatekeeper herself at her cell (Trigger_urw_unq_troll_005_Befreien's target class).
      const starter = STARTED_BY[name] ? this.scene.castFind(s, STARTED_BY[name], trigger, 20, 1)[0]?.key : undefined;
      // Its actors set before it, in their order (sequencer.tcl preset_actors: the tournament's four judged, or every
      // gnome of the owner its trigger names in range, nearest first: trigger get_actuators), else the one who set it off.
      const first = preset?.length ? preset.map((id) => `g${id}`) : (starter ?? (g ? `g${g.id}` : null));
      const seq = new Sequencer(name === "urw_3" ? this.openingPace(files.script) : files.script, this.cutHost(trigger), first);
      seq.anims = files.anims;
      seq.clipFaces = files.clipFaces;
      seq.female = (key) => !!s.gnomes.find((x) => `g${x.id}` === key)?.female;
      // The opening's two at the shaft (actors 3 and 4) say its only gnome lines (003a-c): a woman and a man, so both
      // voices are heard (2026-11-13 23:46: "should always be male and female"). The original's start clan stood
      // in a fixed order; ours is found by distance, so the pair is chosen here, the others keeping their order.
      if (name === "urw_3")
        seq.recast = (cast) => {
          if (cast.length < 5) return cast;
          const fem = (k: string) => seq.female(k);
          const rest = cast.slice(1);
          const woman = [...rest].reverse().find(fem);
          const man = [...rest].reverse().find((k) => !fem(k));
          if (!woman || !man) return cast;
          return [cast[0], ...rest.filter((k) => k !== woman && k !== man), woman, man];
        };
      this.cut = { name, seq, texts: files.texts, marks: files.marks, male: files.male, female: files.female, audio, url, last: performance.now(), lineTimer: 0, alive: performance.now() };
      // Dismissed on another's screen while it loaded or waited its turn here: only what must be done of it. Else the
      // game stands still under it, at normal speed (sequencer_activate: gametime factor 1.0, park_obj_actions).
      const n = this.sceneN.get(name);
      if (!this.sceneOn(name)) seq.skip();
      else if (n !== undefined) (this.ctx.calm?.(), this.ctx.send({ c: "scene", n }));
      // What the scene summons itself and the game already has lying there (urw_3: the elf's two rings, the fireplace
      // in its box) is the scene's while it plays, there and only there (2026-11-11: "whole opening cutscene
      // absolutely buggy").
      this.scene.castHide(seq.summons());
      // What it changes of the state's things at its own lines (the gate opened, the bridge mended or fallen) looks as
      // before the scene until then (jungle3d castExpect).
      this.scene.castExpect(seq.calls());
      const L = this.scene.look;
      this.cutView = { x: L.x, y: L.y, dist: L.dist, yaw: L.yaw, pitch: L.pitch };
      // The place it plays at seen while it plays (the Peacers' cave, 20 tiles left of its trigger), as far as the game
      // marks it seen after (rules.ts staged: fog.ts sceneSeen, from the same eye).
      if (tile !== null) {
        const [x, y] = sceneEye(s, tile, tdx);
        this.scene.liftFog({ x, y, sx: SCENE_SIGHT.x, sy: SCENE_SIGHT.y });
      }
      // The interface steps aside for the scene (the sequencer hides it; `option set showUI 1` at its end).
      this.root.classList.add("cut");
      this.relayout();
      // What was open comes back after the scene (2026-11-15: "after cutscene i had dwarf selected still ... but
      // inventory was not shown, basic hud instead"): the selection stays through it, so its pieces do too.
      this.cutOpen = this.open;
      this.close();
      this.glow();
    });
  }

  /**
   * The models of every class a scene's script finds or summons (`sq_actor find Fenris_001 200`, `sq_object summon
   * Hand_Gottes`), in before it plays, for at most CAST_WAIT_MS: odin_001 finds Fenris in his far cave two minutes in,
   * tourn_2170 is Odin's. Never a failure: one that doesn't come is the scene's to do without.
   */
  private castModels(script: string): Promise<void> {
    const classes = new Set([...script.matchAll(/\bsq_(?:actor\s+find|object\s+summon)\s+(\w+)/g)].map((m) => m[1]));
    // (And the models its set_anim lines give a thing of another object: swf_703's whole bridge, swf_bruecke.)
    const objects = new Set([...script.matchAll(/\bset_anim\b[^\n]*?\s([A-Za-z]\w*)\.\w+\s+\d+\s+\d/g)].map((m) => m[1].toLowerCase()));
    const all = Promise.all([...[...classes].map((c) => this.scene.castModel(c)), ...[...objects].map((o) => this.scene.sceneModel(`${o}.glb`))].map((p) => p.catch(() => undefined)));
    return Promise.race([all.then(() => undefined), new Promise<void>((r) => setTimeout(r, CAST_WAIT_MS))]);
  }

  /**
   * The opening's pace (2026-11-13 23:44: "first you have control for a second then lose them then until camera
   * changes than loooong time until diggles march into view"). The script's waits before the march (4 s before the
   * camera, 2 + 1 + 1 + 0.5 s round the beam the script itself calls "only for testing") run in the original under its
   * fade from the loading screen (the script's first line cancels it); ours starts on a picture already there, so they
   * go. Its only patch: where the gnomes walk in from and how deep they stand are the sequencer's own rules for every
   * scene (jungle3d castWalk's walk-in from the picture's edge, castDepth).
   */
  private openingPace(script: string): string {
    const lines = script.split(/\r?\n/);
    const march = lines.findIndex((l) => /^\s*do_action\s+(walk|transport)\b/.test(l));
    return lines.map((l, i) => (i < march && /^\s*do_wait\s+time\b/.test(l) ? `#${l}` : l)).join("\n");
  }

  private cutNext() {
    const n = this.cutQueue.shift();
    if (n) this.cutscene(n.name, n.gnome, n.female, n.at, n.cast);
    else this.tellNext();
  }

  /** The frame's step of the cutscene; at its end the cast goes back to the rules. */
  private cutTick() {
    const c = this.cut;
    if (!c) return;
    const now = performance.now();
    const dt = Math.min(0.25, (now - c.last) / 1000);
    this.scene.castStep(dt);
    const done = c.seq.tick(dt);
    c.last = now;
    // Where it reads, for the probes (tools/probes: a cutscene's progress without a debugger).
    this.root.dataset.cutAt = c.seq.where();
    // Still playing here: the game is told so every minute. The rules end a scene held longer than a screen gone away
    // would hold it (rules.ts SCENE.most, 240 s), and Odin's unq_ende runs over four minutes, the closing over seven:
    // both were cut short there (2026-12-02).
    if (!done && now - c.alive > SCENE_ALIVE) {
      c.alive = now;
      const n = this.sceneN.get(c.name);
      if (n !== undefined && !this.sceneTold.has(n) && this.sceneOn(c.name)) this.ctx.send({ c: "scene", n });
    }
    if (!done) return;
    clearInterval(c.lineTimer);
    c.audio?.pause();
    if (c.url) URL.revokeObjectURL(c.url);
    this.cut = null;
    // The credits end with the scene that rolls them, never over the game and its HUD (2026-12-03 "Should credits
    // render with hud on"): the closing's trigger stops them as it goes (Trigger_Abspann obj_exit, `scroller stop`,
    // before the main menu), Odin's scene itself; the lava party's mock roll is over before its scene is, but skipped
    // halfway it went on over the game, as the original's would (nothing there stops it).
    this.credits?.stop();
    // Played to its end here: the game runs on (in a shared colony once the others had a moment for theirs); skipped,
    // at once for everyone. What it left on the things that outlive it goes with it.
    this.sceneOver(c.name, !c.skipped && !!this.ctx.peers, this.scene.sceneLeft());
    this.scene.castRelease();
    this.scene.liftFog(null);
    this.glow();
    // Where the scene leaves the camera (sequencer.tcl shut_sequencer: set_view to its viewpos): back where the player
    // looked, unless the scene said otherwise (Sequencer.viewAfter: `sq_camera get` in 26 scenes keeps its own last
    // view, `sq_camera clear` the camera where it is, tourn_2100 names a place). A scene that began before the game's
    // first picture had aimed anywhere (a game entered beside a trigger) goes to the colony's gnomes.
    const after = c.seq.viewAfter()?.trim().split(/\s+/).filter(Boolean).map(Number);
    if (after && after.length >= 5 && after.every((v) => Number.isFinite(v))) this.scene.viewTo([after[0], after[1], after[2], after[3], after[4]], undefined, false);
    else if (after) {
      // (It stays.)
    } else if (this.cutView && !(this.cutView.x === 20 && this.cutView.y === -8)) Object.assign(this.scene.look, this.cutView);
    else if (this.cutView) {
      Object.assign(this.scene.look, { dist: this.cutView.dist, yaw: 0, pitch: 0 });
      const own = this.s?.gnomes.find((g) => g.owner === this.seat);
      if (own) this.scene.centre(own.id);
    }
    this.cutView = null;
    const back = this.cutOpen;
    this.cutOpen = null;
    if (back && !this.open && !this.cutQueue.length) {
      const st = this.s;
      const there = back.k === "gnome" ? this.selected.has(back.id) && st?.gnomes.some((g) => g.id === back.id && g.hp > 0) : back.k === "lore" || !!st?.buildings.some((b) => b.id === back.id) || !!st?.items.some((i) => i.id === back.id);
      if (there) this.show(back, true);
    }
    this.root.classList.remove("cut");
    this.relayout();
    this.storyBox.style.display = "none";
    this.fade(0.3, true);
    this.cutNext();
  }

  /** What the sequencer moves and shows, through the scene and the story box. */
  private cutHost(trigger: Vec): CutsceneHost {
    const sc = this.scene;
    return {
      trigger,
      pos: (key) => sc.castPos(key),
      find: (cls, near, range, limit, owner) => (this.s ? sc.castFind(this.s, cls, near, range, limit, owner) : []),
      cast: (key) => sc.castTake(key, trigger),
      walk: (key, to, gait) => sc.castWalk(key, to, gait),
      beam: (key, to) => sc.castBeam(key, to),
      turn: (key, roty, keep) => sc.castTurn(key, roty, keep),
      halt: (key) => sc.castHalt(key),
      follow: (key, zoom) => sc.castFollow(key, zoom),
      yaw: (key) => sc.castYaw(key),
      view: (target) => sc.viewNow(target).map((v) => Math.round(v * 1000) / 1000).join(" "),
      anim: (key, clip, how) => sc.castAnim(key, clip, how),
      call: (key, method) => sc.castCall(key, method),
      classOf: (key) => sc.castClass(key),
      show: (key, on) => sc.castShow(key, on),
      carry: (key, on) => sc.castCarry(key, on),
      hold: (key, cls) => sc.castHold(key, cls),
      wear: (key, cls) => sc.castWear(key, cls),
      fog: (at, r) => sc.liftFog({ x: at[0], y: at[1], sx: r, sy: r }, true),
      face: (key, what, list) => sc.castFace(key, what, list),
      focus: (key, to) => sc.castFocus(key, to),
      hat: (key, category) => sc.castHat(key, category),
      elfLookAt: (at) => sc.elfLookAt(at),
      camera: (at, zoom, dx, dy, speed, curve) => sc.cameraTo(at, zoom, dx, dy, speed, curve),
      cameraBusy: () => sc.cameraBusy(),
      say: (id, who, marker, colour, lips, voice) => this.cutSay(id, who, marker, colour, lips, voice),
      shown: (key) => sc.castShown(key),
      voice: (marker) => {
        const c = this.cut;
        const take = c?.male.get(marker);
        if (c && take) this.playTake(c, take);
      },
      elfMove: (to) => sc.elfTo(to),
      elfBeam: (to) => sc.elfBeam(to),
      screen: (fx, fy) => sc.screenPlace(fx, fy),
      elfHide: () => sc.elfHide(),
      elfAnim: (clip) => sc.elfAnim(clip),
      elfCrash: (to) => sc.elfCrash(to),
      elfSleep: (on) => sc.elfSleep(on),
      elfLook: (key) => sc.elfLook(key),
      summon: (cls, at, name) => sc.castSummon(cls, at, name),
      remove: (name) => sc.castRemove(name),
      fade: (secs, from) => this.fade(secs, from),
      shake: (...v) => sc.shake(...v),
      sound: (name, vol) => this.sound.play1(name, vol),
      particle: (type, at, dir, num, secs) => sc.particle(type, at, dir, num, secs),
      pack: (key, packed) => sc.castPack(key, packed),
      source: (key, slot, src) => sc.castSource(key, slot, src, trigger),
      sourceOn: (key, slot, on) => sc.castSourceOn(key, slot, on, trigger),
      light: (key, off, r, rgb) => sc.castLight(key, off, r, rgb, trigger),
      lightOn: (key, on) => sc.castLightOn(key, on, trigger),
      fxBeam: (kind, from, to, dir, secs, rgb) => sc.castFxBeam(kind, from, to, dir, secs, rgb),
      fxBeamsOff: (kind) => sc.castFxOff(kind),
      texture: (key, sub, frames, start, mode) => sc.castTexture(key, sub, frames, start, mode, trigger),
      vel: (key, v) => sc.castVel(key, v),
      physic: (key, on) => sc.castPhysic(key, on),
      drop: (key, holder) => sc.castDrop(key, holder),
      tilt: (key, axis, angle) => sc.castTilt(key, axis, angle),
      music: (what, args) => this.adaptive(what, args),
      scroller: (file) => this.roll(file),
    };
  }

  /**
   * The credits a scene rolls (`scroller start <file>`, null for `scroller stop`): over the picture and its fade, under
   * the story's lines and the HUD, in the box a sideways phone's navigation bar leaves.
   */
  private roll(file: string | null) {
    if (!file) return this.credits?.stop();
    if (!this.credits) {
      this.credits = new Scroller(
        (name) => ownLanguage((f) => this.ctx.file(f), name),
        () => {
          const kind = this.ctx.layout().kind;
          return { w: Math.max(1, this.root.clientWidth - (kind === "phone" ? 72 : 0)), h: Math.max(1, this.root.clientHeight), phone: kind === "phone" || kind === "upright" };
        },
      );
      this.root.insertBefore(this.credits.el, (this.fadeEl ?? this.bars).nextSibling);
    }
    this.credits.start(file);
  }

  /**
   * A scene's music line (`adaptive_sound`, the exe's dispatcher the engine): its themes and volume to the manager.
   * The markers it leaves and the primary after it are the game's (jungle/music.ts, the same lines), and no marker is
   * looked at while a scene plays (the engine), so `marker`, `delmarker`, `markerenable` and `markerdisable` are
   * nothing here; `changemode normal` (urw_3) is no mode the exe knows.
   */
  private adaptive(what: string, a: string[]) {
    const s = this.sound;
    switch (what.toLowerCase()) {
      case "changethemenow":
        return s.changeNow(a[0] ?? "");
      case "changetheme":
        return s.change(a[0] ?? "");
      case "primary":
        return s.primary(a[0] ?? null);
      case "volfact":
        return s.volfact(Number(a[0]));
      case "stop":
        return s.stop();
      case "start":
        return s.start();
    }
  }

  /**
   * A line of the cutscene (do_text, elf_text, fee_text): its words in the speaker's colour in the story box, its take
   * of the voice clip (the marker's start to its end; the speaker's gender for our gnomes); seconds it lasts (the take,
   * else the words' reading time: calc_text_time, at least 1.6).
   */
  private cutSay(id: string, who: string, marker: string | null, colour: string, lips = false, voice?: Voice): number {
    const c = this.cut;
    if (!c) return 0;
    // (Without its words, the texts not loaded on a bad connection, the line is still spoken and takes its time: the
    // elf's warnings are one line each, and ended at once.)
    const text = c.texts.get(id) ?? "";
    const ours = who.startsWith("g") && this.s?.gnomes.some((g) => `g${g.id}` === who && g.owner === this.seat);
    // Each gnome's line in its own voice: the markers have a man's and a woman's take of every line (2026-11-13
    // 23:46: the opening's two speakers said their lines in the voice of whoever set the scene off).
    const speaker = this.s?.gnomes.find((g) => `g${g.id}` === who);
    const takes = ours && speaker ? (speaker.female ? c.female : c.male) : ours ? c.marks : c.male;
    const take = takes.get(marker ?? id) ?? takes.get(id) ?? null;
    const lines = text.split("|").map((x) => x.trim()).filter(Boolean);
    if (!text && !take) return 0;
    const secs = take ? take[1] - take[0] : Math.max(1.6, text.split(/\s+/).length * 0.38);
    const female = !!this.s?.gnomes.find((g) => `g${g.id}` === who)?.female;
    // Whoever says it is in the picture (an upright phone's narrow one above all).
    this.scene.showSpeaker(who);
    // Its picture: our gnome's, the elf's, another's by its class and model, one of the story's people drawn as a gnome
    // by the actor itself, a clan's gnome by its clan's cap. A hidden stand-in's words are pictured as whose they are
    // (the voice: odin_001's for Odin and the king, fenris_340's for Fenris), a narrator's with none.
    const pictured = voice && "key" in voice ? voice.key : who;
    const pg = this.s?.gnomes.find((g) => `g${g.id}` === pictured);
    const mine = !!pg && pg.owner === this.seat;
    const cls = voice && "cls" in voice ? voice.cls : mine || pictured === "elf" || pictured === "fee" || (voice && !("key" in voice)) ? null : this.scene.castClass(pictured);
    const model = cls ? this.scene.modelFile(cls) : null;
    const race = voice && "race" in voice ? voice.race : pg && !mine && pg.owner >= CLAN0 && this.s ? raceOf(this.s, pg.owner) : undefined;
    const pic = cls && model ? { cls, model } : cls && pictured.startsWith("p") ? { cls, key: pictured } : race !== undefined ? { race } : {};
    const kind: Line["speaker"] = (voice && "elf" in voice) || pictured === "elf" || pictured === "fee" ? "elf" : (voice && "gnome" in voice) || mine ? "gnome" : "other";
    if (text) this.showLine({ id, speaker: kind, female: pg ? pg.female : female, text: lines, start: take?.[0] ?? null, end: take?.[1] ?? null, ...pic }, colour);
    // A line without a take of its own (`Auto`: urw_6a's narrator, 006bdb, 006beb, 006bec) leaves the voice as it is:
    // the take before runs on to its own end (sequencer.tcl do_text only calls seq_audiostream play for a marker), as
    // that take holds those lines' words too (2026-11-16 23:37: "voice lines cut short"; before, such a line
    // cancelled the take's end, so the voice ran on into the next takes and they were cut when the script got there).
    if (take) this.playTake(c, take);
    // Its mouth by the line's letters (the engine's speech icon: faces.ts lipFrames).
    if (lips && text) this.scene.castFace(who, "mouth", lipFrames(text.replace(/\|/g, "\n"), secs).map(String));
    return secs;
  }

  /**
   * One take of the scene's voice clip: from its start to its end by the clip's own clock (not the wall clock, which a
   * slow seek on a phone runs ahead of).
   */
  private playTake(c: NonNullable<typeof this.cut>, take: [number, number]) {
    const au = c.audio;
    if (!au) return;
    clearInterval(c.lineTimer);
    au.currentTime = take[0];
    void au.play().catch(() => {});
    const give = performance.now() + (take[1] - take[0]) * 1000 + 3000;
    c.lineTimer = window.setInterval(() => {
      if (au.currentTime < take[1] - 0.03 && performance.now() < give) return;
      au.pause();
      clearInterval(c.lineTimer);
    }, 30);
  }

  /** The screen fading to black (from: back from black) over some seconds (start_fade). */
  private fade(secs: number, from: boolean) {
    if (!this.fadeEl) {
      this.fadeEl = document.createElement("div");
      Object.assign(this.fadeEl.style, { position: "absolute", inset: "0", background: "#000", opacity: "0", pointerEvents: "none" });
      this.root.insertBefore(this.fadeEl, this.bars.nextSibling);
    }
    const el = this.fadeEl;
    el.style.transition = "none";
    el.style.opacity = from ? "1" : "0";
    void el.offsetWidth;
    el.style.transition = `opacity ${secs}s linear`;
    el.style.opacity = from ? "0" : "1";
  }

  /**
   * The music, as the exe's manager runs it (docs/engine-re.md "The adaptive music"): a scene's own lines while it
   * plays (adaptive); on the game's first look the theme the story left there (the marker round the camera, else the
   * story's primary; before the opening the surface's atmosphere, urw_3's first line); every 5 s while no scene plays or
   * is told the marker round the camera, else the story's primary, as the theme the next piece goes on with
   * (the engine: with neither, the primary stays); one of ours fighting, that fight's theme (fightTheme), every update
   * while it fights.
   */
  private musicStarted = false;
  private markerAt = -Infinity;
  private music(state: State) {
    const here = () => markerTheme(state, this.scene.focusTile(), this.seat) ?? state.story.primary ?? null;
    if (!this.musicStarted) (this.musicStarted = true), this.sound.changeNow(here() ?? "atmooberwelt");
    const t = performance.now();
    if (!this.telling && !this.cut && t - this.markerAt > 5000) {
      this.markerAt = t;
      const theme = here();
      if (theme) this.sound.primary(theme);
    }
    for (const g of state.gnomes) {
      const theme = g.owner === this.seat && g.hp > 0 ? fightTheme(state, g) : null;
      if (theme) return this.sound.fight(theme);
    }
  }

  /** How to play (an addition, EXTRAS controlsHelp: the original teaches it through the tutorial's lines). */
  private controlsHelp(): string[] {
    const tr = (text: string, ...args: unknown[]) => this.ctx.tr(text, ...args);
        const touch = this.ctx.layout().kind !== "desktop";
    // A mouse's words on the desktop (the audit of 2026-11-14: its help spoke of taps and of the phone's buttons).
    if (!touch)
      return [
        tr("Click a gnome to select it; click the ground to send it there. A right click on the ground lets the selection go."),
        tr("With a gnome selected, click a thing to pick it up into its inventory; its panel shows what it carries: click things there, then a spot, to put them down."),
        tr("Alt-click for the second order: set a workplace, take a box and set it up, eat."),
        tr("The pickaxe marks tunnels to dig (drag for a longer one); the crossed one takes marks back."),
        tr("Drag a frame over several gnomes to select them (Shift adds one); Ctrl or Alt with a digit keeps them as a group, the digit selects it; F8 looks at the selected gnome."),
        this.extra("wasdCamera") ? tr("The arrow keys or W A S D move the view; Tab picks the next gnome.") : tr("The arrow keys move the view; Tab picks the next gnome."),
        tr("The wheel zooms; with Ctrl held the pointer turns the view, the left button dragged zooms and the right one moves it."),
        tr("Click a box, then its unpack icon and the spot, to have it set up; click a workshop to order what it makes."),
        tr("F1 opens the travel diary, F3 the dwarves, F4 the production, F6 the pedigree, F7 this quest log; F9 has the selected put down all they carry."),
      ];
    return [
      tr("Tap a gnome to select it; tap the ground to send it there."),
      tr("With a gnome selected, tap a thing to pick it up into its inventory; its panel shows what it carries: tap things there, then a spot, to put them down."),
      tr("Hold your finger still for the second order: set a workplace, take a box and set it up, eat."),
      tr("The pickaxe marks tunnels to dig (drag for a longer one); the crossed one takes marks back."),
      tr("The gnome button picks the next gnome; drag the map to look around; + and − zoom."),
      tr("Tap a box, then its unpack icon and the spot, to have it set up; tap a workshop to order what it makes."),
    ];
  }

  /** Opens one of the original's menu windows, or closes it when it is the one open. */
  private docToggle(page: DocPage) {
    if (this.doc.page === page) return this.doc.close();
    this.doc.open(page);
    this.relayout();
  }

  /**
   * The original's own menu (docs/engine-re.md "The in-game main menu"): the symbol LO_Main opens a popup list, 160 x
   * 275, black at alpha 150 with a thin grey outline 6 px inside, twelve text entries 140 x 20 centred in Verdana 11,
   * grey (200) at alpha 165 and yellow under the mouse, the groups set apart by bigger steps. A second click on the
   * symbol or choosing an entry hides it. It is part of the game's HUD, never of the page's ☰ (2026-11-11 23:13).
   * Main menu, Options, Load, Save, Quicksave and Quit open the page's game options, which has them; Help is the
   * travel diary (docs.ts help).
   */
  private gameMenuOpen(on: boolean) {
    this.gameMenu.style.display = on ? "" : "none";
    if (!on) return;
    const L = (key: string) => this.lmsgs.get(key)?.[document.documentElement.lang || "en"] ?? this.ctx.tr(key);
    const page = (p: DocPage) => () => this.docToggle(p);
    const opts = () => this.ctx.options?.();
    // The original's Main Menu, Load game and Quit leave the game (the owner 11-15 23:15: "game menu - exit shows our weird
    // overlay with speed. Should be main menu"); only Options opens the page's own game options.
    const menu = (open?: "load") => () => (this.ctx.mainMenu ? this.ctx.mainMenu(open) : opts());
    const rows: [number, string, string, () => void][] = [
      [10, "Main Menu", "Go to main menu", menu()],
      [30, "Options", "Game options", opts],
      [50, "Load game", "Load saved game", menu("load")],
      // (The original's Save game and Quicksave are left out: nothing is saved by hand here, the owner 2026-11-13 12:26.)
      [75, "Gnomes", "Show gnome stats", page("gnomes")],
      [95, "Techtree", "Show technologies", page("techtree")],
      [115, "Production", "Show production sites", page("prods")],
      [135, "Pedigree", "Show gnome pedigree", page("pedigree")],
      [155, "Questlog", "Show questlog", page("questlog")],
      [180, "Help", "Show online help", page("help")],
      [210, "Quit", "Quit game", menu()],
    ];
    this.gameMenu.replaceChildren(
      ...rows.map(([y, key, tip, act]) => {
        const b = document.createElement("button");
        b.dataset.el = `gameMenu-${key.replace(/ /g, "")}`;
        b.textContent = L(key);
        b.title = L(tip);
        b.style.top = `calc(${y}px * var(--gk))`;
        b.addEventListener("click", () => (this.gameMenuOpen(false), act()));
        return b;
      }),
    );
    this.relayout();
  }

  private questText(id: string) {
    this.loadTexts();
    this.questTexts ??= loadQuests((f) => this.ctx.file(f));
    return this.questTexts.then((m) => m.get(id) ?? null);
  }

  // ---- the state -----------------------------------------------------------------------------------------------

  update(state: State, events: Event[]): void {
    const first = !this.s;
    this.s = state;
    if (first) this.restoreNews(state);
    // The scene's level from the first state on (a scene on show waits for it: cutscene).
    if (first)
      this.sceneLoad = this.scene.load(state).then(() => {
        this.loaded = true;
        this.scene.update(this.s!);
        this.relayout();
      });
    // A new game opens on the empty camp: the gnomes are not there until the opening walks them in (2026-11-11
    // 23:17), so they are hidden from the first picture while the opening is still to come (Trigger_Urw_006, 5 s in);
    // should it never come, they show after a while.
    if (first && state.tick < 8 * TICKS_PER_S && state.story.triggers.some((t) => t.kind === "Trigger_Urw_006") && !state.story.played.includes("urw_3")) (this.scene.castVeil(true, state), (this.openVeil = true));
    else if (this.openVeil && !this.cut && !this.cutLoading && state.tick > 14 * TICKS_PER_S) (this.scene.castVeil(false), (this.openVeil = false));
    this.music(state);
    if (!first && this.loaded) this.scene.update(state);
    this.intro.update(state);
    // The lessons over (the elf led them off, tut_2500 played): the campaign begins (single_Starttut.tcl goes on to the
    // tournament, which is still to come; then single_CampaignX.tcl).
    if (state.intro?.stage === "over" && !this.introOver) (this.introOver = true), this.ctx.newGame?.("");
    this.doc.render();
    const tr = this.ctx.tr;
    for (const e of events) {
      // What happens to another side's gnomes, buildings and inventions is theirs: the original's newsticker is its
      // owner's own (`newsticker new [get_owner ...]`; prod_inventattribute only where `net localid` is the owner), and
      // every event about a side's things names that side (GameEvent.seat; the rules' ownership, docs/ownership.md).
      // One guard here, not a check per line (2026-12-03: "dwarf died in battle" for the other clan's gnomes).
      if (e.seat !== undefined && e.seat !== this.seat) continue;
      // (Nobody won: the colony gone, gameover played; the outcome panel says the same, pages/play.ts.)
      // (A game of seats says who won by its own lines, the versus event's: its winner may be the computer's seat, a clan.)
      if (e.e === "won") {
        if (!state.versus || !e.winners.length) this.say(((names) => () => (names ? tr("%1 won!", names) : tr("Game over")))(e.winners.map((w) => state.players[w]?.name ?? "").join(", ")));
      }
      // A game of seats (GameObserver.tcl SMPlayerLose / SMPlayerWin, DMPlayer...): another seat out or the winner, in
      // the newsticker (messages.txt player_lost_N / player_won_N, N the seat's number); the player's own win the text
      // window Win_DM. (The player's own end is the place of death: the rules' game over.)
      else if (e.e === "versus") {
        // GameObserver's text windows (`loadtextwin <Start|Win|Lose>_<mode>`; the skirmish's SMPlayerWin opens Deathmatch's
        // Win_DM, its own loss is the game over) and the newsticker's line for another seat (player_lost_N, player_won_N).
        const mode = this.s?.versus?.mode === "SM" ? "DM" : (this.s?.versus?.mode ?? "DM");
        if (e.what === "start") this.doc.text(`Start_${mode}`);
        // CounterDiggles' side that won (CWPlayerWin): its people's Win_CW, everyone else's newsticker line (the
        // original's own German, "Counters haben gewonnen", in the player's language).
        else if (e.side !== undefined) {
          if (state.versus?.sides?.[sideOwner(this.seat)] === e.side) this.doc.text("Win_CW");
          else this.say(() => (e.side === 0 ? tr("Counters have won") : tr("Terrors have won")));
        } else if (e.owner !== sideOwner(this.seat)) {
          const [what, n] = [e.what, e.owner + 1];
          this.say(() => this.lmsgs.get(`player_${what}_${n}`)?.[document.documentElement.lang || "en"] ?? (what === "lost" ? tr("Player %1 lost", n) : tr("Player %1 won", n)));
        } else this.doc.text(`${e.what === "won" ? "Win" : "Lose"}_${mode}`);
      }
      // Its inventor's own (prod_inventattribute: only where `net localid` is the owner), a press opening its page.
      else if (e.e === "invented") this.say(() => tr("Invented: %1", this.name(e.what)), { go: { article: articleOf(e.what) } });
      else if (e.e === "caveDone" && e.seat === this.seat) this.say(() => tr("A cave is finished."), { at: -1 - e.tile });
      else if (e.e === "read") {
        // The book read, in the newsticker (z_procs.tcl read_book: "<gnome>: +<points> in <experience> (<title>)", the
        // message keys "-1-:+-2-in-3-(-4-)" and, for a book of mood, "-1-:+-2-%in-3-(-4-)" / "-1-:-2-%in-3-(-4-)").
        const g = state.gnomes.find((q) => q.id === e.gnome);
        if (g?.owner === this.seat && e.gain[0]) {
          const [name, gain, points] = [g.name, e.gain, e.points ?? 0];
          const key = gain[0] !== "atr_Mood" ? "-1-:+-2-in-3-(-4-)" : gain[1] >= 0 ? "-1-:+-2-%in-3-(-4-)" : "-1-:-2-%in-3-(-4-)";
          this.say(() => {
            const l = document.documentElement.lang || "en";
            const L = (k: string) => this.lmsgs.get(k)?.[l] ?? this.lmsgs.get(k)?.en ?? k;
            const pattern = this.lmsgs.get(key)?.[l] ?? this.lmsgs.get(key)?.en ?? key.replace(":", ": ").replace("in", " in ").replace("(", " (");
            return pattern.replace("-1-", name).replace("-2-", String(points)).replace("-3-", L(bookSubjectKey(gain))).replace("-4-", this.messages.get(bookTitleKey(gain)) ?? this.name("Schatzbuch"));
          }, { at: e.gnome });
        }
      }
      else if (e.e === "built") {
        const b = state.buildings.find((x) => x.id === e.building);
        if (b?.owner === this.seat) this.say(() => tr("Built: %1", this.name(e.kind)), { at: -1 - (b.y * state.w + b.x) });
      } else if (e.e === "unplaced") {
        if (e.seat === this.seat) this.say(() => tr("%1 can't stand there after all", this.name(e.kind)), { at: -1 - e.tile });
      } else if (e.e === "razed") {
        // (Its wreck isn't drawn yet: a burst of dust where it stood.)
        for (const d of [-1, 0, 1]) this.scene.digDust(e.tile + d);
      } else if (e.e === "flag") {
        // The original's own lines (genericprod.tcl nt_conquer, nt_conquer_inform: "<building> is under attack",
        // "... has been taken over by the enemy!", "... has been taken over!").
        const b = state.buildings.find((x) => x.id === e.building);
        const own = { wirdangegriffen: "is under attack", anfeindverloren: "has been taken over by the enemy!", wurdeerobert: "has been taken over!", wurdezerstoert: "has been destroyed" }[e.msg];
        if (e.seat === this.seat) this.say(() => `${this.name(e.kind)} ${this.lmsgs.get(e.msg)?.[document.documentElement.lang || "en"] ?? tr(own)}`, { at: b ? -1 - (b.y * state.w + b.x) : null });
      } else if (e.e === "dug") this.scene.digDust(e.tile);
      else if (e.e === "old" && e.seat === this.seat) {
        // The original's own line (messages.txt istsehralt: "<name> is very old"), three minutes.
        const name = state.gnomes.find((g) => g.id === e.gnome)?.name ?? "";
        const at = state.gnomes.find((g) => g.id === e.gnome)?.at ?? null;
        this.say(() => `${name} ${this.lmsgs.get("istsehralt")?.[document.documentElement.lang || "en"] ?? tr("is very old")}`, { at, secs: 180 });
      } else if (e.e === "died") this.say(() => tr(e.why === "age" ? "A gnome died of old age." : e.why === "hunger" ? "A gnome starved." : e.why === "fight" ? "A gnome was killed." : e.why === "water" ? "A gnome drowned." : e.why === "fire" ? "A gnome burned to death." : "A gnome died of exhaustion."));
      else if (e.e === "switched" && state.gnomes.find((g) => g.id === e.gnome)?.owner === this.seat && state.switches?.find((w) => w.id === e.sw)?.cls.startsWith("Schalter_hebel_lore") && state.lore && !state.lore.wrecked) {
        // A lever of the rail cave brings the steam cart up (Schalter.tcl: `call_method $dampflore activate`: selected,
        // its camera on).
        this.loreCam = true;
        this.show({ k: "lore", id: 0 });
      } else if (e.e === "lore" && e.what === "wreck" && this.open?.k === "lore") this.close();
      else if (e.e === "sceneEnd" && e.seat === this.seat) {
        // Dismissed, here or on another's screen: over on this one too (one waiting its turn ends as it starts).
        if (this.sceneName() === e.seq) this.skipScene(false);
      } else if (e.e === "story" && e.seat === this.seat) {
        // The opening (urw_3, "Clip 3: the elf offers help, start of the game") is a scripted cutscene in the original
        // (sq_camera fix, the gnomes walked into place, its own audio clip), not lines over play: silent and unshown
        // until there is a cutscene player (the owner 11-08 18:51: "very annoying if you start the game over and over").
        if (e.n !== undefined) this.sceneN.set(e.seq, e.n), this.sceneTaken.add(`${e.n} ${e.seq}`);
        if (e.at !== undefined && e.dx !== undefined) this.sceneDx.set(e.at, e.dx);
        this.cutscene(e.seq, e.gnome ?? null, !!state.gnomes.find((g) => g.id === e.gnome)?.female, e.at ?? null, e.cast);
        // Into the newsticker as the original's (the owner 11-08 22:31 "new quest did not appear in the newsticker").
        for (const quest of e.quests ?? (e.quest ? [e.quest] : [])) void this.questText(quest).then((q) => this.say(() => tr("New quest: %1", q?.title ?? quest), { color: "#ffd27a", secs: 300, go: { quest } }));
        // The time left to move through the gate (story.tcl: the newsticker for a minute).
        if (e.minutes !== undefined) this.say(((n) => () => tr("Only %1 minute(s) remaining to move!", String(n)))(e.minutes), { color: "#ff4040", secs: 60 });
        // A quest fulfilled (the newslist's `ful`): said too.
        if (e.done) void this.questText(e.done).then((q) => this.say(() => tr("Quest fulfilled: %1", q?.title ?? e.done), { color: "#ffd27a", secs: 300, go: { quest: e.done! } }));
      } else if (e.e === "quest" && e.seat === this.seat) {
        if (e.done) void this.questText(e.done).then((q) => this.say(() => tr("Quest fulfilled: %1", q?.title ?? e.done), { color: "#ffd27a", secs: 300, go: { quest: e.done! } }));
        if (e.quest) void this.questText(e.quest).then((q) => this.say(() => tr("New quest: %1", q?.title ?? e.quest), { color: "#ffd27a", secs: 300, go: { quest: e.quest! } }));
      }
      else if (e.e === "talk") void this.startChat(state, e);
      // A clan's word (std_ai.tcl check_for_thieves, declare_war: the newsticker in red, 50 s, a click to the place).
      else if (e.e === "clan" && e.seat === this.seat) {
        const clanName = state.clans[e.clan - 8]?.name ?? "";
        // (The installer's own name of each: messages.txt clanname1..4.)
        const clan = () => (clanName === "Voodoo" ? tr("Voodoos") : clanName === "Knockers" ? tr("Knockers") : clanName === "Brains" ? tr("Brains") : clanName === "Vampires" ? tr("Vampires") : clanName);
        const text = () => (e.msg === "Clanstealwarning" ? tr("The clan of the %1 warns you not to steal", clan()) : e.msg === "Clanwarning1" ? tr("The clan of the %1 gives you a second warning", clan()) : tr("From now on the clan of the %1 has a 'hostile' attitude towards you", clan()));
        this.say(text, { color: "#ff4040", secs: 50, at: e.at !== undefined ? -1 - e.at : null });
      }
      // baby.tcl init: "[lmsg zwerggeboren] (name)" for 3 minutes, a click goes to the baby.
      else if (e.e === "born" && e.seat === this.seat) this.say(((name) => () => `${tr("A new dwarf is born!")} (${name})`)(state.gnomes.find((g) => g.id === e.gnome)?.name ?? ""), { at: e.gnome });
      else if (e.e === "attacked" && e.seat === this.seat) {
        const name = state.gnomes.find((g) => g.id === e.gnome)?.name ?? "";
        // The original's own line (messages.txt Zwergeangegriffen) whoever strikes, for 30 s; a click goes to who is
        // hit (the engine, docs/engine-re.md "Your dwarfs are under attack"). Its name is our addition.
        const lang = () => document.documentElement.lang || "en";
        // (And the game's speed goes back to normal, as the engine's alarm does: docs/engine-re.md, the attack alarm.)
        this.ctx.calm?.();
        this.say(() => `${this.lmsgs.get("Zwergeangegriffen")?.[lang()] ?? tr("Your dwarfs are under attack")} (${name})`, { color: "#ff0000", at: e.gnome, secs: 30 });
      }
      else if (e.e === "killed" && e.kind === "Troll") this.say(() => tr("The troll is beaten."));
      else if (e.e === "hungry") this.say(() => tr("A gnome is hungry and there is no food: fell mushrooms and cook at the fireplace."), { at: e.gnome });
    }
    this.followScenes(state);
    this.gnomeNews(state);
    this.renderTicker();
    this.renderStock();
    this.renderRoster();
    for (const id of this.selected) if (!state.gnomes.some((g) => g.id === id)) this.selected.delete(id);
    this.glow();
    this.renderPanel();
    // The dig menu follows what the seat may dig as it changes (a cave the experience opens, a lesson's tool).
    const dig = digEnabled(state, this.seat).join();
    if (dig !== this.digKey) (this.digKey = dig), this.mark();
    this.fitPanel();
    const o = this.open;
    // The clock and its gears act on every gnome selected (2026-11-17 20:35: "on multiselect gears switch should
    // affect all at once"), shown by the one whose stats are open, else the first selected.
    const group = state.gnomes.filter((g) => this.selected.has(g.id) && g.owner === this.seat);
    const shown = (o?.k === "gnome" && state.gnomes.find((g) => g.id === o.id && g.owner === this.seat)) || group[0] || null;
    this.clock.update(state, shown, shown && !group.includes(shown) ? [shown] : group);
  }

  /** The panel stops under the story's lines (a tall speech on an upright phone would cover its top). */
  private fitPanel() {
    // The stats shown or gone on a phone on its side: the list folds or unfolds (relayout), then this again.
    if (this.roster.classList.contains("folded") !== this.foldRoster()) return this.relayout();
    if (this.panel.style.display === "none" && this.info.style.display === "none") return;
    const root = this.root.getBoundingClientRect();
    const story = this.storyBox.style.display !== "none" ? this.storyBox.getBoundingClientRect() : null;
    const top = story && story.height ? story.bottom - root.top + 8 : 64;
    // The gnome's stats under the story's lines too.
    if (this.info.style.display !== "none") this.info.style.top = `${Math.max(parseFloat(this.info.style.top) || 0, top)}px`;
    const bottom = root.height - (parseFloat(this.panel.style.bottom) || 0);
    this.panel.style.maxHeight = `${Math.max(120, bottom - top)}px`;
    this.placeClose();
  }

  private renderStock() {
    const s = this.s;
    // Off unless asked for (EXTRAS stockBar): the original shows no counts (2026-11-08: "No resource tracker pls").
    this.stock.hidden = !this.extra("stockBar");
    if (!s || this.stock.hidden) return;
    // The seat's own and nobody's (state.ts stockOf), not every side's.
    const count = (k: ItemKind) => stockOf(s, this.seat, [k]);
    const key = STOCK.map(count).join(",") + "/" + s.gnomes.filter((g) => g.owner === this.seat).length;
    if (this.stock.dataset.key === key) return;
    this.stock.dataset.key = key;
    this.stock.replaceChildren(
      ...STOCK.map((k) => {
        const span = document.createElement("span");
        span.dataset.el = `stock-${k}`;
        span.title = this.name(k);
        span.append(this.img(k, span.title), String(count(k)));
        return span;
      }),
      (() => {
        const span = document.createElement("span");
        span.dataset.el = "stock-gnomes";
        span.title = this.ctx.tr("Gnomes");
        span.append(this.img("gnomes", span.title), String(s.gnomes.filter((g) => g.owner === this.seat).length));
        return span;
      })(),
    );
  }

  /** Opens a panel; a gnome's selects it (`keep`: added to the selection, Shift). */
  private show(what: JungleView["open"], keep = false) {
    if (what?.k === "gnome") {
      if (!keep) this.selected = new Set([what.id]);
      this.glow();
    }
    this.open = what;
    // The list at the top right turns to what is selected: the gnomes' for a gnome, the buildings' for a building or
    // a box, its row lit (2026-11-11 21:16).
    if (what?.k === "gnome") this.rosterTab = "gnomes";
    else if (what?.k === "building" || what?.k === "box") this.rosterTab = "buildings";
    this.glow();
    this.panelKey = "";
    this.mark();
    this.renderPanel();
    this.renderRoster();
    this.relayout();
  }

  /**
   * What is selected decides which of the selection's three pieces are on screen: a gnome its stats and (its own
   * colony's) inventory, a box or a building the panel, nothing none. Said in one place, so no piece of the last
   * selection is left standing under the next (2026-11-13: a gnome's inventory over a box's unpack icon; "UI
   * architecture smell").
   */
  private pieces(o: JungleView["open"]) {
    const g = o?.k === "gnome" ? this.s?.gnomes.find((x) => x.id === o.id) : undefined;
    this.panel.style.display = o && o.k !== "gnome" ? "" : "none";
    this.info.style.display = g ? "" : "none";
    this.inv.style.display = g && g.owner === this.seat ? "" : "none";
  }

  private close() {
    if (!this.open) return;
    this.open = null;
    this.pieces(null);
    this.mark();
    this.glow();
  }

  /** A cell of one of the original's 64 × 64 sheets of 16 px pictures (gui/stateicons: events, energy). */
  private sprite(sheet: string, col: number, row: number, title: string, cls = ""): HTMLElement {
    const el = document.createElement("span");
    el.className = `sp ${cls}`;
    el.title = title;
    el.style.backgroundPosition = `${-col * 16}px ${-row * 16}px`;
    void this.url(sheet).then((u) => u && (el.style.backgroundImage = `url(${u})`));
    return el;
  }

  /**
   * The list at the top right as the original's (en-08, en-09; Diggles-Unity UI_DIGGLE_INFO_PANEL_SPEC): the cap
   * (LO_Finder_Z) lists every gnome, the house (LO_Finder_PS) every building, the arrow hides it. A gnome's row: its
   * life bar (energy.png, 16 steps grey to green), the sun at work (grey) or jobless in working time (red) or the moon
   * in its leisure, the mood smiley, and the red X when its gears are off. A click selects it (Shift adds), as a click
   * on the gnome. Desktop and tablet; a phone keeps its own small HUD (the owner 11-08).
   */
  private renderRoster() {
    const s = this.s;
    const L = this.ctx.layout();
    if (!s) return void (this.roster.style.display = "none");
    // A phone: the same list, small, at the top right (the owner 11-08 17:03 "stats small at the top right").
    const orig = this.origHud();
    this.roster.classList.toggle("compact", !orig && (L.kind === "phone" || L.kind === "upright"));
    this.roster.classList.toggle("orig", orig);
    this.roster.classList.toggle("pz", orig && this.phone());
    // A phone, compact (the owner 11-15 22:33-34: "takes way to much space", "hide some info behind a tap"): with one gnome's
    // stats open the list keeps only that gnome's row; a tap on it shows the others again.
    const selKey = [...this.selected].join();
    this.roster.classList.toggle("only", orig && this.phone() && this.rosterTab === "gnomes" && this.open?.k === "gnome" && this.selected.size === 1 && this.rosterAll !== selKey);
    // (Its name is then the row right above: the stats don't say it again.)
    this.info.classList.toggle("only", this.roster.classList.contains("only"));
    const tr = this.ctx.tr;
    const mine = s.gnomes.filter((g) => g.owner === this.seat);
    // Only what the colony has found: a template's ladder in a cave not yet seen isn't listed (the owner 11-10 18:52).
    const builds = s.buildings.filter((b) => b.owner === this.seat && explored(s, this.seat, b.y * s.w + b.x));
    // The colony's boxed buildings, lying or carried, not yet being set up (the owner 11-09 09:38, 11-10 18:48: "add owned
    // boxed buildings to building panel so setting up a building can be planned from there").
    const boxes: { id: number; holds: BuildingKind }[] = [];
    const ownBox = (b: { id: number; holds?: BuildingKind; owner?: number }) => b.holds && b.owner === this.seat && !s.buildings.some((q) => q.box === b.id) && boxes.push({ id: b.id, holds: b.holds });
    for (const it of s.items) if (it.kind === "Kiste" && explored(s, this.seat, it.at)) ownBox(it);
    for (const g of s.gnomes) {
      if (g.box) ownBox(g.box);
      for (const h of g.inv) if (h.kind === "Kiste") ownBox(h);
    }
    const o = this.open;
    const sel = [...this.selected].join();
    // Its mood (atr_Mood): content, so-so, unhappy at the marks its face goes by (evt_zwerg_attribupdate_proc's
    // current_common_mood: good from 0.8, bad under 0.4).
    // The list draws the face by its own marks (ViWinSimpleFinder, re/decomp/hud-gnome-list.md): a smile from 66, so-so
    // from 34, sad under.
    const mood = (g: Gnome) => {
      const v = g.mood ?? 0.8;
      return v >= 0.66 ? 0 : v >= 0.34 ? 2 : 1;
    };
    const state = (g: Gnome) => (g.sleeping || !working(s, g) ? "moon" : g.job ? "sun" : "idle");
    const key =
      `${orig}:${this.rosterAll}:${!!this.font11}:${this.rosterTab}:${this.rosterOpen}:${sel}:${o?.k}:${o && "id" in o ? o.id : ""}:${[...this.peers].map(([n, p]) => `${n}=${p.sel}`).join(";")}|` +
      (this.rosterTab === "gnomes"
        ? mine.map((g) => `${g.id}:${g.name}:${Math.round(g.hp * 16)}:${state(g)}:${mood(g)}:${g.auto}:${g.baby}:${!!g.prefer}`).join()
        : builds.map((b) => `${b.id}:${b.kind}:${b.built}:${b.order?.item}:${b.worker}:${preferring(s, b).map((g) => g.id)}:${o?.k === "building" && o.id === b.id ? `${JSON.stringify(b.slots)}:${b.plan?.ticks ? Math.floor((b.work / b.plan.ticks) * 20) : 0}` : ""}`).join() + "|" + boxes.map((b) => `${b.id}:${b.holds}`).join());
    if (key === this.rosterKey) return;
    this.rosterKey = key;
    const tabs = document.createElement("div");
    tabs.className = "tabs";
    // Folded under a gnome's stats (a phone on its side): a tap on the tabs shows the list again, the stats closed.
    const unfold = () => this.roster.classList.contains("folded") && (this.close(), true);
    const tab = (id: "gnomes" | "buildings", sheet: string, title: string, to = id) => {
      const b = document.createElement("button");
      b.dataset.el = `roster-${to}`;
      b.title = title;
      b.className = this.rosterOpen && this.rosterTab === id ? "on" : "";
      void this.url(sheet).then((u) => u && (b.style.backgroundImage = `url(${u})`));
      b.addEventListener("click", () => (unfold(), (this.rosterTab = to), (this.rosterOpen = true), this.renderRoster(), this.relayout()));
      return b;
    };
    const arrow = document.createElement("button");
    arrow.className = "arrow";
    arrow.dataset.el = "roster-hide";
    arrow.title = this.rosterOpen ? tr("Hide the list") : tr("Show the list");
    void this.url(this.rosterOpen ? "buttons/LO_Pfeil_up" : "buttons/LO_Pfeil_down").then((u) => u && (arrow.style.backgroundImage = `url(${u})`));
    arrow.addEventListener("click", () => ((this.rosterOpen = unfold() || !this.rosterOpen), this.renderRoster(), this.relayout()));
    // The original's desktop shows one symbol over the list, the list's own (the cap over the gnomes, the house over
    // the buildings; The owner's shots), and a click on it turns to the other list; the arrow beside it hides the list.
    if (orig) {
      const other = this.rosterTab === "gnomes" ? "buildings" : "gnomes";
      tabs.append(tab(this.rosterTab, this.rosterTab === "gnomes" ? "buttons/LO_Finder_Z" : "buttons/LO_Finder_PS", other === "gnomes" ? tr("Gnomes") : tr("Buildings"), other), arrow);
    } else tabs.append(tab("gnomes", "buttons/LO_Finder_Z", tr("Gnomes")), tab("buildings", "buttons/LO_Finder_PS", tr("Buildings")), arrow);
    const parts: HTMLElement[] = [tabs];
    if (this.rosterOpen) {
      const list = document.createElement("div");
      list.className = "list";
      const gnomeRow = (g: Gnome) => {
          const r = document.createElement("div");
          // As the original's list (the owner's shot 2026-11-12, reference/original-gnome-stats-de.png): bold white names, a
          // woman's reddish, the one under the pointer green and underlined, the selected on a grey bar.
          r.className = `r${this.selected.has(g.id) ? " on" : ""}${g.female ? " f" : ""}${g.baby ? " baby" : ""}`;
          r.dataset.el = `roster-g${g.id}`;
          r.dataset.gnome = String(g.id);
          // (The cell: min(15, health% × 16 / 100), the finder's.)
          const life = Math.max(0, Math.min(15, Math.floor(g.hp * 16)));
          const st = state(g);
          const m = mood(g);
          r.append(
            this.kText(g.name, "n"),
            this.sprite("stateicons/energy", life % 4, Math.floor(life / 4), tr("Health"), "life"),
            st === "moon"
              ? this.sprite("stateicons/events", 3, 0, tr("Leisure time"))
              : this.sprite("stateicons/events", 0, st === "sun" ? 0 : 1, st === "sun" ? tr("At work") : tr("Jobless")),
            this.sprite("stateicons/events", m, 2, [tr("Content"), tr("Unhappy"), tr("So-so")][m]),
          );
          // Co-op: who else has it selected, beside its name.
          const by = [...this.peers].filter(([, p]) => p.sel.includes(g.id)).map(([n]) => n);
          if (by.length) r.querySelector(".n")!.after(Object.assign(document.createElement("span"), { className: "peer", textContent: by.join(", ") }));
          // The desktop: the finder's lock after the face for a gnome with a fixed workplace.
          const wp = orig ? builds.find((b) => b.id === g.prefer) : undefined;
          if (wp) r.append(this.sprite("stateicons/events", 3, 2, tr("Fixed workplace: %1", this.name(wp.kind))));
          if (!g.auto) r.append(this.sprite("stateicons/events", 3, 1, tr("Gears off: takes no jobs by itself")));
          // The finder's columns: the life icon at x 90, the work icon at 107, the face at 127, then the lock and the X.
          if (orig) [...r.querySelectorAll<HTMLElement>(".sp")].forEach((e, k) => (e.style.left = `${[90, 107, 127, 147, 167][k]}px`));
          r.addEventListener("click", (e) => {
            // A phone showing only the selected gnome's row over its stats: a tap on it brings the whole list back.
            if (this.roster.classList.contains("only") && this.selected.has(g.id)) return void ((this.rosterAll = sel), (this.rosterKey = ""), this.renderRoster(), this.relayout());
            if (e.shiftKey && this.selected.size) {
              if (this.selected.has(g.id) && this.selected.size > 1) {
                this.selected.delete(g.id);
                return this.show({ k: "gnome", id: [...this.selected].pop()! }, true);
              }
              this.selected.add(g.id);
              return this.show({ k: "gnome", id: g.id }, true);
            }
            this.show({ k: "gnome", id: g.id });
            // A phone: the view goes to it at once (a double tap is no finger's; The owner 2026-11-17 "lot of careful taps").
            if (this.phone() && this.extra("gnomeStep")) this.scene.centre(g.id);
          });
          r.addEventListener("dblclick", () => this.scene.centre(g.id));
          return r;
      };
      if (this.rosterTab === "gnomes") for (const g of mine) list.append(gnomeRow(g));
      else {
        // The finder's buildings (ViWinSimpleFinder): alphabetical, a kind that stands more than once numbered " (n)".
        const named = (b: Building) => this.name(b.kind);
        const sorted = orig ? [...builds].sort((p, q) => named(p).localeCompare(named(q)) || p.id - q.id) : builds;
        const nth = new Map<number, number>();
        for (const b of sorted) if (builds.filter((q) => q.kind === b.kind).length > 1) nth.set(b.id, sorted.filter((q) => q.kind === b.kind).indexOf(b) + 1);
        for (const b of sorted) {
          const r = document.createElement("div");
          // (Its colour: grey making nothing, light blue an order with nobody at it, green being worked.)
          const st = !b.order ? "" : b.worker ? " busy" : " blocked";
          const picked = o?.k === "building" && o.id === b.id;
          r.className = `${picked ? "r on" : "r"}${orig ? " b" : ""}${st}`;
          r.dataset.el = `roster-b${b.id}`;
          const ic = this.img(b.kind, this.name(b.kind));
          ic.classList.add("sp");
          const n = orig && nth.has(b.id) ? ` (${nth.get(b.id)})` : "";
          r.append(...(orig ? [] : [ic]), this.kText(named(b) + n + (b.built ? "" : ` (${tr("site")})`), "n"));
          r.addEventListener("click", () => ((this.selected.clear()), this.show({ k: "building", id: b.id }), this.scene.centre(b.id)));
          list.append(r);
          // One building selected: the finder adds its workers (as gnome rows), what it is making and its products
          // with their counts under it.
          if (!orig || !picked) continue;
          for (const id of new Set([b.worker, ...preferring(s, b).map((g) => g.id)].filter(Boolean))) {
            const g = s.gnomes.find((q) => q.id === id);
            if (g) list.append(gnomeRow(g));
          }
          const line = (text: string, count: string, cls: string) => {
            const d = document.createElement("div");
            d.className = `r x ${cls}`;
            d.append(this.kText(text, "n"));
            if (count) d.append(this.kText(count, "cnt"));
            list.append(d);
          };
          if (b.order) line(this.name(b.order.item), b.work > 0 && b.plan?.ticks ? `${Math.min(99, Math.floor((b.work / b.plan.ticks) * 100))}%` : "", "job");
          for (const [item, left] of Object.entries(b.slots)) if (left) line(this.name(item), left < 0 ? "oo" : String(left), b.order?.item === item ? "now" : left < 0 ? "ever" : "wait");
        }
      }
      if (this.rosterTab === "buildings")
        for (const b of boxes) {
          const r = document.createElement("div");
          r.className = `${o?.k === "box" && o.id === b.id ? "r on" : "r"}${orig ? " b" : ""}`;
          r.dataset.el = `roster-box${b.id}`;
          r.title = tr("Unpack: put it where it should stand");
          const ic = this.img(b.holds, this.name(b.holds));
          ic.classList.add("sp");
          r.append(...(orig ? [] : [ic]), this.kText(`${this.name(b.holds)} (${this.name("Kiste")})`, "n"));
          r.addEventListener("click", () => this.unpack(b.id, b.holds));
          list.append(r);
        }
      if (!list.children.length) list.append(Object.assign(document.createElement("div"), { className: "r", textContent: tr(this.rosterTab === "gnomes" ? "No gnomes." : "No buildings yet.") }));
      parts.push(list);
    }
    // The finder's window under the list (and the stats): drawn by relayout, which knows its height.
    if (orig) parts.push(this.finderFrame);
    this.roster.replaceChildren(...parts);
    this.roster.style.display = "";
    this.relayout();
  }

  /**
   * The desktop finder's window (ViWinSimpleFinder's draw, 0x5343b0): filled black at alpha 150, two 1 px outlines 5 and
   * 6 px in (0x46e1e1e1), each of their corners a 3 px L (0x78ffffff). It holds the list and, one gnome selected, the
   * stats under it (the info box, which then joins on).
   */
  private drawFinder() {
    const list = this.roster.querySelector<HTMLElement>(".list");
    // The stats are the finder's own rows: gone with the list folded away or turned to the buildings.
    this.info.classList.toggle("away", this.roster.classList.contains("orig") && (this.rosterTab !== "gnomes" || !this.rosterOpen));
    const stats = !this.info.classList.contains("away") && this.info.classList.contains("orig") && this.info.style.display !== "none" && this.open?.k === "gnome";
    this.roster.classList.toggle("joined", !!list && stats);
    const c = this.finderFrame;
    if (!list || !this.roster.classList.contains("orig")) return void (c.style.display = "none");
    // Folded away (a phone on its side with a gnome's stats): the window is the stats' alone, beside the zoom buttons.
    const folded = this.roster.classList.contains("folded");
    const host = folded && stats ? this.info : this.roster;
    if (c.parentElement !== host) host.append(c);
    c.style.top = host === this.info ? "0" : "";
    const h = folded ? (stats ? this.info.offsetHeight : 0) : list.offsetHeight + (stats ? this.info.offsetHeight : 0);
    c.style.display = "";
    c.style.height = `${h}px`;
    // A phone: no outlines and a lighter fill (the owner 11-15 21:10: "on phone drop the thick border and increase
    // transparency"; scaled up, the two lines read as a thick frame over the game).
    const bare = this.roster.classList.contains("pz");
    if (c.width === 170 && c.height === h && c.dataset.bare === String(bare)) return;
    c.width = 170;
    c.height = h;
    c.dataset.bare = String(bare);
    const g = c.getContext("2d");
    if (!g) return;
    g.fillStyle = bare ? "rgba(0,0,0,0.32)" : "rgba(0,0,0,0.588)";
    g.fillRect(0, 0, 170, h);
    for (const k of bare ? [] : [5, 6]) {
      const x0 = k, y0 = k, x1 = 170 - k - 1, y1 = h - k - 1;
      g.fillStyle = "rgba(225,225,225,0.275)";
      g.fillRect(x0, y0, x1 - x0 + 1, 1);
      g.fillRect(x0, y1, x1 - x0 + 1, 1);
      g.fillRect(x0, y0, 1, y1 - y0 + 1);
      g.fillRect(x1, y0, 1, y1 - y0 + 1);
      g.fillStyle = "rgba(255,255,255,0.47)";
      for (const [x, y, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
        g.fillRect(Math.min(x, x + 2 * dx), y, 3, 1);
        g.fillRect(x, Math.min(y, y + 2 * dy), 1, 3);
      }
    }
  }

  /**
   * A row of the desktop's stats as the original's (ViWinProperties, engine-re.md "The gnome stats window"; measured on
   * reference/original-gnome-selected-1280.jpg): the label at the left, a bar 50 px at x 110 as long as the value (a
   * need's bar Bar.tga, its colour the one at its value, red to green; an experience's Bar2.tga, blue) over BarBG's thin
   * line to the box's edge, and the number over the bar's left in the bar's colour, lighter.
   */
  private statRow(title: string, v: number, xp: boolean, text?: string): HTMLElement {
    const f = Math.max(0, Math.min(1, v));
    // The finder's colour for a value: R 100 + (1 - v) × 100, G 100 + v × 100, B 100; the number in it, the bar at half
    // its brightness (re/decomp/hud-gnome-list.md). An experience is blue on the owner's shot of the original.
    const [r, g, b] = xp ? [160, 166, 230] : [Math.round(100 + (1 - f) * 100), Math.round(100 + f * 100), 100];
    const d = document.createElement("div");
    d.className = xp ? "ol xp" : "ol";
    d.title = title;
    const bg = Object.assign(document.createElement("i"), { className: "bg" });
    const fill = Object.assign(document.createElement("i"), { className: "fill" });
    fill.style.width = `${Math.round(f * 50)}px`;
    fill.style.background = `rgb(${r >> 1},${g >> 1},${b >> 1})`;
    const val = this.kText(text ?? String(Math.round(f * 100)), "val");
    val.style.color = `rgb(${r},${g},${b})`;
    d.append(this.kText(title, "k"), bg, fill, val);
    return d;
  }

  /** The panel over the dock: the build list, a building (its site or its products), a gnome (its needs). */
  private renderPanel() {
    const s = this.s;
    const o = this.open;
    this.pieces(s ? o : null);
    if (!s || !o) return;
    const tr = this.ctx.tr;
    if (o.k === "lore") {
      // The steam cart's own row (tttitems_Dampflore {_Weiche_1 _Weiche_2 _Weiche_3 _Weiche_4 _Kamera}, switches:
      // set_prod_switchmode): a point lit is straight on (`trackswitch_n = !slot`), dark turns off; the camera's.
      const l = s.lore;
      if (!l?.known || l.wrecked) return this.close();
      const key = `lore:${l.sw.join("")}:${this.loreCam}`;
      if (key === this.panelKey) return;
      this.panelKey = key;
      const L = (k: string, fallback: string) => this.lmsgs.get(k)?.[document.documentElement.lang || "en"] ?? fallback;
      const head = document.createElement("div");
      head.className = "row";
      head.append(Object.assign(document.createElement("h3"), { textContent: tr("Steam cart"), style: "flex:1" }));
      const row = document.createElement("div");
      row.className = "row";
      for (const n of [1, 2, 3, 4]) row.append(this.switchTile(`lore-${n}`, `Weiche_${n}`, L(`_Weiche_${n}`, tr("Track switch %1", String(n))), l.sw[n - 1] === 0, () => this.ctx.send({ c: "lore", point: n, turn: l.sw[n - 1] === 0 })));
      row.append(this.tile("lore-camera", "Kamera", L("_Kamera", tr("Camera follows")), () => ((this.loreCam = !this.loreCam), this.renderPanel()), "", this.loreCam ? "on" : ""));
      this.panel.replaceChildren(head, row);
      this.mark();
      return;
    }
    if (o.k === "box") {
      // A box: what's in it and the unpack icon (Tutorial 1271a-c), or where it's being set up.
      const it = s.items.find((i) => i.id === o.id && i.kind === "Kiste");
      const site = s.buildings.find((b) => b.box === o.id);
      if (!it?.holds && !site) return this.close();
      const kind = (it?.holds ?? site!.kind) as BuildingKind;
      const key = `box${o.id}:${!!site}:${!!site && (site.built || site.progress > 0)}`;
      if (key === this.panelKey) return;
      this.panelKey = key;
      const head = document.createElement("div");
      head.className = "row";
      head.append(Object.assign(document.createElement("h3"), { textContent: tr("Box: %1", this.name(kind)), style: "flex:1" }));
      const parts: HTMLElement[] = [head];
      if (site) parts.push(Object.assign(document.createElement("div"), { className: "lbl", textContent: tr("A gnome carries it to its place and sets it up.") }));
      // Until the setting up has begun its place can be chosen again (the owner 11-09 10:40).
      if ((it?.owner ?? site?.owner) === this.seat && !(site && (site.built || site.progress > 0))) {
        const row = document.createElement("div");
        row.className = "row";
        row.append(this.tile("unpack", "unpack", tr("Unpack: put it where it should stand"), () => this.unpack(o.id, kind)));
        parts.push(row);
      }
      this.panel.replaceChildren(...parts);
      this.mark();
      return;
    }
    if (o.k === "gnome") {
      const g = s.gnomes.find((x) => x.id === o.id);
      if (!g) return this.close();
      const wp = workplaceOf(s, g);
      const key = `g${g.id}:${working(s, g)}:${Math.round(g.nutrition * 50)}:${Math.round(g.alertness * 50)}:${Math.round(g.hp * 50)}:${g.job?.j}:${g.sleeping}:${g.carry}:${g.inv.map((h) => h.id)}:${this.placing?.drop}:${this.dropping?.items}:${wp?.id}:${g.wait?.why}:${this.extra("workplaceInfo")}:${SKILLS.map((k) => Math.round((g.xp[k] ?? 0) * 100))}:${Math.round((g.mood ?? 0.8) * 100)}:${this.origHud()}:${!!this.font11}`;
      if (key === this.panelKey) return;
      this.panelKey = key;
      // The desktop with the original's font: its own rows (statRow); else the page's.
      const orig = this.origHud() && !!this.font11;
      this.info.classList.toggle("orig", orig);
      this.info.classList.toggle("pz", orig && this.phone());
      const need = (k: string, title: string, v: number) => {
        if (orig) return this.statRow(title, v, k.startsWith("xp-"));
        const d = document.createElement("div");
        // (The original's bar: a thin line under the number, green for a need, blue for an experience.)
        d.className = k.startsWith("xp-") ? "need xp" : "need";
        d.title = title;
        const bar = document.createElement("div");
        bar.className = "bar";
        const i = document.createElement("i");
        i.style.width = `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
        bar.append(i);
        // As the original's stats under the list (en-09): the name, the bar and the value of a hundred.
        d.append(Object.assign(document.createElement("span"), { className: "k", textContent: title }), bar, Object.assign(document.createElement("span"), { className: "v", textContent: String(Math.round(Math.max(0, Math.min(1, v)) * 100)) }));
        return d;
      };
      const time = g.baby ? tr("Baby") : working(s, g) ? tr("Working time") : tr("Leisure time");
      const doing = this.doing(g);
      // What another clan's gnome has on it stays its own business (the owner 11-09 12:14 "don't reveal enemies' inventory"):
      // its inventory isn't drawn below, and its line names only the weapon one sees in its hand.
      const carry = (g.carry && g.owner === this.seat ? ` · ${this.name(g.carry)}` : "") + (g.weapon ? ` · ${tr("armed: %1", this.name(g.weapon))}` : "") + (g.shield ? ` · ${tr("shield: %1", this.name(g.shield))}` : "");
      // The selected gnome's stats as the original's: small lines over the scene at the top right, under the gnome
      // list (en-09: "clicking a name shows health, nutrition, attention and mood"); no panel over the map.
      // The finder's status line is what it is doing ("Freizeit" in its free time, "frei" idle, walking, building...).
      const status = orig ? (g.baby || working(s, g) ? doing : time) : this.extra("doingLine") ? `${time} · ${doing}${carry}` : time;
      this.info.replaceChildren(
        orig ? this.kText(g.name, "ol") : Object.assign(document.createElement("h3"), { textContent: g.name }),
        orig ? this.kText(status, "ol") : Object.assign(document.createElement("div"), { className: "lbl", textContent: status }),
        need("health", tr("Health"), g.hp),
        need("food", tr("Nutrition"), g.nutrition),
        need("sleep", tr("Alertness"), g.alertness),
        need("mood", tr("Mood"), g.mood ?? 0.8),
      );
      // Its experience under the needs, as the original's list (the owner 11-08 18:09 "should show skills"; en-09 shot:
      // Wood, Food, Service... and "Sum n/100"; info_gnomes.tcl ccAttribbar exp_*).
      // On a phone too (the owner 11-08 22:35 "I need to see gnome skills in mobile").
      {
        let sum = 0;
        // In the engine's order of rows (genattribs.tcl's def_attrib order: food, wood, stone, metals, transport, alchemy
        // (exp_Energie), service, fight).
        // The finder (the desktop): up to five skills, the best first, the fighting sum left out (its parts are shown).
        if (orig) {
          const all: [string, number][] = [];
          for (const k of ["Nahrung", "Holz", "Stein", "Metall", "Transport", "Energie", "Service", "Kampf"] as const) {
            sum += g.xp[k] ?? 0;
            if (k !== "Kampf" && (g.xp[k] ?? 0) > 0.005) all.push([this.skillName(k), g.xp[k] ?? 0]);
          }
          for (const [k, v] of Object.entries(fightParts(g.xp))) if (v > 0.005) all.push([this.skillName(k), v]);
          for (const [k, v] of all.sort((p, q) => q[1] - p[1]).slice(0, 5)) this.info.append(need(`xp-${k}`, k, v));
        }
        for (const k of orig ? [] : (["Nahrung", "Holz", "Stein", "Metall", "Transport", "Energie", "Service", "Kampf"] as const)) {
          const v = g.xp[k] ?? 0;
          sum += v;
          // Only what it has more than 0.005 of (engine-re.md "The gnome stats window": the engine; a fresh gnome shows the sum
          // alone, one that worked wood "Wood 6, Food 0, Service 0"; The owner's shot
          // 2026-11-12, reference/original-gnome-stats-de.png).
          if (v > 0.005) this.info.append(need(`xp-${k}`, this.skillName(k), v));
        }
        // The fighting skills behind their sum, the ones it has (Schwertkampf, Zweihandkampf, Verteidigung,
        // Schusswaffen, Kungfu: engine-re.md "The gnome stats window").
        if (!orig) for (const [k, v] of Object.entries(fightParts(g.xp))) if (v > 0.005) this.info.append(need(`xp-${k}`, this.skillName(k), v));
        if (orig) this.info.append(this.statRow(tr("Sum"), sum, true, `${Math.round(sum * 100)}/100`));
        else {
          const d = document.createElement("div");
          d.className = "need sum";
          d.append(Object.assign(document.createElement("span"), { className: "k", textContent: tr("Sum") }), Object.assign(document.createElement("span"), { className: "v", textContent: `${Math.round(sum * 100)}/100` }));
          this.info.append(d);
        }
      }
      if (wp) {
        // The original's lock and the workshop's name (info_gnomes.tcl, S_Gelock); a click frees it.
        const place = this.name(wp.kind);
        const row = document.createElement("div");
        row.className = "face";
        row.dataset.el = "workplace";
        row.title = tr("Fixed workplace: %1 (tap to free)", place);
        row.append(this.img("lock", row.title), place);
        if (g.owner === this.seat) row.addEventListener("click", () => this.ctx.send({ c: "assign", gnome: g.id, building: wp.id }));
        // (The finder: "zugewiesen zu" and the place right under the status line.)
        if (orig) this.info.children[1].after(row);
        else this.info.append(row);
        if (g.wait && this.extra("workplaceInfo")) {
          const w = g.wait.why;
          const text = w in WAITS ? tr(WAITS[w], place) : tr(WAITS.lack, place, this.name(w));
          this.info.append(Object.assign(document.createElement("div"), { className: "lbl", textContent: text }));
        }
      }
      // Its inventory (ViWinInventory: six slots, one icon per thing, no stacking; the bottom left's row for a
      // selected gnome, en-10): tap things, then the spot to put them down.
      this.inv.replaceChildren();
      if (g.owner === this.seat) {
        const picked = this.placing?.gnome === g.id ? (this.placing.drop ?? []) : this.dropping?.gnome === g.id ? this.dropping.items : [];
        for (const h of g.inv) {
          const what = h.kind === "Kiste" && h.holds ? this.name(h.holds) : this.itemName(h);
          // What a click does, and its tooltip, from one choice: with Alt the thing is used (the map looked at), else
          // picked to be put down (the owner 11-15: Alt showed "Put down" over a thing it would eat).
          const act = (alt: boolean) => (alt && this.useOf(g, h) ? this.useOf(g, h)! : { title: tr("Put down: %1", what), run: () => this.invPick(g, h.id) });
          const t = this.tile(`inv-${h.id}`, h.kind === "Kiste" && h.holds ? h.holds : h.kind, act(this.alt).title, () => act(this.alt).run(), "", picked.includes(h.id) ? "on" : "");
          t.addEventListener("pointerenter", () => (t.title = act(this.alt).title));
          // A finger: the tap is the click, the held finger names it and offers both orders (2026-11-17 "inventory
          // management phone same semantic tap is a click long tap shows more buttons").
          this.holdOf.set(t, () => {
            const u = this.useOf(g, h);
            const acts = [{ icon: "buttons/smalldown", label: tr("Put down: %1", what), run: () => this.invPick(g, h.id) }];
            if (u) acts.push({ icon: u.icon, label: u.title, run: u.run });
            return { text: this.itemName(h) + this.weaponNeed(h.kind), acts };
          });
          this.inv.append(t);
        }
        // A boxed building shows the building's own icon (the owner 11-08 12:24, 18:15), not the set-up one.
        // The box it takes somewhere is in its inventory too (the model doesn't carry it in its hands).
        const box = g.carry === "Kiste" && g.box ? 1 : g.carry && g.carry !== "Kiste" ? 1 : 0;
        if (g.carry === "Kiste" && g.box) this.inv.append(this.tile("inv-box", g.box.holds, tr("Being taken to its place: %1", this.name(g.box.holds)), () => {}, "", "on"));
        // Whatever it hauls is in its inventory as well (the owner 11-08 19:10), not floating beside it.
        else if (g.carry && g.carry !== "Kiste") this.inv.append(this.tile("inv-carry", g.carry, tr("Being taken to its place: %1", this.name(g.carry)), () => {}, "", "on"));
        for (let k = g.inv.length + box; k < invSlots(g.inv); k++) this.inv.append(Object.assign(document.createElement("span"), { className: "slot" }));
        // (No more tiles than the original's six: a finger has the Alt order, eat or read, under its held finger
        // (holdOf above), not as a seventh tile that grew the window by a row and pushed it up whenever a thing was
        // picked; The owner 2026-11-17 19:09 "adding one more icon and moving the whole inventory around is definitely not
        // necessary".)
        // The desktop: the original's 3×2 slots (gui/inventoryslot), the hand that marks the hands' group, the name under it.
        if (this.classicHud() || this.phone()) {
          void this.url("inventoryslot").then((u) => u && this.inv.style.setProperty("--slotimg", `url(${u})`));
          const hand = document.createElement("img");
          hand.className = "hand";
          void this.url("Hand").then((u) => u && (hand.src = u));
          this.inv.append(hand, Object.assign(document.createElement("div"), { className: "who", textContent: g.name }));
          // A phone: the gnome before and after it in the list, either side of the slots, one tap each, the view brought
          // along; a swipe across the slots the same (2026-11-17 09:52: "look through all your gnomes one by one and
          // center on current gnome. Lot of careful taps on the gnome list").
          const stepped = this.phone() && this.extra("gnomeStep") && s.gnomes.filter((x) => x.owner === this.seat).length > 1;
          this.inv.classList.toggle("stepped", stepped);
          if (stepped) for (const by of [-1, 1] as const) this.inv.append(this.stepButton(by, "gnome", () => this.nextGnome(by)));
        }
      }
      this.relayout();
      return;
    }
    const b = s.buildings.find((x) => x.id === o.id);
    if (!b) return this.close();
    const def = BUILDINGS[b.kind];
    const key = `b${b.id}:${b.built}:${b.box}:${b.pack}:${JSON.stringify(b.have)}:${Math.round(b.progress / 10)}:${Math.round(b.work / 10)}:${JSON.stringify(b.order)}:${b.door}:${JSON.stringify(b.slots)}:${JSON.stringify(this.slotRow(s, b))}:${preferring(s, b).map((g) => g.id)}:${this.extra("workplaceInfo")}:${this.heldSlots(s)}`;
    if (key === this.panelKey) return;
    this.panelKey = key;
    const head = document.createElement("div");
    head.className = "row";
    head.append(Object.assign(document.createElement("h3"), { textContent: this.name(b.kind), style: "flex:1" }));
    // The pack icon (genericprod packtobox; Tutorial 1001p); a site's cross calls it off and leaves the box.
    // It is one more cell of the icon grid where there is one (the owner 11-08 14:17), else beside the name.
    const pack = b.owner === this.seat && b.built && b.kind !== "TitanicPumpe" ? this.crossed(this.tile("pack", "pack", b.pack ? tr("Don't pack it") : tr("Pack it into its box"), () => this.ctx.send({ c: "pack", building: b.id }), "", b.pack ? "on" : ""), this.heldSlots(s).includes(31)) : null;
    const packAside = this.phone() && this.root.clientWidth < 470;
    this.aside.replaceChildren(...(pack && packAside ? [pack] : []));
    if (pack && !packAside && (b.pack || !def.items.length)) head.append(pack);
    if (b.owner === this.seat && !b.built) head.append(this.tile("demolish", "demolish", tr("Don't set it up"), () => (this.ctx.send({ c: "demolish", building: b.id }), this.close())));
    // A phone: the building before and after it in the list at the two ends of its name's row (the same spots whatever else is on it), as the gnome's (settings gnomeStep).
    if (this.phone() && this.extra("gnomeStep") && s.buildings.filter((x) => x.owner === this.seat).length > 1) {
      head.classList.add("stepped");
      head.prepend(this.stepButton(-1, "building", () => this.nextBuilding(-1)));
      head.append(this.stepButton(1, "building", () => this.nextBuilding(1)));
    }
    const parts: HTMLElement[] = [head];
    // Another clan's (the Peacers' camp and village): what it is and whose, nothing to order or set (the rules refuse it
    // anyway; The owner 2026-11-17 00:02: "i can pick peacers buildings and give orders ... game thinks they are mine").
    if (b.owner !== this.seat) {
      const whose = b.owner >= 8 ? (s.clans[b.owner - 8]?.name ?? "") : "";
      parts.push(Object.assign(document.createElement("div"), { className: "lbl", textContent: whose ? tr("Belongs to the %1 clan.", whose) : tr("Not yours.") }));
      this.panel.replaceChildren(...parts);
      this.mark();
      return;
    }
    const bar = () => {
      const bar = document.createElement("div");
      bar.className = "bar";
      const i = document.createElement("i");
      i.style.width = `${Math.round(Math.min(1, b.progress / setupTicks(b.kind)) * 100)}%`;
      bar.append(i);
      return bar;
    };
    if (!b.built) {
      parts.push(Object.assign(document.createElement("div"), { className: "lbl", textContent: b.box ? tr("Waiting for its box: a gnome carries it here.") : tr("Being set up.") }), bar());
    } else if (b.pack) {
      parts.push(Object.assign(document.createElement("div"), { className: "lbl", textContent: tr("Being packed into its box.") }), bar());
    } else if (b.kind === "Wachhaus") {
      // The guard house's three switches (tttitems_Wachhaus; one at a time, the one that is on turns it off again).
      const row = document.createElement("div");
      row.className = "row";
      const sw: [GuardMode, string, string][] = [["near", "Bewachen_Nah", tr("Guard at the house")], ["mid", "Bewachen_Mittel", tr("Guard a little way out")], ["far", "Bewachen_Weit", tr("Guard far out")]];
      for (const [m, key, title] of sw) row.append(this.switchTile(`guard-${m}`, key, title, b.guard === m, () => this.ctx.send({ c: "guard", building: b.id, mode: b.guard === m ? null : m })));
      parts.push(row);
    } else if (ENERGY[b.kind]) {
      // An energy source's store (laufrad.tcl: it asks for its caps by itself, so the tile is no order): how much of
      // its most it holds, as the bar over the icon and the number on it.
      const e = ENERGY[b.kind]!;
      const row = document.createElement("div");
      row.className = "row";
      // (A source nobody feeds, the water wheel, shows the same symbol: Energie_ has the treadmill's picture.)
      const product = e.product ?? "Energie";
      const tile = this.tile("energy", product, tr("Energy: %1 of %2", String(energyOf(b)), String(e.max)), () => {}, String(energyOf(b)), b.work > 0 ? "on" : "");
      tile.append(Object.assign(document.createElement("i"), { className: "prog", style: `width:${Math.round((energyOf(b) / e.max) * 100)}%` }));
      const wrap = document.createElement("div");
      wrap.append(tile, ...(e.product ? [this.matsRow(productMaterial(e.product))] : []));
      row.append(wrap);
      parts.push(row);
    } else if (b.kind === "Lager") {
      // The store's five switches in its row (tttitems_Lager; each on or off, lager.tcl evt_btn_on), the original's icons.
      const row = document.createElement("div");
      row.className = "row";
      const sw: [StoreKind, string, string][] = [["boxes", "Kisten_einlagern", tr("Store boxes")], ["food", "Nahrung_einlagern", tr("Store food")], ["mushrooms", "Pilze_einlagern", tr("Store mushroom stems and caps")], ["raw", "Rohmineralien_einlagern", tr("Store ores")], ["minerals", "Mineralien_einlagern", tr("Store stone and metals")]];
      for (const [k, key, title] of sw) {
        const on = !!b.store?.includes(k);
        row.append(this.switchTile(`store-${k}`, key, title, on, () => this.ctx.send({ c: "store", building: b.id, kind: k, on: !on })));
      }
      parts.push(row);
    } else if (isDoor(b.kind)) {
      // The door's three switches in its row (tttitems_Holztuer {_Offen _Verschlossen _Automatisch}; one is on).
      const row = document.createElement("div");
      row.className = "row";
      const mode = b.door ?? "auto";
      const sw: [DoorMode, string, string][] = [["open", "offen", tr("Open to everyone")], ["closed", "verschlossen", tr("Locked")], ["auto", "automatisch", tr("Opens for friends only")]];
      for (const [m, key, title] of sw) row.append(this.switchTile(`door-${m}`, key, title, mode === m, () => this.ctx.send({ c: "door", building: b.id, mode: m })));
      parts.push(row);
    } else if (def.items.length) {
      const row = document.createElement("div");
      row.className = "row";
      // The icon row (info_prods.tcl, Tutorial 1272c-p): white can be made now, red lacks material; a question mark
      // is an invention, white when a gnome knows enough, red when not; the count on it (10 = "oo", endless); the one
      // being worked lit. A click adds one, a right click (a held finger) takes one away.
      for (const slot of this.slotRow(s, b)) {
        const { item, known, red, yellow, count } = slot;
        const mats = productMaterial(item);
        // How to change the count lives in the tile's title, not in a line of text (the owner 11-08 14:17).
        const how = this.ctx.layout().touch ? tr("Tap: one more; hold: what it is, and one less.") : tr("Click: one more; right-click: one less.");
        const title = (!known ? tr("Invent: %1", this.name(item)) : `${this.name(item)}: ${this.materials(mats)}`) + " · " + how;
        const more = !known ? (count ? 0 : 1) : count < 0 ? -1 : count + 1 >= 10 ? -1 : count + 1;
        const less = !known ? 0 : count < 0 ? 9 : Math.max(0, count - 1);
        // A switching workshop (the farm, the bar): a known product is on or off, one at a time, with the original's
        // state light on its icon (2026-11-17 21:34 "Farm currently set to hamster should have an light indicator
        // next to hamster symbol"); on is while it is ordered or the farm breeds it.
        const switched = known && SWITCHED.includes(b.kind);
        const lit = count !== 0 || b.breeds?.item === item;
        const flip = () => {
          if (lit) return this.ctx.send({ c: "order", building: b.id, item, count: 0 });
          for (const [k, n] of Object.entries(b.slots)) if (n && k !== item) this.ctx.send({ c: "order", building: b.id, item: k, count: 0 });
          this.ctx.send({ c: "order", building: b.id, item, count: 1 });
        };
        const tile = this.crossed(
          switched
            ? this.switchTile(`make-${item}`, item, `${this.name(item)}: ${this.materials(mats)}`, lit, flip, red ? "red" : yellow ? "yellow" : "")
            : this.tile(`make-${item}`, item, title, () => this.ctx.send({ c: "order", building: b.id, item, count: more }), count < 0 ? "∞" : count ? String(count) : "", [b.order?.item === item ? "on" : "", red ? "red" : yellow ? "yellow" : ""].join(" ")),
          this.heldSlots(s).includes(slotOf(b.kind, item)),
        );
        // The one being made shows its progress over the icon (the panel's icon +0x6c, 0..100).
        if (b.order?.item === item && b.work > 0) {
          // An invention takes as long as its thinker's plan (inventTicks); the one at the bench thinks.
          const thinker = this.s?.gnomes.find((g) => g.job?.j === "make" && g.job.building === b.id);
          const len = known ? (b.plan?.ticks ?? (item in BUILDINGS ? BUILDINGS[item as BuildingKind].build : PRODUCTS[item as ItemKind]?.time ?? 1) * TICKS_PER_S) : thinker ? inventTicks(thinker, item) : 214;
          tile.append(Object.assign(document.createElement("i"), { className: "prog", style: `width:${Math.round(Math.min(1, b.work / len) * 100)}%` }));
        }
        // The status line names it as the original's icon caption does: the name, what it takes, and what inventing
        // it needs (genericprod.tcl tttmaterial_* / tttinvent_*).
        const needs = (item in BUILDINGS ? INVENT[item as BuildingKind] : PRODUCTS[item as ItemKind]?.invent) ?? {};
        const need = Object.entries(needs).map(([k, v]) => `${this.skillName(k)} ${Math.round(v * 100)}`).join(", ");
        tile.dataset.status = [this.name(item), this.materials(mats), !known && need ? tr("Inventing needs: %1", need) : ""].filter(Boolean).join(" · ");
        // One less: the right click; a finger's hold shows what it is (holdTip), with one less on it.
        const fewer = () => this.ctx.send({ c: "order", building: b.id, item, count: less });
        if (count && !switched) this.lessOf.set(tile, fewer);
        tile.addEventListener("contextmenu", (e) => (e.preventDefault(), count && !switched && !(this.touchDown && this.extra("holdInfo")) && fewer()));
        if (!known) tile.append(this.img("question", "?"));
        const wrap = document.createElement("div");
        wrap.append(tile, !known ? Object.assign(document.createElement("div"), { className: "mats", textContent: "?" }) : this.matsRow(mats));
        row.append(wrap);
      }
      if (pack && !packAside) {
        const wrap = document.createElement("div");
        wrap.append(pack, Object.assign(document.createElement("div"), { className: "mats" }));
        row.append(wrap);
      }
      parts.push(row);
      const own = this.extra("workplaceInfo") ? preferring(s, b)[0] : null;
      if (own) {
        // Its own gnome's face (an addition: the original shows the workplace only on the gnome's page).
        const row = document.createElement("div");
        row.className = "face";
        row.dataset.el = "assigned";
        row.title = tr("%1 works here (tap to select)", own.name);
        row.append(this.img("lock", row.title), this.img("gnomes", own.name), own.name);
        row.addEventListener("click", () => (this.scene.centre(own.id), this.show({ k: "gnome", id: own.id })));
        parts.push(row);
      } else if (b.owner === this.seat && !this.ctx.layout().touch) parts.push(Object.assign(document.createElement("div"), { className: "lbl", textContent: tr("Alt-click it with a gnome selected to make it the gnome's workplace.") }));
    } else if (b.kind === "Zelt") parts.push(Object.assign(document.createElement("div"), { className: "lbl", textContent: b.sleeper ? tr("Someone sleeps here.") : tr("A gnome sleeps better in a tent.") }));
    this.panel.replaceChildren(...parts);
    this.mark();
  }

  /** A workshop's icon row: what it makes or can invent, whether each is red, and its count. */
  private slotRow(s: State, b: Building): { item: string; known: boolean; red: boolean; yellow: boolean; count: number }[] {
    const p = sideOf(s, b.owner);
    const out: { item: string; known: boolean; red: boolean; yellow: boolean; count: number }[] = [];
    // Yellow (the manual): it could be made, but every gnome who would is at leisure now.
    const nobody = !s.gnomes.some((g) => g.owner === b.owner && g.auto && working(s, g));
    // What the colony has in sight (and the workshop has in it already).
    const have = (k: ItemKind) => s.items.filter((i) => i.kind === k && seen(s, b.owner, i.at)).length + s.gnomes.filter((g) => g.owner === b.owner && g.carry === k).length + (b.have[k] ?? 0);
    for (const item of offers(s, b.owner, b.kind)) {
      const known = p.known.includes(item);
      if (!known && !inventNeed(item)) continue;
      const red = known ? Object.entries(productMaterial(item)).some(([k, n]) => have(k as ItemKind) < n) : !inventable(s, b.owner, item);
      out.push({ item, known, red, yellow: !red && nobody, count: b.slots[item] ?? 0 });
    }
    return out;
  }

  private skillName(k: string): string {
    const tr = this.ctx.tr;
    return ({ Holz: tr("Wood"), Nahrung: tr("Food"), Stein: tr("Stone"), Metall: tr("Metals"), Energie: tr("Alchemy"), Transport: tr("Transport"), Kampf: tr("Fighting"), Service: tr("Service"), F_Kungfu: tr("Kungfu"), F_Sword: tr("Sword fighting"), F_Twohanded: tr("Two-handed fighting"), F_Defense: tr("Defence"), F_Ballistic: tr("Firearms") } as Record<string, string>)[k] ?? k;
  }

  /**
   * The bottom-centre status line over the windows' icons too (the original's icon captions: a building's products,
   * the inventory, the dig menu): the icon's status, else its title.
   */
  private statusOver(e: PointerEvent) {
    if (!this.classicHud() || e.pointerType !== "mouse") return;
    const el = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-status], button[title]");
    if (!el || !(this.panel.contains(el) || this.inv.contains(el) || this.caveRow.contains(el))) return;
    const text = el.dataset.status ?? el.title;
    this.hoverLine.textContent = text;
    this.hoverLine.style.display = text ? "block" : "none";
  }

  private materials(m: Partial<Record<ItemKind, number>>): string {
    return Object.entries(m)
      .map(([k, n]) => `${n} ${this.name(k)}`)
      .join(", ");
  }

  private matsRow(m: Partial<Record<ItemKind, number>>): HTMLElement {
    const d = document.createElement("div");
    d.className = "mats";
    for (const [k, n] of Object.entries(m)) d.append(String(n), this.img(k, this.name(k)));
    return d;
  }

  // ---- layout ------------------------------------------------------------------------------------------------

  relayout(): void {
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    // A scene plays in the original's screen: the whole window, or on one narrower than its 4:3 (an upright phone) a 4:3
    // across the width, black above and below (2026-12-03 "for vertical screen cutscenes you can still cut to fixed
    // aspect ratio envelope"): the scripts frame their shots for that screen, and an upright one saw a third of it
    // across, the camera chasing speakers and things summoned (jungle3d showPlace). Inside it the engine's movie bars
    // (MOVIE_BAR) leave the picture between them, as the original's did inside its 4:3. The close button stands above
    // the picture, the lines below it (placeCutLines).
    const boxed = !!this.cut && w * 3 < h * 4;
    const ch = boxed ? Math.round((w * 3) / 4) : h;
    this.sceneBox = { top: boxed ? Math.round((h - ch) / 2) : 0, h: ch };
    for (const el of [this.canvas, this.bars]) Object.assign(el.style, boxed ? { top: `${this.sceneBox.top}px`, height: `${ch}px` } : { top: "", height: "" });
    this.root.classList.toggle("boxed", boxed);
    this.scene.resize(Math.max(1, w), Math.max(1, ch));
    const L = this.ctx.layout();
    const { safe } = L;
    // A phone shows only zoom on the side (2026-11-08 11:14: the minimal HUD, no quests button).
    const quests = this.side.querySelector<HTMLElement>('[data-el="quests"]');
    if (quests) quests.style.display = L.kind === "phone" || L.kind === "upright" ? "none" : "";
    // One small dig button on a phone; its row holds the tunnel, the eraser and the caves (2026-11-08 12:15).
    const phone = L.kind === "phone" || L.kind === "upright";
    const undig = this.dock.querySelector<HTMLElement>('[data-el="undig"]');
    if (undig) undig.style.display = phone ? "none" : "";
    this.dock.querySelector('[data-el="dig"]')?.classList.toggle("small", phone);
    this.mark();
    // The dock along the bottom (one-handed: at the thumb's side), zoom on the other side above it, the stock under
    // the page's ☰ at the top left, the panel above the dock.
    const left = safe.left + 8;
    const right = safe.right + 8;
    // Above the page's status line (bottom centre) when it is shown.
    const bottom = safe.bottom + (this.extra("statusLine") ? 40 : 10);
    const oneHand = L.hand;
    Object.assign(this.dock.style, { left: "", right: "", transform: "", bottom: `${bottom}px` });
    if (oneHand === "left") this.dock.style.left = `${left}px`;
    else if (oneHand === "right") this.dock.style.right = `${right}px`;
    else Object.assign(this.dock.style, { left: "50%", transform: "translateX(-50%)" });
    // The desktop as the original's: the dig menu in the caves' row, no dock, no quests or zoom bubbles (the wheel and
    // the keys zoom, F7 opens the quests, Tab steps through the gnomes).
    const flat = this.classicHud();
    // A phone keeps its own one-thumb layout but in the desktop's look (2026-11-08 16:59): bare icons as the
    // original's (big enough for a thumb, no bubbles) and the frame's key lines along the top and the bottom.
    this.border.style.display = flat || phone ? "block" : "none";
    this.border.classList.toggle("thin", phone);
    for (const el of [this.dock, this.caveRow]) el.classList.toggle("thumb", phone);
    // A phone's inventory is the desktop's own (3 by 2 slots, the hand, the name), a thumb's size (2026-11-11 21:53).
    this.inv.classList.toggle("classic", flat || phone);
    this.inv.classList.toggle("big", phone);
    // A phone's stats are the desktop's own box (the original's, en-09), see-through (2026-11-11 22:09).
    this.info.classList.toggle("classic", flat || phone);
    this.info.classList.toggle("clear", phone && !this.info.classList.contains("orig"));
    this.dock.style.display = flat || phone ? "none" : "";
    this.caveRow.classList.toggle("classic", flat);
    for (const k of ["zoomIn", "zoomOut", "quests"]) {
      const z = this.side.querySelector<HTMLElement>(`[data-el="${k}"]`);
      if (z && flat) z.style.display = "none";
      else if (z && k !== "quests") z.style.display = "";
    }
    // A phone has no dock: its bottom window stands on the bottom edge between the map and the clock, or over them
    // where the screen is too narrow for that (upright).
    const narrow = w < 470;
    const dockH = phone ? (narrow ? 84 : -8) : 60;
    // The clock bottom right as the original's (on the thumb's side's opposite when one-handed on the right).
    // A phone: a small clock that opens big on a tap (the owner 11-08 17:57).
    this.clock.compact = phone;
    if (!phone && this.clock.big) this.clockBig(false);
    const clockPx = phone ? (this.clock.big ? Math.round(Math.min(w, h) * 0.72) : Math.min(84, Math.round(Math.min(w, h) * 0.2))) : Math.min(150, Math.round(Math.min(w, h) * 0.22));
    this.clock.resize(clockPx);
    Object.assign(this.clock.el.style, { width: `${clockPx}px`, left: "", right: "", top: "", transform: "", bottom: `${phone ? safe.bottom + 2 : bottom + (narrow ? dockH + 12 : 0)}px` });
    if (phone && this.clock.big) Object.assign(this.clock.el.style, { left: "50%", top: "50%", bottom: "", transform: "translate(-50%,-50%)" });
    else if (oneHand === "right") this.clock.el.style.left = `${left + 12}px`;
    else this.clock.el.style.right = `${right}px`;
    Object.assign(this.side.style, { left: "", right: "", bottom: `${bottom + (narrow ? dockH + 12 : 0) + clockPx + 24}px` });
    // A phone: zoom at the left by the map, where it is looked for (2026-11-11 21:23).
    if (phone) Object.assign(this.side.style, { left: `${safe.left + 2}px`, bottom: `${safe.bottom + 92}px` });
    else if (oneHand === "right") this.side.style.left = `${left}px`;
    else this.side.style.right = `${right}px`;
    Object.assign(this.stock.style, { left: `${left}px`, top: `${this.hudTop()}px` });
    // An upright phone: the speech in fewer, smaller lines, so it covers less of the scene (the owner 11-08 11:13).
    this.storyBox.classList.toggle("compact", w < 600);
    // The story's lines under the stock, across the top: out of the way of the dock and the panel. A scene's under its
    // picture (placeCutLines).
    if (this.cut) this.placeCutLines();
    else Object.assign(this.storyBox.style, { top: `${this.hudTop() + (this.extra("stockBar") ? 52 : 0)}px`, bottom: "" });
    Object.assign(this.panel.style, {
      left: `${left}px`,
      // On a narrow screen the zoom buttons stand beside it.
      right: narrow ? `${right + Math.max(60, clockPx + 16)}px` : "",
      maxWidth: `${Math.max(200, w - left - right - (narrow ? 0 : 70))}px`,
      bottom: `${bottom + dockH + 12 + (narrow ? 0 : 0)}px`,
      maxHeight: `${Math.max(120, h - bottom - dockH - 140)}px`,
      overflowY: "auto",
    });
    // The desktop: the building's window where the original's bottom window sits, right of the ring map and clear
    // of the clock (BOTTOM_MENU_RE §1-2: x 195, the dig row's place; The owner 18:08 "hidden behind the hud").
    // The phone the same bare row (the owner 18:21 "mobile version should match"), its icons a thumb's size.
    this.panel.classList.toggle("classic", flat || phone);
    this.panel.classList.toggle("big", !flat && phone);
    if (flat) Object.assign(this.panel.style, { left: `${safe.left + 188}px`, right: "", bottom: `${safe.bottom + 2}px`, maxWidth: `${Math.max(240, w - safe.left - 188 - right - clockPx - 24)}px` });
    Object.assign(this.caveRow.style, { left: this.dock.style.left, right: this.dock.style.right, transform: this.dock.style.transform, bottom: `${bottom + dockH + 8}px`, width: "", maxWidth: "" });
    if (flat) Object.assign(this.caveRow.style, { left: `${safe.left + 195}px`, right: "", transform: "", bottom: `${safe.bottom + 25}px`, width: "", maxWidth: "" });
    // On the bottom edge, in the middle of the room between the map and the clock (2026-11-11 21:53: "at the bottom
    // between the minimap and the clock ... rather than floating and leaving this empty space below it").
    const root0 = this.root.getBoundingClientRect();
    const mapR = this.minimap.getBoundingClientRect();
    const clockR = this.clock.el.getBoundingClientRect();
    const clockLeft = clockR.width && clockR.left - root0.left < w / 2;
    const spanL = Math.max(safe.left + 4, mapR.width && !this.minimap.classList.contains("big") ? mapR.right - root0.left + 4 : 0, clockLeft ? clockR.right - root0.left + 4 : 0);
    const spanR = clockLeft || !clockR.width || this.clock.big ? w - right - 4 : clockR.left - root0.left - 4;
    const mid = (spanL + spanR) / 2;
    if (phone) {
      Object.assign(this.caveRow.style, { left: `${mid}px`, right: "", transform: "translateX(-50%)", bottom: `${safe.bottom + 6}px`, width: "max-content", maxWidth: `${Math.max(140, spanR - spanL)}px` });
      // (In one row, as sideways, the close mark stays last, after the caves.)
      this.caveRow.classList.toggle("rows", spanR - spanL < 7 * 64);
      Object.assign(this.panel.style, { left: `${spanL}px`, right: `${w - spanR}px`, maxWidth: "", bottom: `${safe.bottom + 4}px` });
    }
    // A cutscene's skip under the page's Feedback button, clear of a sideways phone's right-hand strip.
    Object.assign(this.skipCut.style, { right: `${right}px`, top: `${this.hudTop()}px` });
    // A phone's newsticker: across the top between ☰ and Feedback, clear of the right-hand strip when sideways.
    // Under a punch hole nothing can be read: the strip goes just below it (2026-11-11), ☰ and Feedback beside it.
    // The original's menu symbol: at the top left, beside the page's ☰ (which has the original's own corner).
    // (One-handed: the page's twins stand side by side at that hand's corner, so the symbol and the ticker move over.)
    const twins = L.hand === "left" ? 146 : L.hand === "right" ? 8 : 54;
    const gm = phone ? { x: safe.left + twins, y: this.tickerTop() - 8, w: 80, h: 40 } : { x: 44, y: 2, w: 100, h: 50 };
    Object.assign(this.gameMenuB.style, { left: `${gm.x}px`, top: `${gm.y}px`, width: `${gm.w}px`, height: `${gm.h}px`, display: this.cut ? "none" : "" });
    Object.assign(this.gameMenu.style, { left: `${gm.x}px`, top: `${gm.y + gm.h - 12}px` });
    // A phone: the same list, half as big again, so a thumb hits an entry.
    this.gameMenu.style.setProperty("--gk", phone ? "1.5" : "1");
    Object.assign(this.ticker.style, phone ? { left: `${safe.left + twins + 78}px`, right: `${safe.right + (L.hand === "right" ? 146 : L.hand === "left" ? 8 : 58)}px`, top: `${this.tickerTop()}px` } : { left: "", right: "", top: "" });
    // The gnome's stats at the top right, under the page's Feedback button; its inventory just above the dock.
    const top = this.hudTop();
    // The desktop: the list's tabs in the frame's top bar, the list just under it, as the original's (clear of Feedback).
    // (The finder's own place: its window at the screen's right less 180, 40 down, its symbol at the top: re/decomp/hud-gnome-list.md.)
    Object.assign(this.roster.style, flat ? { right: `${safe.right + 10}px`, top: `${safe.top}px` } : { right: `${right}px`, top: `${top}px` });
    // A phone on its side has no room for the list and a gnome's stats one under the other: while the stats show, the
    // list folds away (its tabs stay; the stats are headed by the gnome's name) and the inventory moves left of them.
    const folded = this.foldRoster();
    this.roster.classList.toggle("folded", folded);
    const shown = this.roster.style.display !== "none";
    // (A phone's finder is drawn FINDER_ZOOM times as big: a transform, so its boxes measure unscaled.)
    const zk = this.roster.classList.contains("pz") ? FINDER_ZOOM : 1;
    const under = shown ? this.roster.offsetHeight * zk + 8 : 0;
    // The story's lines in the room left of the list; where that room is too narrow for them, across the top with the
    // list and the stats under them while they show (an upright phone: the Introduction's guide talks all through her
    // lessons, and her lines stood a word to a row beside the list, 2026-12-03).
    const rw = shown ? this.roster.offsetWidth * zk + right + 8 : 0;
    const across = shown && !this.cut && !flat && this.storyBox.style.display !== "none" && w - rw - 24 < 300;
    // (In a cutscene the list is hidden with the rest of the interface: the lines have the whole width, placeCutLines.)
    if (!this.cut) Object.assign(this.storyBox.style, shown && !across ? { left: `${(w - rw) / 2}px`, width: `min(760px, ${w - rw - 24}px)` } : { left: "", width: "" });
    const down = across ? this.storyBox.offsetHeight + 8 : 0;
    if (down) this.roster.style.top = `${top + down}px`;
    Object.assign(this.info.style, { right: `${right}px`, top: `${top + down + under}px` });
    // Folded: the stats left of the zoom buttons, which stand above the clock at the right edge.
    if (folded) this.info.style.right = `${right + this.side.offsetWidth + 8}px`;
    // The desktop: the stats in the list's own box, right under its rows (the original's, en-09).
    if (flat) Object.assign(this.info.style, { right: this.roster.style.right, top: `${this.roster.offsetTop + this.roster.offsetHeight}px` });
    // A phone: the same box under the list, as wide as it (beside the zoom when the list is folded away).
    if (phone && !folded && shown) Object.assign(this.info.style, { top: `${this.roster.offsetTop + this.roster.offsetHeight * zk}px`, width: `${this.roster.offsetWidth}px` });
    else this.info.style.width = "";
    if (flat || phone) this.drawFinder();
    Object.assign(this.inv.style, { left: "", right: "", transform: "", bottom: `${bottom + dockH + 8}px` });
    if (oneHand === "left") this.inv.style.left = `${left}px`;
    else if (oneHand === "right") this.inv.style.right = `${right}px`;
    else if (flat) Object.assign(this.inv.style, { left: `${safe.left + 188}px`, bottom: `${safe.bottom + 10}px` });
    // A phone on its side: by the map, clear of the stats at the right.
    else if (folded) Object.assign(this.inv.style, { left: `${spanL + 12}px`, bottom: `${safe.bottom + 4}px` });
    else if (phone) Object.assign(this.inv.style, { left: `${mid}px`, transform: "translateX(-50%)", bottom: `${safe.bottom + 4}px` });
    else Object.assign(this.inv.style, { left: narrow ? `${left}px` : "50%", transform: narrow ? "" : "translateX(-50%)" });
    // The gnome's window and its stats never one over the other: on a short one-handed phone both stood at the right
    // edge, the slots over the stats' numbers; the window goes left of the stats then.
    if (phone && this.info.style.display !== "none" && this.inv.style.display !== "none") {
      const a = this.inv.getBoundingClientRect();
      const b = this.info.getBoundingClientRect();
      if (a.width && b.width && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) Object.assign(this.inv.style, { left: "", transform: "", right: `${root0.right - b.left + 8}px` });
    }
    // The original's menu windows: in the middle of a desktop; on a phone the screen's width, under ☰ and the
    // newsticker and above the bottom edge's buttons. Its table columns shrink with it (--dk), its words stay readable.
    if (this.doc.page) {
      // A desktop: the engine's own box, 600 wide and the screen less 140 high, 30 from the top (engine-re.md).
      // The drawn tech tree's window is the screen less 50 at every edge.
      const wide = this.doc.wide;
      const dw = phone ? w - safe.left - safe.right - 12 : wide ? w - 100 : Math.min(600, w - 40);
      const dTop = phone ? this.tickerTop() + 40 : wide ? 50 : 30;
      const dBottom = phone ? safe.bottom + 78 : wide ? 50 : 110;
      Object.assign(this.doc.el.style, { left: `${phone ? safe.left + 6 : Math.round((w - dw) / 2)}px`, width: `${dw}px`, top: `${dTop}px`, height: `${Math.max(160, h - dTop - dBottom)}px` });
      this.doc.el.classList.toggle("phone", phone);
      this.doc.el.style.setProperty("--dk", String(Math.max(0.74, Math.min(1, (dw - 40) / 560))));
      for (const [k, v] of [["--f0", phone ? 13 : 11], ["--f1", phone ? 15 : 15], ["--f2", phone ? 20 : 21], ["--f4", phone ? 28 : 35]] as const) this.doc.el.style.setProperty(k, `${v}px`);
    }
    this.fitPanel();
    this.placeClose();
  }

  /**
   * The close mark (and a narrow phone's pack icon) by whichever window is in the bottom place, placed again after
   * every change of that window, not only when the screen changes: a window that shrank (a building packed, its
   * products gone) had left the mark where its old top had been (2026-11-17 20:36 "the closing cross still in
   * wrong spot too high").
   */
  private placeClose() {
    const phone = this.phone();
    const root = this.root.getBoundingClientRect();
    const clockR = this.clock.el.getBoundingClientRect();
    // An upright phone's building window: its pack icon on the side above the clock and the close mark over it, one
    // column at the window's right (2026-11-17 21:40 "six icons on the bottom and boxing one on the side above the
    // clock"); the window keeps its two rows of products.
    const column = phone && this.aside.style.display !== "none" && !this.clock.big && clockR.width > 0;
    const colX = clockR.left - root.left + clockR.width / 2;
    if (column) Object.assign(this.aside.style, { left: `${colX - 28}px`, bottom: `${root.bottom - clockR.top + 4}px` });
    if (this.closeSel.style.display === "none") return;
    const win = this.inv.style.display !== "none" && this.inv.childElementCount ? this.inv : this.panel;
    const r = win.getBoundingClientRect();
    if (!r.height) return;
    if (column) return void Object.assign(this.closeSel.style, { left: `${colX - 17}px`, top: `${clockR.top - root.top - 4 - 60 - 38}px` });
    // A phone's building window fills the room between the map and the clock: the mark just over its top right
    // corner; any other window's beside its corner.
    const wide = phone && win === this.panel;
    const right = this.ctx.layout().safe.right + 8;
    // (No room beside it, the window at the screen's edge: over its corner too, never on its slots.)
    const st = this.info.style.display !== "none" ? this.info.getBoundingClientRect() : null;
    const onStats = !!st?.width && r.right + 4 < st.right && r.right + 38 > st.left && r.top - 4 < st.bottom && r.top + 30 > st.top;
    const over = wide || onStats || r.right - root.left + 4 + 34 > root.width - right;
    Object.assign(this.closeSel.style, over ? { left: `${r.right - root.left - 32}px`, top: `${r.top - root.top - 34}px` } : { left: `${r.right - root.left + 4}px`, top: `${r.top - root.top - 4}px` });
  }

  /** The list folds while a gnome's stats show on a short screen (a phone on its side). */
  private foldRoster(): boolean {
    // (The original's finder on a phone keeps the selected gnome's row instead: `rosterOnly`.)
    if (this.roster.classList.contains("orig")) return false;
    return this.phone() && this.root.clientHeight < 500 && this.info.style.display !== "none";
  }

  // ---- input -------------------------------------------------------------------------------------------------

  /**
   * A short ring where an order went (the owner 11-08 10:46: "give visual effect on planned move"; an addition, EXTRAS
   * orderPing): the tap was taken as an order, not lost.
   */
  private ping(cx: number, cy: number) {
    if (!this.extra("orderPing")) return;
    const r = this.root.getBoundingClientRect();
    const ring = document.createElement("div");
    ring.className = "ping";
    ring.style.left = `${cx - r.left}px`;
    ring.style.top = `${cy - r.top}px`;
    this.hud.append(ring);
    setTimeout(() => ring.remove(), 700);
  }

  /** A pointer's place on the canvas as fractions of its size. */
  private frac(e: PointerEvent): [number, number] {
    const r = this.root.getBoundingClientRect();
    return [(e.clientX - r.left) / (r.width || 1), (e.clientY - r.top) / (r.height || 1)];
  }

  /** The minimap, four times a second (or now); on the desktop layouts only. */
  private drawMap(now = false) {
    const s = this.s;
    const show = !!s;
    const phone = this.phone();
    const was = `${this.minimap.style.display}:${this.minimap.className}`;
    this.minimap.style.display = show ? "block" : "none";
    if (phone && !this.minimap.classList.contains("big")) this.minimap.classList.add("small");
    if (!phone) this.minimap.classList.remove("small", "big");
    // The bottom windows and the dig menu stand between the map and the clock, measured: once the map shows (or
    // changes its size) they are placed again. They had been placed while the map was still hidden, as if the room
    // reached the screen's left edge, and stood over the map (2026-11-19 "overlaps with minimap and clock").
    if (`${this.minimap.style.display}:${this.minimap.className}` !== was) this.relayout();
    this.mapZoom.style.display = show && !phone ? "flex" : "none";
    if (!s || !show) return;
    const t = performance.now();
    if (!now && t - this.mapDrawn < 250) return;
    this.mapDrawn = t;
    const c = this.mapCanvas.getContext("2d");
    if (!c) return;
    const W = this.mapCanvas.width;
    const k = this.mapScale * (W / 150);
    // The camera's tile sits at the disc's middle (a quarter disc: its middle is up and right of the corner).
    const [cx, cy] = this.mapFrozen ?? this.mapCentre();
    const ox = W * 0.57 - cx * k;
    const oy = W * 0.44 - cy * k;
    c.clearRect(0, 0, W, W);
    const x0 = Math.max(0, Math.floor(-ox / k)), x1 = Math.min(s.w, Math.ceil((W - ox) / k));
    const y0 = Math.max(0, Math.floor(-oy / k)), y1 = Math.min(s.h, Math.ceil((W - oy) / k));
    const marks = new Set(s.players[this.seat]?.marks ?? []);
    const caves = new Set(s.players[this.seat]?.caves ?? []);
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = y * s.w + x;
        // Everything the colony has seen, what lies under the grey veil now a shade darker (2026-11-11 21:23).
        if (!explored(s, this.seat, i)) continue;
        const lit = seen(s, this.seat, i);
        c.fillStyle = caves.has(i) ? "#3a6ad0" : marks.has(i) ? "#3fae4a" : s.tiles[i] === TILE.OPEN ? (lit ? "#8a9aa8" : "#5c6770") : lit ? "#3b352e" : "#2a2622";
        c.fillRect(ox + x * k, oy + y * k, Math.ceil(k), Math.ceil(k));
      }
    const dot = (i: number, colour: string, r = 1.6, veiled = false) => {
      if (!(veiled ? explored(s, this.seat, i) : seen(s, this.seat, i))) return;
      c.fillStyle = colour;
      c.beginPath();
      c.arc(ox + ((i % s.w) + 0.5) * k, oy + (Math.floor(i / s.w) + 0.5) * k, Math.max(2, r * k * 0.5), 0, Math.PI * 2);
      c.fill();
    };
    // Things under the veil as last seen (fog.ts apparent); creatures and strangers only in sight.
    const known = apparent(s, this.seat);
    for (const m of known.mushrooms) if (m.age > 0) dot(m.at, "#4a8cff", 1.2, true);
    // (Green: the seat's boxes, as before every thing had an owner.)
    for (const it of known.items) dot(it.at, it.kind === "Kiste" && it.owner === this.seat ? "#3fdc4a" : it.kind === "Stein" ? "#4a8cff" : "#e8d040", 1.2, true);
    for (const cr of s.creatures) dot(cr.at, "#e8d040");
    for (const g of s.gnomes) dot(g.at, g.owner === this.seat ? "#ffffff" : "#e8d040", 2, g.owner === this.seat);
    // What the camera sees.
    const r = this.scene.viewRect();
    if (r) {
      c.strokeStyle = "rgba(240,224,176,.8)";
      c.lineWidth = 2;
      c.strokeRect(ox + r[0] * k, oy + r[1] * k, (r[2] - r[0]) * k, (r[3] - r[1]) * k);
    }
    // Co-op: what each other player's camera sees, in their colour with their name.
    if (this.extra("coopEyes"))
      for (const [name, peer] of this.peers) {
        const v = peer.view;
        if (!v) continue;
        c.strokeStyle = PEER_COLOUR;
        c.lineWidth = 2;
        c.strokeRect(ox + v[0] * k, oy + v[1] * k, (v[2] - v[0]) * k, (v[3] - v[1]) * k);
        c.fillStyle = PEER_COLOUR;
        c.font = `bold ${Math.round(W / 16)}px sans-serif`;
        c.fillText(name, ox + v[0] * k + 2, oy + v[1] * k - 3);
      }
  }

  /** A phone's big map folds back into its corner. */
  private foldMap() {
    this.minimap.classList.remove("big");
    this.minimap.classList.add("small");
    this.mapClose.style.display = "none";
    this.drawMap(true);
  }

  /** The tile the camera looks at (fractional). */
  private mapCentre(): [number, number] {
    const [x, y] = this.scene.tileCentre(0, 0);
    return [this.scene.look.x - x + 0.5, -(this.scene.look.y - y) + 0.5];
  }

  /** While a finger drags over the big map: the map's centre held from the press. */
  private mapFrozen: [number, number] | null = null;
  private mapJump(e: MouseEvent, _dragging = false) {
    const s = this.s;
    if (!s) return;
    const r = this.minimap.getBoundingClientRect();
    const W = this.mapCanvas.width;
    const k = this.mapScale * (W / 150);
    const [cx, cy] = this.mapFrozen ?? this.mapCentre();
    const px = ((e.clientX - r.left) / r.width) * W;
    const py = ((e.clientY - r.top) / r.height) * W;
    const tx = (px - (W * 0.57 - cx * k)) / k;
    const ty = (py - (W * 0.44 - cy * k)) / k;
    const [lx, ly] = this.scene.tileCentre(tx - 0.5, ty - 0.5);
    (this.scene.look.x = lx), (this.scene.look.y = ly);
    this.drawMap(true);
  }

  /** A phone's newsticker: beside the page's buttons, below the screen's cut-out (layout.cutTop) when it has one. */
  private tickerTop(): number {
    return Math.max(12, (this.ctx.layout().cutTop ?? 0) + 2);
  }
  /** Where the HUD's top pieces (stock, list, the story's lines) start: under the page's buttons and the newsticker. */
  private hudTop(): number {
    const L = this.ctx.layout();
    // (A room's chat line sits under a phone's newsticker: the pieces below it start lower.)
    return Math.max(L.safe.top + 8, 64, this.phone() ? this.tickerTop() + 30 + (this.ctx.chat ? 16 : 0) : 0);
  }

  /** A message for the player: into the newsticker on the desktop layouts, a short note on a phone. */
  private say(text: string | (() => string), opts: { color?: string; at?: number | null; secs?: number; go?: NewsGo } = {}) {
    if (!this.s) return this.ctx.toast(typeof text === "string" ? text : text());
    const id = this.newsId++;
    const color = opts.color ?? "#ffffff";
    const at = opts.at ?? null;
    const go = opts.go ? { go: opts.go } : {};
    this.news.push({ id, text, color, at, ...go, until: this.s.tick + (opts.secs ?? 180) * TICKS_PER_S });
    this.newsHistory.unshift({ id, text, color, at, ...go, when: Date.now() });
    this.newsHistory.length = Math.min(this.newsHistory.length, 60);
    this.renderTicker();
    this.keepNews();
    return id;
  }

  /**
   * The newsticker and its history kept on this device beside the game (2026-11-15: "On new update reload i lost
   * newsticker state"): the lines are the view's, not the rules', so a reload would start them empty. A line goes in
   * as it reads now (a later language switch leaves the old ones as they were). They come back only to the same game:
   * the page forgets the note on any other start (play.ts), and the camp, its gnomes and the tick must match too.
   */
  private newsGame(s: State) {
    return `${s.level.w}x${s.level.h}:${s.gnomes.map((g) => g.id + g.name).join(",")}`;
  }
  private keepNews() {
    const s = this.s;
    if (!s) return;
    const said = (t: string | (() => string)) => (typeof t === "string" ? t : t());
    try {
      localStorage.setItem(
        "app.viewNotes",
        JSON.stringify({
          game: this.newsGame(s),
          tick: s.tick,
          live: this.news.map((n) => ({ ...n, text: said(n.text) })),
          past: this.newsHistory.map((n) => ({ ...n, text: said(n.text) })),
        }),
      );
    } catch {
      /* no storage: the lines are lost on a reload, as before */
    }
  }
  private restoreNews(s: State) {
    try {
      const k = JSON.parse(localStorage.getItem("app.viewNotes") ?? "null");
      if (!k || typeof k.tick !== "number" || !Array.isArray(k.live) || !Array.isArray(k.past)) return;
      // (A reload goes on from the game kept a few seconds before; a room's game ran on while the page was away.)
      if (k.game !== this.newsGame(s) || k.tick > s.tick + 60 * TICKS_PER_S || k.tick < s.tick - 10 * 60 * TICKS_PER_S) return;
      this.newsHistory = k.past.slice(0, 60);
      this.news = k.live.map((n: (typeof this.news)[number]) => ({ ...n, until: n.until - k.tick + s.tick }));
      this.newsId = Math.max(this.newsId, ...this.newsHistory.map((n) => n.id + 1), ...this.news.map((n) => n.id + 1));
      this.renderTicker();
    } catch {
      /* a broken note: start empty */
    }
  }

  /**
   * What a press on a newsticker line does, its own as the original's (newsticker change -click): a quest's opens the
   * quest log at it (story.tcl: `textwin run diary_15.tcl`), an invention's the tech tree's page of it
   * (z_work_common.tcl prod_inventattribute: `textwin run tt_<class>.tcl`); any other goes to its gnome or place.
   * (Until 2026-12-03 every one went to its place, and these have none: the owner "Newsticker tap on new quest should open
   * it. Also [invention] tap should open the article".)
   */
  private follow(n: { at: number | null; go?: NewsGo }) {
    const go = n.go;
    if (!go) return this.goTo(n.at);
    if ("quest" in go) this.doc.questAt(go.quest);
    else this.doc.article(go.article);
    this.relayout();
  }

  /** Goes to what a message is about: a gnome (its id) or a tile (-1 - tile). */
  private goTo(at: number | null) {
    const s = this.s;
    if (at === null || !s) return;
    if (at >= 0) {
      if (s.gnomes.some((g) => g.id === at)) (this.scene.centre(at), this.show({ k: "gnome", id: at }));
      return;
    }
    const tile = -1 - at;
    const [x, y] = this.scene.tileCentre(tile % s.w, Math.floor(tile / s.w));
    (this.scene.look.x = x), (this.scene.look.y = y);
  }

  private renderTicker() {
    const s = this.s;
    const show = !!s;
    this.ticker.style.display = show ? "block" : "none";
    this.ticker.classList.toggle("phone", this.phone());
    if (!s || !show) return;
    this.news = this.news.filter((n) => n.until > s.tick);
    // (The key holds a line in the language now: after a switch every line is said again in the new one.)
    const key = this.news.map((n) => n.id).join(",") + this.ctx.tr("Built: %1");
    if (key === this.newsKey) return;
    this.newsKey = key;
    if (!this.news.length) return void this.tickerRun.replaceChildren();
    const span = document.createElement("span");
    for (const n of this.news) {
      const b = Object.assign(document.createElement("b"), { textContent: typeof n.text === "string" ? n.text : n.text() });
      b.style.color = n.color;
      b.addEventListener("click", () => {
        this.news = this.news.filter((x) => x.id !== n.id);
        this.follow(n);
        this.renderTicker();
        this.keepNews();
      });
      span.append(b);
    }
    this.tickerRun.replaceChildren(span);
    // Through the strip from its right edge to past its left, at an even speed (about 80 px a second).
    requestAnimationFrame(() => {
      const w = this.tickerRun.clientWidth;
      const len = span.scrollWidth;
      span.animate([{ transform: `translateX(${w}px)` }, { transform: `translateX(${-len}px)` }], { duration: ((w + len) / 80) * 1000, iterations: Infinity });
    });
    this.renderHistory();
  }

  private renderHistory() {
    if (this.tickerHist.style.display !== "block") return;
    this.tickerHist.replaceChildren(
      ...this.newsHistory.map((n) => {
        const d = Object.assign(document.createElement("div"), { textContent: typeof n.text === "string" ? n.text : n.text() });
        d.style.color = n.color;
        d.addEventListener("click", () => this.follow(n));
        return d;
      }),
    );
  }

  /** The gnomes' standing messages (z_events.tcl): very hungry under 0.2 nutrition, almost dead under half health. */
  private gnomeNews(s: State) {
    const tr = this.ctx.tr;
    for (const g of s.gnomes) {
      if (g.owner !== this.seat) continue;
      for (const [k, on, text] of [
        ["n", g.nutrition < 0.2, ((name: string) => () => tr("%1 is very hungry", name))(g.name)],
        ["h", g.hp < 0.5, ((name: string) => () => tr("%1 is almost dead", name))(g.name)],
      ] as const) {
        const key = k + g.id;
        const had = this.newsFlags.get(key);
        if (on && had === undefined) this.newsFlags.set(key, this.say(text, { at: g.id }) ?? 0);
        else if (!on && had !== undefined) {
          this.newsFlags.delete(key);
          this.news = this.news.filter((n) => n.id !== had);
        }
      }
    }
  }

  /** The arrows under the held finger while it turns the view, or none. */
  private showTilt(d: { x: number; y: number } | null) {
    if (!d) return void ((this.tiltMark.style.display = "none"), this.tilting && ((this.tilting = false), this.pointer3d.set(null)));
    const r = this.root.getBoundingClientRect();
    const k = this.root.clientWidth / (r.width || 1);
    // The original's own pointer for it (mauszeiger 015, the hand with the arrows: docs/engine-re.md "The pointer's
    // clips"), above the finger and twice a mouse's size; our drawn arrows only without the model (2026-11-13:
    // "the original cursor shape with arrows not the new thing").
    if (this.pointer3d.ready) {
      this.tilting = true;
      this.tiltMark.style.display = "none";
      return void this.pointer3d.set(POINTER.pan, (d.x - r.left) * k, (d.y - r.top) * k - 70, this.root.clientWidth * 2);
    }
    Object.assign(this.tiltMark.style, { display: "block", left: `${(d.x - r.left) * k}px`, top: `${(d.y - r.top) * k - 70}px` });
  }

  /**
   * A finger held still on the map (holdTip): what the status line says there, and the orders a tap gives there and the
   * second one (Alt) as icons. False when there is nothing there to tell.
   */
  private mapHold(fx: number, fy: number, cx: number, cy: number, down?: { text: string; first: Target; second: Target }): boolean {
    const s = this.s;
    if (!s) return false;
    // Who the finger came down on is meant, though it has walked on from under the finger since (a gnome on its way,
    // a creature: the owner 2026-11-21 "i sometimes manage to tap running other dwarf, but never really tap and hold it").
    const alive = (t: Target) => !!t && t.id !== undefined && (s.gnomes.some((g) => g.id === t.id) || s.creatures.some((c) => c.id === t.id));
    const kept = down && (alive(down.second) || alive(down.first)) ? down : undefined;
    let text = kept ? kept.text : this.under(s, fx, fy, true);
    const acts: { icon: string; label: string; run: () => void }[] = [];
    const seen = new Set<string>();
    const first = kept ? kept.first : this.target(fx, fy, false, true, true);
    const second = kept ? kept.second : this.target(fx, fy, true, true, true);
    // Only where the original has an Alt order of its own (not none, not the plain walk there, not the click's order
    // again) does the long tap offer the two orders; elsewhere it turns the camera, as on the ground (2026-11-17
    // "whenever original had no alt action ... long tap to do camera angle thing", "or where alt was walk").
    const keyOf = (t: Target) => t && `${t.act}:${t.id ?? t.tile?.join(",")}`;
    const altOwn = !!second && second.id !== undefined && !!this.actLook(second.act, second.id).icon && keyOf(second) !== keyOf(first);
    for (const t of altOwn ? [first, second] : []) {
      const look = t && this.actLook(t.act, t.id);
      const key = keyOf(t);
      // An order for a place, not a thing (walk there, dig there): the ground's long tap is the camera's, whatever is
      // selected (2026-11-17 "long tap on ground on phone should be camera angle adjust even when gnome selected").
      if (!t || t.id === undefined || !look?.icon || !key || seen.has(key)) continue;
      seen.add(key);
      acts.push({ icon: look.icon, label: look.label, run: () => this.perform(t, cx, cy) });
    }
    // A building's window open and the finger held on one of our gnomes: that gnome is given the building as its
    // fixed workplace (the tap alone selects the gnome).
    const ob = this.open?.k === "building" ? s.buildings.find((b) => b.id === (this.open as { id: number }).id) : undefined;
    const og = first?.act === "select" ? s.gnomes.find((g) => g.id === first.id && g.owner === this.seat && !g.baby) : undefined;
    if (ob && og && ob.owner === this.seat && ob.built && BUILDINGS[ob.kind].items.length)
      acts.push({
        icon: ACT_ICON.assign!,
        label: this.actName("assign"),
        run: () => {
          this.ctx.send({ c: "assign", gnome: og.id, building: ob.id });
          this.ctx.toast(og.prefer === ob.id ? this.ctx.tr("%1 no longer has a fixed workplace.", og.name) : this.ctx.tr("%1 now works at the %2.", og.name, this.name(ob.kind)));
        },
      });
    // One of our gnomes: who it belongs with (the Pedigree's lines, info_stammbaum.tcl) and the Pedigree itself, the
    // original's way to see a gnome's partner (2026-11-13 21:40).
    const fam = first?.act === "select" ? s.gnomes.find((g) => g.id === first.id && g.owner === this.seat) : undefined;
    if (fam) (text = this.gnomeLine(s, fam, true)), !fam.baby && acts.push(this.addAct(fam)), acts.push(this.pedigreeAct(fam));
    if (!text && !acts.length) return false;
    this.hoverGlow = first?.glow !== undefined && first.id !== undefined ? { id: first.id, color: first.glow } : null;
    this.glow();
    this.showHold(cx, cy, text, acts);
    return true;
  }

  /** A finger pressed on the HUD: held still, the icon's status line (its data-status, else its title). */
  private hudHold(e: PointerEvent) {
    this.touchDown = e.pointerType !== "mouse";
    this.swallow = false;
    this.swallowUntil = 0;
    if (this.holdTip.contains(e.target as Node)) return;
    this.hideHold();
    clearTimeout(this.holdTimer);
    if (!this.touchDown || !this.extra("holdInfo")) return;
    // A gnome's row in the list: the gnome's own status line, as on the map.
    const target = e.target as HTMLElement | null;
    const el = target?.closest<HTMLElement>("[data-gnome]") ?? target?.closest<HTMLElement>("[data-status], [title]");
    if (!el || !this.hud.contains(el)) return;
    this.holdFrom = [e.clientX, e.clientY];
    const [cx, cy] = this.holdFrom;
    this.holdTimer = window.setTimeout(() => {
      const own = this.holdOf.get(el)?.();
      if (own) return void ((this.swallow = true), this.showHold(cx, cy, own.text, own.acts), this.pinHold());
      const q = el.dataset.gnome && this.s ? this.s.gnomes.find((x) => x.id === Number(el.dataset.gnome)) : undefined;
      const text = q && this.s ? this.gnomeLine(this.s, q, true) : el.dataset.status || el.title;
      if (!text) return;
      this.swallow = true;
      const less = this.lessOf.get(el);
      const acts = less ? [{ icon: "buttons/minus", label: this.ctx.tr("One less"), run: less }] : [];
      if (q && q.owner === this.seat && !q.baby) acts.push(this.addAct(q));
      if (q && q.owner === this.seat) acts.push(this.pedigreeAct(q));
      this.showHold(cx, cy, text, acts);
      this.pinHold();
    }, LONG_PRESS);
  }

  /** The held finger's box at screen point (cx, cy): over the finger, on the screen, out of the phone's edges. */
  private showHold(cx: number, cy: number, text: string, acts: { icon: string; label: string; run: () => void }[]) {
    const tip = this.holdTip;
    tip.replaceChildren();
    if (text) tip.append(Object.assign(document.createElement("div"), { className: "txt", textContent: text }));
    if (acts.length) {
      const row = document.createElement("div");
      row.className = "acts";
      for (const a of acts) {
        const b = document.createElement("button");
        b.title = a.label;
        b.setAttribute("aria-label", a.label);
        void this.url(a.icon).then((u) => u && (b.style.backgroundImage = `url(${u})`));
        b.addEventListener("click", (ev) => (ev.stopPropagation(), this.hideHold(), a.run()));
        row.append(b);
      }
      tip.append(row);
    }
    tip.dataset.acts = acts.length ? "1" : "";
    clearTimeout(this.holdHide);
    const r = this.root.getBoundingClientRect();
    const k = this.root.clientWidth / (r.width || 1);
    const x = (cx - r.left) * k;
    const y = (cy - r.top) * k;
    tip.style.display = "block";
    const L = this.ctx.layout();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    // Nothing in a sideways phone's right-hand 72 px (its navigation bar); the page's ☰ and Feedback at the top.
    const right = this.root.clientWidth - L.safe.right - (L.kind === "phone" ? 72 : 0) - 8;
    const left = Math.max(L.safe.left + 8 + w / 2, Math.min(right - w / 2, x));
    // Its bottom edge a finger's breadth over the finger, or under it when there is no room above.
    let bottom = y - 48;
    if (bottom - h < L.safe.top + 52) bottom = Math.min(this.root.clientHeight - 8, y + 48 + h);
    Object.assign(tip.style, { left: `${left}px`, top: `${bottom}px` });
  }

  /** The finger let go: the box stays a few seconds (longer with orders on it). */
  private pinHold() {
    clearTimeout(this.holdHide);
    this.holdHide = window.setTimeout(() => this.hideHold(), this.holdTip.dataset.acts ? 6000 : 3500);
  }

  private hideHold() {
    clearTimeout(this.holdHide);
    if (this.holdTip.style.display !== "block") return;
    this.holdTip.style.display = "none";
    this.hoverGlow = null;
    this.glow();
  }

  /** A picture over the game (the original's picture_box: the hermit's map), until a tap anywhere. */
  private picture(name: string) {
    const over = document.createElement("div");
    over.className = "picture";
    over.dataset.el = "picture";
    const img = document.createElement("img");
    img.alt = this.name("Karte");
    void this.url(name).then((u) => u && (img.src = u));
    over.append(img);
    over.addEventListener("click", () => over.remove());
    this.hud.append(over);
  }

  /** An order's name, for its icon's title. */
  /**
   * An order's icon and name for the thing it is given on, the one choice for a held finger's orders, the order's mark
   * and the pointer's symbol: using a thing shows the thing itself (a beer drunk, not a grilled mushroom), every other
   * order its own symbol (ACT_ICON).
   */
  private actLook(act: Act, id?: number): { icon?: string; label: string } {
    const kind = act === "use" && id !== undefined ? this.s?.items.find((i) => i.id === id)?.kind : undefined;
    if (kind) return { icon: icon(kind), label: DRINK[kind] ? this.ctx.tr("Drink") : this.actName(act) };
    return { icon: ACT_ICON[act], label: this.actName(act) };
  }

  private actName(act: Act): string {
    const tr = this.ctx.tr;
    const names: Partial<Record<Act, string>> = { dig: tr("Dig"), fell: tr("Fell"), attack: tr("Attack"), catch: tr("Catch"), assign: tr("Workplace"), pickup: tr("Pick up"), convert: tr("Pick up"), use: tr("Eat"), read: tr("Read"), open: tr("Open"), mine: tr("Mine"), switch: tr("Switch") };
    return names[act] ?? act;
  }

  /** The fingers on the map, and a two-finger pinch while one goes on (EXTRAS pinchZoom; the +/- buttons always work). */
  private fingers = new Map<number, [number, number]>();
  private pinch: { span: number; dist: number } | null = null;
  private fingerSpan() {
    const [a, b] = [...this.fingers.values()];
    return Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1]));
  }
  private fingerUp = (e: PointerEvent) => {
    this.fingers.delete(e.pointerId);
    if (this.pinch && this.fingers.size < 2) {
      this.pinch = null;
      // The finger left on the glass neither taps nor drags.
      this.drag = null;
      return true;
    }
    return false;
  };

  private onDown = (e: PointerEvent) => {
    // A cutscene holds the scene: taps and drags wait for its end (Escape or the close button skip it).
    if (this.cut) return;
    this.byFinger = e.pointerType !== "mouse";
    this.hideHold();
    // A phone's big map open: a tap beside or under it at the bottom of the screen folds it (2026-11-11 21:23);
    // over it the taps are the scene's as ever.
    if (this.phone() && this.minimap.classList.contains("big") && e.clientY > this.minimap.getBoundingClientRect().top) return this.foldMap();
    if (e.pointerType === "touch") this.fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (this.fingers.size === 2 && this.extra("pinchZoom")) {
      this.canvas.setPointerCapture(e.pointerId);
      this.drag = null;
      this.stroke = null;
      this.painted = new Set();
      this.scene.showBrush(null);
      this.pinch = { span: this.fingerSpan(), dist: this.scene.look.dist };
      return;
    }
    if (this.pinch) return;
    // Ctrl held: the left button dragged zooms, the right one moves the view (the manual's keys, en-05: "Ctrl/wheel +
    // LMB zooms", "Ctrl/wheel + RMB moves it"; docs/original-gameplay.md).
    if (e.pointerType === "mouse" && e.ctrlKey && (e.button === 0 || e.button === 2)) {
      this.canvas.setPointerCapture(e.pointerId);
      this.camDrag = { zoom: e.button === 0, x: e.clientX, y: e.clientY };
      return;
    }
    // Right click on the background lets the selection go (the manual); other buttons do nothing on the map.
    // (A tool or a box in hand is put away first: the manual's right click on the background leads back to the bare
    // dig menu, en-14; that it also drops the tool in hand is our reading, the audit of 2026-11-14.)
    if (e.button === 2) return this.tool || this.placing ? this.pick(null) : this.deselect();
    // The middle button moves the view (the manual's settings: "MMB: MOVE").
    if (e.button !== 0 && !(e.button === 1 && e.pointerType === "mouse")) return;
    if (e.button === 1) e.preventDefault();
    this.canvas.setPointerCapture(e.pointerId);
    const [fx, fy] = this.frac(e);
    const d = (this.drag = { x: e.clientX, y: e.clientY, lx: this.scene.look.x, ly: this.scene.look.y, moved: false, tile: this.scene.tileAt(fx, fy), t: performance.now() } as NonNullable<typeof this.drag>);
    // A mouse's left button dragged over the map with no tool draws the selection's frame, as the original's does
    // (the manual, en-12); EXTRAS dragPan keeps the drag for moving the view. A finger's drag always moves it.
    d.box = this.tool === "frame" || (e.pointerType === "mouse" && e.button === 0 && !this.tool && !this.placing && !this.extra("dragPan"));
    // A finger held still shows what is there and the orders it can give (holdTip: the desktop's hover, the owner 11-09
    // 01:40); held, then dragged, it turns the view angle (the original's Ctrl + move; EXTRAS holdTilt).
    if (e.pointerType !== "mouse") {
      const down = this.s && !this.tool && !this.placing ? { text: this.under(this.s, fx, fy, true), first: this.target(fx, fy, false, true, true), second: this.target(fx, fy, true, true, true) } : undefined;
      setTimeout(() => {
        if (this.drag !== d || d.moved || this.pinch) return;
        if (!this.tool && !this.placing && this.extra("holdInfo")) d.held = this.mapHold(fx, fy, e.clientX, e.clientY, down);
        if (this.extra("holdTilt")) d.tilt = { x: d.x, y: d.y };
        if (!d.held && d.tilt) this.showTilt(d);
      }, LONG_PRESS);
    }
  };

  private onMove = (e: PointerEvent) => {
    if (this.fingers.has(e.pointerId)) this.fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (this.pinch) {
      if (this.fingers.size === 2) this.zoomBy(this.scene.look.dist / ((this.pinch.dist * this.pinch.span) / this.fingerSpan()));
      return;
    }
    const c = this.camDrag;
    if (c) {
      if (c.zoom) this.zoomBy(Math.exp((c.y - e.clientY) * 0.01));
      else {
        const k = this.scene.unitsPerPixel(this.root.clientHeight) * (this.root.clientWidth / (this.root.getBoundingClientRect().width || 1));
        this.scene.look.x -= (e.clientX - c.x) * k;
        this.scene.look.y += (e.clientY - c.y) * k;
      }
      (c.x = e.clientX), (c.y = e.clientY);
      if (e.pointerType === "mouse") this.hover(e);
      return;
    }
    const d = this.drag;
    // The original's pointer goes along with a mouse's drag too (a selection frame, a tunnel's stripe): it was moved
    // only without a button held, and stayed behind where the drag began (2026-11-15).
    if (d && !d.tilt && e.pointerType === "mouse") this.hover(e);
    // Ctrl + move: the view angle (the original's camera key).
    if (!d && e.pointerType === "mouse" && e.ctrlKey && (e.movementX || e.movementY)) return this.scene.turn(-e.movementX * 0.005, e.movementY * 0.005);
    if (d?.tilt) {
      // Held to read the box over it, a finger trembles a little: the turn starts past a few pixels more.
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) <= (d.held ? 12 : 4)) return;
      if (!d.moved) (d.moved = true), this.hideHold(), this.showTilt(d);
      this.scene.turn(-(e.clientX - d.tilt.x) * 0.006, (e.clientY - d.tilt.y) * 0.006);
      d.tilt = { x: e.clientX, y: e.clientY };
      return;
    }
    if (!d) {
      // A mouse over the map with a building picked: its ghost follows; with a dig tool, the 2×2 brush. (Not while a
      // scene plays.)
      if (this.placing && e.pointerType === "mouse" && !this.cut) this.ghost(...this.frac(e));
      if ((this.tool === "dig" || this.tool === "undig") && e.pointerType === "mouse" && !this.cut) this.brushAt(...this.frac(e));
      if (this.tool === "cave" && e.pointerType === "mouse" && !this.cut) this.caveStamp(...this.frac(e));
      if (e.pointerType === "mouse") this.hover(e);
      return;
    }
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) > (d.held ? 12 : 8)) (d.moved = true), this.hideHold();
    if (!d.moved) return;
    if (this.tool === "dig" && d.tile) {
      // The tunnel tool draws a straight stripe two tiles wide from where the drag began, along the way the pointer
      // went further, one direction at a time (2026-11-08 12:02; the marquee of BOTTOM_MENU_RE §3, as a line).
      this.stroke ??= this.cellOf(d.tile[0], d.tile[1]);
      const t = this.scene.tileAt(...this.frac(e));
      if (t) this.stripe(this.stroke, this.cellOf(t[0], t[1]));
      return;
    }
    if (this.tool === "undig" && d.tile) {
      // The eraser paints over plans, 2×2 at a time (stroke-erase paint, BOTTOM_MENU_RE §3).
      const cell = this.brushAt(...this.frac(e));
      if (cell) this.paint(cell);
      return;
    }
    if (d.box) return this.showFrame(d.x, d.y, e.clientX, e.clientY);
    const k = this.scene.unitsPerPixel(this.root.clientHeight) * (this.root.clientWidth / (this.root.getBoundingClientRect().width || 1));
    this.scene.look.x = d.lx - (e.clientX - d.x) * k;
    this.scene.look.y = d.ly + (e.clientY - d.y) * k;
  };

  /** The 2×2 cell of the dig lattice under a point (its top-left tile, rules' coordinates), shown as the brush. */
  private brushAt(fx: number, fy: number): [number, number] | null {
    const s = this.s;
    const t = s && this.scene.tileAt(fx, fy);
    if (!s || !t) return this.scene.showBrush(null), null;
    // Cells start on odd map coordinates (the lattice `(x - 1) / 2`).
    const snap = (v: number, o: number) => (((v + o - 1) & ~1) + 1) - o;
    const x = snap(t[0], s.level.x0);
    const y = snap(t[1], s.level.y0);
    const erase = this.tool === "undig";
    const marks = new Set(s.players[this.ctx.seat]?.marks ?? []);
    const cells: { x: number; y: number; ok: boolean; erase: boolean }[] = [];
    for (let dy = 0; dy < 2; dy++)
      for (let dx = 0; dx < 2; dx++) {
        const cx = x + dx;
        const cy = y + dy;
        if (cx < 0 || cy < 0 || cx >= s.w || cy >= s.h) continue;
        const i = cy * s.w + cx;
        cells.push({ x: cx, y: cy, ok: erase ? marks.has(i) : markable(s, i, this.seat) || marks.has(i), erase: erase && marks.has(i) });
      }
    this.scene.showBrush(cells, true);
    return [x, y];
  }

  /** The stripe from cell `a` towards cell `b` (top-left tiles), shown; it becomes the plan waiting to be confirmed. */
  private stripe(a: [number, number], b: [number, number]) {
    const s = this.s!;
    const across = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]);
    const x = across ? Math.min(a[0], b[0]) : a[0];
    const y = across ? a[1] : Math.min(a[1], b[1]);
    const w = across ? Math.abs(b[0] - a[0]) + 2 : 2;
    const h = across ? 2 : Math.abs(b[1] - a[1]) + 2;
    this.plan = { x, y, w, h };
    const marks = new Set(s.players[this.ctx.seat]?.marks ?? []);
    const cells: { x: number; y: number; ok: boolean }[] = [];
    for (let yy = y; yy < y + h; yy++)
      for (let xx = x; xx < x + w; xx++) {
        if (xx < 0 || yy < 0 || xx >= s.w || yy >= s.h) continue;
        const i = yy * s.w + xx;
        // Open rock is no part of the plan; a tile that can't be dug shows red.
        if (s.tiles[i] === TILE.OPEN || marks.has(i)) continue;
        cells.push({ x: xx, y: yy, ok: markable(s, i, this.seat) });
      }
    // A finger's plan waits for a second tap: lighter, the tap mark in its middle (2026-11-11 23:18).
    this.waitAt = this.byFinger && cells.some((c) => c.ok) ? [x + w / 2, y + h / 2 + 0.9] : null;
    this.scene.showBrush(cells, false, this.byFinger);
  }

  /** The stripe waiting for its tap: marked (with the ring where it was tapped). */
  private commitPlan(px: number, py: number) {
    const p = this.plan;
    this.plan = null;
    this.waitAt = null;
    this.scene.showBrush(null);
    if (!p) return;
    this.ctx.send({ c: "dig", ...p });
    this.ping(px, py);
    // A phone goes back to the free hand after every confirmed plan (2026-11-11 23:26: the next drag is meant to
    // look around, not to plan another tunnel).
    if (this.byFinger) this.free();
  }

  /** Marks (or takes back) one 2×2 cell of a stroke, once per stroke. */
  private paint([x, y]: [number, number]) {
    const key = `${x},${y}`;
    if (this.painted.has(key) || (this.tool !== "dig" && this.tool !== "undig")) return;
    this.painted.add(key);
    const s = this.s;
    if (this.tool === "dig" && s && ![0, 1, 2, 3].some((k) => { const i = (y + (k >> 1)) * s.w + x + (k & 1); return x + (k & 1) < s.w && markable(s, i, this.seat); })) return;
    this.ctx.send({ c: this.tool, x, y, w: 2, h: 2 });
  }

  /**
   * Where a building of this kind would stand for a point on tile (tx, ty): its middle there, on the floor of the tile
   * or the one below; a ladder on the bottom of the shaft under the point, wherever in the shaft it is (the engine
   * mode 4: the down-scan from the cursor's row to the first shaft bottom, up to 64 rows, stopping where the shaft
   * closes; The owner 11-09 01:30 "can't plan a ladder in the shaft no matter where I tap").
   */
  /** The place chosen before for the box being placed (it doesn't stand in its own way when placed again). */
  private plannedFor(s: State): number | undefined {
    const item = this.placing?.item;
    return item === undefined ? undefined : s.buildings.find((b) => b.box === item && !b.built && !b.progress)?.id;
  }

  private seatOf(s: State, kind: BuildingKind, tx: number, ty: number): { x: number; y: number } {
    if (isLadder(kind)) {
      // Anywhere across the shaft means its one place in the middle.
      for (const x of [tx, tx + 1, tx - 1, tx + 2, tx - 2, tx + 3, tx - 3]) {
        if (x < 0 || x >= s.w) continue;
        // The finger on the floor's own rock (floorAt) still means the floor above it.
        const y0 = ty > 0 && s.tiles[ty * s.w + x] !== TILE.OPEN ? ty - 1 : ty;
        for (let y = y0; y < Math.min(s.h, ty + 64) && s.tiles[y * s.w + x] === TILE.OPEN; y++) if (!placeable(s, kind, x, y, this.seat, this.plannedFor(s))) return { x, y };
      }
      return { x: tx, y: ty };
    }
    const x = Math.max(0, tx - Math.floor((BUILDINGS[kind].w - 1) / 2));
    const y = placeable(s, kind, x, ty, this.seat, this.plannedFor(s)) && !placeable(s, kind, x, ty + 1, this.seat, this.plannedFor(s)) ? ty + 1 : ty;
    return { x, y };
  }

  /** The things sent down still in the gnome's hands: their shadows on the spot; once down (or never), gone. */
  private keepDropping() {
    const d = this.dropping;
    if (!d || this.placing) return;
    const g = this.s?.gnomes.find((x) => x.id === d.gnome);
    const left = d.items.filter((id) => g?.inv.some((h) => h.id === id));
    if (left.length && performance.now() < d.until) {
      if (left.length !== d.items.length) (d.items = left), (this.panelKey = "");
      if (d.at) this.scene.showGhost(d.at);
      return;
    }
    this.dropping = null;
    this.panelKey = "";
    this.scene.showGhost(null);
  }

  private ghost(fx: number, fy: number): { x: number; y: number; z?: number; drop?: boolean; box?: boolean } | null {
    const s = this.s;
    // A building with a box of its own goes where the pointer meets the rock (its floor, at that depth).
    const boxed = this.placing?.kind && BOX[this.placing.kind] ? this.scene.spotAt(fx, fy) : null;
    const t = boxed ?? this.scene.floorAt(fx, fy) ?? ((!!this.placing?.kind && isLadder(this.placing.kind)) ? this.scene.tileAt(fx, fy) : null);
    if (!s || !t || !this.placing) return this.scene.showGhost(null), null;
    const kind = this.placing.kind;
    const drop = this.placing.drop;
    // Alt: a box goes down as a box, never set up (init/eventgen.tcl evtgen_gnome: with `-alternate` a placement from
    // the inventory is evt_task_putdown, not evt_task_buildup).
    const asBox = this.alt || !!this.lastMove?.altKey;
    if (drop) {
      // A box that can stand here is set up (its building's shadow); anything else is put down (the item's shadow).
      if (kind && !asBox) {
        const w = BUILDINGS[kind].w;
        const { x, y } = this.seatOf(s, kind, t[0], t[1]);
        const z = this.depthFor(kind, fx, fy, x, y);
        if (!placeable(s, kind, x, y, this.seat, this.plannedFor(s), z)) return this.scene.showGhost({ x, y, w, ok: true, kind, z }), (this.placeInfo = [1, 1, 0]), { x, y, z };
      }
      let y = !stand(s, t[1] * s.w + t[0]) && t[1] + 1 < s.h && stand(s, (t[1] + 1) * s.w + t[0]) ? t[1] + 1 : t[1];
      // Down to the floor: a thing is put on the ground, not up a back wall one could cling to.
      while (!grounded(s, y * s.w + t[0]) && y + 1 < s.h && stand(s, (y + 1) * s.w + t[0])) y++;
      // Anywhere a gnome can stand that the colony has seen, now or before (the owner 11-09 01:43: "only inside a tent ...
      // everywhere else red": in sight only was too strict).
      const ok = stand(s, y * s.w + t[0]) && explored(s, this.seat, y * s.w + t[0]);
      // Each thing's own shadow (a box that can't be set up here goes down as a box: its box's shadow).
      const holder = s.gnomes.find((g) => g.id === this.placing?.gnome);
      const things = drop.map((id) => holder?.inv.find((h) => h.id === id)).map((h) => (h?.kind === "Schatzbuch" ? `@buch_${bookColour(h.gain)}.glb` : h?.kind)).filter((k): k is NonNullable<typeof k> => !!k);
      // Where on the floor the pointer is, front to back: it is put down there.
      const dz = this.scene.floorSlab(fx, fy) ?? undefined;
      this.shownGhost = { x: t[0], y, w: 1, ok, items: drop.length, ...(dz !== undefined ? { z: dz } : {}), ...(things.length === drop.length ? { things } : {}) };
      this.scene.showGhost(this.shownGhost);
      return ok ? { x: t[0], y, drop: true, ...(dz !== undefined ? { z: dz } : {}) } : null;
    }
    if (!kind) return this.scene.showGhost(null), null;
    const w = BUILDINGS[kind].w;
    // The building's middle under the finger, standing on the floor of the tile (or the one below).
    const { x, y } = this.seatOf(s, kind, t[0], t[1]);
    const z = this.depthFor(kind, fx, fy, x, y);
    const why = placeable(s, kind, x, y, this.seat, this.plannedFor(s), z);
    // Where the building can't stand by its depth (a plain tunnel) the box itself goes down: the box's shadow, pale
    // (the engine tests the box's model there, docs/engine-re.md "Placing a building from its box" §3).
    if (((why?.startsWith("needs a cave") && BOX[kind]) || asBox) && this.placing.item !== undefined) {
      const by = !stand(s, t[1] * s.w + t[0]) && t[1] + 1 < s.h && stand(s, (t[1] + 1) * s.w + t[0]) ? t[1] + 1 : t[1];
      const ok = stand(s, by * s.w + t[0]) && explored(s, this.seat, by * s.w + t[0]);
      this.scene.showGhost({ x: t[0], y: by, w: 1, ok, items: 1, things: ["Kiste"] });
      this.placeInfo = [1, ok ? 1 : 0, 1];
      return ok ? { x: t[0], y: by, box: true } : null;
    }
    this.scene.showGhost({ x, y, w, ok: !why, kind, z });
    this.placeInfo = [1, why ? 0 : 1, 0];
    return { x, y, z };
  }

  /**
   * How far back a building goes: the depth under the pointer (the original takes it from the cursor alone,
   * engine-re.md "Placing a building from its box" §1-3), kept inside what its box allows there: its back in front of
   * the wall behind it, its front behind slab 13. Our own: the original turns red or puts a box down outside that
   * range; here the nearest depth that fits is taken, so one thumb needn't hit the floor's narrow strip.
   */
  private depthFor(kind: BuildingKind, fx: number, fy: number, x: number, y: number): number | undefined {
    const box = BOX[kind];
    const pick = this.scene.slabAt(fx, fy);
    if (!box || pick == null) return undefined;
    const back = this.scene.backSlab(x + BUILDINGS[kind].w / 2, y, Math.max(box.l, box.r)) ?? 0;
    const lo = Math.ceil(back + box.back * 0.95);
    const hi = frontMost(kind);
    return lo > hi ? undefined : Math.max(lo, Math.min(hi, pick));
  }

  private onUp = (e: PointerEvent) => {
    if (this.fingerUp(e) || this.pinch) return;
    if (this.camDrag) return void (this.camDrag = null);
    const d = this.drag;
    if (d?.tilt) {
      this.showTilt(null);
      if (d.moved) return void (this.drag = null);
    }
    this.drag = null;
    const s = this.s;
    if (!d || !s) return;
    // Held to look: the box stays a while, nothing is ordered.
    if (d.held && !d.moved) return this.pinHold();
    const [fx, fy] = this.frac(e);
    const painted = this.painted;
    this.painted = new Set();
    const stroke = this.stroke;
    this.stroke = null;
    if (this.tool === "dig") {
      // A mouse marks the stripe at once; a finger sees it first and taps it to confirm, or taps elsewhere to let it
      // go (2026-11-08 12:15: no cursor on a phone).
      const mouse = e.pointerType === "mouse";
      if (d.moved && stroke) return void (mouse ? this.commitPlan(e.clientX, e.clientY) : undefined);
      const t = this.scene.tileAt(fx, fy);
      const p = this.plan;
      if (!mouse && p && t) {
        const inside = t[0] >= p.x && t[0] < p.x + p.w && t[1] >= p.y && t[1] < p.y + p.h;
        if (inside) return this.commitPlan(e.clientX, e.clientY);
        this.plan = null;
        this.waitAt = null;
        return this.scene.showBrush(null);
      }
      if (!t) return;
      const cell = this.cellOf(t[0], t[1]);
      this.stripe(cell, cell);
      if (mouse) this.commitPlan(e.clientX, e.clientY);
      return;
    }
    if (e.pointerType !== "mouse") (this.scene.showBrush(null), (this.waitAt = null));
    if (d.box && d.moved) {
      this.selectFrame(d.x, d.y, e.clientX, e.clientY, e.shiftKey);
      // (The frame tool is for one frame: the finger's drag moves the view again.)
      if (this.tool === "frame") this.free();
      return;
    }
    if (d.moved) return;
    if (this.tool === "undig") {
      const cell = this.brushAt(fx, fy);
      if (cell && !painted.size) this.paint(cell);
      return;
    }
    if (this.tool === "cave") {
      // A mouse marks at once (the stamp followed it); a finger sees the stamp first, then taps it again.
      const t = this.caveStamp(fx, fy);
      if (!t) return;
      const key = `${t[0]},${t[1]}`;
      if (e.pointerType === "mouse" || this.caveAt === key) {
        this.ctx.send({ c: "cave", size: this.caveSize, x: t[0], y: t[1] });
        this.ping(e.clientX, e.clientY);
        this.caveAt = null;
        this.waitAt = null;
        this.scene.showBrush(null);
        if (this.byFinger) this.free();
      } else this.caveAt = key;
      return;
    }
    if (this.placing) {
      // A tap shows where it would stand; a tap on the same spot (a mouse's first click) puts the box there.
      const before = this.ghostAt;
      const at = this.ghost(fx, fy);
      if (at && (e.pointerType === "mouse" || (before && before.x === at.x && before.y === at.y))) {
        const p = this.placing;
        if (at.drop) {
          this.ctx.send({ c: "drop", gnome: p.gnome!, items: p.drop!, x: at.x, y: at.y, ...(at.z !== undefined ? { z: at.z } : {}) });
          this.dropping = { gnome: p.gnome!, items: [...p.drop!], at: this.shownGhost, until: performance.now() + 30000 };
        } else this.ctx.send({ c: "unpack", item: p.item!, x: at.x, y: at.y, gnome: p.gnome, ...(at.z !== undefined ? { z: at.z } : {}), ...(at.box ? { box: true } : {}) });
        this.ping(e.clientX, e.clientY);
        this.pick(null);
        this.panelKey = "";
        return;
      }
      this.ghostAt = at;
      return;
    }
    // No tool: what is under the finger (with gnomes selected, an order for them: init/eventgen.tcl).
    // Alt is the original's second order; a finger held still shows both orders over it instead (holdLook).
    const long = e.pointerType !== "mouse" && performance.now() - d.t > LONG_PRESS;
    this.lastFinger = e.pointerType !== "mouse";
    this.perform(this.target(fx, fy, e.altKey || this.alt || long, e.pointerType !== "mouse"), e.clientX, e.clientY, e.shiftKey);
  };

  /** The selection's frame between two points of the page, drawn over the scene; null takes it away. */
  private showFrame(x0: number | null, y0 = 0, x1 = 0, y1 = 0) {
    if (x0 === null) return void (this.selFrame?.remove(), (this.selFrame = null));
    const f = (this.selFrame ??= this.hud.appendChild(Object.assign(document.createElement("div"), { className: "sel-frame" })));
    const r = this.root.getBoundingClientRect();
    const k = this.root.clientWidth / (r.width || 1);
    Object.assign(f.style, { left: `${(Math.min(x0, x1) - r.left) * k}px`, top: `${(Math.min(y0, y1) - r.top) * k}px`, width: `${Math.abs(x1 - x0) * k}px`, height: `${Math.abs(y1 - y0) * k}px` });
  }

  /** The frame let go: the player's gnomes drawn inside it are the selection (Shift: added to it). */
  private selectFrame(x0: number, y0: number, x1: number, y1: number, add: boolean) {
    this.showFrame(null);
    const s = this.s;
    if (!s) return;
    const r = this.canvas.getBoundingClientRect();
    const fx = [x0, x1].map((x) => (x - r.left) / (r.width || 1)).sort((a, b) => a - b);
    const fy = [y0, y1].map((y) => (y - r.top) / (r.height || 1)).sort((a, b) => a - b);
    const inside = s.gnomes.filter((g) => {
      if (g.owner !== this.seat || g.baby) return false;
      const at = this.scene.gnomeOnScreen(g.id);
      return !!at && at[0] >= fx[0] && at[0] <= fx[1] && at[1] >= fy[0] && at[1] <= fy[1];
    });
    this.selectAll(inside.map((g) => g.id), add);
  }

  /** These gnomes selected together (`add`: with those selected already); none: the selection as it was. */
  private selectAll(ids: number[], add = false) {
    if (!ids.length) return;
    if (!add) this.selected = new Set();
    for (const id of ids) this.selected.add(id);
    this.show({ k: "gnome", id: ids[0] }, true);
  }

  /** What a tap or click under the pointer does (`t` from target()), at screen point (cx, cy). */
  private perform(t: Target, cx: number, cy: number, shift = false) {
    const s = this.s;
    if (!s) return;
    const tr = this.ctx.tr;
    if (t?.act === "select") {
      const id = t.id!;
      if (shift && this.selected.size) {
        if (this.selected.has(id) && this.selected.size > 1) {
          this.selected.delete(id);
          const last = [...this.selected].pop()!;
          return this.show({ k: "gnome", id: last }, true);
        }
        this.selected.add(id);
        return this.show({ k: "gnome", id }, true);
      }
      // A finger's second tap on the one selected gnome lets it go (the original's right click on the background).
      if (this.lastFinger && this.selected.size === 1 && this.selected.has(id)) return this.letGo();
      return this.show({ k: "gnome", id });
    }
    const sel = this.mine();
    const tell = (act: "walk" | "dig" | "fell" | "attack" | "catch" | "pickup" | "use" | "open" | "mine" | "switch" | "smash" | "conquer" | "raze" | "convert", x: number, y: number, target?: number, z?: number) => {
      this.ctx.send({ c: "tell", gnomes: sel, act, x, y, target, ...(z !== undefined ? { z } : {}) });
      this.ping(cx, cy);
      this.ordered = target !== undefined && t?.glow !== undefined ? { id: target, color: t.glow, icon: this.actLook(act, target).icon, gnomes: [...sel], t: performance.now() } : null;
      this.glow();
    };
    if (t?.act === "attack") {
      if (sel.length) return tell("attack", 0, 0, t.id);
      const cr = s.creatures.find((q) => q.id === t.id);
      if (cr && !cr.hunted) this.ctx.send({ c: "attack", creature: cr.id });
      this.ctx.toast(tr(cr?.kind === "Troll" ? "The gnomes go for the troll." : cr?.kind === "Wuker" || cr?.kind === "Schwefelwuker" ? "The gnomes go for the wuker." : "The gnomes will catch it."));
      return this.close();
    }
    if (t?.act === "assign") {
      const b = s.buildings.find((q) => q.id === t.id)!;
      const g = s.gnomes.find((q) => q.id === sel[0])!;
      this.ctx.send({ c: "assign", gnome: g.id, building: b.id });
      this.ctx.toast(g.prefer === b.id ? tr("%1 no longer has a fixed workplace.", g.name) : tr("%1 now works at the %2.", g.name, this.name(b.kind)));
      return;
    }
    if (t?.act === "building") {
      if (this.lastFinger && this.open?.k === "building" && this.open.id === t.id) return this.letGo();
      this.selected.clear();
      return this.show({ k: "building", id: t.id! });
    }
    if (t?.act === "pickup") return tell("pickup", 0, 0, t.id);
    if (t?.act === "open" || t?.act === "read") return tell("open", 0, 0, t.id);
    if (t?.act === "mine") return tell("mine", 0, 0, t.id);
    if (t?.act === "switch") return tell("switch", 0, 0, t.id);
    if (t?.act === "smash") return tell("smash", 0, 0, t.id);
    if (t?.act === "conquer") return tell("conquer", 0, 0, t.id);
    if (t?.act === "raze") return tell("raze", 0, 0, t.id);
    if (t?.act === "convert") return tell("convert", 0, 0, t.id);
    if (t?.act === "catch") return tell("catch", 0, 0, t.id);
    if (t?.act === "use") return tell("use", 0, 0, t.id);
    if (t?.act === "box") {
      if (this.lastFinger && this.open?.k === "box" && this.open.id === t.id) return this.letGo();
      this.selected.clear();
      return this.show({ k: "box", id: t.id! });
    }
    if (t?.act === "fell") return sel.length ? tell("fell", 0, 0, t.id) : undefined;
    if (t?.act === "dig" && t.tile) return tell("dig", t.tile[0], t.tile[1]);
    if (t?.act === "walk" && t.tile) {
      // A second tap right beside where they are already going means that place again (the double tap that makes them
      // run): a thumb never hits the same tile twice.
      const goal = s.gnomes.find((g) => sel.includes(g.id) && g.job?.j === "walk")?.job as { to: number } | undefined;
      const now = performance.now();
      const again = goal && now - this.walkTold < 700 && Math.abs((goal.to % s.w) - t.tile[0]) <= 1 && Math.abs(Math.floor(goal.to / s.w) - t.tile[1]) <= 1;
      this.walkTold = now;
      // Where on the floor the click is, front to back (the original walks to the picked point).
      const r = this.root.getBoundingClientRect();
      const z = this.scene.floorSlab((cx - r.left) / (r.width || 1), (cy - r.top) / (r.height || 1)) ?? undefined;
      return again ? tell("walk", goal.to % s.w, Math.floor(goal.to / s.w), undefined, z) : tell("walk", t.tile[0], t.tile[1], undefined, z);
    }
    if (!sel.length) this.close();
  };

  // ---- leisure chats ---------------------------------------------------------------------------------------------

  private talkTexts: Promise<Map<string, TalkEntry[]>> | null = null;
  private chats: { lead: number; with: number; lines: { lead: boolean; text: string }[]; start: number; /** What the two greet each other with first. */ greet: [string, string] | null; /** And part with (sparetime_talk_bye: "xxb"), and since when. */ bye: [string, string] | null; byeAt?: number }[] = [];
  private bubbles = new Map<number, HTMLDivElement>();

  /** A chat began: its lines from the game's talk texts by topic and the leader's mood (z_spare_talk.tcl). */
  private async startChat(state: State, e: { lead: number; with: number; topic: string; seed: number }) {
    const lead = state.gnomes.find((g) => g.id === e.lead);
    if (!lead || lead.owner !== this.seat) return;
    this.loadTexts();
    this.talkTexts ??= loadTalk((f) => this.ctx.file(f));
    const texts = await this.talkTexts;
    const other = state.gnomes.find((g) => g.id === e.with);
    const mood = lead.mood ?? 0.8;
    const all = texts.get(e.topic) ?? texts.get("ooi") ?? [];
    // Small talk weighs 4 (sparetime_talkissue_entry $issue 4.0); 2 to its partner, else 1 (the partner elsewhere).
    const pat = lead.partner !== undefined && lead.partner === e.with ? 2 : 1;
    const fit = all.filter((t) => talkFits(t, lead.female, other?.female === lead.female, pat, 4, civState(state, lead.owner), mood));
    const from = fit.length ? fit : all.filter((t) => mood >= t.lo && mood <= t.hi);
    const pick = (from.length ? from : all)[e.seed % Math.max(1, (from.length ? from : all).length)];
    if (!pick) return;
    this.chats = this.chats.filter((c) => c.lead !== e.lead && c.with !== e.lead && c.lead !== e.with && c.with !== e.with);
    // First they greet each other (sparetime_talk_loop step 2: `sparetime_talk_answer "g"`, a line of "xxg" that fits
    // the speaker's mood, for 1.5 s, 3 s when it is long).
    const hello = (g: { mood?: number } | undefined, k: number, key = "xxg") => {
      const m = g?.mood ?? 0.8;
      const fitG = (texts.get(key) ?? []).filter((t) => t.lo <= m + 0.02 && t.hi >= m - 0.02);
      return fitG.length ? fitG[k % fitG.length].lines[0] : "";
    };
    const greet: [string, string] = [hello(lead, Math.floor(e.seed / 7)), hello(other, Math.floor(e.seed / 13))];
    const bye: [string, string] = [hello(lead, Math.floor(e.seed / 17), "xxb"), hello(other, Math.floor(e.seed / 19), "xxb")];
    // The listener answers what was said last by its sign (sparetime_talk_listen: `sparetime_talk_answer` of "." "?"
    // "!", commontalk's xxp, xxq, xxe by its mood), where the entry gives it no answer of its own.
    const turns = talkTurns(pick, Math.floor(e.seed / 1000));
    const lines: typeof turns = [];
    turns.forEach((l, i) => {
      lines.push(l);
      const sign = { ".": "xxp", "?": "xxq", "!": "xxe" }[l.text.trim().slice(-1)];
      if (!l.lead || turns[i + 1]?.lead === false || !sign) return;
      const answer = hello(other, Math.floor(e.seed / 23) + i, sign);
      if (answer) lines.push({ lead: false, text: answer });
    });
    // Each line in its speaker's gender, to its listener's (Polish: story.ts inGender).
    const fl = !!lead.female, fo = !!other?.female;
    const g2 = (l: { lead: boolean; text: string }) => ({ lead: l.lead, text: inGender(l.text, l.lead ? fl : fo, l.lead ? fo : fl) });
    const pair = (p: [string, string]): [string, string] => [inGender(p[0], fl, fo), inGender(p[1], fo, fl)];
    this.chats.push({ lead: e.lead, with: e.with, lines: lines.map(g2), start: performance.now(), greet: greet[0] || greet[1] ? pair(greet) : null, bye: bye[0] || bye[1] ? pair(bye) : null });
  }

  /** How many tiles beyond the screen's edge a talk still shows its line there (our own measure: the original has no such line). */
  private static readonly FAR = 4;

  /** The chats' lines over the speakers' heads, one after another, the two taking turns. */
  private drawChats() {
    const s = this.s;
    const now = performance.now();
    const shown = new Set<number>();
    const LINE_MS = 3600;
    // (A tile's size on the screen, in fractions of it.)
    const [o, ex, ey] = [this.scene.toScreen(0, 0), this.scene.toScreen(1, 0), this.scene.toScreen(0, 1)];
    const farX = JungleView.FAR * Math.abs(ex[0] - o[0]);
    const farY = JungleView.FAR * Math.abs(ey[1] - o[1]);
    const greetMs = (c: (typeof this.chats)[number]) => (c.greet ? (Math.max(c.greet[0].length, c.greet[1].length) > 40 ? 3000 : 1500) : 0);
    this.chats = this.chats.filter((c) => {
      const g = s?.gnomes.find((x) => x.id === c.lead);
      const talking = g?.job?.j === "talk";
      const k = Math.floor((now - c.start - greetMs(c)) / LINE_MS);
      // At its end the two say good-bye (1.5 s), unless the one leading it is gone.
      if (s && g && c.bye && c.byeAt === undefined && (!talking || k >= c.lines.length) && now - c.start > greetMs(c)) c.byeAt = now;
      if (c.byeAt !== undefined) return !!g && now - c.byeAt < 1500;
      return !!s && talking && k < c.lines.length;
    });
    const said: { who: number; text: string }[] = [];
    for (const c of this.chats) {
      const t = now - c.start - greetMs(c);
      if (c.byeAt !== undefined) said.push({ who: c.lead, text: c.bye![0] }, { who: c.with, text: c.bye![1] });
      else if (t < 0) said.push({ who: c.lead, text: c.greet![0] }, { who: c.with, text: c.greet![1] });
      else said.push({ who: c.lines[Math.floor(t / LINE_MS)].lead ? c.lead : c.with, text: c.lines[Math.floor(t / LINE_MS)].text });
    }
    const over: HTMLDivElement[] = [];
    for (const { who, text } of said) {
      if (!text) continue;
      const at = this.scene.headOnScreen(who);
      if (!at) continue;
      // A talk well off the screen isn't shown at its edge: only one within a few tiles of the nearest edge, in the
      // world's measure, so a small or zoomed-in screen doesn't hear further (2026-11-13: "you can see it too
      // far from view port", "distance ... to nearest edge").
      if (at[0] < -farX || at[0] > 1 + farX || at[1] < -farY || at[1] > 1 + farY) continue;
      let b = this.bubbles.get(who);
      if (!b) {
        b = document.createElement("div");
        b.className = "bubble";
        b.dataset.el = "chatBubble";
        this.hud.append(b);
        this.bubbles.set(who, b);
      }
      // (The texts' own line break is written out in them: "\n".)
      const line = text.replace(/\\n/g, "\n");
      if (b.textContent !== line) b.textContent = line;
      const r = this.root.getBoundingClientRect();
      // A speaker off the screen: the line waits at that edge, its tail stretched to the side the voice comes from
      // (2026-11-11). Our own addition: the original only plays the sound there.
      const nav = this.ctx.layout().kind === "phone" ? 72 : 0;
      const off = at[0] < 0 ? "off-left" : at[0] * r.width > r.width - nav ? "off-right" : at[1] < 0.06 ? "off-up" : at[1] > 1 ? "off-down" : "";
      const cls = off ? `bubble ${off}` : "bubble";
      if (b.className !== cls) b.className = cls;
      const midX = Math.max(110, Math.min(r.width - nav - 110, at[0] * r.width));
      const midY = Math.max(120, Math.min(r.height - 130, at[1] * r.height));
      if (off === "off-left" || off === "off-right") {
        b.style.left = `${off === "off-left" ? 40 : r.width - nav - 40}px`;
        b.style.top = `${midY}px`;
      } else if (off === "off-up") {
        b.style.left = `${midX}px`;
        b.style.top = "92px";
      } else {
        // Kept on the screen (a speaker at the edge still shows its whole line).
        b.style.left = `${midX}px`;
        b.style.top = `${off ? r.height - 40 : at[1] * r.height - 6}px`;
      }
      b.style.display = "block";
      shown.add(who);
      if (!off) over.push(b);
    }
    // Two speaking at once (the greeting, the good-bye; two chats side by side): the lines stacked, the lower
    // speaker's kept at its head and the other's lifted above it, never one over the other (2026-11-13).
    over.sort((a, b) => parseFloat(b.style.top) - parseFloat(a.style.top));
    for (let i = 1; i < over.length; i++) {
      const b = over[i];
      for (const o of over.slice(0, i)) {
        const [bx, by, ox, oy] = [parseFloat(b.style.left), parseFloat(b.style.top), parseFloat(o.style.left), parseFloat(o.style.top)];
        if (Math.abs(bx - ox) < (b.offsetWidth + o.offsetWidth) / 2 + 4 && by > oy - o.offsetHeight - 10 && by - b.offsetHeight < oy) b.style.top = `${oy - o.offsetHeight - 10}px`;
      }
    }
    for (const [id, b] of this.bubbles) if (!shown.has(id)) b.style.display = "none";
  }

  /** The selected gnomes of this seat still alive. */
  private mine(): number[] {
    const s = this.s;
    if (!s) return [];
    return [...this.selected].filter((id) => s.gnomes.some((g) => g.id === id && g.owner === this.seat));
  }

  /** Nothing selected any more: the windows closed, the dig menu back in the bottom place. */
  private letGo() {
    this.selected.clear();
    this.close();
    this.pick(null);
    this.glow();
    this.relayout();
  }

  private deselect() {
    this.selected.clear();
    if (this.open?.k === "gnome") this.close();
    this.glow();
  }

  /**
   * What is drawn under a canvas point, the likeliest first (the scene's one hit test, pickAt: each thing's glow
   * envelope). One list for what a click does (target), what the status line and a held finger name (under) and what
   * glows under the pointer, so they never disagree. Asked several times for one point (a held finger: both orders and
   * the name), it is measured once.
   */
  private picked: { key: string; at: number; list: Picked[] } | null = null;
  private picks(fx: number, fy: number, finger: boolean): Picked[] {
    const s = this.s;
    if (!s) return [];
    const key = `${fx}:${fy}:${finger}:${s.tick}`;
    const now = performance.now();
    if (this.picked?.key === key && now - this.picked.at < 100) return this.picked.list;
    const list = this.scene.pickAt(s, fx, fy, finger);
    this.picked = { key, at: now, list };
    return list;
  }

  /**
   * What a click on one picked thing does, given the selection and Alt; undefined: nothing of its own, the next thing
   * under the pointer (or the ground) is meant.
   */
  private targetOf(s: State, p: Picked, sel: boolean, alt: boolean): Target | undefined {
    // A building's box: a click (a tap) opens the box's window, as on a standing building, even with a gnome selected;
    // Alt has the selected gnome pick it up into its inventory, to be set down from there (eventgen.tcl: a boxed
    // production object gives "select" without Alt, evt_task_pickup with it; the manual en-13 "the wooden box only
    // with Alt"; The owner 2026-11-17 chose the script's way, for the mouse as for the finger). A held finger offers both.
    if (p.kind === "gnome") {
      const g = p.id;
      // Another clan's gnome with ours selected: an enemy's attacked with a click, a neutral's with Alt (eventgen.tcl:
      // evt_task_attack on a foreign Zwerg; attacking a neutral one is war).
      const q = s.gnomes.find((x) => x.id === g);
      if (q && sel && q.owner !== this.seat && !q.baby && (alt || s.players[this.seat]?.war?.includes(q.owner))) return { act: "attack", id: g, glow: GLOW.enemy };
      // Another clan's baby is never attacked: a click walks to it, Alt takes it into our clan, at war or not
      // (eventgen.tcl evtgen_gnome on subtype baby: evtgen_walk, with Alt evt_task_convert and the pickup pointer).
      if (q && sel && q.owner !== this.seat && q.baby) return alt ? { act: "convert", id: g, glow: GLOW.item } : { act: "walk", tile: [q.at % s.w, Math.floor(q.at / s.w)] };
      return { act: "select", id: g, glow: GLOW.gnome };
    }
    if (p.kind === "creature") {
      const cr = s.creatures.find((q) => q.id === p.id);
      if (!cr) return undefined;
      // A hamster and a caterpillar alike are caught (eventgen.tcl: both are items, class food, evt_task_pickup; Alt is
      // the plain walk there, never a blow: the owner 2026-11-17 "not sure hamster had attack option at all", "why is
      // caterpillar different from hamster"); with nobody selected a click has the clan catch it too (it glows as a
      // thing to take, never as an enemy). Any other creature is attacked.
      if (CAUGHT.includes(cr.kind)) return sel && alt ? undefined : { act: sel ? "catch" : "attack", id: cr.id, glow: GLOW.item };
      // One on the colony's side (the rules' attackRefusal: the dragon mother as an ally, the Introduction's own dummy)
      // is never a foe; a neutral one is attacked only by force, Alt or a held finger, as another clan's neutral gnome
      // (the Introduction's middle dummy, set_diplomacy 0 1 neutral: 2040o "force the attack").
      if (friendOfColony(s, cr) || (cr.side === "neutral" && !alt)) return undefined;
      return { act: "attack", id: cr.id, glow: GLOW.enemy };
    }
    // A treasure barrel: a selected gnome kicks it open (evt_task_open_box, the axe as its work icon).
    if (p.kind === "barrel") return sel ? { act: "open", id: p.id, glow: GLOW.item } : undefined;
    // A boulder: a selected gnome knocks stones out of it (eventgen.tcl: `*brocken` gives evt_task_mine and the dig
    // pointer; with Alt it walks there).
    if (p.kind === "boulder") return sel && !alt ? { act: "mine", id: p.id, glow: GLOW.assign } : undefined;
    // A switch: a selected gnome flips it (switcher.tcl druecken; its icon arrow_up/down, a button's arrow_right).
    // (Alt walks there instead, as on any thing that has no Alt order of its own: eventgen.tcl's `if {$alternate}
    // {return [evtgen_walk]}` before the switch.)
    if (p.kind === "switch") return sel && !alt ? { act: "switch", id: p.id, glow: GLOW.item } : undefined;
    // The trolls' door: selected gnomes smash it (Tipp 15; the attack's club and red). A lava door: a selected gnome
    // opens it by hand for a while (Lavawelt.tcl Tuer_LavaK objaction; with Alt it walks there).
    if (p.kind === "door") {
      if (s.doors?.find((d) => d.id === p.id)?.cls === "Tuer_LavaK") return sel && !alt ? { act: "open", id: p.id, glow: GLOW.item } : undefined;
      return sel ? { act: "smash", id: p.id, glow: GLOW.enemy } : undefined;
    }
    if (p.kind === "item") {
      const it = s.items.find((i) => i.id === p.id);
      if (!it) return undefined;
      if (it.kind === "Kiste" && it.holds) return sel && alt ? { act: "pickup", id: it.id, glow: GLOW.item } : { act: "box", id: it.id, glow: GLOW.item };
      if (sel && !alt) return { act: "pickup", id: it.id, glow: GLOW.item };
      // A book is picked up as any thing and read with Alt, lying about or carried (eventgen.tcl: Schatzbuch gives
      // evt_task_pickup, with Alt evt_task_open_box "readit"; The owner 2026-11-17 "go with the script unified semantics").
      if (sel && alt && it.kind === "Schatzbuch") return { act: "read", id: it.id, glow: GLOW.item };
      if (sel && alt && usable(it.kind)) return { act: "use", id: it.id, glow: GLOW.item };
      // (With nobody selected a lying thing is no order: what stands behind it is meant; on bare ground, its name.)
      return undefined;
    }
    // A mushroom: felled (with Alt the gnome walks there).
    // With nobody selected a mushroom is no order of its own, as in the original (eventgen.tcl gives evt_task_harvest
    // to a selected gnome only): what stands behind it is meant, the farm it grows in above all (2026-11-21:
    // "what i wanted to do was select the farm but i can't taps on pilze in the farm get captured").
    if (p.kind === "mushroom") return !sel || alt ? undefined : { act: "fell", id: p.id, glow: GLOW.item };
    if (p.kind === "building") {
      const onB = s.buildings.find((q) => q.id === p.id);
      if (!onB) return undefined;
      // Another clan's building (eventgen.tcl, is_attackable): an enemy's is attacked with a click and taken by its
      // flag with Alt (evt_task_prodattack; evt_task_buildingconquer, the pointer "pack", not an elevator or a guard
      // house); a neutral's is attacked with Alt, which is war (2026-11-13 "you can capture or attack a building").
      if (sel && onB.owner !== this.seat && onB.built) {
        const enemy = !!s.players[this.seat]?.war?.includes(onB.owner);
        if (enemy && alt && !CONQUER.never.includes(onB.kind)) return { act: "conquer", id: onB.id, glow: GLOW.enemy };
        if (enemy || alt) return { act: "raze", id: onB.id, glow: GLOW.enemy };
      }
      if (sel && alt && onB.owner === this.seat && onB.built && BUILDINGS[onB.kind].items.length) return { act: "assign", id: onB.id, glow: GLOW.assign };
      return { act: "building", id: onB.id };
    }
    return undefined;
  }

  private target(fx: number, fy: number, alt: boolean, finger = false, hold = false): Target {
    void hold;
    const s = this.s;
    if (!s) return null;
    const sel = this.mine().length > 0;
    const picks = this.picks(fx, fy, finger);
    for (const p of picks) {
      const t = this.targetOf(s, p, sel, alt);
      if (t !== undefined) return t;
    }
    // A lying thing with nobody selected and nothing behind it: its window (what it is).
    const lying = picks.find((p) => p.kind === "item");
    if (lying && !sel) return { act: "box", id: lying.id, glow: GLOW.item };
    const f = this.scene.floorAt(fx, fy);
    if (!f) return null;
    const [x, y] = f;
    // The ground (no tile row catches a thing: what is drawn there was picked above, by its outline). Only a building
    // not drawn yet (its model loading) is still found by its floor.
    const b = s.buildings.find((q) => x >= q.x && x < q.x + q.w && (y === q.y || y === q.y - 1) && !this.scene.drawn(q.id));
    if (b) return (this.targetOf(s, { kind: "building", id: b.id, key: "", inside: true, area: 0, depth: 0 }, sel, alt) as Target) ?? null;
    if (!sel) return null;
    if (s.tiles[y * s.w + x] === TILE.OPEN) {
      // The ground: where it would stand (a little lower when the click is in the air of a tunnel).
      for (let k = 0; k < 4 && y + k < s.h; k++) if (stand(s, (y + k) * s.w + x)) return { act: "walk", tile: [x, y + k] };
      return null;
    }
    // Rock, with gnomes selected: a click on a cell already planned sends them to dig it now, and Alt (the forced
    // order) digs where nothing is planned yet, marking the cell (2026-11-14 "force dig command not working").
    // The original's plain click on rock is its dig order (eventgen.tcl evtgen_gnome: evt_task_dig, the dig
    // pointer); ours keeps the unplanned rock for Alt, since a plain click there planned tunnels by accident (below).
    {
      const cell = this.cellOf(x, y);
      const tiles = [0, 1, 2, 3].map((k) => (cell[1] + (k >> 1)) * s.w + cell[0] + (k & 1)).filter((n) => cell[0] + 1 < s.w && n < s.tiles.length);
      const marks = s.players[this.seat]?.marks ?? [];
      if (tiles.some((n) => marks.includes(n)) || (alt && tiles.some((n) => markable(s, n, this.seat)))) return { act: "dig", tile: cell };
    }
    if (alt) return null;
    // Planning a dig only with the dig tool picked, on a phone and the desktop alike (2026-11-08 17:23 "my taps keep
    // planning a tunnel instead of ordering a move", 18:10 "don't suggest planning a dig if dig tool not selected";
    // the original digs only from the dig menu, BOTTOM_MENU_RE §2-3): a click on rock walks to the floor nearest it
    // in that column, as a finger lands a little low.
    for (const k of [-1, -2, 1, -3, 2, 3]) if (y + k >= 0 && y + k < s.h && stand(s, (y + k) * s.w + x)) return { act: "walk", tile: [x, y + k] };
    return null;
  }

  /** The 2×2 cell of the dig lattice a tile is in (its top-left tile). */
  private cellOf(x: number, y: number): [number, number] {
    const s = this.s!;
    const snap = (v: number, o: number) => (((v + o - 1) & ~1) + 1) - o;
    return [snap(x, s.level.x0), snap(y, s.level.y0)];
  }

  /**
   * The pointer's state for what is under it, as the scripts' event_generator names it (init/eventgen.tcl; engine-re.md
   * "The mouse pointer"): nothing selected `select`; with gnomes selected the ground `walk`, rock and a mushroom `dig`,
   * a thing or a hamster `pickup`, an enemy, a treasure barrel or the trolls' door `attack`, a switch or a thing to
   * use `use`, a workplace with Alt `assign`, own gnomes and buildings `select`; where they can't go `nowalk`.
   */
  private pointer3d: Pointer3d;
  private pointerState(show: { act: Act } | null): number {
    if (this.ctrl) return POINTER.pan;
    if (this.placing) return this.placing.drop ? POINTER.putdown : POINTER.unpack;
    if (this.tool === "dig" || this.tool === "undig" || this.tool === "cave") return POINTER.dig;
    if (this.tool) return POINTER.select;
    if (!this.mine().length) return POINTER.select;
    if (!show) return POINTER.nowalk;
    const by: Partial<Record<Act, number>> = { walk: POINTER.walk, dig: POINTER.dig, fell: POINTER.dig, mine: POINTER.dig, attack: POINTER.attack, open: POINTER.attack, smash: POINTER.attack, conquer: POINTER.pack, raze: POINTER.attack, convert: POINTER.pickup, catch: POINTER.pickup, pickup: POINTER.pickup, use: POINTER.use, read: POINTER.use, switch: POINTER.use, assign: POINTER.assign };
    return by[show.act] ?? POINTER.select;
  }

  /** The pointer over the map (a mouse, no tool): the glow and the order's symbol beside the hand. */
  private hover(e: PointerEvent | null) {
    if (e) this.lastMove = e;
    const show = e && !this.tool && !this.placing ? this.target(...this.frac(e), e.altKey || this.alt) : null;
    this.hoverGlow = show?.glow !== undefined && show.id !== undefined ? { id: show.id, color: show.glow } : null;
    const sym = show && this.mine().length ? this.actLook(show.act, show.id).icon : undefined;
    // The original's pointer (view/pointer.ts): its hand with the order's symbol; the page's cursor and our own
    // symbol beside it only without the model.
    if (this.pointer3d.ready) {
      if (this.canvas.style.cursor !== "none") this.canvas.style.cursor = "none";
      if (e) {
        const r = this.root.getBoundingClientRect();
        const k = this.root.clientWidth / (r.width || 1);
        // (A button held: the click's clip, as the engine's.)
        this.pointer3d.set(this.drag?.tilt ? POINTER.pan : e.buttons & 1 && !this.tool && !this.placing ? POINTER.click : this.pointerState(show), (e.clientX - r.left) * k, (e.clientY - r.top) * k, this.root.clientWidth, !!this.hoverGlow);
      } else this.pointer3d.set(null);
      this.pointer.style.display = "none";
    } else if (sym && e) {
      const r = this.root.getBoundingClientRect();
      const k = this.root.clientWidth / (r.width || 1);
      Object.assign(this.pointer.style, { display: "block", left: `${(e.clientX - r.left) * k + 16}px`, top: `${(e.clientY - r.top) * k + 14}px` });
      if (this.pointer.dataset.k !== sym) {
        this.pointer.dataset.k = sym;
        void this.url(sym).then((u) => u && this.pointer.dataset.k === sym && (this.pointer.src = u));
      }
    } else this.pointer.style.display = "none";
    this.hoverText(e);
    // A forced dig order (Alt on rock not planned yet) shows the cell it will mark, as the dig tool's brush; on a
    // planned cell the pointer's dig symbol says it all (the owner 11-15: "DONT also show the tunnel brush on top of planned
    // tunnel").
    if (!this.tool) {
      const s = this.s;
      const marks = s?.players[this.seat]?.marks ?? [];
      const cell = show?.act === "dig" && show.tile && s ? [0, 1, 2, 3].map((k) => ({ x: show.tile![0] + (k & 1), y: show.tile![1] + (k >> 1), ok: true })) : null;
      this.scene.showBrush(cell && s && !cell.some((c) => marks.includes(c.y * s.w + c.x)) ? cell : null);
    }
    this.glow();
  }

  private hoverText(e: PointerEvent | null) {
    const s = this.s;
    const text = s && e && this.classicHud() ? this.under(s, ...this.frac(e)) : "";
    this.hoverLine.textContent = text;
    this.hoverLine.style.display = text ? "block" : "none";
  }

  /** A gnome's status line (the original's: "Fiona (F) 2 seconds idle", "HP:100% AL:60% NU:59%"). */
  /** What a gnome is doing, in words (a baby's mood by its name). */
  private doing(q: Gnome): string {
    const tr = this.ctx.tr;
    if (q.sleeping) return tr("sleeping");
    if (q.job?.j === "fuss") return tr(FUSS[q.job.act] ?? q.job.act);
    if (q.job?.j === "fun") return tr(FUN[q.job.act] ?? "having fun");
    return q.job ? tr(JOBS[q.job.j] ?? q.job.j) : q.baby && q.crawl && q.path.length ? tr("crawling") : tr("idle");
  }

  private gnomeLine(s: State, q: Gnome, family = false): string {
    const tr = this.ctx.tr;
    const doing = this.doing(q);
    const pc = (v: number) => String(Math.round(Math.max(0, Math.min(1, v)) * 100));
    const clan = q.owner !== this.seat && q.owner >= 8 ? ` · ${s.clans[q.owner - 8]?.name ?? ""}` : "";
    const line = `${q.name} (${q.female ? "F" : "M"}) ${doing}${clan}\n${tr("Health")} ${pc(q.hp)}% · ${tr("Alertness")} ${pc(q.alertness)}% · ${tr("Nutrition")} ${pc(q.nutrition)}%`;
    return family && q.owner === this.seat ? [line, ...this.familyLines(s, q)].join("\n") : line;
  }

  /**
   * A gnome's family as the Pedigree lists it (info_stammbaum.tcl infowin_pedigreeshow): its partner, mother, father
   * and children (its own, else its partner's), in the original's words; "dead!" for one no longer alive. Only the
   * lines it has (a held finger's box is small).
   */
  private familyLines(s: State, q: Gnome): string[] {
    const L = (key: string) => (this.lmsgs.get(key)?.[document.documentElement.lang || "en"] ?? this.ctx.tr(key)).trim();
    const who = (id: number | undefined) => (id ? s.gnomes.find((x) => x.id === id)?.name ?? L("dead!") : "");
    let kids = s.gnomes.filter((c) => c.mother === q.id || c.father === q.id);
    if (!kids.length && q.partner) kids = s.gnomes.filter((c) => c.mother === q.partner || c.father === q.partner);
    const out: string[] = [];
    if (q.partner) out.push(`${L("Partner: ")} ${who(q.partner)}`);
    const parents = [q.mother ? `${L("Mother: ")} ${who(q.mother)}` : "", q.father ? `${L("Father: ")} ${who(q.father)}` : ""].filter(Boolean);
    if (parents.length) out.push(parents.join(" · "));
    if (kids.length) out.push(`${L(kids.length === 1 ? "Child: " : "Children: ")} ${kids.map((k) => k.name).join(", ")}`);
    return out;
  }

  /** The held finger's order that opens the original's Pedigree (F6) on this gnome, selecting it. */
  /** One of our gnomes into the selection or out of it: the original's Shift-click (manual en-12), for a finger. */
  private addAct(q: Gnome) {
    const has = this.selected.has(q.id);
    return {
      icon: has ? "buttons/minus" : "buttons/plus",
      label: has ? this.ctx.tr("Take out of the selection") : this.ctx.tr("Add to the selection"),
      run: () => {
        if (has) this.selected.delete(q.id);
        else this.selected.add(q.id);
        this.glow();
        this.relayout();
      },
    };
  }

  private pedigreeAct(q: Gnome) {
    return {
      icon: `docpix/${q.baby ? "baby" : q.female ? "frau" : "mann"}_wiggles`,
      label: this.lmsgs.get("Stammbaum")?.[document.documentElement.lang || "en"] ?? this.ctx.tr("Pedigree"),
      run: () => {
        this.selected = new Set([q.id]);
        if (this.doc.page !== "pedigree") this.docToggle("pedigree");
      },
    };
  }

  /**
   * What Alt does with a thing a gnome carries, the one table for the inventory's Alt-click and a finger's use icon:
   * food eaten and drink drunk (evt_task_useitem; a drink's use is drinkpotion), the hermit's map looked at
   * (infoobjs.tcl Karte use: picture_box karte_a.tga), a book read where the gnome stands (z_procs.tcl open_box: put
   * down, then read). Its icon is the thing's own (a gui path, as every held finger's order). Null: nothing to use.
   */
  private useOf(g: Gnome, h: { id: number; kind: ItemKind }): { title: string; icon: string; run: () => void } | null {
    const tr = this.ctx.tr;
    const tell = (act: "use" | "open") => () => (this.ctx.send({ c: "tell", gnomes: [g.id], act, x: 0, y: 0, target: h.id }), this.pick(null), (this.panelKey = ""));
    if (h.kind === "Karte") return { title: tr("Look at the map"), icon: icon(h.kind), run: () => (this.pick(null), this.picture("Karte_a")) };
    if (h.kind === "Schatzbuch") return { title: tr("Read it"), icon: icon(h.kind), run: tell("open") };
    if (usable(h.kind)) return { title: DRINK[h.kind] ? tr("Drink it") : tr("Eat it"), icon: icon(h.kind), run: tell("use") };
    return null;
  }

  /** A lying thing's name on the status line: a book by its title, a box by what it holds. */
  private itemName(item: { kind: ItemKind; holds?: string; gain?: [string, number] }): string {
    if (item.kind === "Schatzbuch" && item.gain) return this.messages.get(bookTitleKey(item.gain)) ?? this.name(item.kind);
    return item.kind === "Kiste" && item.holds ? `${this.name("Kiste")}: ${this.name(item.holds)}` : this.name(item.kind);
  }

  /**
   * The fighting skill a weapon takes (init/fight.tcl fight_weapon's least experience; get_best_weapon passes over a
   * weapon the gnome hasn't it for), as a second line: an addition of ours (EXTRAS weaponSkill; The owner 2026-11-22
   * "weapons like ax should have a minimal skill required to use them, visible, I think, on hover").
   */
  private weaponNeed(kind: string): string {
    const need = BLOWS.weapon[kind]?.[2] ?? 0;
    const part = WEAPON_PART[kind];
    if (!need || !part || !this.extra("weaponSkill")) return "";
    return `\n${this.skillName(part)} ${Math.round(need * 100)}%+`;
  }

  /** What the pointer is over, named as the original's status line names it (the thing a click there means first). */
  private under(s: State, fx: number, fy: number, finger = false): string {
    const p = this.picks(fx, fy, finger)[0];
    if (p?.kind === "gnome") {
      const q = s.gnomes.find((x) => x.id === p.id);
      return q ? this.gnomeLine(s, q) : "";
    }
    if (p?.kind === "creature") return this.name(s.creatures.find((q) => q.id === p.id)?.kind ?? "");
    // The story's people (set_objname this "Einsiedler"; set_hoverable 1).
    if (p?.kind === "person") return this.name(p.key);
    if (p?.kind === "item") {
      const it = s.items.find((i) => i.id === p.id);
      return it ? this.itemName(it) + this.weaponNeed(it.kind) : "";
    }
    if (p?.kind === "mushroom") return this.name("Pilz");
    if (p?.kind === "building") return this.name(s.buildings.find((q) => q.id === p.id)?.kind ?? "");
    if (p?.kind === "barrel") return this.name(s.barrels.find((b) => b.id === p.id)?.kind ?? "Schatztonne");
    if (p?.kind === "boulder") return this.name(`${s.boulders?.find((b) => b.id === p.id)?.gives ?? "Stein"}brocken`);
    // A switch by its own name where its class has one (the laser's "Strange Light", Fenris's jug, the anvil), as the
    // original's hover names every object by its class; the levers and buttons are all "Switch".
    if (p?.kind === "switch") {
      const cls = s.switches?.find((w) => w.id === p.id)?.cls ?? "";
      return this.name(NAMES[cls] ? cls : "Schalter");
    }
    // A door by its class (a trolls' door or gate, the lava door: messages.txt Trolltuer, Trolltor_links, Tuer_LavaK).
    if (p?.kind === "door") return this.name(s.doors?.find((d) => d.id === p.id)?.cls ?? "Trolltuer");
    const f = this.scene.floorAt(fx, fy);
    if (!f) return "";
    const [x, y] = f;
    const b = s.buildings.find((q) => x >= q.x && x < q.x + q.w && (y === q.y || y === q.y - 1) && !this.scene.drawn(q.id));
    return b ? this.name(b.kind) : "";
  }

  /** White round the selected gnomes, the hover's colour round what's under the pointer. */
  private glow() {
    // No glow and no health bars while a cutscene plays (the owner 11-10, the vertical slice: the original's sequencer hides
    // the interface, the selection's marks with it).
    if (this.cut) return void this.scene.showGlow([]);
    const list = this.mine().map((id) => ({ id, color: GLOW.gnome }));
    if (this.hoverGlow && !this.selected.has(this.hoverGlow.id)) list.push(this.hoverGlow);
    const o = this.orderedNow();
    if (o && !list.some((q) => q.id === o.id)) list.push({ id: o.id, color: o.color });
    // The building or box whose window is open shines as a selected gnome does (2026-11-11 21:15).
    const op = this.open;
    if ((op?.k === "building" || op?.k === "box") && !list.some((q) => q.id === op.id)) list.push({ id: op.id, color: GLOW.gnome });
    // The rings always carry the white outline, the selection's own (their shaders 4 and 6 are "with glow":
    // engine-re.md "Lying objects, model materials, particle modes").
    const st = this.s;
    if (st) for (const it of apparent(st, this.seat).items) if (it.kind.startsWith("Ring_") && !list.some((q) => q.id === it.id)) list.push({ id: it.id, color: GLOW.gnome });
    // What our gnomes fight glows red for the whole fight, its health over it (2026-11-10 21:48: "once you attack
    // it... it gets a red glow around it").
    const s = this.s;
    if (s)
      for (const g of s.gnomes)
        if (g.owner === this.seat && g.job?.j === "fight" && !g.job.catch) {
          const id = g.job.creature;
          const q = list.find((x) => x.id === id);
          if (q) q.color = GLOW.enemy;
          else if (s.creatures.some((c) => c.id === id)) list.push({ id, color: GLOW.enemy });
        }
    // Co-op: what another player has selected shines in their colour (the name tag over it says whose).
    if (this.extra("coopEyes")) for (const peer of this.peers.values()) for (const id of peer.sel) if (!list.some((q) => q.id === id)) list.push({ id, color: PEER_GLOW });
    this.scene.showGlow(list);
  }

  /** The ordered target while a told gnome is still on it and it is still there; dropped after. */
  private orderedNow() {
    const o = this.ordered;
    const s = this.s;
    if (!o || !s) return null;
    const there = s.items.some((i) => i.id === o.id) || s.creatures.some((c) => c.id === o.id) || s.gnomes.some((g) => g.id === o.id) || s.mushrooms.some((m) => m.id === o.id) || s.barrels.some((b) => b.id === o.id) || !!s.boulders?.some((b) => b.id === o.id);
    // A fresh order counts as on (the server's state comes a tick later).
    const busy = performance.now() - o.t < 1500 || s.gnomes.some((g) => o.gnomes.includes(g.id) && g.told);
    // On a creature the mark only confirms the order and goes: in the fight its health bar shows there, and the mark
    // sat over it (2026-11-11 21:00: "being attacked symbol covers health bar, it can disappear quickly").
    const brief = s.creatures.some((c) => c.id === o.id);
    if (!there || !busy || performance.now() - o.t > (brief ? 1500 : 60000)) return (this.ordered = null), null;
    return o;
  }

  /** Co-op: tells the others what is selected here (at most once a second), and draws their names over theirs. */
  private drawPeers() {
    const p = this.ctx.peers;
    if (!p) return;
    const now = performance.now();
    // (And what of the map this screen shows, to a tenth of a tile: its frame on their map and over their game.)
    const view = this.cut ? null : (this.scene.viewRect()?.map((n) => Math.round(n * 10) / 10) ?? null);
    const mine = JSON.stringify([[...this.selected], view]);
    if (mine !== this.peerSent && now - this.peerAt > 1000) (p.tell({ sel: [...this.selected].slice(0, 20), ...(view ? { view } : {}) }), (this.peerSent = mine), (this.peerAt = now));
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    for (const [name, peer] of this.peers) {
      peer.sel.forEach((id, k) => {
        const tag = (peer.tag[k] ??= this.peerTag(name));
        // Right over its head (above its own health bar).
        const at = this.cut ? null : (this.scene.headOnScreen(id) ?? this.scene.actorOnScreen(id));
        if (at) Object.assign(tag.style, { display: "block", left: `${at[0] * w}px`, top: `${at[1] * h - 30}px` });
        else tag.style.display = "none";
      });
      for (const tag of peer.tag.splice(peer.sel.length)) tag.remove();
      this.drawPeerView(name, peer, w, h);
    }
  }
  /**
   * Co-op: the part of the map another player looks at, as a dashed frame with their name where it shows on this
   * screen, or as their name at the screen's edge toward it (a tap goes there). The owner, 2026-11-13: "show other
   * player viewport border on minimap and perhaps even over the game ... so you see what they are up to".
   */
  private drawPeerView(name: string, peer: { view: [number, number, number, number] | null; frame: HTMLElement | null }, w: number, h: number) {
    const v = this.cut || !this.extra("coopEyes") ? null : peer.view;
    if (!v) return void (peer.frame && (peer.frame.style.display = "none"));
    if (!peer.frame) {
      const f = (peer.frame = document.createElement("div"));
      f.className = "peerView";
      f.dataset.el = "peerView";
      f.append(document.createElement("b"));
      f.firstElementChild!.addEventListener("click", () => {
        const at = this.peers.get(name)?.view;
        if (!at) return;
        const [x, y] = this.scene.tileCentre((at[0] + at[2]) / 2 - 0.5, (at[1] + at[3]) / 2 - 0.5);
        (this.scene.look.x = x), (this.scene.look.y = y);
      });
      this.hud.append(f);
    }
    const a = this.scene.toScreen(v[0], v[1]);
    const b = this.scene.toScreen(v[2], v[3]);
    const [l, t, r, d] = [Math.min(a[0], b[0]) * w, Math.min(a[1], b[1]) * h, Math.max(a[0], b[0]) * w, Math.max(a[1], b[1]) * h];
    const away = r < 0 || l > w || d < 0 || t > h;
    const label = peer.frame.firstElementChild as HTMLElement;
    peer.frame.classList.toggle("away", away);
    Object.assign(peer.frame.style, { display: "block", left: `${l}px`, top: `${t}px`, width: `${r - l}px`, height: `${d - t}px` });
    // The name inside the frame's top left corner, kept on the screen; away, at the edge toward it with an arrow.
    const cx = Math.max(8, Math.min(w - 90, away ? (l + r) / 2 - 30 : Math.max(l, 0) + 6));
    const cy = Math.max(52, Math.min(h - 90, away ? (t + d) / 2 : Math.max(t, 0) + 6));
    const arrow = !away ? "" : r < 0 ? "◀ " : l > w ? "▶ " : d < 0 ? "▲ " : "▼ ";
    label.textContent = arrow + name;
    Object.assign(label.style, { left: `${cx - l}px`, top: `${cy - t}px` });
  }
  private peerTag(name: string) {
    const tag = document.createElement("div");
    tag.className = "peerTag";
    tag.dataset.el = "peerTag";
    tag.textContent = name;
    this.hud.append(tag);
    return tag;
  }

  /** The ordered target's icon over it, every frame (orderedNow). */
  private drawOrder() {
    this.drawPeers();
    // The tap mark over a plan waiting for its second tap.
    const wa = this.waitAt && (this.tool === "dig" || this.tool === "cave") ? this.scene.toScreen(this.waitAt[0], this.waitAt[1]) : null;
    if (wa) Object.assign(this.tapMark.style, { display: "block", left: `${wa[0] * this.root.clientWidth}px`, top: `${wa[1] * this.root.clientHeight}px` });
    else this.tapMark.style.display = "none";
    const o = this.ordered && this.orderedNow();
    const at = o?.icon ? this.scene.actorOnScreen(o.id) : null;
    if (!o || !o.icon || !at || this.cut) return void (this.orderMark.style.display = "none");
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    Object.assign(this.orderMark.style, { display: "block", left: `${at[0] * w - 18}px`, top: `${at[1] * h - 40}px` });
    if (this.orderMark.dataset.k !== o.icon) {
      const k = o.icon;
      this.orderMark.dataset.k = k;
      void this.url(k).then((u) => u && this.orderMark.dataset.k === k && (this.orderMark.src = u));
    }
  }

  /**
   * The pointer's symbol, the brush and the shadow are what the tool, the selection and the scene are now: looked at
   * again whenever one of those changes, not only when the mouse next moves (2026-11-22: the pickaxe stayed by
   * the pointer after a right click let the stamp go, the unpack symbol after a building was planned, the cave's stamp
   * went along with the pointer through a cutscene).
   */
  private pointerKey = "";
  private ctrl = false;
  private pointerNow() {
    const key = `${this.tool}|${this.placing ? (this.placing.drop ? "d" : "u") : ""}|${this.selected.size}|${this.cut ? 1 : 0}|${this.ctrl}`;
    if (key === this.pointerKey) return;
    this.pointerKey = key;
    if (this.cut) return void (this.scene.showBrush(null), this.scene.showGhost(null));
    if (!this.tool) this.scene.showBrush(null);
    if (!this.placing && !this.dropping) this.scene.showGhost(null);
    if (this.lastMove) this.hover(this.lastMove);
  }

  private onAlt = (e: KeyboardEvent) => {
    // Ctrl turns the view (the original's camera key): the pointer shows it.
    if (e.key === "Control") this.ctrl = e.type === "keydown";
    if (e.key !== "Alt") return;
    // Not the browser's menu bar: Alt is the original's second order.
    e.preventDefault();
    this.alt = e.type === "keydown";
    if (this.lastMove) this.hover(this.lastMove);
    // The inventory's tooltips follow (what a click there does now).
    for (const t of this.inv.querySelectorAll<HTMLElement>("[data-el^='inv-']")) t.dispatchEvent(new Event("pointerenter"));
    // (Placing a box: the shadow turns from the building to the box and back at once.)
    if (this.placing && this.lastMove) this.ghostAt = this.ghost(...this.frac(this.lastMove));
  };

  /** Keys held that move the view: the arrows (the original's, en-05), and W A S D (an addition, EXTRAS wasdCamera). */
  private held = new Set<string>();
  private lastPan = 0;
  private static PAN: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], a: [-1, 0], d: [1, 0], w: [0, 1], s: [0, -1],
    // The number pad pans as the original's (engine-re.md "Keys the engine binds itself": 7 8 9 / 4 6 / 1 2 3).
    Numpad7: [-1, 1], Numpad8: [0, 1], Numpad9: [1, 1], Numpad4: [-1, 0], Numpad6: [1, 0], Numpad1: [-1, -1], Numpad2: [0, -1], Numpad3: [1, -1] };
  /** The gnome the camera stays on (F8, again to let go: the engine's follow flag). */
  private following: number | null = null;
  /** What the camera follows now ("lore" the steam cart, "g<id>" a gnome, "" nothing): JungleScene.follow. */
  private followKey = "";

  /** Where the mouse is at the screen's edge: the way the view moves (panByKeys), null away from the edges. */
  private edge: [number, number] | null = null;
  private onEdge = (e: globalThis.Event) => {
    // A mouse only: a finger at the edge is a tap, not a wish to move on.
    if (!(e instanceof PointerEvent) || e.pointerType !== "mouse") return void (this.edge = null);
    // (A strip, not the last pixel: at the very top a browser in full screen takes the pointer for its own bar, the owner
    // 2026-11-14 "bigger hitbox for scrolling the map bc very top pixels hover gets captured by the browser".)
    const x = e.clientX <= EDGE.side ? -1 : e.clientX >= innerWidth - 1 - EDGE.side ? 1 : 0;
    const y = e.clientY <= EDGE.top ? 1 : e.clientY >= innerHeight - 1 - EDGE.side ? -1 : 0;
    this.edge = e.type === "pointermove" && (x || y) ? [x, y] : null;
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.held.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);
    this.held.delete(e.code);
  };

  /** Moves the view while a key is held: about a screen width (at this distance) in 1.5 s, whatever the frame rate. */
  private panByKeys() {
    // (A scene's camera lets go of any follow: sequencer.tcl's sq_camera fix / move and its end, `set_camerafollow -1`.)
    if (this.cut) return void ((this.following = null), (this.followKey = ""));
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastPan) / 1000);
    this.lastPan = now;
    // The camera follows the steam cart while its row's camera is on (Dampflore update_camera: `set_camerafollow this
    // 1.75`), else the gnome of F8 while it is ours; the scene's follow moves it (JungleScene.follow).
    if (this.following !== null && !this.s?.gnomes.some((g) => g.id === this.following && g.owner === this.seat)) this.following = null;
    const follow = this.open?.k === "lore" && this.loreCam ? "lore" : this.following !== null ? `g${this.following}` : "";
    if (follow !== this.followKey) {
      this.followKey = follow;
      if (follow === "lore") this.scene.followLore(true);
      else this.scene.followThing(this.following);
    }
    // The pointer at the screen's edge moves the view too (the manual, en-06), where the game has the whole screen:
    // in a window the pointer is only on its way out.
    const edge = this.edge && (!!document.fullscreenElement || matchMedia("(display-mode: fullscreen)").matches) ? this.edge : null;
    if (!this.held.size && !edge) return;
    let dx = edge?.[0] ?? 0;
    let dy = edge?.[1] ?? 0;
    for (const k of this.held) {
      const v = JungleView.PAN[k];
      if (v) (dx += v[0]), (dy += v[1]);
    }
    const look = this.scene.look;
    const v = look.dist * 0.6 * dt;
    look.x += dx * v;
    look.y += dy * v;
  }

  private static readonly DOC_KEYS: Record<string, DocPage> = { F1: "help", F3: "gnomes", F4: "prods", F5: "techtree", F6: "pedigree", F7: "questlog" };
  private onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.metaKey) return;
    // The groups (the manual, en-06): Ctrl + a digit keeps the selected gnomes under it, the digit alone selects them
    // (a second press looks at them). A browser's tab keeps Ctrl + digit for itself: Alt + digit does the same there.
    const digit = /^Digit(\d)$/.exec(e.code)?.[1];
    // The number pad: pan, 5 the view as it starts, * and / the zoom (engine-re.md "Keys the engine binds itself").
    if (e.code.startsWith("Numpad") && !e.ctrlKey && !e.altKey && !this.cut) {
      if (JungleView.PAN[e.code]) return this.held.add(e.code), e.preventDefault();
      if (e.code === "Numpad5") return Object.assign(this.scene.look, { yaw: 0, pitch: 0, dist: JungleScene.ZOOM.start }), e.preventDefault();
      if (e.code === "NumpadMultiply") return this.zoomBy(1.25), e.preventDefault();
      if (e.code === "NumpadDivide") return this.zoomBy(0.8), e.preventDefault();
    }
    if (digit && (e.ctrlKey || e.altKey)) {
      const sel = this.mine();
      if (sel.length) this.groups.set(digit, sel);
      else this.groups.delete(digit);
      return e.preventDefault();
    }
    if (e.ctrlKey || e.altKey) return;
    if (digit && !this.cut) {
      const s = this.s;
      const ids = (this.groups.get(digit) ?? []).filter((id) => s?.gnomes.some((g) => g.id === id && g.owner === this.seat));
      if (!ids.length) return;
      const again = ids.length === this.selected.size && ids.every((id) => this.selected.has(id));
      this.selectAll(ids);
      if (again) this.scene.centre(ids[0]);
      return e.preventDefault();
    }
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (JungleView.PAN[k] && (k.length > 1 || this.extra("wasdCamera"))) {
      this.held.add(k);
      e.preventDefault();
      return;
    }
    // The original has no letters for the tools; Tab steps through the gnomes (en-06).
    if (k === "Tab") (this.nextGnome(), e.preventDefault());
    else if (k === "g") this.nextGnome();
    else if (k === "Escape" && this.cut) (this.skipScene(), e.stopPropagation());
    else if (k === "Escape" && (this.tool || this.open || this.selected.size)) (this.pick(null), this.deselect(), this.close(), e.stopPropagation());
    else if (k === "Escape" && this.gameMenu.style.display !== "none") (this.gameMenuOpen(false), e.stopPropagation());
    else if (k === "Escape" && this.doc.page) (this.doc.close(), e.stopPropagation());
    // The manual's keys (en-06): F1 the help (the travel diary), F3 the dwarfs, F4 the facilities, F5 the tech tree, F6 the pedigree, F7 the quest log.
    // (F5 reloads a browser's page: the tech tree's key only where the game is its own window.)
    else if (k in JungleView.DOC_KEYS && (k !== "F5" || matchMedia("(display-mode: fullscreen), (display-mode: standalone)").matches || !!document.fullscreenElement)) (this.docToggle(JungleView.DOC_KEYS[k]), e.preventDefault());
    // F8: the camera stays on the first selected gnome, again lets go (en-06; The engine's follow flag).
    else if (k === "F8") ((this.following = this.following === null && this.mine().length ? this.mine()[0] : null), e.preventDefault());
    // F9: every selected gnome puts down all it has (the engine: evt_task_dropall), where it stands.
    else if (k === "F9") {
      const s = this.s;
      for (const id of this.mine()) {
        const g = s?.gnomes.find((x) => x.id === id);
        if (g?.inv.length) this.ctx.send({ c: "drop", gnome: g.id, items: g.inv.map((h) => h.id), x: g.at % s!.w, y: Math.floor(g.at / s!.w) });
      }
      e.preventDefault();
    }
    else if (k === "+" || k === "=") this.zoomBy(1.25);
    else if (k === "-") this.zoomBy(0.8);
  };

  // ---- what the platform asks ----------------------------------------------------------------------------

  capture(): HTMLCanvasElement {
    const r = this.root.getBoundingClientRect();
    const k = this.root.clientWidth / (r.width || 1);
    const c = document.createElement("canvas");
    c.width = Math.max(1, this.root.clientWidth);
    c.height = Math.max(1, this.root.clientHeight);
    const g = c.getContext("2d")!;
    // Drawn now and copied in the same task (the WebGL buffer is cleared once the frame is shown).
    this.scene.render();
    g.drawImage(this.scene.renderer.domElement, 0, 0, c.width, c.height);
    const at = (el: Element) => {
      const b = el.getBoundingClientRect();
      return { x: (b.left - r.left) * k, y: (b.top - r.top) * k, w: b.width * k, h: b.height * k };
    };
    // The HUD as it looks: panels, buttons, icons, numbers.
    for (const el of this.hud.querySelectorAll<HTMLElement>(".panel,.btn,.tool")) {
      if (!el.offsetParent) continue;
      const q = at(el);
      g.fillStyle = el.classList.contains("panel") ? "rgba(16,14,12,.86)" : "#1e1915";
      g.strokeStyle = el.classList.contains("on") ? "#f2e2a6" : "#8d8474";
      g.lineWidth = 2;
      g.beginPath();
      if (el.classList.contains("btn")) g.arc(q.x + q.w / 2, q.y + q.h / 2, q.w / 2 - 1, 0, Math.PI * 2);
      else g.rect(q.x + 1, q.y + 1, q.w - 2, q.h - 2);
      g.fill();
      g.stroke();
    }
    for (const im of this.hud.querySelectorAll<HTMLImageElement>("img")) {
      if (!im.offsetParent || !im.complete) continue;
      const q = at(im);
      g.drawImage(im, q.x, q.y, q.w, q.h);
    }
    g.fillStyle = "#eadfc4";
    g.textBaseline = "top";
    const walker = document.createTreeWalker(this.hud, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || !el.offsetParent || !n.textContent?.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const b = range.getBoundingClientRect();
      g.font = getComputedStyle(el).font;
      g.fillText(n.textContent, (b.left - r.left) * k, (b.top - r.top) * k);
    }
    return c;
  }

  elements(): ScreenElement[] {
    const r = this.root.getBoundingClientRect();
    if (!r.width || !r.height) return [];
    const out: ScreenElement[] = [];
    const box = (id: string, label: string, q: { left: number; top: number; width: number; height: number }) =>
      out.push({ id, label, x: (q.left - r.left) / r.width, y: (q.top - r.top) / r.height, w: q.width / r.width, h: q.height / r.height });
    for (const b of this.hud.querySelectorAll<HTMLElement>("[data-el]")) if (b.offsetParent) box(b.dataset.el!, `${b.tagName === "BUTTON" ? "button" : "panel"}: ${b.title || b.dataset.el}`, b.getBoundingClientRect());
    const s = this.s;
    if (s) {
      const tileBox = (x0: number, y0: number, x1: number, y1: number) => {
        const [ax, ay] = this.scene.toScreen(x0, y0);
        const [bx, by] = this.scene.toScreen(x1, y1);
        return { left: r.left + ax * r.width, top: r.top + ay * r.height, width: (bx - ax) * r.width, height: (by - ay) * r.height };
      };
      for (const b of s.buildings) box(`building-${b.id}`, `building: ${b.kind}${b.built ? "" : " (being built)"}`, tileBox(b.x, b.y - 1, b.x + b.w, b.y + 1));
      for (const g of s.gnomes) box(`gnome-${g.id}`, `gnome: ${g.name}`, tileBox((g.at % s.w) + 0.2, Math.floor(g.at / s.w), (g.at % s.w) + 0.8, Math.floor(g.at / s.w) + 1));
    }
    return out.filter((e) => e.x + e.w > 0 && e.y + e.h > 0 && e.x < 1 && e.y < 1);
  }

  private frozen = false;
  /** A note is being given over the game: the picture holds still (the platform stops the clock and the input). */
  freeze(on: boolean) {
    this.frozen = on;
  }

  oddities() {
    return this.scene.oddities;
  }

  context(): Record<string, unknown> {
    const { x, y, dist } = this.scene.look;
    return { tool: this.tool, placing: this.placing, open: this.open, look: [Math.round(x), Math.round(-y)], dist: Math.round(dist), ...(this.cut ? { cutscene: this.cut.name, cutAt: this.cut.seq.where() } : {}) };
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.credits?.stop();
    this.intro.destroy();
    this.resize.disconnect();
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("keydown", this.onAlt);
    window.removeEventListener("pointermove", this.onEdge);
    document.removeEventListener("mouseleave", this.onEdge);
    window.removeEventListener("keyup", this.onAlt);
    window.removeEventListener("keyup", this.onKeyUp);
    this.scene.dispose();
    this.sound.dispose();
    for (const u of this.urls.values()) void u.then((x) => x && URL.revokeObjectURL(x));
    this.root.remove();
  }
}

/** The original's hand (gui/Hand.png, 20 px) drawn twice as big as a CSS cursor, its fingertip the hot spot. */
async function hand(url: string): Promise<string | null> {
  const im = new Image();
  im.src = url;
  await im.decode().catch(() => null);
  if (!im.width) return null;
  const c = document.createElement("canvas");
  c.width = c.height = 40;
  const g = c.getContext("2d")!;
  g.imageSmoothingEnabled = false;
  g.drawImage(im, 0, 0, 40, 40);
  return `url(${c.toDataURL()}) 4 2, auto`;
}
