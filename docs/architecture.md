# EventBook architecture

EventBook is a React single-page application backed by a Spring Boot modular monolith. PostgreSQL is the single source of truth. Redis caches the upcoming-events catalog, and an SMTP server delivers booking emails from a transactional outbox. This document describes how the pieces fit together, why each decision was made, and what it costs.

The system was built for an assessment and has been verified locally and in CI. A production setup for a single AWS EC2 instance is described in [deployment.md](deployment.md); it has been validated locally but not yet deployed or load-tested. The design choices below aim at correctness under concurrency, not at a particular scale.

## System overview

```mermaid
flowchart LR
    subgraph Browser
        SPA["React SPA<br/>(Vite, TypeScript, Tailwind,<br/>TanStack Query)"]
    end

    subgraph Backend["Spring Boot modular monolith (Java 21)"]
        SEC["Security<br/>JWT resource server,<br/>role checks"]
        AUTH["auth<br/>register, login,<br/>admin provisioning"]
        EVT["event<br/>management, discovery,<br/>catalog cache"]
        BKG["booking<br/>booking, idempotency,<br/>history, cancellation"]
        NTF["notification<br/>outbox writer,<br/>scheduled delivery worker"]
    end

    PG[("PostgreSQL<br/>Flyway migrations V1–V6")]
    RD[("Redis<br/>catalog pages")]
    SMTP["SMTP server<br/>(Mailpit locally)"]

    SPA -- "/api/* with Bearer JWT" --> SEC
    SEC --> AUTH & EVT & BKG
    BKG -- "lock event row, reserve or restore seats" --> EVT
    BKG -- "outbox row in the same transaction" --> NTF
    AUTH & EVT & BKG & NTF --> PG
    EVT -- "cache-aside, generation keys" --> RD
    NTF -- "claim with SKIP LOCKED, send" --> SMTP
```

## Frontend

The frontend is a React 19 and TypeScript single-page application built with Vite and styled with Tailwind CSS and a small custom stylesheet.
- **Routing:** React Router handles navigation. Customer pages are `/app`, `/events`, `/events/:id` and `/bookings`; the admin page is `/admin`, behind an ADMIN-only route guard.
- **Data:** TanStack Query handles server state and invalidates the catalog, search, detail, history and admin queries after every successful change.
- **API client:** one typed client sends requests and turns ProblemDetail errors into readable messages.
- **Session:** the access token is kept in memory and in the tab's `sessionStorage`, so a reload restores it. On restore, the role and expiry are decoded from the token's own claims, so a reload never extends the session; an expired or malformed token is discarded. Logout, a 401 response or token expiry clears the session, the stored token and the query cache. If storage is unavailable, the session lasts only until a reload. Storing the token where scripts can read it is a trade-off; see the README's design decisions.
  - *Trade-off:* the token never touches persistent browser storage, but users must sign in again after a reload.
- **Booking dialogs:** booking, cancellation and deletion use accessible modal dialogs. Focus is kept inside them by a shared `useModalFocus` hook, and they guard against duplicate submission while a request is pending.

The backend is always authoritative. The UI disables actions it knows will fail, such as booking a sold-out or started event, but the server enforces every rule again.

## Backend: a modular monolith

The backend is one deployable Spring Boot application, organised by feature package: `auth`, `event`, `booking`, `notification` and `security`. Most classes are package-private.
- **Cross-module calls:** go through narrow interfaces. For example, `booking` reserves and restores seats only through `EventBookingOperations`, and `event` asks whether confirmed bookings exist through `ConfirmedBookingLookup`.
- **Why one deployable:** one database transaction can cover a booking, its seat change, its idempotency record and its email outbox row. With separate services that guarantee would need distributed coordination.
- **Trade-off:** all modules scale and deploy together. The package boundaries keep a later split possible, but nothing has been extracted or tested as a separate service.

## PostgreSQL and Flyway

PostgreSQL holds users, events, bookings, idempotency records and the notification outbox. Flyway migrations `V1`–`V6` in `backend/src/main/resources/db/migration` create the schema. Hibernate runs with `ddl-auto=validate`, so the application refuses to start if the entities and the migrated schema disagree.

The database enforces invariants itself:
- **Check constraints:**
  - price at least 0, currency `INR`
  - capacity above 0, available seats between 0 and capacity
  - ticket quantity above 0
  - booking status `CONFIRMED` or `CANCELLED`
- **Uniqueness:** a unique index on the lower-cased event code, and on the normalised email address.
- **References:** foreign keys from bookings to users and events.
- **Outbox:** one record per booking and notification type.

Event search and pagination run as SQL queries, and a partial index supports the upcoming-events listing.

## Concurrency: pessimistic locking and transactions

Every change to seat inventory happens inside a transaction that first takes a `PESSIMISTIC_WRITE` (`SELECT … FOR UPDATE`) lock on the event row.
- **Booking:** checks that the event exists and has not started and that enough seats remain, then deducts seats and writes the booking and its outbox row.
- **Cancellation:** locks the event row before the booking row, so it and booking always take locks in the same order and cannot deadlock each other. It then checks owner, status and start time, restores seats, and writes the cancellation outbox row.
- **Admin changes:** seat additions, deletion, and start time or venue changes all lock the event too.
  - Deletion and start-time or venue changes are refused while confirmed bookings exist.

**Why pessimistic locking:** contention on a single event is the normal case when an event goes on sale. A row lock serialises writers simply and correctly. Optimistic locking would push retry logic onto every caller.

**Trade-off:** concurrent bookings for the same event queue behind one another. This hasn't been load-tested.

Tests against real PostgreSQL cover the main concurrency cases:
- competing bookings never oversell
- bookings racing date or venue changes
- concurrent cancellations restore seats exactly once
- concurrent seat additions lose no updates
- an outbox failure rolls back the whole booking or cancellation

## Booking idempotency

A client may send an `Idempotency-Key` header with a booking.
- **Scope:** keys belong to the authenticated user.
- **Serialisation:** requests with the same user and key are serialised by a PostgreSQL transaction-level advisory lock, taken before the event row lock.
- **Atomicity:** the first successful response is stored in the same transaction as the booking.
- **Replay:** a retry with the same key, event and quantity returns the original `201` body without booking again.
- **Conflict:** reusing the key for a different event or quantity returns `409`.
- **Expiry:** keys expire after 24 hours by default, and failed attempts do not use up a key.

**Why:** a network failure after the server commits leaves the client unsure whether it booked. The frontend sends a new key for each new booking and reuses the same key when the user retries an uncertain request.

**Trade-off:** an expired record is deleted only when the same user reuses its key. There is no scheduled cleanup yet, so untouched expired rows accumulate. An `expires_at` index exists to support a future cleanup job.

## Redis catalog cache

`GET /api/events` (the upcoming catalog) uses cache-aside in Redis.
- **Keys:** each page, size and sort combination is cached under the current catalog generation.
- **Invalidation:** each event change, booking and cancellation advances the generation after its transaction commits, by registering a commit callback with Spring's transaction synchronisation. Rolled-back changes and idempotent replays do not invalidate.
- **Expiry:** entries expire after `CATALOG_CACHE_TTL` (default 60 seconds), or earlier at the next event start, so started events leave the listing.
- **Uncached reads:** search and event details always read PostgreSQL.

**Why:** the catalog is the most frequently read and least frequently changed data. Generation keys avoid scanning and deleting individual entries.

**Trade-offs:**
- If Redis is unavailable, reads fall back to PostgreSQL. Commands time out after 500 ms by default, and bookings are unaffected.
- A failed generation advance can leave a cached page stale until it expires (60 seconds at most by default).
- Inventory shown in a cached page can be up to that age; the booking endpoint always checks live inventory under lock.

## Authentication and role-based authorisation

- **Registration:** always creates a `USER`. A `role` field in the request is ignored.
- **Passwords:** hashed with BCrypt and limited to 8–72 characters and 72 UTF-8 bytes (BCrypt's input limit).
- **Login:** returns an HS256-signed JWT whose claims are `sub` (user ID), `role`, `iat` and `exp`. Lifetime is 60 minutes by default and configurable with `JWT_ACCESS_TOKEN_LIFETIME`.
  - Unknown emails and wrong passwords produce the same response, and a dummy hash keeps their timing similar.
- **Signing secret:** `JWT_SECRET`, which must decode to at least 32 bytes. There is no default, so the backend refuses to start without it.
- **Request checks:** Spring Security's OAuth2 resource server validates every request: tokens with a wrong key, `alg=none`, or no expiry are rejected. Rules are matched by HTTP method and path.
  - **Public:** registration, login, and `GET /actuator/health`.
  - **ADMIN only:** event creation, update, deletion and seat additions.
  - **Any authenticated user:** everything else, including discovery, booking, history and cancellation.
- **Ownership:** checked in the service layer. Only the owner can cancel a booking, even an administrator.
- **Errors:** security errors use ProblemDetail: `401` when unauthenticated, `403` when forbidden.

**Administrator provisioning:** the first administrator is created from configuration at startup (`ADMIN_PROVISIONING_ENABLED` and the related variables), never through public registration.
- It runs once: it does not change an existing account or reset a password.
- It refuses if the configured email already belongs to a regular user.

**Trade-offs:**
- There are no refresh tokens and no server-side revocation. A token stays valid until it expires.
- Login has no rate limiting.
- The `409 Email already registered` response reveals whether an address has an account.

## Transactional notification outbox

A booking or cancellation writes a `BOOKING_CONFIRMED` or `BOOKING_CANCELLED` row to `notification_outbox` in the same transaction as the business change. The row holds recipient, event, quantity and price snapshots. If the transaction rolls back, no email record exists; if it commits, the email will be attempted.

**Why:** sending email inside the request would let SMTP outages fail bookings, or send emails for bookings that later rolled back. The outbox separates the two without a message broker.

## Scheduled email delivery and persistent retries

A scheduled worker polls every `NOTIFICATION_POLL_INTERVAL_MS` (default 5 seconds).
- **Claiming:** each poll claims one eligible row at a time with `FOR UPDATE SKIP LOCKED`, a unique claim token and a lease (default 5 minutes). The email is sent outside that claim transaction.
- **Completion:** marking a row sent or scheduled for retry requires the current claim token, so a worker whose lease expired cannot overwrite a newer claim.
- **Retries:**
  - The first attempt is immediate.
  - Failed attempts are retried after 1, 5, 15 and 60 minutes, up to five attempts in total.
  - Retry state is stored in PostgreSQL, so it survives restarts.
- **Failure:** after the last attempt the row becomes `FAILED`. There is no automatic replay or admin tool for failed rows.
- **Delivery guarantee:** at least once. If SMTP accepts a message and the worker crashes before recording success, lease recovery can send a duplicate.
- **Timeouts:** SMTP connect, read and write timeouts are bounded, and startup rejects a lease too short for them.

**Why:** `SKIP LOCKED` lets several application instances share the outbox without double-claiming, using only PostgreSQL.

**Trade-off:** polling adds up to one poll interval of delay.

## Health endpoint

`GET /actuator/health` is public and returns only the overall status and the liveness and readiness group names. Component details, other actuator endpoints and the OpenAPI document require authentication.

The overall status includes the database, Redis and SMTP health indicators, so a Redis or SMTP outage reports `DOWN` with `503`, even though bookings keep working without Redis and email is retried later. `HealthProbeTest` covers this case.

`GET /actuator/health/liveness` and `GET /actuator/health/readiness` are also public and return only a status:
- **Liveness:** the process state only.
- **Readiness:** the readiness state plus PostgreSQL, the one dependency the application cannot serve without.
- **Why:** container health checks use readiness. A Redis or SMTP outage keeps the application ready, and stays visible through the overall status and warning logs.
- **Trade-off:** probe responses reveal nothing beyond `UP` or `DOWN`, but anyone who can reach the backend port can read them. In the production setup only Nginx is published, and it does not proxy `/actuator`.

## What is deliberately not here

- No microservices, message broker, or separate read store.
- No horizontal scaling tests, application-level rate limiting (the production Nginx limits sign-in attempts), refresh tokens, or real-time updates between sessions.
- One deployment target only: a single EC2 instance with Docker Compose ([deployment.md](deployment.md)). No orchestration, load balancer or managed cache.

These were left out to keep the system simple and verifiable, not because the problems are solved.
