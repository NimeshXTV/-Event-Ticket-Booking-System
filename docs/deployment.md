# EventBook deployment (AWS, single EC2 instance)

This runbook deploys EventBook to one EC2 instance with Docker Compose, using Amazon RDS for PostgreSQL. It was written for a short assessment deployment and validated locally on a production-like stack (see [Validation](#validation)). The owner reports that the application is live at https://eventbook.webs.vc, administrator authentication works, and 15 demonstration events are present. This documentation update did not access AWS; the validation below describes the earlier local production-like checks.

## Production configuration

This branch includes the existing Mailpit sandbox configuration from `feature/sandbox-email` (commit `c3bba6a`) in `deploy/compose.prod.yaml` and `deploy/.env.production.example`. It matches the documented assessment setup: Mailpit receives SMTP on the private Compose network, and its web inbox is bound only to the instance loopback interface. No server configuration was changed for this documentation update.

## Architecture

```
Internet ──80──▶ Nginx: ACME challenge and a redirect to HTTPS only
         ──443─▶ Nginx: TLS, the React build, and /api ─▶ backend:8080 (internal network only)
                                                         ├─▶ redis:6379 (internal; catalog cache only)
                                                         └─▶ Amazon RDS PostgreSQL :5432 (TLS, verify-full)
certbot ── renews the Let's Encrypt certificate through the webroot; Nginx reloads when it changes
```

| Component | Where | Notes |
|---|---|---|
| Nginx 1.30 + React build | `eventbook-frontend` image | The only container with public ports (80 and 443); Mailpit publishes its web inbox on loopback only |
| Spring Boot backend, Java 21 | `eventbook-backend` image | Not published; reachable only on the Compose network |
| Redis 7.4 | `redis:7.4-alpine` | 64 MB, `volatile-lru`, no persistence (it holds only the catalog cache) |
| certbot 5.11.0 | `certbot/certbot:v5.11.0` | Writes certificates to a shared volume; no Docker socket |
| Mailpit 1.27 | `axllent/mailpit:v1.27` | Sandbox SMTP and inbox; private, no external delivery |
| PostgreSQL 17 | Amazon RDS `eventbook-db` | Private; TLS with certificate and host-name verification |

Files: [`deploy/compose.prod.yaml`](../deploy/compose.prod.yaml), [`deploy/.env.production.example`](../deploy/.env.production.example), [`deploy/nginx/`](../deploy/nginx), [`deploy/rds/`](../deploy/rds), [`backend/Dockerfile`](../backend/Dockerfile), [`frontend/Dockerfile`](../frontend/Dockerfile) and `backend/src/main/resources/application-prod.properties`. The local development setup (`compose.yaml`, `application.properties`, Vite) is unchanged.

## Memory and connections (t3.small: 2 GiB RAM and 2 GiB swap)

| Container | Limit | Measured local peak | Settings |
|---|---|---|---|
| backend | 900 MiB | 450 MiB under load | Heap 55% of the limit (about 496 MiB, SerialGC), exits on OutOfMemoryError so Docker restarts it, 50 Tomcat threads |
| redis | 128 MiB | 73 MiB (filled to its 64 MB maximum) | Evicts only expiring page entries; the catalog generation key has no TTL and is never evicted |
| nginx | 64 MiB | 10 MiB | 2 worker processes |
| certbot | 128 MiB | 75 MiB during a renewal | Idle between six-hourly checks |
| mailpit | 64 MiB | 8 MiB | At most 500 messages, none older than 7 days |

The limits total about 1.3 GiB, leaving room for Ubuntu and Docker. The database pool has at most 10 connections (2 idle), and the `eventbook_app` role is limited to 20 connections.

## Health checks

| Endpoint (inside the container only) | Meaning | Used by |
|---|---|---|
| `/actuator/health/liveness` | The process is running | Diagnostics |
| `/actuator/health/readiness` | The application can serve requests: PostgreSQL is reachable | Docker health check for the backend |
| `/actuator/health` | Overall status, including Redis and SMTP | Diagnostics: shows Redis and SMTP outages |

A Redis or SMTP outage keeps readiness `UP`, because the catalog falls back to PostgreSQL and emails stay in the outbox for retry. Both outages are logged as warnings and reported by the overall health status. Nginx never exposes `/actuator`, Swagger or the OpenAPI document; Swagger and OpenAPI are also disabled in the `prod` profile.

## HTTPS

The site is served at **`https://eventbook.webs.vc`**: a FreeDNS host name whose A record points to the instance's public IPv4 address (15.252.71.3). It uses a free, trusted Let's Encrypt certificate for that host name.
- **Issuance:** standard HTTP-01 validation through the Nginx webroot (`certbot certonly --webroot -d eventbook.webs.vc --cert-name eventbook`). This gives Let's Encrypt's default 90-day certificate, stored at `/etc/letsencrypt/live/eventbook/`.
- **Renewal:** the certbot container runs `certbot renew` every six hours. The timing comes from Let's Encrypt's renewal information (ARI), normally about 30 days before expiry, and renewals made that way are exempt from rate limits. Nginx checks the certificate every 60 seconds and reloads gracefully when it changes.
- **Before the first certificate:** Nginx runs in bootstrap mode. Port 80 serves only the ACME challenge and a `503` maintenance page, and nothing listens on port 443. Sign-in and the API are not reachable until a trusted certificate is installed.
- **After issuance:** port 80 redirects every request to `https://eventbook.webs.vc` and still serves the ACME challenge for renewals. HTTPS requests for any other name, such as the bare IP address, are refused at the TLS handshake. Responses carry `Strict-Transport-Security: max-age=86400` (one day, without `includeSubDomains`).
- **Dependencies and limits:**
  - This relies on Let's Encrypt, on the FreeDNS record staying in place, and on port 80 staying open.
  - Stopping and starting the instance changes an auto-assigned public IP, so the A record would then need updating.
  - `webs.vc` is not on the Public Suffix List, so Let's Encrypt's limit of 50 new certificates per registered domain per week is shared with every other `webs.vc` user. The first issuance can therefore be refused with a `rateLimited` error; renewals are exempt.
  - If that happens, wait and retry, or fall back to the IP-address certificate setup validated earlier in this phase (commit `34d7086`).

## Email

**The hosted assessment uses sandbox email delivery.** Booking confirmation and cancellation emails are delivered to a Mailpit container on the same instance, never to real inboxes, so dummy addresses such as `reviewer@example.test` work. No external email account or credentials are involved.
- **Unchanged behaviour:** bookings never depend on SMTP. Emails are written to the outbox in the booking transaction, sent asynchronously and retried up to five times (after 1, 5, 15 and 60 minutes), and the retry state survives restarts.
- **Private:** Mailpit's SMTP port (1025) is reachable only on the Compose network. Its web inbox is published on the instance's loopback interface only (`127.0.0.1:8025`), so it is reached through an SSH tunnel:
  ```sh
  ssh -L 8025:127.0.0.1:8025 ubuntu@<IP>      # then open http://localhost:8025 on the workstation
  ```
- **TLS and authentication:** the backend connects to Mailpit with plain SMTP and no authentication. That is confined to the private Compose network on one instance, and the messages leave nowhere. The settings are fixed in `compose.prod.yaml`. The `prod` profile still defaults to authenticated SMTP with STARTTLS required, so a real provider can be restored by setting the `SMTP_*` values there. RDS TLS and public HTTPS are unaffected.
- **Retention:** at most 500 messages, none older than 7 days, stored on the `mailpit-data` volume so they survive restarts.

## Deployment steps

Run steps 1 and 2 on the workstation and the rest on the EC2 instance as `ubuntu`. `<IP>` is the instance's public IPv4 address (15.252.71.3), used for SSH; the site itself is `eventbook.webs.vc`.

### 1. Verify and build the images (workstation)

```sh
cd backend && ./mvnw -B verify && cd ..
(cd frontend && npm ci && npm run lint && npm test && npm run build)
V=$(git rev-parse --short HEAD)
docker build --platform linux/amd64 --build-context rds=deploy/rds -t eventbook-backend:$V backend
docker build --platform linux/amd64 --build-context nginx=deploy/nginx -t eventbook-frontend:$V frontend
docker save eventbook-backend:$V eventbook-frontend:$V | gzip > eventbook-images-$V.tar.gz
```

### 2. Copy the files to the instance (workstation)

```sh
ssh ubuntu@<IP> 'sudo mkdir -p /opt/eventbook && sudo chown ubuntu:ubuntu /opt/eventbook'
scp eventbook-images-$V.tar.gz deploy/compose.prod.yaml deploy/.env.production.example \
    deploy/rds/global-bundle.pem deploy/rds/eventbook-app-role.sql ubuntu@<IP>:/opt/eventbook/
```

### 3. Load the images and pull the public ones

```sh
cd /opt/eventbook
gunzip -c eventbook-images-<V>.tar.gz | docker load
docker pull redis:7.4-alpine && docker pull certbot/certbot:v5.11.0
```

### 4. Create the database role (once)

```sh
psql "host=<rds-endpoint> port=5432 dbname=ticketbooking user=eventbookadmin sslmode=verify-full sslrootcert=/opt/eventbook/global-bundle.pem" \
     -f eventbook-app-role.sql
```

psql asks for the master password, then for the new `eventbook_app` password. The script creates `eventbook_app` with no superuser, role-creation or database-creation rights and a limit of 20 connections. It grants `CONNECT` on `ticketbooking` only, and `USAGE` and `CREATE` on a dedicated `eventbook` schema owned by the master user. It closes the `public` schema and sets the role's `search_path` to `eventbook`. Flyway then creates the tables there, owned by `eventbook_app`.

### 5. Write the production settings

```sh
cp .env.production.example .env.production && chmod 600 .env.production
openssl rand -base64 32      # paste the output as JWT_SECRET
nano .env.production
```

Fill in `EVENTBOOK_VERSION=<V>`, `PUBLIC_HOST=eventbook.webs.vc` (already set in the template), the RDS endpoint, the `eventbook_app` password and the JWT secret. No SMTP credentials are needed (sandbox email). For the first start only, set `ADMIN_PROVISIONING_ENABLED=true` with `ADMIN_NAME`, `ADMIN_EMAIL` and a strong `ADMIN_PASSWORD`. Never commit or copy this file anywhere else.

Every command below uses the same prefix; define it once per shell:

```sh
alias dc='docker compose --env-file /opt/eventbook/.env.production -f /opt/eventbook/compose.prod.yaml'
dc config --quiet && echo "configuration valid"   # fails and names any missing required value
```

### 6. Start in bootstrap mode

```sh
dc up -d
dc ps                                        # backend becomes healthy after Flyway runs (about 30–60 s)
dig +short eventbook.webs.vc                 # must print the instance's public IPv4 address
curl -i http://eventbook.webs.vc/            # expect 503 "EventBook is being set up"
dc logs backend | grep -E "Successfully applied|Started BackendApplication"
```

### 7. Issue the certificate

First a dry run against the Let's Encrypt staging service (nothing is saved), then the real certificate:

```sh
dc run --rm --entrypoint certbot certbot certonly --dry-run --webroot -w /var/www/acme \
   --cert-name eventbook -d eventbook.webs.vc \
   --agree-tos --email <your-email> --non-interactive
dc run --rm --entrypoint certbot certbot certonly --webroot -w /var/www/acme \
   --cert-name eventbook -d eventbook.webs.vc \
   --agree-tos --email <your-email> --non-interactive
dc logs nginx | grep eventbook-nginx         # expect "certificate changed, reloaded in app mode" within a minute
curl -sI https://eventbook.webs.vc/ | head -1             # verified against the system trust store: HTTP/2 200
curl -sI http://eventbook.webs.vc/login | grep -i location # https://eventbook.webs.vc/login
```

Running certbot creates a Let's Encrypt account, and `--agree-tos` accepts its subscriber agreement; this is the operator's decision.

### 8. Finish administrator provisioning

Sign in at `https://eventbook.webs.vc/login` as the administrator. Then set `ADMIN_PROVISIONING_ENABLED=false`, delete the `ADMIN_PASSWORD` value from `.env.production`, and recreate the backend:

```sh
dc up -d backend
```

Provisioning never changes an existing account, so this only removes the password from the environment.

### 9. Verify

- Register a customer with a dummy address, sign in, book an event and cancel it. Check that both emails appear in the Mailpit inbox through the SSH tunnel.
- Refresh deep links such as `/events/<id>` and `/admin`; they must load.
- `dc ps` shows every service running, with the backend, Redis and Nginx healthy. `docker stats --no-stream` shows memory within the limits.
- `dc exec certbot certbot renew --dry-run` succeeds.

## Operations

| Task | Command |
|---|---|
| Status and health | `dc ps` |
| Logs (capped at 3 × 10 MB per container) | `dc logs --since 1h backend` |
| Readiness and overall health | `dc exec backend curl -s localhost:8080/actuator/health/readiness` and `.../actuator/health` |
| Memory | `docker stats --no-stream` |
| Certificate status | `dc exec certbot certbot certificates` |
| Restart one service | `dc restart backend` |

## Rollback

Each release is tagged with its git commit, and earlier images stay on the instance. To roll back, set `EVENTBOOK_VERSION` to the previous tag in `.env.production` and run `dc up -d`. Flyway migrations only move forward, so rolling back past a release that changed the schema is not supported. No schema change is part of this release.

## Teardown

```sh
dc down -v                                   # removes containers, certificates, cache and Mailpit inbox data
docker image rm eventbook-backend:<V> eventbook-frontend:<V>
```

The EC2 instance, RDS database and any snapshots are deleted in the AWS console by the account owner.

## Validation

Validated on 2026-12-13 against a local production-like stack: the production images and `compose.prod.yaml`, plus a test-only override. The initial override added a TLS PostgreSQL 17 with its own CA, Mailpit, and Pebble (Let's Encrypt's test CA). Mailpit was then added to the production Compose configuration and its sandbox delivery was checked separately, as noted below. The certificate flow was first validated with an IP-address certificate and then, after the switch to the host name, with a host-name certificate.
- **Backend startup:** startup fails with a wrong CA, a host name not in the certificate, or a missing secret. With the right CA, Flyway applied V1–V6 as `eventbook_app` over TLS 1.3.
- **Certificates:** bootstrap mode served only the ACME challenge and `503`. A certificate for `eventbook.webs.vc` was issued through the webroot with no profile requested, and Nginx switched to application mode by itself. (Pebble chose its 6-day profile for the first order and its 90-day profile for the renewal; Let's Encrypt applies its default profile when none is requested.) HTTPS by IP address was refused at the handshake. An ordinary renewal check was not yet due, and a forced renewal was picked up and served without a restart.
- **End to end:** registration, sign-in, administrator rights, event creation, booking, an idempotent retry, cancellation, seat counts, Redis caching, and both emails.
- **Nginx:** single-page routing, cache headers, hidden management paths, and a sign-in rate limit that forged `X-Forwarded-For` headers cannot avoid. The Content-Security-Policy produced no violations in Chrome on any page in either theme, including an external https cover.
- **Sandbox email:** with only the production Mailpit settings (no test overrides), both emails arrived; Mailpit's SMTP port was not reachable from the host and its inbox was bound to `127.0.0.1`; messages survived Mailpit restarts.
- **Outages:** with SMTP down, bookings succeeded, readiness stayed `UP` and the email was delivered after a retry. With Redis down, the catalog was served from PostgreSQL. With PostgreSQL down, readiness turned `DOWN` and the backend recovered when the database returned. After a crash, the restart policy brought the backend back.
- **Redis eviction:** under memory pressure the generation key survived more than 200,000 evictions.

**Evidence boundary:** the local production-like validation above did not test real Let's Encrypt issuance, public DNS, Amazon RDS or t3.small performance. The owner subsequently reported a live deployment and working administrator authentication. This update did not independently repeat those checks or run a scale load test.
