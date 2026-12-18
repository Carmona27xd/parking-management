DO $verify$
DECLARE d local_demo_seed%ROWTYPE; record_count bigint; previous record; actual text;
BEGIN
    SELECT * INTO STRICT d FROM local_demo_seed WHERE seed_key = 'parking-demo-4500-v1';
    SELECT count(*) INTO record_count FROM stay WHERE id = ANY(d.stay_ids);
    IF record_count <> 4500 THEN RAISE EXCEPTION 'Expected exactly 4500 demo stays'; END IF;
    IF (SELECT count(*) FROM app_user WHERE id = ANY(d.user_ids)) <> 5 THEN RAISE EXCEPTION 'Expected five demo users'; END IF;
    IF (SELECT count(*) FROM cash_shift WHERE id = ANY(d.shift_ids)) <> 270 THEN RAISE EXCEPTION 'Expected 270 demo shifts'; END IF;
    IF EXISTS (SELECT 1 FROM stay WHERE id = ANY(d.stay_ids) AND (entered_at > CURRENT_TIMESTAMP OR exited_at > CURRENT_TIMESTAMP)) THEN
        RAISE EXCEPTION 'Seeded future stays';
    END IF;
    IF EXISTS (SELECT 1 FROM stay WHERE id = ANY(d.stay_ids) AND exited_at IS NOT NULL
        AND amount <> hourly_rate * greatest(1, ceil(extract(epoch FROM exited_at - entered_at) / 3600))) THEN
        RAISE EXCEPTION 'Inconsistent billed hours';
    END IF;
    IF EXISTS (SELECT 1 FROM payment p JOIN stay s ON s.id = p.stay_id JOIN cash_shift c ON c.id = p.shift_id
        WHERE p.stay_id = ANY(d.stay_ids) AND (p.amount <> s.amount OR p.paid_at <> s.exited_at
            OR p.user_id <> s.exited_by_user_id OR p.user_id <> c.user_id OR p.paid_at < c.opened_at
            OR (c.closed_at IS NOT NULL AND p.paid_at > c.closed_at) OR p.received - p.amount <> p.change)) THEN
        RAISE EXCEPTION 'Inconsistent payment/shift linkage';
    END IF;
    IF EXISTS (SELECT 1 FROM stay s WHERE s.id = ANY(d.stay_ids) AND s.exited_at IS NOT NULL
        AND s.exited_by_user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM payment p WHERE p.stay_id = s.id)) THEN
        RAISE EXCEPTION 'Missing payment for a recorded cashier exit';
    END IF;
    IF (SELECT count(*) FROM stay WHERE exited_at IS NULL) > (SELECT capacity FROM parking_config WHERE id) THEN
        RAISE EXCEPTION 'Capacity exceeded';
    END IF;
    IF to_regclass('seed_test_snapshot') IS NOT NULL THEN
        FOR previous IN SELECT * FROM seed_test_snapshot LOOP
            IF previous.table_name = 'parking_config' THEN
                SELECT md5(jsonb_agg(to_jsonb(c))::text) INTO actual FROM parking_config c;
            ELSE
                EXECUTE format('SELECT md5(coalesce(jsonb_agg(to_jsonb(t) ORDER BY id)::text, ''[]'')) FROM %I t WHERE id = ANY($1)', previous.table_name)
                    INTO actual USING previous.ids;
            END IF;
            IF actual IS DISTINCT FROM previous.fingerprint THEN RAISE EXCEPTION 'Existing rows changed in %', previous.table_name; END IF;
        END LOOP;
    END IF;
    RAISE NOTICE '4500 stays, seeded users/shifts, billing, payment dates and preexisting data verified.';
END $verify$;
