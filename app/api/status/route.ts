import { connection } from "next/server";
import { storeStatus } from "@/lib/store";

/**
 * Para quem publica o site: mostra onde as salas estão sendo guardadas e se o
 * armazenamento está respondendo. Não revela chave nenhuma.
 */
export async function GET() {
  // Sem isso a resposta seria montada uma vez só, na hora de construir o site.
  await connection();
  return Response.json(await storeStatus(), {
    headers: { "Cache-Control": "no-store" },
  });
}
