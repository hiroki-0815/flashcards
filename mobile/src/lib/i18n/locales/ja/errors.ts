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
  'goal/no-cards': 'ここにはまだカードがありません。カードを追加するか、別の場所を選んでください。',
  'goal/deadline-past': '今日以降の日付を選んでください。',
  'server/unreachable': 'サーバーに接続できません。通信環境を確認して、もう一度お試しください。',
  'server/signed-out': 'サーバーでこの端末を確認できませんでした。もう一度お試しください。',
  'server/rate-limited': 'リクエストが多すぎます。しばらく待ってから、もう一度お試しください。',
  'server/failed': 'サーバーで問題が発生しました。もう一度お試しください。',
  'server/timeout': 'サーバーの応答に時間がかかっています。もう一度お試しください。',
  'ai/failed': 'AIでこのカードを作成できませんでした。表現を変えるか、手動で入力してください。',
  'ai/unavailable': 'AIが混み合っています。少し待ってから、もう一度お試しください。',
};
