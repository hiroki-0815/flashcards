// The memory outlook as the learner reads it (M3). Requirements: the memorization period comes
// first, then the target (percent and words), the deadline with why and what would work; loading,
// updating and unavailable estimates are handled; no chances or FSRS terms; a suggested amount
// of time is never called a minimum; suggestions apply only where the plan can change.
import { fireEvent, render, screen } from '@testing-library/react-native';

import '@/lib/i18n';

import { addDays, toDayKey } from '../goalPlan';
import type { Outlook } from '../memorizationOutlook';
import type { OutlookState } from '../useMemorizationOutlook';
import { MemorizationOutlookView, OutlookLine, TargetChoice } from './MemorizationOutlookView';

const TODAY = toDayKey(new Date(2026, 11, 7, 9, 0)); // Mon, Dec 7
const DEADLINE = addDays(TODAY, 30); // Wed, Jan 6

const outlook = (over: Partial<Outlook> = {}): Outlook => ({
  target: 0.9,
  totalWords: 50,
  targetWords: 45,
  period: { kind: 'range', likely: addDays(TODAY, 45), late: addDays(TODAY, 60) },
  firstLearning: { likely: addDays(TODAY, 20), late: addDays(TODAY, 22) },
  maintenanceMinutes: 6,
  deadline: null,
  notes: [],
  ...over,
});
const ready = (over: Partial<Outlook> = {}): OutlookState => ({
  status: 'ready',
  outlook: outlook(over),
});
const unlikely = (over: Partial<Outlook> = {}) =>
  ready({
    deadline: {
      day: DEADLINE,
      estimable: true,
      likelihood: 'unlikely',
      reason: 'both',
      realisticWords: 31,
      alternatives: [
        { kind: 'moreMinutes', minutesPerDay: 25, chance: 0.84 },
        { kind: 'laterDay', day: addDays(TODAY, 50), chance: 0.82 },
        { kind: 'fewerWords', words: 35, chance: 0.81 },
      ],
    },
    ...over,
  });

const text = (id: string) => screen.getByTestId(id);

describe('what it says', () => {
  test('the likely day, how late it may be, and the target as percent and words', async () => {
    await render(<MemorizationOutlookView state={ready()} />);
    expect(text('outlook-target')).toHaveTextContent(
      'Goal: memory established for 90% of the words (45 of 50)',
    );
    expect(text('outlook-likely')).toHaveTextContent('Likely around Thu, Jan 21');
    expect(text('outlook-late')).toHaveTextContent('Possibly as late as Fri, Feb 5');
  });

  test('one word reads correctly too', async () => {
    await render(<MemorizationOutlookView state={ready({ totalWords: 1, targetWords: 1 })} />);
    expect(text('outlook-target')).toHaveTextContent(
      'Goal: memory established for 90% of the words (1 of 1)',
    );
  });

  test('the same likely and late day: said once', async () => {
    const day = addDays(TODAY, 45);
    await render(
      <MemorizationOutlookView
        state={ready({ period: { kind: 'range', likely: day, late: day } })}
      />,
    );
    expect(screen.queryByTestId('outlook-late')).toBeNull();
  });

  test('a late day beyond the year is not invented', async () => {
    await render(
      <MemorizationOutlookView
        state={ready({ period: { kind: 'range', likely: addDays(TODAY, 45), late: null } })}
      />,
    );
    expect(text('outlook-late')).toHaveTextContent('Possibly much later');
  });

  test.each([
    [{ kind: 'reached' } as const, 'Already reached'],
    [{ kind: 'notWithinYear' } as const, 'Not within a year at this daily time'],
    [
      { kind: 'cannotEstimate' } as const,
      "For this many words, when every last one is established can't be estimated yet",
    ],
  ])('no date (%p): said plainly', async (period, said) => {
    await render(<MemorizationOutlookView state={ready({ period })} />);
    expect(text('outlook-period')).toHaveTextContent(new RegExp(`^${said}`));
    expect(screen.queryByTestId('outlook-likely')).toBeNull();
  });

  test('first learning and maintenance come after, as secondary lines', async () => {
    await render(<MemorizationOutlookView state={ready()} />);
    expect(text('outlook-first-learning')).toHaveTextContent(
      'Every word studied once: around Sun, Dec 27',
    );
    expect(text('outlook-maintenance')).toHaveTextContent(
      'After that, about 6 min a day keeps them (with your other reviews)',
    );
  });

  test('first learning is left out where the screen already shows it', async () => {
    await render(<MemorizationOutlookView state={ready()} showFirstLearning={false} />);
    expect(screen.queryByTestId('outlook-first-learning')).toBeNull();
    expect(text('outlook-maintenance')).toBeOnTheScreen();
  });

  test('each caveat in plain words', async () => {
    await render(
      <MemorizationOutlookView
        state={ready({ notes: ['newLearner', 'highTarget', 'wideRange'] })}
      />,
    );
    expect(text('outlook-note-newLearner')).toHaveTextContent(
      'This gets more accurate as you review: it doesn’t know your memory well yet.',
    );
    expect(text('outlook-note-highTarget')).toHaveTextContent(
      'The last few words are usually the hardest and can take much longer.',
    );
    expect(text('outlook-note-wideRange')).toHaveTextContent(
      'It may take quite a bit longer than the likely date.',
    );
  });
});

describe('the deadline', () => {
  test.each([
    ['likely' as const, 'Likely by Wed, Jan 6'],
    ['possible' as const, 'Possible by Wed, Jan 6, but not certain'],
  ])('%p', async (likelihood, said) => {
    await render(
      <MemorizationOutlookView
        state={ready({
          deadline: {
            day: DEADLINE,
            estimable: true,
            likelihood,
            reason: likelihood === 'likely' ? null : 'time',
            realisticWords: 44,
            alternatives: [],
          },
        })}
      />,
    );
    expect(text('outlook-deadline')).toHaveTextContent(said);
    expect(screen.queryByTestId('outlook-alternatives')).toBeNull();
  });

  // P7 (2026-12-11): every later day is checked by the engine; none likely within the year is
  // said, not left out silently.
  test('not likely and no later day within the year: said', async () => {
    await render(
      <MemorizationOutlookView
        state={unlikely({
          deadline: {
            day: DEADLINE,
            estimable: true,
            likelihood: 'unlikely',
            reason: 'consolidation',
            realisticWords: 31,
            alternatives: [],
          },
        })}
      />,
    );
    expect(text('outlook-no-later-day')).toHaveTextContent(
      'With the current plan, no deadline within a year looks likely.',
    );
  });

  test('a later day offered, or a likely deadline: no such line', async () => {
    await render(<MemorizationOutlookView state={unlikely()} />);
    expect(screen.queryByTestId('outlook-no-later-day')).toBeNull();
    await render(
      <MemorizationOutlookView
        state={ready({
          deadline: {
            day: DEADLINE,
            estimable: true,
            likelihood: 'likely',
            reason: null,
            realisticWords: 50,
            alternatives: [],
          },
        })}
      />,
    );
    expect(screen.queryByTestId('outlook-no-later-day')).toBeNull();
  });

  test('unlikely: what is realistic by then, why, and what would work', async () => {
    await render(<MemorizationOutlookView state={unlikely()} />);
    expect(text('outlook-deadline')).toHaveTextContent(
      'Unlikely by Wed, Jan 6: about 31 words by then',
    );
    expect(text('outlook-reason')).toHaveTextContent(
      'More time a day would help, but memory also needs more days to settle.',
    );
    expect(text('outlook-alt-moreMinutes')).toHaveTextContent(
      '25 min a day: more reviews fit in, so words settle sooner',
    );
    expect(text('outlook-alt-laterDay')).toHaveTextContent(
      'Until Tue, Jan 26: gives your memory time to settle',
    );
    expect(text('outlook-alt-fewerWords')).toHaveTextContent(
      'About 35 words: each gets more reviews',
    );
  });

  test.each([
    ['time' as const, 'The daily time is what holds it back.'],
    [
      'consolidation' as const,
      'Memory needs more days to settle. More time a day wouldn’t change much.',
    ],
  ])('the reason %p is told apart', async (reason, said) => {
    const state = unlikely();
    if (state.status !== 'ready' || !state.outlook.deadline?.estimable) throw new Error();
    state.outlook.deadline.reason = reason;
    await render(<MemorizationOutlookView state={state} />);
    expect(text('outlook-reason')).toHaveTextContent(said);
  });

  test('a deadline the engine cannot judge says so, with no likelihood', async () => {
    await render(
      <MemorizationOutlookView
        state={ready({ target: 1, deadline: { day: DEADLINE, estimable: false } })}
      />,
    );
    expect(text('outlook-deadline')).toHaveTextContent(
      "Whether every word is established by Wed, Jan 6 can't be estimated yet.",
    );
    expect(screen.queryByTestId('outlook-reason')).toBeNull();
  });

  test('no chances, no FSRS terms, and a suggested time is never called a minimum', async () => {
    await render(
      <MemorizationOutlookView
        state={unlikely({ notes: ['newLearner', 'highTarget', 'wideRange'] })}
      />,
    );
    expect(text('outlook')).not.toHaveTextContent(
      /\d+ ?% (chance|likely|sure)|probab|stability|retention|FSRS|simulat|minimum|at least/i,
    );
  });
});

describe('suggestions', () => {
  test('where the plan can change, tapping a suggestion uses it', async () => {
    const minutes: number[] = [];
    const days: string[] = [];
    await render(
      <MemorizationOutlookView
        state={unlikely()}
        onApplyMinutes={(m) => minutes.push(m)}
        onApplyDay={(d) => days.push(d)}
      />,
    );
    await fireEvent.press(screen.getByRole('button', { name: /^25 min a day/ }));
    await fireEvent.press(screen.getByRole('button', { name: /^Until Tue, Jan 26/ }));
    expect(minutes).toEqual([25]);
    expect(days).toEqual([addDays(TODAY, 50)]);
    // Fewer words is chosen word by word elsewhere: shown, not a button.
    expect(screen.queryByRole('button', { name: /^About 35 words/ })).toBeNull();
  });

  test('where the plan is only shown, suggestions are not buttons', async () => {
    await render(<MemorizationOutlookView state={unlikely()} />);
    expect(screen.queryByRole('button', { name: /min a day/ })).toBeNull();
    expect(text('outlook-alt-moreMinutes')).toBeOnTheScreen();
  });
});

describe('while it is worked out', () => {
  test('the first time: says it is working it out', async () => {
    await render(<MemorizationOutlookView state={{ status: 'loading', previous: null }} />);
    expect(text('outlook-loading')).toHaveTextContent('Working out the outlook…');
    expect(screen.queryByTestId('outlook-target')).toBeNull();
  });

  test('after a change: the last outlook stays, marked as updating, its suggestions not tappable', async () => {
    const previous = unlikely();
    if (previous.status !== 'ready') throw new Error();
    const applied: number[] = [];
    await render(
      <MemorizationOutlookView
        state={{ status: 'loading', previous: previous.outlook }}
        onApplyMinutes={(m) => applied.push(m)}
      />,
    );
    expect(text('outlook-updating')).toHaveTextContent('Updating…');
    expect(text('outlook-likely')).toHaveTextContent('Likely around Thu, Jan 21');
    // A suggestion for the old choices would be wrong for the new ones.
    expect(screen.queryByRole('button', { name: /min a day/ })).toBeNull();
    expect(applied).toEqual([]);
  });

  test('once ready, no longer marked as updating', async () => {
    await render(<MemorizationOutlookView state={ready()} />);
    expect(screen.queryByTestId('outlook-updating')).toBeNull();
    expect(screen.queryByTestId('outlook-loading')).toBeNull();
  });

  test('it could not be worked out: said, without a date', async () => {
    await render(<MemorizationOutlookView state={{ status: 'failed' }} />);
    expect(text('outlook-failed')).toHaveTextContent("The outlook can't be worked out right now.");
    expect(screen.queryByTestId('outlook-likely')).toBeNull();
  });
});

describe("Today's one line", () => {
  test('the likely day for the goal’s target', async () => {
    await render(<OutlookLine state={ready({ target: 0.95 })} />);
    expect(text('goal-outlook')).toHaveTextContent(
      'Memory established (95%): likely around Thu, Jan 21',
    );
  });

  test.each([
    [{ kind: 'reached' } as const, 'Memory established (90%): reached'],
    [
      { kind: 'notWithinYear' } as const,
      'Memory established (90%): not within a year at this pace',
    ],
  ])('%p', async (period, said) => {
    await render(<OutlookLine state={ready({ period })} />);
    expect(text('goal-outlook')).toHaveTextContent(said);
  });

  test('nothing while loading, after a failure, or with no estimate', async () => {
    await render(<OutlookLine state={{ status: 'loading', previous: null }} />);
    expect(screen.queryByTestId('goal-outlook')).toBeNull();
    await render(<OutlookLine state={{ status: 'failed' }} />);
    expect(screen.queryByTestId('goal-outlook')).toBeNull();
    await render(<OutlookLine state={ready({ period: { kind: 'cannotEstimate' } })} />);
    expect(screen.queryByTestId('goal-outlook')).toBeNull();
  });
});

describe('the target choice', () => {
  test('90%, 95% and 100%, the chosen one selected; tapping another chooses it', async () => {
    const chosen: number[] = [];
    await render(<TargetChoice target={0.95} onChange={(t) => chosen.push(t)} />);
    expect(screen.getByTestId('target-95')).toBeSelected();
    expect(screen.getByTestId('target-90')).not.toBeSelected();
    await fireEvent.press(screen.getByTestId('target-100'));
    expect(chosen).toEqual([1]);
  });

  test('shown only (a saved goal): not changeable there', async () => {
    await render(<TargetChoice target={0.9} />);
    expect(screen.getByTestId('target-100')).toBeDisabled();
  });
});
