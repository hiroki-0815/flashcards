# Product — the bigger picture

> **Collect throughout the day. Memorize on the way.**

This file describes what the app is, who it is for and why it exists. It changes rarely. Update it whenever a change affects the product: a user-facing feature is added, removed or changed, or a product decision is made. Record each update in the decision log at the bottom. For *how* and *when* things get built, see [development-plan.md](development-plan.md).

## What the app is

An iOS-first vocabulary app for **learners of Japanese** and **Japanese speakers learning English**. Learners save the words they meet in their own lives into a personal library and memorize them in short sessions, mainly on the train.

Each learner learns **one language at a time** (Japanese or English, chosen on first launch and changeable in Settings); every screen, rule and study session is shaped for that language. Each learning language has its own library. The **personal vocabulary library** and a **convenient way to memorize it** are the product. AI is the tool that makes filling the library effortless. It is not the product itself.

## The problem

Japanese learners run into unfamiliar words all day: on menus, signs, packaging, in manga, books and screenshots, and in the objects around them. Most of those words are lost because:

- Writing a good flashcard by hand (word, reading, meaning, example) takes too long in the moment.
- Generic word lists don't contain the words *this* learner actually meets.
- Study time is short and fragmented, often a few minutes on a crowded train with one free hand and a weak connection.
- Existing flashcard apps are general-purpose. They don't understand Japanese (readings, kanji vs kana) or the effort of making cards.

## Who it is for

Japanese learners who:

- Meet unfamiliar words throughout their daily life.
- Want to learn vocabulary tied to their own experiences.
- Have little time for dedicated study and study while commuting.
- Find making flashcards by hand tedious.
- Want to organize vocabulary their own way.
- Need review to work without a reliable internet connection.

Japanese speakers learning English, with the same needs (words from their own life, short study on the train), get the app in Japanese with English cards.

**Goal:** this app becomes the one place a learner keeps *every* word they want to remember in the language they are learning.

## Value

| For the learner | How the app delivers it |
|---|---|
| Capture a word in seconds | Photograph objects or Japanese text, or type a word, and AI suggests the reading, meaning and examples. Only the chosen words become cards. |
| Words that matter to *me* | The library is built from the learner's own life, not a textbook list. |
| My library, my way | Nested folders, an Inbox for unsorted words, moving, search, filters, duplicate warnings. Everything is editable. |
| Remember it | Spaced repetition (FSRS), daily review, pronunciation, progress tracking. |
| Study anywhere | Short timed sessions, one-handed, fully offline, resumes after interruption. |

## The core loop

1. **Collect.** During the day, capture words from photos, text or by typing. They land in the Inbox.
2. **Organize.** When there is time, sort words into folders and edit or enrich the cards.
3. **Memorize.** On the commute, run a short review session. Spaced repetition decides what comes up.

## Product principles

Use these to decide trade-offs:

1. **The library is the product; AI is the assistant.** Every feature must work without AI. AI output is a suggestion the user can edit, never saved without their choice.
2. **The user owns and controls their vocabulary.** Full editing, their own organization. Organizing must never destroy learning progress.
3. **Built for the train.** Offline first, one hand, minimal taps, sessions of a few minutes, no lost progress.
4. **Low friction to collect.** Capturing a word should take seconds. Sorting can happen later (Inbox).
5. **Made for the language being learned.** For Japanese: readings, kanji and kana, natural examples, Japanese pronunciation are first-class. For English: meanings and explanations in Japanese, English pronunciation. Never a generic one-size-fits-all card.
6. **Simple over clever.** Add features and complexity only when real use shows the need.

## What the app is not

- Not a course, textbook or grammar curriculum. It holds the learner's own vocabulary.
- Not a general-purpose flashcard app for every subject.
- Not an AI chat tutor.
- Not dependent on the network for studying.

## Features and status

Update the status whenever a feature ships or changes. Statuses: `planned`, `in progress`, `done`, `deferred`.

| Feature | Milestone | Status |
|---|---|---|
| Manual card creation and editing | MVP-1 | done |
| Inbox for unsorted words | MVP-1 | done |
| Nested folders, move and multi-select | MVP-1 | done (nested folders up to 5 levels with a path, moving a card, choosing several cards to move or delete) |
| Custom order of folders and cards (drag and drop) | MVP-1 | done (≡ handle on folders and cards; new and moved-in cards go on top) |
| Study: flip, spaced repetition, daily review, timed sessions, resume | MVP-1 | done (flip cards, Again/Hard/Good/Easy with spaced repetition, tries per card, each card's last answer (Again/Hard/Good/Easy) shown in the Library and search, today's list in one session (reviews with new words spread through them), Extra practice after it, timed sessions that resume (length in Settings, "Until done" by default), words read aloud offline, haptics; Today: streak, progress ring, words and minutes left, one button) |
| Japanese pronunciation (device text-to-speech) | MVP-1 | planned |
| Search, filter, sort, duplicate warnings | MVP-1 | in progress (search by word, reading or meaning, hiragana = katakana; filter by status and folder; sort; duplicate warning when adding or editing a card) |
| App interface in English and Japanese (follows the phone, switchable in Settings) | MVP-1 | done |
| Learning language: Japanese or English, one library per language, switchable in Settings | MVP-1 | done |
| AI help for manual entry (reading, meaning, examples, nuance): "Fill with AI" in the card form | MVP-2 | done |
| Romaji (Hepburn) under the reading of Japanese cards and under example sentences that have a kana reading (form, card page, study answer) | MVP-2 | done |
| Study goals (e.g. 50 cards in 2 weeks) with a daily plan on Today | MVP-2 | done (the goal's daily share is built into today's list; a compact goal card on Today; a goal details screen with today's new words and reviews, progress, the schedule and the final check) |
| Goal form: several places, minutes a day, whether it fits (busiest day), achievable alternatives, pause / resume | MVP-2 | done |
| Goals with fewer words: when a goal doesn't fit, focus on the words that do (chosen by the app); the rest stay for a later goal | MVP-2 | replaced by learning journeys (goals saved this way keep working) |
| Learning journey: when a goal doesn't fit, keep every word in two steps at the learner's minutes (step 1 by the chosen day, then an estimated finish that follows real progress) | MVP-2 | done as one adaptive plan (no deadline; an estimate of when every word is introduced, or none yet); completes automatically when every word's memory is established (C10) |
| "At my own pace" (自分のペースで学習): a goal with no deadline, paced by the daily time (adaptive plan: reviews first, new words as room allows); the first deadline option, recommended when no date fits, offered whenever a goal doesn't fit; the estimated day every word is first studied, or none yet | MVP-2 | done (C12) |
| Contextual Study Coach: the AI reads typed messages in the context of the conversation ("それもわからない", "勝手に考えて", "全部おまかせ"), chooses the next step, and offers the engine's starter plans with one recommended; its words never contain numbers of its own (the app fills in the engine's) | MVP-2 | built (C13); deploy and live check pending |
| Deadline top-up: in a goal's last 3 days, words likely forgotten by the deadline come back early, within the daily minutes | MVP-2 | done |
| Final check on a goal's last day: every goal card once, then "recalled 42 of 50" | MVP-2 | done |
| Memory target setting (Standard 90 % / High 95 %) for how soon words come back | MVP-2 | done |
| Goal reminders at chosen times, even when the app is closed (local notifications, only on days with cards to study; none once that day's study is done) | MVP-2 | done |
| Study Coach: a coach that leads you to a study plan in one conversation (tap answers, or type dates, minutes and times; folders are picked by tapping; change any answer, see the plan and why it works, confirm, start studying; the coach types like a chat partner: dots, then one line at a time) | MVP-2 | done |
| Photo capture: objects and Japanese text → word candidates | MVP-2 | planned |
| Cloud backup and sync | Later | deferred |
| Anonymous cloud sign-in (in the background, no sign-in screen; needed for AI) | MVP-2 | done |
| Accounts (beyond anonymous) | Later | deferred |
| Community: publish, discover, save, share, report collections | Later | deferred |

## Decision log

Newest first. Record product-level decisions here (what and why), not implementation details.

| Date | Decision | Why |
|---|---|---|
| 2026-12-07 | The Study Coach's AI **leads the conversation in context**: it reads each typed message with the recent conversation, the draft and the learner's preferences, picks the next step, and when the learner is unsure or delegates, offers the planning engine's starter plans (at my own pace, several daily times) with one recommended. Its words never contain numbers of its own: it points at the engine's facts, which the app fills in; promises and guarantees are rejected. A choice is a tap; nothing is saved without "Start this plan". The AI never sets a value the learner didn't give: one it infers ("早めに終わらせたい" is not a daily time) is only suggested, for the learner to confirm | On an iPhone the coach felt like a questionnaire that only knew certain phrases ("それもわからない", "勝手に考えて" not understood). Adding phrases can't keep up with how people talk; understanding context can. Keeping every number in the engine keeps the plan honest. |
| 2026-12-07 | **"At my own pace"** (自分のペースで学習) is a first-class goal: no deadline, paced by a required daily time, with the engine's estimate of when every word is first studied (or none yet). It is the first "by when" option, recommended when no date fits | Many learners don't have a deadline; forcing one made goals feel arbitrary or unreachable. A daily time is what they can actually promise themselves. |
| 2026-12-06 | The Study Coach **recommends a daily time before asking**: the plan's busiest day, rounded up to a time the learner can pick. If the learner has less, the coach offers concrete alternatives that fit | Learners shouldn't have to guess how long a plan takes; a realistic recommendation up front avoids an unrealistic goal. The time still belongs to the learner, so a shorter one can be picked and the coach then guides toward a goal that fits. |
| 2026-12-06 | **Unified study**: Today has one button (Start / Continue studying, or Done for today with Extra practice), a progress ring of today's words, and the words and minutes left. Today's list is due reviews plus today's new words, spread through the reviews; with a goal, its daily share comes from its folders, otherwise 10 new words a day (was 20). Words studied today are done for the day. Extra practice brings back known words not studied today, weakest first, never new words. Session length moved to Settings, "Until done" by default. Folders are studied from the Library; goal details move to the goal's screen | Several buttons and counts (due, new, goal share, folders) made learners ask "what should I do now?" and could disagree. One list behind every number keeps them in step; spreading new words means even a short commute session reaches the goal's words instead of reviews crowding them out. |
| 2026-12-05 | Goals are set with the **Study Coach**: the coach speaks first and leads, one question at a time with tappable options, acknowledging each answer with the learner's own numbers; any answer can be changed later without starting over; the plan is shown and explained in the conversation and saved only on confirmation, then the coach leads to the first session. Replaces a "describe your goal" chat where the learner had to start | Learners shouldn't have to know what a plan needs. A coach that leads feels like guidance, not a form, and works one-handed on a train. Numbers always come from the planning engine and messages from templates; the AI only reads typed text, so it never invents workloads and costs nothing when the learner taps. |
| 2026-12-06 | **The coach becomes a conversation, step by step** (C11): it will answer questions about the plan and recommend on request, always with the planning engine's numbers, and return to the current step without losing answers; at most one AI call per typed message, no free-form AI chat. Step 4: questions ("What is FSRS?", "What if I miss a day?", "When will I finish?") get short answers from the app's own rules and the planning engine's numbers, then the coach returns to its question; "Is 10 minutes enough?" or "12/20だったら？" shows what that would mean and changes nothing until the learner taps "Change it"; other questions get a polite "I can't help with that". Step 3: "I don't know" / おまかせ / "what do you recommend?" get the planning engine's recommendation, offered as a tap (never applied for the learner); a learner without a deadline is asked the daily time first, then offered a deadline that fits it; when there is not enough to work something out, the coach says so instead of guessing. Step 2: "back" and "start over" (typed in either language, read on the phone, or the header's "Start over"), asked before anything is cleared, answers kept when going back. Step 1: typed text that didn't get through (offline, no answer in 15 s, AI trouble) is not shown as sent and goes back to the box to send again; one message is read at a time, and nothing else can change while it is read | A coach that only accepts expected answers feels like a form; a failed send must never cost the learner what they typed or their place in the conversation. |
| 2026-12-06 | **Two kinds of progress, one set of words**: "First studied" (初回学習: studied at least once, only goes up) and "Memory established" (記憶の定着: the memory criteria now, can go down) are shown side by side; nothing is called "learned" or "memorized" any more. Search status filters are New / Learning / Memory established, each word in exactly one; "Due today" was removed (it overlapped them; Today already lists what is due). A goal achieved is celebrated on Today until closed; 90% and 95% are a short note. The achievement is stored and stays even when memory weakens later. After a deadline, "Continue learning" keeps the words and the saved daily time; a goal without one asks how much time the learner has (never assumed). Japanese: 語 for words being learned, 枚 for cards being managed | Learners should see real memory progress apart from how far they got, in the same words everywhere, and be rewarded once without being interrupted. |
| 2026-12-06 | **Goals complete when every word's memory is established**: a product-defined milestone, not a guarantee of memorization: the word is in FSRS's long-term stage, its memory stability is at least 21 days (FSRS's own value, not the review interval, so the memory target setting does not change it), and its chance of recall now is at least 85% (so long-overdue words wait for a review). One documented set of constants, used everywhere progress is shown. The goal is completed automatically and celebrated once (90% and 95% too; a jump shows only the highest), never reopened when a word is forgotten, and its words keep their normal reviews. Paused goals wait. An ordinary goal past its deadline is not abandoned: it can continue as an adaptive goal, keeping its date and history | Introducing every word is not remembering it; learners should see success without extra tests or settings, and large goals need milestones on the way. |
| 2026-12-06 | **One adaptive plan for goals that don't fit**: the learner's words, chosen day and minutes stay; reviews come first, new words start as room allows (and pause when reviews pile up); there is no deadline, only an estimate of when every word is introduced, which follows real progress and may be unknown. Today's new words are set once a day. Introducing every word is not presented as remembering it: the goal stays, with reviews, until the learner ends it | Learners should set the goal once and always have a way forward, even when reviews already fill their time, without the app raising their minutes, dropping words or showing an impossible date. |
| 2026-12-06 | **Unrealistic goals are said plainly**: a goal whose busiest day needs up to 1.5× the learner's minutes is "a bit tight"; above that the coach says how many times their time it needs, recommends a pace that fits first, and keeps the plan only on an explicit, honestly worded choice; the plan card then says it doesn't fit. The coach never recommends more than 60 min a day (learners can still type more), and offers only alternatives the planning engine confirmed would fit | One wording for 13% and 400% over hid how unrealistic a plan was. Learners should keep their own time and words; recommending four hours a day, or a later date that can't help, isn't advice. |
| 2026-12-06 | **Learning journeys replace "fewer words" and "finish later"**: when a goal doesn't fit, the coach recommends keeping every word in two steps at the learner's daily time: step 1 by the day they chose, then the rest by an estimated finish. It is one goal: the finish is its deadline and moves earlier or later with real progress (at most once a day, before studying, never before the chosen day); the chosen day, the words and the minutes never change. Dates are estimates; starting a word is not presented as remembering it | Learners keep their original intention instead of dropping words; they set the goal once and the app manages the rest. Extending the single-goal model keeps every existing part (today's list, top-ups, final check, reminders) working without a separate milestone system. |
| 2026-12-06 | **Goals can cover fewer words** than their folders. When a goal doesn't fit, the coach offers three ways: learn fewer words, finish later, or study longer each day, each with its words, daily time and deadline. The app picks the words (every word already started, then the next new words in the order they'd be introduced); there is no manual picking. Words added to the folders later stay outside the goal; moved words stay in; deleted words drop out | A learner with 10 minutes and 100 words needs a goal that fits, not just a warning. Focusing on a manageable set first keeps the plan honest, and the rest stay available for the next goal. Picking words by hand would add a long, tiring step for little benefit. |
| 2026-12-06 | In the Study Coach, **folders are picked by tapping only**; typing is for dates, minutes and reminder times | Folder names are hard to read from free text (similar names, paths, typos, two languages); tapping a list is faster and never wrong. It also keeps folder names on the phone: they are never sent to the AI. Typed text about folders gets a pointer to tapping instead of an AI call. |
| 2026-12-04 | Study planner (approved plan, Phase 7B): FSRS alone sets each card's intervals; a goal only paces new cards, fits them into the learner's daily minutes, tops up weak cards just before the deadline and offers a final check. Memory target (90 % default, 95 % option) is one app-wide setting, not per goal. Unrealistic goals get plain numbers and an achievable alternative; the app never promises memorization by a date. Goals can be typed in plain words (AI fills the form, the learner confirms); everything else works offline. Reminders are local notifications only at times the learner chose | One schedule per card keeps plans from conflicting and keeps the memory model honest; time per day is what commuters actually have; promising results would mislead. |
| 2026-12-04 | One study goal per learning language: a place (all cards, Inbox or a folder) and a last day. Today shows today's new cards against the plan, cards started and learned, and on track / behind. The last fifth of the days is kept for reviews; falling behind spreads the rest over the days left (no catch-up guilt, just the new number). A goal never changes cards or progress, and can raise (never lower) the daily new-card limit | One clear target is easier to follow than several; reviews need time after the last new card; recomputing daily keeps the plan honest without punishing a missed day. |
| 2026-12-04 | Japanese cards show romaji (modified Hepburn: tōkyō, kin'en, matcha) under the reading and example sentences, computed on the device from the kana; not for English cards. No IPA (most learners don't read it; it added clutter). Example readings from AI have spaces between words, so example romaji has word spaces, particles は/へ as wa/e and a capital first letter ("Kesa no asayake wa totemo kirei datta."). Example readings are kept with the card and dropped when the sentence is edited. Limits: unspaced readings come out as one word; no pitch accent | Works offline and for every card, always matches the reading, costs nothing. Spacing needs word boundaries that only the AI knows, so it comes with the AI's example reading. |
| 2026-12-04 | "Fill with AI" fills only empty fields and never replaces what the learner typed; examples only while no example has text; a reading only when the word needs one. A late answer for a word that was changed meanwhile is dropped. Nuance becomes a visible, editable field (form and card page) | The library is the learner's: AI is a suggestion they control (principle 1). Filling only blanks makes the button safe to tap at any time, also when editing an old card. Nuance the AI writes must be visible to be checked. |
| 2026-12-04 | The app signs in to the cloud anonymously in the background, with no sign-in screen. Offline, nothing changes; it tries again when the app returns. A device keeps its cloud identity: it never signs in as a new user over a saved one | AI features need to know a request comes from the app, but asking for an account before trying the app costs learners. Keeping the identity means later backup and accounts can build on it. |
| 2026-12-04 | Cards can be put in the learner's own order in a folder or the Inbox (≡ handle). New cards and cards moved in go on top; never-reordered lists stay newest first. Search keeps its own sorts (no "Custom order" there) | New words are the ones being worked on, so they belong where the learner looks first. Search spans every folder, where one folder's order means nothing. |
| 2026-12-04 | Folders can be put in the learner's own order: long-press a folder's ≡ handle and drag it in place (in the Library and inside folders). Until a level is reordered it stays A–Z, new folders included; after that, new folders go to the end | Nothing changes for learners who never reorder; once they set an order, new folders shouldn't jump into the middle of it. A separate Reorder mode keeps long-press for the folder menu. |
| 2026-12-04 | Folders nest at most 5 levels deep | Deeper trees get hard to read on a phone (indents, long Today list) and slow to reach on a commute. A cap is easy to raise later, while lowering it would strand existing folders. |
| 2026-12-04 | A folder includes its subfolders: its count, studying it and filtering search by it cover everything below. The Library lists top-level folders; Today lists subfolders too (indented), so a part of a topic can be studied alone | A parent folder is a topic (駅); studying it should cover all of the topic, and learners also want to study one part. |
| 2026-12-04 | Study never hides a card: every session goes through all cards (of the library or folder). Spaced repetition only sets the order: due today first, then new cards (20 a day), then the rest by due date. Replaces the earlier "today's cards only" rule and the separate Practice button | The learner wants every word to keep coming back, even after "Easy". Ordering still puts weak words first, and timed sessions mean the first minutes go where they matter most. |
| 2026-12-04 | Sessions last 3, 5 or 10 minutes or have no limit (5 by default); only time with the app open counts, and time up never cuts off the card on screen. An interrupted session can be continued the same day; closing it on purpose ends it | Commute study comes in short, broken stretches: the clock must match the ride, not the time the phone spent in a pocket, and a call or a station stop must not lose the learner's place. |
| 2026-12-04 | Study shows only today's cards: due reviews first, then up to 20 new cards a day; "Again" brings a card back in the same session; "Practice all cards" is always available, so learners can go through cards as often as they like. Answer buttons show no intervals; each card shows how many times it was tried | Short commute sessions should spend time where memory is weakest, and a daily limit on new words keeps future reviews manageable. The learner wants to see effort (tries), not scheduling details. |
| 2026-12-03 | More learning languages must be addable later without reworking screens: each language's rules (name, Reading field, texts) live in one profile, and a missing entry fails the build | The user wants room to grow beyond Japanese and English; keeping language rules as data keeps each addition small and safe. |
| 2026-12-03 | Support Japanese speakers learning English as well as learners of Japanese, from the first release. One learning language per user at a time (option A), chosen on first launch (two equal choices, nothing preselected) and changeable in Settings; each language has its own library (cards and folders); switching never deletes or mixes anything. Card fields stay the same; their language and rules follow the learning language (e.g. Reading only for Japanese words with kanji) | A much larger audience for little extra work before the AI phase. One language at a time keeps every screen and study session simple; per-card languages (option B) would complicate everything for very few users. |
| 2026-12-03 | Folders and cards can be put in any order by drag and drop; the order is kept. The Inbox stays first. Ordering never affects learning progress | Learners group words in their own logic (a route, a lesson, a situation); a fixed A–Z or date order fights that. |
| 2026-12-03 | Folder names must be non-empty, at most 50 characters, and unique within the same parent (ignoring upper/lower case and full/half-width); deleting a folder first shows how many cards will move to the Inbox | Two folders that look the same would confuse; telling the count before deleting makes it clear nothing is lost. |
| 2026-12-03 | When adding a card, the user can pick an existing folder or create a new one right there; with no choice it goes to the Inbox | Users who already know where a word belongs shouldn't have to sort it later, while quick capture stays one step. |
| 2026-12-03 | Five tabs: Today, Library, a raised center "+" for adding a card, Search, Settings | Adding a word is the most frequent action and must be one thumb-tap away from any screen, also one-handed on a train. Search gets a tab because finding a word you saved is a core need. |
| 2026-12-02 | Inbox is a virtual list of unsorted cards (always at the top, can't be deleted or renamed); new cards land there by default; deleting a folder moves its cards to the Inbox; one folder per card, tags deferred | Collecting must be fast and never destroy vocabulary or progress; one folder per card keeps organizing simple. |
| 2026-12-02 | App interface in English and Japanese from the first screen; card explanations English for now | Learners may prefer a Japanese UI for immersion. Building translation in from the start avoids a costly retrofit of every screen. |
| 2026-12-02 | Ship offline flashcards (MVP-1) before AI features (MVP-2) | The library is the core product; AI results need a library to land in; real commute use will shape the AI design. |
| 2026-12-02 | Community and sharing deferred past MVP | Not needed to prove the core loop. |
