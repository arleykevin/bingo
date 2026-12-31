---
version: 1
slug: "app-sala-code-page-tsx"
primary_target: "app/sala/[code]/page.tsx"
related_targets: ["app/page.tsx"]
---

# Surface brief: sala de bingo (lobby, partida, fim) e tela inicial

Scope: `app/sala/[code]/page.tsx` (lobby, partida, fim de rodada) and `app/page.tsx` (criar sala / entrar com código). Visitor mode: Operate.

Audience and job: amigos e família, idades misturadas, cada um no próprio celular, no meio de uma festa ou chamada. Entrar na sala, acompanhar a bola da vez, marcar a própria cartela à mão e apertar BINGO antes dos outros. Confirmed: marcação manual; quem cria a sala também joga; nome do jogo é "Bingo".

Constraints: a partida precisa caber em uma tela de celular sem rolar (bola, cartela, botão BINGO). Números grandes, alvos de toque folgados, nada transmitido só por cor. Sem prêmios, dinheiro ou marca de terceiros.

Unresolved: tamanho máximo de sala; nome próprio do jogo no futuro.

## Direction contract

THESIS: The card is a toy you operate with a finger: marking a number closes a red plastic window over it. Refuses the casino-app arrangement (dark purple ground, glossy 3D balls, gold).

OWN-WORLD: A 1970s/80s boxed bingo toy in flat offset colour. Royal-blue box-lid ground, white coated-cardboard cards printed in navy ink, translucent tomato-red shutters with a finger ridge, egg-yolk yellow for the ball in play and the primary action. Fat rounded display lettering (Titan One), Rubik for text and tabular numerals. Die-cut rounded corners, no gloss, no gradients.

STORY: The visitor sees they are in a room with their people, gets their own card, follows the ball in play, closes windows by hand, and presses BINGO first.

FIRST VIEWPORT: Phone, 390x844, match screen. Blue top bar: wordmark, room code, player count, sound toggle. Ball strip: yellow disc about 120px with column letter and number, a time bar to the next ball, the five previous balls on a fixed shrinking size ramp. The 5x5 card spans the width, cells about 62px. Full-width BINGO button fixed at the bottom showing how many numbers are left until it arms.

SIGNATURE: the sliding shutter. Tapping a drawn number slides the red window across with a short stop; tapping again opens it. The wordmark on the home screen is five such cells. Motion grammar: plastic parts, short travel, exponential ease-out, one drop-in for each new ball.

RAISES: every state stays printed on the object (winning card shown with all windows closed; drawn numbers stay struck on the board), from the ticket wallet. Whole match on one phone screen, from the high-density site. Previous balls on a fixed size ramp, from the star atlas. Colour has jobs only (blue shell, yellow ball in play and action, red marked), from the lexicon. The number in play is the largest thing on screen by a wide margin, from the type specimen.

FORM: boxed toy bingo with sliding windows, position 5 of 7 on the grounded list; seed:9596f08ba8a25b76.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
