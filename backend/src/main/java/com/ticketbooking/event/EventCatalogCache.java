package com.ticketbooking.event;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import java.util.function.Supplier;

@Component
class EventCatalogCache {
    private static final Logger log = LoggerFactory.getLogger(EventCatalogCache.class);
    static final String GENERATION_KEY = "event-ticket-booking:catalog:v1:generation";
    private static final String ENTRY_PREFIX = "event-ticket-booking:catalog:v1:gen:";

    private final StringRedisTemplate redis;
    private final ObjectMapper json;
    private final Clock clock;
    private final Duration ttl;

    EventCatalogCache(StringRedisTemplate redis, ObjectMapper json, Clock clock,
                      @Value("${catalog.cache.ttl:PT60S}") Duration ttl) {
        if (ttl.isNegative() || ttl.isZero()) {
            throw new IllegalArgumentException("catalog.cache.ttl must be positive");
        }
        this.redis = redis;
        this.json = json;
        this.clock = clock;
        this.ttl = ttl;
    }

    EventPageResponse getOrLoad(EventPageOptions options, Supplier<CatalogLoad> loader) {
        String generation = readGeneration();
        if (generation == null) return loader.get().page();
        // Keys include the catalog generation. Advancing it makes every older page unreachable at
        // once, with no key scanning or deletion; the orphaned entries simply expire.
        String key = entryKey(generation, options);
        try {
            String payload = redis.opsForValue().get(key);
            if (payload != null) {
                CachedPage cached = json.readValue(payload, CachedPage.class);
                if (clock.instant().isBefore(cached.validUntil())) return cached.page();
            }
        } catch (RuntimeException cacheFailure) {
            log.warn("Catalog cache read failed; loading from PostgreSQL", cacheFailure);
        }

        CatalogLoad loaded = loader.get();
        Instant now = clock.instant();
        Instant validUntil = now.plus(ttl);
        // Never cache past the next event start, so a started event leaves the listing on time.
        if (loaded.nextStart() != null && loaded.nextStart().isBefore(validUntil)) {
            validUntil = loaded.nextStart();
        }
        Duration lifetime = Duration.between(now, validUntil);
        if (lifetime.isPositive()) {
            try {
                redis.opsForValue().set(key,
                        json.writeValueAsString(new CachedPage(loaded.page(), validUntil)), lifetime);
            } catch (RuntimeException cacheFailure) {
                log.warn("Catalog cache write failed; PostgreSQL result remains authoritative", cacheFailure);
            }
        }
        return loaded.page();
    }

    void invalidateAfterCommit() {
        if (!TransactionSynchronizationManager.isActualTransactionActive()
                || !TransactionSynchronizationManager.isSynchronizationActive()) {
            throw new IllegalStateException("Catalog invalidation requires an active transaction");
        }
        // Advance only after commit: a rolled-back change must not invalidate anything, and a read
        // that started before the commit caches under the old generation, which this makes unreachable.
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                try {
                    redis.opsForValue().increment(GENERATION_KEY);
                } catch (RuntimeException cacheFailure) {
                    log.warn("Catalog invalidation failed; cached pages remain bounded by their TTL", cacheFailure);
                }
            }
        });
    }

    private String readGeneration() {
        try {
            String generation = redis.opsForValue().get(GENERATION_KEY);
            return generation == null ? "0" : generation;
        } catch (RuntimeException cacheFailure) {
            log.warn("Catalog cache unavailable; loading from PostgreSQL", cacheFailure);
            return null;
        }
    }

    private static String entryKey(String generation, EventPageOptions options) {
        return ENTRY_PREFIX + generation + ":page:" + options.page() + ":size:" + options.size()
                + ":sort:" + options.sortBy() + ":direction:"
                + options.direction().toLowerCase(Locale.ROOT);
    }

    record CatalogLoad(EventPageResponse page, Instant nextStart) {}
    private record CachedPage(EventPageResponse page, Instant validUntil) {}
}
