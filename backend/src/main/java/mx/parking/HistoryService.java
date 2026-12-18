package mx.parking;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Locale;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class HistoryService {
    private final JdbcClient db;
    private static final ZoneId ZONE = ZoneId.of("America/Mexico_City");
    HistoryService(JdbcClient db) { this.db = db; }
    record Row(long id, String plate, String brand, String model, String color, OffsetDateTime enteredAt, OffsetDateTime exitedAt,
               BigDecimal hourlyRate, BigDecimal amount, String enteredBy, String exitedBy,
               String paymentMethod, boolean hasReceipt) {}
    record Page(List<Row> items, long total, int page, int pageSize, long totalPages) {}

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    Page history(String plate, String status, String from, String to, String pageText, String sizeText) {
        int page;
        int size;
        try {
            page = Integer.parseInt(pageText); size = Integer.parseInt(sizeText);
            if (page < 1 || size < 1 || size > 100) throw new NumberFormatException();
        } catch (NumberFormatException invalid) {
            throw bad("La página debe ser positiva y el tamaño debe estar entre 1 y 100.");
        }
        if (!List.of("ALL", "ACTIVE", "EXITED").contains(status)) throw bad("Estado de estancia inválido.");
        String search = plate.strip().replace(" ", "").replace("-", "").toUpperCase(Locale.ROOT);
        if (!search.matches("[A-Z0-9]{0,10}") || (!plate.isBlank() && search.isEmpty()))
            throw bad("Busca de 1 a 10 letras o números de la placa.");
        LocalDate start = date(from);
        LocalDate end = date(to);
        if (start != null && end != null && start.isAfter(end)) throw bad("La fecha desde no puede ser posterior a la fecha hasta.");
        // Build only fixed SQL clauses; user values are always bound parameters.
        String where = " WHERE s.plate LIKE :plate";
        if (status.equals("ACTIVE")) where += " AND s.exited_at IS NULL";
        if (status.equals("EXITED")) where += " AND s.exited_at IS NOT NULL";
        if (start != null) where += " AND s.entered_at >= :from";
        if (end != null) where += " AND s.entered_at < :to";
        var count = db.sql("SELECT count(*) FROM stay s" + where).param("plate", "%" + search + "%");
        if (start != null) count.param("from", start.atStartOfDay(ZONE).toOffsetDateTime());
        if (end != null) count.param("to", end.plusDays(1).atStartOfDay(ZONE).toOffsetDateTime());
        long total = count.query(Long.class).single();
        long pages = (total + size - 1) / size;
        int current = (int) Math.min(page, Math.max(1, pages));
        var query = db.sql("""
            SELECT s.id, s.plate, s.brand, s.model, s.color, s.entered_at, s.exited_at, s.hourly_rate, s.amount,
                entrant.username AS entered_by, cashier.username AS exited_by,
                p.method AS payment_method, p.id IS NOT NULL AS has_receipt
            FROM stay s LEFT JOIN app_user entrant ON entrant.id = s.entered_by_user_id
                LEFT JOIN app_user cashier ON cashier.id = s.exited_by_user_id
                LEFT JOIN payment p ON p.stay_id = s.id
            """ + where + " ORDER BY s.entered_at DESC, s.id DESC LIMIT :size OFFSET :offset")
            .param("plate", "%" + search + "%").param("size", size).param("offset", ((long) current - 1) * size);
        if (start != null) query.param("from", start.atStartOfDay(ZONE).toOffsetDateTime());
        if (end != null) query.param("to", end.plusDays(1).atStartOfDay(ZONE).toOffsetDateTime());
        return new Page(query.query(Row.class).list(), total, current, size, pages);
    }

    private static LocalDate date(String input) {
        if (input.isBlank()) return null;
        try {
            if (!input.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) throw new DateTimeParseException("Invalid", input, 0);
            LocalDate date = LocalDate.parse(input);
            if (date.getYear() < 1 || date.getYear() > 9998) throw new DateTimeParseException("Invalid", input, 0);
            return date;
        } catch (DateTimeParseException invalid) { throw bad("Usa fechas válidas en formato AAAA-MM-DD, entre los años 0001 y 9998."); }
    }
    private static ResponseStatusException bad(String detail) { return new ResponseStatusException(HttpStatus.BAD_REQUEST, detail); }
}
