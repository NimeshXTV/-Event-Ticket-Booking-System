package com.ticketbooking.booking;

import com.ticketbooking.event.EventBookingDetails;

import java.math.BigDecimal;
import java.time.Instant;

record BookingHistoryResponse(long id, EventBookingDetails event, int tickets,
                              BigDecimal unitPrice, BigDecimal totalPrice, String currency,
                              BookingStatus status, Instant bookedAt, Instant cancelledAt) {
    static BookingHistoryResponse from(Booking booking, EventBookingDetails event) {
        return new BookingHistoryResponse(booking.id(), event, booking.ticketQuantity(),
                booking.unitPrice(), booking.totalPrice(), booking.currency(), booking.status(),
                booking.bookedAt(), booking.cancelledAt());
    }
}
