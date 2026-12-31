import type { Metadata } from "next";
import { Suspense } from "react";
import Room from "@/components/Room";
import { TopBar } from "@/components/TopBar";

export const metadata: Metadata = {
  title: "Sala de bingo",
  description: "Entre na sala, pegue a sua cartela e jogue com a turma.",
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
      <Room />
    </Suspense>
  );
}
