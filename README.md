# Diggles Everywhere

An open-source remake of **Diggles: The Myth of Fenris** (2001) that runs in your browser, on a computer or a phone.
It needs your own copy of the game: the container converts your installer and serves the game to you.

<p align="center"><img src="https://pub-d5c06a60f8ee4c5ba63e01a1b2a4656c.r2.dev/diggles-desktop-jan.webp?v=7294f60a" width="760" alt="In a browser on a computer: a colony's camp in a big cave underground, its tent, banners and fire under the cave's beams, the workshops beside it, a gnome selected with its health, needs and skills"></p>
<p align="center"><img src="https://pub-d5c06a60f8ee4c5ba63e01a1b2a4656c.r2.dev/diggles-upright-jan.webp?v=c6bd8ba9" width="250" alt="A phone held upright: the colony's mushroom farm in its cave"> <img src="https://pub-d5c06a60f8ee4c5ba63e01a1b2a4656c.r2.dev/diggles-sideways-jan.webp?v=0f9ecf5b" width="460" alt="A phone held sideways: ladders between the colony's caves, the farms above and the jungle's creatures below"></p>

## Features

- The whole campaign: the Introduction, the jungle, the metal, crystal and lava worlds, and the ending, with the
  original's models, animations, sounds, music, voices and story scenes
- The desktop interface of the original, piece for piece
- Phones (upright or sideways) with an interface made for one thumb
- Co-op campaign: one colony shared by up to four friends, each with their own view
- Skirmish and Sandbox, as in the original
- The original's multiplayer modes (unfinished): Deathmatch and Capture the Flag, against friends or the computer
- Saved on your own server: every game keeps itself as it is played, and you can continue on another device
- English, German, Polish and Russian

## Status

Most of the game is implemented. Only the early part of the jungle world has been played by a person so far, plus one short co-op game; the rest
is covered by automated tests that play it through headless. Expect bugs, mostly visual ones.

| Part | Implemented | Tested |
| --- | --- | --- |
| Digging, building, carrying, the tech tree | yes | the early jungle played by a person; automated tests in every world |
| The gnomes' life: needs, mood, leisure and chats, families, experience | yes | the early jungle played by a person; automated tests |
| Creatures, fights and the rival clans' AI | yes | automated tests only |
| The jungle's story | yes | its early part played by a person; automated tests |
| The metal, crystal and lava worlds and the ending | yes | automated tests only |
| The Introduction (the elf's lessons, Odin's tournament) | yes | automated tests only |
| Story scenes, the opening film, the closing credits | yes | automated tests only |
| Desktop interface | yes | the early jungle played by a person |
| Phone interface | yes | the early jungle played by a person |
| Co-op campaign (up to four players) | yes | one short game between two people |
| Skirmish and Sandbox | yes | automated tests only |
| Multiplayer: Deathmatch, Capture the Flag | yes, on the original's own maps; maps made from settings not yet | automated tests only |
| Playing offline on a phone | yes | automated tests only |
| English, German, Polish, Russian | yes; the story and voices come from your installer's language | automated tests only |

## What you need

| | What | Where to get it |
| --- | --- | --- |
| **Required** | Diggles: The Myth of Fenris | GOG's offline installer in English, German, Polish or Russian: `setup_diggles_the_myth_of_fenris_….exe` and the `-1.bin` file beside it. Several languages' installers may go in together (GOG's patches aren't needed). Or a folder of the installed game, see "If the first start fails" |
| **Required** | Docker | Docker Desktop, or Docker Engine with the compose plugin |

## Run it

```sh
git clone https://github.com/przecze/diggles-everywhere
cd diggles-everywhere
# put the two installer files into installers/ (on a Linux system: chmod a+r installers/*)
docker compose up --build
```

The first start unpacks your installer and converts the game's files, which takes a few minutes. Then open
http://localhost:8080.

**Updating:**

```sh
git pull
docker compose up --build
```

Your saved games stay, and the game's files are converted again by themselves when the converter changed.

**On a phone:** start it with `BIND=0.0.0.0 docker compose up --build` and open `http://<your computer's
address>:8080` on the same network. Anyone who can open the page can play and see the saved games, so keep the server
on your own network. ☰ → Install puts the game on the home screen and ☰ → Play offline keeps it all on the phone; both
need HTTPS (a reverse proxy with a certificate in front, named in `PUBLIC_HOST`) or localhost.

**An Android phone on a USB cable:** with USB debugging on, `adb reverse tcp:8080 tcp:8080` lets the phone's browser
open http://localhost:8080 as if the server ran on it, installing and offline play included.

## If the first start fails

The first start says what stopped it, and the fix is usually one of these:

- **"cannot look into installers/"**, or no installer found although the files are there: the container may not see
  the folder. On Fedora, RHEL and other SELinux systems `compose.yml` labels it for the container (`ro,z`); keep that
  if you edit the file. Docker Desktop sees only the folders shared in its settings (File sharing).
- **The installer is on an NTFS, exFAT or network drive** (a dual boot's shared drive): such drives can't carry the
  SELinux label, so the container sees nothing there and Docker may refuse the mount. Copy the two files into a folder
  on a Linux file system: `installers/` here, or any other one named in `INSTALLERS`:
  `INSTALLERS=~/Downloads/diggles docker compose up --build`.
- **"cannot read installers/..."**: the game runs as an unprivileged user inside the container. Under rootless Docker
  or Podman your files reach it as someone else's, so a file saved as `-rw-------` can't be read. `chmod a+r
  installers/*` fixes it.
- **"its ...-1.bin is missing"**: the `.bin` must be named as the `.exe` with `-1` added; a second download that a
  browser named `... (1).exe` breaks the pair.
- **"Could not open output file .../splt_unq_kris_lorelei_003_tAB.ent"**: the installer holds over a thousand identical
  empty files, which innoextract writes all at once, past the 1024 open files some systems give a container. The first
  start raises that limit itself; if it says it can't, add `ulimits: {nofile: 8192}` to the `game` service in
  `compose.yml`.
- **"could not be unpacked"**: the lines under it are innoextract's own. A download cut short (compare the sizes with
  GOG's) or a full disk (the game volume needs about 2 GB) are the usual causes.

**An installed game instead of the installer:** point `INSTALLERS` at the game's folder (the one with `data/` in it:
installed under Wine, copied from Windows, or with mods in it), and it is converted as it is, without unpacking:
`INSTALLERS="$HOME/Games/Diggles" docker compose up --build`. It is converted again when a file in it changes. Mods that
replace the game's files are converted with them; a change to the game's program itself (Diggles.exe) can't be.

After a fix, `docker compose up --build` again: what was unpacked already is kept.

## Is it safe to run?

You may not want to run a repository from the internet just because it looks exciting. Here is what this one does to
your machine; each point can be checked in the files it links.

1. **Everything runs in one unprivileged container.** The game's server runs in Docker ([compose.yml](compose.yml),
   [Dockerfile](Dockerfile)) as the image's user `node`, not root, with no Linux capabilities, `no-new-privileges` and
   a read-only file system. It writes only to its own two Docker volumes (the converted game files and your saved
   games) and a scratch `/tmp`, reads your `installers/` folder read-only, and sees nothing else of your machine. It
   listens on `127.0.0.1:8080` only, unless you set `BIND`.
2. **The build fetches pinned, checked files, and uses none of your accounts.** `docker compose up --build` downloads
   the Node base image by its sha256 digest; the npm packages at the exact versions in
   [package-lock.json](package-lock.json), each checked against its sha512; and four Debian packages (innoextract to
   unpack the installer, ffmpeg for the sounds, python3 and Pillow for the pictures and models) from Debian's signed
   archive. No login, token or key of yours is asked for or used, and nothing is uploaded.
3. **Running, it never calls out.** The server makes no outside requests: no telemetry, no accounts.
4. **Few npm packages, pinned, none fresher than a week.** No package's install script ever runs
   ([.npmrc](.npmrc)'s `ignore-scripts`, and `npm ci --ignore-scripts` in the Dockerfile). The running server loads
   one of them, `ws`; the rest only build the page (TypeScript, Vite, three.js).

## Without Docker

Node 24, Python 3 with Pillow, ffmpeg and innoextract:

```sh
innoextract -d unpacked installers/setup_diggles_the_myth_of_fenris_*.exe
python3 tools/import/import.py unpacked game-assets
# another language's installer, unpacked the same way into unpacked-pl, adds its texts and voices:
# python3 tools/import/import.py unpacked-pl game-assets --only lang
npm ci
npm run build
APP_DATA_DIRS=$PWD/game-assets npm start      # http://localhost:8080
```

`npm run typecheck` and `npm test` check the code (some tests read the converted files in `game-assets/`).

## How it was made

All of the code was written by AI, with Claude Code. Its owner checked the repository for safety and licensing, but
did not review its code quality or architecture.

None of the original's program or files is in here. The rules are written anew in TypeScript, using the original's
own game scripts (which your installer brings) as the specification; the code cites the script each mechanic follows.
Where the scripts say nothing, the original engine's behaviour was studied. Thanks to
[Zimennik](https://github.com/Zimennik) for [Diggles-Unity](https://github.com/Zimennik/Diggles-Unity), whose notes
on the original's file formats and engine this builds on.

Where things are: `packages/game` is the game (its rules, which run without a browser, its 3D view and its test
scenes), `packages/server` runs a game, `packages/host` the rooms for playing together, `packages/client` the web page,
`packages/sim` the headless checks, and `tools/import` the converter for your installer.

Checking it yourself:

```sh
npm ci && npm run typecheck && npm test
docker compose exec game node packages/sim/src/scenecheck.ts     # the test scenes, in the running container
```

## Licence

The code is MIT ([LICENSE](LICENSE)). Diggles / Wiggles and everything in its files belong to their owners. This
project is not affiliated with them, ships none of their files, and needs your own copy of the game.
