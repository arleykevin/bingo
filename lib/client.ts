// Lado do navegador: chamadas à API e o que fica guardado no aparelho.

import { useSyncExternalStore } from "react";
import type {
  Action,
  ActionResult,
  ApiErrorBody,
  RoomView,
  Session,
} from "./types";

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { ...init, cache: "no-store" });
  } catch {
    throw new ApiError("network", "Sem conexão com o jogo.", 0);
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const body = (data ?? {}) as Partial<ApiErrorBody>;
    throw new ApiError(
      body.code ?? "internal",
      body.error ?? "Algo deu errado. Tente de novo.",
      res.status,
    );
  }
  return data as T;
}

function auth(session: Session): Record<string, string> {
  return {
    "x-player-id": session.playerId,
    "x-player-token": session.token,
  };
}

function post(body: unknown, headers: Record<string, string> = {}): RequestInit {
  return {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  };
}

type Entry = { code: string; session: Session };

export const api = {
  create: () => request<Entry>("/api/rooms", post({})),
  join: (code: string, name: string) =>
    request<Entry>(`/api/rooms/${code}/join`, post({ name })),
  /** Sem sessão é o telão: recebe a sala só para olhar. */
  view: (code: string, session: Session | null, heartbeat: string | null) =>
    request<RoomView>(`/api/rooms/${code}`, {
      headers: !session
        ? {}
        : heartbeat === null
          ? auth(session)
          : { ...auth(session), "x-heartbeat": heartbeat },
    }),
  act: (code: string, session: Session, action: Action) =>
    request<ActionResult>(
      `/api/rooms/${code}/action`,
      post(action, auth(session)),
    ),
};

// ------------------------------------------------------- guardado no aparelho

export const KEYS = {
  name: "bingo:nome",
  sound: "bingo:som",
  last: "bingo:ultima-sala",
  lastAdmin: "bingo:ultimo-comando",
  session: (code: string) => `bingo:sala:${code}`,
  /** Guardada à parte: o mesmo aparelho pode comandar e também jogar. */
  admin: (code: string) => `bingo:comando:${code}`,
  marks: (code: string, round: number) => `bingo:marcas:${code}:${round}`,
};

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Navegador sem armazenamento (modo privado antigo): segue sem guardar.
  }
  listeners.forEach((listener) => listener());
}

/** `undefined` enquanto a página ainda não leu o aparelho (servidor/hidratação). */
export function useStored(key: string): string | null | undefined {
  return useSyncExternalStore(
    subscribe,
    () => readStored(key),
    () => undefined,
  );
}

export function parseSession(raw: string | null | undefined): Session | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<Session>;
    if (
      typeof value.playerId === "string" &&
      typeof value.token === "string" &&
      typeof value.name === "string"
    ) {
      return { playerId: value.playerId, token: value.token, name: value.name };
    }
  } catch {
    // sessão corrompida: trata como se não existisse
  }
  return null;
}

export function saveEntry(entry: Entry): void {
  writeStored(KEYS.session(entry.code), JSON.stringify(entry.session));
  writeStored(KEYS.name, entry.session.name);
  writeStored(KEYS.last, entry.code);
}

export function forgetRoom(code: string): void {
  writeStored(KEYS.session(code), null);
  if (readStored(KEYS.last) === code) writeStored(KEYS.last, null);
}

export function saveAdmin(entry: Entry): void {
  writeStored(KEYS.admin(entry.code), JSON.stringify(entry.session));
  writeStored(KEYS.lastAdmin, entry.code);
}

export function forgetAdmin(code: string): void {
  writeStored(KEYS.admin(code), null);
  if (readStored(KEYS.lastAdmin) === code) writeStored(KEYS.lastAdmin, null);
}

export function loadMarks(code: string, round: number): number[] {
  try {
    const value: unknown = JSON.parse(readStored(KEYS.marks(code, round)) ?? "[]");
    if (Array.isArray(value)) {
      return value.filter((n): n is number => Number.isInteger(n));
    }
  } catch {
    // marcações ilegíveis: começa do zero
  }
  return [];
}

export function saveMarks(code: string, round: number, marks: number[]): void {
  try {
    window.localStorage.setItem(KEYS.marks(code, round), JSON.stringify(marks));
  } catch {
    // sem armazenamento: as marcações valem só enquanto a página estiver aberta
  }
}

// ------------------------------------------------------------------- voz

const LETTER_NAMES: Record<string, string> = {
  B: "Bê",
  I: "I",
  N: "Ene",
  G: "Gê",
  O: "Ó",
};

export function speakBall(letter: string, n: number): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  const utterance = new SpeechSynthesisUtterance(
    `${LETTER_NAMES[letter] ?? letter}, ${n}`,
  );
  utterance.lang = "pt-BR";
  utterance.rate = 0.95;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
}

export const CODE_PATTERN = /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/;
