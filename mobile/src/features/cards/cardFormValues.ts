// Pure helpers for the card form: building values (empty or from a card), converting them for
// the service, and detecting unsaved changes. No React.
import { LANGUAGE_PROFILES, type LearningLanguage } from '@/lib/languages';

import type { CardSuggestion } from './cardSuggestion';
import type { CardContentInput } from './cardService';
import type { Card } from './cardRepository';

/** `reading`: the sentence in kana (from AI), cleared when the sentence is edited. */
export type ExampleDraft = { key: string; sentence: string; translation: string; reading: string };

export type CardFormValues = {
  term: string;
  reading: string;
  meaning: string;
  nuance: string;
  notes: string;
  examples: ExampleDraft[];
};

// Keys only need to be unique within the app session, for React's list rendering.
let exampleKeySeq = 0;
export const newExampleDraft = (sentence = '', translation = '', reading = ''): ExampleDraft => ({
  key: `example-${++exampleKeySeq}`,
  sentence,
  translation,
  reading,
});

type CardContent = Pick<Card, 'term' | 'reading' | 'meaning' | 'nuance' | 'notes' | 'examples'>;

/** Form values for a new card (no argument) or for editing an existing one. Always has an example row. */
export function toFormValues(card?: CardContent): CardFormValues {
  const examples = (card?.examples ?? []).map((e) =>
    newExampleDraft(e.sentence, e.translation, e.reading ?? ''),
  );
  return {
    term: card?.term ?? '',
    reading: card?.reading ?? '',
    meaning: card?.meaning ?? '',
    nuance: card?.nuance ?? '',
    notes: card?.notes ?? '',
    examples: examples.length > 0 ? examples : [newExampleDraft()],
  };
}

/** Only the fields the form shows; other card fields are left untouched on edit. */
export function toCardContentInput(values: CardFormValues): CardContentInput {
  return {
    term: values.term,
    reading: values.reading,
    meaning: values.meaning,
    nuance: values.nuance,
    notes: values.notes,
    examples: values.examples.map(({ sentence, translation, reading }) => ({
      sentence,
      translation,
      reading,
    })),
  };
}

/** What would actually be saved: trimmed text, without empty example rows. */
function comparable(values: CardFormValues) {
  return {
    term: values.term.trim(),
    reading: values.reading.trim(),
    meaning: values.meaning.trim(),
    nuance: values.nuance.trim(),
    notes: values.notes.trim(),
    examples: values.examples
      .map((e) => ({
        sentence: e.sentence.trim(),
        translation: e.translation.trim(),
        reading: e.reading.trim(),
      }))
      .filter((e) => e.sentence !== '' || e.translation !== ''),
  };
}

/** True when saving `current` would change something compared with `initial`. */
export function hasUnsavedChanges(initial: CardFormValues, current: CardFormValues): boolean {
  return JSON.stringify(comparable(initial)) !== JSON.stringify(comparable(current));
}

const isBlank = (text: string) => text.trim() === '';

/**
 * Puts an AI suggestion into the form (Task 7.2). It only fills empty fields: anything the
 * learner typed stays. Examples are filled only while no example row has text. A Japanese
 * reading is used only when the word needs one (e.g. has kanji). Returns `values` itself
 * (unchanged) when `forTerm` is no longer the word in the form, so a late answer for an
 * earlier word is dropped.
 */
export function applySuggestion(
  values: CardFormValues,
  suggestion: CardSuggestion,
  language: LearningLanguage,
  forTerm: string,
): CardFormValues {
  if (values.term.trim() !== forTerm.trim()) return values;
  const { reading } = LANGUAGE_PROFILES[language];
  const noExamples = values.examples.every((e) => isBlank(e.sentence) && isBlank(e.translation));
  return {
    ...values,
    reading:
      isBlank(values.reading) && reading?.openFor(values.term) && suggestion.reading
        ? suggestion.reading
        : values.reading,
    meaning: isBlank(values.meaning) ? suggestion.meaning : values.meaning,
    nuance: isBlank(values.nuance) && suggestion.nuance ? suggestion.nuance : values.nuance,
    examples:
      noExamples && suggestion.examples.length > 0
        ? suggestion.examples.map((e) => newExampleDraft(e.sentence, e.translation, e.reading ?? ''))
        : values.examples,
  };
}
