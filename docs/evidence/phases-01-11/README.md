# Phases 01–11 execution evidence

These are the execution logs from the Codex-built phases (foundation through the customer UI). They were found in `/tmp` during Phase 13A and copied byte for byte, with original names and timestamps. A SHA-256 comparison confirmed that all 75 copies are identical to their sources. Nothing was edited, reconstructed or re-run. Where a log is missing, it is listed below as missing.

- [logs](logs): 68 Maven and Vitest logs.
- [phase-11-screenshots](phase-11-screenshots): five screenshots from the Phase 11 live check: catalog, event details, booking confirmation, tablet and mobile. They show demo events only.
- [foundation-review](foundation-review): the health response and Vite page captured during the foundation review.

Results quoted below are the summary lines in each log. Feature areas are grouped by commit time; the repository did not record phase numbers for them.

## What the logs show

| Area (commits) | Logs | Result in log |
|---|---|---|
| Foundation (`03d67e9`) | `incubyte-foundation-backend-verify.log` | 1 test, pass |
| Authentication (`2c7c184`–`e8c9690`) | `incubyte-auth-verify.log`, `incubyte-auth-final-verify.log` | 15 and 16 tests, pass |
| Event management (`7728c61`–`3182131`) | `event-red`, `event-edge-red`, `event-capacity-red`, `event-update-red` | 4/4, 2/8, 1/1, 1/1 fail |
| | `event-green` (2/4 still failing), `event-green2`, `event-edge-green`, `event-update-green`, `event-final-verify` | `event-final-verify`: 27 tests, pass |
| Event discovery (`6610a2e`–`731b54c`) | `event-discovery-red1`, `event-search-red` | 2/2 and 3/5 fail |
| | `event-discovery-green1`, `event-search-green`, `event-discovery-edge` (regression, 6 pass), `event-discovery-verify` | `event-discovery-verify`: 33 tests, pass |
| Booking (`dfccb93`–`b420935`) | `booking-red1`, `booking-restrictions-red`, `booking-quantity-red` | 2/2, 1/1, 1/1 fail |
| | `booking-green1` (1 error), `booking-green2`, `booking-restrictions-green`, `booking-quantity-green` | pass after `booking-green2` |
| | `booking-concurrency-check`, `booking-rollback-check` (regression), `booking-final-verify`, `booking-final-verify2` | 44 tests, pass |
| Booking idempotency (`782db0b`–`28f0e06`) | `idempotency-green-1`, `idempotency-expanded`, `idempotency-focused-final`, `booking-idempotency-verify`, `booking-idempotency-final-verify` | 54 tests, pass |
| Phase 07 history and cancellation | `phase07-history-red`, `phase07-cancel-red` | 3/3 and 9/12 fail |
| | `phase07-history-green`, `phase07-cancel-green`, `phase07-final-verify` | 66 tests, pass |
| Phase 08 catalog cache | `phase08-cache-red`, `phase08-red2` | 2/5 and 2/7 fail |
| | `phase08-cache-green`, `phase08-green2`, `phase08-refine`, `phase08-outage`, `phase08-verify`, `phase08-final-verify` | 76 tests, pass |
| Phase 09 notifications | `phase09-red1` (test compilation failure: missing types), `phase09-red2` (1/2 fail) | fail |
| | `phase09-green1` and `phase09-green2` (each still 1 failure), `phase09-green1b`, `phase09-green2b`, `phase09-complete-focused`, `phase09-refine` | pass after the `b` runs |
| | `phase09-verify` (76 errors: no `JavaMailSender` bean), `phase09-verify2`, `phase09-backend-verify` | 82 tests, pass after the first run |
| Phase 10 authentication UI | `auth-infra-red` (1 fail), `authflows` and `authflows-debug` (1 fail), `duplicate-test`, `auth-session-red` | see note |
| | `phase10-backend`, `phase10-vite` | live-check servers |
| Phase 11 catalog, search and booking UI | `phase11a-red`, `phase11b-red`, `phase11c-red` | 7/7, 13/13, 17/17 fail |

## Gaps and notes

- **Authentication:** none of the nine authentication RED/GREEN cycles has a test log. Only the two passing verification runs exist.
- **Booking idempotency:** there is no RED log for `782db0b`.
- **Event capacity:** there is no separate GREEN log for `f2d24c0`.
- **Phase 10:** there are no Vitest GREEN logs.
- **Phase 10 `auth-session-red.log`:** this log passes 6/6, so it is not a failing RED run. That matches the disclosure already made in the README about commits `70827bd` and `15c2931`.
- **Phase 11:** there are no GREEN logs. There are no logs at all for the later Phase 11 cycles: dialog keyboard handling, singular quantity labels, booking history and cancellation (`d9bdfc3`–`3523544`).
- **Live-check backend log:** the Phase 11 live-check backend log was empty, so it was not copied.

## What was not copied, and why

| Not copied | Reason |
|---|---|
| Phase 11 live-check environment file and state file | They contain credentials (JWT secret, admin and test-user passwords) |
| Phase 11 live-check PID file | Process state; not evidence |
| The foundation-review working copy | A full copy of the repository, including a local `.env` |
| Commit-message draft files | The commits already hold these messages |
| A one-off commit-spacing helper script | A helper script, not test output |
| Codex clipboard images and browser caches | Not part of this project's execution evidence |

## Security scan before copying

- **Secret values:** none of the real or local secret values from those environment and state files appears in any copied file.
- **Tokens:** the JWTs in the event, booking, Phase 07–09 logs are short-lived test tokens. They were signed with the test-only key in `backend/src/test/resources/application.properties`.
- **Passwords:** the only password in the logs, `AdminPassword42!`, is the public fixture from `AdminProvisioningTest`.
- **Other sensitive content:** there are no authorization headers, private keys or cloud tokens.
- **Email addresses:** all are `example.com` test addresses.
- **Paths:** the logs include local file paths.
