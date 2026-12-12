package com.ticketbooking.notification;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.util.UUID;

@Component
public class NotificationDeliveryWorker {
    private static final Logger log = LoggerFactory.getLogger(NotificationDeliveryWorker.class);
    private final NotificationOutboxStore outbox;
    private final NotificationEmailSender email;
    private final Clock clock;
    private final NotificationDeliverySettings settings;
    private final String owner = UUID.randomUUID().toString();

    NotificationDeliveryWorker(NotificationOutboxStore outbox, NotificationEmailSender email,
                               Clock clock, NotificationDeliverySettings settings) {
        this.outbox = outbox;
        this.email = email;
        this.clock = clock;
        this.settings = settings;
    }

    public int processBatch() {
        int processed = 0;
        for (int i = 0; i < settings.batchSize(); i++) {
            var claim = outbox.claimOne(clock.instant(), settings.lease(), owner, settings.maxAttempts());
            if (claim.isEmpty()) break;
            var current = claim.get();
            // SMTP runs outside the claim transaction, so a slow mail server holds no database lock.
            // If the process dies after SMTP accepts the message but before markSent, the lease
            // expires and the email is sent again: delivery is at least once.
            try {
                email.send(current);
                outbox.markSent(current.id(), current.token(), clock.instant());
            } catch (RuntimeException failure) {
                log.warn("Email delivery failed for outbox record {} ({})",
                        current.id(), failure.getClass().getSimpleName());
                // Retry state lives in the outbox row, so the backoff schedule survives restarts.
                boolean exhausted = current.attempt() >= settings.maxAttempts();
                var nextAttempt = exhausted ? clock.instant()
                        : clock.instant().plus(settings.retryDelayAfter(current.attempt()));
                outbox.markFailure(current.id(), current.token(), exhausted, nextAttempt,
                        failure.getClass().getSimpleName());
            }
            processed++;
        }
        return processed;
    }
}
