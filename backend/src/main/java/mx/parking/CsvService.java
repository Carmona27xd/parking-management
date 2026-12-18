package mx.parking;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
class CsvService {
    private final HistoryService history;
    private final RevenueService revenue;
    private final ShiftReportService shifts;
    CsvService(HistoryService history, RevenueService revenue, ShiftReportService shifts) {
        this.history = history; this.revenue = revenue; this.shifts = shifts;
    }

    // Reuse the screen queries in one snapshot so payments/arrivals cannot shift rows between export pages.
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    byte[] history(String plate, String status, String from, String to) {
        Csv csv = new Csv();
        csv.row("Folio", "Placa", "Marca", "Modelo", "Color", "Estado", "Entrada_CDMX", "Salida_CDMX", "Tarifa_MXN", "Importe_MXN", "Metodo_pago", "Responsable_entrada", "Responsable_salida", "Tiene_comprobante");
        int number = 1;
        HistoryService.Page page;
        do {
            page = history.history(plate, status, from, to, Integer.toString(number++), "100");
            for (HistoryService.Row row : page.items()) csv.row(row.id(), row.plate(), row.brand(), row.model(), row.color(), row.exitedAt() == null ? "Dentro" : "Finalizada",
                time(row.enteredAt()), time(row.exitedAt()), row.hourlyRate(), row.amount(), method(row.paymentMethod()),
                row.enteredBy(), row.exitedBy(), row.hasReceipt() ? "Sí" : "No");
        } while (page.page() < page.totalPages());
        return csv.bytes();
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    byte[] revenue(String from, String to, String method) {
        RevenueService.Report report = revenue.revenue(from, to, method);
        Csv csv = new Csv();
        csv.row("Fecha_cobro_CDMX", "Pagos", "Pagos_efectivo", "Pagos_tarjeta", "Efectivo_MXN", "Tarjeta_MXN", "Total_MXN");
        for (RevenueService.Day day : report.days()) csv.row(day.date().toString(), day.paymentCount(), day.cashCount(), day.cardCount(), day.cashTotal(), day.cardTotal(), day.total());
        return csv.bytes();
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    byte[] shifts(String from, String to, String cashier) {
        Csv csv = new Csv();
        csv.row("Turno", "Cajero", "Apertura_CDMX", "Cierre_CDMX", "Fondo_MXN", "Pagos", "Efectivo_MXN", "Tarjeta_MXN", "Esperado_MXN", "Contado_MXN", "Diferencia_MXN", "Faltante_MXN", "Sobrante_MXN");
        int number = 1;
        ShiftReportService.Report page;
        do {
            page = shifts.report(from, to, cashier, Integer.toString(number++), "100");
            for (CashService.Shift row : page.items()) csv.row(row.id(), row.username(), time(row.openedAt()), time(row.closedAt()),
                row.openingCash(), row.paymentCount(), row.cashTotal(), row.cardTotal(), row.expectedCash(), row.countedCash(),
                row.difference(), row.difference().negate().max(BigDecimal.ZERO), row.difference().max(BigDecimal.ZERO));
        } while (page.page() < page.totalPages());
        return csv.bytes();
    }

    private static String time(OffsetDateTime at) {
        return at == null ? null : at.atZoneSameInstant(ZoneId.of("America/Mexico_City")).format(DateTimeFormatter.ISO_OFFSET_DATE_TIME);
    }
    private static String method(String value) { return value == null ? null : value.equals("CASH") ? "Efectivo" : "Tarjeta"; }

    private static class Csv {
        private final StringBuilder text = new StringBuilder("\ufeff");
        void row(Object... values) {
            for (int i = 0; i < values.length; i++) {
                if (i > 0) text.append(',');
                Object value = values[i];
                String cell = value == null ? "" : value instanceof BigDecimal amount ? amount.setScale(2).toPlainString() : value.toString();
                // Text is never executed as a spreadsheet formula. Numeric negatives remain numbers.
                if (value instanceof String && !cell.stripLeading().isEmpty() && "=+-@".indexOf(cell.stripLeading().charAt(0)) >= 0) cell = "'" + cell;
                text.append('"').append(cell.replace("\"", "\"\"")).append('"');
            }
            text.append("\r\n");
        }
        byte[] bytes() { return text.toString().getBytes(StandardCharsets.UTF_8); }
    }
}
