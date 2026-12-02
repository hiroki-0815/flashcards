// Japanese UI text, one file per page (same file names as ../en/).
// Typed against English: a missing page, missing key or extra key fails typecheck.
import type { JapaneseTranslation } from '../types';

import { database } from './database';
import { errors } from './errors';
import { home } from './home';

export const ja: JapaneseTranslation = { home, database, errors };
