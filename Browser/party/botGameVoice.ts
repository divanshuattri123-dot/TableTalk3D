import type { GameAction, GameState } from "../src/engine/types";
import type { BotChatEntry, BotChatTone } from "../src/network/protocol";

type Line = readonly [english: string, hindi: string, tone: BotChatTone];

const JAIL_LINES: Record<string, Line> = {
  "ai-1": ["Well, there goes my nice little plan.", "अरे यार, अच्छा-ख़ासा प्लान था मेरा।", "disappointed"],
  "ai-2": ["Great. The bank finally gave me a room I didn't bid for.", "वाह। बैंक ने ऐसी जगह दी जिसके लिए मैंने बोली भी नहीं लगाई।", "playful"],
  "ai-3": ["Jail? I asked for a plot twist, not a cell.", "जेल? चाल बदलनी थी, ठिकाना नहीं!", "surprised"],
};

export function botGameReply(previous: GameState, state: GameState, action: GameAction) {
  if (state.notice) return;
  const trade = previous.pendingTrade;
  if (trade && (action.type === "TRADE_ACCEPT" || action.type === "TRADE_COUNTER" || action.type === "TRADE_DECLINE")
    && trade.toPlayerId === action.playerId && previous.players.some(player => player.id === action.playerId && player.bot)
    && previous.players.some(player => player.id === trade.fromPlayerId && !player.bot)) {
    if (action.type === "TRADE_COUNTER" ? state.pendingTrade?.id !== action.offerId : state.pendingTrade !== undefined) return;
    const lines: Line = action.type === "TRADE_ACCEPT" ? ["You've got a deal. Good doing business with you.", "चलो, सौदा पक्का। मज़ा आया!", "pleased"]
      : action.type === "TRADE_COUNTER" ? ["Meet me halfway. Have a look at my counteroffer.", "अरे, थोड़ा बीच का रास्ता निकालो। मेरा नया ऑफ़र देखो।", "firm"]
      : ["Nice try. I'm holding on to that one for now.", "अच्छी कोशिश थी, पर ये वाला सौदा नहीं बनेगा।", "firm"];
    return { priority: true, entry: makeLine(action.playerId, `trade-voice:${trade.id}:${action.type}`, lines) };
  }

  if (action.type === "AUCTION_BID" && previous.auction && !state.auction) {
    const id = previous.auction.propertyId;
    const owner = state.properties[id]?.ownerId;
    if (owner && previous.properties[id]?.ownerId !== owner && state.players.some(player => player.id === owner && player.bot)) {
      return { priority: false, entry: makeLine(owner, `auction-voice:${state.nextEventId}`,
        ["I'll take it. That was closer than I wanted.", "मिल गई! बोली ज़रा ज़्यादा ही करीब पहुँच गई थी।", "pleased"]) };
    }
  }

  const jailed = state.players.find(player => player.bot && player.inJail &&
    previous.players.some(before => before.id === player.id && !before.inJail));
  if (jailed) {
    return { priority: false, entry: makeLine(jailed.id, `jail-voice:${state.nextEventId}`,
      JAIL_LINES[jailed.id] ?? ["Of all the stops on this board, I get the one with bars.", "इतनी जगहें थीं, मेरी किस्मत को जेल ही मिली।", "disappointed"]) };
  }

  if (state.winnerId && !previous.winnerId && state.players.some(player => player.id === state.winnerId && player.bot)) {
    return { priority: true, entry: makeLine(state.winnerId, `winner-voice:${state.nextEventId}`,
      ["That was close. Same table next time?", "मज़ा आया। अगली बार फिर इसी टेबल पर?", "pleased"]) };
  }
}

function makeLine(botId: string, requestId: string, [reply, commentHi, tone]: Line): BotChatEntry {
  return { requestId, botId, playerId: botId, reply, commentHi, tone, question: "" };
}
