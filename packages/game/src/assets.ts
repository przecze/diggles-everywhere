// The asset-loader slot, on the Node side: one of the owner's original game files, by the name the docs
// use for it (docs/visual-language.md), made into a picture (PNG bytes) for tools/visual-language and the
// catalog. The browser gets the files from the server at /res/<name> (ViewContext.file) and decodes them
// itself. The owner's files are never in the repo: APP_DATA_DIRS (colon-separated folders) says where.
//
// The placeholder game's "files" are already PNGs, so this only finds them. A real game decodes its own
// formats here (archives, palettes, sprite sheets) and the view does the same in the browser.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** The folders that hold the owner's files (APP_DATA_DIRS). */
export const dataDirs = () => (process.env.APP_DATA_DIRS ?? "").split(":").filter(Boolean);

/** A named asset as PNG bytes, or null when the owner's files don't have it (or the game can't draw it yet). */
export async function renderAsset(name: string): Promise<Uint8Array | null> {
  for (const dir of dataDirs()) {
    const f = join(dir, name);
    if (existsSync(f) && /\.png$/i.test(f)) return new Uint8Array(readFileSync(f));
  }
  return null;
}

/**
 * The owner's files as the browser's ViewContext.file sees them (the server matches names without case), for Node
 * tools: the folders of APP_DATA_DIRS, else the repo's game-assets.
 */
export function nodeFiles(dirs = dataDirs().length ? dataDirs() : [join(import.meta.dirname, "../../../game-assets")]) {
  const index = new Map<string, string>();
  const walk = (dir: string, rel: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p, r);
      else if (!index.has(r.toLowerCase())) index.set(r.toLowerCase(), p);
    }
  };
  for (const d of dirs) if (existsSync(d)) walk(d, "");
  return async (name: string): Promise<Uint8Array | null> => {
    const f = index.get(name.toLowerCase());
    return f ? new Uint8Array(readFileSync(f)) : null;
  };
}
