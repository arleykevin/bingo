# Bingo

Bingo online por salas, para jogar com amigos e família pelo celular.

1. Alguém cria uma sala e manda o link (ou o código de 4 letras).
2. Quem entra recebe uma cartela gerada na hora.
3. Quem criou a sala começa a rodada. O sorteio corre sozinho, no mesmo ritmo para todos.
4. Cada um marca a própria cartela tocando nos números e aperta **BINGO**. O servidor confere e declara quem bateu.

## Rodar no computador

```bash
npm install
npm run dev
```

Abra http://localhost:3000. Sem configurar nada, as salas ficam na memória do computador (somem quando o servidor reinicia), o que basta para testar.

Para testar com mais gente sem chamar ninguém:

```bash
node scripts/bots.mjs entrar CODIGO 4   # coloca 4 jogadores de mentira na sala CODIGO
node scripts/bots.mjs teste             # cria uma sala, joga uma rodada e confere as regras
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

- **Sorteio sem temporizador.** Ao começar, o servidor embaralha as 75 bolas e guarda a hora da primeira. Quantas bolas já saíram é uma conta feita com o relógio (`lib/bingo.ts`), então qualquer instância do servidor responde igual. Os celulares só recebem as bolas que já saíram.
- **Atualização por consulta.** Cada celular pergunta o estado da sala a cada 2 segundos e logo depois de cada bola (`components/Room.tsx`). Com a tela bloqueada ele para de perguntar e retoma ao voltar.
- **Marcação manual, conferência no servidor.** As janelinhas fechadas ficam guardadas no aparelho. Ao apertar BINGO, o servidor confere a cartela contra os números sorteados, sem confiar no aparelho (`lib/rooms.ts`). Se dois apertam juntos, só o primeiro vale.
- **Sala.** Código de 4 letras, até 60 pessoas. Quem entra com a rodada em andamento assiste e joga na próxima. Se quem comanda a sala some por 45 segundos, outra pessoa presente assume. A sala é apagada 12 horas depois da última mudança.

## Onde está cada coisa

| Pasta | O que tem |
| --- | --- |
| `lib/bingo.ts` | Regras: cartela, quem bateu, relógio do sorteio |
| `lib/rooms.ts` | Sala: entrar, começar, pausar, bater, nova rodada |
| `lib/store.ts` | Onde as salas ficam guardadas (memória ou Upstash Redis) |
| `app/api/rooms` | Rotas chamadas pelos celulares |
| `components/` | Telas: início, sala de espera, partida |
| `app/globals.css` | Todo o visual, com as cores no topo do arquivo |
