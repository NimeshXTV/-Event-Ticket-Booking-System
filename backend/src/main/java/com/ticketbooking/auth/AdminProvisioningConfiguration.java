package com.ticketbooking.auth;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
class AdminProvisioningConfiguration {

    @Bean("adminProvisioner")
    @ConditionalOnProperty(name = "security.admin.provision.enabled", havingValue = "true")
    ApplicationRunner adminProvisioner(
            AdminProvisioningService provisioner,
            @Value("${security.admin.name:}") String name,
            @Value("${security.admin.email:}") String email,
            @Value("${security.admin.password:}") String password) {
        return arguments -> provisioner.provision(name, email, password);
    }
}
