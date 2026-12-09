// Study Coach, words first (P4): the coach's own options, typed ("I don't have that much time",
// "faster please", "I have an exam"), read on the phone so they need no AI call and work
// offline. Text with a value ("15 min", "by 12/20") or a question is left to the usual reading
// (an answer applied, a question previewed), so a value is never lost.
import { plainQuotes } from '@/lib/text';

import { isQuestion } from '../coach/coachIntent';

export type PlanIntent = 'lessTime' | 'sooner' | 'askDeadline';

const fold = (text: string) => plainQuotes(text).normalize('NFKC').toLowerCase().trim();

/** Digits or words for an amount of time or a day: a value, not just an intent. */
const VALUE =
  /\d|\b(minutes?|mins?|hours?|half an hour|monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|next|week|weeks|month|months)\b|[月火水木金土日]曜|来週|来月|明日|時間半|分/u;

const PATTERNS: [PlanIntent, RegExp][] = [
  [
    'askDeadline',
    /\b(deadline|exam|test|due date|by a (certain )?date)\b|締め切り|締切|期限|試験|テスト|検定|までに覚え/u,
  ],
  [
    'lessTime',
    /\b(less time|not (that|so) much time|don'?t have (that|so) much time|too (long|much)|shorter|i'?m busy|no time)\b|時間がない|時間が取れない|そんなに時間|時間が足りない|短く|短め|少なめ|忙しい|長すぎ/u,
  ],
  [
    'sooner',
    /\b(sooner|faster|quicker|earlier|more quickly|speed (it )?up)\b|早く|速く|早め|急ぎ|急いで/u,
  ],
];

/** The option a typed message asks for, or null (read the usual way). */
export function readPlanIntent(text: string): PlanIntent | null {
  const folded = fold(text);
  if (!folded || isQuestion(text) || VALUE.test(folded)) return null;
  return PATTERNS.find(([, pattern]) => pattern.test(folded))?.[0] ?? null;
}
