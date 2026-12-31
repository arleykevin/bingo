"use client";

// O telão: a tela que fica na TV ou no projetor para todo mundo acompanhar.
// Não comanda nada e não precisa de nome: só mostra o que está acontecendo.

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState, useSyncExternalStore } from "react";
import { CODE_PATTERN } from "@/lib/client";
import type { RoomView } from "@/lib/types";
import { Card } from "./Card";
import { Confetti } from "./Confetti";
import {
  Board,
  DrawGlobe,
  NowBall,
  PastBalls,
  Prize,
  Winners,
  drawStatus,
  rulesText,
  useAnnouncer,
} from "./Draw";
import { Icon } from "./Icon";
import { BadCode, Notice, cleanCode } from "./Notice";
import { Players } from "./Players";
import { SoundToggle, TopBar } from "./TopBar";
import { useAwake, useRoom, type Snap } from "./useRoom";

const noop = () => () => {};

/** O endereço do site, para a turma digitar no celular. */
function useSiteHost(): string {
  return useSyncExternalStore(
    noop,
    () => window.location.host,
    () => "",
  );
}

function FullscreenButton() {
  function toggle() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  }
  return (
    <button
      type="button"
      className="iconbtn"
      aria-label="Tela cheia"
      title="Tela cheia"
      onClick={toggle}
    >
      <Icon name="expand" />
    </button>
  );
}

function CodeTiles({ code }: { code: string }) {
  return (
    <p className="plate__code tv__tiles" aria-label={`Código da sala: ${code}`}>
      {[...code].map((letter, i) => (
        <span className="tile" key={i} aria-hidden="true">
          {letter}
        </span>
      ))}
    </p>
  );
}

// ------------------------------------------------------- antes da rodada

function Waiting({ view, host }: { view: RoomView; host: string }) {
  const count = view.players.length;
  const shown = view.players.slice(0, 36);
  const hidden = count - shown.length;

  return (
    <main className="tv__lobby">
      <section className="tv__invite">
        <h1 className="tv__headline">Pegue a sua cartela</h1>
        <p className="tv__how">
          No celular, abra <strong>{host}</strong> e digite o código da sala
        </p>
        <CodeTiles code={view.code} />
        <Prize text={view.prize} />
        <p className="tv__rules">{rulesText(view)}</p>
      </section>

      <section className="tv__crowd">
        <h2 className="tv__label">
          Na sala <span className="heading__count">{count}</span>
        </h2>
        {count === 0 ? (
          <p className="tv__empty">Esperando a turma entrar.</p>
        ) : (
          <ul className="tv__names">
            {shown.map((player) => (
              <li key={player.id} data-offline={!player.online}>
                {player.name}
              </li>
            ))}
            {hidden > 0 && <li className="tv__more">e mais {hidden}</li>}
          </ul>
        )}
        {view.history.length > 0 && (
          <>
            <h2 className="tv__label">Quem já bateu</h2>
            <Winners history={view.history} limit={4} />
          </>
        )}
      </section>
    </main>
  );
}

// -------------------------------------------------------- durante a rodada

function Game({ snap }: { snap: Snap }) {
  const { view } = snap;
  const game = view.game;
  // Confete só se o telão viu a batida: recarregar a página não repete a festa.
  const [sawItHappen] = useState(() => !view.game?.winner);
  const winner = game?.winner ?? null;
  const winnerMarks = useMemo(() => {
    const drawn = new Set(game?.drawn ?? []);
    return new Set(winner?.card.filter((n) => drawn.has(n)) ?? []);
  }, [winner, game?.drawn]);

  useAnnouncer(view);

  if (!game) return null;
  const hasHistory = view.history.length > 0;

  return (
    <main className="tv__game">
      <section className="tv__draw">
        {winner ? (
          <>
            <div className="tv__bingo" aria-live="polite">
              <h1 className="result__shout">BINGO!</h1>
              <p className="tv__winner">{winner.name}</p>
              <p className="tv__status">bateu na bola {winner.balls}</p>
              {view.prize && <p className="tv__takes">Prêmio: {view.prize}</p>}
            </div>
            <div className="tv__card">
              <Card
                card={winner.card}
                marks={winnerMarks}
                label={`Cartela de ${winner.name}`}
              />
            </div>
          </>
        ) : (
          <>
            <div className="tv__machine">
              <DrawGlobe snap={snap} />
              <NowBall snap={snap} />
            </div>
            <p className="tv__status">{drawStatus(view)}</p>
            <PastBalls drawn={game.drawn} max={6} />
            <Prize text={view.prize} />
          </>
        )}
      </section>

      <section className="tv__table">
        <Board drawn={game.drawn} wide />
        <div className="tv__lists" data-history={hasHistory}>
          <div>
            <h2 className="tv__label">
              Jogadores{" "}
              <span className="heading__count">{view.players.length}</span>
            </h2>
            <Players view={view} limit={hasHistory ? 10 : 15} />
          </div>
          {hasHistory && (
            <div>
              <h2 className="tv__label">Quem já bateu</h2>
              <Winners history={view.history} limit={4} />
            </div>
          )}
        </div>
      </section>

      {winner && sawItHappen && <Confetti />}
    </main>
  );
}

// ------------------------------------------------------------------- telão

function Screen({ code }: { code: string }) {
  const { snap, fatal, offline } = useRoom(code, null);
  const host = useSiteHost();
  useAwake();

  if (fatal) {
    return (
      <div className="app">
        <TopBar />
        <Notice title="Essa sala acabou">
          <p className="lede">
            As salas somem depois de um tempo paradas ou quando quem comanda
            fecha.
          </p>
          <Link className="btn btn--primary" href="/">
            Ir para o início
          </Link>
        </Notice>
      </div>
    );
  }

  const view = snap?.view;
  return (
    <div className="tv" data-phase={view?.phase ?? "loading"}>
      <header className="tv__top">
        <span className="tv__brand">Bingo</span>
        {view && view.phase !== "lobby" && (
          <p className="tv__join">
            Para jogar: <strong>{host}</strong>
            <span className="tv__code">{code}</span>
          </p>
        )}
        <p className="tv__round" role="status">
          {offline
            ? "Sem conexão. Tentando de novo…"
            : view
              ? `Rodada ${view.round}`
              : "Abrindo a sala…"}
        </p>
        <SoundToggle />
        <FullscreenButton />
      </header>
      {snap &&
        (snap.view.phase === "lobby" ? (
          <Waiting view={snap.view} host={host} />
        ) : (
          <Game key={snap.view.round} snap={snap} />
        ))}
    </div>
  );
}

export default function Telao() {
  const params = useParams<{ code: string }>();
  const code = cleanCode(params.code);
  if (!CODE_PATTERN.test(code)) return <BadCode />;
  return <Screen code={code} />;
}
