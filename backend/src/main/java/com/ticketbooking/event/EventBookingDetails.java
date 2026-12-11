package com.ticketbooking.event;

import java.time.Instant;

public record EventBookingDetails(long id, String eventCode, String name, String venue,
                                  String category, Instant startsAt, String coverImageUrl) {
    static EventBookingDetails from(Event event) {
        return new EventBookingDetails(event.id(), event.eventCode(), event.name(), event.venue(),
                event.category(), event.startsAt(), event.coverImageUrl());
    }
}
