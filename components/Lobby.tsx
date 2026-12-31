"use client";

import { useState } from "react";
import { SPEEDS, type Mode } from "@/lib/bingo";
import type { Action, RoomView } from "@/lib/types";
import { Card } from "./Card";
import { Icon } from "./Icon";
import { Players } from "./Players";
import type { Send } from "./Room";

const NO_MARKS: ReadonlySet<number> = new Set();

const MODE_LABEL: Record<Mode, string> = {
  full: "Cartela cheia",
  line: "Uma linha",
};

const SPEED_LABEL: Record<number, string> = {
  3000: "Rápido",
  5000: "Normal",
  8000: "Calmo",
};

function rulesText(view: RoomView): string {
  const how =
    view.mode === "full"
      ? "Bate quem fechar a cartela inteira."
      : "Bate quem fechar uma linha, coluna ou diagonal.";
  return `${how} Sai uma bola a cada ${view.intervalMs / 1000} segundos.`;
}

export function Lobby({
  view,
  send,
  onLeave,
}: {
  view: RoomView;
  send: Send;
  onLeave: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const host = view.you.host;
  const hostName = view.players.find((p) => p.host)?.name ?? "quem comanda";
  const count = view.players.length;

  async function run(action: Action) {
    setError(null);
    try {
      await send(action);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Algo deu errado.");
    }
  }

  async function start() {
    setBusy(true);
    await run({ type: "start" });
    setBusy(false);
  }

  const link = () => `${window.location.origin}/sala/${view.code}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link());
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setError(`Não consegui copiar. O link é ${link()}`);
    }
  }

  function whatsapp() {
    const text = `Vem jogar bingo comigo! Entra na sala ${view.code}: ${link()}`;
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
          <h1 className="sr-only">Sala {view.code}</h1>
          <p className="plate__code" aria-hidden="true">
            {[...view.code].map((letter, i) => (
              <span className="tile" key={i}>
                {letter}
              </span>
            ))}
          </p>
          <p className="plate__text">
            Este é o código da sala. Mande o link para quem vai jogar.
          </p>
          <div className="plate__actions">
            <button type="button" className="btn btn--paper" onClick={copy}>
              <Icon name={copied ? "check" : "copy"} />
              {copied ? "Link copiado" : "Copiar link"}
            </button>
            <button type="button" className="btn btn--paper" onClick={whatsapp}>
              <Icon name="send" />
              WhatsApp
            </button>
          </div>
        </section>

        <section>
          <h2 className="heading">
            Na sala <span className="heading__count">{count}</span>
          </h2>
          <Players
            view={view}
            onKick={
              host ? (id) => void run({ type: "kick", targetId: id }) : undefined
            }
          />
          {count === 1 && (
            <p className="hint">
              Só você por enquanto. Quem entrar pelo link aparece aqui.
            </p>
          )}
        </section>

        <section>
          <h2 className="heading">Regras da rodada</h2>
          {host ? (
            <>
              <fieldset className="seg">
                <legend>Como bate</legend>
                <div className="seg__options">
                  {(Object.keys(MODE_LABEL) as Mode[]).map((mode) => (
                    <label key={mode}>
                      <input
                        type="radio"
                        name="mode"
                        checked={view.mode === mode}
                        onChange={() =>
                          void run({
                            type: "settings",
                            mode,
                            intervalMs: view.intervalMs,
                          })
                        }
                      />
                      {MODE_LABEL[mode]}
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="seg">
                <legend>Ritmo do sorteio</legend>
                <div className="seg__options">
                  {SPEEDS.map((ms) => (
                    <label key={ms}>
                      <input
                        type="radio"
                        name="speed"
                        checked={view.intervalMs === ms}
                        onChange={() =>
                          void run({
                            type: "settings",
                            mode: view.mode,
                            intervalMs: ms,
                          })
                        }
                      />
                      {SPEED_LABEL[ms]} · {ms / 1000} s
                    </label>
                  ))}
                </div>
              </fieldset>
            </>
          ) : null}
          <p className="hint hint--flush">{rulesText(view)}</p>
        </section>

        <section>
          <h2 className="heading">Sua cartela</h2>
          <Card card={view.you.card} marks={NO_MARKS} label="Sua cartela" />
          <p className="hint">
            Quando um número sair, toque nele para fechar a janelinha.
          </p>
        </section>

        <button type="button" className="link" onClick={onLeave}>
          Sair da sala
        </button>
      </main>

      <footer className="dock">
        <p className="dock__note" role="alert">
          {error}
        </p>
        <div className="dock__row">
          {host ? (
            <button
              type="button"
              className="btn btn--primary btn--big"
              onClick={start}
              disabled={busy}
            >
              {busy ? "Começando…" : "Começar o bingo"}
            </button>
          ) : (
            <p className="dock__wait" role="status">
              Esperando {hostName} começar.
            </p>
          )}
        </div>
      </footer>
    </>
  );
}
