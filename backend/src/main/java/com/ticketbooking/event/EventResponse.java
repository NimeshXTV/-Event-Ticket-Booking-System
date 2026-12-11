package com.ticketbooking.event;

import java.math.BigDecimal;
import java.time.Instant;

record EventResponse(Long id, String eventCode, String name, String venue, String category,
                     Instant startsAt, BigDecimal ticketPrice, String currency,
                     int totalCapacity, int availableSeats, String coverImageUrl,
                     Instant createdAt, Instant updatedAt) {
    static EventResponse from(Event event) {
        return new EventResponse(event.id(), event.eventCode(), event.name(), event.venue(),
                event.category(), event.startsAt(), event.ticketPrice(), event.currency(),
                event.totalCapacity(), event.availableSeats(), event.coverImageUrl(),
                event.createdAt(), event.updatedAt());
    }
}
