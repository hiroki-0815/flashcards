import journal from './meta/_journal.json';
import m0000 from './0000_init.sql';
import m0001 from './0001_folders_cards_review_states.sql';
import m0002 from './0002_check_constraints.sql';
import m0003 from './0003_learning_language.sql';
import m0004 from './0004_examples_sentence_translation.sql';

  export default {
    journal,
    migrations: {
      m0000,
m0001,
m0002,
m0003,
m0004
    }
  }
  