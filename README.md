# Bingo

Bingo online por salas, para jogar com amigos e família. São três telas:

| Tela | Endereço | Para quem |
| --- | --- | --- |
| **Comando** | `/sala/CODIGO/admin` | Quem cria a sala. Escolhe as regras e o prêmio, tira as bolas e abre as rodadas. Não tem cartela. |
| **Telão** | `/sala/CODIGO/telao` | A TV ou o projetor. Mostra o globo, a bola da vez, os 75 números, o prêmio, quem está perto de bater e quem já ganhou. Não pede nome nem senha. |
| **Cartela** | `/sala/CODIGO` | Cada jogador, no celular. Digita o nome, recebe uma cartela e marca os números. |

Como é uma partida:

1. Alguém cria a sala na página inicial e cai na tela de comando. De lá manda o link para a turma e abre o telão.
2. Cada pessoa que entra digita o nome e recebe uma cartela gerada na hora.
3. Quem comanda escolhe como bate (cartela cheia ou uma linha), o prêmio e como as bolas saem: **no clique** (uma bola a cada toque em "Sortear") ou **automático** (uma bola a cada 3, 5 ou 8 segundos, com pausa).
4. Cada um marca a própria cartela e aperta **BINGO**. O servidor confere e declara quem bateu. O ganhador entra na lista da sala, com o prêmio da rodada.

O comando fica no navegador que criou a sala: abrir `/admin` em outro aparelho não dá acesso. Quem comanda e também quer jogar entra como jogador em outra aba ou no celular.

## Rodar no computador

```bash
npm install
npm run dev
```

Abra http://localhost:3000. Sem configurar nada, as salas ficam na memória do computador (somem quando o servidor reinicia), o que basta para testar.

Para testar com mais gente sem chamar ninguém:

```bash
node scripts/bots.mjs entrar CODIGO 4   # coloca 4 jogadores de mentira na sala CODIGO
node scripts/bots.mjs teste             # cria uma sala, joga duas rodadas e confere as regras
```

Se o servidor não estiver na porta 3000, passe o endereço no fim: `node scripts/bots.mjs teste http://localhost:3210`.

## Publicar na Vercel

Na Vercel não existe um servidor ligado o tempo todo, então as salas ficam em um Redis da Upstash (o plano grátis serve).

**Pelo painel**

1. Suba o projeto para o GitHub e importe em https://vercel.com/new.
2. No projeto, abra **Storage**, escolha **Upstash → Redis** e crie o banco. Se puder escolher a região, pegue a mais perto dos jogadores.
3. Conecte o banco ao projeto. A Vercel cria sozinha as variáveis `KV_REST_API_URL` e `KV_REST_API_TOKEN`.
4. Faça um novo deploy (Deployments → ⋯ → Redeploy) para o site passar a enxergar as variáveis.

**Pela linha de comando**

```bash
npm i -g vercel
vercel                          # liga a pasta a um projeto e publica uma prévia
vercel integration add upstash  # cria o Redis e as variáveis
vercel --prod
```

Sem o Redis configurado, o site publicado abre, mas avisa "O banco de dados do jogo ainda não foi configurado" ao criar uma sala.

Para usar o Redis da Vercel também no computador: `vercel env pull .env.local`.

## Como funciona

- **Sorteio.** Ao começar, o servidor embaralha as 75 bolas e nunca manda a sequência inteira para ninguém: cada tela só recebe as bolas que já saíram. No clique, o servidor conta os toques de quem comanda (toque duplo não tira duas bolas). No automático não há temporizador: quantas bolas já saíram é uma conta feita com o relógio (`lib/bingo.ts`), então qualquer instância do servidor responde igual.
- **Atualização por consulta.** Cada tela pergunta o estado da sala a cada 1 ou 2 segundos e logo depois de cada bola (`components/useRoom.ts`). Com a tela bloqueada ela para de perguntar e retoma ao voltar.
- **Marcação manual, conferência no servidor.** As janelinhas fechadas ficam guardadas no aparelho. Ao apertar BINGO, o servidor confere a cartela contra os números sorteados, sem confiar no aparelho (`lib/rooms.ts`). Se dois apertam juntos, só o primeiro vale.
- **Quem pode o quê.** Ao criar a sala, o navegador recebe a chave de comando; ao entrar, cada jogador recebe a chave da própria cartela. Só o comando começa, sorteia, pausa, encerra, tira alguém ou fecha a sala; só jogador bate. O telão não tem chave: quem tiver o código consegue assistir.
- **Sala.** Código de 4 letras, até 60 jogadores. Quem entra com a rodada em andamento assiste e joga na próxima. A sala some quando quem comanda fecha, ou 12 horas depois da última mudança.

## Onde está cada coisa

| Pasta | O que tem |
| --- | --- |
| `lib/bingo.ts` | Regras: cartela, quem bateu, relógio do sorteio |
| `lib/rooms.ts` | Sala: entrar, começar, sortear, pausar, bater, nova rodada |
| `lib/store.ts` | Onde as salas ficam guardadas (memória ou Upstash Redis) |
| `app/api/rooms` | Rotas chamadas pelas telas |
| `components/Admin.tsx` | Tela de comando |
| `components/Telao.tsx` | Telão |
| `components/Room.tsx`, `Lobby.tsx`, `Match.tsx` | Tela do jogador: entrada, espera e partida |
| `components/Draw.tsx`, `Globe.tsx` | Peças do sorteio usadas pelas três telas |
| `app/globals.css` | Todo o visual, com as cores no topo do arquivo |
