// Study Coach: simple typed answers are read on the phone (no AI call). Requirement: only
// what is clear is taken; anything unclear returns null (the AI reads it later). Japanese and
// English, full-width and half-width. Folders are never read from text (tap-only, C4).
import { normalize, parseAnswer, parseCommand } from './coachParse';

const TODAY = '2026-12-05';
const parse = (slot: Parameters<typeof parseAnswer>[0], text: string) =>
  parseAnswer(slot, text, TODAY);

test('normalize: full-width to half-width, case, spaces and end punctuation', () => {
  expect(normalize('  ＴＲＡＶＥＬ　／　駅。 ')).toBe('travel / 駅');
  expect(normalize('１５分！')).toBe('15分');
});

describe('deadline', () => {
  // C12: the "At my own pace" option, typed as its label (other wordings go to the AI).
  test.each([
    'At my own pace',
    'at my own pace.',
    '自分のペースで学習',
    '自分のペースで',
    'マイペース',
    '期限なし',
  ])('"%s" is at my own pace (no day)', (text) => {
    expect(parse('deadline', text)).toEqual({ deadline: 'ownPace' });
  });

  test('own pace is only an answer to "by when", not to the daily time', () => {
    expect(parse('minutes', '自分のペースで')).toBeNull();
  });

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

describe('going back and starting over, read on the phone (C11)', () => {
  test.each([
    'back',
    'Go back',
    'go back please',
    'Can we go back?',
    'previous question',
    'ＢＡＣＫ',
    '戻る',
    '戻って',
    '戻ってください',
    '前の質問に戻って',
    'ひとつ前に戻る',
    'すみません、戻ってください',
    '戻る please',
  ])('"%s" goes back', (text) => {
    expect(parseCommand(text)).toBe('back');
  });

  test.each([
    'start over',
    "Let's start over.",
    'Restart',
    'start from the beginning',
    '最初から',
    '最初からやり直して',
    'やり直したい',
    'やっぱり最初からやり直したい',
    'もう一度最初から',
    'リセット',
    'please 最初から',
  ])('"%s" starts over', (text) => {
    expect(parseCommand(text)).toBe('restart');
  });

  test.each([
    '',
    '20分',
    'back by Friday',
    'I want to go back to Japan in March',
    'restart at 7',
    '金曜に戻ります',
    '最初から20分で',
    'ok',
    'please',
  ])('"%s" is not navigation (it may be an answer)', (text) => {
    expect(parseCommand(text)).toBeNull();
  });
});

// Bug (2026-12-07, on an iPhone): the iOS keyboard types "smart" quotes (’ U+2019), so
// "I don’t know" was not read on the phone. Typed text means the same with either quote.
describe('smart quotes from the iOS keyboard read as plain ones', () => {
  test.each([
    ['I don\u2019t know', 'recommend'],
    ['I\u2019m not sure', 'recommend'],
    ['It\u2019s up to you', 'recommend'],
    ['don\u2018t know', 'recommend'],
  ])('"%s" is read as with a plain quote', (text, command) => {
    expect(parseCommand(text)).toBe(command);
    expect(parseCommand(text.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"'))).toBe(
      command,
    );
  });
});

describe('asking for a recommendation, read on the phone (C11)', () => {
  test.each([
    "I don't know",
    "I don't know.",
    "I'm not sure",
    'not sure',
    'idk',
    'You decide',
    "It's up to you",
    'What do you recommend?',
    'what would you suggest?',
    'わからない',
    'わかりません',
    'よくわからない',
    'まだ決めてない',
    'おまかせ',
    'おまかせします',
    'お任せします',
    'おすすめは？',
    'おすすめはありますか？',
    'オススメは?',
    'どれがいいですか？',
    'すみません、わからないです',
    'わからない please',
  ])('"%s" asks for a recommendation', (text) => {
    expect(parseCommand(text)).toBe('recommend');
  });

  test.each([
    'not sure about Friday',
    "I don't know, maybe 20 min",
    'おすすめの時間で20分',
    '20分がおすすめ？',
    'わからないけど金曜まで',
  ])('"%s" is more than "I don\'t know": an answer for the AI', (text) => {
    expect(parseCommand(text)).toBeNull();
  });
});
