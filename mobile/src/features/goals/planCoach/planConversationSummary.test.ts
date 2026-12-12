// M4.5 (2026-12-12): the visible draft. Requirements (docs/development-plan.md, M4.5): the
// words, the daily time, the deadline and the relevant recommendation in a simple editable
// summary, with no technical source labels. Derived from the plan's rules: only decided values
// (a suggestion waiting for a yes is never shown as decided, M4.1); the plan's time is the one
// shown (the coach's pace within a limit included, M4.3); the recommendation only when the plan
// differs from it; nothing while a plan is being worked out; gone once the card shows it all.
import { addDays, type DayKey } from '../goalPlan';
import type { MemorizationPlan, Milestones } from '../memorizationPlan';
import {
  converse,
  currentPlan,
  initialState,
  nextWork,
  draftSummary,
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
const d90 = (m: number) => Math.round(1800 / m);

let provisional = false;
/** The engine's all-words facts for the scripted plans (changed by a test, reset before each). */
let allWordsFacts: 'usual' | 'noEfficient' | 'noCompletion' = 'usual';
function plan(request: PlanRequest): MemorizationPlan {
  const minutes = request.minutes ?? (request.deadline ? 45 : 15);
  const likely = minutes >= 45;
  return {
    target: request.target,
    totalWords: 120,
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
          realistic: { coverage: 0.6, words: 72 },
          firstLearning: range(20),
          alternatives: likely ? [] : [{ kind: 'moreMinutes', minutesPerDay: 45 }],
          beforeEarliest: false,
        } as unknown as MemorizationPlan['deadline'])
      : null,
    allWords: {
      basis: provisional ? 'typical' : 'own',
      efficient:
        allWordsFacts === 'noEfficient' ? null : { minutes: 15, milestones: milestones(d90(15)) },
      chosen: {
        minutes,
        milestones:
          allWordsFacts === 'noCompletion'
            ? { ...milestones(d90(minutes)), all: null }
            : milestones(d90(minutes)),
      },
      faster: { minutes: 30, milestones: milestones(d90(30)) },
    },
  };
}

function settle(state: ConversationState): ConversationState {
  let next = state;
  for (let work = nextWork(next); work; work = nextWork(next)) {
    const { request } = work;
    next =
      work.kind === 'plan'
        ? converse(next, {
            type: 'planned',
            request,
            result: { plan: plan(request), confidence: provisional ? 'provisional' : 'personal' },
          })
        : converse(next, {
            type: 'explained',
            request,
            explanation: { limits: ['consolidation'], typical: null, reviewSooner: null },
          });
  }
  return next;
}
beforeEach(() => {
  allWordsFacts = 'usual';
});
const begin = () => {
  provisional = false;
  return settle(
    converse(converse(initialState(TODAY, 90), { type: 'start', cards: 300 }), {
      type: 'places',
      placeIds: ['f1'],
      selection: { name: '駅', words: 120, notStarted: 120 },
    }),
  );
};
const typed = (
  s: ConversationState,
  text: string,
  moves: Understood[],
  reply: string | null = null,
) => settle(converse(s, { type: 'understood', text, moves }, { reply }));
const sooner: Understood = {
  kind: 'preference',
  preference: 'wantsToFinishSooner',
  origin: 'learner',
};
const limit = (value: number, certainty: 'firm' | 'hedged' = 'firm'): Understood => ({
  kind: 'set',
  slot: 'limit',
  value,
  certainty,
  origin: 'learner',
});
const exact = (value: number): Understood => ({
  kind: 'set',
  slot: 'minutes',
  value,
  certainty: 'firm',
  origin: 'learner',
});

describe('the visible draft (M4.5)', () => {
  test('nothing before the words are chosen', () => {
    const s = converse(initialState(TODAY, 90), { type: 'start', cards: 300 });
    expect(draftSummary(s)).toBeNull();
  });

  test('the words, the recommended time marked as such, no deadline, no limit', () => {
    expect(draftSummary(begin())).toEqual({
      words: { name: '駅', words: 120, notStarted: 120 },
      minutes: 15,
      isRecommended: true,
      recommended: null,
      limit: null,
      deadline: null,
      editable: true,
    });
  });

  test("the learner's own time: shown, with the recommendation next to it", () => {
    const s = typed(begin(), '20分で', [exact(20)]);
    expect(draftSummary(s)).toMatchObject({ minutes: 20, isRecommended: false, recommended: 15 });
  });

  test("a limit and the coach's pace within it: the plan's own time and the limit", () => {
    const s = typed(begin(), 'sooner, max 20', [sooner, limit(20)]);
    expect(currentPlan(s)!.plan.minutes).toBe(20);
    expect(draftSummary(s)).toMatchObject({ minutes: 20, limit: 20, recommended: 15 });
  });

  test('a deadline: shown with the time the plan needs for it', () => {
    const s = typed(begin(), 'by Feb 1', [
      { kind: 'set', slot: 'deadline', value: '2027-02-01', certainty: 'firm', origin: 'learner' },
    ]);
    expect(draftSummary(s)).toMatchObject({ deadline: '2027-02-01', minutes: 45 });
  });

  test('a tentative limit waiting for a yes is not shown as decided', () => {
    const s = typed(begin(), '20分以上は無理かな', [limit(20, 'hedged')]);
    expect(draftSummary(s)!.limit).toBeNull();
    const yes = settle(converse(s, { type: 'whatIfYes' }));
    expect(draftSummary(yes)!.limit).toBe(20);
  });

  test('a what-if is not shown as decided', () => {
    const s = settle(
      converse(begin(), { type: 'whatIf', text: '40分なら？', minutes: 40, clarify: false }),
    );
    expect(draftSummary(s)!.minutes).toBe(15);
  });

  test('while a plan is being worked out: no time yet and nothing to tap', () => {
    const s = converse(begin(), {
      type: 'understood',
      text: '30分で',
      moves: [{ kind: 'set', slot: 'minutes', value: 30, certainty: 'firm', origin: 'learner' }],
    });
    expect(s.pending).not.toBeNull();
    expect(draftSummary(s)).toMatchObject({ minutes: null, editable: false });
  });

  test('gone once the plan is accepted (the card shows it all)', () => {
    const s = settle(converse(begin(), { type: 'accept' }));
    expect(draftSummary(s)).toBeNull();
  });
});
