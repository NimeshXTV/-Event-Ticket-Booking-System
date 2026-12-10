package com.ticketbooking;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;

@Import({TestcontainersConfiguration.class, AuthorizationTest.ProbeController.class})
@SpringBootTest
@AutoConfigureMockMvc
class AuthorizationTest {

    @Autowired MockMvc mockMvc;
    @Autowired JwtEncoder encoder;

    @Test
    void protectedEndpointRequiresAValidNonExpiredBearerToken() throws Exception {
        mockMvc.perform(get("/api/test/protected"))
                .andExpect(status().isUnauthorized())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
                .andExpect(jsonPath("$.status").value(401));
        mockMvc.perform(get("/api/test/protected")
                        .header("Authorization", "Bearer " + token("USER", Instant.now().plusSeconds(300))))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/test/protected")
                        .header("Authorization", "Bearer " + token("USER", Instant.now().minusSeconds(60))))
                .andExpect(status().isUnauthorized());

        String valid = token("USER", Instant.now().plusSeconds(300));
        String[] parts = valid.split("\\.");
        String signature = parts[2];
        parts[2] = (signature.charAt(0) == 'A' ? "B" : "A") + signature.substring(1);
        mockMvc.perform(get("/api/test/protected")
                        .header("Authorization", "Bearer " + String.join(".", parts)))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void userRoleIsForbiddenFromAdminEndpointButAdminRoleIsAllowed() throws Exception {
        mockMvc.perform(get("/api/admin/probe")
                        .header("Authorization", "Bearer " + token("USER", Instant.now().plusSeconds(300))))
                .andExpect(status().isForbidden())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
                .andExpect(jsonPath("$.status").value(403));
        mockMvc.perform(get("/api/admin/probe")
                        .header("Authorization", "Bearer " + token("ADMIN", Instant.now().plusSeconds(300))))
                .andExpect(status().isOk());
    }

    @Test
    void signedTokenWithoutExpirationIsRejected() throws Exception {
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .subject("123")
                .issuedAt(Instant.now())
                .claim("role", "USER")
                .build();
        String token = encoder.encode(JwtEncoderParameters.from(
                JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
        mockMvc.perform(get("/api/test/protected")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isUnauthorized());
    }

    private String token(String role, Instant expiresAt) {
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .subject("123")
                .issuedAt(Instant.now().minusSeconds(120))
                .expiresAt(expiresAt)
                .claim("role", role)
                .build();
        return encoder.encode(JwtEncoderParameters.from(
                JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }

    @RestController
    static class ProbeController {
        @GetMapping("/api/test/protected")
        String protectedResource() {
            return "protected";
        }

        @GetMapping("/api/admin/probe")
        String adminResource() {
            return "admin";
        }
    }
}
