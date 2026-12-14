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

async function setup(qs: Question[] = questions, heartbeatMs?: number) {
  const srv = await createServer({ port: 0, publicUrl, questions: qs, heartbeatMs });
  cleanup.push(() => srv.close());
  const connect = async (wsOpts: WebSocket.ClientOptions = {}) => {
    const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`, wsOpts);
    await new Promise((res, rej) => (ws.once('open', res), ws.once('error', rej)));
    const c = new Client(ws);
    cleanup.push(() => c.close());
    return c;
  };
  return { srv, connect };
}

const closed = (c: Client) =>
  new Promise<number>((resolve, reject) => {
    if (c.ws.readyState === WebSocket.CLOSED) return reject(new Error('already closed'));
    const timer = setTimeout(() => reject(new Error('timeout waiting for close')), 2000);
    c.ws.once('close', (code) => (clearTimeout(timer), resolve(code)));
  });

async function joinAs(connect: () => Promise<Client>, roomCode: string, nickname: string, playerToken?: string) {
  const p = await connect();
  p.send({ t: 'join', roomCode, nickname, playerToken });
  return p;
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
    expect(await p.expect('joined')).toEqual({ t: 'joined', nickname: 'Ana', score: 0, playerToken: expect.any(String) });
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
    const won = rev.you!.points;
    expect(won).toBeGreaterThan(190);
    expect(rev.you).toEqual({ answered: true, correct: true, points: won });
    expect(rev.leaderboard).toEqual([{ nickname: 'Ana', score: won }]);
    expect(await host.expect('reveal')).not.toHaveProperty('you');
    host.send({ t: 'next' });
    expect((await p.expect('question')).index).toBe(1);
    host.send({ t: 'next' });
    await p.expect('reveal');
    host.send({ t: 'next' });
    expect((await p.expect('end')).leaderboard).toEqual([{ nickname: 'Ana', score: won }]);
  });

  it('question carries endsAt and a resend keeps the same endsAt', async () => {
    const { connect } = await setup();
    const { host, room } = await hostRoom(connect);
    const p = await joinAs(connect, room.roomCode, 'Ana');
    await p.expect('joined');
    const before = Date.now();
    host.send({ t: 'start' });
    const q = await p.expect('question');
    expect(q.endsAt).toBeGreaterThanOrEqual(before + 10_000);
    expect(q.endsAt).toBeLessThanOrEqual(Date.now() + 10_000);
    await new Promise((r) => setTimeout(r, 30));
    const late = await joinAs(connect, room.roomCode, 'Bob');
    await late.expect('joined');
    expect((await late.expect('question')).endsAt).toBe(q.endsAt);
    const host2 = await connect();
    host2.send({ t: 'host', roomCode: room.roomCode, hostToken: room.hostToken });
    expect((await host2.expect('question')).endsAt).toBe(q.endsAt);
  });

  it('closes the question by itself at endsAt and sends each player its result', async () => {
    const quick: Question[] = [{ id: 'q1', text: 'A?', options: ['a', 'b'], correct: 1, seconds: 0.2 }];
    const { connect } = await setup(quick);
    const { host, room } = await hostRoom(connect);
    const ana = await joinAs(connect, room.roomCode, 'Ana');
    await ana.expect('joined');
    const bob = await joinAs(connect, room.roomCode, 'Bob');
    await bob.expect('joined');
    const eva = await joinAs(connect, room.roomCode, 'Eva');
    await eva.expect('joined');
    host.send({ t: 'start' });
    await Promise.all([ana, bob, eva].map((p) => p.expect('question')));
    ana.send({ t: 'answer', questionId: 'q1', option: 1 });
    bob.send({ t: 'answer', questionId: 'q1', option: 0 });
    const hostReveal = await host.expect('reveal');
    expect(hostReveal).not.toHaveProperty('you');
    expect((await ana.expect('reveal')).you).toMatchObject({ answered: true, correct: true });
    expect((await bob.expect('reveal')).you).toEqual({ answered: true, correct: false, points: 0 });
    expect((await eva.expect('reveal')).you).toEqual({ answered: false, correct: false, points: 0 });
  });

  it('an answer after endsAt does not count', async () => {
    const quick: Question[] = [{ id: 'q1', text: 'A?', options: ['a', 'b'], correct: 1, seconds: 0.1 }];
    const { connect } = await setup(quick);
    const { host, room } = await hostRoom(connect);
    const p = await joinAs(connect, room.roomCode, 'Ana');
    await p.expect('joined');
    host.send({ t: 'start' });
    await p.expect('question');
    await p.expect('reveal');
    p.send({ t: 'answer', questionId: 'q1', option: 1 });
    expect(await host.silence('answers')).toBe(true);
  });

  it('a manual reveal cancels the automatic one', async () => {
    const quick: Question[] = [
      { id: 'q1', text: 'A?', options: ['a', 'b'], correct: 1, seconds: 0.3 },
      { id: 'q2', text: 'B?', options: ['a', 'b'], correct: 0, seconds: 10 },
    ];
    const { connect } = await setup(quick);
    const { host, room } = await hostRoom(connect);
    const p = await joinAs(connect, room.roomCode, 'Ana');
    await p.expect('joined');
    host.send({ t: 'start' });
    await p.expect('question');
    host.send({ t: 'next' });
    await p.expect('reveal');
    host.send({ t: 'next' });
    expect((await p.expect('question')).index).toBe(1);
    expect(await p.silence('reveal', 450)).toBe(true);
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

  it('heartbeat terminates a socket that stops answering pings and frees its name', async () => {
    const { connect } = await setup(questions, 40);
    const { room } = await hostRoom(connect);
    const healthy = await joinAs(connect, room.roomCode, 'Bea');
    await healthy.expect('joined');
    const silent = await connect({ autoPong: false });
    silent.send({ t: 'join', roomCode: room.roomCode, nickname: 'Ana' });
    await silent.expect('joined');
    const code = await closed(silent);
    expect(code).toBe(1006);
    const again = await joinAs(connect, room.roomCode, 'ana');
    expect((await again.expect('joined')).nickname).toBe('Ana');
    expect(healthy.ws.readyState).toBe(WebSocket.OPEN);
  });

  it('rejoin with the same playerToken takes over the connected socket', async () => {
    const { connect } = await setup();
    const { host, room } = await hostRoom(connect);
    const p1 = await joinAs(connect, room.roomCode, 'Ana');
    const first = await p1.expect('joined');
    host.send({ t: 'start' });
    await p1.expect('question');
    p1.send({ t: 'answer', questionId: 'q1', option: 1 });
    await host.expect('answers');
    host.send({ t: 'next' });
    const { you } = await p1.expect('reveal');
    const wasClosed = closed(p1);
    const p2 = await joinAs(connect, room.roomCode, 'Ana', first.playerToken);
    const second = await p2.expect('joined');
    expect(second).toEqual({ t: 'joined', nickname: 'Ana', score: you!.points, playerToken: first.playerToken });
    expect(await wasClosed).toBe(4001);
    host.send({ t: 'next' });
    await p2.expect('question');
    p2.send({ t: 'answer', questionId: 'q2', option: 0 });
    expect((await host.expect('answers')).count).toBe(1);
  });

  it('rejoin with a connected name and a different token is rejected', async () => {
    const { connect } = await setup();
    const { room } = await hostRoom(connect);
    const p1 = await joinAs(connect, room.roomCode, 'Ana');
    await p1.expect('joined');
    for (const token of [undefined, 'otro-navegador']) {
      const p2 = await joinAs(connect, room.roomCode, 'ANA', token);
      expect((await p2.expect('error')).message).toBe('Ese nombre ya está en uso');
    }
    expect(p1.ws.readyState).toBe(WebSocket.OPEN);
  });

  it('host kicks a player: removed, notified, closed and the name is banned', async () => {
    const { connect } = await setup();
    const { host, room } = await hostRoom(connect);
    const ana = await joinAs(connect, room.roomCode, 'Ana');
    const { playerToken } = await ana.expect('joined');
    const bob = await joinAs(connect, room.roomCode, 'Bob');
    await bob.expect('joined');
    await host.expect('players');
    await host.expect('players');
    // a player cannot kick
    bob.send({ t: 'kick', nickname: 'Ana' });
    expect(await host.silence('players')).toBe(true);
    const wasClosed = closed(ana);
    host.send({ t: 'kick', nickname: 'ana' });
    await ana.expect('kicked');
    expect(await wasClosed).toBe(4002);
    expect((await host.expect('players')).players).toEqual([{ nickname: 'Bob', score: 0 }]);
    for (const [nick, token] of [['Ana', playerToken], [' aNa ', undefined]] as const) {
      const back = await joinAs(connect, room.roomCode, nick, token);
      expect((await back.expect('error')).message).toBe('Has sido expulsado de esta sala');
    }
    expect(bob.ws.readyState).toBe(WebSocket.OPEN);
  });

  it('a host socket replaced by a reattach loses host rights', async () => {
    const { connect } = await setup();
    const { host, room } = await hostRoom(connect);
    const p = await joinAs(connect, room.roomCode, 'Ana');
    await p.expect('joined');
    const host2 = await connect();
    host2.send({ t: 'host', roomCode: room.roomCode, hostToken: room.hostToken });
    await host2.expect('room');
    host.send({ t: 'kick', nickname: 'Ana' });
    host.send({ t: 'start' });
    expect(await p.silence('question')).toBe(true);
    expect(await p.silence('kicked', 0)).toBe(true);
    host2.send({ t: 'start' });
    await p.expect('question');
  });

  it('rejects a nickname the filter refuses and lets the player try another', async () => {
    const srv = await createServer({ port: 0, publicUrl, questions, checkNickname: async (n) => n !== 'Malo' });
    cleanup.push(() => srv.close());
    const connect = async () => {
      const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`);
      await new Promise((res, rej) => (ws.once('open', res), ws.once('error', rej)));
      const c = new Client(ws);
      cleanup.push(() => c.close());
      return c;
    };
    const { host, room } = await hostRoom(connect);
    const p = await connect();
    p.send({ t: 'join', roomCode: room.roomCode, nickname: 'Malo' });
    expect(await p.expect('error')).toEqual({ t: 'error', message: 'Ese apodo no está permitido. Elige otro.' });
    expect(await host.silence('players')).toBe(true);
    p.send({ t: 'join', roomCode: room.roomCode, nickname: 'Bueno' });
    expect((await p.expect('joined')).nickname).toBe('Bueno');
  });

  it('a phone that leaves while its nickname is being checked leaves no ghost player', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const srv = await createServer({ port: 0, publicUrl, questions, checkNickname: async () => (await gate, true) });
    cleanup.push(() => srv.close());
    const connect = async () => {
      const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`);
      await new Promise((res, rej) => (ws.once('open', res), ws.once('error', rej)));
      const c = new Client(ws);
      cleanup.push(() => c.close());
      return c;
    };
    const { host, room } = await hostRoom(connect);
    const p = await connect();
    p.send({ t: 'join', roomCode: room.roomCode, nickname: 'Ana' });
    await new Promise((r) => setTimeout(r, 50));
    p.close();
    await new Promise((r) => setTimeout(r, 50));
    release();
    expect(await host.silence('players', 200)).toBe(true);
    const again = await connect();
    again.send({ t: 'join', roomCode: room.roomCode, nickname: 'Ana' });
    expect((await again.expect('joined')).nickname).toBe('Ana');
  });

  it('rejects messages larger than 4 KiB', async () => {
    const { connect } = await setup();
    const c = await connect();
    const wasClosed = closed(c);
    c.send(JSON.stringify({ t: 'join', roomCode: '0000', nickname: 'x'.repeat(5000) }));
    expect(await wasClosed).toBe(1009);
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
