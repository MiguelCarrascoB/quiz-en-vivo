export type Question = {
  id: string;
  text: string;
  options: string[];
  correct: number;
  seconds: number;
};

export type PlayerView = { nickname: string; score: number };

/** One player's outcome for the question just revealed. points = gained in that question. */
export type AnswerResult = { answered: boolean; correct: boolean; points: number };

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
  /** endsAt: server time (ms since epoch) when the question closes and is revealed. */
  | { t: 'question'; question: Omit<Question, 'correct'>; index: number; total: number; endsAt: number }
  | { t: 'answers'; count: number }
  /** you: only in the copy sent to each player, never to the host. */
  | { t: 'reveal'; correct: number; leaderboard: PlayerView[]; you?: AnswerResult }
  | { t: 'end'; leaderboard: PlayerView[] }
  | { t: 'kicked' }
  | { t: 'error'; message: string };
