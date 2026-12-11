package com.ticketbooking;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.dao.DataIntegrityViolationException;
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
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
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
                        .content("{\"tickets\":2,\"userId\":" + other + ",\"unitPrice\":0}"))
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
                + "and status = 'PENDING' and attempt_count = 0 and payload->>'tickets' = '2' "
                + "and next_attempt_at is not null and created_at is not null and lease_owner is null "
                + "and lease_expires_at is null and claim_token is null and sent_at is null", Long.class, event))
                .isEqualTo(1L);
        long bookingId = jdbc.queryForObject("select id from bookings where event_id = ?", Long.class, event);
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        assertThatThrownBy(() -> jdbc.update("""
                insert into notification_outbox
                    (booking_id, notification_type, payload, status, attempt_count, next_attempt_at, created_at)
                values (?, 'BOOKING_CONFIRMED', '{}'::jsonb, 'PENDING', 0, ?, ?)
                """, bookingId, now, now))
                .isInstanceOf(DataIntegrityViolationException.class);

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
                event(Instant.now(), "50.00", 2, false),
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

    @Test
    void competingBookingsNeverOversellAndPersistExactlyOneWinner() throws Exception {
        long firstUser = user();
        long secondUser = user();
        long event = event(Instant.now().plusSeconds(86400), "10.00", 3, false);
        List<Integer> results = race(
                () -> bookStatus(event, firstUser, 2),
                () -> bookStatus(event, secondUser, 2));
        assertThat(results).containsExactlyInAnyOrder(201, 409);
        assertThat(seats(event)).isEqualTo(1);
        assertThat(count("bookings", event)).isEqualTo(1);
        assertThat(jdbc.queryForObject("select sum(ticket_quantity) from bookings where event_id = ?",
                Integer.class, event)).isEqualTo(2);
        assertThat(count("notification_outbox", event)).isEqualTo(1);
    }

    @Test
    void bookingAndSeatAdditionPreserveTheSerializedInventoryTotal() throws Exception {
        long owner = user();
        long admin = user();
        long event = event(Instant.now().plusSeconds(86400), "10.00", 1, false);
        List<Integer> results = race(
                () -> bookStatus(event, owner, 2),
                () -> mvc.perform(post("/api/events/{id}/add-seats", event)
                        .header("Authorization", bearer(admin, "ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"seats\":2}"))
                        .andReturn().getResponse().getStatus());
        assertThat(results.get(1)).isEqualTo(200);
        assertThat(results.get(0)).isIn(201, 409);
        int booked = jdbc.queryForObject("select coalesce(sum(ticket_quantity), 0) from bookings where event_id = ?",
                Integer.class, event);
        assertThat(booked).isEqualTo(results.get(0) == 201 ? 2 : 0);
        assertThat(seats(event)).isEqualTo(3 - booked);
        assertThat(count("notification_outbox", event)).isEqualTo(count("bookings", event));
    }

    @Test
    void bookingRacingWithDeletionHasOneValidSerializedOutcome() throws Exception {
        long owner = user();
        long admin = user();
        long event = event(Instant.now().plusSeconds(86400), "10.00", 1, false);
        List<Integer> results = race(
                () -> bookStatus(event, owner, 1),
                () -> mvc.perform(delete("/api/events/{id}", event)
                        .header("Authorization", bearer(admin, "ADMIN")))
                        .andReturn().getResponse().getStatus());
        assertThat(results).isIn(List.of(201, 409), List.of(404, 204));
        assertThat(count("bookings", event)).isEqualTo(results.get(0) == 201 ? 1 : 0);
        assertThat(count("notification_outbox", event)).isEqualTo(count("bookings", event));
        assertThat(deleted(event)).isEqualTo(results.get(1) == 204);
        assertThat(seats(event)).isEqualTo(results.get(0) == 201 ? 0 : 1);
    }

    @Test
    void bookingRacingWithVenueAndDateChangesRespectsTheEventLock() throws Exception {
        for (boolean changeDate : new boolean[]{false, true}) {
            long owner = user();
            long admin = user();
            long event = event(Instant.now().plusSeconds(86400), "10.00", 1, false);
            Instant originalDate = jdbc.queryForObject("select starts_at from events where id = ?",
                    OffsetDateTime.class, event).toInstant();
            String changedVenue = changeDate ? "City Hall" : "New Venue";
            Instant changedDate = changeDate ? originalDate.plusSeconds(3600) : originalDate;
            List<Integer> results = race(
                    () -> bookStatus(event, owner, 1),
                    () -> mvc.perform(put("/api/events/{id}", event)
                            .header("Authorization", bearer(admin, "ADMIN"))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(update(event, changedVenue, changedDate, "10.00")))
                            .andReturn().getResponse().getStatus());
            assertThat(results.get(0)).isEqualTo(201);
            assertThat(results.get(1)).isIn(200, 409);
            assertThat(count("bookings", event)).isEqualTo(1);
            assertThat(count("notification_outbox", event)).isEqualTo(1);
            assertThat(seats(event)).isZero();
            assertThat(jdbc.queryForObject("select venue from events where id = ?", String.class, event))
                    .isEqualTo(results.get(1) == 200 ? changedVenue : "City Hall");
            assertThat(jdbc.queryForObject("select starts_at from events where id = ?",
                    OffsetDateTime.class, event).toInstant())
                    .isEqualTo(results.get(1) == 200 ? changedDate : originalDate);
        }
    }

    @Test
    void fractionalAndStringTicketQuantitiesAreRejectedWithoutSideEffects() throws Exception {
        long owner = user();
        long event = event(Instant.now().plusSeconds(86400), "10.00", 5, false);
        for (String body : new String[]{"{\"tickets\":1.5}", "{\"tickets\":\"2\"}"}) {
            mvc.perform(post("/api/events/{id}/book", event)
                            .header("Authorization", bearer(owner))
                            .contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.status").value(400));
        }
        assertThat(seats(event)).isEqualTo(5);
        assertThat(count("bookings", event)).isZero();
        assertThat(count("notification_outbox", event)).isZero();
    }

    @Test
    void outboxDatabaseFailureRollsBackBookingAndSeatDeduction() {
        long owner = user();
        long event = event(Instant.now().plusSeconds(86400), "10.00", 4, false);
        jdbc.execute("alter table notification_outbox add constraint reject_pending_for_test "
                + "check (status <> 'PENDING') not valid");
        try {
            assertThatThrownBy(() -> mvc.perform(post("/api/events/{id}/book", event)
                            .header("Authorization", bearer(owner))
                            .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":2}")))
                    .hasCauseInstanceOf(DataIntegrityViolationException.class);
        } finally {
            jdbc.execute("alter table notification_outbox drop constraint reject_pending_for_test");
        }
        assertThat(seats(event)).isEqualTo(4);
        assertThat(count("bookings", event)).isZero();
        assertThat(count("notification_outbox", event)).isZero();
    }

    @Test
    void bookingPriceSnapshotSurvivesLaterEventPriceChange() throws Exception {
        long owner = user();
        long admin = user();
        long event = event(Instant.now().plusSeconds(86400), "125.50", 4, false);
        assertThat(bookStatus(event, owner, 2)).isEqualTo(201);
        Instant startsAt = jdbc.queryForObject("select starts_at from events where id = ?",
                OffsetDateTime.class, event).toInstant();
        mvc.perform(put("/api/events/{id}", event)
                        .header("Authorization", bearer(admin, "ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(update(event, "City Hall", startsAt, "200.00")))
                .andExpect(status().isOk());
        assertThat(bookStatus(event, owner, 1)).isEqualTo(201);
        var prices = jdbc.queryForList("select unit_price from bookings where event_id = ? order by id",
                BigDecimal.class, event);
        assertThat(prices).containsExactly(new BigDecimal("125.50"), new BigDecimal("200.00"));
        assertThat(jdbc.queryForList("select total_price from bookings where event_id = ? order by id",
                BigDecimal.class, event))
                .containsExactly(new BigDecimal("251.00"), new BigDecimal("200.00"));
    }

    @Test
    void maximumSupportedPriceAndQuantityFitBookingMonetaryPrecision() throws Exception {
        long owner = user();
        long event = event(Instant.now().plusSeconds(86400), "9999999999.99", Integer.MAX_VALUE, false);
        assertThat(bookStatus(event, owner, Integer.MAX_VALUE)).isEqualTo(201);
        assertThat(seats(event)).isZero();
        BigDecimal expected = new BigDecimal("9999999999.99")
                .multiply(BigDecimal.valueOf(Integer.MAX_VALUE));
        assertThat(jdbc.queryForObject("select total_price from bookings where event_id = ?",
                BigDecimal.class, event)).isEqualByComparingTo(expected);
    }

    private List<Integer> race(Callable<Integer> first, Callable<Integer> second) throws Exception {
        CountDownLatch start = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var firstResult = executor.submit(() -> { start.await(); return first.call(); });
            var secondResult = executor.submit(() -> { start.await(); return second.call(); });
            start.countDown();
            return List.of(firstResult.get(20, TimeUnit.SECONDS), secondResult.get(20, TimeUnit.SECONDS));
        }
    }

    private int bookStatus(long event, long userId, int tickets) throws Exception {
        return mvc.perform(post("/api/events/{id}/book", event)
                .header("Authorization", bearer(userId))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"tickets\":" + tickets + "}"))
                .andReturn().getResponse().getStatus();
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
