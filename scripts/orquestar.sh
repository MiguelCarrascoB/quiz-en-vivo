#!/usr/bin/env bash
# Orquesta a los ejecutores en herdr: un worktree y un agente por lado (servidor y UI),
# espera a que terminen y lanza un agente revisor. Ver .claude/skills/orquestar/SKILL.md.
#   scripts/orquestar.sh            -> ejecuta el flujo completo (dentro de un panel de herdr)
#   scripts/orquestar.sh --dry-run  -> solo imprime los comandos, no crea nada
# Variables: ESPERA_MIN (minutos máximos por agente, 30 por defecto).
set -euo pipefail
cd "$(dirname "$0")/.."

ROOT="$PWD"
PARENT="$(cd .. && pwd)"
ESPERA_MS=$(( ${ESPERA_MIN:-30} * 60000 ))
DRY_RUN=0
[[ "${1:-}" == "--dry-run" ]] && DRY_RUN=1

fail() { echo "ERROR: $*" >&2; exit 1; }
info() { echo "==> $*"; }

# En --dry-run, los comandos que cambian algo se imprimen en vez de ejecutarse.
run() {
  if (( DRY_RUN )); then { printf '+'; printf ' %q' "$@"; echo; } >&2; else "$@"; fi
}
# Divide un panel y devuelve el id del nuevo.
split() {
  if (( DRY_RUN )); then run herdr pane split "$@" >&2; echo "<panel-nuevo>"; return; fi
  herdr pane split "$@" | jq -r '.result.pane.pane_id'
}
agent_status() { herdr agent get "$1" | jq -r '.result.agent.agent_status'; }

# Espera a que el agente termine. Si se bloquea (pregunta o permiso), avisa y sigue esperando
# a que alguien le responda en su panel.
wait_agent() {
  local name="$1" status
  (( DRY_RUN )) && { run herdr agent wait "$name" --timeout "$ESPERA_MS"; return; }
  while :; do
    herdr agent wait "$name" --timeout "$ESPERA_MS" >/dev/null \
      || fail "$name no ha terminado en ${ESPERA_MIN:-30} min (mira su panel)."
    status="$(agent_status "$name")"
    case "$status" in
      idle|done)
        # Algunos agentes pasan un instante por idle entre pasos: confirma que sigue parado.
        sleep 8
        case "$(agent_status "$name")" in idle|done) return 0 ;; esac
        ;;
      blocked)
        echo "AVISO: $name espera una respuesta (permiso o pregunta). Contéstale en su panel." >&2
        herdr agent wait "$name" --until working --until idle --until "done" --timeout "$ESPERA_MS" >/dev/null \
          || fail "$name sigue bloqueado."
        ;;
      *) sleep 2 ;;
    esac
  done
}

# Arranca un agente. Si se para al arrancar (p. ej. Claude pide confiar en la carpeta la
# primera vez), avisa y espera a que alguien conteste en su panel.
start_agent() {
  local name="$1"; shift
  if (( DRY_RUN )); then run herdr agent start "$name" "$@"; return; fi
  herdr agent start "$name" "$@" >/dev/null 2>&1 && return 0
  [[ "$(agent_status "$name" 2>/dev/null)" == blocked ]] || fail "no se pudo arrancar el agente $name (mira su panel)."
  echo "AVISO: $name está esperando una respuesta al arrancar (¿confiar en la carpeta?). Contéstale en su panel." >&2
  herdr agent wait "$name" --until idle --until "done" --timeout "$ESPERA_MS" >/dev/null \
    || fail "$name no ha arrancado."
}

# Envía la tarea y comprueba que el agente empieza a trabajar.
prompt_agent() {
  run herdr agent prompt "$1" "$2" --wait --until working --until blocked --timeout 60000 >/dev/null
}

# Busca LISTO en una línea propia (el encargo lo escribe entre comillas, así que no cuenta).
# Admite los bordes de caja que dibujan las interfaces de los agentes.
said_done() {
  (( DRY_RUN )) && return 0
  herdr agent read "$1" --source recent-unwrapped --lines 60 \
    | grep -qE '^[[:space:]│┃█▌]*LISTO[[:space:]│┃█▌]*$'
}

# --- Comprobaciones ---------------------------------------------------------
if (( ! DRY_RUN )); then
  [[ "${HERDR_ENV:-}" == 1 ]] || fail "ejecútalo dentro de un panel de herdr (HERDR_ENV=1)."
fi
command -v jq >/dev/null || fail "falta jq (brew install jq)."
command -v herdr >/dev/null || fail "falta herdr."
[[ "$(git branch --show-current)" == main ]] || fail "ejecútalo desde la rama main."
[[ -z "$(git status --porcelain)" ]] || fail "hay cambios sin commit: los worktrees solo ven lo que está en main."
[[ -f docs/spec.md ]] || fail "falta docs/spec.md (usa /to-spec y haz commit)."
[[ -d node_modules ]] || fail "falta node_modules: ejecuta npm install."

SIDES=()
for side in server ui; do
  compgen -G "docs/tickets/$side-*.md" >/dev/null && SIDES+=("$side")
done
(( ${#SIDES[@]} )) || fail "no hay tickets en docs/tickets/server-*.md ni docs/tickets/ui-*.md."

for side in "${SIDES[@]}" revisor; do
  if (( ! DRY_RUN )) && herdr agent get "$side" >/dev/null 2>&1; then
    fail "ya hay un agente '$side' en herdr: cierra su panel antes de repetir."
  fi
done
for side in "${SIDES[@]}"; do
  if [[ -e "$PARENT/quiz-$side" ]] || git show-ref --verify -q "refs/heads/feat/$side"; then
    fail "ya existe ../quiz-$side o la rama feat/$side de una ejecución anterior. Limpia con: scripts/limpiar.sh"
  fi
done

# --- Worktrees (git worktree add: herdr worktree create abriría otro workspace) ---
for side in "${SIDES[@]}"; do
  info "Worktree ../quiz-$side en la rama feat/$side"
  run git worktree add -q -b "feat/$side" "$PARENT/quiz-$side" main
  # Comparte las dependencias de main: sin red y sin esperar a npm install.
  run ln -s "$ROOT/node_modules" "$PARENT/quiz-$side/node_modules"
done

# --- Paneles: orquestador a la izquierda, servidor arriba a la derecha, UI abajo ---
declare -a PANES=()
prev=""
for side in "${SIDES[@]}"; do
  if [[ -z "$prev" ]]; then
    prev="$(split --current --direction right --cwd "$PARENT/quiz-$side" --no-focus)"
  else
    prev="$(split "$prev" --direction down --cwd "$PARENT/quiz-$side" --no-focus)"
  fi
  [[ -n "$prev" && "$prev" != null ]] || fail "herdr no devolvió el panel nuevo."
  PANES+=("$prev")
done

# --- Ejecutores ---------------------------------------------------------------
area() { [[ "$1" == server ]] && echo "src/server y test" || echo "public"; }
task_for() {
  echo "Eres el ejecutor de $1 en el worktree $PARENT/quiz-$1 (rama feat/$1). Lee AGENTS.md y docs/spec.md." \
    "Resuelve los tickets docs/tickets/$1-*.md en orden, con TDD (skill tdd) cuando haya lógica que probar." \
    "Toca solo tu área: $(area "$1"). Si hace falta cambiar el protocolo o el área ajena, no lo hagas: explícalo al final." \
    "Verifica solo con npm test (no arranques el servidor). Haz commits pequeños en feat/$1 con mensajes convencionales; no hagas push ni cambies de rama." \
    "Cuando todo esté hecho y npm test pase, escribe «LISTO» solo, en la última línea de tu respuesta."
}

for i in "${!SIDES[@]}"; do
  side="${SIDES[$i]}"
  info "Arranco el agente $side en el panel ${PANES[$i]}"
  if [[ "$side" == server ]]; then
    # acceptEdits + la lista de .claude/settings.json (npm test, git) evita preguntas en escena.
    start_agent server --kind claude --pane "${PANES[$i]}" --timeout 120000 -- --permission-mode acceptEdits
  else
    # El modelo (opencode-go/deepseek-v4.1-flash) y los permisos vienen de opencode.json.
    start_agent ui --kind opencode --pane "${PANES[$i]}" --timeout 120000
  fi
  prompt_agent "$side" "$(task_for "$side")"
done

for side in "${SIDES[@]}"; do
  info "Esperando a $side (máximo ${ESPERA_MIN:-30} min)..."
  wait_agent "$side"
  said_done "$side" || echo "AVISO: $side ha parado sin decir LISTO. Revisa su panel." >&2
done

# --- Revisor -----------------------------------------------------------------
BRANCHES=""
for side in "${SIDES[@]}"; do BRANCHES+=" main...feat/$side"; done
REVIEW="/thermo-nuclear-code-quality-review Revisa los cambios de${BRANCHES} (usa git diff y git log con esos rangos, no la rama actual) contra docs/spec.md y los tickets de docs/tickets. No edites nada. Informa solo de los hallazgos importantes, en español."

info "Arranco el revisor"
REVIEW_PANE="$(split --current --direction down --cwd "$ROOT" --no-focus)"
[[ -n "$REVIEW_PANE" && "$REVIEW_PANE" != null ]] || fail "herdr no devolvió el panel del revisor."
# dontAsk: lo no permitido se deniega sin preguntar. Sin edición ni commits: solo lee.
# --allowedTools explícito: así lee git aunque Claude no confíe en la carpeta (ignoraría .claude/settings.json).
start_agent revisor --kind claude --pane "$REVIEW_PANE" --timeout 120000 -- \
  --permission-mode dontAsk \
  --allowedTools "Read,Grep,Glob,Skill,Bash(git diff:*),Bash(git log:*),Bash(git show:*),Bash(git status:*)" \
  --disallowedTools "Edit,Write,NotebookEdit,Bash(git add:*),Bash(git commit:*)"
prompt_agent revisor "$REVIEW"
wait_agent revisor

if (( ! DRY_RUN )); then
  echo "----- Informe del revisor (últimas líneas; completo en su panel) -----"
  herdr agent read revisor --source recent-unwrapped --lines 80
fi
info "Hecho. Siguiente paso: scripts/fusionar.sh"
