import { describe, expect, it } from "vitest";
import {
  DEFAULT_PLAN, ROUND_MS, TOTAL_ROUNDS, applyPresidentAction, createPresidentRoom, estimateBudget,
  getCrisis, scoreCountry, viewPresidentRoom
} from "./engine";
import type { PlayerCommand, PresidentState } from "./engine";

const names = [["a", "Asha"], ["b", "Ben"], ["c", "Celine"], ["d", "Dara"]] as const;
const join = (state: PresidentState, playerId: string, name: string) =>
  applyPresidentAction(state, { type: "join", playerId, name }, 10);
const command = (state: PresidentState, playerId: string, move: PlayerCommand, now = 20, round = state.round) =>
  applyPresidentAction(state, { type: "command", playerId, round, command: move }, now);

function lobby(count: number) {
  return names.slice(0, count).reduce((state, [id, name]) => join(state, id, name).state, createPresidentRoom("ABCDEF"));
}

const game = (count = 2) => command(lobby(count), "a", { type: "start" }).state;

describe("President Simulator", () => {
  it("assigns distinct countries, normalizes names and lets only the host start a 2–4-player game", () => {
    expect(command(lobby(1), "a", { type: "start" }).error).toMatch(/at least two/i);
    expect(command(lobby(2), "b", { type: "start" }).error).toMatch(/host/i);
    expect(join(lobby(1), "b", " ASHA ").error).toMatch(/already/i);
    expect(join(lobby(4), "e", "Ella").error).toMatch(/accepting/i);
    const started = game(4);
    expect(new Set(started.countries.map(country => country.country)).size).toBe(4);
    expect(started.deadline).toBe(20 + ROUND_MS);
    expect(join(started, "a", "other display name").state).toBe(started);
    expect(join(started, "e", "Ella").error).toMatch(/accepting/i);
  });

  it("keeps votes, plans and offer terms private until the relevant outcome", () => {
    const state = game(3);
    const voted = command(state, "a", { type: "vote", support: false }).state;
    const locked = command(voted, "a", { type: "lock", plan: DEFAULT_PLAN }).state;
    const withOffer = command(locked, "a", { type: "offer", to: "b", give: { credits: 1, food: 0 }, want: { credits: 0, food: 1 } }).state;
    expect(viewPresidentRoom(withOffer, "c")).toMatchObject({ lockedIds: ["a"], myPlan: null, myVote: null, offers: [] });
    expect(viewPresidentRoom(withOffer, "b").offers).toHaveLength(1);
    const author = viewPresidentRoom(withOffer, "a");
    expect(author).toMatchObject({ myPlan: DEFAULT_PLAN, myVote: false });
    expect(author).not.toHaveProperty("plans");
    expect(author).not.toHaveProperty("votes");
    expect(state.plans).toEqual({});
  });

  it("resolves exact budget and law effects after everyone locks and levies a strict-majority council motion", () => {
    let state = game();
    const plan = { ...DEFAULT_PLAN, law: "housing" } as const;
    const estimate = estimateBudget(state.countries[0], plan, state.round);
    state = command(state, "a", { type: "vote", support: true }).state;
    state = command(state, "b", { type: "vote", support: true }).state;
    state = command(state, "a", { type: "lock", plan }).state;
    expect(state.round).toBe(1);
    const resolved = command(state, "b", { type: "lock", plan: DEFAULT_PLAN }).state;
    expect(resolved.round).toBe(2);
    expect(resolved.countries[0]).toMatchObject({
      treasury: estimate.treasury - getCrisis(1).cost, approval: 55 + estimate.approvalDelta, laws: ["housing"]
    });
    expect(resolved.lastRound).toMatchObject({ round: 1, passed: true, yes: 2, no: 0 });
    expect(command(resolved, "a", { type: "lock", plan }).error).toMatch(/already passed/i);
    expect(resolved.plans).toEqual({});
    expect(resolved.votes).toEqual({});
  });

  it("settles bilateral accords once, transfers both sides atomically, and rejects unauthorized acceptance", () => {
    const starting = game(3);
    let state = command(starting, "a", { type: "offer", to: "b", give: { credits: 4, food: 0 }, want: { credits: 0, food: 3 } }).state;
    const offerId = state.offers[0].id;
    expect(command(state, "c", { type: "respond", offerId, accept: true }).error).toMatch(/no longer available/i);
    state = command(state, "b", { type: "respond", offerId, accept: true }).state;
    expect(state.countries[0]).toMatchObject({ treasury: starting.countries[0].treasury - 4, food: starting.countries[0].food + 3, accords: 1 });
    expect(state.countries[1]).toMatchObject({ treasury: starting.countries[1].treasury + 4, food: starting.countries[1].food - 3, accords: 1 });
    expect(state.offers).toEqual([]);
    expect(command(state, "a", { type: "offer", to: "c", give: { credits: 3, food: 0 }, want: { credits: 0, food: 1 } }).error).toMatch(/available accord/i);
    expect(command(state, "b", { type: "respond", offerId, accept: true }).error).toMatch(/no longer available/i);
  });

  it("rejects a sale that would leave a locked budget short of the possible levy", () => {
    let state = game();
    state = command(state, "b", { type: "offer", to: "a", give: { credits: 0, food: 1 }, want: { credits: 35, food: 0 } }).state;
    state = command(state, "a", { type: "lock", plan: { tax: "standard", services: 3, investment: 3, law: "solar" } }).state;
    const attempted = command(state, "a", { type: "respond", offerId: state.offers[0].id, accept: true });
    expect(attempted.state).toBe(state);
    expect(attempted.error).toMatch(/locked budget/i);
    const declined = command(state, "a", { type: "respond", offerId: state.offers[0].id, accept: false });
    expect(declined.state.offers).toEqual([]);
  });

  it("rejects malformed commands and advances expired rounds with solvent default plans", () => {
    let state = game();
    expect(command(state, "a", { type: "lock", plan: { ...DEFAULT_PLAN, services: 2.5 } }).error).toMatch(/valid/i);
    expect(command(state, "a", { type: "offer", to: "b", give: { credits: NaN, food: 0 }, want: { credits: 0, food: 0 } }).error).toMatch(/valid/i);
    state = { ...state, countries: state.countries.map(country => ({ ...country, treasury: 0 })) };
    state = command(state, "a", { type: "vote", support: true }).state;
    expect(command(state, "a", { type: "lock", plan: { ...DEFAULT_PLAN, investment: 3, law: "solar" } }).error).toMatch(/enough credits/i);
    const expired = command(state, "b", { type: "vote", support: true }, state.deadline!);
    expect(expired.error).toMatch(/closed/i);
    expect(expired.state).toMatchObject({ round: 2, lastRound: { passed: false, yes: 1, no: 0 } });
    expect(expired.state.countries.every(country => country.treasury >= 0)).toBe(true);
    expect(command(expired.state, "b", { type: "vote", support: true }, expired.state.deadline! - 1, 1).error).toMatch(/closed/i);
  });

  it("finishes after eight rounds and keeps all equal top scores in the result", () => {
    let state = game();
    state = { ...state, countries: [state.countries[0], { ...state.countries[0], id: "b", name: "Ben", country: "Verden Reach" }] };
    for (let round = 1; round <= TOTAL_ROUNDS; round++) {
      expect(state.round).toBe(round);
      state = applyPresidentAction(state, { type: "timeout" }, state.deadline!).state;
    }
    expect(state.phase).toBe("finished");
    expect(state.deadline).toBeNull();
    expect(state.winnerIds).toEqual(["a", "b"]);
    expect(scoreCountry(state.countries[0])).toBe(scoreCountry(state.countries[1]));
    expect(command(state, "b", { type: "lock", plan: DEFAULT_PLAN }).error).toMatch(/no open round/i);
  });
});
