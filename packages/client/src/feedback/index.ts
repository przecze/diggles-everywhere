// Release build: no feedback notes.
export const localizeFeedback = () => {};
export function setupFeedback() {}
export const setFeedbackMeta = (fn: () => Record<string, unknown>): (() => Record<string, unknown>) => fn;
export const claimFKey = (..._args: unknown[]) => false;
/** No picture of the game for the co-op chat: the release has no store for pictures. */
export const snapshot = async (): Promise<string> => "";
