# Spec: temporizador, puntos por rapidez, resultado en el móvil y podio

## Problem Statement

En el esqueleto de Quizzo cada pregunta dura lo que el profesor quiera: nadie ve el tiempo, contestar rápido no sirve de nada (acertar vale siempre lo mismo) y, al revelar, el móvil solo sabe si la opción que pulsó era la buena, no cuántos puntos ha ganado. Al final, la pantalla proyectada enseña una lista plana de nombres y puntos, sin ningún momento de celebración. La partida se hace lenta y el alumnado no tiene motivo para estar atento.

## Solution

Cada pregunta tiene una cuenta atrás que ven a la vez el proyector y los móviles. Cuando se acaba el tiempo, la pregunta se cierra sola y se revela la respuesta, aunque el profesor puede revelarla antes. Acertar rápido da más puntos que acertar al final. Al revelar, cada móvil dice si has acertado y cuántos puntos has ganado en esa pregunta. Al terminar la partida, el proyector enseña un podio con los tres primeros, con una animación sencilla, y debajo el resto de la clasificación.

## User Stories

1. Como alumno, quiero ver en mi móvil cuántos segundos quedan, para saber si me da tiempo a pensar.
2. Como profesor, quiero ver la cuenta atrás en el proyector, para narrar la tensión de la pregunta.
3. Como profesor, quiero que la pregunta se cierre sola al acabar el tiempo, para no tener que vigilar el reloj mientras hablo.
4. Como profesor, quiero poder revelar la respuesta antes de que acabe el tiempo, para no esperar si ya ha contestado todo el mundo.
5. Como alumno, quiero que si el tiempo se acaba no pueda contestar, para que el juego sea justo.
6. Como alumno, quiero que acertar rápido valga más que acertar al final, para que merezca la pena estar atento.
7. Como alumno, quiero que fallar valga cero puntos, sea rápido o lento, para que no compense contestar al azar a toda prisa.
8. Como alumno, quiero que acertar en el último instante valga algo, para no rendirme si dudo.
9. Como alumno, quiero ver al revelar si he acertado, para saber cómo voy.
10. Como alumno, quiero ver cuántos puntos he ganado en esa pregunta, para entender el efecto de la rapidez.
11. Como alumno que no ha contestado, quiero que el móvil me diga que no he respondido, y no que he fallado.
12. Como alumno, quiero ver mi puntuación total actualizada al revelar.
13. Como alumno que entra o recarga a mitad de pregunta, quiero ver el tiempo que queda de verdad, no la pregunta entera otra vez.
14. Como profesor que recarga la pantalla a mitad de pregunta, quiero que la cuenta atrás siga donde iba.
15. Como profesor, quiero que al final el proyector enseñe un podio con los tres primeros, para cerrar la partida con un momento de celebración.
16. Como alumno que no está en el podio, quiero ver mi puesto en el móvil y la clasificación completa en el proyector.
17. Como profesor, quiero que el podio funcione con menos de tres jugadores, sin huecos raros.
18. Como alumno, quiero que la cuenta atrás se vea bien en un móvil pequeño y en el proyector.
19. Como profesor, quiero que todo siga funcionando con 40 móviles a la vez.
20. Como profesor, quiero que la app no se parezca a ningún producto comercial, ni en nombre ni en colores.

## Implementation Decisions

- **Reloj del servidor.** El servidor es quien manda en el tiempo. Al presentar una pregunta calcula el instante de cierre (`endsAt`, milisegundos desde epoch) a partir de los segundos que trae cada pregunta, y lo guarda. El mensaje de pregunta lleva `endsAt`; al reenviar la pregunta (recarga del anfitrión o jugador que entra a mitad) se reenvía el mismo `endsAt`, no uno nuevo.
- **Cierre automático.** Al presentar una pregunta, el servidor programa su revelado para `endsAt`. Si el profesor revela antes, ese temporizador se cancela; una pregunta nunca se revela dos veces. Al cerrar el servidor no quedan temporizadores vivos.
- **Respuestas fuera de tiempo.** Una respuesta que llega después de `endsAt` se ignora, aunque el revelado aún no haya salido.
- **Puntos por rapidez.** Acertar da entre 200 puntos (al instante) y 100 (justo al cierre), en proporción lineal al tiempo restante, redondeado a entero. Fallar o no contestar da 0. La lógica de juego recibe el reloj como dependencia para que los tests no dependan del tiempo real.
- **Resultado por jugador.** El revelado se envía igual al anfitrión, pero cada móvil recibe además su propio resultado: si respondió, si acertó y los puntos ganados en esa pregunta. Contrato (en el protocolo compartido, cambiado en `main` antes de repartir):

  ```ts
  type AnswerResult = { answered: boolean; correct: boolean; points: number };
  // question: { ..., endsAt: number }
  // reveal:   { correct, leaderboard, you?: AnswerResult }   // you solo para jugadores
  ```
- **Cuenta atrás en la UI.** Proyector y móvil pintan los segundos restantes a partir de `endsAt` y su propio reloj, sin bajar nunca de 0 ni pasar de los segundos de la pregunta (así un reloj de móvil desajustado no rompe nada). Al llegar a 0 el móvil bloquea los botones y avisa de que se acabó el tiempo.
- **Podio.** Solo en la pantalla del anfitrión, con la clasificación que ya trae el mensaje de fin. Tres primeros en podio (segundo, primero, tercero), animación solo con CSS, y el resto en lista debajo. Sin imágenes ni sonidos de terceros.
- **Estilo.** Nombre «Quizzo» y paleta propia (sin los colores ni la forma de ningún producto conocido).

## Testing Decisions

- Un buen test comprueba comportamiento observable (puntos en la clasificación, mensajes que recibe cada cliente), no detalles internos.
- Lógica de juego: tests unitarios con reloj inyectado (acierto al instante, a mitad, al cierre, fallo, respuesta fuera de tiempo, resultado por jugador). Prior art: los tests de juego que ya existen.
- Servidor: tests de integración por WebSocket con preguntas de muy pocos segundos (cierre automático, `endsAt` en pregunta y al reenviarla, `you` solo en móviles, revelado manual que cancela el automático). Prior art: los tests de servidor con clientes WebSocket reales.
- UI: sin tests automáticos (JavaScript sin build); se verifica con una partida completa en el navegador.

## Out of Scope

- Racha de aciertos, sonidos, cambiar nombre o colores a petición de la clase.
- Pausar o alargar la cuenta atrás.
- Revelar automáticamente cuando han contestado todos.
- Persistir partidas o puntuaciones.

## Further Notes

- Spec de respaldo del ensayo, con las respuestas por defecto del grill. En clase se reescribe con lo que decidan.
