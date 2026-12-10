# Event Ticket Booking System

Project foundation for the Incubyte TDD Kata. Business features will be added on feature branches using Red-Green-Refactor.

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

The Vite development URL is printed by the command (normally <http://localhost:5173>). The app currently shows only a foundation shell.

## Verification

```sh
cd backend && ./mvnw verify
cd ../frontend && npm ci && npm run lint && npm test && npm run build
```

JaCoCo writes backend coverage to `backend/target/site/jacoco/index.html` after `verify`. The backend integration test uses Testcontainers, so Docker must be running. Stop local services with `docker compose down` from the repository root; this retains the PostgreSQL volume.

## Configuration

The backend reads database, Redis, and SMTP settings from the environment variables in `.env.example`; `application.properties` provides matching local defaults. Do not use the sample database password outside local development. Mailpit is for local email inspection only. The frontend has no API client or business functionality yet.

Set `JWT_SECRET` to a fresh base64-encoded 32-byte value before starting the backend (for example, generate one with `openssl rand -base64 32`). `JWT_ACCESS_TOKEN_LIFETIME` accepts an ISO-8601 duration such as `PT30M` and defaults to 30 minutes.

To provision the first administrator, set `ADMIN_PROVISIONING_ENABLED=true` and provide `ADMIN_NAME`, `ADMIN_EMAIL`, and a strong `ADMIN_PASSWORD` in the environment before starting the backend. Provisioning creates the admin once and does not change an existing account or reset its password on later starts. Keep these values out of Git and disable provisioning after bootstrap.

## My AI Usage

The required detailed section and original session records will be added as part of delivery documentation, based on actual work performed. Every AI-assisted commit must carry the required co-author trailer.
