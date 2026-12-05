// Release build: the playtest chat's message, as the co-op chat reads its updates (there are none here).
export interface ChatMessage {
  id: number;
  at: number;
  by: string;
  name: string;
  text: string;
  img?: string;
  sys?: { type: "notes" | "deploy" | "joined"; n: number; lines?: string[] };
}
