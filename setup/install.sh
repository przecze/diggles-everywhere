#!/bin/sh
# Unpacks the installers in /installers and converts them into /game/assets (what the game reads), once. Needs a GOG
# installer of Diggles: The Myth of Fenris (its .exe and the -1.bin beside it), in English, German, Polish or Russian. With
# more than one, the first is converted fully and each other adds its texts and voices (import.py --only lang): the
# page's language then picks among them. A newer version of this repository may convert more: when tools/import
# changed since, or the installers did, the conversion runs again (the unpacked files are kept).
set -eu
mkdir -p /game
# What goes wrong on the way in is said plainly, with what to do (each check below names its cause): the folder hidden
# from the container (SELinux, a Windows drive), a file the container's user may not read (rootless Docker or Podman
# with a file saved -rw-------), the game volume not writable.
help=" See README.md, \"If the first start fails\"."
if ! ls /installers >/dev/null 2>&1; then
  echo "The container cannot look into installers/ ($(ls /installers 2>&1 | head -1 | sed 's/^ls: //'))." >&2
  echo "On Fedora, RHEL or another SELinux system the folder needs its label (compose.yml's \"ro,z\" gives it);" >&2
  echo "on an NTFS, exFAT or network drive copy the two files into a folder on a Linux file system and point INSTALLERS at it.$help" >&2
  exit 1
fi
# English first (its name has no language in it), then the others: ls sorts them so. (Any case: a copy from Windows may
# have renamed them.)
exes=$(find /installers -maxdepth 1 \( -iname 'setup_diggles*.exe' -o -iname 'setup_wiggles*.exe' \) 2>/dev/null | sort)
# Or an installed game instead of an installer: a folder with its data/ (installed under Wine, copied from Windows, with
# mods in it) is converted as it is, nothing unpacked; converted again when a file in it changes.
installed=""
if [ -z "$exes" ] && [ -n "$(find /installers -maxdepth 1 -type d -iname data)" ]; then
  installed=$(cd /installers && find . -ipath './data/*' -type f -printf '%P %s %T@\n' | sort | sha256sum)
fi
made=$( (cat /app/tools/import/*.py /app/tools/import/*.json /app/re/tools/* 2>/dev/null; echo "$exes"; [ -z "$installed" ] || echo "$installed") | sha256sum | cut -c1-16)
if [ -d /game/assets ] && [ "$(cat /game/assets.from 2>/dev/null || echo none)" = "$made" ]; then
  echo "Game files ready."
  exit 0
fi
nl='
'
IFS=$nl
for f in $(find /installers -maxdepth 1 -type f \( -iname 'setup_*.exe' -o -iname 'setup_*.bin' \) 2>/dev/null); do
  [ -r "$f" ] && head -c 1 "$f" >/dev/null 2>&1 && continue
  echo "The container cannot read installers/$(basename "$f") ($(ls -ln "$f" | awk '{print $1", owner " $3}') as the container sees it; it reads as uid $(id -u))." >&2
  echo "Make the installer readable to everyone: chmod a+r installers/*  (under rootless Docker or Podman, a file" >&2
  echo "saved as -rw------- is hidden from the container's unprivileged user).$help" >&2
  exit 1
done
unset IFS
if ! { [ -w /game ] && touch /game/.writable 2>/dev/null; }; then
  echo "The container cannot write its game volume /game (owner uid $(stat -c %u /game), it runs as uid $(id -u)): remove the game volume (docker compose down, then docker volume rm on the one \"docker volume ls\" lists as ..._game; your saved games are in the other one) and start again.$help" >&2
  exit 1
fi
rm -f /game/.writable
if [ -z "$exes" ] && [ -z "$installed" ]; then
  if [ -d /game/unpacked/data ]; then exes=""; else
    echo "No installer in installers/: put setup_diggles_the_myth_of_fenris_....exe and its -1.bin there." >&2
    seen=$(ls -A /installers | grep -v '^README.txt$' | head -5)
    [ -z "$seen" ] || echo "(It has: $(echo "$seen" | tr '\n' ' '))" >&2
    echo "Docker Desktop shares only some folders; on Fedora or another SELinux system keep compose.yml's \"ro,z\".$help" >&2
    exit 1
  fi
fi
# innoextract keeps every copy of a deduplicated file open at once: Diggles' installers hold over a thousand identical
# empty .ent files, past the 1024 open files many systems give a container (Docker 25 and later, Podman), where it
# fails on one of them ("Could not open output file .../splt_unq_kris_lorelei_003_tAB.ent"). Raised to what is allowed.
ulimit -n "$(ulimit -Hn)" 2>/dev/null || true
if [ "$(ulimit -n)" != unlimited ] && [ "$(ulimit -n)" -lt 4096 ]; then
  echo "Only $(ulimit -n) open files allowed here; unpacking needs about 1100: add  ulimits: {nofile: 8192}  to compose.yml's game service.$help" >&2
fi
# Each installer unpacked once, into a folder named after it.
dirs=""
[ -z "$installed" ] || { echo "Using the installed game in installers/ (nothing to unpack)."; dirs=/installers; }
# (One name a line: a browser's second download is named "... (1).exe".)
IFS=$nl
for exe in $exes; do
  name=$(basename "$exe" .exe)
  dir=/game/unpacked-$(echo "$name" | tr -c 'A-Za-z0-9._\n-' '_')
  # (The first installer of an older version of this setup was unpacked into /game/unpacked.)
  [ -d "$dir/data" ] || [ ! -d /game/unpacked/data ] || [ -n "$dirs" ] || { mv /game/unpacked "$dir"; }
  if [ ! -d "$dir/data" ]; then
    if [ -z "$(find /installers -maxdepth 1 -name "$name-*.bin" 2>/dev/null)" ]; then
      other=$(find /installers -maxdepth 1 -iname "$name-*.bin" | head -1)
      if [ -n "$other" ]; then
        echo "$(basename "$exe"): its -1.bin is there as $(basename "$other"); innoextract needs the name to match the .exe's exactly ($name-1.bin), skipped.$help" >&2
      else
        echo "$(basename "$exe"): its $name-1.bin is missing in installers/ (a browser's second download is named \"... (1)\": both names must match), skipped.$help" >&2
      fi
      continue
    fi
    echo "Unpacking $(basename "$exe") (a minute)..."
    # (innoextract's own words are kept and shown when it fails: they name the cause.)
    if ! (rm -rf "$dir.part" && innoextract --quiet --progress=0 -d "$dir.part" "$exe" >/tmp/innoextract.log 2>&1); then
      echo "$(basename "$exe") could not be unpacked, skipped. innoextract said:" >&2
      tail -5 /tmp/innoextract.log | sed 's/^/  /' >&2
      echo "  (Compare the files' sizes with GOG's; a download cut short or a full disk ($(df -h /game | awk 'NR==2 {print $4}') free in the game volume, it needs 2 GB) end so.)$help" >&2
      rm -rf "$dir.part"
      continue
    fi
    # (Some installers put the game under app/; these at the top.)
    if [ ! -d "$dir.part/data" ] && [ -d "$dir.part/app/data" ]; then mv "$dir.part/app" "$dir" && rm -rf "$dir.part"; else mv "$dir.part" "$dir"; fi
  fi
  dirs="$dirs$nl$dir"
done
[ -n "$dirs" ] || { [ -d /game/unpacked/data ] && dirs=/game/unpacked; }
if [ -z "$dirs" ]; then
  echo "No installer could be unpacked: put setup_diggles_the_myth_of_fenris_....exe and its -1.bin into installers/ (the lines above say why each was skipped).$help" >&2
  exit 1
fi
dirs=$(echo "$dirs" | sed '/^$/d')
echo "Converting the game's files (a few minutes, up to ten on a slow machine; each step says what it does as it starts)..."
rm -rf /game/assets.part
first=""
for dir in $dirs; do
  if [ -z "$first" ]; then
    PYTHONDONTWRITEBYTECODE=1 python3 /app/tools/import/import.py "$dir" /game/assets.part
    first=$dir
  else
    PYTHONDONTWRITEBYTECODE=1 python3 /app/tools/import/import.py "$dir" /game/assets.part --only lang
  fi
done
unset IFS
rm -rf /game/assets && mv /game/assets.part /game/assets && echo "$made" > /game/assets.from
echo "Game files ready."
