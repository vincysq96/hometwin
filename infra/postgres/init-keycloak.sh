#!/bin/sh
# Creates the Keycloak database and role on first start of the postgres container.
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v kcpass="$KEYCLOAK_DB_PASSWORD" <<-'SQL'
	CREATE ROLE keycloak LOGIN PASSWORD :'kcpass';
	CREATE DATABASE keycloak OWNER keycloak;
SQL
