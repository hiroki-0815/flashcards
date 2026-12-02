// English UI text, one file per page/feature. English is the source of truth for keys:
// add a page here and in ../ja/index.ts. Keys are `<page>.<key>`, e.g. t('home.greeting').
// Plurals use i18next suffixes: `_one` / `_other` (Japanese only needs `_other`).
import { database } from './database';
import { errors } from './errors';
import { home } from './home';

export const en = { home, database, errors };
