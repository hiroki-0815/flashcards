# `explain-plan` (Edge Function)

M4.4 (2026-12-12). The Study Coach's reaction to a typed turn: after `interpret-goal` read the
message and the app worked the plan out with its planning engine, Gemini writes one sentence
(two at most) showing that the coach understood the learner's situation: their circumstances,
wishes, worries or change of mind. It names no value and states no decision. The app's own
lines follow unchanged: what was set or replaced (a limit, an exact time given up), why the
plan is what it is (the recommendation, the pace within a limit, the trade-off between daily
time and finishing sooner, whether more time helps), the dates, the deadline's verdict and
alternatives, the provisional note, the options and the question.

Why so narrow: in the live evaluation (2026-12-12) the AI, asked to explain the decision in its
own words, restated reasons wrongly in 6 of 13 answers (a change that didn't happen, the limit
taken for the plan, "more time doesn't help" when it does), and pattern checks cannot verify
meaning. Richer AI explanations are evaluated in M4.6.

- `POST`, signed in (anonymous accounts too), JSON.
- Code: `supabase/functions/explain-plan/` (`core.ts` rules, `index.ts` handler); shared reply
  rules in `_shared/replyRules.ts`.
- App: `mobile/src/features/goals/planCoach/explainPlan.ts` (request and second check),
  `planConversation.ts` (`voiceRequest`, the `voiced` event).

## When the app calls it

Only after a typed message read online, when the answer has something to explain and offers a
plan (a proposal, a what-if, daily times or the plan card):

- the coach chose its pace for the learner's wish or limit, or a limit replaced a time; or
- `interpret-goal` returned a reaction (`reply`) and the answer comes with a plan.

Never for taps, simple acknowledgements ("Sure, 20 min a day."), the app's answers to questions,
or offline. At most once per answer. While the plans are worked out and the words are written
the answer is not shown (a typing indicator is), so nothing on screen is replaced later. The
app waits at most 8 s; any failure (offline, timeout, refused, rate-limited, words the checks
reject) keeps the app's template lines.

## Request

```json
{
  "version": 1,
  "replyLanguage": "ja",
  "text": "早く終わらせたいけど、1日20分までしかできない",
  "history": [{ "from": "coach", "text": "[folder 1]の120語ですね。" }],
  "understood": [
    { "type": "preference", "preference": "wantsToFinishSooner" },
    { "type": "set", "slot": "limit" }
  ],
  "preferences": [{ "kind": "wantsToFinishSooner", "by": "learner" }],
  "plan": {
    "timeBy": "coach",
    "recommendation": "efficient",
    "pace": "fasterWithinLimit",
    "provisional": false,
    "moreTimeHelps": true,
    "changed": true,
    "deadline": null,
    "reasons": []
  },
  "replaces": ["わかりました。"],
  "following": [
    "1日20分までですね。",
    "早く進むペースは1日30分で、上限の20分を超えます。上限の中では、1日20分にすると多くの単語を早めに覚えられます。",
    "1日20分で、120語すべてを覚えるプランです。"
  ],
  "next": "proposal"
}
```

- `replaces` (at most 8): the app's lines the reaction takes the place of: only its first
  reaction (`interpret-goal`'s `reply`) or a plain "Got it."; often none.
- `text`, `history` (at most 6 turns), `replaces`, `following` (at most 12 lines): folder names replaced
  with `[folder N]` on the phone, as for `interpret-goal`.
- `understood`: the moves applied, in order, without their values (1–6).
- `plan`: the engine's plan for the decisions in effect, as facts without numbers:
  - `timeBy`: who chose the daily time (`learner`, `delegated`, `inferred`, `coach`, `default`;
    `coach` when the coach chose its pace);
  - `recommendation`: `efficient`, `routine` or `usualLearner` (the engine's);
  - `pace`: why the coach planned at another time than the engine's: `faster`,
    `fasterWithinLimit`, `notFasterWithinLimit`, `limit`, or `null`;
  - `provisional`: the dates come from a typical learner;
  - `moreTimeHelps`: the engine found a meaningfully faster pace with more time;
  - `deadline`: `null`, or the engine's `likelihood` (`likely`, `possible`, `unlikely`,
    `unknown`) and `reason` (`time`, `consolidation`, `both`, `null`);
  - `reasons`: what holds the plan back, when the engine already worked it out (`time`,
    `workload`, `recall`, `confidence`, `consolidation`); no engine run is made for this call.
- No numbers are sent for the reaction to use: it names none.
- `next`: what the app asks next (`proposal`, `whatIf`, `times`, `card`, `other`).
- Strict: unknown fields are rejected (`request/invalid`), before any limit is used.

## Response `200`

```json
{ "version": 1, "text": "来月から忙しくなる前に、できるだけ進めておきたいのですね。", "usage": { "inputTokens": 1300, "outputTokens": 30, "thinkingTokens": 0 } }
```

`text` is `null` when Gemini's words broke a rule (the app uses its templates). No details
come with it, except for an authorized evaluation: a request with the header `x-eval-token`
equal to the server secret `EXPLAIN_EVAL_TOKEN` (at least 32 characters; unset: never; compared
in constant time) also gets `refused`: the first rule broken (`length`, `reference`, `number`,
`promise`, `link`, `question`, `settled`, `changeClaim`, `reachable`, `moreTime`, `ownRecord`,
`language`) and the refused words. The app never sends the header; only the live evaluation
(`pnpm eval:live`, token read from a file outside the repository) does.

**Model comparison (M4.6, evaluation only).** With the same token, a request may also name
another model with `x-eval-model` (only `gemini-3.5-flash` or `gemini-3.6-flash`) and the
variant under evaluation with `x-eval-variant: rich` (the AI also explains the decision, from
the reasons in `following` only; every check above still applies). Without the token these
headers are ignored: the app is always served by the production model and prompt
(`_shared/evaluation.ts`).

### Checks (server; the app checks numbers and braces again)

- At most 240 characters, in the learner's language.
- No value at all: no digits, number words, kanji amounts, percentages or `{{...}}`.
- No promises or guarantees, no links, **no question** (the app asks).
- Nothing called saved, set, decided or confirmed (it is a proposal until the learner confirms).
- Nothing called adjusted, changed, switched, lowered or raised: what changed is the app's line.
- A deadline whose verdict isn't `likely` is never called reachable ("間に合う", "on track").
- When `moreTimeHelps` is false, more time is never said to make it sooner.
- When `provisional`, nothing is presented as the learner's own record ("based on your reviews").

These are conservative: words that only seem to break a rule are refused too, and the
app's own lines are shown alone.

## Errors

| Code | Status | When |
|---|---|---|
| `auth/required` | 401 | Not signed in. |
| `request/invalid` | 400 | Not the request above. |
| `rate/limited` | 429 | Its own limits (below). |
| `ai/failed` | 502 | Gemini refused or answered in the wrong shape. |
| `ai/unavailable` | 503 | Gemini overloaded, out of quota or too slow. |

## Usage and limits

A learner's turn counts once against their daily allowance: `interpret-goal` counts it (30 a
day). This call does not touch that allowance; it has its own server-side limits, 10 a minute
and 40 a day per account, above the allowance so a learner using every turn never reaches
them, and capping what a modified client could use. Gemini's timeout is 8 s.

## Privacy and logging

The learner's message, the recent turns and the coach's lines are sent to Google to write the
words (as for `interpret-goal`); folder names (replaced on the phone), card content and account
data never are. None of it is logged: logs hold the function name, status, error code and
duration only. A failed Gemini call also logs what Google answered (HTTP status, its error status, reasons and quota ids, each only if it is a single identifier) and the model, never what was sent or Google's message (M4.6).

## Model

`gemini-3.5-flash-lite`, JSON output (`{ "text": "..." }`), temperature 0.3.
