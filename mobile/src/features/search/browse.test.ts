// Task 5.2: filtering and sorting the library. Local times.
import { browse, effectiveSort, type BrowseItem, type BrowseOptions } from './browse';

const NOW = new Date(2026, 11, 4, 9);
const at = (day: number, hour = 8) => new Date(2026, 11, day, hour);

let n = 0;
const item = (term: string, over: Partial<BrowseItem> = {}): BrowseItem => ({
  id: `c${String(n++).padStart(3, '0')}`,
  term,
  reading: null,
  meaning: null,
  createdAt: at(1),
  folderId: null,
  state: 0,
  due: at(1),
  lapses: 0,
  stability: 0,
  lastReview: null,
  ...over,
});
const terms = (items: BrowseItem[]) => items.map((i) => i.term);
/** Which cards are listed, ignoring order (the status tests are about membership). */
const termSet = (items: BrowseItem[]) => terms(items).sort();
const opts = (o: Partial<BrowseOptions>): BrowseOptions => ({
  query: '',
  status: 'all',
  folder: 'all',
  sort: null,
  ...o,
});

const fresh = item('新規', { state: 0 });
const learning = item('学習中', { state: 1, due: at(4, 9), stability: 1, lastReview: at(4, 8) });
const relearning = item('再学習', { state: 3, stability: 30, lastReview: at(4, 8), lapses: 1 });
// Long-term review, but stability under 21 days: still learning.
const young = item('若い', { state: 2, stability: 10, lastReview: at(3) });
// Memory established: long-term, stability ≥ 21 days, recall now ≥ 85%.
const established = item('定着', { state: 2, stability: 30, lastReview: at(1) });
// Was established, but long overdue (recall now below 85%): learning again.
const overdue = item('期限切れ', { state: 2, stability: 21, lastReview: new Date(2026, 8, 1) });
const all = [fresh, learning, relearning, young, established, overdue];

describe('status: every word in exactly one of new, learning and memory established', () => {
  test('New: never studied', () => {
    expect(terms(browse(all, opts({ status: 'new' }), NOW))).toEqual(['新規']);
  });

  test('Learning: studied, memory not established (yet, or any more)', () => {
    expect(termSet(browse(all, opts({ status: 'learning' }), NOW))).toEqual(
      ['再学習', '学習中', '期限切れ', '若い'].sort(),
    );
  });

  test('Memory established: the memory criteria (long-term, 21 days, 85% recall now)', () => {
    expect(terms(browse(all, opts({ status: 'established' }), NOW))).toEqual(['定着']);
  });

  test('the three never overlap and together list every word', () => {
    const lists = (['new', 'learning', 'established'] as const).map((status) =>
      termSet(browse(all, opts({ status }), NOW)),
    );
    const listed = lists.flat();
    expect(new Set(listed).size).toBe(listed.length);
    expect(listed.sort()).toEqual(termSet(all));
  });
});

describe('folder', () => {
  const a = item('改札', { folderId: 'station' });
  const b = item('お茶', { folderId: 'food' });
  const c = item('傘', { folderId: null });

  test('one folder lists only its cards', () => {
    expect(terms(browse([a, b, c], opts({ folder: 'station' }), NOW))).toEqual(['改札']);
  });

  test('the Inbox lists only cards without a folder', () => {
    expect(terms(browse([a, b, c], opts({ folder: null }), NOW))).toEqual(['傘']);
  });

  test('folder and status combine', () => {
    const d = item('駅', { folderId: 'station', state: 2, stability: 40, lastReview: at(2) });
    expect(
      terms(browse([a, b, c, d], opts({ folder: 'station', status: 'established' }), NOW)),
    ).toEqual(['駅']);
  });
});

describe('browsing', () => {
  test('nothing typed and no filter: nothing listed (the hint shows instead)', () => {
    expect(browse(all, opts({}), NOW)).toEqual([]);
  });

  test('a filter alone lists everything that fits, without typing', () => {
    expect(browse(all, opts({ status: 'new' }), NOW)).toHaveLength(1);
  });

  test('a query and filters combine', () => {
    const items = [
      item('改札', { reading: 'かいさつ', state: 2, due: at(9) }),
      item('改札口', { reading: 'かいさつぐち', state: 0 }),
    ];
    expect(terms(browse(items, opts({ query: 'かいさつ', status: 'new' }), NOW))).toEqual([
      '改札口',
    ]);
  });
});

describe('sort', () => {
  const old = item('いぬ', { createdAt: at(1), lapses: 0 });
  const mid = item('アイス', { createdAt: at(2), lapses: 3 });
  const recent = item('うみ', { createdAt: at(3), lapses: 1 });
  const items = [mid, old, recent];

  test('automatic: newest first when browsing', () => {
    expect(terms(browse(items, opts({ folder: null }), NOW))).toEqual(['うみ', 'アイス', 'いぬ']);
  });

  test('automatic: best match first when searching', () => {
    const cards = [item('駅員', { createdAt: at(3) }), item('駅', { createdAt: at(1) })];
    expect(terms(browse(cards, opts({ query: '駅' }), NOW))).toEqual(['駅', '駅員']);
  });

  test('oldest first', () => {
    expect(terms(browse(items, opts({ folder: null, sort: 'oldest' }), NOW))).toEqual([
      'いぬ',
      'アイス',
      'うみ',
    ]);
  });

  test('あいうえお order mixes hiragana and katakana correctly', () => {
    expect(terms(browse(items, opts({ folder: null, sort: 'alphabetical' }), NOW))).toEqual([
      'アイス',
      'いぬ',
      'うみ',
    ]);
  });

  test('あいうえお order uses the reading of kanji words', () => {
    const cards = [
      item('駅', { reading: 'えき' }),
      item('改札', { reading: 'かいさつ' }),
      item('雨', { reading: 'あめ' }),
    ];
    expect(terms(browse(cards, opts({ folder: null, sort: 'alphabetical' }), NOW))).toEqual([
      '雨',
      '駅',
      '改札',
    ]);
  });

  test('A→Z ignores case and orders numbers naturally (English cards)', () => {
    const cards = [item('banana'), item('Apple'), item('item 10'), item('item 9')];
    expect(terms(browse(cards, opts({ folder: null, sort: 'alphabetical' }), NOW))).toEqual([
      'Apple',
      'banana',
      'item 9',
      'item 10',
    ]);
  });

  test('most forgotten first, newest first among equals', () => {
    const tie = item('えき', { createdAt: at(4), lapses: 1 });
    expect(terms(browse([...items, tie], opts({ folder: null, sort: 'forgotten' }), NOW))).toEqual([
      'アイス',
      'えき',
      'うみ',
      'いぬ',
    ]);
  });

  test('a chosen sort applies to search results too', () => {
    const cards = [item('駅', { createdAt: at(1) }), item('駅員', { createdAt: at(3) })];
    expect(terms(browse(cards, opts({ query: '駅', sort: 'newest' }), NOW))).toEqual([
      '駅員',
      '駅',
    ]);
  });

  test('"best match" without a query falls back to newest', () => {
    expect(effectiveSort({ query: '', sort: 'relevance' })).toBe('newest');
    expect(effectiveSort({ query: ' ', sort: null })).toBe('newest');
    expect(effectiveSort({ query: '駅', sort: null })).toBe('relevance');
    expect(effectiveSort({ query: '駅', sort: 'oldest' })).toBe('oldest');
  });
});

test('あいうえお order follows the reading even when the kanji would sort the other way', () => {
  // 明日 (あした) before 雨 (あめ): by the kanji alone, 雨 would come first.
  const cards = [item('雨', { reading: 'あめ' }), item('明日', { reading: 'あした' })];
  expect(terms(browse(cards, opts({ folder: null, sort: 'alphabetical' }), NOW))).toEqual([
    '明日',
    '雨',
  ]);
});
