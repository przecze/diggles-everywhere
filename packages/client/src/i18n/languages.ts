// The languages the platform speaks, in one place: each one's name, its plural rule, and where each kind of text the
// player reads comes from in it. A kind a language has no source for is drawn in English. Every module that puts
// text of a kind on screen asks `has(lang, kind)` here (never `l === "pl" || l === "de"`), so a language gains a
// kind by adding its data and its line here. A game adds its own kinds (its units' names, its texts) to KINDS.
// Tiny on purpose: the game server's worker imports it too.

/** The kinds of text on screen, by where they come from. */
export const KINDS = {
  interface: "Our own interface texts: menus, toasts, ☰ views, options (pl.ts, de.ts... keyed by the English; tr / trn)",
  welcome: "The welcome tour (welcome.ts TOURS)",
  feedback: "The Feedback box's words (feedback/text.ts)",
} as const;
export type Kind = keyof typeof KINDS;

export interface Language {
  name: string;
  /** Which form of a counted text (trn) a count takes: 0 one, 1 few, 2 many (two forms: 0 and 1). */
  plural: (n: number) => number;
  /** The kinds it has, with where the words come from. */
  sources: Partial<Record<Kind, string>>;
}

const slavic = (one: (n: number) => boolean) => (n: number) => {
  const a = Math.abs(n);
  if (one(a)) return 0;
  return a % 10 >= 2 && a % 10 <= 4 && (a % 100 < 12 || a % 100 > 14) ? 1 : 2;
};
const ours = "machine-translated";

// A language more: its line here, its table (a copy of pl.ts's keys) in index.ts, and in test/i18n.test.ts.
export const LANGUAGES = {
  en: { name: "English", plural: (n: number) => (Math.abs(n) === 1 ? 0 : 1), sources: {} },
  pl: { name: "Polski", plural: slavic((a) => a === 1), sources: { interface: ours, welcome: ours, feedback: ours } },
  de: { name: "Deutsch", plural: (n: number) => (Math.abs(n) === 1 ? 0 : 1), sources: { interface: ours, welcome: ours, feedback: ours } },
  ru: { name: "Русский", plural: slavic((a) => a % 10 === 1 && a % 100 !== 11), sources: { interface: ours, welcome: ours, feedback: ours } },
} satisfies Record<string, Language>;

export type Lang = keyof typeof LANGUAGES;
export type OtherLang = Exclude<Lang, "en">;
/** The languages offered, English first: [code, own name]. */
export const LANGS = Object.entries(LANGUAGES).map(([code, l]) => [code, l.name]) as [Lang, string][];
export const isLang = (l: unknown): l is Lang => typeof l === "string" && l in LANGUAGES;

/** Language `l` has its own words for this kind of text (else they are drawn in English). */
export function has(l: string, kind: Kind): l is OtherLang {
  return isLang(l) && !!(LANGUAGES[l].sources as Partial<Record<Kind, string>>)[kind];
}
