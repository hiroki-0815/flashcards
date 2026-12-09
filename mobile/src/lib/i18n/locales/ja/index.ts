// Japanese UI text, one file per page (same file names as ../en/).
// Typed against English: a missing page, missing key or extra key fails typecheck.
import type { JapaneseTranslation } from '../types';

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

export const ja: JapaneseTranslation = {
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
