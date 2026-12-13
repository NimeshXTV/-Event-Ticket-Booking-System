# EventBook test report

| | |
|---|---|
| Date | 2026-12-13 |
| Branch | `feature/aws-deployment` |
| Tested commit | `34d7086` (production deployment configuration and anonymous liveness and readiness probes). The figures below replace the earlier results; the sections on earlier phases describe the evidence recorded then. |
| Environment | Linux; Java 21.0.6; Node.js 22.23.1; Docker 29.1.3 (Testcontainers). CI uses Temurin Java 21 and Node.js 22 on `ubuntu-latest`. |
| Evidence | Raw logs for this run are kept in the developer's private evidence backup, not in the repository. Earlier phases: [evidence/phase-13b](evidence/phase-13b). |

## Summary

| Check | Command | Result |
|---|---|---|
| Backend build, tests and coverage | `cd backend && ./mvnw -B verify` | **99 tests**: 0 failures, 0 errors, 0 skipped. BUILD SUCCESS, exit 0 |
| Frontend tests and coverage | `cd frontend && npm run test:coverage` | **224 tests** in 22 files, all passed, exit 0 |
| Frontend lint | `cd frontend && npm run lint` | exit 0 |
| Frontend type check and production build | `cd frontend && npx tsc -b --noEmit`, then `npm run build` (runs `tsc -b` then `vite build`) | exit 0 |
| Whitespace | `git diff --check` over the branch | exit 0 |
| **Total** | | **323 automated tests, all passing** |

GitHub Actions ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)) runs the same checks on pushes and pull requests:
- backend job: `./mvnw -B verify`, uploading the JaCoCo report
- frontend job: `npm ci`, lint, tests and build

## Coverage

| Area | Tool | Lines | Branches | Statements / instructions | Functions / methods |
|---|---|---|---|---|---|
| Backend | JaCoCo (from `mvnw verify`) | **96.0%** (714/744) | **81.3%** (183/225) | **96.5%** instructions (3959/4103) | **97.3%** (213/219) |
| Frontend | Vitest V8 | **98.07%** | **92.90%** | **96.42%** statements | **95.73%** |

**Scope:**
- **Backend:** all production classes under `backend/src/main/java`, measured during the full `verify` run, including the integration tests against real PostgreSQL and Redis. JaCoCo only reports; no minimum is enforced, so the build does not fail on coverage.
- **Frontend:** `src/**/*.{ts,tsx}`, excluding test files and `src/test/**`. No threshold is enforced.

**Reports:**
- [frontend HTML report](evidence/phase-13a/coverage-reports/frontend/index.html), plus `coverage-summary.json`
- backend JaCoCo [CSV](evidence/phase-13a/coverage-reports/backend/jacoco.csv) and [XML](evidence/phase-13a/coverage-reports/backend/jacoco.xml). The backend HTML report is not preserved; `./mvnw verify` regenerates it at `backend/target/site/jacoco/index.html`.

Those preserved reports were generated at `ef21a85`, before the IST and dark theme work; the current figures above come from the latest run. Open the HTML report from a local checkout, since GitHub shows HTML files as source.

**What coverage doesn't show:** high line coverage does not prove every behaviour is tested. Lower backend branch coverage (81%) mostly reflects defensive and error branches, such as configuration validation and SMTP failure classification.

## Backend tests

The backend suite is mostly end-to-end HTTP tests. Each test starts the full Spring Boot application against **real PostgreSQL 17 and Redis 7 containers** (Testcontainers, `TestcontainersConfiguration`). SMTP is simulated with GreenMail. Flyway runs every migration before the tests, and Hibernate validates the schema.

| Area | Test classes |
|---|---|
| Registration, login, JWT and roles | `RegistrationAcceptanceTest`, `RegistrationErrorsTest`, `LoginAcceptanceTest`, `LoginValidationTest`, `LoginLifetimeConfigurationTest`, `AuthorizationTest`, `AdminProvisioningTest`, the `auth` package tests |
| Event management and discovery | `EventManagementAcceptanceTest`, `EventDiscoveryAcceptanceTest` |
| Booking and idempotency | `BookingAcceptanceTest`, `BookingIdempotencyAcceptanceTest` |
| History and cancellation | `BookingHistoryCancellationAcceptanceTest` |
| Catalog cache | `EventCatalogCacheAcceptanceTest`, plus `EventCatalogCacheFailureTest` for falling back when Redis is unavailable |
| Email outbox and delivery | `NotificationDeliveryAcceptanceTest` |
| Public health endpoint | `HealthEndpointTest` |
| Liveness and readiness probes stay UP while Redis and SMTP are down; overall health reports the outage | `HealthProbeTest` |

**Concurrency tests against real PostgreSQL:** these start competing requests at the same moment and then check the database state, not just the responses.
- **No overselling:** competing bookings for the last seats never oversell, and exactly one booking wins.
- **Bookings and admin changes:**
  - A booking racing a deletion, or a start-time or venue change, ends in one valid outcome, because both take the event lock in order.
  - So does a cancellation racing a deletion or a restricted update.
- **Seat additions:** concurrent seat additions lose no updates.
- **Cancellation:** concurrent cancellations of one booking restore seats and create the outbox row exactly once.
- **Idempotency:**
  - Concurrent identical requests produce one booking and one outbox row.
  - Concurrent requests with the same key but different contents produce one winner and one `409`.
  - An expired key can be reused safely by concurrent requests.
- **Registration:** concurrent duplicate registrations create only one user.
- **Cache:** filling the cache while seats change concurrently leaves the new generation fresh.
- **Rollback:** a failure writing the outbox or the idempotency record rolls back the booking, the seat change and the outbox completely; the same holds for cancellation.
- **Outbox claims:** concurrent workers claim a row only once, and a worker holding a stale claim token cannot complete a recovered claim. Further tests cover retries and terminal failures.

## Frontend tests

The frontend uses Vitest and Testing Library in jsdom: 22 files and 224 tests. They render real components with a mocked `fetch`, and query the page by role, label and accessible name. They cover:
- **Sign-in:** sign-in and registration validation and errors, the in-memory session, logout, and expiry when a request returns 401.
- **Routing:** route guards, including the ADMIN-only `/admin` route.
- **Catalog:** search filters, sorting and pagination.
- **Booking:** the booking dialog, including idempotency-key reuse on retry, confirmation, and sold-out or started events.
- **My Bookings:** history, cancellation and cover photographs.
- **Admin:** create, edit, add seats and delete, including the 409 conflict.
- **Dialogs:** focus containment (Phase 13A).
- **Cache refresh:** query invalidation after every successful change.
- **Indian Standard Time:** display, admin entry and date search in IST, under several browser time zones.
- **Theme:** default light, saved and invalid preferences, unavailable storage, the toggle for guests, customers and administrators, keyboard use, and persistence across sign-in, sign-out and reload.
- **Cover photographs:** administrator image precedence, the photograph for each category, blank URLs, case and legacy category names, and the fallback order when images fail, in the catalog and in My Bookings.
- **Image credits:** the public page and its links for guests and signed-in users, each photograph's title, source, creator, licence and changes, and a check that the page matches `ATTRIBUTION.md`.

## End-to-end verification

The repository has no automated browser end-to-end tests (no Playwright or Cypress). End-to-end behaviour was checked manually or with scripted browser runs against the real stack: Spring Boot, PostgreSQL, Redis, Mailpit and Vite.

| When | What | Evidence |
|---|---|---|
| Phase 11 | Customer catalog, details and booking flow, at desktop, tablet and mobile sizes | [phase-11-screenshots](evidence/phases-01-11/phase-11-screenshots) |
| Phase 12C | Two-tab admin and customer workflow: create, search, book, view history, refused delete (409), cancel, delete. Mailpit received the confirmation and cancellation emails. | [phase-12-checkpoint.md](phase-12-checkpoint.md), [evidence/phase-12/12c](evidence/phase-12/12c) |
| Phase 13A | Chrome checks of focus containment in the booking, cancellation and admin deletion dialogs: backdrop, Tab and Shift+Tab, Escape, focus return, and a refused deletion | [evidence/phase-13a](evidence/phase-13a/README.md) |
| Phase 13B | Setup followed from the README in a fresh clone, on a new database. Then a scripted headless-Chrome run: the provisioned admin created 8 events through the admin form; a customer booked, reached a sold-out state, cancelled, and viewed My Bookings; desktop and mobile screenshots were taken | [screenshots](screenshots/README.md), [evidence/phase-13b](evidence/phase-13b) |
| Dark theme | Scripted headless-Chrome run on an isolated stack (its own database and Redis index): 30 checks passed. They covered the first visit, the toggle by Tab and Enter, reload, sign-in and sign-out persistence, each category photograph, custom image precedence, the broken-image fallback, Escape on the booking and cancellation dialogs, and a sweep of 44 page states (seven routes, light and dark, at 1440, 768 and 390 px wide) with no horizontal overflow, no broken images and the toggle visible. | [screenshots 19–27](screenshots/README.md) |
| Production deployment configuration | Local production-like stack built from the production images and `deploy/compose.prod.yaml`, with a TLS PostgreSQL 17, Mailpit and Pebble (Let's Encrypt's test CA). Checks: 33 end-to-end checks through Nginx over verified HTTPS; 20 outage and restart checks; Redis eviction; certificate issuance and renewal; and a browser Content-Security-Policy check with a negative control. Details are in [deployment.md](deployment.md#validation). Two restart checks first failed because `docker kill` counts as a manual stop; they passed when repeated with an in-container crash. After the switch to the `eventbook.webs.vc` host name (images `f8a1e55`), the following were repeated: issuance through the webroot, renewal, the 33 end-to-end checks and the browser CSP check, and the bare IP address was confirmed to be refused at the TLS handshake. | Private evidence backup |
| My Bookings covers and image credits | The same scripted run, extended (run 3 at `0949949`): 37 checks passed and 52 page states swept. Added checks: category photographs and no fallback text in My Bookings, with cancellation still offered; a guest reaching `/credits` from the sign-in page; ten entries with source links, nine licence links and five share-alike notices; all new-tab links `noopener`; the signed-in footer link; no overflow at 390 px. | Private evidence backup |

## Accessibility and responsive checks

- **Covered:**
  - Automated tests query by role and accessible name, so missing labels or roles make them fail.
  - Dialogs have `role="dialog"`, `aria-modal` and a labelled heading. They contain focus and return it when closed; tests and Chrome checks both cover this.
  - Status messages use live regions.
- **Responsive layouts:**
  - Phase 11: checked at tablet and mobile sizes.
  - Phase 13B: captured at 390×844, covering the catalog, event card, navigation menu and My Bookings.
- **Not covered:**
  - No screen reader was tested.
  - No automated accessibility scanner (such as axe or Lighthouse) was run.
  - Contrast: computed WCAG ratios for the dark palette's colour pairs: text at least 4.5:1, input borders and focus ring at least 3:1. No contrast audit of the light theme or of text over photographs was done. The Image credits link measures 8.59:1 (light) and 6.93:1 (dark).
  - Browser checks used Chromium-based browsers only.
  - The page behind an open dialog is not made inert and its scroll is not locked (see [evidence/phase-13a](evidence/phase-13a/README.md)).
  - Native `datetime-local` and `date` fields were filled programmatically during automation; manual keyboard checks of them are still needed.

## Known gaps

- **No automated browser tests:** end-to-end checks are manual or scripted runs, not part of CI.
- **No load or performance testing:** concurrency tests prove correctness under contention, not throughput or latency.
- **No coverage thresholds:** the build does not fail on coverage.
- **Swagger UI not open to browsers:** `/swagger-ui` and `/v3/api-docs` require a bearer token, so the interactive docs page cannot be opened in a plain browser.
- **Scope limitations from Phase 12:**
  - the admin listing shows only upcoming events
  - there are no field-level validation messages from the server
  - changes are not pushed between open sessions
- **Accessibility gaps:** listed above.
