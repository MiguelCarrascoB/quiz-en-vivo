# Mejoras posibles

Menú acotado del que elige la clase. Columna "Lado": quién lo implementa (servidor = `src/server` + `test`, UI = `public`). Columna "Protocolo": si hay que cambiar `src/shared/protocol.ts` (hacerlo en `main` antes de repartir tareas).

| Mejora | Lado | Cambia protocolo | Notas |
|---|---|---|---|
| Nombre y colores | UI | No | Solo `public/` (títulos y `style.css`). Nombre original, nunca el de un producto existente. |
| Temporizador por pregunta | Ambos | Sí | El servidor cierra la pregunta a los `seconds` y envía `reveal`; `question` necesita un campo de tiempo (p. ej. `endsAt`) para que la UI pinte la cuenta atrás. |
| Puntos por rapidez | Servidor | No (opcional) | Puntuar según el tiempo de respuesta en `game.ts`; requiere guardar el instante en que se envió la pregunta. Si se quiere mostrar los puntos ganados, sí cambia el protocolo. |
| Racha de aciertos | Ambos | Sí | El servidor lleva la racha por jugador; la UI la muestra, así que hay que exponerla en `joined`/`reveal` o en un mensaje nuevo. |
| Mostrar la respuesta correcta en el móvil | Ambos | Sí | Hoy `reveal` llega al móvil con `correct`, pero el móvil no sabe qué eligió ni sus puntos ganados: añadir al `reveal` un resultado por jugador (acertó, puntos) o reenviarlo en un mensaje propio. |
| Podio final animado | UI | No | `end` ya trae el `leaderboard`; animación solo en `host.js`/`style.css`. |
| Sonidos | UI | No | Efectos al cambiar de pregunta y al revelar, desde `public/`. Sin archivos de terceros con licencia dudosa. |

## Reparto sugerido

- Solo servidor: puntos por rapidez (sin mostrar puntos ganados).
- Solo UI: nombre y colores, podio animado, sonidos.
- Ambos con cambio de protocolo: temporizador, racha, respuesta correcta en el móvil. Primero se cambia `protocol.ts` en `main`, luego cada ejecutor implementa su lado.
