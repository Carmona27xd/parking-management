CREATE INDEX payment_paid_at_idx ON payment (paid_at);
CREATE INDEX payment_method_paid_at_idx ON payment (method, paid_at);
