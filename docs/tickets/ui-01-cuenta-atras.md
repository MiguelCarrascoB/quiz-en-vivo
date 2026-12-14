# ui-01: Cuenta atrás en proyector y móvil

**Qué construir:** con el `endsAt` del mensaje `question`, el anfitrión y el móvil enseñan los segundos que quedan, actualizados varias veces por segundo, más una barra que se vacía. Los segundos se calculan con `endsAt - Date.now()` y se limitan entre 0 y `question.seconds` (un reloj de móvil desajustado no puede dar valores absurdos). Al llegar a 0, el móvil desactiva los botones y dice «Se acabó el tiempo» si no había respondido. Al llegar `reveal` o `end`, la cuenta atrás se para y se oculta.
**Archivos:** public/host.html, public/host.js, public/play.html, public/play.js, public/style.css
**No toques:** src/, test/
**Bloqueado por:** ninguno
**Estado:** ready-for-agent

- [ ] El proyector enseña la cuenta atrás grande junto a la pregunta
- [ ] El móvil enseña la cuenta atrás encima de los botones
- [ ] A 0, los botones del móvil quedan desactivados
- [ ] Al recargar a mitad de pregunta, la cuenta sigue por donde iba (usa el `endsAt` reenviado)
- [ ] Ningún temporizador del navegador queda corriendo tras `reveal` o `end`
