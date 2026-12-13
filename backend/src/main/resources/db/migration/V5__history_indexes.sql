CREATE INDEX stay_entered_at_id_idx ON stay (entered_at DESC, id DESC);
CREATE INDEX stay_active_entered_at_id_idx ON stay (entered_at DESC, id DESC) WHERE exited_at IS NULL;
CREATE INDEX stay_exited_entered_at_id_idx ON stay (entered_at DESC, id DESC) WHERE exited_at IS NOT NULL;
