# `interpret-goal` (Edge Function)

Reads what the learner **typed** in the Study Coach and turns it into changes to their goal
answers: which places, by when, minutes a day, reminder times. It also reads corrections of
earlier answers ("actually make it the 25th"). That is all it does: the coach's questions and
messages are the app's own templates, and every number in the plan comes from the app's
planning engine (FSRS, workload forecast, fit check), never from the AI. The app calls it only
when it can't read the text itself (simple answers like "15", "12/20" or a folder name are read
on the phone). Uses Gemini; the key is a server secret.

Version 2 (2026-12-05): replaces the first version, which took a whole conversation and wrote
questions. The app had not shipped, so the contract was replaced rather than versioned.

## Request

`POST /functions/v1/interpret-goal` with the signed-in user's token (same headers as
[`ping`](ping.md)).

```json
{
  "language": "ja",
  "today": "2026-12-05",
  "places": [
    { "id": "library", "name": "All cards", "cards": 240 },
    { "id": "inbox", "name": "Inbox", "cards": 12 },
    { "id": "0f8c…", "name": "Travel / 駅", "cards": 30 }
  ],
  "asking": "deadline",
  "known": { "placeIds": ["0f8c…"] },
  "text": "before my trip next Friday"
}
```

| Field | Rules |
|---|---|
| `language` | The learning language: `"ja"` or `"en"`. |
| `today` | The learner's local date, `YYYY-MM-DD` (a real date). Relative dates ("Friday", "in two weeks", "the 20th", 来週の金曜) are read from it; the server never guesses the time zone. |
| `places` | What a goal can cover: 1–200 entries `{ id, name, cards }`. `id`: 1–64 characters, unique (`library` = all cards, `inbox` = the Inbox, folder ids otherwise). `name`: 1–100 characters (folders as their path). `cards`: a whole number ≥ 0. Names and counts only, never card content. |
| `asking` | What the coach just asked: `"places"`, `"deadline"`, `"minutes"`, `"reminders"`, or `"plan"` (the plan, or the alternatives for a goal that doesn't fit, is on screen). Helps read short answers ("the 20th", "10"). |
| `known` | The answers so far, all optional: `placeIds` (ids from `places`), `deadline` (`YYYY-MM-DD`), `minutes` (1–240, or `null` = no limit), `reminderTimes` (up to 3 `HH:MM`; `[]` = no reminders). So the AI can tell a correction from a new answer. |
| `text` | What the learner typed: trimmed, 1–500 characters. |

## Response `200`

```json
{ "change": { "deadline": "2026-12-11" }, "understood": true }
```

| Field | Rules (checked on the server, not taken on trust) |
|---|---|
| `change` | Only the answers the text gives or changes; anything not mentioned is left out, and so is a value equal to `known` (except for the question being asked: saying the same deadline again still answers it). `placeIds`: ids from the request's `places` only, each once, in their order; `library` never combined with others (left out if none is valid). `deadline`: a real date from `today` to `today` + 365 (left out otherwise; never guessed). `minutes`: a whole number 1–240, or `null` for "no limit" (left out otherwise). `reminderTimes`: valid `HH:MM`, sorted, each once, up to 3; `[]` when the learner wants no reminders (left out if they gave times but none was valid). |
| `understood` | `false` when nothing usable came out of the text (then `change` is `{}`); the coach says it didn't understand and repeats its question with its options. |

## Errors

`{ "error": { "code": "<code>" } }`, as in [`ping`](ping.md), plus:

| Status | Code | When |
|---|---|---|
| 400 | `request/invalid` | Body is not JSON, or any field breaks the rules above. |
| 429 | `rate/limited` | More than 10 calls per minute, or 30 per day, by the same user. |
| 502 | `ai/failed` | Gemini refused or blocked the request, or its answer did not have the expected shape. |
| 503 | `ai/unavailable` | Gemini is overloaded or out of quota, or did not answer within 20 seconds. Try again later. |

## Sequence

```mermaid
sequenceDiagram
  participant App
  participant Fn as Edge Function interpret-goal
  participant DB as Postgres
  participant G as Gemini API
  App->>App: try to read the text on the phone (no call if it can)
  App->>Fn: POST { language, today, places, asking, known, text } (Bearer token)
  Fn->>Fn: verify token (withAuth), validate body (zod)
  Fn->>DB: consume_rate_limit (per minute, per day)
  Fn->>G: generateContent (system instruction, JSON schema), 20 s timeout
  G-->>Fn: JSON text
  Fn->>Fn: check with zod; keep only known place ids and valid dates, minutes and times
  Fn-->>App: 200 { change, understood }
```

## Privacy and logging

The typed text, the answers so far and the place names and counts are sent to Google to read
the text (the only place they go); card content never is. None of it is logged: logs hold
function name, status, error code and duration only. Gemini's free tier may use requests to
improve Google's products; the paid tier does not.

## Model

`gemini-3.5-flash-lite`, as in [`generate-card`](generate-card.md). Changing it is a one-line
change in `interpret-goal/core.ts`.
