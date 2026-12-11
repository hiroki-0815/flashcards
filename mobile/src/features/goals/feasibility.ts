// How far ahead goals are planned. (The workload fit check and its alternatives that lived
// here were removed in P6: the memorization plan's own checks replaced them.)

/** Plans, estimates and alternatives look at most this far ahead (days). */
export const MAX_GOAL_DAYS = 365;
