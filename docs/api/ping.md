# `ping` (Edge Function)

Checks that the app can reach the backend as a signed-in device, and that the server has the
Gemini key. It calls nothing else. It is the template for every later function (AI): same sign-in
check, error format, logging and rate limit.

## Request

`POST /functions/v1/ping` (the app uses `supabase.functions.invoke('ping')`)

| Header | Value |
|---|---|
| `Authorization` | `Bearer <access token>` of the signed-in user (anonymous users count). Never an API key. |
| `apikey` | The project's publishable key (added by supabase-js). |

Body: none (ignored).

## Response `200`

```json
{ "ok": true, "anonymous": true, "geminiConfigured": true }
```

| Field | Meaning |
|---|---|
| `anonymous` | The caller signed in without an account (`is_anonymous` claim). |
| `geminiConfigured` | The `GEMINI_API_KEY` secret is set on the server. The key itself is never returned or logged. |

## Errors

Every error is `{ "error": { "code": "<code>" } }`; the app shows a translated message for the code.

| Status | Code | When |
|---|---|---|
| 401 | `auth/required` | No `Authorization: Bearer` token, an invalid or expired one, or an API key instead of a user token. |
| 429 | `rate/limited` | More than 10 calls by the same user within one minute (fixed one-minute windows). |
| 405 | `request/method` | Not a `POST`. |
| 500 | `server/unexpected` | Anything else (details only in the server log, without user content). |

## Sequence

```mermaid
sequenceDiagram
  participant App
  participant Fn as Edge Function ping
  participant Auth as Supabase Auth (signing keys)
  participant DB as Postgres
  App->>Fn: POST /ping (Authorization: Bearer token)
  Fn->>Auth: verify token (getClaims, public signing keys)
  alt no or invalid token
    Fn-->>App: 401 auth/required
  end
  Fn->>DB: consume_rate_limit('ping', 10, 60) as the caller
  alt over the limit
    Fn-->>App: 429 rate/limited
  end
  Fn->>Fn: is GEMINI_API_KEY set?
  Fn-->>App: 200 { ok, anonymous, geminiConfigured }
```

## Logging

One line per request: function name, status, error code (if any) and duration. Never the token,
the user id, request bodies, photos or vocabulary.
