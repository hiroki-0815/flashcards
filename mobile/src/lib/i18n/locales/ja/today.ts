import type { JapaneseTranslation } from '../types';

export const today: JapaneseTranslation['today'] = {
  tagline: '日常で集めて、移動中に覚える。',
  streak_other: '{{count}}日連続',
  noStreak: '今日学習して連続記録をはじめよう',
  keepStreak: '今日も学習して記録をつなげよう',
  startStudying: '学習をはじめる',
  empty: '最初の単語を追加して、学習をはじめましょう。',
  dailyStudy: '今日の学習',
  wordsStudied: '学習した単語',
  ringA11y: '今日の{{count}}語のうち{{done}}語を学習しました',
  wordsLeft_other: '今日はあと{{count}}語',
  leftSplit_other: '目標の単語：{{goal}}語・その他の復習：{{count}}語',
  reviewsWaiting_other: '明日以降に持ち越す復習：{{count}}語',
  minutesLeft_other: '残り約{{count}}分',
  doneForToday: '今日の学習は完了',
  doneHint: 'また明日。もう少し練習することもできます。',
  continueStudying: '学習を続ける',
};
