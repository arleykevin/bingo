import type { PlayerView, RoomView } from "@/lib/types";
import { Icon } from "./Icon";

function rank(player: PlayerView, winnerId: string | undefined): number {
  if (player.id === winnerId) return -1;
  if (!player.playing) return 100;
  return player.left ?? 50;
}

function stateOf(
  player: PlayerView,
  inGame: boolean,
  winnerId: string | undefined,
): string {
  if (player.id === winnerId) return "bateu!";
  if (!player.online) return "ausente";
  if (!inGame) return "";
  if (!player.playing) return "assistindo";
  if (player.left === null) return "";
  if (player.left === 0) return "pode bater";
  return player.left === 1 ? "falta 1" : `faltam ${player.left}`;
}

export function Players({
  view,
  onKick,
  limit,
}: {
  view: RoomView;
  /** Só quem comanda tira alguém da sala. */
  onKick?: (id: string) => void;
  /** No telão cabem poucos: mostra os mais perto de bater. */
  limit?: number;
}) {
  const inGame = view.game !== null;
  const winnerId = view.game?.winner?.id;
  const youId = view.you?.id;
  const sorted = inGame
    ? [...view.players].sort((a, b) => rank(a, winnerId) - rank(b, winnerId))
    : view.players;
  const players = limit === undefined ? sorted : sorted.slice(0, limit);
  const hidden = sorted.length - players.length;

  return (
    <>
      <ul className="people">
        {players.map((player) => {
          const hot =
            player.id === winnerId ||
            (inGame && player.playing && player.left !== null && player.left <= 1);
          return (
            <li
              className="people__row"
              key={player.id}
              data-offline={!player.online}
              data-hot={hot}
            >
              <span className="people__name">{player.name}</span>
              {player.id === youId && <span className="tag">você</span>}
              <span className="people__state">
                {stateOf(player, inGame, winnerId)}
              </span>
              {onKick && (
                <button
                  type="button"
                  className="iconbtn iconbtn--small"
                  aria-label={`Tirar ${player.name} da sala`}
                  onClick={() => onKick(player.id)}
                >
                  <Icon name="close" size={18} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {hidden > 0 && (
        <p className="people__more">
          e mais {hidden} {hidden === 1 ? "pessoa" : "pessoas"}
        </p>
      )}
    </>
  );
}
