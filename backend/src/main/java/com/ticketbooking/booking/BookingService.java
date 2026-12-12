package com.ticketbooking.booking;

import com.ticketbooking.event.EventBookingOperations;
import com.ticketbooking.event.EventBookingSnapshot;
import com.ticketbooking.event.EventBookingDetails;
import com.ticketbooking.notification.NotificationOutboxWriter;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import tools.jackson.databind.ObjectMapper;

@Service
class BookingService {
    private final EventBookingOperations events;
    private final BookingRepository bookings;
    private final NotificationOutboxWriter outbox;
    private final Clock clock;
    private final BookingIdempotencyStore idempotency;
    private final ObjectMapper json;
    private final Duration expiration;

    BookingService(EventBookingOperations events, BookingRepository bookings,
                   NotificationOutboxWriter outbox, Clock clock, BookingIdempotencyStore idempotency,
                   ObjectMapper json, @Value("${booking.idempotency.expiration:PT24H}") Duration expiration) {
        this.events = events;
        this.bookings = bookings;
        this.outbox = outbox;
        this.clock = clock;
        this.idempotency = idempotency;
        this.json = json;
        if (expiration.isZero() || expiration.isNegative()) {
            throw new IllegalArgumentException("booking.idempotency.expiration must be positive");
        }
        this.expiration = expiration;
    }

    @Transactional
    BookingResponse book(long eventId, int tickets, String principalSubject) {
        long userId = userId(principalSubject);
        return createBooking(eventId, tickets, userId);
    }

    @Transactional(readOnly = true)
    List<BookingHistoryResponse> history(String principalSubject) {
        long userId = userId(principalSubject);
        List<Booking> owned = bookings.findByUserIdOrderByBookedAtDescIdDesc(userId);
        Set<Long> eventIds = owned.stream().map(Booking::eventId).collect(Collectors.toSet());
        var details = events.detailsForHistory(eventIds);
        return owned.stream().map(booking -> BookingHistoryResponse.from(
                booking, details.get(booking.eventId()))).toList();
    }

    @Transactional
    BookingResponse cancel(long bookingId, String principalSubject) {
        long userId = userId(principalSubject);
        long eventId = bookings.findEventIdById(bookingId).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking not found"));
        // All inventory and management paths lock the event before touching booking rows.
        // One lock order (event, then booking) prevents deadlocks between concurrent bookings,
        // cancellations and admin changes to the same event.
        events.lockForCancellation(eventId);
        Booking booking = bookings.findByIdForUpdate(bookingId).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking not found"));
        if (booking.userId() != userId) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Booking belongs to another user");
        }
        if (booking.status() != BookingStatus.CONFIRMED) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Booking is already cancelled");
        }
        events.restoreCancelledSeats(eventId, booking.ticketQuantity());
        Instant now = clock.instant();
        booking.cancel(now);
        bookings.saveAndFlush(booking);
        outbox.bookingCancelled(booking.id(), userId, eventId, booking.ticketQuantity(),
                booking.unitPrice(), booking.totalPrice(), booking.currency(), now);
        return BookingResponse.from(booking);
    }

    private BookingResponse createBooking(long eventId, int tickets, long userId) {
        // The outbox row commits in the same transaction as the seat deduction: an email is
        // recorded only for a committed booking, and a failed outbox insert rolls the booking back.
        EventBookingSnapshot snapshot = events.reserve(eventId, tickets);
        Booking booking = bookings.saveAndFlush(new Booking(userId, snapshot.eventId(), tickets,
                snapshot.unitPrice(), snapshot.currency(), clock.instant()));
        outbox.bookingConfirmed(booking.id(), userId, snapshot.eventId(), tickets,
                booking.unitPrice(), booking.totalPrice(), snapshot.currency(), clock.instant());
        return BookingResponse.from(booking);
    }

    @Transactional
    BookingIdempotencyStore.SavedResponse bookIdempotently(long eventId, int tickets,
                                                            String principalSubject, String key) {
        if (key.isBlank() || key.length() > 128) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Idempotency-Key must be nonblank and at most 128 characters");
        }
        long userId = userId(principalSubject);
        String fingerprint = fingerprint(eventId, tickets);
        idempotency.lock(userId, key);
        Instant now = clock.instant();
        var previous = idempotency.findActive(userId, key, now);
        // A retry replays the stored first response unchanged, even if the event or its price has
        // changed since, so a client unsure whether it booked sees exactly what the server returned.
        if (previous.isPresent()) {
            if (!previous.get().fingerprint().equals(fingerprint)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Idempotency-Key was already used for a different booking request");
            }
            return previous.get();
        }

        BookingResponse booking = createBooking(eventId, tickets, userId);
        String payload = json.writeValueAsString(booking);
        var response = new BookingIdempotencyStore.SavedResponse(fingerprint, HttpStatus.CREATED.value(), payload);
        // Saved in the booking's transaction: if the booking fails, the key is not consumed.
        idempotency.save(userId, key, fingerprint, response, now, now.plus(expiration));
        return response;
    }

    private static long userId(String principalSubject) {
        try {
            long userId = Long.parseLong(principalSubject);
            if (userId > 0) return userId;
        } catch (NumberFormatException invalidSubject) {
            // Treat malformed token subjects exactly like other invalid authentication.
        }
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid authentication subject");
    }

    private static String fingerprint(long eventId, int tickets) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(
                    (eventId + ":" + tickets).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException unavailable) {
            throw new IllegalStateException("SHA-256 is required", unavailable);
        }
    }
}
