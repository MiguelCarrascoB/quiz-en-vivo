#!/usr/bin/env bash
# Borra lo que crea scripts/orquestar.sh: los worktrees ../quiz-server y ../quiz-ui
# y las ramas feat/server y feat/ui. No cierra paneles ni toca nada más.
#   scripts/limpiar.sh
set -euo pipefail
cd "$(dirname "$0")/.."

PARENT="$(cd .. && pwd)"
for side in server ui; do
  dir="$PARENT/quiz-$side"
  if git worktree list --porcelain | grep -qxF "worktree $dir"; then
    # El enlace node_modules se borra como enlace; las dependencias de main no se tocan.
    git worktree remove --force "$dir"
    echo "Borrado el worktree $dir"
  elif [[ -e "$dir" ]]; then
    echo "AVISO: $dir existe pero no es un worktree de este repo; no lo toco." >&2
  fi
  if git show-ref --verify -q "refs/heads/feat/$side"; then
    git branch -D "feat/$side"
  fi
done
git worktree prune
