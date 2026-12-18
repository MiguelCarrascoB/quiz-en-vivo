# ui-01: Estilo oscuro de alto contraste

**Qué construir:** rediseño visual de `/` (anfitrión, proyector) y `/play` (móvil): fondo casi negro, colores vivos y buena lectura en el aula. Solo estilos; ni comportamiento ni protocolo cambian. El nombre «Quizzo» se queda.
**Archivos:** public/style.css (public/host.html y public/play.html solo si hace falta añadir alguna clase)
**No toques:** public/host.js, public/play.js, src/, test/, src/shared/protocol.ts
**Bloqueado por:** ninguno
**Estado:** ready-for-agent

- [ ] Fondo casi negro y texto claro en `/` y en `/play`, todo en un único `style.css` (reglas propias por pantalla donde haga falta)
- [ ] Opciones con los 4 tonos actuales (verde azulado, morado, naranja, pizarra) ajustados al fondo oscuro; nada de la paleta rojo/azul/amarillo/verde de Kahoot
- [ ] Cada opción muestra una letra A–D puesta solo con CSS (`::before` + `nth-child`), para no depender del color
- [ ] Solo fuentes del sistema (`system-ui`…), sin CDN ni Google Fonts
- [ ] QR sobre una tarjeta blanca con unos 16 px de margen para que se escanee bien
- [ ] `.chosen`: contorno blanco grueso y `transform: scale(1.03)`; `.dim`: opacidad baja como ahora
- [ ] Transiciones de 150–200 ms en botones (hover y pulsación) y en la aparición de las opciones; sin animar la clasificación (el podio animado es otra mejora); respetar `prefers-reduced-motion`
- [ ] Móvil: opciones en 2×2, una columna por debajo de 360 px, zonas táctiles de al menos 96 px de alto
- [ ] Chips de jugadores del anfitrión redondeados; al pasar el ratón, tachado con fondo rojo suave (pulsar expulsa)
- [ ] `npm test` en verde
- [ ] Comprobación manual en proyector y en móvil: lobby, pregunta, respuesta revelada y clasificación
