import { useState } from "react";
import { DEFAULT_PLAN, estimateBudget, getCrisis, hasSanctionBetween, LAWS } from "./engine";
import type { Country, LawId, Offer, Plan, PlayerCommand, PresidentSnapshot, Transfer } from "./engine";
import { DiplomacyBrief, ForeignBudgetNote } from "./WorldDesk";

interface PanelProps {
  state: PresidentSnapshot;
  country: Country;
  send: (command: PlayerCommand) => void;
  connected: boolean;
}

const levels = ["None", "Basic", "Expanded", "Full"];
const taxOptions = [{ id: "low", label: "Low" }, { id: "standard", label: "Standard" }, { id: "high", label: "High" }] as const;
const signed = (amount: number) => amount > 0 ? `+${amount}` : String(amount);

export function BudgetPanel({ state, country, send, connected }: PanelProps) {
  const [draft, setDraft] = useState<Plan>(state.myPlan ?? DEFAULT_PLAN);
  const plan = state.myPlan ?? draft;
  const forecast = estimateBudget(country, plan, state.round, state.crisisSeed);
  const selectedLaw = LAWS.find(law => law.id === plan.law);
  const locked = state.lockedIds.includes(country.id);

  function change<K extends keyof Plan>(field: K, value: Plan[K]) {
    setDraft(previous => ({ ...previous, [field]: value }));
  }

  return <section className="pres-subpanel" aria-labelledby="pres-budget-heading">
    <h2 id="pres-budget-heading">Domestic budget</h2>
    <p>Forecasts cover your domestic plan before the world crisis resolves.</p>
    <fieldset disabled={locked || !connected} className="pres-domestic-fields">
      <legend>Round plan</legend>
      <label>Taxes<select value={plan.tax} onChange={event => change("tax", event.target.value as Plan["tax"])}>
        {taxOptions.map(tax => <option key={tax.id} value={tax.id}>{tax.label}</option>)}
      </select><small>Higher taxes raise revenue and cost approval.</small></label>
      <label>Public services<select value={plan.services} onChange={event => change("services", Number(event.target.value))}>
        {levels.map((label, value) => <option key={label} value={value}>{label}</option>)}
      </select><small>Fund services to improve approval.</small></label>
      <label>Infrastructure<select value={plan.investment} onChange={event => change("investment", Number(event.target.value))}>
        {levels.map((label, value) => <option key={label} value={value}>{label}</option>)}
      </select><small>Invest to grow your economy.</small></label>
      <label>Law to enact<select value={plan.law ?? ""} onChange={event => change("law", (event.target.value || null) as LawId | null)}>
        <option value="">No new law</option>
        {LAWS.map(law => <option key={law.id} value={law.id} disabled={country.laws.includes(law.id)}>{law.title} · {law.cost} credits{country.laws.includes(law.id) ? " · enacted" : ""}</option>)}
      </select><small>{selectedLaw?.description ?? "You can enact one new law each round."}</small></label>
    </fieldset>

    <dl className="pres-forecast">
      <div><dt>Revenue</dt><dd>{signed(forecast.revenue)}</dd></div>
      <div><dt>Spending</dt><dd>{signed(-forecast.spending)}</dd></div>
      <div><dt>Projected treasury</dt><dd>{forecast.treasury}</dd></div>
      <div><dt>Approval</dt><dd>{signed(forecast.approvalDelta)} pp</dd></div>
      <div><dt>Economy</dt><dd>{signed(forecast.economyDelta)}</dd></div>
      <div><dt>Food</dt><dd>{signed(forecast.foodDelta)}</dd></div>
    </dl>
    <ForeignBudgetNote state={state} country={country} />
    {country.laws.length > 0 && <p className="pres-laws-enacted">Enacted laws: {LAWS.filter(law => country.laws.includes(law.id)).map(law => law.title).join(", ")}</p>}
    <p className={forecast.affordable ? "" : "pres-warning"}>Keep {forecast.councilReserve} credits available for the council levy.</p>
    {locked ? <p className="pres-locked" role="status">Plan locked. The round resolves when everyone locks in or time runs out.</p>
      : <button className="pres-primary" type="button" disabled={!connected || !forecast.affordable}
        onClick={() => send({ type: "lock", plan })}>Lock round plan</button>}
  </section>;
}

const emptyTransfer = (): Transfer => ({ credits: 0, food: 0 });
const transferText = (transfer: Transfer) => `${transfer.credits} credits · ${transfer.food} food`;

function TransferFields({ label, value, onChange }: { label: string; value: Transfer; onChange: (value: Transfer) => void }) {
  return <fieldset className="pres-transfer">
    <legend>{label}</legend>
    <label>Credits<input inputMode="numeric" type="number" min={0} step={1} value={value.credits}
      onChange={event => onChange({ ...value, credits: Number(event.target.value) })} /></label>
    <label>Food<input inputMode="numeric" type="number" min={0} step={1} value={value.food}
      onChange={event => onChange({ ...value, food: Number(event.target.value) })} /></label>
  </fieldset>;
}

export function DiplomacyPanel({ state, country, send, connected, preferredTarget }: PanelProps & { preferredTarget?: string }) {
  const otherCountries = state.countries.filter(other => other.id !== country.id);
  const [to, setTo] = useState(preferredTarget ?? otherCountries.find(other => !hasSanctionBetween(state, country.id, other.id))?.id ?? "");
  const [give, setGive] = useState(emptyTransfer);
  const [want, setWant] = useState(emptyTransfer);
  const settled = state.accordIds.includes(country.id);
  const counterpart = otherCountries.find(other => other.id === to);
  const tradeRestricted = hasSanctionBetween(state, country.id, to);
  const canOffer = connected && !settled && !!counterpart && !state.accordIds.includes(to) && !tradeRestricted;
  const validTransfer = (transfer: Transfer) => [transfer.credits, transfer.food].every(amount => Number.isSafeInteger(amount) && amount >= 0);
  const canSubmit = canOffer && validTransfer(give) && validTransfer(want)
    && give.credits <= country.treasury && give.food <= country.food
    && give.credits + give.food + want.credits + want.food > 0;

  function counter(offer: Offer) {
    send({ type: "respond", offerId: offer.id, accept: false });
    setTo(offer.from);
    setGive(offer.want);
    setWant(offer.give);
  }

  return <section className="pres-subpanel" aria-labelledby="pres-diplomacy-heading">
    <h2 id="pres-diplomacy-heading">Diplomatic accords</h2>
    <p>Exchange credits and food. Each country can settle one accord per round.</p>
    <DiplomacyBrief state={state} country={country} connected={connected} send={send} />
    {state.offers.map(offer => {
      const incoming = offer.to === country.id;
      const partner = state.countries.find(other => other.id === (incoming ? offer.from : offer.to));
      return <article className="pres-offer" key={offer.id}>
        <h3>{incoming ? "Offer from" : "Offer to"} {partner?.country}</h3>
        <p>You give {transferText(incoming ? offer.want : offer.give)}</p>
        <p>You receive {transferText(incoming ? offer.give : offer.want)}</p>
        <div className="pres-offer-actions">{incoming ? <>
          <button type="button" className="pres-primary" disabled={!connected || settled}
            onClick={() => send({ type: "respond", offerId: offer.id, accept: true })}>Accept</button>
          <button type="button" className="pres-secondary" disabled={!connected}
            onClick={() => send({ type: "respond", offerId: offer.id, accept: false })}>Decline</button>
          <button type="button" className="pres-secondary" disabled={!connected || settled} onClick={() => counter(offer)}>Decline &amp; draft counteroffer</button>
        </> : <button type="button" className="pres-secondary" disabled={!connected}
          onClick={() => send({ type: "withdraw", offerId: offer.id })}>Withdraw</button>}</div>
      </article>;
    })}
    <form className="pres-deal-form" onSubmit={event => {
      event.preventDefault();
      if (canSubmit) send({ type: "offer", to, give, want });
    }}>
      <label>Send an offer to<select value={to} onChange={event => setTo(event.target.value)} disabled={!connected || settled}>
        <option value="" disabled>Choose a country</option>
        {otherCountries.map(other => {
          const blocked = hasSanctionBetween(state, country.id, other.id);
          return <option key={other.id} value={other.id} disabled={blocked || state.accordIds.includes(other.id)}>
            {other.country}{blocked ? " · trade blocked" : ""}
          </option>;
        })}
      </select></label>
      <div className="pres-deal-terms"><TransferFields label="You give" value={give} onChange={setGive} />
        <TransferFields label="You request" value={want} onChange={setWant} /></div>
      {settled && <p className="pres-locked">You’ve settled your accord for this round.</p>}
      {tradeRestricted && <p className="pres-warning">An active sanction blocks this trade.</p>}
      <button type="submit" className="pres-primary" disabled={!canSubmit}>Send offer</button>
    </form>
  </section>;
}

export function CouncilPanel({ state, send, connected }: Omit<PanelProps, "country">) {
  const crisis = getCrisis(state.round, state.crisisSeed);
  return <section className="pres-subpanel" aria-labelledby="pres-council-heading">
    <h2 id="pres-council-heading">{crisis.title}</h2>
    <p>{crisis.description}</p>
    <article className="pres-resolution">
      <p className="pres-eyebrow">Resolution before the council</p>
      <h3>{crisis.proposal}</h3>
      <p>{crisis.cost} credits per country if passed. The resolution needs a majority of all seated countries.</p>
      <div className="pres-offer-actions">
        <button type="button" className="pres-secondary" aria-pressed={state.myVote === true} disabled={!connected} onClick={() => send({ type: "vote", support: true })}>Vote for</button>
        <button type="button" className="pres-secondary" aria-pressed={state.myVote === false} disabled={!connected} onClick={() => send({ type: "vote", support: false })}>Vote against</button>
      </div>
      <p role="status">{state.myVote === null ? "You haven’t voted." : `Your vote: ${state.myVote ? "For" : "Against"}. You can change it before the round resolves.`}</p>
    </article>
  </section>;
}

export function RoundReport({ state, country }: { state: PresidentSnapshot; country: Country }) {
  const recap = state.lastRound;
  const change = recap?.changes.find(entry => entry.id === country.id);
  return <section className="pres-subpanel" aria-labelledby="pres-report-heading">
    <h2 id="pres-report-heading">{recap ? `Round ${recap.round} report` : "Round reports"}</h2>
    {recap ? <div className="pres-resolution">
      <h3>{recap.crisis}</h3><p>Resolution {recap.passed ? "passed" : "failed"} · {recap.yes} for, {recap.no} against</p>
      {change && <dl className="pres-forecast">
        <div><dt>Approval</dt><dd>{signed(change.approval)} pp</dd></div>
        <div><dt>Economy</dt><dd>{signed(change.economy)}</dd></div>
        <div><dt>Treasury</dt><dd>{signed(change.treasury)}</dd></div>
        <div><dt>Food</dt><dd>{signed(change.food)}</dd></div>
      </dl>}
    </div> : <p>Your first report arrives after the round resolves.</p>}
    {state.headlines.length > 0 && <div className="pres-dispatch"><h3>World dispatch</h3>
      <ol>{[...state.headlines].slice(-8).reverse().map((headline, index) => <li key={index}>{headline}</li>)}</ol>
    </div>}
  </section>;
}
