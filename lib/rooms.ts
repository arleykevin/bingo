import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import {
  DRAW_MODES,
  MODES,
  SPEEDS,
  TOTAL_BALLS,
  drawnCount,
  makeCard,
  missing,
  nextBallAt,
  shuffle,
  type Clock,
  type DrawMode,
  type Mode,
} from "./bingo";
import { getStore, StoreBusyError } from "./store";
import type {
  Action,
  ActionResult,
  Phase,
  RoomView,
  Session,
  WinRecord,
  WinnerView,
} from "./types";

// ------------------------------------------------------------------ modelo

type Player = {
  id: string;
  token: string;
  name: string;
  card: number[];
  joinedAt: number;
};

type Game = Clock & {
  /** As 75 bolas já embaralhadas. Nunca sai do servidor inteira. */
  sequence: number[];
  participants: string[];
  winner: WinnerView | null;
  /** Hora do último clique em "Sortear", para ignorar toque duplo. */
  lastDrawAt: number;
};

type Room = {
  code: string;
  /** Quem comanda a sala. Não tem cartela. */
  admin: { id: string; token: string };
  createdAt: number;
  mode: Mode;
  draw: DrawMode;
  intervalMs: number;
  prize: string;
  round: number;
  players: Player[];
  game: Game | null;
  history: WinRecord[];
};

type Presence = { at: number; left: number | null };
type Loaded = {
  room: Room;
  version: number;
  presence: Record<string, Presence>;
};

export type Auth = { playerId: string; token: string };

/** De qual das três telas vem o pedido. */
type Who =
  | { role: "admin" }
  | { role: "player"; player: Player }
  | { role: "display" };

export class RoomError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const MAX_PLAYERS = 60;
const NAME_MAX = 16;
const PRIZE_MAX = 60;
const HISTORY_MAX = 30;
const ONLINE_MS = 15_000;
const COUNTDOWN_MS = 5_000;
const MIN_DRAW_GAP_MS = 700;
/** Por quanto tempo uma mudança insiste quando outra instância grava antes. */
const RETRY_MS = 15_000;
// Só consoantes: o código nunca forma uma palavra sem querer.
const CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ";
const CODE_LENGTH = 4;

const rand = (maxExclusive: number) => randomInt(maxExclusive);

// ----------------------------------------------------------------- entrada

export function normalizeCode(input: unknown): string {
  const code = String(input ?? "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
  const valid =
    code.length === CODE_LENGTH &&
    [...code].every((ch) => CODE_ALPHABET.includes(ch));
  if (!valid) throw new RoomError("not_found", "Sala não encontrada.", 404);
  return code;
}

function cleanText(input: unknown, max: number): string {
  return String(input ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

function cleanName(input: unknown): string {
  const name = cleanText(input, NAME_MAX);
  if (!name) throw new RoomError("name_required", "Digite seu nome para entrar.");
  return name;
}

export function parseAction(body: Record<string, unknown>): Action {
  switch (body.type) {
    case "start":
    case "draw":
    case "pause":
    case "resume":
    case "bingo":
    case "restart":
    case "leave":
    case "close":
      return { type: body.type };
    case "settings": {
      const mode = body.mode as Mode;
      const draw = body.draw as DrawMode;
      const intervalMs = Number(body.intervalMs);
      if (
        !MODES.includes(mode) ||
        !DRAW_MODES.includes(draw) ||
        !SPEEDS.includes(intervalMs)
      ) {
        break;
      }
      return {
        type: "settings",
        mode,
        draw,
        intervalMs,
        prize: cleanText(body.prize, PRIZE_MAX),
      };
    }
    case "kick":
      if (typeof body.targetId !== "string") break;
      return { type: "kick", targetId: body.targetId };
  }
  throw new RoomError("bad_request", "Pedido inválido.");
}

// ---------------------------------------------------------------- helpers

function randomCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += CODE_ALPHABET[rand(CODE_ALPHABET.length)];
  }
  return code;
}

const newId = () => randomBytes(9).toString("base64url");
const newToken = () => randomBytes(24).toString("base64url");

function freshCard(taken: Player[]): number[] {
  const used = new Set(taken.map((p) => p.card.join(",")));
  for (;;) {
    const card = makeCard(rand);
    if (!used.has(card.join(","))) return card;
  }
}

function newPlayer(name: string, others: Player[], now: number): Player {
  const names = new Set(others.map((p) => p.name.toLocaleLowerCase("pt-BR")));
  let unique = name;
  for (let n = 2; names.has(unique.toLocaleLowerCase("pt-BR")); n++) {
    unique = `${name.slice(0, NAME_MAX - 2).trim()} ${n}`;
  }
  return {
    id: newId(),
    token: newToken(),
    name: unique,
    card: freshCard(others),
    joinedAt: now,
  };
}

function sameToken(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function authenticate(room: Room, auth: Auth | null): Who {
  if (auth) {
    if (auth.playerId === room.admin.id) {
      if (sameToken(auth.token, room.admin.token)) return { role: "admin" };
    } else {
      const player = room.players.find((p) => p.id === auth.playerId);
      const ok = sameToken(auth.token, player?.token ?? "");
      if (player && ok) return { role: "player", player };
    }
  }
  throw new RoomError("unauthorized", "Você não está mais nesta sala.", 401);
}

function phaseOf(room: Room, now: number): Phase {
  const game = room.game;
  if (!game) return "lobby";
  if (game.winner) return "finished";
  if (game.pausedAt !== null) return "paused";
  if (now < game.startedAt) return "countdown";
  return "playing";
}

function parsePresence(value: string): Presence | null {
  const [at, left] = value.split("|");
  const time = Number(at);
  if (!Number.isFinite(time)) return null;
  const count = Number(left);
  return {
    at: time,
    left: left !== "-" && Number.isInteger(count) ? count : null,
  };
}

function parseHeartbeat(value: string): number | null {
  const count = Number(value);
  return value !== "" && Number.isInteger(count) && count >= 0 && count <= 24
    ? count
    : null;
}

/**
 * Sem `fresh` a leitura pode ter até meio segundo: serve para mostrar a sala.
 * Para decidir alguma coisa (mudar a sala, recusar alguém), peça `fresh`.
 */
async function load(code: string, fresh = false): Promise<Loaded | null> {
  const stored = await getStore().read(code, fresh);
  if (!stored) return null;
  const room = JSON.parse(stored.data) as Partial<Room>;
  // Sala gravada por uma versão antiga do jogo: trata como se não existisse.
  if (!room.admin || !Array.isArray(room.history)) return null;
  const presence: Record<string, Presence> = {};
  for (const [id, value] of Object.entries(stored.presence)) {
    const parsed = parsePresence(value);
    if (parsed) presence[id] = parsed;
  }
  return { room: room as Room, version: stored.version, presence };
}

type Change = { save?: boolean; drop?: string[]; remove?: boolean };

const turns = new Map<string, Promise<void>>();

/**
 * Dentro desta instância, uma mudança por vez em cada sala. Sem a fila, dez
 * pessoas entrando juntas disputariam a mesma gravação e várias teriam de
 * tentar de novo. Entre instâncias diferentes, quem decide é o armazenamento.
 */
function inTurn<T>(code: string, job: () => Promise<T>): Promise<T> {
  const result = (turns.get(code) ?? Promise.resolve()).then(job);
  const tail = result.then(
    () => {},
    () => {},
  );
  turns.set(code, tail);
  void tail.then(() => {
    if (turns.get(code) === tail) turns.delete(code);
  });
  return result;
}

/**
 * Lê a sala, aplica a mudança e grava só se ninguém gravou no meio.
 * Se alguém gravou, lê de novo e reaplica.
 */
function mutate(
  code: string,
  change: (loaded: Loaded, now: number) => Change | void,
): Promise<Loaded | null> {
  return inTurn(code, () => mutateNow(code, change));
}

async function mutateNow(
  code: string,
  change: (loaded: Loaded, now: number) => Change | void,
): Promise<Loaded | null> {
  const store = getStore();
  // A primeira tentativa usa a leitura que esta instância já tem (até meio
  // segundo). Se a mudança for gravada, o armazenamento confere se a sala
  // ainda era aquela. Só vale ler de novo, na hora, quando a resposta seria
  // um "não" (regra quebrada, nada a gravar, sala não encontrada) ou quando a
  // gravação é recusada: assim ninguém é barrado por uma leitura velha.
  //
  // Quando duas instâncias disputam a mesma sala, a que perdeu a gravação lê
  // de novo e reaplica. Com muita gente entrando junto ela pode perder várias
  // vezes seguidas, então insiste por tempo (RETRY_MS), não por contagem.
  let fresh = false;
  const giveUpAt = Date.now() + RETRY_MS;
  for (let attempt = 0; attempt < 3 || Date.now() < giveUpAt; attempt++) {
    const loaded = await load(code, fresh);
    if (!loaded) {
      if (fresh) throw new RoomError("not_found", "Sala não encontrada.", 404);
      fresh = true;
      continue;
    }

    let result: Change;
    try {
      result = change(loaded, Date.now()) ?? {};
    } catch (err) {
      if (fresh || !(err instanceof RoomError)) throw err;
      fresh = true;
      continue;
    }
    if (result.remove) {
      await store.remove(code);
      return null;
    }
    if (result.save === false) {
      if (fresh) return loaded;
      fresh = true;
      continue;
    }
    let saved: boolean;
    try {
      saved = await store.write(
        code,
        JSON.stringify(loaded.room),
        loaded.version,
        result.drop,
      );
    } catch (err) {
      // Ocupado é "não gravei nada": vale como gravação recusada.
      if (!(err instanceof StoreBusyError)) throw err;
      saved = false;
    }
    if (saved) return { ...loaded, version: loaded.version + 1 };
    fresh = true;
  }
  throw new RoomError(
    "busy",
    "A sala está movimentada demais agora. Tente de novo.",
    503,
  );
}

function isOnline(loaded: Loaded, playerId: string, now: number): boolean {
  const seen = loaded.presence[playerId];
  return seen !== undefined && now - seen.at < ONLINE_MS;
}

function buildView(loaded: Loaded, who: Who, now: number): RoomView {
  const { room } = loaded;
  const game = room.game;
  const me = who.role === "player" ? who.player : null;
  const participants = new Set(game?.participants ?? []);
  const count = game ? drawnCount(game, now) : 0;

  return {
    code: room.code,
    role: who.role,
    phase: phaseOf(room, now),
    round: room.round,
    mode: room.mode,
    draw: room.draw,
    intervalMs: room.intervalMs,
    prize: room.prize,
    now,
    version: loaded.version,
    you: me && {
      id: me.id,
      name: me.name,
      playing: participants.has(me.id),
      card: me.card,
    },
    players: room.players.map((p) => {
      const playing = participants.has(p.id);
      let left: number | null = null;
      if (game && playing) {
        left =
          game.winner?.id === p.id ? 0 : (loaded.presence[p.id]?.left ?? null);
      }
      return {
        id: p.id,
        name: p.name,
        online: p.id === me?.id || isOnline(loaded, p.id, now),
        playing,
        left,
      };
    }),
    game: game && {
      startedAt: game.startedAt,
      drawn: game.sequence.slice(0, count),
      nextAt: nextBallAt(game, now),
      manual: game.manualCount !== null,
      exhausted: count >= TOTAL_BALLS && !game.winner,
      winner: game.winner,
    },
    history: room.history,
  };
}

// --------------------------------------------------------------- operações

/** Cria a sala. Quem cria comanda: não joga e não precisa de nome. */
export async function createRoom(): Promise<{ code: string; session: Session }> {
  const store = getStore();
  const now = Date.now();
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = randomCode();
    const room: Room = {
      code,
      admin: { id: newId(), token: newToken() },
      createdAt: now,
      mode: "full",
      draw: "manual",
      intervalMs: 5000,
      prize: "",
      round: 1,
      players: [],
      game: null,
      history: [],
    };
    if (await store.create(code, JSON.stringify(room))) {
      return {
        code,
        session: { playerId: room.admin.id, token: room.admin.token, name: "" },
      };
    }
  }
  throw new RoomError(
    "busy",
    "Não foi possível criar a sala agora. Tente de novo.",
    503,
  );
}

export async function joinRoom(
  codeInput: unknown,
  nameInput: unknown,
): Promise<{ code: string; session: Session }> {
  const code = normalizeCode(codeInput);
  const name = cleanName(nameInput);
  let session: Session | null = null;
  await mutate(code, ({ room }, now) => {
    if (room.players.length >= MAX_PLAYERS) {
      throw new RoomError("full", "Esta sala já está cheia.", 409);
    }
    const player = newPlayer(name, room.players, now);
    room.players.push(player);
    session = { playerId: player.id, token: player.token, name: player.name };
  });
  if (!session) throw new RoomError("busy", "Tente entrar de novo.", 503);
  return { code, session };
}

/**
 * Consulta periódica de cada tela. Sem identificação é o telão, que só olha.
 * `heartbeat` é o "faltam N" do jogador (ou vazio): quando vem, registra que
 * ele está online.
 */
export async function getView(
  codeInput: unknown,
  auth: Auth | null,
  heartbeat: string | null,
): Promise<RoomView> {
  const code = normalizeCode(codeInput);
  // A consulta comum aceita uma leitura de até meio segundo. Antes de dizer
  // "essa sala não existe" ou "você não está nela", confere com uma leitura
  // nova: quem acabou de criar ou de entrar pode ter sido atendido por outra
  // instância, e esta ainda não saberia.
  let loaded = (await load(code)) ?? (await load(code, true));
  if (!loaded) throw new RoomError("not_found", "Sala não encontrada.", 404);
  const now = Date.now();
  if (!auth) return buildView(loaded, { role: "display" }, now);

  let who: Who;
  try {
    who = authenticate(loaded.room, auth);
  } catch {
    loaded = await load(code, true);
    if (!loaded) throw new RoomError("not_found", "Sala não encontrada.", 404);
    who = authenticate(loaded.room, auth);
  }
  if (who.role === "player" && heartbeat !== null) {
    const left = parseHeartbeat(heartbeat);
    await getStore().touch(code, who.player.id, `${now}|${left ?? "-"}`);
    loaded.presence[who.player.id] = { at: now, left };
  }
  return buildView(loaded, who, now);
}

export async function act(
  codeInput: unknown,
  auth: Auth | null,
  action: Action,
): Promise<ActionResult> {
  const code = normalizeCode(codeInput);
  // Hora em que o pedido chegou, antes de esperar a vez na fila da sala.
  const arrived = Date.now();
  let bingo: ActionResult["bingo"];

  const loaded = await mutate(code, ({ room }, now): Change | void => {
    const who = authenticate(room, auth);
    const phase = phaseOf(room, now);
    const game = room.game;
    const needAdmin = () => {
      if (who.role !== "admin") {
        throw new RoomError(
          "forbidden",
          "Só quem comanda a sala pode fazer isso.",
          403,
        );
      }
    };
    const needPlayer = (): Player => {
      if (who.role !== "player") {
        throw new RoomError(
          "forbidden",
          "Isso é só para quem joga com cartela.",
          403,
        );
      }
      return who.player;
    };

    switch (action.type) {
      case "settings":
        needAdmin();
        if (phase !== "lobby") {
          throw new RoomError("started", "A rodada já começou.", 409);
        }
        room.mode = action.mode;
        room.draw = action.draw;
        room.intervalMs = action.intervalMs;
        room.prize = action.prize;
        return;

      case "start": {
        needAdmin();
        if (phase !== "lobby") {
          throw new RoomError("started", "A rodada já começou.", 409);
        }
        if (room.players.length === 0) {
          throw new RoomError(
            "empty",
            "Ninguém entrou na sala ainda. Mande o link para a turma.",
            409,
          );
        }
        const manual = room.draw === "manual";
        room.game = {
          // No clique não há contagem: a rodada abre e espera o primeiro toque.
          startedAt: manual ? now : now + COUNTDOWN_MS,
          intervalMs: room.intervalMs,
          pausedAt: null,
          ballsAtEnd: null,
          manualCount: manual ? 0 : null,
          lastDrawAt: 0,
          sequence: shuffle(
            Array.from({ length: TOTAL_BALLS }, (_, i) => i + 1),
            rand,
          ),
          participants: room.players.map((p) => p.id),
          winner: null,
        };
        return;
      }

      case "draw":
        needAdmin();
        if (!game || game.manualCount === null) {
          throw new RoomError(
            "not_manual",
            "Nesta rodada as bolas saem sozinhas.",
            409,
          );
        }
        if (game.winner) {
          throw new RoomError("finished", "A rodada já terminou.", 409);
        }
        // Toque duplo (ou dois aparelhos no comando) não tira duas bolas de vez.
        // Vale a hora em que cada pedido chegou: com a gravação lenta, o
        // segundo toque esperaria na fila e pareceria um toque novo.
        if (
          game.manualCount >= TOTAL_BALLS ||
          arrived - game.lastDrawAt < MIN_DRAW_GAP_MS
        ) {
          return { save: false };
        }
        game.manualCount += 1;
        game.lastDrawAt = arrived;
        return;

      case "pause":
        needAdmin();
        if (
          !game ||
          game.manualCount !== null ||
          (phase !== "playing" && phase !== "countdown")
        ) {
          return { save: false };
        }
        game.pausedAt = now;
        return;

      case "resume":
        needAdmin();
        if (!game || game.pausedAt === null || phase !== "paused") {
          return { save: false };
        }
        // Empurra o relógio para frente pelo tempo que ficou parado.
        game.startedAt += now - game.pausedAt;
        game.pausedAt = null;
        return;

      case "bingo": {
        const me = needPlayer();
        if (!game) {
          throw new RoomError("not_playing", "A rodada ainda não começou.", 409);
        }
        if (game.winner) {
          const mine = game.winner.id === me.id;
          throw new RoomError(
            "finished",
            mine ? "Você já bateu!" : `${game.winner.name} bateu primeiro.`,
            409,
          );
        }
        if (!game.participants.includes(me.id)) {
          throw new RoomError(
            "spectator",
            "Você entra na próxima rodada.",
            403,
          );
        }
        // Quem decide é o servidor: confere a cartela contra o que já saiu,
        // sem confiar nas marcações do aparelho.
        const count = drawnCount(game, now);
        const drawn = new Set(game.sequence.slice(0, count));
        const left = missing(me.card, (n) => drawn.has(n), room.mode);
        if (left > 0) {
          bingo = { ok: false, missing: left };
          return { save: false };
        }
        game.winner = {
          id: me.id,
          name: me.name,
          card: me.card,
          balls: count,
        };
        game.ballsAtEnd = count;
        room.history.push({
          round: room.round,
          name: me.name,
          balls: count,
          mode: room.mode,
          prize: room.prize,
        });
        if (room.history.length > HISTORY_MAX) room.history.shift();
        bingo = { ok: true, missing: 0 };
        return;
      }

      case "restart": {
        needAdmin();
        if (!game) return { save: false };
        room.game = null;
        room.round += 1;
        const dealt: Player[] = [];
        for (const player of room.players) {
          player.card = freshCard(dealt);
          dealt.push(player);
        }
        return;
      }

      case "kick": {
        needAdmin();
        const before = room.players.length;
        room.players = room.players.filter((p) => p.id !== action.targetId);
        if (room.players.length === before) return { save: false };
        return { drop: [action.targetId] };
      }

      case "close":
        needAdmin();
        return { remove: true };

      case "leave": {
        const me = needPlayer();
        room.players = room.players.filter((p) => p.id !== me.id);
        return { drop: [me.id] };
      }
    }
  });

  if (!loaded || action.type === "leave" || action.type === "close") {
    return { view: null, bingo };
  }
  return {
    view: buildView(loaded, authenticate(loaded.room, auth), Date.now()),
    bingo,
  };
}
