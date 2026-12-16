CREATE INDEX cash_shift_closed_at_id_idx ON cash_shift (closed_at DESC, id DESC) WHERE closed_at IS NOT NULL;
CREATE INDEX cash_shift_user_closed_at_id_idx ON cash_shift (user_id, closed_at DESC, id DESC) WHERE closed_at IS NOT NULL;
