package com.ticketbooking.event;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.math.BigDecimal;
import java.time.LocalDate;

@RestController
@RequestMapping("/api/events")
class EventController {
    private final EventService service;

    EventController(EventService service) { this.service = service; }

    @GetMapping
    EventPageResponse list(@RequestParam(defaultValue = "0") int page,
                           @RequestParam(defaultValue = "20") int size,
                           @RequestParam(defaultValue = "startsAt") String sortBy,
                           @RequestParam(defaultValue = "asc") String direction) {
        return service.listUpcoming(new EventPageOptions(page, size, sortBy, direction));
    }

    @GetMapping("/search")
    EventPageResponse search(@RequestParam(required = false) String name,
                             @RequestParam(required = false) String venue,
                             @RequestParam(required = false) String category,
                             @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate dateFrom,
                             @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate dateTo,
                             @RequestParam(required = false) BigDecimal priceMin,
                             @RequestParam(required = false) BigDecimal priceMax,
                             @RequestParam(defaultValue = "0") int page,
                             @RequestParam(defaultValue = "20") int size,
                             @RequestParam(defaultValue = "startsAt") String sortBy,
                             @RequestParam(defaultValue = "asc") String direction) {
        return service.search(new EventSearchCriteria(name, venue, category, dateFrom, dateTo,
                priceMin, priceMax), new EventPageOptions(page, size, sortBy, direction));
    }

    @GetMapping("/{id}")
    EventResponse details(@PathVariable long id) { return service.details(id); }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    EventResponse create(@Valid @RequestBody CreateEventRequest request) {
        return service.create(request);
    }

    @PutMapping("/{id}")
    EventResponse update(@PathVariable long id, @Valid @RequestBody UpdateEventRequest request) {
        return service.update(id, request);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable long id) { service.delete(id); }

    @PostMapping("/{id}/add-seats")
    EventResponse addSeats(@PathVariable long id, @Valid @RequestBody AddSeatsRequest request) {
        return service.addSeats(id, request.seats());
    }
}
