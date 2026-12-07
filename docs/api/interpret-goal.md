# `interpret-goal` (Edge Function)

Reads what the learner **typed** in the Study Coach: an answer, turned into changes to their goal
answers (by when, minutes a day, reminder times); a "what if" question with values; or a question
on a fixed list of topics, which the app answers with its own templates. Folders are not read from text: the learner
picks them with buttons, so their names never leave the phone. It also reads corrections of
earlier answers ("actually make it the 25th"). That is all it does: the coach's questions and
messages are the app's own templates, and every number in the plan comes from the app's
planning engine (FSRS, workload forecast, fit check), never from the AI. The app calls it only
when it can't read the text itself (simple answers like "15", "12/20" or "7時半" are read on
the phone). Uses Gemini; the key is a server secret.

Version 5 (2026-12-07, "coach turn"; see [below](#version-5-coach-turn)): a request with
`"version": 5` gets the conversation's context and lets Gemini choose the coach's next move and
write a short reply. Requests without `version` are read as version 4, unchanged, so older apps
keep working.
Version 4 (2026-12-07): adds `intent` and `topic` to the response, so a question containing a
value ("Is 10 minutes enough?") is never applied as an answer. Compatible with version 3 apps:
anything that is not an answer has `understood: false`.
Version 3 (2026-12-06): folders removed (`places`, `known.placeIds`, `asking: "places"`, and
`placeIds` in the answer). Choosing folders from free text was error-prone (similar names, paths,
typos, two languages); tapping is faster and never wrong, and it keeps folder names private.
Version 2 (2026-12-05) replaced the first version, which took a whole conversation and wrote
questions. The app had not shipped, so the contract was replaced rather than versioned.

## Request

`POST /functions/v1/interpret-goal` with the signed-in user's token (same headers as
[`ping`](ping.md)).

```json
{
  "language": "ja",
  "today": "2026-12-05",
  "asking": "deadline",
  "known": { "minutes": 15 },
  "text": "before my trip next Friday"
}
```

| Field | Rules |
|---|---|
| `language` | The learning language: `"ja"` or `"en"`. |
| `today` | The learner's local date, `YYYY-MM-DD` (a real date). Relative dates ("Friday", "in two weeks", "the 20th", 来週の金曜) are read from it; the server never guesses the time zone. |
| `asking` | What the coach just asked: `"deadline"`, `"minutes"`, `"reminders"`, or `"plan"` (the plan, or the alternatives for a goal that doesn't fit, is on screen). Helps read short answers ("the 20th", "10"). |
| `known` | The answers so far, all optional: `deadline` (`YYYY-MM-DD`), `minutes` (1–240, or `null` = no limit), `reminderTimes` (up to 3 `HH:MM`; `[]` = no reminders). So the AI can tell a correction from a new answer. |
| `text` | What the learner typed: trimmed, 1–500 characters. |

No other fields are accepted (`request/invalid`): in particular no folder names or ids.

## Response `200`

```json
{ "change": { "deadline": "2026-12-11" }, "understood": true, "intent": "answer" }
```

| Field | Rules (checked on the server, not taken on trust) |
|---|---|
| `change` | Only the answers the text gives or changes; anything not mentioned is left out, and so is a value equal to `known` (except for the question being asked: saying the same deadline again still answers it). Never folders, even if the AI returns some. `deadline`: a real date from `today` to `today` + 365 (left out otherwise; never guessed). `minutes`: a whole number 1–240, or `null` for "no limit" (left out otherwise). `reminderTimes`: valid `HH:MM`, sorted, each once, up to 3; `[]` when the learner wants no reminders (left out if they gave times but none was valid). |
| `understood` | `true` only for an answer with a change. `false` otherwise: the coach says it didn't understand (`unclear`), or handles the intent below. |
| `intent` | `answer` (a value given or changed, also as a polite request); `hypothetical` (asks what a value would mean: "is 10 minutes enough?"); `ambiguous` (a value, but unclear whether it is a change); `question` (no value); `unclear`. For `hypothetical` and `ambiguous`, `change` holds the checked values (also ones equal to `known`; none: `unclear`); the app previews them with its planning engine and applies them only when the learner taps "Change it". |
| `topic` | Only for `question`: `fsrs`, `forgotten`, `established`, `workload`, `missedDays`, `finish`, `adjust` or `other` (anything else, also a value off this list). The app answers it with its own templates and numbers; the AI never writes the answer. |

## Errors

`{ "error": { "code": "<code>" } }`, as in [`ping`](ping.md), plus:

| Status | Code | When |
|---|---|---|
| 400 | `request/invalid` | Body is not JSON, or any field breaks the rules above. |
| 429 | `rate/limited` | More than 10 calls per minute, or 30 per day, by the same user. |
| 502 | `ai/failed` | Gemini refused or blocked the request, or its answer did not have the expected shape. |
| 503 | `ai/unavailable` | Gemini is overloaded or out of quota, or did not answer within 20 seconds. Try again later. |

The app stops waiting after 15 seconds (`server/timeout`, the request is cancelled): the learner
is told and the text goes back to the input box to send again.

## Sequence

```mermaid
sequenceDiagram
  participant App
  participant Fn as Edge Function interpret-goal
  participant DB as Postgres
  participant G as Gemini API
  App->>App: try to read the text on the phone (no call if it can)
  App->>Fn: POST { language, today, asking, known, text } (Bearer token)
  Fn->>Fn: verify token (withAuth), validate body (zod)
  Fn->>DB: consume_rate_limit (per minute, per day)
  Fn->>G: generateContent (system instruction, JSON schema), 20 s timeout
  G-->>Fn: JSON text
  Fn->>Fn: check with zod; keep only valid dates, minutes and times
  Fn-->>App: 200 { change, understood, intent, topic? }
```

## Privacy and logging

The typed text and the answers so far (dates, minutes, times) are sent to Google to read the
text (the only place they go); folder names and card content never are. None of it is logged: logs hold
function name, status, error code and duration only. The app does not send text that names
one of the learner's folders (two or more characters, ignoring width and case) or says "folder"
(フォルダ, Inbox, 未整理, 受信箱): it answers on the phone that folders are picked by tapping. Gemini's free tier may use requests to
improve Google's products; the paid tier does not.

## Model

`gemini-3.5-flash-lite`, as in [`generate-card`](generate-card.md). Changing it is a one-line
change in `interpret-goal/core.ts`.

## Version 5: coach turn

Sent by the app from C13 for every typed message the phone can't read itself. Gemini reads the
message **in context** ("それもわからない" after the time was asked; "勝手に考えて", "全部おまかせ")
and picks the coach's next move from a fixed list. It may write a short, natural reply, but
**every number comes from the app's planning engine**: the app sends its numbers as facts with
ids, and the reply can only point at them (`{{own-15.finish}}`), which the app fills in.

### Request

```json
{
  "version": 5,
  "language": "en",
  "replyLanguage": "ja",
  "today": "2026-12-07",
  "step": "minutes",
  "draft": { "foldersChosen": true },
  "facts": [{ "id": "own-15.finish", "kind": "date", "value": "2026-12-16" }],
  "options": [{ "id": "own-15", "deadline": "ownPace", "minutes": 15, "finish": "2026-12-16", "newToday": 4 }],
  "preferences": ["unsureDeadline"],
  "history": [{ "from": "coach", "text": "1日に何分くらい学習できますか？" }],
  "text": "それもわからない"
}
```

| Field | Rules |
|---|---|
| `language` / `replyLanguage` | The language being learned / the app's display language (the reply is in it). |
| `step` | What the coach asked last: `deadline`, `minutes`, `reminders`, `plan`, `fix`, `offer`, `whatIf`. |
| `draft` | `foldersChosen` (never which), `deadline` (`YYYY-MM-DD` or `"ownPace"`), `minutes` (1–240 or `null`), `reminderTimes`. |
| `facts` | Up to 40 numbers from the engine: `{ id, kind, value }`, kind `date`, `minutes`, `words`, `percent` or `times`. |
| `options` | Up to 6 starter plans from the engine (own pace at 10/15/20 min and the learner's time; by the suggested day): id, deadline, minutes, `finish` (estimate or day; `null` = none yet), `newToday`. |
| `preferences` | Kept by the app for the whole conversation, so they outlive the history: `unsureDeadline`, `unsureTime`, `delegates`, `prefersOwnPace`, `prefersDeadline`, `prefersShortSessions`, `wantsToFinishSooner`, `noReminders`. |
| `history` | The last 8 messages, oldest first, up to 600 characters each. Folder names are replaced by `[chosen folders]`; a message refused for naming a folder, or read on the phone and naming one, is left out. |
| `text` | The message, 1–500 characters. |

No other fields (`request/invalid`): no folder names, card words or ids.

### Response `200`

```json
{
  "version": 5,
  "action": { "type": "offer", "options": ["own-10", "own-15"], "recommended": "own-10", "complete": false },
  "reply": "まずは短めの時間から始めてみましょう。{{own-10.finish}}ごろには全部の単語を始められそうです。",
  "remember": ["unsureTime"],
  "usage": { "inputTokens": 1500, "outputTokens": 120, "thinkingTokens": 0 }
}
```

| `action.type` | Meaning (checked on the server, and again in the app) |
|---|---|
| `answer` | `change`: values as in v4, plus `deadline: "ownPace"`. Only the values the learner **gave** are applied (to the draft; never saved). Gemini quotes the learner's words for each value, and the server checks them rather than trusting Gemini: the words must appear in the learner's own messages (this one or earlier; not the coach's), and a daily time or reminder time must be an amount they wrote ("少しだけ" is not one). A value without such words was chosen by Gemini and is left out ("deadlineはないけど、なるべく早めに" sets own pace, not a daily time). If none was given, the values come back as a `whatIf` with `clarify: true`: a suggestion the learner confirms with "Change it". |
| `whatIf` | `change` previewed by the engine; applied only with "Change it". `clarify: true` for a hedged value ("20ぐらいかな"). An `answer` marked hedged becomes this. |
| `offer` | 1–3 option ids **from the request** (others dropped; none left: `recommend`), `recommended` among them or `null`, `complete` when the learner left everything to the coach (a choice then also leaves reminders off). Choosing one is a tap; saving still needs "Start this plan". |
| `topic` | As v4: answered with the app's templates and the engine's numbers. |
| `recommend` | The app's own recommendation for the step. |
| `ask` | `slot`: `deadline`, `minutes` or `reminders` (never folders). |
| `back`, `restart` | As typed commands ("Start over" is still confirmed). |
| `clarify` | The reply asks the learner something; nothing changes. Needs a reply (else `unclear`). |
| `unclear` | Nothing to do; no reply. |

`reply` opens the coach's message, before the app's own lines (the engine's numbers and the
next question). It is `null` with `topic` and `unclear`, where the app explains in its own words
(the live check found claims about memory there), and `null` unless it keeps every rule: at most 300 characters, in `replyLanguage`, no
links; placeholders (at most 4) only for **daily-time** (`minutes`) facts that were sent, since
dates and word counts are estimates the app words itself (a unit typed after a placeholder is
dropped: "{{own-10.minutes}}分" becomes "{{own-10.minutes}}"); and once they are removed, no
number at all: no digits, number words ("fifteen", "two weeks", "half", 二週間, 半分, 数分) or
percentages ("1日" / "a day" as a unit is fine); and no promises or guarantees (guarantee,
definitely, never forget, 必ず, 絶対, 確実, 保証, 忘れない). A reply that breaks a rule is
dropped and the checked action still comes back; the app then uses its own words.
`remember`: only known preferences. `usage`: Gemini's token counts for the call.

Rate limits, errors and the 15-second app timeout are as in version 4.

