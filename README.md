# Flashcards

An iOS-first Japanese vocabulary flashcard app built with React Native, Expo and TypeScript.

Learners will collect vocabulary through image recognition, text recognition and manual entry, organize cards into folders, and study during their commute.

> Status: initial project setup. The app shows a Hello World screen. See [docs/development-plan.md](docs/development-plan.md) for the roadmap and [docs/product.md](docs/product.md) for the product vision.

## Requirements

- Node.js **22.13 or newer** (Expo SDK 58 requirement). `mobile/.nvmrc` pins Node 24, so with nvm run `nvm use` inside `mobile/`.
- npm
- The **Expo Go** app on your iPhone (App Store), matching SDK 58

## Getting started

All app commands run inside `mobile/`:

```bash
cd mobile
nvm use                 # switch to Node 24 (from .nvmrc)
npm install
cp .env.example .env    # optional for now, no variables are required yet
npm start               # starts the Expo dev server and shows a QR code
```

Scan the QR code with the iPhone **Camera** app to open the project in Expo Go. The phone and computer must be on the same Wi-Fi network. If they can't connect (for example on corporate or public Wi-Fi), use a tunnel:

```bash
npx expo start --tunnel
```

Other options:

```bash
npm run web             # open in a browser (preview only; not identical to iOS)
npm run ios             # open in the iOS Simulator (requires Xcode)
npx expo start --clear  # restart with a cleared Metro cache (use after changing babel/metro/tailwind config)
```

While the server runs: shake the phone for the developer menu, press `r` in the terminal to reload, `Ctrl+C` to stop.

## Scripts (in `mobile/`)

| Command | Purpose |
| --- | --- |
| `npm start` | Start the Expo dev server |
| `npm run typecheck` | TypeScript check (`tsc --noEmit`) |
| `npm run lint` | ESLint via `expo lint` |
| `npm test` | Unit tests (Jest) |
| `npm run test:watch` | Re-run affected tests on every save |
| `npm run check` | Typecheck + lint + tests |
| `npm run db:generate` | Create a migration after changing `src/db/schema.ts` |
| `npm run doctor` | Expo compatibility checks (`expo-doctor`) |

## Adding dependencies

From `mobile/`, use `npx expo install <package>` instead of `npm install`. It picks versions compatible with the current Expo SDK. Libraries with native code that are not in Expo Go require a development build, so avoid them unless necessary.

## Repository structure

```text
mobile/       Expo app: src/ (app/ routes, features/, components/, db/, lib/), assets/, configs
supabase/     Backend (server): Edge Functions, cloud Postgres migrations. See supabase/README.md
docs/         Product vision and development plan
.claude/      Claude Code rules, hooks and settings
.github/      CI: typecheck, lint and tests on every push and pull request
```

Folders are created when their first file is added; there are no empty placeholder folders. Architecture and coding conventions are documented in [CLAUDE.md](./CLAUDE.md).

## Environment variables

See `mobile/.env.example`. Only `EXPO_PUBLIC_*` values are bundled into the app, and they are public. Private keys (Gemini, Supabase service role) belong in Supabase Edge Function secrets, never in the app.
