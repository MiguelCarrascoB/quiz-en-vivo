# Quizzo: quiz en vivo

Quiz en directo para clase: el profesor proyecta la sala y el alumnado juega desde el móvil. Sin base de datos ni build.

## Uso

```
npm install
npm start          # http://localhost:3000 (pantalla del anfitrión)
npm test
```

Filtro de apodos: copia `.env.example` a `.env` y pon `GEMINI_API_KEY` (Gemini Decision). Sin clave solo se aplica una lista local de palabras.

## Demo con túnel público

```
scripts/demo.sh          # cloudflared + servidor; el QR apunta a la URL trycloudflare
scripts/demo.sh --lan    # sin túnel, misma wifi
```

Requiere `cloudflared` (`brew install cloudflared`). Los móviles entran por el QR; `PUBLIC_URL` es lo que codifica.

## Agentes

Ver `AGENTS.md` (reglas para agentes) y `docs/mejoras-posibles.md` (menú de mejoras). Las skills están en `.claude/skills` y `.agents/skills`.
