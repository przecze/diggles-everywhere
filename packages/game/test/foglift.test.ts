// A room's fog lifts when a gnome comes near it (infoobjs.tcl Info_Fog_Aufdecker): the trolls' fortress, the hermit's
// room and the voodoo camp show whole from their door on, not only as far as a gnome's own sight.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { explored, sceneEye, sceneSeen, seen } from "../src/jungle/fog.ts";
import { rules } from "../src/jungle/rules.ts";
import { type State, templateDepth } from "../src/jungle/state.ts";
import { TILE, stampObjects } from "../src/world/level.ts";

const scene = () => rules.create(rules.scenes!.find((x) => x.id === "item:Stein")!.setup as never) as State;
const tpl = new URL("../../../game-assets/data/Templates/urw_unq_troll_001_a.tcl", import.meta.url);

test("the fortress's template has its lifter with the editor's ranges", { skip: !existsSync(tpl) && "no game-assets" }, () => {
  const lifts = stampObjects(readFileSync(tpl, "latin1"), 0, 0).filter((o) => o.cls === "Info_Fog_Aufdecker");
  assert.equal(lifts.length, 1);
  const l = lifts[0].lift!;
  assert.ok(l.xr >= 10 && l.yr >= 5 && l.sight === 1 && l.repeat === -1 && l.owner === undefined, JSON.stringify(l));
});

test("a lifter lights its room while a gnome is in its box, and lets it fade when the gnome is gone", () => {
  const s = scene();
  const g = s.gnomes[0];
  const gx = g.at % s.w;
  const gy = Math.floor(g.at / s.w);
  // A room far to the side of the gnome's own sight (14 tiles), opened in the rock.
  const far = gx + 24 < s.w - 2 ? gx + 24 : gx - 24;
  for (let x = far - 3; x <= far + 3; x++) for (let y = gy - 1; y <= gy; y++) s.tiles[y * s.w + x] = TILE.OPEN;
  const room = gy * s.w + far;
  for (let k = 0; k < 40; k++) rules.tick!(s);
  assert.ok(!seen(s, 0, room), "dark without a lifter");
  // Its box reaches the gnome only with the preview.
  s.story.lifts = [{ x: far + 0.5, y: gy + 0.5, pre: 16, xr: 10, yr: 5, sight: 1, repeat: -1 }];
  for (let k = 0; k < 40; k++) rules.tick!(s);
  assert.ok(seen(s, 0, room), "lit with the gnome in the box");
  s.story.lifts[0].pre = 2;
  for (let k = 0; k < 400; k++) rules.tick!(s);
  assert.ok(!seen(s, 0, room), "faded once nobody is in the box");
  assert.equal(s.story.lifts.length, 1, "it stays for the next visit");
});

test("a grey lifter uncovers its box once and is gone; one for another player's gnomes does nothing", () => {
  const s = scene();
  const g = s.gnomes[0];
  const gx = g.at % s.w;
  const gy = Math.floor(g.at / s.w);
  const far = gx + 24 < s.w - 2 ? gx + 24 : gx - 24;
  const room = (gy - 3) * s.w + far;
  s.story.lifts = [{ x: far + 0.5, y: gy + 0.5, pre: 20, xr: 4, yr: 4, sight: 1, repeat: 1, grey: true, owner: 3 }];
  for (let k = 0; k < 40; k++) rules.tick!(s);
  assert.equal(s.players[0].fog![room], 0, "not this player's");
  delete s.story.lifts[0].owner;
  for (let k = 0; k < 40; k++) rules.tick!(s);
  assert.equal(s.players[0].fog![room], 1, "uncovered, grey");
  assert.equal(s.story.lifts?.length ?? 0, 0);
});

test("what a story scene showed is seen right after it, and grey later (not black)", () => {
  const s = scene();
  const g = s.gnomes[0];
  const gx = g.at % s.w;
  const gy = Math.floor(g.at / s.w);
  for (let k = 0; k < 8; k++) rules.tick!(s);
  // A place in the rock far outside the gnome's sight, where a scene plays.
  const far = gx + 24 < s.w - 2 ? gx + 24 : gx - 24;
  const place = gy * s.w + far;
  assert.equal(s.players[0].fog![place], 0, "black before the scene");
  sceneSeen(s, s.players[0].fog!, [far + 0.5, gy + 0.5]);
  assert.ok(seen(s, 0, place), "seen as the scene ends");
  for (let k = 0; k < 400; k++) rules.tick!(s);
  assert.ok(!seen(s, 0, place) && explored(s, 0, place), "grey after a while");
});

test("a scene's sight stops in the rock as every eye's: the room nine rows under its trigger stays black (2026-12-03)", () => {
  const s = scene();
  const g = s.gnomes[0];
  const [gx, gy] = [g.at % s.w, Math.floor(g.at / s.w)];
  const fog = s.players[0].fog!;
  const room = (gy + 9) * s.w + gx + 2;
  assert.equal(s.tiles[room], TILE.OPEN, "the stage's room under the start");
  assert.equal(fog[room], 0, "black before");
  sceneSeen(s, fog, sceneEye(s, g.at));
  assert.equal(fog[room], 0, "still black: the rock between hides it, found as it is dug to");
  assert.ok(fog[g.at] >= 128, "where it plays is seen");
  assert.ok(fog[(gy + 2) * s.w + gx] >= 128, "and the rock's crust under it");
});

test("a clan's template building keeps its template's depth", () => {
  assert.equal(templateDepth("Bar", 2.32), 2.3);
  assert.ok(templateDepth("Bar", 14) <= 12);
});
