import { RoomError, type Auth } from "./rooms";
import { StoreUnavailableError } from "./store";
import type { ApiErrorBody } from "./types";

function json(body: unknown, status: number): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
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
