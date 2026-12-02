import { classicPosition, colorGroupTiles, getBoard, railroadPositions } from "./board";
import { usesCityDecrees } from "./rules";
import { roundRupees } from "./currency";
import { isWanted, lowestNetWorthPlayerId, updateGangsterQualification } from "./gangster";
import { AUCTION_FUNDING, availableCityFunds, proposedAuctionFunds } from "./cityFinance";
import type { CityFinance, FinanceAction } from "./cityFinance";
import type { AuctionState, ColorGroup, GameState, Player, Tile } from "./types";

export const TRAIN_FARE = 75;
export const LOAN_AMOUNT = 200;
export const LOAN_REPAYMENT = 225;
export const LOAN_REPAYMENT_TURNS = 3;
export const LOAN_CASH_LIMIT = 1000;
export const AUCTION_CREDIT_CASH_LIMIT = 400;
export const AUDIT_FINE = 25;
export const MAYOR_STIPEND = 100;
export const RENT_RELIEF_PERCENT = 90;
export const MAX_AUDITS_PER_TERM = 2;
export const DUEL_VETO_COST = 150;
export const WHEEL_SECTIONS = ["Bank dividend", "Building loan matures", "Doctor’s fee", "Jail release", "Advance to GO", "Lucky Scratch"] as const;

export const CITY_POLICIES = {
  loans: "Emergency Loans",
  transit: "Transit Day",
  wealth: "Cash Reserve Levy",
  credit: "City-Backed Auction",
  "rent-relief": "Rent Relief",
  permits: "Permit Pause"
} as const;
export type CityPolicy = keyof typeof CITY_POLICIES;
export const OFFICE_PROJECTS = ["wealth", "credit", "rent-relief"] as const satisfies readonly CityPolicy[];
export const PERMIT_LOCK_COUNT = 3;
export const MAYOR_MOVE_SPACES = 5;
export type CityContract = "build" | "transit";
export const CITY_CONTRACTS = { build: "Develop a District", transit: "Connect the City" } as const;
export const CITY_CONTRACT_REWARD = 150;
interface CityProject { kind: CityPolicy; sponsorId: string; district?: ColorGroup; used?: true; expiresRound?: number }
export interface TaxBill {
  id?: number;
  round: number;
  amount: number;
  dueTurn: number;
  status: "open" | "deferred" | "paid";
}
interface CitySeat {
  turns: number;
  rent: number;
  taxedRent?: number;
  privateTaxPaid?: number;
  bills: TaxBill[];
  caughtCount?: number;
  missedAudits?: number;
  auditMissStreak?: number;
  auditMissDoublings?: number;
  borrowed?: true;
  loanDue?: number;
  loanAmountDue?: number;
  loanStatus?: "notice" | "seized";
  rentReliefRound?: number;
  completedExpress?: true;
  contract?: CityContract;
  contractPaid?: true;
  rodeExpress?: true;
  freeRideRound?: number;
  visitedWheel?: true;
}
export interface WheelDecision {
  id: number;
  playerId: string;
  section?: number;
  prize?: number;
}
export interface CityDesk {
  mayorId: string;
  firstId: string;
  term: number;
  termStart: number;
  round: number;
  treasury: number;
  taxDeposited?: number;
  finance?: CityFinance;
  auditUsed?: true;
  auditsUsed?: number;
  tip?: string[];
  proposalUsed?: true;
  voteUsed?: true;
  council?: true;
  higherTax?: true;
  speakerUsedTerm?: number;
  reserveLevyUsed?: true;
  reserveLevyRound?: number;
  reserveLevyReady?: true;
  proposal?: CityProject & { id?: number; term: number; votes: string[] };
  policy?: CityProject;
  seats: Record<string, CitySeat>;
  wheel?: WheelDecision;
  wheelResult?: WheelDecision;
  jackpotUsed?: true;
  pendingRoundAdvance?: true;
  office?: {
    permitPropertyIds?: number[];
    rivalMoveTerm?: number;
    investigationUsed?: true;
    lastBotSeizureTurn?: number;
    lastBotProjectTurn?: number;
  };
}
export type CityAction =
  | FinanceAction
  | { type: "CITY_PAY_TAX" | "CITY_DEFER_TAX"; playerId: string; round: number; billId?: number | null }
  | { type: "CITY_AUDIT"; playerId: string; term: number; targetId: string }
  | { type: "CITY_TIP"; playerId: string; term: number }
  | { type: "CITY_PROPOSE"; playerId: string; term: number; policy: CityPolicy; district?: ColorGroup }
  | { type: "CITY_VOTE"; playerId: string; term: number; proposalId?: number }
  | { type: "CITY_LOAN"; playerId: string; round: number }
  | { type: "CITY_CONTRACT"; playerId: string; contract: CityContract }
  | { type: "CITY_EXPRESS"; playerId: string }
  | { type: "CITY_LOCK_PERMITS"; playerId: string; term: number; propertyIds: readonly number[] }
  | { type: "CITY_GRANT_LOAN"; playerId: string; term: number; targetId: string; amount: number }
  | { type: "CITY_REPAY_LOAN"; playerId: string; amount: number }
  | { type: "CITY_AUCTION_SEIZED"; playerId: string; term: number; propertyId: number }
  | { type: "CITY_RELEASE_JAIL"; playerId: string; term: number; targetId: string }
  | { type: "CITY_MOVE_RIVALS"; playerId: string; term: number }
  | { type: "CITY_SPIN"; playerId: string; wheelId: number; section?: number; prizeRoll?: number }
  | { type: "CITY_SCRATCH" | "CITY_SKIP_WHEEL"; playerId: string; wheelId: number };

export function startCity(players: Player[], firstId: string, mayorOffice?: true, higherTax?: true): CityDesk {
  return {
    mayorId: firstId, firstId, term: 1, termStart: 1, round: 1, treasury: 400, council: true,
    ...(mayorOffice ? { office: {} } : {}),
    ...(higherTax ? { higherTax: true } : {}),
    seats: Object.fromEntries(players.map(player => [player.id, { turns: 0, rent: 0, bills: [] }]))
  };
}

export function updateCitySeat(state: GameState, id: string, update: (seat: CitySeat) => CitySeat): GameState {
  const desk = state.mayor;
  const seat = desk?.seats[id];
  if (!desk || !seat) return state;
  return { ...state, mayor: { ...desk, seats: { ...desk.seats, [id]: update(seat) } } };
}

function accrueRentTax(seat: CitySeat, round: number, addedRent: number, higherTax?: true): CitySeat {
  const prevTax = cityTax(seat.taxedRent ?? 0, higherTax);
  const rent = seat.rent + addedRent;
  const delta = cityTax(rent, higherTax) - prevTax;
  if (delta <= 0) return { ...seat, rent, taxedRent: rent };
  const index = seat.bills.findIndex(bill => bill.round === round && bill.status === "open");
  if (index >= 0) {
    const current = seat.bills[index]!;
    const bills = seat.bills.map((bill, i) => i === index ? { ...current, amount: current.amount + delta } : bill);
    return { ...seat, rent, taxedRent: rent, bills };
  }
  // A new bill stays payable even when the player deferred an earlier one this round.
  const bill: TaxBill = { id: seat.rent, round, amount: delta, dueTurn: seat.turns + 2, status: "open" };
  return { ...seat, rent, taxedRent: rent, bills: [...seat.bills, bill] };
}

export const recordRent = (state: GameState, id: string, amount: number) =>
  state.mayor && amount > 0 && !isWanted(state, id) && (!usesCityDecrees(state) || id !== state.mayor.mayorId) && !state.players.find(p => p.id === id)?.bankrupt
    ? updateCitySeat(state, id, seat => accrueRentTax(seat, state.mayor!.round, amount, state.mayor!.higherTax))
    : state;

// Keep fine arithmetic within exact paise even in a match with many repeated raids.
const doubledAuditFine = (doublings: number) => AUDIT_FINE * 2 ** Math.min(40, doublings);
export const nextAuditFine = (seat?: Pick<CitySeat, "caughtCount">) => doubledAuditFine(seat?.caughtCount ?? 0);

export function nextAuditMiss(seat?: Pick<CitySeat, "missedAudits" | "auditMissStreak" | "auditMissDoublings">) {
  // Preserve misses already recorded by the first version of the updated audit rules.
  const prior = seat?.missedAudits ?? Math.max(seat?.auditMissStreak ?? 0, seat?.auditMissDoublings ? seat.auditMissDoublings + 2 : 0);
  return { missedAudits: prior + 1, fine: doubledAuditFine(prior) };
}

export function cityAuditBills(state: GameState, playerId: string) {
  const seat = state.mayor?.seats[playerId];
  return seat?.bills.filter(bill => bill.status === "deferred" ||
    state.mayor?.higherTax && bill.status === "open" && bill.dueTurn <= seat.turns) ?? [];
}

export const mayorAuditsLeft = (desk?: CityDesk) =>
  !desk || desk.auditUsed ? 0 : Math.max(0, MAX_AUDITS_PER_TERM - (desk.auditsUsed ?? 0));

export function fortPosition(state: Pick<GameState, "boardSize">) {
  return classicPosition(23, state.boardSize);
}

export function cityStable(state: GameState) {
  return !!state.mayor && (state.phase === "awaitingRoll" || state.phase === "awaitingEndTurn");
}

export function trainOffer(state: GameState, playerId: string) {
  const desk = state.mayor;
  if (!desk || state.phase !== "awaitingRoll" || state.activePlayerId !== playerId || state.consecutiveDoubles !== 0) return;
  const player = state.players.find(candidate => candidate.id === playerId);
  const stations = railroadPositions(state.boardSize);
  if (!player || player.bankrupt || player.inJail || !stations.includes(player.position) || desk.seats[playerId]?.rodeExpress) return;
  const seat = desk.seats[playerId];
  const free = !desk.office && desk.policy?.kind === "transit" && seat?.freeRideRound !== desk.round && desk.treasury >= TRAIN_FARE;
  const mayorFree = usesCityDecrees(state) && !desk.office && desk.mayorId === playerId;
  return { to: stations.find(position => position > player.position) ?? stations[0]!, fare: free || mayorFree ? 0 : TRAIN_FARE, ...(mayorFree ? { mayorFree: true as const } : {}) };
}

const maskedTaxPaid = (seat?: CitySeat) =>
  (seat?.privateTaxPaid ?? 0) + (seat?.bills.reduce((sum, bill) => sum + (bill.status === "paid" ? bill.amount : 0), 0) ?? 0);

export function cityPublicCash(state: GameState, player: Player) {
  if (player.cash < 0) return player.cash;
  const diverted = state.mayor?.finance?.diverted[player.id] ?? 0;
  const estimate = roundRupees(player.cash + maskedTaxPaid(state.mayor?.seats[player.id]) - diverted);
  return Math.max(0, estimate);
}

export function cityLoanAvailable(state: GameState, playerId: string) {
  const desk = state.mayor;
  const player = state.players.find(candidate => candidate.id === playerId);
  const isMayor = desk?.mayorId === playerId;
  return cityStable(state) && state.activePlayerId === playerId && !!player && !player.bankrupt &&
    !!desk && !desk.office && (usesCityDecrees(state) && isMayor || player.cash + maskedTaxPaid(desk.seats[playerId]) <= LOAN_CASH_LIMIT) && desk.policy?.kind === "loans" &&
    desk.treasury >= LOAN_AMOUNT && !desk.seats[playerId]?.borrowed;
}

export function cityLoanReason(state: GameState, playerId: string): string | undefined {
  const desk = state.mayor;
  const player = state.players.find(candidate => candidate.id === playerId);
  if (!desk || desk.office || desk.policy?.kind !== "loans" || !player || player.bankrupt || cityLoanAvailable(state, playerId)) return;
  if (desk.seats[playerId]?.borrowed) return "You already used your 1 city loan this match.";
  if (desk.treasury < LOAN_AMOUNT) return "City Funds needs at least ₹200 to issue an emergency loan.";
  if ((!usesCityDecrees(state) || desk.mayorId !== playerId) && player.cash + maskedTaxPaid(desk.seats[playerId]) > LOAN_CASH_LIMIT) return "Emergency loans are for players with ₹1,000 or less (Mayors have no cash cap).";
  if (state.activePlayerId !== playerId) return "Borrowing opens on your turn (₹200 loan · repay ₹225).";
  return "Finish the current board decision to borrow ₹200.";
}

export function nextMayor(state: GameState, after: string) {
  const index = state.players.findIndex(player => player.id === after);
  for (let offset = 1; offset <= state.players.length; offset++) {
    const candidate = state.players[(index + offset) % state.players.length]!;
    if (!candidate.bankrupt && !state.gangster?.used.includes(candidate.id)) return candidate.id;
  }
  return state.gangster ? "" : after;
}

export function newTerm(desk: CityDesk, mayorId: string): CityDesk {
  const finance = desk.finance && mayorId && !desk.finance.mayors.includes(mayorId)
    ? { ...desk.finance, mayors: [...desk.finance.mayors, mayorId] }
    : desk.finance;
  return {
    ...desk, mayorId, term: desk.term + 1, termStart: desk.round,
    ...(finance ? { finance } : {}),
    auditUsed: undefined, auditsUsed: undefined, tip: undefined, proposalUsed: undefined, proposal: undefined,
    ...(desk.office && mayorId !== desk.mayorId ? { office: {} } : {})
  };
}

export function cityTax(rent: number, higherTax?: true) {
  if (rent <= 0) return 0;
  if (higherTax) {
    return Math.floor((Math.min(100, rent) * 50 +
      Math.max(0, Math.min(200, rent) - 100) * 60 +
      Math.max(0, rent - 200) * 70) / 100);
  }
  return Math.min(200, Math.max(1, Math.floor((
    Math.min(200, rent) +
    Math.max(0, Math.min(300, rent) - 200) * 2 +
    Math.max(0, rent - 300) * 4
  ) / 10)));
}

export function advanceCityRound(state: GameState): GameState {
  const desk = state.mayor;
  if (!desk) return state;
  const round = desk.round + 1;
  const seats = { ...desk.seats };
  for (const player of state.players) {
    const seat = seats[player.id]!;
    const bill = usesCityDecrees(state) && player.id === desk.mayorId ? 0 : Math.max(0, cityTax(seat.rent, desk.higherTax) - cityTax(seat.taxedRent ?? 0, desk.higherTax));
    seats[player.id] = {
      ...seat, rent: 0, taxedRent: undefined,
      bills: bill && !player.bankrupt ? [...seat.bills, { id: seat.rent, round: desk.round, amount: bill, dueTurn: seat.turns + 2, status: "open" }] : seat.bills
    };
  }
  const active = state.players.filter(player => !player.bankrupt);
  const keepPolicy = desk.policy && desk.policy.expiresRound !== undefined && round <= desk.policy.expiresRound
    ? desk.policy
    : undefined;
  let policy: CityProject | undefined = keepPolicy;
  let proposal = keepPolicy && desk.proposal && active.some(player => player.id === desk.proposal?.sponsorId)
    ? desk.proposal
    : undefined;
  if (!desk.policy?.expiresRound && desk.proposal && active.some(player => player.id === desk.proposal?.sponsorId)) {
    const legacyProposal = desk.proposal;
    const switchPolicy = active.filter(player => legacyProposal.votes.includes(player.id)).length > active.length / 2;
    if (!switchPolicy || legacyProposal.kind === "loans" || legacyProposal.kind === "transit") {
      policy = {
        kind: switchPolicy ? legacyProposal.kind === "loans" ? "transit" : "loans" : legacyProposal.kind,
        sponsorId: legacyProposal.sponsorId,
        district: legacyProposal.district
      };
    }
    proposal = undefined;
  }
  // Settle receipts together on round changes so a filing does not change visible City Funds.
  const taxDeposited = roundRupees(Object.values(seats).reduce((sum, seat) => sum + (seat.privateTaxPaid ?? 0), 0));
  const taxToDeposit = roundRupees(taxDeposited - (desk.taxDeposited ?? 0));
  const advanced: CityDesk = {
    ...desk, round, seats, proposal, policy, pendingRoundAdvance: undefined,
    ...(taxToDeposit > 0 ? { taxDeposited, treasury: roundRupees(desk.treasury + taxToDeposit) } : {})
  };
  const nextState = { ...state, mayor: round - desk.termStart >= 2 ? newTerm(advanced, nextMayor(state, desk.mayorId)) : advanced };
  return updateGangsterQualification(nextState, player => cityPublicCash(nextState, player));
}

export function nextCityTurn(state: GameState, actor: string, nextId: string): GameState {
  let desk = state.mayor;
  if (!desk) return state;
  state = updateCitySeat(state, actor, seat => ({ ...seat, turns: seat.turns + 1 }));
  desk = state.mayor!;
  const start = state.players.findIndex(player => player.id === desk!.firstId);
  const index = (id: string) => (state.players.findIndex(player => player.id === id) - start + state.players.length) % state.players.length;
  if (index(nextId) > index(actor)) return state;
  if (state.bankAuctionQueue?.length || state.mayorClassic && (state.auction || state.debts?.length || state.mortgageTransfers?.length)) {
    return { ...state, mayor: { ...desk, pendingRoundAdvance: true } };
  }
  return advanceCityRound(state);
}

export function councilSpeaker(state: GameState) {
  const desk = state.mayor;
  if (!desk?.council || state.players.filter(player => !player.bankrupt).length < (usesCityDecrees(state) ? 2 : 3)) return;
  const successor = nextMayor(state, desk.mayorId);
  return successor && successor !== desk.mayorId ? successor :
    state.players.find(player => !player.bankrupt && player.id !== desk.mayorId)?.id;
}

export function councilVoteThreshold(state: GameState) {
  const active = state.players.filter(player => !player.bankrupt).length;
  return active <= 2 ? 1 : Math.floor(active / 2) + 1;
}

export function canChallengeCityProject(state: GameState, playerId: string) {
  const desk = state.mayor;
  const proposal = desk?.proposal;
  const player = state.players.find(p => p.id === playerId && !p.bankrupt);
  if (!desk || !proposal || !player || proposal.sponsorId === playerId || proposal.votes.includes(playerId)) return false;
  const activeCount = state.players.filter(p => !p.bankrupt).length;
  if (!usesCityDecrees(state)) return activeCount >= 3 && (proposal.votes.length > 0 || !desk.voteUsed ||
    desk.speakerUsedTerm !== desk.term && councilSpeaker(state) === playerId);
  if (activeCount < 2) return false;
  if (activeCount === 2) return player.cash >= DUEL_VETO_COST;
  return true;
}

export function reserveLevy(state: GameState) {
  if (state.players.some(player => player.cashHidden)) return;
  const solvent = state.players.filter(player => !player.bankrupt).map(player => ({
    id: player.id, cash: Math.max(0, cityPublicCash(state, player))
  }));
  const totalCash = solvent.reduce((sum, player) => sum + player.cash, 0);
  const assessed = solvent.find(player => !isWanted(state, player.id) && player.cash >= 2000 && player.cash * 2 > totalCash);
  if (!assessed) return;
  return { playerId: assessed.id, amount: Math.min(300, Math.floor((assessed.cash - 1500) / 5)) };
}

export function districtName(state: GameState, district: ColorGroup) {
  const sample = getBoard(state.boardSize, state.city).filter(tile => tile.kind === "property" && tile.group === district);
  const colour = district.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return sample[0] ? `${sample[0].name} · ${colour}` : colour;
}

export function cityPolicyAvailable(state: GameState, kind: CityPolicy, district?: ColorGroup) {
  const desk = state.mayor;
  if (!desk || typeof kind !== "string" || !Object.prototype.hasOwnProperty.call(CITY_POLICIES, kind)) return false;
  if (desk.office && !OFFICE_PROJECTS.some(project => project === kind)) return false;
  if (kind === "loans" || kind === "transit") return district === undefined;
  if (!desk.council) return false;
  if (kind === "rent-relief" || kind === "permits") {
    return colorGroupTiles(district!, state.boardSize).length > 0;
  }
  if (district !== undefined) return false;
  if (kind === "wealth") {
    const allowed = desk.office
      ? desk.reserveLevyRound !== desk.round && !(desk.policy?.kind === "wealth" && desk.policy.expiresRound === desk.round)
      : !desk.reserveLevyUsed;
    const ready = state.players.some(player => player.cashHidden)
      ? Boolean(desk.reserveLevyReady)
      : Boolean(reserveLevy(state));
    return allowed && ready;
  }
  return desk.finance ? availableCityFunds(state) + proposedAuctionFunds(state) >= AUCTION_FUNDING : desk.treasury > 0;
}

export const rentReliefActive = (state: GameState, tile: Tile) =>
  tile.kind === "property" && state.mayor?.policy?.kind === "rent-relief" && state.mayor.policy.district === tile.group;

export function rentRelief(state: GameState, playerId: string, tile: Tile, rent: number) {
  if (!usesCityDecrees(state) && state.mayor?.seats[playerId]?.rentReliefRound === state.mayor?.round) return 0;
  if (!rentReliefActive(state, tile)) return 0;
  return Math.round(rent * RENT_RELIEF_PERCENT) / 100;
}

export const propertyPermitLocked = (state: GameState, propertyId: number) =>
  state.mayor?.office?.permitPropertyIds?.includes(propertyId) === true;

export function permitPauseActive(state: GameState, tile: Tile) {
  return tile.kind === "property" && (propertyPermitLocked(state, tile.position) || permitPaused(state, tile.group));
}

export function mayorCanGrantLoan(state: GameState, targetId: string, amount: number) {
  const desk = state.mayor;
  const player = state.players.find(candidate => candidate.id === targetId && !candidate.bankrupt);
  const account = desk?.seats[targetId];
  if (!desk?.office || !player || !account || state.phase === "lobby" || state.phase === "gameOver") return false;
  return Number.isSafeInteger(amount) && amount > 0 && amount <= availableCityFunds(state) &&
    !state.debts?.some(debt => debt.playerId === targetId && debt.city) &&
    Number.isSafeInteger(cityLoanBalance(state, targetId) + cityLoanTotal(amount)) &&
    (account.loanDue === undefined || player.cash < 0 || state.debts?.some(debt => debt.playerId === targetId) === true);
}

export function cityLoanBalance(state: GameState, playerId: string) {
  const seat = state.mayor?.seats[playerId];
  return seat?.loanDue === undefined ? 0 : seat.loanAmountDue ?? LOAN_REPAYMENT;
}

export function applyCityLoanPayment(state: GameState, id: string, amount: number) {
  const balance = cityLoanBalance(state, id);
  const credit = Math.min(balance, amount);
  if (!state.mayor || credit <= 0) return state;
  const remaining = Math.round((balance - credit) * 100) / 100;
  return updateCitySeat({ ...state, mayor: { ...state.mayor, treasury: Math.round((state.mayor.treasury + credit) * 100) / 100 } }, id, seat => ({
    ...seat, loanAmountDue: remaining || undefined,
    loanDue: remaining ? seat.loanDue : undefined, loanStatus: remaining ? seat.loanStatus : undefined
  }));
}

export function bookCityLoan(state: GameState, id: string, principal: number, amountDue: number) {
  if (!state.mayor) return state;
  return updateCitySeat({ ...state, mayor: { ...state.mayor, treasury: roundRupees(state.mayor.treasury - principal) } }, id,
    seat => ({ ...seat, borrowed: true, loanDue: seat.loanDue ?? seat.turns + LOAN_REPAYMENT_TURNS,
      loanAmountDue: roundRupees(cityLoanBalance(state, id) + amountDue) }));
}

export function cityHasSeizedDeeds(state: GameState, playerId: string) {
  return state.mayor?.seats[playerId]?.loanStatus === "seized" && cityLoanBalance(state, playerId) > 0;
}

export function citySeizedOwner(state: GameState, propertyId: number): string | undefined {
  const owner = state.properties[propertyId]?.ownerId;
  return owner && cityHasSeizedDeeds(state, owner) ? owner : undefined;
}

export function mayorCanReleaseJail(state: GameState, targetId: string) {
  return !!state.mayor?.office && (
    cityStable(state) || state.phase === "awaitingJailPayment" && state.activePlayerId === targetId && !!state.pendingRoll
  ) && state.players.some(player => player.id === targetId && !player.bankrupt && player.inJail);
}

export const permitPaused = (state: GameState, district: ColorGroup, playerId?: string) =>
  state.mayor?.policy?.kind === "permits" && state.mayor.policy.district === district &&
  (!usesCityDecrees(state) || state.mayor.mayorId !== playerId);

export function cityAuctionBacking(state: GameState) {
  const desk = state.mayor, auction = state.auction;
  if (!desk || !auction || auction.seizedFromId || auction.kind === "house" || auction.kind === "hotel" ||
      desk.policy?.kind !== "credit" || desk.policy.used) return;
  const limit = desk.finance ? proposedAuctionFunds(state) : Math.min(availableCityFunds(state), LOAN_AMOUNT);
  if (limit <= 0 || limit > desk.treasury) return;
  const playerIds = state.players.filter(player => auction.eligiblePlayerIds.includes(player.id) &&
    !player.bankrupt && player.cash >= 0 && cityPublicCash(state,player) <= AUCTION_CREDIT_CASH_LIMIT &&
    (desk.office ? desk.seats[player.id]?.loanDue === undefined : !desk.seats[player.id]?.borrowed)).map(p => p.id);
  if (playerIds.length) return { limit, playerIds };
}

export function auctionCredit(auction: AuctionState, playerId: string) {
  return auction.cityBacking?.playerIds.includes(playerId) ? auction.cityBacking.limit : 0;
}

export const cityLoanTotal = (principal: number) => Math.ceil(principal * 9 / 8);

export function cityContractReady(state: GameState, playerId: string, contract: CityContract) {
  const asset = (position: number) => {
    const deed = state.properties[position];
    return deed?.ownerId === playerId && !deed.mortgaged ? deed : undefined;
  };
  if (contract === "transit") {
    return (!!state.mayor?.office || !!state.mayor?.seats[playerId]?.completedExpress) &&
      railroadPositions(state.boardSize).filter(position => asset(position)).length >= 2;
  }
  const groups = new Map<ColorGroup, number[]>();
  for (const tile of getBoard(state.boardSize)) {
    if (tile.kind !== "property") continue;
    const levels = groups.get(tile.group) ?? [];
    levels.push(asset(tile.position)?.houses ?? -1);
    groups.set(tile.group, levels);
  }
  return [...groups.values()].some(levels => levels.every(level => level >= 0) && levels.reduce((sum, level) => sum + level, 0) >= 4);
}

function projectAuction(auction: AuctionState | undefined, ownKey?: string): AuctionState | undefined {
  if (!auction?.cityBacking) return auction;
  const backing = auction.cityBacking;
  return {
    ...auction,
    cityBacking: {
      limit: backing.limit,
      playerIds: ownKey && backing.playerIds.includes(ownKey) ? [ownKey] : []
    }
  };
}

export function projectCityState(state: GameState, seatId?: string): GameState {
  const desk = state.mayor;
  if (!desk) return state;
  const seats: CityDesk["seats"] = {};
  for (const [id, seat] of Object.entries(desk.seats)) {
    seats[id] = id === seatId ? seat : { ...seat, privateTaxPaid: undefined, rent: 0, taxedRent: undefined,
      bills: [], contract: seat.contractPaid ? seat.contract : undefined };
  }
  // In Mayor mode, every player's cash balance is private to that player alone.
  const players = state.players.map(player =>
    player.id === seatId ? player : { ...player, cash: 0, cashHidden: true as const }
  );
  const ownKey = seatId && Object.hasOwn(seats, seatId) ? seatId : undefined;
  const finance = desk.finance;
  const reserveLevyReady = desk.mayorId === ownKey && cityPolicyAvailable(state, "wealth") ? true : undefined;
  const auction = projectAuction(state.auction, ownKey);
  const suspendedAuction = projectAuction(state.suspendedAuction, ownKey);
  const debts = state.debts?.map(debt => ownKey === debt.playerId || ownKey === debt.creditorId
    ? debt : { ...debt, amount: undefined });
  const lowestWorthId = state.gangster && !state.gangster.wanted
    ? (state.players.some(player => player.cashHidden)
      ? Object.keys(state.gangster.qualifying)[0]
      : lowestNetWorthPlayerId(state, player => cityPublicCash(state, player)))
    : undefined;
  const gangster = state.gangster ? {
    ...state.gangster,
    qualifying: ownKey && lowestWorthId === ownKey ? { [ownKey]: 1 } : {}
  } : undefined;
  const { taxDeposited: _taxDeposited, reserveLevyReady: _reserveLevyReady, ...visibleDesk } = desk;
  return {
    ...state, players,
    ...(debts ? { debts } : {}),
    ...(auction !== state.auction ? { auction } : {}),
    ...(suspendedAuction !== state.suspendedAuction ? { suspendedAuction } : {}),
    ...(gangster ? { gangster } : {}),
    eventLog: state.eventLog.filter(event => !event.privateTo || event.privateTo === seatId),
    notice: state.eventLog[0]?.privateTo && state.eventLog[0].privateTo !== seatId ? undefined : state.notice,
    mayor: {
      ...visibleDesk, seats,
      ...(reserveLevyReady ? { reserveLevyReady } : {}),
      ...(finance ? {
        treasury: desk.mayorId === ownKey ? desk.treasury : 0,
        finance: {
          ...finance,
          diverted: ownKey && finance.diverted[ownKey] ? { [ownKey]: finance.diverted[ownKey] } : {},
          privateFeedback: ownKey && finance.privateFeedback?.[ownKey] ?
            { [ownKey]: finance.privateFeedback[ownKey] } : undefined
        }
      } : {}),
      tip: desk.mayorId === seatId ? desk.tip : undefined,
      jackpotUsed: desk.wheel?.prize === 2000 ? undefined : desk.jackpotUsed,
      wheel: desk.wheel ? { ...desk.wheel, prize: undefined } : undefined
    }
  };
}
