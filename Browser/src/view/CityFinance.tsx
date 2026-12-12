import { useState } from "react";
import { availableCityFunds, FINANCE_DISCOUNTS, nextMayorFine, nextReportFee, REPORT_FEE_INCREASE_PERCENT, reportableMayors } from "../engine/cityFinance";
import type { FinanceProgram } from "../engine/cityFinance";
import { formatRupees as money } from "../engine/currency";
import type { GameAction, GameState } from "../engine/types";

const labels: Record<FinanceProgram,string> = { deeds: "Property prices", buildings: "Houses and hotels" };

export function CityFinancePanel({ game, localId, available, sendAction }: {
  game: GameState; localId: string; available: boolean; sendAction: (action: GameAction) => boolean | void;
}) {
  const [budgets, setBudgets] = useState<Partial<Record<FinanceProgram,string>>>({});
  const [withdrawal, setWithdrawal] = useState("");
  const [reportedMayor, setReportedMayor] = useState("");
  const [review, setReview] = useState<number>();
  const desk = game.mayor, finance = desk?.finance;
  if (!desk || !finance) return null;
  const inOffice = localId === desk.mayorId;
  const local = game.players.find(player => player.id === localId && !player.bankrupt);
  const availableCash = inOffice ? availableCityFunds(game) : 0;
  const targets = reportableMayors(game,localId);
  const candidate = targets.find(player => player.id === reportedMayor);
  const reportsAvailable = available && finance.reported[localId] !== desk.round;
  const reportFee = nextReportFee(finance, localId);
  const nextReportAfter = nextReportFee(finance, localId, 1);
  const canDraw = Number.isSafeInteger(Number(withdrawal)) && Number(withdrawal) >= 1 && Number(withdrawal) <= availableCash;
  return <section className="city-finance-panel" aria-label="City Funds and reports">
    <h3>City Funds and reports</h3>
    <div className="city-finance-programs">
      {(["deeds","buildings"] as const).map(program => {
        const balance = finance.budgets[program];
        const limit = Math.round((balance + availableCash) * 100) / 100;
        const draft = budgets[program] ?? String(balance);
        return <div className="city-finance-program" key={program}>
          <p><b>{labels[program]} · {FINANCE_DISCOUNTS[program]}% off</b><small>{money(balance)} allocated for regular bank sales</small></p>
          {inOffice && <form className="city-finance-fields" onSubmit={event => {
            event.preventDefault();
            if (sendAction({type:"CITY_FUND_PROGRAM",playerId:localId,term:desk.term,program,budget:Number(draft)}) !== false) {
              setBudgets(current => ({...current,[program]:undefined}));
            }
          }}>
            <label>{labels[program]} budget ₹<input type="number" inputMode="decimal" min="0" max={limit} step=".01"
              value={draft} onChange={event => setBudgets(current => ({...current,[program]:event.target.value}))} /></label>
            <button type="submit" disabled={!available || draft === "" || Number(draft) < 0 || Number(draft) > limit || Number(draft) === balance}>Set budget</button>
          </form>}
        </div>;
      })}
    </div>
    {inOffice && <div className="city-finance-private">
      <h4>Fund yourself privately</h4>
      <p>{money(availableCash)} available. A guilty report returns the diverted money and costs you {money(nextMayorFine(finance,localId))}.</p>
      <form className="city-finance-fields" onSubmit={event => {
        event.preventDefault();
        if (sendAction({type:"CITY_FUND_YOURSELF",playerId:localId,term:desk.term,amount:Number(withdrawal)}) !== false) setWithdrawal("");
      }}>
        <label>Private withdrawal ₹<input type="number" inputMode="numeric" min="1" max={Math.floor(availableCash)} step="1"
          value={withdrawal} onChange={event => setWithdrawal(event.target.value)} /></label>
        <button type="submit" disabled={!available || !canDraw}>Fund yourself</button>
      </form>
      {finance.privateFeedback?.[localId] && <p role="status">{finance.privateFeedback[localId]}</p>}
    </div>}
    {local && targets.length > 0 && <div className="city-finance-report">
      <h4>Report a Mayor</h4>
      <p>If the Mayor is cleared, you pay {money(reportFee)}. A guilty finding costs you nothing. {nextReportAfter > reportFee
        ? `Every report raises your next fee by ${REPORT_FEE_INCREASE_PERCENT}% (${money(nextReportAfter)} after this report).`
        : "Your report fee is at its maximum."} One report per player per round.</p>
      <label>Mayor to report<select value={reportedMayor} onChange={event => { setReportedMayor(event.target.value); setReview(undefined); }}>
        <option value="">Choose a Mayor</option>
        {targets.map(player => <option key={player.id} value={player.id}>{player.name}{player.id === desk.mayorId ? " · current" : " · former"}</option>)}
      </select></label>
      <div className="city-actions">
        {review !== undefined ? <>
          <button type="button" disabled={!reportsAvailable || !candidate} onClick={() => {
            if (!candidate) return;
            if (sendAction({type:"CITY_REPORT_MAYOR",playerId:localId,targetId:candidate.id,expectedReview:review}) !== false) setReview(undefined);
          }}>Confirm report</button>
          <button type="button" className="city-secondary" onClick={() => setReview(undefined)}>Cancel</button>
        </> : <button type="button" disabled={!reportsAvailable || !candidate} onClick={() => setReview(finance.reviews?.[reportedMayor] ?? 0)}>
          {finance.reported[localId] === desk.round ? "Report used this round" : "Review report"}
        </button>}
      </div>
    </div>}
  </section>;
}
