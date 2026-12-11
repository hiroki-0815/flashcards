# Testing

Tests exist to find bugs and protect behavior, not to be green. A passing test that could never fail is worthless.

## When to write tests

- Every task that adds or changes logic adds or updates unit tests in the same commit: pure logic (scheduling, normalization, folder trees), repositories (DB queries), migrations and data rules.
- Skip tests for pure layout/styling. No snapshot tests.
- When a bug is found, first write a test that reproduces it and fails, then fix the code.

## How to write them

- **Derive expectations from the requirements, not from the code.** Read `docs/product.md` and `docs/development-plan.md` (decisions, acceptance criteria) and write what the app *must* do. Never run the code and paste its output into `expect(...)`.
- **Target the ways it can break:** empty/null/whitespace input, boundaries (0, 1, many; midnight, time zones), invalid or unexpected data, order and duplicates, repeated calls, and Japanese-specific input (kanji/kana/romaji, hiragana vs katakana, full-width vs half-width, long sentences).
- **Protect user data above all:** vocabulary and learning progress must never be lost or reset by moves, edits, deletes or migrations. Cover these paths explicitly.
- **Test real behavior.** Run the DB layer against a real SQLite database with the real migrations (`node:sqlite` in Jest), not mocks. Mock only what can't run in Node (native modules, network), and never assert only that a mock was called.
- One behavior per test; the test name states the rule in plain words (`'moving a card keeps its review progress'`).

## When a test fails

- Assume the code is wrong. Fix the code.
- **Never weaken, skip or delete a test, or loosen an assertion, just to make it pass.** If the test itself encodes a wrong requirement, stop and tell the user what was wrong and why before changing it.
- Report test results honestly, including real bugs the tests found.

## Mechanics

- Jest with the `jest-expo` preset. `testTimeout` is 15 s: screen tests take up to ~2 s alone but hit 5 s when the machine is busy (`pnpm check`, Metro, the editor). A test that is slow on its own is a performance bug to fix, not a reason to raise it further. `maxWorkers` is 50%: with every core busy, the heavy forecast tests (journey service, about 30–45 s each) starve the screen tests past 15 s (2026-12-11). Run `pnpm test` in `mobile/` (`pnpm check` includes it, so the Stop hook runs it too).
- Put tests next to the code as `name.test.ts`. **Never inside `src/app/`**: Expo Router would treat them as screens.
- Navigation tests (`*.test.tsx` outside `src/app/`) use `renderRouter` from `expo-router/testing-library`; `await` it and `fireEvent.*` (SDK 58 / RNTL v14 are async).
