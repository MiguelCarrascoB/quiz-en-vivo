# server-01: Temporizador por pregunta

**Qué construir:** cada pregunta se cierra sola a los `seconds` de la pregunta. El mensaje `question` lleva `endsAt` (ms desde epoch, calculado al presentar la pregunta y guardado: al reenviarla a un anfitrión que recarga o a un jugador que entra a mitad se manda el mismo valor). Al llegar a `endsAt` el servidor envía `reveal` como si el anfitrión hubiera pulsado. Si el anfitrión revela antes, el temporizador se cancela. Las respuestas que llegan después de `endsAt` se ignoran.
**Archivos:** src/server/game.ts, src/server/rooms.ts, src/server/index.ts, test/game.test.ts, test/server.test.ts
**No toques:** public/, src/shared/protocol.ts
**Bloqueado por:** ninguno
**Estado:** ready-for-agent

- [ ] `question` incluye `endsAt` ≈ ahora + `seconds` × 1000, y el reenvío a mitad de pregunta trae el mismo `endsAt`
- [ ] Sin pulsar nada, todos reciben `reveal` al pasar `seconds`
- [ ] Revelar a mano antes de tiempo no provoca un segundo `reveal` al llegar `endsAt`
- [ ] Una respuesta después de `endsAt` no cuenta (no cambia `answers` ni puntos)
- [ ] Al cerrar el servidor no queda ningún temporizador vivo (los tests terminan sin colgarse)
- [ ] La lógica de juego recibe el reloj como dependencia (por defecto `Date.now`) para testear sin esperar
