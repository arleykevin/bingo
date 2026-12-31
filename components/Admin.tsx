"use client";

// A tela de quem comanda: monta a rodada, tira as bolas e confere quem bateu.
// Quem comanda não tem cartela. Para jogar também, entra como jogador em outra aba.

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { SPEEDS, TOTAL_BALLS, type DrawMode, type Mode } from "@/lib/bingo";
import {
  ApiError,
  CODE_PATTERN,
  KEYS,
  forgetAdmin,
  parseSession,
  useStored,
} from "@/lib/client";
import type { Action, RoomView, Session } from "@/lib/types";
import { Card } from "./Card";
import { Confetti } from "./Confetti";
import {
  Board,
  MODE_LABEL,
  Rules,
  Strip,
  Winners,
  rulesText,
  useAnnouncer,
} from "./Draw";
import { Icon } from "./Icon";
import { BadCode, Notice, cleanCode } from "./Notice";
import { Players } from "./Players";
import { TopBar } from "./TopBar";
import {
  errorText,
  useAwake,
  useRoom,
  useScrollTopOn,
  type Send,
  type Snap,
} from "./useRoom";

const DRAW_LABEL: Record<DrawMode, string> = {
  manual: "No clique",
  auto: "Automático",
};
const DRAW_ORDER: readonly DrawMode[] = ["manual", "auto"];

const SPEED_LABEL: Record<number, string> = {
  3000: "Rápido",
  5000: "Normal",
  8000: "Calmo",
};

type Run = (action: Action) => Promise<boolean>;

/** Manda os comandos um de cada vez, na ordem em que foram dados. */
function useCommands(send: Send) {
  const [error, setError] = useState<string | null>(null);
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  const run: Run = useCallback(
    (action) => {
      const next = chain.current.then(async () => {
        try {
          await send(action);
          setError(null);
          return true;
        } catch (err) {
          // Sortear no instante em que alguém bate: a tela já vai mostrar quem foi.
          const tooLate = err instanceof ApiError && err.code === "finished";
          setError(tooLate ? null : errorText(err));
          return false;
        }
      });
      chain.current = next;
      return next;
    },
    [send],
  );

  return { error, setError, run };
}

// ------------------------------------------------------- antes da rodada

function Setup({
  view,
  run,
  error,
  setError,
  onClose,
}: {
  view: RoomView;
  run: Run;
  error: string | null;
  setError: (message: string | null) => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<"sala" | "telao" | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const prizeRef = useRef<HTMLInputElement>(null);
  const count = view.players.length;

  const typedPrize = () => (prizeRef.current?.value ?? view.prize).trim();

  const save = (patch: { mode?: Mode; draw?: DrawMode; intervalMs?: number }) =>
    run({
      type: "settings",
      mode: view.mode,
      draw: view.draw,
      intervalMs: view.intervalMs,
      prize: typedPrize(),
      ...patch,
    });

  function savePrize(event?: FormEvent) {
    event?.preventDefault();
    if (typedPrize() !== view.prize) void save({});
  }

  async function start() {
    setBusy(true);
    if (typedPrize() !== view.prize) await save({});
    await run({ type: "start" });
    setBusy(false);
  }

  const roomLink = () => `${window.location.origin}/sala/${view.code}`;
  const tvLink = () => `${roomLink()}/telao`;

  async function copy(what: "sala" | "telao") {
    const link = what === "sala" ? roomLink() : tvLink();
    try {
      await navigator.clipboard.writeText(link);
      setCopied(what);
      setTimeout(() => setCopied(null), 2200);
    } catch {
      setError(`Não consegui copiar. O link é ${link}`);
    }
  }

  function whatsapp() {
    const text = `Vem jogar bingo! Entra na sala ${view.code}, digita seu nome e pega a sua cartela: ${roomLink()}`;
    window.open(
      `https://wa.me/?text=${encodeURIComponent(text)}`,
      "_blank",
      "noopener",
    );
  }

  return (
    <>
      <main className="stage stage--lobby">
        <section className="plate">
          <h1 className="sr-only">Comando da sala {view.code}</h1>
          <p className="plate__code" aria-hidden="true">
            {[...view.code].map((letter, i) => (
              <span className="tile" key={i}>
                {letter}
              </span>
            ))}
          </p>
          <p className="plate__text">
            Você comanda esta sala. Mande o link para quem vai jogar: cada
            pessoa digita o nome e recebe uma cartela.
          </p>
          <div className="plate__actions">
            <button
              type="button"
              className="btn btn--paper"
              onClick={() => void copy("sala")}
            >
              <Icon name={copied === "sala" ? "check" : "copy"} />
              {copied === "sala" ? "Link copiado" : "Copiar link"}
            </button>
            <button type="button" className="btn btn--paper" onClick={whatsapp}>
              <Icon name="send" />
              WhatsApp
            </button>
          </div>
        </section>

        <section>
          <h2 className="heading">Telão</h2>
          <p className="hint hint--flush">
            Abra em uma TV ou projetor para todos verem as bolas, o prêmio e
            quem está perto de bater.
          </p>
          <div className="plate__actions plate__actions--below">
            <a
              className="btn btn--ghost"
              href={`/sala/${view.code}/telao`}
              target="_blank"
              rel="noopener"
            >
              <Icon name="screen" />
              Abrir telão
            </a>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => void copy("telao")}
            >
              <Icon name={copied === "telao" ? "check" : "copy"} />
              {copied === "telao" ? "Link copiado" : "Copiar link"}
            </button>
          </div>
        </section>

        <section>
          <h2 className="heading">Regras da rodada {view.round}</h2>
          <fieldset className="seg">
            <legend>Como bate</legend>
            <div className="seg__options">
              {(Object.keys(MODE_LABEL) as Mode[]).map((mode) => (
                <label key={mode}>
                  <input
                    type="radio"
                    name="mode"
                    checked={view.mode === mode}
                    onChange={() => void save({ mode })}
                  />
                  {MODE_LABEL[mode]}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="seg">
            <legend>Sorteio</legend>
            <div className="seg__options">
              {DRAW_ORDER.map((draw) => (
                <label key={draw}>
                  <input
                    type="radio"
                    name="draw"
                    checked={view.draw === draw}
                    onChange={() => void save({ draw })}
                  />
                  {DRAW_LABEL[draw]}
                </label>
              ))}
            </div>
          </fieldset>
          {view.draw === "auto" && (
            <fieldset className="seg">
              <legend>Ritmo do sorteio</legend>
              <div className="seg__options">
                {SPEEDS.map((ms) => (
                  <label key={ms}>
                    <input
                      type="radio"
                      name="speed"
                      checked={view.intervalMs === ms}
                      onChange={() => void save({ intervalMs: ms })}
                    />
                    {SPEED_LABEL[ms]} · {ms / 1000} s
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <form className="form" onSubmit={savePrize} noValidate>
            <label className="field">
              <span className="field__label">Prêmio da rodada (se tiver)</span>
              <input
                ref={prizeRef}
                key={view.prize}
                className="field__input"
                name="prize"
                defaultValue={view.prize}
                maxLength={60}
                autoComplete="off"
                enterKeyHint="done"
                placeholder="Cesta de café da manhã"
                onBlur={() => savePrize()}
              />
            </label>
          </form>
          <p className="hint">{rulesText(view)}</p>
        </section>

        <section>
          <h2 className="heading">
            Na sala <span className="heading__count">{count}</span>
          </h2>
          {count === 0 ? (
            <p className="hint hint--flush">
              Ninguém entrou ainda. Quem entrar pelo link aparece aqui.
            </p>
          ) : (
            <Players
              view={view}
              onKick={(id) => void run({ type: "kick", targetId: id })}
            />
          )}
        </section>

        {view.history.length > 0 && (
          <section>
            <h2 className="heading">Quem já bateu</h2>
            <Winners history={view.history} />
          </section>
        )}

        {confirmClose ? (
          <div className="stack">
            <button type="button" className="btn btn--paper" onClick={onClose}>
              Fechar a sala para todos
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => setConfirmClose(false)}
            >
              Manter a sala aberta
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="link"
            onClick={() => setConfirmClose(true)}
          >
            Fechar a sala
          </button>
        )}
      </main>

      <footer className="dock">
        <p className="dock__note" role="alert">
          {error}
        </p>
        <div className="dock__row">
          {count === 0 ? (
            <p className="dock__wait" role="status">
              Esperando alguém entrar para começar.
            </p>
          ) : (
            <button
              type="button"
              className="btn btn--primary btn--big"
              onClick={() => void start()}
              disabled={busy}
            >
              {busy ? "Começando…" : "Começar o bingo"}
            </button>
          )}
        </div>
      </footer>
    </>
  );
}

// -------------------------------------------------------- durante a rodada

function Control({
  snap,
  run,
  error,
}: {
  snap: Snap;
  run: Run;
  error: string | null;
}) {
  const { view } = snap;
  const game = view.game;
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [holding, setHolding] = useState(false);
  // Confete só para quem viu a batida acontecer nesta tela.
  const [sawItHappen] = useState(() => !view.game?.winner);
  const winner = game?.winner ?? null;
  const winnerMarks = useMemo(() => {
    const drawn = new Set(game?.drawn ?? []);
    return new Set(winner?.card.filter((n) => drawn.has(n)) ?? []);
  }, [winner, game?.drawn]);

  useAnnouncer(view);

  if (!game) return null;

  const count = game.drawn.length;
  const paused = view.phase === "paused";
  const over = winner !== null || game.exhausted;

  async function drawBall() {
    if (holding) return;
    setHolding(true);
    await run({ type: "draw" });
    // Segura o botão um instante: toque nervoso não tira duas bolas de vez.
    setTimeout(() => setHolding(false), 700);
  }

  return (
    <>
      <main className="stage stage--match stage--command">
        <div className="match__main">
          {winner ? (
            <>
              <section className="result" aria-live="polite">
                <h1 className="result__shout">BINGO!</h1>
                <p className="result__who">
                  {winner.name} bateu na bola {winner.balls}.
                </p>
              </section>
              <section>
                <h2 className="heading">Cartela de {winner.name}</h2>
                <Card
                  card={winner.card}
                  marks={winnerMarks}
                  label={`Cartela de ${winner.name}`}
                />
                <p className="hint">
                  A batida já foi conferida: todos os números fechados saíram
                  no sorteio.
                </p>
              </section>
            </>
          ) : (
            <Strip snap={snap} />
          )}
          <Rules view={view} />
        </div>

        <div className="match__side">
          <section>
            <h2 className="heading">Números sorteados</h2>
            <Board drawn={game.drawn} />
          </section>

          <section>
            <h2 className="heading">
              Jogadores{" "}
              <span className="heading__count">{view.players.length}</span>
            </h2>
            <Players
              view={view}
              onKick={(id) => void run({ type: "kick", targetId: id })}
            />
          </section>

          {view.history.length > 0 && (
            <section>
              <h2 className="heading">Quem já bateu</h2>
              <Winners history={view.history} />
            </section>
          )}

          {!over && (
            <section>
              {confirmEnd ? (
                <div className="stack">
                  <button
                    type="button"
                    className="btn btn--paper"
                    onClick={() => void run({ type: "restart" })}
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
                novas e sem ganhador.
              </p>
            </section>
          )}
        </div>
      </main>

      <footer className="dock dock--match">
        <p className="dock__note" role="alert">
          {error ??
            (game.exhausted
              ? `Saíram as ${TOTAL_BALLS} bolas e ninguém apertou BINGO.`
              : null)}
        </p>
        <div className="dock__row">
          {over ? (
            <button
              type="button"
              className="btn btn--primary btn--big"
              onClick={() => void run({ type: "restart" })}
            >
              Nova rodada
            </button>
          ) : game.manual ? (
            <button
              type="button"
              className="btn btn--primary btn--draw"
              aria-disabled={holding}
              onClick={() => void drawBall()}
            >
              <span className="btn__main">
                {count === 0 ? "Sortear a primeira" : "Sortear"}
              </span>
              <span className="btn__sub">
                {count === 0
                  ? "cada toque tira uma bola"
                  : `saíram ${count} de ${TOTAL_BALLS}`}
              </span>
            </button>
          ) : (
            <button
              type="button"
              className={
                paused ? "btn btn--primary btn--big" : "btn btn--paper btn--big"
              }
              onClick={() => void run({ type: paused ? "resume" : "pause" })}
            >
              <Icon name={paused ? "play" : "pause"} size={26} />
              {paused ? "Continuar o sorteio" : "Pausar o sorteio"}
            </button>
          )}
        </div>
      </footer>

      {winner && sawItHappen && <Confetti />}
    </>
  );
}

// ------------------------------------------------------------------ painel

function NotYours({ code }: { code: string }) {
  return (
    <div className="app">
      <TopBar />
      <Notice title="Este aparelho não comanda esta sala">
        <p className="lede">
          O comando fica no navegador que criou a sala. Para jogar, entre com o
          seu nome e pegue uma cartela.
        </p>
        <div className="stack">
          <Link className="btn btn--primary" href={`/sala/${code}`}>
            Entrar para jogar
          </Link>
          <Link className="btn btn--ghost" href="/">
            Criar outra sala
          </Link>
        </div>
      </Notice>
    </div>
  );
}

function Panel({
  code,
  session,
  onClosed,
}: {
  code: string;
  session: Session;
  onClosed: () => void;
}) {
  const router = useRouter();
  const { snap, fatal, offline, send } = useRoom(code, session);
  const { error, setError, run } = useCommands(send);
  useAwake();
  useScrollTopOn(snap?.view);

  const close = useCallback(async () => {
    if (!(await run({ type: "close" }))) return;
    onClosed();
    forgetAdmin(code);
    router.push("/");
  }, [code, router, run, onClosed]);

  if (fatal?.status === 404) {
    return (
      <div className="app">
        <TopBar />
        <Notice title="Essa sala acabou">
          <p className="lede">
            As salas somem depois de um tempo paradas ou quando são fechadas.
          </p>
          <Link
            className="btn btn--primary"
            href="/"
            onClick={() => forgetAdmin(code)}
          >
            Criar outra sala
          </Link>
        </Notice>
      </div>
    );
  }
  if (fatal) return <NotYours code={code} />;

  if (!snap) {
    return (
      <div className="app">
        <TopBar code={code} tag="Comando" />
        <main className="stage stage--narrow">
          <p className="lede" role="status">
            {offline ? "Sem conexão. Tentando de novo…" : "Abrindo a sala…"}
          </p>
        </main>
      </div>
    );
  }

  const { view } = snap;
  return (
    <div className="app">
      <TopBar code={code} tag="Comando" />
      {offline && (
        <p className="banner" role="status">
          Sem conexão. Tentando de novo…
        </p>
      )}
      {view.phase === "lobby" ? (
        <Setup
          key={view.round}
          view={view}
          run={run}
          error={error}
          setError={setError}
          onClose={() => void close()}
        />
      ) : (
        <Control key={view.round} snap={snap} run={run} error={error} />
      )}
    </div>
  );
}

export default function Admin() {
  const params = useParams<{ code: string }>();
  const code = cleanCode(params.code);
  const raw = useStored(KEYS.admin(code));
  const session = useMemo(() => parseSession(raw), [raw]);
  const [closed, setClosed] = useState(false);
  const markClosed = useCallback(() => setClosed(true), []);

  // Fechou a sala: é o que aparece se a pessoa voltar para esta página.
  if (closed) {
    return (
      <div className="app">
        <TopBar />
        <Notice title="Você fechou esta sala">
          <p className="lede">
            As cartelas e o telão dela não funcionam mais. Para jogar de novo,
            crie outra sala.
          </p>
          <Link className="btn btn--primary" href="/">
            Ir para o início
          </Link>
        </Notice>
      </div>
    );
  }

  if (!CODE_PATTERN.test(code)) return <BadCode />;

  // Ainda não leu o aparelho: só a moldura.
  if (raw === undefined) {
    return (
      <div className="app">
        <TopBar code={code} tag="Comando" />
      </div>
    );
  }

  if (!session) return <NotYours code={code} />;

  return (
    <Panel
      key={session.playerId}
      code={code}
      session={session}
      onClosed={markClosed}
    />
  );
}
