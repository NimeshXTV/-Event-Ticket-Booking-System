package com.ticketbooking;

import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@Import({TestcontainersConfiguration.class, BookingHistoryCancellationAcceptanceTest.TestClockConfiguration.class})
@SpringBootTest(properties = "spring.jpa.properties.hibernate.generate_statistics=true")
@AutoConfigureMockMvc
class BookingHistoryCancellationAcceptanceTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired JwtEncoder tokens;
    @Autowired EntityManagerFactory entityManagerFactory;
    @Autowired MutableClock clock;

    @BeforeEach
    void resetClock() { clock.reset(); }

    @Test
    void historyRequiresAuthenticationAndIsEmptyForAnOwnerWithoutBookings() throws Exception {
        long owner = user();
        long other = user();
        booking(other, event("Other Event"), 1, "25.00", Instant.now(), false);

        mvc.perform(get("/api/bookings/me"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.status").value(401));
        mvc.perform(get("/api/bookings/me").header("Authorization", bearer(owner)))
                .andExpect(status().isOk())
                .andExpect(content().json("[]"));
    }

    @Test
    void historyShowsBothStatusesAndDeletedEventWithPricesAndDeterministicOrder() throws Exception {
        long owner = user();
        long other = user();
        long firstEvent = event("First Event");
        long deletedEvent = event("Deleted Event");
        Instant sameTime = Instant.now().minusSeconds(3600);
        Instant olderTime = sameTime.minusSeconds(3600);
        long older = booking(owner, firstEvent, 3, "10.00", olderTime, false);
        long first = booking(owner, firstEvent, 1, "22.50", sameTime, false);
        long second = booking(owner, deletedEvent, 2, "125.50", sameTime, true);
        booking(other, firstEvent, 1, "99.00", sameTime.plusSeconds(1), false);
        jdbc.update("update events set ticket_price = 500.00 where id = ?", deletedEvent);
        jdbc.update("update events set deleted_at = ? where id = ?",
                OffsetDateTime.now(ZoneOffset.UTC), deletedEvent);

        mvc.perform(get("/api/bookings/me").header("Authorization", bearer(owner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$[0].id").value(second))
                .andExpect(jsonPath("$[0].event.id").value(deletedEvent))
                .andExpect(jsonPath("$[0].event.name").value("Deleted Event"))
                .andExpect(jsonPath("$[0].event.venue").value("City Hall"))
                .andExpect(jsonPath("$[0].event.category").value("CONCERT"))
                .andExpect(jsonPath("$[0].event.startsAt").exists())
                .andExpect(jsonPath("$[0].tickets").value(2))
                .andExpect(jsonPath("$[0].unitPrice").value(125.50))
                .andExpect(jsonPath("$[0].totalPrice").value(251.00))
                .andExpect(jsonPath("$[0].status").value("CANCELLED"))
                .andExpect(jsonPath("$[0].cancelledAt").exists())
                .andExpect(jsonPath("$[0].bookedAt").exists())
                .andExpect(jsonPath("$[1].id").value(first))
                .andExpect(jsonPath("$[1].status").value("CONFIRMED"))
                .andExpect(jsonPath("$[1].cancelledAt").doesNotExist())
                .andExpect(jsonPath("$[2].id").value(older));
    }

    @Test
    void historyLoadsManyEventsWithoutPerBookingQueries() throws Exception {
        long owner = user();
        for (int i = 0; i < 8; i++) {
            booking(owner, event("Event " + i), 1, "10.00", Instant.now().minusSeconds(i), false);
        }
        var stats = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
        stats.clear();

        mvc.perform(get("/api/bookings/me").header("Authorization", bearer(owner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(8));

        assertThat(stats.getPrepareStatementCount()).isLessThanOrEqualTo(2);
    }

    @Test
    void ownerCancelsAndInventoryHistoryPriceAndOutboxStayConsistent() throws Exception {
        long owner = user();
        long event = event("Cancellable Event", 4);
        long bookingId = book(event, owner, 2, null);
        Instant bookedAt = jdbc.queryForObject("select booked_at from bookings where id = ?",
                OffsetDateTime.class, bookingId).toInstant();

        mvc.perform(post("/api/bookings/{id}/cancel", bookingId)
                        .header("Authorization", bearer(owner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(bookingId))
                .andExpect(jsonPath("$.status").value("CANCELLED"))
                .andExpect(jsonPath("$.tickets").value(2))
                .andExpect(jsonPath("$.unitPrice").value(10.00))
                .andExpect(jsonPath("$.totalPrice").value(20.00))
                .andExpect(jsonPath("$.bookedAt").exists())
                .andExpect(jsonPath("$.cancelledAt").exists());

        assertThat(seats(event)).isEqualTo(4);
        assertThat(jdbc.queryForObject("select booked_at from bookings where id = ?",
                OffsetDateTime.class, bookingId).toInstant()).isEqualTo(bookedAt);
        assertThat(jdbc.queryForObject("select unit_price from bookings where id = ?",
                BigDecimal.class, bookingId)).isEqualByComparingTo("10.00");
        assertThat(notificationCount(bookingId, "BOOKING_CANCELLED")).isEqualTo(1);
        mvc.perform(get("/api/bookings/me").header("Authorization", bearer(owner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].status").value("CANCELLED"))
                .andExpect(jsonPath("$[0].cancelledAt").exists());
    }

    @Test
    void cancellationRequiresOwnerAndRejectsMissingOrAlreadyCancelledBooking() throws Exception {
        long owner = user();
        long other = user();
        long admin = user();
        long event = event("Owner Event", 2);
        long bookingId = book(event, owner, 1, null);

        mvc.perform(post("/api/bookings/{id}/cancel", bookingId))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.status").value(401));
        for (String token : new String[]{bearer(other), bearer(admin, "ADMIN")}) {
            mvc.perform(post("/api/bookings/{id}/cancel", bookingId)
                            .header("Authorization", token))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.status").value(403));
        }
        mvc.perform(post("/api/bookings/{id}/cancel", Long.MAX_VALUE)
                        .header("Authorization", bearer(owner)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.status").value(404));
        assertThat(seats(event)).isEqualTo(1);

        assertThat(cancelStatus(bookingId, owner)).isEqualTo(200);
        mvc.perform(post("/api/bookings/{id}/cancel", bookingId)
                        .header("Authorization", bearer(owner)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status").value(409));
        assertThat(seats(event)).isEqualTo(2);
        assertThat(notificationCount(bookingId, "BOOKING_CANCELLED")).isEqualTo(1);
    }

    @Test
    void cancellationAtOrAfterStartIsRejectedWithoutMutation() throws Exception {
        long owner = user();
        long event = event("Timed Event", 2);
        long bookingId = book(event, owner, 1, null);
        Instant startsAt = jdbc.queryForObject("select starts_at from events where id = ?",
                OffsetDateTime.class, event).toInstant();

        clock.set(startsAt);
        assertThat(cancelStatus(bookingId, owner)).isEqualTo(409);
        clock.advance(Duration.ofSeconds(1));
        assertThat(cancelStatus(bookingId, owner)).isEqualTo(409);
        assertThat(seats(event)).isEqualTo(1);
        assertThat(bookingStatus(bookingId)).isEqualTo("CONFIRMED");
        assertThat(notificationCount(bookingId, "BOOKING_CANCELLED")).isZero();
    }

    @Test
    void concurrentCancellationRestoresSeatsAndCreatesOutboxExactlyOnce() throws Exception {
        long owner = user();
        long event = event("Concurrent Cancel", 3);
        long bookingId = book(event, owner, 2, null);

        List<Integer> results = race(
                () -> cancelStatus(bookingId, owner),
                () -> cancelStatus(bookingId, owner));

        assertThat(results).containsExactlyInAnyOrder(200, 409);
        assertThat(seats(event)).isEqualTo(3);
        assertThat(bookingStatus(bookingId)).isEqualTo("CANCELLED");
        assertThat(notificationCount(bookingId, "BOOKING_CANCELLED")).isEqualTo(1);
    }

    @Test
    void cancellationRacingWithBookingPreservesInventoryAndOutboxCounts() throws Exception {
        long owner = user();
        long buyer = user();
        long event = event("Cancel Book Race", 1);
        long bookingId = book(event, owner, 1, null);

        List<Integer> results = race(
                () -> cancelStatus(bookingId, owner),
                () -> bookStatus(event, buyer, 1));

        assertThat(results.get(0)).isEqualTo(200);
        assertThat(results.get(1)).isIn(201, 409);
        assertThat(seats(event)).isEqualTo(results.get(1) == 201 ? 0 : 1);
        assertThat(countBookings(event)).isEqualTo(results.get(1) == 201 ? 2 : 1);
        assertThat(countOutbox(event)).isEqualTo(countBookings(event) + 1);
    }

    @Test
    void cancellationRacingWithSeatAdditionPreservesCapacityInvariant() throws Exception {
        long owner = user();
        long admin = user();
        long event = event("Cancel Add Race", 2);
        long bookingId = book(event, owner, 1, null);

        List<Integer> results = race(
                () -> cancelStatus(bookingId, owner),
                () -> mvc.perform(post("/api/events/{id}/add-seats", event)
                        .header("Authorization", bearer(admin, "ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"seats\":3}"))
                        .andReturn().getResponse().getStatus());

        assertThat(results).containsExactly(200, 200);
        assertThat(jdbc.queryForObject("select total_capacity from events where id = ?",
                Integer.class, event)).isEqualTo(5);
        assertThat(seats(event)).isEqualTo(5);
        assertThat(notificationCount(bookingId, "BOOKING_CANCELLED")).isEqualTo(1);
    }

    @Test
    void cancellationRacingWithDeletionOrRestrictedUpdateRespectsEventLock() throws Exception {
        long owner = user();
        long admin = user();
        long deleteEvent = event("Cancel Delete Race", 2);
        long deleteBooking = book(deleteEvent, owner, 1, null);
        List<Integer> deleteResults = race(
                () -> cancelStatus(deleteBooking, owner),
                () -> mvc.perform(delete("/api/events/{id}", deleteEvent)
                        .header("Authorization", bearer(admin, "ADMIN")))
                        .andReturn().getResponse().getStatus());
        assertThat(deleteResults.get(0)).isEqualTo(200);
        assertThat(deleteResults.get(1)).isIn(204, 409);
        assertThat(seats(deleteEvent)).isEqualTo(2);
        assertThat(notificationCount(deleteBooking, "BOOKING_CANCELLED")).isEqualTo(1);
        assertThat(jdbc.queryForObject("select deleted_at is not null from events where id = ?",
                Boolean.class, deleteEvent)).isEqualTo(deleteResults.get(1) == 204);

        long updateEvent = event("Cancel Update Race", 2);
        long updateBooking = book(updateEvent, owner, 1, null);
        String code = jdbc.queryForObject("select event_code from events where id = ?", String.class, updateEvent);
        Instant startsAt = jdbc.queryForObject("select starts_at from events where id = ?",
                OffsetDateTime.class, updateEvent).toInstant();
        String update = """
                {"eventCode":"%s","name":"Changed","venue":"New Venue","category":"CONCERT",
                 "startsAt":"%s","ticketPrice":10.00}
                """.formatted(code, startsAt.plusSeconds(3600));
        List<Integer> updateResults = race(
                () -> cancelStatus(updateBooking, owner),
                () -> mvc.perform(put("/api/events/{id}", updateEvent)
                        .header("Authorization", bearer(admin, "ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content(update))
                        .andReturn().getResponse().getStatus());
        assertThat(updateResults.get(0)).isEqualTo(200);
        assertThat(updateResults.get(1)).isIn(200, 409);
        assertThat(seats(updateEvent)).isEqualTo(2);
        assertThat(notificationCount(updateBooking, "BOOKING_CANCELLED")).isEqualTo(1);
    }

    @Test
    void cancellationOutboxFailureRollsBackInventoryAndBookingState() throws Exception {
        long owner = user();
        long event = event("Rollback Event", 2);
        long bookingId = book(event, owner, 1, null);
        jdbc.execute("alter table notification_outbox add constraint reject_cancelled_for_test "
                + "check (notification_type <> 'BOOKING_CANCELLED') not valid");
        try {
            assertThatThrownBy(() -> cancelStatus(bookingId, owner))
                    .hasCauseInstanceOf(DataIntegrityViolationException.class);
        } finally {
            jdbc.execute("alter table notification_outbox drop constraint reject_cancelled_for_test");
        }
        assertThat(seats(event)).isEqualTo(1);
        assertThat(bookingStatus(bookingId)).isEqualTo("CONFIRMED");
        assertThat(jdbc.queryForObject("select cancelled_at from bookings where id = ?",
                OffsetDateTime.class, bookingId)).isNull();
        assertThat(notificationCount(bookingId, "BOOKING_CANCELLED")).isZero();
    }

    @Test
    void cancellationDoesNotChangeStoredSuccessfulIdempotencyResponse() throws Exception {
        long owner = user();
        long event = event("Idempotent Cancel", 2);
        var first = mvc.perform(post("/api/events/{id}/book", event)
                .header("Authorization", bearer(owner)).header("Idempotency-Key", "cancel-replay")
                .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":1}"))
                .andExpect(status().isCreated()).andReturn();
        long bookingId = jdbc.queryForObject("select id from bookings where event_id = ?",
                Long.class, event);
        assertThat(cancelStatus(bookingId, owner)).isEqualTo(200);

        var replay = mvc.perform(post("/api/events/{id}/book", event)
                .header("Authorization", bearer(owner)).header("Idempotency-Key", "cancel-replay")
                .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":1}"))
                .andExpect(status().isCreated()).andReturn();
        assertThat(replay.getResponse().getContentAsString())
                .isEqualTo(first.getResponse().getContentAsString());
        assertThat(bookingStatus(bookingId)).isEqualTo("CANCELLED");
        assertThat(seats(event)).isEqualTo(2);
        assertThat(countBookings(event)).isEqualTo(1);
        assertThat(notificationCount(bookingId, "BOOKING_CONFIRMED")).isEqualTo(1);
        assertThat(notificationCount(bookingId, "BOOKING_CANCELLED")).isEqualTo(1);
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

    private long book(long event, long user, int tickets, String key) throws Exception {
        var request = post("/api/events/{id}/book", event)
                .header("Authorization", bearer(user))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"tickets\":" + tickets + "}");
        if (key != null) request.header("Idempotency-Key", key);
        mvc.perform(request).andExpect(status().isCreated());
        return jdbc.queryForObject("select max(id) from bookings where event_id = ? and user_id = ?",
                Long.class, event, user);
    }

    private int bookStatus(long event, long user, int tickets) throws Exception {
        return mvc.perform(post("/api/events/{id}/book", event)
                .header("Authorization", bearer(user))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"tickets\":" + tickets + "}"))
                .andReturn().getResponse().getStatus();
    }

    private int cancelStatus(long bookingId, long user) throws Exception {
        return mvc.perform(post("/api/bookings/{id}/cancel", bookingId)
                .header("Authorization", bearer(user)))
                .andReturn().getResponse().getStatus();
    }

    private int seats(long event) {
        return jdbc.queryForObject("select available_seats from events where id = ?", Integer.class, event);
    }

    private String bookingStatus(long booking) {
        return jdbc.queryForObject("select status from bookings where id = ?", String.class, booking);
    }

    private long notificationCount(long booking, String type) {
        return jdbc.queryForObject("""
                select count(*) from notification_outbox
                where booking_id = ? and notification_type = ?
                """, Long.class, booking, type);
    }

    private long countBookings(long event) {
        return jdbc.queryForObject("select count(*) from bookings where event_id = ?", Long.class, event);
    }

    private long countOutbox(long event) {
        return jdbc.queryForObject("""
                select count(*) from notification_outbox
                where booking_id in (select id from bookings where event_id = ?)
                """, Long.class, event);
    }

    private long user() {
        return jdbc.queryForObject("""
                insert into users (name, email, password_hash, role, created_at)
                values ('History Tester', ?, 'test-only-hash', 'USER', ?) returning id
                """, Long.class, UUID.randomUUID() + "@example.com", OffsetDateTime.now(ZoneOffset.UTC));
    }

    private long event(String name) { return event(name, 20); }

    private long event(String name, int capacity) {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        return jdbc.queryForObject("""
                insert into events (event_code, name, venue, category, starts_at, ticket_price,
                    currency, total_capacity, available_seats, created_at)
                values (?, ?, 'City Hall', 'CONCERT', ?, 10.00, 'INR', ?, ?, ?) returning id
                """, Long.class, "HIST-" + UUID.randomUUID(), name, now.plusDays(3),
                capacity, capacity, now);
    }

    private long booking(long user, long event, int tickets, String price, Instant bookedAt,
                         boolean cancelled) {
        BigDecimal unitPrice = new BigDecimal(price);
        return jdbc.queryForObject("""
                insert into bookings (user_id, event_id, ticket_quantity, unit_price, total_price,
                    currency, status, booked_at, cancelled_at)
                values (?, ?, ?, ?, ?, 'INR', ?, ?, ?) returning id
                """, Long.class, user, event, tickets, unitPrice,
                unitPrice.multiply(BigDecimal.valueOf(tickets)), cancelled ? "CANCELLED" : "CONFIRMED",
                bookedAt.atOffset(ZoneOffset.UTC), cancelled ? OffsetDateTime.now(ZoneOffset.UTC) : null);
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
        @Bean @Primary MutableClock cancellationClock() { return new MutableClock(); }
    }

    static class MutableClock extends Clock {
        private volatile Instant now = Instant.now();
        void reset() { now = Instant.now(); }
        void set(Instant time) { now = time; }
        void advance(Duration duration) { now = now.plus(duration); }
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
    }
}
