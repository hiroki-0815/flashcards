// Study Coach C11 step 4: what a typed message is, read on the phone. Requirements (approved):
// questions, what-ifs, answers and commands are told apart; a question with a value never
// becomes an answer; common questions are read without the AI (offline too); English,
// Japanese and mixed messages.
import { findValues, isQuestion, parseTopic, readLocally } from './coachIntent';

const TODAY = '2026-12-05';
const read = (text: string, asking: Parameters<typeof readLocally>[0] = 'minutes') =>
  readLocally(asking, text, TODAY);

describe('a question with a value is a what-if, never an answer', () => {
  test.each([
    ['Is 10 minutes enough?', { minutes: 10 }],
    ['is 10 min enough', { minutes: 10 }],
    ['What if I study 20 minutes a day?', { minutes: 20 }],
    ['How about 1 hour?', { minutes: 60 }],
    ['10分で足りる？', { minutes: 10 }],
    ['1日10分で足りますか', { minutes: 10 }],
    ['20分だったら？', { minutes: 20 }],
    ['20分なら', { minutes: 20 }],
    ['12/20だったら間に合う？', { deadline: '2026-12-20' }],
    ['What if the deadline is 12/20?', { deadline: '2026-12-20' }],
    ['12月20日までに終わる？', { deadline: '2026-12-20' }],
    ['deadline 12/20で15 minなら？', { deadline: '2026-12-20', minutes: 15 }],
    ['Is 10分 enough?', { minutes: 10 }],
    ['what if no limit?', { minutes: null }],
  ])('"%s"', (text, change) => {
    expect(read(text)).toEqual({ whatIf: change });
  });

  test('the same value without a question is an answer', () => {
    expect(read('10分')).toEqual({ change: { minutes: 10 } });
    expect(read('12/20', 'deadline')).toEqual({ change: { deadline: '2026-12-20' } });
  });

  test('a question mark turns even a bare answer into a what-if', () => {
    expect(read('10分？')).toEqual({ whatIf: { minutes: 10 } });
    expect(read('15 min?')).toEqual({ whatIf: { minutes: 15 } });
  });
});

describe('a question without a value: its topic', () => {
  test.each([
    ['What is FSRS?', 'fsrs'],
    ['FSRSって何？', 'fsrs'],
    ['How are reviews scheduled?', 'fsrs'],
    ['復習のタイミングはどう決まるの？', 'fsrs'],
    ['間隔反復とは', 'fsrs'],
    ['What happens if I forget a word?', 'forgotten'],
    ['忘れたらどうなる？', 'forgotten'],
    ['What does memory established mean?', 'established'],
    ['定着って何？', 'established'],
    ['What if I miss a day?', 'missedDays'],
    ['1日休んだらどうなる？', 'missedDays'],
    ['サボったらどうなりますか', 'missedDays'],
    ['How many reviews a day?', 'workload'],
    ['1日どのくらいかかる？', 'workload'],
    ['When will I finish?', 'finish'],
    ['いつ終わる？', 'finish'],
    ['Can I change the goal later?', 'adjust'],
    ['あとから変更できる？', 'adjust'],
    ['FSRS ってどういう仕組み?', 'fsrs'],
    ['Missed days はどうなる？', 'missedDays'],
  ])('"%s" → %s', (text, topic) => {
    expect(read(text)).toEqual({ question: topic });
  });

  test("a question on another subject is left to the AI (it says politely it can't help)", () => {
    expect(read("What's the weather tomorrow?")).toBeNull();
    expect(read('おいしいラーメン屋は？')).toBeNull();
    expect(parseTopic('おいしいラーメン屋')).toBeNull();
  });
});

test.each([
  'What if I finish by next Friday?',
  'Is half an hour enough?',
  '来月末までに終わる？',
  '30日でいける？',
])('a question with a value the phone can\'t read goes to the AI: "%s"', (text) => {
  expect(read(text)).toBeNull();
});

describe('commands and requests are not questions', () => {
  test('recommendation, back and start over keep their meaning', () => {
    expect(read('What do you recommend?')).toEqual({ command: 'recommend' });
    expect(read('おすすめは？')).toEqual({ command: 'recommend' });
    expect(read('戻って')).toEqual({ command: 'back' });
  });

  test.each([
    'Can you make it 20 min?',
    'could you change it to 15 minutes',
    '20分にしてくれる？',
    '30分に変えて',
  ])('a request phrased as a question is an answer: "%s"', (text) => {
    expect(isQuestion(text)).toBe(false);
  });

  test('statements are not questions', () => {
    for (const text of [
      '10分',
      '10分で大丈夫です',
      'before my trip',
      '来週の金曜まで',
      '20 minutes please',
    ]) {
      expect(isQuestion(text)).toBe(false);
    }
  });
});

describe('values in a sentence', () => {
  test('only real dates within a year; not times or plain numbers', () => {
    expect(findValues('Is 2/30 ok?', TODAY)).toEqual({});
    expect(findValues('what about 7:30?', TODAY)).toEqual({});
    expect(findValues('Is 2028/01/01 ok?', TODAY)).toEqual({});
    expect(findValues('1日に何語？', TODAY)).toEqual({});
    expect(findValues('is 500 min ok?', TODAY)).toEqual({});
  });

  test('full-width numbers', () => {
    expect(findValues('１０分で足りる？', TODAY)).toEqual({ minutes: 10 });
  });
});

// The iOS keyboard types smart quotes (2026-12-07): the same meaning as plain ones.
test('smart quotes: "What\u2019s FSRS?" is the same question as "What\'s FSRS?"', () => {
  expect(isQuestion('What\u2019s FSRS?')).toBe(true);
  expect(parseTopic('What\u2019s FSRS?')).toBe(parseTopic("What's FSRS?"));
  expect(parseTopic('What\u2019s FSRS?')).toBe('fsrs');
});
