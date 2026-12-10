CREATE UNIQUE INDEX users_email_normalized_unique ON users (lower(email));
