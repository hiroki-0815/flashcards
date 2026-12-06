import { useEffect, useMemo, useState } from 'react';

import type { RevealStep } from './coachPacing';

const instant = (step: RevealStep) => step.kind === 'learner' || step.delayMs <= 0;

/**
 * Shows the conversation one bubble at a time: the learner's answers at once, each coach line
 * after its typing pause (with the typing indicator meanwhile). Steps are only ever added at
 * the end; whatever was shown stays shown.
 */
export function useReveal(steps: readonly RevealStep[]) {
  // Steps shown after their pause; the ones without a pause that follow show with them.
  const [timed, setTimed] = useState(0);
  let visible = Math.min(timed, steps.length);
  while (visible < steps.length && instant(steps[visible])) visible++;
  const next = visible < steps.length ? steps[visible] : null;
  const delay = next?.kind === 'line' ? next.delayMs : 0;

  useEffect(() => {
    if (delay <= 0) return;
    const timer = setTimeout(() => setTimed(visible + 1), delay);
    return () => clearTimeout(timer);
  }, [visible, delay]);

  // How many lines of each coach entry are visible.
  return useMemo(() => {
    const linesShown = new Map<number, number>();
    for (const step of steps.slice(0, visible)) {
      if (step.kind === 'line') linesShown.set(step.entryId, step.line + 1);
    }
    return {
      /** Lines of a coach entry visible now. */
      linesOf: (entryId: number) => linesShown.get(entryId) ?? 0,
      /** The coach is "typing" its next line. */
      typing: delay > 0,
    };
  }, [steps, visible, delay]);
}
