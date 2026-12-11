import { describe, expect, it } from "vitest";
import { CRISIS_COUNT, getCrisis } from "./crises";

const campaign = (seed?: string) => Array.from({ length: 8 }, (_, index) => getCrisis(index + 1, seed));

describe("President crisis schedules", () => {
  it("preserves the original sequence for saved rooms with no seed", () => {
    expect(campaign().map(crisis => crisis.title)).toEqual([
      "Shipping backlog", "Drought front", "Energy price shock", "Hospital surge",
      "Regional floods", "Trade fair", "Credit squeeze", "Cost-of-living squeeze"
    ]);
    expect(getCrisis(2)).toMatchObject({ cost: 4, impact: { food: -4 }, relief: { food: 5 } });
  });

  it("replays the same sequence from a room code and varies similar room codes", () => {
    expect(campaign("ABCDEF")).toEqual(campaign("ABCDEF"));
    expect(campaign("ABCDEF")).not.toEqual(campaign("ABCDEG"));
    expect(campaign("ABCDEF")).not.toEqual(campaign());
  });

  it("draws distinct crises in every term and uses the entire catalog across rooms", () => {
    const titles = new Set<string>();
    for (let room = 0; room < 104; room++) {
      const seed = `GAME${String.fromCharCode(65 + Math.floor(room / 26), 65 + room % 26)}`;
      const term = campaign(seed);
      expect(new Set(term.map(crisis => crisis.title)).size).toBe(8);
      for (const crisis of term) titles.add(crisis.title);
    }
    expect(titles.size).toBe(CRISIS_COUNT);
    expect(CRISIS_COUNT).toBe(24);
  });

  it.each([undefined, "ABCDEF"])("uses the opening crisis outside the playable round range (%s)", seed => {
    expect(getCrisis(0, seed)).toBe(getCrisis(1, seed));
    expect(getCrisis(9, seed)).toBe(getCrisis(1, seed));
  });
});
