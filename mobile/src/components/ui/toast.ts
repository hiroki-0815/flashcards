// A tiny app-wide toast: one short message at a time, hidden automatically.
// Plain store (no React) so any hook or screen can call showToast().

export const TOAST_DURATION_MS = 2000;

type Listener = () => void;

let message: string | null = null;
let hideTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<Listener>();

const notify = () => listeners.forEach((listener) => listener());

/** Shows `text`, replacing any current toast, and hides it after TOAST_DURATION_MS. */
export function showToast(text: string) {
  clearTimeout(hideTimer);
  message = text;
  notify();
  hideTimer = setTimeout(() => {
    message = null;
    notify();
  }, TOAST_DURATION_MS);
}

export function subscribeToast(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getToastMessage = () => message;
