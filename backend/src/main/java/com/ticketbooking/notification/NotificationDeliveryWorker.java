package com.ticketbooking.notification;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.util.UUID;

@Component
public class NotificationDeliveryWorker {
    private static final Logger log = LoggerFactory.getLogger(NotificationDeliveryWorker.class);
    private final NotificationOutboxStore outbox;
    private final NotificationEmailSender email;
    private final Clock clock;
    private final int batchSize;
    private final Duration lease;
    private final String owner = UUID.randomUUID().toString();

    NotificationDeliveryWorker(NotificationOutboxStore outbox, NotificationEmailSender email,
                               Clock clock, @Value("${notification.worker.batch-size:25}") int batchSize,
                               @Value("${notification.worker.lease:PT2M}") Duration lease) {
        if (batchSize < 1 || batchSize > 100 || lease.isZero() || lease.isNegative()) {
            throw new IllegalArgumentException("Invalid notification worker batch size or lease");
        }
        this.outbox = outbox;
        this.email = email;
        this.clock = clock;
        this.batchSize = batchSize;
        this.lease = lease;
    }

    public int processBatch() {
        int processed = 0;
        for (int i = 0; i < batchSize; i++) {
            var claim = outbox.claimOne(clock.instant(), lease, owner);
            if (claim.isEmpty()) break;
            var current = claim.get();
            try {
                email.send(current);
                outbox.markSent(current.id(), current.token(), clock.instant());
            } catch (RuntimeException failure) {
                log.warn("Email delivery failed for outbox record {} ({})",
                        current.id(), failure.getClass().getSimpleName());
                outbox.markFailed(current.id(), current.token(), failure.getClass().getSimpleName());
            }
            processed++;
        }
        return processed;
    }
}
