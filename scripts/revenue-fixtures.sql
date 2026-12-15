-- Deterministic fixtures for isolated CI/test databases only. Transaction rolls back on error.
BEGIN;
INSERT INTO app_user (username, password_hash, role) VALUES ('revenue-fixture', 'not-a-login-hash', 'OPERATOR');
INSERT INTO cash_shift (user_id, opened_at, opening_cash, closed_at, counted_cash)
SELECT id, '2000-01-01T00:00:00Z', 9999, '2001-02-04T00:00:00Z', 9999 FROM app_user WHERE username = 'revenue-fixture';

WITH rows(plate, paid_at, method, amount, received) AS (
    VALUES ('RPTBOUND1', '2001-02-01T05:59:59.999999Z'::timestamptz, 'CASH', 900.00, 900.00),
           ('RPTBOUND2', '2001-02-01T06:00:00Z'::timestamptz, 'CASH', 25.10, 100.00),
           ('RPTBOUND3', '2001-02-01T18:00:00Z'::timestamptz, 'CASH', 0.20, 1.00),
           ('RPTBOUND4', '2001-02-02T18:00:00Z'::timestamptz, 'CARD', 40.30, 40.30),
           ('RPTBOUND5', '2001-02-03T05:59:59.999999Z'::timestamptz, 'CARD', 5.40, 5.40),
           ('RPTBOUND6', '2001-02-03T06:00:00Z'::timestamptz, 'CARD', 800.00, 800.00)
), stays AS (
    INSERT INTO stay (plate, entered_at, exited_at, hourly_rate, amount)
    SELECT plate, '1999-01-01T00:00:00Z', paid_at, amount, amount FROM rows RETURNING id, plate
)
INSERT INTO payment (stay_id, shift_id, user_id, paid_at, method, amount, received, change)
SELECT stays.id, shift.id, shift.user_id, rows.paid_at, rows.method, rows.amount, rows.received, rows.received - rows.amount
FROM rows JOIN stays USING (plate) CROSS JOIN cash_shift shift JOIN app_user u ON u.id = shift.user_id
WHERE u.username = 'revenue-fixture';

INSERT INTO stay (plate, entered_at, exited_at, hourly_rate, amount)
VALUES ('RPTLEGACY', '2001-02-01T12:00:00Z', '2001-02-01T13:00:00Z', 25, 999);
COMMIT;
