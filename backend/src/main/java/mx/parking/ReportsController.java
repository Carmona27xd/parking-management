package mx.parking;

import org.springframework.http.CacheControl;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/reports")
class ReportsController {
    private final RevenueService revenue;
    private final ShiftReportService shifts;
    ReportsController(RevenueService revenue, ShiftReportService shifts) { this.revenue = revenue; this.shifts = shifts; }
    @GetMapping("/cashiers") ResponseEntity<java.util.List<ShiftReportService.Cashier>> cashiers() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(shifts.cashiers());
    }
    @GetMapping("/shifts") ResponseEntity<ShiftReportService.Report> shifts(@RequestParam(defaultValue = "") String from,
            @RequestParam(defaultValue = "") String to, @RequestParam(defaultValue = "") String cashierId,
            @RequestParam(defaultValue = "1") String page, @RequestParam(defaultValue = "20") String pageSize) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(shifts.report(from, to, cashierId, page, pageSize));
    }
    @GetMapping("/revenue")
    ResponseEntity<RevenueService.Report> revenue(@RequestParam(defaultValue = "") String from,
            @RequestParam(defaultValue = "") String to, @RequestParam(defaultValue = "ALL") String method) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(revenue.revenue(from, to, method));
    }
    @ExceptionHandler(ResponseStatusException.class)
    ProblemDetail businessError(ResponseStatusException failure) { return failure.getBody(); }
}
