package com.ticketbooking.booking;

import com.ticketbooking.event.ConfirmedBookingLookup;
import org.springframework.stereotype.Component;

@Component
class ConfirmedBookingLookupAdapter implements ConfirmedBookingLookup {
    private final BookingRepository bookings;

    ConfirmedBookingLookupAdapter(BookingRepository bookings) {
        this.bookings = bookings;
    }

    @Override
    public boolean existsForEvent(long eventId) {
        return bookings.existsByEventIdAndStatus(eventId, BookingStatus.CONFIRMED);
    }
}
