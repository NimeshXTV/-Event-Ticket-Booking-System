CREATE INDEX idx_events_upcoming ON events (starts_at, id) WHERE deleted_at IS NULL;
