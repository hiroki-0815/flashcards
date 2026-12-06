// Light taps the hand can feel: confirms a flip or an answer without looking.
import * as Haptics from 'expo-haptics';

const quietly = (promise: Promise<void>) => void promise.catch(() => {});

/** Turning a card over. */
export const flipFeedback = () => quietly(Haptics.selectionAsync());
/** An answer was saved. */
export const answerFeedback = () => quietly(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
/** The session is over (done or time up). */
export const sessionEndFeedback = () =>
  quietly(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
/** A goal achieved. */
export const achievementFeedback = () =>
  quietly(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
