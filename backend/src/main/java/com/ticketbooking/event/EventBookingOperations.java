package com.ticketbooking.event;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;

@Service
public class EventBookingOperations {
    private final EventRepository events;
    private final Clock clock;

    EventBookingOperations(EventRepository events, Clock clock) {
        this.events = events;
        this.clock = clock;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public EventBookingSnapshot reserve(long eventId, int tickets) {
        Event event = events.findActiveForUpdate(eventId).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Event not found"));
        if (!event.startsAt().isAfter(clock.instant())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Event has started");
        }
        if (tickets > event.availableSeats()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Not enough seats available");
        }
        event.reserveSeats(tickets, clock.instant());
        return new EventBookingSnapshot(event.id(), event.ticketPrice(), event.currency());
    }
}
