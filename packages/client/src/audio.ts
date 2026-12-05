// The page's sound: effects and music from the owner's files (/res/, the asset-loader slot), the ☰ menu's
// Sound switch, volumes, and quiet while a voice note listens or the page is in the background. The game
// asks ViewContext.muted() and plays through playSound / playMusic; nothing here knows the game.
import { extra } from "./settings.ts";
import { logPlay } from "./feedback/recent.ts";

// Browsers only allow audio after a user gesture; the context resumes on the first tap or key.
const ctx = new AudioContext();
/** Set by the first gesture. Before it, effects are dropped (otherwise they'd all play at once later). */
let unlocked = false;
const resume = () => {
  // Older iOS only lets a context make sound once something started inside the gesture: a silent sample.
  if (!unlocked) {
    const src = ctx.createBufferSource();
    src.buffer = ctx.createBuffer(1, 1, 22050);
    src.connect(ctx.destination);
    src.start();
  }
  unlocked = true;
  // (iOS also "interrupts" the context after a call or a trip to the home screen: the next touch resumes it.)
  void ctx.resume();
};
// On touch screens only the finger lifting counts as the gesture (pointerup / touchend), not touching down.
for (const ev of ["pointerdown", "pointerup", "touchend", "keydown"]) window.addEventListener(ev, resume);

const sfxGain = ctx.createGain();
sfxGain.connect(ctx.destination);
const buffers = new Map<string, Promise<AudioBuffer | null>>();
let muted = false;
/** No sound at all on this page (the UI catalog draws screens, it doesn't play them): silence(). */
let silent = false;
try {
  muted = localStorage.getItem("app.muted") === "1";
} catch {
  // Storage unavailable: sound on.
}

const music = new Audio();
music.loop = true;
// The music's volume through the context: iOS ignores an audio element's own volume (always full).
const musicGain = ctx.createGain();
musicGain.connect(ctx.destination);
try {
  ctx.createMediaElementSource(music).connect(musicGain);
} catch {
  // No routing (old browsers): the element's own volume then.
}

/** Volumes 0..1, remembered per browser. */
const volumes = { music: 0.5, sfx: 0.8 };
try {
  Object.assign(volumes, JSON.parse(localStorage.getItem("app.volume") ?? "null") ?? {});
} catch {
  // defaults
}
musicGain.gain.value = volumes.music;
sfxGain.gain.value = volumes.sfx;

export const getVolume = (kind: "music" | "sfx"): number => volumes[kind];

export function setVolume(kind: "music" | "sfx", v: number) {
  volumes[kind] = Math.max(0, Math.min(1, v));
  (kind === "music" ? musicGain : sfxGain).gain.value = volumes[kind];
  try {
    localStorage.setItem("app.volume", JSON.stringify(volumes));
  } catch {
    // not kept
  }
}

/** Plays one of the owner's sound files (a path under /res/); resolves with its length in ms (0: none). */
export async function playSound(name: string): Promise<number> {
  if (muted || silent || !unlocked || hushers.size) return 0;
  let p = buffers.get(name);
  if (!p) {
    p = fetch(`/res/${encodeURIComponent(name)}`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => ctx.decodeAudioData(b))
      .catch(() => null);
    buffers.set(name, p);
  }
  const buf = await p;
  if (!buf) return 0;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(sfxGain);
  src.start();
  return buf.duration * 1000;
}

/** Music from the owner's files (a path under /res/), looped. */
export function playMusic(name: string, loop = true) {
  logPlay(`music ${name}`);
  music.loop = loop;
  music.src = `/res/${encodeURIComponent(name)}`;
  if (!muted && !silent && !hushers.size) void music.play().catch(() => {});
}

/** This page makes no sound from now on, whatever its screens ask for (the UI catalog). */
export function silence() {
  silent = true;
  music.pause();
}

export const isMuted = () => muted;

export function setMuted(m: boolean) {
  muted = m;
  try {
    localStorage.setItem("app.muted", m ? "1" : "0");
  } catch {
    // Not persisted; fine.
  }
  if (m) music.pause();
  else if (music.src) void music.play().catch(() => {});
}

/**
 * Quiet while the feedback box listens (or the page is hidden): music paused and effects held, so the
 * microphone hears the player, not the game; afterwards everything carries on. The player's own Sound
 * setting is left alone.
 */
let hushed: { music: boolean } | null = null;
const hushers = new Set<string>();
const lifting = new Map<string, number>();
/**
 * After the microphone lets go, the game's sound comes back only this much later:
 * Android plays sound started while a mic is open on the CALL stream (quiet, tinny, over the earpiece), so the
 * context resumes only once the phone is back in media mode.
 */
export const MIC_LET_GO_MS = 800;
export function hush(on: boolean, who = "mic") {
  clearTimeout(lifting.get(who));
  lifting.delete(who);
  if (on) hushers.add(who);
  else if ((who === "mic" || who === "voice") && hushers.has(who)) {
    const lift = () => (lifting.delete(who), hushers.delete(who), applyHush());
    return void lifting.set(who, window.setTimeout(lift, MIC_LET_GO_MS));
  } else hushers.delete(who);
  applyHush();
}
function applyHush() {
  if (hushers.size && !hushed) {
    hushed = { music: !music.paused };
    music.pause();
    void ctx.suspend();
  } else if (!hushers.size && hushed) {
    const was = hushed;
    hushed = null;
    if (unlocked) void ctx.resume();
    if (was.music && !muted) void music.play().catch(() => {});
  }
}
/** Should the game be quiet now (the Sound switch off, or a voice note listening)? ViewContext.muted(). */
export const quietNow = () => muted || silent || hushers.size > 0;

// Switching apps or taking a call: the page goes quiet (over a Bluetooth headset in call mode the music
// played loud and tinny), unless the player keeps the music going in the background (Settings).
const onVisibility = () => hush(document.hidden && !extra("keepMusic"), "hidden");
document.addEventListener("visibilitychange", onVisibility);
window.addEventListener("pagehide", () => hush(true, "hidden"));
window.addEventListener("pageshow", onVisibility);

/** The audio context's state ("suspended" until the first touch unlocks it), for notes. */
export const audioState = (): string => ctx.state;
export function nowPlaying(): { src: string; paused: boolean; volume: number } {
  return { src: music.src, paused: music.paused, volume: musicGain.gain.value };
}
