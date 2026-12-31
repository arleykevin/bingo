"use client";

// A partida na tela de quem joga: a bola da vez, a cartela e o botão BINGO.

import { useEffect, useMemo, useState } from "react";
import { letterOf, missing } from "@/lib/bingo";
import { loadMarks, saveMarks } from "@/lib/client";
import type { RoomView } from "@/lib/types";
import { Card } from "./Card";
import { Confetti } from "./Confetti";
import { Board, Rules, Strip, Winners, useAnnouncer } from "./Draw";
import { Players } from "./Players";
import { errorText, type Send, type Snap } from "./useRoom";

const NO_BALLS: number[] = [];

function bingoHint(left: number, view: RoomView): string {
  if (left === 0) return "aperte antes dos outros";
  if (view.mode === "line") {
    return left === 1 ? "falta 1 para a linha" : `faltam ${left} para a linha`;
  }
  return left === 1 ? "falta 1 número" : `faltam ${left} números`;
}

export function Match({
  snap,
  you,
  send,
  onLeave,
  reportLeft,
}: {
  snap: Snap;
  you: NonNullable<RoomView["you"]>;
  send: Send;
  onLeave: () => void;
  reportLeft: (left: number | null) => void;
}) {
  const { view } = snap;
  const game = view.game;
  const [marks, setMarks] = useState<number[]>(() =>
    loadMarks(view.code, view.round),
  );
  const [shake, setShake] = useState<{ n: number; id: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);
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
  const playing = you.playing;
  const left = playing
    ? missing(you.card, (n) => marked.has(n), view.mode)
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

  useAnnouncer(view);

  if (!game) return null;

  const mine = winner?.id === you.id;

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
      setNote(errorText(err));
    }
    setClaiming(false);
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
                card={you.card}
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
            <h2 className="heading">Esta rodada</h2>
            <Rules view={view} />
          </section>

          <section>
            <h2 className="heading">Números sorteados</h2>
            <Board drawn={drawn} />
          </section>

          <section>
            <h2 className="heading">Jogadores</h2>
            <Players view={view} />
          </section>

          {view.history.length > 0 && (
            <section>
              <h2 className="heading">Quem já bateu</h2>
              <Winners history={view.history} />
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
            <p className="dock__wait" role="status">
              Esperando quem comanda abrir outra rodada.
            </p>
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
        </div>
      </footer>

      {finished && sawItHappen && <Confetti />}
    </>
  );
}
