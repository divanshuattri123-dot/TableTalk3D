import { describe, expect, it } from "vitest";
import { classicPosition } from "../engine/board";
import { createInitialState } from "../engine/reducer";
import { factualBotReply } from "../../party/botFacts";

describe("factualBotReply", () => {
  it("uses the printed price from the selected board and understands Hindi", () => {
    const india = createInitialState();
    const london = { ...india, city: "london" as const };
    expect(factualBotReply(india, "Mira, what is the price of Golconda Fort?", "en-IN"))
      .toBe("Golconda Fort is listed at 220 rupees.");
    expect(factualBotReply(london, "How much does Mayfair cost?", undefined))
      .toBe("Mayfair is listed at 400 rupees.");
    expect(factualBotReply(london, "Mayfair price?", undefined))
      .toBe("Mayfair is listed at 400 rupees.");
    expect(factualBotReply(london, "What is the price of Golconda Fort?", undefined)).toBeUndefined();
    expect(factualBotReply(india, "तारा, मरीन ड्राइव की कीमत क्या है?", undefined))
      .toBe("उसकी कीमत 400 रुपये है।");
    expect(factualBotReply(india, "Marine Drive ka daam kya hai?", undefined))
      .toBe("उसकी कीमत 400 रुपये है।");
  });

  it("answers a clear reference to an earlier deed and declines bargaining or mixed requests", () => {
    const state = createInitialState();
    const earlier = "I'm looking at Golconda Fort.";
    expect(factualBotReply(state, "What's its price?", undefined, earlier))
      .toBe("Golconda Fort is listed at 220 rupees.");
    expect(factualBotReply(state, "What's the price of Bogus Boulevard?", undefined, earlier)).toBeUndefined();
    expect(factualBotReply(state, "What's the price and rent of Golconda Fort?", undefined)).toBeUndefined();
    expect(factualBotReply(state, "How much does Golconda Fort cost, and would you take 350?", undefined)).toBeUndefined();
    expect(factualBotReply(state, "Can you change the price of Golconda Fort?", undefined)).toBeUndefined();
    expect(factualBotReply(state, "What is the rent on Golconda Fort and Charminar?", undefined)).toBeUndefined();
  });

  it("grounds standard rent in ownership, buildings and mortgages on the expanded board", () => {
    const state = createInitialState("", 56);
    const deed = classicPosition(23, state.boardSize);
    state.properties[deed] = { ownerId: "p1", houses: 2, mortgaged: false };
    expect(factualBotReply(state, "What's the rent for Golconda Fort?", undefined))
      .toBe("The standard rent for Golconda Fort is 250 rupees.");
    state.properties[deed] = { ...state.properties[deed]!, mortgaged: true };
    expect(factualBotReply(state, "गोलकोंडा फोर्ट का किराया कितना है?", "hi-IN"))
      .toBe("Golconda Fort का सामान्य किराया 0 रुपये है।");
  });

  it("requires an explicit valid dice total for utilities", () => {
    const state = createInitialState();
    for (const position of [12, 28]) {
      state.properties[position] = { ownerId: "p1", houses: 0, mortgaged: false };
    }
    expect(factualBotReply(state, "What's the rent for Power Grid?", undefined)).toBeUndefined();
    expect(factualBotReply(state, "What's the rent for Power Grid if I roll an 8?", undefined))
      .toBe("On a dice total of 8, the standard rent for City Power Grid is 80 rupees.");
    expect(factualBotReply(state, "पावर ग्रिड का किराया कितना है, पासों का योग ८ हो?", "hi-IN"))
      .toBe("पासों का योग 8 हो तो City Power Grid का सामान्य किराया 80 रुपये है।");
    expect(factualBotReply(state, "What's the rent for Power Grid if I roll a 13?", undefined)).toBeUndefined();
    expect(factualBotReply(state, "What's the rent for Golconda Fort if I roll an 8?", undefined)).toBeUndefined();
  });
});
