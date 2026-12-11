package com.ticketbooking.event;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;

import java.time.Clock;
import java.time.Instant;
import java.util.Locale;

@Service
class EventService {
    private final EventRepository events;
    private final Clock clock;

    EventService(EventRepository events, Clock clock) {
        this.events = events;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    EventPageResponse listUpcoming() {
        return EventPageResponse.from(events.findByDeletedAtIsNullAndStartsAtAfter(clock.instant(),
                PageRequest.of(0, 20, Sort.by("startsAt").ascending().and(Sort.by("id").ascending()))));
    }

    @Transactional(readOnly = true)
    EventResponse details(long id) {
        return events.findByIdAndDeletedAtIsNull(id).map(EventResponse::from).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Event not found"));
    }

    @Transactional
    EventResponse create(CreateEventRequest request) {
        Instant now = clock.instant();
        requireFuture(request.startsAt(), now);
        Event event = new Event(code(request.eventCode()), request.name().trim(), request.venue().trim(),
                request.category().trim(), request.startsAt(), request.ticketPrice(),
                request.totalCapacity(), request.coverImageUrl(), now);
        try {
            return EventResponse.from(events.saveAndFlush(event));
        } catch (DataIntegrityViolationException conflict) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Event code already exists");
        }
    }

    @Transactional
    EventResponse update(long id, UpdateEventRequest request) {
        Event event = active(id);
        Instant now = clock.instant();
        requireFuture(request.startsAt(), now);
        event.update(code(request.eventCode()), request.name().trim(), request.venue().trim(),
                request.category().trim(), request.startsAt(), request.ticketPrice(),
                request.coverImageUrl(), now);
        try {
            return EventResponse.from(events.saveAndFlush(event));
        } catch (DataIntegrityViolationException conflict) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Event code already exists");
        }
    }

    @Transactional
    EventResponse addSeats(long id, int seats) {
        Event event = active(id);
        try {
            event.addSeats(seats, clock.instant());
        } catch (ArithmeticException overflow) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Seat capacity exceeds supported limit");
        }
        return EventResponse.from(events.saveAndFlush(event));
    }

    @Transactional
    void delete(long id) {
        Event event = active(id);
        event.softDelete(clock.instant());
        events.saveAndFlush(event);
    }

    private Event active(long id) {
        return events.findActiveForUpdate(id).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Event not found"));
    }

    private static void requireFuture(Instant startsAt, Instant now) {
        if (!startsAt.isAfter(now)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Event start must be in the future");
        }
    }

    private static String code(String value) {
        return value.trim().toUpperCase(Locale.ROOT);
    }
}
