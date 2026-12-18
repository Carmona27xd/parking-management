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
    public record ConfigChange(BigDecimal capacity, BigDecimal hourlyRate) {}

    @Transactional(readOnly = true)
    public Config configuration() {
        return db.sql("SELECT capacity, hourly_rate FROM parking_config WHERE id").query(Config.class).single();
    }

    @Transactional
    public Config configure(ConfigChange change) {
        int capacity;
        try {
            capacity = change.capacity().intValueExact();
        } catch (ArithmeticException | NullPointerException invalid) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "La capacidad debe ser un entero positivo.");
        }
        BigDecimal rate = change.hourlyRate();
        if (capacity <= 0 || rate == null || rate.signum() <= 0
                || rate.compareTo(new BigDecimal("99999999.99")) > 0 || rate.stripTrailingZeros().scale() > 2) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Ingresa una capacidad positiva y una tarifa entre 0.01 y 99999999.99 MXN, con máximo dos decimales.");
        }
        // Use the same lock as admissions to keep capacity consistent with concurrent arrivals.
        Config previous = db.sql("SELECT capacity, hourly_rate FROM parking_config WHERE id FOR UPDATE").query(Config.class).single();
        long occupied = db.sql("SELECT count(*) FROM stay WHERE exited_at IS NULL").query(Long.class).single();
        if (capacity < occupied) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "La capacidad no puede ser menor que los vehículos dentro (" + occupied + ").");
        }
        if (previous.capacity() == capacity && previous.hourlyRate().compareTo(rate) == 0) return previous;
        db.sql("UPDATE parking_config SET capacity = :capacity, hourly_rate = :rate WHERE id")
            .param("capacity", capacity).param("rate", rate).update();
        db.sql("""
            INSERT INTO audit_event (actor_user_id, action, target_config_id, previous_config, new_config)
            VALUES (:actor, 'CONFIG_UPDATED', true,
                jsonb_build_object('capacity', :oldCapacity, 'hourlyRate', :oldRate),
                jsonb_build_object('capacity', :capacity, 'hourlyRate', :rate))
            """)
            .param("actor", actor()).param("oldCapacity", previous.capacity()).param("oldRate", previous.hourlyRate())
            .param("capacity", capacity).param("rate", rate).update();
        return new Config(capacity, rate);
    }

    public record Stay(long id, long vehicleId, String plate, String brand, String model, String color, OffsetDateTime enteredAt, OffsetDateTime exitedAt,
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

    public record Vehicle(long id, String plate, String brand, String model, String color) {}

    public java.util.Optional<Vehicle> vehicle(String plate) {
        return db.sql("SELECT * FROM vehicle WHERE plate = :plate")
            .param("plate", normalize(plate)).query(Vehicle.class).optional();
    }

    private static String detail(String value) {
        if (value == null || !value.strip().matches("[\\p{L}\\p{N}][\\p{L}\\p{M}\\p{N} .'/&+()-]{0,59}"))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Indica marca, modelo y color de hasta 60 caracteres.");
        return value.strip();
    }

    @Transactional
    public Stay enter(String input, String brand, String model, String color) {
        brand = detail(brand);
        model = detail(model);
        color = detail(color);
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
                INSERT INTO stay (plate, brand, model, color, entered_at, hourly_rate, entered_by_user_id)
                VALUES (:plate, :brand, :model, :color, :enteredAt, :rate, :actor) RETURNING *
                """)
                .param("brand", brand).param("model", model).param("color", color)
                .param("plate", plate).param("enteredAt", now())
                .param("rate", config.hourlyRate()).param("actor", actor()).query(Stay.class).single();
        audit("STAY_ENTERED", stay.id());
        return stay;
    }

    public record Quote(long stayId, String plate, String brand, String model, String color, OffsetDateTime enteredAt, OffsetDateTime quotedAt,
                        BigDecimal hourlyRate, long billedHours, BigDecimal amount) {}

    @Transactional(readOnly = true)
    public Quote quote(long id) {
        Stay stay = db.sql("SELECT * FROM stay WHERE id = :id").param("id", id).query(Stay.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Estancia inexistente."));
        if (stay.exitedAt() != null)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Esta salida ya fue registrada.");
        return quote(stay, now());
    }

    static Quote quote(Stay stay, OffsetDateTime at) {
        OffsetDateTime exit = at.isBefore(stay.enteredAt()) ? stay.enteredAt() : at;
        long hours = billedHours(Duration.between(stay.enteredAt(), exit));
        return new Quote(stay.id(), stay.plate(), stay.brand(), stay.model(), stay.color(), stay.enteredAt(), exit, stay.hourlyRate(), hours,
            stay.hourlyRate().multiply(BigDecimal.valueOf(hours)));
    }

    long actor() {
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

    static OffsetDateTime now() {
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
