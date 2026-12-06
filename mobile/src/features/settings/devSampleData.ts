// Development only: fills the library of a learning language with realistic words and some
// study history, so screens can be tried on a phone. Safe to run twice (no duplicates).
import type { LearningLanguage } from '@/db/schema';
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
export function loadSampleData(db: Db, language: LearningLanguage, now: Date = new Date()) {
  const existingTerms = new Set(listAllCards(db, language).map((c) => normalizeTerm(c.term)));
  const folderIds = new Map(listActiveChildFolders(db, null, language).map((f) => [f.name, f.id]));
  const start = now.getTime() - (HISTORY.length + 3) * DAY;
  const added: string[] = [];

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
  });

  // About a third of the new words get answers over the last days: some learned, some due
  // today, a few forgotten once; the rest stay new.
  const studied = added.filter((_, i) => i % 3 === 0);
  HISTORY.forEach((grades, d) => {
    const day = new Date(now.getTime() - (HISTORY.length - d) * DAY);
    day.setHours(8, 0, 0, 0);
    studied.forEach((cardId, i) => {
      gradeCard(db, cardId, grades[i % grades.length], new Date(day.getTime() + i * 60_000));
    });
  });
  return added.length;
}
