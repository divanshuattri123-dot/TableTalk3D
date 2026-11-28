import { useEffect, useRef, useState } from "react";
import { getBoard, getTile, isPurchasableTile } from "../engine/board";
import { classicSpendableCash } from "../engine/classic";
import { formatRupees as money } from "../engine/currency";
import {
  ARREST_FINE, DEMAND_LIMIT, GANGSTER_DEED_LIMIT, GANGSTER_WORTH_LIMIT, MISSED_ARREST_COST, arrestOfficer, canAttemptArrest, canBecomeGangster,
  canCapture, canDemand, canGangsterTravel, capturedBy, demandsRemaining, gangsterDeeds, gangsterDemandTerms,
  gangsterStable, mustAttemptArrest, validGangsterDemand, warrantMajority, warrantVoters, warrantVotes
} from "../engine/gangster";
import type { GangsterState } from "../engine/gangster";
import type { GameAction, GameState } from "../engine/types";
import "./gangster.css";

type Arrest = NonNullable<GangsterState["lastArrest"]>;
function ArrestResult({ result, game }: { result: Arrest; game: GameState }) {
  const suspect = game.players.find(player => player.id === result.playerId)?.name ?? "The Gangster";
  const officer = game.players.find(player => player.id === result.officerId)?.name ?? "City Hall";
  return <div className="gangster-arrest-result" role="status">
    <span className="arrest-die" aria-label={`Rolled ${result.die}`}>{["⚀", "⚁", "⚂", "⚃", "⚄", "⚅"][result.die - 1]}</span>
    <span><b>{result.die >= 4 ? `${suspect} was arrested` : `${suspect} escaped`}</b>
      <small>{result.die >= 4 ? `${money(ARREST_FINE)} fine · Captured deeds returned` : `${officer} pays ${money(MISSED_ARREST_COST)}`}</small></span>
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

export function GangsterPanel({ game, localId, available, sendAction, onClose }: {
  game: GameState; localId: string; available: boolean; sendAction: (action: GameAction) => boolean | void; onClose: () => void;
}) {
  const [destination, setDestination] = useState("");
  const [deed, setDeed] = useState("");
  const [amount, setAmount] = useState("100");
  const gang = game.gangster, desk = game.mayor;
  if (!gang || !desk) return null;
  const stable = available && gangsterStable(game);
  const name = (id: string) => game.players.find(player => player.id === id)?.name ?? "Player";
  const property = (position: number) => getTile(position, game.boardSize, game.city).name;
  const wanted = gang.wanted, mine = wanted?.playerId === localId;
  const districtDeeds = mine ? gangsterDeeds(game).filter(id => gangsterDemandTerms(game,id)) : [];
  const terms = deed && mine ? gangsterDemandTerms(game,Number(deed)) : undefined;
  const finalPrice = terms?.finalAmount;
  const canMove = mine && canGangsterTravel(game, localId);
  const targetDemand = wanted?.demand?.targetId === localId ? wanted.demand : undefined;
  const refusals = mine ? wanted.refused.filter(refusal => validGangsterDemand(game,refusal)) : [];
  const finalRefusals = refusals.filter(refusal => refusal.final);
  const protectedUntil = wanted?.protectedUntil?.[localId] ?? 0;
  const votes = warrantVotes(game);
  const threshold = warrantMajority(game);
  const captured = wanted ? Object.keys(wanted.captures).map(Number).filter(id => capturedBy(game,id)) : [];
  return <section className="gangster-panel" aria-label="Gangster and warrants">
    <div className="gangster-heading"><h3>{wanted ? `Wanted · ${name(wanted.playerId)}` : "Gangster"}</h3>
      {wanted && <span>{captured.length} captured {captured.length === 1 ? "deed" : "deeds"}</span>}</div>
    {gang.lastArrest && (wanted?.playerId === gang.lastArrest.playerId || !wanted) &&
      <ArrestResult key={gang.lastArrest.id} result={gang.lastArrest} game={game} />}
    {!wanted && <p>Go Wanted at the start of your turn if you own at least one deed and every deed you own is mortgaged. You can also qualify by ranking last with less than {money(GANGSTER_WORTH_LIMIT)} net worth and at most {GANGSTER_DEED_LIMIT} deeds for two consecutive rounds.</p>}
    {!wanted && gang.used.includes(localId) && <p>You can return once you’re out of jail and qualify again. Former Gangsters remain ineligible for Mayor.</p>}
    {canBecomeGangster(game,localId) && <button type="button" disabled={!stable}
      onClick={() => sendAction({ type:"GANGSTER_ACTIVATE", playerId:localId })}>Become the Gangster</button>}
    {captured.length > 0 && <p>Captured rent · {captured.map(property).join(", ")}.</p>}
    {protectedUntil >= desk.round && <p>You’re protected from new demands through round {protectedUntil}.</p>}
    {targetDemand && <div className="gangster-choice">
      <p><b>{targetDemand.final ? "Final demand" : "Demand"} for {property(targetDemand.propertyId)} · {money(targetDemand.amount)}</b></p>
      <p>{targetDemand.final ? "Refusing lets the Gangster capture this deed’s rent when a capture is available." : "A refusal lets the Gangster return on a later turn and ask for 50% more."} Paying shields you from new demands through the end of the next round.</p>
      {targetDemand.replyByTurn !== undefined && <p>Ending your turn without answering counts as a refusal.</p>}
      <div className="gangster-buttons">
        <button type="button" disabled={!stable || classicSpendableCash(game,localId) < targetDemand.amount}
          onClick={() => sendAction({type:"GANGSTER_REPLY",playerId:localId,demandId:targetDemand.id,pay:true})}>Pay {money(targetDemand.amount)}</button>
        <button type="button" disabled={!stable} onClick={() => sendAction({type:"GANGSTER_REPLY",playerId:localId,demandId:targetDemand.id,pay:false})}>Refuse demand</button>
      </div>
    </div>}
    {mine && <>
      <p>Half rent or the better district discount. New taxes are waived while Wanted. Rent from captured deeds is uncapped.</p>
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
      <p>{demandsRemaining(game)} of 3 demands available for this two-round window. Capturing rent takes two refusals on different turns.</p>
      {wanted.demand && <p>Waiting for {name(wanted.demand.targetId)} to answer about {property(wanted.demand.propertyId)}.</p>}
      {canDemand(game,localId) && districtDeeds.length > 0 && <form className="gangster-choice" onSubmit={event => {
        event.preventDefault();
        sendAction({type:"GANGSTER_DEMAND",playerId:localId,propertyId:Number(deed),amount:finalPrice ?? Number(amount)});
      }}>
        <label>Deed at risk<select value={deed} onChange={event => setDeed(event.target.value)}>
          <option value="">Choose a rival deed</option>
          {districtDeeds.map(id => <option key={id} value={id}>{property(id)} · {name(game.properties[id]!.ownerId!)}</option>)}
        </select></label>
        {finalPrice === undefined
          ? <label>Demand amount ₹<input type="number" min="1" max={DEMAND_LIMIT} step="1" value={amount} onChange={event => setAmount(event.target.value)} /></label>
          : <p>Final demand · <b>{money(finalPrice)}</b></p>}
        <button type="submit" disabled={!stable || !terms || (finalPrice === undefined && (!Number.isInteger(Number(amount)) || Number(amount) < 1 || Number(amount) > DEMAND_LIMIT))}>
          {finalPrice === undefined ? "Send demand" : "Send final demand"}
        </button>
      </form>}
      {refusals.filter(refusal => !refusal.final).map(refusal => <p key={refusal.id}>{property(refusal.propertyId)} · First refusal. {districtDeeds.includes(refusal.propertyId) ? "Final demand available." : "You can follow up on a later turn."}</p>)}
      {finalRefusals.map(refusal => <button type="button" key={refusal.id} disabled={!stable || !canCapture(game,localId)}
        onClick={() => sendAction({type:"GANGSTER_CAPTURE",playerId:localId,demandId:refusal.id})}>Capture {property(refusal.propertyId)}</button>)}
      {finalRefusals.length > 0 && !canCapture(game,localId) && <p>One capture is available every two rounds, on your turn.</p>}
    </>}
    {wanted && !mine && <>
      <p>Arrest roll · 1–3 costs the officer ₹100. 4–6 returns the deeds and sends the Gangster to Jail with a ₹550 fine.</p>
      {arrestOfficer(game)?.id === localId && <button type="button" disabled={!stable || !canAttemptArrest(game,localId)}
        onClick={() => sendAction({type:"GANGSTER_ARREST",playerId:localId,wantedId:wanted.playerId,term:desk.term,round:desk.round})}>
        {mustAttemptArrest(game,localId) ? "Roll the required arrest die" : gang.arrestRound === desk.round ? "Arrest roll used this round" : "Roll arrest die"}
      </button>}
      {warrantVoters(game).some(player => player.id === localId) && <button type="button" disabled={!stable || wanted.warrantVotes.includes(localId)}
        onClick={() => sendAction({type:"GANGSTER_WARRANT",playerId:localId,wantedId:wanted.playerId})}>Vote for warrant · {votes}/{threshold}</button>}
    </>}
  </section>;
}
