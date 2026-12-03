// Form state for creating or editing a card. Validation stays in cardService:
// this hook only collects input, calls `onSave`, and turns AppErrors into a message code.
import { useCallback, useRef, useState } from 'react';

import { isAppError, type AppErrorCode } from '@/lib/errors';

import {
  hasUnsavedChanges,
  newExampleDraft,
  toCardContentInput,
  toFormValues,
  type CardFormValues,
} from './cardFormValues';
import type { CardContentInput } from './cardService';

type TextField = 'term' | 'reading' | 'meaning' | 'notes';

/** An AppError code, or 'unexpected' for anything else (e.g. a database failure). */
export type CardFormError = AppErrorCode | 'unexpected';

/** `initial`: the values to start from (default: an empty new card). Read once, on mount. */
export function useCardForm(onSave: (input: CardContentInput) => void, initial?: CardFormValues) {
  const [initialValues] = useState<CardFormValues>(() => initial ?? toFormValues());
  const [values, setValues] = useState<CardFormValues>(initialValues);
  const [error, setError] = useState<CardFormError | null>(null);
  // A ref, not state: two quick taps arrive before React re-renders.
  const saving = useRef(false);

  const setField = useCallback((field: TextField, value: string) => {
    setValues((v) => ({ ...v, [field]: value }));
  }, []);

  const setExample = useCallback((key: string, part: 'sentence' | 'translation', value: string) => {
    setValues((v) => ({
      ...v,
      examples: v.examples.map((e) => (e.key === key ? { ...e, [part]: value } : e)),
    }));
  }, []);

  const addExample = useCallback(() => {
    setValues((v) => ({ ...v, examples: [...v.examples, newExampleDraft()] }));
  }, []);

  const removeExample = useCallback((key: string) => {
    setValues((v) => ({ ...v, examples: v.examples.filter((e) => e.key !== key) }));
  }, []);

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
    submit,
  };
}

export type CardForm = ReturnType<typeof useCardForm>;
