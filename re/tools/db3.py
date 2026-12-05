#!/usr/bin/env python3
"""Diggles .3db model extractor.

Format reference: Zimennik/Diggles-Unity (ThreeDbParser.cs, DigglesModelLibrary.cs), MIT.

Usage:
  db3.py info  DATA_DIR/3db/baby.3db                 # dump objects / anims / materials as JSON
  db3.py cmaps DATA_DIR/3db/*.3db                    # the objects whose `standard` has a collision map (has_cmap),
                                                     # with that frame's box: {object: [bmin, bmax]} (re/tools/collide.ts)
  db3.py shadows DATA_DIR/3db/*.3db MODELS_DIR OUT.json   # the thrown shadows of the objects MODELS_DIR has (shadows())
  db3.py glb   DATA_DIR/3db/baby.3db OUT_DIR [--anims] [--obj NAME]
      Writes OUT_DIR/<object>.glb. Each object gets one mesh (first frame of its first anim);
      with --anims every anim becomes a glTF morph-target animation (one target per frame,
      step-interpolated at 20 fps); a frame of another shape hides the base and shows its own meshes as nodes.
      --clips a,b,c exports only those clips (implies --anims; base pose = first frame of the first clip).
      --stills a,b exports those clips' first frames as separate still nodes named after the clip (set-up stages);
      `a*` exports every frame of clip a as a still of its own (a0, a1...: a flip book of different meshes).
      --links 4,7 adds those link points per morph target to the mesh's extras.links (hats ride link 4).
      --props: clips whose frames have more submeshes than the base (a pipe, a footbag in the hand) keep them as prop
      nodes of their own (collapsed to a point while no frame shows them), the clip animating their weights too.
      Textures are looked up in DATA_DIR/Texture/{m256,m128,...}/<material>.tga and embedded as PNG.
"""
import io, json, math, os, re, struct, sys

LOD_FOLDERS = ["m256", "m128", "m064", "m032", "Gray", "Misc", "ClassIcons"]


class R:
    def __init__(self, b): self.b, self.p = b, 0
    def u16(self): v = struct.unpack_from("<H", self.b, self.p)[0]; self.p += 2; return v
    def i16(self): v = struct.unpack_from("<h", self.b, self.p)[0]; self.p += 2; return v
    def u32(self): v = struct.unpack_from("<I", self.b, self.p)[0]; self.p += 4; return v
    def f32(self): v = struct.unpack_from("<f", self.b, self.p)[0]; self.p += 4; return v
    def raw(self, n): v = self.b[self.p:self.p + n]; self.p += n; return v
    def arr(self, fmt, n):
        sz = struct.calcsize(fmt) * n
        v = struct.unpack_from("<%d%s" % (n, fmt), self.b, self.p); self.p += sz; return v
    def kstr(self):
        n = self.u32()
        if n > 4096: raise ValueError("kstr too long at %x" % (self.p - 4))
        return self.raw(n).decode("latin-1")


def parse(buf):
    r = R(buf)
    m = {"magic": r.kstr()}
    assert m["magic"] == "3DDB 1.0", m["magic"]
    m["name"] = r.kstr()
    m["materials"] = [dict(name=r.kstr(), src=r.kstr(), flag=r.u32()) for _ in range(r.u16())]
    meshes = []
    for _ in range(r.u32()):
        subs = []
        for _ in range(r.u16()):
            mat, flags, idx, uv, v, n = struct.unpack_from("<hhHHHH", buf, r.p); r.p += 12
            subs.append(dict(mat=mat, flags=flags & 0xFFFF, idx=idx, uv=uv, v=v, n=n))
        bmin = r.arr("f", 3); bmax = r.arr("f", 3)
        links = r.arr("I", 32); f2 = r.u16(); quad = r.arr("f", 12); f0 = r.u16()
        # f0: the frame's collision map (an index into cmaps, 0xFFFF none): animinit.tcl's has_cmap.
        # f2: the frame's shadow picture (an index into shadows, 0xFFFF none) and the quad it lies on, four corners
        # (x, 0, z) in model units: near left, near right, far left, far right (docs/engine-re.md "Thrown shadows").
        meshes.append(dict(subs=subs, bmin=bmin, bmax=bmax, links=links, cmap=f0, shadow=f2, quad=quad))
    m["meshes"] = meshes
    m["objects"] = [dict(name=r.kstr(), anims=list(r.arr("I", r.u16()))) for _ in range(r.u16())]
    anims = []
    for _ in range(r.u16()):
        n1 = r.kstr(); frames = list(r.arr("I", r.u16())); f4 = r.u16(); r.raw(4); n2 = r.kstr()
        a = r.arr("f", 3); b = r.arr("f", 3)
        anims.append(dict(name=n1, name2=n2, frames=frames, field4=f4, vecA=a, vecB=b))
    m["anims"] = anims
    m["n_shadows"] = r.u16(); m["shadows"] = [r.raw(0x400) for _ in range(m["n_shadows"])]
    cm = []
    for _ in range(r.u16()):
        w, h, f4, f5 = r.arr("H", 4); r.raw(w * h); cm.append((w, h))
    m["cmaps"] = cm
    ni, nuv, nv, nn = r.arr("H", 4); ntri = r.u32()
    si, suv, sv, sn = r.arr("H", ni), r.arr("H", nuv), r.arr("H", nv), r.arr("H", nn)
    m["recs"] = r.raw(20 * ntri)
    m["idx"] = [r.arr("H", s) for s in si]
    m["uv"] = [r.arr("f", 2 * s) for s in suv]
    m["v"] = [r.arr("h", 3 * s) for s in sv]
    m["n"] = [r.raw(s) for s in sn]
    m["consumed"], m["size"] = r.p, len(buf)
    return m


def link_point(m, mi, lid):
    """A mesh keyframe's link point `lid` (0 right hand, 4 head, 7 carry hand, 10 mouth; docs: Diggles-Unity
    HAT_LINK_SYSTEM.md): the position in the same space as build_mesh's vertices (the engine's u16/4 - 8192, Y-up
    flip) and the intrinsic Euler (X, Y, Z radians) flipped the same way; None when the frame has none."""
    slot = m["meshes"][mi]["links"][lid]
    if slot * 20 + 20 > len(m["recs"]): return None
    qx, qy, qz = struct.unpack_from("<HHH", m["recs"], slot * 20)
    ex, ey, ez = struct.unpack_from("<fff", m["recs"], slot * 20 + 8)
    r6 = lambda v: round(v, 4)
    return [r6(qx / 4 - 8192), r6(-(qy / 4 - 8192)), r6(-(qz / 4 - 8192)), r6(ex), r6(-ey), r6(-ez)]


def load_sphere(data_dir):
    p = os.path.join(data_dir, "sphere.dat")
    if not os.path.exists(p): return None
    f = struct.unpack("<768f", open(p, "rb").read(3072))
    return [f[i * 3:i * 3 + 3] for i in range(256)]


def build_mesh(m, mi, sphere):
    """Return list of submeshes: (mat, positions[], uvs[], normals[], indices[])."""
    out = []
    for s in m["meshes"][mi]["subs"]:
        if s["v"] >= len(m["v"]) or s["idx"] >= len(m["idx"]): continue
        q = m["v"][s["v"]]; nv = len(q) // 3
        # engine absolute decode: native = u16/4 - 8192. Native model frame is Y-DOWN (head at -Y,
        # face at +Z); we rotate 180deg about X -> glTF Y-up: (x, -y, -z).
        pos = [((q[i * 3] & 0xFFFF) / 4 - 8192, -((q[i * 3 + 1] & 0xFFFF) / 4 - 8192),
                -((q[i * 3 + 2] & 0xFFFF) / 4 - 8192)) for i in range(nv)]
        uvl = m["uv"][s["uv"]] if s["uv"] < len(m["uv"]) else ()
        uv = [(uvl[i * 2], uvl[i * 2 + 1]) for i in range(nv)] if len(uvl) == 2 * nv else [(0, 0)] * nv
        nl = m["n"][s["n"]] if s["n"] < len(m["n"]) else b""
        nrm = [(sphere[b][0], -sphere[b][1], -sphere[b][2]) for b in nl] if sphere and len(nl) == nv else None
        idx = [i for t in range(len(m["idx"][s["idx"]]) // 3)
               for i in m["idx"][s["idx"]][t * 3:t * 3 + 3]
               if max(m["idx"][s["idx"]][t * 3:t * 3 + 3]) < nv]
        out.append((s["mat"], pos, uv, nrm, idx))
    return out


def find_tex(data_dir, name):
    for f in LOD_FOLDERS:
        d = os.path.join(data_dir, "Texture", f)
        if not os.path.isdir(d): continue
        p = os.path.join(d, name + ".tga")
        if os.path.exists(p): return p
        low = name.lower() + "."
        for fn in os.listdir(d):
            if fn.lower().startswith(low): return os.path.join(d, fn)
    return None


def glb_material_name(name):
    """A material's name in the GLB: a texture slot after a "?" (<texture>?<slot>, the giant elf's) cut off."""
    tex, _, slot = name.partition("?")
    return tex if slot.isdigit() else name


def tga_png(path):
    from PIL import Image
    im = Image.open(path); bio = io.BytesIO()
    im.convert("RGBA" if "A" in im.mode else "RGB").save(bio, "PNG")
    return bio.getvalue(), "A" in im.mode


# When set (a folder): textures go there as their own PNGs (lower-case names), the GLB pointing at "tex/<name>.png", so
# the many deco models share one copy of each texture (level3d.ts gltf() resolves those URIs through the asset slot).
EXTEX = None


class GLB:
    def __init__(self):
        self.bin = bytearray(); self.j = dict(asset={"version": "2.0", "generator": "dig/db3.py"},
            scenes=[{"nodes": []}], scene=0, nodes=[], meshes=[], accessors=[], bufferViews=[],
            materials=[], textures=[], images=[], samplers=[{"wrapS": 10497, "wrapT": 10497}], animations=[])

    def view(self, data, target=None):
        while len(self.bin) % 4: self.bin.append(0)
        bv = {"buffer": 0, "byteOffset": len(self.bin), "byteLength": len(data)}
        if target: bv["target"] = target
        self.bin += data; self.j["bufferViews"].append(bv); return len(self.j["bufferViews"]) - 1

    def acc(self, vals, comp, typ, n, target=None, minmax=False):
        fmt = {"VEC3": 3, "VEC2": 2, "SCALAR": 1}[typ]
        flat = [x for v in vals for x in (v if fmt > 1 else (v,))]
        code = {5126: "f", 5125: "I"}[comp]
        a = {"bufferView": self.view(struct.pack("<%d%s" % (len(flat), code), *flat), target),
             "componentType": comp, "count": n, "type": typ}
        if minmax:
            a["min"] = [min(v[i] for v in vals) for i in range(fmt)] if fmt > 1 else [min(vals)]
            a["max"] = [max(v[i] for v in vals) for i in range(fmt)] if fmt > 1 else [max(vals)]
        self.j["accessors"].append(a); return len(self.j["accessors"]) - 1

    def frame_normals(self, frames, base, sphere):
        """Each morph target's own normals, as the 3db keeps them: a byte per vertex per frame, an index into
        sphere.dat's 256 directions (the file's `extras.sphere`, turned as build_mesh turns them). In the primitive's
        extras (`normals`: the bytes' bufferView, frame after frame), so a gnome's 1708 frames cost a byte a vertex each
        instead of twelve; level3d.ts gltf() makes the targets' normals from them."""
        if not sphere: return None
        if "sphere" not in self.j.setdefault("extras", {}):
            self.j["extras"]["sphere"] = [round(x, 6) for v in sphere for x in (v[0], -v[1], -v[2])]
            self.lut = {(v[0], -v[1], -v[2]): i for i, v in enumerate(sphere)}
        out = bytearray()
        for f in frames:
            out += bytes(self.lut.get(n, 0) for n in (f if f and len(f) == len(base) else base))
        return {"view": self.view(bytes(out)), "count": len(base)}

    def onehot(self, ids, n):
        """A STEP weights output, one target on per keyframe (none for -1), as a sparse accessor over zeros: its size
        grows with the keyframes, not keyframes × targets (three's GLTFLoader fills the zeros itself)."""
        nz = [(k * n + i) for k, i in enumerate(ids) if i is not None and i >= 0]
        a = {"componentType": 5126, "count": len(ids) * n, "type": "SCALAR"}
        if nz:
            iv = self.view(struct.pack("<%dI" % len(nz), *nz))
            vv = self.view(struct.pack("<%df" % len(nz), *([1.0] * len(nz))))
            a["sparse"] = {"count": len(nz), "indices": {"bufferView": iv, "componentType": 5125}, "values": {"bufferView": vv}}
        self.j["accessors"].append(a); return len(self.j["accessors"]) - 1

    def write(self, path):
        j = {k: v for k, v in self.j.items() if v != []}
        while len(self.bin) % 4: self.bin.append(0)
        j["buffers"] = [{"byteLength": len(self.bin)}]
        js = json.dumps(j, separators=(",", ":")).encode()
        js += b" " * (-len(js) % 4)
        with open(path, "wb") as f:
            f.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(self.bin)))
            f.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
            f.write(struct.pack("<II", len(self.bin), 0x004E4942) + self.bin)


def export_object(m, obj, data_dir, out_path, sphere, with_anims, fps=20.0, clips=None, links=(), stills=(), clips_props=False, side=()):
    anims = [m["anims"][a] for a in obj["anims"] if a < len(m["anims"]) and m["anims"][a]["frames"]]
    if clips: anims = sorted((a for a in anims if a["name"] in clips), key=lambda a: clips.index(a["name"]))
    if not anims: return False
    base = build_mesh(m, anims[0]["frames"][0], sphere)
    if not base: return False
    g = GLB(); matmap = {}
    def material(mi):
        if mi in matmap: return matmap[mi]
        mat = {"name": m["materials"][mi]["name"] if 0 <= mi < len(m["materials"]) else "none",
               "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 1}, "doubleSided": True}
        # A material named <texture>?<slot> (the giant elf's: Riesenelfe_Koerper?0000, feenfluegel?0003...) has its
        # texture under the name before the "?"; the number is the slot a script's set_textureanimation names (her wings'
        # damage, riesenelfe.tcl report_wing_status), kept as the material's extras.slot.
        tex, _, slot = mat["name"].partition("?")
        if slot.isdigit():
            mat["name"] = glb_material_name(mat["name"])
            mat["extras"] = {"slot": int(slot)}
        tp = find_tex(data_dir, mat["name"]) if mat["name"] != "none" else None
        if tp:
            png, alpha = tga_png(tp)
            if EXTEX:
                name = mat["name"].lower() + ".png"
                os.makedirs(EXTEX, exist_ok=True)
                if not os.path.exists(os.path.join(EXTEX, name)): open(os.path.join(EXTEX, name), "wb").write(png)
                g.j["images"].append({"uri": "tex/" + name, "mimeType": "image/png", "name": mat["name"]})
            else:
                g.j["images"].append({"bufferView": g.view(png), "mimeType": "image/png", "name": mat["name"]})
            g.j["textures"].append({"source": len(g.j["images"]) - 1, "sampler": 0})
            mat["pbrMetallicRoughness"]["baseColorTexture"] = {"index": len(g.j["textures"]) - 1}
            if alpha: mat["alphaMode"] = "MASK"
        g.j["materials"].append(mat); matmap[mi] = len(g.j["materials"]) - 1; return matmap[mi]

    # morph frames: all frames of all anims whose submesh vertex counts match the base. A frame may have submeshes beyond
    # the base's (a gnome's pipe, footbag or skipping rope is part of its clip's mesh): each such prop, by material and
    # vertex count, becomes a node of its own, collapsed to a point unless a clip's frame shows it (props).
    # A frame of any other shape (the caterpillar's crawl alternates between a 43- and a 39-vertex mesh; the crystal
    # brood's horn strike has one vertex more than its other frames; the octopus's swings have 720 vertices to its
    # standing 719; the gym without its dumbbell has a mesh fewer): the base hides (a target with every vertex of each
    # of its meshes at one point) and the frame's meshes show as nodes of their own, as props do. A clip is never left
    # out for its shapes: those that were (every swing of the octopus, the dragon's death, the disco's lights, the lava
    # switch, Odin's hand ringing the clock) stood still in the game.
    sig = [len(s[1]) for s in base]
    nb = len(sig)
    targets, clips, tmesh = [], [], []
    props = {}

    def keyed(subs):
        # A prop's key: its material, its vertex count and which of the frame's meshes of that pair it is (two alike in
        # one frame are two props). An empty mesh shows nothing and is none.
        seen, out = {}, []
        for sub in subs:
            if not sub[1]: continue
            k = (sub[0], len(sub[1]))
            out.append(((k[0], k[1], seen.get(k, 0)), sub)); seen[k] = seen.get(k, 0) + 1
        return out

    if with_anims:
        cache, pcache = {}, {}
        hidden = [None]
        for a in anims:
            ids = []
            for fi in a["frames"]:
                if fi not in cache:
                    fm = build_mesh(m, fi, sphere)
                    if [len(s[1]) for s in fm[:nb]] == sig and (len(fm) == nb or clips_props):
                        cache[fi] = len(targets); targets.append(fm[:nb]); tmesh.append(fi)
                        subs = fm[nb:]
                    else:
                        if hidden[0] is None:
                            gone = []
                            for b in base:
                                pos = b[1]
                                c = tuple(sum(v[k] for v in pos) / len(pos) for k in range(3)) if pos else (0.0, 0.0, 0.0)
                                gone.append((b[0], [c] * len(pos), b[2], b[3], b[4]))
                            hidden[0] = len(targets); targets.append(gone); tmesh.append(fi)
                        cache[fi] = hidden[0]
                        subs = fm
                    pc = {}
                    for key, sub in keyed(subs):
                        slot = props.setdefault(key, {"targets": [], "normals": [], "first": sub})
                        pc[key] = len(slot["targets"]); slot["targets"].append(sub[1]); slot["normals"].append(sub[3])
                    pcache[fi] = pc
                ids.append(cache[fi])
            keys = {k for fi in a["frames"] for k in pcache.get(fi, {})}
            clips.append((a["name"], ids, {k: [pcache[fi].get(k, -1) for fi in a["frames"]] for k in keys}))
    prims = []
    for si, (mat, pos, uv, nrm, idx) in enumerate(base):
        if not idx: continue
        attrs = {"POSITION": g.acc(pos, 5126, "VEC3", len(pos), 34962, True),
                 "TEXCOORD_0": g.acc(uv, 5126, "VEC2", len(uv), 34962)}
        if nrm: attrs["NORMAL"] = g.acc(nrm, 5126, "VEC3", len(nrm), 34962)
        p = {"attributes": attrs, "indices": g.acc(idx, 5125, "SCALAR", len(idx), 34963),
             "material": material(mat)}
        if targets:
            p["targets"] = [{"POSITION": g.acc([(a[0] - b[0], a[1] - b[1], a[2] - b[2])
                                               for a, b in zip(t[si][1], pos)], 5126, "VEC3", len(pos), None, True)}
                            for t in targets]
            # Each frame's own normals (the 3db keeps a normal list per frame, build_mesh): lit as the frame stands,
            # not with the first frame's (a moving arm, a crawling caterpillar went light and dark).
            fn = g.frame_normals([t[si][3] for t in targets], nrm, sphere) if nrm else None
            if fn: p["extras"] = {"normals": fn}
        prims.append(p)
    mesh = {"name": obj["name"], "primitives": prims}
    if targets:
        mesh["weights"] = [0.0] * len(targets)
        mesh["extras"] = {"targetNames": ["t%d" % i for i in range(len(targets))]}
    node = {"name": obj["name"], "mesh": 0}
    # Link points per morph target (and the base pose), for what rides the model: hats, held things. On the node:
    # three's GLTFLoader keeps a node's extras as its userData (a mesh's only for targetNames).
    if links and targets: node["extras"] = {"links": {str(l): {"base": link_point(m, anims[0]["frames"][0], l),
                                                              "targets": [link_point(m, fi, l) for fi in tmesh]} for l in links}}
    # `side`: link points only a scene names (a particle source at a gnome's mouth, link 10; at a troll's head, 5; the
    # crystal machine's exhausts), kept beside the model as <name>.links.json in the same shape (the place only, x y z),
    # fetched by the view when a scene asks for one: the big models (the gnomes' 48 MB) are not written again for them.
    if side:
        place = lambda fi, l: (link_point(m, fi, l) or [0, 0, 0])[:3]
        with open(os.path.splitext(out_path)[0] + ".links.json", "w") as f:
            json.dump({"links": {str(l): {"base": place(anims[0]["frames"][0], l), "targets": [place(fi, l) for fi in tmesh]}
                                 for l in side}}, f, separators=(",", ":"))
    g.j["meshes"].append(mesh)
    g.j["nodes"].append(node); g.j["scenes"][0]["nodes"].append(0)
    # Clips whose meshes differ from the base (a building's set-up stages bau_a..bau_k): each its own still node,
    # named after the clip, hidden unless the view shows it.
    # `name*`: every frame of the clip a still of its own, name0, name1... (a flip book whose frames are different
    # meshes: the barrel falling apart), shown one after another by the view.
    each = []
    for name in stills:
        a = next((m["anims"][i] for i in obj["anims"] if i < len(m["anims"]) and m["anims"][i]["name"] == name.rstrip("*") and m["anims"][i]["frames"]), None)
        if not a: continue
        if name.endswith("*"): each += [(name[:-1] + str(k), a, fi) for k, fi in enumerate(a["frames"])]
        else: each.append((name, a, a["frames"][0]))
    for name, a, frame in each:
        sm = build_mesh(m, frame, sphere)
        if not sm: continue
        ps = []
        for (mat, pos, uv, nrm, idx) in sm:
            if not idx: continue
            attrs = {"POSITION": g.acc(pos, 5126, "VEC3", len(pos), 34962, True), "TEXCOORD_0": g.acc(uv, 5126, "VEC2", len(uv), 34962)}
            if nrm: attrs["NORMAL"] = g.acc(nrm, 5126, "VEC3", len(nrm), 34962)
            ps.append({"attributes": attrs, "indices": g.acc(idx, 5125, "SCALAR", len(idx), 34963), "material": material(mat)})
        g.j["meshes"].append({"name": name, "primitives": ps})
        ex = {"still": True}
        # Its own link points (a tombstone's cap sits on link 0 of whichever look it has).
        if links: ex["links"] = {str(l): {"base": link_point(m, frame, l), "targets": []} for l in links}
        g.j["nodes"].append({"name": name, "mesh": len(g.j["meshes"]) - 1, "extras": ex})
        g.j["scenes"][0]["nodes"].append(len(g.j["nodes"]) - 1)
    # The props: a node each, its base all at one point (its first frame's middle: nothing to see), its frames morph
    # targets from there.
    pnode = {}
    for pi, (key, slot) in enumerate(sorted(props.items())):
        mat, pos, uv, nrm, idx = slot["first"]
        c = tuple(sum(v[k] for v in pos) / len(pos) for k in range(3))
        flat = [c] * len(pos)
        attrs = {"POSITION": g.acc(flat, 5126, "VEC3", len(flat), 34962, True), "TEXCOORD_0": g.acc(uv, 5126, "VEC2", len(uv), 34962)}
        if nrm: attrs["NORMAL"] = g.acc(nrm, 5126, "VEC3", len(nrm), 34962)
        prim = {"attributes": attrs, "indices": g.acc(idx, 5125, "SCALAR", len(idx), 34963), "material": material(mat),
                "targets": [{"POSITION": g.acc([(a[0] - c[0], a[1] - c[1], a[2] - c[2]) for a in t], 5126, "VEC3", len(t), None, True)}
                            for t in slot["targets"]]}
        fn = g.frame_normals(slot["normals"], nrm, sphere) if nrm else None
        if fn: prim["extras"] = {"normals": fn}
        g.j["meshes"].append({"name": "%s_prop%d" % (obj["name"], pi), "primitives": [prim], "weights": [0.0] * len(slot["targets"]),
                              "extras": {"targetNames": ["p%d" % i for i in range(len(slot["targets"]))]}})
        g.j["nodes"].append({"name": "%s_prop%d" % (obj["name"], pi), "mesh": len(g.j["meshes"]) - 1, "extras": {"prop": True}})
        g.j["scenes"][0]["nodes"].append(len(g.j["nodes"]) - 1)
        pnode[key] = (len(g.j["nodes"]) - 1, len(slot["targets"]))
    T = len(targets)
    for name, ids, used in clips:
        times = [i / fps for i in range(len(ids))]
        ti = g.acc(times, 5126, "SCALAR", len(times), None, True)
        samplers = [{"input": ti, "output": g.onehot(ids, T), "interpolation": "STEP"}]
        channels = [{"sampler": 0, "target": {"node": 0, "path": "weights"}}]
        for key, pids in sorted(used.items()):
            node, n = pnode[key]
            samplers.append({"input": ti, "output": g.onehot(pids, n), "interpolation": "STEP"})
            channels.append({"sampler": len(samplers) - 1, "target": {"node": node, "path": "weights"}})
        g.j["animations"].append({"name": name, "samplers": samplers, "channels": channels})
    g.write(out_path)
    return True


def glb_names(path, o, have, aliases, m=None):
    """The GLBs in models_dir an object of a 3db is drawn by: its own name's, the files models.json exports it to
    under names of their own ("out": the king in bed is mann's object with his clips, Fenris's classes are fenrir's
    with theirs), and with `m` (its 3db) one clip of it in a file of its own, <object>_<clip> (models.json each_clip:
    the pointer's mauszeiger_001 to _015; deco_models.py @scenes: the fake fireplace's feuerstelle_hamsterdreh), unless
    another object of the 3db has that name. `aliases`: {3db file name: {object: [file names]}} (import.py
    write_tables), lower case."""
    clean = lambda n: "".join(c if c.isalnum() or c in "_-." else "_" for c in n).lower()
    safe = clean(o["name"])
    own = aliases.get(os.path.basename(path).lower(), {}).get(o["name"], [])
    names = [safe] + [a.lower() for a in own]
    if m:
        objs = {clean(x["name"]) for x in m["objects"]}
        names += [n for n in (safe + "_" + clean(m["anims"][i]["name"]) for i in o["anims"] if i < len(m["anims"])) if n not in objs]
    return [n for n in dict.fromkeys(names) if n in have]


def shadows(files, models_dir, aliases=None):
    """The thrown shadows of every object that has a GLB in models_dir: {img: [base64 of a 32x32 picture, a byte a
    pixel], obj: {glb name: {clip: [img, x0, x1, z0, z1] or, where the frames differ, the same five numbers a frame,
    one after the other}}}. A clip or a frame without a shadow has img -1. A GLB exported under a name of its own
    (glb_names) has its row as its object's, of the clips it has."""
    aliases = aliases or {}
    import base64
    def names(path):
        # What the GLB shows: its clips and its nodes (a set-up stage is a still node named after its clip).
        b = open(path, "rb").read(); n = struct.unpack_from("<I", b, 12)[0]; j = json.loads(b[20:20 + n])
        return {a.get("name") for a in j.get("animations", [])} | {x.get("name") for x in j.get("nodes", [])} | {"standard"}
    have = {f[:-4].lower(): names(os.path.join(models_dir, f)) for f in os.listdir(models_dir) if f.endswith(".glb")}
    img, obj = [], {}
    for f in files:
        m = parse(open(f, "rb").read())
        first = len(img); used = set()
        rows = {}
        for o in m["objects"]:
          for safe in glb_names(f, o, have, aliases, m):
            clips = {}
            for n, a in enumerate(m["anims"][i] for i in o["anims"] if i < len(m["anims"])):
                if n and a["name"] not in have[safe]: continue
                fr = []
                for fi in a["frames"]:
                    me = m["meshes"][fi] if fi < len(m["meshes"]) else None
                    if me is None or me["shadow"] == 0xFFFF or me["shadow"] >= m["n_shadows"]: fr.append((-1, 0, 0, 0, 0)); continue
                    q = me["quad"]; used.add(me["shadow"])
                    fr.append((me["shadow"], round(q[0]), round(q[3]), round(q[2]), round(q[8])))
                if not fr: continue
                same = len({x[0] for x in fr}) == 1 and all(max(x[k] for x in fr) - min(x[k] for x in fr) <= 2 for k in range(1, 5))
                clips[a["name"]] = list(fr[0]) if same else [v for x in fr for v in x]
            # (A clip that throws none stays in, so it isn't taken for one the table doesn't know.)
            if any(c[i] >= 0 for c in clips.values() for i in range(0, len(c), 5)): rows[safe] = clips
        # The pictures this file's kept objects use, renumbered into the one list.
        order = sorted(used); at = {s: first + i for i, s in enumerate(order)}
        img += [base64.b64encode(m["shadows"][s]).decode() for s in order]
        for clips in rows.values():
            for c in clips.values():
                for i in range(0, len(c), 5):
                    if c[i] >= 0: c[i] = at[c[i]]
        obj.update(rows)
    return {"img": img, "obj": obj}


def shaders(files, models_dir, aliases=None):
    """The engine shader of every material that isn't the plain cut-out one (flag 1), per object that has a GLB in
    models_dir: {glb name: {material name: flag}} (docs/engine-re.md "model materials": 2, 6, 7 added over the
    picture, 3, 4, 5 blended by the texture's alpha, 8 and 11 opaque, 9 the cut-out turned round). The flag sits on a
    submesh; where an object draws one material with different flags, the one on most of its submeshes is written.
    Every model with a GLB has its row, {} when all its materials are the plain cut-out, so a model exported after the
    table is found missing (packages/game/test/models.test.ts): the lava world's 220 models and Odin were drawn as
    cut-outs for that, 2026-12-02. A material's name is the GLB's (its texture slot cut off, as `material` does)."""
    import collections
    aliases = aliases or {}
    have = {f[:-4].lower() for f in os.listdir(models_dir) if f.endswith(".glb")}
    out = {}
    for f in files:
        m = parse(open(f, "rb").read())
        for o in m["objects"]:
            # (A model exported one clip a GLB, the pointer's mauszeiger_001..015, has its object's row under each; one
            # exported under a name of its own, glb_names, under that name too.)
            names = glb_names(f, o, have, aliases, m)
            if not names: continue
            seen = collections.defaultdict(collections.Counter)
            for a in (m["anims"][i] for i in o["anims"] if i < len(m["anims"])):
                for fi in a["frames"]:
                    for s in (m["meshes"][fi]["subs"] if fi < len(m["meshes"]) and m["meshes"][fi] else []):
                        if 0 <= s["mat"] < len(m["materials"]): seen[glb_material_name(m["materials"][s["mat"]]["name"])][s["flags"]] += 1
            row = {k: c.most_common(1)[0][0] for k, c in seen.items()}
            for n in names: out[n] = {k: v for k, v in sorted(row.items()) if v != 1}
    return out


def main():
    # (`--aliases JSON`: the GLBs models.json exports under names of their own, glb_names.)
    aliases = {}
    if "--aliases" in sys.argv:
        k = sys.argv.index("--aliases"); aliases = json.loads(sys.argv[k + 1]); del sys.argv[k:k + 2]
    cmd, path = sys.argv[1], sys.argv[2]
    if cmd == "shaders":
        out = sys.argv[-1]; models = sys.argv[-2]
        json.dump(shaders(sys.argv[2:-2], models, aliases), open(out, "w"), separators=(",", ":"), sort_keys=True); return
    if cmd == "shadows":
        out = sys.argv[-1]; models = sys.argv[-2]
        json.dump(shadows(sys.argv[2:-2], models, aliases), open(out, "w"), separators=(",", ":"), sort_keys=True); return
    if cmd == "cmaps":
        out = {}
        for f in sys.argv[2:]:
            m = parse(open(f, "rb").read())
            for o in m["objects"]:
                for a in (m["anims"][i] for i in o["anims"] if i < len(m["anims"])):
                    if a["name"] == "standard" and a["frames"] and m["meshes"][a["frames"][0]]["cmap"] != 0xFFFF:
                        me = m["meshes"][a["frames"][0]]
                        out[o["name"]] = [[round(v, 1) for v in me["bmin"]], [round(v, 1) for v in me["bmax"]]]
        print(json.dumps(out, sort_keys=True)); return
    m = parse(open(path, "rb").read())
    data_dir = os.path.dirname(os.path.dirname(os.path.abspath(path)))
    if cmd == "info":
        print(json.dumps(dict(name=m["name"], consumed=m["consumed"], size=m["size"],
            materials=[x["name"] for x in m["materials"]], n_meshes=len(m["meshes"]),
            objects={o["name"]: [m["anims"][a]["name"] + "(%d)" % len(m["anims"][a]["frames"])
                                 for a in o["anims"] if a < len(m["anims"])] for o in m["objects"]}), indent=1))
    elif cmd == "glb":
        out = sys.argv[3]; os.makedirs(out, exist_ok=True)
        sphere = load_sphere(data_dir); only = None
        if "--obj" in sys.argv: only = sys.argv[sys.argv.index("--obj") + 1]
        for o in m["objects"]:
            if only and o["name"] != only: continue
            safe = "".join(c if c.isalnum() or c in "_-." else "_" for c in o["name"])
            clips = sys.argv[sys.argv.index("--clips") + 1].split(",") if "--clips" in sys.argv else None
            links = [int(x) for x in sys.argv[sys.argv.index("--links") + 1].split(",")] if "--links" in sys.argv else ()
            stills = sys.argv[sys.argv.index("--stills") + 1].split(",") if "--stills" in sys.argv else ()
            ok = export_object(m, o, data_dir, os.path.join(out, safe + ".glb"), sphere,
                               "--anims" in sys.argv or clips is not None, clips=clips, links=links, stills=stills,
                               clips_props="--props" in sys.argv)
            print(("ok   " if ok else "skip ") + o["name"])


if __name__ == "__main__":
    main()
