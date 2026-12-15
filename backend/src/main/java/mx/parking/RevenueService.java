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
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class RevenueService {
    private static final ZoneId ZONE = ZoneId.of("America/Mexico_City");
    private final JdbcClient db;
    RevenueService(JdbcClient db) { this.db = db; }
    record Day(LocalDate date, long paymentCount, long cashCount, long cardCount,
               BigDecimal cashTotal, BigDecimal cardTotal, BigDecimal total) {}
    record Totals(long paymentCount, long cashCount, long cardCount,
                  BigDecimal cashTotal, BigDecimal cardTotal, BigDecimal total) {}
    record Report(LocalDate from, LocalDate to, String method, String timeZone, Totals totals, List<Day> days) {}

    @Transactional(readOnly = true)
    Report revenue(String fromText, String toText, String method) {
        if (!List.of("ALL", "CASH", "CARD").contains(method)) throw bad("Método de pago inválido.");
        LocalDate to = toText.isBlank() ? LocalDate.now(ZONE) : date(toText);
        LocalDate from = fromText.isBlank() ? to.minusDays(29) : date(fromText);
        // Keep date arithmetic and the response size bounded, including the exclusive end boundary.
        if (from.getYear() < 1 || from.getYear() > 9998 || to.getYear() < 1 || to.getYear() > 9998)
            throw bad("Usa fechas entre los años 0001 y 9998.");
        long days = ChronoUnit.DAYS.between(from, to) + 1;
        if (days < 1 || days > 366) throw bad("El rango debe ser de 1 a 366 días y desde no puede ser posterior a hasta.");
        var query = db.sql("""
            SELECT (paid_at AT TIME ZONE 'America/Mexico_City')::date AS date,
                count(*) AS payment_count,
                count(*) FILTER (WHERE method = 'CASH') AS cash_count,
                count(*) FILTER (WHERE method = 'CARD') AS card_count,
                coalesce(sum(amount) FILTER (WHERE method = 'CASH'), 0) AS cash_total,
                coalesce(sum(amount) FILTER (WHERE method = 'CARD'), 0) AS card_total,
                sum(amount) AS total
            FROM payment
            WHERE paid_at >= :from AND paid_at < :to
            """ + (method.equals("ALL") ? "" : " AND method = :method")
            + " GROUP BY (paid_at AT TIME ZONE 'America/Mexico_City')::date ORDER BY date DESC")
            .param("from", from.atStartOfDay(ZONE).toOffsetDateTime())
            .param("to", to.plusDays(1).atStartOfDay(ZONE).toOffsetDateTime());
        if (!method.equals("ALL")) query.param("method", method);
        List<Day> rows = query.query(Day.class).list();
        long count = 0, cashCount = 0, cardCount = 0;
        BigDecimal cash = BigDecimal.ZERO, card = BigDecimal.ZERO;
        for (Day row : rows) {
            count += row.paymentCount(); cashCount += row.cashCount(); cardCount += row.cardCount();
            cash = cash.add(row.cashTotal()); card = card.add(row.cardTotal());
        }
        return new Report(from, to, method, ZONE.getId(), new Totals(count, cashCount, cardCount, cash, card, cash.add(card)), rows);
    }

    private static LocalDate date(String input) {
        try {
            if (!input.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) throw new DateTimeParseException("Invalid", input, 0);
            return LocalDate.parse(input);
        } catch (DateTimeParseException invalid) { throw bad("Usa fechas válidas en formato AAAA-MM-DD."); }
    }
    private static ResponseStatusException bad(String detail) { return new ResponseStatusException(HttpStatus.BAD_REQUEST, detail); }
}
