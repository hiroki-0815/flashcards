// A coach message laid out in parts (P5, approved 2026-12-11): the main recommendation first,
// then the plan's dates as a small card (not sentences), then notes (provisional, other words'
// reviews), then the other option (a faster plan, or why more time doesn't help). The lines
// stay as they are (the transcript and the AI read them as sentences); only the screen groups.
import type { Line } from './planConversation';

/** The plan's dates, from its milestone lines' values (each null when not said). */
export type DatesCard = {
  /** The daily time the dates are for (from the plan's lead line), or null. */
  minutes: number | null;
  d90: string | null;
  /** 95%: a period by month (see PERIOD_PARAMS), as its runs can split. */
  d95: string | null;
  /**
   * Every word: a period (see PERIOD_PARAMS), 'none' (reliably not within a year at this time)
   * or 'unsure' (too little history to say).
   */
  all: string | 'none' | 'unsure' | null;
  /** The dates are a typical learner's (the message says why in its notes). */
  provisional: boolean;
};

export type MessagePart =
  | { kind: 'text'; lines: Line[] }
  | { kind: 'dates'; card: DatesCard }
  | { kind: 'notes'; lines: Line[] }
  | { kind: 'option'; lines: Line[] };

const DATE_KEYS = new Set([
  'allMilestones',
  'allMilestone90',
  'allWhen',
  'allWhenNone',
  'allWhenUnsure',
]);
const NOTE_KEYS = new Set(['allTypical', 'allOtherReviews', 'allOtherReviewsFill']);
const OPTION_KEYS = new Set(['allFaster', 'allFaster90', 'allNotSooner']);
const LEAD_KEYS = new Set(['allLead', 'allLeadChosen', 'allRoutine']);

/** The message's parts, in reading order; parts with nothing to show are left out. */
export function messageParts(lines: readonly Line[]): MessagePart[] {
  const text: Line[] = [];
  const notes: Line[] = [];
  const option: Line[] = [];
  let card: DatesCard | null = null;
  let minutes: number | null = null;
  for (const line of lines) {
    const params = line.params ?? {};
    if (LEAD_KEYS.has(line.key) && typeof params.minutes === 'number') minutes = params.minutes;
    if (DATE_KEYS.has(line.key)) {
      card ??= { minutes: null, d90: null, d95: null, all: null, provisional: false };
      if (typeof params.d90 === 'string') card.d90 = params.d90;
      if (typeof params.d95 === 'string') card.d95 = params.d95;
      if (line.key === 'allWhen' && typeof params.period === 'string') card.all = params.period;
      if (line.key === 'allWhenUnsure') card.all = 'unsure';
      if (line.key === 'allWhenNone') {
        card.all = 'none';
        if (typeof params.minutes === 'number') minutes = params.minutes;
      }
    } else if (NOTE_KEYS.has(line.key)) {
      notes.push(line);
    } else if (OPTION_KEYS.has(line.key)) {
      option.push(line);
    } else {
      text.push(line);
    }
  }
  // Just acknowledged ("Sure, 15 min a day."): the plan's lead needn't say the minutes again.
  const ack = text.find((l) => l.key === 'ackMinutes');
  const said = text.map((l) =>
    ack && l.key === 'allLeadChosen' && l.params?.minutes === ack.params?.minutes
      ? { key: 'allLeadWords', params: { words: l.params!.words } }
      : l,
  );
  const parts: MessagePart[] = [];
  if (said.length > 0) parts.push({ kind: 'text', lines: said });
  if (card) {
    card.minutes = minutes;
    card.provisional = notes.some((l) => l.key === 'allTypical');
    parts.push({ kind: 'dates', card });
  }
  if (notes.length > 0) parts.push({ kind: 'notes', lines: notes });
  if (option.length > 0) parts.push({ kind: 'option', lines: option });
  return parts;
}
