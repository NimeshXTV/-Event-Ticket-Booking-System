package com.ticketbooking.booking;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "bookings")
class Booking {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "user_id", nullable = false)
    private long userId;
    @Column(name = "event_id", nullable = false)
    private long eventId;
    @Column(name = "ticket_quantity", nullable = false)
    private int ticketQuantity;
    @Column(name = "unit_price", nullable = false, precision = 12, scale = 2)
    private BigDecimal unitPrice;
    @Column(name = "total_price", nullable = false, precision = 22, scale = 2)
    private BigDecimal totalPrice;
    @Column(nullable = false, length = 3)
    private String currency;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private BookingStatus status;
    @Column(name = "booked_at", nullable = false)
    private Instant bookedAt;
    @Column(name = "cancelled_at")
    private Instant cancelledAt;

    protected Booking() {}

    Booking(long userId, long eventId, int ticketQuantity, BigDecimal unitPrice,
            String currency, Instant bookedAt) {
        this.userId = userId;
        this.eventId = eventId;
        this.ticketQuantity = ticketQuantity;
        this.unitPrice = unitPrice;
        this.totalPrice = unitPrice.multiply(BigDecimal.valueOf(ticketQuantity));
        this.currency = currency;
        this.status = BookingStatus.CONFIRMED;
        this.bookedAt = bookedAt;
    }

    void cancel(Instant now) {
        if (status != BookingStatus.CONFIRMED) {
            throw new IllegalStateException("Booking is already cancelled");
        }
        status = BookingStatus.CANCELLED;
        cancelledAt = now;
    }

    Long id() { return id; }
    long userId() { return userId; }
    long eventId() { return eventId; }
    int ticketQuantity() { return ticketQuantity; }
    BigDecimal unitPrice() { return unitPrice; }
    BigDecimal totalPrice() { return totalPrice; }
    String currency() { return currency; }
    BookingStatus status() { return status; }
    Instant bookedAt() { return bookedAt; }
    Instant cancelledAt() { return cancelledAt; }
}
