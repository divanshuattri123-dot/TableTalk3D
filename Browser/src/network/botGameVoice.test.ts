import { describe, expect, it } from "vitest";
import { botGameReply } from "../../party/botGameVoice";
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
    expect(won?.entry).toMatchObject({ botId: "ai-3", eventKind: "auction", tone: "playful" });

    const lucky = botGameReply(base, { ...base, nextEventId: base.nextEventId + 1 }, { type: "ROLL", playerId: "ai-2", dice: [6, 6] });
    expect(lucky?.entry).toMatchObject({ botId: "ai-2", eventKind: "roll", tone: "playful" });
  });
});
