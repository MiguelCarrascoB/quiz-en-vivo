import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import type { ClientMsg, Question, ServerMsg } from '../shared/protocol.js';
import { Game } from './game.js';

const CODE_LENGTH = 4;
/** Close code for a player socket replaced by the same browser (same playerToken). */
export const CLOSE_REPLACED = 4001;
/** Close code for a player socket expelled by the host. */
export const CLOSE_KICKED = 4002;

export class Room {
  readonly game: Game;
  readonly hostToken = randomUUID();
  host: WebSocket | null = null;
  readonly players = new Map<WebSocket, string>();
  private current: Question | null = null;
  private index = -1;
  private revealed = false;
  private ended = false;
  /** playerToken per lowercased nickname: proves a rejoin comes from the same browser. */
  private tokens = new Map<string, string>();
  /** Lowercased nicknames expelled by the host. */
  private banned = new Set<string>();
  /** Reveals the current question at its deadline unless the host reveals it first. */
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    readonly code: string,
    private questions: Question[],
    private joinUrl: string,
  ) {
    this.game = new Game(questions);
  }

  attachHost(ws: WebSocket): void {
    this.host = ws;
    send(ws, { t: 'room', roomCode: this.code, joinUrl: this.joinUrl, hostToken: this.hostToken });
    send(ws, { t: 'players', players: this.game.leaderboard() });
    if (this.current && !this.revealed) {
      send(ws, this.questionMsg(this.current));
      send(ws, { t: 'answers', count: this.game.answerCount() });
    }
  }

  detachHost(ws: WebSocket): void {
    if (this.host === ws) this.host = null;
  }

  join(ws: WebSocket, nickname: string, playerToken?: string): void {
    const name = nickname.trim();
    const key = name.toLowerCase();
    if (this.banned.has(key)) return send(ws, { t: 'error', message: 'Has sido expulsado de esta sala' });
    const known = this.tokens.get(key);
    const old = this.socketOf(key);
    // Same browser (same token) while the old socket is still connected: take it over.
    if (old && playerToken !== undefined && playerToken === known) {
      this.players.delete(old);
      this.game.markDisconnected(name);
      old.close(CLOSE_REPLACED, 'replaced');
    }
    const res = this.game.join(nickname);
    if (!res.ok) return send(ws, { t: 'error', message: res.error });
    let token = known;
    if (!token || playerToken !== token) {
      token = randomUUID();
      this.tokens.set(key, token);
    }
    this.players.set(ws, name);
    const me = this.game.leaderboard().find((p) => p.nickname.toLowerCase() === key);
    send(ws, { t: 'joined', nickname: me?.nickname ?? name, score: me?.score ?? 0, playerToken: token });
    if (this.current && !this.revealed) send(ws, this.questionMsg(this.current));
    this.sendPlayersToHost();
  }

  leave(ws: WebSocket): void {
    const name = this.players.get(ws);
    if (name === undefined) return;
    this.players.delete(ws);
    this.game.markDisconnected(name);
    this.sendPlayersToHost();
  }

  kick(nickname: string): void {
    const key = nickname.trim().toLowerCase();
    if (!this.game.remove(key)) return;
    this.banned.add(key);
    this.tokens.delete(key);
    const ws = this.socketOf(key);
    if (ws) {
      this.players.delete(ws);
      send(ws, { t: 'kicked' });
      ws.close(CLOSE_KICKED, 'kicked');
    }
    this.sendPlayersToHost();
    if (this.current && !this.revealed) this.toHost({ t: 'answers', count: this.game.answerCount() });
  }

  start(): void {
    if (this.questions.length === 0) return this.toHost({ t: 'error', message: 'No hay preguntas' });
    if (this.current || this.ended) return;
    this.present(this.game.start());
  }

  next(): void {
    if (!this.current || this.ended) return;
    if (!this.revealed) return this.reveal();
    const q = this.game.next();
    if (q) return this.present(q);
    this.ended = true;
    this.current = null;
    this.broadcast({ t: 'end', leaderboard: this.game.leaderboard() });
  }

  answer(ws: WebSocket, msg: Extract<ClientMsg, { t: 'answer' }>): void {
    const nickname = this.players.get(ws);
    const q = this.current;
    if (nickname === undefined || !q || this.revealed) return;
    if (!Number.isInteger(msg.option) || msg.option < 0 || msg.option >= q.options.length) return;
    if (this.game.answer(nickname, msg.questionId, msg.option)) {
      this.toHost({ t: 'answers', count: this.game.answerCount() });
    }
  }

  private socketOf(key: string): WebSocket | undefined {
    for (const [ws, name] of this.players) if (name.toLowerCase() === key) return ws;
    return undefined;
  }

  /** Stops the pending deadline timer (server shutdown). */
  dispose(): void {
    clearTimeout(this.timer);
  }

  private present(q: Question): void {
    this.current = q;
    this.index += 1;
    this.revealed = false;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.reveal(), Math.max(0, this.game.deadline() - Date.now()));
    this.broadcast(this.questionMsg(q));
  }

  private reveal(): void {
    if (this.revealed) return;
    clearTimeout(this.timer);
    this.revealed = true;
    const msg = { t: 'reveal' as const, ...this.game.reveal() };
    this.toHost(msg);
    for (const [ws, name] of this.players) send(ws, { ...msg, you: this.game.resultOf(name) });
  }

  private questionMsg(q: Question): ServerMsg {
    const { correct: _correct, ...question } = q;
    return { t: 'question', question, index: this.index, total: this.questions.length, endsAt: this.game.deadline() };
  }

  private sendPlayersToHost(): void {
    this.toHost({ t: 'players', players: this.game.leaderboard() });
  }

  private toHost(msg: ServerMsg): void {
    if (this.host) send(this.host, msg);
  }

  private broadcast(msg: ServerMsg): void {
    this.toHost(msg);
    for (const ws of this.players.keys()) send(ws, msg);
  }
}

export class Rooms {
  private rooms = new Map<string, Room>();

  constructor(
    private questions: Question[],
    private publicUrl: string,
  ) {}

  create(): Room {
    let code: string;
    do {
      code = String(Math.floor(Math.random() * 10 ** CODE_LENGTH)).padStart(CODE_LENGTH, '0');
    } while (this.rooms.has(code));
    const room = new Room(code, this.questions, `${this.publicUrl}/play?room=${code}`);
    this.rooms.set(code, room);
    return room;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  dispose(): void {
    for (const room of this.rooms.values()) room.dispose();
  }
}

export function send(ws: WebSocket, msg: ServerMsg): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}
