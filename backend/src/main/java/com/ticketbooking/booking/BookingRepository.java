package com.ticketbooking.booking;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;

interface BookingRepository extends JpaRepository<Booking, Long> {
    boolean existsByEventIdAndStatus(long eventId, BookingStatus status);
    List<Booking> findByUserIdOrderByBookedAtDescIdDesc(long userId);

    @Query("select b.eventId from Booking b where b.id = :id")
    Optional<Long> findEventIdById(@Param("id") long id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select b from Booking b where b.id = :id")
    Optional<Booking> findByIdForUpdate(@Param("id") long id);
}
