// Multiplayer (the host's rooms, packages/host): your games (with what happened while you were away),
// the rooms waiting for players, and a new room of one of the game's kinds (kit RoomKind: a shared colony, a game of
// seats). In a room before its start: the seats, the computer players, the host's Start, the room's chat; a kind whose
// choices the game's own window makes (RoomKind.setup: Diggles' Host game page) shows what the host chose there, and the
// host's button for it. Started: off to the game page (#play?room=CODE).
// The look is the page's own panels in the original's style (docs/ui-principles.md: game-management
// screens use the original's look and textures).
import { MpLink, mergeChat, type ChatLine, type MyGame, type RoomInfo } from "../mp.ts";
import { tr } from "../i18n/index.ts";
import { extra } from "../settings.ts";
import { coopGame, coopRoom, kinds } from "../game.ts";
import type { RoomKind, RoomSetup } from "@app/kit";
import { roomSetup } from "./menu.ts";
import { flash } from "../feedback/dialogs.ts";
import { esc, panel, playerName, rememberName, removeSplash } from "./common.ts";

export async function startLobby(stage: HTMLElement) {
  const link = new MpLink();
  // A co-op game (kit `coop`): everyone in a room plays the one colony; no seats to pick, no computer players, and a
  // game that runs can still be joined.
  const coop = coopGame();
  const p = panel(coop ? tr("Play together") : tr("Multiplayer"), "lobbyPanel");
  // The kinds of room (the game's own list: Diggles' co-op colony and Deathmatch), the one a new room is made as.
  const ks = kinds();
  let kindId = ks[0].id;
  const kindOf = (r: { kind?: string }): RoomKind => ks.find((k) => k.id === r.kind) ?? ks[0];
  stage.append(p.box);
  removeSplash();
  const q = new URLSearchParams(location.hash.split("?")[1] ?? "");
  let name = await playerName();
  let rooms: RoomInfo[] = [];
  let mine: MyGame[] = [];
  let inRoom: { room: RoomInfo; you: string } | null = null;
  let chat: ChatLine[] = [];

  link.onError = (m) => flash(m);
  link.onClose = () => flash(tr("The multiplayer server can't be reached."));
  link.onRooms = (r) => ((rooms = r), draw());
  link.onMine = (g) => ((mine = g), draw());
  link.onChat = (lines) => ((chat = mergeChat(chat, lines)), draw());
  link.onRoom = (room, you) => {
    inRoom = { room, you };
    if (room.started) location.hash = `#play?room=${room.id}`;
    draw();
  };

  const nameRow = () => `<div class="row"><span>${esc(tr("Your name"))}</span><input data-name value="${esc(name)}" maxlength="40" aria-label="${esc(tr("Your name"))}"></div>`;
  function draw() {
    if (inRoom) return drawRoom(inRoom.room, inRoom.you);
    const yours = extra("asyncGames") && mine.length
      ? `<h4>${esc(tr("Your games"))}</h4>${mine
          .map((g) => `<div class="row"><span>${esc(g.room.title)} · ${esc(g.room.id)}<br><small>${esc(g.summary?.line ?? (g.room.started ? "" : tr("waiting for players")))}${g.unseen ? ` · ${esc(tr("%1 new", g.unseen))}` : ""}</small></span><button data-join="${esc(g.room.id)}" data-ico="play">${esc(tr("Open"))}</button></div>`)
          .join("")}`
      : "";
    // (A shared colony that runs can still be joined.)
    const waiting = rooms.filter((r) => !r.started || coopRoom(r));
    const shared = !!kindOf({ kind: kindId }).coop;
    const kindRow = ks.length > 1 ? `<div class="row"><span>${esc(tr("Game"))}</span><select data-kind aria-label="${esc(tr("Game"))}">${ks.map((k) => `<option value="${esc(k.id)}" ${k.id === kindId ? "selected" : ""}>${esc(tr(k.label))}</option>`).join("")}</select></div>` : "";
    p.body.innerHTML = `${nameRow()}${coop ? `<p class="sub">${esc(tr("Everyone in a room plays the same colony: each looks where they like and gives their own orders."))}</p>` : ""}${yours}<h4>${esc(coop ? tr("Games to join") : tr("Rooms waiting for players"))}</h4>${
      waiting.map((r) => `<div class="row"><span>${esc(r.title)} · ${esc(r.id)}<br><small>${esc(roomLine(r))}</small></span><button data-join="${esc(r.id)}" data-ico="give">${esc(tr("Join"))}</button></div>`).join("") || `<p class="sub">${esc(tr("None yet: make one."))}</p>`
    }<h4>${esc(tr("A new room"))}</h4>${kindRow}${!coop && shared ? `<p class="sub">${esc(tr("Everyone in a room plays the same colony: each looks where they like and gives their own orders."))}</p>` : ""}<div class="row" ${shared ? "hidden" : ""}><span>${esc(tr("Seats"))}</span><select data-seats>${[2, 3, 4].map((n) => `<option>${n}</option>`).join("")}</select></div>
      <div class="row"><span>${esc(tr("Room code"))}</span><input data-code class="roomCode" maxlength="8" aria-label="${esc(tr("Room code"))}"><button data-codego data-ico="give">${esc(tr("Join"))}</button></div>
      <div class="row buttons"><button data-create data-ico="new">${esc(tr("Make a room"))}</button></div>`;
    p.body.querySelector<HTMLInputElement>("[data-name]")!.onchange = (e) => rememberName((name = (e.target as HTMLInputElement).value.trim()));
    p.body.querySelectorAll<HTMLButtonElement>("[data-join]").forEach((b) => (b.onclick = () => join(b.dataset.join!)));
    p.body.querySelector<HTMLButtonElement>("[data-codego]")!.onclick = () => join(p.body.querySelector<HTMLInputElement>("[data-code]")!.value.trim().toUpperCase());
    p.body.querySelector<HTMLSelectElement>("[data-kind]")?.addEventListener("change", (e) => ((kindId = (e.target as HTMLSelectElement).value), draw()));
    p.body.querySelector<HTMLButtonElement>("[data-create]")!.onclick = () => {
      if (!need()) return;
      void link.lobby({ t: "mpCreate", name, seats: Number(p.body.querySelector<HTMLSelectElement>("[data-seats]")!.value), ai: 0, ...(ks.length > 1 ? { kind: kindId } : {}) });
    };
  }
  /** A room in a line: what its host chose (its mode first, where the game's window says one), else its kind (when the
   * game has several); who is in it. */
  const roomLine = (r: RoomInfo) => [r.about ?? (ks.length > 1 ? tr(kindOf(r).label) : ""), r.players.map((x) => x.name).join(", ")].filter(Boolean).join(" · ");
  const need = () => {
    if (name) return true;
    flash(tr("Pick a name first."));
    p.body.querySelector<HTMLInputElement>("[data-name]")?.focus();
    return false;
  };
  const join = (code: string) => {
    if (!code || !need()) return;
    const g = mine.find((m) => m.room.id === code);
    if (g?.room.started) return void (location.hash = `#play?room=${code}`);
    void link.lobby({ t: "mpJoin", room: code, name });
  };

  /**
   * The host's choices in the game's own window (RoomKind.setup), with the room's seats as they are now; what they chose
   * goes to the room with its line. `then` (Start before anything was chosen) follows a choice.
   */
  const choose = (room: RoomInfo, then?: () => void) => {
    const seats: RoomSetup["seats"] = Array.from({ length: room.seats }, (_, s) => {
      const pl = room.players.find((x) => x.seat === s);
      return pl ? { name: pl.name, who: "person" as const } : { name: "", who: s >= room.seats - room.ai ? ("computer" as const) : ("free" as const) };
    });
    p.box.hidden = true;
    void roomSetup(stage, kindOf(room).id, { seats, ...(room.scenario ? { scenario: room.scenario } : {}) }, (scenario, about) => {
      p.box.hidden = false;
      if (scenario === null) return;
      void link.lobby({ t: "mpSettings", scenario, about: about ?? "" });
      then?.();
    }).then((shown) => {
      if (shown) return;
      // (Without the game's own window, the room begins as its kind does.)
      p.box.hidden = false;
      flash(tr("The game's own window needs the original game's files."));
      then?.();
    });
  };

  // The UI catalog's frame (catalog/appViews.ts `lobby-host`): the host window for a made-up room of three, two people
  // and the computer, opened as the room's ⚙ does; no room is made on the host for it.
  if (new URLSearchParams(location.search).has("catalogFrame")) {
    const setup = ks.find((k) => k.setup);
    const made: RoomSetup = { seats: [{ name: name || "Ann", who: "person" }, { name: "Bob", who: "person" }, { name: "", who: "computer" }] };
    if (setup) (window as unknown as { __hostWindow?: () => void }).__hostWindow = () => ((p.box.hidden = true), void roomSetup(stage, setup.id, made, () => (p.box.hidden = false)));
  }

  function drawRoom(room: RoomInfo, you: string) {
    const host = room.host === you;
    const coop = coopRoom(room);
    const kind = kindOf(room);
    const seats = coop
      ? room.players.map((pl) => `<div class="row mpSlot ${pl.name === you ? "me" : ""}"><span>${esc(pl.name)}${pl.online ? "" : ` (${esc(tr("away"))})`}</span></div>`).join("")
      : Array.from({ length: room.seats }, (_, s) => {
      const pl = room.players.find((x) => x.seat === s);
      const ai = s >= room.seats - room.ai;
      return `<div class="row mpSlot ${pl?.name === you ? "me" : ""}"><span>${s + 1}. ${pl ? `${esc(pl.name)}${pl.online ? "" : ` (${esc(tr("away"))})`}` : ai ? esc(tr("Computer")) : `<i>${esc(tr("free"))}</i>`}</span>${!pl && !ai ? `<button data-seat="${s}" data-ico="give">${esc(tr("Take"))}</button>` : ""}</div>`;
    }).join("");
    // What the host chose in the game's window (its map, mode...), and their button for it.
    const choice = kind.setup ? `<div class="row"><span>${esc(room.about ?? tr("Nothing chosen yet: the host chooses the map."))}</span>${host ? `<button data-setup data-ico="gear">${esc(tr("Game settings"))}</button>` : ""}</div>` : "";
    // (Its kind until its host chose: then the choice's line says what it is, the game's window able to change its mode.)
    p.body.innerHTML = `<h4>${esc(room.title)} · ${esc(tr("code"))} <b>${esc(room.id)}</b></h4>${ks.length > 1 && !(kind.setup && room.about) ? `<p class="sub">${esc(tr(kind.label))}</p>` : ""}${choice}${seats}
      ${host && !coop ? `<div class="row"><span>${esc(tr("Computer players"))}</span><select data-ai>${Array.from({ length: room.seats }, (_, n) => `<option ${n === room.ai ? "selected" : ""}>${n}</option>`).join("")}</select></div>
      <div class="row"><label><input type="checkbox" data-standin ${room.standIn ? "checked" : ""}> ${esc(tr("The computer plays for whoever is away a while"))}</label></div>` : ""}
      <div class="chatLines">${chat.slice(-8).map((l) => `<div>${l.from ? `<b>${esc(l.from)}:</b> ` : ""}${esc(l.from ? l.text : tr(l.text, ...(l.args ?? [])))}</div>`).join("")}</div>
      <form class="row" data-chat><input data-say maxlength="300" aria-label="${esc(tr("Say"))}"><button data-ico="ok">${esc(tr("Say"))}</button></form>
      <div class="row buttons"><button data-leave data-ico="cancel">${esc(tr("Leave"))}</button>${host ? `<button data-start data-ico="play">${esc(tr("Start"))}</button>` : ""}</div>`;
    p.body.querySelectorAll<HTMLButtonElement>("[data-seat]").forEach((b) => (b.onclick = () => void link.lobby({ t: "mpSeat", seat: Number(b.dataset.seat) })));
    p.body.querySelector<HTMLSelectElement>("[data-ai]")?.addEventListener("change", (e) => void link.lobby({ t: "mpSettings", ai: Number((e.target as HTMLSelectElement).value) }));
    p.body.querySelector<HTMLInputElement>("[data-standin]")?.addEventListener("change", (e) => void link.lobby({ t: "mpSettings", standIn: (e.target as HTMLInputElement).checked }));
    p.body.querySelector<HTMLFormElement>("[data-chat]")!.onsubmit = (e) => {
      e.preventDefault();
      const input = p.body.querySelector<HTMLInputElement>("[data-say]")!;
      if (input.value.trim()) void link.lobby({ t: "mpChat", text: input.value });
      input.value = "";
    };
    p.body.querySelector<HTMLButtonElement>("[data-leave]")!.onclick = () => {
      void link.lobby({ t: "mpLeave" });
      inRoom = null;
      void link.lobby({ t: "mpList" });
    };
    p.body.querySelector<HTMLButtonElement>("[data-setup]")?.addEventListener("click", () => choose(room));
    // (A kind that asks its choices: Start before they were made opens the window first, and begins from its Go!.)
    p.body.querySelector<HTMLButtonElement>("[data-start]")?.addEventListener("click", () => (kind.setup && !room.scenario ? choose(room, () => void link.lobby({ t: "mpStart" })) : void link.lobby({ t: "mpStart" })));
  }

  draw();
  void link.lobby({ t: "mpList" });
  void link.lobby({ t: "mpMine" });
  const code = q.get("room");
  if (code && name) join(code.toUpperCase());
}
