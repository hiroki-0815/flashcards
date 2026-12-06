// Study Coach: when to follow the newest message. Pure.

/**
 * Whether to scroll to the end: only once the conversation is taller than what can be seen
 * below the header. While it still fits, scrolling "to the end" on iOS would scroll to 0 and
 * ignore the header's inset, sliding the first messages under the translucent header.
 */
export function shouldFollowNewest(
  contentHeight: number,
  viewHeight: number,
  headerHeight: number,
): boolean {
  return viewHeight > 0 && contentHeight > viewHeight - headerHeight;
}
