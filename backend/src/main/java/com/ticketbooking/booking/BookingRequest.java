package com.ticketbooking.booking;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;

record BookingRequest(JsonNode tickets) {
    int quantity() {
        if (tickets == null || !tickets.isIntegralNumber()) {
            throw invalidQuantity();
        }
        try {
            int value = Integer.parseInt(tickets.asText());
            if (value > 0) return value;
        } catch (NumberFormatException invalidNumber) {
            // A JSON integer can be larger than the supported inventory range.
        }
        throw invalidQuantity();
    }

    private static ResponseStatusException invalidQuantity() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "tickets must be a positive integer");
    }
}
