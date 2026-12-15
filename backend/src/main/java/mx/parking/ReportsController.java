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
    ReportsController(RevenueService revenue) { this.revenue = revenue; }
    @GetMapping("/revenue")
    ResponseEntity<RevenueService.Report> revenue(@RequestParam(defaultValue = "") String from,
            @RequestParam(defaultValue = "") String to, @RequestParam(defaultValue = "ALL") String method) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(revenue.revenue(from, to, method));
    }
    @ExceptionHandler(ResponseStatusException.class)
    ProblemDetail businessError(ResponseStatusException failure) { return failure.getBody(); }
}
