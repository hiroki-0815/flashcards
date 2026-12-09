// English UI text, one file per page/feature. English is the source of truth for keys:
// add a page here and in ../ja/index.ts. Keys are `<page>.<key>`, e.g. t('tabs.today').
// Plurals use i18next suffixes: `_one` / `_other` (Japanese only needs `_other`).
import { cardDetail } from './cardDetail';
import { coach } from './coach';
import { cardForm } from './cardForm';
import { common } from './common';
import { database } from './database';
import { errors } from './errors';
import { folders } from './folders';
import { goals } from './goals';
import { library } from './library';
import { outlook } from './outlook';
import { planCoach } from './planCoach';
import { search } from './search';
import { settings } from './settings';
import { study } from './study';
import { tabs } from './tabs';
import { today } from './today';
import { welcome } from './welcome';

export const en = {
  common,
  tabs,
  today,
  library,
  search,
  settings,
  cardForm,
  cardDetail,
  folders,
  database,
  errors,
  welcome,
  study,
  goals,
  coach,
  outlook,
  planCoach,
};
