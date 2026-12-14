#!/usr/bin/env bash
# Fusiona feat/server y luego feat/ui en main y pasa los tests.
#   scripts/fusionar.sh   -> imprime PASS o FAIL (con el plan B)
set -euo pipefail
cd "$(dirname "$0")/.."

fail() {
  echo "FAIL: $*" >&2
  echo "Plan B: git checkout 99-final (versión terminada de la app)." >&2
  exit 1
}

[[ "$(git branch --show-current)" == main ]] || fail "ejecútalo desde la rama main."
[[ -z "$(git status --porcelain)" ]] || fail "hay cambios sin commit en main."

START="$(git rev-parse --short HEAD)"
merged=0
for branch in feat/server feat/ui; do
  if ! git show-ref --verify -q "refs/heads/$branch"; then
    echo "(no existe $branch, se omite)"
    continue
  fi
  echo "==> Fusionando $branch"
  if ! git merge --no-ff -m "chore: fusiona $branch" "$branch"; then
    git merge --abort || true
    fail "conflicto al fusionar $branch. Para deshacer lo ya fusionado: git reset --hard $START"
  fi
  merged=$((merged + 1))
done
(( merged )) || fail "no hay ramas feat/server ni feat/ui que fusionar."

echo "==> npm test"
npm test || fail "los tests no pasan tras fusionar. Para deshacer: git reset --hard $START"
echo "PASS"
