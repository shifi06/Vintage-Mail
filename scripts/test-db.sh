#!/usr/bin/env bash
# =====================================================================
# test-db.sh — uji skema + RLS pada PostgreSQL lokal (bukan Supabase).
#
#   PGHOST=127.0.0.1 PGPORT=55432 PGUSER=postgres ./scripts/test-db.sh
#
# Membuat database sementara, memasang stub Supabase (harness), lalu
# menjalankan semua migrasi dan semua *.test.sql. Database dihapus lagi
# di akhir (kecuali KEEP_DB=1).
# =====================================================================
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB="${VM_TEST_DB:-vmtest_$$}"
export PGHOST="${PGHOST:-127.0.0.1}"
export PGPORT="${PGPORT:-55432}"
export PGUSER="${PGUSER:-postgres}"
export PGDATABASE="$DB"

cleanup() {
  if [[ "${KEEP_DB:-0}" != "1" ]]; then
    dropdb --if-exists "$DB" >/dev/null 2>&1 || true
  else
    echo "Database '$DB' dipertahankan (KEEP_DB=1)."
  fi
}
trap cleanup EXIT

echo "== Database uji: $DB @ $PGHOST:$PGPORT"
dropdb --if-exists "$DB" >/dev/null 2>&1 || true
createdb "$DB"

echo "== Stub Supabase (harness)"
psql -q -v ON_ERROR_STOP=1 -f "$HERE/database/tests/harness.sql" >/dev/null

echo "== Migrasi"
for f in "$HERE"/database/migrations/*.sql; do
  [[ -e "$f" ]] || continue
  echo "   - $(basename "$f")"
  psql -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null
done

# Ulangi migrasi untuk membuktikan idempotensi.
echo "== Migrasi ulang (uji idempotensi)"
for f in "$HERE"/database/migrations/*.sql; do
  psql -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>&1
done

echo "== Uji RLS / RPC"
status=0
for t in "$HERE"/database/tests/*.test.sql; do
  [[ -e "$t" ]] || continue
  echo "   - $(basename "$t")"
  if ! psql -q -v ON_ERROR_STOP=1 -f "$t" 2>&1 | grep -vE '^$'; then
    status=1
  fi
done

if [[ $status -eq 0 ]]; then
  echo "== SEMUA UJI LULUS"
else
  echo "== ADA UJI YANG GAGAL" >&2
fi
exit $status
