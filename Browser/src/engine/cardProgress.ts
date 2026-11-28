import type { GameCard } from "./board";
import type { CardDeck, GameState } from "./types";

export interface CardProgress {
  seen: (number | string)[];
  lastCharge?: string;
}

function chargeKey(card: GameCard) {
  const effect = card.effect;
  switch (effect.kind) {
    case "money": return effect.amount < 0 ? `bank:${-effect.amount}` : undefined;
    case "repairs": return `repairs:${effect.house}:${effect.hotel}`;
    case "payEach": return `players:${effect.amount}`;
    case "nearestRailroad":
    case "nearestUtility": return effect.kind;
  }
}

const cardKey = (card: GameCard, index: number) => chargeKey(card) ?? index;

function progressAfter(progress: CardProgress, card: GameCard, index: number): CardProgress {
  const key = cardKey(card,index);
  return {
    seen: progress.seen.includes(key) ? [key] : [...progress.seen, key],
    lastCharge: chargeKey(card) ?? progress.lastCharge
  };
}

function progressFor(state: GameState, playerId: string, deck: CardDeck, cards: readonly GameCard[]): CardProgress {
  const saved = state.cardProgress?.[playerId]?.[deck];
  if (saved) return saved;
  // Rooms saved before card progress was added can recover recent draws from their journal.
  let progress: CardProgress = { seen: [] };
  for (const event of [...state.eventLog].reverse()) {
    if (event.kind !== "card" || event.playerId !== playerId || event.deck !== deck || event.cardIndex === undefined) continue;
    const card = cards[event.cardIndex];
    if (card) progress = progressAfter(progress, card, event.cardIndex);
  }
  return progress;
}

export function cardChoices(state: GameState, playerId: string, deck: CardDeck, cards: readonly GameCard[], available: readonly number[]) {
  const progress = progressFor(state, playerId, deck, cards);
  const valid = available.filter(index => cards[index]);
  const unseen = valid.filter(index => !progress.seen.includes(cardKey(cards[index]!,index)));
  const candidates = unseen.length ? unseen : valid;
  const last = progress.seen.at(-1);
  const varied = candidates.filter(index => {
    const key = cardKey(cards[index]!,index);
    return key !== last && key !== progress.lastCharge;
  });
  return varied.length ? varied : candidates;
}

export function rememberCard(state: GameState, playerId: string, deck: CardDeck, cards: readonly GameCard[], index: number): NonNullable<GameState["cardProgress"]> {
  return {
    ...state.cardProgress,
    [playerId]: {
      ...state.cardProgress?.[playerId],
      [deck]: progressAfter(progressFor(state, playerId, deck, cards), cards[index]!, index)
    }
  };
}
