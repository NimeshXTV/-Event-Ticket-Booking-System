package com.ticketbooking;

import com.icegreen.greenmail.util.GreenMail;
import com.icegreen.greenmail.util.ServerSetup;
import com.ticketbooking.notification.NotificationDeliveryWorker;
import jakarta.mail.internet.MimeMessage;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.context.annotation.Import;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Instant;
import java.time.Clock;
import java.time.Duration;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@Import({TestcontainersConfiguration.class, NotificationDeliveryAcceptanceTest.TestClockConfiguration.class})
@SpringBootTest(properties = "notification.worker.enabled=false")
@AutoConfigureMockMvc
class NotificationDeliveryAcceptanceTest {
    private static volatile GreenMail smtp = new GreenMail(new ServerSetup(0, "127.0.0.1", "smtp"));
    static { smtp.start(); }

    @DynamicPropertySource
    static void mailProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.mail.host", () -> "127.0.0.1");
        registry.add("spring.mail.port", () -> smtp.getSmtp().getPort());
    }

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired JwtEncoder tokens;
    @Autowired NotificationDeliveryWorker worker;
    @Autowired MutableClock clock;

    @BeforeEach
    void clearMail() throws Exception {
        clock.reset();
        smtp.purgeEmailFromAllMailboxes();
    }

    @AfterAll
    static void stopMail() { smtp.stop(); }

    @Test
    void bookingAndCancellationSendCorrectEmailsAndBecomeSent() throws Exception {
        String recipient = "notify-" + UUID.randomUUID() + "@example.com";
        long owner = user(recipient);
        long event = event();
        mvc.perform(post("/api/events/{id}/book", event).header("Authorization", bearer(owner))
                .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":2}"))
                .andExpect(status().isCreated());
        long booking = jdbc.queryForObject("select id from bookings where event_id = ?", Long.class, event);

        assertThat(worker.processBatch()).isEqualTo(1);
        assertThat(jdbc.queryForObject("select status from notification_outbox where booking_id = ? "
                + "and notification_type = 'BOOKING_CONFIRMED'", String.class, booking)).isEqualTo("SENT");
        assertThat(jdbc.queryForObject("select sent_at from notification_outbox where booking_id = ? "
                + "and notification_type = 'BOOKING_CONFIRMED'", java.time.OffsetDateTime.class, booking))
                .isNotNull();
        MimeMessage confirmation = smtp.getReceivedMessages()[0];
        assertThat(confirmation.getAllRecipients()[0].toString()).isEqualTo(recipient);
        assertThat(confirmation.getSubject()).contains("Booking confirmed");
        assertThat(confirmation.getContent().toString()).contains(Long.toString(booking),
                "Test Concert", "City Hall", "2", "100.00", "200.00", "CONFIRMED");

        mvc.perform(post("/api/bookings/{id}/cancel", booking).header("Authorization", bearer(owner)))
                .andExpect(status().isOk());
        assertThat(worker.processBatch()).isEqualTo(1);
        MimeMessage cancellation = smtp.getReceivedMessages()[1];
        assertThat(cancellation.getAllRecipients()[0].toString()).isEqualTo(recipient);
        assertThat(cancellation.getSubject()).contains("Booking cancelled");
        assertThat(cancellation.getContent().toString()).contains(Long.toString(booking),
                "Test Concert", "City Hall", "2", "100.00", "200.00", "CANCELLED");
        assertThat(jdbc.queryForObject("select status from notification_outbox where booking_id = ? "
                + "and notification_type = 'BOOKING_CANCELLED'", String.class, booking)).isEqualTo("SENT");
        assertThat(worker.processBatch()).isZero();
        assertThat(smtp.getReceivedMessages()).hasSize(2);
    }

    @Test
    void temporarySmtpFailureSchedulesPersistentRetryAndNextAttemptSucceeds() throws Exception {
        long owner = user("retry-" + UUID.randomUUID() + "@example.com");
        long event = event();
        mvc.perform(post("/api/events/{id}/book", event).header("Authorization", bearer(owner))
                .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":2}"))
                .andExpect(status().isCreated());
        long booking = jdbc.queryForObject("select id from bookings where event_id = ?", Long.class, event);
        int smtpPort = smtp.getSmtp().getPort();
        smtp.stop();
        try {
            assertThat(worker.processBatch()).isEqualTo(1);
            assertThat(jdbc.queryForObject("select status from notification_outbox where booking_id = ?",
                    String.class, booking)).isEqualTo("PENDING");
            assertThat(jdbc.queryForObject("select attempt_count from notification_outbox where booking_id = ?",
                    Integer.class, booking)).isEqualTo(1);
            assertThat(jdbc.queryForObject("select next_attempt_at from notification_outbox where booking_id = ?",
                    java.time.OffsetDateTime.class, booking).toInstant())
                    .isEqualTo(clock.instant().plus(Duration.ofMinutes(1)).truncatedTo(ChronoUnit.MICROS));
            assertThat(worker.processBatch()).isZero();
            assertThat(jdbc.queryForObject("select status from bookings where id = ?", String.class, booking))
                    .isEqualTo("CONFIRMED");
        } finally {
            smtp = new GreenMail(new ServerSetup(smtpPort, "127.0.0.1", "smtp"));
            smtp.start();
        }
        clock.advance(Duration.ofMinutes(1));
        assertThat(worker.processBatch()).isEqualTo(1);
        assertThat(jdbc.queryForObject("select status from notification_outbox where booking_id = ?",
                String.class, booking)).isEqualTo("SENT");
        assertThat(jdbc.queryForObject("select attempt_count from notification_outbox where booking_id = ?",
                Integer.class, booking)).isEqualTo(2);
        assertThat(smtp.getReceivedMessages()).hasSize(1);
    }

    @TestConfiguration
    static class TestClockConfiguration {
        @Bean @Primary MutableClock notificationClock() { return new MutableClock(); }
    }

    static class MutableClock extends Clock {
        private volatile Instant now = Instant.now();
        void reset() { now = Instant.now(); }
        void advance(Duration duration) { now = now.plus(duration); }
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
    }

    private long user(String email) {
        return jdbc.queryForObject("insert into users (name,email,password_hash,role,created_at) "
                + "values ('Test Buyer', ?, 'unused', 'USER', ?) returning id", Long.class,
                email, Instant.now().atOffset(ZoneOffset.UTC));
    }

    private long event() {
        return jdbc.queryForObject("""
                insert into events (event_code,name,venue,category,starts_at,ticket_price,currency,
                    total_capacity,available_seats,created_at)
                values (?, 'Test Concert','City Hall','CONCERT',?,100.00,'INR',10,10,?) returning id
                """, Long.class, "EMAIL-" + UUID.randomUUID(), Instant.now().plusSeconds(3600)
                .atOffset(ZoneOffset.UTC), Instant.now().atOffset(ZoneOffset.UTC));
    }

    private String bearer(long owner) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().subject(Long.toString(owner)).issuedAt(now)
                .expiresAt(now.plusSeconds(300)).claim("role", "USER").build();
        return "Bearer " + tokens.encode(JwtEncoderParameters.from(
                JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }
}
