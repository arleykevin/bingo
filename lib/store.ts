import { createHmac } from "node:crypto";
import { Redis } from "@upstash/redis";
import { getCache } from "@vercel/functions";
import { AwsClient } from "aws4fetch";

/**
 * Cada sala é um registro com versão. Toda alteração é "grava se a versão
 * ainda for a que eu li", o que impede que dois jogadores entrando ao mesmo
 * tempo apaguem um ao outro. A presença (quem está online) fica à parte e
 * não mexe na versão.
 */
export type Stored = {
  version: number;
  data: string;
  presence: Record<string, string>;
};

export interface Store {
  /**
   * `fresh` pede uma leitura feita agora, direto no armazenamento. Sem isso
   * a resposta pode ter até meio segundo (veja NearStore).
   */
  read(code: string, fresh?: boolean): Promise<Stored | null>;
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

/** O armazenamento aceitou o pedido, mas a sala não ficou guardada. */
export class StoreUnavailableError extends Error {}

/**
 * O armazenamento estava ocupado e não fez o que foi pedido. Diferente de uma
 * falha qualquer, aqui é certo que nada foi gravado: dá para tentar de novo.
 */
export class StoreBusyError extends StoreUnavailableError {}

const TTL_SECONDS = 60 * 60 * 12;

/**
 * Onde as salas ficam de verdade. Igual ao Store, só que a presença chega em
 * lote: quem junta os avisos de "estou aqui" é o NearStore, mais abaixo.
 */
interface Backend {
  /** Nome para mostrar a quem publica o site. */
  readonly label: string;
  /** Confere, sem gravar nada, se o armazenamento responde. */
  check(): Promise<void>;
  read(code: string): Promise<Stored | null>;
  create(code: string, data: string): Promise<boolean>;
  write(
    code: string,
    data: string,
    expectedVersion: number,
    dropPresence: string[],
  ): Promise<boolean>;
  touch(code: string, beats: Record<string, string>): Promise<void>;
  remove(code: string): Promise<void>;
  /** Quantos pedidos precisaram ser repetidos, por motivo. Só para diagnóstico. */
  readonly stumbles?: Record<string, number>;
}

// ---------------------------------------------------------------- memória

type MemoryRoom = {
  version: number;
  data: string;
  presence: Map<string, string>;
  expiresAt: number;
};

/** Para rodar no computador: as salas somem quando o servidor para. */
class MemoryBackend implements Backend {
  readonly label = "Memória deste computador (só para teste)";
  private rooms = new Map<string, MemoryRoom>();

  async check(): Promise<void> {}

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
    dropPresence: string[],
  ): Promise<boolean> {
    const room = this.get(code);
    if (!room || room.version !== expectedVersion) return false;
    room.version += 1;
    room.data = data;
    room.expiresAt = Date.now() + TTL_SECONDS * 1000;
    for (const id of dropPresence) room.presence.delete(id);
    return true;
  }

  async touch(code: string, beats: Record<string, string>): Promise<void> {
    const room = this.get(code);
    if (!room) return;
    for (const [id, beat] of Object.entries(beats)) room.presence.set(id, beat);
  }

  async remove(code: string): Promise<void> {
    this.rooms.delete(code);
  }
}

// ----------------------------------------------------------------- Upstash

const PRESENCE_PREFIX = "p:";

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
if redis.call('HEXISTS', KEYS[1], 'data') == 0 then return 0 end
for i = 1, #ARGV, 2 do redis.call('HSET', KEYS[1], ARGV[i], ARGV[i + 1]) end
return 1`;

/** Redis da Upstash: o mais firme, porque confere e grava de uma vez só. */
class UpstashBackend implements Backend {
  readonly label = "Upstash Redis";

  constructor(private redis: Redis) {}

  async check(): Promise<void> {
    // A mesma leitura que o jogo faz, em uma sala que não existe.
    await this.redis.hgetall(this.key("conferir"));
  }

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
    dropPresence: string[],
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

  async touch(code: string, beats: Record<string, string>): Promise<void> {
    const pairs = Object.entries(beats).flatMap(([id, beat]) => [
      PRESENCE_PREFIX + id,
      beat,
    ]);
    if (pairs.length === 0) return;
    await this.redis.eval(TOUCH_SCRIPT, [this.key(code)], pairs);
  }

  async remove(code: string): Promise<void> {
    await this.redis.del(this.key(code));
  }
}

// ------------------------------------------------------- cache da Vercel

type CachedRoom = { v: number; data: string };

function asRoom(value: unknown): CachedRoom | null {
  if (!value || typeof value !== "object") return null;
  const { v, data } = value as Partial<CachedRoom>;
  return typeof v === "number" && typeof data === "string" ? { v, data } : null;
}

function asPresence(value: unknown): Record<string, string> {
  const presence: Record<string, string> = {};
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [id, beat] of Object.entries(value)) {
      if (typeof beat === "string") presence[id] = beat;
    }
  }
  return presence;
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * Runtime Cache da Vercel: já vem com o projeto, sem cadastro nem variável de
 * ambiente. É um "guarda e busca" simples, sem "grava se ninguém mexeu", então
 * depois de gravar confere se foi mesmo esta gravação que ficou. Duas
 * instâncias gravando no mesmo milésimo ainda podem se atropelar; para isso
 * não acontecer nunca, é o Cloudflare R2 ou o Redis.
 */
class RuntimeCacheBackend implements Backend {
  readonly label = "Cache da Vercel (provisório, sem nada configurado)";
  private cache = getCache({ namespace: "bingo" });
  private options = { ttl: TTL_SECONDS };

  private roomKey(code: string): string {
    return `room:${code}`;
  }

  private presenceKey(code: string): string {
    return `presence:${code}`;
  }

  async check(): Promise<void> {
    await this.cache.get("conferir");
  }

  /**
   * Lê de novo depois de gravar. O cache pode levar um instante para mostrar
   * o que acabou de receber, então insiste um pouco antes de desistir.
   */
  private async settled(
    key: string,
    done: (room: CachedRoom | null) => boolean,
  ): Promise<CachedRoom | null> {
    let room = asRoom(await this.cache.get(key));
    for (let attempt = 0; attempt < 2 && !done(room); attempt++) {
      await sleep(150);
      room = asRoom(await this.cache.get(key));
    }
    return room;
  }

  private unavailable(code: string): StoreUnavailableError {
    return new StoreUnavailableError(
      `O cache da Vercel não guardou a sala ${code} (limite do plano atingido ` +
        "ou cache pausado?). Configure o Cloudflare R2 ou um Upstash Redis " +
        "para não depender dele.",
    );
  }

  async read(code: string): Promise<Stored | null> {
    const [room, presence] = await Promise.all([
      this.cache.get(this.roomKey(code)),
      this.cache.get(this.presenceKey(code)),
    ]);
    const found = asRoom(room);
    if (!found) return null;
    return {
      version: found.v,
      data: found.data,
      presence: asPresence(presence),
    };
  }

  async create(code: string, data: string): Promise<boolean> {
    const key = this.roomKey(code);
    if (asRoom(await this.cache.get(key))) return false;
    await this.cache.set(key, { v: 1, data }, this.options);
    const saved = await this.settled(key, (room) => room !== null);
    if (!saved) throw this.unavailable(code);
    // Outra instância pode ter sorteado o mesmo código no mesmo instante.
    return saved.data === data;
  }

  async write(
    code: string,
    data: string,
    expectedVersion: number,
    dropPresence: string[],
  ): Promise<boolean> {
    const key = this.roomKey(code);
    const before = asRoom(await this.cache.get(key));
    if (!before || before.v !== expectedVersion) return false;
    await this.cache.set(key, { v: expectedVersion + 1, data }, this.options);

    const after = await this.settled(
      key,
      (room) => room === null || room.v > expectedVersion,
    );
    if (!after) return false; // a sala foi fechada no meio
    if (after.v === expectedVersion) throw this.unavailable(code);
    // Versão certa com outro conteúdo: alguém gravou por cima. Quem chamou
    // lê de novo e refaz a mudança.
    if (after.v !== expectedVersion + 1 || after.data !== data) return false;

    if (dropPresence.length > 0) {
      const presenceKey = this.presenceKey(code);
      const presence = asPresence(await this.cache.get(presenceKey));
      for (const id of dropPresence) delete presence[id];
      await this.cache.set(presenceKey, presence, this.options);
    }
    return true;
  }

  async touch(code: string, beats: Record<string, string>): Promise<void> {
    const key = this.presenceKey(code);
    const presence = asPresence(await this.cache.get(key));
    await this.cache.set(key, { ...presence, ...beats }, this.options);
  }

  async remove(code: string): Promise<void> {
    await Promise.all([
      this.cache.delete(this.roomKey(code)),
      this.cache.delete(this.presenceKey(code)),
    ]);
  }
}

// ----------------------------------------------------------- Cloudflare R2

type R2Room = { v: number; at: number; data: string; etag: string | null };

const R2_TIMEOUT_MS = 8000;
/**
 * O R2 responde 429 quando duas gravações no mesmo arquivo chegam muito
 * juntas (ele aceita por volta de uma por segundo em cada arquivo). Estas são
 * as esperas antes de cada nova tentativa.
 */
const R2_WAITS_MS = [200, 400, 800, 1200];
/** Respostas do R2 que garantem que o pedido não foi atendido. */
const NOT_DONE = new Set([411, 429, 503]);

/**
 * Bucket do Cloudflare R2, falado pela API compatível com S3. Cada sala é um
 * arquivo pequeno na pasta `salas/` e a presença é outro. O R2 aceita
 * "grava só se o arquivo ainda for este" (If-Match) e "cria só se não existir"
 * (If-None-Match), conferidos junto com a gravação: é isso que impede duas
 * pessoas de se atropelarem, em qualquer instância.
 *
 * O arquivo da sala guarda as chaves de quem comanda e de quem joga, e a ordem
 * das bolas. Por isso o nome dele leva um pedaço que só o servidor sabe
 * calcular: mesmo que alguém ligue o bucket a um endereço público, não dá
 * para adivinhar o endereço do arquivo a partir do código da sala.
 */
/**
 * O R2 devolve a leitura comprimida, e nela a etiqueta do arquivo vem marcada
 * como "fraca" (W/"..."). Na gravação com If-Match ele só aceita a forma forte:
 * com o W/ na frente, recusa sempre (412), mesmo sem ninguém ter mexido.
 */
function strongEtag(etag: string | null): string | null {
  return etag ? etag.replace(/^W\//, "") : null;
}

class R2Backend implements Backend {
  readonly label = "Cloudflare R2";
  private client: AwsClient;
  private secret: string;
  /** A marca (ETag) da última versão que esta instância viu de cada sala. */
  private etags = new Map<string, { v: number; etag: string }>();
  readonly stumbles: Record<string, number> = {};

  constructor(
    private base: string,
    accessKeyId: string,
    secretAccessKey: string,
  ) {
    this.client = new AwsClient({
      accessKeyId,
      secretAccessKey,
      service: "s3",
      region: "auto",
      // As tentativas são feitas em send(), com esperas mais longas.
      retries: 0,
    });
    this.secret = secretAccessKey;
  }

  /** salas/CODIGO-xxxxxxxx: o final depende da chave secreta do R2. */
  private name(code: string): string {
    const mark = createHmac("sha256", this.secret)
      .update(`bingo-sala:${code}`)
      .digest("hex")
      .slice(0, 24);
    return `salas/${code}-${mark}`;
  }

  private roomKey(code: string): string {
    return `${this.name(code)}.json`;
  }

  private presenceKey(code: string): string {
    return `${this.name(code)}.presenca.json`;
  }

  // Toda resposta é lida até o fim (arrayBuffer/text/json), mesmo quando o
  // conteúdo não interessa: largar a resposta pela metade deixa o pedido
  // pendurado até o tempo limite.
  private async send(
    method: string,
    key: string,
    body?: string,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    // 429 e 503 são o R2 pedindo calma, e 411 é o R2 dizendo que o pedido
    // chegou sem o tamanho do conteúdo: nos três o pedido não foi atendido,
    // então repetir é seguro. Falha de rede e os outros 5xx só se repetem em
    // leitura e apagamento: numa gravação não dá para saber se ela entrou.
    const repeatable = method === "GET" || method === "DELETE";
    const url = `${this.base}/${key}`;
    const plain =
      body === undefined
        ? headers
        : { "Content-Type": "application/json", ...headers };
    // Quem espera a resposta é uma tela: melhor dizer "tente de novo" do que
    // segurar o pedido por muito tempo.
    const giveUpAt = Date.now() + R2_TIMEOUT_MS;
    for (let attempt = 0; ; attempt++) {
      const last = attempt >= R2_WAITS_MS.length || Date.now() >= giveUpAt;
      let res: Response;
      try {
        // A assinatura é feita à parte e o pedido sai com o corpo em texto
        // simples. Deixar a biblioteca enviar (ela monta um objeto Request)
        // fazia o corpo virar, de vez em quando no site publicado, um fluxo
        // sem tamanho conhecido, e o R2 recusa gravação assim (erro 411). O
        // corpo não entra na assinatura (no R2 ela é "UNSIGNED-PAYLOAD").
        const signed = await this.client.sign(url, { method, headers: plain });
        res = await fetch(url, {
          method,
          body,
          cache: "no-store",
          signal: AbortSignal.timeout(R2_TIMEOUT_MS),
          headers: signed.headers,
        });
      } catch (err) {
        this.stumbles.rede = (this.stumbles.rede ?? 0) + 1;
        if (repeatable && !last) {
          await sleep(R2_WAITS_MS[attempt] + Math.random() * 120);
          continue;
        }
        const why = err instanceof Error ? err.name : "falha de rede";
        throw new StoreUnavailableError(`O Cloudflare R2 não respondeu (${why}).`);
      }
      if (res.status === 401 || res.status === 403) {
        const reason = /<Code>([^<]+)<\/Code>/.exec(await res.text())?.[1];
        throw new StoreUnavailableError(
          `O Cloudflare R2 recusou o acesso (${reason ?? res.status}). Confira ` +
            "R2_ACCESS_KEY_ID e R2_SECRET_ACCESS_KEY, e se a chave pode ler e " +
            "gravar neste bucket.",
        );
      }
      const busy = NOT_DONE.has(res.status);
      const again = busy || (repeatable && res.status >= 500);
      if (again) {
        this.stumbles[res.status] = (this.stumbles[res.status] ?? 0) + 1;
      }
      if (!again || last) return res;
      await res.arrayBuffer();
      await sleep(R2_WAITS_MS[attempt] + Math.random() * 120);
    }
  }

  /**
   * Um 404 pode ser "esse arquivo não existe" (normal) ou "esse bucket não
   * existe" (configuração errada). Lê a resposta e reclama só do segundo.
   */
  private async absent(res: Response): Promise<void> {
    if ((await res.text()).includes("NoSuchBucket")) throw this.noBucket();
  }

  private noBucket(): StoreUnavailableError {
    return new StoreUnavailableError(
      "O bucket do Cloudflare R2 não existe: confira o nome no fim de R2_URL.",
    );
  }

  private async unexpected(res: Response, doing: string): Promise<Error> {
    const text = await res.text();
    if (res.status === 404 && text.includes("NoSuchBucket")) {
      return this.noBucket();
    }
    const reason = /<Code>([^<]+)<\/Code>/.exec(text)?.[1] ?? "";
    if (NOT_DONE.has(res.status)) {
      return new StoreBusyError(
        `O Cloudflare R2 não atendeu (${res.status} ${reason}) ao ${doing}.`,
      );
    }
    if (res.status >= 500) {
      // Passageiro: quem pediu recebe "tente de novo", não um erro do jogo.
      return new StoreUnavailableError(
        `O Cloudflare R2 falhou (${res.status} ${reason}) ao ${doing}.`,
      );
    }
    return new Error(`R2: erro ${res.status} ${reason} ao ${doing}.`);
  }

  private remember(code: string, v: number, etag: string | null): void {
    if (etag) this.etags.set(code, { v, etag });
    else this.etags.delete(code);
  }

  /** O arquivo da sala como está no bucket, mesmo que a sala já tenha vencido. */
  private async fetchRoom(code: string): Promise<R2Room | null> {
    const res = await this.send("GET", this.roomKey(code));
    if (res.status === 404) {
      await this.absent(res);
      return null;
    }
    if (!res.ok) throw await this.unexpected(res, "ler a sala");
    const etag = strongEtag(res.headers.get("etag"));
    try {
      const { v, at, data } = (await res.json()) as Partial<R2Room>;
      if (
        typeof v === "number" &&
        typeof at === "number" &&
        typeof data === "string"
      ) {
        return { v, at, data, etag };
      }
    } catch {
      // arquivo estragado: cai no "vencido" abaixo
    }
    return { v: 0, at: 0, data: "", etag };
  }

  /** O R2 não apaga sozinho: sala parada há mais de 12 horas conta como vencida. */
  private live(room: R2Room): boolean {
    return room.at + TTL_SECONDS * 1000 > Date.now();
  }

  private async putRoom(
    code: string,
    v: number,
    data: string,
    condition: Record<string, string>,
  ): Promise<boolean> {
    const res = await this.send(
      "PUT",
      this.roomKey(code),
      JSON.stringify({ v, at: Date.now(), data }),
      condition,
    );
    // 412: a condição não valeu, alguém gravou antes. 409: disputa no mesmo instante.
    if (res.status === 412 || res.status === 409) {
      await res.arrayBuffer();
      this.etags.delete(code);
      return false;
    }
    if (!res.ok) throw await this.unexpected(res, "gravar a sala");
    await res.arrayBuffer();
    this.remember(code, v, strongEtag(res.headers.get("etag")));
    return true;
  }

  private async fetchPresence(code: string): Promise<Record<string, string>> {
    const res = await this.send("GET", this.presenceKey(code));
    if (res.status === 404) {
      await res.arrayBuffer();
      return {};
    }
    if (!res.ok) throw await this.unexpected(res, "ler quem está online");
    try {
      return asPresence(await res.json());
    } catch {
      return {};
    }
  }

  private async putPresence(
    code: string,
    presence: Record<string, string>,
  ): Promise<void> {
    const res = await this.send(
      "PUT",
      this.presenceKey(code),
      JSON.stringify(presence),
    );
    if (!res.ok) throw await this.unexpected(res, "gravar quem está online");
    await res.arrayBuffer();
  }

  private async drop(key: string): Promise<void> {
    const res = await this.send("DELETE", key);
    if (!res.ok && res.status !== 404) {
      throw await this.unexpected(res, "apagar a sala");
    }
    await res.arrayBuffer();
  }

  async check(): Promise<void> {
    const res = await this.send("GET", "salas/conferir.json");
    if (res.status === 404) return this.absent(res);
    if (!res.ok) throw await this.unexpected(res, "conferir o bucket");
    await res.arrayBuffer();
  }

  async read(code: string): Promise<Stored | null> {
    const [room, presence] = await Promise.all([
      this.fetchRoom(code),
      this.fetchPresence(code),
    ]);
    if (!room || !this.live(room)) {
      this.etags.delete(code);
      return null;
    }
    this.remember(code, room.v, room.etag);
    return { version: room.v, data: room.data, presence };
  }

  async create(code: string, data: string): Promise<boolean> {
    if (await this.putRoom(code, 1, data, { "If-None-Match": "*" })) return true;
    // Já existe um arquivo com este código. Se a sala dele venceu, o código
    // volta a valer: troca o arquivo, desde que ninguém tenha mexido nele.
    const old = await this.fetchRoom(code);
    if (!old || this.live(old) || !old.etag) return false;
    if (!(await this.putRoom(code, 1, data, { "If-Match": old.etag }))) {
      return false;
    }
    await this.drop(this.presenceKey(code));
    return true;
  }

  async write(
    code: string,
    data: string,
    expectedVersion: number,
    dropPresence: string[],
  ): Promise<boolean> {
    let known = this.etags.get(code);
    if (known?.v !== expectedVersion) {
      const current = await this.fetchRoom(code);
      if (
        !current ||
        !current.etag ||
        !this.live(current) ||
        current.v !== expectedVersion
      ) {
        return false;
      }
      known = { v: current.v, etag: current.etag };
    }
    const saved = await this.putRoom(code, expectedVersion + 1, data, {
      "If-Match": known.etag,
    });
    if (!saved) return false;

    if (dropPresence.length > 0) {
      // A sala já foi gravada. A limpeza da presença é faxina: se falhar, sobra
      // um aviso de alguém que não está mais na lista, e ninguém olha para ele.
      try {
        const presence = await this.fetchPresence(code);
        for (const id of dropPresence) delete presence[id];
        await this.putPresence(code, presence);
      } catch (err) {
        console.error(
          "presença não limpa:",
          err instanceof Error ? err.message : err,
        );
      }
    }
    return true;
  }

  async touch(code: string, beats: Record<string, string>): Promise<void> {
    const presence = await this.fetchPresence(code);
    await this.putPresence(code, { ...presence, ...beats });
  }

  async remove(code: string): Promise<void> {
    this.etags.delete(code);
    await Promise.all([
      this.drop(this.roomKey(code)),
      this.drop(this.presenceKey(code)),
    ]);
  }
}

/**
 * R2_URL é o endereço que o painel do Cloudflare mostra no bucket, já com o
 * nome dele no fim: https://ID-DA-CONTA.r2.cloudflarestorage.com/bingo
 */
function r2FromEnv(): R2Backend | null {
  const given = {
    R2_URL: process.env.R2_URL?.trim(),
    R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID?.trim(),
    R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY?.trim(),
  };
  const missing = Object.entries(given)
    .filter(([, value]) => !value)
    .map(([name]) => name);
  if (missing.length === 3) return null;
  if (missing.length > 0) {
    throw new StoreUnavailableError(
      `Cloudflare R2 configurado pela metade: falta ${missing.join(" e ")} ` +
        "nas variáveis de ambiente.",
    );
  }

  let url: URL;
  try {
    url = new URL(given.R2_URL!);
  } catch {
    throw new StoreUnavailableError(
      "R2_URL não é um endereço válido. Deve ser como " +
        "https://ID-DA-CONTA.r2.cloudflarestorage.com/bingo",
    );
  }
  const path = url.pathname.replace(/\/+$/, "");
  const bucket = path || `/${process.env.R2_BUCKET?.trim() || "bingo"}`;
  return new R2Backend(
    url.origin + bucket,
    given.R2_ACCESS_KEY_ID!,
    given.R2_SECRET_ACCESS_KEY!,
  );
}

// ------------------------------------------------- memória de curto prazo

/** Por quanto tempo uma leitura vale para as próximas consultas. */
const FRESH_MS = 500;
/** De quanto em quanto tempo os avisos de "estou aqui" vão para o armazenamento. */
const FLUSH_MS = 3000;
const IDLE_MS = 60_000;
const MAX_NEAR = 500;

type Near = {
  stored: Stored | null;
  readAt: number;
  /** Muda a cada gravação: a leitura que começou antes dela não vale mais. */
  epoch: number;
  loading: Promise<void> | null;
  /** Avisos de "estou aqui" que ainda não foram para o armazenamento. */
  beats: Map<string, string>;
  flushedAt: number;
  flushing: boolean;
};

/**
 * Fica entre o jogo e o armazenamento para gastar pouco. Todo aparelho
 * pergunta pela sala a cada 1 ou 2 segundos: em vez de ir ao armazenamento em
 * cada pergunta, a instância reaproveita a última leitura por meio segundo e
 * junta os avisos de presença para gravar todos de uma vez. O que esta
 * instância grava ela enxerga na hora; o que outra grava, em até meio segundo.
 * Por isso quem vai decidir alguma coisa (mudar a sala, recusar alguém) pede
 * uma leitura nova, com `fresh`.
 */
class NearStore implements Store {
  private rooms = new Map<string, Near>();

  constructor(private backend: Backend) {}

  private near(code: string): Near {
    let near = this.rooms.get(code);
    if (!near) {
      if (this.rooms.size >= MAX_NEAR) this.forgetIdle();
      near = {
        stored: null,
        readAt: 0,
        epoch: 0,
        loading: null,
        beats: new Map(),
        flushedAt: 0,
        flushing: false,
      };
      this.rooms.set(code, near);
    }
    return near;
  }

  private forgetIdle(): void {
    const now = Date.now();
    for (const [code, near] of this.rooms) {
      if (near.loading || near.flushing) continue;
      if (now - near.readAt > IDLE_MS) this.rooms.delete(code);
    }
  }

  /** Passa a valer o que esta instância acabou de gravar (ou de ver sumir). */
  private settle(near: Near, stored: Stored | null): void {
    near.epoch += 1;
    near.stored = stored;
    near.readAt = Date.now();
  }

  /** A próxima consulta vai ao armazenamento de novo. */
  private distrust(near: Near): void {
    near.epoch += 1;
    near.readAt = 0;
  }

  async read(code: string, fresh = false): Promise<Stored | null> {
    const near = this.near(code);
    if (fresh) {
      // Só serve uma leitura que comece agora: espera a que já estava a
      // caminho terminar e pede outra.
      if (near.loading) await near.loading.catch(() => {});
      near.readAt = 0;
    }
    while (Date.now() - near.readAt >= FRESH_MS) {
      if (!near.loading) {
        const epoch = near.epoch;
        near.loading = this.backend
          .read(code)
          .then((stored) => {
            // Gravaram enquanto a leitura estava a caminho: ela chegou velha.
            if (near.epoch !== epoch) return;
            near.stored = stored;
            near.readAt = Date.now();
          })
          .finally(() => {
            near.loading = null;
          });
      }
      await near.loading;
    }
    const stored = near.stored;
    if (!stored) return null;
    return {
      ...stored,
      presence: { ...stored.presence, ...Object.fromEntries(near.beats) },
    };
  }

  async create(code: string, data: string): Promise<boolean> {
    const created = await this.backend.create(code, data);
    const near = this.near(code);
    if (created) {
      near.beats.clear();
      this.settle(near, { version: 1, data, presence: {} });
    } else {
      this.distrust(near);
    }
    return created;
  }

  async write(
    code: string,
    data: string,
    expectedVersion: number,
    dropPresence: string[] = [],
  ): Promise<boolean> {
    const near = this.near(code);
    let saved: boolean;
    try {
      saved = await this.backend.write(
        code,
        data,
        expectedVersion,
        dropPresence,
      );
    } catch (err) {
      this.distrust(near);
      throw err;
    }
    if (!saved) {
      // A versão que esta instância tinha estava velha: quem chamou lê de novo.
      this.distrust(near);
      return false;
    }
    const presence = { ...near.stored?.presence };
    for (const id of dropPresence) {
      delete presence[id];
      near.beats.delete(id);
    }
    this.settle(near, { version: expectedVersion + 1, data, presence });
    return true;
  }

  async touch(code: string, playerId: string, value: string): Promise<void> {
    const near = this.near(code);
    near.beats.set(playerId, value);
    const now = Date.now();
    if (near.flushing || now - near.flushedAt < FLUSH_MS) return;

    near.flushing = true;
    near.flushedAt = now;
    const batch = Object.fromEntries(near.beats);
    try {
      await this.backend.touch(code, batch);
      for (const [id, beat] of Object.entries(batch)) {
        // Se chegou um aviso mais novo no meio, ele vai no próximo lote.
        if (near.beats.get(id) === beat) near.beats.delete(id);
      }
      if (near.stored) {
        near.stored = {
          ...near.stored,
          presence: { ...near.stored.presence, ...batch },
        };
      }
    } catch (err) {
      // "Estou online" é aviso, não regra do jogo: se não deu para gravar
      // agora, os avisos continuam guardados e vão no próximo lote. A consulta
      // de quem avisou segue normalmente.
      console.error(
        "presença não gravada:",
        err instanceof Error ? err.message : err,
      );
    } finally {
      near.flushing = false;
    }
  }

  async remove(code: string): Promise<void> {
    const near = this.near(code);
    try {
      await this.backend.remove(code);
    } finally {
      near.beats.clear();
      this.distrust(near);
    }
  }
}

// ----------------------------------------------------------------- escolha

type Chosen = { store: Store; backend: Backend };

// Nome novo de propósito: um servidor de desenvolvimento que já estava aberto
// guarda neste lugar um objeto do formato antigo.
const globalStore = globalThis as unknown as { __bingoSalas?: Chosen };

function pickBackend(): Backend {
  const r2 = r2FromEnv();
  if (r2) return r2;

  // O Upstash instalado pelo Marketplace da Vercel cria KV_REST_API_*;
  // instalado direto na Upstash, cria UPSTASH_REDIS_REST_*.
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (url && token) {
    return new UpstashBackend(
      new Redis({ url, token, automaticDeserialization: false }),
    );
  }
  // Na Vercel cada pedido pode cair em uma instância diferente, então a
  // memória da instância não serve: sem nada configurado, as salas vão para o
  // cache do projeto.
  if (process.env.VERCEL) return new RuntimeCacheBackend();
  return new MemoryBackend();
}

function choose(): Chosen {
  if (!globalStore.__bingoSalas) {
    const backend = pickBackend();
    globalStore.__bingoSalas = { backend, store: new NearStore(backend) };
  }
  return globalStore.__bingoSalas;
}

export function getStore(): Store {
  return choose().store;
}

export type StoreStatus = {
  armazenamento: string;
  funcionando: boolean;
  problema?: string;
};

/**
 * Pedidos ao armazenamento que esta instância precisou repetir, por motivo
 * (por exemplo "429=3, 411=1"). Vazio quando não houve nenhum.
 */
export function storeStumbles(): string {
  const stumbles = globalStore.__bingoSalas?.backend.stumbles ?? {};
  return Object.entries(stumbles)
    .map(([why, count]) => `${why}=${count}`)
    .join(", ");
}

/** Para quem publica o site conferir onde as salas estão sendo guardadas. */
export async function storeStatus(): Promise<StoreStatus> {
  let armazenamento = "Não configurado";
  try {
    const { backend } = choose();
    armazenamento = backend.label;
    await backend.check();
    return { armazenamento, funcionando: true };
  } catch (err) {
    return {
      armazenamento,
      funcionando: false,
      problema:
        err instanceof StoreUnavailableError
          ? err.message
          : "O armazenamento não respondeu como esperado.",
    };
  }
}
