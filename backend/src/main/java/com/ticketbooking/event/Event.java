package com.ticketbooking.event;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "events")
class Event {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "event_code", nullable = false, length = 64)
    private String eventCode;
    @Column(nullable = false, length = 200)
    private String name;
    @Column(nullable = false, length = 200)
    private String venue;
    @Column(nullable = false, length = 80)
    private String category;
    @Column(name = "starts_at", nullable = false)
    private Instant startsAt;
    @Column(name = "ticket_price", nullable = false, precision = 12, scale = 2)
    private BigDecimal ticketPrice;
    @Column(nullable = false, length = 3)
    private String currency = "INR";
    @Column(name = "total_capacity", nullable = false)
    private int totalCapacity;
    @Column(name = "available_seats", nullable = false)
    private int availableSeats;
    @Column(name = "cover_image_url", length = 2048)
    private String coverImageUrl;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;
    @Column(name = "updated_at")
    private Instant updatedAt;
    @Column(name = "deleted_at")
    private Instant deletedAt;

    protected Event() {}

    Event(String eventCode, String name, String venue, String category, Instant startsAt,
          BigDecimal ticketPrice, int capacity, String coverImageUrl, Instant now) {
        changeDetails(eventCode, name, venue, category, startsAt, ticketPrice, coverImageUrl);
        this.totalCapacity = capacity;
        this.availableSeats = capacity;
        this.createdAt = now;
    }

    void update(String eventCode, String name, String venue, String category, Instant startsAt,
                BigDecimal ticketPrice, String coverImageUrl, Instant now) {
        changeDetails(eventCode, name, venue, category, startsAt, ticketPrice, coverImageUrl);
        this.updatedAt = now;
    }

    private void changeDetails(String eventCode, String name, String venue, String category,
                               Instant startsAt, BigDecimal ticketPrice, String coverImageUrl) {
        this.eventCode = eventCode;
        this.name = name;
        this.venue = venue;
        this.category = category;
        this.startsAt = startsAt;
        this.ticketPrice = ticketPrice;
        this.coverImageUrl = coverImageUrl;
    }

    void addSeats(int seats, Instant now) {
        if (seats <= 0) throw new IllegalArgumentException("Seats must be positive");
        totalCapacity = Math.addExact(totalCapacity, seats);
        availableSeats = Math.addExact(availableSeats, seats);
        updatedAt = now;
    }

    void reserveSeats(int tickets, Instant now) {
        if (tickets <= 0 || tickets > availableSeats) {
            throw new IllegalArgumentException("Tickets exceed available seats");
        }
        availableSeats -= tickets;
        updatedAt = now;
    }

    void restoreSeats(int tickets, Instant now) {
        if (tickets <= 0) throw new IllegalArgumentException("Tickets must be positive");
        int restored = Math.addExact(availableSeats, tickets);
        if (restored > totalCapacity) {
            throw new IllegalStateException("Restoring tickets would exceed event capacity");
        }
        availableSeats = restored;
        updatedAt = now;
    }

    void softDelete(Instant now) {
        deletedAt = now;
        updatedAt = now;
    }

    Long id() { return id; }
    String eventCode() { return eventCode; }
    String name() { return name; }
    String venue() { return venue; }
    String category() { return category; }
    Instant startsAt() { return startsAt; }
    BigDecimal ticketPrice() { return ticketPrice; }
    String currency() { return currency; }
    int totalCapacity() { return totalCapacity; }
    int availableSeats() { return availableSeats; }
    String coverImageUrl() { return coverImageUrl; }
    Instant createdAt() { return createdAt; }
    Instant updatedAt() { return updatedAt; }
    Instant deletedAt() { return deletedAt; }
}
