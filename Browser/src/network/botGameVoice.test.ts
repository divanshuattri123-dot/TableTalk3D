import { describe, expect, it } from "vitest";
import { botGameReply } from "../../party/botGameVoice";
import { createInitialState, reduceGame } from "../engine/reducer";
import type { GameAction } from "../engine/types";

describe("game events as voice chat", () => {
  it("only comments once a bot has actually been sent to jail", () => {
    const room = createInitialState("VOIC");
    const seated = reduceGame(room, { type: "JOIN", player: { id: "host", name: "Human", color: "red" } });
    const withBot = reduceGame(seated, { type: "ADD_BOT", playerId: "host" });
    const action: GameAction = { type: "ROLL", playerId: "ai-1", dice: [2, 2] };
    expect(botGameReply(withBot, withBot, action)).toBeUndefined();
    const jailed = { ...withBot, players: withBot.players.map(player => player.bot ? { ...player, inJail: true } : player) };
    expect(botGameReply(withBot, jailed, action)?.entry).toMatchObject({
      botId: "ai-1", tone: "disappointed", question: "", commentHi: "अरे यार, अच्छा-ख़ासा प्लान था मेरा।"
    });
    expect(botGameReply(jailed, jailed, action)).toBeUndefined();
    expect(botGameReply(withBot, { ...jailed, notice: "Illegal move" }, action)).toBeUndefined();
  });
});
