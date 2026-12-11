package com.ticketbooking.event;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

record AddSeatsRequest(@NotNull @Min(1) Integer seats) {}
