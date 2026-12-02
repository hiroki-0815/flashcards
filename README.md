# Flashcards

An iOS-first Japanese vocabulary flashcard app built with React Native, Expo and TypeScript.

Learners will collect vocabulary through image recognition, text recognition and manual entry, organize cards into folders, and study during their commute.

> Status: initial project setup. The app shows a Hello World screen.

## Requirements

- Node.js **22.13 or newer** (Expo SDK 58 requirement). The repo includes an `.nvmrc`, so with nvm run `nvm use`.
- npm
- The **Expo Go** app on your iPhone (App Store), matching SDK 58

## Getting started

```bash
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
npm run ios             # open in the iOS Simulator (requires Xcode)
npm run web             # open in a browser
npx expo start --clear  # restart with a cleared Metro cache (use after changing babel/metro/tailwind config)
```

## Scripts

| Command | Purpose |
| --- | --- |
| `npm start` | Start the Expo dev server |
| `npm run typecheck` | TypeScript check (`tsc --noEmit`) |
| `npm run lint` | ESLint via `expo lint` |
| `npm run doctor` | Expo compatibility checks (`expo-doctor`) |
| `npm run check` | Typecheck + lint |

## Adding dependencies

Use `npx expo install <package>` instead of `npm install`. It picks versions compatible with the current Expo SDK. Libraries with native code that are not in Expo Go require a development build, so avoid them unless necessary.

## Project structure

```text
src/
  app/          Expo Router routes (thin screen files)
  components/   Shared UI (components/ui for primitives)
  features/     auth, flashcards, folders, capture, study, community
  hooks/  lib/  services/  utils/  constants/  types/
  db/           Local SQLite (schema/, repositories/)
supabase/
  functions/    Edge Functions
  migrations/   Postgres migrations
assets/         images/, fonts/
```

Architecture and coding conventions are documented in [CLAUDE.md](./CLAUDE.md).

## Environment variables

See `.env.example`. Only `EXPO_PUBLIC_*` values are bundled into the app, and they are public. Private keys (Gemini, Supabase service role) belong in Supabase Edge Function secrets, never in the app.

## Planned (not yet configured)

Expo SQLite + Drizzle ORM (local-first storage), Supabase (auth, sync, storage, Edge Functions), Gemini API (via Edge Functions).
