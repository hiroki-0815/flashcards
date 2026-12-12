// M4.4 (2026-12-12): the coach's words for a typed turn (explain-plan), in the conversation.
// Requirements (the M4.4 request; docs/development-plan.md, M4 "Communicate"):
// - an AI call only when there is something to explain (a choice made for the learner's wish or
//   limit, or a reaction next to a plan); none for taps, simple acknowledgements, or unchanged
//   plans; never twice for one answer;
// - the AI's words replace only the conversational lines (one acknowledgement, never two); the
//   plan's lead, dates, deadline verdict, notes (provisional), options and question stay;
// - every number it may name is an engine fact (or the learner's limit) for the plan shown;
// - its answer applies only to the entry it was asked for, while the learner did nothing else;
//   a failure keeps the templates;
// - a tentative limit is asked about even when the plan already fits within it: nothing says
//   it is already so (not confirmed until the learner says yes).
import { addDays, type DayKey } from '../goalPlan';
import type { MemorizationPlan, Milestones } from '../memorizationPlan';
import {
  converse,
  currentAsk,
  currentPlan,
  initialState,
  nextWork,
  voiceHidden,
  voiceRequest,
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
const lastLines = (s: ConversationState) => {
  const entry = s.entries[s.entries.length - 1];
  return entry.from === 'coach' ? entry.lines : [];
};
const keys = (s: ConversationState) => lastLines(s).map((l) => l.key);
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

describe('when the AI is asked to put a turn in words', () => {
  test("a choice made for the learner's wish: asked, with what it needs", () => {
    const s = typed(begin(), '早く終わらせたい', [sooner]);
    const voice = voiceRequest(s)!;
    expect(voice).not.toBeNull();
    expect(voice.text).toBe('早く終わらせたい');
    expect(voice.understood).toEqual([sooner]);
    expect(voice.plan).toMatchObject({
      pace: 'faster',
      timeBy: 'coach',
      recommendation: 'efficient',
      provisional: false,
      moreTimeHelps: true,
      changed: true,
      deadline: null,
      // The engine's reasons go when already worked out (no engine run just for words).
      reasons: [],
    });
    expect(voice.next).toBe('proposal');
    // The words replace only the plain "Got it."; the decision and its reason stay the app's.
    expect(voice.replaces.map((l) => l.key)).toEqual(['noted']);
    expect(voice.following.map((l) => l.key)).toContain('paceFaster');
    expect(voice.following.map((l) => l.key)).toContain('allLeadChosen');
  });

  test("a limit with a wish: the limit, the pace and their reason all stay the app's own lines", () => {
    const s = typed(begin(), 'sooner, max 20', [sooner, limit(20)]);
    const voice = voiceRequest(s)!;
    const following = voice.following.map((l) => l.key);
    expect(following).toContain('ackLimit');
    expect(following).toContain('paceFasterWithinLimit');
    // Already acknowledged by the app ("Up to 20 min a day"): the words replace nothing.
    expect(voice.replaces).toEqual([]);
  });

  test('an exact time replaced by a limit: said by the app, never left to the words', () => {
    let s = typed(begin(), '45分で', [
      { kind: 'set', slot: 'minutes', value: 45, certainty: 'firm', origin: 'learner' },
    ]);
    s = typed(s, '30分までにして', [limit(30)]);
    const voice = voiceRequest(s)!;
    const following = voice.following.map((l) => l.key);
    expect(following.some((k) => k === 'limitOverMinutes' || k === 'limitDropped')).toBe(true);
    expect(voice.replaces.map((l) => l.key)).not.toContain('limitOverMinutes');
    expect(voice.replaces.map((l) => l.key)).not.toContain('limitDropped');
  });

  test('an unlikely deadline within a limit: the verdict and the checked alternative go with it', () => {
    let s = typed(begin(), '20 min max', [limit(20)]);
    s = typed(s, 'by March 1', [
      { kind: 'set', slot: 'deadline', value: '2027-03-01', certainty: 'firm', origin: 'learner' },
    ]);
    const voice = voiceRequest(s)!;
    expect(voice.plan.deadline).toEqual({ likelihood: 'unlikely', reason: 'time' });
    // The verdict and why the plan is at the limit are the app's own lines, after the words.
    expect(voice.following.map((l) => l.key)).toContain('deadlineUnlikely');
    expect(voice.following.map((l) => l.key)).toContain('paceLimit');
  });

  test('provisional estimates are said to be provisional', () => {
    let s = begin();
    provisional = true;
    s = typed(s, 'I want to finish sooner', [sooner]);
    expect(voiceRequest(s)!.plan.provisional).toBe(true);
    expect(voiceRequest(s)!.following.map((l) => l.key)).toContain('allTypical');
  });

  test('a reaction the AI judged needed, next to a plan: asked', () => {
    const s = typed(
      begin(),
      'できれば短めがいいです',
      [{ kind: 'preference', preference: 'prefersShortSessions', origin: 'learner' }],
      'なるべく短い時間で進めたいのですね。',
    );
    expect(voiceRequest(s)).not.toBeNull();
  });
});

describe('when it is not asked (no unnecessary calls)', () => {
  test('a plain exact time: the template acknowledgement is enough', () => {
    const s = typed(begin(), '20分で', [exact(20)]);
    expect(currentPlan(s)!.plan.minutes).toBe(20);
    expect(voiceRequest(s)).toBeNull();
    expect(voiceHidden(s)).toBeNull();
  });

  test('a tap: never', () => {
    const s = settle(converse(begin(), { type: 'minutes', minutes: 30 }));
    expect(voiceRequest(s)).toBeNull();
  });

  test('a tap after a typed turn, even one the coach explains (a limit removed): never', () => {
    let s = typed(begin(), 'sooner, max 20', [sooner, limit(20)]);
    s = converse(s, { type: 'voiced', entryId: voiceRequest(s)!.entryId, text: null });
    s = settle(converse(s, { type: 'minutes', minutes: 30 }));
    expect(keys(s)).toContain('limitDropped');
    expect(voiceRequest(s)).toBeNull();
    expect(voiceHidden(s)).toBeNull();
  });

  test("a tap while a typed turn waits for its words: the wait ends, the tap's answer is the app's", () => {
    let s = typed(begin(), 'sooner, max 20', [sooner, limit(20)]);
    expect(voiceRequest(s)).not.toBeNull();
    s = settle(converse(s, { type: 'minutes', minutes: 30 }));
    expect(voiceRequest(s)).toBeNull();
  });

  test('a question answered by the app: never', () => {
    const s = typed(begin(), '忘れたらどうなる？', [{ kind: 'question', topic: 'forgotten' }]);
    expect(voiceRequest(s)).toBeNull();
  });

  test('while the plan is still being worked out: not yet, and the entry waits out of sight', () => {
    const s = converse(
      begin(),
      { type: 'understood', text: 'sooner', moves: [sooner] },
      { reply: null },
    );
    expect(s.pending).not.toBeNull();
    expect(voiceRequest(s)).toBeNull();
    expect(voiceHidden(s)).toBe(s.entries[s.entries.length - 1].id);
  });
});

describe("the AI's words in the conversation", () => {
  test('they replace the first reaction only and open the answer; every other line stays', () => {
    const s = typed(begin(), '早く終わらせたい', [sooner], 'できるだけ早く進めたいのですね。');
    const before = keys(s);
    expect(before.slice(0, 2)).toEqual(['aiReply', 'paceFaster']);
    const voice = voiceRequest(s)!;
    const after = converse(s, {
      type: 'voiced',
      entryId: voice.entryId,
      text: 'できるだけ早く、ひと通り覚えてしまいたいのですね。',
    });
    expect(keys(after)).toEqual(['aiSaid', ...before.filter((k) => k !== 'aiReply')]);
    expect(keys(after)).toContain('paceFaster');
    expect(lastLines(after)[0].params).toEqual({
      text: 'できるだけ早く、ひと通り覚えてしまいたいのですね。',
    });
    expect(currentAsk(after)).toEqual(currentAsk(s));
    // Done: no second call for the same answer, nothing hidden.
    expect(voiceRequest(after)).toBeNull();
    expect(voiceHidden(after)).toBeNull();
  });

  test('none usable (failed, offline, refused): the templates stay', () => {
    const s = typed(begin(), '早く終わらせたい', [sooner]);
    const after = converse(s, { type: 'voiced', entryId: voiceRequest(s)!.entryId, text: null });
    expect(keys(after)).toEqual(keys(s));
    expect(voiceRequest(after)).toBeNull();
    expect(voiceHidden(after)).toBeNull();
  });

  test('an answer for another entry, or after the learner did something else, is dropped', () => {
    const s = typed(begin(), '早く終わらせたい', [sooner]);
    const { entryId } = voiceRequest(s)!;
    expect(converse(s, { type: 'voiced', entryId: entryId - 1, text: 'x' })).toBe(s);
    const tapped = settle(converse(s, { type: 'recommended' }));
    expect(voiceRequest(tapped)).toBeNull();
    const late = converse(tapped, { type: 'voiced', entryId, text: '早く終えたいのですね。' });
    expect(late).toBe(tapped);
  });
});

describe('one acknowledgement', () => {
  test('the AI\'s reaction with a wish to finish sooner: no "Got it." after it', () => {
    const s = typed(
      begin(),
      'I want to finish sooner',
      [sooner],
      "You'd like to get there quicker.",
    );
    expect(keys(s)).toContain('aiReply');
    expect(keys(s)).not.toContain('noted');
  });

  test('without a reaction: "Got it." once', () => {
    const s = typed(begin(), 'I want to finish sooner', [sooner]);
    expect(keys(s).filter((k) => k === 'noted')).toHaveLength(1);
  });
});

describe("a wish for short sessions (the reason is the app's own line)", () => {
  const short: Understood = {
    kind: 'preference',
    preference: 'prefersShortSessions',
    origin: 'learner',
  };

  test("at the efficient recommendation: why it already is short, with the plan's own time", () => {
    const s = typed(begin(), '短めがいいです', [short], 'なるべく短い時間で進めたいのですね。');
    expect(lastLines(s)).toContainEqual({ key: 'shortAlready', params: { minutes: 15 } });
    // The AI's reaction may open it; the reason stays.
    const voice = voiceRequest(s)!;
    expect(voice.following.map((l) => l.key)).toContain('shortAlready');
  });

  test('without the AI\'s reaction too ("Got it." then the reason)', () => {
    const s = typed(begin(), 'short sessions please', [short]);
    expect(keys(s)).toEqual(expect.arrayContaining(['noted', 'shortAlready']));
  });

  test("with the learner's own exact time: not said (the time is theirs, not the recommendation)", () => {
    let s = typed(begin(), '20分で', [
      { kind: 'set', slot: 'minutes', value: 20, certainty: 'firm', origin: 'learner' },
    ]);
    s = typed(s, '短めがいいな', [short]);
    expect(keys(s)).not.toContain('shortAlready');
  });

  test("only when the engine found more time wouldn't make all words sooner", () => {
    for (const facts of ['noEfficient', 'noCompletion'] as const) {
      allWordsFacts = facts;
      const s = typed(begin(), '短めがいいです', [short]);
      expect(currentPlan(s)).not.toBeNull();
      expect(keys(s)).not.toContain('shortAlready');
    }
  });

  test('faster progress on most words stays its own line (not contradicted)', () => {
    const s = typed(begin(), '短めがいいです', [short]);
    const all = currentPlan(s)!.plan.allWords!;
    expect(all.faster!.minutes).toBeGreaterThan(all.efficient!.minutes);
    // The reason is about all words only; the proposal's own lines carry the faster option.
    const line = lastLines(s).find((l) => l.key === 'shortAlready')!;
    expect(line.params).toEqual({ minutes: 15 });
  });

  test('another wish: not said', () => {
    const s = typed(begin(), 'I want to finish sooner', [sooner]);
    expect(keys(s)).not.toContain('shortAlready');
  });
});

describe('a tentative limit', () => {
  test('「20分以上は無理かな」 with a 15-minute plan: asked, never "already so"', () => {
    const s = typed(begin(), '20分以上は無理かな', [limit(20, 'hedged')]);
    expect(keys(s)).toContain('limitAsk');
    expect(keys(s)).not.toContain('alreadySo');
    expect(s.ledger.limit.value).toBeNull();
    expect(s.ledger.suggestions.limit?.value).toBe(20);
    expect(currentAsk(s)?.kind).toBe('whatIf');
  });

  test("a yes makes it the learner's limit, said so; the plan stays within it", () => {
    let s = typed(begin(), '20分以上は無理かな', [limit(20, 'hedged')]);
    s = settle(converse(s, { type: 'whatIfYes' }));
    expect(s.ledger.limit).toMatchObject({ value: 20, origin: 'learner', confirmed: true });
    expect(keys(s)).toContain('ackLimit');
    expect(keys(s)).not.toContain('ackRecommended');
    expect(currentPlan(s)!.plan.minutes).toBe(15);
  });

  test('a no keeps nothing', () => {
    let s = typed(begin(), '20分以上は無理かな', [limit(20, 'hedged')]);
    s = converse(s, { type: 'whatIfNo' });
    expect(s.ledger.limit.value).toBeNull();
    expect(s.ledger.suggestions).toEqual({});
  });
});
