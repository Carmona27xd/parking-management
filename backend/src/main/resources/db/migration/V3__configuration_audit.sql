ALTER TABLE audit_event
    DROP CONSTRAINT audit_event_check,
    ADD COLUMN target_config_id boolean REFERENCES parking_config (id),
    ADD COLUMN previous_config jsonb,
    ADD COLUMN new_config jsonb,
    ADD CONSTRAINT audit_event_single_target
        CHECK (num_nonnulls(target_user_id, target_stay_id, target_config_id) = 1),
    ADD CONSTRAINT audit_event_config_values
        CHECK ((target_config_id IS NULL AND previous_config IS NULL AND new_config IS NULL)
            OR (target_config_id IS NOT NULL AND previous_config IS NOT NULL AND new_config IS NOT NULL));
