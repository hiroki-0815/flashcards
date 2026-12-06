import type { AppErrorCode } from '@/lib/errors';

/** Messages for AppError codes: every code must have one (enforced by `satisfies`). */
export const errors = {
  'card/term-empty': 'Enter a word or expression.',
  'card/example-missing-sentence': 'Each example needs a sentence, not only a translation.',
  'card/not-found': 'This card no longer exists.',
  'folder/not-found': 'This folder no longer exists.',
  'folder/name-empty': 'Enter a folder name.',
  'folder/name-too-long': 'Folder names can be up to 50 characters.',
  'folder/name-taken': 'A folder with this name already exists.',
  'folder/too-deep': 'Folders can only go 5 levels deep.',
  'goal/no-cards': 'This place has no cards yet. Add some, or pick another place.',
  'goal/deadline-past': 'Pick today or a later day.',
  'server/unreachable': "Can't reach the server. Check your connection and try again.",
  'server/signed-out': "Couldn't confirm this device with the server. Please try again.",
  'server/rate-limited': 'Too many requests. Please wait a while and try again.',
  'server/failed': 'Something went wrong on the server. Please try again.',
  'server/timeout': 'The server took too long to answer. Please try again.',
  'ai/failed': "AI couldn't fill in this card. Try other wording, or fill it in yourself.",
  'ai/unavailable': 'AI is busy right now. Please try again in a moment.',
} satisfies Record<AppErrorCode, string>;
