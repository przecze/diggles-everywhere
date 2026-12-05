#!/usr/bin/env python3
"""The jungle templates' deco as models for dig: every class a jungle template (Templates/urw_*.tcl) places that
models/classes.json has no model for yet, found by classmodels.py's rules (class_defaultanim, the deco lists), exported
from its 3db (its `standard` clip) into game-assets/models with its textures shared in models/tex/, and added to
classes.json. Each 3db is read once.

  deco_models.py GAME_DATA_DIR OUT_DIR [PREFIXES]    (OUT_DIR: game-assets/models; PREFIXES: urw_ or swf_,unq_wasser)

PREFIXES @scenes: the things the scenes summon or make (Scripts/sequences: `sq_object summon C`, `new C`; a name
made in the line, `Dummy_Muetze_holz_[string map ...]`, stands for each class of that name and one letter), found
with classmodels.py --scenes (a class without a default as it first stands: the baby, the alarm clock). A model
already there without the clip a class stands in (the fake fireplace's hamsterdreh on feuerstelle.glb) gets that clip
in a file of its own, <object>_<clip>.glb.
"""
import glob, json, os, re, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import db3

data, out = sys.argv[1], sys.argv[2]
# (The templates by their files' prefix: the jungle's by default; `swf_,unq_wasser` for the world under its gate.)
pres = sys.argv[3].split(",") if len(sys.argv) > 3 else ["urw_"]
scenes = pres == ["@scenes"]
tmp = os.path.join(out, ".allclasses.json")
subprocess.run([sys.executable, "-I", os.path.join(os.path.dirname(os.path.abspath(__file__)), "classmodels.py"), data, tmp] + (["--scenes"] if scenes else []), check=True, capture_output=True)
allc = json.load(open(tmp)); os.remove(tmp)
classes_path = os.path.join(out, "classes.json")
have = json.load(open(classes_path))
used = set()
if scenes:
    for root, _, fs in os.walk(os.path.join(data, "Scripts", "sequences")):
        for f in fs:
            if not f.lower().endswith(".tcl"): continue
            for m in re.finditer(r"(?:sq_object\s+summon|\bnew)\s+(\w+)(\[)?", open(os.path.join(root, f), encoding="latin-1").read()):
                if m.group(2): used.update(c for c in allc if re.fullmatch(re.escape(m.group(1)) + r"[a-z]", c))
                else: used.add(m.group(1))
else:
    for f in [g for p in pres for g in glob.glob(os.path.join(data, "Templates", p + "*.tcl"))]:
        used.update(re.findall(r"new\s+(\w+)\s", open(f, encoding="latin-1").read()))
todo = sorted(c for c in used if c not in have and c in allc)


def glb_clips(path):
    """The clips a GLB has (its JSON chunk's animations)."""
    b = open(path, "rb").read()
    n = int.from_bytes(b[12:16], "little")
    return {a.get("name") for a in json.loads(b[20:20 + n]).get("animations", [])}


byfile = {}
for c in todo: byfile.setdefault(allc[c]["file"], []).append(c)
db3.EXTEX = os.path.join(out, "tex")
sphere = db3.load_sphere(data)
added = 0
for f, cls in sorted(byfile.items()):
    m = db3.parse(open(os.path.join(data, "3db", f), "rb").read())
    objs = {o["name"].lower(): o for o in m["objects"]}
    for c in cls:
        obj = objs.get(allc[c]["object"].lower())
        if not obj: continue
        safe = "".join(ch if ch.isalnum() or ch in "_-." else "_" for ch in obj["name"]) + ".glb"
        path = os.path.join(out, safe)
        names = [m["anims"][a]["name"] for a in obj["anims"] if a < len(m["anims"])]
        clip = allc[c].get("clip") or "standard"
        if scenes and os.path.exists(path) and clip not in (got := glb_clips(path)):
            # A still already there (a cap, a beard, a hammer: exported without clips) is that thing as it stands; a
            # clip it lacks that moves (the fake fireplace's hamsterdreh) comes in a file of its own.
            if not got and clip == "standard":
                have[c] = {"model": safe}
                added += 1
                continue
            if clip in names:
                safe = safe[:-4] + "_" + clip + ".glb"
                path = os.path.join(out, safe)
        if not os.path.exists(path):
            ok = db3.export_object(m, obj, data, path, sphere, True, clips=[clip] if clip in names else None)
            if not ok: continue
        have[c] = {"model": safe, "clip": clip}
        added += 1
json.dump(have, open(classes_path, "w"), indent=1)
print(added, "classes added")
