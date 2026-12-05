// Our own interface texts in the player's language (Settings → Language). The game's own texts may
// come from the game files and follow their language; the texts this client makes up go through `tr`. Keyed by the English text itself, so a missing
// translation shows the English. `npm test` (i18n.test.ts) fails on a `tr` text without a Polish and
// German line, and on a made-up text handed to the interface without `tr`.
import { settings } from "../settings.ts";
import { DE } from "./de.ts";
import { PL } from "./pl.ts";
import { RU } from "./ru.ts";
import { BRAND } from "../../brand.ts";

import { LANGUAGES, isLang, type Lang, type OtherLang } from "./languages.ts";

export { LANGS, has, type Lang } from "./languages.ts";
const TABLES: Record<OtherLang, Record<string, string>> = { pl: PL, de: DE, ru: RU };

/** The player invite's language (from /__whoami), kept so the next page load starts in it. */
export function setInviteLang(l: string | undefined) {
  try {
    if (isLang(l)) localStorage.setItem("app.testerLang", l);
  } catch {
    // not kept
  }
}

const FILES_KEY = "app.filesLangs";
/** The languages the owner's game files speak (GameViewModule.languages), their first installer's first: kept on the
 * device, so the page starts in the right language before they're asked again. */
export function setFilesLangs(ls: string[]): boolean {
  const known = ls.filter(isLang);
  const before = filesLangs().join(",");
  try {
    localStorage.setItem(FILES_KEY, known.join(","));
  } catch {
    // not kept
  }
  memo = known;
  return before !== known.join(",");
}
let memo: Lang[] | null = null;
export function filesLangs(): Lang[] {
  if (memo) return memo;
  try {
    memo = (localStorage.getItem(FILES_KEY) ?? "").split(",").filter(isLang);
  } catch {
    memo = [];
  }
  return memo;
}

/**
 * The interface's language: the one chosen in Options, else the invite's, else the browser's when the game files
 * speak it (or nothing is known of them), else the files' own (a Polish copy of the game alone: Polish, not English
 * words around its Polish names), else English.
 */
export function lang(): Lang {
  const chosen = settings().language;
  if (chosen !== "auto") return chosen;
  let invite: string | null = null;
  try {
    invite = localStorage.getItem("app.testerLang");
  } catch {
    // none
  }
  if (isLang(invite)) return invite;
  const browser = (typeof navigator === "undefined" ? "" : navigator.language).slice(0, 2);
  const files = filesLangs();
  if (isLang(browser) && (!files.length || files.includes(browser))) return browser;
  return files[0] ?? (isLang(browser) ? browser : "en");
}

const fill = (s: string, args: unknown[]) => s.replace(/%(\d)/g, (m, i) => (Number(i) >= 1 && Number(i) <= args.length ? String(args[Number(i) - 1]) : m));

/** `en` in the interface's language, its %1, %2... filled with `args`. */
export function tr(en: string, ...args: unknown[]): string {
  const l = lang();
  return fill((l === "en" ? undefined : TABLES[l][en]) ?? en, args);
}

/** The game's own words for English texts in language `l` (ViewContext.ownWords): they replace the table's lines. */
export function ownWords(l: string, words: Record<string, string>) {
  if (l !== "pl" && l !== "de" && l !== "ru") return;
  TABLES[l] = { ...TABLES[l], ...words };
  reversed.delete(l);
}

/** `en` in language `l` (not the interface's): the chat's timeline lines in each language room. */
export function trIn(l: Lang, en: string, ...args: unknown[]): string {
  return fill((l === "en" ? undefined : TABLES[l][en]) ?? en, args);
}

/** The English text a line of the interface's language was made from (as `tr` found it), else the text itself: for lookups keyed by English names. */
export function untr(text: string): string {
  const l = lang();
  if (l === "en") return text;
  const table = TABLES[l];
  let rev = reversed.get(l);
  if (!rev) reversed.set(l, (rev = new Map(Object.entries(table).map(([en, t]) => [t, en]))));
  return rev.get(text) ?? text;
}
const reversed = new Map<Lang, Map<string, string>>();

/** A text drawn in language `from`, in the interface's language now (a text that isn't one of ours stays as it is). */
export function retranslate(text: string, from: Lang): string {
  if (from === "en") return tr(text);
  let rev = reversed.get(from);
  if (!rev) reversed.set(from, (rev = new Map(Object.entries(TABLES[from]).map(([en, t]) => [t, en]))));
  const english = rev.get(text);
  return english === undefined ? text : tr(english);
}

/** The owner's name as players see it (BRAND.owner; a game whose owner goes by another name in a language says so here). */
export const ownerName = () => BRAND.owner;

/** Called when the interface's language changes, with the one it was: what is on screen follows (windows open then too). */
export const languageChanged = new Set<(from: Lang) => void>();

/**
 * A text that changes with a count: `one` for 1, else `many` (English), %1 the count. The Polish line
 * (under the `many` key) gives three forms "1|2-4|5+" (as "jeden kolonista|%1 kolonistów|..."), German two
 * (the rule that picks one: languages.ts `plural`).
 */
export function trn(n: number, one: string, many: string, ...args: unknown[]): string {
  return trnIn(lang(), n, one, many, ...args);
}
/** `trn` in language `l` (not the interface's). */
export function trnIn(l: Lang, n: number, one: string, many: string, ...args: unknown[]): string {
  const line = l === "en" ? undefined : TABLES[l][many];
  if (!line) return fill(n === 1 ? one : many, [n, ...args]);
  const forms = line.split("|");
  const k = LANGUAGES[l].plural(n);
  return fill(forms[Math.min(k, forms.length - 1)], [n, ...args]);
}

/** The table for a language (the test reads them). */
export const table = (l: OtherLang) => TABLES[l];

/** An English text kept as it is here and put through `tr` where it's drawn (a button's title the probes look for by name). */
export const en = (text: string) => text;

/** `tr` of a text that may be missing (undefined stays undefined). */
export const maybeTr = (text: string | undefined) => (text === undefined ? undefined : tr(text));

/** A reason the rules give (English, null when there is none), in the interface's language: every window shows them through this. */
export const reason = (why: string | null | undefined): string | null => (why ? tr(why) : null);
