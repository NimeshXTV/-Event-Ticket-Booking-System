package com.ticketbooking;

import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.web.servlet.MockMvc;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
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

@Import({TestcontainersConfiguration.class, EventCatalogCacheAcceptanceTest.TestClockConfiguration.class})
@SpringBootTest(properties = "spring.jpa.properties.hibernate.generate_statistics=true")
@AutoConfigureMockMvc
class EventCatalogCacheAcceptanceTest {
    private static final String GENERATION = "event-ticket-booking:catalog:v1:generation";

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired StringRedisTemplate redis;
    @Autowired JwtEncoder tokens;
    @Autowired EntityManagerFactory entityManagerFactory;
    @Autowired MutableClock clock;

    @BeforeEach
    void reset() {
        clock.reset();
        jdbc.update("delete from notification_outbox");
        jdbc.update("delete from booking_idempotency");
        jdbc.update("delete from bookings");
        jdbc.update("delete from events");
        redis.opsForValue().increment(GENERATION);
    }

    @Test
    void cacheMissThenHitAvoidsCatalogDatabaseQueries() throws Exception {
        long event = event("First Event", 100, clock.instant().plusSeconds(3600));
        var stats = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
        stats.clear();
        mvc.perform(get("/api/events").header("Authorization", bearer("USER")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.content[0].id").value(event));
        assertThat(stats.getPrepareStatementCount()).isGreaterThan(0);

        stats.clear();
        mvc.perform(get("/api/events").header("Authorization", bearer("USER")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.content[0].id").value(event));
        assertThat(stats.getPrepareStatementCount()).isZero();
    }

    @Test
    void paginationAndSortingUseIndependentCacheEntries() throws Exception {
        long first = event("Alpha", 10, clock.instant().plusSeconds(3600));
        long second = event("Beta", 30, clock.instant().plusSeconds(7200));
        event("Gamma", 20, clock.instant().plusSeconds(10800));

        mvc.perform(get("/api/events").header("Authorization", bearer("USER"))
                        .param("page", "0").param("size", "1"))
                .andExpect(jsonPath("$.content[0].id").value(first));
        mvc.perform(get("/api/events").header("Authorization", bearer("USER"))
                        .param("page", "1").param("size", "1"))
                .andExpect(jsonPath("$.content[0].id").value(second));
        mvc.perform(get("/api/events").header("Authorization", bearer("USER"))
                        .param("page", "0").param("size", "1")
                        .param("sortBy", "ticketPrice").param("direction", "desc"))
                .andExpect(jsonPath("$.content[0].id").value(second));
    }

    @Test
    void ttlExpiryRefreshesPageFromPostgresql() throws Exception {
        long event = event("Before", 100, clock.instant().plusSeconds(3600));
        mvc.perform(get("/api/events").header("Authorization", bearer("USER")))
                .andExpect(jsonPath("$.content[0].name").value("Before"));
        jdbc.update("update events set name = 'After' where id = ?", event);
        mvc.perform(get("/api/events").header("Authorization", bearer("USER")))
                .andExpect(jsonPath("$.content[0].name").value("Before"));

        clock.advance(Duration.ofSeconds(60));
        mvc.perform(get("/api/events").header("Authorization", bearer("USER")))
                .andExpect(jsonPath("$.content[0].name").value("After"));
    }

    @Test
    void cachedPageExpiresWhenAnyUpcomingEventStartsEvenIfOutsidePage() throws Exception {
        long later = event("Later", 100, clock.instant().plusSeconds(3600));
        event("Starting Soon", 200, clock.instant().plusSeconds(2));
        mvc.perform(get("/api/events").header("Authorization", bearer("USER"))
                        .param("size", "1").param("sortBy", "ticketPrice").param("direction", "asc"))
                .andExpect(jsonPath("$.totalElements").value(2))
                .andExpect(jsonPath("$.content[0].id").value(later));

        clock.advance(Duration.ofSeconds(2));
        mvc.perform(get("/api/events").header("Authorization", bearer("USER"))
                        .param("size", "1").param("sortBy", "ticketPrice").param("direction", "asc"))
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].id").value(later));
    }

    @Test
    void searchAlwaysQueriesPostgresql() throws Exception {
        long event = event("Before Search", 100, clock.instant().plusSeconds(3600));
        mvc.perform(get("/api/events/search").header("Authorization", bearer("USER")))
                .andExpect(jsonPath("$.content[0].name").value("Before Search"));
        jdbc.update("update events set name = 'After Search' where id = ?", event);
        var stats = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
        stats.clear();
        mvc.perform(get("/api/events/search").header("Authorization", bearer("USER")))
                .andExpect(jsonPath("$.content[0].name").value("After Search"));
        assertThat(stats.getPrepareStatementCount()).isGreaterThan(0);
    }

    @Test
    void eventMutationsInvalidateEveryCachedPageAndSort() throws Exception {
        long existing = event("Original", 100, clock.instant().plusSeconds(3600));
        warmCatalog();
        mvc.perform(get("/api/events").header("Authorization", bearer("USER"))
                .param("sortBy", "name")).andExpect(status().isOk());
        long generation = generation();

        mvc.perform(post("/api/events").header("Authorization", bearer("ADMIN"))
                .contentType(MediaType.APPLICATION_JSON).content(eventJson("NEW", "New", 200, 10)))
                .andExpect(status().isCreated());
        assertThat(generation()).isEqualTo(generation + 1);
        mvc.perform(get("/api/events").header("Authorization", bearer("USER")))
                .andExpect(jsonPath("$.totalElements").value(2));
        mvc.perform(get("/api/events").header("Authorization", bearer("USER"))
                .param("sortBy", "name")).andExpect(jsonPath("$.totalElements").value(2));

        generation = generation();
        mvc.perform(put("/api/events/{id}", existing).header("Authorization", bearer("ADMIN"))
                .contentType(MediaType.APPLICATION_JSON).content(eventJson("UPDATED", "Updated", 150, null)))
                .andExpect(status().isOk());
        assertThat(generation()).isEqualTo(generation + 1);
        mvc.perform(get("/api/events").header("Authorization", bearer("USER")))
                .andExpect(jsonPath("$.content[0].name").value("Updated"));

        generation = generation();
        mvc.perform(post("/api/events/{id}/add-seats", existing).header("Authorization", bearer("ADMIN"))
                .contentType(MediaType.APPLICATION_JSON).content("{\"seats\":3}"))
                .andExpect(status().isOk());
        assertThat(generation()).isEqualTo(generation + 1);
        mvc.perform(get("/api/events").header("Authorization", bearer("USER")))
                .andExpect(jsonPath("$.content[0].availableSeats").value(13));

        generation = generation();
        mvc.perform(delete("/api/events/{id}", existing).header("Authorization", bearer("ADMIN")))
                .andExpect(status().isNoContent());
        assertThat(generation()).isEqualTo(generation + 1);
        mvc.perform(get("/api/events").header("Authorization", bearer("USER")))
                .andExpect(jsonPath("$.totalElements").value(1));
    }

    @Test
    void bookingAndCancellationInvalidateButIdempotencyReplayDoesNot() throws Exception {
        long owner = user();
        long event = event("Booking Event", 100, clock.instant().plusSeconds(3600));
        warmCatalog();
        long generation = generation();
        mvc.perform(post("/api/events/{id}/book", event).header("Authorization", bearer(owner, "USER"))
                .header("Idempotency-Key", "cache-booking")
                .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":2}"))
                .andExpect(status().isCreated());
        assertThat(generation()).isEqualTo(generation + 1);
        mvc.perform(get("/api/events").header("Authorization", bearer("USER")))
                .andExpect(jsonPath("$.content[0].availableSeats").value(8));

        generation = generation();
        mvc.perform(post("/api/events/{id}/book", event).header("Authorization", bearer(owner, "USER"))
                .header("Idempotency-Key", "cache-booking")
                .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":2}"))
                .andExpect(status().isCreated());
        assertThat(generation()).isEqualTo(generation);
        long booking = jdbc.queryForObject("select id from bookings where event_id = ?", Long.class, event);

        generation = generation();
        mvc.perform(post("/api/bookings/{id}/cancel", booking)
                .header("Authorization", bearer(owner, "USER"))).andExpect(status().isOk());
        assertThat(generation()).isEqualTo(generation + 1);
        mvc.perform(get("/api/events").header("Authorization", bearer("USER")))
                .andExpect(jsonPath("$.content[0].availableSeats").value(10));
        assertThat(jdbc.queryForObject("select count(*) from notification_outbox where booking_id = ?",
                Long.class, booking)).isEqualTo(2);
    }

    @Test
    void failedBookingAndCancellationDoNotInvalidateOrChangeInventory() throws Exception {
        long owner = user();
        long event = event("Rollback", 100, clock.instant().plusSeconds(3600));
        warmCatalog();
        long before = generation();
        jdbc.execute("alter table notification_outbox add constraint reject_confirmed_cache_test "
                + "check (notification_type <> 'BOOKING_CONFIRMED') not valid");
        try {
            assertThatThrownBy(() -> mvc.perform(post("/api/events/{id}/book", event)
                    .header("Authorization", bearer(owner, "USER"))
                    .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":2}")))
                    .hasCauseInstanceOf(DataIntegrityViolationException.class);
        } finally {
            jdbc.execute("alter table notification_outbox drop constraint reject_confirmed_cache_test");
        }
        assertThat(generation()).isEqualTo(before);
        assertThat(jdbc.queryForObject("select available_seats from events where id = ?", Integer.class, event))
                .isEqualTo(10);
        assertThat(jdbc.queryForObject("select count(*) from bookings where event_id = ?", Long.class, event))
                .isZero();

        mvc.perform(post("/api/events/{id}/book", event).header("Authorization", bearer(owner, "USER"))
                .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":2}"))
                .andExpect(status().isCreated());
        long booking = jdbc.queryForObject("select id from bookings where event_id = ?", Long.class, event);
        warmCatalog();
        before = generation();
        jdbc.execute("alter table notification_outbox add constraint reject_cancelled_cache_test "
                + "check (notification_type <> 'BOOKING_CANCELLED') not valid");
        try {
            assertThatThrownBy(() -> mvc.perform(post("/api/bookings/{id}/cancel", booking)
                    .header("Authorization", bearer(owner, "USER"))))
                    .hasCauseInstanceOf(DataIntegrityViolationException.class);
        } finally {
            jdbc.execute("alter table notification_outbox drop constraint reject_cancelled_cache_test");
        }
        assertThat(generation()).isEqualTo(before);
        assertThat(jdbc.queryForObject("select available_seats from events where id = ?", Integer.class, event))
                .isEqualTo(8);
        assertThat(jdbc.queryForObject("select status from bookings where id = ?", String.class, booking))
                .isEqualTo("CONFIRMED");
        assertThat(jdbc.queryForObject("select count(*) from notification_outbox where booking_id = ?", Long.class,
                booking)).isEqualTo(1);
    }

    @Test
    void concurrentCachePopulationAndSeatMutationLeaveNewGenerationFresh() throws Exception {
        long event = event("Concurrent", 100, clock.instant().plusSeconds(3600));
        long before = generation();
        try (var pool = Executors.newFixedThreadPool(2)) {
            var ready = new CountDownLatch(2);
            var start = new CountDownLatch(1);
            var reader = pool.submit(() -> {
                ready.countDown();
                start.await();
                return mvc.perform(get("/api/events").header("Authorization", bearer("USER")))
                        .andReturn().getResponse().getStatus();
            });
            var writer = pool.submit(() -> {
                ready.countDown();
                start.await();
                return mvc.perform(post("/api/events/{id}/add-seats", event)
                        .header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"seats\":3}"))
                        .andReturn().getResponse().getStatus();
            });
            assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
            start.countDown();
            assertThat(reader.get(10, TimeUnit.SECONDS)).isEqualTo(200);
            assertThat(writer.get(10, TimeUnit.SECONDS)).isEqualTo(200);
        }
        assertThat(generation()).isEqualTo(before + 1);
        mvc.perform(get("/api/events").header("Authorization", bearer("USER")))
                .andExpect(jsonPath("$.content[0].availableSeats").value(13));
    }

    private void warmCatalog() throws Exception {
        mvc.perform(get("/api/events").header("Authorization", bearer("USER")))
                .andExpect(status().isOk());
    }

    private long generation() {
        return Long.parseLong(redis.opsForValue().get(GENERATION));
    }

    private String eventJson(String code, String name, int price, Integer capacity) {
        return "{\"eventCode\":\"" + code + "\",\"name\":\"" + name
                + "\",\"venue\":\"City Hall\",\"category\":\"CONCERT\",\"startsAt\":\""
                + clock.instant().plusSeconds(3600) + "\",\"ticketPrice\":" + price
                + (capacity == null ? "}" : ",\"totalCapacity\":" + capacity + "}");
    }

    private long user() {
        return jdbc.queryForObject("insert into users (name, email, password_hash, role, created_at) "
                + "values ('Cache User', ?, 'unused', 'USER', ?) returning id", Long.class,
                "cache-" + UUID.randomUUID() + "@example.com", clock.instant().atOffset(ZoneOffset.UTC));
    }

    private long event(String name, int price, Instant startsAt) {
        OffsetDateTime now = clock.instant().atOffset(ZoneOffset.UTC);
        return jdbc.queryForObject("""
                insert into events (event_code, name, venue, category, starts_at, ticket_price,
                    currency, total_capacity, available_seats, created_at)
                values (?, ?, 'City Hall', 'CONCERT', ?, ?, 'INR', 10, 10, ?) returning id
                """, Long.class, "CACHE-" + UUID.randomUUID(), name,
                startsAt.atOffset(ZoneOffset.UTC), BigDecimal.valueOf(price), now);
    }

    private String bearer(String role) {
        return bearer(1, role);
    }

    private String bearer(long userId, String role) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().subject(Long.toString(userId)).issuedAt(now)
                .expiresAt(now.plusSeconds(300)).claim("role", role).build();
        return "Bearer " + tokens.encode(JwtEncoderParameters.from(
                JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }

    @TestConfiguration
    static class TestClockConfiguration {
        @Bean @Primary MutableClock catalogClock() { return new MutableClock(); }
    }

    static class MutableClock extends Clock {
        private volatile Instant now = Instant.now().truncatedTo(ChronoUnit.SECONDS);
        void reset() { now = Instant.now().truncatedTo(ChronoUnit.SECONDS); }
        void advance(Duration duration) { now = now.plus(duration); }
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
    }
}
