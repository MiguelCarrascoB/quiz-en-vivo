import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import QRCode from 'qrcode';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ClientMsg, Question } from '../shared/protocol.js';
import { createNicknameCheck, type NicknameCheck } from './nickname.js';
import { Rooms, send, type Room } from './rooms.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

type Session = { room: Room; role: 'host' | 'player' };

export async function createServer(opts: {
  port: number;
  publicUrl: string;
  questions: Question[];
  /** Ping interval; sockets that miss a pong are terminated. 10 s by default. */
  heartbeatMs?: number;
  /** Nickname filter; by default only the local word list (no network). */
  checkNickname?: NicknameCheck;
}): Promise<{ port: number; close(): Promise<void> }> {
  const rooms = new Rooms(opts.questions, opts.publicUrl);
  const sessions = new Map<WebSocket, Session>();
  const checkNickname = opts.checkNickname ?? createNicknameCheck();
  /** Sockets whose join is waiting for the nickname check. */
  const pending = new WeakSet<WebSocket>();

  const server = http.createServer((req, res) => {
    handleHttp(req, res, opts.publicUrl).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });

  // Heartbeat: a phone that locks or loses signal never sends a close frame. Without this its
  // player would stay "connected" and the same name could not rejoin.
  const alive = new WeakSet<WebSocket>();
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) {
        ws.terminate();
        continue;
      }
      alive.delete(ws);
      ws.ping();
    }
  }, opts.heartbeatMs ?? 10_000);

  wss.on('connection', (ws) => {
    alive.add(ws);
    ws.on('pong', () => alive.add(ws));
    ws.on('error', () => {});
    ws.on('message', (raw) => {
      try {
        handleMessage(ws, parse(raw.toString()));
      } catch {
        send(ws, { t: 'error', message: 'Mensaje no válido' });
      }
    });
    ws.on('close', () => {
      const s = sessions.get(ws);
      sessions.delete(ws);
      if (!s) return;
      if (s.role === 'host') s.room.detachHost(ws);
      else s.room.leave(ws);
    });
  });

  function handleMessage(ws: WebSocket, msg: ClientMsg | null): void {
    if (!msg) return send(ws, { t: 'error', message: 'Mensaje no válido' });
    const session = sessions.get(ws);
    switch (msg.t) {
      case 'host': {
        if (session) return;
        let room: Room | undefined;
        if (msg.roomCode !== undefined) {
          room = typeof msg.roomCode === 'string' ? rooms.get(msg.roomCode) : undefined;
          if (!room) return send(ws, { t: 'error', message: 'Sala no encontrada' });
          if (msg.hostToken !== room.hostToken) return send(ws, { t: 'error', message: 'No autorizado' });
        } else {
          room = rooms.create();
        }
        sessions.set(ws, { room, role: 'host' });
        room.attachHost(ws);
        return;
      }
      case 'join': {
        if (session || pending.has(ws)) return;
        const room = typeof msg.roomCode === 'string' ? rooms.get(msg.roomCode) : undefined;
        if (!room) return send(ws, { t: 'error', message: 'Sala no encontrada' });
        if (typeof msg.nickname !== 'string') return send(ws, { t: 'error', message: 'Nombre no válido' });
        const nickname = msg.nickname;
        const token = typeof msg.playerToken === 'string' ? msg.playerToken : undefined;
        pending.add(ws);
        checkNickname(nickname)
          .catch(() => true)
          .then((allowed) => {
            pending.delete(ws);
            // The phone may have left (or joined) while we waited.
            if (ws.readyState !== ws.OPEN || sessions.has(ws)) return;
            if (!allowed) {
              console.log(`[apodo rechazado] sala ${room.code}: ${JSON.stringify(nickname)}`);
              return send(ws, { t: 'error', message: 'Ese apodo no está permitido. Elige otro.' });
            }
            const before = room.players.has(ws);
            room.join(ws, nickname, token);
            if (!before && room.players.has(ws)) sessions.set(ws, { room, role: 'player' });
          });
        return;
      }
      case 'start':
        if (isHost(ws, session)) session.room.start();
        return;
      case 'next':
        if (isHost(ws, session)) session.room.next();
        return;
      case 'kick':
        if (isHost(ws, session) && typeof msg.nickname === 'string') {
          console.log(`[expulsado] sala ${session.room.code}: ${JSON.stringify(msg.nickname)}`);
          session.room.kick(msg.nickname);
        }
        return;
      case 'answer':
        if (session?.role === 'player') session.room.answer(ws, msg);
        return;
    }
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port, resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : opts.port;

  return {
    port,
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(heartbeat);
        rooms.dispose();
        for (const c of wss.clients) c.terminate();
        wss.close();
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** Only the socket currently attached as host (not one replaced by a reattach) may control the room. */
function isHost(ws: WebSocket, s: Session | undefined): s is Session {
  return s?.role === 'host' && s.room.host === ws;
}

function parse(text: string): ClientMsg | null {
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) && typeof v.t === 'string' ? (v as ClientMsg) : null;
  } catch {
    return null;
  }
}

async function handleHttp(req: http.IncomingMessage, res: http.ServerResponse, publicUrl: string): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname === '/qr.svg') {
    const room = url.searchParams.get('room') ?? '';
    if (!/^\d{4}$/.test(room)) {
      res.writeHead(400).end();
      return;
    }
    const svg = await QRCode.toString(`${publicUrl}/play?room=${room}`, { type: 'svg', margin: 1 });
    res.writeHead(200, { 'content-type': 'image/svg+xml' });
    res.end(svg);
    return;
  }
  let rel: string;
  try {
    rel = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (rel === '/') rel = '/host.html';
  else if (rel === '/play') rel = '/play.html';
  const file = path.join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(404).end();
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
}

function lanIp(): string {
  for (const list of Object.values(networkInterfaces()))
    for (const i of list ?? []) if (i.family === 'IPv4' && !i.internal) return i.address;
  return 'localhost';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 3000);
  const publicUrl = (process.env.PUBLIC_URL ?? `http://${lanIp()}:${port}`).replace(/\/+$/, '');
  let questions: Question[];
  try {
    questions = JSON.parse(readFileSync(path.join(ROOT, 'data/preguntas.json'), 'utf8')) as Question[];
    if (!Array.isArray(questions)) throw new Error('not an array');
  } catch {
    console.error('Error: no se pudo leer data/preguntas.json (falta o no es JSON válido).');
    process.exit(1);
  }
  const apiKey = process.env.GEMINI_API_KEY || undefined;
  const checkNickname = createNicknameCheck({
    apiKey,
    model: process.env.GEMINI_DECISION_MODEL || undefined,
    threshold: process.env.NICK_THRESHOLD ? Number(process.env.NICK_THRESHOLD) : undefined,
  });
  const srv = await createServer({ port, publicUrl, questions, checkNickname });
  console.log(apiKey ? 'Filtro de apodos: Gemini activo' : 'Filtro de apodos: solo lista local (sin GEMINI_API_KEY)');
  console.log(`Quiz listo en puerto ${srv.port}\nURL pública: ${publicUrl}`);
}
