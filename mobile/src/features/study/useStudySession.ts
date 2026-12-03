import { useCallback, useRef, useState } from 'react';

import type { ReviewGrade } from './scheduler';

/**
 * Where a session is: which card, and whether its answer is showing. `onAnswer` saves the
 * learner's grade (on tap, so an interruption loses nothing); then the next card comes.
 */
export function useStudySession<T>(
  cards: readonly T[],
  onAnswer: (card: T, grade: ReviewGrade) => void,
) {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  // A quick double tap must not grade the same card twice (refs update before re-render).
  const answeredIndex = useRef(-1);

  const flip = useCallback(() => setFlipped((f) => !f), []);
  const answer = useCallback(
    (grade: ReviewGrade) => {
      if (index >= cards.length || answeredIndex.current === index) return;
      answeredIndex.current = index;
      onAnswer(cards[index], grade);
      setIndex(index + 1);
      setFlipped(false);
    },
    [cards, index, onAnswer],
  );

  return {
    card: index < cards.length ? cards[index] : null,
    /** 1-based position of the current card, for "3 / 12". */
    position: index + 1,
    total: cards.length,
    flipped,
    finished: index >= cards.length,
    flip,
    answer,
  };
}
