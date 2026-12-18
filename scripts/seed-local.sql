-- LOCAL DEMO ONLY. Adds exactly 4500 stays once; never deletes or resets existing data.
BEGIN;
SELECT set_config('parking.seed_local_only', :'seed_guard', true);
DO $guard$
BEGIN
    IF current_setting('parking.seed_local_only', true) IS DISTINCT FROM '1'
       OR current_database() <> 'parking' OR session_user <> 'parking'
       OR NOT (SELECT rolsuper FROM pg_roles WHERE rolname = session_user) THEN
        RAISE EXCEPTION 'Refusing to seed a non-local database. Use the seed service in compose.yaml.';
    END IF;
END $guard$;
SELECT pg_advisory_xact_lock(hashtext('parking-demo-4500-v1'));
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS local_demo_seed (
    seed_key text PRIMARY KEY,
    created_at timestamptz NOT NULL,
    stay_ids bigint[] NOT NULL CHECK (cardinality(stay_ids) = 4500),
    shift_ids bigint[] NOT NULL CHECK (cardinality(shift_ids) = 270),
    user_ids bigint[] NOT NULL CHECK (cardinality(user_ids) = 5)
);

DO $seed$
<<demo>>
DECLARE
    seed_name constant text := 'parking-demo-4500-v1';
    names constant text[] := ARRAY['demo.admin', 'demo.encargado', 'demo.cajero1', 'demo.cajero2', 'demo.cajero3'];
    roles constant text[] := ARRAY['ADMIN', 'MANAGER', 'OPERATOR', 'OPERATOR', 'OPERATOR'];
    at_time timestamptz := transaction_timestamp();
    today date := (transaction_timestamp() AT TIME ZONE 'America/Mexico_City')::date;
    midnight timestamptz;
    local_day date;
    opening timestamptz;
    closing timestamptz;
    entered timestamptz;
    exited timestamptz;
    elapsed numeric;
    users bigint[] := ARRAY[]::bigint[];
    uid bigint;
    sid bigint;
    stay_id bigint;
    owner_id bigint;
    capacity integer;
    occupied bigint;
    active_count integer;
    completed_count integer;
    current_rate numeric;
    rate numeric;
    amount numeric;
    received numeric;
    pay_method text;
    legacy boolean;
    day_no integer;
    cashier_no integer;
    virtual_slots integer;
    cycles integer;
    cycle_no integer;
    block_minutes integer;
    n integer;
BEGIN
    IF EXISTS (SELECT 1 FROM local_demo_seed WHERE seed_key = seed_name) THEN
        RAISE NOTICE 'Demo dataset already exists. No records or credentials were changed.';
        RETURN;
    END IF;
    IF EXISTS (SELECT 1 FROM app_user WHERE lower(username) = ANY(names)) THEN
        RAISE EXCEPTION 'A reserved demo username already exists. Nothing was changed.';
    END IF;
    IF EXISTS (SELECT 1 FROM stay WHERE plate ~ '^ZZ00[0-9]{4}$' AND right(plate, 6)::integer BETWEEN 1 AND 4500) THEN
        RAISE EXCEPTION 'A reserved demo plate ZZ000001..ZZ004500 already exists. Nothing was changed.';
    END IF;

    -- Admissions/configuration use this same lock. Do not change capacity or rate.
    SELECT c.capacity, c.hourly_rate INTO STRICT capacity, current_rate FROM parking_config c WHERE id FOR UPDATE;
    SELECT count(*) INTO occupied FROM stay WHERE exited_at IS NULL;
    active_count := least(6, greatest(capacity::bigint - occupied - 1, 0))::integer;
    completed_count := 4500 - active_count;
    virtual_slots := least(capacity, 12);
    cycles := ceil(50.0 / virtual_slots)::integer;
    block_minutes := 960 / cycles;
    midnight := today::timestamp AT TIME ZONE 'America/Mexico_City';
    elapsed := extract(epoch FROM at_time - midnight);
    CREATE TEMP TABLE seed_shift_map (day_no integer, cashier_no integer, id bigint, PRIMARY KEY (day_no, cashier_no)) ON COMMIT DROP;
    CREATE TEMP TABLE seed_stay_map (ordinal integer PRIMARY KEY, id bigint) ON COMMIT DROP;

    FOR n IN 1..5 LOOP
        INSERT INTO app_user (username, password_hash, role, created_at)
        VALUES (names[n], crypt('DemoParking2026!', gen_salt('bf', 10)), roles[n], midnight - interval '91 days') RETURNING id INTO uid;
        users := array_append(users, uid);
    END LOOP;
    FOR n IN 1..5 LOOP
        INSERT INTO audit_event (occurred_at, actor_user_id, action, target_user_id)
        VALUES (midnight - interval '91 days', users[1], 'USER_CREATED', users[n]);
    END LOOP;

    FOR day_no IN 0..89 LOOP
        local_day := today - day_no;
        opening := (local_day::timestamp + CASE WHEN day_no = 0 THEN interval '0 hours' ELSE interval '5 hours' END) AT TIME ZONE 'America/Mexico_City';
        closing := CASE WHEN day_no = 0 THEN NULL ELSE (local_day::timestamp + interval '22 hours 30 minutes') AT TIME ZONE 'America/Mexico_City' END;
        FOR cashier_no IN 1..3 LOOP
            owner_id := users[cashier_no + 2];
            INSERT INTO cash_shift (user_id, opened_at, opening_cash, closed_at, counted_cash)
            VALUES (owner_id, opening, 200, closing, CASE WHEN closing IS NULL THEN NULL ELSE 200 END) RETURNING id INTO sid;
            INSERT INTO seed_shift_map VALUES (day_no, cashier_no, sid);
            INSERT INTO audit_event (occurred_at, actor_user_id, action, target_shift_id)
            VALUES (opening, owner_id, 'SHIFT_OPENED', sid);
            IF closing IS NOT NULL THEN
                INSERT INTO audit_event (occurred_at, actor_user_id, action, target_shift_id)
                VALUES (closing, owner_id, 'SHIFT_CLOSED', sid);
            END IF;
        END LOOP;
    END LOOP;

    FOR n IN 1..4500 LOOP
        day_no := (n - 1) % 90;
        cashier_no := ((n - 1) / 90) % 3 + 1;
        IF n > completed_count THEN cashier_no := (n - completed_count - 1) % 3 + 1; END IF;
        cycle_no := ((n - 1) / 90) / virtual_slots;
        owner_id := users[cashier_no + 2];
        legacy := n <= completed_count AND n % 20 = 0;
        rate := CASE WHEN n > completed_count THEN current_rate ELSE CASE n % 4 WHEN 0 THEN 20 WHEN 1 THEN 25 WHEN 2 THEN 30 ELSE 35.50 END END;
        IF n > completed_count THEN
            entered := at_time - least(60 + n % 180, elapsed / 100) * interval '1 second';
            exited := NULL;
        ELSIF day_no = 0 THEN
            -- Today's receipts stay inside the current shift, even if seeded shortly after midnight.
            entered := midnight + (elapsed * cycle_no / (cycles + 1)) * interval '1 second';
            exited := entered + (elapsed * (20 + n % 70) / (100 * (cycles + 1))) * interval '1 second';
        ELSE
            entered := ((today - day_no)::timestamp + interval '6 hours' + make_interval(mins => cycle_no * block_minutes)) AT TIME ZONE 'America/Mexico_City';
            exited := entered + make_interval(mins => 5 + n % (block_minutes - 5));
        END IF;
        amount := CASE WHEN exited IS NULL THEN NULL ELSE rate * greatest(1, ceil(extract(epoch FROM exited - entered) / 3600)) END;
        INSERT INTO stay (plate, entered_at, exited_at, hourly_rate, amount, entered_by_user_id, exited_by_user_id)
        VALUES ('ZZ' || lpad(n::text, 6, '0'), entered, exited, rate, amount,
            CASE WHEN legacy THEN NULL ELSE owner_id END, CASE WHEN exited IS NULL OR legacy THEN NULL ELSE owner_id END)
        RETURNING id INTO stay_id;
        INSERT INTO seed_stay_map VALUES (n, stay_id);
        IF NOT legacy THEN
            INSERT INTO audit_event (occurred_at, actor_user_id, action, target_stay_id) VALUES (entered, owner_id, 'STAY_ENTERED', stay_id);
            IF exited IS NOT NULL THEN
                SELECT m.id INTO STRICT sid FROM seed_shift_map m WHERE m.day_no = demo.day_no AND m.cashier_no = demo.cashier_no;
                pay_method := CASE WHEN n % 5 < 3 THEN 'CASH' ELSE 'CARD' END;
                received := CASE WHEN pay_method = 'CARD' OR n % 11 = 0 THEN amount ELSE ceil(amount / 50) * 50 END;
                INSERT INTO payment (stay_id, shift_id, user_id, paid_at, method, amount, received, change)
                VALUES (stay_id, sid, owner_id, exited, pay_method, amount, received, received - amount);
                INSERT INTO audit_event (occurred_at, actor_user_id, action, target_stay_id) VALUES (exited, owner_id, 'STAY_EXITED', stay_id);
            END IF;
        END IF;
    END LOOP;

    UPDATE cash_shift s SET counted_cash = s.opening_cash
        + coalesce((SELECT sum(p.amount) FROM payment p WHERE p.shift_id = s.id AND p.method = 'CASH'), 0)
        + CASE (m.day_no * 3 + m.cashier_no) % 7 WHEN 0 THEN -20 WHEN 1 THEN 10 ELSE 0 END
    FROM seed_shift_map m WHERE m.id = s.id AND s.closed_at IS NOT NULL;
    INSERT INTO login_event (occurred_at, username_attempted, user_id, successful)
    SELECT midnight - d * interval '1 day' + interval '4 hours', u.username, u.id, true
    FROM app_user u CROSS JOIN generate_series(1, 89) d WHERE u.id = ANY(users);
    INSERT INTO login_event (occurred_at, username_attempted, user_id, successful)
    SELECT midnight - d * interval '1 day' + interval '4 hours 1 minute', 'demo.cajero1', users[3], false FROM generate_series(1, 20) d;
    INSERT INTO local_demo_seed (seed_key, created_at, stay_ids, shift_ids, user_ids)
    VALUES (seed_name, at_time, (SELECT array_agg(m.id ORDER BY m.ordinal) FROM seed_stay_map m),
        (SELECT array_agg(m.id ORDER BY m.day_no, m.cashier_no) FROM seed_shift_map m), users);
    RAISE NOTICE 'Created 4500 demo stays: % completed, % active. Existing data and parking configuration were preserved.', completed_count, active_count;
END $seed$;

-- Also enrich demo stays created before V8, without replacing user-entered details.
WITH demo AS (
    SELECT id, n FROM local_demo_seed d,
        unnest(d.stay_ids) WITH ORDINALITY AS seeded(id, n)
    WHERE d.seed_key = 'parking-demo-4500-v1'
), enriched AS (
    UPDATE stay s SET
        brand = (ARRAY['Nissan','Toyota','Mazda','Volkswagen','Chevrolet'])[1 + n % 5],
        model = (ARRAY['Versa','Corolla','3','Jetta','Aveo'])[1 + n % 5],
        color = (ARRAY['Azul','Rojo','Negro','Blanco','Gris','Plata'])[1 + n % 6]
    FROM demo WHERE s.id = demo.id AND s.brand IS NULL AND s.model IS NULL AND s.color IS NULL
    RETURNING s.vehicle_id, s.brand, s.model, s.color
)
UPDATE vehicle v SET brand = e.brand, model = e.model, color = e.color
FROM enriched e WHERE v.id = e.vehicle_id AND v.brand IS NULL AND v.model IS NULL AND v.color IS NULL;
COMMIT;

SELECT count(*) AS demo_stays, count(*) FILTER (WHERE s.exited_at IS NULL) AS active,
    count(*) FILTER (WHERE s.exited_at IS NOT NULL) AS completed
FROM local_demo_seed d JOIN stay s ON s.id = ANY(d.stay_ids) WHERE d.seed_key = 'parking-demo-4500-v1';
SELECT count(*) AS demo_payments, sum(p.amount) AS total_mxn
FROM local_demo_seed d JOIN payment p ON p.stay_id = ANY(d.stay_ids) WHERE d.seed_key = 'parking-demo-4500-v1';
SELECT u.username, u.role, 'DemoParking2026!' AS local_demo_password
FROM local_demo_seed d JOIN app_user u ON u.id = ANY(d.user_ids) WHERE d.seed_key = 'parking-demo-4500-v1' ORDER BY u.id;
