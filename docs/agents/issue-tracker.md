# Issue tracker: Markdown en docs/

Configuración que leen las skills `to-spec` y `to-tickets` (sustituye a `/setup-matt-pocock-skills`, no hace falta ejecutarla). No hay tracker externo: ni GitHub Issues, ni GitLab, ni `.scratch/`.

## Dónde va cada cosa

- **Spec**: `docs/spec.md` (uno solo; si ya existe, se reescribe para la mejora actual).
- **Tickets**: un archivo por ticket en `docs/tickets/<lado>-<NN>-<slug>.md`, nunca un archivo con todos.
  - `<lado>` es `server` (toca `src/server` y `test`) o `ui` (toca `public`).
  - `<NN>` empieza en `01` para cada lado, en orden de dependencia (primero los que bloquean).
  - `<slug>` en minúsculas con guiones, p. ej. `server-01-puntos-por-rapidez.md`.
- Todo se hace commit en `main` antes de repartir: los worktrees de los ejecutores se crean desde `main` y solo ven lo que tiene commit.

## Reglas que anulan a la skill

- **Un ticket, un lado.** `to-tickets` pide rebanadas verticales (todas las capas en un ticket). Aquí no: trabajan dos ejecutores en paralelo, uno con `src/server` + `test` y otro con `public`, cada uno en su worktree. Si una mejora toca los dos lados, haz un ticket `server-` y otro `ui-` con el mismo comportamiento descrito desde cada lado.
- **Se pueden listar archivos** en los tickets (`Archivos` y `No toques`): es lo que evita que los dos ejecutores se pisen.
- **El protocolo no va en ningún ticket.** Si la mejora cambia mensajes, el orquestador edita `src/shared/protocol.ts` en `main` y hace commit antes de repartir. Los tickets lo dan por hecho.
- La spec (`to-spec`) sigue sin rutas de archivo ni código, como dice la skill.

## Cuando una skill dice "publish to the issue tracker"

- Spec: escribe `docs/spec.md`.
- Tickets: escribe cada archivo en `docs/tickets/` con este formato:

```markdown
# server-01: Puntos por rapidez

**Qué construir:** responder antes da más puntos.
**Archivos:** src/server/game.ts, test/game.test.ts
**No toques:** public/, src/shared/protocol.ts
**Bloqueado por:** ninguno
**Estado:** ready-for-agent

- [ ] Acierto al instante: 200 puntos
- [ ] Acierto al final: 100 puntos
- [ ] Fallo: 0 puntos
```

`Bloqueado por` cita otros tickets por nombre de archivo (`server-01`) o dice `ninguno`.

## Triage labels

No hay etiquetas. Donde la skill diga "apply the `ready-for-agent` label", escribe `**Estado:** ready-for-agent` en el ticket. La spec no lleva estado.

## Cuando una skill dice "fetch the relevant ticket"

Lee el archivo de `docs/tickets/` (o `docs/spec.md`) que te indiquen por ruta o por nombre (`server-01`).
