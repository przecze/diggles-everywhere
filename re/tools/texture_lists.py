#!/usr/bin/env python3
"""Every texture list of the game (Scripts/init/txtinit.tcl `def_texture <material> <frame0> <frame1> ...`): the frames a
thing's submesh can show, picked by `set_textureanimation <thing> <submesh> <frame>` (the gnomes' clothes, hair, faces
and eyes, the trolls' and wukers' skins and their stone, the dragon wounded, the giant elf's wings, the ladders' metal
and crystal) and by set_texturevariation; as PNGs in game-assets/models/tex/ with tex.json {material: [file per frame]}
(null for a frame named NULL or without its file).

  texture_lists.py GAME_DATA_DIR OUT_DIR    (OUT_DIR: game-assets/models)
"""
import json, os, re, sys
from PIL import Image

data, out = sys.argv[1], sys.argv[2]
src = open(os.path.join(data, "Scripts/init/txtinit.tcl"), encoding="latin-1").read().replace("\r", "")
tex_root = next(os.path.join(data, d) for d in os.listdir(data) if d.lower() == "texture")
index = {}
# (The largest of a texture's sizes, as the engine's highest detail level has it.)
for folder in ["m256", "m128", "m064", "m032", "Gray", "Misc"]:
    p = os.path.join(tex_root, folder)
    if os.path.isdir(p):
        for f in os.listdir(p):
            index.setdefault(f.lower(), os.path.join(p, f))
os.makedirs(os.path.join(out, "tex"), exist_ok=True)
# What is there stays where this run lacks the source file (a cloud thread fetches only some texture folders).
old = json.load(open(os.path.join(out, "tex", "tex.json"))) if os.path.exists(os.path.join(out, "tex", "tex.json")) else {}
table = dict(old)
made = {}
for line in src.split("\n"):
    m = re.match(r"\s*def_texture\s+(\S+)\s+(.*)$", line)
    if not m:
        continue
    frames = m.group(2).split("#")[0].split()
    names = []
    for i, f in enumerate(frames):
        if not f.lower().endswith(".tga") or f.lower() not in index:
            was = old.get(m.group(1), [])
            names.append(was[i] if i < len(was) else None)
            continue
        name = os.path.splitext(f)[0].lower() + ".png"
        # (One there already is kept: written again it would only come out as other bytes of the same picture.)
        if name not in made and not os.path.exists(os.path.join(out, "tex", name)):
            Image.open(index[f.lower()]).convert("RGBA").save(os.path.join(out, "tex", name), optimize=True)
        made[name] = True
        names.append(name)
    table[m.group(1)] = names
json.dump(table, open(os.path.join(out, "tex", "tex.json"), "w"), indent=1)
print(f"{len(table)} texture lists, {sum(len(v) for v in table.values())} frames, {len(made)} files")
