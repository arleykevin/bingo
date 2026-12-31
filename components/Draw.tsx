"use client";

// Peças do sorteio usadas pelas três telas: comando, telão e cartela.

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { LETTERS, TOTAL_BALLS, letterOf, type Mode } from "@/lib/bingo";
import { KEYS, speakBall, useStored } from "@/lib/client";
import type { RoomView, WinRecord } from "@/lib/types";
import { Ball } from "./Card";
import { Globe } from "./Globe";
import { Icon } from "./Icon";
import type { Snap } from "./useRoom";

const COUNTDOWN_MS = 5000;

export const MODE_LABEL: Record<Mode, string> = {
  full: "Cartela cheia",
  line: "Uma linha",
};

export function rulesText(view: RoomView): string {
  const how =
    view.mode === "full"
      ? "Bate quem fechar a cartela inteira."
      : "Bate quem fechar uma linha, coluna ou diagonal.";
  const pace =
    view.draw === "manual"
      ? "Cada bola sai quando quem comanda sortear."
      : `Sai uma bola a cada ${view.intervalMs / 1000} segundos.`;
  return `${how} ${pace}`;
}

export function Prize({ text }: { text: string }) {
  if (!text) return null;
  return (
    <p className="prize">
      <span className="prize__label">Prêmio da rodada</span>
      <span className="prize__text">{text}</span>
    </p>
  );
}

/** Prêmio (se houver) e regras da rodada. */
export function Rules({ view }: { view: RoomView }) {
  return (
    <div className="rules">
      <Prize text={view.prize} />
      <p className="hint hint--flush">{rulesText(view)}</p>
    </div>
  );
}

/** Quem bateu em cada rodada já jogada, da mais recente para a mais antiga. */
export function Winners({
  history,
  limit,
}: {
  history: WinRecord[];
  limit?: number;
}) {
  if (history.length === 0) return null;
  const recent = [...history].reverse().slice(0, limit);
  return (
    <ol className="wins">
      {recent.map((win) => (
        <li className="wins__row" key={win.round}>
          <span className="wins__round">Rodada {win.round}</span>
          <span className="wins__name">{win.name}</span>
          {win.prize && <span className="wins__prize">{win.prize}</span>}
        </li>
      ))}
    </ol>
  );
}

/** Canta em voz alta cada bola nova, se a voz estiver ligada neste aparelho. */
export function useAnnouncer(view: RoomView) {
  const sound = useStored(KEYS.sound) === "1";
  const drawn = view.game?.drawn;
  const count = drawn?.length ?? 0;
  const latest = drawn?.[count - 1];
  const finished = Boolean(view.game?.winner);
  const spoken = useRef(count);

  useEffect(() => {
    if (count > spoken.current && sound && !finished && latest !== undefined) {
      speakBall(letterOf(latest), latest);
    }
    spoken.current = count;
  }, [count, latest, sound, finished]);
}

function CountdownBall({ target, initial }: { target: number; initial: number }) {
  const [seconds, setSeconds] = useState(initial);

  useEffect(() => {
    const update = () =>
      setSeconds(Math.max(1, Math.ceil((target - Date.now()) / 1000)));
    const id = setInterval(update, 200);
    return () => clearInterval(id);
  }, [target]);

  return (
    <span className="ball ball--now">
      <span className="ball__letter">em</span>
      <span className="ball__num">{seconds}</span>
    </span>
  );
}

function TimeBar({ remainingMs, totalMs }: { remainingMs: number; totalMs: number }) {
  // Congela os valores da primeira renderização: mudar a duração de uma
  // animação em andamento faria a barra pular a cada consulta ao servidor.
  const [frozen] = useState(() => ({
    ms: Math.max(0, remainingMs),
    from: Math.min(1, Math.max(0, remainingMs / totalMs)),
  }));
  const style = {
    animationDuration: `${frozen.ms}ms`,
    "--from": frozen.from,
  } as CSSProperties;
  return (
    <div className="timebar" aria-hidden="true">
      <div className="timebar__fill" style={style} />
    </div>
  );
}

export function drawStatus(view: RoomView): string {
  const game = view.game;
  if (!game) return "";
  const count = game.drawn.length;
  if (view.phase === "paused") return "Sorteio pausado";
  if (count === 0) {
    return game.manual ? "Esperando a primeira bola" : "Já vai começar";
  }
  if (game.exhausted) return `Saíram as ${TOTAL_BALLS} bolas`;
  return `Bola ${count} de ${TOTAL_BALLS}`;
}

/** O globo girando com as bolinhas que ainda não saíram. */
export function DrawGlobe({ snap }: { snap: Snap }) {
  const { view, receivedAt } = snap;
  const game = view.game;
  if (!game) return null;
  return (
    <Globe
      drawn={game.drawn}
      running={view.phase !== "paused" && !game.exhausted}
      // Relógio do servidor convertido para o relógio deste aparelho.
      nextAt={game.nextAt === null ? null : game.nextAt - view.now + receivedAt}
      burstOnDraw={game.manual}
    />
  );
}

/** A bola da vez. Antes da primeira: contagem, pausa ou a espera pelo clique. */
export function NowBall({ snap }: { snap: Snap }) {
  const { view, receivedAt } = snap;
  const game = view.game;
  if (!game) return null;
  const latest = game.drawn[game.drawn.length - 1];

  return (
    <div className="strip__now" aria-live="polite" aria-atomic="true">
      {latest !== undefined ? (
        <span className="strip__drop" key={latest}>
          <Ball n={latest} />
        </span>
      ) : view.phase === "paused" ? (
        <span className="ball ball--now">
          <Icon name="pause" size={44} />
        </span>
      ) : game.manual ? (
        <span className="ball ball--now ball--idle">
          <span className="sr-only">Nenhuma bola saiu ainda</span>
        </span>
      ) : (
        <CountdownBall
          target={game.startedAt - view.now + receivedAt}
          initial={Math.max(1, Math.ceil((game.startedAt - view.now) / 1000))}
        />
      )}
    </div>
  );
}

/** As últimas bolas antes da atual, da mais nova para a mais antiga. */
export function PastBalls({
  drawn,
  max = 5,
}: {
  drawn: readonly number[];
  max?: number;
}) {
  const end = Math.max(0, drawn.length - 1);
  const previous = drawn.slice(Math.max(0, end - max), end).reverse();
  return (
    <ol className="strip__past" aria-label="Bolas anteriores">
      {previous.map((n, step) => (
        <li key={n} data-step={step}>
          <Ball n={n} size="past" />
        </li>
      ))}
    </ol>
  );
}

/** Faixa do sorteio no celular: globo, bola da vez e as anteriores. */
export function Strip({ snap }: { snap: Snap }) {
  const { view } = snap;
  const game = view.game;
  if (!game) return null;

  return (
    <section className="strip" aria-label="Sorteio">
      <DrawGlobe snap={snap} />
      <NowBall snap={snap} />
      <div className="strip__side">
        <p className="strip__status">{drawStatus(view)}</p>
        <PastBalls drawn={game.drawn} />
        {game.manual ? null : game.nextAt === null ? (
          <div className="timebar" aria-hidden="true" />
        ) : (
          <TimeBar
            key={game.nextAt}
            remainingMs={game.nextAt - view.now}
            totalMs={game.drawn.length === 0 ? COUNTDOWN_MS : view.intervalMs}
          />
        )}
      </div>
    </section>
  );
}

/** Painel com os 75 números. `wide` deita o painel, para o telão. */
export function Board({
  drawn,
  wide = false,
}: {
  drawn: readonly number[];
  wide?: boolean;
}) {
  const latest = drawn[drawn.length - 1];
  const drawnSet = new Set(drawn);
  return (
    <>
      <p className="sr-only">
        {drawn.length === 0
          ? "Nenhum número saiu ainda."
          : `Já saíram: ${[...drawn].sort((a, b) => a - b).join(", ")}.`}
      </p>
      <div className={wide ? "board board--wide" : "board"} aria-hidden="true">
        {LETTERS.map((letter, col) => (
          <div className="board__col" key={letter}>
            <span className="board__letter">{letter}</span>
            {Array.from({ length: 15 }, (_, i) => col * 15 + i + 1).map((n) => (
              <span
                className="board__num"
                key={n}
                data-drawn={drawnSet.has(n)}
                data-latest={n === latest}
              >
                {n}
              </span>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
