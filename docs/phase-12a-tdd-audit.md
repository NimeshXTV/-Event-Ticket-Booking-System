# Phase 12A TDD audit and corrective work

Scope: booking history and cancellation UI on `feature/ui-history-admin`. Codex implemented the original six commits. Claude (Opus 5.5) performed this audit and the corrective work.

## Original Codex commits

| Commit | Role |
|---|---|
| `a5cdbfb` | History RED (`BookingHistory.test.tsx`) |
| `686f219` | History test correction |
| `27a2f76` | History GREEN |
| `d50a73f` | Cancellation RED (`BookingCancellation.test.tsx`) |
| `17ccf3d` | Additional cancellation RED assertion (focus while pending) |
| `3523544` | Cancellation GREEN |

Each RED and correction commit contains only test files; each GREEN commit contains only production files. All six carry `Co-authored-by: Codex <codex@openai.com>` after two empty lines.

## Findings

**No verified original RED execution evidence.** Earlier phases saved RED logs; Phase 12A saved only commit message files. The Codex conversation ends before its Phase 12A report and shows no test output. Whether the RED commits were executed and failed before GREEN is therefore unverified.

**`686f219` is a test-after correction.** The Codex conversation's edit sequence shows the history test written, then `App.tsx`, `BookingHistoryPage.tsx` and `index.css`, and only then the four-line test edit. It was committed before the GREEN commit, so commit order alone suggests it belonged to RED. Run against the GREEN implementation, the original `a5cdbfb` assertions fail in two places because they were ambiguous or unsatisfiable: `/₹1,750/` matched both the unit price and total, and the exact text `City Hall` never matched because the venue and date share one element. The correction keeps every behavioral requirement and pins the unit price and cancellation timestamp more precisely. One assertion now mirrors the implementation's display format (`City Hall · 1 Mar 2027`).

**`17ccf3d` is legitimate RED scope.** It was committed before any cancellation production code. A mutation check showed it is the only test guarding focus containment while cancellation is pending.

**Production behavior introduced without a test.** In `3523544`: confirmation staying disabled after an uncertain network outcome, and Escape being ignored while cancellation is pending. Removing either did not fail any test. In `27a2f76`: cover image versus fallback and the category label (presentational).

## Retrospective replay (not original evidence)

The RED and GREEN states were replayed in throwaway copies on 2026-12-12. This shows what the committed tests do today. It does not establish what happened when they were committed.

- `a5cdbfb`: 5 of 5 fail on missing history UI (`Unable to find role="article"`).
- `d50a73f` and `17ccf3d`: 8 of 8 fail on the missing `Cancel booking #501` control.
- `a5cdbfb` tests against `27a2f76` production: 2 fail (the ambiguities above), 3 pass.
- `d50a73f` tests against `3523544` production: 8 of 8 pass.

## Corrective work (Claude)

These later tests and fixes do not repair the historical TDD record above.

**Regression coverage, `8553e88`.** Four tests for the untested behavior listed above. All passed against the existing implementation on first run, so they are regression coverage, not RED. Run against mutated copies (each behavior removed), the network-outcome and Escape tests each failed, confirming they guard real behavior.

**Cycle A: focus and announcement after successful cancellation.** Defect found in the browser: focus fell to `<body>` because the trigger disappears, and nothing was announced.
- RED `608e495`: 2 failed, 10 passed. Focus test: `Received element with focus: <body>`. Announcement test: `Unable to find an element with the text: Booking #501 has been cancelled.`
- GREEN `12733fd`: focus moves to the cancelled booking's heading; a polite live region shows the confirmation. Focused suites 18/18.

**Cycle B: 409 conflict handling.** Treated as a defect: a 409 such as "Booking is already cancelled" left the card showing Confirmed with an enabled confirmation button, so the history contradicted the server and the rejected request could be resent.
- RED `ed17c7d`: 3 failed, 12 passed. `Received element is not disabled`; refetch tests: `Unable to find an element with the text: Cancelled`. The focus-after-dismissal test was blocked by the missing refetch, so its focus assertion had not executed at RED. The existing ProblemDetail tests gained a refetch response fixture only; their assertions are unchanged and passed against the pre-fix implementation.
- GREEN `ac6b905`: a 409 disables confirmation and refetches booking history; dismissal focuses the booking heading when the trigger no longer exists. Focused suites 21/21.

**Refactor `00720da`.** Shared the heading id and focus lookup; full suite 85/85.

**Process deviation in the corrective cycles.** In both cycles, a single combined test was first written and run. It failed only on its first assertion, so it was split into one test per behavior before the RED commit, giving separate failure evidence. Both runs happened before any production change. The combined-test output files were overwritten by the split runs; their output is preserved in the Claude conversation record.

**Background modal accessibility: not changed.** The dialog uses `role="dialog"`, `aria-modal="true"`, a labelled title, contained Tab and Shift+Tab focus, Escape dismissal, focus restoration, and a full-screen backdrop that blocks pointer interaction. This matches the WAI-ARIA dialog pattern and the existing booking dialog, so making the background `inert` was not judged a confirmed defect.

## Verification

Browser checks against the local backend, PostgreSQL, Redis and Mailpit with disposable accounts: keyboard-only cancellation moved focus to the booking heading and announced it; an out-of-band cancellation followed by a UI attempt showed the 409 message, disabled confirmation, refreshed the card to Cancelled, and Escape focused the heading. Inventory returned to 5 of 5, original prices were retained, and Mailpit received both cancellation emails. Layout had no horizontal overflow at 390px.

Raw test logs were saved locally under `/tmp/phase12a-corrective/`, which is not durable; the result lines above are copied from them.

## Open finding for Phase 13

`GET /actuator/health` returns `401` without authentication, while the foundation verification recorded `200`. Backend security configuration was not changed during Phase 12A.
