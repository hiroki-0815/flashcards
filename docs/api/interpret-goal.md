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

Version 6 (2026-12-11, "moves", M4.2; see [below](#version-6-moves)): the app sends **every**
typed message while online, with the conversation's ledger (each value with who decided it);
Gemini returns what the learner did as a list of moves, which the app applies. The phone no
longer reads phrases itself. Versions 4 and 5 still work for older apps.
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
| 429 | `rate/limited` | More than 10 calls per minute, or 30 per day, by the same user. The 30 a day are the learner's allowance of typed turns: a turn's second call ([`explain-plan`](explain-plan.md), M4.4) has its own limits and doesn't count against it. |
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
function name, status, error code and duration only. A failed Gemini call also logs what Google answered (HTTP status, its error status, reasons and quota ids, each only if it is a single identifier) and the model, never what was sent or Google's message (M4.6). The app does not send text that names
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

## Version 6: moves

Sent by the app from M4.2 for **every** typed message while online; offline, the phone reads
only a message that is wholly a simply formatted value ("15", "15分", "15 min", "12/20",
"12月20日", "2026-12-20", "7:30, 21:00"), and anything else waits for a connection. Gemini reads
the message's meaning in the whole conversation and returns what the learner did as **moves**,
in the learner's order, so one message can carry several ("15分で。いや、やっぱり20分で" is two
`set`s; the last wins). It decides nothing and calculates nothing: the app's ledger applies the
moves, and the planning engine works out the plan.

### Request

```json
{
  "version": 6,
  "language": "ja",
  "replyLanguage": "ja",
  "today": "2026-12-09",
  "open": "plan",
  "ledger": {
    "foldersChosen": true,
    "minutes": { "value": 15, "by": "learner", "confirmed": true },
    "deadline": { "value": null, "by": "default", "confirmed": false },
    "reminders": { "value": [], "by": "delegated", "confirmed": true },
    "limit": { "value": 30, "by": "learner", "confirmed": true },
    "suggestions": { "deadline": "2027-01-10" },
    "preferences": [{ "kind": "prefersOwnPace", "by": "learner" }]
  },
  "shown": [{ "id": "time-1", "minutes": 10 }, { "id": "time-2", "minutes": 15 }],
  "history": [{ "from": "coach", "text": "[folder 1]の100語ですね。" }],
  "text": "やっぱり20分で"
}
```

- `open`: what the coach's latest message waits for: `plan` (the proposal), `minutes`,
  `deadline`, `reminders`, `whatIf` (a preview waiting for "Change it"), `card` or `other`.
- `ledger`: each value with `by` (`learner`, `delegated`, `inferred`, `coach`, `default`) and
  whether it was confirmed; `suggestions` wait for a yes; `preferences` with `by` (`learner`:
  said so; `inferred`). `limit` (added 2026-12-12, M4.3): the most minutes a day, `null` for
  none; a suggested limit may wait in `suggestions.limit`. No ids and no folder names:
  `foldersChosen` only.
- `shown`: the daily times listed on screen as options, in order, with the app's ids (at most 8).
- `history`: at most 12 recent turns, 600 characters each; `text`: 1–500 characters.
- The request is strict: unknown fields are rejected (`request/invalid`).

### Response `200`

```json
{
  "version": 6,
  "moves": [
    { "type": "set", "slot": "minutes", "value": 20, "certainty": "firm" }
  ],
  "reply": null,
  "usage": { "inputTokens": 1400, "outputTokens": 90, "thinkingTokens": 0 }
}
```

At most 6 moves; none valid → `[{ "type": "unclear" }]`. **Only the learner's last word on each
value counts:** within one message a later `set`, `pick`, `clear` or delegation of a slot
replaces earlier ones ("15分で。いや、20分で" comes back as one `set` of 20), and when that last
word is invalid nothing about the slot comes back, so a value the learner already took back is
never applied in its place. Checked on the server, and again in
the app (unknown types, malformed moves and values out of range are dropped; an answer with no
usable move changes nothing).

| `type` | Meaning |
|---|---|
| `set` | `slot` (`minutes` 1–240, `limit` 1–240 (the most minutes a day: "30分まで", "no more than 20"; an exact time is `minutes`; "30分は無理" alone is `dissatisfied`, not a limit), `deadline` a day from today to a year ahead or `null` for none, `reminders` up to 3 `HH:MM` times, sorted, each once) and `value`. `certainty: "firm"` only when the learner gave the value plainly **and** Gemini's evidence (the learner's own words) is found in the learner's messages (this one or earlier; not the coach's), and for a daily time, a limit or reminder times the number they wrote **is** the value: the minutes, or whole or half hours ("1時間半" = 90); each reminder's hour on a 12- or 24-hour clock ("夜9時" = 21:00); a deadline's day and month written together ("2月14日", "2/14", "February 14th", "14 Feb"), or a named month's end when the value is its last day ("3月末", "end of March") (M4.6). An approximate or relative deadline ("春くらい", "年内", "3ヶ月で", "next month") is never firm: it waits for the learner's yes. Otherwise `hedged`: number words and kanji numerals can't be checked until M4.6, so such values are only suggested. A hedged value is never applied: the app previews it and asks. The evidence itself is never returned. |
| `pick` | `option`: the id of one of the `shown` options ("the shortest one", "二つ目"); an id that wasn't sent is dropped. The app takes the value from its own option, as the learner's. |
| `clear` | The learner takes a value back. |
| `delegate` | `slots`: a list, or `"open"` (every slot nobody decided). Delegating what is open keeps the learner's own values. A limit is never delegated (dropped) and is not part of `"open"`. |
| `preference` | `preference` from the known list; `by: "learner"` only with evidence in the learner's words, else `inferred` (never replaces a stated one). |
| `hypothetical` | `values` (`minutes` and/or `deadline`): what if; previewed, never applied. |
| `compare` | `options`: 2–3 sets of values compared; nothing changes. |
| `dissatisfied` | `about`: `time`, `date` or `plan`; the app offers other times. Nothing changes. |
| `question` | `topic` as in v4 (unknown → `other`): answered with the app's templates. |
| `confirm`, `reject` | Yes or no to a waiting suggestion, else to the plan on screen. |
| `changeWords`, `back`, `restart` | Other words (picked by tapping), going back, starting over (still confirmed). |
| `chat`, `unclear` | Small talk; nothing understood. |

A number in a message is not a change by itself: "10分で足りる？", "is 15 too little?" and "10 or
20?" are `hypothetical` or `compare`, never `set`. In the app, any message that neither confirms
nor rejects drops a waiting suggestion (it never applies later by surprise).

`reply`: a short acknowledgement in `replyLanguage`, opening the coach's message. `null` when any
move changes or decides something, says yes, asks what if, compares or asks a question
(`set`, `pick`, `clear`, `delegate`, `confirm`, `hypothetical`, `compare`, `question`: the
app speaks there in its own words, since a reply written before anything is worked out judged
or described results in the live check), for `unclear`, or when it breaks a rule:
at most 300 characters, **no numbers at all** (v6 sends no facts), no links, no promises or
guarantees (as in v5).

### Privacy

Folder names never leave the phone. Each distinct folder name (each part of a path, ignoring
width and case; one-character ASCII names excepted) is replaced with its own reference
(`[folder 1]`, `[folder 2]`) in the message and in every turn of the history before sending, so
the AI can tell them apart without seeing them. No folder or card ids are sent.

### Staleness

The app reads one message at a time; if the learner taps or sends something else before the
answer arrives, the answer is dropped and the text goes back to the box.

Rate limits, errors and the 15-second app timeout are as in version 4; one typed message is one
call.

## Model comparison (M4.6, evaluation only)

A request holding the evaluation token (`x-eval-token`, the server secret `EXPLAIN_EVAL_TOKEN`)
may name another model with `x-eval-model`: only `gemini-3.5-flash` or `gemini-3.6-flash`.
Without the token the header is ignored and the production model answers
(`_shared/evaluation.ts`). Only the live evaluation (`pnpm eval:live`, `LIVE_MODEL`) sends it.
