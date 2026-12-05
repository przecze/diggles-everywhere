#!/bin/sh
# Unpacks the installers in /installers and converts them into /game/assets (what the game reads), once. Needs a GOG
# installer of Diggles: The Myth of Fenris (its .exe and the -1.bin beside it), in English, German, Polish or Russian. With
# more than one, the first is converted fully and each other adds its texts and voices (import.py --only lang): the
# page's language then picks among them. A newer version of this repository may convert more: when tools/import
# changed since, or the installers did, the conversion runs again (the unpacked files are kept).
set -eu
mkdir -p /game
# English first (its name has no language in it), then the others: ls sorts them so.
exes=$(ls /installers/setup_diggles*.exe /installers/setup_wiggles*.exe 2>/dev/null || true)
made=$( (cat /app/tools/import/*.py /app/tools/import/*.json /app/re/tools/* 2>/dev/null; echo "$exes") | sha256sum | cut -c1-16)
if [ -d /game/assets ] && [ "$(cat /game/assets.from 2>/dev/null || echo none)" = "$made" ]; then
  echo "Game files ready."
  exit 0
fi
if [ -z "$exes" ]; then
  if [ -d /game/unpacked/data ]; then exes=""; else
    echo "No installer in installers/: put setup_diggles_the_myth_of_fenris_....exe and its -1.bin there." >&2
    exit 1
  fi
fi
# Each installer unpacked once, into a folder named after it.
dirs=""
# (One name a line: a browser's second download is named "... (1).exe".)
nl='
'
IFS=$nl
for exe in $exes; do
  name=$(basename "$exe" .exe)
  dir=/game/unpacked-$(echo "$name" | tr -c 'A-Za-z0-9._\n-' '_')
  # (The first installer of an older version of this setup was unpacked into /game/unpacked.)
  [ -d "$dir/data" ] || [ ! -d /game/unpacked/data ] || [ -n "$dirs" ] || { mv /game/unpacked "$dir"; }
  if [ ! -d "$dir/data" ]; then
    if [ -z "$(ls "/installers/$name"-*.bin 2>/dev/null)" ]; then
      echo "$(basename "$exe"): its $name-1.bin is missing in installers/, skipped." >&2
      continue
    fi
    echo "Unpacking $(basename "$exe") (a minute)..."
    if ! (rm -rf "$dir.part" && innoextract --silent --progress=0 -d "$dir.part" "$exe"); then
      echo "$(basename "$exe") could not be unpacked (a partly downloaded file?), skipped." >&2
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
  echo "No installer could be unpacked: put setup_diggles_the_myth_of_fenris_....exe and its -1.bin into installers/." >&2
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
