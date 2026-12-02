// Typed translation keys: t('home.greeting') autocompletes, and unknown keys fail typecheck.
import 'i18next';

import type { en } from './locales/en';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: typeof en };
  }
}
