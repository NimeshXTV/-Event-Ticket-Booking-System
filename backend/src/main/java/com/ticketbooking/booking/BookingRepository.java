package com.ticketbooking.booking;

import org.springframework.data.jpa.repository.JpaRepository;

interface BookingRepository extends JpaRepository<Booking, Long> {
    boolean existsByEventIdAndStatus(long eventId, BookingStatus status);
}
