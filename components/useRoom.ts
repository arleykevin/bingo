"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api } from "@/lib/client";
import type { Action, ActionResult, RoomView, Session } from "@/lib/types";

export type Snap = {
  view: RoomView;
  /** Relógio deste aparelho quando a resposta chegou. */
  receivedAt: number;
};

export type Send = (action: Action) => Promise<ActionResult>;

const POLL_MS = 2000;
const POLL_MANUAL_MS = 1000;

function delayFor(view: RoomView): number {
  const game = view.game;
  // Consulta logo depois de cada bola, para todos verem quase juntos.
  if (game?.nextAt) {
    return Math.max(250, Math.min(POLL_MS, game.nextAt - view.now + 150));
  }
  // No clique não há hora marcada: pergunta mais vezes para a bola aparecer logo.
  if (game?.manual && view.phase === "playing") return POLL_MANUAL_MS;
  return POLL_MS;
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : "Algo deu errado. Tente de novo.";
}

/**
 * Quando a sala muda de momento (começou a rodada, alguém bateu), a novidade
 * aparece no alto da página: volta para lá, senão quem rolou a tela não vê.
 */
export function useScrollTopOn(view: RoomView | undefined) {
  const moment = !view
    ? ""
    : view.phase === "lobby"
      ? `sala-${view.round}`
      : `rodada-${view.round}-${view.game?.winner ? "fim" : "jogo"}`;
  const last = useRef(moment);

  useEffect(() => {
    if (last.current !== "" && last.current !== moment) window.scrollTo(0, 0);
    last.current = moment;
  }, [moment]);
}

/** Não deixa a tela apagar enquanto a sala estiver aberta (telão, comando, cartela). */
export function useAwake() {
  useEffect(() => {
    if (!("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;

    const hold = async () => {
      if (stopped || document.hidden || lock) return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (stopped) {
          void next.release();
          return;
        }
        lock = next;
        next.addEventListener("release", () => {
          if (lock === next) lock = null;
        });
      } catch {
        // Bateria fraca ou navegador que não deixa: a tela apaga como sempre.
      }
    };

    void hold();
    document.addEventListener("visibilitychange", hold);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", hold);
      void lock?.release();
    };
  }, []);
}

/**
 * Mantém a tela em dia com a sala. Com sessão é o comando ou um jogador;
 * sem sessão é o telão, que só acompanha.
 */
export function useRoom(code: string, session: Session | null) {
  const [snap, setSnap] = useState<Snap | null>(null);
  const [fatal, setFatal] = useState<ApiError | null>(null);
  const [offline, setOffline] = useState(false);
  const leftRef = useRef<number | null>(null);
  // Respostas podem chegar fora de ordem: só vale a do pedido mais novo.
  const order = useRef({ issued: 0, applied: 0, version: 0 });

  const accept = useCallback((issued: number, view: RoomView) => {
    if (issued < order.current.applied) return;
    // Uma consulta pode ser atendida por um servidor que ainda não soube da
    // última mudança. A tela não volta no tempo: espera a próxima resposta.
    if (view.version < order.current.version) return;
    order.current.applied = issued;
    order.current.version = view.version;
    setSnap({ view, receivedAt: Date.now() });
  }, []);

  useEffect(() => {
    let stopped = false;
    let running = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastBeat = 0;
    let lastValue: string | null = null;

    const schedule = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(tick, ms);
    };

    async function tick() {
      // Aba escondida ou tela bloqueada: para de consultar até voltar.
      if (stopped || running || document.hidden) return;
      running = true;
      const value = leftRef.current === null ? "" : String(leftRef.current);
      const beat = Date.now() - lastBeat > 5000 || value !== lastValue;
      const issued = ++order.current.issued;
      try {
        const view = await api.view(code, session, beat ? value : null);
        if (stopped) return;
        if (beat) {
          lastBeat = Date.now();
          lastValue = value;
        }
        accept(issued, view);
        setOffline(false);
        schedule(delayFor(view));
      } catch (err) {
        if (stopped) return;
        if (
          err instanceof ApiError &&
          (err.status === 401 || err.status === 404)
        ) {
          setFatal(err);
          return;
        }
        setOffline(true);
        schedule(3000);
      } finally {
        running = false;
      }
    }

    const onVisible = () => {
      if (!document.hidden) schedule(0);
    };
    document.addEventListener("visibilitychange", onVisible);
    void tick();

    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [code, session, accept]);

  const send: Send = useCallback(
    async (action) => {
      if (!session) {
        throw new ApiError("forbidden", "Esta tela é só para olhar.", 403);
      }
      const issued = ++order.current.issued;
      const result = await api.act(code, session, action);
      if (result.view) accept(issued, result.view);
      return result;
    },
    [code, session, accept],
  );

  const reportLeft = useCallback((left: number | null) => {
    leftRef.current = left;
  }, []);

  return { snap, fatal, offline, send, reportLeft };
}
