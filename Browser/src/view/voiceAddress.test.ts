import { describe, expect, it } from "vitest";
import { addressedBot, FOLLOW_UP_WINDOW_MS, isLikelyBotEcho, resolveVoiceTarget } from "./voiceAddress";

const bots = [{ id: "ai-1" }, { id: "ai-2" }, { id: "ai-3" }];

describe("addressing a bot in a shared voice room", () => {
  it("routes direct English, Hindi, and Hinglish speech to the named character", () => {
    expect(addressedBot("Tara wanna make a trade", bots)).toBe("ai-3");
    expect(addressedBot("Tara, wanna make a trade?", bots)).toBe("ai-3");
    expect(addressedBot("What do you think, Mira?", bots)).toBe("ai-1");
    expect(addressedBot("अरे अर्जुन, कितने दोगे?", bots)).toBe("ai-2");
    expect(addressedBot("अर्जुन, इतनी बोली क्यों लगा रहे हो?", bots)).toBe("ai-2");
    expect(addressedBot("Arjun itni boli kyun laga rahe ho?", bots)).toBe("ai-2");
    expect(addressedBot("तारा क्या सौदा करोगी", bots)).toBe("ai-3");
    expect(addressedBot("तारा इतना भाव मत खाओ", bots)).toBe("ai-3");
    expect(addressedBot("Arjun come on that's not fair", bots)).toBe("ai-2");
    expect(addressedBot("Tara, is that really your last price?", bots)).toBe("ai-3");
    // Common Indian-English ASR phonetic spellings
    expect(addressedBot("Hello Tera", bots)).toBe("ai-3");
    expect(addressedBot("Hi Meera", bots)).toBe("ai-1");
    expect(addressedBot("Hey Arjan", bots)).toBe("ai-2");
  });

  it("ignores background conversation, mentions, and other names", () => {
    expect(addressedBot("Does anyone want to trade?", bots)).toBeUndefined();
    expect(addressedBot("Do you want to trade with Tara?", bots)).toBeUndefined();
    expect(addressedBot("Tara owns that property", bots)).toBeUndefined();
    expect(addressedBot("Tara already owns Marine Drive.", bots)).toBeUndefined();
    expect(addressedBot("Tara got lucky and that was not fair", bots)).toBeUndefined();
    expect(addressedBot("मीरा के पास दो जगह हैं", bots)).toBeUndefined();
    expect(addressedBot("Mira ke paas do properties hai", bots)).toBeUndefined();
    expect(addressedBot("I just said hello Tera yesterday", bots)).toBeUndefined();
    expect(addressedBot("Hello tera paisa kahaan hai", bots)).toBeUndefined();
    expect(addressedBot("Kabir, wanna trade?", bots)).toBeUndefined();
    expect(addressedBot("Taran, I have a deal for you", bots)).toBeUndefined();
  });

  it("follows directed follow-ups without repeating the bot's name while keeping friend talk silent", () => {
    const now = 100_000;
    const activeTara = { botId: "ai-3", updatedAt: now - 5_000, language: "en-IN" as const };
    const humans = ["Rahul", "Neha"];

    expect(resolveVoiceTarget("Come on, 250 is my final offer", bots, activeTara, humans, now))
      .toEqual({ botId: "ai-3", isFollowUp: true });
    expect(resolveVoiceTarget("Seriously? Why is that so steep?", bots, activeTara, humans, now))
      .toEqual({ botId: "ai-3", isFollowUp: true });
    expect(resolveVoiceTarget("अरे यार 300 फाइनल करो ना", bots, activeTara, humans, now))
      .toEqual({ botId: "ai-3", isFollowUp: true });

    // Third-person mention of Tara STILL stays silent even during an active exchange with Tara!
    expect(resolveVoiceTarget("Tara owns that property", bots, activeTara, humans, now)).toBeUndefined();
    // Talking to a human friend stays silent!
    expect(resolveVoiceTarget("Hey Rahul, what is your offer?", bots, activeTara, humans, now)).toBeUndefined();
    // Unrelated room side-chatter stays silent!
    expect(resolveVoiceTarget("Pass me the charger please", bots, activeTara, humans, now)).toBeUndefined();
    expect(resolveVoiceTarget("I sent you the video yesterday", bots, activeTara, humans, now)).toBeUndefined();
    expect(resolveVoiceTarget("Whose turn is it anyway", bots, activeTara, humans, now)).toBeUndefined();
    // Expired exchange window no longer hijacks speech!
    expect(resolveVoiceTarget("Come on, 250 is my final offer", bots, { botId: "ai-3", updatedAt: now - FOLLOW_UP_WINDOW_MS - 1 }, humans, now))
      .toBeUndefined();
    // Naming another bot switches the conversation cleanly!
    expect(resolveVoiceTarget("Arjun, what do you think?", bots, activeTara, humans, now))
      .toEqual({ botId: "ai-2", isFollowUp: false });
    // Plain "Hello" stays silent when multiple humans are in the room!
    expect(resolveVoiceTarget("Hello", bots, undefined, humans, now, { soloWithBots: false })).toBeUndefined();
    // Plain "Hello" responds when playing solo against AI bots!
    expect(resolveVoiceTarget("Hello", bots, undefined, [], now, { soloWithBots: true, preferredBotId: "ai-2" }))
      .toEqual({ botId: "ai-2", isFollowUp: false });
    expect(resolveVoiceTarget("नमस्ते", bots, undefined, [], now, { soloWithBots: true }))
      .toEqual({ botId: "ai-1", isFollowUp: false });
  });

  it("detects speaker-to-mic bot echo to prevent self-triggering loops", () => {
    const recent = ["Not a chance! Give me Connaught Place or raise it to three fifty."];
    expect(isLikelyBotEcho("give me connaught place or raise it to three fifty", recent)).toBe(true);
    expect(isLikelyBotEcho("not a chance give me connaught place", recent)).toBe(true);
    expect(isLikelyBotEcho("Come on, 250 is my final offer", recent)).toBe(false);
    expect(isLikelyBotEcho("deal", ["That is an ideal outcome"])).toBe(false);
    expect(isLikelyBotEcho("कम नहीं करूँगी", ["मैं कीमत कम नहीं करूँगी।"])).toBe(true);
  });
});
