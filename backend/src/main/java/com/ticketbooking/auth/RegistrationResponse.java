package com.ticketbooking.auth;

import java.time.Instant;

record RegistrationResponse(Long id, String name, String email, UserRole role, Instant createdAt) {
    static RegistrationResponse from(UserAccount user) {
        return new RegistrationResponse(
                user.getId(), user.getName(), user.getEmail(), user.getRole(), user.getCreatedAt());
    }
}
