-- Isolated test databases only. Includes equal timestamps, an inactive cashier and midnight boundaries.
BEGIN;
INSERT INTO app_user (username, password_hash, role, active)
VALUES ('shift-fixture-a', 'not-a-login-hash', 'OPERATOR', true),
       ('shift-fixture-b', 'not-a-login-hash', 'OPERATOR', false);
INSERT INTO cash_shift (user_id, opened_at, opening_cash, closed_at, counted_cash)
SELECT u.id, '2001-01-01T00:00:00Z', 10, '2002-02-01T06:00:00Z',
    CASE WHEN n = 1 THEN 5 WHEN n = 2 THEN 15 ELSE 10 END
FROM generate_series(1, 23) n CROSS JOIN app_user u
WHERE u.username = CASE WHEN n <= 12 THEN 'shift-fixture-a' ELSE 'shift-fixture-b' END;

INSERT INTO cash_shift (user_id, opened_at, opening_cash, closed_at, counted_cash)
SELECT id, '2001-01-01T00:00:00Z', 100, times.closed_at, 100
FROM app_user CROSS JOIN (VALUES ('2002-02-01T05:59:59.999999Z'::timestamptz),
    ('2002-02-03T05:59:59.999999Z'::timestamptz), ('2002-02-03T06:00:00Z'::timestamptz)) times(closed_at)
WHERE username = 'shift-fixture-a';
-- An open shift must never appear in completed-shift reports.
INSERT INTO cash_shift (user_id, opened_at, opening_cash)
SELECT id, '2001-01-01T00:00:00Z', 1000 FROM app_user WHERE username = 'shift-fixture-b';
-- Payments precede the filtered closure date but still belong to that closed shift.
UPDATE cash_shift SET counted_cash = 7.50
WHERE user_id = (SELECT id FROM app_user WHERE username = 'shift-fixture-a')
    AND closed_at = '2002-02-01T06:00:00Z' AND counted_cash = 5;
WITH rows(plate, method, amount) AS (VALUES ('SHIFTCASH', 'CASH', 2.50), ('SHIFTCARD', 'CARD', 1.25)),
stays AS (
    INSERT INTO stay (plate, entered_at, exited_at, hourly_rate, amount)
    SELECT plate, '2001-01-01T00:00:00Z', '2002-01-31T18:00:00Z', amount, amount FROM rows RETURNING id, plate
)
INSERT INTO payment (stay_id, shift_id, user_id, paid_at, method, amount, received, change)
SELECT stays.id, s.id, u.id, '2002-01-31T18:00:00Z', rows.method, rows.amount, rows.amount, 0
FROM rows JOIN stays USING (plate) CROSS JOIN cash_shift s JOIN app_user u ON u.id = s.user_id
WHERE u.username = 'shift-fixture-a' AND s.closed_at = '2002-02-01T06:00:00Z' AND s.counted_cash = 7.50;
COMMIT;
