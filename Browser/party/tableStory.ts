import { getTile } from "../src/engine/board";
import { botCharacter } from "../src/engine/botCharacters";
import { BOT_CHAT_CONTEXT_TURNS } from "../src/network/protocol";
import type { BotChatTurn } from "../src/network/protocol";
import type { GameAction, GameState } from "../src/engine/types";

export interface AuctionCloseSummary {
  deedName: string;
  propertyId: number;
  winnerId: string;
  winningBid: number;
  runnerUpId?: string;
  runnerUpBid?: number;
  margin?: number;
}

export interface OfferRecord {
  speakerLabel: string;
  botId: string;
  amount: number;
  deedName?: string;
  at: number;
}

export interface TrashTalkRecord {
  botId: string;
  aboutPlayerId?: string;
  deedName?: string;
  summary: string;
  at: number;
}

export interface TableStorySnapshot {
  recentBeats: string[];
  offerHistory: string[];
  botClaims: string[];
  closeAuction?: AuctionCloseSummary;
}

const MAX_BEATS = 12;
const MAX_OFFERS = 8;
const MAX_CLAIMS = 8;
const USED_LINE_LIMIT = 40;

const ROAST_CUE = /\b(?:terrible|awful|reckless|overpaid|bad deal|bold|gamble|bluff|charity|donation|trap|risky|never work|waste)\b|बेकार|पोस्टमार्टम|घाटे|गलत चाल|इतना ज़्यादा|मज़ाक|ख़तरनाक/i;

function safePlayerLabel(state: GameState, playerId: string): string {
  const player = state.players.find(p => p.id === playerId);
  if (!player) return "a player";
  if (player.bot) return botCharacter(player.id).name;
  const idx = state.players.findIndex(p => p.id === playerId);
  return idx >= 0 ? `Player ${idx + 1}` : "a player";
}

function extractRupeeNumber(text: string): number | undefined {
  const m = /(?:₹\s*|rs\.?\s*|rupees?\s*)?([1-9]\d{1,3})\b/i.exec(text);
  if (m) return Number(m[1]);
  if (/ढाई\s*सौ/.test(text)) return 250;
  if (/साढ़े\s*तीन\s*सौ/.test(text)) return 350;
  if (/दो\s*सौ/.test(text)) return 200;
  if (/तीन\s*सौ/.test(text)) return 300;
  if (/चार\s*सौ/.test(text)) return 400;
  if (/पाँच\s*सौ|पांच\s*सौ/.test(text)) return 500;
  return undefined;
}

export function settledRentEvents(before: GameState, after: GameState) {
  return after.eventLog.flatMap(event => {
    const { playerId, recipientId, rentPaid, position } = event;
    if (event.id < before.nextEventId || event.privateTo || !playerId || !recipientId ||
        rentPaid === undefined || rentPaid <= 0 || position === undefined) return [];
    return [{ payerId: playerId, receiverId: recipientId, amount: rentPaid, position }];
  });
}

export class RoomTableStory {
  private auctionBids = new Map<string, number>();
  private activeAuctionPropertyId?: number;
  private beats: string[] = [];
  private offers: OfferRecord[] = [];
  private claims: TrashTalkRecord[] = [];
  private usedLines: string[] = [];
  private dialogue: { botId: string; playerId: string; question: string; reply: string }[] = [];

  recordAction(previous: GameState, state: GameState, action: GameAction): { auctionClosed?: AuctionCloseSummary } {
    if (state.notice) return {};

    // Track every bidder's highest bid during an open auction so we know exact runner-up & ₹ margin when it closes!
    if (state.auction) {
      if (this.activeAuctionPropertyId !== state.auction.propertyId) {
        this.auctionBids.clear();
        this.activeAuctionPropertyId = state.auction.propertyId;
      }
      if (action.type === "AUCTION_BID" && !action.pass && state.auction.highestBidderId) {
        this.auctionBids.set(state.auction.highestBidderId, state.auction.currentBid);
      }
    }

    let auctionClosed: AuctionCloseSummary | undefined;
    if (previous.auction && !state.auction) {
      const propId = previous.auction.propertyId;
      const deedName = getTile(propId, state.boardSize, state.city).name;
      const winnerId = state.properties[propId]?.ownerId;
      if (winnerId && previous.properties[propId]?.ownerId !== winnerId) {
        const finalBid = action.type === "AUCTION_BID" && !action.pass && action.playerId === winnerId ? action.amount ?? 0 : 0;
        const winningBid = Math.max(previous.auction.currentBid, this.auctionBids.get(winnerId) ?? 0, finalBid);
        let runnerUpId: string | undefined;
        let runnerUpBid = 0;
        for (const [bidderId, bid] of this.auctionBids) {
          if (bidderId !== winnerId && bid > runnerUpBid) {
            runnerUpId = bidderId;
            runnerUpBid = bid;
          }
        }
        const margin = runnerUpId ? Math.max(0, winningBid - runnerUpBid) : undefined;
        auctionClosed = { deedName, propertyId: propId, winnerId, winningBid, runnerUpId, runnerUpBid: runnerUpId ? runnerUpBid : undefined, margin };
        const winLabel = safePlayerLabel(state, winnerId);
        const runLabel = runnerUpId ? safePlayerLabel(state, runnerUpId) : undefined;
        this.pushBeat(
          runLabel && margin !== undefined
            ? `${winLabel} won ${deedName} at ₹${winningBid}, beating ${runLabel} by ₹${margin}.`
            : `${winLabel} won ${deedName} at auction for ₹${winningBid}.`
        );
      }
      this.auctionBids.clear();
      this.activeAuctionPropertyId = undefined;
    }

    // Track board trade offers & outcomes.
    if (action.type === "TRADE_OFFER" && state.pendingTrade) {
      const cash = Math.max(action.offeredCash, action.requestedCash);
      const deedId = action.requestedPropertyIds[0] ?? action.offeredPropertyIds[0];
      const deedName = deedId !== undefined ? getTile(deedId, state.boardSize, state.city).name : undefined;
      if (cash > 0) {
        this.recordOffer(safePlayerLabel(state, action.playerId), action.toPlayerId, cash, deedName);
      }
    } else if (previous.pendingTrade && action.type === "TRADE_ACCEPT" && !state.pendingTrade) {
      const from = safePlayerLabel(state, previous.pendingTrade.fromPlayerId);
      const to = safePlayerLabel(state, previous.pendingTrade.toPlayerId);
      this.pushBeat(`${to} accepted ${from}'s trade deal.`);
    }

    for (const rent of settledRentEvents(previous, state)) {
      if (rent.amount < 100) continue;
      const tileName = getTile(rent.position, state.boardSize, state.city).name;
      this.pushBeat(`${safePlayerLabel(state, rent.payerId)} paid ₹${rent.amount} in rent at ${tileName}.`);
    }

    return { auctionClosed };
  }

  recordSpokenTurn(state: GameState, playerId: string, botId: string, question: string, reply: string) {
    this.dialogue.push({ botId, playerId, question, reply });
    if (this.dialogue.length > 36) this.dialogue.shift();
    const label = safePlayerLabel(state, playerId);
    const makesOffer = /\b(?:i offer|i can offer|i can pay|i will pay|i would pay|i can give|i'?ll (?:pay|offer|give)|make it|my bid|final offer|for that i can do)\b|ऑफ़र|ऑफर|मैं.*(?:दूँ|दूंगा|दूँगा|दे सकता|दे सकती)|मेरी बोली/u.test(question.toLowerCase());
    const amount = makesOffer ? extractRupeeNumber(question) : undefined;
    if (amount && amount >= 10) {
      this.recordOffer(label, botId, amount);
    }
    if (ROAST_CUE.test(reply)) {
      this.claims.push({
        botId,
        aboutPlayerId: playerId,
        summary: reply.slice(0, 120),
        at: Date.now(),
      });
      if (this.claims.length > MAX_CLAIMS) this.claims.shift();
    }
  }

  dialogueForBot(state: GameState, botId: string, currentPlayerId: string): BotChatTurn[] {
    return this.dialogue.filter(turn => turn.botId === botId).slice(-BOT_CHAT_CONTEXT_TURNS).map(turn => ({
      question: turn.question,
      reply: turn.reply,
      speaker: turn.playerId === currentPlayerId ? "you" : "another",
      speakerLabel: safePlayerLabel(state, turn.playerId),
    }));
  }

  hasAteCrowClaim(botId: string, winnerOrOwnerId: string): TrashTalkRecord | undefined {
    for (let i = this.claims.length - 1; i >= 0; i -= 1) {
      const claim = this.claims[i]!;
      if (claim.botId === botId && (!claim.aboutPlayerId || claim.aboutPlayerId === winnerOrOwnerId)) {
        return claim;
      }
    }
    return undefined;
  }

  pickFreshIndex(key: string, count: number): number {
    if (count <= 1) return 0;
    for (let i = 0; i < count; i += 1) {
      const id = `${key}:${i}`;
      if (!this.usedLines.includes(id)) {
        this.markUsed(id);
        return i;
      }
    }
    // All variants used once; rotate oldest out cleanly.
    const next = this.usedLines.length % count;
    this.markUsed(`${key}:${next}`);
    return next;
  }

  snapshotForBot(botId: string): TableStorySnapshot {
    const botOffers = this.offers.filter(o => o.botId === botId).slice(-5);
    const offerHistory: string[] = [];
    for (let i = 0; i < botOffers.length; i += 1) {
      const cur = botOffers[i]!;
      const prevSame = botOffers.slice(0, i).reverse().find(o => o.speakerLabel === cur.speakerLabel);
      if (prevSame && prevSame.amount !== cur.amount) {
        const direction = cur.amount < prevSame.amount ? "dropped" : "raised";
        offerHistory.push(`${cur.speakerLabel} ${direction} offer from ₹${prevSame.amount} to ₹${cur.amount}${cur.deedName ? ` on ${cur.deedName}` : ""}.`);
      } else {
        offerHistory.push(`${cur.speakerLabel} mentioned/offered ₹${cur.amount}${cur.deedName ? ` for ${cur.deedName}` : ""}.`);
      }
    }
    const botClaims = this.claims
      .filter(c => c.botId === botId)
      .slice(-3)
      .map(c => c.summary);
    return {
      recentBeats: this.beats.slice(-6),
      offerHistory: offerHistory.slice(-4),
      botClaims,
    };
  }

  private recordOffer(speakerLabel: string, botId: string, amount: number, deedName?: string) {
    const prev = this.offers.at(-1);
    if (prev && prev.speakerLabel === speakerLabel && prev.botId === botId && prev.amount === amount) return;
    this.offers.push({ speakerLabel, botId, amount, deedName, at: Date.now() });
    if (this.offers.length > MAX_OFFERS) this.offers.shift();
  }

  private pushBeat(beat: string) {
    if (this.beats.at(-1) === beat) return;
    this.beats.push(beat);
    if (this.beats.length > MAX_BEATS) this.beats.shift();
  }

  private markUsed(id: string) {
    this.usedLines = [...this.usedLines.filter(x => x !== id), id].slice(-USED_LINE_LIMIT);
  }
}
