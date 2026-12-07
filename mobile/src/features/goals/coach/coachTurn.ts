// Study Coach v5 (interpret-goal "coach turn"): the context the AI gets with a typed message,
// and how its reply is shown. Pure. The AI sees the recent conversation, the draft, the
// learner's preferences and the planning engine's numbers as facts with ids; it never sees
// folder names or card words. Its reply may name a number only as {{fact id}}, filled in here
// from the same facts, so every number shown comes from the engine.
import type { DayKey } from '../goalPlan';
import {
  dayOf,
  OWN_PACE,
  type CoachAnswers,
  type CoachAsk,
  type CoachEntry,
  type CoachFacts,
  type CoachOption,
} from './coachState';

export const MAX_HISTORY = 8;
const MAX_HISTORY_TEXT = 400;

export type TurnFact =
  | { id: string; kind: 'date'; value: DayKey }
  | { id: string; kind: 'minutes' | 'words' | 'percent'; value: number }
  | { id: string; kind: 'times'; value: string[] };
export type TurnStep = 'deadline' | 'minutes' | 'reminders' | 'plan' | 'fix' | 'offer' | 'whatIf';

/** What the coach is waiting for, for the AI (null: typing is not taken). */
export function stepOf(ask: CoachAsk | null): TurnStep | null {
  switch (ask?.kind) {
    case 'question':
      return ask.slot === 'places' ? null : ask.slot;
    case 'plan':
    case 'fix':
    case 'offer':
    case 'whatIf':
      return ask.kind;
    default:
      return null;
  }
}

/** The answers so far, without which folders (only that they are chosen). */
export function turnDraft(answers: CoachAnswers) {
  return {
    foldersChosen: (answers.placeIds?.length ?? 0) > 0,
    ...(answers.deadline !== undefined ? { deadline: answers.deadline } : {}),
    ...(answers.minutes !== undefined ? { minutes: answers.minutes } : {}),
    ...(answers.reminderTimes !== undefined ? { reminderTimes: answers.reminderTimes } : {}),
  };
}

/** Starter plans as the AI sees them (ids, daily time, estimate; never words). */
export function turnOptions(options: CoachOption[]) {
  return options.slice(0, 6).map((o) => ({
    id: o.id,
    deadline: o.change.deadline ?? OWN_PACE,
    minutes: o.minutes,
    finish: o.finishOn,
    newToday: o.newToday,
  }));
}

/** The engine's numbers the AI may point at, each with an id. */
export function turnFacts(
  answers: CoachAnswers,
  facts: CoachFacts,
  options: CoachOption[],
): TurnFact[] {
  const list: TurnFact[] = [
    { id: 'library.words', kind: 'words', value: facts.library.total },
    { id: 'library.established', kind: 'words', value: facts.library.established },
    { id: 'library.dueToday', kind: 'words', value: facts.library.dueToday },
    { id: 'retention', kind: 'percent', value: facts.library.retention },
  ];
  const { places, plan } = facts;
  if (places) {
    list.push(
      { id: 'selection.words', kind: 'words', value: places.total },
      { id: 'selection.notStarted', kind: 'words', value: places.notStarted },
      { id: 'selection.dueToday', kind: 'words', value: places.dueToday },
    );
  }
  const day = dayOf(answers.deadline);
  if (day) list.push({ id: 'draft.deadline', kind: 'date', value: day });
  if (typeof answers.minutes === 'number') {
    list.push({ id: 'draft.minutes', kind: 'minutes', value: answers.minutes });
  }
  if (answers.reminderTimes?.length) {
    list.push({ id: 'draft.reminders', kind: 'times', value: answers.reminderTimes });
  }
  if (plan) {
    list.push(
      { id: 'plan.newPerDay', kind: 'words', value: plan.dailyNew },
      { id: 'plan.newToday', kind: 'words', value: plan.todayNew },
      { id: 'plan.busiest', kind: 'minutes', value: plan.busiestMinutes },
    );
    const finish = plan.ownPace ? plan.ownPace.finishOn : (answers.journey?.finishOn ?? day);
    if (finish) list.push({ id: 'plan.finish', kind: 'date', value: finish });
    if (plan.minutesNeeded !== null) {
      list.push({ id: 'plan.minutesNeeded', kind: 'minutes', value: plan.minutesNeeded });
    }
  }
  if (facts.suggestedDeadline) {
    list.push({ id: 'suggested.deadline', kind: 'date', value: facts.suggestedDeadline });
  }
  for (const o of options.slice(0, 6)) {
    list.push({ id: `${o.id}.minutes`, kind: 'minutes', value: o.minutes });
    list.push({ id: `${o.id}.newToday`, kind: 'words', value: o.newToday });
    if (o.finishOn) list.push({ id: `${o.id}.finish`, kind: 'date', value: o.finishOn });
  }
  return list.slice(0, 40);
}

/**
 * The recent conversation for the AI, oldest first: each entry as `render` shows it (with
 * folder names left out). A message the coach refused as being about folders is left out
 * too: it never went to the AI, and may name one.
 */
export function turnHistory(
  entries: readonly CoachEntry[],
  render: (entry: CoachEntry) => string | null,
): { from: 'coach' | 'learner'; text: string }[] {
  const kept: { from: 'coach' | 'learner'; text: string }[] = [];
  entries.forEach((entry, i) => {
    const next = entries[i + 1];
    if (
      entry.from === 'learner' &&
      next?.from === 'coach' &&
      next.lines.some((l) => l.key === 'notReadFolders')
    ) {
      return;
    }
    const text = render(entry)?.trim();
    if (text) kept.push({ from: entry.from, text: text.slice(0, MAX_HISTORY_TEXT) });
  });
  return kept.slice(-MAX_HISTORY);
}

export type FactFormat = {
  day: (day: DayKey) => string;
  minutes: (minutes: number) => string;
  words: (count: number) => string;
  percent: (value: number) => string;
  times: (times: string[]) => string;
};

/**
 * The AI's reply with its {{fact id}} filled in from the facts; null if it names one that was
 * not sent (the reply is then not shown). The server checked the rest of the words.
 */
export function fillReply(reply: string, facts: TurnFact[], format: FactFormat): string | null {
  const byId = new Map(facts.map((f) => [f.id, f]));
  let unknown = false;
  const text = reply.replace(/\{\{([^{}]{1,60})\}\}/g, (_, id: string) => {
    const fact = byId.get(id.trim());
    if (!fact) {
      unknown = true;
      return '';
    }
    switch (fact.kind) {
      case 'date':
        return format.day(fact.value);
      case 'minutes':
        return format.minutes(fact.value);
      case 'words':
        return format.words(fact.value);
      case 'percent':
        return format.percent(fact.value);
      case 'times':
        return format.times(fact.value);
    }
  });
  if (unknown || /[{}]/.test(text)) return null;
  return text.trim() || null;
}
