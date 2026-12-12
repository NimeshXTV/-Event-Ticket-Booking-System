package com.ticketbooking.notification;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;

@Repository
public class NotificationOutboxStore {
    private final JdbcTemplate jdbc;

    NotificationOutboxStore(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    @Transactional
    public Optional<Claim> claimOne(Instant now, Duration lease, String owner, int maxAttempts) {
        // A worker that died during its final attempt leaves a PROCESSING row whose lease has
        // expired. Fail it here rather than reclaim it, so the attempt limit is never exceeded.
        jdbc.update("""
                update notification_outbox set status = 'FAILED',
                    lease_owner = null, lease_expires_at = null, claim_token = null,
                    last_error = 'Lease expired after final delivery attempt'
                where status = 'PROCESSING' and lease_expires_at <= ? and attempt_count >= ?
                """, now.atOffset(ZoneOffset.UTC), maxAttempts);
        // SKIP LOCKED lets several workers or application instances poll at once without claiming
        // the same row. An expired PROCESSING lease is reclaimable, so a crashed worker's email is
        // retried; the new claim_token makes that worker's late completion update match nothing.
        return jdbc.query("""
                with candidate as (
                    select id from notification_outbox
                    where attempt_count < ? and (
                        (status = 'PENDING' and next_attempt_at <= ?)
                        or (status = 'PROCESSING' and lease_expires_at <= ?))
                    order by next_attempt_at, id
                    for update skip locked limit 1
                ), claimed as (
                    update notification_outbox n
                    set status = 'PROCESSING', attempt_count = attempt_count + 1,
                        lease_owner = ?, lease_expires_at = ?, claim_token = gen_random_uuid()
                    from candidate c where n.id = c.id
                    returning n.id, n.notification_type, n.payload::text as payload,
                              n.claim_token, n.attempt_count, n.booking_id
                )
                select c.id, c.notification_type, c.payload, c.claim_token, c.attempt_count,
                       u.name, u.email, e.event_code, e.name, e.venue, e.starts_at
                from claimed c join bookings b on b.id = c.booking_id
                    join users u on u.id = b.user_id join events e on e.id = b.event_id
                """, (rs, row) -> new Claim(rs.getLong(1), rs.getString(2), rs.getString(3),
                rs.getObject(4, UUID.class), rs.getInt(5), rs.getString(6), rs.getString(7),
                rs.getString(8), rs.getString(9), rs.getString(10),
                rs.getObject(11, OffsetDateTime.class).toInstant()),
                maxAttempts, now.atOffset(ZoneOffset.UTC), now.atOffset(ZoneOffset.UTC),
                owner, now.plus(lease).atOffset(ZoneOffset.UTC))
                .stream().findFirst();
    }

    // Completion matches the claim token, so only the current claim holder can finish the row.
    @Transactional
    public boolean markSent(long id, UUID claimToken, Instant now) {
        return jdbc.update("""
                update notification_outbox set status = 'SENT', sent_at = ?,
                    lease_owner = null, lease_expires_at = null, claim_token = null, last_error = null
                where id = ? and status = 'PROCESSING' and claim_token = ?
                """, now.atOffset(ZoneOffset.UTC), id, claimToken) == 1;
    }

    @Transactional
    public boolean markFailure(long id, UUID claimToken, boolean exhausted,
                               Instant nextAttempt, String error) {
        return jdbc.update("""
                update notification_outbox set status = ?, next_attempt_at = ?,
                    lease_owner = null, lease_expires_at = null, claim_token = null, last_error = ?
                where id = ? and status = 'PROCESSING' and claim_token = ?
                """, exhausted ? "FAILED" : "PENDING", nextAttempt.atOffset(ZoneOffset.UTC),
                error.substring(0, Math.min(error.length(), 128)), id, claimToken) == 1;
    }

    public record Claim(long id, String type, String payload, UUID token, int attempt,
                        String fallbackName, String fallbackEmail, String fallbackEventCode,
                        String fallbackEventName, String fallbackVenue, Instant fallbackStartsAt) {}
}
