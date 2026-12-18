package mx.parking;

import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
class CsvController {
    private final CsvService csv;
    CsvController(CsvService csv) { this.csv = csv; }
    @GetMapping("/api/parking/history.csv") ResponseEntity<byte[]> history(@RequestParam(defaultValue = "") String plate,
            @RequestParam(defaultValue = "ALL") String status, @RequestParam(defaultValue = "") String from, @RequestParam(defaultValue = "") String to) {
        return file("historial.csv", csv.history(plate, status, from, to));
    }
    @GetMapping("/api/reports/revenue.csv") ResponseEntity<byte[]> revenue(@RequestParam(defaultValue = "") String from,
            @RequestParam(defaultValue = "") String to, @RequestParam(defaultValue = "ALL") String method) {
        return file("ingresos.csv", csv.revenue(from, to, method));
    }
    @GetMapping("/api/reports/shifts.csv") ResponseEntity<byte[]> shifts(@RequestParam(defaultValue = "") String from,
            @RequestParam(defaultValue = "") String to, @RequestParam(defaultValue = "") String cashierId) {
        return file("cierres-caja.csv", csv.shifts(from, to, cashierId));
    }
    private static ResponseEntity<byte[]> file(String filename, byte[] content) {
        return ResponseEntity.ok().contentType(MediaType.parseMediaType("text/csv;charset=UTF-8"))
            .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(filename).build().toString())
            .cacheControl(CacheControl.noStore()).body(content);
    }
    @ExceptionHandler(ResponseStatusException.class) ProblemDetail businessError(ResponseStatusException failure) { return failure.getBody(); }
}
