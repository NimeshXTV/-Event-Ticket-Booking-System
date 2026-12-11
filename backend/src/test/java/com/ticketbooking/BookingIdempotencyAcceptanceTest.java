package com.ticketbooking;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.Clock;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.UUID;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

@Import({TestcontainersConfiguration.class, BookingIdempotencyAcceptanceTest.TestClockConfiguration.class})
@SpringBootTest
@AutoConfigureMockMvc
class BookingIdempotencyAcceptanceTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired JwtEncoder tokens;
    @Autowired MutableClock clock;

    @BeforeEach
    void resetClock() { clock.reset(); }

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
        assertThat(jdbc.queryForObject("""
                select response_payload from booking_idempotency
                where user_id = ? and idempotency_key = ?
                """, String.class, user, "repeat-1"))
                .isEqualTo(first.getResponse().getContentAsString());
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
            assertThat(idempotencyCount(user, key)).isZero();
        }
        assertThat(book(event, user, 1, "x".repeat(128)).getResponse().getStatus()).isEqualTo(201);
        assertThat(count("bookings", event)).isEqualTo(1);
        assertThat(seats(event)).isEqualTo(2);
    }

    @Test
    void concurrentIdenticalRequestsReturnOneBookingAndOneOutboxRecord() throws Exception {
        long user = user();
        long event = event(2);

        List<MvcResult> results = race(
                () -> book(event, user, 2, "concurrent-identical"),
                () -> book(event, user, 2, "concurrent-identical"));

        assertThat(results).extracting(result -> result.getResponse().getStatus())
                .containsExactly(201, 201);
        assertThat(results.get(0).getResponse().getContentAsString())
                .isEqualTo(results.get(1).getResponse().getContentAsString());
        assertThat(count("bookings", event)).isEqualTo(1);
        assertThat(count("notification_outbox", event)).isEqualTo(1);
        assertThat(idempotencyCount(user, "concurrent-identical")).isEqualTo(1);
        assertThat(seats(event)).isZero();
    }

    @Test
    void concurrentDifferentFingerprintsHaveOneWinnerAndOneConflict() throws Exception {
        long user = user();
        long event = event(3);

        List<MvcResult> results = race(
                () -> book(event, user, 1, "concurrent-conflict"),
                () -> book(event, user, 2, "concurrent-conflict"));

        assertThat(results).extracting(result -> result.getResponse().getStatus())
                .containsExactlyInAnyOrder(201, 409);
        assertThat(results.stream().filter(result -> result.getResponse().getStatus() == 409)
                .findFirst().orElseThrow().getResponse().getContentAsString())
                .contains("\"status\":409");
        assertThat(count("bookings", event)).isEqualTo(1);
        assertThat(count("notification_outbox", event)).isEqualTo(1);
        assertThat(idempotencyCount(user, "concurrent-conflict")).isEqualTo(1);
        int booked = jdbc.queryForObject("select ticket_quantity from bookings where event_id = ?",
                Integer.class, event);
        assertThat(seats(event)).isEqualTo(3 - booked);
    }

    @Test
    void expiredKeyCanBeReusedSafelyByConcurrentRequests() throws Exception {
        long user = user();
        long event = event(6);
        MvcResult original = book(event, user, 1, "expires");
        assertThat(original.getResponse().getStatus()).isEqualTo(201);
        assertThat(jdbc.queryForObject("""
                select extract(epoch from expires_at - created_at)::bigint
                from booking_idempotency where user_id = ? and idempotency_key = ?
                """, Long.class, user, "expires")).isEqualTo(86400L);

        clock.advance(Duration.ofHours(24));
        List<MvcResult> results = race(
                () -> book(event, user, 2, "expires"),
                () -> book(event, user, 2, "expires"));

        assertThat(results).extracting(result -> result.getResponse().getStatus())
                .containsExactly(201, 201);
        assertThat(results.get(0).getResponse().getContentAsString())
                .isEqualTo(results.get(1).getResponse().getContentAsString())
                .isNotEqualTo(original.getResponse().getContentAsString());
        assertThat(count("bookings", event)).isEqualTo(2);
        assertThat(count("notification_outbox", event)).isEqualTo(2);
        assertThat(idempotencyCount(user, "expires")).isEqualTo(1);
        assertThat(seats(event)).isEqualTo(3);
    }

    @Test
    void failedBookingDoesNotConsumeKeyAndCanBeRetriedAfterAddingSeats() throws Exception {
        long user = user();
        long event = event(1);
        assertThat(book(event, user, 2, "retry-after-failure").getResponse().getStatus())
                .isEqualTo(409);
        assertThat(idempotencyCount(user, "retry-after-failure")).isZero();
        assertThat(count("bookings", event)).isZero();
        assertThat(count("notification_outbox", event)).isZero();
        assertThat(seats(event)).isEqualTo(1);

        mvc.perform(post("/api/events/{id}/add-seats", event)
                .header("Authorization", bearer(user, "ADMIN"))
                .contentType(MediaType.APPLICATION_JSON).content("{\"seats\":1}"))
                .andExpect(result -> assertThat(result.getResponse().getStatus()).isEqualTo(200));
        assertThat(book(event, user, 2, "retry-after-failure").getResponse().getStatus())
                .isEqualTo(201);
        assertThat(idempotencyCount(user, "retry-after-failure")).isEqualTo(1);
        assertThat(count("bookings", event)).isEqualTo(1);
        assertThat(count("notification_outbox", event)).isEqualTo(1);
        assertThat(seats(event)).isZero();
    }

    @Test
    void replayUsesOriginalResponseAfterEventPriceAndNameChange() throws Exception {
        long user = user();
        long event = event(3);
        MvcResult original = book(event, user, 1, "original-response");
        assertThat(original.getResponse().getStatus()).isEqualTo(201);
        String code = jdbc.queryForObject("select event_code from events where id = ?", String.class, event);
        OffsetDateTime startsAt = jdbc.queryForObject("select starts_at from events where id = ?",
                OffsetDateTime.class, event);
        String update = """
                {"eventCode":"%s","name":"Changed Name","venue":"City Hall","category":"CONCERT",
                 "startsAt":"%s","ticketPrice":999.00}
                """.formatted(code, startsAt);
        mvc.perform(put("/api/events/{id}", event).header("Authorization", bearer(user, "ADMIN"))
                .contentType(MediaType.APPLICATION_JSON).content(update))
                .andExpect(result -> assertThat(result.getResponse().getStatus()).isEqualTo(200));

        MvcResult replay = book(event, user, 1, "original-response");
        assertThat(replay.getResponse().getStatus()).isEqualTo(201);
        assertThat(replay.getResponse().getContentAsString())
                .isEqualTo(original.getResponse().getContentAsString());
        assertThat(count("bookings", event)).isEqualTo(1);
        assertThat(count("notification_outbox", event)).isEqualTo(1);
        assertThat(seats(event)).isEqualTo(2);
    }

    @Test
    void idempotencyPersistenceFailureRollsBackBookingInventoryAndOutbox() {
        long user = user();
        long event = event(2);
        jdbc.execute("alter table booking_idempotency add constraint reject_response_for_test "
                + "check (response_status <> 201) not valid");
        try {
            assertThatThrownBy(() -> book(event, user, 1, "rollback"))
                    .hasCauseInstanceOf(DataIntegrityViolationException.class);
        } finally {
            jdbc.execute("alter table booking_idempotency drop constraint reject_response_for_test");
        }
        assertThat(seats(event)).isEqualTo(2);
        assertThat(count("bookings", event)).isZero();
        assertThat(count("notification_outbox", event)).isZero();
        assertThat(idempotencyCount(user, "rollback")).isZero();
    }

    private List<MvcResult> race(Callable<MvcResult> first, Callable<MvcResult> second) throws Exception {
        CountDownLatch start = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var firstResult = executor.submit(() -> { start.await(); return first.call(); });
            var secondResult = executor.submit(() -> { start.await(); return second.call(); });
            start.countDown();
            return List.of(firstResult.get(20, TimeUnit.SECONDS), secondResult.get(20, TimeUnit.SECONDS));
        }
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

    private String bearer(long userId) { return bearer(userId, "USER"); }

    private String bearer(long userId, String role) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().subject(Long.toString(userId)).issuedAt(now)
                .expiresAt(now.plusSeconds(300)).claim("role", role).build();
        return "Bearer " + tokens.encode(JwtEncoderParameters.from(
                JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }

    @TestConfiguration
    static class TestClockConfiguration {
        @Bean @Primary MutableClock idempotencyClock() { return new MutableClock(); }
    }

    static class MutableClock extends Clock {
        private volatile Instant now = Instant.now();

        void reset() { now = Instant.now(); }
        void advance(Duration duration) { now = now.plus(duration); }
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
    }
}
