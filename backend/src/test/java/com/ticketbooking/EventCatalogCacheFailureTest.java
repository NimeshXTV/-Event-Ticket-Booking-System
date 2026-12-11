package com.ticketbooking;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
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
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.GenericContainer;

import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = "catalog.cache.ttl=PT45S")
@AutoConfigureMockMvc
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
class EventCatalogCacheFailureTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired JwtEncoder tokens;
    @Autowired @Qualifier("redisContainer") GenericContainer<?> redis;

    @Test
    void postgresFallbackAndCommittedBookingAndCancellationSurviveRedisOutage() throws Exception {
        Instant now = Instant.now();
        long owner = jdbc.queryForObject("insert into users (name, email, password_hash, role, created_at) "
                + "values ('Cache User', ?, 'unused', 'USER', ?) returning id", Long.class,
                "cache-failure-" + UUID.randomUUID() + "@example.com", now.atOffset(ZoneOffset.UTC));
        long event = jdbc.queryForObject("""
                insert into events (event_code, name, venue, category, starts_at, ticket_price,
                    currency, total_capacity, available_seats, created_at)
                values (?, 'Fallback Event', 'Hall', 'CONCERT', ?, 100.00, 'INR', 10, 10, ?) returning id
                """, Long.class, "CACHE-FAIL-" + UUID.randomUUID(),
                now.plusSeconds(3600).atOffset(ZoneOffset.UTC), now.atOffset(ZoneOffset.UTC));
        mvc.perform(get("/api/events").header("Authorization", bearer(owner)))
                .andExpect(status().isOk());

        redis.stop();
        mvc.perform(get("/api/events").header("Authorization", bearer(owner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].id").value(event));
        mvc.perform(post("/api/events/{id}/book", event).header("Authorization", bearer(owner))
                .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":2}"))
                .andExpect(status().isCreated());
        long booking = jdbc.queryForObject("select id from bookings where event_id = ?", Long.class, event);
        mvc.perform(post("/api/bookings/{id}/cancel", booking).header("Authorization", bearer(owner)))
                .andExpect(status().isOk());
        mvc.perform(get("/api/events").header("Authorization", bearer(owner)))
                .andExpect(jsonPath("$.content[0].availableSeats").value(10));
        assertThat(jdbc.queryForObject("select count(*) from notification_outbox where booking_id = ?",
                Long.class, booking)).isEqualTo(2);
    }

    private String bearer(long userId) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().subject(Long.toString(userId)).issuedAt(now)
                .expiresAt(now.plusSeconds(300)).claim("role", "USER").build();
        return "Bearer " + tokens.encode(JwtEncoderParameters.from(
                JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }
}
