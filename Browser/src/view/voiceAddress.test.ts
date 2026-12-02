import { describe, expect, it } from "vitest";
import { addressedBot } from "./voiceAddress";

const bots = [{ id: "ai-1" }, { id: "ai-2" }, { id: "ai-3" }];

describe("addressing a bot in a shared voice room", () => {
  it("routes direct English or Hindi speech to the named character", () => {
    expect(addressedBot("Tara wanna make a trade", bots)).toBe("ai-3");
    expect(addressedBot("What do you think, Mira?", bots)).toBe("ai-1");
    expect(addressedBot("अरे अर्जुन, कितने दोगे?", bots)).toBe("ai-2");
    expect(addressedBot("तारा क्या सौदा करोगी", bots)).toBe("ai-3");
    expect(addressedBot("तारा इतना भाव मत खाओ", bots)).toBe("ai-3");
    expect(addressedBot("Arjun come on that's not fair", bots)).toBe("ai-2");
    expect(addressedBot("Tara, is that really your last price?", bots)).toBe("ai-3");
  });
  it("ignores background conversation, mentions, and other names", () => {
    expect(addressedBot("Does anyone want to trade?", bots)).toBeUndefined();
    expect(addressedBot("Do you want to trade with Tara?", bots)).toBeUndefined();
    expect(addressedBot("Tara already owns Marine Drive.", bots)).toBeUndefined();
    expect(addressedBot("Tara got lucky and that was not fair", bots)).toBeUndefined();
    expect(addressedBot("मीरा के पास दो जगह हैं", bots)).toBeUndefined();
    expect(addressedBot("Kabir, wanna trade?", bots)).toBeUndefined();
    expect(addressedBot("Taran, I have a deal for you", bots)).toBeUndefined();
  });
});
