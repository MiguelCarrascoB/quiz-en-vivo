#!/usr/bin/env bash
# Borra los worktrees de los ejecutores (a mano o con scripts/orquestar.sh): ../quiz-server y ../quiz-ui
# y las ramas feat/server y feat/ui. No cierra paneles ni toca nada más.
#   scripts/limpiar.sh          -> se niega si alguna rama tiene commits que no están en main
#   scripts/limpiar.sh --force  -> borra igualmente (se pierden esos commits)
set -euo pipefail
cd "$(dirname "$0")/.."

FORCE=0
[[ "${1:-}" == "--force" ]] && FORCE=1
PARENT="$(cd .. && pwd)"

if (( ! FORCE )); then
  pending=0
  for side in server ui; do
    branch="feat/$side"
    git show-ref --verify -q "refs/heads/$branch" || continue
    count="$(git rev-list --count "main..$branch")"
    if (( count > 0 )); then
      echo "AVISO: $branch tiene $count commit(s) que no están en main." >&2
      pending=1
    fi
  done
  if (( pending )); then
    echo "No borro nada. Fusiona antes (scripts/fusionar.sh) o repite con: scripts/limpiar.sh --force" >&2
    exit 1
  fi
fi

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
