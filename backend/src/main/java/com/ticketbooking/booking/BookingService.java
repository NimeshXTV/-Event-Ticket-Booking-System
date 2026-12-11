package com.ticketbooking.booking;

import com.ticketbooking.event.EventBookingOperations;
import com.ticketbooking.event.EventBookingSnapshot;
import com.ticketbooking.notification.NotificationOutboxWriter;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;

@Service
class BookingService {
    private final EventBookingOperations events;
    private final BookingRepository bookings;
    private final NotificationOutboxWriter outbox;
    private final Clock clock;

    BookingService(EventBookingOperations events, BookingRepository bookings,
                   NotificationOutboxWriter outbox, Clock clock) {
        this.events = events;
        this.bookings = bookings;
        this.outbox = outbox;
        this.clock = clock;
    }

    @Transactional
    BookingResponse book(long eventId, int tickets, String principalSubject) {
        long userId;
        try {
            userId = Long.parseLong(principalSubject);
            if (userId <= 0) throw new NumberFormatException();
        } catch (NumberFormatException invalidSubject) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid authentication subject");
        }
        EventBookingSnapshot snapshot = events.reserve(eventId, tickets);
        Booking booking = bookings.saveAndFlush(new Booking(userId, snapshot.eventId(), tickets,
                snapshot.unitPrice(), snapshot.currency(), clock.instant()));
        outbox.bookingConfirmed(booking.id(), userId, snapshot.eventId(), tickets,
                booking.unitPrice(), booking.totalPrice(), snapshot.currency(), clock.instant());
        return BookingResponse.from(booking);
    }
}
