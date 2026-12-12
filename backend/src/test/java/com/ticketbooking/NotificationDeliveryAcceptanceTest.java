package com.ticketbooking;

import com.icegreen.greenmail.util.GreenMail;
import com.icegreen.greenmail.util.ServerSetup;
import com.ticketbooking.notification.NotificationDeliveryWorker;
import com.ticketbooking.notification.NotificationOutboxStore;
import jakarta.mail.internet.MimeMessage;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationContext;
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
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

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
    @Autowired NotificationOutboxStore outbox;
    @Autowired ApplicationContext context;
    @Autowired MutableClock clock;

    @BeforeEach
    void clearMail() throws Exception {
        clock.reset();
        smtp.purgeEmailFromAllMailboxes();
        jdbc.update("delete from notification_outbox");
        jdbc.update("delete from booking_idempotency");
        jdbc.update("delete from bookings");
        jdbc.update("delete from events");
        jdbc.update("delete from users");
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
    void confirmationAndCancellationEmailsShowTheEventStartInIstWhateverTheServerZone() throws Exception {
        java.util.TimeZone serverZone = java.util.TimeZone.getDefault();
        java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone("America/Los_Angeles"));
        try {
            long owner = user("ist-" + UUID.randomUUID() + "@example.com");
            long event = event(Instant.parse("2099-12-31T18:30:00Z"));
            mvc.perform(post("/api/events/{id}/book", event).header("Authorization", bearer(owner))
                    .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":1}"))
                    .andExpect(status().isCreated());
            long booking = jdbc.queryForObject("select id from bookings where event_id = ?", Long.class, event);
            assertThat(worker.processBatch()).isEqualTo(1);
            mvc.perform(post("/api/bookings/{id}/cancel", booking).header("Authorization", bearer(owner)))
                    .andExpect(status().isOk());
            assertThat(worker.processBatch()).isEqualTo(1);

            for (MimeMessage message : smtp.getReceivedMessages()) {
                assertThat(message.getContent().toString())
                        .contains("Starts at: 1 Jan 2100, 12:00 AM IST")
                        .doesNotContain("UTC", "2099-12-31T18:30");
            }
            assertThat(smtp.getReceivedMessages()).hasSize(2);
            assertThat(jdbc.queryForObject("select payload->>'eventStartsAt' from notification_outbox "
                    + "where booking_id = ? and notification_type = 'BOOKING_CONFIRMED'", String.class, booking))
                    .isEqualTo("2099-12-31T18:30:00Z");
        } finally {
            java.util.TimeZone.setDefault(serverZone);
        }
    }

    @Test
    void existingOutboxRecordsStillFormatTheirStoredOrFallbackStartInIst() throws Exception {
        long owner = user("outbox-" + UUID.randomUUID() + "@example.com");
        long event = event(Instant.parse("2099-02-28T19:00:00Z"));
        mvc.perform(post("/api/events/{id}/book", event).header("Authorization", bearer(owner))
                .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":1}"))
                .andExpect(status().isCreated());
        long booking = jdbc.queryForObject("select id from bookings where event_id = ?", Long.class, event);
        jdbc.update("update notification_outbox set payload = jsonb_set(payload, '{eventStartsAt}', "
                + "'\"2099-02-28T19:00:00.123456Z\"') where booking_id = ?", booking);
        assertThat(worker.processBatch()).isEqualTo(1);
        assertThat(smtp.getReceivedMessages()[0].getContent().toString())
                .contains("Starts at: 1 Mar 2099, 12:30 AM IST");

        mvc.perform(post("/api/bookings/{id}/cancel", booking).header("Authorization", bearer(owner)))
                .andExpect(status().isOk());
        jdbc.update("update notification_outbox set payload = payload - 'eventStartsAt' "
                + "where booking_id = ? and notification_type = 'BOOKING_CANCELLED'", booking);
        assertThat(worker.processBatch()).isEqualTo(1);
        assertThat(smtp.getReceivedMessages()[1].getContent().toString())
                .contains("Starts at: 1 Mar 2099, 12:30 AM IST");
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
        NotificationDeliveryWorker restartedWorker = context.getAutowireCapableBeanFactory()
                .createBean(NotificationDeliveryWorker.class);
        assertThat(restartedWorker.processBatch()).isEqualTo(1);
        assertThat(jdbc.queryForObject("select status from notification_outbox where booking_id = ?",
                String.class, booking)).isEqualTo("SENT");
        assertThat(jdbc.queryForObject("select attempt_count from notification_outbox where booking_id = ?",
                Integer.class, booking)).isEqualTo(2);
        assertThat(smtp.getReceivedMessages()).hasSize(1);
    }

    @Test
    void fiveFailedAttemptsExhaustRetriesAndDoNotAffectCommittedCancellation() throws Exception {
        long owner = user("exhaust-" + UUID.randomUUID() + "@example.com");
        long event = event();
        mvc.perform(post("/api/events/{id}/book", event).header("Authorization", bearer(owner))
                .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":2}"))
                .andExpect(status().isCreated());
        long booking = jdbc.queryForObject("select id from bookings where event_id = ?", Long.class, event);
        mvc.perform(post("/api/bookings/{id}/cancel", booking).header("Authorization", bearer(owner)))
                .andExpect(status().isOk());
        int port = smtp.getSmtp().getPort();
        smtp.stop();
        try {
            for (Duration delay : new Duration[]{Duration.ofMinutes(1), Duration.ofMinutes(5),
                    Duration.ofMinutes(15), Duration.ofHours(1)}) {
                worker.processBatch();
                assertThat(jdbc.queryForObject("select status from notification_outbox where booking_id = ? "
                        + "and notification_type = 'BOOKING_CONFIRMED'", String.class, booking))
                        .isEqualTo("PENDING");
                clock.advance(delay);
            }
            worker.processBatch();
            assertThat(jdbc.queryForObject("select status from notification_outbox where booking_id = ? "
                    + "and notification_type = 'BOOKING_CONFIRMED'", String.class, booking))
                    .isEqualTo("FAILED");
            assertThat(jdbc.queryForObject("select attempt_count from notification_outbox where booking_id = ? "
                    + "and notification_type = 'BOOKING_CONFIRMED'", Integer.class, booking))
                    .isEqualTo(5);
            assertThat(jdbc.queryForObject("select length(last_error) from notification_outbox "
                    + "where booking_id = ? and notification_type = 'BOOKING_CONFIRMED'", Integer.class, booking))
                    .isBetween(1, 128);
            assertThat(jdbc.queryForObject("select status from bookings where id = ?", String.class, booking))
                    .isEqualTo("CANCELLED");
            assertThat(jdbc.queryForObject("select available_seats from events where id = ?", Integer.class,
                    event)).isEqualTo(10);
            clock.advance(Duration.ofDays(1));
            assertThat(worker.processBatch()).isZero();
        } finally {
            smtp = new GreenMail(new ServerSetup(port, "127.0.0.1", "smtp"));
            smtp.start();
        }
    }

    @Test
    void concurrentWorkersClaimOneRecordAndStaleTokenCannotCompleteRecoveredClaim() throws Exception {
        long owner = user("claim-" + UUID.randomUUID() + "@example.com");
        long event = event();
        mvc.perform(post("/api/events/{id}/book", event).header("Authorization", bearer(owner))
                .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":1}"))
                .andExpect(status().isCreated());
        long booking = jdbc.queryForObject("select id from bookings where event_id = ?", Long.class, event);
        NotificationDeliveryWorker other = context.getAutowireCapableBeanFactory()
                .createBean(NotificationDeliveryWorker.class);
        try (var pool = Executors.newFixedThreadPool(2)) {
            CountDownLatch ready = new CountDownLatch(2);
            CountDownLatch start = new CountDownLatch(1);
            var first = pool.submit(() -> {
                ready.countDown(); start.await(); return worker.processBatch();
            });
            var second = pool.submit(() -> {
                ready.countDown(); start.await(); return other.processBatch();
            });
            assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
            start.countDown();
            assertThat(first.get(10, TimeUnit.SECONDS) + second.get(10, TimeUnit.SECONDS)).isEqualTo(1);
        }
        assertThat(smtp.getReceivedMessages()).hasSize(1);
        assertThat(jdbc.queryForObject("select attempt_count from notification_outbox where booking_id = ?",
                Integer.class, booking)).isEqualTo(1);

        mvc.perform(post("/api/bookings/{id}/cancel", booking).header("Authorization", bearer(owner)))
                .andExpect(status().isOk());
        var oldClaim = outbox.claimOne(clock.instant(), Duration.ofMinutes(2), "old-worker", 5).orElseThrow();
        assertThat(outbox.claimOne(clock.instant(), Duration.ofMinutes(2), "other-worker", 5)).isEmpty();
        clock.advance(Duration.ofMinutes(2));
        var recovered = outbox.claimOne(clock.instant(), Duration.ofMinutes(2), "new-worker", 5).orElseThrow();
        assertThat(recovered.id()).isEqualTo(oldClaim.id());
        assertThat(recovered.token()).isNotEqualTo(oldClaim.token());
        assertThat(recovered.attempt()).isEqualTo(2);
        assertThat(outbox.markSent(oldClaim.id(), oldClaim.token(), clock.instant())).isFalse();
        assertThat(outbox.markFailure(oldClaim.id(), oldClaim.token(), false,
                clock.instant().plusSeconds(60), "Stale worker")).isFalse();
        assertThat(outbox.markSent(recovered.id(), recovered.token(), clock.instant())).isTrue();
    }

    @Test
    void expiredFinalLeaseBecomesTerminalAndLegacyPayloadUsesDatabaseFallback() throws Exception {
        String recipient = "legacy-" + UUID.randomUUID() + "@example.com";
        long owner = user(recipient);
        long event = event();
        mvc.perform(post("/api/events/{id}/book", event).header("Authorization", bearer(owner))
                .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":1}"))
                .andExpect(status().isCreated());
        long booking = jdbc.queryForObject("select id from bookings where event_id = ?", Long.class, event);
        jdbc.update("""
                update notification_outbox set payload = payload - array[
                    'recipientName','recipientEmail','eventCode','eventName','eventVenue','eventStartsAt']
                where booking_id = ?
                """, booking);
        assertThat(worker.processBatch()).isEqualTo(1);
        assertThat(smtp.getReceivedMessages()[0].getAllRecipients()[0].toString()).isEqualTo(recipient);
        assertThat(smtp.getReceivedMessages()[0].getContent().toString())
                .contains("Test Concert", "City Hall");

        mvc.perform(post("/api/bookings/{id}/cancel", booking).header("Authorization", bearer(owner)))
                .andExpect(status().isOk());
        jdbc.update("""
                update notification_outbox set status = 'PROCESSING', attempt_count = 5,
                    lease_owner = 'crashed', lease_expires_at = ?, claim_token = gen_random_uuid()
                where booking_id = ? and notification_type = 'BOOKING_CANCELLED'
                """, clock.instant().minusSeconds(1).atOffset(ZoneOffset.UTC), booking);
        assertThat(worker.processBatch()).isZero();
        assertThat(jdbc.queryForObject("select status from notification_outbox where booking_id = ? "
                + "and notification_type = 'BOOKING_CANCELLED'", String.class, booking))
                .isEqualTo("FAILED");
        assertThat(smtp.getReceivedMessages()).hasSize(1);
    }

    @Test
    void persistedPayloadRetainsRecipientAndEventDetailsAfterSourceChanges() throws Exception {
        String original = "snapshot-" + UUID.randomUUID() + "@example.com";
        long owner = user(original);
        long event = event();
        mvc.perform(post("/api/events/{id}/book", event).header("Authorization", bearer(owner))
                .contentType(MediaType.APPLICATION_JSON).content("{\"tickets\":1}"))
                .andExpect(status().isCreated());
        jdbc.update("update users set email = ? where id = ?", "changed-" + UUID.randomUUID()
                + "@example.com", owner);
        jdbc.update("update events set name = 'Changed Event', venue = 'Changed Venue' where id = ?", event);

        assertThat(worker.processBatch()).isEqualTo(1);
        MimeMessage message = smtp.getReceivedMessages()[0];
        assertThat(message.getAllRecipients()[0].toString()).isEqualTo(original);
        assertThat(message.getContent().toString()).contains("Test Concert", "City Hall")
                .doesNotContain("Changed Event", "Changed Venue");
    }

    @TestConfiguration
    static class TestClockConfiguration {
        @Bean @Primary MutableClock notificationClock() { return new MutableClock(); }
    }

    static class MutableClock extends Clock {
        private volatile Instant now = Instant.now();
        void reset() { now = Instant.now().truncatedTo(ChronoUnit.MICROS); }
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
        return event(Instant.now().plusSeconds(3600));
    }

    private long event(Instant startsAt) {
        return jdbc.queryForObject("""
                insert into events (event_code,name,venue,category,starts_at,ticket_price,currency,
                    total_capacity,available_seats,created_at)
                values (?, 'Test Concert','City Hall','CONCERT',?,100.00,'INR',10,10,?) returning id
                """, Long.class, "EMAIL-" + UUID.randomUUID(), startsAt.atOffset(ZoneOffset.UTC),
                Instant.now().atOffset(ZoneOffset.UTC));
    }

    private String bearer(long owner) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().subject(Long.toString(owner)).issuedAt(now)
                .expiresAt(now.plusSeconds(300)).claim("role", "USER").build();
        return "Bearer " + tokens.encode(JwtEncoderParameters.from(
                JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }
}
