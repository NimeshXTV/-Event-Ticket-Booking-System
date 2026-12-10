package com.ticketbooking.auth;

import jakarta.validation.Validator;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.util.Locale;

@Service
class AdminProvisioningService {

    private final UserRepository users;
    private final PasswordEncoder passwordEncoder;
    private final Validator validator;

    AdminProvisioningService(UserRepository users, PasswordEncoder passwordEncoder, Validator validator) {
        this.users = users;
        this.passwordEncoder = passwordEncoder;
        this.validator = validator;
    }

    @Transactional
    void provision(String name, String email, String password) {
        RegistrationRequest candidate = new RegistrationRequest(name, email, password);
        if (!validator.validate(candidate).isEmpty()
                || password.getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new IllegalArgumentException("Invalid admin provisioning settings");
        }
        String normalizedEmail = email.trim().toLowerCase(Locale.ROOT);
        UserAccount existing = users.findByEmail(normalizedEmail).orElse(null);
        if (existing != null) {
            if (existing.getRole() != UserRole.ADMIN) {
                throw new IllegalStateException("Configured admin email belongs to a non-admin user");
            }
            return;
        }
        users.saveAndFlush(UserAccount.admin(
                name.trim(), normalizedEmail, passwordEncoder.encode(password)));
    }
}
