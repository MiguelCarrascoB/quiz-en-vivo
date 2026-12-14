# server-02: Puntos por rapidez

**Qué construir:** acertar da entre 200 puntos (al instante) y 100 (justo en `endsAt`), lineal según el tiempo que queda, redondeado a entero. Fallar o no contestar: 0.
**Archivos:** src/server/game.ts, test/game.test.ts, test/server.test.ts
**No toques:** public/, src/shared/protocol.ts
**Bloqueado por:** server-01
**Estado:** ready-for-agent

- [ ] Acierto al instante: 200 puntos
- [ ] Acierto a mitad de tiempo: 150 puntos
- [ ] Acierto justo al cierre: 100 puntos
- [ ] Fallo: 0 puntos, sea rápido o lento
- [ ] Los tests existentes que suponían 100 fijos se adaptan (con reloj inyectado, no con esperas)
