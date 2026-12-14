# ui-03: Podio final

**Qué construir:** al recibir `end`, la pantalla del anfitrión enseña un podio con los tres primeros del `leaderboard` (2.º a la izquierda, 1.º en el centro y más alto, 3.º a la derecha), con nombre y puntos, que sube con una animación solo CSS. Debajo, el resto de la clasificación en lista. Con menos de tres jugadores solo salen los escalones que hay. Estilo propio y sobrio: nada que recuerde a un producto comercial.
**Archivos:** public/host.html, public/host.js, public/style.css
**No toques:** src/, test/, public/play.*
**Bloqueado por:** ninguno
**Estado:** ready-for-agent

- [ ] Con 3 o más jugadores: podio 2-1-3 y el resto debajo
- [ ] Con 1 o 2 jugadores: solo esos escalones, sin huecos rotos
- [ ] La animación es CSS (sin librerías ni imágenes externas)
- [ ] Los nombres se pintan como texto (`textContent`), nunca como HTML
