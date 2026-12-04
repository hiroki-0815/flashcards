import type { JapaneseTranslation } from '../types';

export const errors: JapaneseTranslation['errors'] = {
  'card/term-empty': '単語や表現を入力してください。',
  'card/example-missing-sentence': '例文は訳だけでなく、文も入力してください。',
  'card/not-found': 'このカードは存在しません。',
  'folder/not-found': 'このフォルダは存在しません。',
  'folder/name-empty': 'フォルダ名を入力してください。',
  'folder/name-too-long': 'フォルダ名は50文字までです。',
  'folder/name-taken': '同じ名前のフォルダがすでにあります。',
  'folder/too-deep': 'フォルダは5階層までしか作れません。',
};
