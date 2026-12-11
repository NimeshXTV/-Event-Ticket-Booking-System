package com.ticketbooking.event;

import java.math.BigDecimal;
import java.time.LocalDate;

record EventSearchCriteria(String name, String venue, String category,
                           LocalDate dateFrom, LocalDate dateTo,
                           BigDecimal priceMin, BigDecimal priceMax) {
    static EventSearchCriteria empty() {
        return new EventSearchCriteria(null, null, null, null, null, null, null);
    }
}
