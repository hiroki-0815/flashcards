import { useCallback, useState } from 'react';

/**
 * Where a session is: which card, and whether its answer is showing. Pure UI state; from
 * Task 4.3 each rating is also saved as it is tapped.
 */
export function useStudySession<T>(cards: readonly T[]) {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);

  const flip = useCallback(() => setFlipped((f) => !f), []);
  const next = useCallback(() => {
    setIndex((i) => Math.min(i + 1, cards.length));
    setFlipped(false);
  }, [cards.length]);

  return {
    card: index < cards.length ? cards[index] : null,
    /** 1-based position of the current card, for "3 / 12". */
    position: index + 1,
    total: cards.length,
    flipped,
    finished: index >= cards.length,
    flip,
    next,
  };
}
