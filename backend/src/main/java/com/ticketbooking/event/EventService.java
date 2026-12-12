package com.ticketbooking.event;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;

import jakarta.persistence.criteria.Predicate;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Locale;
import java.util.Set;

@Service
class EventService {
    private final EventRepository events;
    private final Clock clock;
    private final ConfirmedBookingLookup confirmedBookings;
    private final EventCatalogCache catalogCache;
    private final EventCodeGenerator codes;
    private final TransactionTemplate transactions;

    private static final int GENERATED_CODE_ATTEMPTS = 5;
    private static final String CODE_UNIQUE_INDEX = "uq_events_code_normalized";

    EventService(EventRepository events, Clock clock, ConfirmedBookingLookup confirmedBookings,
                 EventCatalogCache catalogCache, EventCodeGenerator codes,
                 PlatformTransactionManager transactionManager) {
        this.events = events;
        this.clock = clock;
        this.confirmedBookings = confirmedBookings;
        this.catalogCache = catalogCache;
        this.codes = codes;
        this.transactions = new TransactionTemplate(transactionManager);
    }

    @Transactional(readOnly = true)
    EventPageResponse listUpcoming(EventPageOptions options) {
        validate(EventSearchCriteria.empty(), options);
        return catalogCache.getOrLoad(options, () -> {
            Instant now = clock.instant();
            return new EventCatalogCache.CatalogLoad(
                    query(EventSearchCriteria.empty(), options, now),
                    events.findNextUpcomingStart(now).orElse(null));
        });
    }

    @Transactional(readOnly = true)
    EventPageResponse search(EventSearchCriteria criteria, EventPageOptions options) {
        validate(criteria, options);
        return query(criteria, options, clock.instant());
    }

    private EventPageResponse query(EventSearchCriteria criteria, EventPageOptions options, Instant now) {
        Sort.Direction direction = Sort.Direction.fromString(options.direction());
        Sort sort = Sort.by(direction, options.sortBy()).and(Sort.by("id").ascending());
        return EventPageResponse.from(events.findAll(specification(criteria, now),
                PageRequest.of(options.page(), options.size(), sort)));
    }

    private static Specification<Event> specification(EventSearchCriteria criteria, Instant now) {
        return (root, query, builder) -> {
            ArrayList<Predicate> predicates = new ArrayList<>();
            predicates.add(builder.isNull(root.get("deletedAt")));
            predicates.add(builder.greaterThan(root.get("startsAt"), now));
            if (criteria.name() != null) {
                predicates.add(builder.like(builder.lower(root.get("name")),
                        contains(criteria.name()), '\\'));
            }
            if (criteria.venue() != null) {
                predicates.add(builder.like(builder.lower(root.get("venue")),
                        contains(criteria.venue()), '\\'));
            }
            if (criteria.category() != null) {
                predicates.add(builder.equal(builder.lower(root.get("category")),
                        criteria.category().trim().toLowerCase(Locale.ROOT)));
            }
            if (criteria.dateFrom() != null) {
                predicates.add(builder.greaterThanOrEqualTo(root.get("startsAt"),
                        criteria.dateFrom().atStartOfDay(ZoneOffset.UTC).toInstant()));
            }
            if (criteria.dateTo() != null) {
                predicates.add(builder.lessThan(root.get("startsAt"),
                        criteria.dateTo().plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant()));
            }
            if (criteria.priceMin() != null) {
                predicates.add(builder.greaterThanOrEqualTo(root.get("ticketPrice"), criteria.priceMin()));
            }
            if (criteria.priceMax() != null) {
                predicates.add(builder.lessThanOrEqualTo(root.get("ticketPrice"), criteria.priceMax()));
            }
            return builder.and(predicates.toArray(Predicate[]::new));
        };
    }

    private static String contains(String input) {
        String escaped = input.trim().toLowerCase(Locale.ROOT)
                .replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
        return "%" + escaped + "%";
    }

    private static void validate(EventSearchCriteria criteria, EventPageOptions options) {
        if (options.page() < 0 || options.size() < 1 || options.size() > 100) {
            throw badSearch("Page must be nonnegative and size must be between 1 and 100");
        }
        if (!Set.of("startsAt", "ticketPrice", "name").contains(options.sortBy())) {
            throw badSearch("Unsupported sort field");
        }
        if (!options.direction().equalsIgnoreCase("asc") && !options.direction().equalsIgnoreCase("desc")) {
            throw badSearch("Sort direction must be asc or desc");
        }
        LocalDate from = criteria.dateFrom();
        LocalDate to = criteria.dateTo();
        if (from != null && to != null && from.isAfter(to)) {
            throw badSearch("dateFrom must not be after dateTo");
        }
        if (to != null && to.equals(LocalDate.MAX)) {
            throw badSearch("dateTo is outside the supported range");
        }
        BigDecimal min = criteria.priceMin();
        BigDecimal max = criteria.priceMax();
        if ((min != null && min.signum() < 0) || (max != null && max.signum() < 0)
                || (min != null && max != null && min.compareTo(max) > 0)) {
            throw badSearch("Invalid ticket price range");
        }
    }

    private static ResponseStatusException badSearch(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    @Transactional(readOnly = true)
    EventResponse details(long id) {
        return events.findByIdAndDeletedAtIsNull(id).map(EventResponse::from).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Event not found"));
    }

    EventResponse create(CreateEventRequest request) {
        requireFuture(request.startsAt(), clock.instant());
        if (request.eventCode() != null) {
            try {
                return insert(request, code(request.eventCode()));
            } catch (DataIntegrityViolationException conflict) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Event code already exists");
            }
        }
        // A generated code is checked by the unique index itself, never by a prior lookup, so two
        // concurrent creates cannot both pass a check and then collide. A failed insert aborts its
        // PostgreSQL transaction, so each attempt runs in a transaction of its own.
        for (int attempt = 1; ; attempt++) {
            try {
                return insert(request, codes.next());
            } catch (DataIntegrityViolationException collision) {
                if (!violates(collision, CODE_UNIQUE_INDEX)) throw collision;
                if (attempt == GENERATED_CODE_ATTEMPTS) {
                    throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                            "Could not generate a unique event code. Please try again.");
                }
            }
        }
    }

    private EventResponse insert(CreateEventRequest request, String eventCode) {
        return transactions.execute(status -> {
            Instant now = clock.instant();
            requireFuture(request.startsAt(), now);
            Event event = new Event(eventCode, request.name().trim(), request.venue().trim(),
                    request.category().trim(), request.startsAt(), request.ticketPrice(),
                    request.totalCapacity(), request.coverImageUrl(), now);
            EventResponse response = EventResponse.from(events.saveAndFlush(event));
            catalogCache.invalidateAfterCommit();
            return response;
        });
    }

    private static boolean violates(DataIntegrityViolationException exception, String constraint) {
        String message = exception.getMostSpecificCause().getMessage();
        return message != null && message.contains(constraint);
    }

    @Transactional
    EventResponse update(long id, UpdateEventRequest request) {
        Event event = active(id);
        Instant now = clock.instant();
        requireFuture(request.startsAt(), now);
        if ((!event.startsAt().equals(request.startsAt()) || !event.venue().equals(request.venue().trim()))
                && confirmedBookings.existsForEvent(id)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Event date or venue cannot change while confirmed bookings exist");
        }
        event.update(code(request.eventCode()), request.name().trim(), request.venue().trim(),
                request.category().trim(), request.startsAt(), request.ticketPrice(),
                request.coverImageUrl(), now);
        try {
            EventResponse response = EventResponse.from(events.saveAndFlush(event));
            catalogCache.invalidateAfterCommit();
            return response;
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
        EventResponse response = EventResponse.from(events.saveAndFlush(event));
        catalogCache.invalidateAfterCommit();
        return response;
    }

    @Transactional
    void delete(long id) {
        Event event = active(id);
        if (confirmedBookings.existsForEvent(id)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Event cannot be deleted while confirmed bookings exist");
        }
        event.softDelete(clock.instant());
        events.saveAndFlush(event);
        catalogCache.invalidateAfterCommit();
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
