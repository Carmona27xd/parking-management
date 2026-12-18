package mx.parking;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class CashService {
    private final JdbcClient db;
    private final ParkingService parking;
    CashService(JdbcClient db, ParkingService parking) { this.db = db; this.parking = parking; }

    public record Shift(long id, long userId, String username, OffsetDateTime openedAt, BigDecimal openingCash,
                        OffsetDateTime closedAt, BigDecimal countedCash, long paymentCount,
                        BigDecimal cashTotal, BigDecimal cardTotal, BigDecimal expectedCash, BigDecimal difference) {}
    public record PaymentInput(String method, BigDecimal received, BigDecimal expectedAmount) {}
    public record Receipt(long id, long stayId, long shiftId, String username, String plate, String brand, String model, String color,
                          OffsetDateTime enteredAt, OffsetDateTime paidAt, BigDecimal hourlyRate,
                          String method, BigDecimal amount, BigDecimal received, BigDecimal change) {}
    public record Checkout(ParkingService.Stay stay, Receipt receipt) {}
    public record Dashboard(Shift active, List<Shift> recent) {}

    static final String SHIFTS = """
        SELECT s.id, s.user_id, u.username, s.opened_at, s.opening_cash, s.closed_at, s.counted_cash,
            count(p.id) AS payment_count,
            coalesce(sum(p.amount) FILTER (WHERE p.method = 'CASH'), 0) AS cash_total,
            coalesce(sum(p.amount) FILTER (WHERE p.method = 'CARD'), 0) AS card_total,
            s.opening_cash + coalesce(sum(p.amount) FILTER (WHERE p.method = 'CASH'), 0) AS expected_cash,
            s.counted_cash - s.opening_cash - coalesce(sum(p.amount) FILTER (WHERE p.method = 'CASH'), 0) AS difference
        FROM cash_shift s JOIN app_user u ON u.id = s.user_id LEFT JOIN payment p ON p.shift_id = s.id
        """;

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Dashboard dashboard() {
        long actor = parking.actor();
        Shift active = db.sql(SHIFTS + " WHERE s.user_id = :actor AND s.closed_at IS NULL GROUP BY s.id, u.username")
            .param("actor", actor).query(Shift.class).optional().orElse(null);
        List<Shift> recent = db.sql(SHIFTS + " WHERE s.user_id = :actor AND s.closed_at IS NOT NULL GROUP BY s.id, u.username ORDER BY s.id DESC LIMIT 20")
            .param("actor", actor).query(Shift.class).list();
        return new Dashboard(active, recent);
    }

    @Transactional
    public Shift open(BigDecimal openingCash) {
        money(openingCash);
        Long id = db.sql("INSERT INTO cash_shift (user_id, opening_cash) VALUES (:actor, :cash) ON CONFLICT DO NOTHING RETURNING id")
            .param("actor", parking.actor()).param("cash", openingCash).query(Long.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, "Ya tienes un turno de caja abierto."));
        audit("SHIFT_OPENED", id);
        return shift(id);
    }

    @Transactional
    public Shift close(long id, BigDecimal countedCash) {
        money(countedCash);
        lockShift(id);
        db.sql("UPDATE cash_shift SET closed_at = :now, counted_cash = :cash WHERE id = :id")
            .param("now", ParkingService.now()).param("cash", countedCash).param("id", id).update();
        audit("SHIFT_CLOSED", id);
        return shift(id);
    }

    private void lockShift(long id) {
        boolean open = db.sql("SELECT closed_at IS NULL FROM cash_shift WHERE id = :id AND user_id = :actor FOR UPDATE")
            .param("id", id).param("actor", parking.actor()).query(Boolean.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Turno inexistente o de otro usuario."));
        if (!open) throw new ResponseStatusException(HttpStatus.CONFLICT, "El turno ya está cerrado.");
    }

    private Shift shift(long id) {
        return db.sql(SHIFTS + " WHERE s.id = :id GROUP BY s.id, u.username").param("id", id).query(Shift.class).single();
    }

    @Transactional
    public Checkout checkout(long stayId, PaymentInput input) {
        long actor = parking.actor();
        long shift = db.sql("SELECT id FROM cash_shift WHERE user_id = :actor AND closed_at IS NULL")
            .param("actor", actor).query(Long.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, "Abre un turno de caja antes de cobrar."));
        // Closing a shift and collecting payment use the same lock, before locking a stay.
        lockShift(shift);
        ParkingService.Stay stay = db.sql("SELECT * FROM stay WHERE id = :id FOR UPDATE")
            .param("id", stayId).query(ParkingService.Stay.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Estancia inexistente."));
        if (stay.exitedAt() != null) throw new ResponseStatusException(HttpStatus.CONFLICT, "Esta salida ya fue registrada.");
        ParkingService.Quote quote = ParkingService.quote(stay, ParkingService.now());
        if (input == null || input.method() == null || !List.of("CASH", "CARD").contains(input.method()))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Selecciona efectivo o tarjeta.");
        money(input.received());
        if (input.expectedAmount() == null || input.expectedAmount().compareTo(quote.amount()) != 0)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "El importe cambió. Actualiza el cálculo antes de cobrar.");
        if (input.received().compareTo(quote.amount()) < 0 || (input.method().equals("CARD") && input.received().compareTo(quote.amount()) != 0))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "El efectivo recibido debe cubrir el total; con tarjeta debe ser exacto.");
        ParkingService.Stay exited = db.sql("UPDATE stay SET exited_at = :now, amount = :amount, exited_by_user_id = :actor WHERE id = :id RETURNING *")
            .param("now", quote.quotedAt()).param("amount", quote.amount()).param("actor", actor).param("id", stayId)
            .query(ParkingService.Stay.class).single();
        db.sql("""
            INSERT INTO payment (stay_id, shift_id, user_id, paid_at, method, amount, received, change)
            VALUES (:stay, :shift, :actor, :now, :method, :amount, :received, :change)
            """)
            .param("stay", stayId).param("shift", shift).param("actor", actor).param("now", quote.quotedAt())
            .param("method", input.method()).param("amount", quote.amount()).param("received", input.received())
            .param("change", input.received().subtract(quote.amount())).update();
        db.sql("INSERT INTO audit_event (actor_user_id, action, target_stay_id) VALUES (:actor, 'STAY_EXITED', :stay)")
            .param("actor", actor).param("stay", stayId).update();
        return new Checkout(exited, receipt(stayId));
    }

    @Transactional(readOnly = true)
    public Receipt receipt(long stayId) {
        return db.sql("""
            SELECT p.id, p.stay_id, p.shift_id, u.username, s.plate, s.brand, s.model, s.color, s.entered_at, p.paid_at,
                s.hourly_rate, p.method, p.amount, p.received, p.change
            FROM payment p JOIN stay s ON s.id = p.stay_id JOIN app_user u ON u.id = p.user_id WHERE p.stay_id = :stay
            """).param("stay", stayId).query(Receipt.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Esta estancia no tiene un pago registrado."));
    }

    private void audit(String action, long shift) {
        db.sql("INSERT INTO audit_event (actor_user_id, action, target_shift_id) VALUES (:actor, :action, :shift)")
            .param("actor", parking.actor()).param("action", action).param("shift", shift).update();
    }

    private static void money(BigDecimal value) {
        if (value == null || value.signum() < 0 || value.compareTo(new BigDecimal("99999999999999.99")) > 0
                || value.stripTrailingZeros().scale() > 2)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Ingresa un importe no negativo con máximo dos decimales.");
    }
}
