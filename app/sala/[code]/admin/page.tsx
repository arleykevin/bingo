import type { Metadata } from "next";
import { Suspense } from "react";
import Admin from "@/components/Admin";
import { TopBar } from "@/components/TopBar";

export const metadata: Metadata = {
  title: "Comando do bingo",
  description: "Monte a rodada, tire as bolas e veja quem bateu.",
};

export default function Page() {
  // O código da sala só existe na hora do acesso; até lá mostra a moldura.
  return (
    <Suspense
      fallback={
        <div className="app">
          <TopBar />
        </div>
      }
    >
      <Admin />
    </Suspense>
  );
}
