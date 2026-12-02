import { getTile, isPurchasableTile } from "../src/engine/board";
import type { GameAction, GameState } from "../src/engine/types";
import type { BotChatEntry, BotChatTone } from "../src/network/protocol";

type Line = readonly [english: string, hindi: string, tone: BotChatTone];

const JAIL_LINES: Record<string, Line> = {
  "ai-1": ["Well, there goes my nice little plan.", "अरे यार, अच्छा-ख़ासा प्लान था मेरा।", "disappointed"],
  "ai-2": ["Great. The bank finally gave me a room I didn't bid for.", "वाह। बैंक ने ऐसी जगह दी जिसके लिए मैंने बोली भी नहीं लगाई।", "playful"],
  "ai-3": ["Jail? I asked for a plot twist, not a cell!", "जेल? चाल बदलनी थी, ठिकाना नहीं!", "surprised"],
};

const TRADE_ACCEPT_LINES: Record<string, Line> = {
  "ai-1": ["That feels fair to both of us. You've got a deal.", "सही दाम लगा, सौदा पक्का। अच्छा लगा!", "pleased"],
  "ai-2": ["Numbers check out. Shake on it before I change my mind.", "हिसाब ठीक है। चाल बढ़िया थी, डील पक्की।", "calm"],
  "ai-3": ["Deal! Now watch what I do with this board.", "डन! अब देखना मेरी अगली चाल और किस्मत दोनों।", "pleased"],
};

const TRADE_DECLINE_LINES: Record<string, Line> = {
  "ai-1": ["I like the idea, but that price leaves me too short on rent cover.", "बात अच्छी थी, पर इतने कम दाम में मेरा रिस्क बढ़ जाएगा।", "firm"],
  "ai-2": ["Bold pitch. Unfortunately my calculator just said no.", "बढ़िया कोशिश, पर इस सौदे में दाम थोड़ा हल्का है।", "firm"],
  "ai-3": ["Not a chance! You'll have to sweeten that offer.", "न बाबा ना! इतनी सस्ती बोली पर मैं नहीं मानने वाली।", "firm"],
};

const AUCTION_WIN_LINES: Record<string, Line> = {
  "ai-1": ["Phew, I'll take it. That bidding got warmer than I planned.", "मिल गई! बोली ज़रा ज़्यादा ही गरम हो गई थी।", "pleased"],
  "ai-2": ["Sold. Glad nobody pushed me one rupee higher.", "बिक गई। शुक्र है किसी ने दाम और नहीं बढ़ाया।", "calm"],
  "ai-3": ["Mine! Did you really think I'd let that slip?", "मेरी हुई! बोली में दम था, अब दाम वसूलूँगी।", "playful"],
};

const CHEEKY_BID_LINES: Record<string, Line> = {
  "ai-1": ["Ooh, that's getting steep — let's see who blinks first.", "अरे, बोली तो अच्छी-ख़ासी चढ़ गई, देखते हैं कौन टिकता है।", "surprised"],
  "ai-2": ["Paying above list price now. Very brave, or very bored.", "असली दाम से ऊपर बोली? या तो चाल गहरी है, या किस्मत पर ज़्यादा भरोसा।", "playful"],
  "ai-3": ["Oh, we're playing spicy now? I'm not backing down!", "ओहो, बोली गरमा गई? चलो, मैं भी कम नहीं!", "playful"],
};

const LUCKY_ROLL_LINES: Record<string, Line> = {
  "ai-1": ["Now that is a lovely roll — just what I needed.", "वाह, क्या शानदार चाल आई है—किस्मत साथ दे रही है।", "pleased"],
  "ai-2": ["Doubles again. Don't blame me, talk to the dice.", "फिर से डबल्स। मेरी चाल मत देखो, पासों की किस्मत देखो।", "playful"],
  "ai-3": ["Boom! Did you see those dice fly?", "धमाका! देखा मेरी चाल और किस्मत का कमाल?", "surprised"],
};

const BIG_RENT_LINES: Record<string, Line> = {
  "ai-1": ["Sorry about that rent, neighbour — I did warn you about this street.", "किराया ज़रा भारी पड़ गया, पर ये गली महँगी है यार।", "playful"],
  "ai-2": ["Appreciate the donation. My balance sends its regards.", "अच्छा किराया मिल गया—दाम वसूल हो गया आज।", "playful"],
  "ai-3": ["Cha-ching! Welcome to the pricey side of the board!", "वाह, पूरा दाम वसूल! मेरी गली में स्वागत है!", "pleased"],
};

const WIN_LINES: Record<string, Line> = {
  "ai-1": ["What a lovely game. Same table next round?", "बहुत बढ़िया खेल रहा। अगली बार फिर इसी टेबल पर?", "pleased"],
  "ai-2": ["Board cleared. Tell the bank I'll take my trophy in small bills.", "खेल ख़त्म। किस्मत और चाल दोनों साथ दे गए आज।", "playful"],
  "ai-3": ["Victory! Who wants a rematch right now?", "जीत मेरी! बोलो, रीमैच के लिए कौन तैयार है?", "pleased"],
};

function pickByBot(table: Record<string, Line>, botId: string, fallback: Line): Line {
  return table[botId] ?? fallback;
}

function counterOfferLine(state: GameState, botId: string): Line {
  const counter = state.pendingTrade;
  const deedId = counter?.offeredPropertyIds[0] ?? counter?.requestedPropertyIds[0];
  const deedName = deedId !== undefined ? getTile(deedId, state.boardSize, state.city).name : undefined;
  const cash = counter ? Math.max(counter.offeredCash, counter.requestedCash) : 0;

  if (botId === "ai-1") {
    return [
      deedName
        ? `Meet me halfway on ${deedName} — I've sent a fairer counteroffer.`
        : "Meet me halfway on this one — have a look at my counteroffer.",
      cash > 0
        ? `इतने में बात नहीं बनेगी, ${cash} रुपये के आस-पास मेरा बीच का ऑफ़र देखो।`
        : "अरे, थोड़ा बीच का रास्ता निकालो—मेरा नया ऑफ़र देखो।",
      "firm"
    ];
  }
  if (botId === "ai-2") {
    return [
      cash > 0
        ? `Ambitious price. I countered closer to ₹${cash} so the math actually works.`
        : "Ambitious offer. Here's a counter that respects the board math.",
      "अच्छी चाल थी, पर दाम थोड़ा असली रखो—मेरा काउंटर देखो।",
      "firm"
    ];
  }
  return [
    deedName
      ? `Nice try! If you want ${deedName}, check out my counteroffer.`
      : "Nice try! Raise it a notch — check out my counteroffer.",
    "वाह, इतनी सस्ती बोली? मेरा काउंटर देखो, फिर सौदा पक्का करते हैं!",
    "playful"
  ];
}

export function botGameReply(previous: GameState, state: GameState, action: GameAction) {
  if (state.notice) return;
  const trade = previous.pendingTrade;
  if (trade && (action.type === "TRADE_ACCEPT" || action.type === "TRADE_COUNTER" || action.type === "TRADE_DECLINE")
    && trade.toPlayerId === action.playerId && previous.players.some(player => player.id === action.playerId && player.bot)
    && previous.players.some(player => player.id === trade.fromPlayerId && !player.bot)) {
    if (action.type === "TRADE_COUNTER" ? state.pendingTrade?.id !== action.offerId : state.pendingTrade !== undefined) return;
    const lines: Line = action.type === "TRADE_ACCEPT"
      ? pickByBot(TRADE_ACCEPT_LINES, action.playerId, ["You've got a deal. Good doing business with you.", "चलो, सौदा पक्का। मज़ा आया!", "pleased"])
      : action.type === "TRADE_COUNTER"
        ? counterOfferLine(state, action.playerId)
        : pickByBot(TRADE_DECLINE_LINES, action.playerId, ["Nice try. I'm holding on to that one for now.", "अच्छी कोशिश थी, पर ये वाला सौदा नहीं बनेगा।", "firm"]);
    return {
      priority: true,
      entry: makeLine(action.playerId, `trade-voice:${trade.id}:${action.type}`, lines, trade.fromPlayerId, "trade")
    };
  }

  // Auction won by a bot (either via winning bid or opponent passing).
  if (action.type === "AUCTION_BID" && previous.auction && !state.auction) {
    const id = previous.auction.propertyId;
    const owner = state.properties[id]?.ownerId;
    if (owner && previous.properties[id]?.ownerId !== owner && state.players.some(player => player.id === owner && player.bot)) {
      const lines = pickByBot(AUCTION_WIN_LINES, owner, ["I'll take it. That was closer than I wanted.", "मिल गई! बोली ज़रा ज़्यादा ही करीब पहुँच गई थी।", "pleased"]);
      return { priority: false, entry: makeLine(owner, `auction-voice:${state.nextEventId}`, lines, undefined, "auction") };
    }
  }

  // Cheeky high auction bid by a bot pushing well above list price.
  if (action.type === "AUCTION_BID" && state.auction && state.auction.highestBidderId === action.playerId
    && state.players.some(player => player.id === action.playerId && player.bot)) {
    const tile = getTile(state.auction.propertyId, state.boardSize, state.city);
    if (isPurchasableTile(tile) && state.auction.currentBid >= Math.round(tile.price * 1.35)
      && (previous.auction?.currentBid ?? 0) < Math.round(tile.price * 1.35)) {
      const lines = pickByBot(CHEEKY_BID_LINES, action.playerId, ["This auction just got serious!", "बोली अब असली रंग में आई है!", "playful"]);
      return { priority: false, entry: makeLine(action.playerId, `cheeky-bid:${state.nextEventId}`, lines, undefined, "auction") };
    }
  }

  // Bot sent to jail.
  const jailed = state.players.find(player => player.bot && player.inJail &&
    previous.players.some(before => before.id === player.id && !before.inJail));
  if (jailed) {
    return {
      priority: false,
      entry: makeLine(
        jailed.id,
        `jail-voice:${state.nextEventId}`,
        JAIL_LINES[jailed.id] ?? ["Of all the stops on this board, I get the one with bars.", "इतनी जगहें थीं, मेरी किस्मत को जेल ही मिली।", "disappointed"],
        undefined,
        "jail"
      )
    };
  }

  // Big rent windfall collected by a bot (₹150+).
  const rentWinner = state.players.find(player => {
    if (!player.bot || player.bankrupt) return false;
    const before = previous.players.find(p => p.id === player.id);
    return before && player.cash - before.cash >= 150 && (action.type === "MOVE_RESULT" || action.type === "CLAIM_RENT");
  });
  if (rentWinner && (action.type === "CLAIM_RENT" || (action.type === "MOVE_RESULT" && previous.pendingRoll?.playerId !== rentWinner.id))) {
    const lines = pickByBot(BIG_RENT_LINES, rentWinner.id, ["Thanks for stopping by — rent collected!", "अच्छा किराया मिला, शुक्रिया!", "pleased"]);
    return { priority: false, entry: makeLine(rentWinner.id, `rent-voice:${state.nextEventId}`, lines, undefined, "rent") };
  }

  // Lucky doubles roll (total >= 10) by a bot.
  if (action.type === "ROLL" && action.dice[0] === action.dice[1] && action.dice[0] + action.dice[1] >= 10
    && state.players.some(player => player.id === action.playerId && player.bot && !player.inJail)) {
    const lines = pickByBot(LUCKY_ROLL_LINES, action.playerId, ["Double trouble — I'll take that luck!", "डबल्स आ गए, किस्मत आज मेहरबान है!", "pleased"]);
    return { priority: false, entry: makeLine(action.playerId, `roll-voice:${state.nextEventId}`, lines, undefined, "roll") };
  }

  if (state.winnerId && !previous.winnerId && state.players.some(player => player.id === state.winnerId && player.bot)) {
    const lines = pickByBot(WIN_LINES, state.winnerId, ["That was close. Same table next time?", "मज़ा आया। अगली बार फिर इसी टेबल पर?", "pleased"]);
    return { priority: true, entry: makeLine(state.winnerId, `winner-voice:${state.nextEventId}`, lines, undefined, "win") };
  }
}

function makeLine(
  botId: string,
  requestId: string,
  [reply, commentHi, tone]: Line,
  targetPlayerId?: string,
  eventKind?: BotChatEntry["eventKind"],
): BotChatEntry {
  return {
    requestId,
    botId,
    playerId: botId,
    reply,
    commentHi,
    tone,
    question: "",
    ...(targetPlayerId ? { targetPlayerId } : {}),
    ...(eventKind ? { eventKind } : {}),
  };
}
