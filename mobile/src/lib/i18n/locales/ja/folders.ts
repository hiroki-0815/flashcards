import type { JapaneseTranslation } from '../types';

export const folders: JapaneseTranslation['folders'] = {
  newTitle: '新しいフォルダ',
  renameTitle: 'フォルダ名を変更',
  nameLabel: 'フォルダ名',
  namePlaceholder: { ja: '例：駅', en: '例：Station' },
  create: '作成',
  created: '「{{name}}」を作成しました',
  rename: '名前を変更',
  delete: 'フォルダを削除',
  moreActions: 'フォルダの操作',
  deleteTitle: '「{{name}}」を削除しますか？',
  deleteMessage_other: '中のカード{{count}}枚は「未整理」に移動します。',
  deleteMessageEmpty: 'このフォルダは空です。',
  deleted: '「{{name}}」を削除しました',
};
