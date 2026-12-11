package mx.parking;

import java.util.List;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
class AccountsController {
    private final JdbcClient db;
    private final PasswordEncoder passwords;
    AccountsController(JdbcClient db, PasswordEncoder passwords) { this.db = db; this.passwords = passwords; }
    record Account(long id, String username, String role, boolean active) {}
    record NewAccount(String username, String password, String role) {}
    record Session(String username, String role) {}

    @GetMapping("/api/auth/csrf") CsrfToken csrf(CsrfToken token) { return token; }
    @GetMapping("/api/auth/me") Session me(Authentication auth) {
        return new Session(auth.getName(), auth.getAuthorities().iterator().next().getAuthority().replace("ROLE_", ""));
    }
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
        return db.sql("SELECT e.id, e.occurred_at, u.username AS actor, e.action, e.target_user_id, e.target_stay_id FROM audit_event e JOIN app_user u ON u.id = e.actor_user_id ORDER BY e.id DESC LIMIT 100").query().listOfRows();
    }
    @Bean ApplicationRunner bootstrap(Environment env) {
        return args -> {
            if (db.sql("SELECT count(*) FROM app_user").query(Long.class).single() != 0) return;
            String password = env.getProperty("PARKING_ADMIN_PASSWORD");
            if (password == null || password.length() < 12 || password.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72)
                throw new IllegalStateException("Configura PARKING_ADMIN_PASSWORD (mínimo 12 caracteres, máximo 72 bytes) para crear el administrador inicial.");
            db.sql("INSERT INTO app_user (username, password_hash, role) VALUES ('admin', :hash, 'ADMIN')")
                .param("hash", passwords.encode(password)).update();
        };
    }
}
