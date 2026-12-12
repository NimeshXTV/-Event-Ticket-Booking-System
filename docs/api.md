# EventBook API reference

All endpoints are under `/api` and use JSON. Errors use [RFC 9457 ProblemDetail](https://www.rfc-editor.org/rfc/rfc9457): `application/problem+json` with `status`, `title` and `detail`.

Send authenticated requests with `Authorization: Bearer <accessToken>`. Responses for missing or invalid authentication:
- missing or invalid token: `401`
- authenticated but not allowed: `403`

## Endpoints

| Method and path | Access | Success |
|---|---|---|
| `POST /api/auth/register` | Public | `201` |
| `POST /api/auth/login` | Public | `200` |
| `GET /api/events` | USER or ADMIN | `200` |
| `GET /api/events/search` | USER or ADMIN | `200` |
| `GET /api/events/{id}` | USER or ADMIN | `200` |
| `POST /api/events` | ADMIN | `201` |
| `PUT /api/events/{id}` | ADMIN | `200` |
| `POST /api/events/{id}/add-seats` | ADMIN | `200` |
| `DELETE /api/events/{id}` | ADMIN | `204` |
| `POST /api/events/{id}/book` | USER or ADMIN | `201` |
| `GET /api/bookings/me` | USER or ADMIN | `200` |
| `POST /api/bookings/{id}/cancel` | The booking's owner | `200` |
| `GET /actuator/health` | Public | `200`, overall status only |

## OpenAPI document and Swagger UI

springdoc-openapi generates an OpenAPI document at `/v3/api-docs` and serves Swagger UI at `/swagger-ui/index.html`. Like every endpoint not listed as public, both **require a bearer token**: an anonymous browser visit returns `401`, so Swagger UI cannot be opened directly in a browser.

To read the document, sign in and pass the token (this example uses `curl` and `jq`):

```sh
TOKEN=$(curl -s -X POST localhost:8080/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"you@example.com","password":"<your password>"}' | jq -r .accessToken)
curl -s localhost:8080/v3/api-docs -H "Authorization: Bearer $TOKEN" | jq .
```

This command puts your password in your shell history: use a local development account.

This reference is the maintained description of the API.

## Authentication

### `POST /api/auth/register`

Request body: `{ "name": "...", "email": "...", "password": "..." }`.
- **Validation:** the name (up to 200 characters) and a valid email (up to 320 characters) are required. The password must be 8–72 characters and at most 72 UTF-8 bytes.
- **Normalisation:** email is case-insensitive and stored normalised.
- **Role:** registration always creates a `USER`; a `role` field in the request is ignored.
- **Response:** `201` with the user ID, name, email, role and creation time. No token is issued; sign in afterwards.
- **Errors:** invalid input `400`; email already registered `409`.

### `POST /api/auth/login`

Request body: `{ "email": "...", "password": "..." }`.
- **Response:** `200` with `{ "accessToken", "tokenType": "Bearer", "expiresIn" }`, where `expiresIn` is in seconds.
- **Token:** an HS256 JWT with claims `sub` (user ID), `role` (`USER` or `ADMIN`), `iat` and `exp`. It lasts 60 minutes by default (`JWT_ACCESS_TOKEN_LIFETIME`, an ISO-8601 duration such as `PT60M`).
- **Errors:** invalid input `400`. A wrong email or wrong password returns the same `401`.

## Event management (ADMIN)

### `POST /api/events`

Creates an event and returns `201`.
- **Required fields:**
  - `name`, `venue`, `category` (up to 80 characters; any value is accepted, though the web app offers a predefined list)
  - `startsAt`: an ISO-8601 timestamp with offset, in the future
  - `ticketPrice`: zero or more, at most two decimal places
  - `totalCapacity`: positive
- **Optional:**
  - `eventCode`, up to 64 characters. When it is omitted or `null`, the server generates one such as `EVT-7K3QZ9M2TB`: `EVT-` followed by ten random Crockford base-32 characters. An explicitly supplied code that is empty or only whitespace is rejected with `400`.
  - `coverImageUrl`, up to 2048 characters.
- **Set by the server:** currency is always INR, and available seats start equal to total capacity.
- **Event codes:** normalised to uppercase. They stay unique after soft deletion, so a deleted event's code cannot be reused. Uniqueness is enforced by the database's unique index. If a generated code collides, the server retries with a new code, up to five attempts, and then returns `503` without creating the event. A supplied code that already exists returns `409` and is never replaced.

### `PUT /api/events/{id}`

Updates event details and prices and returns `200`. `eventCode` is still required here and can be changed through the API; the web app sends the existing code unchanged. Inventory fields are rejected; capacity changes use `add-seats`. While confirmed bookings exist, the start time and venue cannot change; other details and the price can.

### `POST /api/events/{id}/add-seats`

Request body: `{ "seats": 50 }`. Adds to both total capacity and available seats, and returns `200`.

### `DELETE /api/events/{id}`

Soft-deletes the event and returns `204`. Refused with `409` while confirmed bookings exist.

### Errors

- invalid input: `400`
- duplicate event code: `409`
- no unique generated event code after five attempts: `503`
- booking-related conflicts: `409`
- missing or deleted event: `404`
- no token: `401`
- USER token: `403`

## Event discovery

### `GET /api/events` and `GET /api/events/search`

Both list **upcoming**, non-deleted events. Started and past events are excluded; sold-out upcoming events stay listed.

**Search filters** are optional and combine:

| Filter | Matching |
|---|---|
| `name`, `venue` | Case-insensitive partial match |
| `category` | Case-insensitive exact match |
| `dateFrom`, `dateTo` | `YYYY-MM-DD` calendar days in `timeZone`, inclusive |
| `timeZone` | Optional IANA zone ID for the date filters, such as `Asia/Kolkata`; default `UTC` |
| `priceMin`, `priceMax` | INR, inclusive |

**Date boundaries:** a range runs from the start of `dateFrom` (inclusive) to the start of the day after `dateTo` (exclusive), both in `timeZone`. With `timeZone=Asia/Kolkata`, `dateFrom=dateTo=2026-12-25` matches `2026-12-24T18:30:00Z` up to, but not including, `2026-12-25T18:30:00Z`. Without `timeZone`, the days are UTC days, as before. The web app sends `timeZone=Asia/Kolkata` whenever a date filter is set.

**Paging and sorting** apply to both endpoints:
- `page`: zero-based, default `0`
- `size`: default `20`, maximum `100`
- `sortBy`: `startsAt`, `ticketPrice` or `name`; default `startsAt`
- `direction`: `asc` or `desc`; default `asc`
- Ties are ordered by event ID.

**Response fields:** `content`, `page`, `size`, `totalElements`, `totalPages`, `hasNext` and `hasPrevious`.

Invalid ranges, dates, prices, time zones, paging or sorting return `400`.

**Caching:**
- `GET /api/events` pages are cached in Redis, for 60 seconds by default (`CATALOG_CACHE_TTL`) or until the next event starts, whichever is sooner.
- Every event change, booking and cancellation refreshes the cache after it commits.
- Search and details always read PostgreSQL.
- See [architecture.md](architecture.md#redis-catalog-cache).

### `GET /api/events/{id}`

Returns one event, including one that has already started. Missing or deleted events return `404`.

## Booking

### `POST /api/events/{id}/book`

Request body: `{ "tickets": 2 }`, a positive whole number.
- **Owner:** taken from the token.
- **Price:** the unit price comes from the stored event; the server calculates the INR total.
- **Response:** `201` with the booking ID, owner ID, event ID, quantity, unit and total prices, status `CONFIRMED`, and timestamp.
- **Repeat bookings:** a user may book the same event more than once.
- **Errors:**
  - invalid quantity: `400`
  - missing or deleted event: `404`
  - event already started: `409`
  - not enough seats: `409`

**Optional `Idempotency-Key` header** (non-blank, up to 128 characters, scoped to the user):
- A retry with the same key, event and quantity returns the original `201` body, without booking again.
- The same key with a different event or quantity returns `409`.
- Failed attempts do not use up a key.
- Keys expire after 24 hours by default (`BOOKING_IDEMPOTENCY_EXPIRATION`); after that, the key can be used for a new booking.
- The stored response is replayed unchanged, even if the event or its price has since changed, or the booking was cancelled.

## Booking history and cancellation

### `GET /api/bookings/me`

Returns the caller's confirmed and cancelled bookings, newest first, or `[]` if there are none. Each item includes:
- the booking ID and status
- current event details, even if the event was deleted
- quantity, original unit and total prices, and currency
- booking time and any cancellation time

### `POST /api/bookings/{id}/cancel`

Only the booking's owner may cancel, including when the caller is an ADMIN. Allowed only before the event starts.
- **Response:** `200` with the updated booking. The booked seats are restored.
- **Errors:**
  - not the owner: `403`
  - missing booking: `404`
  - already cancelled: `409`
  - event already started: `409`

## Email notifications

A successful booking sends a "Booking confirmed" email, and a cancellation sends a "Booking cancelled" email. The event start is shown in Indian Standard Time, for example `Starts at: 25 Dec 2026, 6:00 PM IST`; the outbox payload keeps the UTC ISO-8601 instant. These are written to an outbox in the same transaction and sent by a background worker, so API responses never wait for SMTP. Delivery is retried up to five times and is at least once. See [architecture.md](architecture.md#transactional-notification-outbox).

Locally, the emails can be read in Mailpit at <http://localhost:8025>.
