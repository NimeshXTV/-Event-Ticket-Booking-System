package com.ticketbooking.event;

public interface ConfirmedBookingLookup {
    boolean existsForEvent(long eventId);
}
