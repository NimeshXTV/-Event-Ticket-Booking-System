package com.ticketbooking.booking;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

record BookingRequest(@NotNull @Min(1) Integer tickets) {}
