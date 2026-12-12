# Production image for the Spring Boot backend. Build on a workstation, not on the server:
#   docker build --platform linux/amd64 --build-context rds=deploy/rds -t eventbook-backend:<git-sha> backend
FROM eclipse-temurin:21-jdk-noble AS build
WORKDIR /workspace
COPY mvnw pom.xml ./
COPY .mvn .mvn
RUN ./mvnw -B -q dependency:go-offline
COPY src src
# The full test suite needs Docker (Testcontainers) and runs before images are built.
RUN ./mvnw -B -q package -DskipTests -Djacoco.skip=true \
    && java -Djarmode=tools -jar target/backend-0.0.1-SNAPSHOT.jar extract --destination /workspace/app

FROM eclipse-temurin:21-jre-noble
RUN groupadd --system eventbook && useradd --system --gid eventbook --no-create-home eventbook
WORKDIR /opt/eventbook
COPY --from=build /workspace/app/ ./
# Public Amazon RDS root certificates, used for sslmode=verify-full (see deploy/rds/README.md).
COPY --from=rds --chmod=0644 global-bundle.pem /opt/eventbook/rds-ca.pem
USER eventbook
ENV SPRING_PROFILES_ACTIVE=prod
EXPOSE 8080
# Heap is a share of the container memory limit; exit on OOM so Docker restarts the container.
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=55", "-XX:+ExitOnOutOfMemoryError", "-jar", "backend-0.0.1-SNAPSHOT.jar"]
