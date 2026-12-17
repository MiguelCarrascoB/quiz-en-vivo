#!/usr/bin/env bash
# Arranca el quiz para la clase con una URL pública y el QR apuntando a ella.
#   scripts/demo.sh               -> Tailscale Funnel: URL fija https://<mac>.<tailnet>.ts.net (por defecto)
#   scripts/demo.sh --cloudflare  -> túnel rápido de cloudflared (URL nueva en cada arranque; plan B)
#   scripts/demo.sh --lan         -> sin túnel, solo la red local (todos en la misma wifi)
# Cloudflare WARP conectado rompe los dos túneles: desconéctalo antes (warp-cli disconnect).
set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${PORT:-3000}"
TUNNEL_TIMEOUT=30
MODE="${1:-funnel}"

if [[ "$MODE" == "--lan" ]]; then
  echo "Modo LAN: sin túnel."
  exec npm start
fi

if command -v warp-cli >/dev/null && warp-cli status 2>/dev/null | grep -q 'Status update: Connected'; then
  echo "ERROR: Cloudflare WARP está conectado y bloquea el túnel. Desconéctalo: warp-cli disconnect" >&2
  exit 1
fi

if [[ "$MODE" == "funnel" ]]; then
  command -v tailscale >/dev/null || { echo "ERROR: falta tailscale." >&2; exit 1; }
  command -v jq >/dev/null || { echo "ERROR: falta jq (brew install jq)." >&2; exit 1; }
  STATUS="$(tailscale status --json 2>/dev/null || true)"
  [[ "$(jq -r '.BackendState // empty' <<<"$STATUS")" == Running && "$(jq -r '.Self.Online' <<<"$STATUS")" == true ]] \
    || { echo "ERROR: Tailscale no está conectado (tailscale status). Plan B: scripts/demo.sh --cloudflare" >&2; exit 1; }
  HOST="$(jq -r '.Self.DNSName' <<<"$STATUS")"
  URL="https://${HOST%.}"
  tailscale funnel --bg "$PORT" >/dev/null || { echo "ERROR: tailscale funnel falló. Plan B: scripts/demo.sh --cloudflare" >&2; exit 1; }
  trap 'tailscale funnel --https=443 off >/dev/null 2>&1 || true' EXIT
  trap 'exit 130' INT TERM
  echo "Túnel listo: $URL (fija: el QR no cambia entre reinicios)"
  PUBLIC_URL="$URL" PORT="$PORT" npm start
  exit $?
fi

[[ "$MODE" == "--cloudflare" ]] || { echo "Uso: scripts/demo.sh [--cloudflare|--lan]" >&2; exit 1; }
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

cloudflared tunnel --edge-ip-version 4 --protocol http2 --url "http://localhost:$PORT" >"$LOG" 2>&1 &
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
