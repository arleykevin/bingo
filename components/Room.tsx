"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  ApiError,
  CODE_PATTERN,
  KEYS,
  api,
  forgetRoom,
  parseSession,
  saveEntry,
  useStored,
} from "@/lib/client";
import type { Action, ActionResult, RoomView, Session } from "@/lib/types";
import { Lobby } from "./Lobby";
import { Match } from "./Match";
import { TopBar } from "./TopBar";

export type Snap = {
  view: RoomView;
  /** Relógio deste aparelho quando a resposta chegou. */
  receivedAt: number;
};

export type Send = (action: Action) => Promise<ActionResult>;

const POLL_MS = 2000;

function delayFor(view: RoomView): number {
  const next = view.game?.nextAt;
  if (!next) return POLL_MS;
  // Consulta logo depois de cada bola, para todos verem quase juntos.
  return Math.max(250, Math.min(POLL_MS, next - view.now + 150));
}

function useRoom(code: string, session: Session) {
  const [snap, setSnap] = useState<Snap | null>(null);
  const [fatal, setFatal] = useState<ApiError | null>(null);
  const [offline, setOffline] = useState(false);
  const leftRef = useRef<number | null>(null);
  // Respostas podem chegar fora de ordem: só vale a do pedido mais novo.
  const order = useRef({ issued: 0, applied: 0 });

  const accept = useCallback((issued: number, view: RoomView) => {
    if (issued < order.current.applied) return;
    order.current.applied = issued;
    setSnap({ view, receivedAt: Date.now() });
  }, []);

  useEffect(() => {
    let stopped = false;
    let running = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastBeat = 0;
    let lastValue: string | null = null;

    const schedule = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(tick, ms);
    };

    async function tick() {
      // Aba escondida ou tela bloqueada: para de consultar até voltar.
      if (stopped || running || document.hidden) return;
      running = true;
      const value = leftRef.current === null ? "" : String(leftRef.current);
      const beat = Date.now() - lastBeat > 5000 || value !== lastValue;
      const issued = ++order.current.issued;
      try {
        const view = await api.view(code, session, beat ? value : null);
        if (stopped) return;
        if (beat) {
          lastBeat = Date.now();
          lastValue = value;
        }
        accept(issued, view);
        setOffline(false);
        schedule(delayFor(view));
      } catch (err) {
        if (stopped) return;
        if (
          err instanceof ApiError &&
          (err.status === 401 || err.status === 404)
        ) {
          setFatal(err);
          return;
        }
        setOffline(true);
        schedule(3000);
      } finally {
        running = false;
      }
    }

    const onVisible = () => {
      if (!document.hidden) schedule(0);
    };
    document.addEventListener("visibilitychange", onVisible);
    void tick();

    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [code, session, accept]);

  const send: Send = useCallback(
    async (action) => {
      const issued = ++order.current.issued;
      const result = await api.act(code, session, action);
      if (result.view) accept(issued, result.view);
      return result;
    },
    [code, session, accept],
  );

  const reportLeft = useCallback((left: number | null) => {
    leftRef.current = left;
  }, []);

  return { snap, fatal, offline, send, reportLeft };
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="stage stage--narrow">
      <h1 className="title">{title}</h1>
      {children}
    </main>
  );
}

function JoinForm({ code }: { code: string }) {
  const savedName = useStored(KEYS.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missingRoom, setMissingRoom] = useState(false);

  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(
      new FormData(event.currentTarget).get("name") ?? "",
    ).trim();
    if (!name) {
      setError("Digite seu nome para a turma saber quem é você.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      saveEntry(await api.join(code, name));
    } catch (err) {
      setBusy(false);
      const notFound = err instanceof ApiError && err.status === 404;
      setMissingRoom(notFound);
      setError(
        notFound
          ? "Essa sala não existe mais. Peça um link novo para quem te chamou."
          : err instanceof Error
            ? err.message
            : "Algo deu errado. Tente de novo.",
      );
    }
  }

  return (
    <Notice title={`Entrar na sala ${code}`}>
      <p className="lede">Diga seu nome e você já recebe a sua cartela.</p>
      <p className="alert" role="alert">
        {error}
      </p>
      <form className="form" onSubmit={join} noValidate>
        <label className="field">
          <span className="field__label">Seu nome</span>
          <input
            key={savedName ?? ""}
            className="field__input"
            name="name"
            defaultValue={savedName ?? ""}
            maxLength={16}
            autoComplete="given-name"
            enterKeyHint="go"
            placeholder="Como a turma te chama"
          />
        </label>
        <button className="btn btn--primary" disabled={busy}>
          {busy ? "Entrando…" : "Pegar minha cartela"}
        </button>
        {missingRoom && (
          <Link className="btn btn--ghost" href="/">
            Criar uma sala nova
          </Link>
        )}
      </form>
    </Notice>
  );
}

function Table({
  code,
  session,
  onGone,
}: {
  code: string;
  session: Session;
  onGone: () => void;
}) {
  const router = useRouter();
  const { snap, fatal, offline, send, reportLeft } = useRoom(code, session);

  const leave = useCallback(async () => {
    try {
      await send({ type: "leave" });
    } catch {
      // Sem conexão: sai deste aparelho mesmo assim.
    }
    onGone();
    forgetRoom(code);
    router.push("/");
  }, [code, router, send, onGone]);

  if (fatal) {
    const ended = fatal.status === 404;
    return (
      <div className="app">
        <TopBar />
        <Notice title={ended ? "Essa sala acabou" : "Você saiu desta sala"}>
          <p className="lede">
            {ended
              ? "As salas somem depois de um tempo paradas ou quando todos saem."
              : "Quem comanda a sala tirou você da lista, ou esta cartela era de outro aparelho."}
          </p>
          <div className="stack">
            {!ended && (
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => forgetRoom(code)}
              >
                Entrar de novo
              </button>
            )}
            <Link
              className={ended ? "btn btn--primary" : "btn btn--ghost"}
              href="/"
              onClick={() => forgetRoom(code)}
            >
              Criar outra sala
            </Link>
          </div>
        </Notice>
      </div>
    );
  }

  if (!snap) {
    return (
      <div className="app">
        <TopBar code={code} />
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
      <TopBar code={code} people={view.players.length} />
      {offline && (
        <p className="banner" role="status">
          Sem conexão. Tentando de novo…
        </p>
      )}
      {view.phase === "lobby" ? (
        <Lobby view={view} send={send} onLeave={leave} />
      ) : (
        <Match
          key={view.round}
          snap={snap}
          send={send}
          onLeave={leave}
          reportLeft={reportLeft}
        />
      )}
    </div>
  );
}

export default function Room() {
  const params = useParams<{ code: string }>();
  const code = String(params.code ?? "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
  const raw = useStored(KEYS.session(code));
  const session = useMemo(() => parseSession(raw), [raw]);
  const [gone, setGone] = useState(false);
  const markGone = useCallback(() => setGone(true), []);

  if (!CODE_PATTERN.test(code)) {
    return (
      <div className="app">
        <TopBar />
        <Notice title="Esse código de sala não existe">
          <p className="lede">
            O código tem 4 letras, como KTMP. Confira o link que te mandaram.
          </p>
          <Link className="btn btn--primary" href="/">
            Ir para o início
          </Link>
        </Notice>
      </div>
    );
  }

  // Ainda não leu o aparelho (ou está saindo): não pisca o formulário de entrada.
  if (raw === undefined || gone) {
    return (
      <div className="app">
        <TopBar code={code} />
      </div>
    );
  }

  if (!session) {
    return (
      <div className="app">
        <TopBar />
        <JoinForm code={code} />
      </div>
    );
  }

  return (
    <Table
      key={session.playerId}
      code={code}
      session={session}
      onGone={markGone}
    />
  );
}
