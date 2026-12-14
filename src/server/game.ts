import type { AnswerResult, PlayerView, Question } from '../shared/protocol.js';

/** A correct answer earns POINTS_MIN at the deadline, up to POINTS_MAX when given instantly. */
const POINTS_MAX = 200;
const POINTS_MIN = 100;
const NO_ANSWER: AnswerResult = { answered: false, correct: false, points: 0 };

type Player = { nickname: string; score: number; connected: boolean };

export class Game {
  private players = new Map<string, Player>();
  private index = -1;
  private open = false;
  private endsAt = 0;
  /** Outcome per lowercased nickname for the current question. */
  private results = new Map<string, AnswerResult>();

  constructor(
    private questions: Question[],
    private now: () => number = Date.now,
  ) {}

  join(nickname: string): { ok: true; rejoined: boolean } | { ok: false; error: string } {
    const name = nickname.trim();
    if (name.length < 1 || name.length > 16) return { ok: false, error: 'Nombre no válido' };
    const key = name.toLowerCase();
    const existing = this.players.get(key);
    if (existing) {
      if (existing.connected) return { ok: false, error: 'Ese nombre ya está en uso' };
      existing.connected = true;
      return { ok: true, rejoined: true };
    }
    this.players.set(key, { nickname: name, score: 0, connected: true });
    return { ok: true, rejoined: false };
  }

  markDisconnected(nickname: string): void {
    const p = this.players.get(nickname.trim().toLowerCase());
    if (p) p.connected = false;
  }

  remove(nickname: string): boolean {
    const key = nickname.trim().toLowerCase();
    this.results.delete(key);
    return this.players.delete(key);
  }

  start(): Question {
    return this.goTo(0)!;
  }

  next(): Question | null {
    return this.goTo(this.index + 1);
  }

  answer(nickname: string, questionId: string, option: number): boolean {
    const q = this.questions[this.index];
    const key = nickname.trim().toLowerCase();
    const p = this.players.get(key);
    const t = this.now();
    if (!q || !p || !this.open || t > this.endsAt || q.id !== questionId || this.results.has(key)) return false;
    const correct = option === q.correct;
    const points = correct ? this.speedPoints(q, t) : 0;
    p.score += points;
    this.results.set(key, { answered: true, correct, points });
    return true;
  }

  /** When the current question closes, in ms since epoch (same clock as `now`). */
  deadline(): number {
    return this.endsAt;
  }

  resultOf(nickname: string): AnswerResult {
    return this.results.get(nickname.trim().toLowerCase()) ?? NO_ANSWER;
  }

  reveal(): { correct: number; leaderboard: PlayerView[] } {
    this.open = false;
    return { correct: this.questions[this.index]?.correct ?? -1, leaderboard: this.leaderboard() };
  }

  answerCount(): number {
    return this.results.size;
  }

  leaderboard(): PlayerView[] {
    return [...this.players.values()]
      .map(({ nickname, score }) => ({ nickname, score }))
      .sort((a, b) => b.score - a.score);
  }

  private speedPoints(q: Question, t: number): number {
    const total = Math.max(1, q.seconds * 1000);
    const left = Math.min(total, Math.max(0, this.endsAt - t));
    return Math.round(POINTS_MIN + ((POINTS_MAX - POINTS_MIN) * left) / total);
  }

  private goTo(i: number): Question | null {
    this.results = new Map();
    if (i >= this.questions.length) {
      this.index = this.questions.length;
      this.open = false;
      return null;
    }
    this.index = i;
    this.open = true;
    this.endsAt = this.now() + this.questions[i].seconds * 1000;
    return this.questions[i];
  }
}
