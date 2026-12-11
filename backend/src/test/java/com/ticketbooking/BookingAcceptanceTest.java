package com.ticketbooking;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.web.servlet.MockMvc;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class BookingAcceptanceTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired JwtEncoder tokens;

    @Test
    void confirmedBookingUsesPrincipalAndPersistsInventoryPriceAndOutboxAtomically() throws Exception {
        long owner = user();
        long other = user();
        long event = event(Instant.now().plusSeconds(86400), "125.50", 10, false);

        mvc.perform(post("/api/events/{id}/book", event).header("Authorization", bearer(owner))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"tickets\":2,\"userId\":" + other + "}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").isNumber())
                .andExpect(jsonPath("$.userId").value(owner))
                .andExpect(jsonPath("$.eventId").value(event))
                .andExpect(jsonPath("$.tickets").value(2))
                .andExpect(jsonPath("$.unitPrice").value(125.50))
                .andExpect(jsonPath("$.totalPrice").value(251.00))
                .andExpect(jsonPath("$.currency").value("INR"))
                .andExpect(jsonPath("$.status").value("CONFIRMED"))
                .andExpect(jsonPath("$.bookedAt").exists());

        assertThat(seats(event)).isEqualTo(8);
        assertThat(count("bookings", event)).isEqualTo(1);
        assertThat(jdbc.queryForObject("select user_id from bookings where event_id = ?", Long.class, event))
                .isEqualTo(owner);
        assertThat(jdbc.queryForObject("select total_price from bookings where event_id = ?", BigDecimal.class, event))
                .isEqualByComparingTo("251.00");
        assertThat(jdbc.queryForObject("select count(*) from notification_outbox where booking_id = "
                + "(select id from bookings where event_id = ?) and notification_type = 'BOOKING_CONFIRMED' "
                + "and status = 'PENDING' and attempt_count = 0 and payload->>'tickets' = '2'", Long.class, event))
                .isEqualTo(1L);

        mvc.perform(post("/api/events/{id}/book", event).header("Authorization", bearer(owner))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":1}"))
                .andExpect(status().isCreated());
        assertThat(seats(event)).isEqualTo(7);
        assertThat(count("bookings", event)).isEqualTo(2);
        assertThat(count("notification_outbox", event)).isEqualTo(2);
    }

    @Test
    void invalidOrUnavailableBookingNeverChangesInventoryOrCreatesRecords() throws Exception {
        long owner = user();
        long event = event(Instant.now().plusSeconds(86400), "50.00", 2, false);
        mvc.perform(post("/api/events/{id}/book", event)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":1}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.status").value(401));
        for (String body : new String[]{"{}", "{\"tickets\":0}", "{\"tickets\":-1}"}) {
            mvc.perform(post("/api/events/{id}/book", event).header("Authorization", bearer(owner))
                            .contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.status").value(400));
        }
        mvc.perform(post("/api/events/{id}/book", event).header("Authorization", bearer(owner))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":3}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status").value(409));
        assertThat(seats(event)).isEqualTo(2);
        assertThat(count("bookings", event)).isZero();
        assertThat(count("notification_outbox", event)).isZero();

        for (long unavailable : new long[]{
                event(Instant.now().minusSeconds(1), "50.00", 2, false),
                event(Instant.now().plusSeconds(86400), "50.00", 2, true),
                Long.MAX_VALUE}) {
            mvc.perform(post("/api/events/{id}/book", unavailable).header("Authorization", bearer(owner))
                            .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":1}"))
                    .andExpect(unavailable == Long.MAX_VALUE || deleted(unavailable)
                            ? status().isNotFound() : status().isConflict());
        }
    }

    @Test
    void confirmedBookingsBlockDeletionAndDateOrVenueChangesButAllowOtherUpdates() throws Exception {
        long owner = user();
        long event = event(Instant.now().plusSeconds(86400), "125.50", 10, false);
        mvc.perform(post("/api/events/{id}/book", event).header("Authorization", bearer(owner))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":2}"))
                .andExpect(status().isCreated());
        mvc.perform(delete("/api/events/{id}", event).header("Authorization", adminBearer()))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status").value(409));
        assertThat(deleted(event)).isFalse();

        Instant originalDate = jdbc.queryForObject("select starts_at from events where id = ?",
                OffsetDateTime.class, event).toInstant();
        mvc.perform(put("/api/events/{id}", event).header("Authorization", adminBearer())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(update(event, "New Venue", originalDate, "125.50")))
                .andExpect(status().isConflict());
        mvc.perform(put("/api/events/{id}", event).header("Authorization", adminBearer())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(update(event, "City Hall", originalDate.plusSeconds(3600), "125.50")))
                .andExpect(status().isConflict());
        mvc.perform(put("/api/events/{id}", event).header("Authorization", adminBearer())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(update(event, "City Hall", originalDate, "200.00")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.ticketPrice").value(200.00));
        assertThat(jdbc.queryForObject("select unit_price from bookings where event_id = ?",
                BigDecimal.class, event)).isEqualByComparingTo("125.50");
        assertThat(jdbc.queryForObject("select venue from events where id = ?", String.class, event))
                .isEqualTo("City Hall");
    }

    private String update(long eventId, String venue, Instant startsAt, String price) {
        String code = jdbc.queryForObject("select event_code from events where id = ?", String.class, eventId);
        return """
                {"eventCode":"%s","name":"Updated Event","venue":"%s","category":"CONCERT",
                 "startsAt":"%s","ticketPrice":%s}
                """.formatted(code, venue, startsAt, price);
    }

    private long user() {
        return jdbc.queryForObject("""
                insert into users (name, email, password_hash, role, created_at)
                values ('Booking Tester', ?, 'test-only-hash', 'USER', ?) returning id
                """, Long.class, UUID.randomUUID() + "@example.com", OffsetDateTime.now(ZoneOffset.UTC));
    }

    private long event(Instant startsAt, String price, int availableSeats, boolean deleted) {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        return jdbc.queryForObject("""
                insert into events (event_code, name, venue, category, starts_at, ticket_price,
                    currency, total_capacity, available_seats, created_at, deleted_at)
                values (?, 'Booking Event', 'City Hall', 'CONCERT', ?, ?, 'INR', ?, ?, ?, ?) returning id
                """, Long.class, "BOOK-" + UUID.randomUUID(), startsAt.atOffset(ZoneOffset.UTC),
                new BigDecimal(price), availableSeats, Math.max(availableSeats, 1), now, deleted ? now : null);
    }

    private boolean deleted(long eventId) {
        Boolean result = jdbc.queryForObject("select deleted_at is not null from events where id = ?", Boolean.class, eventId);
        return Boolean.TRUE.equals(result);
    }

    private int seats(long eventId) {
        return jdbc.queryForObject("select available_seats from events where id = ?", Integer.class, eventId);
    }

    private long count(String table, long eventId) {
        String sql = table.equals("notification_outbox")
                ? "select count(*) from notification_outbox where booking_id in (select id from bookings where event_id = ?)"
                : "select count(*) from bookings where event_id = ?";
        return jdbc.queryForObject(sql, Long.class, eventId);
    }

    private String bearer(long userId) {
        return bearer(userId, "USER");
    }

    private String adminBearer() {
        return bearer(1, "ADMIN");
    }

    private String bearer(long userId, String role) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().subject(Long.toString(userId)).issuedAt(now)
                .expiresAt(now.plusSeconds(300)).claim("role", role).build();
        return "Bearer " + tokens.encode(JwtEncoderParameters.from(
                JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }
}
