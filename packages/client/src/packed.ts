// A game as it is kept and sent: its JSON gzipped (a colony's per-tile arrays shrink twentyfold), or the JSON itself
// where the browser can't gzip. Made in the game's worker (server.worker.ts), off the page's thread: the page only
// hands the bytes on to its own storage (saves.ts) and to the server (cloudSaves.ts), and never turns a whole game
// into text itself while it is played (on a phone that took a quarter of a second, every three seconds: the picture
// froze).

export type Packed = { z: ArrayBuffer } | { j: string };

export async function pack(json: string): Promise<Packed> {
  if (typeof CompressionStream !== "function") return { j: json };
  try {
    return { z: await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer() };
  } catch {
    return { j: json };
  }
}

export async function unpackJson(p: Packed): Promise<string> {
  if ("j" in p) return p.j;
  return await new Response(new Blob([p.z]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
}

export const unpack = async (p: Packed): Promise<unknown> => JSON.parse(await unpackJson(p));
