-- Test support: one digest, without printing user data or password hashes.
SELECT md5(jsonb_build_object(
    'vehicles', (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM vehicle t),
    'users', (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM app_user t),
    'stays', (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM stay t),
    'payments', (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM payment t),
    'shifts', (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM cash_shift t),
    'audit', (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM audit_event t),
    'logins', (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM login_event t),
    'config', (SELECT jsonb_agg(to_jsonb(t)) FROM parking_config t),
    'seed', (SELECT jsonb_agg(to_jsonb(t) ORDER BY seed_key) FROM local_demo_seed t)
)::text);
