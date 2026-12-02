import { describe, expect, it, vi } from "vitest";
import { BOT_MODEL, generateBotReply, readBotChat } from "../../party/botChat";
import { RoomTableStory } from "../../party/tableStory";
import { createInitialState, reduceGame } from "../engine/reducer";

describe("bot conversation", () => {
  it("bounds the question and retains only valid recent conversational turns with safe speaker labels", () => {
    const request = readBotChat({
      type: "bot_chat", requestId: "q1", botId: "ai-1", text: "a".repeat(800),
      history: [
        { question: "Turn 1", reply: "Reply 1" },
        { question: "Turn 2", reply: "Reply 2" },
        { question: "Turn 3", reply: "Reply 3" },
        { question: "Turn 4", reply: "Reply 4" },
        { question: "Turn 5", reply: "Reply 5", speaker: "another", speakerLabel: "Player 2" },
        null,
        { question: "Turn 6", reply: "Reply 6", speaker: "another", speakerLabel: "SensitiveNickname" },
        { question: "Why?", reply: "It leaves cash for rent", speaker: "you" }
      ]
    });
    expect(request?.text).toHaveLength(320);
    const typed = { type: "bot_chat", requestId: "q2", botId: "ai-1", text: "Tell me the price" };
    expect(readBotChat({ ...typed, language: "hi-IN" })?.language).toBe("hi-IN");
    expect(readBotChat({ ...typed, language: "en-IN" })?.language).toBe("en-IN");
    expect(readBotChat({ ...typed, language: "other" })?.language).toBeUndefined();
    // Keeps last 6 raw items (skipping null) -> 5 valid turns; preserves safe Player 2 label, strips unsafe nickname.
    expect(request?.history.map(item => item.question)).toEqual(["Turn 3", "Turn 4", "Turn 5", "Turn 6", "Why?"]);
    expect(request?.history[2]?.speakerLabel).toBe("Player 2");
    expect(request?.history[3]?.speakerLabel).toBeUndefined();
    expect(readBotChat({ type: "bot_chat", requestId: "q2", botId: "ai-1", text: "  " })).toBeUndefined();
  });

  it("sends public game facts, near-set context, and speaker roles without private balances or names", async () => {
    let state = createInitialState("TALK");
    state = reduceGame(state, { type: "JOIN", player: { id: "human", name: "SensitiveNickname", color: "red" } });
    state = reduceGame(state, { type: "ADD_BOT", playerId: "human", level: "pro" });
    const bot = state.players.find(player => player.bot)!;
    state.players[0]!.cash = 913815;
    state.properties[1]!.ownerId = bot.id;
    const request = readBotChat({
      type: "bot_chat", requestId: "q3", botId: bot.id, text: "Would you buy it?",
      history: [
        { question: "What do you think of Marine Drive?", reply: "I like it if I can keep a cash cushion.", speaker: "another" },
        { question: "I offered 250 earlier", reply: "Still too low for me.", speaker: "another", speakerLabel: "Player 2" }
      ]
    })!;
    const run = vi.fn(async (_model, _input: { messages: { role: string; content: string }[] }) => ({ choices: [{ message: { content: "[firm] I would buy it if my budget could handle the rent." } }] }));
    await expect(generateBotReply({ run }, state, bot, request)).resolves.toEqual({
      reply: "I would buy it if my budget could handle the rent.", tone: "firm"
    });
    const [usedModel, input] = run.mock.calls[0]!;
    expect(usedModel).toBe(BOT_MODEL);
    expect(input.messages.map(m => m.role)).toEqual(["system", "user", "assistant", "user", "assistant", "user"]);
    expect(input.messages[1]?.content).toBe("Another player at the table said: What do you think of Marine Drive?");
    expect(input.messages[3]?.content).toBe("Player 2 said: I offered 250 earlier");
    expect(input.messages[0]?.content).toContain('"name":"Marine Drive","price":400');
    expect(input.messages[0]?.content).toContain('"nearSets":["brown"]');
    expect(JSON.stringify(input)).not.toContain("SensitiveNickname");
    expect(JSON.stringify(input)).not.toContain("913815");
    expect(state.eventLog.some(e => e.text.includes(request.text))).toBe(false);
    const numericReply = { response: 42, choices: [{ message: { content: "42" } }] };
    await expect(generateBotReply({ run: async () => numericReply }, state, bot, request)).resolves.toMatchObject({ reply: "42" });

    const hindi = readBotChat({ ...request, text: "मरीन ड्राइव के बारे में बताओ", history: [], language: "hi-IN" })!;
    await generateBotReply({ run }, state, bot, hindi);
    const [, hindiInput] = run.mock.calls[1]!;
    expect(hindiInput.messages[0]?.content).toContain("written in Devanagari");
    expect(hindiInput.messages[0]?.content).toContain('"name":"Marine Drive","price":400');
    expect(hindiInput.messages[0]?.content).toContain("बोली");
    const price = readBotChat({ ...hindi, text: "तारा, मरीन ड्राइव की कीमत क्या है?" })!;
    await expect(generateBotReply({ run }, state, bot, price)).resolves.toEqual({ reply: "उसकी कीमत 400 रुपये है।", tone: "calm" });
    expect(run).toHaveBeenCalledTimes(2);

    // Romanized Hinglish without explicit language still prompts Devanagari Hindi reply.
    const hinglish = readBotChat({ type: "bot_chat", requestId: "q4", botId: bot.id, text: "Arjun itni boli kyun laga rahe ho?" })!;
    await generateBotReply({ run }, state, bot, hinglish);
    const [, hinglishInput] = run.mock.calls[2]!;
    expect(hinglishInput.messages[0]?.content).toContain("written in Devanagari");

    const interrupted = "मैं पहले सस्ती जगहें खरीदती हूँ। बाकी पैसे किराये के लिए रखती हूँ। अगर मैं आगे";
    await expect(generateBotReply({ run: async () => ({ response: interrupted }) }, state, bot, hindi))
      .resolves.toMatchObject({ reply: "मैं पहले सस्ती जगहें खरीदती हूँ। बाकी पैसे किराये के लिए रखती हूँ।" });
    expect(hindiInput.messages[0]?.content).toContain("Your name is Mira");

    // Offer drop tracking (₹350 -> ₹250) and locked botLanguage flow into context!
    const story = new RoomTableStory();
    story.recordSpokenTurn(state, "human", bot.id, "Mira I offer 350 for Golconda Fort", "Hmm let me think.");
    story.recordSpokenTurn(state, "human", bot.id, "Actually make it 250", "Wait what?");
    const lockedHiState = { ...state, botLanguage: "hi-IN" as const };
    const dropReq = readBotChat({ type: "bot_chat", requestId: "q5", botId: bot.id, text: "250 final offer!", language: "en-IN" })!;
    await generateBotReply({ run }, lockedHiState, bot, dropReq, story.snapshotForBot(bot.id));
    const [, dropInput] = run.mock.calls[3]!;
    expect(dropInput.messages[0]?.content).toContain("dropped offer from ₹350 to ₹250");
    expect(dropInput.messages[0]?.content).toContain("written in Devanagari");

    const lastLine = new TextEncoder().encode('data: {"choices":[{"delta":{"content":"[firm] Deal."},"finish_reason":"stop"}]}');
    const finalWithoutNewline = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(lastLine); controller.close(); }
    });
    await expect(generateBotReply({ run: async () => finalWithoutNewline }, state, bot, dropReq))
      .resolves.toEqual({ reply: "Deal.", tone: "firm" });

    // SSE ReadableStream stops immediately after the first complete punchy sentence!
    const enc = new TextEncoder();
    const sse = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"[playful] Wait, 350 down to 250? Nice try, Golconda stays mine!"},"finish_reason":null}]}\n\n'));
        controller.enqueue(enc.encode('data: {"choices":[{"delta":{"content":" And also a second long trailing sentence that should never be waited for."},"finish_reason":"stop"}]}\n\n'));
        controller.close();
      }
    });
    await expect(generateBotReply({ run: async () => sse }, state, bot, dropReq)).resolves.toEqual({
      reply: "Wait, 350 down to 250? Nice try, Golconda stays mine!",
      tone: "playful",
    });
  });
});
