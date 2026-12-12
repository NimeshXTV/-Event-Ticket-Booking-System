package com.ticketbooking;

import tools.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Instant;
import java.math.BigDecimal;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class EventManagementAcceptanceTest {
    @Autowired MockMvc mvc;
    @Autowired JwtEncoder encoder;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;

    @Test
    void eventMutationsRequireAdmin() throws Exception {
        String body = event("AUTH-" + UUID.randomUUID());
        mvc.perform(post("/api/events").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/events").header("Authorization", bearer("USER"))
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isForbidden());
        for (var action : new org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder[]{
                put("/api/events/1"), delete("/api/events/1"), post("/api/events/1/add-seats")}) {
            mvc.perform(action.header("Authorization", bearer("USER"))
                            .contentType(MediaType.APPLICATION_JSON).content("{}"))
                    .andExpect(status().isForbidden());
        }
    }

    @Test
    void adminCreatesAndUpdatesEventWithServerManagedInventory() throws Exception {
        String code = "CREATE-" + UUID.randomUUID();
        String response = mvc.perform(post("/api/events").header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content(event(code)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.eventCode").value(code.toUpperCase(java.util.Locale.ROOT)))
                .andExpect(jsonPath("$.currency").value("INR"))
                .andExpect(jsonPath("$.totalCapacity").value(10))
                .andExpect(jsonPath("$.availableSeats").value(10))
                .andExpect(jsonPath("$.createdAt").exists())
                .andReturn().getResponse().getContentAsString();
        long id = json.readTree(response).get("id").asLong();
        assertThat(id).isPositive();
        mvc.perform(put("/api/events/{id}", id).header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(updateEvent("UPDATED-" + UUID.randomUUID()).replace("City Hall", "Town Hall")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.venue").value("Town Hall"))
                .andExpect(jsonPath("$.availableSeats").value(10))
                .andExpect(jsonPath("$.updatedAt").exists());
        assertThat(jdbc.queryForObject("select updated_at is not null from events where id = ?", Boolean.class, id))
                .isTrue();
    }

    @Test
    void duplicateCodesAndInvalidInputsReturnProblemDetails() throws Exception {
        String code = "DUP-" + UUID.randomUUID();
        create(code);
        mvc.perform(post("/api/events").header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content(event(code)))
                .andExpect(status().isConflict())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
                .andExpect(jsonPath("$.status").value(409));
        mvc.perform(post("/api/events").header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400));
        mvc.perform(post("/api/events").header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(event("BAD-" + UUID.randomUUID()).replace("100.00", "-1.00")))
                .andExpect(status().isBadRequest());
    }

    @Test
    void omittedEventCodeIsGeneratedAsAUniqueReadableCode() throws Exception {
        String first = createWithoutCode();
        String second = createWithoutCode();
        assertThat(first).matches("EVT-[0-9A-Z]{10}");
        assertThat(second).matches("EVT-[0-9A-Z]{10}").isNotEqualTo(first);
        assertThat(jdbc.queryForObject("select count(*) from events where event_code in (?, ?)",
                Integer.class, first, second)).isEqualTo(2);
    }

    @Test
    void explicitNullEventCodeIsTreatedAsOmittedAndGenerated() throws Exception {
        var body = new java.util.HashMap<Object, Object>(json.readValue(event("IGNORED"), Map.class));
        body.put("eventCode", null);
        String response = mvc.perform(post("/api/events").header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        assertThat(json.readTree(response).get("eventCode").asString()).matches("EVT-[0-9A-Z]{10}");
    }

    @Test
    void explicitlyBlankOrOversizedEventCodesAreStillRejected() throws Exception {
        String valid = event("BLANK-" + UUID.randomUUID());
        for (String invalidCode : new String[]{"", "   ", "C".repeat(65)}) {
            mvc.perform(post("/api/events").header("Authorization", bearer("ADMIN"))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsString(withCode(valid, invalidCode))))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.status").value(400));
        }
    }

    @Test
    void addingSeatsAndSoftDeletionObserveInventoryLifecycle() throws Exception {
        long id = create("SEATS-" + UUID.randomUUID());
        mvc.perform(post("/api/events/{id}/add-seats", id).header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"seats\":5}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalCapacity").value(15))
                .andExpect(jsonPath("$.availableSeats").value(15));
        mvc.perform(delete("/api/events/{id}", id).header("Authorization", bearer("ADMIN")))
                .andExpect(status().isNoContent());
        assertThat(jdbc.queryForObject("select deleted_at is not null from events where id = ?", Boolean.class, id))
                .isTrue();
        mvc.perform(post("/api/events/{id}/add-seats", id).header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"seats\":1}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void capacityMustBePositiveAndStartMustBeFuture() throws Exception {
        mvc.perform(post("/api/events").header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(event("ZERO-" + UUID.randomUUID()).replace("\"totalCapacity\":10", "\"totalCapacity\":0")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400));
        mvc.perform(post("/api/events").header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(event("PAST-" + UUID.randomUUID()).replace("2099-01-01", "2000-01-01")))
                .andExpect(status().isBadRequest());
    }

    @Test
    void duplicateCodeOnUpdateLeavesOriginalEventUntouched() throws Exception {
        String original = "ORIGINAL-" + UUID.randomUUID();
        long id = create(original);
        String occupied = "OCCUPIED-" + UUID.randomUUID();
        create(occupied);
        mvc.perform(put("/api/events/{id}", id).header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content(updateEvent(occupied)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status").value(409));
        assertThat(jdbc.queryForObject("select event_code from events where id = ?", String.class, id))
                .isEqualTo(original.toUpperCase(java.util.Locale.ROOT));
    }

    @Test
    void seatInputAndIntegerOverflowLeaveInventoryUntouched() throws Exception {
        long id = create("LIMIT-" + UUID.randomUUID());
        mvc.perform(post("/api/events/{id}/add-seats", id).header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"seats\":0}"))
                .andExpect(status().isBadRequest());
        jdbc.update("update events set total_capacity = ?, available_seats = ? where id = ?",
                Integer.MAX_VALUE, Integer.MAX_VALUE, id);
        mvc.perform(post("/api/events/{id}/add-seats", id).header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"seats\":1}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400));
        assertThat(jdbc.queryForObject("select available_seats from events where id = ?", Integer.class, id))
                .isEqualTo(Integer.MAX_VALUE);
    }

    @Test
    void concurrentSeatAdditionsDoNotLoseUpdates() throws Exception {
        long id = create("CONCURRENT-" + UUID.randomUUID());
        CountDownLatch start = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var first = executor.submit(() -> addWhenReleased(start, id, 5));
            var second = executor.submit(() -> addWhenReleased(start, id, 7));
            start.countDown();
            assertThat(first.get()).isEqualTo(200);
            assertThat(second.get()).isEqualTo(200);
        }
        assertThat(jdbc.queryForObject("select total_capacity from events where id = ?", Integer.class, id))
                .isEqualTo(22);
        assertThat(jdbc.queryForObject("select available_seats from events where id = ?", Integer.class, id))
                .isEqualTo(22);
    }

    @Test
    void updateRejectsInventoryFields() throws Exception {
        long id = create("IMMUTABLE-" + UUID.randomUUID());
        mvc.perform(put("/api/events/{id}", id).header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(event("CAPACITY-" + UUID.randomUUID()).replace("\"totalCapacity\":10", "\"totalCapacity\":99")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400));
        mvc.perform(put("/api/events/{id}", id).header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(updateEvent("SEATS-" + UUID.randomUUID()).replace("{", "{\"availableSeats\":99,")))
                .andExpect(status().isBadRequest());
        assertThat(jdbc.queryForObject("select total_capacity from events where id = ?", Integer.class, id))
                .isEqualTo(10);
    }

    @Test
    void fieldLengthsAndPricePrecisionAreValidated() throws Exception {
        String body = event("FIELDS-" + UUID.randomUUID());
        for (String invalid : new String[]{
                body.replace("Concert", "N".repeat(201)),
                body.replace("City Hall", "V".repeat(201)),
                body.replace("CONCERT", "C".repeat(81)),
                body.replace("100.00", "100.001")}) {
            mvc.perform(post("/api/events").header("Authorization", bearer("ADMIN"))
                            .contentType(MediaType.APPLICATION_JSON).content(invalid))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.status").value(400));
        }
    }

    @Test
    void databaseEnforcesCaseInsensitiveEventCodeUniqueness() throws Exception {
        long id = create("DB-" + UUID.randomUUID());
        long otherId = create("OTHER-" + UUID.randomUUID());
        String code = jdbc.queryForObject("select event_code from events where id = ?", String.class, id);
        assertThatThrownBy(() -> jdbc.update("update events set event_code = ? where id = ?",
                code.toLowerCase(java.util.Locale.ROOT), otherId))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    private int addWhenReleased(CountDownLatch start, long id, int seats) throws Exception {
        start.await();
        return mvc.perform(post("/api/events/{id}/add-seats", id).header("Authorization", bearer("ADMIN"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"seats\":" + seats + "}")).andReturn().getResponse().getStatus();
    }

    private long create(String code) throws Exception {
        String response = mvc.perform(post("/api/events").header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content(event(code)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        return json.readTree(response).get("id").asLong();
    }

    private String createWithoutCode() throws Exception {
        var body = new java.util.HashMap<>(json.readValue(event("IGNORED"), Map.class));
        body.remove("eventCode");
        String response = mvc.perform(post("/api/events").header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        return json.readTree(response).get("eventCode").asString();
    }

    private Map<?, ?> withCode(String body, String code) throws Exception {
        var copy = new java.util.HashMap<Object, Object>(json.readValue(body, Map.class));
        copy.put("eventCode", code);
        return copy;
    }

    private String event(String code) throws Exception {
        return json.writeValueAsString(Map.of("eventCode", code, "name", "Concert",
                "venue", "City Hall", "category", "CONCERT", "startsAt", "2099-01-01T12:00:00Z",
                "ticketPrice", new BigDecimal("100.00"), "totalCapacity", 10));
    }

    private String updateEvent(String code) throws Exception {
        return json.writeValueAsString(Map.of("eventCode", code, "name", "Concert",
                "venue", "City Hall", "category", "CONCERT", "startsAt", "2099-01-01T12:00:00Z",
                "ticketPrice", new BigDecimal("100.00")));
    }

    private String bearer(String role) {
        JwtClaimsSet claims = JwtClaimsSet.builder().subject("1").issuedAt(Instant.now())
                .expiresAt(Instant.now().plusSeconds(300)).claim("role", role).build();
        return "Bearer " + encoder.encode(JwtEncoderParameters.from(
                JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }
}
