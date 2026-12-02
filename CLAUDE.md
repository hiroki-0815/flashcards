@AGENTS.md

# Flashcards — project guide

iOS-first Japanese vocabulary flashcard app. Learners collect words (image recognition, text recognition, manual entry), organize them into folders, and study during their commute.

- Product vision, value and principles: [docs/product.md](docs/product.md). Use its principles to decide trade-offs.
- Roadmap, architecture decisions and data model: [docs/development-plan.md](docs/development-plan.md). Read it before starting a task.

**Keep both docs current in the same commit as the code change:** tick off finished tasks in the plan. When a change adds, removes or changes a user-facing feature or a product decision, update `docs/product.md` (feature status and decision log).

## Stack

| Area | Choice | Status |
| --- | --- | --- |
| App | React Native + Expo SDK 58, TypeScript (strict) | set up |
| Routing | Expo Router (`src/app/`) | set up |
| Styling | NativeWind v4 + Tailwind CSS v3 | set up |
| Local DB | Expo SQLite + Drizzle ORM | planned |
| Backend | Supabase (Auth, Postgres, Storage, Edge Functions) | planned |
| AI | Gemini API, called **only** from Supabase Edge Functions | planned |

Node: `>= 22.13` (see `.nvmrc`). Target: Expo Go on a physical iPhone.

## Directory layout

```text
src/
  app/            Expo Router routes and layouts ONLY (thin screens)
  components/ui/  Shared, presentational UI primitives
  features/<name>/ Feature logic: auth, flashcards, folders, capture, study, community
  hooks/          Shared hooks used by more than one feature
  lib/            Configured clients for external libraries (supabase, drizzle, ...)
  services/       Calls to external APIs (Edge Functions, etc.)
  db/schema/      Drizzle table definitions (local SQLite)
  db/repositories/ Data-access functions over the local DB
  utils/          Pure helper functions
  constants/      App-wide constants
  types/          Shared TypeScript types
  global.css      Tailwind entry (imported once in src/app/_layout.tsx)
supabase/
  functions/      Edge Functions (Deno), where private keys live
  migrations/     Postgres SQL migrations
assets/images, assets/fonts
```

A feature folder may contain its own `components/`, `hooks/`, `api.ts`, `types.ts`, etc. Move code to the shared folders only when a second feature needs it.

## Conventions

- **Imports**: use the `@/` alias for `src/` (`import { x } from '@/features/study/...'`). Use relative imports only within the same folder.
- **Routes stay thin**: a file in `src/app/` composes components and hooks from `features/`; it holds no business logic, data access, or API calls.
- **Separation**: UI components receive data via props or hooks. Data access lives in `db/repositories` and `services`. Pure logic (e.g. spaced-repetition scheduling) lives in plain TS functions that are easy to unit test.
- **Local-first**: the local SQLite DB is the source of truth for the UI. Cloud sync (Supabase) is a background concern added later; screens must never block on the network.
- **Naming**: components `PascalCase.tsx`; hooks `useThing.ts`; other files `camelCase.ts`; route files follow Expo Router conventions (`kebab-case`, `[param]`, `_layout`).
- **TypeScript**: strict mode; no `any` without a comment explaining why. Prefer `type` over `interface` unless extending.
- **Dependencies**: add with `npx expo install <pkg>` so versions match the SDK. Check that a native module is included in Expo Go before adopting it; otherwise discuss first (it forces a dev build).

## Secrets

- Only `EXPO_PUBLIC_*` variables are bundled, and anyone with the app can read them. Only public values go there (Supabase URL and anon key).
- Gemini keys, the Supabase service-role key and any other private keys live **only** as Supabase Edge Function secrets. The app calls Edge Functions, never Gemini directly.
- Never commit `.env`. Document new variables in `.env.example`.

## Checks (run before declaring work done)

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # expo lint
npm run doctor      # expo-doctor
```

## Not yet implemented (do not add without being asked)

Auth, DB schemas, navigation tabs, AI integration, cloud sync.
