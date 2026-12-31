"use client";

import Link from "next/link";
import { KEYS, useStored, writeStored } from "@/lib/client";
import { Icon } from "./Icon";

/** Liga e desliga a voz que canta os números neste aparelho. */
export function SoundToggle() {
  const sound = useStored(KEYS.sound) === "1";

  function toggleSound() {
    const next = !sound;
    writeStored(KEYS.sound, next ? "1" : null);
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      // Falar no próprio toque é o que libera a voz nos celulares.
      if (next) {
        const hello = new SpeechSynthesisUtterance("Vou cantar os números.");
        hello.lang = "pt-BR";
        window.speechSynthesis.speak(hello);
      }
    }
  }

  return (
    <button
      type="button"
      className="iconbtn"
      aria-pressed={sound}
      aria-label="Cantar os números em voz alta"
      title={sound ? "Voz ligada" : "Voz desligada"}
      onClick={toggleSound}
    >
      <Icon name={sound ? "soundOn" : "soundOff"} />
    </button>
  );
}

export function TopBar({
  code,
  people,
  tag,
  onLeave,
}: {
  code?: string;
  people?: number;
  /** Marca a tela de quem comanda. */
  tag?: string;
  /** Mostra o botão de sair da sala (tela de quem joga). */
  onLeave?: () => void;
}) {
  return (
    <header className="topbar">
      <Link href="/" className="topbar__brand">
        Bingo
      </Link>
      {tag && <span className="tag topbar__tag">{tag}</span>}
      {code && (
        <p className="topbar__room">
          Sala <strong>{code}</strong>
          {people !== undefined && (
            <span className="topbar__people">
              {" · "}
              {people} {people === 1 ? "pessoa" : "pessoas"}
            </span>
          )}
        </p>
      )}
      {code && <SoundToggle />}
      {onLeave && (
        <button
          type="button"
          className="iconbtn"
          aria-label="Sair da sala"
          title="Sair da sala"
          onClick={onLeave}
        >
          <Icon name="leave" />
        </button>
      )}
    </header>
  );
}
