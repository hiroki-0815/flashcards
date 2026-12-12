// Rules for AI-written words shown to learners (shared by interpret-goal v5 and explain-plan):
// numbers come only from the app's facts, written as {{id}} placeholders; no promises, no links.

/** A fact reference: {{id}}. */
export const PLACEHOLDER = /\{\{([^{}]{1,60})\}\}/g;
/** A minutes unit typed after a placeholder ("{{x}}分" was "10分分": the value has its unit). */
export const UNIT_AFTER = /(\{\{[^{}]{1,60}\}\})(?:分間|分|\s*(?:minutes|minute|mins|min)\b)/gu;
/** "a day" and its Japanese forms are a unit, not an amount (1日の時間 = daily time). */
export const PER_DAY = /(1|一)\s*日\s*(の|に|あたり|当たり|ごと|で|は|分)|毎日/gu;
export const DIGITS = /[0-9]/u;
export const EN_NUMBER_WORDS =
  /\b(zero|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|dozen|half|percent|weeks?|months?|years?|fortnight|an hour)\b/iu;
export const JA_NUMBER = /[〇一二三四五六七八九十百千万半両数]\s*(分|日|週|か月|ヶ月|カ月|ヵ月|月|年|語|回|時|割|個|つ|人|%|％)/u;
export const PERCENT = /[%％]|パーセント/u;
/** Completion promises and memory guarantees (the plan's dates are estimates). */
export const PROMISES =
  /\b(guarantee[ds]?|promise[ds]?|definitely|certainly|for sure|never forget|won'?t forget|perfectly|100)\b|必ず|絶対|確実|保証|忘れない|忘れません|完璧|間違いなく|きっと覚え/iu;
export const LINKS = /https?:|www\.|<|>/iu;
