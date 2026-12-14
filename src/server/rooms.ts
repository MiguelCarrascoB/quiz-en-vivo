import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import type { ClientMsg, Question, ServerMsg } from '../shared/protocol.js';
import { Game } from './game.js';

const CODE_LENGTH = 4;

export class Room {
  readonly game: Game;
  readonly hostToken = randomUUID();
  host: WebSocket | null = null;
  readonly players = new Map<WebSocket, string>();
  private current: Question | null = null;
  private index = -1;
  private revealed = false;
  private ended = false;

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

  join(ws: WebSocket, nickname: string): void {
    const res = this.game.join(nickname);
    if (!res.ok) return send(ws, { t: 'error', message: res.error });
    const name = nickname.trim();
    this.players.set(ws, name);
    const me = this.game.leaderboard().find((p) => p.nickname.toLowerCase() === name.toLowerCase());
    send(ws, { t: 'joined', nickname: me?.nickname ?? name, score: me?.score ?? 0 });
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

  private present(q: Question): void {
    this.current = q;
    this.index += 1;
    this.revealed = false;
    this.broadcast(this.questionMsg(q));
  }

  private reveal(): void {
    this.revealed = true;
    this.broadcast({ t: 'reveal', ...this.game.reveal() });
  }

  private questionMsg(q: Question): ServerMsg {
    const { correct: _correct, ...question } = q;
    return { t: 'question', question, index: this.index, total: this.questions.length };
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
}

export function send(ws: WebSocket, msg: ServerMsg): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}
