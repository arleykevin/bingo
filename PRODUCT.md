# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Next.js (App Router) publicado na Vercel. As salas ficam em um bucket do Cloudflare R2, escolhido pelo usuário em 31/12/2026 no lugar do Redis da Upstash, para não precisar de banco de dados. O Redis continua aceito, e sem nada configurado o site usa o cache da própria Vercel, de forma provisória. Em desenvolvimento local, sem chave nenhuma, as salas ficam em memória.

## Users

Grupos de amigos e família, de idades misturadas, jogando juntos em festas, encontros em casa ou chamadas de vídeo. Há três papéis: uma pessoa comanda o bingo (cria a sala e tira as bolas), todos acompanham o sorteio em um telão (TV ou projetor) e cada jogador marca a própria cartela no celular.

## Product Purpose

Um bingo online por salas, com três telas: comando, telão e cartela. Alguém cria uma sala e passa a comandá-la; os outros entram pelo código ou pelo link, digitam o nome e recebem uma cartela gerada automaticamente. Quem comanda começa a rodada e tira as bolas (no clique ou no automático) até alguém bater. Sucesso é o grupo inteiro conseguir entrar e jogar uma rodada completa sem ninguém precisar explicar nada.

## Operating Context

- A sala é compartilhada por link ou código, normalmente pelo WhatsApp; o telão mostra o endereço e o código para quem chega depois.
- O telão é visto de longe, em TV ou projetor, em uma sala com gente conversando.
- Durante a partida as pessoas estão conversando e rindo; olham para o telão e para o celular a cada bola.
- Celulares bloqueiam a tela, perdem sinal e voltam: o jogador precisa reencontrar a mesma cartela.

## Capabilities and Constraints

- Cartela de 75 bolas, 5×5, colunas B-I-N-G-O, casa central livre.
- A marcação é manual (confirmado): o jogador toca nos números da própria cartela e aperta BINGO; o servidor confere a cartela contra os números sorteados.
- Todo jogador digita um nome para entrar (confirmado). Quem comanda não precisa de nome.
- O sorteio é controlado pelo servidor; ninguém vê números futuros. Quem comanda escolhe a cada rodada: no clique (uma bola por toque) ou automático (3, 5 ou 8 segundos), confirmado em 31/12/2026.
- Quem criou a sala só comanda: escolhe regras e prêmio, começa, sorteia, pausa, encerra e abre nova rodada. Não tem cartela (confirmado); para jogar, entra como jogador em outro aparelho ou aba.
- O telão mostra a bola da vez, os 75 números, os jogadores com quanto falta, o prêmio da rodada e os ganhadores das rodadas (confirmado). Não tem QR code.
- O prêmio é um texto livre digitado por quem comanda; o jogo não lida com dinheiro.
- Na Vercel não há servidor permanente: o estado da sala fica no armazenamento (R2, Redis ou cache) e o celular consulta o servidor a cada bola.
- Nome do jogo: "Bingo" (decidido).
- Não decidido: tamanho máximo esperado de uma sala.

## Evidence on Hand

Nenhum material de marca, logo, foto ou depoimento. Nada disso deve ser inventado.

## Product Principles

1. Entrar tem que ser mais fácil do que explicar: um link, um nome, e a pessoa já tem cartela.
2. Todo mundo vê a mesma bola ao mesmo tempo, no telão e no celular; o jogo é do grupo, não de cada tela.
3. O celular some, o jogo continua: reconexão devolve a mesma cartela e as mesmas marcações.
4. Quem decide quem bateu é o servidor, nunca o aparelho do jogador.

## Accessibility & Inclusion

Público de idades misturadas, incluindo pessoas mais velhas e crianças: números grandes, alvos de toque folgados e nenhuma informação transmitida só por cor.
