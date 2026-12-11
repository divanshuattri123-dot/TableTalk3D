import { useRef, useState } from "react";
import { ALLIANCE_CREDITS, ALLIANCE_FOOD, estimateBudget, hasSanctionBetween, SANCTION_APPROVAL_COST, SANCTION_COST, SANCTION_TREASURY_LOSS } from "./engine";
import type { Country, PlayerCommand, PresidentSnapshot } from "./engine";
import { getNation, NATIONS } from "./world";
import type { NationId } from "./world";
import WorldMap from "./WorldMap";
import "./worldDesk.css";

interface WorldProps {
  state: PresidentSnapshot;
  country: Country;
  connected: boolean;
  send: (command: PlayerCommand) => void;
}

const nationId = (country: Country) => country.countryId ?? NATIONS.find(nation => nation.name === country.country)?.id;
const otherAlly = (state: PresidentSnapshot, id: string) => {
  const ally = state.alliances.find(pact => pact.a === id || pact.b === id);
  return ally && (ally.a === id ? ally.b : ally.a);
};

function revealDetails(sheet: HTMLElement | null) {
  if (sheet && matchMedia("(max-width: 640px) and (pointer: coarse)").matches)
    requestAnimationFrame(() => sheet.scrollIntoView({ block: "start" }));
}

function NationProfile({ id, country }: { id: string; country?: Country }) {
  const nation = getNation(id);
  if (!nation) return null;
  const stats = country ?? nation;
  return <div className="pres-nation-profile">
    <p className="pres-eyebrow">{nation.capital} · {nation.character}</p>
    <h3>{nation.name}</h3>
    <p>{nation.description}</p>
    <dl className="pres-nation-stats">
      <div><dt>Treasury</dt><dd>{stats.treasury}</dd></div>
      <div><dt>Food</dt><dd>{stats.food}</dd></div>
      <div><dt>Harvest / round</dt><dd>{stats.harvest}</dd></div>
      <div><dt>Approval</dt><dd>{stats.approval}%</dd></div>
      <div><dt>Economy</dt><dd>{stats.economy}</dd></div>
    </dl>
  </div>;
}

export function CountrySelection({ state, country, connected, send }: WorldProps) {
  const [selected, setSelected] = useState<string>(nationId(country) ?? NATIONS[0].id);
  const sheet = useRef<HTMLDivElement>(null);
  const nation = getNation(selected);
  const owner = state.countries.find(candidate => nationId(candidate) === selected);
  const own = owner?.id === country.id;
  return <section className="pres-atlas-section" aria-labelledby="pres-choose-country">
    <h2 id="pres-choose-country">Choose your country</h2>
    <p>Select any unclaimed country before the host starts. Each has a different mix of reserves, food production, and political support.</p>
    <div className="pres-world-layout">
      <WorldMap selectedId={selected} countries={state.countries} viewerId={country.id} onSelect={id => {
        setSelected(id);
        revealDetails(sheet.current);
      }} />
      <div className="pres-nation-sheet" ref={sheet}>
        <NationProfile id={selected} />
        {nation && <div className="pres-nation-actions">
          <button type="button" className="pres-primary" disabled={!connected || !!owner}
            onClick={() => send({ type: "choose-country", countryId: nation.id })}>
            {own ? `${nation.name} is yours` : owner ? `Claimed by ${owner.name}` : `Choose ${nation.name}`}
          </button>
        </div>}
      </div>
    </div>
  </section>;
}

function AllianceReply({ from, connected, send }: {
  from: string;
  connected: boolean;
  send: (command: PlayerCommand) => void;
}) {
  return <div className="pres-offer-actions">
    <button type="button" className="pres-primary" disabled={!connected}
      onClick={() => send({ type: "respond-alliance", from, accept: true })}>Accept alliance</button>
    <button type="button" className="pres-secondary" disabled={!connected}
      onClick={() => send({ type: "respond-alliance", from, accept: false })}>Decline alliance</button>
  </div>;
}

function ForeignOrders({ state, country, connected, send, target, onTrade }: WorldProps & {
  target: Country;
  onTrade: (target: string) => void;
}) {
  const ownAlly = otherAlly(state, country.id);
  const allied = ownAlly === target.id;
  const restricted = hasSanctionBetween(state, country.id, target.id);
  const outgoing = state.sanctions.find(sanction => sanction.from === country.id);
  const incoming = state.sanctions.find(sanction => sanction.from === target.id && sanction.to === country.id);
  const sent = state.allianceOffers.some(offer => offer.from === country.id && offer.to === target.id);
  const received = state.allianceOffers.some(offer => offer.from === target.id && offer.to === country.id);
  const afterCost = { ...country, treasury: country.treasury - SANCTION_COST };
  const canCoverFees = afterCost.treasury >= 0 && country.approval >= SANCTION_APPROVAL_COST
    && (!state.myPlan || estimateBudget(afterCost, state.myPlan, state.round, state.crisisSeed).affordable);
  const canPropose = connected && state.canProposeAlliance && !ownAlly && !otherAlly(state, target.id) && !restricted;
  const canSanction = connected && state.canIssueSanction && !outgoing && !allied && canCoverFees;
  return <div className="pres-nation-actions">
    <div className="pres-policy-line">
      <strong>{allied ? "Allied government" : restricted ? "Trade embargo" : "Diplomatic relations"}</strong>
      <button type="button" className="pres-secondary" disabled={restricted || !connected} onClick={() => onTrade(target.id)}>Open trade</button>
    </div>
    <div className="pres-foreign-option">
      <p>An alliance pays each partner {ALLIANCE_CREDITS} credits and {ALLIANCE_FOOD} food at settlement.</p>
      {received ? <AllianceReply from={target.id} connected={connected} send={send} />
        : allied ? <button type="button" className="pres-secondary" disabled={!connected} onClick={() => send({ type: "leave-alliance", with: target.id })}>Leave alliance</button>
        : <button type="button" className="pres-secondary" disabled={!canPropose}
          onClick={() => send({ type: "propose-alliance", to: target.id })}>{sent ? "Alliance offer sent" : "Propose alliance"}</button>}
    </div>
    <div className="pres-foreign-option">
      <p>A sanction costs you {SANCTION_COST} credits and {SANCTION_APPROVAL_COST} approval. It blocks trade for up to two rounds and costs the target up to {SANCTION_TREASURY_LOSS} credits per settlement.</p>
      {outgoing?.to === target.id
        ? <><p>Active through round {outgoing.expiresRound}.</p>
          <button type="button" className="pres-secondary" disabled={!connected} onClick={() => send({ type: "lift-sanction", to: target.id })}>Lift sanction</button></>
        : <button type="button" className="pres-secondary pres-sanction" disabled={!canSanction}
          onClick={() => send({ type: "sanction", to: target.id })}>Impose sanction</button>}
      {incoming && <p>{target.country} has sanctioned you through round {incoming.expiresRound}.</p>}
    </div>
  </div>;
}

export function WorldDesk({ state, country, connected, send, onTrade }: WorldProps & {
  onTrade: (target: string) => void;
}) {
  const [selected, setSelected] = useState<NationId | string>(nationId(country) ?? NATIONS[0].id);
  const sheet = useRef<HTMLDivElement>(null);
  const target = state.countries.find(candidate => nationId(candidate) === selected);
  const ally = otherAlly(state, country.id);
  const relations: Record<string, "ally" | "sanctioned"> = {};
  for (const other of state.countries) {
    if (other.id === ally) relations[other.id] = "ally";
    else if (hasSanctionBetween(state, country.id, other.id)) relations[other.id] = "sanctioned";
  }
  return <section className="pres-atlas-section" aria-labelledby="pres-world-heading">
    <h2 id="pres-world-heading">World map</h2>
    <p>Select a country to inspect its economy, trade, offer an alliance, or impose a sanction.</p>
    <div className="pres-world-layout">
      <WorldMap selectedId={selected} countries={state.countries} viewerId={country.id} relations={relations} claiming={false} onSelect={id => {
        setSelected(id);
        revealDetails(sheet.current);
      }} />
      <div className="pres-nation-sheet" ref={sheet}>
        <NationProfile id={selected} country={target} />
        {target && target.id !== country.id
          ? <ForeignOrders state={state} country={country} connected={connected} send={send} target={target} onTrade={onTrade} />
          : <p>{target ? "Your government" : "Unclaimed country"}</p>}
      </div>
    </div>
  </section>;
}

export function DiplomacyBrief({ state, country, connected, send }: WorldProps) {
  const label = (id: string) => state.countries.find(candidate => candidate.id === id)?.country ?? "Unknown country";
  const offers = state.allianceOffers.filter(offer => offer.to === country.id);
  return <details className="pres-treaty-brief" open={offers.length > 0 || undefined}>
    <summary>Alliance offers and foreign relations{offers.length ? ` · ${offers.length} incoming` : ""}</summary>
    {offers.map(offer => <article className="pres-offer" key={offer.from}>
      <h3>Alliance offer from {label(offer.from)}</h3>
      <p>Both partners receive {ALLIANCE_CREDITS} credits and {ALLIANCE_FOOD} food at settlement while allied.</p>
      <AllianceReply from={offer.from} connected={connected} send={send} />
    </article>)}
    {state.alliances.length > 0 && <ul>{state.alliances.map(pact => <li key={`${pact.a}-${pact.b}`}>{label(pact.a)} and {label(pact.b)} are allied.</li>)}</ul>}
    {state.sanctions.length > 0 && <ul>{state.sanctions.map(sanction =>
      <li key={sanction.from}>{label(sanction.from)} sanctioned {label(sanction.to)} through round {sanction.expiresRound}.</li>)}</ul>}
    {!offers.length && !state.alliances.length && !state.sanctions.length && <p>Open the world map to make an alliance offer or impose a sanction.</p>}
  </details>;
}

export function ForeignBudgetNote({ state, country }: Pick<WorldProps, "state" | "country">) {
  const alliance = otherAlly(state, country.id);
  const underSanction = state.sanctions.some(sanction => sanction.to === country.id);
  if (!alliance && !underSanction) return null;
  return <p className="pres-foreign-budget">
    {alliance && <span>Alliance at settlement: +{ALLIANCE_CREDITS} credits, +{ALLIANCE_FOOD} food. </span>}
    {underSanction && <span>Sanctions at settlement: −{SANCTION_TREASURY_LOSS} credits, limited by your available reserves.</span>}
  </p>;
}
