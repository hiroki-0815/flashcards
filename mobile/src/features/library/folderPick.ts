// Lets a screen ask "which folder?" and get the answer back from the picker screen
// (/folder/pick), which is a separate route. One request at a time.

/** The user's choice: a folder id, null for the Inbox, or undefined if they cancelled. */
export type FolderPickResult = string | null | undefined;

let pending: ((result: FolderPickResult) => void) | null = null;

/** Starts a request; resolves when the picker answers or closes. A newer request cancels an older one. */
export function requestFolderPick(): Promise<FolderPickResult> {
  pending?.(undefined);
  return new Promise((resolve) => {
    pending = resolve;
  });
}

/** Called by the picker. Answering twice, or with no request open, does nothing. */
export function answerFolderPick(result: FolderPickResult) {
  const resolve = pending;
  pending = null;
  resolve?.(result);
}
