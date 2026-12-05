// The asset-loader slot's server half: the game's own files (never in the repository, never in the image), served
// from the folders they were unpacked or converted into.
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { resolve, sep } from "node:path";
import type { Connect, Plugin } from "vite";
import { sendMaybeCompressed } from "./compress.ts";
import { json } from "./http.ts";

// The folders, first wins: e.g. APP_DATA_DIRS=/data/game/Data:/data/mod.
const dataDirs = (process.env.APP_DATA_DIRS ?? "").split(":").filter(Boolean);
/** What /res/ sends compressed (pictures and sounds are compressed already). */
const COMPRESSIBLE = /\.(glb|bdb|pmp|l2m|tcl|txt|json|csv|xml|lod|pak|dat|bin|fnt|pal|def|pcx|msk|kft)$/i;
/** The game's films: streamed from /video/ in byte ranges, kept by the service worker as long media (sw.js). */
const FILM = /\.(mp4|webm|ogv)$/i;
const FILM_TYPE: Record<string, string> = { mp4: "video/mp4", webm: "video/webm", ogv: "video/ogg" };

/** Every file under the data folders, by its path there (lower case, "/" separated), first folder wins. */
function listData(): Map<string, { file: string; size: number }> {
  const out = new Map<string, { file: string; size: number }>();
  const walk = (root: string, dir: string) => {
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      const p = resolve(dir, f.name);
      if (f.isDirectory()) walk(root, p);
      else {
        const key = p.slice(root.length + 1).split(sep).join("/").toLowerCase();
        if (!out.has(key)) out.set(key, { file: p, size: statSync(p).size });
      }
    }
  };
  for (const d of dataDirs) if (existsSync(d)) walk(resolve(d), resolve(d));
  return out;
}

let listed: Map<string, { file: string; size: number }> | null = null;
/** One of the owner's game files by its path, read from disk (the multiplayer host prepares a room's game from them). */
export async function readGameFile(name: string): Promise<Uint8Array | null> {
  const hit = (listed ??= listData()).get(name.toLowerCase());
  return hit ? new Uint8Array(readFileSync(hit.file)) : null;
}

/**
 * The asset-loader slot's server half: /res/<path> is one of the owner's game files (the game's view
 * asks through ViewContext.file), /video/<path> one of its films (a <video> streams it in byte ranges:
 * kit MenuContext.video), /res-index lists them, /offline-index lists everything "Play offline"
 * fetches ahead (src/offline.ts: the films apart, kept as long media). A game whose files sit in archives reads them in the browser, or adds
 * an archive reader here (an earlier game on this base read LOD archives this way).
 */
export function gameData(): Plugin {
  let files: Map<string, { file: string; size: number }> | null = null;
  let relisted = 0;
  const all = () => (files ??= listData());
  return {
    name: "app-game-data",
    configureServer: (server) => install(server.middlewares),
    configurePreviewServer: (server) => install(server.middlewares),
  };
  function install(middlewares: Connect.Server) {
    middlewares.use("/offline-index", (_req, res) => {
      const list = [...all()].map(([name, f]) => ({ name, size: f.size }));
      json(res, { res: list.filter((f) => !FILM.test(f.name)), video: list.filter((f) => FILM.test(f.name)) });
    });
    middlewares.use("/res-index", (_req, res) => json(res, [...all()].map(([name, f]) => ({ name, size: f.size }))));
    // A film: the whole file, or the bytes a <video> asks for (Range: bytes=a-b, bytes=a-, bytes=-n). Safari plays no
    // film from a server that can't answer a range, and the others need one to start before the file is in.
    middlewares.use("/video/", (req, res) => {
      const name = decodeURIComponent((req.url ?? "").replace(/^\//, "").split("?")[0]).toLowerCase();
      let hit = FILM.test(name) ? all().get(name) : undefined;
      if (!hit && FILM.test(name) && Date.now() - relisted > 2000) (relisted = Date.now()), (files = null), (hit = all().get(name));
      if (!hit) {
        res.statusCode = 404;
        return void res.end("not found");
      }
      const st = statSync(hit.file);
      const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
      res.setHeader("content-type", FILM_TYPE[name.slice(name.lastIndexOf(".") + 1)] ?? "application/octet-stream");
      res.setHeader("accept-ranges", "bytes");
      res.setHeader("cache-control", "private, max-age=3600");
      res.setHeader("etag", etag);
      const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? "").trim());
      let [start, end] = [0, st.size - 1];
      if (range && (range[1] !== "" || range[2] !== "")) {
        start = range[1] === "" ? Math.max(0, st.size - Number(range[2])) : Number(range[1]);
        end = range[1] !== "" && range[2] !== "" ? Math.min(st.size - 1, Number(range[2])) : st.size - 1;
        if (start >= st.size || start > end) {
          res.statusCode = 416;
          res.setHeader("content-range", `bytes */${st.size}`);
          return void res.end();
        }
        res.statusCode = 206;
        res.setHeader("content-range", `bytes ${start}-${end}/${st.size}`);
      } else if (req.headers["if-none-match"] === etag) return void ((res.statusCode = 304), res.end());
      res.setHeader("content-length", end - start + 1);
      if (req.method === "HEAD") return void res.end();
      const body = createReadStream(hit.file, { start, end });
      body.on("error", () => res.destroy());
      res.on("close", () => body.destroy());
      body.pipe(res);
    });
    middlewares.use("/res/", (req, res) => {
      const name = decodeURIComponent((req.url ?? "").replace(/^\//, "").split("?")[0]).toLowerCase();
      let hit = all().get(name);
      // A file added since (an agent converting a model): list the folders again, at most every 2 s.
      if (!hit && Date.now() - relisted > 2000) (relisted = Date.now()), (files = null), (hit = all().get(name));
      if (!hit) {
        res.statusCode = 404;
        return void res.end("not found");
      }
      const st = statSync(hit.file);
      // The file's version: a model replaced on disk gets a new one, and a device that asks again after the hour
      // (a browser without the service worker's copy) gets a 304 instead of the whole file.
      const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
      res.setHeader("content-type", "application/octet-stream");
      res.setHeader("cache-control", "private, max-age=3600");
      res.setHeader("etag", etag);
      if (req.headers["if-none-match"] === etag) return void ((res.statusCode = 304), res.end());
      const data = readFileSync(hit.file);
      // Compressed once per version and kept (a phone's first load is mostly these): compress.ts.
      if (COMPRESSIBLE.test(name)) return sendMaybeCompressed(req, res, `${name}:${st.mtimeMs}:${st.size}`, data);
      res.setHeader("content-length", data.length);
      res.end(req.method === "HEAD" ? undefined : data);
    });
  }
}
