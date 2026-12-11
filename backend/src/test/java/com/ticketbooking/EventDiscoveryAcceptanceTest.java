package com.ticketbooking;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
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
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@Import({TestcontainersConfiguration.class, EventDiscoveryAcceptanceTest.FixedClock.class})
@SpringBootTest
@AutoConfigureMockMvc
class EventDiscoveryAcceptanceTest {
    private static final Instant NOW = Instant.parse("2030-01-01T12:00:00Z");

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired JwtEncoder encoder;

    @BeforeEach
    void clearEvents() { jdbc.update("delete from events"); }

    @Test
    void readsRequireAuthenticationAndAllowUserAndAdmin() throws Exception {
        long id = insert("Readers", "Hall", "CONCERT", NOW.plusSeconds(3600), "100.00", 10, false);
        for (String path : new String[]{"/api/events", "/api/events/search", "/api/events/" + id}) {
            mvc.perform(get(path)).andExpect(status().isUnauthorized())
                    .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
                    .andExpect(jsonPath("$.status").value(401));
            mvc.perform(get(path).header("Authorization", bearer("USER")))
                    .andExpect(status().isOk());
            mvc.perform(get(path).header("Authorization", bearer("ADMIN")))
                    .andExpect(status().isOk());
        }
    }

    @Test
    void listingsExcludeStartedPastAndDeletedButRetainSoldOut() throws Exception {
        long soldOut = insert("Sold out", "Hall", "CONCERT", NOW.plusSeconds(1), "100.00", 0, false);
        long upcoming = insert("Upcoming", "Hall", "CONCERT", NOW.plusSeconds(7200), "200.00", 8, false);
        insert("Started", "Hall", "CONCERT", NOW, "100.00", 8, false);
        insert("Past", "Hall", "CONCERT", NOW.minusSeconds(1), "100.00", 8, false);
        long deleted = insert("Deleted", "Hall", "CONCERT", NOW.plusSeconds(3600), "100.00", 8, true);

        for (String path : new String[]{"/api/events", "/api/events/search"}) {
            mvc.perform(get(path).header("Authorization", bearer("USER")))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.totalElements").value(2))
                    .andExpect(jsonPath("$.content[0].id").value(soldOut))
                    .andExpect(jsonPath("$.content[0].availableSeats").value(0))
                    .andExpect(jsonPath("$.content[1].id").value(upcoming));
        }
        mvc.perform(get("/api/events/{id}", deleted).header("Authorization", bearer("USER")))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.status").value(404));
        mvc.perform(get("/api/events/{id}", 9999999).header("Authorization", bearer("USER")))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/events/{id}", soldOut).header("Authorization", bearer("USER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(soldOut))
                .andExpect(jsonPath("$.currency").value("INR"));
    }

    private long insert(String name, String venue, String category, Instant startsAt,
                        String price, int available, boolean deleted) {
        OffsetDateTime start = startsAt.atOffset(ZoneOffset.UTC);
        OffsetDateTime now = NOW.atOffset(ZoneOffset.UTC);
        return jdbc.queryForObject("""
                insert into events (event_code, name, venue, category, starts_at, ticket_price,
                    currency, total_capacity, available_seats, created_at, deleted_at)
                values (?, ?, ?, ?, ?, ?, 'INR', 10, ?, ?, ?) returning id
                """, Long.class, "DISC-" + UUID.randomUUID(), name, venue, category, start,
                new BigDecimal(price), available, now, deleted ? now : null);
    }

    private String bearer(String role) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().subject("1").issuedAt(now)
                .expiresAt(now.plusSeconds(300)).claim("role", role).build();
        return "Bearer " + encoder.encode(JwtEncoderParameters.from(
                JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class FixedClock {
        @Bean @Primary Clock discoveryClock() { return Clock.fixed(NOW, ZoneOffset.UTC); }
    }
}
