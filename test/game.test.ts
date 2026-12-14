import { describe, it, expect } from 'vitest';
import { Game } from '../src/server/game.js';
import type { Question } from '../src/shared/protocol.js';

const qs: Question[] = [
  { id: 'q1', text: 'a', options: ['x', 'y', 'z', 'w'], correct: 1, seconds: 20 },
  { id: 'q2', text: 'b', options: ['x', 'y', 'z', 'w'], correct: 2, seconds: 20 },
];
const score = (g: Game, n: string) => g.leaderboard().find((p) => p.nickname === n)?.score;
/** Game with a manual clock: set clock.t to move time (ms). */
function clocked() {
  const clock = { t: 1_000_000 };
  return { g: new Game(qs, () => clock.t), clock };
}

describe('Game', () => {
  it('join adds player', () => {
    const g = new Game(qs);
    expect(g.join('Ana')).toEqual({ ok: true, rejoined: false });
    expect(g.leaderboard()).toEqual([{ nickname: 'Ana', score: 0 }]);
  });
  it('duplicate nickname while connected is rejected', () => {
    const g = new Game(qs);
    g.join('Ana');
    const r = g.join(' ana ');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('ya está en uso');
  });
  it('invalid nickname is rejected', () => {
    const g = new Game(qs);
    const r = g.join('x'.repeat(17));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('Nombre no válido');
    expect(g.join('   ').ok).toBe(false);
  });
  it('rejoin after disconnect keeps score', () => {
    const { g } = clocked();
    g.join('Ana');
    g.start();
    g.answer('Ana', 'q1', 1);
    g.markDisconnected('Ana');
    expect(g.join('Ana')).toEqual({ ok: true, rejoined: true });
    expect(score(g, 'Ana')).toBe(200);
    expect(g.leaderboard()).toHaveLength(1);
  });
  it('instant correct answer gives 200, wrong gives 0', () => {
    const { g } = clocked();
    g.join('Ana');
    g.join('Bob');
    g.start();
    expect(g.answer('Ana', 'q1', 1)).toBe(true);
    expect(g.answer('Bob', 'q1', 0)).toBe(true);
    expect(score(g, 'Ana')).toBe(200);
    expect(score(g, 'Bob')).toBe(0);
    expect(g.answerCount()).toBe(2);
  });
  it('deadline is start time plus the question seconds', () => {
    const { g, clock } = clocked();
    g.start();
    expect(g.deadline()).toBe(clock.t + 20_000);
    clock.t += 5_000;
    g.reveal();
    g.next();
    expect(g.deadline()).toBe(clock.t + 20_000);
  });
  it('correct answer points drop linearly from 200 to 100 at the deadline', () => {
    const { g, clock } = clocked();
    for (const n of ['Ana', 'Bob', 'Eva']) g.join(n);
    const t0 = clock.t;
    g.start();
    clock.t = t0 + 10_000;
    g.answer('Ana', 'q1', 1);
    clock.t = t0 + 15_001;
    g.answer('Bob', 'q1', 1);
    clock.t = t0 + 20_000;
    g.answer('Eva', 'q1', 1);
    expect(score(g, 'Ana')).toBe(150);
    expect(score(g, 'Bob')).toBe(125);
    expect(score(g, 'Eva')).toBe(100);
  });
  it('wrong answer gives 0 however fast', () => {
    const { g } = clocked();
    g.join('Ana');
    g.start();
    g.answer('Ana', 'q1', 3);
    expect(score(g, 'Ana')).toBe(0);
  });
  it('answer after the deadline is ignored', () => {
    const { g, clock } = clocked();
    g.join('Ana');
    g.start();
    clock.t += 20_001;
    expect(g.answer('Ana', 'q1', 1)).toBe(false);
    expect(g.answerCount()).toBe(0);
    expect(score(g, 'Ana')).toBe(0);
  });
  it('resultOf reports each player outcome for the current question', () => {
    const { g, clock } = clocked();
    for (const n of ['Ana', 'Bob', 'Eva']) g.join(n);
    g.start();
    clock.t += 10_000;
    g.answer('Ana', 'q1', 1);
    g.answer('Bob', 'q1', 0);
    g.reveal();
    expect(g.resultOf('ana')).toEqual({ answered: true, correct: true, points: 150 });
    expect(g.resultOf('Bob')).toEqual({ answered: true, correct: false, points: 0 });
    expect(g.resultOf('Eva')).toEqual({ answered: false, correct: false, points: 0 });
    g.next();
    expect(g.resultOf('Ana')).toEqual({ answered: false, correct: false, points: 0 });
  });
  it('second answer to same question is ignored', () => {
    const g = new Game(qs);
    g.join('Ana');
    g.start();
    g.answer('Ana', 'q1', 0);
    expect(g.answer('Ana', 'q1', 1)).toBe(false);
    expect(score(g, 'Ana')).toBe(0);
  });
  it('answer after reveal is ignored', () => {
    const g = new Game(qs);
    g.join('Ana');
    g.start();
    expect(g.reveal().correct).toBe(1);
    expect(g.answer('Ana', 'q1', 1)).toBe(false);
    expect(score(g, 'Ana')).toBe(0);
  });
  it('answer with wrong questionId is ignored', () => {
    const g = new Game(qs);
    g.join('Ana');
    g.start();
    expect(g.answer('Ana', 'q2', 2)).toBe(false);
    expect(score(g, 'Ana')).toBe(0);
  });
  it('next advances, reopens answers, and returns null after last question', () => {
    const g = new Game(qs);
    g.join('Ana');
    expect(g.start().id).toBe('q1');
    g.reveal();
    expect(g.next()?.id).toBe('q2');
    expect(g.answerCount()).toBe(0);
    expect(g.answer('Ana', 'q2', 2)).toBe(true);
    g.reveal();
    expect(g.next()).toBeNull();
    expect(g.answer('Ana', 'q2', 2)).toBe(false);
  });
  it('leaderboard is sorted by score desc', () => {
    const g = new Game(qs);
    g.join('Ana');
    g.join('Bob');
    g.start();
    g.answer('Bob', 'q1', 1);
    expect(g.leaderboard().map((p) => p.nickname)).toEqual(['Bob', 'Ana']);
  });
});
