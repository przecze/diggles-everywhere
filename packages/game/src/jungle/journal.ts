// What of a game is worth a line to someone who wasn't looking (kit GameRules.tell): the other player of a shared
// colony reads it in the newsticker as it happens and in "since you were last here" when they come back (the owner,
// 2026-11-13: "utilize newsticker to see big actions taken by other player", "all the newsticker items that happened
// during other player's session"). Only what changes the colony's plans: marks, buildings, orders, attacks.
import type { Told } from "@app/kit";
import { NAMES } from "../names.ts";
import { dishOf } from "./data.ts";
import type { Command, Event, State } from "./state.ts";

const name = (kind: string) => NAMES[kind] ?? NAMES[dishOf(kind)] ?? kind;

export function tell(s: State, x: { event?: Event; command?: Command }): Told | null {
  const c = x.command;
  if (c) {
    const tile = (bx: number, by: number) => by * s.w + bx;
    const building = (id: number) => s.buildings.find((b) => b.id === id);
    // (A dig mark set or taken off is no line: "too much news noise", the owner 2026-11-14; a cave is, planned and done.)
    if (c.c === "cave") return { body: "marked a cave to dig", at: tile(c.x, c.y) };
    if (c.c === "unpack") {
      const it = s.items.find((i) => i.id === c.item) ?? s.gnomes.flatMap((g) => g.inv).find((i) => i.id === c.item);
      return it?.holds ? { body: c.box ? "has a box put down: %1" : "has set up: %1", args: [name(it.holds)], at: tile(c.x, c.y) } : null;
    }
    if (c.c === "pack" || c.c === "demolish") {
      const b = building(c.building);
      return b ? { body: c.c === "pack" ? "has packed up: %1" : "has torn down: %1", args: [name(b.kind)], at: tile(b.x, b.y) } : null;
    }
    if (c.c === "order") {
      const b = building(c.building);
      if (!b || c.count <= 0) return null;
      const fresh = !s.players[b.owner]?.known.includes(c.item);
      return { body: fresh ? "wants invented: %1" : "ordered: %1 × %2", args: fresh ? [name(c.item)] : [name(c.item), String(c.count)], at: tile(b.x, b.y) };
    }
    if (c.c === "attack" || (c.c === "tell" && (c.act === "attack" || c.act === "smash"))) return { body: "sends gnomes to fight", at: "x" in c ? tile(c.x, c.y) : (s.creatures.find((k) => k.id === c.creature)?.at ?? undefined) };
    return null;
  }
  const e = x.event;
  if (!e) return null;
  if (e.e === "built") return { title: "Built: %1", body: "", args: [name(e.kind)] };
  if (e.e === "invented") return { title: "Invented: %1", body: "", args: [name(e.what)] };
  if (e.e === "born") return { title: "A new dwarf is born!", body: s.gnomes.find((g) => g.id === e.gnome)?.name ?? "" };
  if (e.e === "caveDone") return { title: "A cave is finished.", body: "", at: e.tile };
  if (e.e === "killed" && e.kind === "Troll") return { title: "The troll is beaten.", body: "" };
  return null;
}
