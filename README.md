# Event Ticket Booking System

Event Ticket Booking System for the Incubyte TDD Kata. The backend currently supports authentication, event management and discovery, booking, idempotency, history, and cancellation. Features are added on feature branches using Red-Green-Refactor.

## Local setup

Requirements: Java 21, Docker with Compose, and Node.js 22 with npm.

```sh
cp .env.example .env
# Set JWT_SECRET in .env to the output of: openssl rand -base64 32
docker compose up -d --wait
```

PostgreSQL is available on `localhost:5432`, Redis on `localhost:6379`, and Mailpit's SMTP server on `localhost:1025`. Open Mailpit at <http://localhost:8025> to inspect local email. The services are bound to the local machine. If port 5432 is already in use, set `DB_PORT` to a free port (for example `55432`) in `.env` before starting Compose; the backend will use the same value when you load `.env`.

In a shell where you start the backend, load the local environment values and run Maven:

```sh
set -a
. ./.env
set +a
cd backend
./mvnw spring-boot:run
```

In a second shell, start the frontend:

```sh
cd frontend
npm ci
npm run dev
```

The Vite development URL is printed by the command (normally <http://localhost:5173>). Open `/register` to create a USER account, then sign in at `/login`. The Vite development server proxies `/api` to the backend at `http://localhost:8080`. For a same-origin production deployment, reverse-proxy `/api` to the backend; alternatively set `VITE_API_BASE_URL` in `frontend/.env.local` before building, and configure the backend's CORS policy for that origin.

## Frontend authentication

EventBook provides responsive registration and login pages, a protected application shell, member navigation, and an ADMIN-only route boundary. Registration sends `name`, `email`, and `password` to `POST /api/auth/register` and then directs the user to login. Login sends `email` and `password` to `POST /api/auth/login`. The frontend reads `accessToken`, `tokenType`, and `expiresIn`; it uses the signed token's `sub`, `role`, and `exp` claims for the UI. The backend remains authoritative for access control.

The JWT stays in application memory. Logging out, receiving a 401 from an authenticated API request, or reaching token expiration clears the session and TanStack Query cache. Reloading the page requires a new login. Discover, My Bookings and the ADMIN-only `/admin` page are described below; a USER who opens `/admin` is redirected to `/app`.

## Event management UI

Administrators land on `/admin`, which lists upcoming events and lets them create events, edit details and prices (inventory is never sent with an edit), add seats, and delete events after confirmation. Booking-related conflicts from the backend are shown and the event is kept. Every successful change refreshes the catalog, search, details and admin views. The page uses `GET /api/events`, so it only shows upcoming, non-deleted events: started, past and deleted events cannot be managed from the UI. See [docs/phase-12b-admin-ui.md](docs/phase-12b-admin-ui.md).

## Event management API

All event mutations require an `ADMIN` bearer token. `POST /api/events` creates an event and returns `201`. `PUT /api/events/{id}` updates event details and returns `200`. `POST /api/events/{id}/add-seats` accepts `{ "seats": 50 }` and returns `200`. `DELETE /api/events/{id}` soft-deletes the event and returns `204`. Invalid requests return `400`, duplicate event codes return `409`, and missing or deleted events return `404`; errors use ProblemDetail. Unauthenticated requests return `401` and a `USER` token receives `403`.

Creation requires `eventCode`, `name`, `venue`, `category`, future `startsAt` (ISO-8601 timestamp with offset), nonnegative `ticketPrice` with at most two decimal places, and positive `totalCapacity`. `coverImageUrl` is optional. Currency is fixed to INR and available seats initially equal total capacity. PUT accepts event details but rejects inventory fields; capacity changes use `add-seats`. Event codes are normalized to uppercase and remain unique after soft deletion. Events with confirmed bookings cannot be deleted or have their start time or venue changed; other valid metadata and price changes remain available.

## Event discovery API

`GET /api/events` lists upcoming events. `GET /api/events/search` lists upcoming events with optional, combinable `name` and `venue` case-insensitive partial matches, `category` case-insensitive exact match, `dateFrom` and `dateTo` (`YYYY-MM-DD` UTC dates), and `priceMin` and `priceMax` (INR). Date and price boundaries are inclusive. Started, past, and soft-deleted events are excluded; sold-out upcoming events remain visible. `GET /api/events/{id}` returns details for an event, including a started event, or `404` if the event is missing or soft-deleted. All three routes require a USER or ADMIN bearer token.

List and search accept zero-based `page` (default `0`), `size` (default `20`, maximum `100`), `sortBy` (`startsAt`, `ticketPrice`, or `name`; default `startsAt`), and `direction` (`asc` or `desc`; default `asc`). Event ID breaks sorting ties in ascending order. Responses contain `content`, `page`, `size`, `totalElements`, `totalPages`, `hasNext`, and `hasPrevious`. Invalid ranges, dates, prices, paging, or sorting return `400` ProblemDetail. Filtering and pagination run in PostgreSQL.

`GET /api/events` uses Redis cache-aside for response pages. Pagination and sort options have separate keys in the `event-ticket-booking:catalog:v1` namespace. The TTL is `CATALOG_CACHE_TTL` (default `PT60S`), shortened to the next upcoming event start so started events expire from the listing. Event creation, update, deletion, seat addition, booking and cancellation advance the catalog generation after their database transaction commits; rolled-back changes and idempotency replays do not. An in-flight miss can only populate its original generation. Search and event details always query PostgreSQL. If Redis is unavailable, catalog reads use PostgreSQL and bookings remain authoritative there. A failed generation advance can leave previously cached pages stale until their remaining TTL or the next event start, whichever comes first. `REDIS_COMMAND_TIMEOUT` and `REDIS_CONNECT_TIMEOUT` default to `500ms` to bound cache delays.

## Booking API

`POST /api/events/{id}/book` requires a USER or ADMIN bearer token and a JSON body such as `{ "tickets": 2 }`. Tickets must be a positive JSON integer. The server takes the booking owner from the token, the unit price from the persisted event, and calculates the total in INR. Success returns `201` with the confirmed booking ID, owner ID, event ID, quantity, unit and total prices, status, and timestamp. Repeated bookings by one user are allowed. Invalid quantities return `400`; missing or deleted events return `404`; started events and insufficient seats return `409`; missing authentication returns `401`. Errors use ProblemDetail.

Pass an optional `Idempotency-Key` header to make a booking request safe to retry. The key must be nonblank and at most 128 characters. A successful first request returns `201`. A retry by the same user with the same key, event ID, and ticket quantity returns the original `201` response body without another booking, seat deduction, or outbox row. Reusing an active key for a different event or quantity returns `409` ProblemDetail. Keys are scoped to the authenticated user; omitting the header preserves ordinary repeat-booking behavior. Failed attempts do not consume keys.

Keys expire after 24 hours by default. Set `BOOKING_IDEMPOTENCY_EXPIRATION` to a positive ISO-8601 duration, such as `PT12H`, to change this period. After expiry, the key can be used for a new booking. The original response is stored in PostgreSQL and replayed as it was returned, even if event metadata or price changes. Booking, seat deduction, the `BOOKING_CONFIRMED` outbox row, and the idempotency record commit in one transaction. Requests with the same user and key are serialized by a PostgreSQL transaction advisory lock acquired before the event row lock. Expired records are replaced on reuse; a separate cleanup process for untouched expired records is not yet implemented.

## Booking history and cancellation API

`GET /api/bookings/me` requires a bearer token and returns a JSON array of the authenticated user's confirmed and cancelled bookings. Each item includes the booking ID, current event details (including soft-deleted events), ticket quantity, original unit and total prices, currency, status, booking time, and optional cancellation time. Results are ordered by booking time descending, then booking ID descending. An owner with no bookings receives `[]`. Event details are loaded in a batch to avoid per-booking queries.

`POST /api/bookings/{id}/cancel` requires the booking owner's bearer token, including when the caller has the `ADMIN` role. It returns `200` with the updated booking details and restores the originally booked number of seats. Cancellation is allowed only before the event starts. Missing authentication returns `401`; a different owner receives `403`; a missing booking returns `404`; an already cancelled booking or one whose event has started returns `409`. Errors use ProblemDetail.

Cancellation acquires the event row lock before the booking row lock. Seat restoration, booking status and timestamp, and a `BOOKING_CANCELLED` notification outbox record commit atomically. Concurrent cancellation requests restore seats once. Cancellation does not change a previously stored idempotent booking response, so replaying a successful booking key still returns its original confirmation.

## Email notification delivery

Successful bookings and cancellations store `BOOKING_CONFIRMED` and `BOOKING_CANCELLED` outbox records in their database transactions. The records include recipient, event, quantity and price snapshots. A scheduled worker claims one eligible record at a time in PostgreSQL with `FOR UPDATE SKIP LOCKED`, a unique claim token and a processing lease, then sends a plain-text email through Spring Mail outside the claim transaction. Completion and retry updates require the current claim token. Expired leases can be reclaimed by another worker. Existing records with older payloads use the booking, user and event rows for missing recipient and event fields.

The first delivery attempt is immediate. By default, the worker makes at most five attempts, waiting 1, 5, 15 and 60 minutes between failures. Retry state survives restarts; exhausted records become `FAILED` and are not retried automatically. `SENT` records are not processed again during normal operation. Delivery is **at least once**: if SMTP accepts a message and the worker crashes before recording `SENT`, lease recovery can send a duplicate. Booking and cancellation responses do not wait for SMTP and are unaffected by mail failures.

For local testing, start Compose and the backend as described above, then book or cancel an event and view the messages at <http://localhost:8025>. Set `NOTIFICATION_WORKER_ENABLED=false` to pause delivery. `NOTIFICATION_POLL_INTERVAL_MS`, `NOTIFICATION_BATCH_SIZE`, `NOTIFICATION_LEASE`, `NOTIFICATION_MAX_ATTEMPTS`, and `NOTIFICATION_RETRY_DELAYS` configure polling and retries. The default lease is five minutes; startup rejects a lease that is too short for the configured bounded SMTP connect, read and write timeouts. Set `NOTIFICATION_FROM` to an address accepted by your SMTP provider. Tests disable background polling and invoke workers explicitly against a local test SMTP server.

## Verification

```sh
cd backend && ./mvnw verify
cd ../frontend && npm ci && npm run lint && npm test && npm run build
```

JaCoCo writes backend coverage to `backend/target/site/jacoco/index.html` after `verify`. The backend integration test uses Testcontainers, so Docker must be running. Stop local services with `docker compose down` from the repository root; this retains the PostgreSQL volume.

## Configuration

The backend reads database, Redis, and SMTP settings from the environment variables in `.env.example`; `application.properties` provides matching local defaults. Do not use the sample database password outside local development. Mailpit is for local email inspection only. The frontend uses one typed API client for authentication, events and bookings.

Set `JWT_SECRET` to a fresh base64-encoded 32-byte value before starting the backend (for example, generate one with `openssl rand -base64 32`). `JWT_ACCESS_TOKEN_LIFETIME` accepts an ISO-8601 duration such as `PT30M` and defaults to 30 minutes. `BOOKING_IDEMPOTENCY_EXPIRATION` accepts a positive ISO-8601 duration and defaults to 24 hours.

To provision the first administrator, set `ADMIN_PROVISIONING_ENABLED=true` and provide `ADMIN_NAME`, `ADMIN_EMAIL`, and a strong `ADMIN_PASSWORD` in the environment before starting the backend. Provisioning creates the admin once and does not change an existing account or reset its password on later starts. Keep these values out of Git and disable provisioning after bootstrap.

## My AI Usage

The required detailed section and original session records will be added as part of delivery documentation, based on actual work performed. Every AI-assisted commit must carry the required co-author trailer.

Phase 10 TDD disclosure: commit `70827bd` implemented login behavior before dedicated login tests were written in `15c2931`. The earlier registration RED cycle did not establish RED evidence for login. This deviated from the agreed test-first process. The follow-up tests for login validation, malformed and expired login tokens, and API network failures passed against the existing implementation before any production change, so they are regression coverage rather than retroactive RED cycles. Original AI conversation records and commit history are preserved; neither is reconstructed to imply a different sequence.

Phase 12A TDD disclosure: no original RED execution evidence was saved for the six Codex commits (`a5cdbfb` to `3523544`), so their RED runs are unverified. The history test correction `686f219` was written after the history implementation and committed before its GREEN commit. Two cancellation behaviors in `3523544` and two presentational details in `27a2f76` shipped without tests. A retrospective replay, regression coverage, and two corrective TDD cycles followed; they do not change the historical record. See [docs/phase-12a-tdd-audit.md](docs/phase-12a-tdd-audit.md).

Phase 12B disclosure: commit `93d8efc` claims a 120/120 full-suite run, but that run had 119/120 because of an intermittently failing test that its command chain did not catch. The test was corrected in `fb26dd2` (a test-only synchronization fix, not a RED cycle) and verified over repeated runs. See [docs/phase-12b-admin-ui.md](docs/phase-12b-admin-ui.md).

Phase 12 checkpoint: the end-to-end workflow, final regression results, remaining limitations and items carried to Phase 13 are in [docs/phase-12-checkpoint.md](docs/phase-12-checkpoint.md). Raw Phase 12 execution logs are kept in [docs/evidence/phase-12](docs/evidence/phase-12).

Claude-assisted commits use `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` after two empty lines; Codex-assisted commits keep `Co-authored-by: Codex <codex@openai.com>`.

Open finding for Phase 13: `GET /actuator/health` requires authentication (returns `401`), unlike the foundation verification. It is recorded, not yet investigated.
