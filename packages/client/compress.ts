// Sending a file compressed: brotli where the asker takes it (a CDN may pass an origin's br through), else gzip.
// A phone's first load is mostly the game's models and tables (/res/) and the page's bundles (dist/assets), so each
// is compressed once per version of the file and kept in memory; brotli at quality 5 sends a model about a sixth less
// than gzip -6 did (174 of the models + BlockDB2 + the main bundle, 2026-11-14: 73.4 MB raw, 25.5 gzip, 21.3 br) at
// about the same cost to make.
import type { IncomingMessage, ServerResponse } from "node:http";
import { brotliCompress, constants, gzip } from "node:zlib";

export type Encoding = "br" | "gzip";

/** The best encoding the request takes ("br" before "gzip"), or null. A "q=0" refuses it. */
export function pickEncoding(acceptEncoding: string | string[] | undefined): Encoding | null {
  const accepted = new Set(
    String(acceptEncoding ?? "")
      .toLowerCase()
      .split(",")
      .map((s) => s.trim().split(";"))
      .filter(([, q]) => !/^\s*q=0(\.0*)?\s*$/.test(q ?? ""))
      .map(([name]) => name.trim()),
  );
  return accepted.has("br") ? "br" : accepted.has("gzip") ? "gzip" : null;
}

const kept = new Map<string, Promise<Buffer | null>>();
/** The finished copies' sizes, by the same keys. */
const sizes = new Map<string, number>();
// The kept copies' total, so a server that has sent every model once doesn't hold them all for ever.
const MAX_KEPT = 512 * 1024 * 1024;
let keptBytes = 0;

/** `data` compressed with `enc`, made once per `key` (which should name the file's version: path, mtime, size). */
export function compressed(key: string, data: Buffer, enc: Encoding): Promise<Buffer | null> {
  const k = `${enc}:${key}`;
  let z = kept.get(k);
  if (z) {
    // Most recently used last, so the oldest go first when over the cap.
    kept.delete(k);
    kept.set(k, z);
    return z;
  }
  z = new Promise<Buffer | null>((ok) => {
    const done = (err: Error | null, out: Buffer) => ok(err ? null : out);
    if (enc === "br")
      brotliCompress(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 5, [constants.BROTLI_PARAM_SIZE_HINT]: data.length } }, done);
    else gzip(data, { level: 6 }, done);
  });
  kept.set(k, z);
  void z.then((out) => {
    if (kept.get(k) !== z) return;
    if (!out) return void kept.delete(k);
    sizes.set(k, out.length);
    keptBytes += out.length;
    for (const old of kept.keys()) {
      if (keptBytes <= MAX_KEPT) break;
      if (old === k || !sizes.has(old)) continue;
      keptBytes -= sizes.get(old)!;
      sizes.delete(old);
      kept.delete(old);
    }
  });
  return z;
}

/**
 * Ends `res` with `data`, compressed when the request takes it and that saves at least 5 %. The caller has set the
 * other headers; this adds vary, content-encoding and content-length. HEAD gets the headers alone.
 */
export function sendMaybeCompressed(req: IncomingMessage, res: ServerResponse, key: string, data: Buffer): void {
  const enc = pickEncoding(req.headers["accept-encoding"]);
  res.setHeader("vary", "accept-encoding");
  const plain = () => {
    res.setHeader("content-length", data.length);
    res.end(req.method === "HEAD" ? undefined : data);
  };
  if (!enc) return plain();
  void compressed(key, data, enc).then((out) => {
    if (!out || out.length >= data.length * 0.95) return plain();
    res.setHeader("content-encoding", enc);
    res.setHeader("content-length", out.length);
    res.end(req.method === "HEAD" ? undefined : out);
  });
}
