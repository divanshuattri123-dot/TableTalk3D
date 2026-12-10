import { createRoot } from "react-dom/client";
import { presidentSimulator as game } from "./catalog";
import { GameStatus, StudioLayout } from "./StudioLayout";

const decisions = [
  ["Budget", "Decide which public services get funded when there isn’t enough money for every promise."],
  ["Domestic policy", "Choose which reforms to pursue and weigh who benefits from each decision."],
  ["Diplomacy", "Negotiate with neighboring governments, manage tensions, and choose your allies."],
  ["Public approval", "Watch how voters respond as your decisions and compromises take effect."]
];

createRoot(document.getElementById("root")!).render(
  <StudioLayout>
    <main className="studio-width studio-president studio-theme-strategy" id="studio-content">
      <a className="studio-back" href="./"><span aria-hidden="true">←</span> All games</a>
      <section className="president-hero" aria-labelledby="president-name">
        <img {...game.artwork} fetchPriority="high" decoding="async" />
        <div className="president-hero-copy">
          <GameStatus status={game.status} />
          <h1 id="president-name">{game.name}</h1>
          <p>{game.description}</p>
        </div>
      </section>
      <section className="president-concept" aria-labelledby="president-concept-heading">
        <div className="president-concept-intro">
          <h2 id="president-concept-heading">The decisions ahead</h2>
          <p>President Simulator is in development. Here are the decisions we’re designing the game around.</p>
        </div>
        <dl className="president-briefs">
          {decisions.map(([name, detail]) => <div key={name}><dt>{name}</dt><dd>{detail}</dd></div>)}
        </dl>
      </section>
    </main>
  </StudioLayout>
);
