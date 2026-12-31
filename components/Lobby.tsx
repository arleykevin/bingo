"use client";

// Sala de espera de quem joga: a cartela já está na mão, falta quem comanda começar.

import type { RoomView } from "@/lib/types";
import { Card } from "./Card";
import { Rules, Winners } from "./Draw";
import { Players } from "./Players";

const NO_MARKS: ReadonlySet<number> = new Set();

export function Lobby({
  view,
  you,
  onLeave,
}: {
  view: RoomView;
  you: NonNullable<RoomView["you"]>;
  onLeave: () => void;
}) {
  const count = view.players.length;

  return (
    <>
      <main className="stage stage--lobby">
        <section className="stack">
          <h1 className="title">{you.name}, sua cartela está pronta</h1>
          <Rules view={view} />
        </section>

        <section>
          <h2 className="sr-only">Sua cartela</h2>
          <Card card={you.card} marks={NO_MARKS} label="Sua cartela" />
          <p className="hint">
            Quando um número sair, toque nele para fechar a janelinha.
          </p>
        </section>

        <section>
          <h2 className="heading">
            Na sala <span className="heading__count">{count}</span>
          </h2>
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
      </main>

      <footer className="dock">
        <div className="dock__row">
          <p className="dock__wait" role="status">
            Esperando quem comanda começar o bingo.
          </p>
        </div>
      </footer>
    </>
  );
}
