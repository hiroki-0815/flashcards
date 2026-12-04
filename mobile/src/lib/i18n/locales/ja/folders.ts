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
  deleteMessage_other: 'カード{{count}}枚は学習の記録とともに「未整理」に移動します。',
  deleteMessageEmpty: 'カードは入っていません。',
  deleteSubfolders_other: '中のフォルダ{{count}}個も削除されます。',
  newSubfolder: 'この中に新しいフォルダ',
  newSubfolderTitle: '「{{parent}}」に新しいフォルダ',
  path: '場所',
  dragHandle: 'ドラッグして並べ替え',
  moveUp: '上へ移動',
  moveDown: '下へ移動',
  deleted: '「{{name}}」を削除しました',
};
