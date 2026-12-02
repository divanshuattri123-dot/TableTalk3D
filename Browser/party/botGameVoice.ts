import { getTile, isPurchasableTile } from "../src/engine/board";
import type { GameAction, GameState } from "../src/engine/types";
import type { BotChatEntry, BotChatTone, BotMicroCue } from "../src/network/protocol";
import type { AuctionCloseSummary, RoomTableStory } from "./tableStory";

type Line = readonly [english: string, hindi: string, tone: BotChatTone, microCue?: BotMicroCue];

export interface BotGameVoiceContext {
  story?: RoomTableStory;
  auctionClosed?: AuctionCloseSummary;
}

const JAIL_POOLS: Record<string, readonly Line[]> = {
  "ai-1": [
    ["Well, there goes my nice little plan.", "अरे यार, अच्छा-ख़ासा प्लान था मेरा।", "disappointed", "sigh"],
    ["Great — just when I was about to pass GO, I get free lodging.", "वाह, गो पार करने ही वाली थी कि मुफ़्त का कमरा मिल गया।", "disappointed", "sigh"],
  ],
  "ai-2": [
    ["At least the rent here is zero — shame the balcony only has iron bars.", "कम से कम यहाँ किराया ज़ीरो है। बस खिड़की के नाम पर लोहे की सलाखें मिली हैं।", "deadpan", "amused"],
    ["Great. The bank finally gave me a room I didn't bid for.", "वाह। बैंक ने ऐसी जगह दी जिसके लिए मैंने बोली भी नहीं लगाई।", "deadpan", "amused"],
  ],
  "ai-3": [
    ["Jail? I asked for a plot twist, not a cell!", "जेल? चाल बदलनी थी, ठिकाना नहीं!", "surprised", "gasp"],
    ["Seriously? Lock me up right when the board gets spicy!", "सच्ची? जब खेल गरम हुआ तभी मुझे अंदर कर दिया!", "frustrated", "gasp"],
  ],
};

const TRADE_ACCEPT_POOLS: Record<string, readonly Line[]> = {
  "ai-1": [
    ["Phew, that was a tough call — glad we found middle ground. Deal!", "चलो, मुश्किल सौदा था पर अब राहत मिली। अच्छी डील रही!", "relieved", "chime"],
    ["Fair point, you win me over. Good doing business with you.", "बात में दम था, चलो सौदा पक्का। अच्छा लगा!", "pleased", "chime"],
  ],
  "ai-2": [
    ["Numbers actually make sense for once. Shake on it before I blink.", "हिसाब पहली बार ठीक लगा। हाथ मिलाओ, इससे पहले कि इरादा बदले।", "deadpan", "chime"],
    ["Fine, you drive a decent bargain. Deal.", "ठीक है, चाल बढ़िया थी। डील पक्की।", "calm", "chime"],
  ],
  "ai-3": [
    ["Deal! Now watch what I do with this board.", "डन! अब देखना मेरी अगली चाल और किस्मत दोनों।", "excited", "chime"],
    ["Ooh, alright — you talked me into it. Shake on it!", "अरे वाह, मना ही लिया मुझे। चलो सौदा पक्का!", "pleased", "chime"],
  ],
};

const TRADE_DECLINE_POOLS: Record<string, readonly Line[]> = {
  "ai-1": [
    ["I see what you're trying, but that leaves me way too exposed on rent.", "समझ रही हूँ, पर इतने कम दाम में मेरा किराये का रिस्क बढ़ जाएगा।", "firm"],
    ["Tempting, honestly, but I can't part with that set so cheaply.", "ऑफ़र प्यारा था, पर इतना सस्ता सौदा मेरी चाल बिगाड़ देगा।", "calm"],
  ],
  "ai-2": [
    ["Bold pitch. Unfortunately my calculator just laughed and hung up.", "बढ़िया कोशिश, पर मेरे कैलकुलेटर ने देखते ही मना कर दिया।", "deadpan", "amused"],
    ["I'd counter, but we're not even in the same zip code on price.", "दाम इतना दूर है कि अभी काउंटर की गुंजाइश भी नहीं।", "deadpan"],
  ],
  "ai-3": [
    ["Seriously? Should I call an ambulance for that offer or wait for a real bid?", "इतना मामूली दाम? इस ऑफ़र को आईसीयू में डालूँ या अगली असली बोली सुनूँ?", "playful", "amused"],
    ["Nice try! Bring a real offer and we'll talk.", "न बाबा ना! असली दाम लाओ, फिर बात बनेगी।", "firm"],
  ],
};

const AUCTION_WIN_POOLS: Record<string, readonly Line[]> = {
  "ai-1": [
    ["Phew, got it! That bidding got warmer than I planned.", "मिल गई! बोली ज़रा ज़्यादा ही गरम हो गई थी।", "relieved", "chime"],
    ["Worth every rupee — that completes my plan nicely.", "सही दाम पर मिल गई, अब प्लान जमेगा।", "pleased", "chime"],
  ],
  "ai-2": [
    ["Sold. Glad nobody pushed me one rupee higher.", "बिक गई। शुक्र है किसी ने दाम और नहीं बढ़ाया।", "deadpan", "chime"],
    ["Quiet win. Exactly how I like my auctions.", "शांति से जीत मिल गई। यही असली चाल है।", "calm", "chime"],
  ],
  "ai-3": [
    ["Boom, mine! Did you really think I'd let that slip?", "मेरी हुई! बोली में दम था, अब दाम वसूलूँगी!", "excited", "chime"],
    ["Yes! Outbid the whole table and kept my nerve!", "वाह! पूरी टेबल को पछाड़कर उठा लिया!", "excited", "chime"],
  ],
};

const CHEEKY_BID_POOLS: Record<string, readonly Line[]> = {
  "ai-1": [
    ["Ooh, above list price already — let's see who blinks first.", "अरे, असली दाम से ऊपर चली गई बोली! देखते हैं कौन टिकता है।", "surprised"],
  ],
  "ai-2": [
    ["Paying above list price now. Either brilliant strategy or pure stubbornness.", "असली दाम से ऊपर बोली? या तो चाल गहरी है, या ज़िद पक्की।", "deadpan", "amused"],
  ],
  "ai-3": [
    ["Oh, we're bidding spicy now? Try beating that!", "ओहो, बोली गरमा गई? चलो, इससे ऊपर बोलकर दिखाओ!", "playful", "chime"],
  ],
};

const HEAVY_RENT_PAID_POOLS: Record<string, readonly Line[]> = {
  "ai-1": [
    ["Ouch, that rent really stung — I walked right into that street.", "उफ़, इतना भारी किराया! सीधे महँगी गली में फँस गई।", "disappointed", "sigh"],
    ["Okay, fair play — that rent just rewrote my whole budget.", "मानना पड़ेगा, इस किराये ने पूरा हिसाब हिला दिया।", "disappointed", "sigh"],
  ],
  "ai-2": [
    ["That rent just put my bank balance on life support. Send chai.", "इतना भारी किराया? मेरा पूरा खज़ाना वेंटिलेटर पर चला गया, ज़रा चाय भिजवाना।", "deadpan", "sigh"],
    ["Wonderful. I just funded your next hotel all by myself.", "बहुत बढ़िया। तुम्हारा अगला होटल मेरे ही पैसों से बन रहा है।", "deadpan", "sigh"],
  ],
  "ai-3": [
    ["No way! You just taxed my entire lucky streak in one landing!", "अरे नहीं! एक ही चाल में मेरी पूरी कमाई ले गए!", "frustrated", "gasp"],
    ["Ouch! Remind me to buy the other side of the board next time.", "हाय! अगली बार इस गली के पास भी नहीं भटकूँगी!", "frustrated", "gasp"],
  ],
};

const BIG_RENT_COLLECTED_POOLS: Record<string, readonly Line[]> = {
  "ai-1": [
    ["Sorry neighbour — I did warn you this street was pricey!", "माफ़ करना यार, मैंने पहले ही कहा था ये गली महँगी है!", "playful", "chime"],
  ],
  "ai-2": [
    ["Appreciate the donation. My balance sends its warmest regards.", "अच्छा किराया मिल गया—दाम वसूल हो गया आज।", "deadpan", "chime"],
  ],
  "ai-3": [
    ["Cha-ching! Welcome to the expensive side of the board!", "वाह, पूरा दाम वसूल! मेरी गली में स्वागत है!", "excited", "chime"],
  ],
};

const LUCKY_ROLL_POOLS: Record<string, readonly Line[]> = {
  "ai-1": [
    ["Now that's a lovely roll — just what I needed.", "वाह, क्या शानदार चाल आई है—किस्मत साथ दे रही है।", "pleased", "chime"],
  ],
  "ai-2": [
    ["High doubles. Don't look at me, complain to the dice.", "फिर से बड़े डबल्स। मुझे मत देखो, पासों की किस्मत देखो।", "deadpan", "amused"],
  ],
  "ai-3": [
    ["Boom! Did you see those dice fly?!", "धमाका! देखा मेरी चाल और किस्मत का कमाल?", "excited", "chime"],
  ],
};

const WIN_POOLS: Record<string, readonly Line[]> = {
  "ai-1": [
    ["What a warm, wild table. Same seats next game?", "कितना मज़ेदार खेल रहा! अगली बार फिर यही टेबल?", "pleased", "chime"],
  ],
  "ai-2": [
    ["Board cleared. Tell the bank I'll take my trophy in small bills.", "खेल ख़त्म। किस्मत और चाल दोनों साथ दे गए आज।", "deadpan", "chime"],
  ],
  "ai-3": [
    ["Victory! Who wants a rematch right now?", "जीत मेरी! बोलो, रीमैच के लिए कौन तैयार है?", "excited", "chime"],
  ],
};

function pickFresh(story: RoomTableStory | undefined, poolKey: string, pools: Record<string, readonly Line[]>, botId: string, fallback: Line): Line {
  const list = pools[botId];
  if (!list?.length) return fallback;
  const idx = story ? story.pickFreshIndex(`${poolKey}:${botId}`, list.length) : 0;
  return list[idx] ?? list[0]!;
}

function closeAuctionLossLine(botId: string, deedName: string, margin: number): Line {
  if (botId === "ai-1") {
    return [
      `Lost ${deedName} by just ₹${margin}? That one's going to sting for a few turns.`,
      `सिर्फ़ ${margin} रुपये से ${deedName} निकल गया? ये तो थोड़ी देर चुभेगा यार।`,
      "disappointed",
      "sigh",
    ];
  }
  if (botId === "ai-2") {
    return [
      `Outbid on ${deedName} by ₹${margin}. Remind me never to save ten rupees again.`,
      `${deedName} सिर्फ़ ${margin} रुपये से गया। अब दस रुपये बचाने का सबक़ याद रहेगा।`,
      "deadpan",
      "sigh",
    ];
  }
  return [
    `₹${margin}?! You stole ${deedName} from me by ₹${margin}? Oh, I am remembering that!`,
    `सिर्फ़ ${margin} रुपये से ${deedName} ले गए?! ये बोली याद रखूँगी, देख लेना!`,
    "frustrated",
    "gasp",
  ];
}

function ateCrowRentLine(botId: string, amount: number, deedName: string): Line {
  if (botId === "ai-1") {
    return [
      `Alright, I doubted that move earlier — paying ₹${amount} on ${deedName} proves you right.`,
      `मान गई यार, पहले मुझे शक था पर ${deedName} पर ${amount} रुपये देकर तुम्हारी चाल सही साबित हुई।`,
      "relieved",
      "amused",
    ];
  }
  if (botId === "ai-2") {
    return [
      `Fine. I called your strategy reckless, and it just invoiced me ₹${amount} on ${deedName}. Touché.`,
      `ठीक है, मैंने तुम्हारी चाल को बेकार कहा था—अब ${deedName} पर ${amount} रुपये किराया देकर मान गया।`,
      "deadpan",
      "amused",
    ];
  }
  return [
    `Okay, okay, I roasted your plan and now I owe you ₹${amount} on ${deedName}. Happy now?!`,
    `हाँ भाई, मैंने मज़ाक उड़ाया था और अब ${deedName} पर ${amount} रुपये भर रही हूँ। खुश?!`,
    "frustrated",
    "amused",
  ];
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
      "firm",
    ];
  }
  if (botId === "ai-2") {
    return [
      cash > 0
        ? `Ambitious price. I countered at ₹${cash} so the math doesn't cry.`
        : "Ambitious offer. Here's a counter that respects the board math.",
      cash > 0
        ? `अच्छी चाल थी, पर दाम थोड़ा असली रखो—${cash} रुपये का काउंटर देखो।`
        : "अच्छी चाल थी, पर दाम थोड़ा असली रखो—मेरा काउंटर देखो।",
      "deadpan",
    ];
  }
  return [
    deedName
      ? `Nice try! If you want ${deedName}, look at my counteroffer.`
      : "Nice try! Raise it a notch — look at my counteroffer.",
    cash > 0
      ? `इतना हल्का दाम? ${cash} रुपये वाला मेरा काउंटर देखो, फिर सौदा पक्का करते हैं!`
      : "वाह, इतनी सस्ती बोली? मेरा काउंटर देखो, फिर सौदा पक्का करते हैं!",
    "playful",
  ];
}

export function botGameReply(
  previous: GameState,
  state: GameState,
  action: GameAction,
  context: BotGameVoiceContext = {},
) {
  if (state.notice) return;
  const { story, auctionClosed } = context;

  // 1. Trade response by a bot to a human offer.
  const trade = previous.pendingTrade;
  if (trade && (action.type === "TRADE_ACCEPT" || action.type === "TRADE_COUNTER" || action.type === "TRADE_DECLINE")
    && trade.toPlayerId === action.playerId && previous.players.some(player => player.id === action.playerId && player.bot)
    && previous.players.some(player => player.id === trade.fromPlayerId && !player.bot)) {
    if (action.type === "TRADE_COUNTER" ? state.pendingTrade?.id !== action.offerId : state.pendingTrade !== undefined) return;
    const lines: Line = action.type === "TRADE_ACCEPT"
      ? pickFresh(story, "trade-accept", TRADE_ACCEPT_POOLS, action.playerId, ["You've got a deal. Good doing business with you.", "चलो, सौदा पक्का। मज़ा आया!", "pleased", "chime"])
      : action.type === "TRADE_COUNTER"
        ? counterOfferLine(state, action.playerId)
        : pickFresh(story, "trade-decline", TRADE_DECLINE_POOLS, action.playerId, ["Nice try. I'm holding on to that one for now.", "अच्छी कोशिश थी, पर ये वाला सौदा नहीं बनेगा।", "firm"]);
    return {
      priority: true,
      entry: makeLine(state, action.playerId, `trade-voice:${trade.id}:${action.type}`, lines, trade.fromPlayerId, "trade")
    };
  }

  // 2. Close auction loss (e.g. Tara loses an auction by ₹10–₹30!) — reacts specifically to how close it was!
  if (action.type === "AUCTION_BID" && previous.auction && !state.auction) {
    if (auctionClosed?.runnerUpId && auctionClosed.margin !== undefined && auctionClosed.margin <= 30
      && state.players.some(player => player.id === auctionClosed.runnerUpId && player.bot && !player.bankrupt)) {
      const lines = closeAuctionLossLine(auctionClosed.runnerUpId, auctionClosed.deedName, auctionClosed.margin);
      return {
        priority: true,
        entry: makeLine(state, auctionClosed.runnerUpId, `auction-close:${state.nextEventId}`, lines, auctionClosed.winnerId, "auction")
      };
    }

    const id = previous.auction.propertyId;
    const owner = state.properties[id]?.ownerId;
    if (owner && previous.properties[id]?.ownerId !== owner && state.players.some(player => player.id === owner && player.bot)) {
      const lines = pickFresh(story, "auction-win", AUCTION_WIN_POOLS, owner, ["I'll take it. That was closer than I wanted.", "मिल गई! बोली ज़रा ज़्यादा ही करीब पहुँच गई थी।", "pleased", "chime"]);
      return { priority: false, entry: makeLine(state, owner, `auction-voice:${state.nextEventId}`, lines, undefined, "auction") };
    }
  }

  // 3. Cheeky high auction bid pushing well above list price.
  if (action.type === "AUCTION_BID" && state.auction && state.auction.highestBidderId === action.playerId
    && state.players.some(player => player.id === action.playerId && player.bot)) {
    const tile = getTile(state.auction.propertyId, state.boardSize, state.city);
    if (isPurchasableTile(tile) && state.auction.currentBid >= Math.round(tile.price * 1.35)
      && (previous.auction?.currentBid ?? 0) < Math.round(tile.price * 1.35)) {
      const lines = pickFresh(story, "cheeky-bid", CHEEKY_BID_POOLS, action.playerId, ["This auction just got serious!", "बोली अब असली रंग में आई है!", "playful"]);
      return { priority: false, entry: makeLine(state, action.playerId, `cheeky-bid:${state.nextEventId}`, lines, undefined, "auction") };
    }
  }

  // 4. Bot sent to jail.
  const jailed = state.players.find(player => player.bot && player.inJail &&
    previous.players.some(before => before.id === player.id && !before.inJail));
  if (jailed) {
    const lines = pickFresh(story, "jail", JAIL_POOLS, jailed.id, ["Of all the stops on this board, I get the one with bars.", "इतनी जगहें थीं, मेरी किस्मत को जेल ही मिली।", "disappointed", "sigh"]);
    return {
      priority: false,
      entry: makeLine(state, jailed.id, `jail-voice:${state.nextEventId}`, lines, undefined, "jail")
    };
  }

  // 5. Heavy rent PAID by a bot (>= ₹120) — checks eating-crow callbacks first, then fictional-budget dry humour!
  if (action.type === "MOVE_RESULT" || action.type === "CLAIM_RENT") {
    const rentPayer = state.players.find(player => {
      if (!player.bot || player.bankrupt) return false;
      const before = previous.players.find(p => p.id === player.id);
      return before && before.cash - player.cash >= 120;
    });
    const rentOwner = state.players.find(player => {
      const before = previous.players.find(p => p.id === player.id);
      return before && player.cash - before.cash >= 120;
    });
    if (rentPayer && rentOwner && rentPayer.id !== rentOwner.id) {
      const paid = (previous.players.find(p => p.id === rentPayer.id)?.cash ?? rentPayer.cash) - rentPayer.cash;
      const deedName = getTile(rentPayer.position, state.boardSize, state.city).name;
      const ateCrow = story?.hasAteCrowClaim(rentPayer.id, rentOwner.id);
      const lines = ateCrow
        ? ateCrowRentLine(rentPayer.id, paid, deedName)
        : pickFresh(story, "heavy-rent", HEAVY_RENT_PAID_POOLS, rentPayer.id, ["Ouch, that rent hurt my balance!", "उफ़, इतना भारी किराया!", "disappointed", "sigh"]);
      return {
        priority: Boolean(ateCrow),
        entry: makeLine(state, rentPayer.id, `rent-paid:${state.nextEventId}`, lines, rentOwner.bot ? undefined : rentOwner.id, "rent")
      };
    }

    // 6. Big rent COLLECTED by a bot (>= ₹150).
    const rentWinner = state.players.find(player => {
      if (!player.bot || player.bankrupt) return false;
      const before = previous.players.find(p => p.id === player.id);
      return before && player.cash - before.cash >= 150;
    });
    if (rentWinner && (action.type === "CLAIM_RENT" || (action.type === "MOVE_RESULT" && previous.pendingRoll?.playerId !== rentWinner.id))) {
      const lines = pickFresh(story, "big-rent", BIG_RENT_COLLECTED_POOLS, rentWinner.id, ["Thanks for stopping by — rent collected!", "अच्छा किराया मिला, शुक्रिया!", "pleased", "chime"]);
      return { priority: false, entry: makeLine(state, rentWinner.id, `rent-voice:${state.nextEventId}`, lines, undefined, "rent") };
    }
  }

  // 7. Lucky high doubles roll (total >= 10) by a bot — saved for rare exciting rolls only.
  if (action.type === "ROLL" && action.dice[0] === action.dice[1] && action.dice[0] + action.dice[1] >= 10
    && state.players.some(player => player.id === action.playerId && player.bot && !player.inJail)) {
    const lines = pickFresh(story, "lucky-roll", LUCKY_ROLL_POOLS, action.playerId, ["Double trouble — I'll take that luck!", "डबल्स आ गए, किस्मत आज मेहरबान है!", "pleased", "chime"]);
    return { priority: false, entry: makeLine(state, action.playerId, `roll-voice:${state.nextEventId}`, lines, undefined, "roll") };
  }

  // 8. Game won by a bot.
  if (state.winnerId && !previous.winnerId && state.players.some(player => player.id === state.winnerId && player.bot)) {
    const lines = pickFresh(story, "win", WIN_POOLS, state.winnerId, ["That was close. Same table next time?", "मज़ा आया। अगली बार फिर इसी टेबल पर?", "pleased", "chime"]);
    return { priority: true, entry: makeLine(state, state.winnerId, `winner-voice:${state.nextEventId}`, lines, undefined, "win") };
  }
}

function makeLine(
  state: GameState,
  botId: string,
  requestId: string,
  [english, hindi, tone, microCue]: Line,
  targetPlayerId?: string,
  eventKind?: BotChatEntry["eventKind"],
): BotChatEntry {
  const locked = state.botLanguage;
  if (locked === "hi-IN") {
    return {
      requestId, botId, playerId: botId, reply: hindi, commentHi: hindi, language: "hi-IN", tone, question: "",
      ...(targetPlayerId ? { targetPlayerId } : {}),
      ...(eventKind ? { eventKind } : {}),
      ...(microCue ? { microCue } : {}),
    };
  }
  if (locked === "en-IN") {
    return {
      requestId, botId, playerId: botId, reply: english, language: "en-IN", tone, question: "",
      ...(targetPlayerId ? { targetPlayerId } : {}),
      ...(eventKind ? { eventKind } : {}),
      ...(microCue ? { microCue } : {}),
    };
  }
  return {
    requestId,
    botId,
    playerId: botId,
    reply: english,
    commentHi: hindi,
    tone,
    question: "",
    ...(targetPlayerId ? { targetPlayerId } : {}),
    ...(eventKind ? { eventKind } : {}),
    ...(microCue ? { microCue } : {}),
  };
}
