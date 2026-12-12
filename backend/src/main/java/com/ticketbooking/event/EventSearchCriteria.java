package com.ticketbooking.event;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;

/**
 * Search filters. {@code dateFrom} and {@code dateTo} are calendar days in {@code timeZone},
 * which is UTC unless the client asks for another zone.
 */
record EventSearchCriteria(String name, String venue, String category,
                           LocalDate dateFrom, LocalDate dateTo,
                           BigDecimal priceMin, BigDecimal priceMax, ZoneId timeZone) {
    static EventSearchCriteria empty() {
        return new EventSearchCriteria(null, null, null, null, null, null, null, ZoneOffset.UTC);
    }
}
