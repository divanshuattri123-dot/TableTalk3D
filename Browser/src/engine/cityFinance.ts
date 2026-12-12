import { roundRupees } from "./currency";
import type { GameState } from "./types";

export type FinanceProgram = "deeds" | "buildings";
export const FINANCE_DISCOUNTS: Record<FinanceProgram, number> = { deeds: 30, buildings: 50 };
export const FALSE_REPORT_FINE = 200;
export const REPORT_FEE_INCREASE_PERCENT = 75;
export const AUCTION_FUNDING = 200;

export interface CityFinance {
  budgets: Record<FinanceProgram, number>;
  mayors: string[];
  reported: Record<string, number>;
  reportCounts?: Record<string, number>;
  reviews: Record<string, number>;
  convictions: Record<string, number>;
  diverted: Record<string, number>;
  privateFeedback?: Record<string, string>;
}

export type FinanceAction =
  | { type: "CITY_FUND_PROGRAM"; playerId: string; term: number; program: FinanceProgram; budget: number }
  | { type: "CITY_FUND_YOURSELF"; playerId: string; term: number; amount: number }
  | { type: "CITY_REPORT_MAYOR"; playerId: string; targetId: string; expectedReview?: number };

export const newCityFinance = (mayorId: string): CityFinance => ({
  budgets: { deeds: 0, buildings: 0 }, mayors: [mayorId], reported: {}, reviews: {}, convictions: {}, diverted: {}
});

export const proposedAuctionFunds = (state: GameState) =>
  state.mayor?.finance && state.mayor.policy?.kind === "credit" && !state.mayor.policy.used ? AUCTION_FUNDING : 0;

export function availableCityFunds(state: GameState) {
  const desk = state.mayor;
  if (!desk) return 0;
  // Emergency loans and private spending must leave funds already promised to bidders in place.
  const reserved = desk.finance ? proposedAuctionFunds(state) +
    (state.auction?.cityBacking?.limit ?? 0) + (state.suspendedAuction?.cityBacking?.limit ?? 0) : 0;
  return Math.max(0, roundRupees(desk.treasury - reserved));
}

export function cityPrice(state: GameState, program: FinanceProgram, listPrice: number) {
  const budget = state.mayor?.finance?.budgets[program] ?? 0;
  const subsidy = roundRupees(listPrice * FINANCE_DISCOUNTS[program] / 100);
  return budget >= subsidy ? { price: roundRupees(listPrice - subsidy), subsidy } : { price: listPrice, subsidy: 0 };
}

export function spendCitySubsidy(state: GameState, program: FinanceProgram, subsidy: number) {
  if (!subsidy) return;
  const budgets = state.mayor?.finance?.budgets;
  if (budgets) budgets[program] = roundRupees(budgets[program] - subsidy);
}

export const nextMayorFine = (record: CityFinance, id: string) => 100 * 2 ** Math.min(38, record.convictions[id] ?? 0);

export function nextReportFee(record: CityFinance, id: string, additionalReports = 0) {
  const count = Math.min(35, (record.reportCounts?.[id] ?? 0) + additionalReports);
  let fee = FALSE_REPORT_FINE;
  for (let i = 0; i < count; i++) fee = roundRupees(fee * (1 + REPORT_FEE_INCREASE_PERCENT / 100));
  return fee;
}

export function reportableMayors(state: GameState, reporter: string) {
  const finance = state.mayor?.finance;
  return state.players.filter(player => player.id !== reporter && !player.bankrupt && finance?.mayors.includes(player.id));
}
