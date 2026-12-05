// The scenery that blocks a building's box (docs/engine-re.md "Placing a building from its box" §5): the deco classes
// whose model's `standard` has a collision map (animinit.tcl: `if { [has_cmap $animname.standard] } { class_collision 1 }`),
// classes with "baum" in the name left out (the engine), each with that frame's box in model units
// (x right, y down with 0 at the foot, z towards the camera; 200 a tile across, 100 a depth slab). And the templates'
// invisible collision boxes (infoobjs.tcl Info_Coll_a .. _r: `set_anim this kolli_box_<x>.standard`, `set_collision
// this 1`), which keep buildings out of a place as the scenery does (the lessons move one when the player may build
// there: Trigger_Tutorial.tcl `set_posx $collbox`).
//
//   python3 re/tools/db3.py cmaps DATA/3db/*.3db > cmaps.json      (where the original's 3db files are)
//   node --experimental-strip-types re/tools/collide.ts cmaps.json game-assets/models/classes.json > game-assets/world/collide.json
import { readFileSync } from "node:fs";

const cmaps = JSON.parse(readFileSync(process.argv[2], "utf8")) as Record<string, [number[], number[]]>;
const classes = JSON.parse(readFileSync(process.argv[3], "utf8")) as Record<string, { model: string }>;
const out: Record<string, number[]> = {};
const box = (b: [number[], number[]]) => [b[0][0], b[1][0], b[0][1], b[0][2], b[1][2]];
for (const [cls, { model }] of Object.entries(classes).sort(([a], [b]) => (a < b ? -1 : 1))) {
  if (!cls.startsWith("Dummy_") || cls.includes("baum")) continue;
  const b = cmaps[model.replace(/\.glb$/, "")];
  if (b) out[cls] = box(b);
}
for (const x of "abcdefghijklmnopqr") {
  const b = cmaps[`kolli_box_${x}`];
  if (b) out[`Info_Coll_${x}`] = box(b);
}
process.stdout.write(JSON.stringify(out).replace(/\],"/g, '],\n"') + "\n");
