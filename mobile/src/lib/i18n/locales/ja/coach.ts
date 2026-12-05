import type { JapaneseTranslation } from '../types';

export const coach: JapaneseTranslation['coach'] = {
  title: '学習コーチ',
  listSeparator: '、',
  greet_other:
    'こんにちは！一緒に学習プランを作りましょう。カードは{{count}}枚あり、これまでに{{learned}}枚を覚えています。',
  greetDue_other: '今日は復習が{{count}}枚あります。',
  greetEmpty:
    'こんにちは！一緒に学習プランを作りましょう。まずはカードをいくつか追加してください。そうしたらプランを立てます。',
  askPlaces: '何を覚えたいですか？フォルダを1つ以上選んでください。',
  askDeadline: 'いつまでに覚えたいですか？',
  askMinutes: '1日に何分くらい学習できますか？',
  askReminders:
    '学習のリマインダーを送りましょうか？時刻を3つまで選ぶか、「なし」を選んでください。',
  ackPlacesNew_other: '{{name}}：{{count}}枚、すべて新しいカードです。',
  ackPlacesMixed_other:
    '{{name}}には{{count}}枚あります。{{started}}枚は学習を始めていて、{{notStarted}}枚はまだ新しいカードです。',
  ackPlacesAllStarted_other:
    '{{name}}の{{count}}枚は、すべて学習を始めています。プランでは復習で記憶を保ちます。',
  ackPlacesEmpty: '{{name}}にはまだカードがありません。別のフォルダを選びましょう。',
  ackPlacesDue_other: 'そのうち{{count}}枚は、今日が復習日です。',
  ackDeadline_other:
    '{{date}}まで、今日を含めて{{days}}日です。1日あたり新しいカード約{{count}}枚のペースです。',
  ackDeadlineToday_other: '今日だけですね。新しいカードは約{{count}}枚です。',
  ackDeadlineReviewOnly:
    '{{date}}まで、今日を含めて{{days}}日です。すべて学習を始めているので、復習中心のプランです。',
  ackMinutesFit: '1日{{minutes}}分で大丈夫です。いちばん多い日でも約{{busiest}}分です。',
  ackNoLimit: '時間の制限はなしですね。いちばん多い日は約{{busiest}}分です。',
  ackMinutesTight:
    '1日{{minutes}}分だと少し厳しいです。いちばん多い日は約{{needed}}分かかります。こんな方法があります：',
  ackOverdue_other:
    '新しいカードの前に、たまっている復習が{{count}}枚あります（約{{minutes}}分）。',
  ackReminders: '学習するカードがある日の{{times}}にお知らせします。',
  ackNoReminders: 'リマインダーはなしにします。あとからでも設定できます。',
  tightAccepted: 'では1日{{minutes}}分のままにします。少し超える日があるかもしれません。',
  editPlaces: 'わかりました。どのフォルダにしますか？',
  editDeadline: 'わかりました。新しい期限はいつにしますか？',
  editMinutes: 'わかりました。1日何分にしますか？',
  editReminders: 'わかりました。いつお知らせしましょうか？',
  planReady: 'プランができました。確認して、準備ができたら始めましょう。',
  planUpdated: 'プランを更新しました。',
  notUnderstood: 'すみません、うまく読み取れませんでした。選択肢をタップしても答えられます。',
  confirmed_other:
    'プランを設定しました！今日は新しいカード{{count}}枚、約{{minutes}}分です。最初のセッションを始めましょうか？',
  confirmedReviews: 'プランを設定しました！今日は復習の日です（約{{minutes}}分）。始めましょうか？',
};
