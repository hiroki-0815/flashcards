// Study Coach, words first (P4): the coach's lines and the learner's answers as text. Pure
// apart from the translation function it is given.
import type { TFunction } from 'i18next';

import type { DayKey } from '../goalPlan';
import type { PeriodRange } from '../components/useFormatPeriod';
import { DATE_PARAMS, PERIOD_PARAMS, type Line, type Said } from './planConversation';

/** A period line value (`likely/late`, see PERIOD_PARAMS) as a range. */
export function parsePeriod(value: string): PeriodRange {
  const [likely, late] = value.split('/');
  return { likely, late: late || null };
}

/** A coach line as text: dates in the app's format, periods by month. */
export function lineText(
  line: Line,
  t: TFunction,
  formatDay: (day: DayKey) => string,
  formatPeriod: (range: PeriodRange) => string = (range) => formatDay(range.likely),
): string {
  if (line.key === 'aiReply') return String(line.params?.text ?? '');
  // M4.4: the AI's reaction (no numbers; checked on the server and in explainPlan.ts).
  if (line.key === 'aiSaid') return String(line.params?.text ?? '');
  const values: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(line.params ?? {})) {
    if (typeof value === 'string' && PERIOD_PARAMS.includes(name) && value) {
      values[name] = formatPeriod(parsePeriod(value));
    } else {
      values[name] =
        DATE_PARAMS.includes(name) && typeof value === 'string' && value ? formatDay(value) : value;
    }
  }
  // Keys are checked by the coach tests (every key renders in both languages).
  return t(`planCoach.${line.key}` as never, values);
}

/** What the learner said, as their bubble shows it. */
export function saidText(
  said: Said,
  t: TFunction,
  formatDay: (day: DayKey) => string,
  placeName: (id: string) => string,
): string {
  switch (said.kind) {
    case 'text':
      return said.text;
    case 'places':
      return said.placeIds.map(placeName).join(t('planCoach.listSeparator'));
    case 'minutes':
      return t('planCoach.saidMinutes', { minutes: said.minutes });
    case 'deadline':
      return formatDay(said.day);
    case 'reminders':
      return said.times.length === 0
        ? t('planCoach.saidNoReminders')
        : said.times.join(t('planCoach.listSeparator'));
    case 'accept':
      return said.deadline
        ? t('planCoach.saidAcceptDeadline', {
            minutes: said.minutes,
            date: formatDay(said.deadline),
          })
        : t('planCoach.saidAccept', { minutes: said.minutes });
    case 'choice':
      return t(CHOICE_LABEL[said.choice]);
  }
}

const CHOICE_LABEL = {
  start: 'planCoach.saidStart',
  recommended: 'planCoach.saidRecommended',
  lessTime: 'planCoach.saidLessTime',
  sooner: 'planCoach.saidSooner',
  deadline: 'planCoach.saidDeadline',
  noDeadline: 'planCoach.saidNoDeadline',
  changeTime: 'planCoach.saidChangeTime',
  changeReminders: 'planCoach.saidChangeReminders',
  whatIfYes: 'planCoach.saidWhatIfYes',
  whatIfNo: 'planCoach.saidWhatIfNo',
  restartYes: 'planCoach.saidRestartYes',
  restartNo: 'planCoach.saidRestartNo',
  retry: 'planCoach.saidRetry',
} as const satisfies Record<Extract<Said, { kind: 'choice' }>['choice'], string>;
