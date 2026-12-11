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
import org.springframework.test.web.servlet.MvcResult;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class BookingIdempotencyAcceptanceTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired JwtEncoder tokens;

    @Test
    void firstRequestAndSequentialReplayReturnIdenticalResponseWithoutSideEffects() throws Exception {
        long user = user();
        long event = event(5);

        MvcResult first = book(event, user, 2, "repeat-1");
        MvcResult replay = book(event, user, 2, "repeat-1");

        assertThat(first.getResponse().getStatus()).isEqualTo(201);
        assertThat(replay.getResponse().getStatus()).isEqualTo(201);
        assertThat(replay.getResponse().getContentAsString())
                .isEqualTo(first.getResponse().getContentAsString());
        assertThat(seats(event)).isEqualTo(3);
        assertThat(count("bookings", event)).isEqualTo(1);
        assertThat(count("notification_outbox", event)).isEqualTo(1);
        assertThat(idempotencyCount(user, "repeat-1")).isEqualTo(1);
    }

    @Test
    void activeKeyRejectsDifferentFingerprintAndOtherKeysRemainIndependent() throws Exception {
        long user = user();
        long event = event(8);
        long otherEvent = event(3);
        assertThat(book(event, user, 1, "shared").getResponse().getStatus()).isEqualTo(201);

        assertThat(book(event, user, 2, "shared").getResponse().getStatus()).isEqualTo(409);
        assertThat(book(otherEvent, user, 1, "shared").getResponse().getStatus()).isEqualTo(409);
        assertThat(seats(otherEvent)).isEqualTo(3);
        assertThat(count("bookings", otherEvent)).isZero();
        assertThat(book(event, user, 1, "different").getResponse().getStatus()).isEqualTo(201);
        assertThat(book(event, user, 1, null).getResponse().getStatus()).isEqualTo(201);
        assertThat(book(event, user, 1, null).getResponse().getStatus()).isEqualTo(201);
        assertThat(count("bookings", event)).isEqualTo(4);
        assertThat(count("notification_outbox", event)).isEqualTo(4);
        assertThat(seats(event)).isEqualTo(4);
    }

    @Test
    void sameKeyIsScopedToAuthenticatedUser() throws Exception {
        long firstUser = user();
        long secondUser = user();
        long event = event(3);

        assertThat(book(event, firstUser, 1, "same-key").getResponse().getStatus()).isEqualTo(201);
        assertThat(book(event, secondUser, 1, "same-key").getResponse().getStatus()).isEqualTo(201);
        assertThat(idempotencyCount(firstUser, "same-key")).isEqualTo(1);
        assertThat(idempotencyCount(secondUser, "same-key")).isEqualTo(1);
        assertThat(count("bookings", event)).isEqualTo(2);
        assertThat(seats(event)).isEqualTo(1);
    }

    @Test
    void invalidKeysReturnProblemDetailBeforeBooking() throws Exception {
        long user = user();
        long event = event(3);
        for (String key : new String[]{"", "   ", "x".repeat(129)}) {
            MvcResult result = book(event, user, 1, key);
            assertThat(result.getResponse().getStatus()).isEqualTo(400);
            assertThat(result.getResponse().getContentAsString()).contains("\"status\":400");
        }
        assertThat(book(event, user, 1, "x".repeat(128)).getResponse().getStatus()).isEqualTo(201);
        assertThat(count("bookings", event)).isEqualTo(1);
        assertThat(seats(event)).isEqualTo(2);
    }

    private MvcResult book(long event, long userId, int tickets, String key) throws Exception {
        var request = post("/api/events/{id}/book", event)
                .header("Authorization", bearer(userId))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"tickets\":" + tickets + "}");
        if (key != null) request.header("Idempotency-Key", key);
        return mvc.perform(request).andReturn();
    }

    private long user() {
        return jdbc.queryForObject("""
                insert into users (name, email, password_hash, role, created_at)
                values ('Idempotency Tester', ?, 'test-only-hash', 'USER', ?) returning id
                """, Long.class, UUID.randomUUID() + "@example.com", OffsetDateTime.now(ZoneOffset.UTC));
    }

    private long event(int availableSeats) {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        return jdbc.queryForObject("""
                insert into events (event_code, name, venue, category, starts_at, ticket_price,
                    currency, total_capacity, available_seats, created_at)
                values (?, 'Idempotency Event', 'City Hall', 'CONCERT', ?, ?, 'INR', ?, ?, ?) returning id
                """, Long.class, "IDEMP-" + UUID.randomUUID(), now.plusDays(3),
                new BigDecimal("125.50"), availableSeats, availableSeats, now);
    }

    private int seats(long event) {
        return jdbc.queryForObject("select available_seats from events where id = ?", Integer.class, event);
    }

    private long count(String table, long event) {
        String sql = table.equals("notification_outbox")
                ? "select count(*) from notification_outbox where booking_id in (select id from bookings where event_id = ?)"
                : "select count(*) from bookings where event_id = ?";
        return jdbc.queryForObject(sql, Long.class, event);
    }

    private long idempotencyCount(long user, String key) {
        return jdbc.queryForObject("select count(*) from booking_idempotency where user_id = ? and idempotency_key = ?",
                Long.class, user, key);
    }

    private String bearer(long userId) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().subject(Long.toString(userId)).issuedAt(now)
                .expiresAt(now.plusSeconds(300)).claim("role", "USER").build();
        return "Bearer " + tokens.encode(JwtEncoderParameters.from(
                JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }
}
