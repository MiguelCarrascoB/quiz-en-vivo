#!/usr/bin/env bash
# Arranca el quiz para la clase: túnel cloudflared + servidor con PUBLIC_URL.
#   scripts/demo.sh         -> túnel público (los móviles entran por datos o wifi)
#   scripts/demo.sh --lan   -> sin túnel, solo la red local (wifi compartida)
set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${PORT:-3000}"
TUNNEL_TIMEOUT=30

if [[ "${1:-}" == "--lan" ]]; then
  echo "Modo LAN: sin túnel."
  exec npm start
fi

command -v cloudflared >/dev/null || { echo "ERROR: falta cloudflared (brew install cloudflared)" >&2; exit 1; }

LOG="$(mktemp -t quiz-tunnel.XXXXXX)"
CF_PID=""
APP_PID=""
cleanup() {
  [[ -n "$APP_PID" ]] && kill "$APP_PID" 2>/dev/null || true
  [[ -n "$CF_PID" ]] && kill "$CF_PID" 2>/dev/null || true
  rm -f "$LOG"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

cloudflared tunnel --url "http://localhost:$PORT" >"$LOG" 2>&1 &
CF_PID=$!

URL=""
for _ in $(seq 1 "$TUNNEL_TIMEOUT"); do
  if ! kill -0 "$CF_PID" 2>/dev/null; then
    echo "ERROR: cloudflared terminó antes de dar URL. Log:" >&2
    cat "$LOG" >&2
    exit 1
  fi
  URL="$(grep -Eo 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' "$LOG" | grep -v '^https://api\.trycloudflare\.com$' | head -n1 || true)"
  [[ -n "$URL" ]] && break
  sleep 1
done
if [[ -z "$URL" ]]; then
  echo "ERROR: no apareció la URL del túnel en $TUNNEL_TIMEOUT s. Log:" >&2
  cat "$LOG" >&2
  exit 1
fi

# La URL se imprime antes de que el túnel esté conectado; espera al registro.
for _ in $(seq 1 "$TUNNEL_TIMEOUT"); do
  grep -q 'Registered tunnel connection' "$LOG" && break
  sleep 1
done
grep -q 'Registered tunnel connection' "$LOG" || echo "AVISO: el túnel aún no confirma conexión; puede tardar unos segundos." >&2
echo "Túnel listo: $URL"
# En segundo plano + wait: el trap actúa al instante en Ctrl-C o SIGTERM y mata ambos.
PUBLIC_URL="$URL" PORT="$PORT" npm start &
APP_PID=$!
# Vigila ambos procesos (sin wait -n: compatible con bash 3.2 de macOS).
while kill -0 "$APP_PID" 2>/dev/null; do
  if ! kill -0 "$CF_PID" 2>/dev/null; then
    echo "ERROR: El túnel se ha caído: reinicia o usa --lan" >&2
    exit 1
  fi
  sleep 1
done
wait "$APP_PID"
