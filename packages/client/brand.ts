// The game's name and address, in one place for the page server and the page itself.
export const BRAND = {
  /** Shown in titles. */
  name: "Diggles Everywhere",
  /** Where this server is reached (PUBLIC_URL). */
  url: (typeof process !== "undefined" && process.env?.PUBLIC_URL) || "http://localhost:8080",
  /** Whose server this is. */
  owner: "the owner",
  contact: "",
  /** The release has no chat and no Feedback: their switches stay out of the settings window. */
  without: ["Chat", "Feedback"] as string[],
};
