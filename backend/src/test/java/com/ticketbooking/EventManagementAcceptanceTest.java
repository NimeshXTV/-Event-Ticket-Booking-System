package com.ticketbooking;

import tools.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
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

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class EventManagementAcceptanceTest {
    @Autowired MockMvc mvc;
    @Autowired JwtEncoder encoder;
    @Autowired ObjectMapper json;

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
                        .content(event("UPDATED-" + UUID.randomUUID()).replace("City Hall", "Town Hall")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.venue").value("Town Hall"))
                .andExpect(jsonPath("$.availableSeats").value(10))
                .andExpect(jsonPath("$.updatedAt").exists());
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
    void addingSeatsAndSoftDeletionObserveInventoryLifecycle() throws Exception {
        long id = create("SEATS-" + UUID.randomUUID());
        mvc.perform(post("/api/events/{id}/add-seats", id).header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"seats\":5}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalCapacity").value(15))
                .andExpect(jsonPath("$.availableSeats").value(15));
        mvc.perform(delete("/api/events/{id}", id).header("Authorization", bearer("ADMIN")))
                .andExpect(status().isNoContent());
        mvc.perform(post("/api/events/{id}/add-seats", id).header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"seats\":1}"))
                .andExpect(status().isNotFound());
    }

    private long create(String code) throws Exception {
        String response = mvc.perform(post("/api/events").header("Authorization", bearer("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content(event(code)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        return json.readTree(response).get("id").asLong();
    }

    private String event(String code) throws Exception {
        return json.writeValueAsString(Map.of("eventCode", code, "name", "Concert",
                "venue", "City Hall", "category", "CONCERT", "startsAt", "2099-01-01T12:00:00Z",
                "ticketPrice", new BigDecimal("100.00"), "totalCapacity", 10));
    }

    private String bearer(String role) {
        JwtClaimsSet claims = JwtClaimsSet.builder().subject("1").issuedAt(Instant.now())
                .expiresAt(Instant.now().plusSeconds(300)).claim("role", role).build();
        return "Bearer " + encoder.encode(JwtEncoderParameters.from(
                JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }
}
