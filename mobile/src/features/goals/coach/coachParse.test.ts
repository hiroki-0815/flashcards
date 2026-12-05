// Study Coach C1: simple typed answers are read on the phone (no AI call). Requirement: only
// what is clear is taken; anything unclear returns null (the AI reads it later). Japanese and
// English, full-width and half-width.
import type { GoalPlaceInput } from './coachPlaces';
import { normalize, parseAnswer } from './coachParse';

const TODAY = '2026-12-05';
const places: GoalPlaceInput[] = [
  { id: 'library', name: 'All cards', cards: 100 },
  { id: 'inbox', name: 'Inbox', cards: 4 },
  { id: 't', name: 'Travel', cards: 70 },
  { id: 's', name: 'Travel / 駅', cards: 30 },
  { id: 'f', name: 'Travel / Food', cards: 40 },
  { id: 'wf', name: 'Work / Food', cards: 10 },
];
const parse = (slot: Parameters<typeof parseAnswer>[0], text: string) =>
  parseAnswer(slot, text, { places, today: TODAY });

test('normalize: full-width to half-width, case, spaces and end punctuation', () => {
  expect(normalize('  ＴＲＡＶＥＬ　／　駅。 ')).toBe('travel / 駅');
  expect(normalize('１５分！')).toBe('15分');
});

describe('places', () => {
  test('a folder by its own name or full path; case and width do not matter', () => {
    expect(parse('places', '駅')).toEqual({ placeIds: ['s'] });
    expect(parse('places', 'travel / food')).toEqual({ placeIds: ['f'] });
    expect(parse('places', 'ＩＮＢＯＸ')).toEqual({ placeIds: ['inbox'] });
  });

  test("several, each once, in the list's order", () => {
    expect(parse('places', 'travel / food、駅, 駅')).toEqual({ placeIds: ['s', 'f'] });
    expect(parse('places', 'inbox and 駅')).toEqual({ placeIds: ['inbox', 's'] });
  });

  test('"all" in either language means all cards, alone', () => {
    for (const text of ['all', 'All cards', '全部', 'すべて', 'everything']) {
      expect(parse('places', text)).toEqual({ placeIds: ['library'] });
    }
    expect(parse('places', '駅, all cards')).toEqual({ placeIds: ['library'] });
  });

  test('an ambiguous name, an unknown one, or a sentence is left to the AI', () => {
    expect(parse('places', 'food')).toBeNull(); // Travel / Food and Work / Food
    expect(parse('places', '駅, cooking')).toBeNull();
    expect(parse('places', 'the station words please')).toBeNull();
    expect(parse('places', '   ')).toBeNull();
  });
});

describe('deadline', () => {
  test('ISO and slashed dates, and Japanese dates', () => {
    expect(parse('deadline', '2026-12-20')).toEqual({ deadline: '2026-12-20' });
    expect(parse('deadline', '2027/1/5')).toEqual({ deadline: '2027-01-05' });
    expect(parse('deadline', '2027年1月5日')).toEqual({ deadline: '2027-01-05' });
  });

  test('a month and day: this year, or next year once passed', () => {
    expect(parse('deadline', '12/20')).toEqual({ deadline: '2026-12-20' });
    expect(parse('deadline', '12月20日')).toEqual({ deadline: '2026-12-20' });
    expect(parse('deadline', '１２／５')).toEqual({ deadline: '2026-12-05' });
    expect(parse('deadline', '1/10')).toEqual({ deadline: '2027-01-10' });
    expect(parse('deadline', '12/4')).toEqual({ deadline: '2027-12-04' });
  });

  test('today and tomorrow', () => {
    expect(parse('deadline', 'Today')).toEqual({ deadline: TODAY });
    expect(parse('deadline', '明日')).toEqual({ deadline: '2026-12-06' });
  });

  test('not a real date, in the past, or over a year ahead: not taken', () => {
    for (const text of ['2027-02-30', '13/1', '2026-12-04', '2027-12-06', '2/30']) {
      expect(parse('deadline', text)).toBeNull();
    }
    expect(parse('deadline', '2027-12-05')).toEqual({ deadline: '2027-12-05' });
  });

  test('relative words are left to the AI', () => {
    expect(parse('deadline', 'Friday')).toBeNull();
    expect(parse('deadline', 'in two weeks')).toBeNull();
    expect(parse('deadline', '来週の金曜')).toBeNull();
  });
});

describe('minutes', () => {
  test('a number, with or without a unit, full-width too', () => {
    expect(parse('minutes', '15')).toEqual({ minutes: 15 });
    expect(parse('minutes', '15 min')).toEqual({ minutes: 15 });
    expect(parse('minutes', '20 minutes a day')).toEqual({ minutes: 20 });
    expect(parse('minutes', '１５分')).toEqual({ minutes: 15 });
  });

  test('hours, up to 4', () => {
    expect(parse('minutes', '1時間')).toEqual({ minutes: 60 });
    expect(parse('minutes', '2 hours')).toEqual({ minutes: 120 });
    expect(parse('minutes', '4h')).toEqual({ minutes: 240 });
    expect(parse('minutes', '5 hours')).toBeNull();
  });

  test('1–240 only', () => {
    expect(parse('minutes', '0')).toBeNull();
    expect(parse('minutes', '1')).toEqual({ minutes: 1 });
    expect(parse('minutes', '240')).toEqual({ minutes: 240 });
    expect(parse('minutes', '241')).toBeNull();
  });

  test('"no limit" means no limit; "none" is unclear (it could mean no time)', () => {
    expect(parse('minutes', 'No limit')).toEqual({ minutes: null });
    expect(parse('minutes', '制限なし')).toEqual({ minutes: null });
    expect(parse('minutes', 'none')).toBeNull();
    expect(parse('minutes', 'about 10 on weekdays')).toBeNull();
  });
});

describe('reminders', () => {
  test('times, sorted, each once', () => {
    expect(parse('reminders', '21:00, 7:30')).toEqual({ reminderTimes: ['07:30', '21:00'] });
    expect(parse('reminders', '7:30 and 7:30')).toEqual({ reminderTimes: ['07:30'] });
    expect(parse('reminders', '７：３０')).toEqual({ reminderTimes: ['07:30'] });
  });

  test('Japanese times', () => {
    expect(parse('reminders', '7時半と21時')).toEqual({ reminderTimes: ['07:30', '21:00'] });
    expect(parse('reminders', '18時15分')).toEqual({ reminderTimes: ['18:15'] });
  });

  test('"no" in either language: no reminders', () => {
    for (const text of ['no', 'No thanks', 'なし', 'いらない'])
      expect(parse('reminders', text)).toEqual({ reminderTimes: [] });
  });

  test('more than 3, an invalid time, or words: not taken', () => {
    expect(parse('reminders', '7:00, 8:00, 9:00, 10:00')).toBeNull();
    expect(parse('reminders', '24:00')).toBeNull();
    expect(parse('reminders', '7:60')).toBeNull();
    expect(parse('reminders', '7am')).toBeNull();
    expect(parse('reminders', 'in the morning')).toBeNull();
  });
});
