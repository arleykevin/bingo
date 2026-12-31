// Regras do bingo de 75 bolas. Sem dependências: roda no servidor e no navegador.

export const LETTERS = ["B", "I", "N", "G", "O"] as const;
export const TOTAL_BALLS = 75;
export const FREE = 0;
export const CENTER = 12;

export type Mode = "full" | "line";
export const MODES: readonly Mode[] = ["full", "line"];
export const SPEEDS: readonly number[] = [3000, 5000, 8000];

/** Como as bolas saem: sozinhas no ritmo escolhido, ou uma a cada clique de quem comanda. */
export type DrawMode = "auto" | "manual";
export const DRAW_MODES: readonly DrawMode[] = ["auto", "manual"];

export type RandomInt = (maxExclusive: number) => number;

export function letterOf(n: number): string {
  return LETTERS[Math.floor((n - 1) / 15)] ?? "";
}

export function shuffle<T>(items: T[], randomInt: RandomInt): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/**
 * Cartela 5x5 em ordem de linha (índice = linha * 5 + coluna).
 * Cada coluna sorteia da sua faixa de 15 números e fica em ordem crescente,
 * para o jogador achar o número rápido. A casa do meio é livre.
 */
export function makeCard(randomInt: RandomInt): number[] {
  const card = new Array<number>(25).fill(FREE);
  for (let col = 0; col < 5; col++) {
    const pool = Array.from({ length: 15 }, (_, i) => col * 15 + i + 1);
    const rows = col === 2 ? [0, 1, 3, 4] : [0, 1, 2, 3, 4];
    const picked = shuffle(pool, randomInt)
      .slice(0, rows.length)
      .sort((a, b) => a - b);
    rows.forEach((row, i) => {
      card[row * 5 + col] = picked[i];
    });
  }
  return card;
}

const LINES: number[][] = [
  ...[0, 1, 2, 3, 4].map((r) => [0, 1, 2, 3, 4].map((c) => r * 5 + c)),
  ...[0, 1, 2, 3, 4].map((c) => [0, 1, 2, 3, 4].map((r) => r * 5 + c)),
  [0, 6, 12, 18, 24],
  [4, 8, 12, 16, 20],
];

/** Quantos números ainda faltam para a cartela bater no modo dado. */
export function missing(
  card: number[],
  has: (n: number) => boolean,
  mode: Mode,
): number {
  const open = (i: number) => (card[i] !== FREE && !has(card[i]) ? 1 : 0);
  if (mode === "full") {
    return card.reduce((sum, _, i) => sum + open(i), 0);
  }
  return Math.min(
    ...LINES.map((line) => line.reduce((sum, i) => sum + open(i), 0)),
  );
}

export type Clock = {
  /** Momento da primeira bola (ms). */
  startedAt: number;
  intervalMs: number;
  pausedAt: number | null;
  /** Preenchido quando alguém bate: congela o sorteio. */
  ballsAtEnd: number | null;
  /** Sorteio no clique: quantas bolas já foram tiradas. `null` = automático. */
  manualCount: number | null;
};

/**
 * O sorteio automático não usa temporizador: a quantidade de bolas já
 * sorteadas sai do relógio. Assim qualquer servidor responde a mesma coisa no
 * mesmo instante. No sorteio no clique, a conta é o número de cliques.
 */
export function drawnCount(clock: Clock, now: number): number {
  if (clock.ballsAtEnd !== null) return clock.ballsAtEnd;
  if (clock.manualCount !== null) return clock.manualCount;
  const t = clock.pausedAt ?? now;
  if (t < clock.startedAt) return 0;
  const count = Math.floor((t - clock.startedAt) / clock.intervalMs) + 1;
  return Math.min(TOTAL_BALLS, count);
}

export function nextBallAt(clock: Clock, now: number): number | null {
  if (clock.ballsAtEnd !== null || clock.pausedAt !== null) return null;
  // No clique não existe hora marcada para a próxima bola.
  if (clock.manualCount !== null) return null;
  if (now < clock.startedAt) return clock.startedAt;
  const count = drawnCount(clock, now);
  if (count >= TOTAL_BALLS) return null;
  return clock.startedAt + count * clock.intervalMs;
}
