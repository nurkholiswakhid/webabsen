\set ON_ERROR_STOP on
\getenv app_password APP_DB_PASSWORD
\getenv migrator_password MIGRATOR_DB_PASSWORD
\getenv retention_password RETENTION_DB_PASSWORD
\getenv compliance_password COMPLIANCE_DB_PASSWORD

CREATE ROLE app_user LOGIN PASSWORD :'app_password';
CREATE ROLE migrator_role LOGIN PASSWORD :'migrator_password';
CREATE ROLE retention_maintainer LOGIN PASSWORD :'retention_password';
CREATE ROLE compliance_test LOGIN PASSWORD :'compliance_password';
GRANT app_user TO migrator_role;

ALTER DATABASE webabsen OWNER TO migrator_role;
CREATE DATABASE webabsen_compliance OWNER compliance_test;

\connect webabsen
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO migrator_role;
