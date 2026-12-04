// Form state for creating or editing a card. Validation stays in cardService:
// this hook only collects input, calls `onSave`, and turns AppErrors into a message code.
import { useCallback, useEffect, useRef, useState } from 'react';

import { isAppError, type AppErrorCode } from '@/lib/errors';

import type { LearningLanguage } from '@/lib/languages';

import {
  applySuggestion,
  hasUnsavedChanges,
  newExampleDraft,
  toCardContentInput,
  toFormValues,
  type CardFormValues,
} from './cardFormValues';
import type { CardContentInput } from './cardService';
import type { CardSuggestion } from './cardSuggestion';

type TextField = 'term' | 'reading' | 'meaning' | 'nuance' | 'notes';

/** An AppError code, or 'unexpected' for anything else (e.g. a database failure). */
export type CardFormError = AppErrorCode | 'unexpected';

/** `initial`: the values to start from (default: an empty new card). Read once, on mount. */
export function useCardForm(onSave: (input: CardContentInput) => void, initial?: CardFormValues) {
  const [initialValues] = useState<CardFormValues>(() => initial ?? toFormValues());
  const [values, setValues] = useState<CardFormValues>(initialValues);
  const [error, setError] = useState<CardFormError | null>(null);
  // A ref, not state: two quick taps arrive before React re-renders.
  const saving = useRef(false);
  // The latest values, for callbacks that finish later (an AI answer arriving).
  const latest = useRef(values);
  useEffect(() => {
    latest.current = values;
  }, [values]);

  const setField = useCallback((field: TextField, value: string) => {
    setValues((v) => ({ ...v, [field]: value }));
  }, []);

  const setExample = useCallback((key: string, part: 'sentence' | 'translation', value: string) => {
    setValues((v) => ({
      ...v,
      examples: v.examples.map((e) => {
        if (e.key !== key) return e;
        // A new sentence makes its kana reading wrong: drop it (romaji then follows the text).
        return part === 'sentence' ? { ...e, sentence: value, reading: '' } : { ...e, [part]: value };
      }),
    }));
  }, []);

  const addExample = useCallback(() => {
    setValues((v) => ({ ...v, examples: [...v.examples, newExampleDraft()] }));
  }, []);

  const removeExample = useCallback((key: string) => {
    setValues((v) => ({ ...v, examples: v.examples.filter((e) => e.key !== key) }));
  }, []);

  /**
   * Fills empty fields from an AI suggestion for `forTerm`. Applied to the latest values, so
   * text typed while waiting is kept. `stale`: the word was changed meanwhile (nothing used).
   */
  const fillFrom = useCallback(
    (
      suggestion: CardSuggestion,
      language: LearningLanguage,
      forTerm: string,
    ): 'filled' | 'nothing-empty' | 'stale' => {
      const now = latest.current;
      if (now.term.trim() !== forTerm.trim()) return 'stale';
      if (!hasUnsavedChanges(now, applySuggestion(now, suggestion, language, forTerm))) {
        return 'nothing-empty';
      }
      setValues((v) => applySuggestion(v, suggestion, language, forTerm));
      return 'filled';
    },
    [],
  );

  /** Returns true when the card was saved. Ignores repeated taps while a save is done. */
  const submit = useCallback((): boolean => {
    if (saving.current) return false;
    saving.current = true;
    try {
      onSave(toCardContentInput(values));
      setError(null);
      return true; // stay locked: the screen closes after a successful save
    } catch (e) {
      saving.current = false;
      if (isAppError(e)) {
        setError(e.code);
      } else {
        console.error('Saving the card failed', e);
        setError('unexpected');
      }
      return false;
    }
  }, [onSave, values]);

  return {
    values,
    error,
    canSubmit: values.term.trim() !== '',
    isDirty: hasUnsavedChanges(initialValues, values),
    setField,
    setExample,
    addExample,
    removeExample,
    fillFrom,
    submit,
  };
}

export type CardForm = ReturnType<typeof useCardForm>;
