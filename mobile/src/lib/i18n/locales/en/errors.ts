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
} satisfies Record<AppErrorCode, string>;
