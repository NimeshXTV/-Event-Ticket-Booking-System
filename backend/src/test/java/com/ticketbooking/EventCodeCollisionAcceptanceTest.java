package com.ticketbooking;

import com.ticketbooking.event.EventCodeGenerator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@Import({TestcontainersConfiguration.class, EventCodeCollisionAcceptanceTest.ScriptedCodes.class})
@SpringBootTest
@AutoConfigureMockMvc
class EventCodeCollisionAcceptanceTest {
    static final Deque<String> SCRIPT = new ArrayDeque<>();
    static final AtomicInteger CALLS = new AtomicInteger();

    @Autowired MockMvc mvc;
    @Autowired JwtEncoder encoder;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;

    @BeforeEach
    void resetScript() {
        SCRIPT.clear();
        CALLS.set(0);
    }

    @Test
    void generatedCodeThatCollidesIsRetriedWithAFreshCode() throws Exception {
        String taken = occupiedCode();
        String fresh = "EVT-" + suffix();
        SCRIPT.add(taken);
        SCRIPT.add(fresh);
        String name = "Retry " + UUID.randomUUID();

        mvc.perform(post("/api/events").header("Authorization", bearer())
                        .contentType(MediaType.APPLICATION_JSON).content(eventWithoutCode(name)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.eventCode").value(fresh));

        assertThat(CALLS.get()).isEqualTo(2);
        assertThat(jdbc.queryForObject("select count(*) from events where lower(event_code) = lower(?)",
                Integer.class, taken)).isEqualTo(1);
        assertThat(jdbc.queryForObject("select event_code from events where name = ?", String.class, name))
                .isEqualTo(fresh);
    }

    @Test
    void persistentGeneratedCollisionsFailWithoutInsertingAnEvent() throws Exception {
        String taken = occupiedCode();
        for (int i = 0; i < 20; i++) SCRIPT.add(taken);
        String name = "Exhausted " + UUID.randomUUID();

        mvc.perform(post("/api/events").header("Authorization", bearer())
                        .contentType(MediaType.APPLICATION_JSON).content(eventWithoutCode(name)))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.status").value(503));

        assertThat(CALLS.get()).isGreaterThan(1).isLessThan(20);
        assertThat(jdbc.queryForObject("select count(*) from events where name = ?", Integer.class, name))
                .isZero();
    }

    @Test
    void explicitDuplicateCodeIsRejectedWithoutGeneratingOne() throws Exception {
        String taken = occupiedCode();
        Map<String, Object> body = new HashMap<>(json.readValue(eventWithoutCode("Explicit"), Map.class));
        body.put("eventCode", taken.toLowerCase(Locale.ROOT));

        mvc.perform(post("/api/events").header("Authorization", bearer())
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status").value(409));

        assertThat(CALLS.get()).isZero();
    }

    private String occupiedCode() throws Exception {
        String code = "EVT-" + suffix();
        Map<String, Object> body = new HashMap<>(json.readValue(eventWithoutCode("Occupied"), Map.class));
        body.put("eventCode", code);
        mvc.perform(post("/api/events").header("Authorization", bearer())
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)))
                .andExpect(status().isCreated());
        return code;
    }

    private static String suffix() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 10).toUpperCase(Locale.ROOT);
    }

    private String eventWithoutCode(String name) throws Exception {
        return json.writeValueAsString(Map.of("name", name, "venue", "City Hall", "category", "Music",
                "startsAt", "2099-01-01T12:00:00Z", "ticketPrice", new BigDecimal("100.00"), "totalCapacity", 10));
    }

    private String bearer() {
        JwtClaimsSet claims = JwtClaimsSet.builder().subject("1").issuedAt(Instant.now())
                .expiresAt(Instant.now().plusSeconds(300)).claim("role", "ADMIN").build();
        return "Bearer " + encoder.encode(JwtEncoderParameters.from(
                JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class ScriptedCodes {
        @Bean @Primary
        EventCodeGenerator scriptedEventCodeGenerator() {
            return new EventCodeGenerator() {
                @Override
                public String next() {
                    CALLS.incrementAndGet();
                    String scripted = SCRIPT.poll();
                    return scripted != null ? scripted : super.next();
                }
            };
        }
    }
}
