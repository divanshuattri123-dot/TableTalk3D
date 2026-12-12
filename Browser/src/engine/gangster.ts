import { getBoard, getPurchasableTile, isPurchasableTile } from "./board";
import { roundRupees } from "./currency";
import type { GameState, Player } from "./types";

export const ARREST_ROLL = 6;
export const ARREST_FINE = 300;
export const MISSED_ARREST_COST = 100;

export interface GangsterDemand {
  id: number;
  targetId: string;
  propertyId: number;
  amount: number;
  lastTurn: number;
  replyByTurn?: number;
}

export interface GangsterState {
  qualifying: Record<string, number>;
  used: string[];
  arrestRound?: number;
  arrestTerm?: number;
  lastArrest?: { id: number; officerId: string; playerId: string; die: number; caught?: boolean; fine?: number };
  wanted?: {
    playerId: string;
    captures: Record<number, string>;
    demandRounds: number[];
    demand?: GangsterDemand;
    refused: GangsterDemand[];
    protectedUntil?: Record<string, number>;
    captureRound?: number;
    warrantVotes: string[];
  };
}

export type GangsterAction =
  | { type: "GANGSTER_ACTIVATE"; playerId: string }
  | { type: "GANGSTER_TRAVEL"; playerId: string; propertyId: number }
  | { type: "GANGSTER_DEMAND"; playerId: string; propertyId: number; amount: number }
  | { type: "GANGSTER_REPLY"; playerId: string; demandId: number; pay: boolean }
  | { type: "GANGSTER_CAPTURE"; playerId: string; demandId: number }
  | { type: "GANGSTER_DEMOLISH"; playerId: string; propertyId: number }
  | { type: "GANGSTER_WARRANT"; playerId: string; wantedId: string }
  | { type: "GANGSTER_ARREST"; playerId: string; wantedId: string; term: number; round: number; die?: number };

export const newGangsterState = (): GangsterState => ({ qualifying: {}, used: [] });
export const gangsterJailFee = (player: Player) => player.inJail && player.gangsterJail ? 100 : 50;
export const isWanted = (state: GameState, playerId: string) => state.gangster?.wanted?.playerId === playerId;
export const gangsterStable = (state: GameState) => Boolean(state.gangster && state.mayor &&
  (state.phase === "awaitingRoll" || state.phase === "awaitingEndTurn"));
export const gangsterDebtTurn = (state: GameState, id: string) => Boolean(state.gangster && state.mayor &&
  state.phase === "awaitingDebt" && state.debts?.[0]?.playerId === id);
const live = (state: GameState) => state.players.filter(player => !player.bankrupt);
const turns = (state: GameState, id: string) => state.mayor?.seats[id]?.turns ?? 0;

function gangsterPublicCash(state: GameState, player: Player) {
  if (player.cash < 0) return player.cash;
  const seat = state.mayor?.seats[player.id];
  const taxPaid = (seat?.privateTaxPaid ?? 0) +
    (seat?.bills.reduce((sum, bill) => sum + (bill.status === "paid" ? bill.amount : 0), 0) ?? 0);
  const diverted = state.mayor?.finance?.diverted[player.id] ?? 0;
  return Math.max(0, roundRupees(player.cash + taxPaid - diverted));
}

export function lowestNetWorthPlayerId(
  state: GameState,
  cash: (player: Player) => number = player => gangsterPublicCash(state, player)
) {
  const solvent = live(state);
  if (solvent.length < 2) return undefined;
  const board = getBoard(state.boardSize, state.city).filter(isPurchasableTile);
  const portfolio = solvent.map(player => {
    const worth = board.reduce((total, tile) => {
      const deed = state.properties[tile.position];
      if (deed?.ownerId !== player.id) return total;
      const buildings = tile.kind === "property"
        ? (deed.buildingCosts?.reduce((sum, cost) => sum + cost, 0) ?? deed.houses * tile.houseCost)
        : 0;
      return total + tile.price + buildings - (deed.mortgaged ? tile.mortgageValue : 0);
    }, cash(player));
    return { id: player.id, worth };
  });
  const lowest = portfolio.find(entry => portfolio.every(other => other.id === entry.id || other.worth > entry.worth));
  return lowest?.id;
}

export function updateGangsterQualification(state: GameState, cash: (player: Player) => number) {
  const gang = state.gangster;
  if (!gang) return state;
  const lowest = lowestNetWorthPlayerId(state, cash);
  const qualifying: GangsterState["qualifying"] = lowest && lowest !== gang.wanted?.playerId ? { [lowest]: 1 } : {};
  return { ...state, gangster: { ...gang, qualifying } };
}

export function hasOnlyMortgagedDeeds(state: GameState, id: string) {
  const deeds = Object.values(state.properties).filter(deed => deed.ownerId === id);
  return deeds.length > 0 && deeds.every(deed => deed.mortgaged);
}

export function canBecomeGangster(state: GameState, id: string) {
  const p = state.players.find(player => player.id === id && !player.bankrupt);
  const gang = state.gangster;
  if (!gang || !state.mayor || gang.wanted || id === state.mayor.mayorId || !p || p.inJail) return false;
  const inWindow = (state.phase === "awaitingRoll" && state.activePlayerId === id && state.consecutiveDoubles === 0) ||
    gangsterDebtTurn(state, id);
  if (!inWindow || !live(state).some(player => player.id !== id && !gang.used.includes(player.id))) return false;
  const isLowestWorth = state.players.some(player => player.cashHidden)
    ? Boolean(gang.qualifying[id])
    : lowestNetWorthPlayerId(state) === id;
  return hasOnlyMortgagedDeeds(state, id) || isLowestWorth;
}

export const canGangsterTravel = (state: GameState, id: string) => isWanted(state,id) && state.activePlayerId === id &&
  state.phase === "awaitingRoll" && state.consecutiveDoubles === 0 && live(state).some(p => p.id === id && !p.inJail);

export function capturedBy(state: GameState, propertyId: number) {
  const wanted = state.gangster?.wanted;
  const title = wanted?.captures[propertyId];
  if (wanted && title && state.properties[propertyId]?.ownerId === title &&
    state.players.some(p => p.id === wanted.playerId && !p.bankrupt)) return wanted.playerId;
}

export function canDemolishCaptured(state: GameState, id: string, propertyId: number) {
  const deed = state.properties[propertyId];
  return gangsterStable(state) && state.activePlayerId === id && !isWantedInJail(state) &&
    capturedBy(state, propertyId) === id && deed?.ownerId !== undefined && deed.houses > 0 &&
    state.mayor?.seats[deed.ownerId]?.loanStatus !== "seized" &&
    getPurchasableTile(propertyId, state.boardSize, state.city)?.kind === "property";
}

export function gangsterDeeds(state: GameState) {
  const id = state.gangster?.wanted?.playerId;
  return Object.entries(state.properties).filter(([position, deed]) => {
    const owner = deed.ownerId;
    return owner && owner !== id && !capturedBy(state, Number(position)) &&
      live(state).some(p => p.id === owner) && state.mayor?.seats[owner]?.loanStatus !== "seized" &&
      getPurchasableTile(Number(position), state.boardSize, state.city);
  }).map(([position]) => Number(position));
}

export function gangsterDemandTarget(state: GameState, propertyId: number) {
  const wanted = state.gangster?.wanted, desk = state.mayor;
  if (!wanted || !desk || !gangsterDeeds(state).includes(propertyId)) return;
  const targetId = state.properties[propertyId]!.ownerId!;
  if ((wanted.protectedUntil?.[targetId] ?? 0) < desk.round) return targetId;
}

export function resolveGangsterRefusal(state: GameState, demand: GangsterDemand) {
  const wanted = state.gangster!.wanted!;
  const round = state.mayor!.round;
  // A demand from an older save may have been sent while its capture slot was on cooldown.
  if (!gangsterCaptureAvailable(state)) return { ...wanted, demand: undefined, refused: [] };
  return {
    ...wanted, demand: undefined, refused: [], captureRound: round,
    captures: { ...wanted.captures, [demand.propertyId]: demand.targetId }
  };
}

export function demandsRemaining(state: GameState) {
  const round = state.mayor?.round ?? 0;
  return 3 - (state.gangster?.wanted?.demandRounds.filter(value => value >= round - 1).length ?? 0);
}
export const validGangsterDemand = (state: GameState, demand: GangsterDemand) => Boolean(
  state.gangster?.wanted && turns(state, state.gangster.wanted.playerId) <= demand.lastTurn &&
    state.properties[demand.propertyId]?.ownerId === demand.targetId &&
    gangsterDeeds(state).includes(demand.propertyId)
);
export const gangsterCaptureAvailable = (state: GameState) =>
  Boolean(state.mayor && state.gangster?.wanted && state.mayor.round - (state.gangster.wanted.captureRound ?? -2) >= 2);
export const canDemand = (state: GameState, id: string) =>
  ((gangsterStable(state) && state.activePlayerId === id) || gangsterDebtTurn(state, id)) &&
  isWanted(state, id) && live(state).some(p => p.id === id && !p.inJail) &&
  gangsterCaptureAvailable(state) && !state.gangster?.wanted?.demand && demandsRemaining(state) > 0;

export function arrestOfficer(state: GameState) {
  const wanted = state.gangster?.wanted;
  if (!wanted) return undefined;
  return live(state).find(p => p.id === state.mayor?.mayorId && p.id !== wanted.playerId) ??
    live(state).find(p => p.id !== wanted.playerId);
}
export function warrantVoters(state: GameState) {
  const officer = arrestOfficer(state)?.id, wanted = state.gangster?.wanted?.playerId;
  return live(state).filter(player => player.id !== wanted && player.id !== officer);
}
export function warrantMajority(state: GameState) {
  const voters = warrantVoters(state);
  return Math.floor(voters.length / 2) + 1;
}
export const warrantVotes = (state: GameState) => warrantVoters(state).filter(p => state.gangster?.wanted?.warrantVotes.includes(p.id)).length;
export const isWantedInJail = (state: GameState) => {
  const wantedId = state.gangster?.wanted?.playerId;
  return Boolean(wantedId && state.players.some(player => player.id === wantedId && !player.bankrupt && player.inJail));
};
export const hasArrestAttemptLeft = (state: GameState) => {
  const gang = state.gangster, desk = state.mayor;
  if (!gang || !desk) return false;
  return desk.mayorId ? gang.arrestTerm !== desk.term : gang.arrestRound !== desk.round;
};
export const canAttemptArrest = (state: GameState, id: string) => gangsterStable(state) && arrestOfficer(state)?.id === id &&
  hasArrestAttemptLeft(state) && !isWantedInJail(state);
export const mustAttemptArrest = (state: GameState, id: string) => canAttemptArrest(state,id) &&
  state.activePlayerId === id && warrantVotes(state) >= warrantMajority(state);

export function reconcileGangster(state: GameState) {
  const gang = state.gangster, wanted = gang?.wanted;
  if (!gang || !wanted) return;
  if (!live(state).some(p => p.id === wanted.playerId) || live(state).length <= 1) {
    if (state.rentClaim?.ownerId === wanted.playerId && wanted.captures[state.rentClaim.propertyId]) {
      reassignCapturedClaim(state);
    }
    gang.wanted = undefined;
    return;
  }
  if (state.rentClaim?.ownerId === wanted.playerId && wanted.captures[state.rentClaim.propertyId] &&
    state.properties[state.rentClaim.propertyId]?.ownerId !== wanted.captures[state.rentClaim.propertyId]) reassignCapturedClaim(state);
  wanted.captures = Object.fromEntries(Object.entries(wanted.captures).filter(([id, owner]) => state.properties[Number(id)]?.ownerId === owner));
  if (wanted.refused.length) wanted.refused = [];
  if (wanted.demand && !validGangsterDemand(state, wanted.demand)) wanted.demand = undefined;
}

export function reassignCapturedClaim(state: GameState) {
  const claim = state.rentClaim, wanted = state.gangster?.wanted;
  if (!claim || !wanted || claim.ownerId !== wanted.playerId || !wanted.captures[claim.propertyId]) return;
  const ownerId = state.properties[claim.propertyId]?.ownerId;
  state.rentClaim = ownerId && ownerId !== claim.payerId && live(state).some(p => p.id === ownerId) ? { ...claim, ownerId } : undefined;
}
