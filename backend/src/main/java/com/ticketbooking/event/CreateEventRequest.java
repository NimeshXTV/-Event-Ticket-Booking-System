package com.ticketbooking.event;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.Instant;

record CreateEventRequest(
        @NotBlank @Size(max = 64) String eventCode,
        @NotBlank @Size(max = 200) String name,
        @NotBlank @Size(max = 200) String venue,
        @NotBlank @Size(max = 80) String category,
        @NotNull Instant startsAt,
        @NotNull @DecimalMin("0.00") @Digits(integer = 10, fraction = 2) BigDecimal ticketPrice,
        @NotNull @Min(0) @Max(Integer.MAX_VALUE) Integer totalCapacity,
        @Size(max = 2048) String coverImageUrl
) {}
