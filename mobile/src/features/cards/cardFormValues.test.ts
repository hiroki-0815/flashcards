// Requirements: Task 2.4 (edit form starts from the card; "Discard changes?" only when
// something would actually change), Task 7.2 (AI fills only empty fields).
import {
  applySuggestion,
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
  nuance: 'At train stations.',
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
      nuance: 'At train stations.',
      notes: '',
    });
    expect(values.examples.map(({ sentence, translation }) => ({ sentence, translation }))).toEqual(
      card.examples,
    );
  });

  test('editing starts with each example\'s kana reading, so romaji survives a save', () => {
    const withReading = {
      ...card,
      examples: [{ sentence: '改札で。', translation: 'At the gate.', reading: 'かいさつで。' }],
    };
    expect(toCardContentInput(toFormValues(withReading)).examples).toEqual(withReading.examples);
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
  test('saving an untouched edit form keeps every field, nuance included', () => {
    const input = toCardContentInput(toFormValues(card));
    expect(input).toMatchObject({
      term: '改札',
      reading: 'かいさつ',
      meaning: 'ticket gate',
      nuance: 'At train stations.',
      examples: card.examples,
    });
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

describe('applySuggestion', () => {
  const suggestion = {
    reading: 'かいさつ',
    meaning: 'ticket gate',
    examples: [
      { sentence: '改札で待つ。', translation: 'Wait at the gate.' },
      { sentence: '改札を出る。', translation: 'Leave through the gate.' },
    ],
    nuance: 'At train stations.',
  };
  const typed = (patch: Partial<CardFormValues>) => ({ ...toFormValues(), ...patch });
  const pairs = (values: CardFormValues) =>
    values.examples.map(({ sentence, translation }) => ({ sentence, translation }));

  test('suggested examples bring their kana reading along', () => {
    const values = applySuggestion(
      typed({ term: '改札' }),
      { ...suggestion, examples: [{ sentence: '改札で待つ。', translation: 'Wait.', reading: 'かいさつでまつ。' }] },
      'ja',
      '改札',
    );
    expect(values.examples[0]).toMatchObject({ sentence: '改札で待つ。', reading: 'かいさつでまつ。' });
  });

  test('a form with only the word gets reading, meaning, examples and nuance', () => {
    const values = applySuggestion(typed({ term: '改札' }), suggestion, 'ja', '改札');
    expect(values).toMatchObject({
      term: '改札',
      reading: 'かいさつ',
      meaning: 'ticket gate',
      nuance: 'At train stations.',
    });
    expect(pairs(values)).toEqual(suggestion.examples);
  });

  test('text the learner typed is never replaced', () => {
    const mine = typed({
      term: '改札',
      reading: 'かいさつぐち',
      meaning: 'gate',
      nuance: 'my note',
      examples: [newExampleDraft('改札で会おう。', '')],
    });
    const values = applySuggestion(mine, suggestion, 'ja', '改札');
    expect(values).toMatchObject({ reading: 'かいさつぐち', meaning: 'gate', nuance: 'my note' });
    expect(pairs(values)).toEqual([{ sentence: '改札で会おう。', translation: '' }]);
  });

  test('a field holding only spaces counts as empty and is filled', () => {
    const values = applySuggestion(typed({ term: '改札', meaning: '  ' }), suggestion, 'ja', '改札');
    expect(values.meaning).toBe('ticket gate');
  });

  test('empty example rows are replaced by the suggested examples', () => {
    const blankRows = typed({ term: '改札', examples: [newExampleDraft(), newExampleDraft(' ')] });
    expect(pairs(applySuggestion(blankRows, suggestion, 'ja', '改札'))).toEqual(suggestion.examples);
  });

  test('a kana-only Japanese word gets no reading (it is its own reading)', () => {
    const values = applySuggestion(
      typed({ term: 'カメラ' }),
      { ...suggestion, reading: 'かめら' },
      'ja',
      'カメラ',
    );
    expect(values.reading).toBe('');
    expect(values.meaning).toBe('ticket gate');
  });

  test('an English word never gets a reading', () => {
    const values = applySuggestion(
      typed({ term: 'ticket gate' }),
      { ...suggestion, reading: 'ちけっと' },
      'en',
      'ticket gate',
    );
    expect(values.reading).toBe('');
  });

  test('no nuance or reading in the suggestion leaves those fields empty', () => {
    const values = applySuggestion(
      typed({ term: '改札' }),
      { ...suggestion, reading: null, nuance: null },
      'ja',
      '改札',
    );
    expect(values).toMatchObject({ reading: '', nuance: '' });
  });

  test('an answer for an earlier word is ignored once the word was changed', () => {
    const now = typed({ term: '改札口' });
    expect(applySuggestion(now, suggestion, 'ja', '改札')).toBe(now);
  });

  test('spaces around the word do not make the answer count as for another word', () => {
    expect(applySuggestion(typed({ term: ' 改札 ' }), suggestion, 'ja', '改札').meaning).toBe(
      'ticket gate',
    );
  });

  test('the word and notes are never touched', () => {
    const values = applySuggestion(typed({ term: '改札', notes: 'seen at Shibuya' }), suggestion, 'ja', '改札');
    expect(values).toMatchObject({ term: '改札', notes: 'seen at Shibuya' });
  });
});
