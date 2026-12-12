package com.ticketbooking.event;

import org.springframework.stereotype.Component;

import java.security.SecureRandom;

/**
 * Generates readable event codes such as {@code EVT-7K3QZ9M2TB}: ten random Crockford base-32
 * characters (50 bits), which avoids ambiguous letters. Uniqueness is guaranteed by the database's
 * unique index, not by this generator.
 */
@Component
public class EventCodeGenerator {
    private static final char[] ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ".toCharArray();
    private static final int LENGTH = 10;
    private final SecureRandom random = new SecureRandom();

    public String next() {
        char[] code = new char[LENGTH];
        for (int i = 0; i < LENGTH; i++) {
            code[i] = ALPHABET[random.nextInt(ALPHABET.length)];
        }
        return "EVT-" + new String(code);
    }
}
