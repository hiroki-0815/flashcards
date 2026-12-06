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
  recommendMinutes:
    '学習量が多い日でも約{{needed}}分で終わる見込みです。1日{{minutes}}分の学習がおすすめです。',
  minutesRecommended: '{{minutes}}分（おすすめ）',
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
  ackFewerWords_other:
    'まずは{{count}}語に集中しましょう。これなら1日{{minutes}}分に収まります。残りの{{rest}}語はフォルダに残るので、次の目標で学習できます。',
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
  notReadOffline: 'オフラインなので、入力された答えを読み取れません。選択肢をタップしてください。',
  notReadBusy: 'いまは入力された答えを読み取れません。選択肢をタップしてください。',
  notReadFolders:
    'フォルダは入力ではなくタップで選びます。変更するには、上で選んだフォルダをタップしてください。',
  notReadRemindersOff:
    'このアプリの通知がオフなので、リマインダーを送れません。設定アプリでオンにするか、選択肢をタップしてください。',
  confirmed_other:
    'プランを設定しました！今日は新しいカード{{count}}枚、約{{minutes}}分です。最初のセッションを始めましょうか？',
  confirmedReviews: 'プランを設定しました！今日は復習の日です（約{{minutes}}分）。始めましょうか？',
  more: 'もっと見る…',
  pickPlace: '上からフォルダを選んでください',
  useAllCards: 'すべてのカードにする',
  useOnePlace: 'このフォルダにする',
  usePlaces: 'この{{count}}つのフォルダにする',
  done: '決定',
  pickDate: '日付を選ぶ',
  useDate: '{{date}}にする',
  dayEarlier: '1日前',
  dayLater: '1日後',
  noReminders: 'リマインダーなし',
  remindersOff:
    'このアプリの通知がオフなので、リマインダーを送れません。設定アプリでオンにできます。',
  fixFewer: '覚える単語をしぼる',
  fixDeadline: '期限をのばす',
  fixMinutes: '1日の学習時間を増やす',
  fixDetailOf: '{{total}}語中{{count}}語・1日{{minutes}}分・{{date}}まで',
  fixDetail_other: '{{count}}語・1日{{minutes}}分・{{date}}まで',
  keepAnyway: '1日{{minutes}}分のままにする',
  answerHint: 'この答えを変える',
  answerNoLimit: '時間の制限なし',
  answerMinutes: '1日{{minutes}}分',
  answerFewerWords_other: '{{count}}語にしぼる',
  planTitle: 'あなたのプラン',
  planDeadline_other: '{{date}}まで・{{count}}日間',
  planNoLimit: '1日の時間の制限なし',
  planWords: 'まず{{total}}語中{{count}}語（残りはあとで）',
  planMinutes: '1日{{minutes}}分まで',
  planNew_other: '1日あたり新しいカード約{{count}}枚（全{{total}}枚）',
  planNoNew: '新しいカードはありません（すべて学習を始めています）',
  planReviews_other: '復習は全部で約{{count}}回（記憶に合わせて出題）',
  planBusiest: 'いちばん多い日：約{{minutes}}分',
  planOverdue_other: 'まず、たまっている復習が{{count}}枚（約{{minutes}}分）',
  planReviewOnly_other: '最後の{{count}}日間は復習だけ',
  planReminders: 'リマインダー：{{times}}',
  planNoReminders: 'リマインダーなし',
  scheduleTitle: '1日の学習時間（目安）',
  scheduleNew: '新しいカードあり',
  scheduleReview: '復習だけ',
  scheduleWeeks: '1本が1週間（いちばん多い日）です。',
  whyTitle: 'このプランが効果的な理由',
  whySpaced:
    '間隔反復：単語を忘れかけるころに、もう一度見ます。一夜漬けよりも、何日かに分けて復習するほうが記憶が長持ちします。',
  whyRecall:
    'アクティブリコール：答えを見る前に、自分で思い出そうとします。その努力が記憶を強くします。',
  whyAdaptive:
    '適応的な間隔：答えるたび（もう一度・難しい・正解・簡単）に、次にカードが出る日が決まります。難しければ早めに、簡単なら後で。実際の覚え具合に合わせて予定が変わります。',
  whyPlan:
    'このプランは、新しいカードを期限までの日に分けて、最後の数日を復習にあてます。時間はあなたのペースからの目安なので、実際には少し軽い日や重い日もあります。',
  whyHonest:
    'どんな方法でも、すべての単語を覚えられると約束はできません。でも、短い学習を毎日続けることが、いちばんの近道です。',
  startPlan: 'このプランで始める',
  startStudying: '今すぐ学習を始める',
  later: 'あとで',
  addCard: 'カードを追加',
  typeLabel: '答えを入力',
  typeDeadline: '入力もできます：来週の金曜、12/20…',
  typeMinutes: '入力もできます：15分、1時間…',
  typeReminders: '入力もできます：7時半と21時…',
  typePlan: '変更を入力：1日20分にして…',
  send: '送信',
  typing: 'コーチが入力中…',
  reading: '答えを読み取っています…',
};
