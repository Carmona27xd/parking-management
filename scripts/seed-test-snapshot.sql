-- Test support only: snapshot existing rows before running the additive seeder.
CREATE TABLE seed_test_snapshot (table_name text PRIMARY KEY, ids bigint[], fingerprint text NOT NULL);
DO $snapshot$
DECLARE name text;
BEGIN
    FOREACH name IN ARRAY ARRAY['vehicle', 'app_user', 'stay', 'payment', 'cash_shift', 'audit_event', 'login_event'] LOOP
        EXECUTE format('INSERT INTO seed_test_snapshot SELECT %L, coalesce(array_agg(id), ARRAY[]::bigint[]), md5(coalesce(jsonb_agg(to_jsonb(t) ORDER BY id)::text, ''[]'')) FROM %I t', name, name);
    END LOOP;
    INSERT INTO seed_test_snapshot VALUES ('parking_config', NULL, (SELECT md5(jsonb_agg(to_jsonb(c))::text) FROM parking_config c));
END $snapshot$;
