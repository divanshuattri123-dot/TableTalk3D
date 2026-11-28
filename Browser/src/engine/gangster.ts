import { getBoard, getPurchasableTile, isPurchasableTile } from "./board";
import type { GameState, Player } from "./types";

export const GANGSTER_WORTH_LIMIT = 500;
export const GANGSTER_DEED_LIMIT = 5;
export const DEMAND_LIMIT = 150;
export const ARREST_FINE = 550;
export const MISSED_ARREST_COST = 100;

export interface GangsterDemand {
  id: number;
  targetId: string;
  propertyId: number;
  amount: number;
  lastTurn: number;
  sentTurn?: number;
  replyByTurn?: number;
  final?: true;
}

export interface GangsterState {
  qualifying: Record<string, number>;
  used: string[];
  arrestRound?: number;
  lastArrest?: { id: number; officerId: string; playerId: string; die: number };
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
  | { type: "GANGSTER_WARRANT"; playerId: string; wantedId: string }
  | { type: "GANGSTER_ARREST"; playerId: string; wantedId: string; term: number; round: number; die?: number };

export const newGangsterState = (): GangsterState => ({ qualifying: {}, used: [] });
export const gangsterJailFee = (player: Player) => player.inJail && player.gangsterJail ? 100 : 50;
export const isWanted = (state: GameState, playerId: string) => state.gangster?.wanted?.playerId === playerId;
export const gangsterStable = (state: GameState) => Boolean(state.gangster && state.mayor &&
  (state.phase === "awaitingRoll" || state.phase === "awaitingEndTurn"));
const live = (state: GameState) => state.players.filter(player => !player.bankrupt);
const turns = (state: GameState, id: string) => state.mayor?.seats[id]?.turns ?? 0;

export function updateGangsterQualification(state: GameState, cash: (player: Player) => number) {
  const gang = state.gangster;
  if (!gang) return state;
  const board = getBoard(state.boardSize, state.city).filter(isPurchasableTile);
  const portfolio = live(state).map(player => {
    const deeds = board.filter(tile => state.properties[tile.position]?.ownerId === player.id);
    const worth = deeds.reduce((total, tile) => {
      const deed = state.properties[tile.position]!;
      const buildings = tile.kind === "property" ? (deed.buildingCosts?.reduce((sum, cost) => sum + cost, 0) ?? deed.houses * tile.houseCost) : 0;
      return total + tile.price + buildings - (deed.mortgaged ? tile.mortgageValue : 0);
    }, cash(player));
    return { id: player.id, cash: cash(player), count: deeds.length, worth };
  });
  const qualifying: GangsterState["qualifying"] = {};
  for (const entry of portfolio) {
    if (entry.id !== gang.wanted?.playerId && entry.worth < GANGSTER_WORTH_LIMIT && entry.count <= GANGSTER_DEED_LIMIT &&
        portfolio.every(other => other.id === entry.id || other.worth > entry.worth)) {
      qualifying[entry.id] = Math.min(2, (gang.qualifying[entry.id] ?? 0) + 1);
    }
  }
  return { ...state, gangster: { ...gang, qualifying } };
}

function hasOnlyMortgagedDeeds(state: GameState, id: string) {
  const deeds = Object.values(state.properties).filter(deed => deed.ownerId === id);
  return deeds.length > 0 && deeds.every(deed => deed.mortgaged);
}

export function canBecomeGangster(state: GameState, id: string) {
  const p = state.players.find(player => player.id === id && !player.bankrupt);
  const gang = state.gangster;
  return Boolean(gang && state.mayor && !gang.wanted &&
    state.phase === "awaitingRoll" && state.activePlayerId === id && state.consecutiveDoubles === 0 &&
    id !== state.mayor.mayorId && p && !p.inJail && p.cash >= 0 &&
    live(state).some(player => player.id !== id && !gang.used.includes(player.id)) &&
    (gang.qualifying[id] === 2 || hasOnlyMortgagedDeeds(state, id)));
}

export const canGangsterTravel = (state: GameState, id: string) => isWanted(state,id) && state.activePlayerId === id &&
  state.phase === "awaitingRoll" && state.consecutiveDoubles === 0 && live(state).some(p => p.id === id && !p.inJail);

export function capturedBy(state: GameState, propertyId: number) {
  const wanted = state.gangster?.wanted;
  const title = wanted?.captures[propertyId];
  if (wanted && title && state.properties[propertyId]?.ownerId === title &&
    state.players.some(p => p.id === wanted.playerId && !p.bankrupt)) return wanted.playerId;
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

export function gangsterDemandTerms(state: GameState, propertyId: number) {
  const wanted = state.gangster?.wanted, desk = state.mayor;
  if (!wanted || !desk || !gangsterDeeds(state).includes(propertyId)) return;
  const targetId = state.properties[propertyId]!.ownerId!;
  if ((wanted.protectedUntil?.[targetId] ?? 0) >= desk.round) return;
  const refusal = wanted.refused.find(entry => entry.propertyId === propertyId && validGangsterDemand(state, entry));
  if (!refusal) return { targetId };
  if (refusal.final || turns(state, wanted.playerId) <= (refusal.sentTurn ?? refusal.lastTurn - 1)) return;
  return { targetId, finalAmount: Math.ceil(refusal.amount * 3 / 2) };
}

export function recordGangsterRefusal(state: GameState, demand: GangsterDemand) {
  const wanted = state.gangster!.wanted!;
  return {
    ...wanted, demand: undefined,
    refused: [...wanted.refused.filter(entry => entry.propertyId !== demand.propertyId),
      { ...demand, lastTurn: turns(state, wanted.playerId) + 2 }]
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
export const canDemand = (state: GameState, id: string) => gangsterStable(state) && state.activePlayerId === id &&
  isWanted(state, id) && live(state).some(p => p.id === id && !p.inJail) &&
  !state.gangster?.wanted?.demand && demandsRemaining(state) > 0;
export const canCapture = (state: GameState, id: string) => gangsterStable(state) && state.activePlayerId === id &&
  isWanted(state, id) && live(state).some(p => p.id === id && !p.inJail) &&
  state.mayor!.round - (state.gangster!.wanted!.captureRound ?? -2) >= 2;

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
export const canAttemptArrest = (state: GameState, id: string) => gangsterStable(state) && arrestOfficer(state)?.id === id &&
  state.gangster!.arrestRound !== state.mayor!.round;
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
  wanted.refused = wanted.refused.filter(demand => validGangsterDemand(state, demand));
  if (wanted.demand && !validGangsterDemand(state, wanted.demand)) wanted.demand = undefined;
}

export function reassignCapturedClaim(state: GameState) {
  const claim = state.rentClaim, wanted = state.gangster?.wanted;
  if (!claim || !wanted || claim.ownerId !== wanted.playerId || !wanted.captures[claim.propertyId]) return;
  const ownerId = state.properties[claim.propertyId]?.ownerId;
  state.rentClaim = ownerId && ownerId !== claim.payerId && live(state).some(p => p.id === ownerId) ? { ...claim, ownerId } : undefined;
}
