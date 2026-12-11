package com.ticketbooking.notification;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.Map;

@Repository
public class NotificationOutboxWriter {
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;

    NotificationOutboxWriter(JdbcTemplate jdbc, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.mapper = mapper;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void bookingConfirmed(long bookingId, long userId, long eventId, int tickets,
                                 BigDecimal unitPrice, BigDecimal totalPrice,
                                 String currency, Instant now) {
        String payload = payload(bookingId, userId, eventId, tickets, unitPrice, totalPrice,
                currency, null);
        jdbc.update("""
                insert into notification_outbox
                    (booking_id, notification_type, payload, status, attempt_count,
                     next_attempt_at, created_at)
                values (?, 'BOOKING_CONFIRMED', cast(? as jsonb), 'PENDING', 0, ?, ?)
                """, bookingId, payload, now.atOffset(ZoneOffset.UTC), now.atOffset(ZoneOffset.UTC));
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void bookingCancelled(long bookingId, long userId, long eventId, int tickets,
                                 BigDecimal unitPrice, BigDecimal totalPrice,
                                 String currency, Instant now) {
        String payload = payload(bookingId, userId, eventId, tickets, unitPrice, totalPrice,
                currency, now);
        jdbc.update("""
                insert into notification_outbox
                    (booking_id, notification_type, payload, status, attempt_count,
                     next_attempt_at, created_at)
                values (?, 'BOOKING_CANCELLED', cast(? as jsonb), 'PENDING', 0, ?, ?)
                """, bookingId, payload, now.atOffset(ZoneOffset.UTC), now.atOffset(ZoneOffset.UTC));
    }

    private String payload(long bookingId, long userId, long eventId, int tickets,
                           BigDecimal unitPrice, BigDecimal totalPrice, String currency,
                           Instant cancelledAt) {
        RecipientEvent details = jdbc.queryForObject("""
                select u.name, u.email, e.event_code, e.name, e.venue, e.starts_at
                from users u cross join events e where u.id = ? and e.id = ?
                """, (rs, row) -> new RecipientEvent(rs.getString(1), rs.getString(2),
                rs.getString(3), rs.getString(4), rs.getString(5),
                rs.getObject(6, OffsetDateTime.class).toInstant()), userId, eventId);
        Map<String, Object> values = new HashMap<>();
        values.put("bookingId", bookingId);
        values.put("userId", userId);
        values.put("eventId", eventId);
        values.put("tickets", tickets);
        values.put("unitPrice", unitPrice);
        values.put("totalPrice", totalPrice);
        values.put("currency", currency);
        values.put("recipientName", details.name());
        values.put("recipientEmail", details.email());
        values.put("eventCode", details.eventCode());
        values.put("eventName", details.eventName());
        values.put("eventVenue", details.venue());
        values.put("eventStartsAt", details.startsAt().toString());
        if (cancelledAt != null) values.put("cancelledAt", cancelledAt.toString());
        return mapper.writeValueAsString(values);
    }

    private record RecipientEvent(String name, String email, String eventCode,
                                  String eventName, String venue, Instant startsAt) {}
}
