#!/usr/bin/env bash
# Rulează testele de bază de date pe instanța Supabase locală (supabase start).
# Fiecare fișier rulează într-o tranzacție anulată la final (ROLLBACK) – nu modifică datele.
set -euo pipefail
cd "$(dirname "$0")/.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
pass=0; fail=0
for f in tests/db/[0-9]*.sql; do
  echo "▶ $f"
  if out=$( { echo 'begin;'; cat tests/db/_helpers.sql "$f"; echo 'rollback;'; } | psql "$DB_URL" -v ON_ERROR_STOP=1 -q 2>&1 ); then
    echo "$out" | grep -E '^(NOTICE|psql:.*NOTICE):' | sed -E 's/^.*NOTICE:  /  /'
    pass=$((pass+1))
  else
    echo "$out" | grep -E 'NOTICE|ERROR' | sed -E 's/^.*(NOTICE|ERROR):  /  \1 /'
    fail=$((fail+1))
  fi
done
echo "Fișiere trecute: $pass, eșuate: $fail"
[ "$fail" -eq 0 ]
