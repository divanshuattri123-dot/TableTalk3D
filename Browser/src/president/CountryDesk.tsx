import { useEffect, useState } from "react";
import { getCrisis, scoreCountry, TOTAL_ROUNDS } from "./engine";
import type { Country, PlayerCommand, PresidentSnapshot } from "./engine";
import { BudgetPanel, CouncilPanel, DiplomacyPanel, RoundReport } from "./Panels";
import { WorldDesk } from "./WorldDesk";

const tabs = [
  ["world", "World map"],
  ["office", "Budget & laws"],
  ["diplomacy", "Diplomacy"],
  ["council", "Council"],
  ["reports", "Reports"]
] as const;
type DeskTab = typeof tabs[number][0];

function RoundClock({ deadline, offset }: { deadline: number | null; offset: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  const remaining = Math.max(0, Math.ceil(((deadline ?? now + offset) - offset - now) / 1000));
  return <div className="pres-clock" data-urgent={remaining <= 20}>
    <strong>{Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}</strong>
    <span>{remaining ? "Time remaining" : "Resolving round"}</span>
  </div>;
}

function Metrics({ country }: { country: Country }) {
  return <dl className="pres-metrics">
    <div><dt>Approval</dt><dd>{country.approval}%</dd></div>
    <div><dt>Treasury</dt><dd>{country.treasury}</dd></div>
    <div><dt>Food</dt><dd>{country.food}</dd></div>
    <div><dt>Economy</dt><dd>{country.economy}</dd></div>
  </dl>;
}

export default function CountryDesk({ state, country, connected, message, clockOffset, send }: {
  state: PresidentSnapshot;
  country: Country;
  connected: boolean;
  message: string;
  clockOffset: number;
  send: (command: PlayerCommand) => void;
}) {
  const [tab, setTab] = useState<DeskTab>("world");
  const [tradePartner, setTradePartner] = useState<string>();
  const crisis = getCrisis(state.round, state.crisisSeed);
  const finished = state.phase === "finished";
  const winners = state.countries.filter(other => state.winnerIds.includes(other.id));
  const standing = finished ? [...state.countries].sort((a, b) => scoreCountry(b) - scoreCountry(a)) : state.countries;
  const incoming = state.offers.filter(offer => offer.to === country.id).length
    + state.allianceOffers.filter(offer => offer.to === country.id).length;
  const recent = state.lastRound?.changes.find(change => change.id === country.id);

  return <div className="pres-desk">
    <header className="pres-desk-header">
      <div>
        <p className="pres-eyebrow">{finished ? "Election results" : `Round ${state.round} of ${TOTAL_ROUNDS}`} · Room {state.room}</p>
        <h1>{finished ? winners.map(winner => winner.country).join(" & ") || "Term complete" : country.country}</h1>
        <p>{finished ? (winners.length > 1 ? "Joint winners" : "Wins the election") : `${country.name} · President`}</p>
        {!finished && <p className="pres-mobile-metrics">{country.approval}% approval · {country.treasury} credits · {country.food} food</p>}
      </div>
      {!finished && <RoundClock deadline={state.deadline} offset={clockOffset} />}
    </header>
    {!connected && <p className="pres-notice" role="status">Reconnecting. The room clock is still running.</p>}
    {message && <p className="pres-notice" role="alert">{message}</p>}
    {!finished && <div className="pres-briefing"><div>
      <p className="pres-eyebrow">World briefing</p><strong>{crisis.title}</strong><p>{crisis.description}</p>
    </div><button type="button" className="pres-secondary" onClick={() => setTab("council")}>Open council vote</button></div>}
    {!finished && recent && <div className="pres-round-result">
      <span>Round {state.lastRound?.round} · Approval {recent.approval > 0 ? "+" : ""}{recent.approval} pp · Council motion {state.lastRound?.passed ? "passed" : "failed"}</span>
      <button type="button" onClick={() => setTab("reports")}>Read report</button>
    </div>}

    <div className="pres-desk-layout">
      <section className="pres-assembly" aria-labelledby="pres-assembly-heading">
        <h2 id="pres-assembly-heading">{finished ? "Final standings" : "Summit chamber"}</h2>
        {standing.map(other => <article className="pres-country" key={other.id} data-seat={state.countries.indexOf(other)}>
          <div className="pres-country-heading">
            <div><h3>{other.country}</h3><p>{other.name}{other.id === country.id ? " · you" : ""}</p></div>
            {finished ? <strong className="pres-score">{scoreCountry(other)} pts</strong>
              : <span className="pres-seat-state">{state.lockedIds.includes(other.id) ? "Locked" : "Planning"}</span>}
          </div>
          <Metrics country={other} />
        </article>)}
        {finished && <p className="pres-score-note">Score = 2 × approval + 2 × economy + up to 40 for savings + up to 12 for food + 3 per accord.</p>}
      </section>

      {finished ? <section className="pres-panel pres-finale">
        <RoundReport state={state} country={country} />
        <a className="pres-primary" href="./president-game.html">Open another room</a>
      </section> : <section className="pres-panel pres-desk-work">
        <nav className="pres-desk-tabs" aria-label="Presidential desk">
          {tabs.map(([id, label]) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>
            {label}{id === "diplomacy" && incoming > 0 && <span> {incoming}</span>}
          </button>)}
        </nav>
        <div className="pres-tab-content" hidden={tab !== "world"}>
          <WorldDesk state={state} country={country} connected={connected} send={send} onTrade={target => {
            setTradePartner(target);
            setTab("diplomacy");
          }} />
        </div>
        <div key={state.round} className="pres-tab-content" hidden={tab === "world"}>
          <div hidden={tab !== "office"}><BudgetPanel state={state} country={country} send={send} connected={connected} /></div>
          <div hidden={tab !== "diplomacy"}><DiplomacyPanel key={tradePartner} state={state} country={country} send={send} connected={connected} preferredTarget={tradePartner} /></div>
          <div hidden={tab !== "council"}><CouncilPanel state={state} send={send} connected={connected} /></div>
          <div hidden={tab !== "reports"}><RoundReport state={state} country={country} /></div>
        </div>
      </section>}
    </div>
  </div>;
}
