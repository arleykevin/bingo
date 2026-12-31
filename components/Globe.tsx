"use client";

import { useEffect, useRef } from "react";
import { TOTAL_BALLS } from "@/lib/bingo";

/**
 * O globo do sorteio: uma gaiola girando com as bolinhas que ainda não saíram.
 * É só enfeite. Quem decide a bola é o servidor; aqui aparecem números que
 * ainda estão no jogo, sem revelar qual será o próximo.
 */

const MAX_PIECES = 9;
const BOX = 128; // o desenho é feito numa caixa de 128 e ampliado para o tamanho real
const CX = 56;
const CY = 54;
const R = 50;
const PIECE_R = 10;
const WALL = R - 2.5 - PIECE_R; // até onde o centro de uma bolinha pode ir
const GRAVITY = 560;
const STEP = 1 / 120;

type Piece = {
  n: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
};

type Sim = {
  pieces: Piece[];
  running: boolean;
  nextAt: number | null;
  /** Até quando o globo gira forte depois de uma bola tirada no clique. */
  burstUntil: number;
  theta: number;
  omega: number;
  quiet: number;
  wake: () => void;
};

type Palette = {
  frame: string;
  inside: string;
  wire: string;
  piece: string;
  pieceEdge: string;
  ink: string;
  font: string;
};

function readPalette(el: Element): Palette {
  const css = getComputedStyle(el);
  const pick = (name: string, fallback: string) =>
    css.getPropertyValue(name).trim() || fallback;
  return {
    frame: pick("--blue-900", "#0e2270"),
    inside: pick("--blue-800", "#152e8c"),
    wire: pick("--blue-200", "#c9d6ff"),
    piece: pick("--paper", "#fafbff"),
    pieceEdge: pick("--paper-edge", "#bcc8ec"),
    ink: pick("--ink", "#101b4d"),
    font: css.fontFamily || "sans-serif",
  };
}

function spawn(n: number, scattered: boolean): Piece {
  // Espalhadas no começo; depois, as novas entram pelo alto.
  const angle = Math.random() * Math.PI * 2;
  const dist = Math.sqrt(Math.random()) * WALL * (scattered ? 0.9 : 0.4);
  return {
    n,
    x: Math.cos(angle) * dist,
    y: scattered ? Math.sin(angle) * dist : -WALL * 0.5 + Math.sin(angle) * dist * 0.4,
    vx: (Math.random() - 0.5) * 120,
    vy: (Math.random() - 0.5) * 120,
    angle: Math.random() * Math.PI * 2,
  };
}

/** Mantém no globo só números que ainda não saíram. Diz se algo mudou. */
function syncPieces(sim: Sim, drawn: readonly number[]): boolean {
  const out = new Set(drawn);
  const before = sim.pieces.length;
  const first = before === 0;
  sim.pieces = sim.pieces.filter((p) => !out.has(p.n));
  const want = Math.min(MAX_PIECES, TOTAL_BALLS - out.size);
  if (sim.pieces.length >= want) return sim.pieces.length !== before;

  const shown = new Set(sim.pieces.map((p) => p.n));
  const pool: number[] = [];
  for (let n = 1; n <= TOTAL_BALLS; n++) {
    if (!out.has(n) && !shown.has(n)) pool.push(n);
  }
  while (sim.pieces.length < want && pool.length > 0) {
    const [n] = pool.splice(Math.floor(Math.random() * pool.length), 1);
    sim.pieces.push(spawn(n, first));
  }
  return true;
}

/** Um passo da física. Devolve o quanto as bolinhas ainda se mexem. */
function step(sim: Sim, energy: number, dt: number): number {
  const pieces = sim.pieces;
  let motion = 0;
  // Com o globo parado o ar "engrossa", para a pilha assentar sem tremer.
  const drag = energy > 0 ? 0.35 : 3.5;

  for (const p of pieces) {
    p.vy += GRAVITY * dt;
    p.vx *= 1 - drag * dt;
    p.vy *= 1 - drag * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.angle += (p.vx / PIECE_R) * dt * 0.7;

    const dist = Math.hypot(p.x, p.y);
    if (dist > WALL) {
      const nx = p.x / dist;
      const ny = p.y / dist;
      p.x = nx * WALL;
      p.y = ny * WALL;
      const along = p.vx * nx + p.vy * ny;
      if (along > 0) {
        // Quica na parede e perde um pouco da velocidade de lado;
        // encostando devagar, só para.
        const bounce = along > 45 ? 1.5 : 1;
        p.vx = (p.vx - bounce * along * nx) * 0.94;
        p.vy = (p.vy - bounce * along * ny) * 0.94;
      }
      // A gaiola girando joga para cima as bolinhas encostadas nela.
      if (energy > 0 && ny > -0.2 && Math.random() < energy * 2.6 * dt) {
        p.vy = -(200 + Math.random() * 150) * (0.65 + 0.35 * energy);
        p.vx += (Math.random() - 0.5) * 190;
      }
    }
  }

  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const a = pieces[i];
      const b = pieces[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist === 0 || dist >= PIECE_R * 2) continue;
      const nx = dx / dist;
      const ny = dy / dist;
      const overlap = (PIECE_R * 2 - dist) / 2;
      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;
      const closing = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (closing < 0) {
        // Batida forte quica; encosto leve só anula a aproximação.
        const push = -closing * (closing < -45 ? 0.9 : 0.5);
        a.vx -= nx * push;
        a.vy -= ny * push;
        b.vx += nx * push;
        b.vy += ny * push;
      }
    }
  }

  for (const p of pieces) motion = Math.max(motion, Math.hypot(p.vx, p.vy));
  return motion;
}

function draw(ctx: CanvasRenderingContext2D, sim: Sim, colors: Palette) {
  ctx.clearRect(0, 0, BOX, BOX);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Pés e base, atrás da gaiola.
  ctx.strokeStyle = colors.frame;
  ctx.fillStyle = colors.frame;
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.moveTo(CX - R - 2, CY);
  ctx.lineTo(CX - R + 8, 116);
  ctx.moveTo(CX + R + 2, CY);
  ctx.lineTo(CX + R - 8, 116);
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(CX - R - 4, 113, R * 2 + 8, 10, 5);
  ctx.fill();

  // Fundo escuro da gaiola, para as bolinhas brancas aparecerem.
  ctx.fillStyle = colors.inside;
  ctx.beginPath();
  ctx.arc(CX, CY, R, 0, Math.PI * 2);
  ctx.fill();

  // Arames: quatro aros que passam pelos dois eixos. Girando, cada um vira uma
  // elipse que abre e fecha; a metade da frente é desenhada por cima das bolas.
  const rings = Array.from({ length: 4 }, (_, k) => {
    const phi = sim.theta + (k * Math.PI) / 4;
    return {
      ry: Math.max(0.01, R * Math.abs(Math.cos(phi))),
      upperInFront: Math.sin(2 * phi) > 0,
    };
  });
  const wires = (front: boolean) => {
    ctx.strokeStyle = colors.wire;
    ctx.lineWidth = front ? 1.9 : 1.4;
    ctx.globalAlpha = front ? 0.9 : 0.3;
    for (const ring of rings) {
      const upper = ring.upperInFront === front;
      ctx.beginPath();
      ctx.ellipse(CX, CY, R, ring.ry, 0, upper ? Math.PI : 0, upper ? Math.PI * 2 : Math.PI);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  };

  wires(false);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const p of sim.pieces) {
    ctx.save();
    ctx.translate(CX + p.x, CY + p.y);
    ctx.fillStyle = colors.piece;
    ctx.beginPath();
    ctx.arc(0, 0, PIECE_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = colors.pieceEdge;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.rotate(p.angle);
    ctx.fillStyle = colors.ink;
    ctx.font = `700 ${p.n < 10 ? 12.5 : 10.5}px ${colors.font}`;
    ctx.fillText(String(p.n), 0, 0.6);
    ctx.restore();
  }

  wires(true);

  // Aro de fora, eixos e manivela.
  ctx.strokeStyle = colors.wire;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(CX, CY, R, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = colors.frame;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(CX + side * (R + 1), CY, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  const handleY = CY + Math.sin(sim.theta) * 10;
  ctx.strokeStyle = colors.frame;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(CX + R + 3, CY);
  ctx.lineTo(CX + R + 9, CY);
  ctx.lineTo(CX + R + 9, handleY);
  ctx.stroke();
  ctx.strokeStyle = colors.piece;
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(CX + R + 9, handleY);
  ctx.lineTo(CX + R + 16, handleY);
  ctx.stroke();
}

export function Globe({
  drawn,
  running,
  nextAt,
  burstOnDraw = false,
}: {
  /** Números que já saíram. */
  drawn: readonly number[];
  /** O sorteio está correndo (não está pausado nem acabou). */
  running: boolean;
  /** Hora da próxima bola no relógio deste aparelho, se houver. */
  nextAt: number | null;
  /** Sorteio no clique: sem hora marcada, o globo sacode quando a bola sai. */
  burstOnDraw?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const simRef = useRef<Sim>({
    pieces: [],
    running: false,
    nextAt: null,
    burstUntil: 0,
    theta: 0.4,
    omega: 0,
    quiet: 0,
    wake: () => {},
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const sim = simRef.current;
    const colors = readPalette(canvas);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const fit = () => {
      const size = canvas.clientWidth;
      if (size === 0) return;
      const pixels = Math.round(size * Math.min(window.devicePixelRatio || 1, 3));
      if (canvas.width !== pixels) {
        canvas.width = pixels;
        canvas.height = pixels;
      }
      ctx.setTransform(pixels / BOX, 0, 0, pixels / BOX, 0, 0);
    };
    const paint = () => {
      fit();
      draw(ctx, sim, colors);
    };

    if (still) {
      // Sem animação: as bolinhas assentam fora da tela e o globo fica parado.
      sim.wake = () => {
        for (let i = 0; i < 360; i++) step(sim, 0, STEP);
        paint();
      };
      sim.wake();
      const observer = new ResizeObserver(paint);
      observer.observe(canvas);
      return () => {
        observer.disconnect();
        sim.wake = () => {};
      };
    }

    let frame = 0;
    let last = 0;
    let carry = 0;

    const tick = (now: number) => {
      frame = 0;
      const elapsed = Math.min(0.05, last === 0 ? STEP : (now - last) / 1000);
      last = now;

      // Perto da hora da bola o globo acelera; depois dela, acalma.
      let rush = 0;
      if (sim.running) {
        const clock = Date.now();
        if (sim.nextAt !== null) {
          const left = sim.nextAt - clock;
          if (left < 1200 && left > -900) rush = Math.min(1, 1 - left / 1200);
        }
        if (sim.burstUntil > clock) {
          rush = Math.max(rush, Math.min(1, (sim.burstUntil - clock) / 500));
        }
      }
      const energy = sim.running ? 0.5 + rush * 1.1 : 0;
      const targetOmega = sim.running ? 1.15 + rush * 4.2 : 0;
      sim.omega += (targetOmega - sim.omega) * Math.min(1, elapsed * 4);
      sim.theta = (sim.theta + sim.omega * elapsed) % (Math.PI * 2);

      let motion = 0;
      carry += elapsed;
      while (carry >= STEP) {
        motion = step(sim, energy, STEP);
        carry -= STEP;
      }
      draw(ctx, sim, colors);

      // Pausado e com tudo assentado: para de redesenhar até algo mudar.
      const settled = !sim.running && motion < 14 && sim.omega < 0.02;
      sim.quiet = settled ? sim.quiet + elapsed : 0;
      if (sim.quiet < 0.8 && !document.hidden) frame = requestAnimationFrame(tick);
    };

    const wake = () => {
      sim.quiet = 0;
      if (frame === 0 && !document.hidden) {
        last = 0;
        frame = requestAnimationFrame(tick);
      }
    };
    sim.wake = wake;

    const observer = new ResizeObserver(() => {
      fit();
      draw(ctx, sim, colors);
    });
    observer.observe(canvas);
    document.addEventListener("visibilitychange", wake);
    fit();
    wake();

    return () => {
      cancelAnimationFrame(frame);
      frame = 0;
      observer.disconnect();
      document.removeEventListener("visibilitychange", wake);
      sim.wake = () => {};
    };
  }, []);

  const seen = useRef(drawn.length);
  useEffect(() => {
    const sim = simRef.current;
    const grew = drawn.length > seen.current;
    seen.current = drawn.length;
    if (grew && burstOnDraw) sim.burstUntil = Date.now() + 1000;
    if (syncPieces(sim, drawn) || grew) sim.wake();
  }, [drawn, burstOnDraw]);

  useEffect(() => {
    const sim = simRef.current;
    sim.running = running;
    sim.nextAt = nextAt;
    sim.wake();
  }, [running, nextAt]);

  return <canvas ref={canvasRef} className="globe" aria-hidden="true" />;
}
