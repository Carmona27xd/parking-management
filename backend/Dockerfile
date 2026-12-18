FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /app
COPY pom.xml .
COPY src src
RUN mvn -B verify
COPY health/HealthProbe.java health/HealthProbe.java
RUN javac -d health health/HealthProbe.java

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /app/target/parking-0.1.0.jar app.jar
COPY --from=build /app/health/HealthProbe.class health/HealthProbe.class
USER 10001
HEALTHCHECK --interval=10s --timeout=7s --start-period=40s --retries=6 CMD ["java", "-Xms8m", "-Xmx16m", "-cp", "/app/health", "HealthProbe", "http://127.0.0.1:8080/api/health/readiness"]
ENTRYPOINT ["java", "-jar", "app.jar"]
