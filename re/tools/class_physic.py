#!/usr/bin/env python3
"""Which of the things the scenes summon fall as they are put down: class -> 1 when its objects start with their point
physics on (models/physic.json; the view's scene things fall by it, jungle3d castFall).

  class_physic.py DATA_DIR OUT.json

An object's physics flag is its class's `class_physic N` (0 when the class says nothing), then whatever its obj_init
sets: `set_physic this N`, or a file it calls that does (misc/autodef.tcl, misc/genericprod.tcl,
classes/items/calls/brocken.tcl: on), the last one counting. The classes init/animinit.tcl makes from lists
(SetDummyClasses, SetDummyClassesF, SetFrontDummyClasses, SetWeaponClasses: on; the NoPhys, NoZ and cave skin ones:
off; SetDummyClassesAll by its `physic` / `nophysic` option) and utility.tcl's autodef_SimpleItem items (on) are read
from their lists. The things: every class a scene summons (Scripts/sequences: `sq_object summon C`, `new C`; a name
made in the line, `Dummy_Muetze_holz_[string map ...]`, stands for each class of that name and one letter), as
deco_models.py @scenes finds them.
"""
import json, os, re, sys

data, out = sys.argv[1], sys.argv[2]
scripts = os.path.join(data, "Scripts")
texts = []
for root, _, fs in os.walk(scripts):
    for f in sorted(fs):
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


ON_CALLS = ("misc/autodef.tcl", "misc/genericprod.tcl", "items/calls/brocken.tcl")
LISTS = {"SetDummyClasses": 1, "SetDummyClassesNoZ": 0, "SetDummyClassesF": 1, "SetDummyClassesFNoPhys": 0,
         "SetDummyClassesFNoPhysNoIdiObj": 0, "SetFrontDummyClasses": 1, "SetFrontDummyClassesNoPhys": 0,
         "SetWeaponClasses": 1, "SetCaveSkinClasses": 0}
phys = {}
for root, text in texts:
    for m in re.finditer(r"^def_class\s+(\w+)\s+[^\n]*\{", text, re.M):
        body = block(text, m.end() - 1)
        init = re.search(r"\bobj_init\s*\{", body)
        head = body[:init.start()] if init else body
        p = re.findall(r"^\s*class_physic\s+(\d)", head, re.M)
        on = int(p[-1]) if p else 0
        if init:
            for s in re.finditer(r"set_physic\s+this\s+(\w+)|call\s+\S*?(misc/autodef\.tcl|misc/genericprod\.tcl|items/calls/brocken\.tcl)", block(body, init.end() - 1)):
                on = 1 if s.group(2) else (1 if s.group(1) in ("1", "true") else 0 if s.group(1) in ("0", "false") else on)
        phys.setdefault(m.group(1), on)
    for m in re.finditer(r"^\s*(Set\w*Classes\w*)\s+(\{[^{}\n]*\}\s+)?\{", text, re.M):
        kind = m.group(1)
        if kind == "SetDummyClassesAll":
            opts = (m.group(2) or "").strip("{} \t")
            on = 1 if re.search(r"(?<!no)physic\b", opts) else 0
        elif kind in LISTS: on = LISTS[kind]
        else: continue
        for e in re.finditer(r"\{\s*(\w+)\s+\{?\s*(\w+)", block(text, m.end() - 1)):
            phys.setdefault(e.group(1) if kind == "SetWeaponClasses" else "Dummy_" + e.group(1), on)
    for m in re.finditer(r"^\s*autodef_SimpleItem\s+(\w+)\s", text, re.M): phys.setdefault(m.group(1), 1)
summoned = set()
for root, _, fs in os.walk(os.path.join(scripts, "sequences")):
    for f in fs:
        if not f.lower().endswith(".tcl"): continue
        for m in re.finditer(r"(?:sq_object\s+summon|\bnew)\s+(\w+)(\[)?", open(os.path.join(root, f), encoding="latin-1").read()):
            if m.group(2): summoned.update(c for c in phys if re.fullmatch(re.escape(m.group(1)) + r"[a-z]", c))
            else: summoned.add(m.group(1))
res = {c: 1 for c in sorted(summoned) if phys.get(c)}
json.dump(res, open(out, "w"), indent=0, sort_keys=True)
print(len(phys), "classes;", len(summoned), "summoned by the scenes;", len(res), "of them fall")
