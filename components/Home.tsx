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
  saveEntry,
  useStored,
} from "@/lib/client";
import { TopBar } from "./TopBar";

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
  const savedName = useStored(KEYS.name);
  const lastRoom = useStored(KEYS.last);
  const nameRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"create" | "join" | null>(null);
  const [error, setError] = useState<string | null>(null);

  function readName(): string | null {
    const name = nameRef.current?.value.trim() ?? "";
    if (!name) {
      setError("Digite seu nome para a turma saber quem é você.");
      nameRef.current?.focus();
      return null;
    }
    return name;
  }

  async function enter(kind: "create" | "join", run: () => ReturnType<typeof api.create>) {
    setBusy(kind);
    setError(null);
    try {
      const entry = await run();
      saveEntry(entry);
      router.push(`/sala/${entry.code}`);
    } catch (err) {
      setBusy(null);
      const notFound = err instanceof ApiError && err.status === 404;
      setError(
        notFound
          ? "Não achei essa sala. Confira o código com quem te chamou."
          : err instanceof Error
            ? err.message
            : "Algo deu errado. Tente de novo.",
      );
    }
  }

  function create(event: FormEvent) {
    event.preventDefault();
    const name = readName();
    if (name) void enter("create", () => api.create(name));
  }

  function join(event: FormEvent) {
    event.preventDefault();
    const name = readName();
    if (!name) return;
    const code = (codeRef.current?.value ?? "").toUpperCase().replace(/[^A-Z]/g, "");
    if (!CODE_PATTERN.test(code)) {
      setError("O código da sala tem 4 letras, como KTMP.");
      codeRef.current?.focus();
      return;
    }
    void enter("join", () => api.join(code, name));
  }

  return (
    <div className="app">
      <TopBar />
      <main className="stage stage--home">
        <h1 className="sr-only">Bingo</h1>
        <Wordmark />
        <p className="lede">
          Crie uma sala, mande o link para a família e deixe o sorteio correr
          sozinho. Cada um marca a própria cartela no celular.
        </p>

        {lastRoom && (
          <Link className="btn btn--ghost" href={`/sala/${lastRoom}`}>
            Voltar para a sala {lastRoom}
          </Link>
        )}

        <p className="alert" role="alert">
          {error}
        </p>

        <form className="form" onSubmit={create} noValidate>
          <label className="field">
            <span className="field__label">Seu nome</span>
            <input
              ref={nameRef}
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
          <button className="btn btn--primary" disabled={busy !== null}>
            {busy === "create" ? "Criando a sala…" : "Criar sala"}
          </button>
        </form>

        <form className="form form--join" onSubmit={join} noValidate>
          <h2 className="form__title">Já te mandaram um código?</h2>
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
            <button className="btn btn--paper" disabled={busy !== null}>
              {busy === "join" ? "Entrando…" : "Entrar"}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
