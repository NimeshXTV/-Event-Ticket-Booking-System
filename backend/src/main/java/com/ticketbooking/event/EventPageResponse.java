package com.ticketbooking.event;

import org.springframework.data.domain.Page;

import java.util.List;

record EventPageResponse(List<EventResponse> content, int page, int size,
                         long totalElements, int totalPages, boolean hasNext, boolean hasPrevious) {
    static EventPageResponse from(Page<Event> events) {
        return new EventPageResponse(events.getContent().stream().map(EventResponse::from).toList(),
                events.getNumber(), events.getSize(), events.getTotalElements(), events.getTotalPages(),
                events.hasNext(), events.hasPrevious());
    }
}
