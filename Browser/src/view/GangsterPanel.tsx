import { useEffect, useRef, useState } from "react";
import { getBoard, getTile, isPurchasableTile } from "../engine/board";
import { classicSpendableCash } from "../engine/classic";
import { formatRupees as money } from "../engine/currency";
import {
  ARREST_FINE, ARREST_ROLL, MISSED_ARREST_COST, arrestOfficer, canAttemptArrest, canBecomeGangster,
  canDemand, canDemolishCaptured, canGangsterTravel, capturedBy, demandsRemaining, gangsterCaptureAvailable, gangsterDeeds, gangsterDemandTarget,
  gangsterStable, hasArrestAttemptLeft, isWantedInJail, mustAttemptArrest, warrantMajority, warrantVoters, warrantVotes
} from "../engine/gangster";
import type { GangsterState } from "../engine/gangster";
import type { GameAction, GameState } from "../engine/types";
import "./gangster.css";

type Arrest = NonNullable<GangsterState["lastArrest"]>;
function ArrestResult({ result, game }: { result: Arrest; game: GameState }) {
  const suspect = game.players.find(player => player.id === result.playerId)?.name ?? "The Gangster";
  const officer = game.players.find(player => player.id === result.officerId)?.name ?? "City Hall";
  // Older records used 5–6 for a successful arrest and may lack the recorded fine.
  const caught = result.caught ?? (result.die >= 5);
  const fine = result.fine ?? 550;
  return <div className="gangster-arrest-result" role="status">
    <span className="arrest-die" aria-label={`Rolled ${result.die}`}>{["⚀", "⚁", "⚂", "⚃", "⚄", "⚅"][result.die - 1]}</span>
    <span><b>{caught ? `${suspect} was arrested` : `${suspect} escaped`}</b>
      <small>{caught ? `${money(fine)} fine · Captured deeds returned` : `${officer} pays ${money(MISSED_ARREST_COST)}`}</small></span>
  </div>;
}

export function GangsterAnnouncement({ game, paused }: { game: GameState; paused: boolean }) {
  const last = game.gangster?.lastArrest;
  const seen = useRef(last?.id);
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!last || seen.current === last.id) return;
    setShow(true);
    const timeout = window.setTimeout(() => { seen.current = last.id; setShow(false); }, 3200);
    return () => window.clearTimeout(timeout);
  }, [last?.id]);
  return show && last && !paused ? <aside className="gangster-announcement"><ArrestResult key={last.id} result={last} game={game} /></aside> : null;
}

export function GangsterDemandPrompt({ game, localId, available, hidden, openCityHall, sendAction }: {
  game: GameState; localId: string; available: boolean; hidden: boolean; openCityHall: () => void; sendAction: (action: GameAction) => boolean | void;
}) {
  const wanted = game.gangster?.wanted;
  const demand = wanted?.demand;
  if (hidden || !game.mayor || !wanted || !demand || demand.targetId !== localId) return null;
  const local = game.players.find(player => player.id === localId);
  if (!local || local.bankrupt) return null;
  const ready = available && (gangsterStable(game) || game.phase === "awaitingDebt");
  const gangsterName = game.players.find(player => player.id === wanted.playerId)?.name ?? "The Gangster";
  const tileName = getTile(demand.propertyId, game.boardSize, game.city).name;
  const canPay = classicSpendableCash(game, localId) >= demand.amount;
  return <aside className="city-tax-prompt gangster-demand-prompt" role="region" aria-label="Gangster ransom demand">
    <div className="city-tax-copy">
      <small>GANGSTER RANSOM DEMAND</small>
      <b>{gangsterName} demands {money(demand.amount)} for {tileName}</b>
      <span>{canPay ? `Pay to protect your deeds through round ${game.mayor.round + 1}, or refuse (captures its rent).` : `Not enough unreserved cash to pay. Refusing or ending your turn captures ${tileName}’s rent.`}</span>
    </div>
    <div className="city-actions">
      <button type="button" disabled={!ready || !canPay} onClick={() => sendAction({ type: "GANGSTER_REPLY", playerId: localId, demandId: demand.id, pay: true })}>Pay {money(demand.amount)}</button>
      <button type="button" className="city-secondary" disabled={!ready} onClick={() => sendAction({ type: "GANGSTER_REPLY", playerId: localId, demandId: demand.id, pay: false })}>Refuse</button>
      <button type="button" className="city-secondary" onClick={openCityHall}>Details</button>
    </div>
  </aside>;
}

export function GangsterPanel({ game, localId, available, sendAction, onClose }: {
  game: GameState; localId: string; available: boolean; sendAction: (action: GameAction) => boolean | void; onClose: () => void;
}) {
  const [destination, setDestination] = useState("");
  const [deed, setDeed] = useState("");
  const [amount, setAmount] = useState("100");
  const gang = game.gangster, desk = game.mayor;
  if (!gang || !desk) return null;
  const stable = available && gangsterStable(game);
  const replyReady = available && (gangsterStable(game) || game.phase === "awaitingDebt");
  const name = (id: string) => game.players.find(player => player.id === id)?.name ?? "Player";
  const property = (position: number) => getTile(position, game.boardSize, game.city).name;
  const wanted = gang.wanted, mine = wanted?.playerId === localId;
  const districtDeeds = mine ? gangsterDeeds(game).filter(id => gangsterDemandTarget(game,id)) : [];
  const captureAvailable = gangsterCaptureAvailable(game);
  const canMove = mine && canGangsterTravel(game, localId);
  const targetDemand = wanted?.demand?.targetId === localId ? wanted.demand : undefined;
  const protectedUntil = wanted?.protectedUntil?.[localId] ?? 0;
  const votes = warrantVotes(game);
  const threshold = warrantMajority(game);
  const captured = wanted ? Object.keys(wanted.captures).map(Number).filter(id => capturedBy(game,id)) : [];
  const buildings = mine ? captured.filter(id => (game.properties[id]?.houses ?? 0) > 0) : [];
  return <section className="gangster-panel" aria-label="Gangster and warrants">
    <div className="gangster-heading"><h3>{wanted ? `Wanted · ${name(wanted.playerId)}` : "Gangster"}</h3>
      {wanted && <span>{captured.length} captured {captured.length === 1 ? "deed" : "deeds"}</span>}</div>
    {gang.lastArrest && (wanted?.playerId === gang.lastArrest.playerId || !wanted) &&
      <ArrestResult key={gang.lastArrest.id} result={gang.lastArrest} game={game} />}
    {!wanted && <p>Go Wanted at the start of your turn (or while settling a negative balance) if you have the lowest net worth at the table — regardless of cash in hand — or if you own at least one deed and every deed you own is mortgaged.</p>}
    {!wanted && gang.used.includes(localId) && <p>You can return once you’re out of jail and qualify again. Former Gangsters remain ineligible for Mayor.</p>}
    {canBecomeGangster(game,localId) && <button type="button" disabled={!available}
      onClick={() => sendAction({ type:"GANGSTER_ACTIVATE", playerId:localId })}>Become the Gangster</button>}
    {captured.length > 0 && <p>Captured rent · {captured.map(property).join(", ")}.</p>}
    {protectedUntil >= desk.round && <p>You’re protected from new demands through round {protectedUntil}.</p>}
    {targetDemand && <div className="gangster-choice">
      <p><b>Ransom for {property(targetDemand.propertyId)} · {money(targetDemand.amount)}</b></p>
      <p>{captureAvailable ? "If you refuse, the Gangster immediately takes this deed’s rent and can demolish its buildings. You keep the deed." : "The Gangster has already used this round’s capture."} Paying shields you from new demands through the end of the next round.</p>
      {targetDemand.replyByTurn !== undefined && <p>Ending your turn without answering counts as a refusal.</p>}
      <div className="gangster-buttons">
        <button type="button" disabled={!replyReady || classicSpendableCash(game,localId) < targetDemand.amount}
          onClick={() => sendAction({type:"GANGSTER_REPLY",playerId:localId,demandId:targetDemand.id,pay:true})}>Pay {money(targetDemand.amount)}</button>
        <button type="button" disabled={!replyReady} onClick={() => sendAction({type:"GANGSTER_REPLY",playerId:localId,demandId:targetDemand.id,pay:false})}>Refuse demand</button>
      </div>
    </div>}
    {mine && <>
      <p>Half rent or the better district discount. New taxes are waived while Wanted. Rent from captured deeds is uncapped.</p>
      {buildings.length > 0 && <div className="gangster-choice">
        <p><b>Demolish captured buildings</b></p>
        <p>On your turn, remove one building at a time. It returns to the bank with no payout. The damage stays after the owner regains control.</p>
        <div className="gangster-buttons">
          {buildings.map(id => <button type="button" key={id} disabled={!available || !canDemolishCaptured(game, localId, id)}
            onClick={() => sendAction({type:"GANGSTER_DEMOLISH",playerId:localId,propertyId:id})}>
            Remove {game.properties[id]!.houses === 5 ? "hotel" : "house"} from {property(id)}
          </button>)}
        </div>
      </div>}
      {canMove && <form className="gangster-choice" onSubmit={event => {
        event.preventDefault();
        if (sendAction({type:"GANGSTER_TRAVEL",playerId:localId,propertyId:Number(destination)}) !== false) onClose();
      }}>
        <label>Property to visit<select value={destination} onChange={event => setDestination(event.target.value)}>
          <option value="">Choose a property</option>
          {getBoard(game.boardSize,game.city).filter(isPurchasableTile).map(tile => <option key={tile.position} value={tile.position}>{tile.name}</option>)}
        </select></label>
        <button type="submit" disabled={!stable || !destination}>Go to property</button>
      </form>}
      <p>{demandsRemaining(game)} of 3 demands available for this two-round window. A refusal captures the deed’s rent immediately.</p>
      {!captureAvailable && <p>Next ransom opens in round {(wanted.captureRound ?? 0) + 2}.</p>}
      {wanted.demand && <p>Waiting for {name(wanted.demand.targetId)} to answer about {property(wanted.demand.propertyId)}.</p>}
      {canDemand(game,localId) && districtDeeds.length > 0 && <form className="gangster-choice" onSubmit={event => {
        event.preventDefault();
        sendAction({type:"GANGSTER_DEMAND",playerId:localId,propertyId:Number(deed),amount:Number(amount)});
      }}>
        <label>Deed at risk<select value={deed} onChange={event => setDeed(event.target.value)}>
          <option value="">Choose a rival deed</option>
          {districtDeeds.map(id => <option key={id} value={id}>{property(id)} · {name(game.properties[id]!.ownerId!)}</option>)}
        </select></label>
        <label>Demand amount ₹<input type="number" min="1" step="1" value={amount} onChange={event => setAmount(event.target.value)} /></label>
        <button type="submit" disabled={!available || !districtDeeds.includes(Number(deed)) || !Number.isSafeInteger(Number(amount)) || Number(amount) < 1}>
          Send demand
        </button>
      </form>}
    </>}
    {wanted && !mine && <>
      <p>Arrest roll · {desk.mayorId ? "1 attempt per Mayor term." : "1 attempt per round."} Cannot arrest while the Gangster is in Jail. 1–{ARREST_ROLL - 1} lets the Gangster escape and costs the officer {money(MISSED_ARREST_COST)}. Only a {ARREST_ROLL} arrests the Gangster, returns control of captured deeds, and sends them to Jail with a {money(ARREST_FINE)} fine.</p>
      {arrestOfficer(game)?.id === localId && <button type="button" disabled={!stable || !canAttemptArrest(game,localId)}
        onClick={() => sendAction({type:"GANGSTER_ARREST",playerId:localId,wantedId:wanted.playerId,term:desk.term,round:desk.round})}>
        {mustAttemptArrest(game,localId) ? "Roll the required arrest die" : isWantedInJail(game) ? "Cannot arrest while in Jail" : !hasArrestAttemptLeft(game) ? (desk.mayorId ? "Arrest roll used this term" : "Arrest roll used this round") : "Roll arrest die"}
      </button>}
      {warrantVoters(game).some(player => player.id === localId) && <button type="button" disabled={!stable || wanted.warrantVotes.includes(localId)}
        onClick={() => sendAction({type:"GANGSTER_WARRANT",playerId:localId,wantedId:wanted.playerId})}>Vote for warrant · {votes}/{threshold}</button>}
    </>}
  </section>;
}
