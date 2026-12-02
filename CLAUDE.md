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
| Backend | Supabase (Auth, Postgres, Storage, Edge Functions) | planned |
| AI | Gemini API, called **only** from Supabase Edge Functions | planned |

Node: `>= 22.13` (see `mobile/.nvmrc`). Target: Expo Go on a physical iPhone.

## Repository layout

```text
mobile/           Frontend: the Expo app, incl. the on-device SQLite DB (own package.json, tsconfig, configs). Run npm commands here.
  src/
    app/          Expo Router routes and layouts ONLY (thin screens)
    components/ui/ Shared, presentational UI primitives
    features/<name>/ Feature code: flashcards, folders, study, capture, ...
    db/           client.ts, schema.ts, migrations/ (local SQLite via Drizzle)
    lib/          Configured clients for external libraries (supabase, ...)
    global.css    Tailwind entry (imported once in src/app/_layout.tsx)
  assets/images/
supabase/         Backend (server). functions/ (Deno), migrations/ (cloud Postgres), config.toml: added from Phase 6. Never imported by mobile/.
docs/             product.md, development-plan.md
.claude/          rules/ (scoped instructions), hooks/, settings.json
```

**No empty folders.** Create a folder when its first file is added. A feature folder holds its own `repository.ts` (queries), `hooks.ts`, `components/` and pure logic files. Move code to shared folders (`components/ui`, `hooks/`, `utils/`) only when a second feature needs it.

## Conventions

- **Imports**: use the `@/` alias for `mobile/src/` (`import { x } from '@/features/study/...'`). Use relative imports only within the same folder.
- **Routes stay thin**: a file in `src/app/` composes components and hooks from `features/`; it holds no business logic, data access, or API calls.
- **Separation**: UI components receive data via props or hooks. Data access lives in each feature's `repository.ts`. Pure logic (e.g. spaced-repetition scheduling) lives in plain TS functions that are easy to unit test.
- **Local-first**: the local SQLite DB is the source of truth for the UI. Cloud sync (Supabase) is a background concern added later; screens must never block on the network.
- **Naming**: components `PascalCase.tsx`; hooks `useThing.ts`; other files `camelCase.ts`; route files follow Expo Router conventions (`kebab-case`, `[param]`, `_layout`).
- **TypeScript**: strict mode; no `any` without a comment explaining why. Prefer `type` over `interface` unless extending.
- **Dependencies**: add with `npx expo install <pkg>` (from `mobile/`) so versions match the SDK. Check that a native module is included in Expo Go before adopting it; otherwise discuss first (it forces a dev build).

## Secrets

- Only `EXPO_PUBLIC_*` variables are bundled, and anyone with the app can read them. Only public values go there (Supabase URL and anon key).
- Gemini keys, the Supabase service-role key and any other private keys live **only** as Supabase Edge Function secrets. The app calls Edge Functions, never Gemini directly.
- Never commit `.env`. Document new variables in `mobile/.env.example`.

## Checks (run before declaring work done)

```bash
cd mobile
npm run check    # tsc --noEmit + expo lint + jest (unit tests)
npm test         # unit tests only (see .claude/rules/testing.md)
npm run doctor   # expo-doctor (after dependency or config changes)
npm run db:generate  # after changing src/db/schema.ts; never edit generated migrations
```

**Migrations:** never edit or regenerate a migration that may already have run on a device; add a new one. The app applies them through `migrateSafely` (foreign keys off outside the transaction), so generated table rebuilds can't cascade-delete data. `src/db/schema.test.ts` checks that existing data survives every migration.

A Stop hook (`.claude/hooks/check-mobile.sh`) runs `npm run check` automatically when `mobile/` has uncommitted changes, and blocks finishing while it fails.

**Tell the user when to restart the dev server.** `.ts`/`.tsx` edits hot-reload. Changes to `metro.config.js`, `babel.config.js`, `tailwind.config.js`, `app.json`, `.env` or installed packages need `npx expo start --clear`. When a change needs it, end the reply with a clearly marked "Restart needed" line and the command.

## Not yet implemented (do not add without being asked)

Auth, navigation tabs, AI integration, cloud sync.
