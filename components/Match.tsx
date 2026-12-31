"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { LETTERS, TOTAL_BALLS, letterOf, missing } from "@/lib/bingo";
import {
  KEYS,
  loadMarks,
  saveMarks,
  speakBall,
  useStored,
} from "@/lib/client";
import type { RoomView } from "@/lib/types";
import { Ball, Card } from "./Card";
import { Confetti } from "./Confetti";
import { Globe } from "./Globe";
import { Icon } from "./Icon";
import { Players } from "./Players";
import type { Send, Snap } from "./Room";

const NO_BALLS: number[] = [];
const COUNTDOWN_MS = 5000;

function message(err: unknown): string {
  return err instanceof Error ? err.message : "Algo deu errado. Tente de novo.";
}

// ---------------------------------------------------------------- sorteio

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

function Strip({ snap }: { snap: Snap }) {
  const { view, receivedAt } = snap;
  const game = view.game;
  if (!game) return null;

  const count = game.drawn.length;
  const latest = game.drawn[count - 1];
  const previous = game.drawn.slice(Math.max(0, count - 6), count - 1).reverse();
  const waiting = latest === undefined;

  let status = `Bola ${count} de ${TOTAL_BALLS}`;
  if (view.phase === "paused") status = "Sorteio pausado";
  else if (waiting) status = "Já vai começar";
  else if (game.exhausted) status = `Saíram as ${TOTAL_BALLS} bolas`;

  return (
    <section className="strip" aria-label="Sorteio">
      <Globe
        drawn={game.drawn}
        running={view.phase !== "paused" && !game.exhausted}
        // Relógio do servidor convertido para o relógio deste aparelho.
        nextAt={game.nextAt === null ? null : game.nextAt - view.now + receivedAt}
      />
      <div className="strip__now" aria-live="polite" aria-atomic="true">
        {!waiting ? (
          <span className="strip__drop" key={latest}>
            <Ball n={latest} />
          </span>
        ) : view.phase === "paused" ? (
          <span className="ball ball--now">
            <Icon name="pause" size={44} />
          </span>
        ) : (
          <CountdownBall
            // Relógio do servidor convertido para o relógio deste aparelho.
            target={game.startedAt - view.now + receivedAt}
            initial={Math.max(1, Math.ceil((game.startedAt - view.now) / 1000))}
          />
        )}
      </div>
      <div className="strip__side">
        <p className="strip__status">{status}</p>
        <ol className="strip__past" aria-label="Bolas anteriores">
          {previous.map((n, step) => (
            <li key={n} data-step={step}>
              <Ball n={n} size="past" />
            </li>
          ))}
        </ol>
        {game.nextAt === null ? (
          <div className="timebar" aria-hidden="true" />
        ) : (
          <TimeBar
            key={game.nextAt}
            remainingMs={game.nextAt - view.now}
            totalMs={waiting ? COUNTDOWN_MS : view.intervalMs}
          />
        )}
      </div>
    </section>
  );
}

function Board({
  drawn,
  drawnSet,
}: {
  drawn: number[];
  drawnSet: ReadonlySet<number>;
}) {
  const latest = drawn[drawn.length - 1];
  return (
    <>
      <p className="sr-only">
        {drawn.length === 0
          ? "Nenhum número saiu ainda."
          : `Já saíram: ${[...drawn].sort((a, b) => a - b).join(", ")}.`}
      </p>
      <div className="board" aria-hidden="true">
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

// ---------------------------------------------------------------- partida

function bingoHint(left: number, view: RoomView): string {
  if (left === 0) return "aperte antes dos outros";
  if (view.mode === "line") {
    return left === 1 ? "falta 1 para a linha" : `faltam ${left} para a linha`;
  }
  return left === 1 ? "falta 1 número" : `faltam ${left} números`;
}

export function Match({
  snap,
  send,
  onLeave,
  reportLeft,
}: {
  snap: Snap;
  send: Send;
  onLeave: () => void;
  reportLeft: (left: number | null) => void;
}) {
  const { view } = snap;
  const game = view.game;
  const sound = useStored(KEYS.sound) === "1";
  const [marks, setMarks] = useState<number[]>(() =>
    loadMarks(view.code, view.round),
  );
  const [shake, setShake] = useState<{ n: number; id: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  // Confete só para quem viu a batida: abrir a página numa rodada já
  // encerrada (ou recarregar) não repete a festa.
  const [sawItHappen] = useState(() => !view.game?.winner);

  const drawn = game?.drawn ?? NO_BALLS;
  const drawnSet = useMemo(() => new Set(drawn), [drawn]);
  // Só vale janelinha fechada em número que realmente saiu.
  const marked = useMemo(
    () => new Set(marks.filter((n) => drawnSet.has(n))),
    [marks, drawnSet],
  );
  const winner = game?.winner ?? null;
  const finished = winner !== null;
  const playing = view.you.playing;
  const left = playing
    ? missing(view.you.card, (n) => marked.has(n), view.mode)
    : null;
  const winnerMarks = useMemo(
    () => new Set(winner?.card.filter((n) => drawnSet.has(n)) ?? []),
    [winner, drawnSet],
  );

  useEffect(() => {
    reportLeft(left);
    return () => reportLeft(null);
  }, [left, reportLeft]);

  useEffect(() => {
    saveMarks(view.code, view.round, marks);
  }, [view.code, view.round, marks]);

  const count = drawn.length;
  const latest = drawn[count - 1];
  const spoken = useRef(count);
  useEffect(() => {
    if (count > spoken.current && sound && !finished && latest !== undefined) {
      speakBall(letterOf(latest), latest);
    }
    spoken.current = count;
  }, [count, latest, sound, finished]);

  if (!game) return null;

  const host = view.you.host;
  const hostName = view.players.find((p) => p.host)?.name ?? "quem comanda";
  const paused = view.phase === "paused";
  const mine = winner?.id === view.you.id;

  function toggle(n: number) {
    if (!drawnSet.has(n)) {
      setShake((current) => ({ n, id: (current?.id ?? 0) + 1 }));
      setNote(`${letterOf(n)} ${n} ainda não saiu.`);
      return;
    }
    setNote(null);
    setMarks((current) =>
      current.includes(n) ? current.filter((m) => m !== n) : [...current, n],
    );
  }

  async function claim() {
    if (left === null || claiming) return;
    if (left > 0) {
      setNote(
        left === 1
          ? "Falta fechar 1 janelinha. Toque no número quando ele sair."
          : `Faltam ${left} janelinhas. Toque nos números que já saíram.`,
      );
      return;
    }
    setClaiming(true);
    try {
      const result = await send({ type: "bingo" });
      if (result.bingo && !result.bingo.ok) {
        setNote(`Ainda não: pela conferência faltam ${result.bingo.missing}.`);
      }
    } catch (err) {
      setNote(message(err));
    }
    setClaiming(false);
  }

  async function command(type: "pause" | "resume" | "restart") {
    setNote(null);
    try {
      await send({ type });
    } catch (err) {
      setNote(message(err));
    }
  }

  return (
    <>
      <main className="stage stage--match">
        <div className="match__main">
          {winner ? (
            <section className="result" aria-live="polite">
              <h1 className="result__shout">BINGO!</h1>
              <p className="result__who">
                {mine ? "Você bateu" : `${winner.name} bateu`} na bola{" "}
                {winner.balls}.
              </p>
            </section>
          ) : (
            <Strip snap={snap} />
          )}

          {winner && !mine && (
            <section>
              <h2 className="heading">Cartela de {winner.name}</h2>
              <Card
                card={winner.card}
                marks={winnerMarks}
                label={`Cartela de ${winner.name}`}
              />
            </section>
          )}

          {playing ? (
            <section className="match__card">
              {winner && !mine && <h2 className="heading">Sua cartela</h2>}
              <Card
                card={view.you.card}
                marks={marked}
                label="Sua cartela"
                onToggle={finished ? undefined : toggle}
                shake={shake}
              />
            </section>
          ) : (
            <p className="waitcard">
              Esta rodada já estava em andamento quando você entrou. Na próxima
              você joga com a sua cartela.
            </p>
          )}
        </div>

        <div className="match__side">
          <section>
            <h2 className="heading">Números sorteados</h2>
            <Board drawn={drawn} drawnSet={drawnSet} />
          </section>

          <section>
            <h2 className="heading">Jogadores</h2>
            <Players view={view} />
          </section>

          {host && !finished && (
            <section>
              <h2 className="heading">Comando da sala</h2>
              {confirmEnd ? (
                <div className="stack">
                  <button
                    type="button"
                    className="btn btn--paper"
                    onClick={() => void command("restart")}
                  >
                    Encerrar agora
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost"
                    onClick={() => setConfirmEnd(false)}
                  >
                    Continuar jogando
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => setConfirmEnd(true)}
                >
                  Encerrar esta rodada
                </button>
              )}
              <p className="hint">
                Encerrar leva todo mundo de volta para a sala, com cartelas
                novas.
              </p>
            </section>
          )}

          <button type="button" className="link" onClick={onLeave}>
            Sair da sala
          </button>
        </div>
      </main>

      <footer className="dock dock--match">
        <p className="dock__note" role="status">
          {note}
        </p>
        <div className="dock__row">
          {finished ? (
            host ? (
              <button
                type="button"
                className="btn btn--primary btn--big"
                onClick={() => void command("restart")}
              >
                Nova rodada
              </button>
            ) : (
              <p className="dock__wait" role="status">
                Esperando {hostName} abrir outra rodada.
              </p>
            )
          ) : left !== null ? (
            <button
              type="button"
              className="btn btn--bingo"
              aria-disabled={left > 0 || claiming}
              data-armed={left === 0}
              onClick={() => void claim()}
            >
              <span className="btn__main">BINGO!</span>
              <span className="btn__sub">
                {claiming ? "conferindo…" : bingoHint(left, view)}
              </span>
            </button>
          ) : (
            <p className="dock__wait">Você está assistindo a esta rodada.</p>
          )}
          {host && !finished && (
            <button
              type="button"
              className="btn btn--icon"
              aria-label={paused ? "Continuar o sorteio" : "Pausar o sorteio"}
              onClick={() => void command(paused ? "resume" : "pause")}
            >
              <Icon name={paused ? "play" : "pause"} size={28} />
            </button>
          )}
        </div>
      </footer>

      {finished && sawItHappen && <Confetti />}
    </>
  );
}
