CREATE TABLE cash_shift (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES app_user (id),
    opened_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    opening_cash numeric(16, 2) NOT NULL CHECK (opening_cash >= 0),
    closed_at timestamptz,
    counted_cash numeric(16, 2),
    CHECK ((closed_at IS NULL AND counted_cash IS NULL)
        OR (closed_at IS NOT NULL AND closed_at >= opened_at AND counted_cash >= 0 AND counted_cash IS NOT NULL))
);
CREATE UNIQUE INDEX cash_shift_one_open_per_user ON cash_shift (user_id) WHERE closed_at IS NULL;

CREATE TABLE payment (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    stay_id bigint NOT NULL UNIQUE REFERENCES stay (id),
    shift_id bigint NOT NULL REFERENCES cash_shift (id),
    user_id bigint NOT NULL REFERENCES app_user (id),
    paid_at timestamptz NOT NULL,
    method varchar(8) NOT NULL CHECK (method IN ('CASH', 'CARD')),
    amount numeric(16, 2) NOT NULL CHECK (amount > 0),
    received numeric(16, 2) NOT NULL CHECK (received >= amount),
    change numeric(16, 2) NOT NULL CHECK (change = received - amount),
    CHECK (method <> 'CARD' OR received = amount)
);
CREATE INDEX payment_shift_idx ON payment (shift_id);

ALTER TABLE audit_event
    DROP CONSTRAINT audit_event_single_target,
    ADD COLUMN target_shift_id bigint REFERENCES cash_shift (id),
    ADD CONSTRAINT audit_event_single_target
        CHECK (num_nonnulls(target_user_id, target_stay_id, target_config_id, target_shift_id) = 1);
