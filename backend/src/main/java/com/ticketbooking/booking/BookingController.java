package com.ticketbooking.booking;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

@RestController
class BookingController {
    private final BookingService bookings;

    BookingController(BookingService bookings) { this.bookings = bookings; }

    @PostMapping("/api/events/{id}/book")
    ResponseEntity<?> book(@PathVariable long id, @Valid @RequestBody BookingRequest request,
                           @RequestHeader(value = "Idempotency-Key", required = false) String key,
                           @AuthenticationPrincipal Jwt principal) {
        int tickets = request.quantity();
        if (key == null) {
            return ResponseEntity.status(HttpStatus.CREATED)
                    .body(bookings.book(id, tickets, principal.getSubject()));
        }
        var saved = bookings.bookIdempotently(id, tickets, principal.getSubject(), key);
        return ResponseEntity.status(saved.status()).contentType(MediaType.APPLICATION_JSON)
                .body(saved.payload());
    }
}
