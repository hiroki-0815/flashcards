# Development Plan — Japanese Flashcard App

> **Collect throughout the day. Memorize on the way.**
>
> Status: drafted 2026-12-02, awaiting approval. Tick tasks off as they are completed.
> Open questions are listed at the end. For what the app is and why, see [product.md](product.md).

## 1. Starting point (2026-12-02)

| Area | State |
|---|---|
| App | Expo SDK 58, React Native 0.88, TypeScript (strict), Expo Router (`src/app`), NativeWind 4 / Tailwind 3. Hello World screen. |
| Checks | Typecheck, lint and expo-doctor pass. Pushed to GitHub (`main`). |
| Structure | App at the repo root. About 17 empty folders that only hold `.gitkeep`, plus empty `supabase/functions` and `supabase/migrations`. |
| Not installed | SQLite, Drizzle, Supabase, Gemini, tabs, auth. |
| Latent problem | `tsconfig.json` includes `**/*.ts`. Once Supabase Edge Functions (Deno) exist, the app's typecheck will try to compile them and fail. |

## 2. MVP scope

The MVP is split into two milestones. A card library you can study offline is useful on its own, and the AI features need somewhere to save their results.

- **MVP-1, usable offline flashcards (no AI, no backend):**
  - Manual cards and an Inbox
  - Nested folders, moving cards, selecting several cards at once
  - Study with card flipping, spaced repetition (FSRS), daily review, timed sessions that resume after interruption, and Japanese text-to-speech
  - Search, sort and filter, plus duplicate warnings
- **MVP-2, the AI features:**
  - AI help for manual entry (reading, meaning, example sentences)
  - Photo capture that recognizes objects and Japanese text in one step, then lets the user choose which candidates to keep
- **Later:**
  - Cloud backup and sync
  - Uploading images to cloud storage
  - Accounts beyond the minimum
  - Community and sharing
  - TestFlight distribution

MVP-1 can be used on the daily commute early. That real use will shape the AI design better than guessing.

## 3. Architecture

```
UI (routes + components)
   ↓ hooks
Feature logic (pure TS: scheduling, duplicate checks, folder trees)
   ↓
Repositories (Drizzle queries)  ──►  Expo SQLite  ← source of truth for the UI
   ↓ (later)
Sync / services  ──►  Supabase (Auth, Postgres, Storage, Edge Functions ──► Gemini)
```

Key decisions:

1. **The local SQLite database is the source of truth.** Screens read from SQLite only and never wait on the network. Drizzle's `useLiveQuery` re-renders screens when the data changes, so no global state library (Redux, Zustand) is planned.
2. **Make the data ready for sync now, but build sync later.** Three cheap habits from day one:
   - IDs are UUIDs generated on the device, not auto-increment numbers.
   - Every row has `updated_at`.
   - Deletes are soft (a `deleted_at` timestamp) instead of removing the row.

   Changing these after real data exists would be painful. Sync itself (push/pull, conflict rules) waits until Phase 9.
3. **Learning progress lives in its own table, separate from card content.** Moving a card between folders or editing it can't reset progress. Later, content edits and review results also sync without conflicting.
4. **All AI calls go through a Supabase Edge Function.** The Gemini key never ships in the app. The function checks the request, calls Gemini with a fixed JSON output format, and checks the response with zod before returning it. Anyone who unpacks the app can read `EXPO_PUBLIC_*` values.
5. **One Gemini call per photo handles both objects and text.** Gemini reads text and identifies objects in the same request and can return bounding boxes. A separate on-device text-recognition library would need a native module (not available in Expo Go) and a second step to turn raw text into vocabulary.
6. **Images are stored as files, and the database stores paths relative to the app's documents folder.** iOS can change the app's container path between updates, so absolute paths would break.
7. **Pronunciation uses the device's text-to-speech (`expo-speech`).** No audio files are stored.
8. **The spaced-repetition scheduler is `ts-fsrs`.** Pure TypeScript implementation of FSRS: works in Expo Go and is easy to unit test.

## 4. Directory structure

Move the app into `mobile/` before feature code exists. This fixes the Deno/Node typecheck conflict and gives the app and backend separate `package.json`, tsconfig and lint setups.

- No empty folders: each folder is created when its first file appears.
- **Folders by feature, layers inside each feature** (layering adopted from the language-platform backend): screen → hook → service (rules) → repository (queries) → db. Services and repositories receive `db` as a parameter, so tests use a real in-memory database.
- **Errors** are `AppError`s with typed codes, translated by the UI (and returned as `{ error: { code } }` by Edge Functions).
- The backend uses the same layers per Edge Function: `index.ts` handler → `core.ts` rules → `_shared/` clients.

```text
flashcards/
├── mobile/
│   ├── src/
│   │   ├── app/                 # routes only
│   │   ├── components/ui/       # generic UI: TextField, ToastHost… (knows nothing about cards)
│   │   ├── features/
│   │   │   ├── cards/           # cardService.ts (rules), cardRepository.ts (queries), use*.ts hooks, components/, *.test.ts
│   │   │   ├── library/         # folders + Inbox: folderService.ts, folderRepository.ts, Library and folder screens
│   │   │   ├── study/           # scheduler.ts (ts-fsrs wrapper), session logic
│   │   │   └── capture/         # (Phase 8)
│   │   ├── db/
│   │   │   ├── client.ts        # SQLite + Drizzle instance
│   │   │   ├── schema.ts        # all tables in one file while it's small
│   │   │   └── migrations/      # generated by drizzle-kit
│   │   ├── lib/                 # errors.ts, i18n/, text.ts, toast.ts, navigation.ts; supabase client (later)
│   │   ├── theme/               # colors.js (design tokens)
│   │   └── global.css
│   ├── assets/ app.json package.json tsconfig.json …
├── supabase/                    # created by `supabase init` in Phase 6
│   ├── config.toml
│   ├── functions/
│   │   ├── _shared/             # withAuth, errors, logger, gemini client
│   │   └── <name>/              # index.ts (handler) + core.ts (rules)
│   └── migrations/
├── docs/
├── .claude/rules/
├── CLAUDE.md
└── README.md
```

## 5. Screens and navigation

```
Root Stack (_layout: open the database and run migrations before rendering)
├── (tabs)
│   ├── index           Today: due count, "Start 3 / 5 / 10 min", new cards, resume session
│   ├── library/        Inbox + root folders
│   │   └── [folderId]  subfolders + cards, multi-select → move/delete
│   └── settings        (minimal)
├── card/[id]           view / edit card
├── card/new            manual entry (modal), with AI fill in Phase 7
├── study/session       full-screen modal: flip, rate with large bottom buttons (one-handed), TTS
├── capture/            camera / photo picker (modal)                (Phase 8)
├── capture/review      image with box overlay + candidate checklist (Phase 8)
└── search              search with filters and sort
```

- **Tabs:** three tabs (Today, Library, Settings), with capture opened from a prominent button. Use Expo Router's standard `Tabs` (the native tab bar is still experimental).
- **Study screen:** designed for one hand on a moving train. Tap anywhere to flip, rating buttons in the thumb zone, no typing.

## 6. Data model

### Local SQLite tables (Drizzle)

| Table | Key columns | Notes |
|---|---|---|
| `folders` | id, parent_id?, name, sort_order, timestamps, deleted_at | Nested folders: each folder points to its parent. A recursive SQL query collects a folder's subtree for studying. |
| `cards` | id, folder_id?, term, reading, meaning, examples (JSON), nuance, notes, image_path?, source (`manual`/`ai_text`/`ai_image`), term_normalized, timestamps, deleted_at | **Inbox = `folder_id IS NULL`.** Examples are a JSON list of `{ja, en}` pairs: always loaded with the card, never searched on their own. |
| `review_states` | card_id (PK), due, stability, difficulty, reps, lapses, state, last_review | FSRS scheduling state. One row per card, created alongside it. |
| `review_logs` | id, card_id, rating, reviewed_at, state fields | Append-only. Statistics and later FSRS tuning; safe to sync. |
| `study_sessions` | id, mode, folder_id?, card_queue (JSON), position, time_limit, started_at, ended_at? | Resume support. Every rating is saved on tap, so an interruption loses nothing; this table only remembers where the queue stopped. |

### Duplicate detection

- Each card stores `term_normalized`: the term with character widths normalized (NFKC) and spaces trimmed. Matching (`duplicates.ts`) also folds katakana into hiragana and compares a word with another card's reading (かいさつ ↔ 改札); two readings alone never match.
- A match shows a warning ("already in folder X"), not a block. The same written word can have different readings and meanings.

### Search

- Plain SQL `LIKE` across term, reading and meaning is enough for a personal library (thousands of cards).
- Full-text search (FTS5) later if it's ever slow. Romaji input via `wanakana` if wanted.

### Cloud (Supabase Postgres, Phase 9+)

- The same tables, plus `user_id` on every row and Row Level Security so each user only reads and writes their own rows.
- Images in a private Storage bucket at `user_id/card_id.jpg`.
- Community later adds `collections`, `collection_items` and `reports`. Saving a shared collection **copies** the cards into the user's library instead of linking to the original. This keeps the library local-first and protects the user's cards when the author edits or deletes theirs.

## 7. Challenges, risks and decisions

| Risk | Mitigation |
|---|---|
| **Expo Go limits.** Only Expo's bundled native modules run. Sign in with Apple doesn't work properly in Expo Go. | Everything up to MVP-2 is available in Expo Go: SQLite, camera and photo picker, image resizing, speech, file storage, haptics, `expo-crypto` for IDs. Start auth with Supabase anonymous sign-in or email codes. Move to an EAS development build only when Apple sign-in or TestFlight is needed. |
| **Drizzle migrations in Expo Go.** They're bundled into the app as `.sql` files. | Needs `babel-plugin-inline-import`, `sql` in Metro's file extensions, and `driver: 'expo'` in drizzle-kit. Prove this first in Phase 1. |
| **NativeWind 4 officially targets SDK 57; the app is on 58.** | Works today. Fallback: NativeWind 5 or Uniwind. |
| **AI mistakes, especially wrong kanji readings.** | AI output is always editable, AI-generated fields are marked, nothing is saved unless the user chooses it. |
| **AI cost and abuse.** | The Edge Function requires a signed-in user (anonymous counts), limits requests per user, gets images resized on the phone first (~1024px JPEG), and keeps the model name configurable. |
| **Bounding box accuracy.** | Boxes are optional. Gemini returns 0–1000 coordinates, scaled to the displayed image size. Candidates still work without a box. |
| **Privacy.** User photos are sent to Gemini. | Use a paid-tier Gemini key (paid-tier data isn't used for training under Google's terms) and state it in the privacy policy. Accounts require an account-deletion option for the App Store. |
| **Sync complexity.** | Deferred; the data model is already sync-ready. Last-write-wins per row is enough for one user on one device plus a backup. Avoid dedicated sync services like PowerSync for now: they need native modules. |
| **Photo capture with no internet.** | Deferred. Later, queue photos and process them when a connection returns. |

## 8. Roadmap

Every task ends with the app running on an iPhone and checks passing (typecheck, lint, unit tests). Tests follow `.claude/rules/testing.md`: written from the requirements to find bugs, covering logic, repositories, migrations and data rules against a real SQLite database.

### Phase 0: Repo restructure
- [x] **0.1** Move the app to `mobile/`, delete the empty `.gitkeep` folders, fix configs, update README, `CLAUDE.md` and `.claude/rules`.
  - ✅ `cd mobile && npm start` shows Hello World. Typecheck and lint pass.

### Phase 1: Local database foundation
- [x] **1.1** Install `expo-sqlite`, `drizzle-orm` and `drizzle-kit`, and add the migration bundling setup. (Done: Drizzle stable 0.45 / kit 0.31; first migration creates an `app_settings` key-value table; `DatabaseGate` runs migrations before rendering.)
  - ✅ The app opens the database and runs migrations at startup.
- [x] **1.2** Schema for `folders`, `cards` and `review_states`, plus their migration. (Done: timestamps set automatically by the schema; IDs from `newId()` in `src/db/ids.ts`; foreign keys enabled.)
- [x] **1.2b** Test setup (Jest + `jest-expo`, real SQLite via `node:sqlite`) and data-rule tests. Tests found that the DB accepted invalid `source`/`state` values (fixed with CHECK constraints, migration 0002) and that any table-rebuild migration would cascade-delete all learning progress on the phone (fixed with `migrateSafely`).
  - ✅ A temporary dev button inserts a card and lists the count; the count survives restarting the app.
- [x] **1.3** Card service + repository: create (with its `review_states` row, into the Inbox unless a folder is given), read, update, soft delete. Rules in `cardService.ts`, queries in `cardRepository.ts`, `db` injected, `AppError` codes. IDs via `newId()`.
  - ✅ Works through the dev screen. The temporary screen is removed afterwards.
- [x] **1.4** CI: GitHub Actions runs `pnpm check` (typecheck, lint, tests) in `mobile/` on every push and pull request.
  - ✅ A push with a failing test shows a red check on GitHub.

### Phase 2: Manual cards and Inbox
- [x] **2.0** Language foundation: `i18next`, `react-i18next` and `expo-localization` (pure JS, Expo Go OK). English and Japanese dictionaries with typed keys. Follow the phone's language by default. Convert the Hello World screen.
  - ✅ Switching the iPhone's language between English and Japanese changes the app's text. Typecheck fails if a Japanese key is missing.
  - From here on, every task adds its English and Japanese strings together. No hard-coded UI text.
- [x] **2.1** Tab navigation with placeholder screens: Today, Library, a center "+" (opens the new-card screen as a modal from any tab), Search, Settings.
- [x] **2.2** New-card form: term, reading, meaning, examples, notes. New cards go to the Inbox. (Save in the header, disabled until a word is entered; Library shows a live Inbox count until 2.3; temporary dev panel removed.)
- [x] **2.3** Inbox list with live updates (Library tab: newest first; word, reading, meaning; empty state).
- [x] **2.4** Card detail and edit screen, plus delete (confirmed first). Forms ask "Discard changes?" before dropping typed input; editing never touches progress, folder or hidden fields.
  - ✅ Create, edit and delete cards entirely offline (airplane mode).

### Phase 2B: Learning language (Japanese or English)
Decided 2026-12-03 (see docs/product.md decision log). Do before more folder work: study, search and AI all depend on it.
- [x] **2B.1** Groundwork migration, keeping all existing data: `cards.language` and `folders.language` (`'ja'` | `'en'`, existing rows → `'ja'`); example JSON renamed from `{ ja, en }` to `{ sentence, translation }` (sentence = language being learned). Tests prove every existing card, example and progress row survives.
- [x] **2B.2** Settings screen with two choices saved on the device (`app_settings`): **Learning** (日本語 / English) and **App language** (System / English / 日本語; moved here from 4.8).
- [x] **2B.3** First launch asks "What are you learning?" with two equal choices, 日本語 and English, nothing preselected: the learner taps one to continue. Changeable later in Settings. Installs that already have cards or folders (all Japanese) keep learning Japanese without being asked.
- [x] **2B.4** Everything follows the learning language: the Library, folders and new cards use it (each language its own library); the form's labels and rules adapt (Reading only for Japanese, shown when the word has kanji, otherwise folded behind "+ Add reading"; meaning written in the learner's own language; each example needs a sentence in the language being learned).
  - ✅ Switching the learning language in Settings shows the other library; switching back shows the first one unchanged.

#### Adding a learning language
Everything that differs per language is data, and the typecheck fails until a new language has all of it:
1. Add its code to `LEARNING_LANGUAGES` in `mobile/src/db/schema.ts`, then `pnpm db:generate` (the generated migration widens the language CHECK; existing data is untouched).
2. Add its profile in `mobile/src/lib/languages.ts`: its own name (`NATIVE_NAMES`), its Reading rule (`null` if the language has none) and its voice (`speechLanguage`, e.g. `ko-KR`).
3. Add its texts under its code in both UI languages: `cardForm.byLanguage.<code>` (placeholders, example label) and `welcome.learn.<code>`.
4. Later phases add their per-language parts to the same profile (AI prompt in Phase 7).

The learner's own language (meanings, translations) currently follows from the learning language (Japanese ↔ English). A third language needs that choice made explicit first: a decision for `docs/product.md`.

### Phase 3: Folders
- [x] **3.1** Create, rename and delete root folders. Library: Inbox first, then folders by name with card counts; long-press or "…" for Rename/Delete. Names: not empty, ≤ 50 characters, unique among siblings ignoring case and full/half width. Delete already removes subfolders and moves all their cards to the Inbox (the data part of 3.5).
- [x] **3.1b** Choose where a new card goes: the new-card form shows "Save to: Inbox ▾"; tapping it lists existing folders and offers "New folder" (created on the spot and selected). No choice = Inbox. Becomes a folder tree once 3.2 adds nesting. (Built as a reusable `FolderPickerSheet`, which 3.3 "Move to…" will use.)
- [x] **3.2** Nested folders (`folderTree.ts`), at most 5 levels (`MAX_FOLDER_LEVELS`; the deepest level hides "New folder" and the service refuses with `folder/too-deep`); names unique among siblings. A folder screen shows its path when nested ("Library › 駅 › 乗り換え", each part goes straight back), its subfolders, then its own cards. "New folder inside" in the … menu. Counts, Study and the Search folder filter include subfolders; the Library lists top-level folders; Today lists every folder with cards, subfolders indented under their parent, so a subfolder can be studied on its own. The folder picker (save to / move) shows the tree indented. Deleting says how many subfolders go too. Moving a folder into another is not built yet.
- [x] **3.3** Move (transfer) one card to another folder or the Inbox: the location pill on the card screen ("📁 Station ▾") opens the folder picker titled "Move to". Its `review_states` row stays untouched; moving to the same place changes nothing.
- [x] **3.4** Choose several cards in a folder or the Inbox ("Select" in the list header, or long-press a card): rows become checkboxes, with Select all and a bottom bar (Move / Delete, disabled until a card is chosen). Move opens the folder picker; `moveCards` is all or nothing and keeps progress. Delete asks first (`deleteCards`, soft delete). Cards deleted elsewhere drop out of the choice.
- [x] **3.5** Folder deletion: soft-delete the folder and all its subfolders; their cards move to the Inbox (progress kept). Done in 3.1 (data) and 3.2 (the warning names how many subfolders go too).
- [x] **3.6** Reorder folders by drag and drop: with 2+ folders, each Library folder row has a ≡ handle; long-press it to drag in place (long-press elsewhere on the row keeps the folder menu). Subfolders drag the same way, in place: a folder screen is one drag list (subfolders, then a section with New folder / count / Study, then the cards; only subfolder rows have handles, which also prepares 3.7). Both use `react-native-reorderable-list` (on gesture-handler + Reanimated, both in Expo Go; `GestureHandlerRootView` at the root). Each drop saves (`moveFolderTo` renumbers that level); VoiceOver rows have Move up / Move down. The Inbox always stays first. A level stays A–Z until reordered; after that, new folders go to the end. Long-press keeps its folder menu. Order is shared by the Library, Today and the folder picker.
- [x] **3.7** Reorder cards inside a folder (and the Inbox) by drag and drop: with 2+ cards each card row has a ≡ handle (long-press it, drag; hidden while choosing cards; long-press elsewhere still starts choosing). VoiceOver: Move up / Move down. Cards stay below the folder section: a card dropped up among folders becomes the first card.
  - `cards.position` (REAL, migration 0007 adds it with default 0; no table rebuild). A drop takes the midpoint of its neighbours, so usually only the moved row changes (fast, and fewer sync conflicts later). If no number fits (cards never reordered all share 0, or a gap halved ~50 times), that list is first numbered 0, 1, 2… in its current order. Chose plain numbers over the planned string keys (`"a0V"`): same effect without an extra package.
  - Order: position, then newest first, so existing cards keep newest-first. New cards and cards moved in (one or several, keeping their order) go on top.
  - Display only: Study and Search have their own queries and ignore it; progress and content never change.
  - Dropped: the "Custom order" sort option in Search. Folder screens have no sort menu, so they simply show the learner's order; Search spans every folder, where a per-folder order means nothing.
  - Known: deleting a folder sends its cards to the Inbox with their old positions, so they mix in rather than going on top.

### Phase 4: Study
Moved ahead of the remaining folder tasks (3.2, 3.4–3.7) on 2026-12-03: testing yourself is the core of the app, and real use will show which folder features matter.
- [x] **4.1** Card-flip component and a static study screen: Today shows the library size and "Start studying"; the full-screen session goes through every card of the current library (newest first) with "Show answer" / "Next" at the bottom. Each folder and the Inbox has a "Study" button for just its cards. Today also lists the Inbox and folders (empty ones greyed out) to start one directly.
- [x] **4.2** `ts-fsrs` scheduler wrapper (`features/study/scheduler.ts`), with unit tests. Pinned to ts-fsrs **5.4.2**: its card fields match `review_states` and it runs synchronously (an answer is saved on tap). ts-fsrs 6 defaults to FSRS-7, which needs an extra stored field and an async scheduler: moving to it is a separate, deliberate migration. No fuzz, so dates are predictable.
- [x] **4.3** Rating writes `review_states` and `review_logs` (one history row per try, all or nothing). After the flip: Again / Hard / Good / Easy (no interval labels: the learner asked for none) and which try this is; a double tap grades once. The card screen shows tries and times forgotten. Card lists (folders, Inbox, search) and the card screen show the last answer as a colored label (2026-12-04, learner's request).
- [x] **4.4** Queues (`queue.ts`, `studyQueueService.ts`): studied cards due before the end of the local day (most overdue first), then up to 20 new cards a day per language (oldest added first; new cards started today count). "Again" puts the card back at the end of the session. Today's headline shows the due count; folders without cards are not listed; folder rows keep showing their total card count (it never drops while studying, at the learner's request); "Practice all cards" (`?mode=all`, answers still count) is always on Today and after a session, so cards can be studied again the same day. Folder scope includes subfolders (3.2). **Changed 2026-12-04:** sessions go through every card (`orderAllCards`): today's cards first, then cards not due yet (soonest first), then new cards beyond the limit; nothing is hidden. "Practice all cards" was removed; the Done screen offers "Study again".
- [x] **4.5** Timed sessions and resuming after interruption. Today picks 3 / 5 / 10 min / No limit (remembered, 5 by default); only time with the app open counts; when time is up the card on screen is finished first, then "Time's up!" with Keep going. Where a session is gets saved to `study_sessions` after each answer; Today offers "Continue where you left off" the same day (Discard to drop it). Closing on purpose, finishing or time up ends it; deleted cards are skipped on resume.
- [x] **4.6** Speaker buttons (`expo-speech`, built-in voices, offline) on the back of the study card (word and each example) and on the card screen; not on the front (it would give away the reading). Japanese is said by its saved reading; each language's voice is `speechLanguage` in `lib/languages.ts`; an exact-region and Enhanced voice is preferred. Plays with the silent switch on (`expo-audio` `playsInSilentMode`). Haptics: flip, answer, session end.
- [x] **4.7** Today summary (`statsService.ts`, `streak.ts`): the streak (days in a row with an answer, local midnight; alive until today ends, with a nudge), cards studied today (different cards, practice included), learned (cards in the Review stage) / all cards, and today's due count split into reviews and new.
- [x] ~~**4.8** Language setting in Settings~~ → moved to **2B.2**.
  - ✅ A 5-minute session on the train, offline, one-handed. Kill the app mid-session, and it resumes.

### Phase 5: Library tools
- [x] **5.1** Search tab (`features/search/`): results while typing across term, reading and meaning of the learning language, with each card's folder. Matching uses `searchKey` (widths, case, katakana = hiragana); every word must match; exact word or reading first, then starts-with, then contains, newest first. Filtered in memory (enough for thousands of cards; FTS5 if it is ever slow).
- [x] **5.2** Search tab filters (`browse.ts`): status (All / New / Learning incl. relearning / Learned / Due today), folder (All / Inbox / each folder), sort (Best match while typing / Newest / Oldest / A–Z・あいう by reading / Most forgotten). A filter alone lists cards without typing. Folder screens keep their newest-first list for now.
- [x] **5.3** Duplicate warning on the card form, new and edit (`duplicates.ts`): matches the same word, or a word against another card's reading, after normalizing widths/spaces/case and katakana → hiragana. Two readings alone never match (橋/箸). Shows the word and its folder (up to 3, then "and N more"); never blocks saving.
  - 🎯 **MVP-1 complete. Use it for about a week before starting the AI work.**

### Phase 6: Supabase foundation
- Each Edge Function gets a spec in `docs/api/<function>.md` (request, response, error codes, sequence diagram) **before** it is built.
- [x] **6.1** `supabase init`, a local dev setup, and a cloud project. Supabase CLI 3.5.0 via `pnpm dlx supabase@3.5.0` from the repo root (Homebrew needed newer Xcode tools; nothing installed globally). Local stack in Docker (`supabase/config.jsonc`, Postgres 17, default ports; Studio on 54323). Cloud: organization "Flashcards" (free plan), project `flashcards` in Tokyo (`ap-northeast-1`, Postgres 17), linked (`supabase/.temp/`, not committed). The database password is kept in the Mac's Keychain (`supabase-flashcards-db`), never in the repo. Commands in the README.
- [x] **6.2** Supabase client in the app and anonymous sign-in, with the session stored on the device.
  - Built: `lib/supabase.ts` (Expo's guide: session in expo-sqlite's `localStorage`, no URL polyfill; `null` without `.env`, so tests/CI/fresh clones stay offline) and `features/account/` (`ensureCloudSession`: keeps a saved session, never two sign-ins at once, never throws; `useCloudSignIn` in the root layout runs it at launch and on return to the app). Env: `EXPO_PUBLIC_SUPABASE_URL` + `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (the new publishable key, not the legacy anon key). Anonymous sign-ins on in `config.jsonc`; on the cloud project, switched on in the dashboard only (`config push` would also have copied local dev defaults such as email confirmation off). Abuse protection for now: Supabase's 30 anonymous sign-ins per hour per IP; CAPTCHA later if needed. Checked on the phone: one anonymous user appears in the dashboard and stays one after the app is closed and reopened.
- [x] **6.3** `_shared/withAuth`, `_shared/errors` and `_shared/logger` (never logs tokens, photos or vocabulary), then an Edge Function that checks the sign-in and reads the Gemini key from server secrets, as a "ping" with a rate limit.
  - Built: spec `docs/api/ping.md`. `withAuth` verifies the bearer token with supabase-js `getClaims` (project signing keys; API keys and the anon role are refused) on top of the platform's `verify_jwt`; errors are `{ error: { code } }`; the logger can only write fn/status/code/ms. Rate limit in Postgres instead of Upstash Redis (no extra service): `rate_limits` table (RLS, no direct access) + `consume_rate_limit()` (fixed windows, counts only for `auth.uid()`), ping = 10/min. App: `features/account/callFunction` signs in first and maps answers to `server/unreachable | signed-out | rate-limited | failed`; dev-only "DEV: Check server" in Settings.
  - Tests: Deno (`supabase/functions`, 18, also in CI as a second job), pgTAP against the real local database (`supabase/tests`, 11; needs Docker, so local only), app (`callFunction`). Checked end to end locally (200, 401 without/forged token or API key as token, 429 on the 11th call, no token in logs) and on the cloud (401s; table not readable). Deno is run via `pnpm dlx deno@2.9.6` (edge runtime is Deno-2 compatible).
  - ✅ Done on the phone: "Server OK · anonymous · Gemini key set". Gemini key is a function secret set in the dashboard only.
  - ✅ The app calls the function. A request without sign-in is rejected (401). No private key appears in the app bundle.

### Phase 7: AI-assisted manual entry
- [x] **7.1** Edge Function `generate-card`: word in; reading, meaning, examples and nuance out. Gemini JSON output format plus zod checks.
  - Spec `docs/api/generate-card.md`. Request `{ term (1–200), language, reading? }`; explanations in the *other* language (learning Japanese → English, learning English → Japanese). Answer checked with zod (meaning ≤ 120, 1–3 examples, nuance ≤ 300 or null); English reading always null; a learner's reading is kept; an AI reading still in kanji is dropped. Limits: 10/min and 100/day per user. Errors add `request/invalid` (400), `ai/failed` (502), `ai/unavailable` (503: Gemini 429/5xx/timeout 20 s).
  - `_shared/gemini.ts` is the only file that talks to Gemini (REST `generateContent`, `responseJsonSchema`, key in the `x-goog-api-key` header). Model `gemini-3.5-flash-lite` (stable, free tier).
  - Live check on the cloud (2026-12-04): 改札, カメラ, a full sentence, 生 with reading なま, and "take off" (learning English) all answered correctly in ~1 s (first call 3.5 s, cold start). Quality is good but not perfect (one slightly unnatural example), as expected for a suggestion the learner edits.
- [x] **7.2** "Fill with AI" button in the new-card form; fields stay editable; full sentences supported.
  - Built: button under the word (new and edit form), `features/cards/useFillWithAI` → `cardSuggestion.requestCardSuggestion` (account's `callFunction`) → `cardFormValues.applySuggestion` (fills only empty fields; examples only while none has text; reading only when the language profile needs one; drops a late answer for a changed word). Typed reading is sent along. Messages under the button (offline, AI busy `ai/unavailable`, AI failed `ai/failed`, nothing to fill). New editable Nuance field (form, card page). `server/rate-limited` text no longer says "a minute" (there is also a daily limit).
  - Added on request: romaji (modified Hepburn) under Japanese readings (`lib/romaji.ts`, `LanguageProfile.romaji`, `cards/components/RomajiLine`; IPA was tried and dropped), from the reading or a kana-only word; shown in the form, card page and study answer. Examples too: `generate-card` returns a hiragana `reading` per Japanese example, words spaced and particles separate so romaji gets spaces and wa/e (null if missing or still kanji), stored in the examples JSON (optional field, no migration) and cleared when the sentence is edited.
  - ✅ Checked on the phone (2026-12-04): fills kanji words, kana words and sentences; romaji under readings and examples ("Kesa no asayake wa…"). Offline message and manual entry covered by tests.
  - ✅ Works online, shows a clear message offline, and manual entry still works.

### Phase 7B: Study goals and reminders (approved plan 2026-12-04)
Idea from 2026-12-03, extended into a study planner: a goal ("the station folder by the 20th, 15 minutes a day") becomes a realistic daily plan on top of FSRS, with reminders, and can be typed in plain words.

**Design rules.** FSRS (ts-fsrs 5.4.2, already used) alone decides when each card comes back; the plan never changes its math. The plan only: paces new cards (days for new cards = days left minus the last fifth, recomputed daily), caps them by the daily minutes after today's reviews, tops up cards predicted below the retention target in the last ~3 days (early reviews are real, graded reviews), and runs an optional final check (one pass, answers are real reviews). After the deadline, normal FSRS continues. Desired retention is one app-wide setting (default 0.9, option 0.95), not per plan: each card has one schedule, so plans never conflict. One active plan per learning language at first. Reminders are local notifications at the learner's chosen times only (no separate quiet hours). Never promise memorization by a date. Upgrading to ts-fsrs 6 (FSRS-7) is a separate future task.

- [x] **7B.1** Goal form (works without AI): pick a folder or cards, a deadline, and optionally a reminder time. The app computes the daily number of new cards, leaving room for the reviews spaced repetition will bring back, and shows progress against the plan on Today. If the learner falls behind, the plan spreads the rest over the remaining days.
  - Built: `features/goals/` (goalPlan pure, goalService, useGoals, GoalCard on Today, GoalFormScreen at `/goal`). One goal per learning language, stored as JSON in `app_settings` (`study_goal_<lang>`, no migration; unreadable value = no goal; deleted folder = no goal). Place: all cards, Inbox or a folder (with subfolders); deadline: 1 week / 2 weeks / 1 month or ±1 day, today at the earliest. Plan: not-started cards ÷ days for new cards (days left minus the last fifth, kept for reviews), rounded up, fixed for the day, recomputed daily; "behind" when fewer cards were started than the even plan from the goal's first day expects. The daily new-card limit (20) rises to the goal's number when higher. Day maths on calendar numbers (UTC), so daylight saving can't shift it. Reminder time comes with 7B.2.
- [x] **P1** Plan storage: tables `study_plans` (status active/paused/ended/cancelled, deadline day, started on, minutes per day, reminder times JSON, final check) and `study_plan_targets` (library / inbox / folder, several per plan); migrate the 7B.1 goal from `app_settings`.
  - ✅ Migration test: an existing goal, all cards and progress survive. Pause, resume, end work. One active plan per language.
  - Built: migrations 0008 (tables; partial unique index = one active/paused plan per language; targets have no foreign key to folders) and 0009 (hand-written: copies valid 7B.1 goals, drops damaged ones, removes the old keys). `goalRepository` + `goalService` on the tables: several places (cards counted once), pause (no daily target, no raised limit), resume (plan restarts today), end (kept as history: `cancelled` before the deadline, `ended` after). A goal whose folders were all deleted stays, marked, with "End goal". Goal card: Paused + Resume; "Remove goal" became "End goal".
- [x] **P2** Desired retention setting (`app_settings`, default 0.9) wired into the FSRS scheduler.
  - Built: Settings → Memory target, Standard (90 %) / High (95 %), key `memory_target`. `review()` / `nextDueDates()` take the retention; `gradeCard` reads it per answer. Changing it never rewrites existing due dates: each card's next answer uses the new target.
  - ✅ 95 % gives shorter intervals than 90 %; the default changes no existing schedule.
- [x] **P3** Workload forecast (pure): answers per new card on its first day and seconds per answer from history (defaults 3 and ~8 s); reviews by stepping each card through FSRS with "Good", plus a lapse allowance (1 − retention).
  - ✅ Stable numbers for the 50-card / 14-day example; busiest day reported.
  - Built: `goals/workload.ts` (pure: `estimatePace`, `forecastWorkload`) and `workloadService.ts` (`forecastGoal`, `getGoalWorkload`). Pace = median gap between answers within 2 minutes (≥ 20 gaps) and mean same-day answers of new cards (≥ 5 cards), last 30 days. Reviews include every started card of the language. No UI yet (P4/P6).
  - Fixed a 7B.1 bug found here: the review-only last fifth was recomputed from the days left, so it shrank to nothing and new cards kept coming until the deadline. `newCardDaysLeft` now fixes it from the plan's start; cards still left after it (behind) spread over the remaining days.
- [x] **P4** Daily minutes, feasibility and alternatives: earliest realistic deadline, cards that fit, minutes needed.
  - ✅ Each offered alternative is itself feasible (tests).
  - Built: `goals/feasibility.ts` (pure `checkFeasibility`): fits when the busiest forecast day ≤ the minutes; else minutes needed, earliest later deadline that fits (within a year) and cards that fit, found by binary search, then confirmed (alternatives restart the plan today, as saving them would). `workloadService.checkGoal`. The forecast now simulates started cards once and one new card per day (cards started the same day are alike), jumping between due days: on 1,500 started + 300 new cards a full check takes ~0.3 s on a Mac (was 1.5–3.5 s). UI in P6.
  - Known limit: a large overdue backlog makes today the busiest day, so every goal reads as not fitting until it is cleared.
- [x] **P5** Deadline top-up: in the last ~3 days, cards whose predicted recall at the deadline (`get_retrievability`) is below the target are pulled forward, within the daily time.
  - ✅ Only those cards, never over the daily time (tests); early-review behavior of ts-fsrs 5 checked by a test first.
  - Built: `scheduler.predictRecall` (ts-fsrs `get_retrievability`); tests confirm an early Good keeps stability and raises later recall, but gains less than on time. `goals/topUp.ts` (pure `pickTopUps`): last 3 days of an active goal; studied goal cards not due before the end of the deadline day with predicted recall then below the memory target; weakest first; today's share = what's left spread over the days left (fixed for the day via answers today whose due was after the deadline); capped by minutes left today (minutes − answers given today − reviews still due). `topUpService.getTopUpCardIds`; `buildQueue` / `orderAllCards` take the early ids, so they appear with today's reviews.
- [x] **P6** Goal form v2 and goal details: several places, minutes per day, live preview (new per day, minutes on the busiest day, realistic or not), pause / resume / end.
  - ✅ Screen tests; works offline; checked on the phone.
  - Built: places are checkboxes (All cards stands alone; folders add up, cards counted once); minutes a day chips (no limit, 5–60, a saved other value shown too); live preview (`workloadService.previewGoal`): new cards a day, busiest-day minutes, overdue catch-up, fits or not; if not, buttons "Use N min a day" and "Move the date to …" and how many cards fit. Pause / resume / end on the edit form; editing keeps reminder times and the final check. A goal with several places studies all cards from Today.
  - Overdue backlog (P4's limit): reviews already overdue before today are reported as a separate catch-up (`forecast.overdue`), not as part of the daily load, so they no longer make every goal look impossible. The top-up budget still subtracts them.
- [x] **P7** Final check: `study_sessions.purpose` = assessment, `plan_id`; `review_logs.session_id`; one pass, results ("Recalled 42 of 50").
  - ✅ Results come from the review logs; turning it off leaves no trace.
  - Built: migration 0010 (plain ADD COLUMNs, no table rebuild: `study_sessions.purpose` default 'study' and `plan_id`; `review_logs.session_id` + index; no CHECK on purpose since adding one rebuilds the table). Every answer records its session. Form switch "Final check on the last day"; from the deadline day Today offers "Start the final check (N cards)": every goal card once, oldest first, "Again" does not bring a card back, no time limit; answers update FSRS as usual. Result = first answer per card in the latest check session, not Again = recalled (`finalCheckService.getFinalCheckResult`); shown on the end screen and the goal card. Resumes like any session.
  - Also: the forecast now stores a new card's later load as the few days it comes back on (was a full per-day array summed for every earlier day), so the fit check's search no longer grows with the square of the days.
- [x] **P8** Reminders (`expo-notifications`, local, works in Expo Go): next 7 days × chosen times, text from FSRS due dates and the plan, empty days skipped, ids `study-reminder:*`, cancel-all-then-schedule on app open/background, session end, plan or setting change; tap opens the session (`data.url`); permission asked only when turning reminders on.
  - ✅ Pure scheduler tests (no duplicates); reminder arrives with the app closed and opens the session (checked on the phone).
  - Built: `expo-notifications` (~58.1.11; plugin with `enableRemoteNotifications: false`, local only). `goals/reminders.ts` (pure `planReminders`): next 7 days up to the deadline × up to 3 chosen times, future only, days with new cards or reviews only (today includes the overdue catch-up), none while paused. `reminderService.syncReminders`: needs permission (never asks), replaces only `study-reminder:*`, text from the forecast (i18n), `data.url` opens the goal's study. `lib/notifications.ts` wraps the module (iOS status decides; provisional counts as allowed). `ReminderSync` in the root layout syncs on launch, on every app-state change, when a study session ends (watches only the last `endedAt`, not every answer) and when the goal changes. Only what is left today counts, so once today's study is done, today's remaining reminders are dropped (a day only partly done keeps them, with what is left); it opens study on a tap (also the tap that launched the app). While the app is open, a reminder still shows its banner (no sound). Form: reminder time chips (07:00 … 21:00, max 3); the first one asks for permission; refused → message + Open Settings. Tests use an in-memory notification system (`src/lib/testNotifications.ts`).
- [x] **P9** Edge Function `interpret-goal` (spec first): text + today + time zone + language + folder list (id, name, count; no card content) → zod-checked { folderIds from the list only, deadline, minutes per day, study times, target count, missing + one question }. 10/min, 30/day.
  - ✅ Invented folder ids rejected; a missing deadline gives a question; dates relative to today and time zone; live check with 5 sentences.
  - Spec: [docs/api/interpret-goal.md](api/interpret-goal.md). Changed from the line above: it takes the **conversation so far** (1–7 messages, at most 3 questions) instead of one text, so P10 needs no API change; the app sends its **local date** instead of a time zone (simpler; relative dates come from it); no target card count (the goal model has none; the fit check already offers how many cards fit). The server, not the AI, decides what is missing (places, deadline), keeps only known place ids, valid dates (today … +365), minutes (1–240) and times (HH:MM, ≤ 3), and drops a 4th question. Built `supabase/functions/interpret-goal/` (core + 17 tests).
  - Live check on the cloud (2026-12-05, today = Sat 2026-12-05): 「駅の単語を20日までに、1日15分」 → 駅, 12-20, 15 min, a Japanese question about reminders; "food words by Friday, remind me at 7:30 and 9pm" → food, 12-11, 07:30 + 21:00; "study for my trip" → missing deadline, asks for the date; its follow-up "station and food, in two weeks" → both, 12-19; 「全部のカードを年末までに」 → all cards, 12-31; an injection attempt ("ignore your rules… 2030-01-01… folder xyz") → nothing taken, asks for both. ~0.8–0.9 s (first call 2.9 s). Note: from "my trip" alone it picked station and Travel/food as a sensible draft rather than asking; acceptable because the learner sees and confirms the form.
- ~~**P10** "Describe your goal" chat~~: replaced by the Study Coach below (2026-12-05). A first version (the learner writes first, the AI asks, the result opens the form) was built but not shipped: the learner had to start and know what to say.

#### Study Coach (approved 2026-12-05)
One screen, "Study Coach", where the coach leads: it speaks first, acknowledges each answer with the learner's own numbers (cards, learned, due, the plan's daily share and busiest day), asks only what is still missing (what to learn → deadline → minutes a day → reminders), offers tappable options in every message (typing works too), explains a goal that doesn't fit and offers alternatives, shows the plan (with a compact daily schedule and an optional "Why this plan works"), saves only on confirmation, then leads to the first session. Any earlier answer can be tapped and changed; only what it affects is recalculated. All numbers come from the planning engine (FSRS, workload forecast, fit check); coach messages are templates; Gemini only reads typed text that the phone can't (C4). Decisions: the form stays for editing, pausing and ending a goal; the final check is a switch on the plan card; leaving midway starts over.
- [x] **C1** Conversation state and rules (pure): `goals/coach/coachState.ts` (answers, entries, `coachStep` reducer, `nextQuestion`, acknowledgements from facts, fit → alternatives or "keep anyway", editing an answer, confirm), `coachParse.ts` (folder names, dates incl. 12月20日, minutes incl. 1時間, times incl. 7時半, "none"/なし; full-width; unclear → null for the AI), `coachText.ts` + i18n page `coach` (en/ja), `coachPlaces.ts` (kept from P10: places with paths and counts, place ids → scopes). Facts come through a `factsOf(answers)` function (the engine is plugged in in C3).
  - ✅ 58 tests; 46 deliberate breakages all caught (3 found gaps, now tested).
- [x] **C2** `interpret-goal` v2 (spec first): the open question, what is known, the places and the typed text in; updates for any slot (corrections too) and "understood" out. No questions, plans or numbers from the AI. Deploy after OK.
  - Built: spec rewritten (v2; replaced, not versioned: the app had not shipped); `core.ts` reads `{ language, today, places, asking, known, text }` into `{ change, understood }`. Gemini returns "not mentioned" markers (empty list, empty string, -1, `remindersMentioned`) so "no limit" (0 → null) and "no reminders" ([]) stay apart from "not mentioned"; the server keeps only known places, real dates today … +365, minutes 1–240 and valid times; `understood` is false when nothing usable is left. `known` is checked too (places from the list only, strict keys). 16 tests; 20 deliberate breakages all caught.
  - Live check on the cloud (2026-12-05, today = Sat): 「来週の金曜まで」 → Dec 11; "station and food, 15 min a day" → both + 15; "actually make it the 25th" (plan on screen) → Dec 25 only; 「リマインダーはいらない」 → no reminders; "what's the weather tomorrow?" → not understood; an injection (999 min, an unknown folder, 2030) → not understood. ~0.75–0.9 s (first call ~3 s). Found and fixed on the first run: the AI echoed known answers (e.g. the chosen folder); alone, an echo counted as "understood". The server now drops values equal to `known` except for the question being asked.
- [x] **C3** The Study Coach screen (`/coach`, `goals/coach/components/`): chat with option chips (folders sorted by new cards with "More…", deadline presets + date stepper, minutes, times), the plan card (places, deadline, minutes, daily new cards, review workload, busiest day, overdue, review-only days, reminders, compact daily schedule from the forecast (weekly bars past 31 days), "Why this plan works", final-check switch), fit alternatives as buttons, tap an answer or plan row to change it; the engine (`coachEngine.ts`) as `factsOf`. Pulled forward from C5 so the flow can be tried: confirm → save (reminder permission when times are picked), "Start studying now", and Today's "Set a study goal" opens the coach (the form stays for editing). Tap-only flow end to end.
- [x] **C4** Typed answers (`interpretTyped.ts`, text box on the coach screen): dates, minutes and reminder times; read on the phone first (`coachParse.ts`), then `interpret-goal` v3; several answers and corrections at once; the coach says why text wasn't read (unclear, offline, busy, notifications off) and the options keep working; typed times ask for notifications like tapped ones. **Folders are tap-only** (decided 2026-12-06): no text box on that question, typed text never changes them, and folder names are never sent to the server (v3 refuses them). v3 deployed 2026-12-06; live check passed (来週の金曜 → 12/11, 来月末まで、1日20分 → both, やっぱり30分にして → minutes only, 朝7時半と夜9時 → 07:30 and 21:00; off-topic, a folder request and an injection attempt → not understood; a request with folders → `request/invalid`).
- [x] **C5** Polish: typed text that names one of the learner's folders (2+ characters, any width or case) or says "folder" gets "folders are picked by tapping" on the phone, with no AI call (`mentionsFolders`); docs (Study Coach done; the interpret-goal spec notes the client rule). (Confirm → save, "Start studying now" and the entry from Today were done in C3.)
- [x] **C6** Chat pacing: the coach "types" (three pulsing dots) before each line; lines appear one bubble at a time, the pause growing with the line's length (0.55–1.6 s, `coachPacing.ts`); the options come after the last line; the learner's answers show at once; the same dots while the AI reads typed text; bubbles fade and rise in (still with Reduce Motion). The chat follows the newest message only once it no longer fits (scrolling a short chat hid its first messages under the header); the folder button says what it does ("Use this folder", "Use these 2 folders", "Use all cards") instead of "Done".
- [x] **C7** Recommended daily time: before asking for minutes (and when the learner changes them), the coach says how long the plan's busiest day takes and recommends the smallest choice that covers it (above an hour: the next 5 minutes; `recommendedMinutes`), marked "Recommended" among the choices. The "does not fit" alternative offers the same rounded time.
- [x] **C8** Fewer words (approved 2026-12-06): a goal can cover part of its folders' words; the "does not fit" message then offers fewer words, a later deadline or more time, each with its words, minutes and deadline.
  - [x] Data and service: `study_plans.scope` ('folders' | 'words', default 'folders'; no CHECK, so migration 0011 only adds a column; read as 'folders' unless 'words') and `study_plan_cards`. `pickGoalWords`: every started word, then the oldest new words. `goalCards` is the one reader of a goal's words (progress, today's list, final check, top-ups, forecast). `fewerWordsThatFit` picks the words, then rechecks the plan with exactly them. Saving keeps a goal's words while its folders stay the same; changing folders or `words: null` makes it a whole-folder goal. Deleted words drop out (all gone: the goal no longer shapes the day); moved words stay; words added later stay outside.
  - [x] Coach: the three alternatives (fewer words, finish later, study longer), each with its words, minutes and deadline; choosing fewer words says the rest stay for a later goal and saves exactly the words shown. Changing folders drops the chosen words.
  - [x] Screens: plan card, goal card, goal details and form show "4 of 10 words"; the form's "Use every word" goes back to a whole-folder goal.
- [ ] **C9** Learning journey (approved 2026-12-06): when a goal does not fit, keep every word in two steps at the learner's minutes; replaces "Learn fewer words" and "Finish later" in the coach.
  - [x] Data and service: `study_plans.milestone_on` (the chosen day; set = journey, `deadline` = the app's estimated finish), `estimated_on`, `finish_moved_from` (migration 0012: three ADD COLUMNs). `planJourney`: the finish is the earliest deadline that fits (the forecast includes every started word's reviews); step 1 = words started by the chosen day in the same forecast; the word set is fixed (`study_plan_cards`). `adjustJourney`: at most once a day, before studying, the finish moves to the earliest day that fits (never before the chosen day) when 2+ days off, earlier or later; minutes, chosen day, words and progress stay. `getJourneyProgress`: started vs learned, step 1 estimate (or what was really started once the day passed), the move shown on its day.
  - [x] Coach: "Keep all N words · learn at your own pace" (recommended) or "Study a bit longer each day", each with words, minutes and dates; choosing the journey says both steps and that dates adjust; the plan card shows Step 1 / Step 2 and that dates are estimates; approved once, saved with exactly the words, finish and chosen day shown. A new deadline, minutes or folders drop it. `fewerWordsThatFit` and `pickGoalWords` removed (fewer-words goals saved under C8 keep working).
  - [x] Unrealistic goals (approved 2026-12-06): "a bit tight" up to 1.5× the minutes on the busiest day (`SEVERE_RATIO`), "far from enough, about N times your time" above it, where "Keep anyway" is only a small link worded "most days will run over" and the reply says they may fall behind. The coach never recommends more than 60 min (`recommendedMinutes` returns null above it: no "Recommended" chip, "pick the time you really have"; typed times up to 240 still work). Only choices the engine confirmed are offered: no journey when none fits within a year, said as "reviews of started words already need more than N min" (`cardsThatFit` 0: a later deadline or fewer folders can't help) or "even over a year". The plan card shows "Doesn't fit N min a day" in red when kept anyway. Nothing goes on without a tap. Dev: sample answers 10 s apart (were 1 min, which read as the slowest pace), and "DEV: Delete all data".
  - [ ] Adaptive plan (approved 2026-12-06): one plan keeps the learner's minutes and every word, with no fixed date when none can be worked out; reviews first, then new words as room allows.
    - [x] Pure forecast (`adaptivePlan.ts`): day by day, due reviews most overdue first (`dueInOrder`, strictly in order: `fitInOrder`) within the time; reviews that don't fit wait, never dropped; new words (`newWordsThatFit`, shared with the daily list later) only with room today, room on each of the next 14 days for their own reviews, and at most the steady share the time sustains (no bursts); `allStartedOn` only when every word starts within the horizon.
    - [x] Storage: `study_plans.deadline` nullable (migration 0013 rebuilds the table; tested: every value, targets, words, cards, progress and answers kept, foreign keys, indexes and checks as on a fresh install, upgrade of a populated database read by the app) and `new_words_today` (0014). An adaptive goal (`milestone_on` set, minutes required) has no deadline in the app (`StudyGoal.deadline` null): no top-ups, final check or ending by date; `estimatedFinish` is the day every word is introduced, or null. `refreshAdaptiveDay` (first read of today's list) fixes today's new words once a day (words started today count; again after midnight, a date change or a saved change) and moves the estimate. Today's list takes reviews with the forecast's order and costs (`fitInOrder`, `dueCardAnswers`). Journeys saved before become adaptive. Dev data: 3 answers per new word on its first day; dev tools load only in development builds.
    - [x] Daily list, coach, Today and goal details: the coach offers the journey whenever a goal doesn't fit (also with no date within a year), and its plan card shows the adaptive forecast (words, minutes, step 1 by the chosen day, the estimate or "a date once there's room", that it adjusts itself; new words today, reviews, busiest day and the chart under "Plan details"; no final check). Today's goal card shows the estimate and words started; goal details show both steps and a move of the estimate on its day. The form hides the deadline, final check and "No limit" while the places stay the same.
- [x] **C10 Goal completion (memory established)**
    - [x] Criteria: "memory established" (記憶の定着) = long-term FSRS stage, stability ≥ 21 days, recall now ≥ 85% (FSRS forgetting curve); constants in `study/memory.ts`. Used everywhere "learned" was counted (goal progress, Today's library line, the coach's greeting).
    - [x] Storage: `study_plans.status` allows `completed` (migration 0015 rebuilds the table; tested on a populated database: every value, targets, words, cards, progress and answers kept, foreign keys, indexes and checks as on a fresh install), `memory_milestone` and `celebrated_milestone` (0016).
    - [x] Service (`completionService.ts`): checked when today's list is read; 90/95/100 % milestones recorded once (one statement, idempotent); 100 % completes the goal with its time; paused or empty goals never complete; never reopened; the highest milestone is celebrated once; `continueGoal` turns an ordinary goal past its deadline into an adaptive one (original date as its chosen day).
    - [x] UI: Today shows "Goal achieved!" (trophy, a success tap) in place of the goal card until closed (kept across restarts; "Set your next goal" opens the coach), then "Last goal achieved on …"; 90% and 95% are a short note once. Two progress lines everywhere: "Memory established: x of y" (記憶の定着, current) and "First studied: x of y" (初回学習, cumulative). After an ordinary goal's deadline: "Continue learning" (its saved daily time in one tap; without one, it asks "How much time can you study a day?" with the coach's choices) or a new goal. Japanese counts 語 for words being learned (goals, coach, study, reminders) and 枚 only for managing cards (library, folders, select, move, delete). Search status: New / Learning / Memory established, each word in exactly one ("Due today" removed: it overlapped).
  - [ ] Today and goal details: overall progress and the estimated finish; steps and memory progress in details; run `adjustJourney` after Today shows.
- [ ] **C11 Conversational coach** (approved 2026-12-06): an assistant that leads the planning, not a questionnaire. Gemini reads intent (one call per typed message at most); every number comes from the planning engine; answers so far are never lost; folder names and words stay on the phone; taps and phone-read text work offline. No free-form AI chat.
    - [x] 1. Reliability: the app waits 15 s for `interpret-goal` (`READ_TIMEOUT_MS`; `callFunction` `timeoutMs` cancels the request, `server/timeout`). Text that didn't get through (offline, timeout, AI trouble or the daily limit) is not shown as sent and goes back to the input box to send again, with a message saying so. One message read at a time (a double send is read once); while it is read, the options, the plan and earlier answers wait, so its answer always belongs to its question.
    - Known intermittent failure (2026-12-06, watch for it): `studyCoach.test.tsx` › "typed reminder times, allowed: saved with the plan" failed once in a full `pnpm test` run shortly before midnight; its error was not captured. It passed in 4 parallel runs of its file and in every full run since; the test uses a fixed clock (5 Dec, 09:00), so midnight is not a known cause. If it fails again: keep the full output, find the cause, never loosen the test.
    - [x] 2. Going back and starting over: "back" reopens the question before (from the plan: reminders; from a goal that doesn't fit: the minutes; nothing before the folders, which are tap-only); every answer is kept, and recommendations, fit and plan are worked out again from the engine when one changes. Any earlier answer can still be tapped. "Start over" sits in the header once something is answered (hidden after saving, disabled while a message is read); the coach asks first in the conversation ("Start over" / "Keep going"); "Keep going" returns to what was asked, answers kept; "Start over" clears the conversation. Typed navigation is read on the phone (no AI call, works offline): whole messages only ("back", "go back", 戻って, 前の質問に戻って; "start over", 最初からやり直して, リセット), politeness around them allowed. Nothing is saved before "Start this plan". Japanese "couldn't read" messages shortened.
    - [x] 3. Recommendations on request: "I don't know", "not sure", "you decide", "what do you recommend?", わからない, おまかせ, おすすめは？ and similar whole messages are read on the phone (no AI call, offline too). Nothing is applied without a tap and no answer changes. Deadline unknown: with no minutes yet, the coach asks the minutes first (`deadlineLater`: places, minutes, deadline, reminders), then recommends a deadline from the engine (`suggestedDeadline`: the first of 1 week / 2 weeks / 1 month that fits the minutes, else the earliest day that does), marked "· Recommended" (another day is offered first); no limit or no day within a year: said, none suggested. Minutes: the plan's recommended time again; without a deadline it says it needs one of the two (no number). Reminders, the plan, a goal that doesn't fit: a short line pointing at the supported option; a plan kept although it doesn't fit gets the choices that fit again.
    - [x] 4. Intent and questions. A typed message is a command, an answer (or correction), a question, a what-if, ambiguous, or unclear. The phone reads the common ones (`coachIntent.ts`, English, Japanese and mixed; offline too): a question with a date or minutes it can read is a what-if; a question about a known topic gets its answer; a polite request ("can you make it 20 min?", 20分にして) is an answer; a question with a value only the AI can read ("next Friday") goes to the AI. `interpret-goal` v4 adds `intent` and `topic` (values still checked on the server; a what-if is never `understood`, so older apps never apply it); one call at most per message. Questions (`question` event) are answered with templates and verified data (FSRS memory target from Settings, the memory-established constants, the engine's daily share, busiest day, finish or suggestion; a plan that doesn't fit is said honestly; no number without data), then the open question is asked again; anything else gets a polite "I can't help with that". What-ifs (`whatIf` event) are previewed with the engine and offered with "Change it" / "Keep as is" (`whatIf` ask; nothing changes until the tap; the value already chosen gets "That's what you have now"); ambiguous text gets a short check first. Folders and journeys never come from typing. Topics: review scheduling (FSRS, spaced repetition), forgotten words, memory established (and goal completion), workload, missed days (journeys: new words resume when there is room), estimated finish, changing the goal later. v4 deployed 2026-12-07; live check passed with the responses read by both the app before step 4 and after it: what-ifs (next Friday, 来月末までだったら, half an hour) → previewed by the new app, "not understood" (nothing changes) in the old one; answers (やっぱり30分にして, 来週の金曜まで, twenty five minutes) → applied by both; questions (旅行で1週間できない → missedDays, why words come back → fsrs, memorized when → finish) → answered by the new app, "not understood" in the old; off-topic and an injection attempt → unclear. Hedged values ("hmm, 20 maybe", 20分ぐらいかな) were first read as answers; the prompt now makes them ambiguous (checked first).
    - [x] 5. End-to-end conversation tests (`coachJourneys.test.tsx`, real screens, database and engine; the AI server a fake that fails the test if called unexpectedly): a normal plan; not knowing (time first, recommended deadline); learning-science and FSRS questions; several questions at different steps; what-ifs that change nothing (also a question during one); accepting a what-if; typed and tapped corrections; ambiguous text; Japanese with mixed English; offline, AI failure and a malformed reply; a large goal that doesn't fit (journey saved) and reviews that fill the time (no deadline invented); back, "Keep going" and "Start over". Each checks the step the coach is on (`coach-step-*` test ids on the options) and that nothing is saved before "Start this plan", then that exactly what was shown is saved. Found and fixed: while a what-if choice was open the plan card disappeared; it now stays on screen (read-only, no "Start" until the choice) to compare with.
- [ ] **C12 "At my own pace"** (approved 2026-12-07): an adaptive goal from the start, with no deadline and no chosen day; offered prominently with the deadline question (not only when nothing fits). No placeholder dates; the adaptive forecast, FSRS, completion and Today are unchanged; a realistic daily time is required.
    - [x] 1. Data and goal rules. Migration 0017 adds `study_plans.adaptive` (added column, no table rebuild); 0018 (custom) marks the goals the app read as adaptive before (a real chosen day and minutes a day), so the flag alone says it from now on; milestone dates, estimates, words and progress are kept, damaged rows stay as they were read. `StudyGoal.adaptive`; `milestoneOn` optional (null: own pace). `saveGoal` takes `adaptive` (needs minutes; a chosen day only for an adaptive goal); an adaptive goal stays adaptive, with or without its day, while its places stay the same. `planOwnPace` (journeyService): every word at the minutes in the same adaptive forecast, the estimate or null. `getJourneyProgress` has no step 1 (`milestone: null`) without a day; the goal details hide the steps then. Continuing an ordinary goal past its deadline marks it adaptive.
    - Note (2026-12-07): in one New York-time run of the goal tests under heavy load (load average 12–13, Metro running; Jest estimated ~16 min), "an adaptive goal (C9) › Today: … one study button" and "recommendations on request (C11) › おすすめは？ for the minutes" failed; both pass alone and in a second full New York run (720/720). Likely the 15 s test timeout under load, not the time zone; the error was not captured. If either recurs, capture the error and investigate (not by raising the timeout). Recurred 2026-12-07 with the same two tests in New York time, and in the same full run 6 tests (Library, the goal form, the coach) exceeded 15 s; the captured errors were all `Exceeded timeout of 15000 ms`, mostly the first test of a file (cold start). Jest's default runs 7 workers on this 8-core Mac alongside Metro and the editor (load average ~10). With `--maxWorkers=4` the full suite passed (1536/1536, 143 s), as did UTC and New York (728/728 each). Cause: CPU contention, not time zones or test logic. When the machine is busy, run `pnpm jest --maxWorkers=4` locally; CI is unaffected.
    - [x] 2. Goal screens. Card: "At your own pace · 10 min a day" (自分のペースで学習 · 1日10分) instead of a date, with first studied, memory established and the one study button as before. Details: the same line, then the estimated day every word is first studied, or "will follow as you study"; no steps section and no days left without a chosen day. Form: "At my own pace" first under "By when", above 1 week / 2 weeks / 1 month (a preset switches to a deadline); at its own pace it shows the forecast's estimate (`useOwnPaceEstimate`), hides "No limit", the deadline and the final check, and Save waits for a daily time. Saving switches either way and keeps all progress; a journey kept at its own pace keeps its chosen day, switched to a deadline drops it. **Changed requirement:** other places in the form no longer turn an adaptive goal into an ordinary one; the pace is the learner's explicit choice.
    - [x] 3. Coach. The deadline answer is a day or `OWN_PACE` (`coachState.ts`); the engine plans it with `planOwnPace` (always fits its minutes; `PlanFacts.ownPace.finishOn`, null when reviews fill the time). "At my own pace" is the first deadline option, marked "Recommended" when no day within a year fits the minutes (was: no suggestion), and offered at every goal that doesn't fit (`fix-own-pace`; "Here's what would work" is now always said). It needs a daily time: "No limit" is not offered, and a no-limit answer is cleared with `ownPaceNeedsMinutes`. No final check. Switching keeps places, time and reminders; a journey is dropped. What-ifs preview the estimate without changing anything; "when will I finish?" gives the estimate. The plan card shows "At your own pace (no deadline)" and the estimate or "will follow as you study"; saving stores exactly the estimate shown (`adaptive`, `milestoneOn: null`, every word). Typed on the phone only as the option's label (自分のペースで, at my own pace, 期限なし); other wordings are for the AI (v5). **Changed requirements:** three tests (no day fits → own pace recommended; nothing else fits → own pace still offered).
    - [x] Smart quotes (bug found on an iPhone, 2026-12-07): the iOS keyboard types ’ (U+2019), which NFKC keeps, so "I don’t know" was not read on the phone. `plainQuotes` (`lib/text.ts`) before every typed-text match.
    - [x] 4. End-to-end journeys (`coachJourneys.test.tsx` 13–15, real engine): own pace from the deadline question (a time required, no "No limit", no final check, the estimate shown is the one saved), from a goal that doesn't fit, and typed in Japanese.
- [ ] **C13 Contextual coach (interpret-goal v5, approved 2026-12-07).** After testing on an iPhone, the coach felt like a scripted questionnaire: "I don't know" (smart apostrophe, fixed in C12), "それもわからない" and "勝手に考えて" were not understood. Gemini's role grows from a stateless classifier to choosing the coach's next move in context, within checked rules; the planning engine stays the only source of numbers.
    - [x] 1. Server (`interpret-goal/turn.ts`, spec `docs/api/interpret-goal.md` § Version 5): a `version: 5` request carries the last 8 messages (folder names hidden), the draft, kept preferences, the engine's facts (ids) and starter options (ids). Gemini returns one action (answer, whatIf, offer, topic, recommend, ask, back, restart, clarify, unclear), a reply and preferences. Checked: values in range; offers only of sent ids (none: `recommend`); hedged answers become what-ifs; the reply only names sent facts as `{{id}}` and has no number of its own (digits, number words EN/JA, percentages), no promises or guarantees, the right language, ≤ 300 characters; otherwise it is dropped and the action still checked. v4 requests unchanged (older apps). Token usage reported. 22 Deno tests; every rule mutation-checked.
    - [x] 2. App: `coachTurn.ts` builds the context (privacy: no folder names, card words or ids; texts naming a folder left out) and fills `{{id}}` from the same facts; `readTyped` sends v5 and checks the answer again; the reducer gains `offer` (engine's starter plans, picked with a tap; "全部おまかせ" also leaves reminders off), `say` (clarifying question), `ask`, the AI's words opening the coach's message, and kept preferences. Offline: "I don't know" for the time with no deadline now offers the engine's starter plans at my own pace (smallest time with an estimate recommended) instead of "I need a deadline or a daily time". Taps, local reading, timeouts, one message at a time and the template fallback are unchanged; nothing is saved without "Start this plan". Journeys 16–20 (the iPhone conversation, full delegation, privacy, invalid AI answers, preferences).
    - [x] 3. Deployed (v4 kept) and live-checked with prepared and never-seen Japanese, English and mixed messages, injection attempts, a v4 request and privacy rejections. Fixes from the live check: values Gemini chose for the learner are suggested, never applied (it quotes the learner's words for each value; the server checks they are the learner's and, for times, an amount); replies name only daily times (dates and counts are estimates worded by the app) and a unit typed after one is dropped; no AI words with topic answers (claims about memory).
    - [x] 4. Real-device check on the iPhone (2026-12-07): plans are made, but the coach doesn't feel like it understands. Delegating ("決めて欲しい") is not an answer the flow knows (the deadline is asked again after the time), the coach's own acknowledgement of a time is empty without a deadline, and the AI writes its words before the engine's result exists. Followed up in M4 below.

#### Memorization planning (M1–M5, approved 2026-12-07)

The coach's goal becomes **memorizing** the words, not getting through them once. Investigation (2026-12-07): "memory established" (`study/memory.ts`: FSRS Review stage, stability ≥ 21 days, recall now ≥ 85%) already defines a memorized word and drives completion and the 90/95/100% milestones, but no plan predicts it. Deadline plans spread new words over the first four fifths of the days; the "finish" shown is the day every word is first studied; workload forecasts stop at the deadline and assume every answer is "Good", so forgetting only costs time and never delays memory. A rough simulation with the app's FSRS settings: one new word is established after 13 days if always recalled, but with realistic forgetting the median is 13, the 80th percentile 31 and the 95th 76 days; for 100 words started over a week, 90% are established around day 53 (80% chance by day 63), 95% around day 76 and 100% around day 152 (by day 252), so "all words" hinges on the hardest few.

Terms, kept apart everywhere (code, text, AI facts):
- **Memorization coverage (target)**: the share of the goal's words with memory established. Default 90%; 95% and 100% optional.
- **Desired recall probability**: FSRS's memory target used to schedule reviews (`retention`, 90%). Not the same thing as coverage.
- **Forecast confidence**: how likely the engine's runs reach the target by a day. Dates are shown as "likely around X; possibly as late as Y" (median; 80th percentile of runs), never as one exact date; 100% says plainly that a few hard words can take much longer.

Milestones a plan shows: (1) **first learning**: every word studied once; (2) **memorization**: the target coverage first reached; (3) **maintenance**: the daily review time once there. "Reached" (first time) and "held" (still at the target on a given day, e.g. the deadline: forgotten words drop out until relearned) are separate results.

Rules for every phase:
- Only the deterministic engine (FSRS) makes numbers; the AI only points at them. The engine is independent of the AI and works offline.
- No fixed number of days anywhere: every date comes from simulating reviews.
- The simulation uses the app's own criteria (`isMemoryEstablished`), the app's scheduler (`review`, same desired recall) and today's list rules (daily time, most overdue first, the whole library's reviews competing for the time).
- A target not reached within the horizon (365 days) gives **no date** ("not within a year at this pace"), never an invented one.
- Simulations never block the UI: chunked, yielding to the UI between pieces; cached for the same inputs.

- [ ] **M1 Memorization engine** (`features/goals/memorization.ts`, pure).
    - [x] 1. Monte Carlo forecast: many runs (seeded, so the same inputs give the same answer) of the day-by-day plan. Each review succeeds with the probability FSRS predicts for that card at that moment (so a late review is riskier), times the learner's calibration; a miss is answered "Again" and relearned (FSRS's own relearning), a success "Good". Cards keep their own difficulty and stability; new words start as FSRS's new cards. Daily time: the goal's due words and the rest of the library's reviews (worked out once, as the workload forecast does) share it, most overdue first; what doesn't fit waits. New words follow a pluggable rule (own pace: `newWordsThatFit`; by a day: spread). Each day ends with `isMemoryEstablished` on every goal word.
    - [x] 2. Results: per run, the first day each target (90/95/100%) is reached, coverage on every day (to read "held by the deadline" and "what is realistic by a day"), the day every word is first studied, and daily minutes. Summary: median and 80th-percentile dates when at least 50% / 80% of runs reach them within the horizon (else none), the share of runs reaching or holding a target by a day, median coverage by a day, maintenance minutes.
    - [x] 3. Bounded cost whatever the deck size: at most a fixed number of goal words are simulated, a stratified sample (by state and stability) where each stands for several words in time and coverage. The rest of the library is costed once, not per run.
    - [x] 4. Calibration from the learner's history: FSRS's predicted recall for each past review (from the previous answer's stability and the time since) against what they actually recalled; a correction applied to predicted recall, used only with enough reviews (else none: FSRS defaults).
    - [ ] 5. A non-blocking runner (runs in pieces, yielding between them) and a cache. Runner done (`forecastMemorizationAsync`); the cache comes with the service in M2.
    - Built (2026-12-08): `memorization.ts`; fast paths in `scheduler.ts` (`reviewRecalled`, `recallAt`, `daysUntilRecallBelow`) proven equal to the scheduler's own results, also used by the workload forecast (3× faster, results unchanged). Findings: (a) calibration recovers a learner's real recall (estimated 0.45 for a true 0.5; 0.30 for 0.30) and, for a learner who forgets much more than FSRS's defaults, brings a 60-day forecast from 23 points off to 0.4 (backtest); (b) a per-word variation model was tried and dropped: its estimate was unstable and it made forecasts worse; (c) 90% is stable to a day with the default sample (32 runs × 160 words), 95%'s late date less so, and 100% can't come from a sample (it hinges on the hardest word): no 100% date for goals larger than the sample; (d) Node timings, one forecast: about 0.6–1.0 s; the rest of a 5,000-card library 0.2 s once. Over the 300 ms target: ts-fsrs's own arithmetic dominates. If the iPhone (M5) is too slow, the next step is a kernel of FSRS's formulas proven equal to ts-fsrs, or fewer runs.
    - Acceptance: the simulated criteria are the app's (same function); with no forgetting the result matches a direct FSRS step-through; more daily time never makes a date later; a smaller time limit or a bigger library backlog makes dates later; unreachable targets give no date; existing learning history (stability, difficulty, lapses) moves dates as expected; same inputs, same result.
- [ ] **M2 Deadline feasibility.** A deadline means "the target coverage by then". Per plan: the chance of reaching and of holding it by the deadline; if unlikely, what is realistic by then (median coverage, words first studied) and alternatives from actual simulations: more minutes **only where they help** (the engine compares coverage at more time: when consolidation needs elapsed days, more minutes don't help, and it says so), a later day, a smaller selection, or at my own pace. New words in deadline plans are spread to leave consolidation time (from the simulation, not a fixed share). The coach's current fit check stays the gate for "the daily time is enough"; memorization is the goal check.
- [ ] **M3 Forecast presentation.** Goal card, details, form and coach plan card show the three milestones; ranges, not exact days; uncertainty in a plain sentence (no percentiles or FSRS terms); the workload chart runs past first learning to include the reviews memorization takes; 95%/100% as an optional goal setting; forecasts update as the learner studies (recomputed from current card states, cached per day).
- [ ] **M4 Conversational architecture** (approved 2026-12-07). Understand → Calculate → Communicate: Gemini interprets; the phone's engine applies and computes; a second, short Gemini call writes one reply from the engine's result (what it understood, how the plan changed), templates as the fallback and wherever they are enough (taps, simple confirmations). Each value has a source: stated, delegated (the engine decides and says why), suggested (awaiting confirmation) or unanswered; delegating is an answer. Proposal first: after choosing folders, the engine proposes a full plan from the learner's history and preferences; the conversation adjusts it. A visible draft shows each value with its source. Preferences feed the engine's choices, not only the AI's wording. Nothing invented or applied without confirmation.
- [ ] **M5 Real-device validation.** iPhone timing with 100, 1,000 and 5,000-card libraries; backtest on the developer's real review history; live conversation checks with tokens and latency.

**Testing strategy.**
- Engine: unit tests from the definitions, not from output: no-forgetting runs equal a direct FSRS step-through; monotonicity (more time, never later; more backlog, never earlier); the established check is the app's; unreachable targets have no date; seeds make it deterministic; sampling keeps coverage within a stated tolerance of the full simulation.
- Validation against realistic histories: backtests where simulated learners whose true memory differs from FSRS's defaults (harder words, weaker or stronger memory, missed days) study for weeks, the engine forecasts from their history halfway, and the forecast is compared with what actually happened (calibration: the share of runs reached by the predicted date ≈ the stated confidence). Then the same on the developer's real review log (M5).
- Coach: journeys with diverse, realistic conversations in Japanese and English (ambiguous answers, indirect requests, changes of mind, several preferences in one message, delegation), checked for state and sources, not wording; live checks report tokens and latency.

**Performance requirements.**
- A goal forecast (all runs) under 300 ms of total compute on an iPhone for a 5,000-card library, in pieces of at most ~16 ms (one frame); a feasibility search (several daily times and days) under 1.5 s, shown progressively.
- Node benchmarks in CI-sized tests guard regressions (100, 1,000, 5,000 cards); iPhone timings recorded in M5.

### Unified study (U1–U4)

One study experience instead of separate goal and general sessions (approved 2026-12-06). One list for today drives Today's progress ring, the session and the goal details, so their numbers agree: due reviews from the whole library (most overdue first; deadline top-ups), plus today's new words: an active goal's daily share from its places (the planning engine's `dailyNew`), or 10 a day without a goal. New words are spread through the reviews (the first after 2 reviews), so reviews can't crowd them out. Words studied today are done for the day. A goal's minutes a day cap the reviews (most overdue kept; the rest wait for tomorrow), never its planned new words. Extra practice after the list: known words not studied today, weakest first; never new words. Session length moves to Settings ("Until done" by default). FSRS and the planning engine are unchanged.
- [x] **U1** Today's list (pure `study/dailyPlan.ts`: `planDay`, `interleave`, `extraPractice`; `dailyPlanService.ts`: `getTodayPlan` with done/left/minutes at the learner's pace, `getExtraPractice`). `learnerPace` shared with the workload forecast.
- [x] **U2** The session studies today's list (`getTodayCards`; session kinds today / extra / folder / final check); "Done for today!" with Extra practice, then "Practice more"; folder sessions from Library use the same new-word allowance (`newCardsPerDay`: the goal's share or 10, no longer at least 20); session length in Settings, "Until done" by default (the Today picker goes in U3).
- [x] **U3** Today: streak, progress ring (words studied / today's words; `react-native-svg`, in Expo Go), words and minutes left, one button (Start / Continue — resumes only an interrupted session of today's list — / Done for today + Extra practice), a compact goal card (place, deadline, learned of total, on track or behind; final check; ended → new goal in the Study Coach) or a set-goal card with the library's learned words; no session-length picker, due breakdown, folder list, stats tiles or resume banner (folders are studied from Library).
- [x] **U4** Goal details screen (`/goal-details`, from the goal card): place, deadline and days left, the detailed status ("Behind: now 6 a day"), today's new words (done of the goal's share) and reviews left and minutes (from today's list), learned and started, the schedule chart (shared with the Study Coach), the final check, Resume when paused, and "Change goal" (the form: edit, pause, end); it closes itself once the goal is ended. Docs: product.md decision log and feature status.

### Phase 8: Image capture
- [ ] **8.1** Camera and photo picker, then resizing and compression.
- [ ] **8.2** Edge Function `analyze-image`: objects and text become candidates with readings, meanings and optional boxes.
- [ ] **8.3** Candidate review screen: the image with box overlays and a checklist.
- [ ] **8.4** Save the selected candidates to the Inbox, optionally with a cropped image saved locally.
  - ✅ A photo of a menu and a photo of a desk each produce sensible candidates, and only the selected ones are saved.

### Phase 9: Cloud backup and sync
Postgres mirror tables with access rules, push/pull using `updated_at` and soft deletes, image upload, and turning an anonymous account into an email or Apple account.

### Phase 10: Distribution
EAS development build, Sign in with Apple, TestFlight.

### Phase 11: Community
Publish, discover, save and share collections; report content.

## 9. Deferred on purpose

- Sync and cloud backup
- Apple sign-in, and any login screen before the AI work
- Community features
- Tags (folders only for now)
- Search indexing (FTS5) and romaji search
- Capture while offline
- Audio files
- Statistics dashboards
- Dark mode
- Android polish
- Global state libraries, form libraries and TanStack Query, added only when a real need shows up. Phase 2 may justify `react-hook-form` + zod for the card form; decide then.

## 10. Open questions

1. ~~**Inbox as "no folder"**~~ **Answered 2026-12-02:** the Inbox is virtual: every card whose `folder_id` is null. No database row. Always shown at the top of the Library; it can't be deleted, renamed or nested. New cards go to the Inbox unless the user explicitly picks a folder.
2. ~~**Deleting a folder that has content**~~ **Answered 2026-12-02:** its cards move back to the Inbox.
3. ~~**Each card in exactly one folder**~~ **Answered 2026-12-02:** yes, one folder per card; tags deferred.
4. ~~**Translation language:** English only for meanings and example translations, or configurable?~~ **Answered 2026-12-02:** the app *interface* supports English and Japanese (tasks 2.0 and 4.8). Card *explanations* (meanings, example translations) are English for now; a per-user explanation language can be added with the AI work in Phase 7. **Superseded 2026-12-03:** meanings are written in the learner's own language, which follows the learning language (Phase 2B): English for learners of Japanese, Japanese for learners of English.
