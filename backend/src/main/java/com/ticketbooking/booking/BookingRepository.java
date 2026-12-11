package com.ticketbooking.booking;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

interface BookingRepository extends JpaRepository<Booking, Long> {
    boolean existsByEventIdAndStatus(long eventId, BookingStatus status);
    List<Booking> findByUserIdOrderByBookedAtDescIdDesc(long userId);
}
