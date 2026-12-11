package com.ticketbooking.booking;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;
import java.util.List;

@RestController
class BookingController {
    private final BookingService bookings;

    BookingController(BookingService bookings) { this.bookings = bookings; }

    @GetMapping("/api/bookings/me")
    List<BookingHistoryResponse> history(@AuthenticationPrincipal Jwt principal) {
        return bookings.history(principal.getSubject());
    }

    @PostMapping("/api/bookings/{id}/cancel")
    BookingResponse cancel(@PathVariable long id, @AuthenticationPrincipal Jwt principal) {
        return bookings.cancel(id, principal.getSubject());
    }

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
