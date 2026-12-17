# Quizzo: quiz en vivo para clase

App de preguntas en directo (nombre provisional, se puede renombrar). El profesor proyecta `/` (anfitrión), el alumnado entra con el móvil por el QR a `/play`. Sin base de datos, sin login, sin paso de build.

## Cómo ejecutar
- `npm start`: servidor en el puerto 3000 (`PORT`). `PUBLIC_URL` fija la URL que codifica el QR. Carga `.env` si existe (nunca lo subas; plantilla en `.env.example`).
- `npm test`: vitest. Ejecútalo SIEMPRE antes de dar una tarea por terminada.
- `scripts/demo.sh`: Tailscale Funnel (URL fija) + servidor; `--cloudflare` túnel rápido de cloudflared; `--lan` sin túnel. Con Cloudflare WARP conectado no funciona ningún túnel.
- Reparto en clase, a mano (ver `DEMO-RUNBOOK.md`): `git worktree add` crea `../quiz-server` (rama `feat/server`, Claude) y `../quiz-ui` (rama `feat/ui`, opencode). `scripts/fusionar.sh` fusiona las dos ramas en `main` y pasa los tests; `scripts/limpiar.sh` borra worktrees y ramas.
- `scripts/orquestar.sh` (skill `orquestar`): alternativa que hace ese reparto sola desde un panel del servidor clásico de herdr, con un agente revisor al final. No se usa en clase.
- Permisos de los ejecutores: Claude usa `.claude/settings.json` (npm test y git sin preguntar; sin `git push` ni `git reset --hard`). opencode usa `permissions` de `opencode.json`: todo denegado salvo leer y editar dentro de su carpeta, `npm test`/`npx vitest` y git status/diff/log/show/add/commit; nunca push ni `reset --hard`; nada fuera de su worktree. Límite: en la shell, opencode comprueba el texto del comando, no las rutas, así que un comando permitido con una ruta de fuera solo se frena por la inferencia de directorios de opencode (no es un sandbox).

## Mapa de archivos
- `src/shared/protocol.ts`: tipos de los mensajes WebSocket (contrato entre servidor y UI).
- `src/server/game.ts`: lógica pura del juego (puntos, jugadores, ranking).
- `src/server/rooms.ts`: salas de 4 cifras, anfitrión, flujo de preguntas.
- `src/server/index.ts`: HTTP estático, `/qr.svg?room=XXXX`, WebSocket en `/ws`.
- `src/server/nickname.ts`: filtro de apodos (lista local + Gemini Decision si hay `GEMINI_API_KEY`; si falla, deja pasar). Se aplica en `join` antes de `Room.join`. No lo quites ni lo saltes; los tests nunca llaman a la red.
- `public/`: `host.html|js` (pantalla del profesor), `play.html|js` (móvil), `style.css`.
- `data/preguntas.json`: preguntas. `test/`: tests del servidor.
- `docs/mejoras-posibles.md`: menú de mejoras y a quién le toca cada una.

## Protocolo (resumen, la verdad está en protocol.ts)
- Cliente a servidor: `host` (`roomCode?`, `hostToken?`), `join` (`playerToken?`), `start`, `next`, `answer`, `kick` (solo anfitrión).
- Servidor a cliente: `room` (con `roomCode`, `joinUrl`, `hostToken`), `players`, `joined` (con `playerToken`), `question`, `answers`, `reveal`, `end`, `kicked`, `error`.
- `hostToken` llega en el mensaje `room` y el anfitrión lo guarda para reconectar a su sala: el servidor lo exige en `host` con `roomCode`. Solo el último socket enganchado como anfitrión manda.
- `playerToken` llega en `joined` y el móvil lo guarda en `localStorage`: con el mismo token, un `join` con un nombre conectado recupera el jugador (cierra el socket viejo con código 4001); con otro token, «Ese nombre ya está en uso». `kick` quita al jugador, le envía `kicked`, cierra con 4002 y veta ese nombre en la sala.
- Latido: el servidor hace ping cada 10 s y corta los sockets que no responden (móvil bloqueado), así el nombre queda libre para volver. Mensajes de más de 4 KiB cierran el socket.
- Cambia `src/shared/protocol.ts` solo en la rama `main`, antes de repartir tareas.

## Tickets y spec
No hay tracker externo: ni GitHub Issues ni `.scratch/`. Todo vive en `docs/` y se hace commit en `main` antes de repartir (los worktrees solo ven commits).
- Spec: un solo archivo, `docs/spec.md`.
- Tickets: un archivo por ticket, `docs/tickets/<server|ui>-NN-<slug>.md` (`NN` desde `01` por lado, en orden de dependencia). Cada ticket es de **un solo lado**: `server` toca `src/server` y `test`; `ui` toca `public`. Esto anula a propósito la regla de rebanadas verticales de `to-tickets`: hay dos ejecutores en paralelo, uno por lado. Si una mejora toca los dos lados, haz un ticket por lado.
- En los tickets **sí** se pueden listar archivos (los que toca y los que no), aunque `to-tickets` diga lo contrario.
- Si la mejora cambia el protocolo, el cambio va a `src/shared/protocol.ts` en `main`, con commit, **antes** de repartir; ningún ticket lo toca.
- Formato de ticket:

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

## Agent skills

### Issue tracker

Archivos Markdown en `docs/` (`docs/spec.md` y `docs/tickets/<server|ui>-NN-<slug>.md`), con commit en `main`. See `docs/agents/issue-tracker.md`.

### Triage labels

Sin etiquetas: el estado va en la línea `**Estado:**` del ticket (`ready-for-agent` al crearlo). See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context, sin `GLOSSARY.md` ni ADRs: el vocabulario está en este archivo y en `src/shared/protocol.ts`.

## Reglas para agentes
- Cada ejecutor edita solo su área. Servidor: `src/server` y `test`. UI: `public`. Si necesitas tocar el área ajena, avisa al orquestador.
- Texto visible para el usuario en español; identificadores de código en inglés.
- Mínimo cambio que cumple la tarea; sigue el estilo existente.
- No nombres, colores ni logos de Kahoot u otros productos.
- No añadas base de datos, autenticación ni paso de build.
- Debe aguantar al menos 40 jugadores en una sala.
- Nunca subas secretos (`.env` está en .gitignore).
- Ejecutores: trabaja en tu propia rama (o worktree), haz commits pequeños con mensajes convencionales (`feat:`, `fix:`, `docs:`, `chore:`) y no hagas push a `main`. El orquestador sí hace commit en `main` (spec, tickets, protocolo) antes de repartir, pero tampoco hace push.
- Skills en `.claude/skills` y `.agents/skills` (también las ve opencode): grill-me, to-spec, to-tickets, tdd, thermo-nuclear-code-quality-review, orquestar (alternativa, no se usa en clase). Ayudantes: grilling (la usa grill-me) y codebase-design (la usa tdd).
- Las skills con `disable-model-invocation` (grill-me, to-spec, to-tickets, thermo-nuclear-code-quality-review, orquestar) no salen en la lista del modelo: se llaman por nombre (`/to-spec`, `/grill-me`...).
