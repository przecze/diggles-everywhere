#!/usr/bin/env python3
"""The game's files, converted for the browser, from a player's own copy of the original.

  python3 tools/import/import.py INSTALL_DIR [OUT_DIR] [--only data,raw,gui,ground,models,tex,sound,music,film,world]
  python3 tools/import/import.py OTHER_INSTALL_DIR OUT_DIR --only lang

INSTALL_DIR: the unpacked installer of any language GOG sells (English, German, Polish, Russian): the game then tells its story
in that installer's words and voices, whatever language the page is in when the installer has no other. To have more
than one, import one installer fully, then each other one with `--only lang` into the same OUT_DIR: that adds its texts
and voices under `lang/<locale>/` (en, de, pl, ru), and the page's language picks them.

INSTALL_DIR: the unpacked installer (`innoextract setup_diggles_....exe` makes it), the folder that holds `data/`,
or that `data` folder itself. OUT_DIR: where the converted files go (default `game-assets` in this repository); the
game reads them from there (APP_DATA_DIRS). Nothing of INSTALL_DIR is changed.

What it makes, all of it derived from the original and so never part of this repository:
  data/     the scripts with their texts, the block databases, the templates and messages.txt, byte for byte; and
            what the game reads in the original's own format: the interface's icons, the classes' icons, the particles'
            textures (TGA) and the cutscenes' voices (mp3)
  gui/      the interface's pictures (GUI/**.tga as PNG) and the clans' flags
  ground/   the ground's textures, its detail tiles and the meadow's panorama
  models/   the models as GLB (tools/import/models.json: which object of which .3db, with which clips), the textures
            they share (models/tex), the gnomes' clothes, hair, faces and eyes (tex.json), classes.json; and the
            scenery every template places (re/tools/deco_models.py, step `deco`, which adds its classes), and which
            of the things the scenes summon fall as they are put (physic.json, re/tools/class_physic.py)
  sound/    the animations' sounds as small mp3 (needs ffmpeg), anim.json, and the music (every theme of
            adaptiveinit.tcl: sound/music/themes.json and its mp3s, byte for byte)
  films/    the opening film (data/start.mov) as films/start.mp4: the same pictures and sound with the file's index moved
            first, so the page starts it while it loads (re/tools/film.py; it is 17 MB, so our own copy is not in git)
  world/    the jungle's and the metal world's template catalogs, the scenery that blocks a building (needs node 22+)
  lang/     (`--only lang`) another installer's texts, cutscene voices, messages.txt, the interface pictures that
            differ from the first's (the logo) and its film where it differs, by its language

Needs python 3.9+, Pillow, ffmpeg and node. Takes a few minutes.
"""
import json, os, re, shutil, subprocess, sys, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
TOOLS = os.path.join(ROOT, "re", "tools")
sys.path.insert(0, TOOLS)

STEPS = ["data", "raw", "gui", "ground", "models", "tex", "deco", "sound", "music", "film", "world", "lang"]
# What runs when no --only is given: everything but `lang`, which is for a second installer.
DEFAULT_STEPS = [s for s in STEPS if s != "lang"]


def child(root, name):
    """A folder's entry by its name whatever its case (the installer's names differ from the scripts')."""
    for f in os.listdir(root):
        if f.lower() == name.lower():
            return os.path.join(root, f)
    return None


def dos_name(name):
    """A name written all in capitals (LGINIT.TCL, MESSAGES.TXT: the Polish installer has about a hundred) as the other
    installers write it, in small letters."""
    return name.lower() if name.upper() == name and any(c.isalpha() for c in name) else name


def as_others(data):
    """The installer's data folder with its names as the scripts and these tools spell them. The Polish installer writes
    some files in capitals (8.3 names), which a case-sensitive disk (Linux) doesn't find under the names the scripts
    use: those are linked under their small-letter names in a temporary folder (removed after the run)."""
    if not any(dos_name(f) != f for _, _, fs in os.walk(data) for f in fs):
        return data, None
    tmp = tempfile.mkdtemp(prefix="diggles-install-")
    mirror = os.path.join(tmp, "data")
    for d, _, fs in os.walk(data):
        rel = os.path.relpath(d, data)
        os.makedirs(os.path.join(mirror, rel), exist_ok=True)
        for f in fs:
            os.symlink(os.path.join(os.path.abspath(d), f), os.path.join(mirror, rel, dos_name(f)))
    return mirror, tmp


def walk(root):
    for d, _, fs in os.walk(root):
        for f in fs:
            yield os.path.join(d, f)


def png(src, dst):
    from PIL import Image
    im = Image.open(src)
    # A TGA whose alpha channel is 0 everywhere has none: the engine draws it as it is (the ground's; CounterDiggles'
    # maps' pictures, which the skirmish window copies straight onto its page, the engine → the engine mode 0, and
    # five of them a red cross drawn over a placeholder map: made to be seen). Kept, a page would show nothing.
    if im.mode == "RGBA" and im.getchannel("A").getextrema() == (0, 0):
        im = im.convert("RGB")
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    im.save(dst)


def step_data(data, out):
    """The files the game reads as they are: scripts, block databases, templates, the texts."""
    n = 0
    keep = (".tcl", ".pmp", ".l2m", ".ent", ".bdb")
    for folder in ("Scripts", "GameScripts", "Templates", "GUI"):
        src = child(data, folder)
        if not src:
            continue
        for f in walk(src):
            if f.lower().endswith(keep) or (folder == "Scripts" and f.lower().endswith(".txt")):
                dst = os.path.join(out, "data", folder, os.path.relpath(f, src))
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                shutil.copyfile(f, dst)
                n += 1
    for name in ("BlockDB0.BDB", "BlockDB1.BDB", "BlockDB2.BDB", "messages.txt", "systeminit.tcl", "sphere.dat"):
        src = child(data, name)
        if not src:
            sys.exit(f"missing {name} in {data}")
        shutil.copyfile(src, os.path.join(out, "data", name))
        n += 1
    return f"{n} files"


def step_raw(data, out):
    """What the game reads in the original's own format (its view decodes TGA itself; the voices are mp3 already)."""
    n = 0
    for parts, keep in ((("GUI",), ".tga"), (("Texture", "ClassIcons"), ".tga"), (("Texture", "Misc"), ".tga"), (("Sound", "Sequenzen"), ".mp3")):
        src = data
        for p in parts:
            src = src and child(src, p)
        if not src:
            sys.exit(f"missing {'/'.join(parts)} in {data}")
        for f in walk(src):
            name = os.path.basename(f).lower()
            if not name.endswith(keep) or (parts[-1] == "Misc" and not name.startswith("particle_")):
                continue
            dst = os.path.join(out, "data", *parts, os.path.relpath(f, src))
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copyfile(f, dst)
            n += 1
    # The credits the scenes roll, gzip'd tiles the view reads as they are (view/scroller.ts): those a script starts.
    gui = child(data, "GUI")
    for name in scroller_files(data):
        f = child(gui, name)
        if f:
            dst = os.path.join(out, "data", "GUI", name)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copyfile(f, dst)
            n += 1
    return f"{n} files"


def scroller_files(data):
    """The files the scripts' `scroller start <path>` lines name (data/gui/scroller3.bin, "Data\\GUI\\scroller2.bin")."""
    names = set()
    for folder in ("Scripts", "GameScripts"):
        src = child(data, folder)
        for f in walk(src) if src else []:
            if f.lower().endswith(".tcl"):
                text = open(f, encoding="latin-1").read()
                for m in re.finditer(r'scroller\s+start\s+"?([^"\s]+)', text):
                    names.add(re.split(r"[\\/]+", m.group(1))[-1].lower())
    return sorted(names)


def step_gui(data, out):
    gui = child(data, "GUI")
    n = 0
    for f in walk(gui):
        if f.lower().endswith(".tga"):
            png(f, os.path.join(out, "gui", os.path.splitext(os.path.relpath(f, gui))[0] + ".png"))
            n += 1
    # The clans' banners for the interface (Texture/m064/fahne_<colour>.tga).
    m064 = child(child(data, "Texture"), "m064")
    for f in os.listdir(m064):
        if f.lower().startswith("fahne_") and f.lower().endswith(".tga"):
            png(os.path.join(m064, f), os.path.join(out, "gui", "flags", os.path.splitext(f)[0].lower() + ".png"))
            n += 1
    # The start screen's: the fonts as they are (GUI/Fonts/*.kft, the view reads the format itself) and the rune
    # strips beside its list (Texture/Misc/uirunes.tga).
    fonts = child(gui, "Fonts")
    if fonts:
        os.makedirs(os.path.join(out, "gui", "fonts"), exist_ok=True)
        for f in os.listdir(fonts):
            if f.lower().endswith(".kft"):
                shutil.copyfile(os.path.join(fonts, f), os.path.join(out, "gui", "fonts", f.lower()))
                n += 1
    misc = child(child(data, "Texture"), "Misc")
    runes = misc and child(misc, "uirunes.tga")
    if runes:
        png(runes, os.path.join(out, "gui", "uirunes.png"))
        n += 1
    # The loading screen (Texture/Misc/Loading.tga: its alpha is the order its pixels appear in, view/loading.ts).
    f = misc and child(misc, "Loading.tga")
    if f:
        png(f, os.path.join(out, "gui", "loading.png"))
        n += 1
    # The sheets the view draws over the gnomes: the waiting and work symbols, the hearts (Texture/Misc).
    for name in ("events", "hearts"):
        f = misc and child(misc, name + ".tga")
        if f:
            png(f, os.path.join(out, "gui", "misc", name + ".png"))
            n += 1
    return f"{n} pictures"


def step_ground(data, out):
    ground = child(data, "Ground")
    n = 0
    for f in walk(ground):
        if f.lower().endswith(".tga"):
            png(f, os.path.join(out, "ground", os.path.splitext(os.path.relpath(f, ground))[0] + ".png"))
            n += 1
    misc = child(child(data, "Texture"), "Misc")
    for f in os.listdir(misc):
        if f.lower().startswith("panorama_layer_") and f.lower().endswith(".tga"):
            png(os.path.join(misc, f), os.path.join(out, "ground", "panorama", f.lower()[len("panorama_"):-4] + ".png"))
            n += 1
    return f"{n} textures"


# `--objs a,b` with `--only models`: only these objects of models.json (a new model, without redoing the rest).
ONLY_OBJS = set(sys.argv[sys.argv.index("--objs") + 1].split(",")) if "--objs" in sys.argv else None


def step_models(data, out):
    import db3
    if not child(data, "sphere.dat"):
        sys.exit("missing sphere.dat (the normals' table) in " + data)
    models = os.path.join(out, "models")
    os.makedirs(models, exist_ok=True)
    manifest = json.load(open(os.path.join(HERE, "models.json")))
    gnome_clips = open(os.path.join(TOOLS, "gnome_clips.txt")).read().strip().split(",")
    sphere = db3.load_sphere(data)
    dbdir = child(data, "3db")
    n = 0
    t = time.time()
    for i, (db, entries) in enumerate(sorted(manifest.items())):
        # (How far it is, every half minute: the step is the long one.)
        if time.time() - t > 30:
            print(f"models  {i} of {len(manifest)} model files, {n} models so far...", flush=True)
            t = time.time()
        path = child(dbdir, db)
        if not path:
            sys.exit(f"missing 3db/{db}")
        if ONLY_OBJS and not any(e["obj"] in ONLY_OBJS or e.get("out") in ONLY_OBJS for e in entries):
            continue
        m = db3.parse(open(path, "rb").read())
        objs = {o["name"]: o for o in m["objects"]}
        for e in entries:
            if ONLY_OBJS and e["obj"] not in ONLY_OBJS and e.get("out") not in ONLY_OBJS:
                continue
            obj = objs.get(e["obj"])
            if not obj:
                sys.exit(f"{db} has no object {e['obj']}")
            clips = gnome_clips if e.get("clips") == "@gnome_clips" else e.get("clips")
            # ("out": the file's own name, for a second model of one object with other clips: the king in bed is the
            # gnome's model with his own clips, which every game needn't load.)
            safe = "".join(c if c.isalnum() or c in "_-." else "_" for c in e.get("out", obj["name"]))
            if e.get("each_clip"):
                # One file per clip, named <object>_<clip> (the mouse pointer: a clip for each state).
                for clip in clips:
                    db3.EXTEX = None
                    if not db3.export_object(m, obj, data, os.path.join(models, f"{safe.lower()}_{clip}.glb"), sphere, True, clips=[clip]):
                        sys.exit(f"{db}: {e['obj']} {clip} could not be exported")
                    n += 1
                continue
            # Most models share their textures (models/tex, named in the GLB); the gnomes and a few others carry theirs.
            db3.EXTEX = os.path.join(models, "tex") if e.get("tex") == "shared" else None
            ok = db3.export_object(m, obj, data, os.path.join(models, safe + ".glb"), sphere, clips is not None, clips=clips,
                                   links=tuple(e.get("links", ())), stills=tuple(e.get("stills", ())),
                                   clips_props=bool(e.get("props")), side=tuple(e.get("side_links", ())))
            if not ok:
                sys.exit(f"{db}: {e['obj']} could not be exported")
            n += 1
    db3.EXTEX = None
    # (With --objs the game's class map stays: it carries the scenery's classes the deco step added.)
    if not ONLY_OBJS:
        shutil.copyfile(os.path.join(HERE, "classes.json"), os.path.join(models, "classes.json"))
    write_tables(data, out)
    return f"{n} models"


def write_tables(data, out):
    """The models' thrown shadows and their materials' engine shaders (view/shadows.ts, level3d.ts), for every GLB in
    models/: written by each step that writes models (models, deco) and by world, so no model goes without its row.
    They were written by world alone, and the lava world's models and the end's (Odin, the giant elf's wings) were drawn
    as plain cut-outs for it until 2026-12-02 (packages/game/test/shaders.test.ts finds a model without its row)."""
    dbdir = child(data, "3db")
    models = os.path.join(out, "models")
    files = sorted(os.path.join(dbdir, f) for f in os.listdir(dbdir) if f.lower().endswith(".3db"))
    # The models exported under names of their own (models.json "out") have their rows as their object's: the king in
    # bed (mann's) had none until 2026-12-03.
    aliases = {}
    for db, entries in json.load(open(os.path.join(HERE, "models.json"))).items():
        for e in entries:
            if e.get("out") and not e.get("each_clip"):
                aliases.setdefault(db.lower(), {}).setdefault(e["obj"], []).append("".join(c if c.isalnum() or c in "_-." else "_" for c in e["out"]))
    for table in ("shadows", "shaders"):
        run([sys.executable, "-I", os.path.join(TOOLS, "db3.py"), table, "--aliases", json.dumps(aliases)] + files + [models, os.path.join(models, table + ".json")])


def run(args, **kw):
    r = subprocess.run(args, capture_output=True, text=True, **kw)
    if r.returncode:
        sys.exit(f"{' '.join(args[:3])}... failed:\n{r.stdout[-2000:]}\n{r.stderr[-2000:]}")
    return r.stdout


def step_tex(data, out):
    # Every def_texture list of txtinit.tcl with its pictures (the gnomes' clothes and faces, the trolls' and the
    # dragon's skins, the wuker's, the lava brood's, the giant elf's struck wings): what a scene's set_textureanimation
    # and the view's own variations pick from.
    run([sys.executable, "-I", os.path.join(TOOLS, "texture_lists.py"), data, os.path.join(out, "models")])
    # The clans' banners, the cloth jungle3d.ts swaps in for a side's own (a building's flag: the model's fahne_blau;
    # Capture the Flag's flag: its fahne_mp_blue), as the engine loads them: texlevels.txt gives fahne_* 64 pixels from
    # medium detail up, searched 64, 128, 32, 256 (its medium order), the models' own cloth too. (Texture/Gray holds
    # washed-out copies of them, never the engine's pick: every other clan's flag was paler than the colony's blue.)
    banners = {}
    for level in ["m064", "m128", "m032", "m256", "Gray"]:
        d = child(child(data, "Texture"), level)
        for f in os.listdir(d) if d else []:
            k = f.lower()
            if k.startswith("fahne_") and k.endswith(".tga"):
                banners.setdefault(k, os.path.join(d, f))
    for k, f in banners.items():
        png(f, os.path.join(out, "models", "tex", os.path.splitext(k)[0] + ".png"))
    # The water's texture, which the view lays on by name and no list holds (wasser_env, m064).
    f = child(child(child(data, "Texture"), "m064"), "wasser_env.tga")
    if f:
        png(f, os.path.join(out, "models", "tex", "wasser_env.png"))
    return f"{len(os.listdir(os.path.join(out, 'models', 'tex')))} files in models/tex"


def step_deco(data, out):
    # The scenery every template places (beams, moss, bones, the metal world's rails and walls): each class the
    # templates name that has no model yet, from its 3db, added to models/classes.json. The jungle's, then the world
    # under its gate's, the crystal world's and the lava world's; the surface's of the Introduction (the tutorial's,
    # the tournament's and its brewery's, the dwarf king's room and Fenris's first look: jungle/intro.ts).
    added = []
    # Then what the scenes summon or make (their props, caps, weapons: deco_models.py @scenes).
    for prefixes in ("urw_", "swf_,unq_wasser", "kris_,unq_kris", "lava_", "obw_,unq_zwergenkoenig,unq_fenris_first", "@scenes"):
        added.append(run([sys.executable, "-I", os.path.join(TOOLS, "deco_models.py"), data, os.path.join(out, "models"), prefixes]).strip().split("\n")[-1])
    # Which of the things the scenes summon fall as they are put (their classes' physics: models/physic.json).
    added.append(run([sys.executable, "-I", os.path.join(TOOLS, "class_physic.py"), data, os.path.join(out, "models", "physic.json")]).strip().split("\n")[-1])
    write_tables(data, out)
    return "; ".join(added)


def locale_of(data):
    """The installer's language: its story texts' suffix (Scripts/text/sequences/Urwald_en.txt, _de, _pl, _ru)."""
    seq = child(data, "Scripts") and child(child(data, "Scripts"), "text") and child(child(child(data, "Scripts"), "text"), "sequences")
    for f in sorted(os.listdir(seq)) if seq else []:
        stem = os.path.splitext(f)[0].lower()
        if stem.startswith("urwald_"):
            return stem[len("urwald_"):]
    sys.exit(f"{data}: no Scripts/text/sequences/Urwald_<language>.txt, not a Diggles installer this knows")


def step_lang(data, out):
    """Another installer's own-language files under lang/<locale>/data/, beside a first installer's import."""
    loc = locale_of(data)
    base = os.path.join(out, "lang", loc, "data")
    n = 0
    picks = [
        (("Scripts", "text"), lambda name: True),
        (("Scripts", "sequences", "soundmarker"), lambda name: name.lower().endswith(f"_{loc}.txt")),
        (("Sound", "Sequenzen"), lambda name: name.lower().endswith(".mp3")),
    ]
    for parts, keep in picks:
        src = data
        for p in parts:
            src = src and child(src, p)
        if not src:
            sys.exit(f"missing {'/'.join(parts)} in {data}")
        for f in walk(src):
            if keep(os.path.basename(f)):
                dst = os.path.join(base, *parts, os.path.relpath(f, src))
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                shutil.copyfile(f, dst)
                n += 1
    msgs = child(data, "messages.txt")
    if msgs:
        shutil.copyfile(msgs, os.path.join(base, "messages.txt"))
        n += 1
    # The interface's pictures with words in them (the start screen's logo, the title: each installer draws its own):
    # those that differ from the first installer's, under lang/<locale>/gui/, which the view asks for first in that
    # language (story.ts ownLanguage).
    n += gui_differing(data, out, os.path.join(out, "lang", loc, "gui"))
    # Its credits, where they differ (view/scroller.ts asks lang/<locale>/data/gui/ first).
    for name in scroller_files(data):
        f = child(child(data, "GUI"), name) if child(data, "GUI") else None
        first = os.path.join(out, "data", "GUI", name)
        if not f or (os.path.exists(first) and open(first, "rb").read() == open(f, "rb").read()):
            continue
        dst = os.path.join(base, "GUI", name)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copyfile(f, dst)
        n += 1
    # Its film, where it differs from the first installer's (the menu's view asks lang/<locale>/films/ first).
    mine = os.path.join(out, "lang", loc, "films", "start.mp4")
    if film_of(data, mine):
        first = os.path.join(out, "films", "start.mp4")
        if os.path.exists(first) and open(first, "rb").read() == open(mine, "rb").read():
            os.remove(mine)
        else:
            n += 1
    # Its fonts, where they differ (the Russian installer's have Cyrillic letters in Windows-1251's slots; kft.ts).
    fonts = child(child(data, "GUI"), "Fonts") if child(data, "GUI") else None
    for f in os.listdir(fonts) if fonts else []:
        if not f.lower().endswith(".kft"):
            continue
        first = os.path.join(out, "gui", "fonts", f.lower())
        src = os.path.join(fonts, f)
        if os.path.exists(first) and open(first, "rb").read() == open(src, "rb").read():
            continue
        dst = os.path.join(out, "lang", loc, "gui", "fonts", f.lower())
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copyfile(src, dst)
        n += 1
    return f"{loc}: {n} files"


def gui_differing(data, out, dst_root):
    from PIL import Image, ImageChops
    gui = child(data, "GUI")
    n = 0
    for f in walk(gui) if gui else []:
        if not f.lower().endswith(".tga"):
            continue
        rel = os.path.splitext(os.path.relpath(f, gui))[0] + ".png"
        first = os.path.join(out, "gui", rel)
        if os.path.exists(first):
            a, b = Image.open(f).convert("RGBA"), Image.open(first).convert("RGBA")
            if a.size == b.size and ImageChops.difference(a, b).getbbox() is None:
                continue
        png(f, os.path.join(dst_root, rel))
        n += 1
    return n


def step_sound(data, out):
    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg is needed for the sounds")
    last = run([sys.executable, "-I", os.path.join(TOOLS, "sound_assets.py"), data, os.path.join(TOOLS, "gnome_clips.txt"), os.path.join(out, "sound")])
    return last.strip().split("\n")[-1]


def step_music(data, out):
    return run([sys.executable, "-I", os.path.join(TOOLS, "music_assets.py"), data, os.path.join(out, "sound")]).strip().split("\n")[-1]


def film_of(data, dst):
    """The installer's opening film made streamable at dst (re/tools/film.py); None when the installer has none."""
    src = child(data, "start.mov")
    if not src:
        return None
    return run([sys.executable, "-I", os.path.join(TOOLS, "film.py"), src, dst]).strip().split("\n")[-1]


def step_film(data, out):
    return film_of(data, os.path.join(out, "films", "start.mp4")) or "no start.mov in this installer"


def step_world(data, out):
    if not shutil.which("node"):
        sys.exit("node is needed for the jungle's catalog")
    # It reads the copied data (step data), whose names are the scripts' own.
    src = os.path.join(out, "data")
    if not os.path.isdir(src):
        sys.exit("run the step `data` first")
    os.makedirs(os.path.join(out, "world"), exist_ok=True)
    # First the scenery that blocks a building's box (re/tools/collide.ts): the models' collision maps, by the classes
    # the steps models and deco wrote, and the templates' invisible collision boxes. The catalogs below keep each
    # piece's things of these classes (`sc`), so a cave grown in play keeps buildings out as the start's does.
    classes = os.path.join(out, "models", "classes.json")
    if not os.path.exists(classes):
        sys.exit("run the steps `models` and `deco` first")
    dbdir = child(data, "3db")
    cmaps = run([sys.executable, "-I", os.path.join(TOOLS, "db3.py"), "cmaps"] + sorted(os.path.join(dbdir, f) for f in os.listdir(dbdir) if f.lower().endswith(".3db")))
    tmp = os.path.join(out, "world", ".cmaps.json")
    open(tmp, "w").write(cmaps)
    collide = run(["node", "--experimental-strip-types", "--no-warnings", os.path.join(TOOLS, "collide.ts"), tmp, classes], cwd=ROOT)
    os.remove(tmp)
    collide_path = os.path.join(out, "world", "collide.json")
    open(collide_path, "w").write(collide)
    # The jungle's pieces and story caves, then the world under its gate (zone Metall), the crystal world past the
    # sulphur bridge (Kristall), the lava world through the crystal gate (Lava) and the end's three on the surface
    # (Ende: the giant elf's castle, Valhalla, the menu's corner), and skirmish's and multiplayer's start templates and
    # CounterDiggles' pieces (Multi: docs/multiplayer.md), all from the same tool.
    counts = []
    for zone, name in (("Urwald", "urwald"), ("Metall", "metall"), ("Kristall", "kristall"), ("Lava", "lava"), ("Ende", "ende"), ("Multi", "multi")):
        text = run(["node", "--experimental-strip-types", "--no-warnings", os.path.join(TOOLS, "world_catalog.ts"), src, zone, collide_path], cwd=ROOT)
        open(os.path.join(out, "world", name + ".json"), "w").write(text)
        counts.append(str(len(json.loads(text)["pieces"])))
    # The models' thrown shadows and their materials' engine shaders, once more over everything the steps made.
    write_tables(data, out)
    return f"{' + '.join(counts)} pieces, {len(json.loads(collide))} blocking classes, shadows and shaders"


# What each step does, said when it starts, with about how long it takes (a fast machine, and a slow one or a small
# container), so a long step doesn't look like a hang.
STARTING = {
    "data": "copying the scripts, maps and tables",
    "raw": "copying the pictures and sounds the page reads as they are",
    "gui": "converting the interface's pictures",
    "ground": "converting the ground's textures",
    "models": "converting the 3D models: gnomes, buildings, creatures, things (the long one: about %s)",
    "tex": "the models' shared textures and the gnomes' skins",
    "deco": "the scenery the caves place (about %s)",
    "sound": "converting the sounds (about %s)",
    "music": "converting the music",
    "film": "the opening film, its index moved first",
    "world": "the jungle's pieces and what blocks a building",
    "lang": "the texts and voices in the installer's language",
}
EXPECTED = {"models": "a minute, up to five on a slow machine", "deco": "half a minute, up to two", "sound": "15 s, up to a minute"}


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        sys.exit(__doc__)
    install = os.path.abspath(args[0])
    data = install if child(install, "3db") else child(install, "data")
    if not data or not child(data, "3db"):
        sys.exit(f"{install}: no data/3db there. Give the folder the installer was unpacked into.")
    out = os.path.abspath(args[1]) if len(args) > 1 else os.path.join(ROOT, "game-assets")
    only = DEFAULT_STEPS
    if "--only" in sys.argv:
        only = sys.argv[sys.argv.index("--only") + 1].split(",")
        bad = [s for s in only if s not in STEPS]
        if bad:
            sys.exit(f"unknown step {bad[0]}: one of {', '.join(STEPS)}")
    try:
        import PIL  # noqa: F401
    except ImportError:
        sys.exit("Pillow is needed: pip install Pillow")
    os.makedirs(out, exist_ok=True)
    print(f"installer: {locale_of(data)}", flush=True)
    data, tmp = as_others(data)
    try:
        for s in STEPS:
            if s not in only:
                continue
            t = time.time()
            said = STARTING[s] % EXPECTED[s] if s in EXPECTED else STARTING[s]
            print(f"{s:7} {said}...", flush=True)
            what = globals()["step_" + s](data, out)
            print(f"{s:7} done: {what} ({time.time() - t:.0f} s)", flush=True)
    finally:
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)
    print(f"done: {out}")


if __name__ == "__main__":
    main()
