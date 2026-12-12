// Study Coach, words first (P4): the coach's sentences, the options and the plan card. Every
// date and number is the planning engine's, filled into these templates.
export const planCoach = {
  title: 'Study Coach',
  listSeparator: ', ',
  greet:
    "Hi! Which words would you like to memorize? Pick one or more folders, and we'll find a pace that suits you.",
  greetEmpty: 'Hi! Add a few cards first, and then I can plan them for you.',
  ackWordsNew_one: '{{name}}: {{count}} word, new to you.',
  ackWordsNew_other: '{{name}}: {{count}} words, all new to you.',
  ackWordsStudied_one: '{{name}}: {{count}} word you have studied before.',
  ackWordsStudied_other: '{{name}}: {{count}} words, all studied before.',
  ackWordsMixed_one: '{{name}}: {{count}} word, {{started}} of them studied before.',
  ackWordsMixed_other: "{{name}}: {{count}} words, {{started}} of which you've studied before.",
  workingPlan: 'Working out your plan…',
  workingMinutes: 'Working out {{minutes}} min a day…',
  workingDeadline: 'Checking {{date}}…',
  workingTimes: 'Comparing daily times…',
  workingWhy: 'Looking at what sets the pace…',
  leadEnough:
    'All {{words}} words are in your plan. About {{minutes}} min a day is enough to memorize {{percent}}% of them ({{targetWords}} words).',
  leadChosen:
    'With {{minutes}} min a day, you would memorize {{percent}}% of your {{words}} words ({{targetWords}} words).',
  when: "That's likely around {{date}}, and around {{late}} at the latest.",
  whenSame: "That's likely around {{date}}.",
  whenOpen: "That's likely around {{date}}, though it could take a while longer.",
  notSooner:
    "Studying longer each day wouldn't make it much sooner, so there's no need to push yourself.",
  provisional: "It's a first estimate, and it will get sharper as you review.",
  noDate:
    "With {{minutes}} min a day, {{percent}}% of your {{words}} words wouldn't be memorized within a year.",
  routineLead:
    "All {{words}} words are in your plan. From your reviews so far, I can't give a date yet for memorizing {{percent}}% of them ({{targetWords}} words): none of the daily times I plan with (up to an hour) gets there within a year.",
  routinePlan:
    "So for now I'd keep a steady {{minutes}} min a day: about what each day's reviews and new words take.",
  routineChosen:
    'With {{minutes}} min a day, reviews come first and new words start as the time allows.',
  reassess: "As your reviews show how your memory develops, I'll keep updating the plan.",
  usualLead:
    "All {{words}} words are in your plan. You've only just started reviewing, so I can't estimate your own pace yet.",
  usualPlan:
    "As a provisional guide: a learner with typical memory would memorize {{percent}}% of them ({{targetWords}} words) around {{date}} with about {{minutes}} min a day. I'd start there.",
  usualStart: "I'd start with about {{minutes}} min a day.",
  usualChosen: '{{minutes}} min a day is a fine way to start.',
  deadlineCannot:
    "Whether every word is memorized by {{date}} can't be estimated yet: it depends on the few hardest words.",
  deadlineLikely:
    '{{date}} works: with {{minutes}} min a day, {{targetWords}} of your {{words}} words are likely memorized by then.',
  deadlinePossible: '{{date}} is possible with {{minutes}} min a day, but not certain.',
  deadlineUnlikely:
    'With {{minutes}} min a day, {{date}} is unlikely: about {{realistic}} of your {{words}} words would be memorized by then.',
  deadlineTooSoon:
    'Memories need days between reviews to settle, so even with much more time a day, around {{earliest}} is the earliest realistic date.',
  deadlineSettle: "More time a day wouldn't change much: memories need more days to settle.",
  deadlineMoreMinutes: 'About {{minutes}} min a day would make it likely.',
  deadlineLaterDay: 'With {{minutes}} min a day, {{day}} is realistic.',
  deadlineNoLaterDay: 'With the current plan, no deadline within a year looks likely.',
  movedLater_one: "That's about {{count}} day later.",
  movedLater_other: "That's about {{count}} days later.",
  movedSooner_one: "That's about {{count}} day sooner.",
  movedSooner_other: "That's about {{count}} days sooner.",
  movedNone: "That's about the same as before.",
  cardUpdated: "I've updated your plan.",
  failed: "Sorry, I couldn't work out the plan just now.",
  lessIntro:
    'Your {{words}} words stay the same. With less time a day, here is when they would be memorized:',
  lessNone: '{{minutes}} min a day is the shortest plan I make.',
  moreIntro: 'More time a day gets there sooner:',
  anyIntro: "Here's what each daily time would mean for your {{words}} words:",
  whatIfClarify: "Just to check, here's what that would mean.",
  whatIfAsk: 'Should I change it?',
  whatIfSame: "That's what you have now.",
  whatIfKept: 'OK, nothing changed.',
  topicFinish: 'With {{minutes}} min a day, {{targetWords}} words memorized:',
  whyConsolidation: "Memories need days between reviews to settle, and that can't be rushed.",
  whyWorkload:
    'Reviews of the other words in your library (outside this plan) also take part of each day.',
  whyRecall:
    'Your reviews so far show these words need a few more repetitions than usual to stick. That takes more days, and each review still moves you forward.',
  whyConfidence:
    "I don't know your memory well yet, so I'm estimating cautiously. It will sharpen as you review.",
  reviewSooner:
    "One thing that may help: reviewing words a little sooner. With the memory target at 95% in Settings (how likely you are to recall a word when it comes back, not how many words you learn) and {{minutes}} min a day, you'd likely get there around {{date}}.",
  soonerUnknown:
    "Until I can estimate a date, I can't tell how much sooner more time would get you there. I'll know more as you review.",
  ackDeadline: 'A deadline of {{date}}, with the same words.',
  ackNoDeadline: 'No deadline, then: the plan goes at its own pace.',
  ackRecommended: 'Back to my recommendation.',
  shortAlready:
    'Increasing your daily study time is unlikely to make a big difference to when you memorize all your words, so I recommend {{minutes}} minutes a day.',
  ackMinutes: 'Sure, {{minutes}} min a day.',
  alreadySo: "That's already your plan.",
  ackReminders: "I'll remind you at {{times}} on days with words to study.",
  limitAsk: 'Shall I make {{limit}} min a day your upper limit?',
  ackLimit: 'Up to {{limit}} min a day, then.',
  ackNoLimit: 'No daily limit, then.',
  limitOverMinutes: "{{minutes}} min is more than that, so I'll choose a time within it.",
  limitDropped: "That's more than your {{limit}}-minute limit, so I've removed the limit.",
  paceFaster:
    "You'd like to finish sooner, so this plan uses the faster pace: {{minutes}} min a day instead of the recommended {{recommended}}.",
  paceFasterWithinLimit:
    'The faster pace takes {{faster}} min a day, more than your {{limit}}-minute limit. Within it, {{limit}} min a day gets most words memorized sooner.',
  paceNotFasterWithinLimit:
    "The faster pace takes {{faster}} min a day, more than your {{limit}}-minute limit. Within it, more time wouldn't make it meaningfully sooner, so I kept the recommended {{recommended}} min.",
  paceLimit:
    "I'd recommend {{recommended}} min a day, but you can do up to {{limit}}, so this plan uses {{limit}} min a day.",
  ackDelegated: 'Leave it to me.',
  ackNoReminders: 'No reminders. You can turn them on later.',
  accepted: "Great, let's go with {{minutes}} min a day!",
  acceptedDeadline: "Great, let's go with {{minutes}} min a day until {{date}}!",
  askReminders:
    "One last thing: should I remind you when it's time to study? Pick up to 3 times, or none.",
  askRemindersAgain: 'When should I remind you?',
  cardReady: "Here's your plan. Start whenever you're ready.",
  noDeadlineAlready: 'There is no deadline now: the plan goes at its own pace.',
  askDeadline: 'By when do you need them?',
  backNothing: "There's nothing to go back to.",
  ackBack: 'OK, back to how it was.',
  restartConfirm: 'Start over? Your choices so far will be cleared.',
  restarted: "Let's start again. Which words would you like to memorize?",
  restartCancelled: "OK, let's pick up where we left off.",
  saved_one:
    'Your plan is set! Today takes about {{minutes}} min ({{count}} new word, {{reviews}} reviews). Shall we start?',
  saved_other:
    'Your plan is set! Today takes about {{minutes}} min ({{count}} new words, {{reviews}} reviews). Shall we start?',
  savedNothingToday: 'Your plan is set! Nothing is left for today.',
  notUnderstood: "Sorry, I didn't quite get that. You can also tap an option.",
  notReadOffline:
    "I can't read typed answers while you're offline. Send it again once you're back online, or tap an option.",
  notReadBusy: "I can't read typed answers right now. Try again later, or tap an option.",
  notReadTimeout: 'That took too long. Send it again, or tap an option.',
  noted: 'Got it.',
  notReadFolders: 'Folders are picked by tapping, not typing. To pick other words, start over.',
  notReadRemindersOff:
    "Notifications are off for this app, so I can't remind you. You can turn them on in Settings, or tap an option.",
  topicFsrs:
    "I schedule reviews with FSRS, a spaced-repetition method: each word comes back around the time you'd start to forget it (aiming for {{retention}}% recall). Easy words come back less often, hard ones sooner.",
  topicForgotten:
    'Forgetting is part of learning. Answer "Again" and the word comes back soon, then at growing intervals. Nothing is lost, and the plan already counts these reviews.',
  topicEstablished:
    "A word counts as memorized once its memory is established: it's in long-term review and you'd very likely recall it now. Your plan aims for {{percent}}% of the words.",
  topicWorkload:
    '{{minutes}} min a day: reviews come first, then new words as the time allows. Days with many reviews start fewer new words.',
  topicWorkloadUnknown: 'Once your plan is worked out, I can tell you how much each day takes.',
  topicMissedDays:
    'Missing a day is fine: nothing is lost. Missed reviews wait for you, the most overdue first, and the plan moves its dates to match.',
  topicFinishUnknown: 'Pick your words first, and I will work it out.',
  topicAdjust:
    'Yes. You can change the daily time or the deadline here now, or later from the goal. Your progress is always kept.',
  topicOther: 'I can answer questions about this plan, reviews and memory, but not that one.',
  // Options
  optionAccept: 'Use {{minutes}} min a day',
  optionAcceptDeadline: 'Use this plan',
  optionRecommended: 'Back to {{minutes}} min (recommended)',
  optionLessTime: 'I have less time',
  optionSooner: 'I want to finish sooner',
  optionDeadline: 'I have a deadline',
  optionMoreMinutes: 'Study {{minutes}} min a day',
  optionLaterDay: 'Move it to {{date}}',
  optionNoDeadline: 'No deadline',
  timeOption: '{{minutes}} min a day',
  timeWhen: 'Likely around {{date}}',
  timeNoDate: 'Not within a year',
  timeRecommended: '{{label}} · Recommended',
  timeKeep: 'Keep {{minutes}} min',
  whatIfYes: 'Change it',
  whatIfNo: 'Keep as is',
  restartYes: 'Start over',
  restartNo: 'Keep going',
  retry: 'Try again',
  startOver: 'Start over',
  startStudying: 'Start studying now',
  later: 'Later',
  addCard: 'Add a card',
  pickDate: 'Pick a date',
  useDate: 'Use {{date}}',
  dayEarlier: 'One day earlier',
  dayLater: 'One day later',
  // What the learner chose, as their bubble shows it
  saidMinutes: '{{minutes}} min a day',
  saidAccept: 'Use {{minutes}} min a day',
  saidAcceptDeadline: 'Use this plan ({{minutes}} min a day, by {{date}})',
  saidNoReminders: 'No reminders',
  saidStart: 'Start this plan',
  saidRecommended: 'Your recommendation',
  saidLessTime: 'I have less time',
  saidSooner: 'I want to finish sooner',
  saidDeadline: 'I have a deadline',
  saidNoDeadline: 'No deadline',
  saidChangeTime: 'Change daily time',
  saidChangeReminders: 'Change reminders',
  saidWhatIfYes: 'Change it',
  saidWhatIfNo: 'Keep as is',
  saidRestartYes: 'Start over',
  saidRestartNo: 'Keep going',
  saidRetry: 'Try again',
  // The plan card
  cardTitle: 'Your plan',
  cardWords_one: '{{count}} word · {{name}}',
  cardWords_other: 'All {{count}} words · {{name}}',
  cardOutlook: 'Memorized: {{percent}}% of them ({{targetWords}} words)',
  cardLikely: 'Likely around {{date}}',
  cardLate: 'Possibly as late as {{date}}',
  cardLateOpen: 'Possibly much later',
  cardNoDate: 'No date yet: it will follow as you review',
  cardUsual: 'Provisional guide (a typical learner): around {{date}}',
  cardProvisional: 'A first estimate: it gets more accurate as you review.',
  cardMinutes: '{{minutes}} min a day',
  cardFlexible: 'Reviews first, then new words as the time allows',
  cardSpread: 'New words spread until {{date}}, reviews first',
  cardDeadline: 'Deadline: {{date}}',
  cardDeadlineLikely: 'Likely by then',
  cardDeadlinePossible: 'Possible by then, but not certain',
  cardDeadlineUnlikely_one: 'Unlikely: about {{count}} word by then',
  cardDeadlineUnlikely_other: 'Unlikely: about {{count}} words by then',
  cardDeadlineCannot: "Can't be estimated yet",
  cardReminders: 'Reminders at {{times}}',
  cardNoReminders: 'No reminders',
  cardTarget: 'Goal',
  cardTargetOption: '{{percent}}%',
  cardChangeTime: 'Change daily time',
  cardAddDeadline: 'Add a deadline',
  cardRemoveDeadline: 'Remove the deadline',
  cardChangeReminders: 'Change reminders',
  cardUpdating: 'Updating your plan…',
  startPlan: 'Start this plan',
  // Typing
  typeLabel: 'Type a message',
  typePlan: 'Or type: 15 min a day, by 12/20, why so long?…',
  typeMinutes: 'Or type your own: 25 min…',
  typeDeadline: 'Or type it: next Friday, 12/20…',
  typeReminders: 'Or type it: 7:30 and 21:00…',
  send: 'Send',
  typing: 'The coach is typing…',
  reading: 'Reading your message…',
  usualReassess:
    "Once you've reviewed for a while, I'll replace this guide with your own estimate.",
  whyWorkloadToday:
    'Reviews of the other words in your library (outside this plan) also take part of each day: about {{count}} today.',
  cardUsualNote: "Not your own estimate yet: it will follow once you've reviewed for a while.",
  cardReviewsToday:
    'Today: {{goal}} reviews of these words, about {{other}} of the rest of your library',
  // All-word plans (P4b): every word is the goal; 90% and 95% are milestones on the way.
  workingStep: 'Working out {{minutes}} min a day…',
  allLead: 'This plan covers all {{words}} words. I recommend {{minutes}} min a day.',
  allLeadChosen: 'At {{minutes}} min a day, this plan covers all {{words}} words.',
  allLeadWords: 'This plan covers all {{words}} words.',
  allMilestones: "You'll likely have 90% of them memorized around {{d90}}, and 95% around {{d95}}.",
  allMilestone90: "You'll likely have 90% of them memorized around {{d90}}.",
  allWhen: 'Every word should be memorized around {{period}}.',
  allWhenNone:
    "At {{minutes}} min a day, memorizing every word within a year looks hard: there isn't enough time for new words and reviews.",
  allRoutine:
    "Even at an hour a day, memorizing all {{words}} words within a year looks hard. Start with {{minutes}} min a day, and I'll update the plan as your reviews show how your memory develops.",
  allTypical:
    'Your review history is still short, so these are provisional estimates based on a typical learner. They adjust to you as you keep reviewing.',
  allFaster:
    'With {{minutes}} min a day you would memorize most words sooner (90% around {{d90}}, 95% around {{d95}}), but every word would still take until about {{period}}.',
  allFaster90:
    'With {{minutes}} min a day you would memorize most words sooner (90% around {{d90}}), though every word takes about as long.',
  allOtherReviews:
    'Today you also have about {{count}} reviews of other words. Reviews come first, so at {{minutes}} min a day new words will wait a little at first. The dates above include this.',
  allOtherReviewsFill:
    "Today you also have about {{count}} reviews of other words: more than {{minutes}} min. Reviews come first, so new words start once they're caught up. The dates above include this.",
  datesAt: 'At {{minutes}} min a day',
  datesProvisional: 'Provisional',
  datesAllNone: 'Unlikely within a year',
  datesAllUnsure: 'Not enough history yet',
  allWhenUnsure:
    "There isn't enough review history yet to estimate when every word will be memorized. It will show as you keep reviewing.",
  cardAllUnsure: 'Every word: not enough history to estimate yet',
  allNotSooner:
    "More time a day wouldn't bring the last words much sooner: memories need days between reviews to settle.",
  allDeadlineLikely: 'You should have every word memorized by {{date}} at {{minutes}} min a day.',
  timeAllWords: '90% around {{d90}} · all words {{period}}',
  timeAllWordsOnly: 'All words {{period}}',
  timeAllNoDate: 'All words: not within a year',
  cardAllOutlook_one: 'Memorize {{count}} word',
  cardAllOutlook_other: 'Memorize all {{count}} words',
  cardFirstLearning: 'Every word studied once',
  card90: '90% memorized',
  card95: '95% memorized',
  cardAll: 'Every word memorized',
  cardAround: 'around {{date}}',
  cardPeriod: '{{period}}',
  cardAllNoDate: 'At {{minutes}} min a day, not within a year',
  cardAllRoutine: 'Not within a year even at an hour a day; reassessed as you review',
  cardTypical: "Provisional: a typical learner's pace, until your own record is long enough.",
  cardReviewsTodayGoalOnly:
    'Today: {{goal}} reviews of these words, none from the rest of your library',
};
