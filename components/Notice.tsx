import Link from "next/link";
import type { ReactNode } from "react";
import { TopBar } from "./TopBar";

/** Tela de aviso: um título, uma explicação e o que fazer em seguida. */
export function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="stage stage--narrow">
      <h1 className="title">{title}</h1>
      {children}
    </main>
  );
}

export function cleanCode(input: unknown): string {
  return String(input ?? "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
}

export function BadCode() {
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
