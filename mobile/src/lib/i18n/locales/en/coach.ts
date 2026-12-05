// Study Coach: the coach's sentences (templates filled with the learner's own numbers).
export const coach = {
  title: 'Study Coach',
  listSeparator: ', ',
  greet_one:
    "Hi! Let's make your study plan together. You have {{count}} card, and you've learned {{learned}} so far.",
  greet_other:
    "Hi! Let's make your study plan together. You have {{count}} cards, and you've learned {{learned}} so far.",
  greetDue_one: '{{count}} review is due today, too.',
  greetDue_other: '{{count}} reviews are due today, too.',
  greetEmpty:
    "Hi! Let's make your study plan together. First, add a few cards: then I can plan them for you.",
  askPlaces: 'What would you like to memorize? Pick one or more folders.',
  askDeadline: 'By when would you like to know them?',
  askMinutes: 'How much time can you study a day?',
  askReminders: 'Should I remind you to study? Pick up to 3 times, or none.',
  ackPlacesNew_one: '{{name}}: {{count}} card, all new.',
  ackPlacesNew_other: '{{name}}: {{count}} cards, all new.',
  ackPlacesMixed_one: '{{name}} has {{count}} card: {{started}} started, {{notStarted}} still new.',
  ackPlacesMixed_other:
    '{{name}} has {{count}} cards: {{started}} started, {{notStarted}} still new.',
  ackPlacesAllStarted_one:
    "You've already started the {{count}} card in {{name}}. The plan keeps it fresh with reviews.",
  ackPlacesAllStarted_other:
    "You've already started all {{count}} cards in {{name}}. The plan keeps them fresh with reviews.",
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
    "{{date}}: {{days}} days, including today. You've started every card, so this plan is about reviews.",
  ackMinutesFit:
    '{{minutes}} min a day works: even the busiest day needs only about {{busiest}} min.',
  ackNoLimit: 'No time limit. The busiest day needs about {{busiest}} min.',
  ackMinutesTight:
    "{{minutes}} min a day is tight: the busiest day needs about {{needed}} min. Here's what would work:",
  ackOverdue_one:
    'Before the new cards, there is {{count}} overdue review to catch up on (about {{minutes}} min).',
  ackOverdue_other:
    'Before the new cards, there are {{count}} overdue reviews to catch up on (about {{minutes}} min).',
  ackReminders: "I'll remind you at {{times}} on days with cards to study.",
  ackNoReminders: 'No reminders. You can turn them on later.',
  tightAccepted: 'Okay, keeping {{minutes}} min a day. Some days may run a little over.',
  editPlaces: 'Sure. Which folders instead?',
  editDeadline: "Sure. What's the new deadline?",
  editMinutes: 'Sure. How much time a day?',
  editReminders: 'Sure. When should I remind you?',
  planReady: "Here's your plan. Check it, then start when you're ready.",
  planUpdated: "I've updated your plan.",
  notUnderstood: "Sorry, I didn't quite get that. You can also tap an option.",
  confirmed_one:
    'Your plan is set! Today: {{count}} new card, about {{minutes}} min. Ready for your first session?',
  confirmed_other:
    'Your plan is set! Today: {{count}} new cards, about {{minutes}} min. Ready for your first session?',
  confirmedReviews:
    'Your plan is set! Today is for reviews, about {{minutes}} min. Ready to start?',
};
