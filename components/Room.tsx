"use client";

// A tela de quem joga: digita o nome, recebe a cartela e marca os números.

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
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
import type { Session } from "@/lib/types";
import { Lobby } from "./Lobby";
import { Match } from "./Match";
import { BadCode, Notice, cleanCode } from "./Notice";
import { TopBar } from "./TopBar";
import { errorText, useAwake, useRoom, useScrollTopOn } from "./useRoom";

/** Pergunta antes de sair: um toque sem querer não joga a cartela fora. */
function LeaveDialog({
  open,
  onStay,
  onLeave,
}: {
  open: boolean;
  onStay: () => void;
  onLeave: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="ask"
      aria-labelledby="sair-titulo"
      onClose={onStay}
    >
      <h2 className="ask__title" id="sair-titulo">
        Sair da sala?
      </h2>
      <p className="ask__text">
        Esta cartela deixa de valer. Para voltar, é só entrar de novo com o
        código da sala.
      </p>
      <div className="stack">
        <button type="button" className="btn btn--paper" onClick={onLeave}>
          Sair da sala
        </button>
        <button type="button" className="btn btn--ghost" onClick={onStay}>
          Continuar na sala
        </button>
      </div>
    </dialog>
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
          : errorText(err),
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
            Ir para o início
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
  useAwake();
  useScrollTopOn(snap?.view);
  const [asking, setAsking] = useState(false);
  const ask = useCallback(() => setAsking(true), []);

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
              ? "As salas somem depois de um tempo paradas ou quando quem comanda fecha."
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
              Ir para o início
            </Link>
          </div>
        </Notice>
      </div>
    );
  }

  const view = snap?.view;
  if (!snap || !view?.you) {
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

  return (
    <div className="app">
      <TopBar code={code} people={view.players.length} onLeave={ask} />
      <LeaveDialog
        open={asking}
        onStay={() => setAsking(false)}
        onLeave={leave}
      />
      {offline && (
        <p className="banner" role="status">
          Sem conexão. Tentando de novo…
        </p>
      )}
      {view.phase === "lobby" ? (
        <Lobby view={view} you={view.you} onLeave={ask} />
      ) : (
        <Match
          key={view.round}
          snap={snap}
          you={view.you}
          send={send}
          onLeave={ask}
          reportLeft={reportLeft}
        />
      )}
    </div>
  );
}

export default function Room() {
  const params = useParams<{ code: string }>();
  const code = cleanCode(params.code);
  const raw = useStored(KEYS.session(code));
  const session = useMemo(() => parseSession(raw), [raw]);
  const [gone, setGone] = useState(false);
  const markGone = useCallback(() => setGone(true), []);

  // Saiu da sala: é o que aparece se a pessoa voltar para esta página.
  if (gone) {
    return (
      <div className="app">
        <TopBar />
        <Notice title="Você saiu da sala">
          <p className="lede">
            Sua cartela foi devolvida. Para jogar de novo, entre com o seu nome
            e pegue outra.
          </p>
          <div className="stack">
            {CODE_PATTERN.test(code) && (
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => setGone(false)}
              >
                Entrar de novo
              </button>
            )}
            <Link className="btn btn--ghost" href="/">
              Ir para o início
            </Link>
          </div>
        </Notice>
      </div>
    );
  }

  if (!CODE_PATTERN.test(code)) return <BadCode />;

  // Ainda não leu o aparelho: não pisca o formulário de entrada.
  if (raw === undefined) {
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
