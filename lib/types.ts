import type { DrawMode, Mode } from "./bingo";

export type Phase = "lobby" | "countdown" | "playing" | "paused" | "finished";

/** As três telas: quem comanda, o telão que todos olham e a cartela de cada um. */
export type Role = "admin" | "display" | "player";

export type PlayerView = {
  id: string;
  name: string;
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
  /** Sorteio no clique: a bola só sai quando quem comanda aperta. */
  manual: boolean;
  exhausted: boolean;
  winner: WinnerView | null;
};

/** Uma rodada que já teve ganhador. */
export type WinRecord = {
  round: number;
  name: string;
  balls: number;
  mode: Mode;
  prize: string;
};

export type RoomView = {
  code: string;
  role: Role;
  phase: Phase;
  round: number;
  mode: Mode;
  draw: DrawMode;
  intervalMs: number;
  /** Prêmio da rodada, texto livre de quem comanda. Pode estar vazio. */
  prize: string;
  /** Relógio do servidor no momento da resposta (ms). */
  now: number;
  /**
   * Sobe a cada mudança gravada na sala. Uma resposta com número menor do que
   * a tela já viu é uma resposta atrasada e deve ser ignorada.
   */
  version: number;
  /** Só existe na tela do jogador. */
  you: {
    id: string;
    name: string;
    playing: boolean;
    card: number[];
  } | null;
  players: PlayerView[];
  game: GameView | null;
  history: WinRecord[];
};

/** Quem comanda também usa este formato, com o nome vazio. */
export type Session = { playerId: string; token: string; name: string };

export type Action =
  // de quem comanda
  | { type: "settings"; mode: Mode; draw: DrawMode; intervalMs: number; prize: string }
  | { type: "start" }
  | { type: "draw" }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "restart" }
  | { type: "kick"; targetId: string }
  | { type: "close" }
  // de quem joga
  | { type: "bingo" }
  | { type: "leave" };

export type ActionResult = {
  view: RoomView | null;
  /** Só na ação "bingo": se o servidor aceitou a batida. */
  bingo?: { ok: boolean; missing: number };
};

export type ApiErrorBody = { error: string; code: string; detail?: string };
