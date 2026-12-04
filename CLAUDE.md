@mobile/AGENTS.md

# Flashcards — project guide

iOS-first Japanese vocabulary flashcard app. Learners collect words (image recognition, text recognition, manual entry), organize them into folders, and study during their commute.

- Product vision, value and principles: [docs/product.md](docs/product.md). Use its principles to decide trade-offs.
- Roadmap, architecture decisions and data model: [docs/development-plan.md](docs/development-plan.md). Read it before starting a task.

**Keep both docs current in the same commit as the code change:** tick off finished tasks in the plan. When a change adds, removes or changes a user-facing feature or a product decision, update `docs/product.md` (feature status and decision log).

## Stack

| Area | Choice | Status |
| --- | --- | --- |
| App | React Native + Expo SDK 58, TypeScript (strict) | set up |
| Routing | Expo Router (`mobile/src/app/`) | set up |
| Styling | NativeWind v4 + Tailwind CSS v3 | set up |
| Local DB | Expo SQLite + Drizzle ORM | planned |
| Backend | Supabase (Auth, Postgres, Storage, Edge Functions) | set up: anonymous background sign-in (`features/account/`, client in `lib/supabase.ts`); functions planned |
| AI | Gemini API, called **only** from Supabase Edge Functions | planned |

Node: 24 (see `mobile/.nvmrc`). Target: Expo Go on a physical iPhone.

## Repository layout

Frontend and backend are separate top-level folders that only talk over the network. Both use the same layers (adopted from the language-platform backend): **entry point → core (business rules) → repository (outside world)**, and dependencies only point that way.

```text
mobile/                Frontend: the Expo app, incl. the on-device SQLite DB. Uses **pnpm** (never npm/npx); run commands here.
  src/
    app/               Routes/screens ONLY: thin, no business logic or queries ("handlers")
    features/<name>/   One folder per feature, named as users see it (cards, library, study), layered inside:
      <name>Service.ts     core: business rules and validation; receives `db` as a parameter
      <name>Repository.ts  data access: Drizzle queries only, no rules
      use<Thing>.ts        hooks connecting screens to services/live queries
      components/          UI that knows the feature's data (CardList, FolderScreen)
      *.test.ts            tests next to the code
    components/ui/     Generic UI that knows nothing about cards or folders (TextField, ToastHost)
    db/                client.ts, schema.ts, migrations/, migrateSafely.ts (shared infrastructure)
    lib/               App-wide non-UI helpers: errors.ts (AppError), i18n/ (en/ and ja/ text, one file per page; see .claude/rules/i18n.md), text.ts, toast.ts, navigation.ts, languages.ts (per-learning-language rules; adding a language: see the plan's checklist)
    theme/             colors.js: design tokens shared by Tailwind and navigation options
    global.css         Tailwind entry (imported once in src/app/_layout.tsx)
  assets/images/
supabase/              Backend (server), added from Phase 6. Never imported by mobile/.
  functions/
    _shared/           withAuth (auth wrapper), errors, logger (no tokens/user content), gemini client
    <function>/        index.ts = handler (parse, call core, respond); core.ts = rules
  migrations/          Cloud Postgres schema with Row Level Security
docs/                  product.md, development-plan.md, api/<function>.md (spec before each Edge Function)
.claude/               rules/ (scoped instructions), hooks/, settings.json
```

**Dependency rule:** screen → hook → service → repository → db. Never the reverse; repositories never call services, and services never import React. **No empty folders:** create a folder when its first file is added. Move code to shared folders only when a second feature needs it.

**Between features:** a feature may use another feature's hooks and components (library shows cards' `CardList`), and a service may call another feature's repository for a check (cards checks that a folder exists). Never create import cycles between files, and never reach into another feature's internals to change its data: call its service.

## Conventions

- **Imports**: use the `@/` alias for `mobile/src/` (`import { x } from '@/features/study/...'`). Use relative imports only within the same folder.
- **Routes stay thin**: a file in `src/app/` composes components and hooks from `features/`; it holds no business logic, data access, or API calls.
- **Separation**: UI components receive data via props or hooks. Rules live in services, queries in repositories, pure logic (e.g. scheduling) in plain TS functions.
- **Inject the database**: services and repositories take `db` as their first parameter instead of importing the global client, so tests can pass a real in-memory database.
- **Transactions are synchronous**: Expo's Drizzle driver runs `db.transaction(cb)` synchronously. Never pass an `async` callback (it commits before the awaited writes run); call `.run()` / `.get()` / `.all()` inside.
- **Errors**: throw `AppError` (`src/lib/errors.ts`) with a typed `code` like `'card/term-empty'`. Screens translate the code with i18n; never show raw error text to users. Edge Functions return `{ error: { code } }` and the app translates it.
- **Local-first**: the local SQLite DB is the source of truth for the UI. Cloud sync (Supabase) is a background concern added later; screens must never block on the network.
- **Naming**: components `PascalCase.tsx`; hooks `useThing.ts`; other files `camelCase.ts`; route files follow Expo Router conventions (`kebab-case`, `[param]`, `_layout`).
- **TypeScript**: strict mode; no `any` without a comment explaining why. Prefer `type` over `interface` unless extending.
- **pnpm isolated installs**: the app can only import packages listed in its own `package.json`. If a bundle fails with `Unable to resolve <pkg>` from generated code (e.g. NativeWind's `react-native-css-interop`), add that package directly at the version already in the lockfile.
- **Dependencies**: add with `pnpm expo install <pkg>` (from `mobile/`; `pnpm dlx` instead of `npx`) so versions match the SDK. Check that a native module is included in Expo Go before adopting it; otherwise discuss first (it forces a dev build).

## Secrets

- Only `EXPO_PUBLIC_*` variables are bundled, and anyone with the app can read them. Only public values go there (Supabase URL and anon key).
- Gemini keys, the Supabase service-role key and any other private keys live **only** as Supabase Edge Function secrets. The app calls Edge Functions, never Gemini directly.
- Never commit `.env`. Document new variables in `mobile/.env.example`.

## Checks (run before declaring work done)

```bash
cd mobile
pnpm check           # tsc --noEmit + expo lint + jest (unit tests)
pnpm test            # unit tests only (see .claude/rules/testing.md)
pnpm run expo-doctor # after dependency or config changes (`pnpm doctor` is pnpm's own command)
pnpm db:generate     # after changing src/db/schema.ts; never edit generated migrations
```

**Migrations:** never edit or regenerate a migration that may already have run on a device; add a new one. The app applies them through `migrateSafely` (foreign keys off outside the transaction), so generated table rebuilds can't cascade-delete data. `src/db/schema.test.ts` checks that existing data survives every migration.

A Stop hook (`.claude/hooks/check-mobile.sh`) runs `pnpm check` automatically when `mobile/` has uncommitted changes, and blocks finishing while it fails.
GitHub Actions (`.github/workflows/ci.yml`) runs the same `pnpm check` on every push to `main` and every pull request. After pushing, check the run (`gh run list`) and fix any failure.

**Tell the user when to restart the dev server.** `.ts`/`.tsx` edits hot-reload. Changes to `metro.config.js`, `babel.config.js`, `tailwind.config.js`, `app.json`, `.env` or installed packages need `pnpm expo start --clear`. When a change needs it, end the reply with a clearly marked "Restart needed" line and the command.

## Not yet implemented (do not add without being asked)

Accounts beyond the anonymous background sign-in (email, Apple), AI integration, cloud sync.
