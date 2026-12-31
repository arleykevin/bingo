import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import {
  MODES,
  SPEEDS,
  TOTAL_BALLS,
  drawnCount,
  makeCard,
  missing,
  nextBallAt,
  shuffle,
  type Clock,
  type Mode,
} from "./bingo";
import { getStore } from "./store";
import type {
  Action,
  ActionResult,
  Phase,
  RoomView,
  Session,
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
};

type Room = {
  code: string;
  hostId: string;
  createdAt: number;
  mode: Mode;
  intervalMs: number;
  round: number;
  players: Player[];
  game: Game | null;
};

type Presence = { at: number; left: number | null };
type Loaded = {
  room: Room;
  version: number;
  presence: Record<string, Presence>;
};

export type Auth = { playerId: string; token: string };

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
const ONLINE_MS = 15_000;
const HOST_AWAY_MS = 45_000;
const COUNTDOWN_MS = 5_000;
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

function cleanName(input: unknown): string {
  const name = String(input ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, NAME_MAX)
    .trim();
  if (!name) throw new RoomError("name_required", "Digite seu nome para entrar.");
  return name;
}

export function parseAction(body: Record<string, unknown>): Action {
  switch (body.type) {
    case "start":
    case "pause":
    case "resume":
    case "bingo":
    case "restart":
    case "leave":
      return { type: body.type };
    case "settings": {
      const mode = body.mode as Mode;
      const intervalMs = Number(body.intervalMs);
      if (!MODES.includes(mode) || !SPEEDS.includes(intervalMs)) break;
      return { type: "settings", mode, intervalMs };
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
    id: randomBytes(9).toString("base64url"),
    token: randomBytes(24).toString("base64url"),
    name: unique,
    card: freshCard(others),
    joinedAt: now,
  };
}

function authenticate(room: Room, auth: Auth): Player {
  const player = room.players.find((p) => p.id === auth.playerId);
  const given = Buffer.from(auth.token);
  const expected = Buffer.from(player?.token ?? "");
  const ok =
    player !== undefined &&
    given.length === expected.length &&
    timingSafeEqual(given, expected);
  if (!ok) {
    throw new RoomError("unauthorized", "Você não está mais nesta sala.", 401);
  }
  return player;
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

async function load(code: string): Promise<Loaded | null> {
  const stored = await getStore().read(code);
  if (!stored) return null;
  const presence: Record<string, Presence> = {};
  for (const [id, value] of Object.entries(stored.presence)) {
    const parsed = parsePresence(value);
    if (parsed) presence[id] = parsed;
  }
  return {
    room: JSON.parse(stored.data) as Room,
    version: stored.version,
    presence,
  };
}

type Change = { save?: boolean; drop?: string[]; remove?: boolean };

/**
 * Lê a sala, aplica a mudança e grava só se ninguém gravou no meio.
 * Se alguém gravou, lê de novo e reaplica.
 */
async function mutate(
  code: string,
  change: (loaded: Loaded, now: number) => Change | void,
): Promise<Loaded | null> {
  const store = getStore();
  for (let attempt = 0; attempt < 8; attempt++) {
    const loaded = await load(code);
    if (!loaded) throw new RoomError("not_found", "Sala não encontrada.", 404);
    const result = change(loaded, Date.now()) ?? {};
    if (result.remove) {
      await store.remove(code);
      return null;
    }
    if (result.save === false) return loaded;
    const saved = await store.write(
      code,
      JSON.stringify(loaded.room),
      loaded.version,
      result.drop,
    );
    if (saved) return { ...loaded, version: loaded.version + 1 };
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

/** Se quem criou a sala sumiu, quem está presente assume para a sala não travar. */
function canTakeOver(loaded: Loaded, playerId: string, now: number): boolean {
  const { room } = loaded;
  if (room.hostId === playerId) return false;
  const phase = phaseOf(room, now);
  if (phase !== "lobby" && phase !== "finished") return false;
  if (!isOnline(loaded, playerId, now)) return false;
  const host = room.players.find((p) => p.id === room.hostId);
  if (!host) return true;
  const lastSeen = loaded.presence[host.id]?.at ?? host.joinedAt;
  return now - lastSeen > HOST_AWAY_MS;
}

function buildView(loaded: Loaded, playerId: string, now: number): RoomView {
  const { room } = loaded;
  const game = room.game;
  const me = room.players.find((p) => p.id === playerId);
  if (!me) {
    throw new RoomError("unauthorized", "Você não está mais nesta sala.", 401);
  }
  const participants = new Set(game?.participants ?? []);
  const count = game ? drawnCount(game, now) : 0;

  return {
    code: room.code,
    phase: phaseOf(room, now),
    round: room.round,
    mode: room.mode,
    intervalMs: room.intervalMs,
    now,
    you: {
      id: me.id,
      name: me.name,
      host: room.hostId === me.id,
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
        host: room.hostId === p.id,
        online: p.id === me.id || isOnline(loaded, p.id, now),
        playing,
        left,
      };
    }),
    game: game && {
      startedAt: game.startedAt,
      drawn: game.sequence.slice(0, count),
      nextAt: nextBallAt(game, now),
      exhausted: count >= TOTAL_BALLS && !game.winner,
      winner: game.winner,
    },
  };
}

// --------------------------------------------------------------- operações

export async function createRoom(
  nameInput: unknown,
): Promise<{ code: string; session: Session }> {
  const name = cleanName(nameInput);
  const store = getStore();
  const now = Date.now();
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = randomCode();
    const host = newPlayer(name, [], now);
    const room: Room = {
      code,
      hostId: host.id,
      createdAt: now,
      mode: "full",
      intervalMs: 5000,
      round: 1,
      players: [host],
      game: null,
    };
    if (await store.create(code, JSON.stringify(room))) {
      return {
        code,
        session: { playerId: host.id, token: host.token, name: host.name },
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
 * Consulta periódica de cada celular. `heartbeat` é o "faltam N" do jogador
 * (ou vazio): quando vem, registra que ele está online.
 */
export async function getView(
  codeInput: unknown,
  auth: Auth,
  heartbeat: string | null,
): Promise<RoomView> {
  const code = normalizeCode(codeInput);
  let loaded = await load(code);
  if (!loaded) throw new RoomError("not_found", "Sala não encontrada.", 404);
  const me = authenticate(loaded.room, auth);
  const now = Date.now();

  if (heartbeat !== null) {
    const left = parseHeartbeat(heartbeat);
    await getStore().touch(code, me.id, `${now}|${left ?? "-"}`);
    loaded.presence[me.id] = { at: now, left };
  }

  if (canTakeOver(loaded, me.id, now)) {
    const fresh = await mutate(code, (current, t) => {
      authenticate(current.room, auth);
      if (!canTakeOver(current, me.id, t)) return { save: false };
      current.room.hostId = me.id;
    });
    if (fresh) loaded = fresh;
  }

  return buildView(loaded, me.id, now);
}

export async function act(
  codeInput: unknown,
  auth: Auth,
  action: Action,
): Promise<ActionResult> {
  const code = normalizeCode(codeInput);
  let bingo: ActionResult["bingo"];

  const loaded = await mutate(code, ({ room }, now): Change | void => {
    const me = authenticate(room, auth);
    const phase = phaseOf(room, now);
    const game = room.game;
    const requireHost = () => {
      if (room.hostId !== me.id) {
        throw new RoomError(
          "forbidden",
          "Só quem comanda a sala pode fazer isso.",
          403,
        );
      }
    };

    switch (action.type) {
      case "settings":
        requireHost();
        if (phase !== "lobby") {
          throw new RoomError("started", "A rodada já começou.", 409);
        }
        room.mode = action.mode;
        room.intervalMs = action.intervalMs;
        return;

      case "start":
        requireHost();
        if (phase !== "lobby") {
          throw new RoomError("started", "A rodada já começou.", 409);
        }
        room.game = {
          startedAt: now + COUNTDOWN_MS,
          intervalMs: room.intervalMs,
          pausedAt: null,
          ballsAtEnd: null,
          sequence: shuffle(
            Array.from({ length: TOTAL_BALLS }, (_, i) => i + 1),
            rand,
          ),
          participants: room.players.map((p) => p.id),
          winner: null,
        };
        return;

      case "pause":
        requireHost();
        if (!game || (phase !== "playing" && phase !== "countdown")) {
          return { save: false };
        }
        game.pausedAt = now;
        return;

      case "resume":
        requireHost();
        if (!game || game.pausedAt === null || phase !== "paused") {
          return { save: false };
        }
        // Empurra o relógio para frente pelo tempo que ficou parado.
        game.startedAt += now - game.pausedAt;
        game.pausedAt = null;
        return;

      case "bingo": {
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
        bingo = { ok: true, missing: 0 };
        return;
      }

      case "restart": {
        requireHost();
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

      case "leave":
        room.players = room.players.filter((p) => p.id !== me.id);
        if (room.players.length === 0) return { remove: true };
        if (room.hostId === me.id) room.hostId = room.players[0].id;
        return { drop: [me.id] };

      case "kick": {
        requireHost();
        if (action.targetId === me.id) return { save: false };
        const before = room.players.length;
        room.players = room.players.filter((p) => p.id !== action.targetId);
        if (room.players.length === before) return { save: false };
        return { drop: [action.targetId] };
      }
    }
  });

  if (!loaded || action.type === "leave") return { view: null, bingo };
  return { view: buildView(loaded, auth.playerId, Date.now()), bingo };
}
