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
    private final HistoryService history;

    ParkingController(ParkingService parking, CashService cash, HistoryService history) {
        this.parking = parking;
        this.cash = cash;
        this.history = history;
    }

    record Entry(String plate, String brand, String model, String color) {}

    @GetMapping("/vehicles")
    java.util.Optional<ParkingService.Vehicle> vehicle(@RequestParam String plate) {
        return parking.vehicle(plate);
    }

    @GetMapping("/history")
    HistoryService.Page history(@RequestParam(defaultValue = "") String plate,
            @RequestParam(defaultValue = "ALL") String status,
            @RequestParam(defaultValue = "") String from, @RequestParam(defaultValue = "") String to,
            @RequestParam(defaultValue = "1") String page, @RequestParam(defaultValue = "20") String pageSize) {
        return history.history(plate, status, from, to, page, pageSize);
    }

    @GetMapping
    ParkingService.Dashboard dashboard() {
        return parking.dashboard();
    }

    @PostMapping("/stays")
    @ResponseStatus(HttpStatus.CREATED)
    ParkingService.Stay enter(@RequestBody Entry entry) {
        return parking.enter(entry.plate(), entry.brand(), entry.model(), entry.color());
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
