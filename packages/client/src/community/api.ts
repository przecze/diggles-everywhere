// Release build: no playtest chat, so no store for the co-op chat's pictures.
export async function uploadPicture(_bytes: Blob): Promise<string> {
  throw new Error("no picture store in this release");
}
