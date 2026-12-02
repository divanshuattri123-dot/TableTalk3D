import { describe, expect, it, vi } from "vitest";
import { BOT_MODEL, generateBotReply, readBotChat } from "../../party/botChat";
import { createInitialState, reduceGame } from "../engine/reducer";

describe("bot conversation", () => {
  it("bounds the question and retains only complete recent conversational turns", () => {
    const request = readBotChat({
      type: "bot_chat", requestId: "q1", botId: "ai-1", text: "a".repeat(800),
      history: [
        { question: "Old question", reply: "Old reply" },
        { question: "Discuss auctions", reply: "Raise the bid slowly" },
        null, { question: "Why?", reply: "It leaves cash for rent" }
      ]
    });
    expect(request?.text).toHaveLength(320);
    expect(request?.history.map(item => item.question)).toEqual(["Discuss auctions", "Why?"]);
    expect(readBotChat({ type: "bot_chat", requestId: "q2", botId: "ai-1", text: "  " })).toBeUndefined();
  });

  it("sends public game facts and conversation context without private balances or names", async () => {
    let state = createInitialState("TALK");
    state = reduceGame(state, { type: "JOIN", player: { id: "human", name: "SensitiveNickname", color: "red" } });
    state = reduceGame(state, { type: "ADD_BOT", playerId: "human", level: "pro" });
    const bot = state.players.find(player => player.bot)!;
    state.players[0]!.cash = 913815;
    const request = readBotChat({
      type: "bot_chat", requestId: "q3", botId: bot.id, text: "Would you buy it?",
      history: [{ question: "What do you think of Marine Drive?", reply: "I like it if I can keep a cash cushion." }]
    })!;
    const run = vi.fn(async (_model, _input: { messages: { role: string; content: string }[] }) => ({response:"I would buy it if my budget could handle the rent."}));
    await expect(generateBotReply({run},state,bot,request)).resolves.toContain("buy it");
    const [usedModel,input] = run.mock.calls[0]!;
    expect(usedModel).toBe(BOT_MODEL);
    expect(input.messages.map(m=>m.role)).toEqual(["system","user","assistant","user"]);
    expect(input.messages[0]?.content).toContain('"name":"Marine Drive","price":400');
    expect(JSON.stringify(input)).not.toContain("SensitiveNickname");
    expect(JSON.stringify(input)).not.toContain("913815");
    expect(state.eventLog.some(e=>e.text.includes(request.text))).toBe(false);
    const numericReply = { response: 42, choices: [{ message: { content: "42" } }] };
    await expect(generateBotReply({ run: async () => numericReply }, state, bot, request)).resolves.toBe("42");
  });
});
