// Pure helpers for the card form: building values (empty or from a card), converting them for
// the service, and detecting unsaved changes. No React.
import type { CardContentInput } from './cardService';
import type { Card } from './cardRepository';

export type ExampleDraft = { key: string; ja: string; en: string };

export type CardFormValues = {
  term: string;
  reading: string;
  meaning: string;
  notes: string;
  examples: ExampleDraft[];
};

// Keys only need to be unique within the app session, for React's list rendering.
let exampleKeySeq = 0;
export const newExampleDraft = (ja = '', en = ''): ExampleDraft => ({
  key: `example-${++exampleKeySeq}`,
  ja,
  en,
});

type CardContent = Pick<Card, 'term' | 'reading' | 'meaning' | 'notes' | 'examples'>;

/** Form values for a new card (no argument) or for editing an existing one. Always has an example row. */
export function toFormValues(card?: CardContent): CardFormValues {
  const examples = (card?.examples ?? []).map((e) => newExampleDraft(e.ja, e.en));
  return {
    term: card?.term ?? '',
    reading: card?.reading ?? '',
    meaning: card?.meaning ?? '',
    notes: card?.notes ?? '',
    examples: examples.length > 0 ? examples : [newExampleDraft()],
  };
}

/** Only the fields the form shows; other card fields (e.g. nuance) are left untouched on edit. */
export function toCardContentInput(values: CardFormValues): CardContentInput {
  return {
    term: values.term,
    reading: values.reading,
    meaning: values.meaning,
    notes: values.notes,
    examples: values.examples.map(({ ja, en }) => ({ ja, en })),
  };
}

/** What would actually be saved: trimmed text, without empty example rows. */
function comparable(values: CardFormValues) {
  return {
    term: values.term.trim(),
    reading: values.reading.trim(),
    meaning: values.meaning.trim(),
    notes: values.notes.trim(),
    examples: values.examples
      .map((e) => ({ ja: e.ja.trim(), en: e.en.trim() }))
      .filter((e) => e.ja !== '' || e.en !== ''),
  };
}

/** True when saving `current` would change something compared with `initial`. */
export function hasUnsavedChanges(initial: CardFormValues, current: CardFormValues): boolean {
  return JSON.stringify(comparable(initial)) !== JSON.stringify(comparable(current));
}
