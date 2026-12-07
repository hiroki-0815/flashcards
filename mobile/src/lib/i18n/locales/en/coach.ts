// Study Coach: the coach's sentences (templates filled with the learner's own numbers).
export const coach = {
  title: 'Study Coach',
  listSeparator: ', ',
  greet_one:
    "Hi! Let's make your study plan together. You have {{count}} card, and memory is established for {{learned}} so far.",
  greet_other:
    "Hi! Let's make your study plan together. You have {{count}} cards, and memory is established for {{learned}} so far.",
  greetDue_one: '{{count}} review is due today, too.',
  greetDue_other: '{{count}} reviews are due today, too.',
  greetEmpty:
    "Hi! Let's make your study plan together. First, add a few cards: then I can plan them for you.",
  askPlaces: 'What would you like to memorize? Pick one or more folders.',
  askDeadline: 'By when would you like to know them?',
  askMinutes: 'How much time can you study a day?',
  recommendMinutes:
    'Your plan needs about {{needed}} min on its busiest day, so I recommend {{minutes}} min a day.',
  minutesRecommended: '{{minutes}} min · Recommended',
  askReminders: 'Should I remind you to study? Pick up to 3 times, or none.',
  ackPlacesNew_one: '{{name}}: {{count}} card, all new.',
  ackPlacesNew_other: '{{name}}: {{count}} cards, all new.',
  ackPlacesMixed_one:
    '{{name}} has {{count}} card: {{started}} first studied, {{notStarted}} still new.',
  ackPlacesMixed_other:
    '{{name}} has {{count}} cards: {{started}} first studied, {{notStarted}} still new.',
  ackPlacesAllStarted_one:
    "You've first studied the {{count}} card in {{name}}. The plan's reviews establish your memory.",
  ackPlacesAllStarted_other:
    "You've first studied all {{count}} cards in {{name}}. The plan's reviews establish your memory.",
  ackPlacesEmpty: "{{name}} has no cards yet. Let's pick another one.",
  ackPlacesDue_one: '{{count}} of them is due for review today.',
  ackPlacesDue_other: '{{count}} of them are due for review today.',
  ackDeadline_one:
    "{{date}}: {{days}} days, including today. That's about {{count}} new card a day.",
  ackDeadline_other:
    "{{date}}: {{days}} days, including today. That's about {{count}} new cards a day.",
  ackDeadlineToday_one: 'Just today, then: about {{count}} new card.',
  ackDeadlineToday_other: 'Just today, then: about {{count}} new cards.',
  ackDeadlineReviewOnly:
    "{{date}}: {{days}} days, including today. You've first studied every card, so this plan is about reviews.",
  ackMinutesFit:
    '{{minutes}} min a day works: even the busiest day needs only about {{busiest}} min.',
  ackNoLimit: 'No time limit. The busiest day needs about {{busiest}} min.',
  ackMinutesTight:
    '{{minutes}} min a day is a bit tight: the busiest day needs about {{needed}} min.',
  ackMinutesSevere:
    '{{minutes}} min a day is far from enough for this plan: the busiest day needs about {{needed}} min, about {{times}} times your time.',
  fixOffer: "Here's what would work:",
  noFitReviews:
    "Reviews of words you've already studied need more than {{minutes}} min on some days, so no deadline or folder choice fits that time yet.",
  noFitYear: 'Even spread over a year, some days would need more than {{minutes}} min.',
  recommendHigh:
    "This plan needs about {{needed}} min on its busiest day. Pick the time you really have, and I'll find a pace that fits.",
  ackJourney_one:
    "Let's keep all {{count}} word and learn at your own pace, {{minutes}} min a day. About {{milestone}} will be first studied by {{date}}, and the rest by about {{finish}}. I'll adjust the dates as you go.",
  ackJourney_other:
    "Let's keep all {{count}} words and learn at your own pace, {{minutes}} min a day. About {{milestone}} will be first studied by {{date}}, and the rest by about {{finish}}. I'll adjust the dates as you go.",
  ackJourneyOpen_one:
    "Let's keep all {{count}} word at {{minutes}} min a day. Reviews come first, then new words as your time allows: about {{milestone}} first studied by {{date}}. I'll set a date for the rest once there's room, and adjust as you go.",
  ackJourneyOpen_other:
    "Let's keep all {{count}} words at {{minutes}} min a day. Reviews come first, then new words as your time allows: about {{milestone}} first studied by {{date}}. I'll set a date for the rest once there's room, and adjust as you go.",
  ackOverdue_one:
    'Before the new cards, there is {{count}} overdue review to catch up on (about {{minutes}} min).',
  ackOverdue_other:
    'Before the new cards, there are {{count}} overdue reviews to catch up on (about {{minutes}} min).',
  ackReminders: "I'll remind you at {{times}} on days with cards to study.",
  ackNoReminders: 'No reminders. You can turn them on later.',
  tightAccepted: 'Okay, keeping {{minutes}} min a day. Some days may run a little over.',
  tightAcceptedSevere:
    'Okay, keeping {{minutes}} min a day. Most days will need more than that, so you may fall behind. You can change the plan any time.',
  editPlaces: 'Sure. Which folders instead?',
  editDeadline: "Sure. What's the new deadline?",
  editMinutes: 'Sure. How much time a day?',
  editReminders: 'Sure. When should I remind you?',
  planReady: "Here's your plan. Check it, then start when you're ready.",
  planUpdated: "I've updated your plan.",
  restartConfirm: 'Start over? Your answers so far will be cleared.',
  restartYes: 'Start over',
  restartNo: 'Keep going',
  restartCancelled: "Okay, let's pick up where we left off.",
  startOver: 'Start over',
  recommendDeadlineLater:
    "No problem. Tell me how much time you can study a day, and I'll suggest a realistic deadline.",
  recommendDeadline:
    "At {{minutes}} min a day, I'd aim for {{date}}: even the busiest day fits in your time.",
  recommendDeadlineNoLimit:
    'With no daily limit, any date works: the later it is, the less each day. Pick what suits you.',
  recommendMinutesUnknown:
    "I need a deadline or a daily time to work out the other. Pick a time that's easy to keep up every day; you can change it later.",
  recommendReminders:
    'A reminder at the time you usually study helps most. Pick one, or none for now; you can change it later.',
  recommendPlan: "This plan fits your time. I'd start it as it is.",
  recommendFixJourney: "I'd keep all your words and learn at your own pace: the first option.",
  recommendFixMinutes: "I'd study a bit longer each day: the first option.",
  recommendFixOwnPace:
    "I'd learn at your own pace: your daily time stays the same, and new words start as soon as there's room.",
  deadlineRecommended: '{{label}} · Recommended',
  topicFsrs:
    "I schedule reviews with FSRS, a spaced-repetition method: each word comes back around the time you'd start to forget it (aiming for {{retention}}% recall). Easy words come back less often, hard ones sooner.",
  topicForgotten:
    'Forgetting is part of learning. Answer "Again" and the word comes back soon, then at growing intervals. Nothing is lost, and the plan already counts these reviews.',
  topicEstablished:
    "A word's memory counts as established when it's in long-term review, its memory stability is at least {{days}} days, and your chance of recalling it now is at least {{recall}}%. Right now, {{established}} of your {{total}} words are established. A goal is complete once all its words are.",
  topicWorkload:
    'On this plan: about {{count}} new words a day, and the busiest day needs about {{busiest}} min with reviews.',
  topicWorkloadUnknown: 'Once I know your deadline, I can work out how much each day takes.',
  topicMissedDays:
    'Missing a day is fine: nothing is lost. Missed reviews wait for you, the most overdue first, and the remaining new words are spread over the days left.',
  topicMissedDaysJourney:
    "Missing a day is fine: nothing is lost. Missed reviews wait for you, the most overdue first, and new words start again as soon as there's room.",
  topicFinish:
    "If you keep to the plan, you'll have started every word by {{date}}. Your memory keeps building with reviews after that.",
  topicFinishTight:
    "At {{minutes}} min a day this plan doesn't fit your time, so {{date}} isn't realistic yet.",
  topicFinishJourney:
    "At {{minutes}} min a day, you'd start every word by about {{finish}}. It's an estimate that follows your real progress.",
  topicFinishJourneyOpen:
    "Reviews fill your time for now, so there's no finish date yet. New words start as soon as there's room.",
  topicFinishSuggested: 'At {{minutes}} min a day, you could start every word by {{date}}.',
  topicFinishNone: 'At {{minutes}} min a day, no date within a year fits all these words.',
  topicFinishUnknown: "Tell me your deadline or your daily time, and I'll work it out.",
  topicAdjust:
    'Yes. Tap any answer above to change it now, or change the goal later in its details. Your progress is always kept.',
  topicOther: 'I can answer questions about this plan, reviews and memory, but not that one.',
  whatIfClarify: "Just to check, here's what that would mean.",
  whatIfDeadline:
    'By {{date}}: about {{count}} new words a day, and the busiest day needs about {{busiest}} min.',
  whatIfFits: 'At {{minutes}} min a day, it fits: the busiest day needs about {{busiest}} min.',
  whatIfTight:
    "At {{minutes}} min a day, it doesn't fit: the busiest day needs about {{busiest}} min.",
  whatIfNoLimit: 'Without a daily limit, the busiest day needs about {{busiest}} min.',
  whatIfUnknown: 'I can work that out once I know your deadline.',
  whatIfReminders: "I'd remind you at {{times}}.",
  whatIfNoReminders: "I wouldn't send reminders.",
  whatIfSame: "That's what you have now.",
  whatIfAsk: 'Should I change it?',
  whatIfKept: 'OK, nothing changed.',
  whatIfYes: 'Change it',
  whatIfNo: 'Keep as is',
  notUnderstood: "Sorry, I didn't quite get that. You can also tap an option.",
  notReadOffline:
    "I can't read typed answers while you're offline. Send it again once you're back online, or tap an option.",
  notReadBusy: "I can't read typed answers right now. Try again later, or tap an option.",
  notReadTimeout: 'That took too long. Send it again, or tap an option.',
  notReadFolders:
    'Folders are picked by tapping, not typing. To change them, tap the folders you chose above.',
  notReadRemindersOff:
    "Notifications are off for this app, so I can't remind you. You can turn them on in Settings, or tap an option.",
  confirmed_one:
    'Your plan is set! Today: {{count}} new card, about {{minutes}} min. Ready for your first session?',
  confirmed_other:
    'Your plan is set! Today: {{count}} new cards, about {{minutes}} min. Ready for your first session?',
  confirmedReviews:
    'Your plan is set! Today is for reviews, about {{minutes}} min. Ready to start?',
  more: 'More…',
  pickPlace: 'Pick a folder above',
  useAllCards: 'Use all cards',
  useOnePlace: 'Use this folder',
  usePlaces: 'Use these {{count}} folders',
  done: 'Done',
  pickDate: 'Pick a date',
  useDate: 'Use {{date}}',
  dayEarlier: 'One day earlier',
  dayLater: 'One day later',
  noReminders: 'No reminders',
  remindersOff:
    "Notifications are off for this app, so reminders can't be sent. You can turn them on in Settings.",
  fixJourney_one: 'Keep all {{count}} word · learn at your own pace',
  fixJourney_other: 'Keep all {{count}} words · learn at your own pace',
  fixJourneyDetail:
    'About {{milestone}} first studied by {{date}}, the rest by about {{finish}} · {{minutes}} min a day',
  fixJourneyDetailOpen:
    'Reviews first, then new words as your time allows: about {{milestone}} first studied by {{date}} · {{minutes}} min a day',
  fixMinutes: 'Study a bit longer each day',
  fixDetail_one: '{{count}} word · {{minutes}} min a day · by {{date}}',
  fixDetail_other: '{{count}} words · {{minutes}} min a day · by {{date}}',
  keepAnyway: 'Keep {{minutes}} min anyway',
  keepAnywaySevere: 'Keep {{minutes}} min anyway (most days will run over)',
  answerHint: 'Change this answer',
  answerNoLimit: 'No time limit',
  answerMinutes: '{{minutes}} min a day',
  answerJourney_one: 'Keep all {{count}} word',
  answerJourney_other: 'Keep all {{count}} words',
  planTitle: 'Your plan',
  planDeadline_one: 'By {{date}} · {{count}} day',
  planDeadline_other: 'By {{date}} · {{count}} days',
  planNoLimit: 'No daily time limit',
  planNotFit: "Doesn't fit {{minutes}} min a day: the busiest day needs about {{busiest}} min",
  planStep1_one: 'Step 1 · by {{date}}: about {{count}} word first studied',
  planStep1_other: 'Step 1 · by {{date}}: about {{count}} words first studied',
  planStep2: 'Step 2 · by about {{date}}: all {{total}} words first studied',
  planStep2Open: 'Step 2 · all {{total}} words first studied: a date once your reviews leave room',
  planWords_one: '{{count}} word in all',
  planWords_other: '{{count}} words in all',
  planAdaptive:
    'Your plan adjusts itself as you study: reviews come first, and new words are added as your time allows. Dates are estimates. Studying a word for the first time is only the first step; reviews establish your memory.',
  planDetails: 'Plan details',
  planNewToday_one: '{{count}} new word today',
  planNewToday_other: '{{count}} new words today',
  planEstimate:
    'Dates are estimates and update as you study. Studying a word for the first time is only the first step; reviews establish your memory.',
  planMinutes: 'Up to {{minutes}} min a day',
  planNew_one: 'About {{count}} new card a day ({{total}} in all)',
  planNew_other: 'About {{count}} new cards a day ({{total}} in all)',
  planNoNew: 'No new cards: every card has been first studied',
  planReviews_one: 'About {{count}} review in all, as your memory needs it',
  planReviews_other: 'About {{count}} reviews in all, as your memory needs them',
  planBusiest: 'Busiest day: about {{minutes}} min',
  planOverdue_one: 'First, {{count}} overdue review to catch up on (about {{minutes}} min)',
  planOverdue_other: 'First, {{count}} overdue reviews to catch up on (about {{minutes}} min)',
  planReviewOnly_one: 'The last {{count}} day is for review only',
  planReviewOnly_other: 'The last {{count}} days are for review only',
  planReminders: 'Reminders at {{times}}',
  planNoReminders: 'No reminders',
  scheduleTitle: 'Minutes a day (estimate)',
  scheduleNew: 'With new cards',
  scheduleReview: 'Reviews only',
  scheduleWeeks: 'Each bar is a week (its busiest day).',
  whyTitle: 'Why this plan works',
  whySpaced:
    'Spaced repetition: you see each word again just as it starts to fade. Reviews spread over days help memory last much longer than cramming the night before.',
  whyRecall:
    'Active recall: you try to remember the answer before you see it. That effort is what makes a memory stronger.',
  whyAdaptive:
    'Adaptive intervals: every answer (Again, Hard, Good, Easy) sets when the card comes back: sooner if it was hard, later if it was easy. The schedule follows how well you actually remember.',
  whyPlan:
    'This plan spreads new cards over the days before your deadline and keeps the last days for review. The minutes are estimates from your own pace, so real days may be a little lighter or heavier.',
  whyHonest:
    'No method can promise you will remember every word, but short, regular sessions give you the best chance.',
  startPlan: 'Start this plan',
  startStudying: 'Start studying now',
  later: 'Later',
  addCard: 'Add a card',
  typeLabel: 'Type an answer',
  typeDeadline: 'Or type it: next Friday, 12/20…',
  typeMinutes: 'Or type your own: 25 min, 90 min, 2 hours…',
  typeReminders: 'Or type it: 7:30 and 21:00…',
  typePlan: 'Type a change: make it 20 min a day…',
  send: 'Send',
  typing: 'The coach is typing…',
  reading: 'Reading your answer…',
  ackOwnPace:
    'At your own pace, then: no deadline. Your plan follows your daily time: reviews first, and new words as time allows.',
  ackOwnPaceMinutes_one:
    'At {{minutes}} min a day: {{count}} new word today, and every word first studied by about {{finish}}. The estimate follows your real progress.',
  ackOwnPaceMinutes_other:
    'At {{minutes}} min a day: {{count}} new words today, and every word first studied by about {{finish}}. The estimate follows your real progress.',
  ackOwnPaceOpen:
    "At {{minutes}} min a day, reviews fill your time for now, so there's no estimate yet. New words start as soon as there's room, and the estimate will follow as you study.",
  ownPaceNeedsMinutes:
    'Learning at your own pace needs a daily time, so the plan knows how much fits each day.',
  recommendOwnPace:
    "At {{minutes}} min a day, no date within a year fits all these words. I'd learn at your own pace: your time stays the same, and new words come as it allows.",
  whatIfOwnPace:
    "At your own pace with {{minutes}} min a day, you'd first study every word by about {{finish}} (an estimate).",
  whatIfOwnPaceOpen:
    "At your own pace with {{minutes}} min a day, reviews fill your time for now, so there's no estimate yet.",
  whatIfOwnPaceMinutes: 'At your own pace, I need a daily time to work out an estimate.',
  answerOwnPace: 'At my own pace',
  fixOwnPace: 'At my own pace, {{minutes}} min a day (no deadline)',
  planOwnPace: 'At your own pace (no deadline)',
  planOwnPaceFinish: 'Every word first studied by about {{date}}',
  planOwnPaceOpen: 'A date for first studying every word will follow as you study',
  offerIntro: 'Here are some plans that fit. Pick one to start; you can change it any time.',
  offerKept: "Okay, none of these. Let's go on.",
  recommendStarter:
    'No problem. Here are a few easy ways to start at your own pace: no deadline, and the plan adjusts as you go. Pick one; you can change it any time.',
  offerOwnPace: 'At my own pace, {{minutes}} min a day',
  offerBy: 'By {{date}}, {{minutes}} min a day',
  offerDetail_one: '{{count}} new word today · every word first studied by about {{finish}}',
  offerDetail_other: '{{count}} new words today · every word first studied by about {{finish}}',
  offerDetailOpen: 'Reviews first for now · an estimate will follow as you study',
  offerNone: 'None of these',
  factMinutes_one: '{{count}} min',
  factMinutes_other: '{{count}} min',
  factWords_one: '{{count}} word',
  factWords_other: '{{count}} words',
  factPercent: '{{value}}%',
};
