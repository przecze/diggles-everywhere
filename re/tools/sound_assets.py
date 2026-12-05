#!/usr/bin/env python3
"""The original's sounds for dig: the per-animation-frame sounds (Scripts/init/*soundinit.tcl `sound anim <db.anim>
<frame> <snd> <mat> <room> <vol> <freq> <volvar> <freqvar>`, `sound bind <snd> <file>`) of the clips the view plays,
converted to small mono mp3 under game-assets/sound/, with sound/anim.json; and the jungle's music.

  sound_assets.py GAME_DATA_DIR CLIPS_FILE OUT_DIR   (CLIPS_FILE: the comma-separated clips of mann/frau.glb)
"""
import json, os, re, subprocess, sys

data, clips_file, out = sys.argv[1], sys.argv[2], sys.argv[3]
clips = set(open(clips_file).read().strip().split(","))
# Creatures' clips the view plays (view/jungle3d.ts creatureClip).
extra = {"hamster": ["galopp_loop", "hoppeln_loop", "putzen_loop", "stand_anim", "getroffen", "sterben"],
         "troll": ["stehen_gehen_loop", "stehen_faustschlag", "stehen_watschen", "stehen_warten_a", "vorne_mitte_get_leicht", "sterben"],
         "wuker": ["stand_atmen_a", "gehen_loop", "lauf_a_loop", "schnueffeln_b_loop", "beissen_mitte", "boxen_oben", "treten_oben",
                   "schlagen_oben", "mitte_get_leicht", "mitte_get_tot", "kletter_hoch", "kletter_runter", "kletter_links",
                   "kletter_rechts", "kratzen_a", "schuetteln_a", "hopser_a", "beissen_a"],
         # The buildings' and doors' own clips the view plays (jungle3d.ts buildingLook, syncSwitches).
         "feuerstelle": ["brennt"], "tuer_kaserne": ["oeffnen_a", "oeffnen_b", "schliessen_a", "schliessen_b"],
         # baby.tcl's clips (view/jungle3d.ts gnomeClip for a baby).
         "baby": ["standard", "stand_anim", "laufen_start", "laufen_loop", "laufen_end", "krabbeln_loop", "kletter_hoch_loop",
                  "kletter_runter_loop", "kletter_links_loop", "kletter_rechts_loop", "kletterstand_anim", "weinen_start",
                  "weinen_loop", "weinen_end", "wutanfall_start", "wutanfall_loop", "wutanfall_end", "zappeln_start",
                  "zappeln_loop", "zappeln_end", "rolle_vorwaerts", "sitzen_winken_start", "sitzen_winken_loop",
                  "sitzen_winken_end", "einschlafen", "schlafen_loop", "aufwachen", "erwachsen_werden", "auf_po_fallen",
                  "nach_vorn_fallen"]}
want = {f"mann.{c}" for c in clips} | {f"frau.{c}" for c in clips}
# A chat's clips sound by the phrase's last sign (z_spare_talk.tcl sparetime_talk_anim: talk<step><mood><varia><sign>,
# the db's dialog_<step>_<mood>_<varia>_frage|punkt|ruf); the view plays the clip and sounds it under that name.
for c in [c for c in clips if c.startswith("dialog_")]:
    for sign in ("frage", "punkt", "ruf"):
        want |= {f"mann.{c}_{sign}", f"frau.{c}_{sign}"}
for db, cs in extra.items():
    want |= {f"{db}.{c}" for c in cs}

binds, anims = {}, {}
for fn in ("soundinit.tcl", "z_soundinit.tcl", "t_soundinit.tcl"):
    p = os.path.join(data, "Scripts/init", fn)
    if not os.path.exists(p): continue
    for line in open(p, encoding="latin1"):
        w = line.split()
        if len(w) >= 4 and w[0] == "sound" and w[1] == "bind":
            binds[w[2]] = w[3]
        elif len(w) >= 5 and w[0] == "sound" and w[1] in ("anim", "animnoseq") and w[2] in want:
            vol = float(w[7]) if len(w) > 7 else 1.0
            freq = float(w[8]) if len(w) > 8 else 1.0
            volvar = float(w[9]) if len(w) > 9 else 0.0
            freqvar = float(w[10]) if len(w) > 10 else 0.0
            anims.setdefault(w[2], []).append([int(w[3]), w[4], vol, freq, volvar, freqvar])

# frau clips sound as mann's where the script binds only mann's (the same skeleton of animations).
for k in list(anims):
    if k.startswith("mann."):
        anims.setdefault("frau." + k[5:], anims[k])

# The jungle's cutscenes' own sounds (sequencer.tcl `sound play <name> <vol>`, the gendered ones in `if` lines too).
cut = set()
seqdir = os.path.join(data, "Scripts/sequences/Urwald")
if os.path.isdir(seqdir):
    for fn in os.listdir(seqdir):
        if fn.lower().endswith(".tcl"):
            for m in re.finditer(r"sound play (\w+)", open(os.path.join(seqdir, fn), encoding="latin1").read()):
                cut.add(m.group(1))
need = sorted({e[1] for v in anims.values() for e in v if e[1] in binds} | {n for n in cut if n in binds})
os.makedirs(out, exist_ok=True)
done = {}
for name in need:
    src = os.path.join(data, "..", binds[name]) if not os.path.isabs(binds[name]) else binds[name]
    # binds are "data/sound/..." relative to the install root; case differs on a case-sensitive disk.
    cand = os.path.join(os.path.dirname(data.rstrip("/")), binds[name])
    path = None
    for c in (cand, src):
        if os.path.exists(c): path = c; break
    if not path:
        # case-insensitive walk
        parts = binds[name].replace("\\", "/").split("/")
        cur = os.path.dirname(data.rstrip("/"))
        ok = True
        for part in parts:
            try:
                m = [x for x in os.listdir(cur) if x.lower() == part.lower()]
            except Exception:
                ok = False; break
            if not m: ok = False; break
            cur = os.path.join(cur, m[0])
        path = cur if ok else None
    if not path:
        print("missing", name, binds[name]); continue
    dst = os.path.join(out, name.lower() + ".mp3")
    if not os.path.exists(dst):
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", path, "-ac", "1", "-b:a", "48k", dst], check=True)
    done[name] = name.lower() + ".mp3"

# (The silent sounds stay in a frame's list: the script's "Leersound, um Häufigkeiten von Sounds zu verringern", one of
# the frame's choices that sounds nothing; the view plays nothing for a name without a file.)
table = {k: [e for e in v if e[1] in done or e[1].lower().startswith("dummy_sound")] for k, v in anims.items()}
table = {k: v for k, v in table.items() if v}
json.dump({"anims": table, "files": done}, open(os.path.join(out, "anim.json"), "w"), separators=(",", ":"))
print(len(table), "clips with sounds,", len(done), "sounds")
