import { use } from 'react';
import { HeaderHeightContext } from 'expo-router/react-navigation';

/**
 * Height of the screen's (translucent) navigation header, or 0 outside a navigator (e.g. a
 * component rendered alone in a test). Lists under the header start behind it.
 */
export function useHeaderHeight(): number {
  return use(HeaderHeightContext) ?? 0;
}
