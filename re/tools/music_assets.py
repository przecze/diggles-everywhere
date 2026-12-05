#!/usr/bin/env python3
"""The original's adaptive music for dig: every theme of Scripts/init/adaptiveinit.tcl (`adaptive_sound setintrostream /
setfightstream / addstandardstream <theme> data/music/<file>`), their mp3s copied byte for byte into
game-assets/sound/music/, and game-assets/sound/music/themes.json ({theme: {intro, fight, standard: [...]}}).

A stream outside data/music is kept by its data path, lower case (s470, the giant fairy's fall, plays
data/sound/sequenzen/Clip0470.mp3: a voiced clip the German and Polish installers have and the English one hasn't), and
the view loads it from the page's language's files (view/sound.ts), as the scenes' voices.

  music_assets.py GAME_DATA_DIR OUT_DIR    (OUT_DIR: game-assets/sound)
"""
import json, os, re, shutil, sys

data, out = sys.argv[1], sys.argv[2]
src = open(os.path.join(data, "Scripts/init/adaptiveinit.tcl"), encoding="latin-1").read().replace("\r", "")
themes = {}
for line in src.split("\n"):
    line = line.strip()
    if line.startswith("//") or line.startswith("#"):
        continue
    m = re.match(r"adaptive_sound\s+(setintrostream|setfightstream|addstandardstream)\s+(\S+)\s+(\S+)", line)
    if not m:
        continue
    kind, theme, path = m.groups()
    path = path.replace("\\", "/").lower()
    name = os.path.basename(path) if path.startswith("data/music/") else path
    t = themes.setdefault(theme, {"intro": None, "fight": None, "standard": []})
    if kind == "setintrostream":
        t["intro"] = name
    elif kind == "setfightstream":
        t["fight"] = name
    else:
        t["standard"].append(name)
os.makedirs(os.path.join(out, "music"), exist_ok=True)
files = sorted({f for t in themes.values() for f in [t["intro"], t["fight"], *t["standard"]] if f and "/" not in f})
music_dir = next(os.path.join(data, d) for d in os.listdir(data) if d.lower() == "music")
by_lower = {f.lower(): f for f in os.listdir(music_dir)}
size = 0
missing = []
for f in files:
    if f not in by_lower:
        missing.append(f)
        continue
    s = os.path.join(music_dir, by_lower[f])
    shutil.copyfile(s, os.path.join(out, "music", f))
    size += os.path.getsize(s)
# A stream the installer lacks (metalltrolle's m058) is left out of its theme: the engine can't open it either.
for t in themes.values():
    t["standard"] = [f for f in t["standard"] if f not in missing]
    for k in ("intro", "fight"):
        if t[k] in missing:
            t[k] = None
json.dump(dict(sorted(themes.items())), open(os.path.join(out, "music", "themes.json"), "w"), indent=1)
print(f"{len(themes)} themes, {len(files) - len(missing)} files, {size / 1e6:.1f} MB" + (f"; missing {' '.join(missing)}" if missing else ""))
