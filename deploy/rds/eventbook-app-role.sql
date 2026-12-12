-- Least-privilege role for the EventBook backend on Amazon RDS PostgreSQL.
-- Run once, as the master user, connected to the ticketbooking database, from the EC2 instance:
--
--   psql "host=<rds-endpoint> port=5432 dbname=ticketbooking user=eventbookadmin \
--         sslmode=verify-full sslrootcert=/opt/eventbook/global-bundle.pem" \
--        -f eventbook-app-role.sql
--
-- psql asks for the new role's password (\password), so it never appears in shell history,
-- the process list or this file. Put the same password in DB_PASSWORD in .env.production.
\set ON_ERROR_STOP on

CREATE ROLE eventbook_app LOGIN CONNECTION LIMIT 20;
\password eventbook_app

-- Only the application role (and the database owner) may connect.
REVOKE ALL ON DATABASE ticketbooking FROM PUBLIC;
GRANT CONNECT ON DATABASE ticketbooking TO eventbook_app;

-- The application gets its own schema; the public schema stays closed to it.
-- The schema is owned by the master user, so no role membership is needed on RDS;
-- the tables Flyway creates are owned by eventbook_app.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE SCHEMA eventbook;
GRANT USAGE, CREATE ON SCHEMA eventbook TO eventbook_app;
ALTER ROLE eventbook_app IN DATABASE ticketbooking SET search_path = eventbook;
