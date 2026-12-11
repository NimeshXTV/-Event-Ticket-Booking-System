CREATE TABLE booking_idempotency (
    user_id BIGINT NOT NULL REFERENCES users(id),
    idempotency_key VARCHAR(128) NOT NULL CHECK (length(btrim(idempotency_key)) > 0),
    request_fingerprint CHAR(64) NOT NULL,
    response_status INTEGER NOT NULL,
    response_payload TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL CHECK (expires_at > created_at),
    CONSTRAINT pk_booking_idempotency PRIMARY KEY (user_id, idempotency_key)
);

CREATE INDEX idx_booking_idempotency_expires_at ON booking_idempotency (expires_at);
