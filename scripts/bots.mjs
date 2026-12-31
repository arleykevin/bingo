// Jogadores de mentira para testar o bingo.
//
//   node scripts/bots.mjs teste [url]            cria uma sala, joga uma rodada e confere as regras
//   node scripts/bots.mjs entrar CODIGO [n] [url] coloca n robôs em uma sala que já existe
//
// url padrão: http://localhost:3000

import assert from "node:assert/strict";

const [, , command, ...rest] = process.argv;
const NAMES = ["Tia Lúcia", "Vô Zeca", "Bia", "Caio", "Dona Marta", "Rafa", "Juju", "Seu Nilo"];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function api(base) {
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
    create: (name) => call("/api/rooms", { method: "POST", body: { name } }),
    join: (code, name) =>
      call(`/api/rooms/${code}/join`, { method: "POST", body: { name } }),
    view: (code, session, heartbeat) =>
      call(`/api/rooms/${code}`, { session, heartbeat }),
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

  let res = await client.create("   ");
  assert.equal(res.status, 400, "nome vazio é recusado");

  res = await client.create("Ana");
  assert.equal(res.status, 200);
  const code = res.data.code;
  const host = res.data.session;
  assert.match(code, /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/);
  console.log(`sala ${code} criada`);

  res = await client.join("ZZZZ", "Bia");
  assert.equal(res.status, 404, "sala inexistente");
  res = await client.join("12", "Bia");
  assert.equal(res.status, 404, "código inválido");

  // Entradas simultâneas não podem se sobrescrever.
  const joins = await Promise.all(
    ["Bia", "Caio", "Ana", "Duda", "Edu"].map((n) => client.join(code, n)),
  );
  joins.forEach((j) => assert.equal(j.status, 200));
  const guests = joins.map((j) => j.data.session);
  assert.equal(guests[2].name, "Ana 2", "nome repetido ganha número");

  res = await client.view(code, { playerId: host.playerId, token: "errado" });
  assert.equal(res.status, 401, "token errado");

  res = await client.view(code, host, "");
  assert.equal(res.status, 200);
  let view = res.data;
  assert.equal(view.phase, "lobby");
  assert.equal(view.players.length, 6, "todos os que entraram juntos estão na sala");
  assert.equal(view.you.host, true);
  assert.equal(view.game, null);
  assert.ok(!JSON.stringify(view).includes(guests[0].token), "tokens não vazam");

  const cards = new Set();
  for (const s of [host, ...guests]) {
    const v = (await client.view(code, s, "")).data;
    assert.equal(v.you.card.length, 25);
    cards.add(v.you.card.join(","));
  }
  assert.equal(cards.size, 6, "cartelas diferentes");

  res = await client.act(code, guests[0], { type: "start" });
  assert.equal(res.status, 403, "só o anfitrião começa");
  res = await client.act(code, guests[0], { type: "bingo" });
  assert.equal(res.status, 409, "não dá para bater antes de começar");
  res = await client.act(code, host, { type: "settings", mode: "line", intervalMs: 1 });
  assert.equal(res.status, 400, "ritmo inválido");
  res = await client.act(code, host, { type: "settings", mode: "line", intervalMs: 3000 });
  assert.equal(res.status, 200);
  assert.equal(res.data.view.mode, "line");

  res = await client.act(code, host, { type: "kick", targetId: guests[4].playerId });
  assert.equal(res.status, 200);
  assert.equal(res.data.view.players.length, 5);
  res = await client.view(code, guests[4]);
  assert.equal(res.status, 401, "quem foi removido perde o acesso");
  guests.pop();

  res = await client.act(code, host, { type: "start" });
  assert.equal(res.status, 200);
  assert.equal(res.data.view.phase, "countdown");
  assert.deepEqual(res.data.view.game.drawn, [], "nada sorteado na contagem");
  res = await client.act(code, host, { type: "start" });
  assert.equal(res.status, 409, "não começa duas vezes");

  const late = (await client.join(code, "Atrasado")).data.session;
  view = (await client.view(code, late, "")).data;
  assert.equal(view.you.playing, false, "quem chega depois só assiste");
  res = await client.act(code, late, { type: "bingo" });
  assert.equal(res.status, 403);

  res = await client.act(code, guests[0], { type: "bingo" });
  assert.equal(res.status, 200);
  assert.deepEqual(res.data.bingo, { ok: false, missing: 4 }, "batida falsa é recusada");

  // Pausa: o sorteio congela e volta de onde parou.
  await sleep(5600);
  res = await client.act(code, host, { type: "pause" });
  assert.equal(res.data.view.phase, "paused");
  const frozen = res.data.view.game.drawn.length;
  assert.ok(frozen >= 1, "já saiu bola");
  await sleep(3500);
  view = (await client.view(code, host, "")).data;
  assert.equal(view.game.drawn.length, frozen, "pausado não sorteia");
  assert.equal(view.game.nextAt, null);
  res = await client.act(code, host, { type: "resume" });
  assert.equal(res.data.view.phase, "playing");
  assert.equal(res.data.view.game.drawn.length, frozen);
  console.log(`pausa ok com ${frozen} bola(s)`);

  // Todos jogam até alguém bater. Todos enxergam a mesma sequência.
  const players = [host, ...guests];
  let winner = null;
  let last = 0;
  while (!winner) {
    const views = await Promise.all(players.map((s) => client.view(code, s)));
    const drawnLists = views.map((v) => v.data.game.drawn);
    const longest = drawnLists.reduce((a, b) => (a.length >= b.length ? a : b));
    for (const list of drawnLists) {
      assert.deepEqual(list, longest.slice(0, list.length), "mesma sequência para todos");
    }
    assert.equal(new Set(longest).size, longest.length, "bola não repete");
    if (longest.length !== last) {
      last = longest.length;
      process.stdout.write(`\rbolas: ${last}  `);
    }
    const ready = [];
    for (let i = 0; i < players.length; i++) {
      const v = views[i].data;
      const left = leftOn(v.you.card, new Set(v.game.drawn), "line");
      await client.view(code, players[i], left);
      if (left === 0) ready.push(players[i]);
    }
    if (ready.length > 0) {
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
      break;
    }
    await sleep(700);
  }
  console.log(`\n${winner.name} bateu com ${winner.balls} bolas`);

  view = (await client.view(code, guests[1], "")).data;
  assert.equal(view.phase, "finished");
  assert.equal(view.game.winner.id, winner.id);
  assert.equal(view.game.drawn.length, winner.balls);
  const drawn = new Set(view.game.drawn);
  assert.equal(leftOn(winner.card, drawn, "line"), 0, "a cartela vencedora confere");
  await sleep(3500);
  view = (await client.view(code, guests[1], "")).data;
  assert.equal(view.game.drawn.length, winner.balls, "sorteio parou quando bateu");
  assert.equal(view.players.find((p) => p.id === winner.id).left, 0);

  res = await client.act(code, guests[0], { type: "restart" });
  assert.equal(res.status, 403);
  res = await client.act(code, host, { type: "restart" });
  assert.equal(res.status, 200);
  assert.equal(res.data.view.phase, "lobby");
  assert.equal(res.data.view.round, 2);
  view = (await client.view(code, late, "")).data;
  assert.equal(view.phase, "lobby");
  assert.equal(view.you.playing, false, "sem rodada, ninguém está jogando");

  // Anfitrião sai: a sala passa para o próximo.
  res = await client.act(code, host, { type: "leave" });
  assert.equal(res.status, 200);
  view = (await client.view(code, guests[0], "")).data;
  assert.equal(view.you.host, true, "o próximo assume a sala");
  assert.equal(view.players.length, 5);

  for (const s of [...guests, late]) await client.act(code, s, { type: "leave" });
  res = await client.view(code, guests[0]);
  assert.equal(res.status, 404, "sala vazia é apagada");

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
