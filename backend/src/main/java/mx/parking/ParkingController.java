package mx.parking;

import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/parking")
public class ParkingController {
    private final ParkingService parking;
    private final CashService cash;

    ParkingController(ParkingService parking, CashService cash) {
        this.parking = parking;
        this.cash = cash;
    }

    record Entry(String plate) {}

    @GetMapping
    ParkingService.Dashboard dashboard() {
        return parking.dashboard();
    }

    @PostMapping("/stays")
    @ResponseStatus(HttpStatus.CREATED)
    ParkingService.Stay enter(@RequestBody Entry entry) {
        return parking.enter(entry.plate());
    }

    @PostMapping("/stays/{id}/exit")
    CashService.Checkout exit(@PathVariable long id, @RequestBody CashService.PaymentInput input) {
        return cash.checkout(id, input);
    }

    @GetMapping("/stays/{id}/quote") ParkingService.Quote quote(@PathVariable long id) { return parking.quote(id); }
    @GetMapping("/stays/{id}/receipt") CashService.Receipt receipt(@PathVariable long id) { return cash.receipt(id); }

    @ExceptionHandler(ResponseStatusException.class)
    ProblemDetail businessError(ResponseStatusException failure) {
        return failure.getBody();
    }
}
