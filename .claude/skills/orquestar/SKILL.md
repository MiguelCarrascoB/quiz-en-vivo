---
name: orquestar
description: Reparte los tickets entre dos agentes ejecutores en herdr (servidor con Claude Code, UI con opencode), cada uno en su worktree, y lanza un revisor al terminar. Úsala cuando docs/spec.md y los tickets docs/tickets/server-*.md y ui-*.md ya estén en main. Necesita el servidor clásico de herdr; en clase el reparto se hace a mano (DEMO-RUNBOOK.md).
disable-model-invocation: true
---

# Orquestar

Eres el orquestador. Esta skill reparte el trabajo y vigila; tú no implementas los tickets.

## Cuándo usarla

Solo cuando todo esto está hecho y con commit en `main` (los worktrees solo ven commits):

1. `/grill-me` y `/to-spec`: la especificación está en `docs/spec.md`.
2. `/to-tickets`: un archivo por ticket en `docs/tickets/`, **no** en `.scratch/`. El nombre lleva el lado delante: `docs/tickets/server-01-<slug>.md` (toca `src/server` y `test`) o `docs/tickets/ui-01-<slug>.md` (toca `public`). Si un ticket toca los dos lados, divídelo en uno por lado.
3. Si la mejora cambia el protocolo, `src/shared/protocol.ts` ya está cambiado y con commit en `main`.
4. `git status` limpio y estás en `main`, dentro de un panel de herdr.

Antes de clase, una sola vez: abre `claude` en la raíz del repo y acepta confiar en la carpeta. `.claude/settings.json` pre-aprueba `npm test` y git, y Claude pide confirmarlo la primera vez; aceptado para el repo, los worktrees ya no preguntan (si preguntan, el script avisa y espera a que contestes en ese panel).

Si falta algo, hazlo antes y haz commit. Si solo hay tickets de un lado, el script arranca solo ese ejecutor.

## Qué hacer

1. Ejecuta `scripts/orquestar.sh` **en segundo plano** (Bash con `run_in_background`): los ejecutores tardan más que el límite de 10 minutos de una llamada normal. Antes puedes ver los comandos con `scripts/orquestar.sh --dry-run`.
2. El script:
   - crea los worktrees `../quiz-server` (rama `feat/server`) y `../quiz-ui` (rama `feat/ui`) desde `main`, con `node_modules` enlazado al de `main`;
   - abre paneles a la derecha (servidor arriba, UI abajo) y arranca los agentes `server` (Claude Code) y `ui` (opencode, modelo de `opencode.json`);
   - les pide que lean `AGENTS.md`, resuelvan sus tickets con TDD, pasen `npm test`, hagan commit en su rama y terminen con una línea `LISTO`;
   - espera a los dos (máximo `ESPERA_MIN`, 30 min por defecto) y abre un panel abajo a la izquierda con el agente `revisor` (Claude Code), que revisa `main...feat/server` y `main...feat/ui` contra `docs/spec.md` con `/thermo-nuclear-code-quality-review`.
3. Mientras corre, consulta su salida de vez en cuando. Si aparece `AVISO: ... espera una respuesta`, dile a Miguel qué panel mirar: no contestes tú por el agente.
4. Al terminar, resume a la clase el informe del revisor (solo lo importante). Si hay algo grave, pide al ejecutor que lo arregle con `herdr agent prompt server "..."` (o `ui`) y espera con `herdr agent wait`.
5. Fusiona: `scripts/fusionar.sh` une `feat/server` y luego `feat/ui` en `main` y pasa `npm test`. Imprime `PASS` o `FAIL` con el plan B (`git reset --hard 99-final`, en `main`). Tú tienes denegado `git reset --hard`: si sale FAIL, no lo intentes; dile a Miguel que lo teclee él en una terminal.
6. Para repetir desde cero: cierra los paneles de los agentes y ejecuta `scripts/limpiar.sh` (borra los dos worktrees y sus ramas; se niega si hay commits sin fusionar, salvo con `--force`).

## Plan manual (si el script falla)

Desde la raíz del repo, en `main`, dentro de herdr:

```bash
git worktree add -b feat/server ../quiz-server main && ln -s "$PWD/node_modules" ../quiz-server/node_modules
git worktree add -b feat/ui ../quiz-ui main && ln -s "$PWD/node_modules" ../quiz-ui/node_modules
S=$(herdr pane split --current --direction right --cwd "$PWD/../quiz-server" --no-focus | jq -r .result.pane.pane_id)
U=$(herdr pane split "$S" --direction down --cwd "$PWD/../quiz-ui" --no-focus | jq -r .result.pane.pane_id)
herdr agent start server --kind claude --pane "$S" -- --permission-mode acceptEdits
herdr agent start ui --kind opencode --pane "$U"
herdr agent prompt server "Lee AGENTS.md y resuelve docs/tickets/server-*.md con TDD; haz commit en tu rama y di LISTO" --wait --until working --until blocked
herdr agent prompt ui "Lee AGENTS.md y resuelve docs/tickets/ui-*.md; haz commit en tu rama y di LISTO" --wait --until working --until blocked
herdr agent wait server; herdr agent wait ui
```

Si herdr no responde, abre dos terminales en `../quiz-server` y `../quiz-ui`, arranca `claude` y `opencode` a mano y pégales el mismo encargo. Después, `scripts/fusionar.sh`.
