import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createServer } from '../src/server/index.js';
import type { ClientMsg, Question, ServerMsg } from '../src/shared/protocol.js';

const questions: Question[] = [
  { id: 'q1', text: 'A?', options: ['a', 'b'], correct: 1, seconds: 10 },
  { id: 'q2', text: 'B?', options: ['a', 'b', 'c'], correct: 0, seconds: 10 },
];
const publicUrl = 'https://quiz.example.org';

class Client {
  private queue: ServerMsg[] = [];
  private waiters: { t: string; resolve: (m: any) => void }[] = [];
  constructor(public ws: WebSocket) {
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as ServerMsg;
      const i = this.waiters.findIndex((w) => w.t === msg.t);
      if (i >= 0) this.waiters.splice(i, 1)[0].resolve(msg);
      else this.queue.push(msg);
    });
  }
  send(msg: ClientMsg | string) {
    this.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
  expect<T extends ServerMsg['t']>(t: T): Promise<Extract<ServerMsg, { t: T }>> {
    const i = this.queue.findIndex((m) => m.t === t);
    if (i >= 0) return Promise.resolve(this.queue.splice(i, 1)[0] as any);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout waiting for ' + t)), 2000);
      this.waiters.push({ t, resolve: (m) => (clearTimeout(timer), resolve(m)) });
    });
  }
  async silence(t: string, ms = 150) {
    await new Promise((r) => setTimeout(r, ms));
    return !this.queue.some((m) => m.t === t);
  }
  close() {
    this.ws.close();
  }
}

let cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanup.reverse()) await c();
  cleanup = [];
});

async function setup(qs: Question[] = questions) {
  const srv = await createServer({ port: 0, publicUrl, questions: qs });
  cleanup.push(() => srv.close());
  const connect = async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`);
    await new Promise((res, rej) => (ws.once('open', res), ws.once('error', rej)));
    const c = new Client(ws);
    cleanup.push(() => c.close());
    return c;
  };
  return { srv, connect };
}

async function hostRoom(connect: () => Promise<Client>) {
  const host = await connect();
  host.send({ t: 'host' });
  const room = await host.expect('room');
  expect((await host.expect('players')).players).toEqual([]);
  return { host, room };
}

describe('server', () => {
  it('host creates room and receives code + joinUrl', async () => {
    const { connect } = await setup();
    const { room } = await hostRoom(connect);
    expect(room.roomCode).toMatch(/^\d{4}$/);
    expect(room.joinUrl).toBe(`${publicUrl}/play?room=${room.roomCode}`);
  });

  it('player joins, host receives players list', async () => {
    const { connect } = await setup();
    const { host, room } = await hostRoom(connect);
    const p = await connect();
    p.send({ t: 'join', roomCode: room.roomCode, nickname: 'Ana' });
    expect(await p.expect('joined')).toEqual({ t: 'joined', nickname: 'Ana', score: 0 });
    expect((await host.expect('players')).players).toEqual([{ nickname: 'Ana', score: 0 }]);
  });

  it('join unknown room returns error, server keeps running', async () => {
    const { connect } = await setup();
    const p = await connect();
    p.send({ t: 'join', roomCode: '0000', nickname: 'Ana' });
    expect((await p.expect('error')).t).toBe('error');
    const { room } = await hostRoom(connect);
    expect(room.roomCode).toMatch(/^\d{4}$/);
  });

  it('malformed input never crashes the server', async () => {
    const { connect } = await setup();
    const bad = await connect();
    for (const s of ['{not json', 'null', '42', '"x"', '[]', '{"t":"join"}', '{"t":"join","roomCode":5,"nickname":{}}', '{"t":"answer"}', '{"t":"zzz"}'])
      bad.send(s);
    await new Promise((r) => setTimeout(r, 150));
    const { room } = await hostRoom(connect);
    expect(room.roomCode).toMatch(/^\d{4}$/);
  });

  it('host reconnect with roomCode reattaches', async () => {
    const { connect } = await setup();
    const { host, room } = await hostRoom(connect);
    const p = await connect();
    p.send({ t: 'join', roomCode: room.roomCode, nickname: 'Ana' });
    await p.expect('joined');
    host.close();
    await new Promise((r) => setTimeout(r, 100));
    const host2 = await connect();
    host2.send({ t: 'host', roomCode: room.roomCode, hostToken: room.hostToken });
    expect((await host2.expect('room')).roomCode).toBe(room.roomCode);
    expect((await host2.expect('players')).players).toEqual([{ nickname: 'Ana', score: 0 }]);
  });

  it('host reattach with wrong token is rejected and original host keeps control', async () => {
    const { connect } = await setup();
    const { host, room } = await hostRoom(connect);
    const p = await connect();
    p.send({ t: 'join', roomCode: room.roomCode, nickname: 'Ana' });
    await p.expect('joined');
    await host.expect('players');
    for (const hostToken of [undefined, 'nope']) {
      const evil = await connect();
      evil.send({ t: 'host', roomCode: room.roomCode, hostToken });
      expect((await evil.expect('error')).message).toBe('No autorizado');
      evil.send({ t: 'start' });
      expect(await p.silence('question')).toBe(true);
    }
    host.send({ t: 'start' });
    await p.expect('question');
  });

  it('full round', async () => {
    const { connect } = await setup();
    const { host, room } = await hostRoom(connect);
    const p = await connect();
    p.send({ t: 'join', roomCode: room.roomCode, nickname: 'Ana' });
    await p.expect('joined');
    host.send({ t: 'start' });
    const q = await p.expect('question');
    expect(q.question).not.toHaveProperty('correct');
    expect(q.index).toBe(0);
    expect(q.total).toBe(2);
    await host.expect('question');
    p.send({ t: 'answer', questionId: 'q1', option: 1 });
    expect((await host.expect('answers')).count).toBe(1);
    host.send({ t: 'next' });
    const rev = await p.expect('reveal');
    expect(rev.correct).toBe(1);
    expect(rev.leaderboard).toEqual([{ nickname: 'Ana', score: 100 }]);
    await host.expect('reveal');
    host.send({ t: 'next' });
    expect((await p.expect('question')).index).toBe(1);
    host.send({ t: 'next' });
    await p.expect('reveal');
    host.send({ t: 'next' });
    expect((await p.expect('end')).leaderboard).toEqual([{ nickname: 'Ana', score: 100 }]);
  });

  it('ignores out-of-range or non-integer answer options', async () => {
    const { connect } = await setup();
    const { host, room } = await hostRoom(connect);
    const p = await connect();
    p.send({ t: 'join', roomCode: room.roomCode, nickname: 'Ana' });
    await p.expect('joined');
    host.send({ t: 'start' });
    await p.expect('question');
    for (const option of [-1, 2, 0.5, '1', null]) p.send({ t: 'answer', questionId: 'q1', option } as any);
    expect(await host.silence('answers')).toBe(true);
    p.send({ t: 'answer', questionId: 'q1', option: 1 });
    expect((await host.expect('answers')).count).toBe(1);
  });

  it('refuses to start a game with zero questions', async () => {
    const { connect } = await setup([]);
    const { host } = await hostRoom(connect);
    host.send({ t: 'start' });
    expect((await host.expect('error')).t).toBe('error');
  });

  it('40 players can join one room', async () => {
    const { connect } = await setup();
    const { host, room } = await hostRoom(connect);
    const players = await Promise.all(Array.from({ length: 40 }, () => connect()));
    players.forEach((p, i) => p.send({ t: 'join', roomCode: room.roomCode, nickname: 'P' + i }));
    await Promise.all(players.map((p) => p.expect('joined')));
    host.send({ t: 'start' });
    await Promise.all(players.map((p) => p.expect('question')));
  });

  it('GET /qr.svg?room=1234 returns an svg', async () => {
    const { srv } = await setup();
    const res = await fetch(`http://127.0.0.1:${srv.port}/qr.svg?room=1234`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('image/svg+xml');
    expect(await res.text()).toContain('<svg');
  });

  it('qr.svg rejects invalid room codes with 400', async () => {
    const { srv } = await setup();
    for (const r of ['', 'abc', '12345'])
      expect((await fetch(`http://127.0.0.1:${srv.port}/qr.svg?room=${r}`)).status).toBe(400);
  });

  it('static routes do not escape public/', async () => {
    const { srv } = await setup();
    const res = await fetch(`http://127.0.0.1:${srv.port}/..%2fpackage.json`);
    expect(res.status).toBe(404);
  });
});
