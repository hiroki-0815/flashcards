/**
 * Expected failures the user can cause or fix (validation, missing records).
 * Screens show a translated message for `code`; never show `message` to users.
 */
export type AppErrorCode =
  | 'card/term-empty'
  | 'card/example-missing-sentence'
  | 'card/not-found'
  | 'folder/not-found'
  | 'folder/name-empty'
  | 'folder/name-too-long'
  | 'folder/name-taken'
  | 'folder/too-deep'
  | 'goal/no-cards'
  | 'goal/deadline-past'
  // Calling the server (Edge Functions).
  | 'server/unreachable'
  | 'server/signed-out'
  | 'server/rate-limited'
  | 'server/failed'
  /** The server did not answer in time (the app stopped waiting). */
  | 'server/timeout'
  // AI suggestions (generate-card).
  | 'ai/failed'
  | 'ai/unavailable';

export class AppError extends Error {
  constructor(
    public readonly code: AppErrorCode,
    message: string = code,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const isAppError = (error: unknown, code?: AppErrorCode): error is AppError =>
  error instanceof AppError && (code === undefined || error.code === code);
