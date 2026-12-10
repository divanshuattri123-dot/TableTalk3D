import type { StudioGame } from "./catalog";
import { GameStatus, StudioArrow } from "./StudioLayout";

export default function GameCard({ game }: { game: StudioGame }) {
  const released = game.status === "released";
  return (
    <article className={`studio-game studio-theme-${game.theme}`}>
      <div className="studio-game-art">
        <img {...game.artwork} decoding="async" />
      </div>
      <div className="studio-game-copy">
        <div className="studio-game-meta">
          <p>{game.genre}</p>
          <GameStatus status={game.status} />
        </div>
        <h2>{game.name}</h2>
        <p className="studio-game-description">{game.description}</p>
        <a className="studio-cta" href={game.destination}>
          {released ? "Play Now" : "View Game"} <StudioArrow />
        </a>
      </div>
    </article>
  );
}
