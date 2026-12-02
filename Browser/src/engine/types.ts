import type { CardProgress } from "./cardProgress";
import type { CityId } from './cities';
import type {WorldId} from './worlds';
import type { CityAction, CityDesk } from './mayor';
import type { GangsterAction, GangsterState } from './gangster';
export type Dice = readonly [number, number];

export type ColorGroup =
  | "brown"
  | "lightBlue"
  | "pink"
  | "orange"
  | "red"
  | "yellow"
  | "green"
  | "darkBlue"
  | "coral" | "teal" | "violet" | "lime"
  | "copper" | "sky" | "rose" | "mint"
  | "indigo" | "amber" | "lavender" | "turquoise";

export type BoardSize = 40 | 48 | 56 | 64;
export type GameMode = "expanding" | "classic" | "mayor";
export interface SetupRoll { playerId: string; dice: Dice }

export type ImprovementLevel = 0 | 1 | 2 | 3 | 4 | 5;
export type CardDeck = "chance" | "community";
export type Phase =
  | "lobby"
  | "awaitingRoll"
  | "awaitingMove"
  | "awaitingBuy"
  | "awaitingJailPayment"
  | "awaitingUtilityRoll"
  | "awaitingMortgageDecision"
  | "awaitingDebt"
  | "awaitingAuction"
  | "awaitingTradeResponse"
  | "awaitingEndTurn"
  | "gameOver";

export interface BaseTile {
  position: number;
  name: string;
  boardLabel?: string;
  region?: string;
  detail?: string;
}

export interface StreetTile extends BaseTile {
  kind: "property";
  group: ColorGroup;
  price: number;
  mortgageValue: number;
  houseCost: number;
  rent: readonly [number, number, number, number, number, number];
}

export interface RailroadTile extends BaseTile {
  kind: "railroad";
  price: number;
  mortgageValue: number;
}

export interface UtilityTile extends BaseTile {
  kind: "utility";
  price: number;
  mortgageValue: number;
}

export interface TaxTile extends BaseTile {
  kind: "tax";
  amount: number;
}

export interface CardTile extends BaseTile {
  kind: CardDeck;
}

export interface SpecialTile extends BaseTile {
  kind: "go" | "jail" | "freeParking" | "goToJail";
}

export type PurchasableTile = StreetTile | RailroadTile | UtilityTile;
export type Tile = PurchasableTile | TaxTile | CardTile | SpecialTile;

export interface PlayerInput {
  id: string;
  name: string;
  color: string;
  tokenId?: string;
  diceId?: string;
}

export interface Player extends PlayerInput {
  bot?: true;
  botLevel?: "pro";
  botTradeOffered?: boolean;
  botTradeRebuff?: { partnerId: string; eventId: number };
  cash: number;
  cashHidden?: true;
  position: number;
  inJail: boolean;
  jailTurns: number;
  gangsterJail?: true;
  getOutOfJailCards: number;
  jailCardDecks?: CardDeck[];
  bankrupt: boolean;
}

export interface PropertyState {
  buildingCosts?: number[];
  ownerId?: string;
  houses: ImprovementLevel;
  mortgaged: boolean;
}

export interface PendingRoll {
  id?: number;
  playerId: string;
  dice: Dice;
  total: number;
  doubles: boolean;
  grantsExtraRoll: boolean;
}

export interface PendingPurchase {
  playerId: string;
  propertyId: number;
}

export interface AuctionState {
  id?: number;
  cityBacking?: { limit: number; playerIds: string[] };
  seizedFromId?: string;
  kind?: "property" | "house" | "hotel";
  buildTargets?: Record<string, number[]>;
  winningTarget?: number;
  propertyId: number;
  landingPlayerId: string;
  currentBid: number;
  highestBidderId?: string;
  eligiblePlayerIds: string[];
  passedPlayerIds: string[];
}

export type BotTradeNote = "set-premium" | "swap" | "cash-reserve" | "concession" | "purchase";

export interface TradeOffer {
  counterOfId?: string;
  counterRound?: number;
  botNote?: BotTradeNote;
  id: string;
  fromPlayerId: string;
  toPlayerId: string;
  offeredCash: number;
  offeredPropertyIds: number[];
  requestedCash: number;
  requestedPropertyIds: number[];
  offeredJailCards?: CardDeck[];
  requestedJailCards?: CardDeck[];
  resumePhase: Exclude<Phase, "lobby" | "gameOver" | "awaitingTradeResponse">;
}

export interface Debt { playerId: string; creditorId: string | "bank"; reason: string; amount?: number; city?: true; rent?: true }
export type DebtResumePhase = Exclude<Phase, "lobby" | "gameOver" | "awaitingDebt" | "awaitingTradeResponse">;

export interface CardDraw {
  deck: CardDeck;
  index: number;
}

export interface CardReveal {
  deck: CardDeck;
  index: number;
  text: string;
  playerId: string;
}

export interface GameEvent {
  id: number;
  kind: "info" | "error" | "money" | "card" | "turn" | "civic";
  civic?: "office" | "raid" | "policy" | "wheel" | "investigation" | "express" | "auction" | "contract";
  privateTo?: string;
  text: string;
  playerId?: string;
  position?: number;
  deck?: CardDeck;
  cardIndex?: number;
  amount?: number;
  recipientId?: string;
  rentPaid?: number;
  directMove?: true;
}

export interface GameState {
  mayor?: CityDesk;
  mayorOffice?: true;
  mayorClassic?: true;
  gangsterEnabled?: true;
  financeEnabled?: true;
  world?: WorldId;
  city?: CityId;
  rulesEdition?: 'hasbro-2025';
  rentClaim?: { id: number; ownerId: string; payerId: string; propertyId: number; amount: number };
  mode?: GameMode;
  decks?: Record<CardDeck, number[]>;
  cardProgress?: Record<string, Partial<Record<CardDeck, CardProgress>>>;
  setupRolls?: SetupRoll[][];
  pendingUtility?: { playerId: string; propertyId: number; ownerId?: string; multiplier: number };
  lastUtilityRoll?: { playerId: string; dice: Dice; eventId: number };
  mortgageTransfers?: { playerId: string; propertyIds: number[] }[];
  mortgageResumePhase?: DebtResumePhase;
  auctionResumePhase?: DebtResumePhase;
  suspendedAuction?: AuctionState;
  suspendedAuctionResumePhase?: DebtResumePhase;
  roomCode: string;
  boardSize: BoardSize;
  botLanguage?: "auto" | "en-IN" | "hi-IN";
  phase: Phase;
  gangster?: GangsterState;
  players: Player[];
  activePlayerId?: string;
  properties: Record<number, PropertyState>;
  bankHouses: number;
  bankHotels: number;
  consecutiveDoubles: number;
  pendingRoll?: PendingRoll;
  rollSequence?: number;
  pendingPurchase?: PendingPurchase;
  auction?: AuctionState;
  bankAuctionQueue?: number[];
  bankAuctionResumePhase?: DebtResumePhase;
  pendingTrade?: TradeOffer;
  debts?: Debt[];
  debtResumePhase?: DebtResumePhase;
  card?: CardReveal;
  lastRoll?: PendingRoll;
  eventLog: GameEvent[];
  nextEventId: number;
  notice?: string;
  winnerId?: string;
}

export type PayKind = "jailFine" | "jailCard";

export type GameAction =
  | CityAction
  | GangsterAction
  | {type:'ADD_BOT';playerId:string;level?:'pro'}
  | {type:'REMOVE_BOT';playerId:string;botId:string}
  | {type:'SET_BOT_LANGUAGE';playerId:string;language:'auto'|'en-IN'|'hi-IN'}
  | {type:'SET_WORLD';playerId:string;world:WorldId}
  | { type:'SET_CITY'; playerId:string; city:CityId }
  | { type: "JOIN"; player: PlayerInput }
  | { type: "SET_MODE"; playerId: string; mode: GameMode; rulesEdition?: 'hasbro-2025'; mayorOffice?: true; mayorClassic?: true; gangsterEnabled?: true; financeEnabled?: true }
  | { type: "CLAIM_RENT"; playerId: string; claimId: number }
  | { type: "SET_APPEARANCE"; playerId: string; tokenId?: string; diceId?: string; color?: string }
  | { type: "START"; playerId: string; firstPlayerId: string; setupRolls?: SetupRoll[][]; deckOrder?: Record<CardDeck, number[]> }
  | { type: "ROLL"; playerId: string; dice: Dice }
  | { type: "MOVE_RESULT"; playerId: string; rollId?: number; cardDraws?: CardDraw[]; cardEntropy?: number[] }
  | { type: "BUY"; playerId: string; propertyId: number; quotedPrice?: number }
  | { type: "DECLINE_BUY"; playerId: string }
  | {
      type: "BUILD";
      playerId: string;
      propertyId: number;
      operation: "build" | "sell" | "sellGroup";
      quotedPrice?: number;
    }
  | { type: "MORTGAGE"; playerId: string; propertyId: number; mortgage: boolean }
  | { type: "PAY"; playerId: string; kind: PayKind; deck?: CardDeck }
  | { type: "RESOLVE_MORTGAGES"; playerId: string; redeemPropertyIds: number[] }
  | { type: "END_TURN"; playerId: string }
  | { type: "BANKRUPT"; playerId: string }
  | { type: "AUCTION_BID"; playerId: string; auctionId?: number; amount?: number; pass?: boolean; propertyId?: number }
  | {
      type: "TRADE_OFFER";
      playerId: string;
      offerId: string;
      toPlayerId: string;
      offeredCash: number;
      offeredPropertyIds: number[];
      requestedCash: number;
      requestedPropertyIds: number[];
      offeredJailCards?: CardDeck[];
      requestedJailCards?: CardDeck[];
      botNote?: BotTradeNote;
    }
  | { type: "TRADE_ACCEPT"; playerId: string; offerId: string }
  | { type: "TRADE_COUNTER"; playerId: string; previousOfferId: string; offerId: string; offeredCash: number; requestedCash: number; offeredPropertyIds: number[]; requestedPropertyIds: number[]; offeredJailCards?: CardDeck[]; requestedJailCards?: CardDeck[]; botNote?: BotTradeNote }
  | { type: "TRADE_DECLINE"; playerId: string; offerId: string };
