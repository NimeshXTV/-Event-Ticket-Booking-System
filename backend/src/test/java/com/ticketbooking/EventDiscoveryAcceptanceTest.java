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
import org.springframework.data.redis.core.StringRedisTemplate;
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
    @Autowired StringRedisTemplate redis;
    @Autowired JwtEncoder encoder;

    @BeforeEach
    void clearEvents() {
        jdbc.update("delete from events");
        redis.opsForValue().increment("event-ticket-booking:catalog:v1:generation");
    }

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
        long started = insert("Started", "Hall", "CONCERT", NOW, "100.00", 8, false);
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
        mvc.perform(get("/api/events/{id}", started).header("Authorization", bearer("USER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(started));
    }

    @Test
    void searchCombinesCaseInsensitiveTextAndInclusiveDateAndPriceRanges() throws Exception {
        long first = insert("Alpha Night", "City Hall", "CONCERT",
                Instant.parse("2030-01-10T00:00:00Z"), "100.00", 10, false);
        long second = insert("ALPHA Festival", "CITY HALL", "concert",
                Instant.parse("2030-01-20T23:59:59Z"), "200.00", 10, false);
        insert("Alpha Outside", "City Hall", "CONCERT",
                Instant.parse("2030-01-21T00:00:00Z"), "150.00", 10, false);
        insert("Alpha Other", "City Hall", "CONCERTS",
                Instant.parse("2030-01-15T12:00:00Z"), "150.00", 10, false);
        insert("Different", "City Hall", "CONCERT",
                Instant.parse("2030-01-15T12:00:00Z"), "150.00", 10, false);
        insert("Alpha Wrong Venue", "Arena", "CONCERT",
                Instant.parse("2030-01-15T12:00:00Z"), "150.00", 10, false);

        mvc.perform(get("/api/events/search").header("Authorization", bearer("USER"))
                        .param("name", "aLpHa").param("venue", "hAlL")
                        .param("category", "ConCeRt")
                        .param("dateFrom", "2030-01-10").param("dateTo", "2030-01-20")
                        .param("priceMin", "100.00").param("priceMax", "200.00"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(2))
                .andExpect(jsonPath("$.content[0].id").value(first))
                .andExpect(jsonPath("$.content[1].id").value(second));

        mvc.perform(get("/api/events/search").header("Authorization", bearer("ADMIN"))
                        .param("category", "concert"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(5));
    }

    @Test
    void paginationAndSortingUseStableDatabaseOrder() throws Exception {
        Instant sameTime = Instant.parse("2030-02-01T10:00:00Z");
        long first = insert("BETA", "Hall", "CONCERT", sameTime, "100.00", 10, false);
        long second = insert("ALPHA", "Hall", "CONCERT", sameTime, "300.00", 10, false);
        long third = insert("CHARLIE", "Hall", "CONCERT", sameTime, "300.00", 10, false);
        long fourth = insert("DELTA", "Hall", "CONCERT", sameTime.plusSeconds(60), "200.00", 10, false);

        mvc.perform(get("/api/events").header("Authorization", bearer("USER"))
                        .param("page", "0").param("size", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.page").value(0))
                .andExpect(jsonPath("$.size").value(2))
                .andExpect(jsonPath("$.totalElements").value(4))
                .andExpect(jsonPath("$.totalPages").value(2))
                .andExpect(jsonPath("$.hasNext").value(true))
                .andExpect(jsonPath("$.content[0].id").value(first))
                .andExpect(jsonPath("$.content[1].id").value(second));
        mvc.perform(get("/api/events/search").header("Authorization", bearer("USER"))
                        .param("page", "1").param("size", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.hasPrevious").value(true))
                .andExpect(jsonPath("$.content[0].id").value(third))
                .andExpect(jsonPath("$.content[1].id").value(fourth));
        mvc.perform(get("/api/events/search").header("Authorization", bearer("USER"))
                        .param("sortBy", "ticketPrice").param("direction", "desc")
                        .param("size", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].id").value(second))
                .andExpect(jsonPath("$.content[1].id").value(third));
        mvc.perform(get("/api/events").header("Authorization", bearer("USER"))
                        .param("sortBy", "name").param("direction", "asc"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.size").value(20))
                .andExpect(jsonPath("$.content[0].id").value(second));
        mvc.perform(get("/api/events").header("Authorization", bearer("USER"))
                        .param("page", "2").param("size", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content").isEmpty())
                .andExpect(jsonPath("$.totalElements").value(4));
        mvc.perform(get("/api/events").header("Authorization", bearer("USER"))
                        .param("size", "100"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.size").value(100));
    }

    @Test
    void istDateFilterCoversTheIndianCalendarDayWithAnExclusiveNextDayBoundary() throws Exception {
        long[] ids = istBoundaryEvents();
        mvc.perform(get("/api/events/search").header("Authorization", bearer("USER"))
                        .param("dateFrom", "2030-01-25").param("dateTo", "2030-01-25")
                        .param("timeZone", "Asia/Kolkata"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(2))
                .andExpect(jsonPath("$.content[0].id").value(ids[1]))
                .andExpect(jsonPath("$.content[1].id").value(ids[2]));
    }

    @Test
    void singleSidedIstDateFiltersUseIstBoundaries() throws Exception {
        long[] ids = istBoundaryEvents();
        mvc.perform(get("/api/events/search").header("Authorization", bearer("USER"))
                        .param("dateFrom", "2030-01-25").param("timeZone", "Asia/Kolkata"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(3))
                .andExpect(jsonPath("$.content[0].id").value(ids[1]));
        mvc.perform(get("/api/events/search").header("Authorization", bearer("USER"))
                        .param("dateTo", "2030-01-25").param("timeZone", "Asia/Kolkata"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(3))
                .andExpect(jsonPath("$.content[2].id").value(ids[2]));
    }

    @Test
    void omittedOrUtcTimeZoneKeepsUtcCalendarDaySemantics() throws Exception {
        long[] ids = istBoundaryEvents();
        for (String zone : new String[]{null, "UTC"}) {
            var request = get("/api/events/search").header("Authorization", bearer("USER"))
                    .param("dateFrom", "2030-01-25").param("dateTo", "2030-01-25");
            if (zone != null) request.param("timeZone", zone);
            mvc.perform(request)
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.totalElements").value(2))
                    .andExpect(jsonPath("$.content[0].id").value(ids[2]))
                    .andExpect(jsonPath("$.content[1].id").value(ids[3]));
        }
    }

    @Test
    void istDateFilterCombinesWithOtherFiltersSortingAndPagination() throws Exception {
        insert("Raga Late", "City Hall", "CONCERT", Instant.parse("2030-01-24T18:00:00Z"), "500.00", 10, false);
        long cheap = insert("Raga Dawn", "City Hall", "CONCERT", Instant.parse("2030-01-24T19:00:00Z"), "100.00", 10, false);
        long mid = insert("Raga Noon", "City Hall", "CONCERT", Instant.parse("2030-01-25T06:30:00Z"), "300.00", 10, false);
        insert("Raga Pricey", "City Hall", "CONCERT", Instant.parse("2030-01-25T10:00:00Z"), "900.00", 10, false);
        insert("Other Noon", "City Hall", "CONCERT", Instant.parse("2030-01-25T06:30:00Z"), "200.00", 10, false);
        insert("Raga Next Day", "City Hall", "CONCERT", Instant.parse("2030-01-25T18:30:00Z"), "200.00", 10, false);

        mvc.perform(get("/api/events/search").header("Authorization", bearer("USER"))
                        .param("name", "raga").param("priceMax", "500.00")
                        .param("dateFrom", "2030-01-25").param("dateTo", "2030-01-25").param("timeZone", "Asia/Kolkata")
                        .param("sortBy", "ticketPrice").param("direction", "desc").param("size", "1").param("page", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(2))
                .andExpect(jsonPath("$.totalPages").value(2))
                .andExpect(jsonPath("$.content.length()").value(1))
                .andExpect(jsonPath("$.content[0].id").value(cheap));
        mvc.perform(get("/api/events/search").header("Authorization", bearer("USER"))
                        .param("name", "raga").param("priceMax", "500.00")
                        .param("dateFrom", "2030-01-25").param("dateTo", "2030-01-25").param("timeZone", "Asia/Kolkata")
                        .param("sortBy", "ticketPrice").param("direction", "desc").param("size", "1").param("page", "0"))
                .andExpect(jsonPath("$.content[0].id").value(mid));
    }

    @Test
    void unsupportedOrMalformedTimeZoneReturnsProblemDetail() throws Exception {
        for (String zone : new String[]{"Mars/Phobos", "not a zone", "", "Asia/Kolkata;drop"}) {
            mvc.perform(get("/api/events/search").header("Authorization", bearer("USER"))
                            .param("dateFrom", "2030-01-25").param("timeZone", zone))
                    .andExpect(status().isBadRequest())
                    .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
                    .andExpect(jsonPath("$.status").value(400));
        }
    }

    @Test
    void invalidSearchAndPaginationParametersReturnProblemDetail() throws Exception {
        String[][] invalid = {
                {"dateFrom", "2030-02-01", "dateTo", "2030-01-01"},
                {"priceMin", "200", "priceMax", "100"},
                {"page", "-1"}, {"size", "0"}, {"size", "101"},
                {"sortBy", "category"}, {"direction", "sideways"},
                {"dateFrom", "not-a-date"}, {"priceMin", "not-money"},
                {"priceMin", "-1"}
        };
        for (String[] values : invalid) {
            var request = get("/api/events/search").header("Authorization", bearer("USER"));
            for (int index = 0; index < values.length; index += 2) {
                request.param(values[index], values[index + 1]);
            }
            mvc.perform(request).andExpect(status().isBadRequest())
                    .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
                    .andExpect(jsonPath("$.status").value(400));
        }
        mvc.perform(get("/api/events").header("Authorization", bearer("USER"))
                        .param("sortBy", "category"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400));
    }

    @Test
    void percentAndUnderscoreInTextFiltersAreLiteral() throws Exception {
        long match = insert("100% Night", "Hall_1", "CONCERT",
                NOW.plusSeconds(3600), "100.00", 10, false);
        insert("100X Night", "HallA1", "CONCERT", NOW.plusSeconds(7200), "100.00", 10, false);
        mvc.perform(get("/api/events/search").header("Authorization", bearer("USER"))
                        .param("name", "100%").param("venue", "Hall_1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].id").value(match));
    }

    /** Events on both sides of the IST day 2030-01-25, which is [2030-01-24T18:30Z, 2030-01-25T18:30Z). */
    private long[] istBoundaryEvents() {
        return new long[]{
                insert("Before IST day", "Hall", "CONCERT", Instant.parse("2030-01-24T18:29:59Z"), "100.00", 10, false),
                insert("IST day start", "Hall", "CONCERT", Instant.parse("2030-01-24T18:30:00Z"), "100.00", 10, false),
                insert("IST day end", "Hall", "CONCERT", Instant.parse("2030-01-25T18:29:59Z"), "100.00", 10, false),
                insert("Next IST day", "Hall", "CONCERT", Instant.parse("2030-01-25T18:30:00Z"), "100.00", 10, false)};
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
