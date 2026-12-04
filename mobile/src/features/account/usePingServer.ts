import { useCallback } from 'react';

import { supabase } from '@/lib/supabase';

import { callFunction } from './callFunction';

/** What the `ping` function answers (docs/api/ping.md). */
export type PingResult = { ok: true; anonymous: boolean; geminiConfigured: boolean };

/** Checks the server connection (Settings, development only). Throws AppError. */
export function usePingServer() {
  return useCallback(() => callFunction<PingResult>(supabase, 'ping'), []);
}
