export type Question = {
  id: string;
  text: string;
  options: string[];
  correct: number;
  seconds: number;
};

export type PlayerView = { nickname: string; score: number };

export type ClientMsg =
  | { t: 'host'; roomCode?: string; hostToken?: string }
  | { t: 'join'; roomCode: string; nickname: string; playerToken?: string }
  | { t: 'start' }
  | { t: 'next' }
  | { t: 'answer'; questionId: string; option: number }
  | { t: 'kick'; nickname: string };

export type ServerMsg =
  | { t: 'room'; roomCode: string; joinUrl: string; hostToken: string }
  | { t: 'players'; players: PlayerView[] }
  | { t: 'joined'; nickname: string; score: number; playerToken: string }
  | { t: 'question'; question: Omit<Question, 'correct'>; index: number; total: number }
  | { t: 'answers'; count: number }
  | { t: 'reveal'; correct: number; leaderboard: PlayerView[] }
  | { t: 'end'; leaderboard: PlayerView[] }
  | { t: 'kicked' }
  | { t: 'error'; message: string };
