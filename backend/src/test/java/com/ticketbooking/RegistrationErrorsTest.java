package com.ticketbooking;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class RegistrationErrorsTest {

    @Autowired MockMvc mockMvc;
    @Autowired JdbcTemplate jdbcTemplate;

    @Test
    void missingFieldsReturn400ProblemDetail() throws Exception {
        mockMvc.perform(post("/api/auth/register").contentType(APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.title").isNotEmpty())
                .andExpect(result -> assertThat(result.getResponse().getContentType())
                        .startsWith("application/problem+json"));
    }

    @Test
    void invalidFieldLengthsReturn400ProblemDetail() throws Exception {
        String email = "length-" + UUID.randomUUID() + "@example.com";
        String longName = "A".repeat(201);
        mockMvc.perform(post("/api/auth/register").contentType(APPLICATION_JSON)
                        .content(json(longName, email, "ValidPassword42!")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400));

        mockMvc.perform(post("/api/auth/register").contentType(APPLICATION_JSON)
                        .content(json("Alice", email, "short")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400));
    }

    @Test
    void bcryptByteLimitReturns400ProblemDetail() throws Exception {
        String email = "bytes-" + UUID.randomUUID() + "@example.com";
        mockMvc.perform(post("/api/auth/register").contentType(APPLICATION_JSON)
                        .content(json("Alice", email, "🙂".repeat(19))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400));
    }

    @Test
    void duplicateNormalizedEmailReturns409ProblemDetail() throws Exception {
        String local = "duplicate-" + UUID.randomUUID();
        mockMvc.perform(post("/api/auth/register").contentType(APPLICATION_JSON)
                        .content(json("Alice", local + "@Example.com", "ValidPassword42!")))
                .andExpect(status().isCreated());

        mockMvc.perform(post("/api/auth/register").contentType(APPLICATION_JSON)
                        .content(json("Other", local.toUpperCase() + "@example.com", "AnotherPassword42!")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status").value(409))
                .andExpect(result -> assertThat(result.getResponse().getContentType())
                        .startsWith("application/problem+json"));

        assertThat(jdbcTemplate.queryForObject(
                "select count(*) from users where email = ?", Long.class, local + "@example.com"))
                .isEqualTo(1L);
    }

    @Test
    void concurrentDuplicateRequestsCreateOnlyOneUser() throws Exception {
        String email = "concurrent-" + UUID.randomUUID() + "@example.com";
        CountDownLatch start = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var first = executor.submit(() -> registerWhenReleased(start, email));
            var second = executor.submit(() -> registerWhenReleased(start, email.toUpperCase()));
            start.countDown();
            assertThat(List.of(first.get(), second.get())).containsExactlyInAnyOrder(201, 409);
        }
        assertThat(jdbcTemplate.queryForObject(
                "select count(*) from users where email = ?", Long.class, email))
                .isEqualTo(1L);
    }

    @Test
    void databaseRejectsEmailDuplicatesRegardlessOfCase() {
        String email = "database-" + UUID.randomUUID() + "@example.com";
        jdbcTemplate.update(
                "insert into users (name, email, password_hash, role, created_at) values (?, ?, ?, ?, ?)",
                "Alice", email, "test-only-hash", "USER", OffsetDateTime.now(ZoneOffset.UTC));

        assertThatThrownBy(() -> jdbcTemplate.update(
                "insert into users (name, email, password_hash, role, created_at) values (?, ?, ?, ?, ?)",
                "Other", email.toUpperCase(), "test-only-hash", "USER", OffsetDateTime.now(ZoneOffset.UTC)))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    private int registerWhenReleased(CountDownLatch start, String email) throws Exception {
        start.await();
        return mockMvc.perform(post("/api/auth/register").contentType(APPLICATION_JSON)
                        .content(json("Alice", email, "ValidPassword42!")))
                .andReturn().getResponse().getStatus();
    }

    private String json(String name, String email, String password) {
        return """
                {"name":"%s","email":"%s","password":"%s"}
                """.formatted(name, email, password);
    }
}
