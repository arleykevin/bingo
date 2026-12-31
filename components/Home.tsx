"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { LETTERS } from "@/lib/bingo";
import {
  ApiError,
  CODE_PATTERN,
  KEYS,
  api,
  saveAdmin,
  useStored,
} from "@/lib/client";
import { TopBar } from "./TopBar";
import { errorText } from "./useRoom";

function Wordmark() {
  const [closed, setClosed] = useState<ReadonlySet<string>>(
    () => new Set(["N"]),
  );

  function toggle(letter: string) {
    setClosed((current) => {
      const next = new Set(current);
      if (!next.delete(letter)) next.add(letter);
      return next;
    });
  }

  return (
    <div
      className="wordmark"
      role="group"
      aria-label="Janelinhas da cartela: toque para abrir e fechar"
    >
      {LETTERS.map((letter) => (
        <button
          type="button"
          className="cell cell--letter"
          key={letter}
          aria-pressed={closed.has(letter)}
          aria-label={`Janelinha ${letter}`}
          onClick={() => toggle(letter)}
        >
          <span className="cell__shutter" aria-hidden="true" />
          <span className="cell__num" aria-hidden="true">
            {letter}
          </span>
        </button>
      ))}
    </div>
  );
}

export default function Home() {
  const router = useRouter();
  const lastRoom = useStored(KEYS.last);
  const lastAdmin = useStored(KEYS.lastAdmin);
  const codeRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"create" | "join" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function join(event: FormEvent) {
    event.preventDefault();
    const code = (codeRef.current?.value ?? "")
      .toUpperCase()
      .replace(/[^A-Z]/g, "");
    if (!CODE_PATTERN.test(code)) {
      setError("O código da sala tem 4 letras, como KTMP.");
      codeRef.current?.focus();
      return;
    }
    setBusy("join");
    setError(null);
    try {
      // Só confere se a sala existe; o nome é pedido na tela da sala.
      await api.view(code, null, null);
      router.push(`/sala/${code}`);
    } catch (err) {
      setBusy(null);
      const notFound = err instanceof ApiError && err.status === 404;
      setError(
        notFound
          ? "Não achei essa sala. Confira o código com quem te chamou."
          : errorText(err),
      );
    }
  }

  async function create() {
    setBusy("create");
    setError(null);
    try {
      const entry = await api.create();
      saveAdmin(entry);
      router.push(`/sala/${entry.code}/admin`);
    } catch (err) {
      setBusy(null);
      setError(errorText(err));
    }
  }

  return (
    <div className="app">
      <TopBar />
      <main className="stage stage--home">
        <h1 className="sr-only">Bingo</h1>
        <Wordmark />
        <p className="lede">
          Uma pessoa comanda o sorteio, o telão mostra as bolas e cada um marca
          a própria cartela no celular.
        </p>

        {(lastAdmin || lastRoom) && (
          <div className="stack">
            {lastAdmin && (
              <Link className="btn btn--ghost" href={`/sala/${lastAdmin}/admin`}>
                Voltar a comandar a sala {lastAdmin}
              </Link>
            )}
            {lastRoom && (
              <Link className="btn btn--ghost" href={`/sala/${lastRoom}`}>
                Voltar para a minha cartela na sala {lastRoom}
              </Link>
            )}
          </div>
        )}

        <p className="alert" role="alert">
          {error}
        </p>

        <form className="form" onSubmit={join} noValidate>
          <h2 className="form__title">Vai jogar?</h2>
          <div className="form__row">
            <label className="field field--code">
              <span className="field__label">Código da sala</span>
              <input
                ref={codeRef}
                className="field__input field__input--code"
                name="code"
                maxLength={4}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                enterKeyHint="go"
                placeholder="KTMP"
              />
            </label>
            <button className="btn btn--primary" disabled={busy !== null}>
              {busy === "join" ? "Entrando…" : "Entrar"}
            </button>
          </div>
        </form>

        <section className="form form--join">
          <h2 className="form__title">Vai comandar o bingo?</h2>
          <p className="hint hint--flush">
            Crie a sala, mande o link para a turma e abra o telão na TV. Você
            tira as bolas e o jogo confere quem bateu.
          </p>
          <button
            type="button"
            className="btn btn--paper"
            onClick={() => void create()}
            disabled={busy !== null}
          >
            {busy === "create" ? "Criando a sala…" : "Criar sala"}
          </button>
        </section>
      </main>
    </div>
  );
}
