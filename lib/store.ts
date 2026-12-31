import { Redis } from "@upstash/redis";

/**
 * Cada sala é um registro com versão. Toda alteração é "grava se a versão
 * ainda for a que eu li", o que impede que dois jogadores entrando ao mesmo
 * tempo apaguem um ao outro. A presença (quem está online) fica em campos
 * separados e não mexe na versão.
 */
export type Stored = {
  version: number;
  data: string;
  presence: Record<string, string>;
};

export interface Store {
  read(code: string): Promise<Stored | null>;
  create(code: string, data: string): Promise<boolean>;
  write(
    code: string,
    data: string,
    expectedVersion: number,
    dropPresence?: string[],
  ): Promise<boolean>;
  touch(code: string, playerId: string, value: string): Promise<void>;
  remove(code: string): Promise<void>;
}

export class StoreNotConfiguredError extends Error {}

const TTL_SECONDS = 60 * 60 * 12;
const PRESENCE_PREFIX = "p:";

// ---------------------------------------------------------------- memória

type MemoryRoom = {
  version: number;
  data: string;
  presence: Map<string, string>;
  expiresAt: number;
};

class MemoryStore implements Store {
  private rooms = new Map<string, MemoryRoom>();

  private get(code: string): MemoryRoom | null {
    const room = this.rooms.get(code);
    if (!room) return null;
    if (room.expiresAt < Date.now()) {
      this.rooms.delete(code);
      return null;
    }
    return room;
  }

  async read(code: string): Promise<Stored | null> {
    const room = this.get(code);
    if (!room) return null;
    return {
      version: room.version,
      data: room.data,
      presence: Object.fromEntries(room.presence),
    };
  }

  async create(code: string, data: string): Promise<boolean> {
    if (this.get(code)) return false;
    this.rooms.set(code, {
      version: 1,
      data,
      presence: new Map(),
      expiresAt: Date.now() + TTL_SECONDS * 1000,
    });
    return true;
  }

  async write(
    code: string,
    data: string,
    expectedVersion: number,
    dropPresence: string[] = [],
  ): Promise<boolean> {
    const room = this.get(code);
    if (!room || room.version !== expectedVersion) return false;
    room.version += 1;
    room.data = data;
    room.expiresAt = Date.now() + TTL_SECONDS * 1000;
    for (const id of dropPresence) room.presence.delete(id);
    return true;
  }

  async touch(code: string, playerId: string, value: string): Promise<void> {
    this.get(code)?.presence.set(playerId, value);
  }

  async remove(code: string): Promise<void> {
    this.rooms.delete(code);
  }
}

// ----------------------------------------------------------------- Upstash

const CREATE_SCRIPT = `
if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
redis.call('HSET', KEYS[1], 'v', '1', 'data', ARGV[1])
redis.call('EXPIRE', KEYS[1], ARGV[2])
return 1`;

const WRITE_SCRIPT = `
if redis.call('HGET', KEYS[1], 'v') ~= ARGV[1] then return 0 end
redis.call('HSET', KEYS[1], 'v', ARGV[2], 'data', ARGV[3])
redis.call('EXPIRE', KEYS[1], ARGV[4])
for i = 5, #ARGV do redis.call('HDEL', KEYS[1], ARGV[i]) end
return 1`;

const TOUCH_SCRIPT = `
if redis.call('HEXISTS', KEYS[1], 'data') == 1 then
  redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
  return 1
end
return 0`;

class UpstashStore implements Store {
  constructor(private redis: Redis) {}

  private key(code: string): string {
    return `bingo:room:${code}`;
  }

  async read(code: string): Promise<Stored | null> {
    // Sem desserialização automática o HGETALL chega como lista
    // [campo, valor, campo, valor...]; aceita também o formato de objeto.
    const raw: unknown = await this.redis.hgetall(this.key(code));
    const fields: Record<string, string> = {};
    if (Array.isArray(raw)) {
      for (let i = 0; i + 1 < raw.length; i += 2) {
        fields[String(raw[i])] = String(raw[i + 1]);
      }
    } else if (raw && typeof raw === "object") {
      for (const [k, v] of Object.entries(raw)) fields[k] = String(v);
    }
    if (!fields.data || !fields.v) return null;
    const presence: Record<string, string> = {};
    for (const [k, v] of Object.entries(fields)) {
      if (k.startsWith(PRESENCE_PREFIX)) {
        presence[k.slice(PRESENCE_PREFIX.length)] = v;
      }
    }
    return { version: Number(fields.v), data: fields.data, presence };
  }

  async create(code: string, data: string): Promise<boolean> {
    const ok = await this.redis.eval(
      CREATE_SCRIPT,
      [this.key(code)],
      [data, String(TTL_SECONDS)],
    );
    return Number(ok) === 1;
  }

  async write(
    code: string,
    data: string,
    expectedVersion: number,
    dropPresence: string[] = [],
  ): Promise<boolean> {
    const ok = await this.redis.eval(
      WRITE_SCRIPT,
      [this.key(code)],
      [
        String(expectedVersion),
        String(expectedVersion + 1),
        data,
        String(TTL_SECONDS),
        ...dropPresence.map((id) => PRESENCE_PREFIX + id),
      ],
    );
    return Number(ok) === 1;
  }

  async touch(code: string, playerId: string, value: string): Promise<void> {
    await this.redis.eval(
      TOUCH_SCRIPT,
      [this.key(code)],
      [PRESENCE_PREFIX + playerId, value],
    );
  }

  async remove(code: string): Promise<void> {
    await this.redis.del(this.key(code));
  }
}

// ----------------------------------------------------------------- escolha

const globalStore = globalThis as unknown as { __bingoStore?: Store };

export function getStore(): Store {
  if (globalStore.__bingoStore) return globalStore.__bingoStore;

  // O Upstash instalado pelo Marketplace da Vercel cria KV_REST_API_*;
  // instalado direto na Upstash, cria UPSTASH_REDIS_REST_*.
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

  let store: Store;
  if (url && token) {
    store = new UpstashStore(
      new Redis({ url, token, automaticDeserialization: false }),
    );
  } else if (process.env.VERCEL) {
    // Na Vercel cada requisição pode cair em uma instância diferente:
    // guardar as salas em memória faria jogadores não se enxergarem.
    throw new StoreNotConfiguredError(
      "Redis não configurado: adicione o Upstash Redis ao projeto na Vercel.",
    );
  } else {
    store = new MemoryStore();
  }
  globalStore.__bingoStore = store;
  return store;
}
