import { useCallback, useRef, useState } from 'react';

import type { ReviewGrade } from './scheduler';

/** Where a session's queue stands right after an answer. */
export type QueueStep<T> = { queue: readonly T[]; index: number };

/**
 * Where a session is: which card, and whether its answer is showing. `onAnswer` saves the
 * learner's grade (on tap, so an interruption loses nothing) with where the queue now stands;
 * then the next card comes. A card answered "Again" goes back to the end of the session.
 * `startIndex` continues a resumed session. `onePass`: every card once, "Again" does not
 * bring it back (a final check).
 */
export function useStudySession<T>(
  cards: readonly T[],
  onAnswer: (card: T, grade: ReviewGrade, next: QueueStep<T>) => void,
  startIndex = 0,
  onePass = false,
) {
  const [queue, setQueue] = useState<readonly T[]>(cards);
  const [index, setIndex] = useState(startIndex);
  const [flipped, setFlipped] = useState(false);
  // A quick double tap must not grade the same card twice (refs update before re-render).
  const answeredIndex = useRef(-1);

  const flip = useCallback(() => setFlipped((f) => !f), []);
  const answer = useCallback(
    (grade: ReviewGrade) => {
      if (index >= queue.length || answeredIndex.current === index) return;
      answeredIndex.current = index;
      const card = queue[index];
      const nextQueue = grade === 'again' && !onePass ? [...queue, card] : queue;
      onAnswer(card, grade, { queue: nextQueue, index: index + 1 });
      setQueue(nextQueue);
      setIndex(index + 1);
      setFlipped(false);
    },
    [queue, index, onAnswer, onePass],
  );

  return {
    card: index < queue.length ? queue[index] : null,
    queue,
    index,
    /** 1-based position of the current card, for "3 / 12" (cards to come back count too). */
    position: index + 1,
    total: queue.length,
    /** How many different cards have been answered so far. */
    answeredCount: new Set(queue.slice(0, index)).size,
    flipped,
    finished: index >= queue.length,
    flip,
    answer,
  };
}
