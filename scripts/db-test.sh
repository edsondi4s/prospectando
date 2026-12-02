#!/usr/bin/env bash
# Executa migrations + testes pgTAP em um Postgres local descartável.
# Uso: DATABASE_URL_ADMIN=postgres://... scripts/db-test.sh
# Sem Docker: aplica o shim de supabase/tests/shim antes das migrations.
# Com a stack Supabase (CI), prefira: supabase db reset && supabase test db
set -euo pipefail
cd "$(dirname "$0")/.."

ADMIN_URL="${DATABASE_URL_ADMIN:-postgresql://postgres@localhost:5432/postgres}"
DB="leadstudio_test_$$"
PSQL=(psql -v ON_ERROR_STOP=1 -q -X)

cleanup() { "${PSQL[@]}" "$ADMIN_URL" -c "drop database if exists $DB" >/dev/null 2>&1 || true; }
trap cleanup EXIT

"${PSQL[@]}" "$ADMIN_URL" -c "create database $DB"
DB_URL="${ADMIN_URL%/*}/$DB"

"${PSQL[@]}" "$DB_URL" -f supabase/tests/shim/supabase_shim.sql
"${PSQL[@]}" "$DB_URL" -c "create extension if not exists pgtap with schema extensions"
"${PSQL[@]}" "$DB_URL" -c "alter database $DB set search_path = \"\$user\", public, extensions"

for f in supabase/migrations/*.sql; do
  echo "→ migration $(basename "$f")"
  "${PSQL[@]}" "$DB_URL" -f "$f"
done

pg_prove -d "$DB" ${PGHOST:+-h "$PGHOST"} -U "${PGUSER:-postgres}" --ext .sql -r supabase/tests/database
