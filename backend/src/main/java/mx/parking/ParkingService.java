package mx.parking;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Locale;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ParkingService {
    private final JdbcClient db;

    ParkingService(JdbcClient db) {
        this.db = db;
    }

    public record Config(int capacity, BigDecimal hourlyRate) {}

    public record Stay(long id, String plate, OffsetDateTime enteredAt, OffsetDateTime exitedAt,
                       BigDecimal hourlyRate, BigDecimal amount) {}

    public record Dashboard(int capacity, BigDecimal hourlyRate, List<Stay> active, List<Stay> recent) {}

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Dashboard dashboard() {
        Config config = db.sql("SELECT capacity, hourly_rate FROM parking_config WHERE id")
                .query(Config.class).single();
        List<Stay> active = db.sql("SELECT * FROM stay WHERE exited_at IS NULL ORDER BY entered_at DESC, id DESC")
                .query(Stay.class).list();
        List<Stay> recent = db.sql("SELECT * FROM stay WHERE exited_at IS NOT NULL ORDER BY exited_at DESC, id DESC LIMIT 20")
                .query(Stay.class).list();
        return new Dashboard(config.capacity(), config.hourlyRate(), active, recent);
    }

    @Transactional
    public Stay enter(String input) {
        String plate = normalize(input);
        // Serialize admissions so simultaneous arrivals cannot exceed capacity.
        Config config = db.sql("SELECT capacity, hourly_rate FROM parking_config WHERE id FOR UPDATE")
                .query(Config.class).single();
        boolean alreadyInside = db.sql("SELECT EXISTS (SELECT 1 FROM stay WHERE plate = :plate AND exited_at IS NULL)")
                .param("plate", plate).query(Boolean.class).single();
        if (alreadyInside) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "La placa ya tiene una estancia abierta.");
        }
        long occupied = db.sql("SELECT count(*) FROM stay WHERE exited_at IS NULL").query(Long.class).single();
        if (occupied >= config.capacity()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "El estacionamiento está lleno.");
        }
        Stay stay = db.sql("""
                INSERT INTO stay (plate, entered_at, hourly_rate, entered_by_user_id)
                VALUES (:plate, :enteredAt, :rate, :actor) RETURNING *
                """)
                .param("plate", plate).param("enteredAt", now())
                .param("rate", config.hourlyRate()).param("actor", actor()).query(Stay.class).single();
        audit("STAY_ENTERED", stay.id());
        return stay;
    }

    @Transactional
    public Stay exit(long id) {
        Stay stay = db.sql("SELECT * FROM stay WHERE id = :id FOR UPDATE")
                .param("id", id).query(Stay.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Estancia inexistente."));
        if (stay.exitedAt() != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Esta salida ya fue registrada.");
        }

        OffsetDateTime now = now();
        OffsetDateTime exitTime = now.isBefore(stay.enteredAt()) ? stay.enteredAt() : now;
        BigDecimal amount = stay.hourlyRate().multiply(BigDecimal.valueOf(
                billedHours(Duration.between(stay.enteredAt(), exitTime))));
        Stay exited = db.sql("UPDATE stay SET exited_at = :exitTime, amount = :amount, exited_by_user_id = :actor WHERE id = :id RETURNING *")
                .param("exitTime", exitTime).param("amount", amount).param("id", id)
                .param("actor", actor()).query(Stay.class).single();
        audit("STAY_EXITED", id);
        return exited;
    }

    private long actor() {
        String name = org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication().getName();
        return db.sql("SELECT id FROM app_user WHERE username = :name").param("name", name).query(Long.class).single();
    }

    private void audit(String action, long stayId) {
        db.sql("INSERT INTO audit_event (actor_user_id, action, target_stay_id) VALUES (:actor, :action, :stay)")
            .param("actor", actor()).param("action", action).param("stay", stayId).update();
    }

    private static long billedHours(Duration duration) {
        long fullHours = duration.toHours();
        long partialHour = duration.minusHours(fullHours).isZero() ? 0 : 1;
        return Math.max(1, fullHours + partialHour);
    }

    private static OffsetDateTime now() {
        return OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS);
    }

    private static String normalize(String input) {
        if (input == null || !input.strip().matches("[A-Za-z0-9 -]{3,20}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Ingresa una placa de 3 a 10 letras o números.");
        }
        String plate = input.strip().replace(" ", "").replace("-", "").toUpperCase(Locale.ROOT);
        if (plate.length() < 3 || plate.length() > 10) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Ingresa una placa de 3 a 10 letras o números.");
        }
        return plate;
    }
}
