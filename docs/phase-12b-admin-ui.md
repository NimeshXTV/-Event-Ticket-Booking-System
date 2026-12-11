# Phase 12B: administrative event management UI

Scope: the ADMIN-only `/admin` page on `feature/ui-history-admin`, built on Phase 12A (`e47ddb0`). Claude (Opus 5.5) did all Phase 12B work. Every RED commit contains only test files. Every GREEN commit contains only the production changes its RED tests require.

## What the page does

- **Dashboard.** Lists events from `GET /api/events` (20 per page, sorted by start time), with loading, empty and error-with-retry states, and pagination.
- **Create.** `POST /api/events`, with client-side validation that mirrors the backend limits.
- **Edit.** `PUT /api/events/{id}`, prefilled from the current event.
  - The request never sends `totalCapacity` or `availableSeats`.
  - An untouched start time is resent exactly as received. The backend compares instants exactly, so a minute-precision value would look like a change and be refused for events with confirmed bookings.
- **Add seats.** `POST /api/events/{id}/add-seats`, accepting whole numbers from 1 to 2147483647. The announcement uses the inventory the server returns.
- **Delete.** `DELETE /api/events/{id}`, behind an accessible confirmation dialog. A booking conflict keeps the event listed and blocks resubmission.
- **Every mutation:**
  - blocks duplicate submission while pending
  - shows server errors in an alert
  - announces success in a polite live region
  - invalidates every `['events']` query (catalog, search, details and admin)
  - returns focus to a sensible control
- **API client.** `apiRequest` now resolves an empty `204` response instead of trying to parse JSON. Successful JSON responses are parsed as before, and a regression test covers this.

## Limitations of the existing API

No backend changes were made in this phase.

- **Upcoming events only.** `GET /api/events` returns only upcoming, non-deleted events, so the admin page can't show or manage started, past or deleted events. No admin listing endpoint exists, and none was invented.
- **No field-level validation errors.** Backend validation `400` responses carry only `Invalid request content.`, so field-level messages come from client-side validation that mirrors the backend limits.
- **Start time precision.** Start times are entered as UTC to the minute. Seconds can't be entered, although an untouched existing value is preserved exactly.

## Commits

| Commit | Role | Evidence (`/tmp/phase12b-evidence/`) |
|---|---|---|
| `65b0856` | Cycle 1 RED: dashboard and creation | 11 failed: no admin page (`cycle1-red-run1.log`, `cycle1-red-run2.log`) |
| `64c4a34` | Cycle 1 GREEN | 11/11 (`cycle1-green-run*.log`) |
| `033e8f3` | Cycle 1b RED: remaining limits, previous page | 2 failed, 11 passed (`cycle1b-red-run1.log`) |
| `061c5bb` | Cycle 1b GREEN | 13/13 (`cycle1b-green-run1.log`) |
| `db07126` | Refactor: remove unused admin landing variant | full suite 98/98 (`cycle1-refactor-run1.log`) |
| `6687ca9` | Cycle 2 RED: editing | 10 failed: no Edit control (`cycle2-red-run1.log`) |
| `fe25136` | Cycle 2 GREEN | 23/23, full 108/108 (`cycle2-green-run*.log`) |
| `7c52b84` | Cycle 3 RED: add seats | 12 failed: no Add seats control (`cycle3-red-run1.log`) |
| `93d8efc` | Cycle 3 GREEN | 35/35 focused; see the correction below |
| `fb26dd2` | Test synchronization correction (not a RED cycle) | `flakyfix-*.log` |
| `cf33cd1` | Cycle 4 RED: deletion and empty 204 handling | 6 failed, 1 passed (`cycle4-red-run1.log`) |
| `1da62c6` | Cycle 4 GREEN | 42/42 admin, full 127/127 (`cycle4-green-*.log`) |
| `7189b53` | Cycle 4b RED: focus containment while deleting | 1 failed, 7 passed (`cycle4b-red-run1.log`) |
| `a1711c4` | Cycle 4b GREEN | 8/8, full 128/128 (`cycle4b-green-*.log`) |

**GREEN scope trims.**
- The first draft of cycle 1 GREEN included validation and pagination branches that no test covered. They were removed before committing and added back through cycle 1b.
- The first draft of cycle 4 GREEN included focus containment while a deletion was pending, also untested. It was removed and added back through cycle 4b.

**Cycle 4 RED, mixed result.** In cycle 4 RED, the test that the client still parses JSON responses passed straight away. It is regression coverage for existing behaviour, not RED evidence.

**Copy change during cycle 4 GREEN.** The first GREEN run failed two tests because the dialog's explanatory sentence ended in "deleted." and matched a negative assertion. The production copy was changed; the test was not.

## Correction: the 120/120 claim in `93d8efc`

The `93d8efc` commit message says "full suite 120/120". That is wrong: the full-suite run just before the commit printed **1 failed, 119 passed (120)**.

- **Why it went unnoticed.** The command piped vitest output through `grep` and chained the commit with `&&`, so the commit depended on `grep` succeeding, not on the vitest exit code. The failing output itself was not saved.
- **The failing test.** `AdminEventCreation.test.tsx` › "shows loading and then an empty state" (from `65b0856`) failed intermittently with `TypeError: resolveList is not a function`. The test released its pending list response as soon as the page heading appeared, which could happen before the query had called `fetch`.
- **Reproduction.** Three full-suite runs passed. A loop of further runs failed on run 13 with the same error (`cycle3-fullsuite-investigation-run13.log`).
- **Correction (`fb26dd2`).** This was a post-implementation test synchronization correction, not a RED cycle. The test now waits for the list request before releasing it. No behavioural assertion changed.
  - `BookingHistory.test.tsx` has a similar pattern but showed no failure in 20 focused runs or 32 full-suite runs. It was left unchanged.
- **Verified after correction.**
  - 20 of 20 focused runs passed.
  - 16 of 16 full-suite runs passed (120/120 each), each checked by exit code.
  - Every later run also passed.
- **Process change.** From cycle 4 on, a GREEN commit is created only after the vitest process itself exits 0 (`set -e`, or an explicit exit-code check; never a status hidden behind a pipe). Each run writes to a new log file, guarded against overwriting.

`93d8efc` and all earlier evidence are kept unchanged.
