# EventBook: Event Ticket Booking System

EventBook is a full-stack event ticket booking application built for the Incubyte TDD assessment.
- **Customers** can discover upcoming events, book tickets safely under concurrent demand, review their bookings and cancel them, and receive confirmation and cancellation emails.
- **Administrators** can create, edit, extend and delete events.

## Live Application & Project Showcase

- **Live Application:** [EventBook](https://eventbook.webs.vc)
- **Project Showcase:** [Watch on YouTube](https://youtu.be/JfdB3sK7E2g)

The backend is Java 21 and Spring Boot; Incubyte Careers approved this choice of language and framework by email. The frontend is React and TypeScript. The backend was developed test-first (Red-Green-Refactor) on feature branches; where the history departs from that process, it is disclosed under [My AI Usage](#my-ai-usage).

![EventBook event catalog](docs/screenshots/04-event-catalog.png)

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [Repository structure](#repository-structure)
- [Running locally](#running-locally)
- [Configuration](#configuration)
- [Deployment](#deployment)
- [API](#api)
- [Testing](#testing)
- [Engineering decisions and trade-offs](#engineering-decisions-and-trade-offs)
- [Known limitations](#known-limitations)
- [My AI Usage](#my-ai-usage)

## Features

**Customers**
- **Accounts:** register and sign in. Sessions use a 60-minute JWT that survives a page reload in the same browser tab.
- **Discovery:** browse upcoming events with cover images. Events without their own image show a bundled photograph for their category, on cards, event pages and My Bookings, and a broken image falls back to it. A public **Image credits** page, linked from the sign-in page and the footer, credits each photograph. Search by name, venue, category, date range and price range, and sort and page through the results. Categories are chosen from a predefined list; **Custom category…** lets you type any other category, such as one assigned before the list existed.
- **Event pages:** see details, price and live seat availability. Sold-out and started events cannot be booked.
- **Booking:** book tickets through a review dialog. The server takes the price from the event and checks inventory under a row lock. Retries are safe because each booking carries an idempotency key.
- **My Bookings:** list confirmed and cancelled bookings, and cancel a booking before the event starts, which restores its seats.
- **Email:** confirmation and cancellation emails are sent by a background worker with persistent retries.
- **Light and dark themes:** a sun and moon button in the navigation, and on the sign-in and registration pages, switches the theme at once. Light is the default; the choice is saved in `localStorage` and kept across reloads, sign-in and sign-out.

**Administrators**
- **First account:** provisioned from configuration, never through public registration.
- **Events:** create events (name, venue, category, start time entered in IST, INR price, capacity, optional cover image URL) and edit their details and prices. The event code is generated automatically (for example `EVT-7K3QZ9M2TB`) and shown read-only when editing. Categories come from a predefined list: Music, Technology, Sports, Comedy, Arts & Culture, Business, Education, Food & Drink, Gaming and Other. An existing event with a category outside the list keeps it unless you pick another.
- **Seats:** add seats to an existing event.
- **Deletion:** soft-delete events. Deletion, and changes to start time or venue, are refused while confirmed bookings exist.

## Screenshots

| Light theme with category cover photographs | Dark theme |
|---|---|
| ![Light catalog with category cover photographs](docs/screenshots/19-light-catalog-covers.png) | ![Dark catalog](docs/screenshots/21-dark-catalog.png) |
| **Dark event details** | **Dark admin event management** |
| ![Dark event details](docs/screenshots/22-dark-event-details.png) | ![Dark admin event management](docs/screenshots/25-dark-admin.png) |

| Event details | Booking review |
|---|---|
| ![Event details](docs/screenshots/06-event-details.png) | ![Booking review dialog](docs/screenshots/07-booking-review.png) |
| **My Bookings** | **Admin event management** |
| ![My Bookings with confirmed and cancelled bookings](docs/screenshots/14-my-bookings.png) | ![Admin event management](docs/screenshots/11-admin-dashboard.png) |
| **Sign in** | **Admin create event** |
| ![Sign in](docs/screenshots/01-login.png) | ![Admin create event form](docs/screenshots/10-admin-create-event.png) |

<p>
  <img src="docs/screenshots/15-mobile-catalog.png" alt="Mobile catalog" width="200">
  <img src="docs/screenshots/16-mobile-event-card.png" alt="Mobile event card" width="200">
  <img src="docs/screenshots/18-mobile-my-bookings.png" alt="Mobile My Bookings" width="200">
  <img src="docs/screenshots/27-dark-mobile-catalog.png" alt="Mobile catalog in the dark theme" width="200">
</p>

All 29 screenshots, including registration, search, confirmation, the sold-out state, cancellation, the dark theme and the image credits page, are in [docs/screenshots](docs/screenshots/README.md).

## Tech stack

| Layer | Technology |
|---|---|
| Backend | Java 21, Spring Boot 4, Spring Web MVC, Spring Data JPA, Spring Security (OAuth2 resource server, HS256 JWT), Bean Validation, Spring Mail, springdoc-openapi, Maven Wrapper |
| Data | PostgreSQL 17 with Flyway migrations; Redis 7 for the catalog cache |
| Frontend | React 19, TypeScript, Vite, React Router, TanStack Query, Tailwind CSS |
| Testing | JUnit 5, Spring Boot Test, Testcontainers (PostgreSQL and Redis), GreenMail, JaCoCo; Vitest, Testing Library, Vitest V8 coverage, oxlint |
| Local services | Docker Compose: PostgreSQL, Redis, Mailpit (local SMTP and web inbox) |
| CI | GitHub Actions: backend `verify`; frontend lint, tests and build |

## Architecture

<img width="1536" height="1024" alt="EventBook System Architecture Diagram" src="https://github.com/user-attachments/assets/fef575ce-3f1d-4aa9-a192-883551e49bf8" />


The backend is one Spring Boot application split into feature packages that talk through narrow interfaces. A booking runs as one PostgreSQL transaction, which:
1. locks the event row
2. deducts seats
3. stores the booking
4. records the idempotency response
5. writes an email outbox row

A scheduled worker delivers the outbox with persistent retries. Redis caches the upcoming-events listing and falls back to PostgreSQL when unavailable.

[docs/architecture.md](docs/architecture.md) explains each part and its trade-offs.

## Repository structure

```text
backend/                 Spring Boot application (Maven Wrapper)
  src/main/java/com/ticketbooking/
    auth/                registration, login, JWT issuing, admin provisioning
    event/               event management, discovery, Redis catalog cache
    booking/             booking, idempotency, history, cancellation
    notification/        transactional outbox and scheduled email delivery
    security/            resource-server configuration and ProblemDetail errors
  src/main/resources/db/migration/   Flyway migrations V1–V6
  src/test/java/         integration tests (Testcontainers) and unit tests
frontend/                React + TypeScript single-page application (Vite)
  src/                   pages by feature (auth, catalog, bookings, admin), API client, tests
docs/                    architecture, API reference, test report, screenshots, evidence
prompts/                 AI conversation record policy and attribution correction note
compose.yaml             local PostgreSQL, Redis and Mailpit
.env.example             every configuration variable, with local defaults
.github/workflows/ci.yml continuous integration
```

## Running locally

**Requirements:**
- Java 21
- Node.js 22 with npm
- Docker with Compose
- `openssl`, to generate a secret

The steps below were checked from a fresh clone on 2026-12-12 (see [docs/test-report.md](docs/test-report.md)).

### 1. Configure the environment

```sh
cp .env.example .env
```

Edit `.env`:
- Set `JWT_SECRET` to the output of `openssl rand -base64 32`. The backend refuses to start without a secret of at least 32 bytes.
- If port `5432` is already in use, set `DB_PORT` to a free port such as `55432`. Compose and the backend both read it.

`.env` is ignored by Git. Keep it private.

### 2. Provision the first administrator (optional, needed to manage events)

Public registration always creates customer accounts. To create the administrator, choose your own credentials and set them in `.env` before the first backend start:

```sh
ADMIN_PROVISIONING_ENABLED=true
ADMIN_NAME="Your Name"
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=<choose a password of 8-72 characters>
```

When it starts, the backend creates this account once.
- **Later starts:** it never changes an existing account or resets its password. Afterwards you may set `ADMIN_PROVISIONING_ENABLED=false`.
- **Invalid settings:** startup fails.
- **Email already taken:** startup also fails if that email already belongs to a customer.

### 3. Start PostgreSQL, Redis and Mailpit

```sh
docker compose up -d --wait
```

| Service | Address |
|---|---|
| PostgreSQL | `localhost:${DB_PORT:-5432}` |
| Redis | `localhost:6379` |
| Mailpit SMTP | `localhost:1025` |
| Mailpit inbox | <http://localhost:8025> |

All services are bound to `127.0.0.1`.

### 4. Start the backend

```sh
set -a
. ./.env
set +a
cd backend
./mvnw spring-boot:run
```

The backend listens on <http://localhost:8080>.
- **Migrations:** Flyway applies V1–V6 automatically at startup, and Hibernate then checks the schema (`ddl-auto=validate`). There is no separate migration command.
- **Health:** `curl localhost:8080/actuator/health` returns `{"groups":["liveness","readiness"],"status":"UP"}` without authentication.

### 5. Start the frontend

In a second shell:

```sh
cd frontend
npm ci
npm run dev
```

Open <http://localhost:5173>.
1. Register a customer at `/register` and sign in at `/login`.
2. Sign in as the administrator from step 2 to open **Admin** and create events.

The Vite server proxies `/api` to `localhost:8080`.

Booking and cancellation emails appear in Mailpit at <http://localhost:8025>.

The session is kept in the tab's `sessionStorage`, so reloading the page keeps you signed in until the token expires. Logging out clears it.

**Stopping:** `docker compose down` stops the services and keeps the database volume.

## Configuration

Every variable is listed in [`.env.example`](.env.example) and mapped in `backend/src/main/resources/application.properties`.

| Variables | Purpose | Default |
|---|---|---|
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | PostgreSQL connection | local Compose values. The sample password is for local use only |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_COMMAND_TIMEOUT`, `REDIS_CONNECT_TIMEOUT` | Redis connection and timeouts | `localhost:6379`, `500ms` |
| `CATALOG_CACHE_TTL` | Catalog cache lifetime | `PT60S` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_AUTH`, `SMTP_STARTTLS`, `SMTP_*_TIMEOUT_MS` | SMTP server | Mailpit on `localhost:1025` |
| `NOTIFICATION_FROM` | Sender address | `no-reply@ticketbooking.local` |
| `NOTIFICATION_WORKER_ENABLED`, `NOTIFICATION_POLL_INTERVAL_MS`, `NOTIFICATION_BATCH_SIZE`, `NOTIFICATION_LEASE`, `NOTIFICATION_MAX_ATTEMPTS`, `NOTIFICATION_RETRY_DELAYS` | Email worker: polling, leases and retries | see `.env.example` (5 attempts; retry delays 1, 5, 15 and 60 minutes) |
| `JWT_SECRET` | HS256 signing key, base64, at least 32 bytes | **none: required** |
| `JWT_ACCESS_TOKEN_LIFETIME` | Token lifetime | `PT60M` |
| `BOOKING_IDEMPOTENCY_EXPIRATION` | How long idempotency keys are kept | `PT24H` |
| `ADMIN_PROVISIONING_ENABLED`, `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | First administrator | provisioning off |

**Frontend:** `VITE_API_BASE_URL` (optional, in `frontend/.env.local`) sets the API origin at build time. It is empty by default, so requests go to the same origin.
- **Recommended deployment:** serve the built frontend and reverse-proxy `/api` from the same origin.
- **Separate origin:** the backend has **no CORS configuration**, so serving the frontend from a different origin would need CORS support added to the backend.

## Deployment

The application is deployed at **[https://eventbook.webs.vc](https://eventbook.webs.vc)**. The owner reports that administrator sign-in works and 15 demonstration events with unique cover images have been created. The AWS setup uses one EC2 instance, Amazon RDS PostgreSQL and Docker Compose; see [docs/deployment.md](docs/deployment.md) for the deployment design, operating steps and evidence boundaries.

- **Containers:** Nginx serves the React build and proxies `/api` from the same origin; the Spring Boot backend, Redis and certbot run alongside it under Docker Compose ([`deploy/compose.prod.yaml`](deploy/compose.prod.yaml)). Only Nginx publishes public ports; the Mailpit web inbox is bound to the instance loopback interface.
- **Images:** built on a workstation for `linux/amd64` and loaded onto the server; nothing is built on the instance.
- **Configuration:** `application-prod.properties` (the `prod` profile) connects to RDS over TLS with `verify-full` and requires every secret from the environment. It also disables Swagger and OpenAPI. Settings come from an untracked `.env.production` on the server ([template](deploy/.env.production.example)).
- **Database:** a least-privilege `eventbook_app` role ([SQL](deploy/rds/eventbook-app-role.sql)); Flyway migrates its own schema at startup.
- **HTTPS:** served at `https://eventbook.webs.vc` (a FreeDNS host name) with a free Let's Encrypt certificate, renewed automatically. No application route is reachable until the certificate is installed.
- **Email:** demonstration booking emails are captured in a private Mailpit inbox on the EC2 instance, not delivered to external mailboxes. SMTP stays on the internal Compose network; the inbox is bound to instance loopback and reached through an SSH tunnel. The production Compose configuration in this branch includes the same Mailpit sandbox settings used for the deployed assessment.
- **Health:** anonymous liveness and readiness probes. Readiness depends only on PostgreSQL, so Redis and SMTP outages do not mark the application unavailable; the overall health still reports them.

## API

| Area | Endpoints |
|---|---|
| Authentication (public) | `POST /api/auth/register`, `POST /api/auth/login` |
| Discovery (signed in) | `GET /api/events`, `GET /api/events/search`, `GET /api/events/{id}` |
| Event management (ADMIN) | `POST /api/events`, `PUT /api/events/{id}`, `POST /api/events/{id}/add-seats`, `DELETE /api/events/{id}` |
| Booking (signed in) | `POST /api/events/{id}/book`, with an optional `Idempotency-Key` header |
| History and cancellation | `GET /api/bookings/me`, `POST /api/bookings/{id}/cancel` (owner only) |
| Health (public) | `GET /actuator/health` |

Errors use ProblemDetail (`application/problem+json`). Request fields, validation rules and status codes are in [docs/api.md](docs/api.md).

**Swagger and OpenAPI:**
- **Locations:** springdoc serves the OpenAPI document at `/v3/api-docs` and Swagger UI at `/swagger-ui/index.html`.
- **Access:** both require a bearer token, so Swagger UI **cannot be opened anonymously in a browser**. Fetch the document with a token as shown in [docs/api.md](docs/api.md#openapi-document-and-swagger-ui).

## Testing

Run each command from the repository root:

```sh
cd backend && ./mvnw verify                   # 99 tests + JaCoCo report (Docker must be running)
cd frontend && npm ci && npm run lint && npm test && npm run build
cd frontend && npm run test:coverage          # 224 tests + V8 coverage report
```

| | Tests | Lines | Branches | Statements / instructions | Functions / methods |
|---|---|---|---|---|---|
| Backend (JaCoCo) | 99 | 96.0% | 81.3% | 96.5% | 97.3% |
| Frontend (Vitest V8) | 224 | 98.07% | 92.90% | 96.42% | 95.73% |

The backend tests run the full application against real PostgreSQL and Redis containers, including concurrency tests for overselling, cancellation, idempotency and outbox claims. Coverage is reported, not enforced.

Reports are written to `backend/target/site/jacoco/index.html` and `frontend/coverage/index.html`.

[docs/test-report.md](docs/test-report.md) records the tested commit, commands, results, end-to-end, accessibility and responsive checks, and known gaps.

## Engineering decisions and trade-offs

- **Modular monolith instead of services:** a booking, its seat change, its idempotency record and its email row commit in one transaction. The cost is that all modules deploy and scale together.
- **Pessimistic row lock on the event:** simple and correct under heavy contention for one event. The cost is that bookings for the same event wait in line; this has not been load-tested.
- **Idempotency keys stored in PostgreSQL:** a retried booking cannot double-book, even across restarts. Expired keys are cleaned up only when the same key is reused.
- **Transactional outbox and polling worker:** a failing SMTP server cannot fail or roll back bookings, and no message broker is needed. The costs are delivery delayed by up to one poll interval, at-least-once delivery (duplicates are possible), and no tool to replay failed emails.
- **Redis catalog cache:** uses generation keys and a short TTL, and falls back to the database. A failed invalidation can show a page up to 60 seconds old. Booking always checks live inventory.
- **Fixed Indian Standard Time:** the server stores and the API exchanges UTC ISO-8601 instants. The web app shows every date and time in IST (`Asia/Kolkata`, for example `25 Dec 2026, 6:00 PM IST`), reads admin start times as IST, and searches dates as IST calendar days through the optional `timeZone` parameter. Emails show IST too. The zone is fixed, so output does not depend on the browser or server zone; there are no per-user time zones.
- **Theme as CSS tokens:** the dark theme is one block of semantic colour tokens and overrides keyed on `data-theme="dark"`, so the light styles stay unchanged and no styling library was added. An inline script in `index.html` applies the saved theme before the bundle loads to avoid a light flash. The trade-off is that new components need a matching dark rule.
- **Bundled cover photographs:** ten WebP photographs from Wikimedia Commons (about 1 MB in total) ship with the frontend rather than being fetched from a third party at runtime. Their sources, authors and licences are in [frontend/src/assets/covers/ATTRIBUTION.md](frontend/src/assets/covers/ATTRIBUTION.md) and on the public `/credits` page, whose data a test keeps in step with that file.
- **Stateless JWT:** no server-side sessions. There are no refresh tokens or revocation, so a token stays valid until it expires.
- **Token in `sessionStorage`:** a reload keeps the user signed in. Only the token is stored; role and expiry are read from its claims on every load, so a reload never extends the session, and an expired or malformed token is discarded. The cost is that any script running on the page can read the token, so a cross-site scripting flaw could steal it until it expires. React escapes rendered text and the app does not inject raw HTML, and the production Nginx sends a Content-Security-Policy that allows only same-origin scripts plus the hashed inline theme script. The local Vite server sends no policy. An HttpOnly cookie would avoid this exposure, but it needs CSRF protection and backend changes, which are out of scope. Storage is per tab and is normally cleared when the tab closes, but a browser that restores sessions can bring it back, so closing a tab is not a guaranteed logout. Use **Log out** on shared computers.

## Known limitations

- **Admin listing:** the admin page lists only upcoming, non-deleted events, so started, past and deleted events cannot be managed from the UI.
- **Security gaps:**
  - login rate limiting exists only in the production Nginx configuration (10 requests per minute per client address), not in the application
  - registration reveals whether an email address already has an account (`409`)
  - no password reset or email verification
- **Validation messages:** server validation errors are generic. Field-level messages come from client-side checks.
- **No live updates between sessions:** another open session sees changes on its next refetch.
- **Housekeeping:** expired idempotency records are not cleaned up on a schedule. Failed emails stay `FAILED`, with no replay tool.
- **Health endpoint:** the overall status includes Redis and mail health, so a Redis or SMTP outage reports `DOWN` while bookings still work. Container health checks use the readiness probe, which depends only on PostgreSQL.
- **Swagger UI:** requires authentication, and is disabled in the production profile.
- **Accessibility:** dialogs keep focus inside them, but no screen reader was tested and the page behind a dialog is not made inert. See the [test report](docs/test-report.md#accessibility-and-responsive-checks).
- **Deployment evidence:** the owner reports the site is live and administrator sign-in works. The earlier local production-like tests are recorded in [docs/deployment.md](docs/deployment.md#validation); this documentation update did not access AWS or repeat deployment checks. No scale load test was performed.

## My AI Usage

AI tools did most of the planning, implementation and testing work in this repository. Nimesh directed and approved that work. This section answers the assessment's three questions: which AI tools were used (Tools and their roles), how each was used (Concrete examples and How the work was run), and how AI affected the workflow (Lessons learned and My Reflection on AI-Assisted Development). It also covers how AI output was checked and where the process went wrong.

### Tools and their roles

| Tool | Role |
|---|---|
| **ChatGPT** | Requirements analysis and initial planning: working through the assessment brief, outlining the architecture, breaking the work into phases, and drafting handover instructions for Codex. |
| **OpenAI Codex** | Refined the plan, then implemented the foundation and the features up to and including the catalog and booking UI: authentication, event management, discovery, booking and concurrency, idempotency, history and cancellation, catalog cache, email delivery, UI authentication, UI catalog and booking (pull requests #1–#10). It also implemented the booking history and cancellation UI commits audited in Phase 12A. Commits carry `Co-authored-by: Codex <codex@openai.com>`. |
| **Claude Code (Claude Opus 5.5)** | Phase 12 onward: the Phase 12A TDD audit and corrective cycles, Phase 12B admin UI, Phase 12C landing page and end-to-end checkpoint, Phase 13 quality work and documentation, and Phase 14 AWS deployment and Mailpit sandbox preparation. Commits carry `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. |

Up to commit `035684f`, 86 of the 125 non-merge commits carry the Codex trailer and 38 the Claude trailer. The remaining one, the initial commit `a6ebda9` ("initialize Spring Boot backend"), has no AI trailer because Nimesh created it manually: Nimesh generated the Spring Boot project with Spring Initializr, organised the `backend/` directory, and committed it. The technology and configuration choices behind it came out of earlier AI-assisted planning discussions, but no AI tool generated or committed this commit's content.

### Concrete examples

- **ChatGPT, planning.** Nimesh worked through the assessment brief with ChatGPT and compared public ticketing projects as references (see "Reference research" below). Together they produced a gap analysis and a phased plan, then a handover for Codex.
- **Codex, reviewing the plan.** Codex reviewed the shared ChatGPT conversation and refined the plan before any code was written.
- **Codex, implementation with tests first.** Codex wrote failing tests, then the implementation, phase by phase. Three of those tests:
  - `competingBookingsNeverOversellAndPersistExactlyOneWinner` (`404d51d`): many concurrent bookings against real PostgreSQL never oversell
  - `concurrentIdenticalRequestsReturnOneBookingAndOneOutboxRecord` (`df3a449`): concurrent retries with one idempotency key create exactly one booking
  - `concurrentWorkersClaimOneRecordAndStaleTokenCannotCompleteRecoveredClaim` (`6674bad`): the email worker's claim and lease protocol holds

  The RED and GREEN runs are in [docs/evidence/phases-01-11](docs/evidence/phases-01-11).
- **Claude Code, auditing Codex's work.** Claude Code audited the Phase 12A Codex commits against the history, and replayed their RED and GREEN states in throwaway copies. That audit found the missing RED evidence and the untested behaviour disclosed below.
- **Claude Code, fixing defects with TDD.** Claude Code fixed the defects it found through TDD cycles. For example, dialog focus containment (`b14db43` RED, `97ab9a8` GREEN) and the public health endpoint (`e67d1de` RED, `c5c0a78` GREEN).
- **Claude Code, debugging.** Claude Code traced the intermittent Phase 12B test to a timing race and fixed it in `fb26dd2`.
- **Claude Code, documentation.** Claude Code wrote the architecture document, the API reference and the test report. It also captured the screenshots with a scripted headless-Chrome run against the running application.

### How the work was run

- **Planning:** requirements were turned into phases, each with acceptance criteria, before any code was written. Each phase ran on its own branch and ended in a pull request.
- **Reference research:** during planning, the ChatGPT conversation compared several public open-source ticketing projects (QuickTix, a "Ticket Booking Platform" and EventHub) as product and architecture references, and a separate Codex session did a read-only review of QuickTix. The records show that the plan was to start a fresh repository and build this solution feature by feature with TDD.
  - **Similarity check (2026-12-12), QuickTix only:** of this backend's 769 distinct non-trivial source lines, 10 also appear in QuickTix's main Java sources. All 10 are standard Spring idioms, such as a `BCryptPasswordEncoder` bean or `csrf(AbstractHttpConfigurer::disable)`. QuickTix has no TypeScript frontend to compare.
  - **Limits:** this lowers the risk of copied code but does not prove there is none. The other referenced projects were not compared, and a line comparison would miss paraphrased code.
- **Red-Green-Refactor:**
  - The agreed process was a RED commit containing only failing tests, then a GREEN commit containing only production code, then refactoring with the suite green.
  - Exit codes of the test commands were checked, and RED and GREEN runs were saved as logs in [docs/evidence](docs/evidence).
  - Tests that passed immediately were labelled regression coverage, not RED.
- **Testing and debugging:** the AI tools wrote both tests and implementation. Concurrency behaviour was tested against real PostgreSQL rather than mocks. Failures were investigated from logs and reruns, not assumed away. An example is the intermittent Phase 12B test described below.
- **Review:** each phase ended with a written report. Claude Code also audited earlier Codex work against the commit history and the saved logs, rather than trusting the earlier reports.

### Human oversight

Nimesh:
- reviewed and approved the architectural decisions, database design, business rules, implementation phases, frontend design and engineering trade-offs
- enforced the TDD requirements and approved each phase before the next began
- reviewed implementation reports
- managed the GitHub pull requests, verified CI results and authorised every merge

Standing rules included:
- stop and report before changing production code when a defect is found
- never amend commits or rewrite history
- never expose credentials
- keep complete AI records

Nimesh performed every manual step that involved credentials, such as signing in to the local admin account for the Phase 13A browser check. Nimesh also created the initial commit and corrected the commit attribution history manually (see below).

### AI mistakes and how they were caught

- **Wrong commit identity (Codex).** Early foundation commits were attributed to `AI@users.noreply.github.com`, which belonged to an unrelated GitHub user. Nimesh found this and rewrote the foundation history manually before migrating the repository. The details and original commit IDs are in [prompts/README.md](prompts/README.md#attribution-correction).
- **Code before tests (Codex, Phase 10).** Commit `70827bd` implemented login behaviour before dedicated login tests were written in `15c2931`.
  - The earlier registration RED cycle did not establish RED evidence for login, so this departed from the agreed test-first process.
  - The follow-up tests for login validation, malformed and expired tokens, and API network failures passed against the existing code before any production change. They are therefore regression coverage, not retroactive RED cycles.
  - The original AI conversation records and commit history are preserved, and neither is rewritten to suggest a different order.
- **Missing RED evidence and untested behaviour (Codex, Phase 12A).** Found by Claude Code's audit.
  - No original RED execution evidence was saved for the six Codex commits (`a5cdbfb` to `3523544`), so their RED runs cannot be verified.
  - The history test correction `686f219` was written after the history implementation and committed before its GREEN commit.
  - Two cancellation behaviours in `3523544` and two presentational details in `27a2f76` shipped without tests.
  - A retrospective replay, regression coverage and two corrective TDD cycles followed. They do not change the historical record. See [docs/phase-12a-tdd-audit.md](docs/phase-12a-tdd-audit.md).
- **An overstated test result (Claude Code, Phase 12B).** Commit `93d8efc` claims a 120/120 full-suite run, but that run had 119/120. An intermittently failing test went unnoticed because the command chain did not catch its failure.
  - The test was fixed in `fb26dd2`, a test-only synchronisation fix rather than a RED cycle, and verified over repeated runs.
  - Since then, exit codes are checked directly and every run has its own log. See [docs/phase-12b-admin-ui.md](docs/phase-12b-admin-ui.md).
- **Smaller slips (Claude Code, Phase 13A).** Both were fixed forward, without amending history, and are recorded in [docs/evidence/phase-13a](docs/evidence/phase-13a/README.md).
  - A probe script cut off a response before parsing it; the log is kept, and a corrected run follows it.
  - Coverage reports were first committed under a folder name ignored by Git.
- **Stale documentation.** The previous README described `GET /actuator/health` as requiring authentication. Phase 13A made it public through a TDD cycle (`e67d1de` RED, `c5c0a78` GREEN), and the documentation now matches.

The Phase 12 checkpoint ([docs/phase-12-checkpoint.md](docs/phase-12-checkpoint.md)) records the end-to-end workflow, regression results, and the limitations carried into Phase 13. Raw logs are in [docs/evidence](docs/evidence).

### Lessons learned

These are observations from the record above:
- **Saved logs are evidence; a test-first sequence that wasn't recorded can't be proven later.** Phase 12A's missing logs could only be replayed retrospectively, not verified.
- **Check exit codes directly.** A chained command reported success over a failing run.
- **An independent audit by a second tool found problems the implementing tool's own reports missed.**
- **Keep AI tools away from credentials.** Signing in was left to the human.

### My Reflection on AI-Assisted Development

Using AI throughout this project reinforced my belief that the effectiveness of AI-assisted development depends heavily on the developer's own technical understanding.

When a developer does not sufficiently understand the system they are building, it becomes easy to accept AI's recommendations without critically evaluating them. This can gradually replace independent thinking with dependence on the tool.

I believe a developer should first educate themselves, understand the problem, form their own technical opinions, and establish clear engineering principles. They should remain firm on essential requirements while being open to collaboration, alternative perspectives and constructive feedback from AI.

Throughout this project, AI helped accelerate planning, implementation, testing and debugging. However, there were also instances where its output required correction, particularly regarding TDD discipline, test reporting and Git attribution. These experiences highlighted the importance of verification and human oversight.

For me, AI should be a collaborator that strengthens my engineering capabilities, not a substitute for my technical judgment. The responsibility for understanding the system, making decisions and ensuring the quality of the final product ultimately remains mine.

### Conversation records

[prompts/](prompts/README.md) contains native JSONL exports of the assessment-related Codex and Claude Code sessions, with permitted redactions and recorded export cutoffs. It also contains the owner-verified [231-message ChatGPT Planning Discussion](prompts/chatgpt/eventbook-chatgpt-history.md). That ChatGPT record was extracted by scrolling the live conversation with a Chrome DevTools script, then sanitized in a separate Codex session; it is browser-derived Markdown rather than a native ChatGPT export. The supplied file was copied unchanged. Original private records and backups remain preserved. See the [export method and verification notes](prompts/README.md#included-exports-and-verification).

**Attribution:**
- Claude-assisted commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, after two empty lines.
- Codex-assisted commits keep `Co-authored-by: Codex <codex@openai.com>`.
- **Exceptions, found in the Phase 13C audit and left in place to avoid rewriting history:**
  - Three Codex commits (`782db0b`, `c7f2fe3`, `11b1337`) have one empty line before the trailer instead of two.
  - The foundation merge `d594f3d` carries the Codex trailer. The other merge commits are GitHub pull-request merges with no AI trailer.
  - The initial commit `a6ebda9` has no trailer because it was created manually (see above).
