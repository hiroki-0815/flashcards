import type { JapaneseTranslation } from '../types';

export const coach: JapaneseTranslation['coach'] = {
  title: '学習コーチ',
  listSeparator: '、',
  greet_other:
    'こんにちは！一緒に学習プランを作りましょう。単語は{{count}}語あり、そのうち{{learned}}語の記憶が定着しています。',
  greetDue_other: '今日は復習が{{count}}語あります。',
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
  ackPlacesNew_other: '{{name}}：{{count}}語、すべて新しい単語です。',
  ackPlacesMixed_other:
    '{{name}}には{{count}}語あります。{{started}}語は初回学習が済んでいて、{{notStarted}}語はまだ新しい単語です。',
  ackPlacesAllStarted_other:
    '{{name}}の{{count}}語は、すべて初回学習が済んでいます。プランの復習で記憶を定着させます。',
  ackPlacesEmpty: '{{name}}にはまだカードがありません。別のフォルダを選びましょう。',
  ackPlacesDue_other: 'そのうち{{count}}語は、今日が復習日です。',
  ackDeadline_other:
    '{{date}}まで、今日を含めて{{days}}日です。新しい単語は1日約{{count}}語のペースです。',
  ackDeadlineToday_other: '今日だけですね。新しい単語は約{{count}}語です。',
  ackDeadlineReviewOnly:
    '{{date}}まで、今日を含めて{{days}}日です。すべて初回学習が済んでいるので、復習中心のプランです。',
  ackMinutesFit: '1日{{minutes}}分で大丈夫です。いちばん多い日でも約{{busiest}}分です。',
  ackNoLimit: '時間の制限はなしですね。いちばん多い日は約{{busiest}}分です。',
  ackMinutesTight: '1日{{minutes}}分だと少し厳しいです。いちばん多い日は約{{needed}}分かかります。',
  ackMinutesSevere:
    '1日{{minutes}}分では、このプランにはかなり足りません。いちばん多い日は約{{needed}}分で、使える時間の約{{times}}倍です。',
  fixOffer: 'こんな方法があります：',
  noFitReviews:
    'すでに初回学習を終えた単語の復習だけで{{minutes}}分を超える日があるため、期限やフォルダを変えても今はこの時間に収まりません。',
  noFitYear: '1年かけても、{{minutes}}分を超える日があります。',
  recommendHigh:
    'このプランは、いちばん多い日で約{{needed}}分かかります。実際に使える時間を選んでください。その時間に合うペースを提案します。',
  ackJourney_other:
    'では{{count}}語すべてを、1日{{minutes}}分の自分のペースで学びましょう。{{date}}までに約{{milestone}}語の初回学習を終え、残りは{{finish}}ごろまでに終える見込みです。日付は学習の進み具合に合わせて調整します。',
  ackJourneyOpen_other:
    '1日{{minutes}}分で{{count}}語すべてを学びましょう。復習を優先し、時間に合わせて新しい単語を追加します。{{date}}までに約{{milestone}}語の初回学習を終える見込みです。残りの日付は余裕ができたら決めて、進み具合に合わせて調整します。',
  ackOverdue_other: '新しい単語の前に、たまっている復習が{{count}}語あります（約{{minutes}}分）。',
  ackReminders: '学習する単語がある日の{{times}}にお知らせします。',
  ackNoReminders: 'リマインダーはなしにします。あとからでも設定できます。',
  tightAccepted: 'では1日{{minutes}}分のままにします。少し超える日があるかもしれません。',
  tightAcceptedSevere:
    'では1日{{minutes}}分のままにします。多くの日で時間が足りず、予定より遅れるかもしれません。プランはいつでも変更できます。',
  editPlaces: 'わかりました。どのフォルダにしますか？',
  editDeadline: 'わかりました。新しい期限はいつにしますか？',
  editMinutes: 'わかりました。1日何分にしますか？',
  editReminders: 'わかりました。いつお知らせしましょうか？',
  planReady: 'プランができました。確認して、準備ができたら始めましょう。',
  planUpdated: 'プランを更新しました。',
  restartConfirm: '最初からやり直しますか？これまでの答えは消えます。',
  restartYes: '最初からやり直す',
  restartNo: '続ける',
  restartCancelled: 'では、続きから進めましょう。',
  startOver: 'やり直す',
  recommendDeadlineLater:
    '大丈夫です。1日に学習できる時間を教えてください。それに合わせて、無理のない期限をおすすめします。',
  recommendDeadline:
    '1日{{minutes}}分なら、{{date}}までがおすすめです。いちばん忙しい日も、この時間に収まります。',
  recommendDeadlineNoLimit:
    '1日の時間に上限がないので、いつでも大丈夫です。期限が先になるほど、1日の量は少なくなります。',
  recommendMinutesUnknown:
    '期限か1日の時間のどちらかがわかれば、もう一方を計算できます。毎日続けやすい時間を選んでください。あとから変えられます。',
  recommendReminders:
    'いつも学習する時間に通知があると続けやすくなります。時間を選ぶか、今は「なし」でも大丈夫です。あとから変えられます。',
  recommendPlan: 'このプランは1日の時間に収まります。このまま始めるのがおすすめです。',
  recommendFixJourney:
    'すべての単語を残して、自分のペースで学ぶのがおすすめです（いちばん上の選択肢）。',
  recommendFixMinutes: '1日の時間を少し増やすのがおすすめです（いちばん上の選択肢）。',
  recommendFixOwnPace:
    '自分のペースで学習するのがおすすめです。1日の時間はそのままで、余裕ができしだい新しい単語を始めます。',
  deadlineRecommended: '{{label}}（おすすめ）',
  topicFsrs:
    '復習のタイミングは、FSRSという間隔反復の方法で決めています。忘れかけるころに単語がまた出てきます（思い出せる確率{{retention}}%が目安）。覚えやすい単語は間隔が長く、難しい単語は短くなります。',
  topicForgotten:
    '忘れるのも学習のうちです。「もう一度」と答えると、その単語は早めにまた出てきて、少しずつ間隔が延びていきます。記録は消えず、この復習もプランに含まれています。',
  topicEstablished:
    '長期の復習段階に入り、記憶の安定度が{{days}}日以上、今思い出せる確率が{{recall}}%以上になった単語を「定着」とみなします。今は{{total}}語のうち{{established}}語が定着しています。目標の単語がすべて定着すると、目標の達成です。',
  topicWorkload:
    'このプランでは、新しい単語は1日約{{count}}語、復習を含めていちばん忙しい日は約{{busiest}}分です。',
  topicWorkloadUnknown: '期限が決まれば、1日にかかる時間を計算できます。',
  topicMissedDays:
    '学習できない日があっても大丈夫です。記録は消えません。たまった復習は期限が過ぎたものから順に出てきて、残りの新しい単語は残りの日数に振り分け直されます。',
  topicMissedDaysJourney:
    '学習できない日があっても大丈夫です。記録は消えません。たまった復習は期限が過ぎたものから順に出てきて、余裕ができしだい新しい単語を再開します。',
  topicFinish:
    'プランどおりに進めると、{{date}}までにすべての単語を学び始められます。その後も復習で記憶が定着していきます。',
  topicFinishTight:
    '1日{{minutes}}分ではこのプランが時間に収まらないため、{{date}}はまだ現実的ではありません。',
  topicFinishJourney:
    '1日{{minutes}}分なら、{{finish}}ごろまでにすべての単語を学び始められる見込みです。実際の進み具合に合わせて変わります。',
  topicFinishJourneyOpen:
    '今は復習で時間がいっぱいなので、終わる日はまだ出せません。余裕ができしだい、新しい単語を始めます。',
  topicFinishSuggested: '1日{{minutes}}分なら、{{date}}までにすべての単語を学び始められます。',
  topicFinishNone: '1日{{minutes}}分では、1年以内にすべての単語が収まる日はありません。',
  topicFinishUnknown: '期限か1日の時間を教えてもらえれば、計算します。',
  topicAdjust:
    'はい。上の回答をタップすれば今すぐ変えられますし、あとから目標の詳細でも変更できます。学習の記録はそのまま残ります。',
  topicOther: 'このプランや復習、記憶についてならお答えできますが、その質問にはお答えできません。',
  whatIfClarify: '念のため、変更した場合の内容です。',
  whatIfDeadline:
    '{{date}}までなら、新しい単語は1日約{{count}}語、いちばん忙しい日は約{{busiest}}分です。',
  whatIfFits: '1日{{minutes}}分なら収まります。いちばん忙しい日は約{{busiest}}分です。',
  whatIfTight: '1日{{minutes}}分では足りません。いちばん忙しい日は約{{busiest}}分かかります。',
  whatIfNoLimit: '時間の上限がない場合、いちばん忙しい日は約{{busiest}}分です。',
  whatIfUnknown: '期限が決まれば計算できます。',
  whatIfReminders: '{{times}}に通知します。',
  whatIfNoReminders: '通知はしません。',
  whatIfSame: '今の設定と同じです。',
  whatIfAsk: 'この内容に変更しますか？',
  whatIfKept: 'わかりました。変更はしていません。',
  whatIfYes: '変更する',
  whatIfNo: 'このままにする',
  notUnderstood: 'すみません、うまく読み取れませんでした。選択肢をタップしても答えられます。',
  notReadOffline:
    'オフラインのため読み取れませんでした。接続後に送り直すか、選択肢から選んでください。',
  notReadBusy: 'いまは読み取れませんでした。少し待って送り直すか、選択肢から選んでください。',
  notReadTimeout: '時間内に読み取れませんでした。送り直すか、選択肢から選んでください。',
  notReadFolders:
    'フォルダは入力ではなくタップで選びます。変更するには、上で選んだフォルダをタップしてください。',
  notReadRemindersOff:
    'このアプリの通知がオフなので、リマインダーを送れません。設定アプリでオンにするか、選択肢をタップしてください。',
  confirmed_other:
    'プランを設定しました！今日は新しい単語{{count}}語、約{{minutes}}分です。最初のセッションを始めましょうか？',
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
  fixJourney_other: '{{count}}語すべてを、自分のペースで学ぶ',
  fixJourneyDetail:
    '{{date}}までに約{{milestone}}語、残りは{{finish}}ごろまでに初回学習・1日{{minutes}}分',
  fixJourneyDetailOpen:
    '復習を優先し、時間に合わせて新しい単語を追加：{{date}}までに約{{milestone}}語の初回学習・1日{{minutes}}分',
  fixMinutes: '1日の学習時間を増やす',
  fixDetail_other: '{{count}}語・1日{{minutes}}分・{{date}}まで',
  keepAnyway: '1日{{minutes}}分のままにする',
  keepAnywaySevere: '1日{{minutes}}分のままにする（多くの日で時間を超えます）',
  answerHint: 'この答えを変える',
  answerNoLimit: '時間の制限なし',
  answerMinutes: '1日{{minutes}}分',
  answerJourney_other: '{{count}}語すべてを学ぶ',
  planTitle: 'あなたのプラン',
  planDeadline_other: '{{date}}まで・{{count}}日間',
  planNoLimit: '1日の時間の制限なし',
  planNotFit: '1日{{minutes}}分には収まりません：いちばん多い日は約{{busiest}}分です',
  planStep1_other: 'ステップ1・{{date}}まで：約{{count}}語の初回学習',
  planStep2: 'ステップ2・{{date}}ごろまで：{{total}}語すべての初回学習',
  planStep2Open: 'ステップ2・{{total}}語すべての初回学習：復習に余裕ができたら日付を決めます',
  planWords_other: '全部で{{count}}語',
  planAdaptive:
    '学習に合わせてプランは自動で調整されます。復習を優先し、時間に合わせて新しい単語を追加します。日付は目安です。初回学習は最初の一歩で、復習を重ねることで記憶が定着します。',
  planDetails: 'プランの詳細',
  planNewToday_other: '今日の新しい単語：{{count}}語',
  planEstimate:
    '日付は目安で、学習の進み具合に合わせて更新されます。初回学習を終えた単語は、復習を重ねることで記憶が定着していきます。',
  planMinutes: '1日{{minutes}}分まで',
  planNew_other: '新しい単語：1日約{{count}}語（全{{total}}語）',
  planNoNew: '新しい単語はありません（すべて初回学習が済んでいます）',
  planReviews_other: '復習は全部で約{{count}}回（記憶に合わせて出題）',
  planBusiest: 'いちばん多い日：約{{minutes}}分',
  planOverdue_other: 'まず、たまっている復習が{{count}}語（約{{minutes}}分）',
  planReviewOnly_other: '最後の{{count}}日間は復習だけ',
  planReminders: 'リマインダー：{{times}}',
  planNoReminders: 'リマインダーなし',
  scheduleTitle: '1日の学習時間（目安）',
  scheduleNew: '新しい単語あり',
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
    'このプランは、新しい単語を期限までの日に分けて、最後の数日を復習にあてます。時間はあなたのペースからの目安なので、実際には少し軽い日や重い日もあります。',
  whyHonest:
    'どんな方法でも、すべての単語を覚えられると約束はできません。でも、短い学習を毎日続けることが、いちばんの近道です。',
  startPlan: 'このプランで始める',
  startStudying: '今すぐ学習を始める',
  later: 'あとで',
  addCard: 'カードを追加',
  typeLabel: '答えを入力',
  typeDeadline: '入力もできます：来週の金曜、12/20…',
  typeMinutes: '自由に入力できます：25分、90分、2時間…',
  typeReminders: '入力もできます：7時半と21時…',
  typePlan: '変更を入力：1日20分にして…',
  send: '送信',
  typing: 'コーチが入力中…',
  reading: '答えを読み取っています…',
  ackOwnPace:
    'では、期限を決めずに自分のペースで学習しましょう。1日の時間に合わせて、復習を優先し、余裕があれば新しい単語を追加します。',
  ackOwnPaceMinutes_other:
    '1日{{minutes}}分なら、今日の新しい単語は{{count}}語で、{{finish}}ごろまでにすべての単語の初回学習を終える見込みです。見込みは実際の進み具合に合わせて変わります。',
  ackOwnPaceOpen:
    '1日{{minutes}}分では、今は復習で時間がいっぱいなので、まだ見込みは出せません。余裕ができしだい新しい単語を始め、学習を進めるうちに見込みが決まります。',
  ownPaceNeedsMinutes:
    '自分のペースで学習するには、1日の時間が必要です。毎日どれだけ学習できるかに合わせてプランを決めます。',
  recommendOwnPace:
    '1日{{minutes}}分では、1年以内にすべての単語が収まる日はありません。時間はそのままで、余裕に合わせて新しい単語を進める「自分のペースで学習」がおすすめです。',
  whatIfOwnPace:
    '1日{{minutes}}分の自分のペースなら、{{finish}}ごろまでにすべての単語の初回学習を終える見込みです（目安）。',
  whatIfOwnPaceOpen:
    '1日{{minutes}}分の自分のペースでは、今は復習で時間がいっぱいなので、まだ見込みは出せません。',
  whatIfOwnPaceMinutes: '自分のペースの場合、見込みを出すには1日の時間が必要です。',
  answerOwnPace: '自分のペースで学習',
  fixOwnPace: '期限なしで自分のペースで学習（1日{{minutes}}分）',
  planOwnPace: '自分のペースで学習（期限なし）',
  planOwnPaceFinish: '{{date}}ごろまでにすべての単語の初回学習を終える見込み',
  planOwnPaceOpen: 'すべての単語の初回学習を終える日は、学習を進めるうちに決まります',
  offerIntro:
    '時間に収まるプランをいくつか用意しました。ひとつ選んで始めましょう。あとからいつでも変えられます。',
  offerKept: 'わかりました。どれも選ばずに続けましょう。',
  recommendStarter:
    '大丈夫です。自分のペースで無理なく始められるプランをいくつか用意しました。期限はなく、学習に合わせてプランが調整されます。ひとつ選んでください。あとからいつでも変えられます。',
  offerOwnPace: '自分のペースで学習・1日{{minutes}}分',
  offerBy: '{{date}}まで・1日{{minutes}}分',
  offerDetail_other: '今日の新しい単語{{count}}語・{{finish}}ごろまでにすべての単語の初回学習',
  offerDetailOpen: '今は復習を優先・見込みは学習を進めるうちに決まります',
  offerNone: 'どれも選ばない',
  factMinutes_other: '{{count}}分',
  factWords_other: '{{count}}語',
  factPercent: '{{value}}%',
};
