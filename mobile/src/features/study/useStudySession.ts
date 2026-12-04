import { useCallback, useRef, useState } from 'react';

import type { ReviewGrade } from './scheduler';

/**
 * Where a session is: which card, and whether its answer is showing. `onAnswer` saves the
 * learner's grade (on tap, so an interruption loses nothing); then the next card comes.
 * A card answered "Again" goes back to the end of the session, until it is remembered.
 */
export function useStudySession<T>(
  cards: readonly T[],
  onAnswer: (card: T, grade: ReviewGrade) => void,
) {
  const [queue, setQueue] = useState<readonly T[]>(cards);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  // A quick double tap must not grade the same card twice (refs update before re-render).
  const answeredIndex = useRef(-1);

  const flip = useCallback(() => setFlipped((f) => !f), []);
  const answer = useCallback(
    (grade: ReviewGrade) => {
      if (index >= queue.length || answeredIndex.current === index) return;
      answeredIndex.current = index;
      const card = queue[index];
      onAnswer(card, grade);
      if (grade === 'again') setQueue((q) => [...q, card]);
      setIndex(index + 1);
      setFlipped(false);
    },
    [queue, index, onAnswer],
  );

  return {
    card: index < queue.length ? queue[index] : null,
    /** 1-based position of the current card, for "3 / 12" (cards to come back count too). */
    position: index + 1,
    total: queue.length,
    /** How many different cards the session has. */
    cardCount: cards.length,
    flipped,
    finished: index >= queue.length,
    flip,
    answer,
  };
}
