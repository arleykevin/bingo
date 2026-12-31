"use client";

import Link from "next/link";
import { KEYS, useStored, writeStored } from "@/lib/client";
import { Icon } from "./Icon";

export function TopBar({ code, people }: { code?: string; people?: number }) {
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
    <header className="topbar">
      <Link href="/" className="topbar__brand">
        Bingo
      </Link>
      {code && (
        <p className="topbar__room">
          Sala <strong>{code}</strong>
          {people !== undefined && (
            <span>
              {" · "}
              {people} {people === 1 ? "pessoa" : "pessoas"}
            </span>
          )}
        </p>
      )}
      {code && (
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
      )}
    </header>
  );
}
