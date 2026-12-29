#!/bin/sh
# Usage: supabase/tests/run.sh  (needs a Postgres server you can create databases on)
set -e
cd "$(dirname "$0")"
dropdb --if-exists sendeazy_test
createdb sendeazy_test
for f in shim.sql ../migrations/*.sql access.sql; do psql -q -o /dev/null -v ON_ERROR_STOP=1 -d sendeazy_test -f "$f"; done
