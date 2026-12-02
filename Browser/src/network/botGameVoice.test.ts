import { describe, expect, it } from "vitest";
import { botGameReply } from "../../party/botGameVoice";
import { RoomTableStory } from "../../party/tableStory";
import { createInitialState, reduceGame } from "../engine/reducer";
import type { GameAction } from "../engine/types";

function tableWithThreeBots() {
  let state = createInitialState("VOIC");
  state = reduceGame(state, { type: "JOIN", player: { id: "host", name: "Human", color: "red" } });
  state = reduceGame(state, { type: "ADD_BOT", playerId: "host" });
  state = reduceGame(state, { type: "ADD_BOT", playerId: "host" });
  state = reduceGame(state, { type: "ADD_BOT", playerId: "host" });
  return state;
}

describe("game events as voice chat", () => {
  it("only comments once a bot has actually been sent to jail", () => {
    const withBot = tableWithThreeBots();
    const action: GameAction = { type: "ROLL", playerId: "ai-1", dice: [2, 2] };
    expect(botGameReply(withBot, withBot, action)).toBeUndefined();
    const jailed = { ...withBot, players: withBot.players.map(player => player.id === "ai-1" ? { ...player, inJail: true } : player) };
    expect(botGameReply(withBot, jailed, action)?.entry).toMatchObject({
      botId: "ai-1", tone: "disappointed", question: "", commentHi: "अरे यार, अच्छा-ख़ासा प्लान था मेरा।", eventKind: "jail"
    });
    expect(botGameReply(jailed, jailed, action)).toBeUndefined();
    expect(botGameReply(withBot, { ...jailed, notice: "Illegal move" }, action)).toBeUndefined();
  });

  it("gives Mira, Arjun, and Tara distinct counteroffer remarks targeted at the human trader", () => {
    const base = tableWithThreeBots();
    const replies = ["ai-1", "ai-2", "ai-3"].map(botId => {
      const prev = {
        ...base,
        phase: "awaitingTradeResponse" as const,
        pendingTrade: {
          id: "t1", fromPlayerId: "host", toPlayerId: botId,
          offeredCash: 150, requestedCash: 0, offeredPropertyIds: [], requestedPropertyIds: [39],
          resumePhase: "awaitingEndTurn" as const,
        },
      };
      const next = {
        ...prev,
        pendingTrade: {
          id: "t2", fromPlayerId: botId, toPlayerId: "host",
          offeredCash: 0, requestedCash: 320, offeredPropertyIds: [39], requestedPropertyIds: [],
          resumePhase: "awaitingEndTurn" as const,
        },
      };
      const action: GameAction = {
        type: "TRADE_COUNTER", playerId: botId, previousOfferId: "t1", offerId: "t2",
        offeredCash: 0, requestedCash: 320, offeredPropertyIds: [39], requestedPropertyIds: [],
      };
      return botGameReply(prev, next, action);
    });

    expect(replies.every(r => r?.priority && r.entry.targetPlayerId === "host" && r.entry.eventKind === "trade")).toBe(true);
    const english = new Set(replies.map(r => r?.entry.reply));
    const hindi = new Set(replies.map(r => r?.entry.commentHi));
    expect(english.size).toBe(3);
    expect(hindi.size).toBe(3);
  });

  it("reacts when a bot wins an auction via opponent pass or rolls high doubles", () => {
    const base = tableWithThreeBots();
    const auctionPrev = {
      ...base,
      phase: "awaitingAuction" as const,
      auction: {
        kind: "property" as const, propertyId: 39, currentBid: 420, highestBidderId: "ai-3",
        landingPlayerId: "host", eligiblePlayerIds: ["host", "ai-3"], passedPlayerIds: [],
      },
    };
    const auctionNext = {
      ...base,
      phase: "awaitingEndTurn" as const,
      nextEventId: base.nextEventId + 1,
      properties: { ...base.properties, 39: { ...base.properties[39]!, ownerId: "ai-3" } },
    };
    const won = botGameReply(auctionPrev, auctionNext, { type: "AUCTION_BID", playerId: "host", pass: true });
    expect(won?.entry).toMatchObject({ botId: "ai-3", eventKind: "auction", tone: "excited" });

    const lucky = botGameReply(base, { ...base, nextEventId: base.nextEventId + 1 }, { type: "ROLL", playerId: "ai-2", dice: [6, 6] });
    expect(lucky?.entry).toMatchObject({ botId: "ai-2", eventKind: "roll", tone: "deadpan" });
  });

  it("reacts to Tara losing an auction by ₹10, Arjun eating crow on rent, Mira relieved on a trade, and locked botLanguage", () => {
    const base = tableWithThreeBots();
    const story = new RoomTableStory();

    // 1. Tara bids ₹240, human wins at ₹250 -> Tara reacts specifically to losing by ₹10!
    const bid1Prev = {
      ...base,
      phase: "awaitingAuction" as const,
      auction: { kind: "property" as const, propertyId: 23, currentBid: 200, highestBidderId: "host", landingPlayerId: "host", eligiblePlayerIds: ["host", "ai-3"], passedPlayerIds: [] },
    };
    const bidTaraState = { ...bid1Prev, auction: { ...bid1Prev.auction, currentBid: 240, highestBidderId: "ai-3" } };
    story.recordAction(bid1Prev, bidTaraState, { type: "AUCTION_BID", playerId: "ai-3", amount: 240 });
    const bidHostState = { ...bidTaraState, auction: { ...bidTaraState.auction, currentBid: 250, highestBidderId: "host" } };
    story.recordAction(bidTaraState, bidHostState, { type: "AUCTION_BID", playerId: "host", amount: 250 });
    const auctionEnded = {
      ...base,
      phase: "awaitingEndTurn" as const,
      nextEventId: base.nextEventId + 2,
      properties: { ...base.properties, 23: { ...base.properties[23]!, ownerId: "host" } },
    };
    const { auctionClosed } = story.recordAction(bidHostState, auctionEnded, { type: "AUCTION_BID", playerId: "ai-3", pass: true });
    const closeLoss = botGameReply(bidHostState, auctionEnded, { type: "AUCTION_BID", playerId: "ai-3", pass: true }, { story, auctionClosed });
    expect(closeLoss?.priority).toBe(true);
    expect(closeLoss?.entry.botId).toBe("ai-3");
    expect(closeLoss?.entry.tone).toBe("frustrated");
    expect(closeLoss?.entry.reply).toContain("₹10");

    // 2. Arjun roasts the host's strategy, then lands on host's tile and pays ₹180 rent -> eats crow deadpan!
    story.recordSpokenTurn(base, "host", "ai-2", "Arjun what do you think of my move?", "That strategy is terrible and reckless.");
    const beforeRent = {
      ...base,
      players: base.players.map(p => p.id === "ai-2" ? { ...p, position: 39, cash: 1000 } : p.id === "host" ? { ...p, cash: 1000 } : p),
    };
    const afterRent = {
      ...beforeRent,
      nextEventId: base.nextEventId + 3,
      eventLog: [...beforeRent.eventLog, { id: beforeRent.nextEventId, kind: "money" as const, text: "Rent paid", playerId: "ai-2", recipientId: "host", position: 39, rentPaid: 180 }],
      players: beforeRent.players.map(p => p.id === "ai-2" ? { ...p, cash: 820 } : p.id === "host" ? { ...p, cash: 1180 } : p),
    };
    const ateCrow = botGameReply(beforeRent, afterRent, { type: "CLAIM_RENT", playerId: "host", claimId: 1 }, { story });
    expect(ateCrow?.priority).toBe(true);
    expect(ateCrow?.entry.botId).toBe("ai-2");
    expect(ateCrow?.entry.tone).toBe("deadpan");
    expect(ateCrow?.entry.reply).toContain("₹180");
    const cardPayment = { ...afterRent, eventLog: beforeRent.eventLog };
    expect(botGameReply(beforeRent, cardPayment, { type: "MOVE_RESULT", playerId: "ai-2" }, { story })).toBeUndefined();

    // 3. Mira accepts a deal with relieved warmth, and locked hi-IN botLanguage enforces Hindi reply!
    const tradePrev = {
      ...base,
      botLanguage: "hi-IN" as const,
      phase: "awaitingTradeResponse" as const,
      pendingTrade: { id: "tr1", fromPlayerId: "host", toPlayerId: "ai-1", offeredCash: 250, requestedCash: 0, offeredPropertyIds: [], requestedPropertyIds: [3], resumePhase: "awaitingEndTurn" as const },
    };
    const tradeNext = { ...tradePrev, phase: "awaitingEndTurn" as const, pendingTrade: undefined };
    const miraAccept = botGameReply(tradePrev, tradeNext, { type: "TRADE_ACCEPT", playerId: "ai-1", offerId: "tr1" }, { story });
    expect(miraAccept?.entry.tone).toBe("relieved");
    expect(miraAccept?.entry.language).toBe("hi-IN");
    expect(miraAccept?.entry.reply).toMatch(/[\u0900-\u097F]/);
  });
});
