// Jogadores de mentira para testar o bingo.
//
//   node scripts/bots.mjs teste [url]            cria uma sala, joga e confere as regras
//   node scripts/bots.mjs entrar CODIGO [n] [url] coloca n robôs em uma sala que já existe
//
// url padrão: http://localhost:3000

import assert from "node:assert/strict";

const [, , command, ...rest] = process.argv;
const NAMES = ["Tia Lúcia", "Vô Zeca", "Bia", "Caio", "Dona Marta", "Rafa", "Juju", "Seu Nilo"];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function api(base) {
  // Em um site publicado, a consulta pode ser atendida por um servidor que só
  // fica sabendo do que outro gravou meio segundo depois. O teste confere o
  // que uma tela vê logo depois de outra mexer, então espera esse tempo.
  const lag = /\/\/(localhost|127\.0\.0\.1)[:/]/.test(base + "/") ? 0 : 600;

  async function call(path, { method = "GET", body, session, heartbeat } = {}) {
    const headers = {};
    if (body) headers["content-type"] = "application/json";
    if (session) {
      headers["x-player-id"] = session.playerId;
      headers["x-player-token"] = session.token;
    }
    if (heartbeat !== undefined) headers["x-heartbeat"] = String(heartbeat);
    const res = await fetch(base + path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json() };
  }
  return {
    create: () => call("/api/rooms", { method: "POST", body: {} }),
    join: (code, name) =>
      call(`/api/rooms/${code}/join`, { method: "POST", body: { name } }),
    // Sem sessão é o telão: só olha.
    view: async (code, session, heartbeat) => {
      if (lag) await sleep(lag);
      return call(`/api/rooms/${code}`, { session, heartbeat });
    },
    act: (code, session, action) =>
      call(`/api/rooms/${code}/action`, { method: "POST", body: action, session }),
  };
}

const LINES = [
  ...[0, 1, 2, 3, 4].map((r) => [0, 1, 2, 3, 4].map((c) => r * 5 + c)),
  ...[0, 1, 2, 3, 4].map((c) => [0, 1, 2, 3, 4].map((r) => r * 5 + c)),
  [0, 6, 12, 18, 24],
  [4, 8, 12, 16, 20],
];

function leftOn(card, drawn, mode) {
  const open = (i) => (card[i] !== 0 && !drawn.has(card[i]) ? 1 : 0);
  if (mode === "full") return card.reduce((sum, _, i) => sum + open(i), 0);
  return Math.min(...LINES.map((line) => line.reduce((s, i) => s + open(i), 0)));
}

// ------------------------------------------------------------------ entrar

async function entrar() {
  const code = (rest[0] ?? "").toUpperCase();
  const count = Number(rest[1] ?? 3);
  const client = api(rest[2] ?? "http://localhost:3000");
  if (!code) throw new Error("Informe o código da sala.");

  const bots = [];
  for (let i = 0; i < count; i++) {
    const { status, data } = await client.join(code, NAMES[i % NAMES.length]);
    if (status !== 200) throw new Error(`Não entrou: ${data.error}`);
    bots.push({ session: data.session, claimAt: 0 });
    console.log(`${data.session.name} entrou na sala ${code}`);
  }

  for (;;) {
    for (const bot of bots) {
      if (bot.gone) continue;
      const first = await client.view(code, bot.session, "");
      if (first.status !== 200) {
        console.log(`${bot.session.name} saiu (${first.data.error})`);
        bot.gone = true;
        continue;
      }
      const view = first.data;
      if (!view.game || !view.you.playing || view.game.winner) {
        bot.claimAt = 0;
        continue;
      }
      const drawn = new Set(view.game.drawn);
      const left = leftOn(view.you.card, drawn, view.mode);
      await client.view(code, bot.session, left);
      if (left > 0) continue;
      // Demora um pouco para apertar, como uma pessoa distraída.
      if (!bot.claimAt) bot.claimAt = Date.now() + 2000 + Math.random() * 4000;
      if (Date.now() >= bot.claimAt) {
        const res = await client.act(code, bot.session, { type: "bingo" });
        if (res.data.bingo?.ok) console.log(`${bot.session.name} bateu!`);
      }
    }
    if (bots.every((bot) => bot.gone)) break;
    await sleep(1500);
  }
}

// ------------------------------------------------------------------- teste

async function teste() {
  const client = api(rest[0] ?? "http://localhost:3000");
  const settings = (patch) => ({
    type: "settings",
    mode: "full",
    draw: "manual",
    intervalMs: 5000,
    prize: "",
    ...patch,
  });

  // ---- quem cria a sala comanda: sem nome e sem cartela
  let res = await client.create();
  assert.equal(res.status, 200);
  const code = res.data.code;
  const admin = res.data.session;
  assert.match(code, /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/);
  console.log(`sala ${code} criada`);

  res = await client.view(code, admin);
  assert.equal(res.status, 200);
  let view = res.data;
  assert.equal(view.role, "admin");
  assert.equal(view.you, null, "quem comanda não tem cartela");
  assert.equal(view.phase, "lobby");
  assert.equal(view.draw, "manual", "sala nova começa no clique");
  assert.deepEqual(view.players, [], "quem comanda não entra na lista de jogadores");
  assert.deepEqual(view.history, []);

  res = await client.act(code, admin, { type: "start" });
  assert.equal(res.status, 409, "não começa sem jogadores");
  assert.equal(res.data.code, "empty");

  // ---- entrar: todo jogador precisa de nome
  res = await client.join("ZZZZ", "Bia");
  assert.equal(res.status, 404, "sala inexistente");
  res = await client.join("12", "Bia");
  assert.equal(res.status, 404, "código inválido");
  res = await client.join(code, "   ");
  assert.equal(res.status, 400, "nome vazio é recusado");
  assert.equal(res.data.code, "name_required");

  // Entradas simultâneas não podem se sobrescrever.
  const joins = await Promise.all(
    ["Ana", "Bia", "Caio", "Ana", "Duda", "Edu"].map((n) => client.join(code, n)),
  );
  joins.forEach((j) => assert.equal(j.status, 200));
  const guests = joins.map((j) => j.data.session);
  assert.deepEqual(
    guests.map((g) => g.name).filter((n) => n.startsWith("Ana")).sort(),
    ["Ana", "Ana 2"],
    "nome repetido ganha número",
  );

  res = await client.view(code, { playerId: guests[0].playerId, token: "errado" });
  assert.equal(res.status, 401, "token errado");
  res = await client.view(code, { playerId: admin.playerId, token: "errado" });
  assert.equal(res.status, 401, "token errado no comando");

  const cards = new Set();
  for (const s of guests) {
    const v = (await client.view(code, s, "")).data;
    assert.equal(v.role, "player");
    assert.equal(v.you.card.length, 25);
    assert.equal(v.players.length, 6, "todos os que entraram juntos estão na sala");
    cards.add(v.you.card.join(","));
  }
  assert.equal(cards.size, 6, "cartelas diferentes");

  // ---- telão: sem nome nem senha, só olha
  res = await client.view(code);
  assert.equal(res.status, 200);
  assert.equal(res.data.role, "display");
  assert.equal(res.data.you, null);
  assert.equal(res.data.players.length, 6);
  for (const secret of [admin.token, ...guests.map((g) => g.token)]) {
    assert.ok(!JSON.stringify(res.data).includes(secret), "tokens não vazam no telão");
  }
  res = await client.act(code, null, { type: "start" });
  assert.equal(res.status, 401, "o telão não comanda");

  // ---- cada tela só faz o que é dela
  for (const type of ["start", "draw", "pause", "resume", "restart", "close"]) {
    res = await client.act(code, guests[0], { type });
    assert.equal(res.status, 403, `jogador não pode: ${type}`);
  }
  res = await client.act(code, guests[0], settings({}));
  assert.equal(res.status, 403, "jogador não muda as regras");
  res = await client.act(code, guests[0], { type: "kick", targetId: guests[1].playerId });
  assert.equal(res.status, 403, "jogador não tira ninguém");
  res = await client.act(code, admin, { type: "bingo" });
  assert.equal(res.status, 403, "quem comanda não bate");
  res = await client.act(code, admin, { type: "leave" });
  assert.equal(res.status, 403, "quem comanda fecha a sala, não sai dela");
  res = await client.act(code, guests[0], { type: "bingo" });
  assert.equal(res.status, 409, "não dá para bater antes de começar");

  // ---- regras da rodada
  res = await client.act(code, admin, settings({ intervalMs: 1 }));
  assert.equal(res.status, 400, "ritmo inválido");
  res = await client.act(code, admin, settings({ draw: "magia" }));
  assert.equal(res.status, 400, "tipo de sorteio inválido");
  res = await client.act(
    code,
    admin,
    settings({ mode: "line", prize: `  Cesta   de café  ${"x".repeat(80)}` }),
  );
  assert.equal(res.status, 200);
  assert.equal(res.data.view.mode, "line");
  assert.equal(res.data.view.prize.length, 60, "prêmio é cortado em 60 letras");
  assert.ok(res.data.view.prize.startsWith("Cesta de café x"), "espaços sobrando somem");
  res = await client.act(code, admin, settings({ mode: "line", prize: "Cesta de café" }));
  assert.equal(res.data.view.prize, "Cesta de café");

  res = await client.act(code, admin, { type: "kick", targetId: guests[5].playerId });
  assert.equal(res.status, 200);
  assert.equal(res.data.view.players.length, 5);
  res = await client.view(code, guests[5]);
  assert.equal(res.status, 401, "quem foi removido perde o acesso");
  guests.pop();

  // ---- rodada 1: sorteio no clique
  res = await client.act(code, admin, { type: "start" });
  assert.equal(res.status, 200);
  view = res.data.view;
  assert.equal(view.phase, "playing", "no clique não tem contagem");
  assert.equal(view.game.manual, true);
  assert.equal(view.game.nextAt, null, "no clique não tem hora marcada");
  assert.deepEqual(view.game.drawn, [], "nada sai antes do primeiro clique");
  res = await client.act(code, admin, { type: "start" });
  assert.equal(res.status, 409, "não começa duas vezes");
  res = await client.act(code, admin, settings({}));
  assert.equal(res.status, 409, "regras travam com a rodada em andamento");

  await sleep(2500);
  view = (await client.view(code)).data;
  assert.deepEqual(view.game.drawn, [], "sem clique, nenhuma bola sai sozinha");

  const tapped = Date.now();
  res = await client.act(code, admin, { type: "draw" });
  assert.equal(res.data.view.game.drawn.length, 1, "um clique, uma bola");
  // Com armazenamento lento a resposta do primeiro toque demora mais que o
  // intervalo do toque duplo: aí o segundo já é um toque novo, e vale.
  const quick = Date.now() - tapped < 500;
  res = await client.act(code, admin, { type: "draw" });
  assert.equal(res.status, 200);
  if (quick) {
    assert.equal(res.data.view.game.drawn.length, 1, "toque duplo não tira duas bolas");
  }
  const before = res.data.view.game.drawn.length;
  await sleep(750);
  const both = await Promise.all([
    client.act(code, admin, { type: "draw" }),
    client.act(code, admin, { type: "draw" }),
  ]);
  both.forEach((b) => assert.equal(b.status, 200));
  view = (await client.view(code, admin)).data;
  assert.equal(view.game.drawn.length, before + 1, "dois cliques juntos tiram uma bola só");
  res = await client.act(code, admin, { type: "pause" });
  assert.equal(res.data.view.phase, "playing", "no clique não existe pausa");

  const late = (await client.join(code, "Atrasado")).data.session;
  view = (await client.view(code, late, "")).data;
  assert.equal(view.you.playing, false, "quem chega depois só assiste");
  res = await client.act(code, late, { type: "bingo" });
  assert.equal(res.status, 403);

  res = await client.act(code, guests[0], { type: "bingo" });
  assert.equal(res.status, 200);
  assert.equal(res.data.bingo.ok, false, "batida falsa é recusada");
  assert.ok(res.data.bingo.missing >= 2, "ainda faltam números");

  // Quem comanda vai tirando bola; todos enxergam a mesma sequência.
  let winner = null;
  while (!winner) {
    await sleep(720);
    res = await client.act(code, admin, { type: "draw" });
    assert.equal(res.status, 200);
    const views = await Promise.all([
      ...guests.map((s) => client.view(code, s)),
      client.view(code),
    ]);
    const lists = views.map((v) => v.data.game.drawn);
    const longest = lists.reduce((a, b) => (a.length >= b.length ? a : b));
    for (const list of lists) {
      assert.deepEqual(list, longest.slice(0, list.length), "mesma sequência para todos");
    }
    assert.equal(new Set(longest).size, longest.length, "bola não repete");
    process.stdout.write(`\rbolas: ${longest.length}  `);

    const ready = [];
    for (let i = 0; i < guests.length; i++) {
      const v = views[i].data;
      const left = leftOn(v.you.card, new Set(v.game.drawn), "line");
      await client.view(code, guests[i], left);
      if (left === 0) ready.push(guests[i]);
    }
    if (ready.length === 0) continue;
    // Todos os que completaram apertam ao mesmo tempo: só um pode ganhar.
    const claims = await Promise.all(
      ready.map((s) => client.act(code, s, { type: "bingo" })),
    );
    const wins = claims.filter((c) => c.status === 200 && c.data.bingo?.ok);
    assert.equal(wins.length, 1, "exatamente um vencedor");
    claims
      .filter((c) => !(c.status === 200 && c.data.bingo?.ok))
      .forEach((c) => assert.equal(c.status, 409, "os outros chegam tarde"));
    winner = wins[0].data.view.game.winner;
  }
  console.log(`\n${winner.name} bateu com ${winner.balls} bolas`);

  view = (await client.view(code)).data;
  assert.equal(view.phase, "finished");
  assert.equal(view.game.winner.id, winner.id, "o telão mostra quem bateu");
  assert.equal(view.game.drawn.length, winner.balls);
  assert.equal(leftOn(winner.card, new Set(view.game.drawn), "line"), 0, "a cartela vencedora confere");
  assert.equal(view.players.find((p) => p.id === winner.id).left, 0);
  assert.deepEqual(
    view.history,
    [{ round: 1, name: winner.name, balls: winner.balls, mode: "line", prize: "Cesta de café" }],
    "o ganhador entra na lista com o prêmio da rodada",
  );
  res = await client.act(code, admin, { type: "draw" });
  assert.equal(res.status, 409, "depois da batida não sai mais bola");

  res = await client.act(code, admin, { type: "restart" });
  assert.equal(res.status, 200);
  assert.equal(res.data.view.phase, "lobby");
  assert.equal(res.data.view.round, 2);
  view = (await client.view(code, late, "")).data;
  assert.equal(view.phase, "lobby");
  assert.equal(view.you.playing, false, "sem rodada, ninguém está jogando");
  assert.equal(view.history.length, 1, "os ganhadores continuam na lista");

  // ---- rodada 2: sorteio automático
  res = await client.act(
    code,
    admin,
    settings({ mode: "full", draw: "auto", intervalMs: 3000, prize: "" }),
  );
  assert.equal(res.status, 200);
  res = await client.act(code, admin, { type: "start" });
  assert.equal(res.data.view.phase, "countdown");
  assert.equal(res.data.view.game.manual, false);
  assert.deepEqual(res.data.view.game.drawn, [], "nada sorteado na contagem");
  res = await client.act(code, admin, { type: "draw" });
  assert.equal(res.status, 409, "no automático não tem clique");
  view = (await client.view(code, late, "")).data;
  assert.equal(view.you.playing, true, "na rodada nova o atrasado joga");

  // Pausa: o sorteio congela e volta de onde parou.
  await sleep(5600);
  res = await client.act(code, admin, { type: "pause" });
  assert.equal(res.data.view.phase, "paused");
  const frozen = res.data.view.game.drawn.length;
  assert.ok(frozen >= 1, "já saiu bola sozinha");
  await sleep(3500);
  view = (await client.view(code)).data;
  assert.equal(view.game.drawn.length, frozen, "pausado não sorteia");
  assert.equal(view.game.nextAt, null);
  res = await client.act(code, admin, { type: "resume" });
  assert.equal(res.data.view.phase, "playing");
  assert.equal(res.data.view.game.drawn.length, frozen);
  await sleep(3400);
  view = (await client.view(code)).data;
  assert.ok(view.game.drawn.length > frozen, "depois de continuar as bolas voltam a sair");
  console.log(`automático e pausa ok (${view.game.drawn.length} bolas)`);

  // Encerrar no meio: volta para a sala sem ganhador.
  res = await client.act(code, admin, { type: "restart" });
  assert.equal(res.data.view.phase, "lobby");
  assert.equal(res.data.view.round, 3);
  assert.equal(res.data.view.history.length, 1, "rodada encerrada não tem ganhador");

  // ---- sair e fechar
  for (const s of [...guests, late]) {
    res = await client.act(code, s, { type: "leave" });
    assert.equal(res.status, 200);
  }
  res = await client.view(code, guests[0]);
  assert.equal(res.status, 401, "quem saiu perde a cartela");
  res = await client.view(code, admin);
  assert.equal(res.status, 200, "a sala continua aberta para quem comanda");
  assert.equal(res.data.players.length, 0);

  res = await client.act(code, admin, { type: "close" });
  assert.equal(res.status, 200);
  res = await client.view(code);
  assert.equal(res.status, 404, "sala fechada some");

  console.log("teste: OK");
}

const commands = { entrar, teste };
const run = commands[command];
if (!run) {
  console.log("Use: node scripts/bots.mjs teste [url]  |  node scripts/bots.mjs entrar CODIGO [n] [url]");
  process.exit(1);
}
run().catch((err) => {
  console.error(err);
  process.exit(1);
});
