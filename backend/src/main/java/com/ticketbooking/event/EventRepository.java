package com.ticketbooking.event;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.util.Optional;
import java.time.Instant;

interface EventRepository extends JpaRepository<Event, Long>, JpaSpecificationExecutor<Event> {
    Optional<Event> findByIdAndDeletedAtIsNull(long id);

    // SELECT ... FOR UPDATE: every booking, cancellation and admin change to one event queues on
    // this row lock, so seat checks and seat updates cannot interleave and oversell. Under heavy
    // contention this is simpler and safer than optimistic locking with client retries.
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select e from Event e where e.id = :id and e.deletedAt is null")
    Optional<Event> findActiveForUpdate(@Param("id") long id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select e from Event e where e.id = :id")
    Optional<Event> findByIdForUpdate(@Param("id") long id);

    @Query("select min(e.startsAt) from Event e where e.deletedAt is null and e.startsAt > :now")
    Optional<Instant> findNextUpcomingStart(@Param("now") Instant now);
}
