// Requirements: Task 2.4 (edit form starts from the card; "Discard changes?" only when
// something would actually change).
import {
  hasUnsavedChanges,
  newExampleDraft,
  toCardContentInput,
  toFormValues,
  type CardFormValues,
} from './cardFormValues';

const card = {
  term: '改札',
  reading: 'かいさつ',
  meaning: 'ticket gate',
  notes: null,
  examples: [{ sentence: '改札で待ってて。', translation: 'Wait at the gate.' }],
};

const edited = (values: CardFormValues, patch: Partial<CardFormValues>) => ({
  ...values,
  ...patch,
});

describe('toFormValues', () => {
  test('a new card starts empty, with one example row ready to fill', () => {
    const values = toFormValues();
    expect(values).toMatchObject({ term: '', reading: '', meaning: '', notes: '' });
    expect(values.examples).toHaveLength(1);
    expect(values.examples[0]).toMatchObject({ sentence: '', translation: '' });
  });

  test('editing starts from the card, with empty fields shown as empty text', () => {
    const values = toFormValues(card);
    expect(values).toMatchObject({
      term: '改札',
      reading: 'かいさつ',
      meaning: 'ticket gate',
      notes: '',
    });
    expect(values.examples.map(({ sentence, translation }) => ({ sentence, translation }))).toEqual(
      card.examples,
    );
  });

  test('a card without examples still gets one empty example row', () => {
    expect(toFormValues({ ...card, examples: [] }).examples).toHaveLength(1);
  });

  test('every example row has its own key, also for identical sentences', () => {
    const same = { sentence: '駅', translation: '' };
    const keys = toFormValues({ ...card, examples: [same, same, same] }).examples.map((e) => e.key);
    expect(new Set(keys).size).toBe(3);
  });
});

describe('toCardContentInput', () => {
  test('sends only the fields the form shows, so hidden fields (e.g. nuance) are not cleared', () => {
    expect(Object.keys(toCardContentInput(toFormValues(card))).sort()).toEqual(
      ['examples', 'meaning', 'notes', 'reading', 'term'].sort(),
    );
  });
});

describe('hasUnsavedChanges', () => {
  test('an untouched new form or edit form has no changes', () => {
    const empty = toFormValues();
    expect(hasUnsavedChanges(empty, empty)).toBe(false);
    const fromCard = toFormValues(card);
    expect(hasUnsavedChanges(fromCard, toFormValues(card))).toBe(false);
  });

  test('typing in any field is a change', () => {
    const start = toFormValues();
    expect(hasUnsavedChanges(start, edited(start, { term: '駅' }))).toBe(true);
    expect(hasUnsavedChanges(start, edited(start, { notes: 'x' }))).toBe(true);
  });

  test('editing an example is a change', () => {
    const start = toFormValues(card);
    const examples = [{ ...start.examples[0], translation: 'Wait for me at the gate.' }];
    expect(hasUnsavedChanges(start, edited(start, { examples }))).toBe(true);
  });

  test('removing a filled example is a change', () => {
    const start = toFormValues(card);
    expect(hasUnsavedChanges(start, edited(start, { examples: [] }))).toBe(true);
  });

  test('typing and then deleting it again is not a change', () => {
    const start = toFormValues(card);
    expect(hasUnsavedChanges(start, edited(start, { meaning: 'ticket gate' }))).toBe(false);
  });

  test('only adding spaces or empty example rows is not a change (nothing different would be saved)', () => {
    const start = toFormValues(card);
    expect(hasUnsavedChanges(start, edited(start, { term: ' 改札　', notes: '  ' }))).toBe(false);
    const examples = [...start.examples, newExampleDraft(), newExampleDraft(' ', '')];
    expect(hasUnsavedChanges(start, edited(start, { examples }))).toBe(false);
  });
});
