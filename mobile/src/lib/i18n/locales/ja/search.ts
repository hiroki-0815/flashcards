import type { JapaneseTranslation } from '../types';

export const search: JapaneseTranslation['search'] = {
  label: '単語を検索',
  placeholder: '単語・読み・意味',
  hint: '単語・読み・意味から検索するか、条件を選んで一覧できます。',
  resultCount_other: '{{count}}語',
  noCardsFit: 'この条件に合う単語はありません。',
  statusLabel: '状態',
  status: {
    all: 'すべて',
    new: '新規',
    learning: '学習中',
    learned: '覚えた',
    due: '今日の復習',
  },
  folderLabel: 'フォルダ',
  allFolders: 'すべてのフォルダ',
  sortLabel: '並び順',
  sort: {
    relevance: '一致順',
    newest: '新しい順',
    oldest: '古い順',
    alphabetical: 'あいうえお順',
    forgotten: '忘れた回数順',
  },
  noResults: '「{{query}}」に一致する単語はありません。',
};
