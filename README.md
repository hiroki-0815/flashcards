# Flashcards

An iOS-first Japanese vocabulary flashcard app built with React Native, Expo and TypeScript.

Learners will collect vocabulary through image recognition, text recognition and manual entry, organize cards into folders, and study during their commute.

> Status: initial project setup. The app shows a Hello World screen. See [docs/development-plan.md](docs/development-plan.md) for the roadmap and [docs/product.md](docs/product.md) for the product vision.

## Requirements

- Node.js **22.13 or newer** (Expo SDK 58 requirement). `mobile/.nvmrc` pins Node 24, so with nvm run `nvm use` inside `mobile/`.
- **pnpm** (pinned in `mobile/package.json`). Node's Corepack provides the right version: run `corepack enable pnpm` once.
- The **Expo Go** app on your iPhone (App Store), matching SDK 58

## Getting started

All app commands run inside `mobile/`:

```bash
cd mobile
nvm use                 # switch to Node 24 (from .nvmrc)
pnpm install
cp .env.example .env    # optional for now, no variables are required yet
pnpm start              # starts the Expo dev server and shows a QR code
```

Scan the QR code with the iPhone **Camera** app to open the project in Expo Go. The phone and computer must be on the same Wi-Fi network. If they can't connect (for example on corporate or public Wi-Fi), use a tunnel:

```bash
pnpm expo start --tunnel
```

Other options:

```bash
pnpm web                # open in a browser (preview only; not identical to iOS)
pnpm ios                # open in the iOS Simulator (requires Xcode)
pnpm expo start --clear # restart with a cleared Metro cache (use after changing babel/metro/tailwind config)
```

While the server runs: shake the phone for the developer menu, press `r` in the terminal to reload, `Ctrl+C` to stop.

## Scripts (in `mobile/`)

| Command | Purpose |
| --- | --- |
| `pnpm start` | Start the Expo dev server |
| `pnpm typecheck` | TypeScript check (`tsc --noEmit`) |
| `pnpm lint` | ESLint via `expo lint` |
| `pnpm test` | Unit tests (Jest) |
| `pnpm test:watch` | Re-run affected tests on every save |
| `pnpm check` | Typecheck + lint + tests |
| `pnpm db:generate` | Create a migration after changing `src/db/schema.ts` |
| `pnpm run expo-doctor` | Expo compatibility checks (`expo-doctor`) |

## Adding dependencies

From `mobile/`, use `pnpm expo install <package>` instead of `pnpm add`. It picks versions compatible with the current Expo SDK. Libraries with native code that are not in Expo Go require a development build, so avoid them unless necessary.

## Backend (Supabase)

The Supabase CLI runs through pnpm, pinned to one version, from the **repo root** (it reads `supabase/config.jsonc`). Nothing is installed globally:

```bash
pnpm dlx supabase@3.5.0 start    # local Supabase in Docker (Docker Desktop must be running; first start downloads a few GB)
pnpm dlx supabase@3.5.0 status   # local URLs and keys (local keys are public development values)
pnpm dlx supabase@3.5.0 stop     # stop it (data is kept for the next start)
```

Local Studio (database browser): http://127.0.0.1:54323

Edge Functions (Deno, in `supabase/functions/`; each has a spec in `docs/api/`):

```bash
pnpm dlx supabase@3.5.0 functions serve            # run them locally (after `start`)
pnpm dlx supabase@3.5.0 test db                    # database tests (supabase/tests, needs the local stack)
cd supabase/functions && pnpm dlx deno@2.9.6 task check && pnpm dlx deno@2.9.6 task test
pnpm dlx supabase@3.5.0 db push                    # apply new migrations to the cloud project
pnpm dlx supabase@3.5.0 functions deploy ping      # deploy one function to the cloud project
```

Private keys (e.g. `GEMINI_API_KEY`) are Edge Function secrets: set them in your own terminal (`pnpm dlx supabase@3.5.0 secrets set --env-file <file>`) or in the dashboard, never in the repo or the app. For local runs, put them in `supabase/functions/.env` (git-ignored).

If `start` fails with "manifest … not found" after linking, delete the cached version file it names in `supabase/.temp/` (e.g. `rest-version`): the cloud may run a version not published as a local image.

The cloud project is linked once per machine (`pnpm dlx supabase@3.5.0 login`, then `pnpm dlx supabase@3.5.0 link --project-ref <ref>`; the ref is in the project's dashboard URL). The link lives in `supabase/.temp/`, which is not committed.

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
