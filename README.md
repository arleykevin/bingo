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

1. Suba o projeto para o GitHub e importe em https://vercel.com/new. O arquivo `vercel.json` já avisa que é um projeto Next.js.
2. Escolha onde as salas ficam guardadas (abaixo). Na Vercel não existe um servidor ligado o tempo todo, então a memória do servidor não serve.
3. Depois de publicar, abra `https://SEU-SITE/api/status`. A página responde onde as salas estão sendo guardadas e se o armazenamento está respondendo, por exemplo `{"armazenamento":"Cloudflare R2","funcionando":true}`.

O site escolhe o armazenamento sozinho, pelas variáveis de ambiente que encontrar:

| Armazenamento | Quando é usado | Para quê serve |
| --- | --- | --- |
| **Cloudflare R2** | Existem `R2_URL`, `R2_ACCESS_KEY_ID` e `R2_SECRET_ACCESS_KEY` | Uso de verdade. Sem banco de dados: cada sala é um arquivo pequeno em um bucket. |
| **Upstash Redis** | Existem `KV_REST_API_URL` e `KV_REST_API_TOKEN` (ou `UPSTASH_REDIS_REST_URL` e `UPSTASH_REDIS_REST_TOKEN`) | Uso de verdade, para quem prefere um Redis. |
| **Cache da Vercel** | Nenhuma variável configurada | Provisório. Funciona sem configurar nada, mas a Vercel pode apagar uma sala se precisar de espaço, e o plano gratuito tem limite mensal (1 milhão de leituras e 200 mil gravações, somando todos os projetos da conta). |

Toda vez que mudar uma variável de ambiente, publique de novo (Deployments → ⋯ → Redeploy): o site só enxerga as variáveis na publicação seguinte.

### Cloudflare R2

O plano gratuito do R2 dá, por mês, 10 GB, 1 milhão de gravações e 10 milhões de leituras. O bingo usa uma fração disso.

1. No painel do Cloudflare, abra **R2 Object Storage** e crie um bucket chamado `bingo`.
2. Ainda em R2, em **Overview → Account Details → API Tokens**, clique em **Manage** e crie um token com a permissão **Object Read & Write**, limitado ao bucket `bingo`.
3. Copie o **Access Key ID** e o **Secret Access Key**. O segredo aparece uma única vez.
4. Na Vercel, em **Settings → Environment Variables** do projeto, crie:

   | Nome | Valor |
   | --- | --- |
   | `R2_URL` | O endereço "S3 API" que o painel mostra no bucket, com o nome dele no fim: `https://ID-DA-CONTA.r2.cloudflarestorage.com/bingo` |
   | `R2_ACCESS_KEY_ID` | O Access Key ID |
   | `R2_SECRET_ACCESS_KEY` | O Secret Access Key |

5. Publique de novo e confira em `/api/status`.

As chaves ficam só na Vercel: nunca coloque em arquivo que vai para o GitHub.

O bucket não precisa de endereço público. Deixe desligados o **Public Development URL** (`pub-….r2.dev`) e os **Custom Domains** do bucket: o jogo conversa com o R2 só pelas chaves, e por um endereço público ninguém consegue gravar. O arquivo de cada sala guarda as chaves de quem comanda e a ordem das bolas; por segurança o nome dele termina com um trecho que só o servidor sabe calcular, mas o certo é o bucket ficar fechado.

O R2 não apaga arquivo sozinho. O jogo ignora sala parada há mais de 12 horas e reaproveita o código, mas o arquivo continua lá (são poucos KB). Para limpar de vez, crie no bucket, em **Settings → Object Lifecycle Rules**, uma regra que apague o que estiver na pasta `salas/` depois de 1 dia.

### Upstash Redis

No projeto da Vercel, abra **Storage**, escolha **Upstash → Redis**, crie o banco (o plano grátis serve) e conecte ao projeto. A Vercel cria as variáveis sozinha.

### Endereço próprio

Na Vercel, em **Settings → Domains**, adicione o endereço (por exemplo `bingo.seudominio.com.br`). A Vercel mostra o registro de DNS que precisa existir, em geral um CNAME. Se o DNS for do Cloudflare, deixe esse registro como **Somente DNS** (nuvem cinza): com o proxy ligado a Vercel não consegue emitir o certificado e o endereço responde com erro 525. O endereço do site é da Vercel: não ligue esse mesmo endereço ao bucket do R2, senão ele passa a mostrar "Object not found".

### Testar o R2 ou o Redis no computador

Coloque as mesmas variáveis em um arquivo `.env.local` na pasta do projeto (ele não vai para o GitHub) e rode `npm run dev`. Depois `node scripts/bots.mjs teste` joga duas rodadas usando o armazenamento de verdade.

## Como funciona

- **Sorteio.** Ao começar, o servidor embaralha as 75 bolas e nunca manda a sequência inteira para ninguém: cada tela só recebe as bolas que já saíram. No clique, o servidor conta os toques de quem comanda (toque duplo não tira duas bolas). No automático não há temporizador: quantas bolas já saíram é uma conta feita com o relógio (`lib/bingo.ts`), então qualquer instância do servidor responde igual.
- **Atualização por consulta.** Cada tela pergunta o estado da sala a cada 1 ou 2 segundos e logo depois de cada bola (`components/useRoom.ts`). Com a tela bloqueada ela para de perguntar e retoma ao voltar.
- **Marcação manual, conferência no servidor.** As janelinhas fechadas ficam guardadas no aparelho. Ao apertar BINGO, o servidor confere a cartela contra os números sorteados, sem confiar no aparelho (`lib/rooms.ts`). Se dois apertam juntos, só o primeiro vale.
- **Quem pode o quê.** Ao criar a sala, o navegador recebe a chave de comando; ao entrar, cada jogador recebe a chave da própria cartela. Só o comando começa, sorteia, pausa, encerra, tira alguém ou fecha a sala; só jogador bate. O telão não tem chave: quem tiver o código consegue assistir.
- **Armazenamento.** Cada sala é um registro com versão: toda mudança só é gravada se ninguém gravou antes, senão o servidor lê de novo e refaz (`lib/store.ts`). Para gastar pouco, cada instância do servidor reaproveita a última leitura por meio segundo e junta os avisos de "estou online" para gravar de uma vez. Quando vai decidir alguma coisa (mudar a sala, recusar alguém), lê de novo na hora; e a tela ignora resposta mais velha do que a que já mostrou.
- **Sala.** Código de 4 letras, até 60 jogadores. Quem entra com a rodada em andamento assiste e joga na próxima. A sala some quando quem comanda fecha, ou 12 horas depois da última mudança.

## Onde está cada coisa

| Pasta | O que tem |
| --- | --- |
| `lib/bingo.ts` | Regras: cartela, quem bateu, relógio do sorteio |
| `lib/rooms.ts` | Sala: entrar, começar, sortear, pausar, bater, nova rodada |
| `lib/store.ts` | Onde as salas ficam guardadas (Cloudflare R2, Upstash Redis, cache da Vercel ou memória) |
| `app/api/rooms` | Rotas chamadas pelas telas |
| `app/api/status` | Conferência do armazenamento, para quem publica |
| `components/Admin.tsx` | Tela de comando |
| `components/Telao.tsx` | Telão |
| `components/Room.tsx`, `Lobby.tsx`, `Match.tsx` | Tela do jogador: entrada, espera e partida |
| `components/Draw.tsx`, `Globe.tsx` | Peças do sorteio usadas pelas três telas |
| `app/globals.css` | Todo o visual, com as cores no topo do arquivo |
