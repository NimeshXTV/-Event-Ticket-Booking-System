package com.ticketbooking;

import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = "security.jwt.access-token-lifetime=PT5M")
@AutoConfigureMockMvc
class LoginLifetimeConfigurationTest {

    @Autowired MockMvc mockMvc;
    @Autowired JwtDecoder jwtDecoder;

    @Test
    void configuredLifetimeControlsTokenExpirationAndResponse() throws Exception {
        String email = "lifetime-" + UUID.randomUUID() + "@example.com";
        mockMvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"name":"Alice","email":"%s","password":"CorrectPassword42!"}
                                """.formatted(email)))
                .andExpect(status().isCreated());

        Instant before = Instant.now();
        String body = mockMvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"%s","password":"CorrectPassword42!"}
                                """.formatted(email)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.expiresIn").value(300))
                .andReturn().getResponse().getContentAsString();
        Instant after = Instant.now();

        String token = JsonPath.read(body, "$.accessToken");
        var jwt = jwtDecoder.decode(token);
        assertThat(jwt.getExpiresAt()).isBetween(before.plusSeconds(299), after.plusSeconds(301));
        assertThat(jwt.getExpiresAt().getEpochSecond() - jwt.getIssuedAt().getEpochSecond()).isEqualTo(300);
    }
}
