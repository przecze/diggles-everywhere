#!/usr/bin/env python3
"""Which model draws each object class: class -> {3db file, object, clip}.

  classmodels.py DATA_DIR OUT.json [--scenes]

Reads the scripts (DATA_DIR/Scripts): `def_class X ... class_defaultanim obj.anim`, the deco lists (`{ Name anim ... }`
in classes/deco/*.tcl) and every list init/animinit.tcl turns into classes wherever it stands: `SetDummyClasses*`
(Dummy_Name with class_defaultanim anim.standard: the caps and beards of muetzen.tcl too) and `SetWeaponClasses`
(Name: waffen.tcl's halberd, mace, sabre), and finds each object in DATA_DIR/3db/*.3db (db3.py). With --scenes (the
things the scenes summon, deco_models.py @scenes) a class without a default is drawn as it first stands: its
`set_class_anim standstill obj.anim` or its obj_init's first `set_anim this obj.anim` (the baby, the alarm clock, the
blood stain); never so for the templates, whose info marks (Info_Coll_*: collision boxes) and creatures (the fish, the
hermit) the game draws or hides itself, and never an info class.
"""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import db3

args = [a for a in sys.argv[1:] if not a.startswith("--")]
data, out = args[0], args[1]
scenes = "--scenes" in sys.argv
scripts = os.path.join(data, "Scripts")
anim_of = {}
later = {}
texts = []
for root, _, fs in os.walk(scripts):
    for f in fs:
        if f.lower().endswith(".tcl"): texts.append((root, open(os.path.join(root, f), encoding="latin-1").read()))


def block(text, at):
    """The text of the `{...}` list opening at `at`."""
    depth = 0
    for i in range(at, len(text)):
        if text[i] == "{": depth += 1
        elif text[i] == "}":
            depth -= 1
            if not depth: return text[at + 1:i]
    return text[at + 1:]


for root, text in texts:
    for m in re.finditer(r"def_class\s+(\w+)\s+[^\n]*\{", text):
        body = text[m.end():m.end() + 3000]
        nxt = re.search(r"\ndef_class\s", body)
        if nxt: body = body[:nxt.start()]
        a = re.search(r"class_defaultanim\s+([\w]+)\.([\w]+)", body)
        if a: anim_of.setdefault(m.group(1), (a.group(1).lower(), a.group(2)))
        elif scenes and not re.match(r"def_class\s+\w+\s+\w+\s+info\b", m.group(0)):
            # (No default: what the class itself stands in at first, its standing clip or its obj_init's.)
            init = re.search(r"\bobj_init\s*\{", body)
            b = re.search(r"set_class_anim\s+standstill\s+([\w]+)\.([\w]+)", body) or (init and re.search(r"set_anim\s+this\s+([a-z]\w*)\.([\w]+)", block(body, init.end() - 1)))
            if b: later.setdefault(m.group(1), (b.group(1).lower(), b.group(2)))
    if "classes" in root and "deco" in root:
        for m in re.finditer(r"^\{\s*(\w+)\s+\{?\s*(\w+)", text, re.M):
            anim_of.setdefault("Dummy_" + m.group(1), (m.group(2).lower(), "standard"))
    # The lists animinit.tcl turns into classes, wherever they stand (SetDummyClassesAll {opts} {...}, SetWeaponClasses {...}).
    for m in re.finditer(r"^\s*(SetDummyClasses\w*|SetWeaponClasses)\s+(\{[^{}\n]*\}\s+)?\{", text, re.M):
        for e in re.finditer(r"\{\s*(\w+)\s+\{?\s*(\w+)", block(text, m.end() - 1)):
            name = e.group(1) if m.group(1) == "SetWeaponClasses" else "Dummy_" + e.group(1)
            anim_of.setdefault(name, (e.group(2).lower(), "standard"))
for c, v in later.items(): anim_of.setdefault(c, v)
objects = {}
d3 = os.path.join(data, "3db")
for f in sorted(os.listdir(d3)):
    if not f.lower().endswith(".3db"): continue
    try: m = db3.parse(open(os.path.join(d3, f), "rb").read())
    except Exception as e: print("skip", f, e); continue
    for o in m["objects"]:
        objects.setdefault(o["name"].lower(), (f, o["name"], [m["anims"][a]["name"] for a in o["anims"] if a < len(m["anims"])]))
res = {}
for cls, (obj, clip) in sorted(anim_of.items()):
    if obj in objects:
        f, name, clips = objects[obj]
        res[cls] = {"file": f, "object": name, "clip": clip if clip in clips else (clips[0] if clips else None)}
json.dump(res, open(out, "w"), indent=0)
print(len(anim_of), "classes with an anim;", len(res), "found in 3db;", len(objects), "objects")
