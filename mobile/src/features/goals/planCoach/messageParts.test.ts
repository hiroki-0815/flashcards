// The coach's message layout (P5, approved 2026-12-11): the main recommendation, then the
// plan's dates as a card, then supporting notes, then the other option; nothing said twice.
import { messageParts } from './messageParts';
import type { Line } from './planConversation';

const lead: Line = { key: 'allLead', params: { minutes: 5, words: 100 } };
const dates: Line[] = [
  { key: 'allMilestones', params: { d90: '2027-02-16', d95: '2027-04-18/2027-05-30' } },
  { key: 'allWhen', params: { period: '2027-05-01/2027-06-20' } },
];
const typical: Line = { key: 'allTypical' };
const others: Line = { key: 'allOtherReviewsFill', params: { count: 157, minutes: 5 } };
const faster: Line = { key: 'allFaster', params: { minutes: 10, d90: '2027-01-25' } };

test('recommendation, dates card, notes, then the faster option, in that order', () => {
  const parts = messageParts([
    { key: 'selection', params: { name: '駅' } },
    typical,
    lead,
    ...dates,
    others,
    faster,
  ]);
  expect(parts.map((p) => p.kind)).toEqual(['text', 'dates', 'notes', 'option']);
  expect(parts[0]).toEqual({
    kind: 'text',
    lines: [{ key: 'selection', params: { name: '駅' } }, lead],
  });
  expect(parts[1]).toEqual({
    kind: 'dates',
    card: {
      minutes: 5,
      d90: '2027-02-16',
      d95: '2027-04-18/2027-05-30',
      all: '2027-05-01/2027-06-20',
      provisional: true,
    },
  });
  // The provisional explanation and the other words' reviews: notes, not the recommendation.
  expect(parts[2]).toEqual({ kind: 'notes', lines: [typical, others] });
  expect(parts[3]).toEqual({ kind: 'option', lines: [faster] });
});

test('the dates are said once: as the card, never also as sentences', () => {
  const parts = messageParts([lead, ...dates]);
  const asText = parts.flatMap((p) => (p.kind === 'dates' ? [] : p.lines.map((l) => l.key)));
  expect(asText).not.toContain('allMilestones');
  expect(asText).not.toContain('allWhen');
});

test('your own record: the card is not marked provisional', () => {
  const parts = messageParts([lead, ...dates]);
  expect(parts).toContainEqual(
    expect.objectContaining({
      kind: 'dates',
      card: expect.objectContaining({ provisional: false }),
    }),
  );
});

test('a changed daily time: the card is for the new time', () => {
  const parts = messageParts([
    { key: 'ackMinutes', params: { minutes: 15 } },
    { key: 'allLeadChosen', params: { minutes: 15, words: 100 } },
    ...dates,
  ]);
  expect(parts.find((p) => p.kind === 'dates')).toMatchObject({ card: { minutes: 15 } });
});

test('just acknowledged: the plan does not repeat the minutes the coach just said', () => {
  const ack: Line = { key: 'ackMinutes', params: { minutes: 15, words: 100 } };
  const parts = messageParts([ack, { key: 'allLeadChosen', params: { minutes: 15, words: 100 } }]);
  expect(parts[0]).toEqual({
    kind: 'text',
    lines: [ack, { key: 'allLeadWords', params: { words: 100 } }],
  });
  // Without the acknowledgement (or for another time) the lead keeps its minutes.
  const lead: Line = { key: 'allLeadChosen', params: { minutes: 15, words: 100 } };
  expect(messageParts([lead])[0]).toEqual({ kind: 'text', lines: [lead] });
});

test('no date for every word at this time: the card says so for that time', () => {
  const parts = messageParts([
    { key: 'allLeadChosen', params: { minutes: 5, words: 1000 } },
    { key: 'allMilestone90', params: { d90: '2027-09-01' } },
    { key: 'allWhenNone', params: { minutes: 5, words: 1000 } },
  ]);
  expect(parts.find((p) => p.kind === 'dates')).toMatchObject({
    card: { minutes: 5, d90: '2027-09-01', d95: null, all: 'none' },
  });
});

test('a message without plan dates stays one text bubble', () => {
  const lines: Line[] = [{ key: 'ackReminders' }, { key: 'finish' }];
  expect(messageParts(lines)).toEqual([{ kind: 'text', lines }]);
  expect(messageParts([])).toEqual([]);
});

test('too little history for an all-word date: the card says so, apart from "unlikely"', () => {
  const parts = messageParts([
    { key: 'allLeadChosen', params: { minutes: 5, words: 100 } },
    { key: 'allWhenUnsure' },
  ]);
  expect(parts.find((p) => p.kind === 'dates')).toMatchObject({ card: { all: 'unsure' } });
});
