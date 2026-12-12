// M4.2 (approved 2026-12-11): offline, the coach reads only simply formatted values; no words or
// phrases are interpreted (that is the AI's job, online).
import { readOffline } from './offlineValues';

const TODAY = '2026-12-09';

describe('a daily time', () => {
  test('with a unit, in any width or language: 15分, 15 min, １５分', () => {
    for (const text of ['15分', '15 min', '15 minutes', '１５分', '15分間', '15分。'])
      expect(readOffline(text, 'plan', TODAY)).toEqual({ minutes: 15 });
  });
  test('a bare number only when the coach asked for a daily time', () => {
    expect(readOffline('20', 'minutes', TODAY)).toEqual({ minutes: 20 });
    expect(readOffline('20', 'plan', TODAY)).toBeNull();
    expect(readOffline('20', 'reminders', TODAY)).toBeNull();
  });
  test('out of range (0, over 240): not a value', () => {
    expect(readOffline('0分', 'plan', TODAY)).toBeNull();
    expect(readOffline('300 min', 'plan', TODAY)).toBeNull();
  });
});

describe('a deadline', () => {
  test('12/20, 12月20日 and 2026-12-20 are the same day', () => {
    for (const text of ['12/20', '12月20日', '2026-12-20', '2026/12/20'])
      expect(readOffline(text, 'plan', TODAY)).toEqual({ deadline: '2026-12-20' });
  });
  test('a month and day already past this year: next year', () => {
    expect(readOffline('1/15', 'deadline', TODAY)).toEqual({ deadline: '2027-01-15' });
  });
  test('not a real day, in the past, or more than a year ahead: not a value', () => {
    for (const text of ['2/30', '2026-12-01', '2028-01-01', '13/1'])
      expect(readOffline(text, 'deadline', TODAY)).toBeNull();
  });
});

describe('reminder times', () => {
  test('up to three, sorted, each once, only when reminders were asked', () => {
    expect(readOffline('21:00, 7:30', 'reminders', TODAY)).toEqual({
      reminders: ['07:30', '21:00'],
    });
    expect(readOffline('7:30、7:30', 'reminders', TODAY)).toEqual({ reminders: ['07:30'] });
    expect(readOffline('7:30', 'plan', TODAY)).toBeNull();
    expect(readOffline('7:00, 8:00, 9:00, 10:00', 'reminders', TODAY)).toBeNull();
    expect(readOffline('25:00', 'reminders', TODAY)).toBeNull();
  });
});

test('words are never interpreted offline (the AI reads them online)', () => {
  for (const text of [
    'おまかせ',
    '15分くらいかな',
    'by Friday',
    'no reminders',
    'なし',
    '来週の金曜',
    'I have less time',
    '短めで',
    'about 15 min',
  ])
    expect(readOffline(text, 'minutes', TODAY)).toBeNull();
});
