-- Runs only on a new PostgreSQL volume, as the bootstrap database administrator.
SELECT format('CREATE ROLE parking LOGIN PASSWORD %L', btrim(pg_read_file('/run/secrets/db_password'), E'\r\n')) \gexec
ALTER DATABASE parking OWNER TO parking;
ALTER SCHEMA public OWNER TO parking;
