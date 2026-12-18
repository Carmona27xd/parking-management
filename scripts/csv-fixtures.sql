-- Isolated test database only. More than one internal export batch and unusual legacy text.
BEGIN;
INSERT INTO app_user (username, password_hash, role)
VALUES ('=1+1', 'not-a-login-hash', 'OPERATOR'), ('csv,"cajero"' || chr(10) || 'linea', 'not-a-login-hash', 'OPERATOR');
INSERT INTO stay (plate, entered_at, exited_at, hourly_rate, amount, entered_by_user_id, exited_by_user_id)
SELECT 'CSV' || lpad(n::text, 3, '0'), '2003-02-01T12:00:00Z'::timestamptz + n * interval '1 second',
    CASE WHEN n = 105 THEN NULL ELSE '2003-02-01T14:00:00Z'::timestamptz END, 10.25,
    CASE WHEN n = 105 THEN NULL ELSE 10.25 END, u.id, CASE WHEN n = 105 THEN NULL ELSE u.id END
FROM generate_series(1, 105) n CROSS JOIN app_user u
WHERE u.username = CASE WHEN n % 2 = 1 THEN '=1+1' ELSE 'csv,"cajero"' || chr(10) || 'linea' END;
INSERT INTO cash_shift (user_id, opened_at, opening_cash, closed_at, counted_cash)
SELECT u.id, '2003-02-01T00:00:00Z', 10, '2003-02-02T12:00:00Z', CASE WHEN n % 2 = 1 THEN 9 ELSE 11 END
FROM generate_series(1, 105) n CROSS JOIN app_user u
WHERE u.username = CASE WHEN n % 2 = 1 THEN '=1+1' ELSE 'csv,"cajero"' || chr(10) || 'linea' END;
COMMIT;
