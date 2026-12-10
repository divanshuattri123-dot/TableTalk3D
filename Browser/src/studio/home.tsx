import { createRoot } from "react-dom/client";
import { legacyRoomDestination } from "../platform";
import { studioGames } from "./catalog";
import GameCard from "./GameCard";
import { StudioLayout } from "./StudioLayout";

const invite = legacyRoomDestination(window.location.href);
if (invite) {
  window.location.replace(invite);
} else {
  createRoot(document.getElementById("root")!).render(
    <StudioLayout gamesPage>
      <main className="studio-width studio-home" id="studio-content">
        <h1>Table Talk <em>Productions</em></h1>
        <p className="studio-intro">Board games with friends. Strategy games with stakes.</p>
        <div className="studio-catalog">
          {studioGames.map(game => <GameCard game={game} key={game.destination} />)}
        </div>
      </main>
    </StudioLayout>
  );
}
