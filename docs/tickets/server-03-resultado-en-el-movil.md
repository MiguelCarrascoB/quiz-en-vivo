# server-03: Resultado de cada jugador en el revelado

**Qué construir:** al revelar, el anfitrión recibe `reveal` como ahora y cada jugador recibe además `you: { answered, correct, points }` con su resultado en esa pregunta (`points` = puntos ganados en esa pregunta, no el total). Vale igual para el revelado manual y el automático.
**Archivos:** src/server/game.ts, src/server/rooms.ts, test/game.test.ts, test/server.test.ts
**No toques:** public/, src/shared/protocol.ts
**Bloqueado por:** server-02
**Estado:** ready-for-agent

- [ ] Quien acierta recibe `you` con `answered: true, correct: true` y los puntos ganados
- [ ] Quien falla recibe `answered: true, correct: false, points: 0`
- [ ] Quien no contesta recibe `answered: false, correct: false, points: 0`
- [ ] El anfitrión recibe `reveal` sin `you`
- [ ] Sigue funcionando con 40 jugadores en la sala
