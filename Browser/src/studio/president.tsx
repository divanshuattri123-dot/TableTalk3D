import { createRoot } from "react-dom/client";
import { presidentPreviewAvailable, presidentSimulator as game } from "./catalog";
import { GameStatus, StudioArrow, StudioLayout } from "./StudioLayout";

const decisions = [
  ["World map", "Choose one of eight fictional countries. Each starts with its own treasury, harvest, economy, and level of public support."],
  ["Budget", "Set a tax rate, fund services and infrastructure, and keep enough cash for a possible council levy."],
  ["Laws", "Choose up to one reform each round. Enacted laws keep shaping your country’s economy and public approval."],
  ["Diplomacy", "Trade food and credits, sign mutual alliances, or impose a trade sanction that costs you political support."],
  ["Crises and election", "Vote on eight crises drawn from 24 events. Your final score weighs approval, economy, reserves, and deals."]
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
          {presidentPreviewAvailable && <a className="studio-cta president-play" href="./president-game.html">Play multiplayer <StudioArrow /></a>}
        </div>
      </section>
      <section className="president-concept" aria-labelledby="president-concept-heading">
        <div className="president-concept-intro">
          <h2 id="president-concept-heading">Your term in office</h2>
          <p>{presidentPreviewAvailable ? "Invite 2–4 players. Every president plans at the same time, with up to two minutes to lock each round." : "President Simulator is in development."}</p>
        </div>
        <dl className="president-briefs">
          {decisions.map(([name, detail]) => <div key={name}><dt>{name}</dt><dd>{detail}</dd></div>)}
        </dl>
      </section>
    </main>
  </StudioLayout>
);
