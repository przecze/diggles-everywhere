#!/usr/bin/env python3
"""The opening film (data/start.mov) for the browser: the same pictures and sound, byte for byte, with the file's index
(QuickTime's `moov` atom) moved in front of them, so that a browser starts the film while the rest is still coming.
The installer's has its index at the end, after the 17 MB of pictures: a browser had to have all of it first.

GOG's film is H.264 (640 x 360, 24 a second) and AAC (stereo, 22050 Hz) in a QuickTime file, which every browser
plays as MP4: nothing is encoded again and no ffmpeg is needed. What moves: the index goes after `ftyp`, padding
atoms (`wide`, `free`, `skip`) go, and every chunk offset in the index (`stco`, `co64`) is moved by as much as the
atom it points into moved.

  python3 -I re/tools/film.py INSTALL/data/start.mov OUT/films/start.mp4
"""
import os
import struct
import sys

# The atoms that hold others on the way down to the chunk tables (moov > trak > mdia > minf > stbl > stco).
CONTAINERS = {b"moov", b"trak", b"mdia", b"minf", b"stbl", b"edts", b"dinf", b"mvex"}
PADDING = {b"free", b"skip", b"wide"}


def atoms(b, start, end):
    """The atoms from start to end: (type, offset, size, header size)."""
    out = []
    o = start
    while o + 8 <= end:
        size, kind = struct.unpack_from(">I4s", b, o)
        head = 8
        if size == 1:
            size = struct.unpack_from(">Q", b, o + 8)[0]
            head = 16
        elif size == 0:
            size = end - o
        if size < head or o + size > end:
            raise ValueError(f"a broken atom {kind!r} at {o}")
        out.append((kind, o, size, head))
        o += size
    return out


def chunk_tables(b, start, end, found):
    """Where each chunk offset table's entries begin, with its width (4: stco, 8: co64)."""
    for kind, o, size, head in atoms(b, start, end):
        if kind in CONTAINERS:
            chunk_tables(b, o + head, o + size, found)
        elif kind in (b"stco", b"co64"):
            # version and flags (4 bytes), the count (4), then the offsets
            found.append((o + head + 8, struct.unpack_from(">I", b, o + head + 4)[0], 4 if kind == b"stco" else 8))


def faststart(b):
    """The film with its index first. The bytes of every picture and sound stay as they are."""
    top = atoms(b, 0, len(b))
    moov = [a for a in top if a[0] == b"moov"]
    if len(moov) != 1:
        raise ValueError(f"{len(moov)} indexes (moov) in the film")
    kept = [a for a in top if a[0] not in PADDING]
    order = [a for a in kept if a[0] == b"ftyp"] + moov + [a for a in kept if a[0] not in (b"ftyp", b"moov")]
    new_at = {}
    pos = 0
    for _, o, size, _ in order:
        new_at[o] = pos
        pos += size

    def moved(x):
        for kind, o, size, _ in kept:
            if o <= x < o + size and kind != b"moov":
                return x - o + new_at[o]
        raise ValueError(f"a chunk at {x} lies in no media atom")

    out = bytearray()
    for kind, o, size, _ in order:
        part = bytearray(b[o : o + size])
        if kind == b"moov":
            tables = []
            chunk_tables(b, o + moov[0][3], o + size, tables)
            for at, n, width in tables:
                fmt = ">I" if width == 4 else ">Q"
                for k in range(n):
                    x = at + k * width
                    to = moved(struct.unpack_from(fmt, b, x)[0])
                    if width == 4 and to > 0xFFFFFFFF:
                        raise ValueError("a chunk moved past 4 GB: its table would need 64-bit offsets")
                    struct.pack_into(fmt, part, x - o, to)
        out += part
    return bytes(out)


def seconds(b):
    """The film's length from its header (mvhd), for the line the import prints."""
    moov = next(a for a in atoms(b, 0, len(b)) if a[0] == b"moov")
    for kind, o, size, head in atoms(b, moov[1] + moov[3], moov[1] + moov[2]):
        if kind == b"mvhd":
            version = b[o + head]
            if version == 1:
                scale, length = struct.unpack_from(">IQ", b, o + head + 20)
            else:
                scale, length = struct.unpack_from(">II", b, o + head + 12)
            return length / scale if scale else 0
    return 0


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    src, dst = sys.argv[1], sys.argv[2]
    with open(src, "rb") as f:
        b = f.read()
    out = faststart(b)
    os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
    with open(dst + ".part", "wb") as f:
        f.write(out)
    os.replace(dst + ".part", dst)
    print(f"{os.path.basename(dst)}: {len(out) / 1e6:.1f} MB, {seconds(out):.0f} s, its index first")


if __name__ == "__main__":
    main()
