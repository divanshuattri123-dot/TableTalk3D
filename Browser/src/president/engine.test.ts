import { describe, expect, it } from "vitest";
import {
  ALLIANCE_CREDITS, ALLIANCE_FOOD, DEFAULT_PLAN, ROUND_MS, SANCTION_COST, SANCTION_TREASURY_LOSS, TOTAL_ROUNDS,
  applyPresidentAction, areAllied, createPresidentRoom, estimateBudget, getCrisis, hasSanctionBetween, scoreCountry, viewPresidentRoom
} from "./engine";
import type { PlayerCommand, PresidentState } from "./engine";
import { getNation } from "./world";

const names = [["a", "Asha"], ["b", "Ben"], ["c", "Celine"], ["d", "Dara"]] as const;
const join = (state: PresidentState, playerId: string, name: string) =>
  applyPresidentAction(state, { type: "join", playerId, name }, 10);
const command = (state: PresidentState, playerId: string, move: PlayerCommand, now = 20, round = state.round) =>
  applyPresidentAction(state, { type: "command", playerId, round, command: move }, now);

function lobby(count: number) {
  return names.slice(0, count).reduce((state, [id, name]) => join(state, id, name).state, createPresidentRoom("ABCDEF"));
}

const game = (count = 2) => command(lobby(count), "a", { type: "start" }).state;
const endRound = (state: PresidentState) => applyPresidentAction(state, { type: "timeout" }, state.deadline!).state;
const gift = (to: string): PlayerCommand => ({ type: "offer", to, give: { credits: 3, food: 0 }, want: { credits: 0, food: 0 } });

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
    const estimate = estimateBudget(state.countries[0], plan, state.round, state.crisisSeed);
    const crisis = getCrisis(state.round, state.crisisSeed);
    state = command(state, "a", { type: "vote", support: true }).state;
    state = command(state, "b", { type: "vote", support: true }).state;
    state = command(state, "a", { type: "lock", plan }).state;
    expect(state.round).toBe(1);
    const resolved = command(state, "b", { type: "lock", plan: DEFAULT_PLAN }).state;
    expect(resolved.round).toBe(2);
    expect(resolved.countries[0]).toMatchObject({
      treasury: estimate.treasury - crisis.cost,
      approval: 55 + estimate.approvalDelta + (crisis.impact.approval ?? 0) + (crisis.relief.approval ?? 0),
      laws: ["housing"]
    });
    expect(resolved.lastRound).toMatchObject({ round: 1, crisis: crisis.title, passed: true, yes: 2, no: 0 });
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
    state = { ...state, countries: [state.countries[0], { ...state.countries[0], id: "b", name: "Ben", country: "Verden Reach", countryId: "verden-reach" }] };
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

describe("President Simulator world and foreign relations", () => {
  it("applies a unique nation’s starting profile before play and leaves players’ seats alone", () => {
    let state = lobby(2);
    const switched = command(state, "a", { type: "choose-country", countryId: "highmere" });
    expect(switched.error).toBeUndefined();
    state = switched.state;
    const nation = getNation("highmere")!;
    expect(state.countries[0]).toMatchObject({
      id: "a", name: "Asha", country: nation.name, countryId: nation.id, treasury: nation.treasury,
      food: nation.food, economy: nation.economy, approval: nation.approval, harvest: nation.harvest
    });
    expect(command(state, "b", { type: "choose-country", countryId: nation.id }).error).toMatch(/already leads/i);
    expect(command(state, "b", { type: "choose-country", countryId: "unknown" }).error).toMatch(/map/i);
    state = join(state, "c", "Celine").state;
    expect(state.countries[2].countryId).toBe("bellhaven");
    state = command(state, "a", { type: "start" }).state;
    expect(command(state, "b", { type: "choose-country", countryId: "sunward" }).error).toMatch(/before/i);
  });

  it("restores a serialized legacy room without rerolling the schedule or reallocating a seat", () => {
    const { crisisSeed: _seed, ...oldState } = game();
    const checkpoint = JSON.parse(JSON.stringify({
      ...oldState,
      countries: oldState.countries.map(({ countryId: _id, ...country }) => country)
    })) as PresidentState;
    const snapshot = viewPresidentRoom(checkpoint, "a");
    expect(snapshot).toMatchObject({
      countries: [{ countryId: "bellhaven" }, { countryId: "verden-reach" }],
      alliances: [], allianceOffers: [], sanctions: []
    });
    expect(snapshot.crisisSeed).toBeUndefined();
    expect(endRound(checkpoint).lastRound?.crisis).toBe(getCrisis(1).title);

    const modern = game();
    const restored = JSON.parse(JSON.stringify(modern)) as PresidentState;
    expect(viewPresidentRoom(restored, "a").crisisSeed).toBe(modern.room);
    expect(endRound(restored).lastRound?.crisis).toBe(getCrisis(1, modern.room).title);
  });

  it("requires both countries to agree, hides unaccepted proposals, and adds the alliance dividend at settlement", () => {
    const starting = game(3);
    let state = command(starting, "a", { type: "propose-alliance", to: "b" }).state;
    expect(viewPresidentRoom(state, "c").allianceOffers).toEqual([]);
    expect(viewPresidentRoom(state, "b").allianceOffers).toEqual([{ from: "a", to: "b" }]);
    expect(command(state, "c", { type: "respond-alliance", from: "a", accept: true }).error).toMatch(/no longer/i);
    state = command(state, "b", { type: "respond-alliance", from: "a", accept: true }).state;
    expect(viewPresidentRoom(state, "c").alliances).toEqual([{ a: "a", b: "b" }]);
    expect(command(state, "b", { type: "sanction", to: "a" }).error).toMatch(/withdraw/i);
    expect(command(state, "a", { type: "propose-alliance", to: "c" }).error).toBeDefined();
    const normal = endRound(starting);
    const result = endRound(state);
    for (const index of [0, 1]) {
      expect(result.countries[index].treasury).toBe(normal.countries[index].treasury + ALLIANCE_CREDITS);
      expect(result.countries[index].food).toBe(normal.countries[index].food + ALLIANCE_FOOD);
    }
    expect(result.countries[2]).toEqual(normal.countries[2]);
    const ended = command(result, "b", { type: "leave-alliance", with: "a" }, result.deadline! - 1);
    expect(areAllied(ended.state, "a", "b")).toBe(false);
    expect(ended.state.headlines.at(-1)).toMatch(/withdrew/i);
  });

  it("expires proposals at settlement and stops repeated lobbying after decline within one round", () => {
    let state = game(3);
    state = command(state, "a", { type: "propose-alliance", to: "b" }).state;
    state = command(state, "b", { type: "respond-alliance", from: "a", accept: false }).state;
    expect(viewPresidentRoom(state, "a").canProposeAlliance).toBe(false);
    expect(command(state, "a", { type: "propose-alliance", to: "c" }).error).toMatch(/one alliance per round/i);
    state = command(state, "c", { type: "propose-alliance", to: "a" }).state;
    expect(viewPresidentRoom(state, "a").allianceOffers).toHaveLength(1);
    const next = endRound(state);
    expect(viewPresidentRoom(next, "a")).toMatchObject({ allianceOffers: [], canProposeAlliance: true });
  });

  it("costs the issuer, cancels pending deals, caps combined sanctions and expires after two settlements", () => {
    const starting = game(3);
    let state = command(starting, "a", { type: "propose-alliance", to: "b" }).state;
    state = command(state, "b", gift("a")).state;
    state = command(state, "a", { type: "sanction", to: "b" }).state;
    expect(state.countries[0]).toMatchObject({ treasury: starting.countries[0].treasury - SANCTION_COST, approval: 54 });
    expect(state.offers).toEqual([]);
    expect(state.allianceOffers).toEqual([]);
    expect(viewPresidentRoom(state, "c").sanctions).toEqual([{ from: "a", to: "b", expiresRound: 2 }]);
    expect(command(state, "a", gift("b")).error).toMatch(/block/i);
    expect(command(state, "b", gift("a")).error).toMatch(/block/i);
    expect(command(state, "b", { type: "propose-alliance", to: "a" }).error).toBeDefined();
    expect(command(state, "a", { type: "sanction", to: "c" }).error).toMatch(/one outgoing/i);
    state = command(state, "c", { type: "sanction", to: "b" }).state;
    const next = endRound(state);
    expect(next.countries[1].treasury).toBe(endRound(starting).countries[1].treasury - SANCTION_TREASURY_LOSS);
    expect(hasSanctionBetween(next, "a", "b")).toBe(true);
    expect(hasSanctionBetween(endRound(next), "a", "b")).toBe(false);
  });

  it("keeps budgets solvent and limits sanctions after an issuer lifts its own restriction", () => {
    let state = game(3);
    const plan = { ...DEFAULT_PLAN, services: 3, investment: 3, law: "solar" } as const;
    const budget = estimateBudget(state.countries[0], plan, state.round, state.crisisSeed);
    state = { ...state, countries: state.countries.map(country => country.id === "a"
      ? { ...country, treasury: budget.spending - budget.revenue + budget.councilReserve } : country) };
    state = command(state, "a", { type: "lock", plan }).state;
    expect(command(state, "a", { type: "sanction", to: "b" }).error).toMatch(/locked budget reserve/i);
    state = command(state, "b", { type: "sanction", to: "a" }).state;
    expect(command(state, "a", { type: "lift-sanction", to: "b" }).error).toMatch(/issuer/i);
    const target = endRound(state).countries[0];
    expect(target.treasury).toBe(Math.max(0, budget.councilReserve - SANCTION_TREASURY_LOSS));
    state = command(state, "b", { type: "lift-sanction", to: "a" }).state;
    expect(hasSanctionBetween(state, "a", "b")).toBe(false);
    expect(viewPresidentRoom(state, "b").canIssueSanction).toBe(false);
    expect(command(state, "b", { type: "sanction", to: "c" }).error).toMatch(/one sanction per round/i);
    expect(command(state, "b", gift("a")).error).toBeUndefined();
  });
});
