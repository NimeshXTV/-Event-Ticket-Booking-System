package com.ticketbooking.event;

import java.math.BigDecimal;

public record EventBookingSnapshot(long eventId, BigDecimal unitPrice, String currency) {}
