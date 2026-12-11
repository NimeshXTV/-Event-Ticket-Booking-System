package com.ticketbooking.booking;

import java.math.BigDecimal;
import java.time.Instant;

record BookingResponse(long id, long userId, long eventId, int tickets,
                       BigDecimal unitPrice, BigDecimal totalPrice, String currency,
                       BookingStatus status, Instant bookedAt, Instant cancelledAt) {
    static BookingResponse from(Booking booking) {
        return new BookingResponse(booking.id(), booking.userId(), booking.eventId(),
                booking.ticketQuantity(), booking.unitPrice(), booking.totalPrice(),
                booking.currency(), booking.status(), booking.bookedAt(), booking.cancelledAt());
    }
}
