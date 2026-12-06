// Development only: fills the library of a learning language with realistic words and some
// study history, so screens can be tried on a phone. Safe to run twice (no duplicates).
import {
  cards,
  folders,
  reviewLogs,
  reviewStates,
  studyPlanCards,
  studyPlans,
  studyPlanTargets,
  studySessions,
  type LearningLanguage,
} from '@/db/schema';
import type { Db } from '@/db/types';
import { createCard, listAllCards } from '@/features/cards/cardService';
import { listActiveChildFolders } from '@/features/library/folderRepository';
import { createFolder } from '@/features/library/folderService';
import { gradeCard } from '@/features/study/reviewService';
import type { ReviewGrade } from '@/features/study/scheduler';
import { normalizeTerm } from '@/lib/text';

/** term, reading, meaning, optional example [sentence, translation]. */
type Word = [string, string | null, string, [string, string]?];
type SampleFolder = { name: string | null; words: Word[] };

const JAPANESE: SampleFolder[] = [
  {
    name: '駅・電車',
    words: [
      ['改札', 'かいさつ', 'ticket gate', ['改札で待ってて。', 'Wait for me at the ticket gate.']],
      [
        '乗り換え',
        'のりかえ',
        'transfer (between lines)',
        ['次の駅で乗り換えです。', 'Change trains at the next station.'],
      ],
      [
        '終電',
        'しゅうでん',
        'last train of the day',
        ['終電に間に合った。', 'I made the last train.'],
      ],
      ['各駅停車', 'かくえきていしゃ', 'local train (stops at every station)'],
      ['快速', 'かいそく', 'rapid train'],
      [
        '満員電車',
        'まんいんでんしゃ',
        'packed train',
        ['毎朝満員電車に乗る。', 'I ride a packed train every morning.'],
      ],
      ['ホーム', null, 'platform', ['3番ホームに来てください。', 'Please come to platform 3.']],
      [
        '遅延',
        'ちえん',
        'delay',
        ['人身事故で遅延している。', 'Trains are delayed due to an accident.'],
      ],
      ['切符', 'きっぷ', 'ticket'],
      ['定期券', 'ていきけん', 'commuter pass'],
      ['優先席', 'ゆうせんせき', 'priority seat'],
      ['出口', 'でぐち', 'exit', ['東口から出てください。', 'Please leave by the east exit.']],
    ],
  },
  {
    name: '食べ物',
    words: [
      [
        'お弁当',
        'おべんとう',
        'boxed lunch',
        ['コンビニでお弁当を買った。', 'I bought a boxed lunch at the convenience store.'],
      ],
      ['おにぎり', null, 'rice ball'],
      ['定食', 'ていしょく', 'set meal'],
      ['お会計', 'おかいけい', 'the bill, check', ['お会計お願いします。', 'Check, please.']],
      ['持ち帰り', 'もちかえり', 'takeout', ['持ち帰りでお願いします。', 'To go, please.']],
      ['大盛り', 'おおもり', 'large portion'],
      ['味噌汁', 'みそしる', 'miso soup'],
      ['売り切れ', 'うりきれ', 'sold out'],
    ],
  },
  {
    name: '仕事',
    words: [
      [
        '会議',
        'かいぎ',
        'meeting',
        ['3時から会議があります。', 'There is a meeting from 3 o’clock.'],
      ],
      ['締め切り', 'しめきり', 'deadline', ['締め切りは金曜日です。', 'The deadline is Friday.']],
      [
        'お疲れ様です',
        'おつかれさまです',
        'thanks for your hard work (greeting at work)',
        ['お疲れ様です。お先に失礼します。', 'Good work today. I’m heading out.'],
      ],
      ['残業', 'ざんぎょう', 'overtime work'],
      ['資料', 'しりょう', 'documents, materials'],
      ['打ち合わせ', 'うちあわせ', 'meeting, discussion'],
      ['出張', 'しゅっちょう', 'business trip'],
      ['有給', 'ゆうきゅう', 'paid leave'],
    ],
  },
  // Bigger folders, for trying goals that don't fit (learning journeys).
  {
    name: '動詞',
    words: [
      ['食べる', 'たべる', 'to eat'],
      ['飲む', 'のむ', 'to drink'],
      ['行く', 'いく', 'to go'],
      ['来る', 'くる', 'to come'],
      ['帰る', 'かえる', 'to go home'],
      ['見る', 'みる', 'to see, to watch'],
      ['聞く', 'きく', 'to listen, to ask'],
      ['話す', 'はなす', 'to speak'],
      ['読む', 'よむ', 'to read'],
      ['書く', 'かく', 'to write'],
      ['買う', 'かう', 'to buy'],
      ['売る', 'うる', 'to sell'],
      ['待つ', 'まつ', 'to wait'],
      ['持つ', 'もつ', 'to hold, to carry'],
      ['使う', 'つかう', 'to use'],
      ['作る', 'つくる', 'to make'],
      ['休む', 'やすむ', 'to rest, to take time off'],
      ['働く', 'はたらく', 'to work'],
      ['覚える', 'おぼえる', 'to memorize, to remember'],
      ['忘れる', 'わすれる', 'to forget'],
      ['始まる', 'はじまる', 'to begin'],
      ['終わる', 'おわる', 'to end'],
      ['開ける', 'あける', 'to open'],
      ['閉める', 'しめる', 'to close'],
      ['借りる', 'かりる', 'to borrow'],
      ['貸す', 'かす', 'to lend'],
      ['払う', 'はらう', 'to pay'],
      ['送る', 'おくる', 'to send'],
      ['届く', 'とどく', 'to arrive, to be delivered'],
      ['探す', 'さがす', 'to look for'],
      ['見つける', 'みつける', 'to find'],
      ['決める', 'きめる', 'to decide'],
      ['変える', 'かえる', 'to change'],
      ['間に合う', 'まにあう', 'to be in time'],
      ['急ぐ', 'いそぐ', 'to hurry'],
      ['遅れる', 'おくれる', 'to be late'],
      ['起きる', 'おきる', 'to get up'],
      ['寝る', 'ねる', 'to sleep, to go to bed'],
      ['乗る', 'のる', 'to ride, to get on'],
      ['降りる', 'おりる', 'to get off'],
    ],
  },
  {
    name: '形容詞',
    words: [
      ['忙しい', 'いそがしい', 'busy'],
      ['眠い', 'ねむい', 'sleepy'],
      ['暑い', 'あつい', 'hot (weather)'],
      ['寒い', 'さむい', 'cold (weather)'],
      ['早い', 'はやい', 'early'],
      ['遅い', 'おそい', 'late, slow'],
      ['近い', 'ちかい', 'near'],
      ['遠い', 'とおい', 'far'],
      ['安い', 'やすい', 'cheap'],
      ['高い', 'たかい', 'expensive, tall'],
      ['便利', 'べんり', 'convenient'],
      ['不便', 'ふべん', 'inconvenient'],
      ['静か', 'しずか', 'quiet'],
      ['にぎやか', null, 'lively'],
      ['大変', 'たいへん', 'hard, tough'],
      ['簡単', 'かんたん', 'easy, simple'],
      ['難しい', 'むずかしい', 'difficult'],
      ['新しい', 'あたらしい', 'new'],
      ['古い', 'ふるい', 'old'],
      ['危ない', 'あぶない', 'dangerous'],
      ['楽しい', 'たのしい', 'fun, enjoyable'],
      ['嬉しい', 'うれしい', 'happy, glad'],
      ['寂しい', 'さびしい', 'lonely'],
      ['丁寧', 'ていねい', 'polite, careful'],
    ],
  },
  {
    name: '旅行',
    words: [
      ['空港', 'くうこう', 'airport'],
      ['飛行機', 'ひこうき', 'airplane'],
      ['搭乗券', 'とうじょうけん', 'boarding pass'],
      ['荷物', 'にもつ', 'luggage'],
      ['ホテル', null, 'hotel'],
      ['観光', 'かんこう', 'sightseeing'],
      ['地図', 'ちず', 'map'],
      ['案内所', 'あんないじょ', 'information desk'],
      ['お土産', 'おみやげ', 'souvenir'],
      ['温泉', 'おんせん', 'hot spring'],
      ['旅館', 'りょかん', 'Japanese-style inn'],
      ['新幹線', 'しんかんせん', 'bullet train'],
      ['指定席', 'していせき', 'reserved seat'],
      ['自由席', 'じゆうせき', 'non-reserved seat'],
      ['往復', 'おうふく', 'round trip'],
      ['片道', 'かたみち', 'one way'],
      ['乗り場', 'のりば', 'boarding area (bus, taxi)'],
      ['タクシー', null, 'taxi'],
      ['写真', 'しゃしん', 'photo'],
      ['入場料', 'にゅうじょうりょう', 'admission fee'],
      ['営業時間', 'えいぎょうじかん', 'business hours'],
      ['パスポート', null, 'passport'],
      ['税関', 'ぜいかん', 'customs'],
      ['免税', 'めんぜい', 'tax-free'],
      ['観光地', 'かんこうち', 'tourist spot'],
      ['行列', 'ぎょうれつ', 'line, queue'],
      ['名物', 'めいぶつ', 'local specialty'],
      ['景色', 'けしき', 'scenery, view'],
      ['両替所', 'りょうがえじょ', 'currency exchange counter'],
      ['時刻表', 'じこくひょう', 'timetable'],
    ],
  },
  {
    name: '家・生活',
    words: [
      ['冷蔵庫', 'れいぞうこ', 'refrigerator'],
      ['電子レンジ', 'でんしレンジ', 'microwave'],
      ['洗濯機', 'せんたくき', 'washing machine'],
      ['掃除機', 'そうじき', 'vacuum cleaner'],
      ['洗濯', 'せんたく', 'laundry'],
      ['掃除', 'そうじ', 'cleaning'],
      ['料理', 'りょうり', 'cooking'],
      ['ゴミ', null, 'garbage'],
      ['ゴミ出し', 'ゴミだし', 'taking out the garbage'],
      ['家賃', 'やちん', 'rent'],
      ['引っ越し', 'ひっこし', 'moving (house)'],
      ['鍵', 'かぎ', 'key'],
      ['玄関', 'げんかん', 'entrance (of a house)'],
      ['台所', 'だいどころ', 'kitchen'],
      ['お風呂', 'おふろ', 'bath'],
      ['布団', 'ふとん', 'futon'],
      ['窓', 'まど', 'window'],
      ['棚', 'たな', 'shelf'],
      ['電気代', 'でんきだい', 'electricity bill'],
      ['近所', 'きんじょ', 'neighborhood'],
      ['隣', 'となり', 'next door'],
      ['宅配便', 'たくはいびん', 'parcel delivery'],
      ['不在票', 'ふざいひょう', 'missed-delivery notice'],
      ['郵便局', 'ゆうびんきょく', 'post office'],
      ['銀行', 'ぎんこう', 'bank'],
      ['病院', 'びょういん', 'hospital'],
      ['薬局', 'やっきょく', 'pharmacy'],
      ['美容院', 'びよういん', 'hair salon'],
      ['洗剤', 'せんざい', 'detergent'],
      ['歯ブラシ', 'はブラシ', 'toothbrush'],
      ['タオル', null, 'towel'],
      ['目覚まし時計', 'めざましどけい', 'alarm clock'],
      ['朝ご飯', 'あさごはん', 'breakfast'],
      ['晩ご飯', 'ばんごはん', 'dinner'],
      ['買い置き', 'かいおき', 'stock (bought in advance)'],
    ],
  },
  {
    name: '体・健康',
    words: [
      ['頭', 'あたま', 'head'],
      ['顔', 'かお', 'face'],
      ['目', 'め', 'eye'],
      ['耳', 'みみ', 'ear'],
      ['口', 'くち', 'mouth'],
      ['歯', 'は', 'tooth'],
      ['首', 'くび', 'neck'],
      ['肩', 'かた', 'shoulder'],
      ['背中', 'せなか', 'back'],
      ['お腹', 'おなか', 'stomach, belly'],
      ['手', 'て', 'hand'],
      ['足', 'あし', 'foot, leg'],
      ['指', 'ゆび', 'finger'],
      ['風邪', 'かぜ', 'cold (illness)'],
      ['熱', 'ねつ', 'fever'],
      ['咳', 'せき', 'cough'],
      ['頭痛', 'ずつう', 'headache'],
      ['腹痛', 'ふくつう', 'stomachache'],
      ['怪我', 'けが', 'injury'],
      ['薬', 'くすり', 'medicine'],
      ['診察', 'しんさつ', 'medical examination'],
      ['保険証', 'ほけんしょう', 'health insurance card'],
      ['症状', 'しょうじょう', 'symptom'],
      ['健康', 'けんこう', 'health'],
      ['運動', 'うんどう', 'exercise'],
      ['睡眠', 'すいみん', 'sleep'],
      ['疲れ', 'つかれ', 'tiredness, fatigue'],
      ['肩こり', 'かたこり', 'stiff shoulders'],
      ['花粉症', 'かふんしょう', 'hay fever'],
      ['体温', 'たいおん', 'body temperature'],
    ],
  },
  {
    name: '買い物',
    words: [
      ['値段', 'ねだん', 'price'],
      ['割引', 'わりびき', 'discount'],
      ['半額', 'はんがく', 'half price'],
      ['税込', 'ぜいこみ', 'tax included'],
      ['税抜', 'ぜいぬき', 'before tax'],
      ['レジ', null, 'cash register'],
      ['袋', 'ふくろ', 'bag'],
      ['レシート', null, 'receipt'],
      ['領収書', 'りょうしゅうしょ', 'receipt (formal)'],
      ['現金', 'げんきん', 'cash'],
      ['カード', null, 'card'],
      ['ポイント', null, 'loyalty points'],
      ['試着', 'しちゃく', 'trying on (clothes)'],
      ['サイズ', null, 'size'],
      ['在庫', 'ざいこ', 'stock, inventory'],
      ['品切れ', 'しなぎれ', 'out of stock'],
      ['返品', 'へんぴん', 'return (of goods)'],
      ['交換', 'こうかん', 'exchange'],
      ['送料', 'そうりょう', 'shipping fee'],
      ['通販', 'つうはん', 'mail order, online shopping'],
      ['セール', null, 'sale'],
      ['新商品', 'しんしょうひん', 'new product'],
      ['お得', 'おとく', 'good deal'],
      ['財布', 'さいふ', 'wallet'],
      ['小銭', 'こぜに', 'small change, coins'],
      ['店員', 'てんいん', 'store clerk'],
      ['営業中', 'えいぎょうちゅう', 'open (for business)'],
      ['定休日', 'ていきゅうび', 'regular closing day'],
      ['百円ショップ', 'ひゃくえんショップ', '100-yen shop'],
      ['スーパー', null, 'supermarket'],
    ],
  },
  {
    name: '天気・季節',
    words: [
      ['晴れ', 'はれ', 'sunny weather'],
      ['曇り', 'くもり', 'cloudy weather'],
      ['雨', 'あめ', 'rain'],
      ['雪', 'ゆき', 'snow'],
      ['台風', 'たいふう', 'typhoon'],
      ['梅雨', 'つゆ', 'rainy season'],
      ['湿気', 'しっけ', 'humidity'],
      ['気温', 'きおん', 'air temperature'],
      ['最高気温', 'さいこうきおん', 'highest temperature'],
      ['雷', 'かみなり', 'thunder'],
      ['虹', 'にじ', 'rainbow'],
      ['風', 'かぜ', 'wind'],
      ['春', 'はる', 'spring'],
      ['夏', 'なつ', 'summer'],
      ['秋', 'あき', 'autumn'],
      ['冬', 'ふゆ', 'winter'],
      ['桜', 'さくら', 'cherry blossom'],
      ['紅葉', 'こうよう', 'autumn leaves'],
      ['花見', 'はなみ', 'cherry-blossom viewing'],
      ['夕立', 'ゆうだち', 'evening shower'],
      ['蒸し暑い', 'むしあつい', 'hot and humid'],
      ['涼しい', 'すずしい', 'cool'],
      ['暖かい', 'あたたかい', 'warm'],
      ['寒気', 'さむけ', 'chill'],
      ['にわか雨', 'にわかあめ', 'sudden shower'],
    ],
  },
  {
    name: '気持ち',
    words: [
      ['楽しみ', 'たのしみ', 'looking forward to'],
      ['心配', 'しんぱい', 'worry'],
      ['安心', 'あんしん', 'relief'],
      ['緊張', 'きんちょう', 'nervousness'],
      ['不安', 'ふあん', 'anxiety'],
      ['感謝', 'かんしゃ', 'gratitude'],
      ['後悔', 'こうかい', 'regret'],
      ['我慢', 'がまん', 'patience, putting up with'],
      ['びっくり', null, 'surprised'],
      ['がっかり', null, 'disappointed'],
      ['恥ずかしい', 'はずかしい', 'embarrassed'],
      ['悔しい', 'くやしい', 'frustrated'],
      ['懐かしい', 'なつかしい', 'nostalgic'],
      ['面倒', 'めんどう', 'bothersome'],
      ['退屈', 'たいくつ', 'bored'],
      ['自信', 'じしん', 'confidence'],
      ['やる気', 'やるき', 'motivation'],
      ['気分', 'きぶん', 'mood, feeling'],
      ['機嫌', 'きげん', 'mood, temper'],
      ['怖い', 'こわい', 'scary, afraid'],
      ['羨ましい', 'うらやましい', 'envious'],
      ['ほっとする', null, 'to feel relieved'],
      ['イライラ', null, 'irritated'],
      ['わくわく', null, 'excited'],
      ['落ち込む', 'おちこむ', 'to feel down'],
    ],
  },
  {
    name: '学校・勉強',
    words: [
      ['授業', 'じゅぎょう', 'class, lesson'],
      ['宿題', 'しゅくだい', 'homework'],
      ['試験', 'しけん', 'exam'],
      ['合格', 'ごうかく', 'passing (an exam)'],
      ['不合格', 'ふごうかく', 'failing (an exam)'],
      ['復習', 'ふくしゅう', 'review (of lessons)'],
      ['予習', 'よしゅう', 'preparation (before class)'],
      ['単語', 'たんご', 'word, vocabulary'],
      ['文法', 'ぶんぽう', 'grammar'],
      ['発音', 'はつおん', 'pronunciation'],
      ['意味', 'いみ', 'meaning'],
      ['質問', 'しつもん', 'question'],
      ['答え', 'こたえ', 'answer'],
      ['教科書', 'きょうかしょ', 'textbook'],
      ['辞書', 'じしょ', 'dictionary'],
      ['練習', 'れんしゅう', 'practice'],
      ['成績', 'せいせき', 'grades'],
      ['先生', 'せんせい', 'teacher'],
      ['学生', 'がくせい', 'student'],
      ['留学', 'りゅうがく', 'studying abroad'],
      ['図書館', 'としょかん', 'library'],
      ['休み時間', 'やすみじかん', 'break time'],
      ['暗記', 'あんき', 'memorization'],
      ['例文', 'れいぶん', 'example sentence'],
      ['漢字', 'かんじ', 'kanji'],
      ['読み方', 'よみかた', 'reading (of a word)'],
      ['書き取り', 'かきとり', 'dictation'],
      ['間違い', 'まちがい', 'mistake'],
      ['説明', 'せつめい', 'explanation'],
      ['目標', 'もくひょう', 'goal'],
    ],
  },
  {
    name: null, // Inbox: words not sorted yet
    words: [
      ['コンビニ', null, 'convenience store'],
      ['傘', 'かさ', 'umbrella', ['傘を忘れた。', 'I forgot my umbrella.']],
      ['天気予報', 'てんきよほう', 'weather forecast'],
      ['自動販売機', 'じどうはんばいき', 'vending machine'],
      ['両替', 'りょうがえ', 'money exchange'],
      ['迷子', 'まいご', 'lost (person)'],
      ['お釣り', 'おつり', 'change (money back)'],
      ['予約', 'よやく', 'reservation'],
      ['混雑', 'こんざつ', 'crowded, congestion'],
      ['大丈夫', 'だいじょうぶ', 'all right, OK', ['大丈夫ですか？', 'Are you all right?']],
    ],
  },
];

const ENGLISH: SampleFolder[] = [
  {
    name: 'Commute',
    words: [
      ['ticket gate', null, '改札', ['Meet me at the ticket gate.', '改札で会おう。']],
      [
        'transfer',
        null,
        '乗り換え',
        [
          'Transfer to the Blue Line at the next stop.',
          '次の駅でブルーラインに乗り換えてください。',
        ],
      ],
      ['platform', null, 'ホーム'],
      ['delay', null, '遅延', ['The train is delayed by ten minutes.', '電車が10分遅れています。']],
      ['commuter pass', null, '定期券'],
      ['rush hour', null, 'ラッシュアワー'],
      ['last train', null, '終電'],
      ['packed', null, '満員の、ぎゅうぎゅうの'],
    ],
  },
  {
    name: 'Work',
    words: [
      [
        'deadline',
        null,
        '締め切り',
        ['The deadline is this Friday.', '締め切りは今週の金曜日です。'],
      ],
      ['meeting', null, '会議'],
      ['overtime', null, '残業'],
      ['business trip', null, '出張'],
      [
        'follow up',
        null,
        '（後から）確認する、フォローする',
        ['I’ll follow up by email.', 'メールで改めてご連絡します。'],
      ],
      [
        'heads-up',
        null,
        '事前の知らせ',
        ['Thanks for the heads-up.', '前もって教えてくれてありがとう。'],
      ],
    ],
  },
  {
    name: null,
    words: [
      ['umbrella', null, '傘'],
      ['convenience store', null, 'コンビニ'],
      ['to go', null, '持ち帰りで', ['Can I get this to go?', 'これ、持ち帰りにできますか？']],
      ['receipt', null, 'レシート、領収書'],
      ['crowded', null, '混雑した'],
      ['weather forecast', null, '天気予報'],
      ['change', null, 'お釣り（お金の場合）'],
      ['sold out', null, '売り切れ'],
      ['reservation', null, '予約'],
    ],
  },
];

const SAMPLES: Record<LearningLanguage, SampleFolder[]> = { ja: JAPANESE, en: ENGLISH };

const DAY = 24 * 60 * 60 * 1000;
/** Time between sample answers in a sitting: a realistic pace (an earlier version used 1 min). */
export const SAMPLE_ANSWER_MS = 10_000;
/** Answers each sample word gets on its first day (an earlier version gave 1, too few). */
export const FIRST_DAY_ANSWERS = 3;
/**
 * Every sample folder holds at least this many words, for trying goals at scale. Real words
 * first, then numbered practice words ("動詞 41"), which stay new (no history).
 */
export const SAMPLE_FOLDER_MIN = 100;
const PRACTICE_MEANING: Record<LearningLanguage, (n: number) => string> = {
  ja: (n) => `practice word ${n}`,
  en: (n) => `練習用の単語 ${n}`,
};
/** Answers given on each of the last few days (oldest first), so a streak shows. */
const HISTORY: ReviewGrade[][] = [
  ['good', 'good', 'hard'],
  ['good', 'again', 'good'],
  ['easy', 'good', 'good'],
  ['good', 'good', 'again'],
  // Yesterday ends with "Again" for some words: they are due again today.
  ['good', 'hard', 'again'],
];

/**
 * Adds the sample words (and folders) of `language` that are not in its library yet, and
 * study history for some of them. Returns how many cards were added.
 */
export function loadSampleData(
  db: Db,
  language: LearningLanguage,
  now: Date = new Date(),
  /** Words each folder is topped up to (tests that don't need the volume pass 0). */
  folderMin: number = SAMPLE_FOLDER_MIN,
) {
  const existingTerms = new Set(listAllCards(db, language).map((c) => normalizeTerm(c.term)));
  const folderIds = new Map(listActiveChildFolders(db, null, language).map((f) => [f.name, f.id]));
  const start = now.getTime() - (HISTORY.length + 3) * DAY;
  const added: string[] = [];
  /** Practice words added (new; never part of the history below). */
  let practice = 0;

  SAMPLES[language].forEach(({ name, words }) => {
    let folderId: string | null = null;
    if (name !== null) {
      folderId = folderIds.get(name) ?? createFolder(db, name, new Date(start), language).id;
      folderIds.set(name, folderId);
    }
    for (const [term, reading, meaning, example] of words) {
      if (existingTerms.has(normalizeTerm(term))) continue;
      const card = createCard(
        db,
        {
          term,
          reading,
          meaning,
          examples: example ? [{ sentence: example[0], translation: example[1] }] : [],
          folderId,
          language,
        },
        new Date(start + added.length * 60_000),
      );
      existingTerms.add(normalizeTerm(term));
      added.push(card.id);
    }
    if (folderId === null) return; // the Inbox stays small
    for (let n = words.length + 1; n <= folderMin; n++) {
      const term = `${name} ${n}`;
      if (existingTerms.has(normalizeTerm(term))) continue;
      createCard(
        db,
        { term, meaning: PRACTICE_MEANING[language](n), folderId, language },
        new Date(start + (added.length + practice) * 60_000),
      );
      existingTerms.add(normalizeTerm(term));
      practice++;
    }
  });

  // About a third of the new words get answers over the last days: some learned, some due
  // today, a few forgotten once; the rest stay new.
  const studied = added.filter((_, i) => i % 3 === 0);
  HISTORY.forEach((grades, d) => {
    const day = new Date(now.getTime() - (HISTORY.length - d) * DAY);
    day.setHours(8, 0, 0, 0);
    // A word's first day takes a few answers (its learning steps come back in the session):
    // the app reads the answers a new word takes from these.
    const passes = d === 0 ? FIRST_DAY_ANSWERS : 1;
    for (let pass = 0; pass < passes; pass++) {
      studied.forEach((cardId, i) => {
        // About 10 seconds an answer, as a learner studies (the app reads its pace from these).
        const at = day.getTime() + (pass * studied.length + i) * SAMPLE_ANSWER_MS;
        gradeCard(db, cardId, pass === 0 ? grades[i % grades.length] : 'good', new Date(at));
      });
    }
  });
  return added.length + practice;
}

/**
 * Development only: deletes every card, folder, goal, session and answer of both learning
 * languages, so sample data can be loaded fresh. Settings (languages, session length, memory
 * target) stay.
 */
export function deleteAllData(db: Db) {
  // Expo's Drizzle transactions are synchronous: the callback must not be async.
  db.transaction((tx) => {
    for (const table of [
      studyPlanCards,
      studyPlanTargets,
      studyPlans,
      studySessions,
      reviewLogs,
      reviewStates,
      cards,
      folders,
    ]) {
      tx.delete(table).run();
    }
  });
}
