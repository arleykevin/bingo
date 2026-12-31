import { FREE, LETTERS, letterOf } from "@/lib/bingo";
import { Icon } from "./Icon";

type CardProps = {
  card: number[];
  /** Números com a janelinha fechada. */
  marks: ReadonlySet<number>;
  label: string;
  /** Sem `onToggle` a cartela é só para olhar. */
  onToggle?: (n: number) => void;
  /** Número que o jogador tocou sem ter saído: treme para avisar. */
  shake?: { n: number; id: number } | null;
};

export function Card({ card, marks, label, onToggle, shake }: CardProps) {
  return (
    <div className="card" role="group" aria-label={label}>
      <div className="card__head" aria-hidden="true">
        {LETTERS.map((letter) => (
          <span key={letter}>{letter}</span>
        ))}
      </div>
      <div className="card__grid">
        {card.map((n) => {
          if (n === FREE) {
            return (
              <div className="cell cell--free" data-marked="true" key="livre">
                <span className="cell__shutter" aria-hidden="true" />
                <span className="cell__num">
                  <Icon name="star" size={26} />
                  <span className="sr-only">Casa livre</span>
                </span>
              </div>
            );
          }
          const marked = marks.has(n);
          const name = `${letterOf(n)} ${n}`;
          if (!onToggle) {
            return (
              <div className="cell" data-marked={marked} key={n}>
                <span className="cell__shutter" aria-hidden="true" />
                <span className="cell__num">{n}</span>
                <span className="sr-only">
                  {marked ? ", marcado" : ", aberto"}
                </span>
              </div>
            );
          }
          return (
            <button
              type="button"
              className="cell"
              key={n}
              aria-pressed={marked}
              aria-label={name}
              data-shake={
                shake?.n === n ? (shake.id % 2 === 0 ? "a" : "b") : undefined
              }
              onClick={() => onToggle(n)}
            >
              <span className="cell__shutter" aria-hidden="true" />
              <span className="cell__num">{n}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function Ball({
  n,
  size = "now",
}: {
  n: number;
  size?: "now" | "past";
}) {
  const letter = letterOf(n);
  return (
    <span className={`ball ball--${size}`}>
      {size === "now" && <span className="ball__letter">{letter}</span>}
      <span className="ball__num">{n}</span>
      {size === "past" && <span className="sr-only">, coluna {letter}</span>}
    </span>
  );
}
