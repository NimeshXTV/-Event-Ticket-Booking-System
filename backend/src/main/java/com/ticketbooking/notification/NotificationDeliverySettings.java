package com.ticketbooking.notification;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.Arrays;
import java.util.List;

@Component
class NotificationDeliverySettings {
    private final int batchSize;
    private final Duration lease;
    private final int maxAttempts;
    private final List<Duration> retryDelays;

    NotificationDeliverySettings(@Value("${notification.worker.batch-size:25}") int batchSize,
                                 @Value("${notification.worker.lease:PT5M}") Duration lease,
                                 @Value("${notification.worker.max-attempts:5}") int maxAttempts,
                                 @Value("${notification.worker.retry-delays:PT1M,PT5M,PT15M,PT1H}") String delays,
                                 @Value("${spring.mail.properties.mail.smtp.connectiontimeout:10000}") long connectMs,
                                 @Value("${spring.mail.properties.mail.smtp.timeout:10000}") long readMs,
                                 @Value("${spring.mail.properties.mail.smtp.writetimeout:10000}") long writeMs) {
        this.retryDelays = Arrays.stream(delays.split(","))
                .map(String::trim).map(Duration::parse).toList();
        if (batchSize < 1 || batchSize > 100 || maxAttempts < 1 || maxAttempts > 20
                || retryDelays.size() != maxAttempts - 1
                || retryDelays.stream().anyMatch(delay -> delay.isZero() || delay.isNegative())
                || connectMs <= 0 || readMs <= 0 || writeMs <= 0
                || lease.compareTo(Duration.ofMillis(connectMs + 8 * readMs + 8 * writeMs)
                .plusSeconds(10)) <= 0) {
            throw new IllegalArgumentException("Invalid notification delivery settings or lease/SMTP timeout combination");
        }
        this.batchSize = batchSize;
        this.lease = lease;
        this.maxAttempts = maxAttempts;
    }

    int batchSize() { return batchSize; }
    Duration lease() { return lease; }
    int maxAttempts() { return maxAttempts; }
    Duration retryDelayAfter(int attempt) { return retryDelays.get(attempt - 1); }
}
