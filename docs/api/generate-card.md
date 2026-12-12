# `generate-card` (Edge Function)

Suggests the content of a card for a word or sentence the learner typed: reading, meaning,
examples and nuance. A suggestion only: the app fills the form, the learner edits and saves
(product principle 1). Uses Gemini; the key is a server secret.

## Request

`POST /functions/v1/generate-card` with the signed-in user's token (same headers as
[`ping`](ping.md)).

```json
{ "term": "改札", "language": "ja", "reading": "かいさつ" }
```

| Field | Rules |
|---|---|
| `term` | The word, expression or full sentence, in the learning language. Trimmed; 1–200 characters. |
| `language` | The learning language: `"ja"` or `"en"`. Explanations (meaning, translations, nuance) are written in the *other* one: a learner of Japanese gets English, a learner of English gets Japanese. |
| `reading` | Optional. A reading the learner already typed (Japanese only): the suggestion keeps it, which picks the right word when one spelling has several readings. At most 200 characters. |

## Response `200`

```json
{
  "reading": "かいさつ",
  "meaning": "ticket gate",
  "examples": [
    { "sentence": "改札で友達を待っています。", "reading": "かいさつ で ともだち を まって います。", "translation": "I'm waiting for my friend at the ticket gate." },
    { "sentence": "ICカードで改札を通ります。", "reading": "あいしーかーど で かいさつ を とおります。", "translation": "I go through the ticket gate with an IC card." }
  ],
  "nuance": "The gate where tickets are checked at a train station; 改札口 is the gate area."
}
```

| Field | Rules (checked on the server; anything else is `ai/failed`) |
|---|---|
| `reading` | Japanese: hiragana for the whole term (also for kana-only words; the app decides whether to use it). English: always `null`. |
| `meaning` | Short, in the explanation language, 1–120 characters. For a sentence: its translation. |
| `examples` | 1–3 natural sentences in the learning language, each with a translation in the explanation language (each 1–200 characters). Each has a `reading`: Japanese, the whole sentence in hiragana with a space between words and particles as separate words (the app shows romaji from it: spaces, は → wa); `null` for English, when the AI gave none, or when it still has kanji. |
| `nuance` | Usage, register or a common confusion, in the explanation language, at most 300 characters; `null` when there is nothing useful to add. |

## Errors

`{ "error": { "code": "<code>" } }`, as in [`ping`](ping.md), plus:

| Status | Code | When |
|---|---|---|
| 400 | `request/invalid` | Body is not JSON, `term` empty or too long, unknown `language`, bad `reading`. |
| 429 | `rate/limited` | More than 10 calls per minute, or 100 per day, by the same user. |
| 502 | `ai/failed` | Gemini refused or blocked the request, or its answer did not pass the checks above. |
| 503 | `ai/unavailable` | Gemini is overloaded or out of quota, or did not answer within 20 seconds. Try again later. |

## Sequence

```mermaid
sequenceDiagram
  participant App
  participant Fn as Edge Function generate-card
  participant DB as Postgres
  participant G as Gemini API
  App->>Fn: POST { term, language, reading? } (Bearer token)
  Fn->>Fn: verify token (withAuth), validate body (zod)
  Fn->>DB: consume_rate_limit (per minute, per day)
  Fn->>G: generateContent (system instruction, JSON schema), 20 s timeout
  G-->>Fn: JSON text
  Fn->>Fn: parse + check with zod, force reading = null for English
  Fn-->>App: 200 { reading, meaning, examples, nuance }
```

## Privacy and logging

The term is sent to Google to generate the card (the only place it goes). It is never logged:
logs hold function name, status, error code and duration only. A failed Gemini call also logs what Google answered (HTTP status, its error status, reasons and quota ids, each only if it is a single identifier) and the model, never what was sent or Google's message (M4.6). Gemini's free tier may use
requests to improve Google's products; the paid tier does not.

## Model

`gemini-3.5-flash-lite` (stable; fast and cheap, for short structured tasks). Changing it is a
one-line change in `generate-card/core.ts`.
