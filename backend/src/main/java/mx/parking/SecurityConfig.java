package mx.parking;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
class SecurityConfig {
    @Bean PasswordEncoder passwords() { return new BCryptPasswordEncoder(); }

    @Bean UserDetailsService users(JdbcClient db) {
        return username -> db.sql("SELECT username, password_hash, role, active FROM app_user WHERE lower(username) = lower(:name)")
            .param("name", username).query((rs, row) -> User.withUsername(rs.getString("username"))
                .password(rs.getString("password_hash")).roles(rs.getString("role"))
                .disabled(!rs.getBoolean("active")).build()).optional()
            .orElseThrow(() -> new UsernameNotFoundException("Usuario inexistente"));
    }

    @Bean SecurityFilterChain security(HttpSecurity http, JdbcClient db) throws Exception {
        return http.authorizeHttpRequests(a -> a
                .requestMatchers("/api/auth/csrf", "/api/auth/login").permitAll()
                .requestMatchers("/api/admin/**").hasRole("ADMIN")
                .anyRequest().authenticated())
            .exceptionHandling(e -> e
                .authenticationEntryPoint((req, res, ex) -> res.sendError(401))
                .accessDeniedHandler((req, res, ex) -> res.sendError(403)))
            .formLogin(f -> f.loginProcessingUrl("/api/auth/login")
                .successHandler((req, res, auth) -> {
                    db.sql("INSERT INTO login_event (username_attempted, user_id, successful) SELECT :name, id, true FROM app_user WHERE username = :name")
                        .param("name", auth.getName()).update();
                    res.setStatus(200);
                })
                .failureHandler((req, res, ex) -> {
                    String name = req.getParameter("username");
                    db.sql("INSERT INTO login_event (username_attempted, successful) VALUES (:name, false)")
                        .param("name", name == null ? "" : name).update();
                    res.sendError(401);
                }))
            .logout(l -> l.logoutUrl("/api/auth/logout").logoutSuccessHandler((req, res, auth) -> res.setStatus(200)))
            .build();
    }
}
