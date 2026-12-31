# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Next.js (App Router) publicado na Vercel, com as salas guardadas em Redis da Upstash (instalado pelo Marketplace da Vercel). Confirmado pelo usuário em 31/12/2026. Em desenvolvimento local, sem as chaves do Redis, as salas ficam em memória.

## Users

Grupos de amigos e família, de idades misturadas, jogando juntos em festas, encontros em casa ou chamadas de vídeo. Cada pessoa joga no próprio celular. Uma pessoa do grupo cria a sala e chama as outras.

## Product Purpose

Um bingo online por salas. Alguém cria uma sala, os outros entram pelo código ou pelo link e cada um recebe uma cartela gerada automaticamente. Quando todos entraram, quem criou a sala começa a partida; o sorteio corre sozinho, no mesmo ritmo para todos, até alguém bater. Sucesso é o grupo inteiro conseguir entrar e jogar uma rodada completa sem ninguém precisar explicar nada.

## Operating Context

- A sala é compartilhada por link ou código, normalmente pelo WhatsApp.
- Durante a partida as pessoas estão conversando e rindo; olham para o celular a cada bola.
- Celulares bloqueiam a tela, perdem sinal e voltam: o jogador precisa reencontrar a mesma cartela.

## Capabilities and Constraints

- Cartela de 75 bolas, 5×5, colunas B-I-N-G-O, casa central livre.
- A marcação é manual (confirmado): o jogador toca nos números da própria cartela e aperta BINGO; o servidor confere a cartela contra os números sorteados.
- O sorteio é automático e controlado pelo servidor; ninguém vê números futuros.
- Quem criou a sala começa, pausa e abre nova rodada. Quem criou a sala também joga com cartela.
- Na Vercel não há servidor permanente: o estado da sala fica no Redis e o celular consulta o servidor a cada bola.
- Nome do jogo: "Bingo" (decidido).
- Não decidido: tamanho máximo esperado de uma sala; prêmios ou qualquer coisa envolvendo dinheiro (hoje não existe).

## Evidence on Hand

Nenhum material de marca, logo, foto ou depoimento. Nada disso deve ser inventado.

## Product Principles

1. Entrar tem que ser mais fácil do que explicar: um link, um nome, e a pessoa já tem cartela.
2. Todo mundo vê a mesma bola ao mesmo tempo; o jogo é do grupo, não de cada tela.
3. O celular some, o jogo continua: reconexão devolve a mesma cartela e as mesmas marcações.
4. Quem decide quem bateu é o servidor, nunca o aparelho do jogador.

## Accessibility & Inclusion

Público de idades misturadas, incluindo pessoas mais velhas e crianças: números grandes, alvos de toque folgados e nenhuma informação transmitida só por cor.
