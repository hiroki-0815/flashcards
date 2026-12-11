// Study Coach v5 (interpret-goal "coach turn"): the context the AI gets with a typed message,
// and how its reply is shown. Pure. The AI sees the recent conversation, the draft, the
// learner's preferences and the planning engine's numbers as facts with ids; it never sees
// folder names or card words. Its reply may name a number only as {{fact id}}, filled in here
// from the same facts, so every number shown comes from the engine.
import type { DayKey } from '../goalPlan';
import { OWN_PACE, type CoachAnswers, type CoachOption } from './coachState';

export const MAX_HISTORY = 8;

export type TurnFact =
  | { id: string; kind: 'date'; value: DayKey }
  | { id: string; kind: 'minutes' | 'words' | 'percent'; value: number }
  | { id: string; kind: 'times'; value: string[] };
export type TurnStep = 'deadline' | 'minutes' | 'reminders' | 'plan' | 'fix' | 'offer' | 'whatIf';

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
