# Phase 12 integration checkpoint (12C)

Branch `feature/ui-history-admin`. Phase 12A was approved at `e47ddb0` and Phase 12B at `0db9465`. Claude (Opus 5.5) did the Phase 12C work.

## Landing page correction

The `/app` landing page still announced event discovery as opening "in the next phase" and My Bookings as "coming". This was corrected test-first:

- **RED `5a5a670`:** 3 failed.
- **GREEN `89a395c`:** copy and link changes only, using the existing layout and styles.

The page now describes the available features and links to the event catalog and My Bookings.

## End-to-end workflow

This ran on 2026-12-12 against the local backend, PostgreSQL, Redis and Mailpit, through the Vite proxy. The admin and the customer each had their own browser tab. All data was disposable.

| Step | Server response | What the UI showed |
|---|---|---|
| Admin creates `P12C-E2E-005357` (capacity 10, ₹800) | `POST /api/events` 201 | Creation announced; list refetched |
| Customer opens discovery from the landing page and searches | `GET /api/events/search` 200 | Event listed with 10 seats |
| Customer books 3 tickets | `POST /api/events/33/book` 201 | Booking #12 confirmed; detail refetched to 7 seats |
| Customer opens My Bookings | `GET /api/bookings/me` 200 | #12 confirmed, 3 tickets, ₹2,400.00 |
| Admin views inventory | `GET /api/events` 200 | 7 of 10 seats available |
| Admin tries to delete | `DELETE` 409 | "Event cannot be deleted while confirmed bookings exist"; event still listed |
| Customer cancels #12 | `POST /api/bookings/12/cancel` 200 | Cancellation announced; history refetched; cached detail page refetched to 10 seats |
| Admin views inventory | `GET /api/events` 200 | 10 of 10 seats available, after leaving the page and returning |
| Admin deletes | `DELETE` 204 | Deletion announced; event removed; focus on the page heading |
| Customer views history | `GET /api/bookings/me` 200 | #12 still shown as cancelled; the deleted event's page shows "Event not found." |
| Mailpit | 2 messages to the customer | "Booking confirmed \| #12" and "Booking cancelled \| #12", with the correct event, tickets and totals |

After the workflow, the server returned:
- `GET /api/events/33` → 404 for both the customer and the admin.
- A catalog search for `P12C` → no results.
- The history → booking 12 with status `CANCELLED`.

**Cache refresh:**
- Within one session, each mutation refreshes the affected queries. This was confirmed for the customer's cached event detail after booking and after cancelling, and for the admin list.
- Separate sessions are not pushed changes from each other. The admin's already-open page updated when its query re-ran (paging away and back). A synthetic focus event didn't trigger a refetch while the browser pane was hidden.

## Final regression

Exit codes were checked for every command, and each run has its own log in [evidence/phase-12/12c](evidence/phase-12/12c).

| Check | Result |
|---|---|
| Frontend tests | 131 passed, 15 files (exit 0) |
| Frontend lint | exit 0 |
| Frontend typecheck (`tsc -b`) | exit 0 |
| Frontend production build | exit 0 |
| Backend `./mvnw -B verify` | 82 tests, 0 failures, 0 errors, 0 skipped; BUILD SUCCESS (exit 0) |
| `git diff --check`: working tree, staged changes, and `main...HEAD` | exit 0 for each |

## Remaining limitations

**Defects found but not fixed (no functional defect was found in Phase 12C):**
- **204 shown as aborted.** Chrome's network log labels the successful `204` delete as `net::ERR_ABORTED`. The UI and the server both confirm success, so this is cosmetic in developer tools only.

**Accepted scope limitations:**
- **Upcoming-only admin listing.** The admin page lists events through `GET /api/events`, which returns only upcoming, non-deleted events. No admin listing endpoint exists, and none was added.
- **No field-level validation errors.** Backend validation `400` responses carry only a generic detail, so field-level messages come from client-side validation.
- **Start time precision.** Start times are entered in UTC to the minute.
- **No cross-session push.** Another open session sees changes when its queries next refetch; no data is pushed to it.
- **Mobile button layout.** On mobile, each admin card's action buttons stack one per row.

## Carried forward to Phase 13

- **Actuator health:** `GET /actuator/health` returns `401`.
- **Admin listing:** upcoming-only (see above).
- **Modals:** review background interaction and accessibility for the booking, cancellation and deletion dialogs. The page behind each dialog is not made inert.
- **Native date fields:**
  - Typing into Chrome's native `datetime-local` field through browser automation left the value empty, so the admin form's date was set programmatically in these checks. Manual keyboard and screen-reader verification is still needed.
  - The same applies to the catalog's `date` filters.
- **Test data cleanup:** remove disposable local data. This includes the `P11-*`, `P12A-*`, `P12B-*` and `P12C-*` events (some soft-deleted), the `p12a-*`, `p12b-*` and `p12c-*` users and their bookings, and the Mailpit messages.
- **AI conversation exports:** add complete, unedited exports to `prompts/`, covering ChatGPT planning, the Codex sessions and this Claude session.
- **Submission readiness:** final documentation review and assessment submission readiness.
