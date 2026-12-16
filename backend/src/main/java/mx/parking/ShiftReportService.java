package mx.parking;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class ShiftReportService {
    private static final ZoneId ZONE = ZoneId.of("America/Mexico_City");
    private final JdbcClient db;
    ShiftReportService(JdbcClient db) { this.db = db; }
    record Cashier(long id, String username, boolean active) {}
    record Totals(long shiftCount, long paymentCount, BigDecimal cashTotal, BigDecimal cardTotal,
                  BigDecimal openingCash, BigDecimal expectedCash, BigDecimal countedCash,
                  BigDecimal difference, BigDecimal shortage, BigDecimal surplus) {}
    record Report(LocalDate from, LocalDate to, Long cashierId, String timeZone, Totals totals,
                  List<CashService.Shift> items, int page, int pageSize, long totalPages) {}

    @Transactional(readOnly = true)
    List<Cashier> cashiers() {
        return db.sql("""
            SELECT u.id, u.username, u.active FROM app_user u
            WHERE EXISTS (SELECT 1 FROM cash_shift s WHERE s.user_id = u.id AND s.closed_at IS NOT NULL)
            ORDER BY lower(u.username), u.id
            """).query(Cashier.class).list();
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    Report report(String fromText, String toText, String cashierText, String pageText, String sizeText) {
        LocalDate to = toText.isBlank() ? LocalDate.now(ZONE) : date(toText);
        LocalDate from = fromText.isBlank() ? to.minusDays(29) : date(fromText);
        long days = ChronoUnit.DAYS.between(from, to) + 1;
        if (from.getYear() < 1 || from.getYear() > 9998 || to.getYear() < 1 || to.getYear() > 9998
                || days < 1 || days > 366) throw bad("Selecciona un rango válido de 1 a 366 días, entre los años 0001 y 9998.");
        Long cashier = null;
        int page, size;
        try {
            if (!cashierText.isBlank()) {
                cashier = Long.parseLong(cashierText);
                if (cashier <= 0) throw new NumberFormatException();
            }
            page = Integer.parseInt(pageText); size = Integer.parseInt(sizeText);
            if (page < 1 || size < 1 || size > 100) throw new NumberFormatException();
        } catch (NumberFormatException invalid) { throw bad("Cajero y página deben ser identificadores positivos; el tamaño debe ser de 1 a 100."); }

        String details = CashService.SHIFTS
            + " WHERE s.closed_at >= :from AND s.closed_at < :to"
            + (cashier == null ? "" : " AND s.user_id = :cashier") + " GROUP BY s.id, u.username";
        String summary = """
            SELECT count(*) AS shift_count, coalesce(sum(payment_count), 0) AS payment_count,
                coalesce(sum(cash_total), 0) AS cash_total, coalesce(sum(card_total), 0) AS card_total,
                coalesce(sum(opening_cash), 0) AS opening_cash, coalesce(sum(expected_cash), 0) AS expected_cash,
                coalesce(sum(counted_cash), 0) AS counted_cash, coalesce(sum(difference), 0) AS difference,
                coalesce(sum(-difference) FILTER (WHERE difference < 0), 0) AS shortage,
                coalesce(sum(difference) FILTER (WHERE difference > 0), 0) AS surplus
            FROM (
            """ + details + ") AS shifts";
        Totals totals = query(summary, from, to, cashier).query(Totals.class).single();
        long pages = (totals.shiftCount() + size - 1) / size;
        int current = (int) Math.min(page, Math.max(1, pages));
        List<CashService.Shift> items = query(details + " ORDER BY s.closed_at DESC, s.id DESC LIMIT :size OFFSET :offset", from, to, cashier)
            .param("size", size).param("offset", ((long) current - 1) * size).query(CashService.Shift.class).list();
        return new Report(from, to, cashier, ZONE.getId(), totals, items, current, size, pages);
    }

    private JdbcClient.StatementSpec query(String sql, LocalDate from, LocalDate to, Long cashier) {
        var query = db.sql(sql).param("from", from.atStartOfDay(ZONE).toOffsetDateTime())
            .param("to", to.plusDays(1).atStartOfDay(ZONE).toOffsetDateTime());
        if (cashier != null) query.param("cashier", cashier);
        return query;
    }
    private static LocalDate date(String value) {
        try {
            if (!value.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) throw new DateTimeParseException("Invalid", value, 0);
            return LocalDate.parse(value);
        } catch (DateTimeParseException invalid) { throw bad("Usa fechas válidas en formato AAAA-MM-DD."); }
    }
    private static ResponseStatusException bad(String detail) { return new ResponseStatusException(HttpStatus.BAD_REQUEST, detail); }
}
