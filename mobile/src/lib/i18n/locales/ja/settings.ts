import type { JapaneseTranslation } from '../types';

export const settings: JapaneseTranslation['settings'] = {
  learningTitle: '学習する言語',
  learningHint: 'カードの言語です。言語ごとにカードとフォルダが分かれます。',
  appLanguageTitle: 'アプリの表示言語',
  sessionHint:
    '今日の単語が終わるか、この時間がたつと学習が終わります。進み具合はいつでも保存されます。',
  memoryTitle: '記憶の目標',
  memoryStandard: '標準（90 %）',
  memoryHigh: '高め（95 %）',
  memoryHint:
    '復習のときに思い出せる確率の目標です。高めにすると早めに復習が来るため、1日の復習が増えます。',
  appLanguageSystem: 'iPhoneの設定に合わせる',
};
