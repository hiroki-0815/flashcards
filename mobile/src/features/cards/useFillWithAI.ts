// "Fill with AI" in the card form (Task 7.2): asks the server for a suggestion and fills the
// empty fields. Failures become a message under the button; the form keeps working by hand.
import { useCallback, useRef, useState } from 'react';

import { isAppError, type AppErrorCode } from '@/lib/errors';
import type { LearningLanguage } from '@/lib/languages';
import { supabase } from '@/lib/supabase';

import { requestCardSuggestion } from './cardSuggestion';
import type { CardForm } from './useCardForm';

/** What to show under the button after a try. */
export type FillResult = { error: AppErrorCode } | { nothingFilled: true } | null;

export function useFillWithAI(form: CardForm, language: LearningLanguage) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<FillResult>(null);
  // A ref, not state: a second tap can arrive before React re-renders.
  const busy = useRef(false);
  const { values, fillFrom } = form;

  const fill = useCallback(async () => {
    const term = values.term.trim();
    if (!term || busy.current) return;
    busy.current = true;
    setLoading(true);
    setResult(null);
    try {
      const suggestion = await requestCardSuggestion(supabase, {
        term,
        language,
        reading: values.reading,
      });
      if (fillFrom(suggestion, language, term) === 'nothing-empty') {
        setResult({ nothingFilled: true });
      }
    } catch (e) {
      if (!isAppError(e)) console.error('Fill with AI failed', e);
      setResult({ error: isAppError(e) ? e.code : 'server/failed' });
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [values.term, values.reading, language, fillFrom]);

  return { fill, loading, result, canFill: values.term.trim() !== '' && !loading };
}
