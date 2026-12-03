import { router, type Href } from 'expo-router';

/**
 * Closes the current screen. When there is nothing to go back to (the app was opened
 * straight on this screen, e.g. from a link), goes to `fallback` instead of staying put.
 */
export function goBackOr(fallback: Href) {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}
