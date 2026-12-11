package com.ticketbooking;

import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = "spring.jpa.properties.hibernate.generate_statistics=true")
@AutoConfigureMockMvc
class BookingHistoryCancellationAcceptanceTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired JwtEncoder tokens;
    @Autowired EntityManagerFactory entityManagerFactory;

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

    private long user() {
        return jdbc.queryForObject("""
                insert into users (name, email, password_hash, role, created_at)
                values ('History Tester', ?, 'test-only-hash', 'USER', ?) returning id
                """, Long.class, UUID.randomUUID() + "@example.com", OffsetDateTime.now(ZoneOffset.UTC));
    }

    private long event(String name) {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        return jdbc.queryForObject("""
                insert into events (event_code, name, venue, category, starts_at, ticket_price,
                    currency, total_capacity, available_seats, created_at)
                values (?, ?, 'City Hall', 'CONCERT', ?, 10.00, 'INR', 20, 20, ?) returning id
                """, Long.class, "HIST-" + UUID.randomUUID(), name, now.plusDays(3), now);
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

    private String bearer(long userId) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().subject(Long.toString(userId)).issuedAt(now)
                .expiresAt(now.plusSeconds(300)).claim("role", "USER").build();
        return "Bearer " + tokens.encode(JwtEncoderParameters.from(
                JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }
}
