package com.ticketbooking;

import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = {
        "security.admin.provision.enabled=true",
        "security.admin.email=Admin@Example.com",
        "security.admin.password=AdminPassword42!",
        "security.admin.name=Bootstrap Admin"
})
@AutoConfigureMockMvc
class AdminProvisioningTest {

    @Autowired JdbcTemplate jdbcTemplate;
    @Autowired ApplicationContext context;
    @Autowired MockMvc mockMvc;
    @Autowired JwtDecoder jwtDecoder;

    @Test
    void explicitAdminProvisioningIsHashedAndIdempotent() throws Exception {
        var admin = jdbcTemplate.queryForMap(
                "select id, email, name, password_hash, role from users where email = ?",
                "admin@example.com");
        assertThat(admin.get("name")).isEqualTo("Bootstrap Admin");
        assertThat(admin.get("role")).isEqualTo("ADMIN");
        assertThat(admin.get("password_hash")).isNotEqualTo("AdminPassword42!");
        assertThat(new BCryptPasswordEncoder().matches(
                "AdminPassword42!", (String) admin.get("password_hash"))).isTrue();

        context.getBean("adminProvisioner", ApplicationRunner.class)
                .run(new DefaultApplicationArguments(new String[0]));
        assertThat(jdbcTemplate.queryForObject(
                "select count(*) from users where email = ?", Long.class, "admin@example.com"))
                .isEqualTo(1L);
        assertThat(jdbcTemplate.queryForObject(
                "select password_hash from users where email = ?", String.class, "admin@example.com"))
                .isEqualTo(admin.get("password_hash"));

        String body = mockMvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"ADMIN@EXAMPLE.COM","password":"AdminPassword42!"}
                                """))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String token = JsonPath.read(body, "$.accessToken");
        assertThat(jwtDecoder.decode(token).getClaimAsString("role")).isEqualTo("ADMIN");
    }
}
