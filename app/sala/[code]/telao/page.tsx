import type { Metadata } from "next";
import { Suspense } from "react";
import Telao from "@/components/Telao";

export const metadata: Metadata = {
  title: "Telão do bingo",
  description: "Acompanhe as bolas, o prêmio e quem está perto de bater.",
};

export default function Page() {
  // O código da sala só existe na hora do acesso; até lá mostra a tela vazia.
  return (
    <Suspense fallback={<div className="tv" data-phase="loading" />}>
      <Telao />
    </Suspense>
  );
}
