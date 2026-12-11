package com.ticketbooking.notification;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.ZoneOffset;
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
        String payload = mapper.writeValueAsString(Map.of(
                "bookingId", bookingId, "userId", userId, "eventId", eventId,
                "tickets", tickets, "unitPrice", unitPrice, "totalPrice", totalPrice,
                "currency", currency));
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
        String payload = mapper.writeValueAsString(Map.of(
                "bookingId", bookingId, "userId", userId, "eventId", eventId,
                "tickets", tickets, "unitPrice", unitPrice, "totalPrice", totalPrice,
                "currency", currency, "cancelledAt", now.toString()));
        jdbc.update("""
                insert into notification_outbox
                    (booking_id, notification_type, payload, status, attempt_count,
                     next_attempt_at, created_at)
                values (?, 'BOOKING_CANCELLED', cast(? as jsonb), 'PENDING', 0, ?, ?)
                """, bookingId, payload, now.atOffset(ZoneOffset.UTC), now.atOffset(ZoneOffset.UTC));
    }
}
