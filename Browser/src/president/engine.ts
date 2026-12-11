import { getCrisis } from "./crises";
import { getNation, NATIONS } from "./world";

export { getCrisis } from "./crises";
export type { Crisis } from "./crises";

export const TOTAL_ROUNDS = 8;
export const ROUND_MS = 120_000;
export const FOOD_CAPACITY = 30;
export const ALLIANCE_CREDITS = 2;
export const ALLIANCE_FOOD = 1;
export const SANCTION_COST = 2;
export const SANCTION_APPROVAL_COST = 1;
export const SANCTION_TREASURY_LOSS = 3;
const MAX_PLAYERS = 4;

export const LAWS = [
  { id: "housing", title: "Homes Guarantee", description: "+7 approval immediately", cost: 5, approval: 7, economy: 0, food: 0 },
  { id: "rail", title: "Rail Modernization", description: "+7 economy immediately", cost: 5, approval: 0, economy: 7, food: 0 },
  { id: "grain", title: "Grain Reserve Act", description: "+6 food now and +1 harvest in future rounds", cost: 4, approval: 0, economy: 0, food: 6 },
  { id: "clinics", title: "Community Clinics", description: "+5 approval and +2 economy", cost: 5, approval: 5, economy: 2, food: 0 },
  { id: "solar", title: "Community Power Act", description: "+3 approval and +5 economy", cost: 6, approval: 3, economy: 5, food: 0 },
  { id: "revenue", title: "Revenue Transparency Act", description: "+2 approval now and +2 tax revenue in future rounds", cost: 6, approval: 2, economy: 0, food: 0 }
] as const;

export type LawId = typeof LAWS[number]["id"];
export type TaxRate = "low" | "standard" | "high";

export interface Plan {
  tax: TaxRate;
  services: number;
  investment: number;
  law: LawId | null;
}

export const DEFAULT_PLAN: Plan = { tax: "standard", services: 2, investment: 2, law: null };

export interface Country {
  id: string;
  name: string;
  country: string;
  countryId?: string;
  treasury: number;
  food: number;
  harvest: number;
  approval: number;
  economy: number;
  laws: LawId[];
  accords: number;
}

export interface Transfer { credits: number; food: number }
export interface Offer { id: string; from: string; to: string; give: Transfer; want: Transfer }
export interface Alliance { a: string; b: string }
export interface AllianceOffer { from: string; to: string }
export interface Sanction { from: string; to: string; expiresRound: number }

export interface RoundRecap {
  round: number;
  crisis: string;
  passed: boolean;
  yes: number;
  no: number;
  changes: { id: string; approval: number; economy: number; treasury: number; food: number }[];
}

interface SharedState {
  room: string;
  crisisSeed?: string;
  phase: "lobby" | "planning" | "finished";
  round: number;
  deadline: number | null;
  hostId: string | null;
  countries: Country[];
  winnerIds: string[];
  headlines: string[];
  lastRound: RoundRecap | null;
  offers: Offer[];
  accordIds: string[];
}

export interface PresidentState extends SharedState {
  plans: Partial<Record<string, Plan>>;
  votes: Partial<Record<string, boolean>>;
  nextOffer: number;
  alliances?: Alliance[];
  allianceOffers?: AllianceOffer[];
  sanctions?: Sanction[];
  allianceProposedIds?: string[];
  sanctionIssuedIds?: string[];
}

export interface PresidentSnapshot extends SharedState {
  lockedIds: string[];
  myPlan: Plan | null;
  myVote: boolean | null;
  alliances: Alliance[];
  allianceOffers: AllianceOffer[];
  sanctions: Sanction[];
  canProposeAlliance: boolean;
  canIssueSanction: boolean;
}

export type PlayerCommand =
  | { type: "start" }
  | { type: "choose-country"; countryId: string }
  | { type: "vote"; support: boolean }
  | { type: "lock"; plan: Plan }
  | { type: "offer"; to: string; give: Transfer; want: Transfer }
  | { type: "respond"; offerId: string; accept: boolean }
  | { type: "withdraw"; offerId: string }
  | { type: "propose-alliance"; to: string }
  | { type: "respond-alliance"; from: string; accept: boolean }
  | { type: "leave-alliance"; with: string }
  | { type: "sanction"; to: string }
  | { type: "lift-sanction"; to: string };

export type PresidentAction =
  | { type: "join"; playerId: string; name: string }
  | { type: "timeout" }
  | { type: "command"; playerId: string; round?: number; command: PlayerCommand };

type Result = { state: PresidentState; error?: string };
const reject = (state: PresidentState, error: string): Result => ({ state, error });
const hasOwn = (record: object, key: string) => Object.prototype.hasOwnProperty.call(record, key);
const isAmount = (value: unknown, maximum = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= maximum;

const TAXES = { low: { revenue: 7, approval: 3 }, standard: { revenue: 10, approval: 0 }, high: { revenue: 14, approval: -5 } };
const PUBLIC_SERVICES = [-5, -1, 3, 6];
const INVESTMENT = [-2, 0, 3, 6];

export function estimateBudget(country: Country, plan: Plan, round?: number, crisisSeed?: string) {
  const law = LAWS.find(entry => entry.id === plan.law && !country.laws.includes(entry.id));
  const tax = TAXES[plan.tax];
  const revenue = tax.revenue + Math.floor(country.economy / 20) + (country.laws.includes("revenue") ? 2 : 0);
  const spending = 3 * (plan.services + plan.investment) + (law?.cost ?? 0);
  const treasury = country.treasury + revenue - spending;
  const councilReserve = round === undefined ? 0 : getCrisis(round, crisisSeed).cost;
  const foodDelta = country.harvest - 6 + (country.laws.includes("grain") ? 1 : 0) + (law?.food ?? 0);
  return {
    revenue, spending, treasury, councilReserve, affordable: treasury >= councilReserve,
    approvalDelta: tax.approval + PUBLIC_SERVICES[plan.services] + (law?.approval ?? 0),
    economyDelta: INVESTMENT[plan.investment] + (law?.economy ?? 0),
    foodDelta
  };
}

export function scoreCountry(country: Country) {
  return 2 * country.approval + 2 * country.economy + Math.min(40, country.treasury)
    + Math.min(12, country.food) + 3 * country.accords;
}

export function createPresidentRoom(room: string): PresidentState {
  return {
    room, crisisSeed: room, phase: "lobby", round: 0, deadline: null, hostId: null, countries: [],
    winnerIds: [], headlines: [], lastRound: null, offers: [], accordIds: [], plans: {}, votes: {}, nextOffer: 1
  };
}

export function viewPresidentRoom(state: PresidentState, viewerId: string): PresidentSnapshot {
  const { plans, votes, nextOffer: _nextOffer, alliances = [], allianceOffers = [], sanctions = [],
    allianceProposedIds = [], sanctionIssuedIds = [], ...shared } = state;
  return {
    ...shared,
    countries: shared.countries.map(country => country.countryId ? country : { ...country, countryId: nationId(country) }),
    offers: shared.offers.filter(offer => offer.from === viewerId || offer.to === viewerId),
    alliances,
    allianceOffers: allianceOffers.filter(offer => offer.from === viewerId || offer.to === viewerId),
    sanctions: sanctions.filter(sanction => sanction.expiresRound >= state.round),
    canProposeAlliance: !allianceProposedIds.includes(viewerId),
    canIssueSanction: !sanctionIssuedIds.includes(viewerId),
    lockedIds: Object.keys(plans),
    myPlan: hasOwn(plans, viewerId) ? plans[viewerId] ?? null : null,
    myVote: hasOwn(votes, viewerId) ? votes[viewerId] ?? null : null
  };
}

function addHeadline(state: PresidentState, headline: string): PresidentState {
  return { ...state, headlines: [...state.headlines, headline].slice(-24) };
}

function defaultBudget(country: Country, round: number, crisisSeed?: string): Plan {
  const investment = [2, 1, 0].find(level => estimateBudget(country, { ...DEFAULT_PLAN, investment: level }, round, crisisSeed).affordable);
  return investment === undefined ? { ...DEFAULT_PLAN, services: 1, investment: 0 } : { ...DEFAULT_PLAN, investment };
}

function resolveRound(state: PresidentState, now: number): PresidentState {
  const crisis = getCrisis(state.round, state.crisisSeed);
  const yes = Object.values(state.votes).filter(vote => vote === true).length;
  const no = Object.values(state.votes).filter(vote => vote === false).length;
  const passed = yes > state.countries.length / 2;
  const levy = passed ? crisis.cost : 0;
  const relief = passed ? crisis.relief : {};
  const resolved = state.countries.map(country => {
    const plan = (hasOwn(state.plans, country.id) && state.plans[country.id]) || defaultBudget(country, state.round, state.crisisSeed);
    const budget = estimateBudget(country, plan, state.round, state.crisisSeed);
    const hasAlliance = state.alliances?.some(alliance => includesAlly(alliance, country.id));
    const isSanctioned = state.sanctions?.some(sanction => sanction.to === country.id && sanction.expiresRound >= state.round);
    const rawFood = country.food + budget.foodDelta + (crisis.impact.food ?? 0) + (relief.food ?? 0)
      + (hasAlliance ? ALLIANCE_FOOD : 0);
    const shortage = Math.min(12, 3 * Math.max(0, -rawFood));
    return {
      ...country,
      treasury: Math.max(0, budget.treasury - levy + (hasAlliance ? ALLIANCE_CREDITS : 0)
        - (isSanctioned ? SANCTION_TREASURY_LOSS : 0)),
      food: Math.min(FOOD_CAPACITY, Math.max(0, rawFood)),
      approval: Math.min(100, Math.max(0, country.approval + budget.approvalDelta + (crisis.impact.approval ?? 0) + (relief.approval ?? 0) - shortage)),
      economy: Math.min(100, Math.max(0, country.economy + budget.economyDelta + (crisis.impact.economy ?? 0) + (relief.economy ?? 0))),
      laws: plan.law ? [...country.laws, plan.law] : country.laws
    };
  });
  const lastRound = {
    round: state.round, crisis: crisis.title, passed, yes, no,
    changes: resolved.map((country, index) => {
      const before = state.countries[index];
      return { id: country.id, approval: country.approval - before.approval, economy: country.economy - before.economy,
        treasury: country.treasury - before.treasury, food: country.food - before.food };
    })
  };
  const finished = state.round >= TOTAL_ROUNDS;
  const topScore = finished ? Math.max(...resolved.map(scoreCountry)) : 0;
  const winners = finished ? resolved.filter(country => scoreCountry(country) === topScore) : [];
  const nextState: PresidentState = {
    ...state,
    phase: finished ? "finished" : "planning",
    round: finished ? state.round : state.round + 1,
    deadline: finished ? null : now + ROUND_MS,
    countries: resolved, lastRound, votes: {}, plans: {}, offers: [], accordIds: [], winnerIds: winners.map(country => country.id),
    allianceOffers: [], allianceProposedIds: [], sanctionIssuedIds: [],
    sanctions: (state.sanctions ?? []).filter(sanction => !finished && sanction.expiresRound > state.round)
  };
  const council = addHeadline(nextState, `Round ${state.round} · ${crisis.title} — motion ${passed ? "passed" : "failed"} (${yes} yes, ${no} no).`);
  return finished ? addHeadline(council, `Election results · ${winners.map(country => country.country).join(" and ")} ${winners.length === 1 ? "wins" : "share the win"} with ${topScore} points.`) : council;
}

function isPlan(plan: unknown): plan is Plan {
  if (typeof plan !== "object" || plan === null) return false;
  const { tax, services, investment, law } = plan as Partial<Plan>;
  return (tax === "low" || tax === "standard" || tax === "high")
    && isAmount(services, 3) && isAmount(investment, 3)
    && (law === null || LAWS.some(entry => entry.id === law));
}

function isTransfer(transfer: unknown): transfer is Transfer {
  if (typeof transfer !== "object" || transfer === null) return false;
  const { credits, food } = transfer as Partial<Transfer>;
  return isAmount(credits) && isAmount(food, FOOD_CAPACITY);
}

function tradeCountry(country: Country, give: Transfer, receive: Transfer): Country {
  return { ...country, treasury: country.treasury - give.credits + receive.credits, food: country.food - give.food + receive.food };
}

function canTransfer(state: PresidentState, country: Country, give: Transfer, receive: Transfer) {
  if (country.treasury < give.credits || country.food < give.food) return false;
  const updated = tradeCountry(country, give, receive);
  if (updated.food > FOOD_CAPACITY) return false;
  const plan = hasOwn(state.plans, country.id) ? state.plans[country.id] : undefined;
  return !plan || estimateBudget(updated, plan, state.round, state.crisisSeed).affordable;
}

function nationId(country: Country) {
  return country.countryId ?? NATIONS.find(nation => nation.name === country.country)?.id;
}

function nationStats({ id, name, treasury, food, harvest, approval, economy }: NonNullable<ReturnType<typeof getNation>>) {
  return { country: name, countryId: id, treasury, food, harvest, approval, economy };
}

function chooseCountry(state: PresidentState, actor: Country, id: string): Result {
  if (state.phase !== "lobby") return reject(state, "Choose your country before the summit begins.");
  const nation = getNation(id);
  if (!nation) return reject(state, "Choose a country from the world map.");
  if (nationId(actor) === nation.id) return { state };
  if (state.countries.some(country => nationId(country) === nation.id)) return reject(state, "Another president already leads this country.");
  return { state: { ...state, countries: state.countries.map(country =>
    country.id === actor.id ? { ...country, ...nationStats(nation) } : country
  ) } };
}

const isBetween = ({ from, to }: AllianceOffer, a: string, b: string) =>
  (from === a && to === b) || (from === b && to === a);
const includesAlly = ({ a, b }: Alliance, playerId: string) => a === playerId || b === playerId;
const includesParticipant = ({ from, to }: AllianceOffer, playerId: string) => from === playerId || to === playerId;

export function areAllied(state: Pick<PresidentState, "alliances">, a: string, b: string) {
  return a !== b && Boolean(state.alliances?.some(alliance => includesAlly(alliance, a) && includesAlly(alliance, b)));
}

export function hasSanctionBetween(state: Pick<PresidentState, "round" | "sanctions">, a: string, b: string) {
  return Boolean(state.sanctions?.some(sanction => sanction.expiresRound >= state.round && isBetween(sanction, a, b)));
}

function getPeer(state: PresidentState, actor: Country, id: string) {
  return state.countries.find(country => country.id === id && country.id !== actor.id);
}

function canAlly(state: PresidentState, a: string, b: string) {
  return !hasSanctionBetween(state, a, b) && !state.alliances?.some(alliance => includesAlly(alliance, a) || includesAlly(alliance, b));
}

function proposeAlliance(state: PresidentState, actor: Country, to: string): Result {
  const peer = getPeer(state, actor, to);
  if (!peer) return reject(state, "Choose another president.");
  if (!canAlly(state, actor.id, peer.id)) return reject(state, "A country already has an ally or sanctions separate this pair.");
  if (state.allianceProposedIds?.includes(actor.id)) return reject(state, "You can propose one alliance per round.");
  if (state.allianceOffers?.some(offer => isBetween(offer, actor.id, peer.id))) {
    return reject(state, "Respond to the alliance proposal you already received.");
  }
  return { state: {
    ...state,
    allianceOffers: [...(state.allianceOffers ?? []), { from: actor.id, to: peer.id }],
    allianceProposedIds: [...(state.allianceProposedIds ?? []), actor.id]
  } };
}

function respondAlliance(state: PresidentState, actor: Country, from: string, accept: boolean): Result {
  const offer = state.allianceOffers?.find(entry => entry.from === from && entry.to === actor.id);
  const peer = getPeer(state, actor, from);
  if (!offer || !peer || typeof accept !== "boolean") return reject(state, "That alliance proposal is no longer available.");
  if (!accept) return { state: { ...state, allianceOffers: state.allianceOffers?.filter(entry => entry !== offer) } };
  if (!canAlly(state, actor.id, peer.id)) return reject(state, "A country already has an ally or sanctions separate this pair.");
  return { state: addHeadline({
    ...state,
    alliances: [...(state.alliances ?? []), { a: peer.id, b: actor.id }],
    allianceOffers: state.allianceOffers?.filter(entry => !includesParticipant(entry, actor.id) && !includesParticipant(entry, peer.id))
  }, `${peer.country} and ${actor.country} signed an alliance.`) };
}

function leaveAlliance(state: PresidentState, actor: Country, withId: string): Result {
  const peer = getPeer(state, actor, withId);
  if (!peer || !areAllied(state, actor.id, peer.id)) return reject(state, "There is no active alliance with this country.");
  return { state: addHeadline({
    ...state,
    alliances: state.alliances?.filter(alliance => !includesAlly(alliance, actor.id))
  }, `${actor.country} withdrew from its alliance with ${peer.country}.`) };
}

function imposeSanction(state: PresidentState, actor: Country, to: string): Result {
  const peer = getPeer(state, actor, to);
  if (!peer) return reject(state, "Choose another president.");
  if (areAllied(state, actor.id, peer.id)) return reject(state, "Withdraw from the alliance before sanctioning this country.");
  const active = (state.sanctions ?? []).filter(sanction => sanction.expiresRound >= state.round);
  if (active.some(sanction => sanction.from === actor.id)) return reject(state, "You can maintain one outgoing sanction at a time.");
  if (state.sanctionIssuedIds?.includes(actor.id)) return reject(state, "You can impose one sanction per round.");
  if (actor.approval < SANCTION_APPROVAL_COST
    || !canTransfer(state, actor, { credits: SANCTION_COST, food: 0 }, { credits: 0, food: 0 })) {
    return reject(state, "You need 2 credits and 1 approval to issue a sanction without using your locked budget reserve.");
  }
  return { state: addHeadline({
    ...state,
    countries: state.countries.map(country => country.id === actor.id
      ? { ...country, treasury: country.treasury - SANCTION_COST, approval: country.approval - SANCTION_APPROVAL_COST } : country),
    sanctions: [...active, { from: actor.id, to: peer.id, expiresRound: Math.min(TOTAL_ROUNDS, state.round + 1) }],
    sanctionIssuedIds: [...(state.sanctionIssuedIds ?? []), actor.id],
    offers: state.offers.filter(offer => !isBetween(offer, actor.id, peer.id)),
    allianceOffers: state.allianceOffers?.filter(offer => !isBetween(offer, actor.id, peer.id))
  }, `${actor.country} imposed trade sanctions on ${peer.country}.`) };
}

function liftSanction(state: PresidentState, actor: Country, to: string): Result {
  const peer = getPeer(state, actor, to);
  const sanctions = state.sanctions ?? [];
  if (!peer || !sanctions.some(sanction => sanction.from === actor.id && sanction.to === peer.id && sanction.expiresRound >= state.round)) {
    return reject(state, "Only an active sanction’s issuer can lift it.");
  }
  return { state: addHeadline({
    ...state,
    sanctions: sanctions.filter(sanction => sanction.from !== actor.id || sanction.to !== peer.id)
  }, `${actor.country} lifted its sanctions on ${peer.country}.`) };
}

function onOffer(state: PresidentState, actor: Country, command: Extract<PlayerCommand, { type: "offer" }>): Result {
  const to = getPeer(state, actor, command.to);
  if (!to) return reject(state, "Choose another president.");
  if (hasSanctionBetween(state, actor.id, to.id)) return reject(state, "Sanctions block trade between these countries.");
  if (!isTransfer(command.give) || !isTransfer(command.want)) return reject(state, "Enter valid credit and food amounts.");
  const { give, want } = command;
  if (give.credits === want.credits && give.food === want.food) return reject(state, "Offer terms must exchange resources.");
  if (state.accordIds.includes(actor.id) || state.accordIds.includes(to.id)) return reject(state, "Both countries need an available accord this round.");
  if (state.offers.some(offer => offer.from === actor.id)) return reject(state, "Withdraw your open offer before sending another.");
  if (!canTransfer(state, actor, give, want)) return reject(state, "Your offer exceeds available resources or your budget reserve.");
  const offer = { id: String(state.nextOffer), from: actor.id, to: to.id,
    give: { credits: give.credits, food: give.food }, want: { credits: want.credits, food: want.food } };
  return { state: { ...state, nextOffer: state.nextOffer + 1, offers: [...state.offers, offer] } };
}

function onResponse(state: PresidentState, actor: Country, command: Extract<PlayerCommand, { type: "respond" }>): Result {
  const offer = state.offers.find(entry => entry.id === command.offerId && entry.to === actor.id);
  if (!offer || typeof command.accept !== "boolean") return reject(state, "That offer is no longer available.");
  if (!command.accept) return { state: { ...state, offers: state.offers.filter(entry => entry !== offer) } };
  const from = state.countries.find(country => country.id === offer.from)!;
  if (hasSanctionBetween(state, actor.id, from.id)) return reject(state, "Sanctions block trade between these countries.");
  if (!canTransfer(state, from, offer.give, offer.want) || !canTransfer(state, actor, offer.want, offer.give)) {
    return reject(state, "The terms no longer fit a country's resources or its locked budget.");
  }
  const settled = [from.id, actor.id];
  const participants = [
    tradeCountry(from, offer.give, offer.want),
    tradeCountry(actor, offer.want, offer.give)
  ];
  const afterTrade = state.countries.map(country => {
    const next = participants.find(player => player.id === country.id);
    return next ? { ...next, accords: next.accords + 1 } : country;
  });
  return {
    state: addHeadline({
      ...state, countries: afterTrade, accordIds: [...state.accordIds, ...settled],
      offers: state.offers.filter(entry => !settled.includes(entry.from) && !settled.includes(entry.to))
    }, `${from.country} and ${actor.country} reached a bilateral accord.`)
  };
}

function onJoin(state: PresidentState, id: string, rawName: string): Result {
  if (state.countries.some(country => country.id === id)) return { state };
  if (state.phase !== "lobby" || state.countries.length >= MAX_PLAYERS) return reject(state, "This room is no longer accepting players.");
  if (typeof rawName !== "string") return reject(state, "Enter a name with 1–24 characters.");
  const name = rawName.trim().replace(/\s+/g, " ");
  if (!name || name.length > 24) return reject(state, "Enter a name with 1–24 characters.");
  if (state.countries.some(country => country.name.toLowerCase() === name.toLowerCase())) return reject(state, "That name is already in this room.");
  const available = NATIONS.find(nation => !state.countries.some(country => nationId(country) === nation.id));
  if (!available) return reject(state, "No countries are available.");
  const country: Country = { id, name, ...nationStats(available), laws: [], accords: 0 };
  return { state: { ...state, hostId: state.hostId ?? id, countries: [...state.countries, country] } };
}

function onCommand(state: PresidentState, actor: Country, command: PlayerCommand, now: number): Result {
  if (typeof command !== "object" || command === null) return reject(state, "Unknown action.");
  if (command.type === "choose-country") return chooseCountry(state, actor, command.countryId);
  if (command.type === "start") {
    if (state.phase !== "lobby" || actor.id !== state.hostId || state.countries.length < 2) {
      return reject(state, "The host can start after at least two presidents join.");
    }
    return { state: addHeadline({ ...state, phase: "planning", round: 1, deadline: now + ROUND_MS }, "The summit is open. Draft your first budget.") };
  }
  if (state.phase !== "planning") return reject(state, "There is no open round.");
  switch (command.type) {
    case "lock": {
      if (hasOwn(state.plans, actor.id)) return reject(state, "Your budget is already locked.");
      if (!isPlan(command.plan)) return reject(state, "Choose valid tax, spending and law options.");
      const plan = command.plan;
      if (plan.law && actor.laws.includes(plan.law)) return reject(state, "You already passed that law.");
      if (!estimateBudget(actor, plan, state.round, state.crisisSeed).affordable) return reject(state, "Keep enough credits for this budget and the possible council contribution.");
      const next = { ...state, plans: { ...state.plans, [actor.id]: { tax: plan.tax, services: plan.services, investment: plan.investment, law: plan.law } } };
      return { state: Object.keys(next.plans).length === next.countries.length ? resolveRound(next, now) : next };
    }
    case "vote":
      if (typeof command.support !== "boolean") return reject(state, "Choose yes or no.");
      return { state: { ...state, votes: { ...state.votes, [actor.id]: command.support } } };
    case "offer":
      return onOffer(state, actor, command);
    case "respond":
      return onResponse(state, actor, command);
    case "withdraw": {
      const offer = state.offers.find(entry => entry.id === command.offerId && entry.from === actor.id);
      return offer ? { state: { ...state, offers: state.offers.filter(entry => entry !== offer) } } : reject(state, "That offer is no longer available.");
    }
    case "propose-alliance":
      return proposeAlliance(state, actor, command.to);
    case "respond-alliance":
      return respondAlliance(state, actor, command.from, command.accept);
    case "leave-alliance":
      return leaveAlliance(state, actor, command.with);
    case "sanction":
      return imposeSanction(state, actor, command.to);
    case "lift-sanction":
      return liftSanction(state, actor, command.to);
  }
  return reject(state, "Unknown action.");
}

export function applyPresidentAction(state: PresidentState, action: PresidentAction, now: number): Result {
  const due = state.phase === "planning" && state.deadline !== null && now >= state.deadline;
  const current = due ? resolveRound(state, now) : state;
  if (action.type === "timeout") return { state: current };
  if (action.type === "join") return onJoin(current, action.playerId, action.name);
  if (due || (action.round !== undefined && action.round !== current.round)) return reject(current, "That round has closed.");
  const actor = current.countries.find(country => country.id === action.playerId);
  return actor ? onCommand(current, actor, action.command, now) : reject(current, "Join as a president before sending actions.");
}
