export const TOTAL_ROUNDS = 8;
export const ROUND_MS = 120_000;
export const FOOD_CAPACITY = 30;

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

type Effects = { approval?: number; economy?: number; food?: number };

export interface Crisis {
  title: string;
  description: string;
  proposal: string;
  cost: number;
  impact: Effects;
  relief: Effects;
}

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
}

export interface PresidentSnapshot extends SharedState {
  lockedIds: string[];
  myPlan: Plan | null;
  myVote: boolean | null;
}

export type PlayerCommand =
  | { type: "start" }
  | { type: "vote"; support: boolean }
  | { type: "lock"; plan: Plan }
  | { type: "offer"; to: string; give: Transfer; want: Transfer }
  | { type: "respond"; offerId: string; accept: boolean }
  | { type: "withdraw"; offerId: string };

export type PresidentAction =
  | { type: "join"; playerId: string; name: string }
  | { type: "timeout" }
  | { type: "command"; playerId: string; round?: number; command: PlayerCommand };

type Result = { state: PresidentState; error?: string };
const reject = (state: PresidentState, error: string): Result => ({ state, error });
const hasOwn = (record: object, key: string) => Object.prototype.hasOwnProperty.call(record, key);
const isAmount = (value: unknown, maximum = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= maximum;

const countries = [
  { country: "Bellhaven", treasury: 37, food: 7, harvest: 5 },
  { country: "Verden Reach", treasury: 28, food: 12, harvest: 7 },
  { country: "Sable Coast", treasury: 34, food: 9, harvest: 6 },
  { country: "Riverfell", treasury: 31, food: 11, harvest: 6 }
];

const crises: readonly Crisis[] = [
  {
    title: "Shipping backlog",
    description: "A port shutdown costs every country 2 food this round.",
    proposal: "Open an emergency shipping lane to restore those 2 food.",
    cost: 2, impact: { food: -2 }, relief: { food: 2 }
  },
  {
    title: "Drought front",
    description: "Low rainfall cuts every harvest by 4 food this round.",
    proposal: "Pool grain reserves to give every country 5 food.",
    cost: 4, impact: { food: -4 }, relief: { food: 5 }
  },
  {
    title: "Energy price shock",
    description: "Fuel prices cut 4 economy in every country.",
    proposal: "Buy fuel jointly to recover those 4 economy.",
    cost: 4, impact: { economy: -4 }, relief: { economy: 4 }
  },
  {
    title: "Hospital surge",
    description: "Overloaded clinics cost every leader 6 approval.",
    proposal: "Fund emergency medical teams to restore those 6 approval.",
    cost: 4, impact: { approval: -6 }, relief: { approval: 6 }
  },
  {
    title: "Regional floods",
    description: "Flooding costs each country 2 food and 2 economy.",
    proposal: "Fund recovery teams for 2 food and 3 economy per country.",
    cost: 5, impact: { food: -2, economy: -2 }, relief: { food: 2, economy: 3 }
  },
  {
    title: "Trade fair",
    description: "A regional trade fair opens an optional investment opportunity.",
    proposal: "Host a joint trade mission to gain 4 economy per country.",
    cost: 4, impact: {}, relief: { economy: 4 }
  },
  {
    title: "Credit squeeze",
    description: "A regional slowdown costs every country 3 economy.",
    proposal: "Open a mutual credit facility for 3 economy and 1 approval each.",
    cost: 5, impact: { economy: -3 }, relief: { economy: 3, approval: 1 }
  },
  {
    title: "Cost-of-living squeeze",
    description: "Rising prices cost each country 3 food and 3 approval.",
    proposal: "Back a regional food purchase for 3 food and 2 approval each.",
    cost: 3, impact: { food: -3, approval: -3 }, relief: { food: 3, approval: 2 }
  }
];

const TAXES = { low: { revenue: 7, approval: 3 }, standard: { revenue: 10, approval: 0 }, high: { revenue: 14, approval: -5 } };
const PUBLIC_SERVICES = [-5, -1, 3, 6];
const INVESTMENT = [-2, 0, 3, 6];

export function getCrisis(round: number): Crisis {
  return crises[round - 1] ?? crises[0];
}

export function estimateBudget(country: Country, plan: Plan, round?: number) {
  const law = LAWS.find(entry => entry.id === plan.law && !country.laws.includes(entry.id));
  const tax = TAXES[plan.tax];
  const revenue = tax.revenue + Math.floor(country.economy / 20) + (country.laws.includes("revenue") ? 2 : 0);
  const spending = 3 * (plan.services + plan.investment) + (law?.cost ?? 0);
  const treasury = country.treasury + revenue - spending;
  const councilReserve = round === undefined ? 0 : getCrisis(round).cost;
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
    room, phase: "lobby", round: 0, deadline: null, hostId: null, countries: [],
    winnerIds: [], headlines: [], lastRound: null, offers: [], accordIds: [], plans: {}, votes: {}, nextOffer: 1
  };
}

export function viewPresidentRoom(state: PresidentState, viewerId: string): PresidentSnapshot {
  const { plans, votes, nextOffer: _nextOffer, ...shared } = state;
  return {
    ...shared,
    offers: shared.offers.filter(offer => offer.from === viewerId || offer.to === viewerId),
    lockedIds: Object.keys(plans),
    myPlan: hasOwn(plans, viewerId) ? plans[viewerId] ?? null : null,
    myVote: hasOwn(votes, viewerId) ? votes[viewerId] ?? null : null
  };
}

function addHeadline(state: PresidentState, headline: string): PresidentState {
  return { ...state, headlines: [...state.headlines, headline].slice(-24) };
}

function defaultBudget(country: Country, round: number): Plan {
  const investment = [2, 1, 0].find(level => estimateBudget(country, { ...DEFAULT_PLAN, investment: level }, round).affordable);
  return investment === undefined ? { ...DEFAULT_PLAN, services: 1, investment: 0 } : { ...DEFAULT_PLAN, investment };
}

function resolveRound(state: PresidentState, now: number): PresidentState {
  const crisis = getCrisis(state.round);
  const yes = Object.values(state.votes).filter(vote => vote === true).length;
  const no = Object.values(state.votes).filter(vote => vote === false).length;
  const passed = yes > state.countries.length / 2;
  const levy = passed ? crisis.cost : 0;
  const relief = passed ? crisis.relief : {};
  const resolved = state.countries.map(country => {
    const plan = (hasOwn(state.plans, country.id) && state.plans[country.id]) || defaultBudget(country, state.round);
    const budget = estimateBudget(country, plan, state.round);
    const rawFood = country.food + budget.foodDelta + (crisis.impact.food ?? 0) + (relief.food ?? 0);
    const shortage = Math.min(12, 3 * Math.max(0, -rawFood));
    return {
      ...country,
      treasury: budget.treasury - levy,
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
    countries: resolved, lastRound, votes: {}, plans: {}, offers: [], accordIds: [], winnerIds: winners.map(country => country.id)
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
  return !plan || estimateBudget(updated, plan, state.round).affordable;
}

function onOffer(state: PresidentState, actor: Country, command: Extract<PlayerCommand, { type: "offer" }>): Result {
  const to = state.countries.find(country => country.id === command.to && country.id !== actor.id);
  if (!to) return reject(state, "Choose another president.");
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
  if (state.phase !== "lobby" || state.countries.length >= countries.length) return reject(state, "This room is no longer accepting players.");
  if (typeof rawName !== "string") return reject(state, "Enter a name with 1–24 characters.");
  const name = rawName.trim().replace(/\s+/g, " ");
  if (!name || name.length > 24) return reject(state, "Enter a name with 1–24 characters.");
  if (state.countries.some(country => country.name.toLowerCase() === name.toLowerCase())) return reject(state, "That name is already in this room.");
  const country = { ...countries[state.countries.length], id, name, approval: 55, economy: 50, laws: [], accords: 0 };
  return { state: { ...state, hostId: state.hostId ?? id, countries: [...state.countries, country] } };
}

function onCommand(state: PresidentState, actor: Country, command: PlayerCommand, now: number): Result {
  if (typeof command !== "object" || command === null) return reject(state, "Unknown action.");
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
      if (!estimateBudget(actor, plan, state.round).affordable) return reject(state, "Keep enough credits for this budget and the possible council contribution.");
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
