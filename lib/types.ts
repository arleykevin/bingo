import type { Mode } from "./bingo";

export type Phase = "lobby" | "countdown" | "playing" | "paused" | "finished";

export type PlayerView = {
  id: string;
  name: string;
  host: boolean;
  online: boolean;
  /** Está com cartela valendo na rodada em andamento. */
  playing: boolean;
  /** Quantos números faltam, segundo as marcações do próprio jogador. */
  left: number | null;
};

export type WinnerView = {
  id: string;
  name: string;
  card: number[];
  balls: number;
};

export type GameView = {
  startedAt: number;
  drawn: number[];
  nextAt: number | null;
  exhausted: boolean;
  winner: WinnerView | null;
};

export type RoomView = {
  code: string;
  phase: Phase;
  round: number;
  mode: Mode;
  intervalMs: number;
  /** Relógio do servidor no momento da resposta (ms). */
  now: number;
  you: {
    id: string;
    name: string;
    host: boolean;
    playing: boolean;
    card: number[];
  };
  players: PlayerView[];
  game: GameView | null;
};

export type Session = { playerId: string; token: string; name: string };

export type Action =
  | { type: "start" }
  | { type: "settings"; mode: Mode; intervalMs: number }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "bingo" }
  | { type: "restart" }
  | { type: "leave" }
  | { type: "kick"; targetId: string };

export type ActionResult = {
  view: RoomView | null;
  /** Só na ação "bingo": se o servidor aceitou a batida. */
  bingo?: { ok: boolean; missing: number };
};

export type ApiErrorBody = { error: string; code: string };
