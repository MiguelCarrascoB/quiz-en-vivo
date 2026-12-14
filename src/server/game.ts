import type { PlayerView, Question } from '../shared/protocol.js';

const POINTS_CORRECT = 100;

type Player = { nickname: string; score: number; connected: boolean };

export class Game {
  private players = new Map<string, Player>();
  private index = -1;
  private open = false;
  private answered = new Set<string>();

  constructor(private questions: Question[]) {}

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
    this.answered.delete(key);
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
    if (!q || !p || !this.open || q.id !== questionId || this.answered.has(key)) return false;
    this.answered.add(key);
    if (option === q.correct) p.score += POINTS_CORRECT;
    return true;
  }

  reveal(): { correct: number; leaderboard: PlayerView[] } {
    this.open = false;
    return { correct: this.questions[this.index]?.correct ?? -1, leaderboard: this.leaderboard() };
  }

  answerCount(): number {
    return this.answered.size;
  }

  leaderboard(): PlayerView[] {
    return [...this.players.values()]
      .map(({ nickname, score }) => ({ nickname, score }))
      .sort((a, b) => b.score - a.score);
  }

  private goTo(i: number): Question | null {
    this.answered = new Set();
    if (i >= this.questions.length) {
      this.index = this.questions.length;
      this.open = false;
      return null;
    }
    this.index = i;
    this.open = true;
    return this.questions[i];
  }
}
