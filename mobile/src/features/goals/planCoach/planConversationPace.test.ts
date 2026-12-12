// M4.3 (2026-12-12): preference-aware planning in the conversation. A scripted engine (efficient
// 15 min, a faster-progress pace of 30 min, 45 min for a deadline), checked for what is planned,
// who decided what, the options offered and what the coach says (line keys, not wording).
// Requirements: the M4.3 request and docs/development-plan.md (M4 "Decide and calculate"):
// exact times, upper limits, soft and inferred preferences and delegation are told apart;
// stated constraints are respected and never silently overridden (the coach says when the
// learner's newer word replaces one); conflicting wishes get the best plan within the limit and
// the trade-off, with validated alternatives; inferred preferences never decide.
import { addDays, type DayKey } from '../goalPlan';
import type { MemorizationPlan, Milestones } from '../memorizationPlan';
import {
  converse,
  currentAsk,
  currentPlan,
  initialState,
  nextWork,
  type ConversationState,
  type PlanRequest,
  type Understood,
} from './planConversation';

const TODAY: DayKey = '2026-12-12';
const day = (n: number) => addDays(TODAY, n);
const range = (n: number) => ({ likely: day(n), late: day(n + 7) });
const milestones = (d90: number): Milestones => ({
  firstLearning: range(20),
  held90: range(d90),
  held95: range(d90 + 30),
  all: range(d90 + 120),
});

/** Days to 90% at a daily time; 20 min is set per test (meaningfully sooner or not). */
let d90At20 = 80;
const d90 = (m: number) => ({ 10: 150, 15: 120, 20: d90At20, 30: 70, 40: 65, 45: 60 })[m] ?? 100;

let worked: PlanRequest[] = [];
function plan(request: PlanRequest): MemorizationPlan {
  const minutes = request.minutes ?? (request.deadline ? 45 : 15);
  const likely = minutes >= 45;
  return {
    target: request.target,
    totalWords: 300,
    earliest: range(30),
    recommendation: 'efficient',
    recommendedMinutes: 15,
    minutes,
    reached: range(d90(minutes) + 120),
    moreTimeHelps: true,
    typical: null,
    reviews: { goalDueToday: 0, otherAnswersToday: 0, otherShareToday: 0 },
    deadline: request.deadline
      ? ({
          estimable: true,
          deadline: request.deadline,
          target: request.target,
          chance: likely ? 0.9 : 0.2,
          reachedChance: likely ? 0.95 : 0.3,
          likelihood: likely ? 'likely' : 'unlikely',
          reason: likely ? null : 'time',
          realistic: { coverage: 0.6, words: 180 },
          firstLearning: range(20),
          alternatives: likely
            ? []
            : [
                { kind: 'moreMinutes', minutesPerDay: 45 },
                { kind: 'laterDay', day: day(200) },
              ],
          beforeEarliest: false,
        } as unknown as MemorizationPlan['deadline'])
      : null,
    allWords: {
      basis: 'own',
      efficient: { minutes: 15, milestones: milestones(120) },
      chosen: { minutes, milestones: milestones(d90(minutes)) },
      faster: { minutes: 30, milestones: milestones(70) },
    },
  };
}

function settle(state: ConversationState): ConversationState {
  let next = state;
  for (let work = nextWork(next); work; work = nextWork(next)) {
    const { request } = work;
    if (work.kind === 'plan') worked.push(request);
    next =
      work.kind === 'plan'
        ? converse(next, {
            type: 'planned',
            request,
            result: { plan: plan(request), confidence: 'personal' },
          })
        : converse(next, {
            type: 'explained',
            request,
            explanation: { limits: ['consolidation'], typical: null, reviewSooner: null },
          });
  }
  return next;
}

const begin = () => {
  worked = [];
  d90At20 = 80;
  const s = converse(initialState(TODAY, 90), { type: 'start', cards: 300 });
  return settle(
    converse(s, {
      type: 'places',
      placeIds: ['f1'],
      selection: { name: '駅', words: 300, notStarted: 300 },
    }),
  );
};
const typed = (s: ConversationState, text: string, moves: Understood[]) =>
  settle(converse(s, { type: 'understood', text, moves }, { reply: null }));
const tap = (s: ConversationState, event: Parameters<typeof converse>[1]) =>
  settle(converse(s, event));
/** Everything the coach said since the learner's last message. */
const said = (s: ConversationState): string[] => {
  const lastLearner = s.entries.map((e) => e.from).lastIndexOf('learner');
  return s.entries
    .slice(lastLearner + 1)
    .flatMap((e) => (e.from === 'coach' ? e.lines.map((l) => l.key) : []));
};
const planned = (s: ConversationState) => currentPlan(s)?.plan.minutes;
const options = (s: ConversationState) => {
  const ask = currentAsk(s);
  return ask?.kind === 'proposal' ? ask.options : [];
};
const exact = (value: number): Understood => ({
  kind: 'set',
  slot: 'minutes',
  value,
  certainty: 'firm',
  origin: 'learner',
});
const limit = (value: number | null): Understood => ({
  kind: 'set',
  slot: 'limit',
  value,
  certainty: 'firm',
  origin: 'learner',
});
const prefer = (
  preference: 'wantsToFinishSooner' | 'prefersShortSessions' | 'prefersOwnPace',
  origin: 'learner' | 'inferred' = 'learner',
): Understood => ({ kind: 'preference', preference, origin });

describe('exact durations', () => {
  test('JA: 「1日10分で」 then 「早く終わらせたい」: the exact time is kept', () => {
    let s = typed(begin(), '1日10分で', [exact(10)]);
    s = typed(s, '早く終わらせたい', [prefer('wantsToFinishSooner')]);
    expect(planned(s)).toBe(10);
    expect(s.ledger.minutes).toMatchObject({ value: 10, origin: 'learner' });
  });

  test('an exact time within a limit given later: both kept, the plan unchanged', () => {
    let s = typed(begin(), '10 min a day', [exact(10)]);
    s = typed(s, 'I can do 30 at most', [limit(30)]);
    expect(planned(s)).toBe(10);
    expect(said(s)).toContain('ackLimit');
  });
});

describe('upper limits', () => {
  test('EN: "I can do 10 minutes at most": the plan uses 10, says why, offers the recommendation', () => {
    const s = typed(begin(), 'I can do 10 minutes at most', [limit(10)]);
    expect(planned(s)).toBe(10);
    expect(said(s)).toEqual(expect.arrayContaining(['ackLimit', 'paceLimit']));
    // The limit is not written over the time: nobody gave an exact time.
    expect(s.ledger.minutes.origin).toBe('default');
    expect(s.ledger.limit).toMatchObject({ value: 10, origin: 'learner', confirmed: true });
    expect(options(s)).toContainEqual({ kind: 'recommended', minutes: 15 });
  });

  test("tapping the recommendation above the limit: the learner's 15 min, and the coach says the limit is gone", () => {
    let s = typed(begin(), '10分まで', [limit(10)]);
    s = tap(s, { type: 'recommended' });
    expect(planned(s)).toBe(15);
    expect(s.ledger.minutes).toMatchObject({ value: 15, origin: 'learner' });
    expect(s.ledger.limit.value).toBeNull();
    expect(said(s)).toContain('limitDropped');
  });

  test('a limit below the exact time: the time goes back to the coach, within the limit; said so', () => {
    let s = typed(begin(), '45分で', [exact(45)]);
    s = typed(s, 'やっぱり30分までにして', [limit(30)]);
    expect(s.ledger.minutes.origin).toBe('default');
    expect(planned(s)).toBe(15);
    expect(said(s)).toEqual(expect.arrayContaining(['ackLimit', 'limitOverMinutes']));
  });

  test('the limit taken back: no limit, said so', () => {
    let s = typed(begin(), '10分まで', [limit(10)]);
    s = typed(s, '上限はなしで', [limit(null)]);
    expect(planned(s)).toBe(15);
    expect(said(s)).toContain('ackNoLimit');
  });
});

describe('soft and inferred preferences', () => {
  test('EN: "I want to finish sooner" (said): the faster-progress pace, the efficient one offered', () => {
    const s = typed(begin(), 'I want to finish sooner', [prefer('wantsToFinishSooner')]);
    expect(planned(s)).toBe(30);
    expect(said(s)).toContain('paceFaster');
    expect(s.ledger.minutes.origin).toBe('default');
    expect(options(s)).toContainEqual({ kind: 'recommended', minutes: 15 });
  });

  test('tapping "Your recommendation" then: the efficient time, as the learner\'s own choice', () => {
    let s = typed(begin(), '早く終わらせたい', [prefer('wantsToFinishSooner')]);
    s = tap(s, { type: 'recommended' });
    expect(planned(s)).toBe(15);
    expect(s.ledger.minutes).toMatchObject({ value: 15, origin: 'learner' });
  });

  test('inferred "sooner" (from context): the efficient plan stays; nothing becomes a rule', () => {
    const s = typed(begin(), '来月から忙しくなるんだよね', [
      prefer('wantsToFinishSooner', 'inferred'),
    ]);
    expect(planned(s)).toBe(15);
    expect(s.ledger.preferences).toEqual([
      expect.objectContaining({ kind: 'wantsToFinishSooner', origin: 'inferred' }),
    ]);
  });

  test('JA: 「短めがいい」: the efficient time, never the shortest; shorter times are offered', () => {
    const s = typed(begin(), '短めがいい', [prefer('prefersShortSessions')]);
    expect(planned(s)).toBe(15);
    expect(options(s)).toContainEqual({ kind: 'lessTime' });
  });
});

describe('conflicting priorities', () => {
  test('mixed: 「早く終わらせたい、but max 20 min」 (20 meaningfully sooner): 20, the trade-off said', () => {
    const s = typed(begin(), '早く終わらせたい、but max 20 min', [
      prefer('wantsToFinishSooner'),
      limit(20),
    ]);
    expect(planned(s)).toBe(20);
    expect(said(s)).toContain('paceFasterWithinLimit');
    // The faster pace stays a choice, above the limit (never applied for the learner).
    expect(options(s)).toContainEqual({ kind: 'moreMinutes', minutes: 30 });
    expect(s.ledger.limit.value).toBe(20);
  });

  test('20 not meaningfully sooner than 15: the efficient time, and why', () => {
    let s = begin();
    d90At20 = 118;
    s = typed(s, 'I want to finish fast but only have 20 min', [
      prefer('wantsToFinishSooner'),
      limit(20),
    ]);
    expect(planned(s)).toBe(15);
    expect(said(s)).toContain('paceNotFasterWithinLimit');
    expect(options(s)).toContainEqual({ kind: 'moreMinutes', minutes: 30 });
  });

  test("choosing the faster pace above the limit is the learner's call: then the limit is gone, said so", () => {
    let s = typed(begin(), 'sooner, max 20', [prefer('wantsToFinishSooner'), limit(20)]);
    s = tap(s, { type: 'minutes', minutes: 30 });
    expect(planned(s)).toBe(30);
    expect(s.ledger.minutes).toMatchObject({ value: 30, origin: 'learner' });
    expect(said(s)).toContain('limitDropped');
  });
});

describe('changing preferences', () => {
  test('"sooner" then "no rush after all" (both said): back to the efficient plan', () => {
    let s = typed(begin(), 'I want to finish sooner', [prefer('wantsToFinishSooner')]);
    expect(planned(s)).toBe(30);
    s = typed(s, 'Actually, no rush', [prefer('prefersOwnPace')]);
    expect(planned(s)).toBe(15);
  });
});

describe('delegation', () => {
  test('「10分まで、あとはおまかせ」: the coach decides, within the limit', () => {
    const s = typed(begin(), '10分まで、あとはおまかせ', [
      limit(10),
      { kind: 'delegate', slots: 'open' },
    ]);
    expect(planned(s)).toBe(10);
    expect(s.ledger.minutes.origin).toBe('delegated');
    expect(s.ledger.limit).toMatchObject({ value: 10, origin: 'learner' });
  });
});

describe('unrealistic deadlines', () => {
  test('a deadline the engine plans at 45 min, with a 20-minute limit: checked at 20, alternatives offered', () => {
    let s = typed(begin(), '20 min max', [limit(20)]);
    s = typed(s, 'by March 1', [
      { kind: 'set', slot: 'deadline', value: '2027-03-01', certainty: 'firm', origin: 'learner' },
    ]);
    expect(planned(s)).toBe(20);
    expect(said(s)).toEqual(expect.arrayContaining(['paceLimit', 'deadlineUnlikely']));
    expect(options(s)).toEqual(
      expect.arrayContaining([
        { kind: 'moreMinutes', minutes: 45 },
        { kind: 'laterDay', day: day(200) },
      ]),
    );
    expect(s.ledger.limit.value).toBe(20);
  });
});

describe('hypothetical questions', () => {
  test('"what about 40?" with a 30-minute limit: previewed, nothing changes; a yes replaces the limit, said so', () => {
    let s = typed(begin(), '30分まで', [limit(30)]);
    s = typed(s, '40分ならどう？', [{ kind: 'hypothetical', values: { minutes: 40 } }]);
    expect(s.ledger.limit.value).toBe(30);
    expect(s.ledger.minutes.origin).toBe('default');
    expect(currentAsk(s)?.kind).toBe('whatIf');
    s = typed(s, 'じゃあそれで', [{ kind: 'confirm' }]);
    expect(planned(s)).toBe(40);
    expect(s.ledger.limit.value).toBeNull();
    expect(said(s)).toContain('limitDropped');
  });
});

test('no plan is worked out twice for the same request', () => {
  const s = typed(begin(), 'sooner, max 20', [prefer('wantsToFinishSooner'), limit(20)]);
  const keys = worked.map((r) => JSON.stringify(r));
  expect(new Set(keys).size).toBe(keys.length);
  expect(planned(s)).toBe(20);
});

test('a pace chosen for earlier decisions is never used for new ones, even before re-planning', () => {
  const s = typed(begin(), 'I want to finish sooner', [prefer('wantsToFinishSooner')]);
  expect(planned(s)).toBe(30);
  const unsettled = converse(
    s,
    { type: 'understood', text: 'no rush', moves: [prefer('prefersOwnPace')] },
    { reply: null },
  );
  expect(currentPlan(unsettled)?.plan.minutes ?? null).not.toBe(30);
});
