# `interpret-goal` (Edge Function)

Turns a study goal the learner describes in their own words ("the station folder by the end of
the month, 15 minutes a day") into a goal draft for the app's goal form, and asks one short
question when something it needs is missing. A draft only: the app opens the form filled in,
checks whether the goal fits (its own code, not the AI) and saves nothing until the learner
confirms (product principle 1). Planning, scheduling and the fit check never use the AI.
Uses Gemini; the key is a server secret.

## Request

`POST /functions/v1/interpret-goal` with the signed-in user's token (same headers as
[`ping`](ping.md)).

```json
{
  "language": "ja",
  "replyLanguage": "en",
  "today": "2026-12-05",
  "places": [
    { "id": "library", "name": "All cards", "cards": 240 },
    { "id": "inbox", "name": "Inbox", "cards": 12 },
    { "id": "0f8c…", "name": "駅", "cards": 30 }
  ],
  "messages": [
    { "role": "learner", "text": "I want to learn the station words before my trip" },
    { "role": "assistant", "text": "By when is your trip?" },
    { "role": "learner", "text": "the 20th" }
  ]
}
```

| Field | Rules |
|---|---|
| `language` | The learning language: `"ja"` or `"en"`. |
| `replyLanguage` | The app's language, for the question: `"ja"` or `"en"`. |
| `today` | The learner's local date, `YYYY-MM-DD` (a real date). Relative dates ("Friday", "in two weeks", "the 20th") are read from it; the server never guesses the time zone. |
| `places` | What a goal can cover: 1–200 entries `{ id, name, cards }`. `id`: 1–64 characters, unique (the app sends `library` and `inbox` for all cards and the Inbox, folder ids otherwise). `name`: 1–100 characters (for folders, the folder path, e.g. `Travel / 駅`). `cards`: a whole number ≥ 0. Only names and counts: never card content. |
| `messages` | The conversation so far, oldest first: 1–7 entries `{ role, text }`, starting and ending with `learner`, roles alternating. `text`: trimmed, 1–500 characters. At most 3 `assistant` entries (the app asks at most 3 questions). |

## Response `200`

```json
{
  "placeIds": ["0f8c…"],
  "deadline": "2026-12-20",
  "minutesPerDay": null,
  "reminderTimes": [],
  "missing": [],
  "question": "How many minutes a day can you study, and when should I remind you? (You can skip this.)"
}
```

| Field | Rules (checked on the server, not taken on trust) |
|---|---|
| `placeIds` | Ids **from the request's `places` only** (anything else is dropped), each once, in the request's order. `library` is never combined with other places. Empty when the learner named nothing that matches. |
| `deadline` | `YYYY-MM-DD`, a real date from `today` to `today` + 365 days; `null` when the learner gave none (never a guess) or it is outside that range. |
| `minutesPerDay` | A whole number 1–240, or `null` (not given). |
| `reminderTimes` | Up to 3 times `HH:MM` (24-hour), sorted, each once; invalid ones are dropped. |
| `missing` | What the goal still needs, worked out by the server from the fields above: `"places"` when `placeIds` is empty, `"deadline"` when `deadline` is null. Empty = the form can be filled in and checked. |
| `question` | One short question in `replyLanguage`, or `null`. Asked about what is missing first. When nothing is missing and the conversation has not yet asked about minutes or reminder times, it may ask about them once, saying they can be skipped. Always `null` once the conversation already has 3 questions. The app has its own fallback text when something is missing but `question` is null. |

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
  App->>Fn: POST { language, replyLanguage, today, places, messages } (Bearer token)
  Fn->>Fn: verify token (withAuth), validate body (zod)
  Fn->>DB: consume_rate_limit (per minute, per day)
  Fn->>G: generateContent (system instruction, JSON schema), 20 s timeout
  G-->>Fn: JSON text
  Fn->>Fn: check with zod; keep only known place ids and valid dates/times; work out missing; drop the question after 3
  Fn-->>App: 200 { placeIds, deadline, minutesPerDay, reminderTimes, missing, question }
```

## Privacy and logging

The conversation and the place names and counts are sent to Google to read the goal (the only
place they go); card content never is. None of it is logged: logs hold function name, status,
error code and duration only. Gemini's free tier may use requests to improve Google's
products; the paid tier does not.

## Model

`gemini-3.5-flash-lite`, as in [`generate-card`](generate-card.md). Changing it is a one-line
change in `interpret-goal/core.ts`.
