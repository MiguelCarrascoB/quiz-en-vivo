# Quizzo: quiz en vivo para clase

App de preguntas en directo (nombre provisional, se puede renombrar). El profesor proyecta `/` (anfitrión), el alumnado entra con el móvil por el QR a `/play`. Sin base de datos, sin login, sin paso de build.

## Cómo ejecutar
- `npm start`: servidor en el puerto 3000 (`PORT`). `PUBLIC_URL` fija la URL que codifica el QR.
- `npm test`: vitest. Ejecútalo SIEMPRE antes de dar una tarea por terminada.
- `scripts/demo.sh`: túnel cloudflared + servidor; `--lan` sin túnel.
- `scripts/orquestar.sh` (dentro de herdr): worktrees `../quiz-server` y `../quiz-ui`, un agente por lado y un revisor. `scripts/fusionar.sh` fusiona en `main` y pasa los tests; `scripts/limpiar.sh` borra worktrees y ramas.
- Permisos de los ejecutores: Claude usa `.claude/settings.json` (npm test y git sin preguntar; sin `git push` ni `git reset --hard`). opencode usa `permissions` de `opencode.json`: todo denegado salvo leer y editar dentro de su carpeta, `npm test`/`npx vitest` y git status/diff/log/show/add/commit; nunca push ni `reset --hard`; nada fuera de su worktree. Límite: en la shell, opencode comprueba el texto del comando, no las rutas, así que un comando permitido con una ruta de fuera solo se frena por la inferencia de directorios de opencode (no es un sandbox).

## Mapa de archivos
- `src/shared/protocol.ts`: tipos de los mensajes WebSocket (contrato entre servidor y UI).
- `src/server/game.ts`: lógica pura del juego (puntos, jugadores, ranking).
- `src/server/rooms.ts`: salas de 4 cifras, anfitrión, flujo de preguntas.
- `src/server/index.ts`: HTTP estático, `/qr.svg?room=XXXX`, WebSocket en `/ws`.
- `public/`: `host.html|js` (pantalla del profesor), `play.html|js` (móvil), `style.css`.
- `data/preguntas.json`: preguntas. `test/`: tests del servidor.
- `docs/mejoras-posibles.md`: menú de mejoras y a quién le toca cada una.

## Protocolo (resumen, la verdad está en protocol.ts)
- Cliente a servidor: `host` (`roomCode?`, `hostToken?`), `join`, `start`, `next`, `answer`.
- Servidor a cliente: `room` (con `roomCode`, `joinUrl`, `hostToken`), `players`, `joined`, `question`, `answers`, `reveal`, `end`, `error`.
- `hostToken` llega en el mensaje `room` y el anfitrión lo guarda para reconectar a su sala: el servidor lo exige en `host` con `roomCode`.
- Cambia `src/shared/protocol.ts` solo en la rama `main`, antes de repartir tareas.

## Reglas para agentes
- Cada ejecutor edita solo su área. Servidor: `src/server` y `test`. UI: `public`. Si necesitas tocar el área ajena, avisa al orquestador.
- Texto visible para el usuario en español; identificadores de código en inglés.
- Mínimo cambio que cumple la tarea; sigue el estilo existente.
- No nombres, colores ni logos de Kahoot u otros productos.
- No añadas base de datos, autenticación ni paso de build.
- Debe aguantar al menos 40 jugadores en una sala.
- Nunca subas secretos (`.env` está en .gitignore).
- Trabaja en tu propia rama (o worktree), haz commits pequeños con mensajes convencionales (`feat:`, `fix:`, `docs:`, `chore:`) y no hagas push a `main`.
- Skills en `.claude/skills` y `.agents/skills` (también las ve opencode): grill-me, to-spec, to-tickets, tdd, thermo-nuclear-code-quality-review, orquestar. Ayudantes: grilling (la usa grill-me) y codebase-design (la usa tdd).
- Las skills con `disable-model-invocation` (grill-me, to-spec, to-tickets, thermo-nuclear-code-quality-review, orquestar) no salen en la lista del modelo: se llaman por nombre (`/to-spec`, `/grill-me`...).
