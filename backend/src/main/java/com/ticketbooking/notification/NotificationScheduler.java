package com.ticketbooking.notification;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

@Configuration(proxyBeanMethods = false)
@EnableScheduling
@ConditionalOnProperty(name = "notification.worker.enabled", havingValue = "true", matchIfMissing = true)
class NotificationScheduler {
    private final NotificationDeliveryWorker worker;

    NotificationScheduler(NotificationDeliveryWorker worker) { this.worker = worker; }

    @Scheduled(fixedDelayString = "${notification.worker.poll-interval-ms:5000}")
    void poll() { worker.processBatch(); }
}
