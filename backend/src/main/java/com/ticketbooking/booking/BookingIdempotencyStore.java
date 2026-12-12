package com.ticketbooking.booking;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Optional;

@Repository
class BookingIdempotencyStore {
    private final JdbcTemplate jdbc;

    BookingIdempotencyStore(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // This transaction-scoped PostgreSQL lock is acquired before the event row lock.
    // It serialises concurrent requests with the same user and key, so only the first can
    // create a booking; the rest wait, then replay its stored response (or get 409 if their
    // event or quantity differs).
    void lock(long userId, String key) {
        jdbc.query("select pg_advisory_xact_lock(hashtextextended(?, 0))",
                result -> { result.next(); return null; }, userId + ":" + key);
    }

    // Expired records are removed only when their key is reused; there is no scheduled cleanup.
    Optional<SavedResponse> findActive(long userId, String key, Instant now) {
        jdbc.update("delete from booking_idempotency where user_id = ? and idempotency_key = ? and expires_at <= ?",
                userId, key, now.atOffset(ZoneOffset.UTC));
        return jdbc.query("""
                select request_fingerprint, response_status, response_payload
                from booking_idempotency where user_id = ? and idempotency_key = ?
                """, result -> result.next()
                    ? Optional.of(new SavedResponse(result.getString(1), result.getInt(2), result.getString(3)))
                    : Optional.empty(), userId, key);
    }

    void save(long userId, String key, String fingerprint, SavedResponse response,
              Instant createdAt, Instant expiresAt) {
        jdbc.update("""
                insert into booking_idempotency
                    (user_id, idempotency_key, request_fingerprint, response_status,
                     response_payload, created_at, expires_at)
                values (?, ?, ?, ?, ?, ?, ?)
                """, userId, key, fingerprint, response.status(), response.payload(),
                createdAt.atOffset(ZoneOffset.UTC), expiresAt.atOffset(ZoneOffset.UTC));
    }

    record SavedResponse(String fingerprint, int status, String payload) {}
}
