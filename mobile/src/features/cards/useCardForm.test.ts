// Requirements: Task 2.2 (new-card form; new cards go to the Inbox) and the card rules in
// cardService. Runs the real hook against the real service and a real SQLite database.
import type { DatabaseSync } from 'node:sqlite';

import { act, renderHook } from '@testing-library/react-native';

import type { Db } from '@/db/types';
import { createTestDrizzle } from '@/db/testDb';

import { createCard, listCards } from './cardService';
import { newExampleDraft } from './cardFormValues';
import { useCardForm } from './useCardForm';

let db: Db;
let sqlite: DatabaseSync;

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
});

const cardCount = () =>
  (sqlite.prepare('SELECT count(*) AS n FROM cards').get() as { n: number }).n;

async function renderForm() {
  const save = (input: Parameters<typeof createCard>[1]) => {
    createCard(db, input);
  };
  const { result } = await renderHook(() => useCardForm(save));
  return result;
}

describe('useCardForm', () => {
  test('saving is not possible until a word is entered (spaces, incl. full-width, do not count)', async () => {
    const form = await renderForm();
    expect(form.current.canSubmit).toBe(false);
    await act(() => form.current.setField('term', ' 　 '));
    expect(form.current.canSubmit).toBe(false);
    await act(() => form.current.setField('term', '改札'));
    expect(form.current.canSubmit).toBe(true);
  });

  test('a card with only a word is saved to the Inbox, without an empty example', async () => {
    const form = await renderForm();
    await act(() => form.current.setField('term', '改札'));
    let saved = false;
    await act(() => {
      saved = form.current.submit();
    });
    expect(saved).toBe(true);
    const [card] = listCards(db, null);
    expect(card).toMatchObject({ term: '改札', folderId: null, examples: [], reading: null });
  });

  test('every filled field is saved', async () => {
    const form = await renderForm();
    await act(() => {
      form.current.setField('term', '乗り換え');
      form.current.setField('reading', 'のりかえ');
      form.current.setField('meaning', 'transfer');
      form.current.setField('notes', 'Heard at Shinjuku');
    });
    const firstKey = form.current.values.examples[0].key;
    await act(() => form.current.setExample(firstKey, 'sentence', '次で乗り換えます。'));
    await act(() => form.current.addExample());
    const secondKey = form.current.values.examples[1].key;
    await act(() => {
      form.current.setExample(secondKey, 'sentence', '乗り換えは3分です。');
      form.current.setExample(secondKey, 'translation', 'The transfer is 3 minutes.');
    });
    await act(() => {
      form.current.submit();
    });
    expect(listCards(db, null)[0]).toMatchObject({
      term: '乗り換え',
      reading: 'のりかえ',
      meaning: 'transfer',
      notes: 'Heard at Shinjuku',
      examples: [
        { sentence: '次で乗り換えます。', translation: '' },
        { sentence: '乗り換えは3分です。', translation: 'The transfer is 3 minutes.' },
      ],
    });
  });

  test('editing an example sentence drops its kana reading; editing the translation keeps it', async () => {
    const { result } = await renderHook(() =>
      useCardForm(() => {}, {
        term: '改札',
        reading: '',
        meaning: '',
        nuance: '',
        notes: '',
        examples: [
          newExampleDraft('改札で待つ。', 'Wait.', 'かいさつでまつ。'),
          newExampleDraft('改札を出る。', 'Leave.', 'かいさつをでる。'),
        ],
      }),
    );
    const [first, second] = result.current.values.examples;
    await act(() => result.current.setExample(first.key, 'translation', 'Wait here.'));
    await act(() => result.current.setExample(second.key, 'sentence', '改札を通る。'));
    expect(result.current.values.examples.map((e) => e.reading)).toEqual(['かいさつでまつ。', '']);
  });

  test('removing an example keeps the text of the others', async () => {
    const form = await renderForm();
    await act(() => form.current.addExample());
    await act(() => form.current.addExample());
    const [a, b, c] = form.current.values.examples.map((e) => e.key);
    await act(() => {
      form.current.setExample(a, 'sentence', 'A');
      form.current.setExample(b, 'sentence', 'B');
      form.current.setExample(c, 'sentence', 'C');
    });
    await act(() => form.current.removeExample(b));
    expect(form.current.values.examples.map((e) => e.sentence)).toEqual(['A', 'C']);
  });

  test('an example with only a translation shows an error, saves nothing and keeps the input', async () => {
    const form = await renderForm();
    const key = form.current.values.examples[0].key;
    await act(() => {
      form.current.setField('term', '改札');
      form.current.setExample(key, 'translation', 'Ticket gate');
    });
    let saved = true;
    await act(() => {
      saved = form.current.submit();
    });
    expect(saved).toBe(false);
    expect(form.current.error).toBe('card/example-missing-sentence');
    expect(cardCount()).toBe(0);
    expect(form.current.values.term).toBe('改札');
    expect(form.current.values.examples[0].translation).toBe('Ticket gate');
  });

  test('after fixing an error, saving works and the error disappears', async () => {
    const form = await renderForm();
    const key = form.current.values.examples[0].key;
    await act(() => {
      form.current.setField('term', '改札');
      form.current.setExample(key, 'translation', 'Ticket gate');
    });
    await act(() => {
      form.current.submit();
    });
    await act(() => form.current.setExample(key, 'sentence', '改札で待ってて。'));
    await act(() => {
      form.current.submit();
    });
    expect(form.current.error).toBeNull();
    expect(cardCount()).toBe(1);
  });

  test('tapping Save twice quickly saves the card only once', async () => {
    const form = await renderForm();
    await act(() => form.current.setField('term', '改札'));
    await act(() => {
      form.current.submit();
      form.current.submit();
    });
    expect(cardCount()).toBe(1);
  });

  test('a database failure shows a general error, keeps the input and allows retrying', async () => {
    const form = await renderForm();
    await act(() => form.current.setField('term', '改札'));
    sqlite.exec(
      `CREATE TRIGGER fail BEFORE INSERT ON cards BEGIN SELECT RAISE(ABORT, 'disk full'); END;`,
    );
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    await act(() => {
      form.current.submit();
    });
    consoleError.mockRestore();
    expect(form.current.error).toBe('unexpected');
    expect(form.current.values.term).toBe('改札');

    sqlite.exec('DROP TRIGGER fail');
    await act(() => {
      form.current.submit();
    });
    expect(cardCount()).toBe(1);
  });
});
