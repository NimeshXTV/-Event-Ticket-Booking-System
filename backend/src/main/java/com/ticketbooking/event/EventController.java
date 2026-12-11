package com.ticketbooking.event;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/events")
class EventController {
    private final EventService service;

    EventController(EventService service) { this.service = service; }

    @GetMapping
    EventPageResponse list() { return service.listUpcoming(); }

    @GetMapping("/search")
    EventPageResponse search() { return service.listUpcoming(); }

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
