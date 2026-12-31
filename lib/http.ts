import { RoomError, type Auth } from "./rooms";
import { StoreUnavailableError, storeStumbles } from "./store";
import type { ApiErrorBody } from "./types";

function json(body: unknown, status: number): Response {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  // Para quem cuida do site: quantos pedidos ao armazenamento esta instância
  // já teve de repetir. Não aparece em tela nenhuma.
  const stumbles = storeStumbles();
  if (stumbles) headers["X-Armazenamento-Repetiu"] = stumbles;
  return Response.json(body, { status, headers });
}

/**
 * Resumo de um erro inesperado, para quem cuida do site achar a causa sem
 * abrir o registro do servidor. Endereços e sequências longas (que poderiam
 * ser uma chave) não saem.
 */
function hint(err: unknown): string {
  const text =
    err instanceof Error
      ? `${err.name}: ${err.message} @ ${(err.stack ?? "")
          .split("\n")
          .slice(1, 4)
          .map((line) => /at (?:async )?([\w.$<>]+)/.exec(line)?.[1] ?? "?")
          .join(" < ")}`
      : String(err);
  return text
    .replace(/https?:\/\/\S+/g, "(endereço)")
    .replace(/[A-Za-z0-9_-]{20,}/g, "(…)")
    .slice(0, 220);
}

/** Executa a operação e traduz erros em respostas que a tela sabe mostrar. */
export async function respond(fn: () => Promise<unknown>): Promise<Response> {
  try {
    return json(await fn(), 200);
  } catch (err) {
    let body: ApiErrorBody;
    let status = 500;
    if (err instanceof RoomError) {
      body = { error: err.message, code: err.code };
      status = err.status;
    } else if (err instanceof StoreUnavailableError) {
      // O motivo técnico fica no registro do servidor, para quem cuida do site.
      console.error(err.message);
      body = {
        error:
          "O jogo não conseguiu guardar a sala agora. Tente de novo em um instante.",
        code: "store_unavailable",
      };
      status = 503;
    } else {
      console.error(err);
      body = {
        error: "Algo deu errado no servidor. Tente de novo.",
        code: "internal",
        detail: hint(err),
      };
    }
    return json(body, status);
  }
}

export async function readBody(
  request: Request,
): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > 2000) {
    throw new RoomError("too_large", "Pedido grande demais.", 413);
  }
  try {
    const parsed: unknown = JSON.parse(text || "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // cai no erro abaixo
  }
  throw new RoomError("bad_request", "Pedido inválido.");
}

/** Sem identificação o pedido vem do telão, que só olha. */
export function readAuth(request: Request): Auth | null {
  const playerId = request.headers.get("x-player-id");
  if (!playerId) return null;
  return { playerId, token: request.headers.get("x-player-token") ?? "" };
}
