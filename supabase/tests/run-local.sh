#!/usr/bin/env bash
# Aplica las migraciones en un Postgres local descartable y corre las pruebas de RLS.
# Requiere PostgreSQL 15+ instalado (initdb, pg_ctl, psql). No toca Supabase.
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$DIR/../.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
WORK="$(mktemp -d)"
PORT="${PGPORT_TEST:-54329}"
RUN=()
if [ "$(id -u)" = "0" ]; then
  chown postgres "$WORK"
  RUN=(runuser -u postgres --)
fi

cleanup() { "${RUN[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT

"${RUN[@]}" "$PGBIN/initdb" -D "$WORK/data" -U postgres --auth=trust >/dev/null
"${RUN[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses=''" -l "$WORK/log" start >/dev/null

PSQL=("${RUN[@]}" "$PGBIN/psql" -h "$WORK" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q)
# Los archivos se pasan por stdin para que el usuario postgres no necesite leer el repo.
"${PSQL[@]}" < "$DIR/stubs.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "Migración: $(basename "$f")"
  "${PSQL[@]}" < "$f"
  # Datos de prueba que simulan lo cargado antes de la migración siguiente (si existen).
  datos="$DIR/datos_$(basename "$f")"
  if [ -f "$datos" ]; then echo "  datos de prueba: $(basename "$datos")"; "${PSQL[@]}" < "$datos"; fi
done
"${PSQL[@]}" < "$DIR/rls.sql"
