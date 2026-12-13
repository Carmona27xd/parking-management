package mx.parking;

import java.math.BigDecimal;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/parking/cash")
class CashController {
    private final CashService cash;
    CashController(CashService cash) { this.cash = cash; }
    record Open(BigDecimal openingCash) {}
    record Close(BigDecimal countedCash) {}
    @GetMapping CashService.Dashboard dashboard() { return cash.dashboard(); }
    @PostMapping("/shifts") @ResponseStatus(HttpStatus.CREATED)
    CashService.Shift open(@RequestBody Open input) { return cash.open(input.openingCash()); }
    @PostMapping("/shifts/{id}/close") CashService.Shift close(@PathVariable long id, @RequestBody Close input) {
        return cash.close(id, input.countedCash());
    }
    @ExceptionHandler(ResponseStatusException.class)
    ProblemDetail businessError(ResponseStatusException failure) { return failure.getBody(); }
}
