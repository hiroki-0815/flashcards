# Backend (Supabase)

Everything that runs on the server lives here. The mobile app (`../mobile/`) never imports code from this folder; the two only talk over the network.

| Path | Purpose | Added in |
|---|---|---|
| `config.jsonc` | Supabase project config for the local stack (created by `supabase init`, CLI 3.5.0) | Phase 6 |
| `functions/` | Edge Functions (Deno/TypeScript). The only place private keys (Gemini, service role) are used. | Phase 6–8 |
| `functions/_shared/` | Code shared between Edge Functions (auth check, Gemini client, zod schemas) | Phase 6 |
| `migrations/` | Postgres schema for the **cloud** database (backup/sync, community), with Row Level Security | Phase 9 |

The **local** database the app uses offline is SQLite on the phone and lives in `../mobile/src/db/`. It is not part of the backend.

How to run it: see "Backend (Supabase)" in the [root README](../README.md). Roadmap: [docs/development-plan.md](../docs/development-plan.md).
