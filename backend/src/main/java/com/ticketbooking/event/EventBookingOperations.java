package com.ticketbooking.event;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@Service
public class EventBookingOperations {
    private final EventRepository events;
    private final Clock clock;
    private final EventCatalogCache catalogCache;

    EventBookingOperations(EventRepository events, Clock clock, EventCatalogCache catalogCache) {
        this.events = events;
        this.clock = clock;
        this.catalogCache = catalogCache;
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
        catalogCache.invalidateAfterCommit();
        return new EventBookingSnapshot(event.id(), event.ticketPrice(), event.currency());
    }

    @Transactional(propagation = Propagation.MANDATORY, readOnly = true)
    public Map<Long, EventBookingDetails> detailsForHistory(Set<Long> eventIds) {
        if (eventIds.isEmpty()) return Map.of();
        return events.findAllById(eventIds).stream().map(EventBookingDetails::from)
                .collect(Collectors.toMap(EventBookingDetails::id, details -> details));
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void lockForCancellation(long eventId) {
        events.findByIdForUpdate(eventId).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Event not found"));
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void restoreCancelledSeats(long eventId, int tickets) {
        Event event = events.findByIdForUpdate(eventId).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Event not found"));
        if (event.deletedAt() != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Event is deleted");
        }
        if (!event.startsAt().isAfter(clock.instant())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Event has started");
        }
        event.restoreSeats(tickets, clock.instant());
        catalogCache.invalidateAfterCommit();
    }
}
