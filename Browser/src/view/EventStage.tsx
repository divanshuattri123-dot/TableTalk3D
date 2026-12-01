import { capturedBy } from "../engine/gangster";
import { cityPrice } from "../engine/cityFinance";
import { usesClassicRules, usesCityDecrees } from "../engine/rules";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { assetUrl, useAssets } from "../assets";
import { getPurchasableTile, getTile, isStreetTile } from "../engine/board";
import { calculateRent } from "../engine/reducer";
import { formatRupees } from "../engine/currency";
import { classicSpendableCash } from "../engine/classic";
import { auctionCredit, cityLoanBalance, cityLoanTotal, citySeizedOwner, permitPaused, propertyPermitLocked, RENT_RELIEF_PERCENT } from "../engine/mayor";
import type { GameAction, GameState, Player } from "../engine/types";
import type { PresentationFrame } from "../presentation/plan";
import { GROUP_COLORS } from "./palette";
import RollReadout from './RollReadout';
import {rollDice} from '../network/random';
import TapDice from './TapDice';
import { MinimiseTrade, ReopenTrade } from "./TradeViewToggle";

const money = formatRupees;
const tradeNotes = {
  "set-premium": "That deed completes your set. I’d need a little more to let it go.",
  swap: "What if we swap deeds? There’s room for both of us to improve our position.",
  "cash-reserve": "I’d rather keep some cash for the next round. Can we make it work with these terms?",
  concession: "I can move a little on my price. How about this?",
  purchase: "I’m interested in this deed. Would you sell at this price?"
};
const ART = { presenting: "dba32b5b1a084458", hammer: "bf380b9028ee80ae", waiting: "7e5612f738223164", sold: "3d92b4733d425fa8", jail: "d73b9e891369cc5b", bankrupt: "ff6eb34a6f9e58ff", winner: "5be924bf8411012c", chest: "76a2561bbb2b243c" };
function Character({ pose, className = "" }: { pose: keyof typeof ART; className?: string }) {
  return <img className={`event-character ${className}`} alt="" src={assetUrl(`assets/images/${ART[pose]}.webp`)} />;
}

export function PlayerPortrait({ player }: { player: Player }) {
  const { byId, catalog } = useAssets();
  const token = byId.get(player.tokenId ?? "");
  const name = token?.name.toLowerCase() ?? "car";
  const iconName = name.includes("lantern") ? "013_TokenIcon_Atlantic_Lantern" : name.includes("samurai") ? "035_TokenIcon_Tokyo_SamuraiHelmet" : name.includes("dragon") ? "054_TokenIcon_Golden_Dragon" : name.includes("cat") ? "001_TokenIcon_Gray_Cat" : name.includes("boot") ? "008_TokenIcon_Classic_Boot" : "000_TokenIcon_Gray_Car";
  const portrait = catalog?.assets.find(a => a.kind === "image" && a.name === iconName);
  return <span className="silver-portrait" style={{ "--player-color": player.color } as CSSProperties} aria-hidden="true">
    {portrait && <img src={assetUrl(portrait.src)} alt="" />}
    <span>{token?.label?.toLowerCase().includes("car") ? "◆" : player.name.slice(0, 1)}</span>
  </span>;
}

export function TitleDeed({ game, position, rent }: { game: GameState; position: number; rent?: number }) {
  const tile = getPurchasableTile(position, game.boardSize, game.city);
  if (!tile) return null;
  const buildingPrice = tile.kind === "property" ? cityPrice(game,"buildings",tile.houseCost).price : 0;
  const stripe = tile.kind === "property" ? GROUP_COLORS[tile.group] : tile.kind === "railroad" ? "#34465c" : "#d4a234";
  const rows = tile.kind === "property" ? [
    ["Rent", tile.rent[0]], ["Full colour set", tile.rent[0] * 2], ...tile.rent.slice(1).map((value, i) => [i === 4 ? "With HOTEL" : `With ${i + 1} house${i ? "s" : ""}`, value])
  ] : tile.kind === "railroad" ? [["1 railroad", 25], ["2 railroads", 50], ["3 railroads", 100], ["4 railroads", 200]] : [["One utility", "4 × dice"], ["Both utilities", "10 × dice"]];
  return <article className="title-deed" style={{ "--deed-color": stripe } as CSSProperties}>
    <header><small>{tile.kind === "property" ? `${tile.region?.split(" · ")[0] ?? tile.group} DISTRICT · TITLE DEED` : `${tile.kind.toUpperCase()} · TITLE DEED`}</small><h2>{tile.name}</h2></header>
    {tile.region && <p className="title-deed-region">{tile.region}</p>}
    {tile.detail && <p className="title-deed-detail">{tile.detail}</p>}
    {capturedBy(game,position) && <p className="title-deed-detail">Captured · the Gangster collects eligible rent until arrest</p>}
    {citySeizedOwner(game, position) && <p className="title-deed-detail">Seized by City Hall · rent repays the city loan</p>}
    {propertyPermitLocked(game, position) && <p className="title-deed-detail">Building permits paused until the Mayor changes</p>}
    {tile.kind === "property" && permitPaused(game, tile.group) && <p className="title-deed-detail">Building permits paused this round</p>}
    {tile.kind === "property" && game.mayor?.policy?.kind === "rent-relief" && game.mayor.policy.district === tile.group &&
      <p className="title-deed-detail">{usesCityDecrees(game) ? `District relief cuts rent here by ${RENT_RELIEF_PERCENT}%` : `${RENT_RELIEF_PERCENT}% off your first qualifying rent payment this round`}</p>}
    <div className="deed-symbol">{tile.kind === "railroad" ? "🚂" : tile.kind === "utility" ? "⚡" : "⌂"}</div>
    <dl>{rows.map(([label, value]) => <div key={label} className={value === rent ? "applicable-rent" : ""}><dt>{label}</dt><dd>{typeof value === "number" ? money(value) : value}</dd></div>)}</dl>
    <footer><p>Mortgage value <b>{money(tile.mortgageValue)}</b></p>{isStreetTile(tile) && <><p>Houses cost <b>{money(buildingPrice)} each</b></p><p>Hotel costs <b>{money(buildingPrice)} + 4 houses</b></p></>}<small>{isStreetTile(tile) ? "Own the complete colour set. Build evenly." : tile.kind === "utility" ? usesClassicRules(game) ? "Roll again to determine utility rent. No token movement." : "Multiply by the total of the landing dice." : "More railroads mean higher rent."}</small></footer>
  </article>;
}

function ReadableCard({ frame, player, onContinue, loanTools }: { frame: PresentationFrame; player?: Player; onContinue: (id: string) => void; loanTools?: ReactNode }) {
  const [opened, setOpened] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => { if (opened) return; const timer = window.setTimeout(() => setOpened(true), 650); return () => window.clearTimeout(timer); }, [opened]);
  return <div className="event-backdrop card-event-backdrop"><section className={`readable-card ${frame.deck}`} role="dialog" aria-modal="true" aria-labelledby="card-heading" aria-describedby="card-effect">
    <p className="card-drawer">{player?.name ?? "A player"} drew a card</p><h2 id="card-heading">{frame.deck === "community" ? "Community Chest" : "Chance"}</h2>
    <Character pose={frame.deck === "community" ? "chest" : "presenting"} />
    <p className="card-effect" id="card-effect">{frame.text}</p>
    <small>Card effects apply automatically. Continue when you have read the card.</small>
    <button className="event-primary" type="button" disabled={!opened} onClick={() => onContinue(frame.id)}>{opened ? "Continue" : "Opening card…"}</button>
    {loanTools}
  </section></div>;
}

function MortgageDecision({game,localId,sendAction,loanTools}:{game:GameState;localId:string;sendAction:(action:GameAction)=>void;loanTools?:ReactNode}) {
  const [redeem,setRedeem]=useState<number[]>([]), transfer=game.mortgageTransfers![0]!, recipient=game.players.find(p=>p.id===transfer.playerId)!;
  const modern=game.rulesEdition === "hasbro-2025";
  const interest=(modern ? redeem : transfer.propertyIds).reduce((n,id)=>n+Math.ceil(getPurchasableTile(id,game.boardSize,game.city)!.mortgageValue/10),0);
  const cost=interest+redeem.reduce((n,id)=>n+getPurchasableTile(id,game.boardSize,game.city)!.mortgageValue,0), canPay=classicSpendableCash(game,recipient.id)>=cost;
  const hideCash = Boolean(recipient.cashHidden || (game.mayor && localId !== recipient.id));
  return <div className="event-backdrop"><section className="mortgage-stage" role="dialog" aria-modal="true" aria-label="Received mortgage decision">
    <p className="eyebrow">Deeds received · {modern ? "Hasbro 2025" : "Classic traditional"}</p><h1>Keep or redeem?</h1>
    <p>{recipient.name} received mortgaged property. {modern ? "Keep each mortgage at no immediate cost, or repay principal + 10% to redeem it." : "Pay 10% interest now to keep each mortgage, or repay principal + 10% to redeem it."}</p>
    <fieldset className="property-checks"><legend>Tick the deeds to redeem now</legend>{transfer.propertyIds.map(id=>{const t=getPurchasableTile(id,game.boardSize,game.city)!;return <label key={id}><input type="checkbox" disabled={localId!==recipient.id} checked={redeem.includes(id)} onChange={()=>setRedeem(redeem.includes(id)?redeem.filter(i=>i!==id):[...redeem,id])}/><span><b>{t.name}</b><small>Keep: {money(modern ? 0 : Math.ceil(t.mortgageValue/10))} · Redeem: {money(t.mortgageValue+Math.ceil(t.mortgageValue/10))}</small></span></label>;})}</fieldset>
    <p className="mortgage-total">Due now <strong>{money(cost)}</strong>{!hideCash && <> · Available {money(classicSpendableCash(game,recipient.id))}</>}</p>
    {localId===recipient.id?<><button className="event-primary" type="button" disabled={redeem.length>0&&!canPay} onClick={()=>sendAction({type:"RESOLVE_MORTGAGES",playerId:localId,redeemPropertyIds:redeem})}>Confirm mortgage choices</button>{!canPay && <p className="waiting-note">Untick redemption if you cannot afford it.{!modern && " Unpaid retention interest pauses the table for debt settlement."}</p>}</>:<p>Waiting for {recipient.name}’s mortgage choices.</p>}
    <small>Redeeming later still costs principal plus 10%.</small>
    {loanTools}
  </section></div>;
}

type EventStageProps = {
  game: GameState; frame?: PresentationFrame; busy: boolean; localId: string; sendAction: (action: GameAction) => boolean | void;
  onCardRead: (id: string) => void;
  financeTools?: ReactNode;
  financeTradeMinimised?: boolean;
  loanTools?: ReactNode;
  counterTools?: ReactNode;
};

export default function EventStage(props: EventStageProps) {
  const { game, frame, busy, localId, sendAction, counterTools, loanTools } = props;
  const trade = game.pendingTrade;
  return <>
    <EventPresentation {...props} />
    {trade && <PendingTrade game={game} trade={trade} localId={localId} sendAction={sendAction}
      visible={!busy && frame?.kind !== "card" && frame?.kind !== "dice"} counterTools={counterTools} loanTools={loanTools} />}
  </>;
}

function EventPresentation({ game, frame, busy, localId, sendAction, onCardRead, financeTools, financeTradeMinimised, loanTools }: EventStageProps) {
  const [bid, setBid] = useState("");
  const [buildTarget,setBuildTarget]=useState("");
  useEffect(() => {
    setBid("");
    setBuildTarget("");
  }, [game.roomCode, game.auction?.id, game.auction?.propertyId, game.auction?.kind, game.auction?.landingPlayerId]);
  const previousAuction = useRef(game.auction);
  useEffect(() => { if (game.auction) previousAuction.current = game.auction; }, [game.auction]);
  const me = game.players.find(p => p.id === localId), actor = game.players.find(p => p.id === frame?.playerId);
  const current = game.players.find(p => p.id === game.activePlayerId);
  const acting = current?.id === localId && !busy && !me?.bankrupt;
  const auction = frame?.kind === "sold" ? frame.auction ?? previousAuction.current : game.auction;
  const eventColor = actor?.color ?? current?.color ?? "#e93244";
  if (frame?.kind === "card") return <ReadableCard key={frame.id} frame={frame} player={actor} onContinue={onCardRead} loanTools={loanTools} />;
  if(frame?.kind==='dice')return <RollReadout frame={frame} name={actor?.name} color={eventColor}/>;
  if(game.phase === "awaitingMortgageDecision" && !busy)return <MortgageDecision key={game.mortgageTransfers![0]!.playerId+":"+game.mortgageTransfers![0]!.propertyIds.join(",")} game={game} localId={localId} sendAction={sendAction} loanTools={loanTools}/>;
  if(game.phase === "awaitingUtilityRoll" && !busy) {
    const rent=game.pendingUtility!, tile=getPurchasableTile(rent.propertyId, game.boardSize, game.city)!;
    return <div className="event-backdrop" hidden={financeTradeMinimised}><section className="utility-stage" role="dialog" aria-modal="true" aria-label="Utility rent roll"><p className="eyebrow">Classic · utility rent</p><h1>{tile.name}</h1><p>{current?.name} must roll two fresh dice. Rent is <b>{rent.multiplier} × the total</b>. This roll never moves the token or earns an extra turn.</p>{acting?<TapDice utility onThrow={()=>sendAction({type:"ROLL",playerId:localId,dice:rollDice()})}/>:<p>Waiting for {current?.name} to roll for rent.</p>}{financeTools}{loanTools}</section></div>;
  }
  if (auction && !game.pendingTrade && (!busy||frame?.kind==='bid'||frame?.kind==='sold') && (game.phase === "awaitingAuction" || frame?.kind === "sold")) {
    const sold = frame?.kind === "sold", winner = game.players.find(p => p.id === (sold ? frame.playerId : auction.highestBidderId));
    const building=auction.kind === "house" || auction.kind === "hotel", targets=auction.buildTargets?.[localId]??[];
    const chosenTarget=targets.includes(Number(buildTarget))?Number(buildTarget):targets[0];
    const position=sold?frame.tileId??auction.propertyId:building?chosenTarget??auction.winningTarget??auction.propertyId:auction.propertyId;
    const tile = getPurchasableTile(position, game.boardSize, game.city);
    const eligible = Boolean(!sold && game.auction && me && !me.bankrupt && auction.eligiblePlayerIds.includes(me.id) && (usesClassicRules(game) || !auction.passedPlayerIds.includes(me.id)) && auction.highestBidderId !== me.id);
    const minimum = Math.max(usesClassicRules(game)?10:1,auction.currentBid + 1);
    const credit = cityLoanBalance(game, localId) ? 0 : auctionCredit(auction, localId);
    const ownCash = (me?.cash ?? 0) - (game.suspendedAuction?.highestBidderId === localId ? game.suspendedAuction.currentBid : 0);
    const available = ownCash + credit;
    const borrowing = Math.max(0, Number(bid) - ownCash);
    const doBid = (amount: number) => {
      if (sendAction({ type: "AUCTION_BID", playerId: localId, auctionId: auction.id, amount, ...(building ? { propertyId: chosenTarget } : {}) }) !== false) setBid("");
    };
    return <div className="event-backdrop auction-backdrop" hidden={financeTradeMinimised} style={{ "--auction-color": tile?.kind === "property" ? GROUP_COLORS[tile.group] : "#7695a8" } as CSSProperties}>
      <section className={`auction-stage ${sold ? "is-sold" : ""}`} role="dialog" aria-modal="true" aria-label="Live property auction">
        <header className="auction-heading"><span>{auction.seizedFromId ? "CITY SEIZURE AUCTION" : `LIVE ${building ? auction.kind?.toUpperCase() : "PROPERTY"} AUCTION`}</span><h1>{sold ? "SOLD!" : building?`Who wants the last ${auction.kind}?`:"Who wants the deed?"}</h1><p>{sold ? frame.text : usesClassicRules(game)?"Opens at ₹10. Higher bids reopen bidding to previous passers.":"Bid higher, or pass. The last bidder wins."}</p></header>
        <div className="auctioneer"><div className="auction-speech" key={frame?.id ?? auction.currentBid}>{sold ? `${winner?.name} takes it!` : frame?.kind === "bid" ? frame.text : auction.currentBid ? `${money(auction.currentBid)}. Any higher?` : "Let’s open the bidding!"}</div><Character pose={sold ? "sold" : "waiting"} /><Character pose="hammer" className={frame?.kind === "bid" || sold ? "auction-hammer striking" : "auction-hammer"} /></div>
        <div className="auction-deed"><TitleDeed game={game} position={position} />{sold && <span className="sold-stamp">SOLD</span>}</div>
        <div className="auction-bidding"><div className="highest-bid" key={auction.currentBid}><small>{sold ? "WINNING BID" : "HIGHEST BID"}</small><strong>{money(auction.currentBid)}</strong><span>{winner?.name ?? "No bids yet"}</span></div>
          <div className="auction-participants">{game.players.filter(p => !p.bankrupt).map(player => {
            const hiddenCash = Boolean(player.cashHidden || (game.mayor && player.id !== localId));
            return <div className={`${auction.passedPlayerIds.includes(player.id) ? "has-passed" : ""} ${winner?.id === player.id ? "high-bidder" : ""}`} key={player.id}><PlayerPortrait player={player} /><span><b>{player.name}</b><small>{auction.passedPlayerIds.includes(player.id) ? "Passed" : winner?.id === player.id ? "Leading" : "In the auction"}</small></span><strong className={hiddenCash ? "cash-private" : undefined}>{hiddenCash ? "Private" : money(player.cash)}</strong></div>;
          })}</div>
          {eligible && <div className="big-bid-controls">
            {credit > 0 && <p className="bid-credit">City backing up to <b>{money(credit)}</b>. {borrowing > 0 && borrowing <= credit
              ? `If you win this bid, repay ${money(cityLoanTotal(borrowing))} on ${money(borrowing)} borrowed.` : "Borrow only what your winning bid needs."}</p>}{building && <label>Build on<select aria-label="Auction building target" value={chosenTarget} onChange={e=>setBuildTarget(e.target.value)}>{targets.map(id=><option key={id} value={id}>{getTile(id, game.boardSize, game.city).name}</option>)}</select></label>}<div>{[10, 50, 100].map(step => <button type="button" key={step} disabled={busy || available < auction.currentBid + step} onClick={() => doBid(auction.currentBid + step)}>+{money(step)}</button>)}</div><label>Choose your bid<input aria-label="Auction bid amount" type="number" min={minimum} max={available} step="1" value={bid} placeholder={String(minimum)} onChange={e => setBid(e.target.value)} /></label><div><button className="event-primary" type="button" disabled={busy || !bid || !Number.isSafeInteger(Number(bid)) || Number(bid) < minimum || Number(bid) > available} onClick={() => doBid(Number(bid))}>Place bid</button><button className="event-secondary" type="button" disabled={busy || auction.passedPlayerIds.includes(localId)} onClick={() => sendAction({ type: "AUCTION_BID", playerId: localId, auctionId: auction.id, pass: true })}>Pass</button></div></div>}
          {!eligible && !sold && <p className="auction-waiting">{winner?.id === localId ? "You have the highest bid. Waiting for the others." : auction.passedPlayerIds.includes(localId) ? "You passed. Watch the bidding." : "Watching the auction."}</p>}
          {!sold && financeTools}
          {!sold && loanTools}
        </div>
      </section>
    </div>;
  }
  if (game.pendingPurchase && !game.pendingTrade && game.phase === "awaitingBuy" && !busy) {
    const position = game.pendingPurchase.propertyId, tile = getPurchasableTile(position, game.boardSize, game.city)!;
    const quote = cityPrice(game,"deeds",tile.price);
    return <div className="event-backdrop purchase-backdrop" hidden={financeTradeMinimised}><section className="purchase-stage" role="dialog" aria-modal="true" aria-label={`Purchase ${tile.name}`}>
      <div className="sale-intro"><p className="event-ribbon" style={{ background: current?.color }}>FOR SALE</p><h1>{tile.name}</h1><p>{current?.name} landed here.</p><Character pose="presenting" /></div><TitleDeed game={game} position={position} />
      <div className="sale-actions"><p>Bank price<strong>{money(quote.price)}</strong></p>{quote.subsidy > 0 && <small className="city-price-note">City pays {money(quote.subsidy)} · 30% off</small>}{acting ? <><button className="event-primary" type="button" disabled={classicSpendableCash(game,localId) < quote.price} onClick={() => sendAction({ type: "BUY", playerId: localId, propertyId: position, quotedPrice: quote.price })}>Buy property</button><button className="event-secondary" type="button" onClick={() => sendAction({ type: "DECLINE_BUY", playerId: localId })}>Start auction</button><small>Your cash: {money(me?.cash ?? 0)}<br />Declining opens bidding to everybody.</small></> : <p className="auction-waiting">Waiting for {current?.name} to buy or auction.</p>}{financeTools}{loanTools}</div>
    </section></div>;
  }
  if (game.pendingTrade && !busy) return null;
  if (!frame) return null;
  if (frame.kind === "set") return <div className="motion-event colour-set-event" key={frame.id} style={{ "--event-color": eventColor } as CSSProperties} aria-live="polite">
    <div className="motion-banner">{actor && <PlayerPortrait player={actor} />}<div><small>COMPLETE COLOUR SET</small><strong>{frame.text}</strong></div></div>
    <div className="colour-set-deeds">{frame.tileIds?.map((id, i, all) => <div key={id} style={{ "--fan-angle": `${(i - (all.length - 1) / 2) * 9}deg`, "--deed-order": i } as CSSProperties}><TitleDeed game={game} position={id} /></div>)}</div>
  </div>;
  const cinematic = ["jail", "release", "bankrupt", "winner", "purchase", "sold", "mortgage", "build", "trade"].includes(frame.kind);
  const rent = frame.kind === "money" && frame.text.includes("rent for") && frame.tileId !== undefined;
  return <div className={`motion-event ${cinematic ? "cinematic-event" : ""} motion-${frame.kind}`} key={frame.id} style={{ "--event-color": eventColor } as CSSProperties} aria-live="polite">
    <div className="motion-banner">{actor && <PlayerPortrait player={actor} />}<div><small>{frame.kind === "move" ? "ON THE MOVE" : frame.kind === "jail" ? "GO DIRECTLY TO JAIL" : frame.kind === "release" ? "FREE TO GO" : frame.kind === "winner" ? "THE CITY HAS A WINNER" : frame.kind === "purchase" ? "IT’S YOURS!" : frame.kind.toUpperCase()}</small><strong>{frame.text}</strong></div></div>
    {cinematic && <Character pose={frame.kind === "jail" ? "jail" : frame.kind === "bankrupt" ? "bankrupt" : frame.kind === "winner" ? "winner" : frame.kind === "sold" ? "sold" : "presenting"} />}
    {rent && <div className="rent-preview"><TitleDeed game={game} position={frame.tileId!} rent={frame.amount ?? calculateRent(game, frame.tileId!, game.lastRoll?.total ?? 0)} /></div>}
    {frame.kind === "money" && <div className="money-burst"><strong>{money(frame.amount ?? 0)}</strong>{Array.from({ length: 12 }, (_, i) => <i key={i} style={{ "--coin": i } as CSSProperties}>₹</i>)}</div>}
    {frame.kind === "winner" && <div className="winner-sparkles">{Array.from({ length: 30 }, (_, i) => <i key={i} style={{ "--coin": i } as CSSProperties} />)}</div>}
  </div>;
}

function PendingTrade({ game, trade, localId, sendAction, visible, counterTools, loanTools }: {
  game: GameState; trade: NonNullable<GameState["pendingTrade"]>; localId: string;
  sendAction: EventStageProps["sendAction"]; visible: boolean; counterTools?: ReactNode; loanTools?: ReactNode;
}) {
  const [minimised, setMinimised] = useState(false);
  const [counterId, setCounterId] = useState<string>();
  const from = game.players.find(player => player.id === trade.fromPlayerId);
  const to = game.players.find(player => player.id === trade.toPlayerId);
  if (!from || !to) return null;

  const writingCounter = counterId === trade.id && localId === to.id && Boolean(counterTools);
  const hidden = !visible || minimised;
  const minimise = () => setMinimised(true);
  const classic = usesClassicRules(game);
  const myCash = classic ? classicSpendableCash(game, localId) : to.cash;
  const receiveMortgageFee = classic && game.rulesEdition !== "hasbro-2025"
    ? trade.offeredPropertyIds.reduce((n, id) => n + (game.properties[id]?.mortgaged ? Math.ceil(getPurchasableTile(id, game.boardSize, game.city)!.mortgageValue / 10) : 0), 0)
    : 0;
  const acceptError = localId !== to.id ? undefined
    : game.mayor && trade.requestedCash > 0 && cityLoanBalance(game, localId) > 0
      ? "Repay your city loan before sending cash in a trade, or send a counter-offer."
      : trade.requestedCash > Math.max(0, myCash)
        ? "You don’t have enough unreserved cash for this offer. Counter-offer or decline."
        : receiveMortgageFee > 0 && myCash - trade.requestedCash + trade.offeredCash < receiveMortgageFee
          ? "You need enough unreserved cash for the received mortgage interest. Counter-offer or decline."
          : undefined;
  const sides = [
    { player: from, cash: trade.offeredCash, deeds: trade.offeredPropertyIds, cards: trade.offeredJailCards },
    { player: to, cash: trade.requestedCash, deeds: trade.requestedPropertyIds, cards: trade.requestedJailCards }
  ];

  return <>
    {writingCounter ? <div className="finance-backdrop" hidden={hidden}>
      <section className="finance-sheet counter-offer-sheet" role="dialog" aria-modal="true" aria-label="Write a counter-offer">
        <header>
          <h2>Your counter-offer</h2>
          <div className="trade-view-actions">
            <MinimiseTrade onClick={minimise} />
            <button type="button" aria-label="Cancel counter-offer" onClick={() => setCounterId(undefined)}>×</button>
          </div>
        </header>
        <p>Edit what you give and receive. Nothing changes hands until the other player accepts.</p>
        {counterTools}{loanTools}
      </section>
    </div> : <div className="event-backdrop trade-backdrop" hidden={hidden}>
      <section className="trade-stage" role="dialog" aria-modal="true" aria-label="Trade offer">
        <header className="trade-offer-heading">
          <h1>{trade.counterOfId ? "A counter-offer." : "Let’s make a deal."}</h1>
          <MinimiseTrade onClick={minimise} />
        </header>
        <p>{from.name} made an offer to {to.name}.</p>
        {from.bot && trade.botNote && tradeNotes[trade.botNote] && <p>“{tradeNotes[trade.botNote]}”</p>}
        <div className="trade-comparison">{sides.map(side => <article key={side.player.id} style={{ "--player-color": side.player.color } as CSSProperties}>
          <PlayerPortrait player={side.player} /><h2>{side.player.name} gives</h2><strong>{money(side.cash)}</strong>
          <ul>
            {side.deeds.length ? side.deeds.map(id => <li key={id}>{getTile(id, game.boardSize, game.city).name}{game.properties[id]?.mortgaged ? " · mortgaged" : ""}</li>) : <li>No properties</li>}
            {side.cards?.map(deck => <li key={deck}>{deck === "chance" ? "Chance" : "Community Chest"} release card</li>)}
          </ul>
        </article>)}</div>
        {usesClassicRules(game) && <p>{game.rulesEdition === "hasbro-2025" ? "Received mortgages may be kept at no immediate cost, or redeemed for principal + 10%." : "Received mortgages require an immediate 10% interest or principal + 10% redemption decision after acceptance."}</p>}
        {acceptError && <p className="inline-error" role="status">{acceptError}</p>}
        {localId === to.id ? <div className="trade-decision">
          <button className="event-primary" type="button" disabled={Boolean(acceptError)} onClick={() => sendAction({ type: "TRADE_ACCEPT", playerId: localId, offerId: trade.id })}>Accept deal</button>
          <button className="event-secondary" type="button" onClick={() => sendAction({ type: "TRADE_DECLINE", playerId: localId, offerId: trade.id })}>Decline</button>
          {counterTools && <button className="event-secondary" type="button" onClick={() => setCounterId(trade.id)}>Counter offer</button>}
        </div> : localId === from.id ? <div className="trade-decision">
          <p>Waiting for {to.name}’s decision.</p>
          <button className="event-secondary" type="button" onClick={() => sendAction({ type: "TRADE_DECLINE", playerId: localId, offerId: trade.id })}>Withdraw offer</button>
        </div> : <p>Waiting for {to.name}’s decision.</p>}
        {loanTools}
      </section>
    </div>}
    {visible && minimised && <ReopenTrade label={writingCounter ? "Reopen counter-offer" : "Reopen trade"} onClick={() => setMinimised(false)} />}
  </>;
}
