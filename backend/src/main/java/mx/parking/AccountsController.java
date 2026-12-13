package mx.parking;

import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
class AccountsController {
    private final JdbcClient db;
    private final PasswordEncoder passwords;
    private final ParkingService parking;
    AccountsController(JdbcClient db, PasswordEncoder passwords, ParkingService parking) {
        this.db = db; this.passwords = passwords; this.parking = parking;
    }
    @GetMapping("/api/admin/config") ParkingService.Config configuration() { return parking.configuration(); }
    @PostMapping("/api/admin/config") ParkingService.Config configure(@RequestBody ParkingService.ConfigChange change) {
        return parking.configure(change);
    }
    record Account(long id, String username, String role, boolean active) {}
    record NewAccount(String username, String password, String role) {}
    @ExceptionHandler(ResponseStatusException.class)
    ProblemDetail businessError(ResponseStatusException failure) { return failure.getBody(); }
    @GetMapping("/api/admin/users") List<Account> users() {
        return db.sql("SELECT id, username, role, active FROM app_user ORDER BY id").query(Account.class).list();
    }
    @PostMapping("/api/admin/users")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Account create(@RequestBody NewAccount input, Authentication auth) {
        if (input.username() == null || !input.username().matches("[A-Za-z0-9._-]{3,80}")
                || input.password() == null || input.password().length() < 12
                || input.password().getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72
                || input.role() == null || !List.of("ADMIN", "MANAGER", "OPERATOR").contains(input.role())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Usuario inválido o contraseña fuera del límite de 12 caracteres a 72 bytes.");
        }
        Account account = db.sql("INSERT INTO app_user (username, password_hash, role) VALUES (:name, :hash, :role) ON CONFLICT DO NOTHING RETURNING id, username, role, active")
            .param("name", input.username()).param("hash", passwords.encode(input.password())).param("role", input.role())
            .query(Account.class).optional().orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, "El usuario ya existe."));
        db.sql("INSERT INTO audit_event (actor_user_id, action, target_user_id) SELECT id, 'USER_CREATED', :target FROM app_user WHERE username = :actor")
            .param("target", account.id()).param("actor", auth.getName()).update();
        return account;
    }
    @GetMapping("/api/admin/audit") List<java.util.Map<String, Object>> audit() {
        return db.sql("SELECT e.id, e.occurred_at, u.username AS actor, e.action, e.target_user_id, e.target_stay_id, e.target_config_id, e.target_shift_id, e.previous_config::text, e.new_config::text FROM audit_event e JOIN app_user u ON u.id = e.actor_user_id ORDER BY e.id DESC LIMIT 100").query().listOfRows();
    }
}
