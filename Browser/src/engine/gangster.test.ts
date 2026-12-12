import { describe, expect, it } from "vitest";
import { createInitialState, reduceGame } from "./reducer";
import { advanceCityRound, cityPublicCash, nextMayor, projectCityState, recordRent } from "./mayor";
import { canAttemptArrest, canBecomeGangster, canDemand, capturedBy, demandsRemaining, gangsterDemandTarget, gangsterJailFee, mustAttemptArrest, updateGangsterQualification } from "./gangster";
import { nextBotAction } from "./bots";
import type { GameAction, GameState, Player } from "./types";
import { planPresentation } from "../presentation/plan";

const deck = Array.from({length:16}, (_,i) => i);
function room(enableGangster = true): GameState {
  let state = createInitialState("GANG");
  for (const [id,color] of [["a","red"],["b","blue"],["c","green"]]) {
    state = reduceGame(state,{type:"JOIN",player:{id:id!,name:id!,color:color!}});
  }
  state = reduceGame(state,{type:"SET_MODE",playerId:"a",mode:"mayor",mayorClassic:true,gangsterEnabled:enableGangster ? true : undefined});
  return reduceGame(state,{type:"START",playerId:"a",firstPlayerId:"a",
    setupRolls:[[{playerId:"a",dice:[6,5]},{playerId:"b",dice:[2,4]},{playerId:"c",dice:[1,2]}]],
    deckOrder:{chance:deck,community:deck}});
}
const p = (s:GameState,id:string) => s.players.find(player=>player.id===id)!;
function cash(s:GameState,id:string,patch:Partial<Player>) { return {...s,players:s.players.map(player=>player.id===id?{...player,...patch}:player)}; }
function deed(s:GameState,propertyId:number,ownerId:string,houses:0|5=0) {
  return {...s,properties:{...s.properties,[propertyId]:{ownerId,houses,mortgaged:false}}};
}
const act = (s:GameState, action:GameAction) => {
  const next=reduceGame(s,action);
  expect(next.notice, action.type).toBeUndefined();
  return next;
};
const turn = (s:GameState, id:string): GameState => ({...s,activePlayerId:id,phase:"awaitingRoll" as const,consecutiveDoubles:0,lastRoll:undefined});
const round = (s:GameState,n:number) => ({...s,mayor:{...s.mayor!,round:n}});
function gangsterTurn(s: GameState, n: number): GameState {
  s = round(turn(s, "b"), n);
  return { ...s, mayor: { ...s.mayor!, seats: { ...s.mayor!.seats, b: { ...s.mayor!.seats.b!, turns: n - 1 } } } };
}
function wanted():GameState {
  const s=cash(turn(room(),"b"),"b",{cash:210});
  return act(s,{type:"GANGSTER_ACTIVATE",playerId:"b"});
}
function demand(s:GameState, propertyId:number, amount=120) {
  return act(s,{type:"GANGSTER_DEMAND",playerId:"b",propertyId,amount});
}
function refuse(s:GameState) {
  const d=s.gangster!.wanted!.demand!;
  return act(s,{type:"GANGSTER_REPLY",playerId:d.targetId,demandId:d.id,pay:false});
}
function land(s:GameState,id:string,dice: [number,number]) {
  const rolling=act(turn(s,id),{type:"ROLL",playerId:id,dice});
  return act(rolling,{type:"MOVE_RESULT",playerId:id,rollId:rolling.pendingRoll?.id});
}
const arrest = (s:GameState,die:number) => ({type:"GANGSTER_ARREST" as const,playerId:"a",wantedId:"b",term:s.mayor!.term,round:s.mayor!.round,die});

describe("Gangster comeback",()=>{
  it("keeps older Mayor clients' matches compatible", () => {
    const oldRoom = room(false);
    expect(oldRoom.mayor).toBeDefined();
    expect(oldRoom.gangster).toBeUndefined();
    expect(advanceCityRound(oldRoom).gangster).toBeUndefined();
  });

  it("qualifies immediately with the lowest net worth at any cash amount and excludes former Gangsters from Mayor",()=>{
    // Tied non-Mayors (b=1500, c=1500 vs Mayor a=1600) do not qualify yet.
    expect(canBecomeGangster(turn(room(),"c"),"c")).toBe(false);
    // Even with ₹1,000 or ₹2,000 in cash, strictly lowest net worth qualifies immediately without waiting 2 rounds.
    const highCashLowest = cash(cash(cash(turn(room(),"c"),"a",{cash:3500}),"b",{cash:2600}),"c",{cash:2000});
    expect(canBecomeGangster(highCashLowest,"c")).toBe(true);
    expect(canBecomeGangster(projectCityState(highCashLowest,"c"),"c")).toBe(true);
    expect(projectCityState(highCashLowest,"a").gangster?.qualifying).toEqual({});
    expect(projectCityState(highCashLowest,undefined).gangster?.qualifying).toEqual({});

    // Even with 6 deeds, lowest net worth qualifies immediately.
    let sixDeeds = cash(cash(cash(turn(room(),"c"),"a",{cash:4000}),"b",{cash:3000}),"c",{cash:1000});
    for(const id of [1,3,6,8,9,11]) sixDeeds = deed(sixDeeds, id, "c");
    expect(canBecomeGangster(sixDeeds,"c")).toBe(true);

    const before=structuredClone(highCashLowest);
    const next=act(highCashLowest,{type:"GANGSTER_ACTIVATE",playerId:"c"});
    expect(highCashLowest).toEqual(before);
    expect(nextMayor(next,"b")).toBe("a");
    expect(next.gangster?.used).toEqual(["c"]);
    const taxClean=updateGangsterQualification(highCashLowest,player=>cityPublicCash(highCashLowest,player));
    expect(taxClean.gangster?.qualifying.c).toBe(1);
  });

  it("lets a player with a negative balance become Gangster during debt and settle debt via ransom", () => {
    let s = deed(room(), 39, "c", 5);
    s = {
      ...cash(s, "b", { cash: -200 }),
      phase: "awaitingDebt",
      debtResumePhase: "awaitingEndTurn",
      debts: [{ playerId: "b", creditorId: "a", amount: 200, reason: "rent", rent: true }]
    };
    expect(canBecomeGangster(s, "b")).toBe(true);
    expect(canBecomeGangster(projectCityState(s, "b"), "b")).toBe(true);
    s = act(s, { type: "GANGSTER_ACTIVATE", playerId: "b" });
    expect(s.phase).toBe("awaitingDebt");
    expect(s.gangster?.wanted?.playerId).toBe("b");
    expect(canDemand(s, "b")).toBe(true);
    s = act(s, { type: "GANGSTER_DEMAND", playerId: "b", propertyId: 39, amount: 250 });
    // Even an AI victim answers immediately while the Gangster is in awaitingDebt.
    const botReply = nextBotAction(cash(s, "c", { bot: true, botLevel: "pro" }));
    expect(botReply).toMatchObject({ type: "GANGSTER_REPLY", playerId: "c", pay: true });
    s = act(s, { type: "GANGSTER_REPLY", playerId: "c", demandId: s.gangster!.wanted!.demand!.id, pay: true });
    expect(s.phase).toBe("awaitingEndTurn");
    expect(s.debts).toBeUndefined();
    expect(p(s, "b").cash).toBe(50);
    expect(p(s, "a").cash).toBe(1800);
  });

  it("lets an AI debtor become the Gangster and try a ransom before going bankrupt", () => {
    const match = deed(room(), 39, "c", 5);
    let state: GameState = {
      ...cash(match, "b", { cash: -200, bot: true, botLevel: "pro" }),
      phase: "awaitingDebt",
      debtResumePhase: "awaitingRoll",
      debts: [{ playerId:"b", creditorId:"a", amount:200, reason:"rent", rent:true }]
    };
    expect(state.activePlayerId).toBe("a");
    const activate = nextBotAction(state)!;
    expect(activate).toMatchObject({ type:"GANGSTER_ACTIVATE", playerId:"b" });
    state = act(state, activate);
    const demand = nextBotAction(state)!;
    expect(demand).toMatchObject({ type:"GANGSTER_DEMAND", playerId:"b", propertyId:39 });
    state = act(state, demand);
    state = act(state, { type:"GANGSTER_REPLY", playerId:"c", demandId:state.gangster!.wanted!.demand!.id, pay:true });
    expect(state.debts).toBeUndefined();
    expect(state.activePlayerId).toBe("a");
  });

  it("opens the Gangster option when the last owned deed is mortgaged", () => {
    const empty = turn(room(), "b");
    expect(canBecomeGangster(empty, "b")).toBe(false);
    let s = deed(deed(empty, 1, "b"), 5, "b");
    s = act(s, { type: "MORTGAGE", playerId: "b", propertyId: 1, mortgage: true });
    expect(canBecomeGangster(s, "b")).toBe(false);
    s = act(s, { type: "MORTGAGE", playerId: "b", propertyId: 5, mortgage: true });
    expect(p(s, "b").cash).toBeGreaterThan(500);
    expect(s.gangster?.qualifying.b).toBeUndefined();
    expect(canBecomeGangster(s, "b")).toBe(true);
    expect(canBecomeGangster(turn(s, "c"), "b")).toBe(false);
    expect(canBecomeGangster(cash(s, "b", { inJail: true }), "b")).toBe(false);
    expect(canBecomeGangster({ ...s, mayor: { ...s.mayor!, mayorId: "b" } }, "b")).toBe(false);
    const redeemed = act(s, { type: "MORTGAGE", playerId: "b", propertyId: 5, mortgage: false });
    expect(canBecomeGangster(redeemed, "b")).toBe(false);
    expect(act(s, { type: "GANGSTER_ACTIVATE", playerId: "b" }).gangster?.wanted?.playerId).toBe("b");
  });

  it("holds three captured deeds under the two-round cooldown and receives an entire hotel rent without tax",()=>{
    let s=deed(deed(deed(wanted(),1,"a"),3,"a"),39,"a",5);
    s=refuse(demand(s,1));
    const blocked=reduceGame(gangsterTurn(s,2),{type:"GANGSTER_DEMAND",playerId:"b",propertyId:3,amount:100});
    expect(blocked.notice).toBeTruthy();
    s=refuse(demand(gangsterTurn(s,3),3));
    s=refuse(demand(gangsterTurn(s,5),39));
    expect(Object.keys(s.gangster!.wanted!.captures)).toHaveLength(3);
    expect(s.properties[39]?.ownerId).toBe("a");
    expect(capturedBy(s,39)).toBe("b");
    const frozen=reduceGame(s,{type:"MORTGAGE",playerId:"a",propertyId:1,mortgage:true});
    expect(frozen.notice).toBeTruthy();
    s=land(cash(s,"c",{cash:3500,position:36}),"c",[1,2]);
    expect(s.rentClaim).toMatchObject({ownerId:"b",amount:2000,propertyId:39});
    const had=p(s,"b").cash;
    const taxes=s.mayor!.seats.b!.bills;
    s=act(s,{type:"CLAIM_RENT",playerId:"b",claimId:s.rentClaim!.id});
    expect(p(s,"b").cash).toBe(had+2000);
    expect(s.mayor!.seats.b!.bills).toEqual(taxes);
    expect(recordRent(s,"b",5000)).toBe(s);
  });

  it("removes a captured house without payout, reduces later rent and preserves the damage after arrest", () => {
    let s = deed(wanted(), 39, "a");
    s.properties[39] = { ...s.properties[39]!, houses: 3, buildingCosts: [200, 150, 100] };
    s.bankHouses -= 3;
    s = cash(refuse(demand(s, 39)), "b", { cash: 800 });
    const before = land(cash(s, "c", { position: 36 }), "c", [1, 2]).rentClaim!;
    const remove = { type: "GANGSTER_DEMOLISH", playerId: "b", propertyId: 39 } as const;
    const after = act(s, remove);
    expect(s.properties[39]).toMatchObject({ houses: 3, buildingCosts: [200, 150, 100] });
    expect(after.properties[39]).toMatchObject({ ownerId: "a", houses: 2, buildingCosts: [200, 150] });
    expect(after.bankHouses).toBe(s.bankHouses + 1);
    expect(after.bankHotels).toBe(s.bankHotels);
    expect(after.players.map(player => player.cash)).toEqual(s.players.map(player => player.cash));
    const landed = land(cash(after, "c", { position: 36 }), "c", [1, 2]);
    expect(landed.rentClaim!.amount).toBeLessThan(before.amount);
    expect(landed.rentClaim!.ownerId).toBe("b");
    const arrested = act(landed, arrest(landed, 6));
    expect(arrested.properties[39]).toEqual(after.properties[39]);
    expect(arrested.rentClaim?.ownerId).toBe("a");
    expect(capturedBy(arrested, 39)).toBeUndefined();
    expect(reduceGame(turn(arrested, "b"), remove).notice).toBeTruthy();
  });

  it("returns a demolished hotel to the bank and rejects demolition outside the capture", () => {
    let s = deed(deed(wanted(), 37, "a", 5), 39, "a", 5);
    s.bankHotels -= 2;
    const remove = { type: "GANGSTER_DEMOLISH", playerId: "b", propertyId: 39 } as const;
    expect(reduceGame(s, remove).notice).toBeTruthy();
    s = refuse(demand(s, 39));
    expect(reduceGame(s, { ...remove, propertyId: 37 }).notice).toBeTruthy();
    expect(reduceGame(turn(s, "a"), remove).notice).toBeTruthy();
    expect(reduceGame(turn(s, "a"), { ...remove, playerId: "a" }).notice).toBeTruthy();
    expect(reduceGame(cash(s, "b", { inJail: true }), remove).notice).toBeTruthy();
    const after = act(s, remove);
    expect(after.properties[39]).toMatchObject({ ownerId: "a", houses: 0, buildingCosts: [] });
    expect(after.properties[37]?.houses).toBe(5);
    expect(after.bankHotels).toBe(s.bankHotels + 1);
    expect(after.bankHouses).toBe(s.bankHouses);
    expect(reduceGame(after, remove).notice).toBeTruthy();
  });

  it("uses one direct move, pays half rent and uses the better discount without collecting GO",()=>{
    const start=deed(cash(wanted(),"b",{position:37}),9,"a",5);
    const travel={type:"GANGSTER_TRAVEL",playerId:"b",propertyId:9} as const;
    const next=act(start,travel);
    expect(p(next,"b").cash).toBe(p(start,"b").cash);
    expect(next.rentClaim?.amount).toBe(300);
    expect(planPresentation(start,next).filter(frame=>frame.kind==="move")).toMatchObject([{route:[9]}]);
    const relief={...start,mayor:{...start.mayor!,policy:{kind:"rent-relief" as const,sponsorId:"a",district:"lightBlue" as const}}};
    expect(act(relief,travel).rentClaim?.amount).toBe(60);
    expect(reduceGame(next,travel).notice).toBeTruthy();
  });

  it("limits three demands and keeps payment, refusals and deadlines independent",()=>{
    let s=deed(deed(wanted(),1,"a"),6,"c");
    s.gangster!.wanted!.demandRounds = [1];
    expect(reduceGame(s,{type:"GANGSTER_DEMAND",playerId:"b",propertyId:1,amount:0}).notice).toBeTruthy();
    expect(reduceGame(s,{type:"GANGSTER_DEMAND",playerId:"b",propertyId:1,amount:50.5}).notice).toBeTruthy();
    s=demand(s,1,250);
    const before=p(s,"b").cash;
    s=act(s,{type:"GANGSTER_REPLY",playerId:"a",demandId:s.gangster!.wanted!.demand!.id,pay:true});
    expect(p(s,"b").cash).toBe(before+250);
    s=demand(s,6,50);
    s=act(s,{type:"GANGSTER_REPLY",playerId:"c",demandId:s.gangster!.wanted!.demand!.id,pay:true});
    expect(demandsRemaining(s)).toBe(0);
    expect(canDemand(gangsterTurn(s,2),"b")).toBe(false);
    expect(demand(gangsterTurn(s,3),6).gangster?.wanted?.demandRounds).toEqual([3]);
  });

  it("captures rent on the first refusal even when it is no longer the Gangster's turn", () => {
    const s = turn(demand(deed(wanted(),6,"c"),6,5000),"a");
    expect(s.gangster!.wanted!.demand!.amount).toBe(5000);
    const maxQuote = demand(deed(wanted(),6,"c"),6,Number.MAX_SAFE_INTEGER);
    expect(maxQuote.eventLog[0]!.text).toContain("₹9,00,71,99,25,47,40,991");
    const declined = refuse(s);
    expect(declined.activePlayerId).toBe("a");
    expect(declined.gangster!.wanted!.demand).toBeUndefined();
    expect(capturedBy(declined,6)).toBe("b");
    expect(declined.properties[6]!.ownerId).toBe("c");
    expect(capturedBy(s,6)).toBeUndefined();
  });

  it("captures the outstanding ransom deed if its owner ends their turn without answering", () => {
    const s = demand(deed(wanted(),6,"c"),6,120);
    const next = act({ ...turn(s,"c"), phase:"awaitingEndTurn" }, { type:"END_TURN", playerId:"c" });
    expect(next.gangster!.wanted!.demand).toBeUndefined();
    expect(capturedBy(next,6)).toBe("b");
  });

  it("protects the payer's whole portfolio without consuming a capture", () => {
    let s = demand(deed(deed(wanted(),6,"c"),8,"c"),6,250);
    const id = s.gangster!.wanted!.demand!.id;
    const before = p(s,"b").cash;
    s = act(s,{type:"GANGSTER_REPLY",playerId:"c",demandId:id,pay:true});
    expect(p(s,"b").cash).toBe(before+250);
    expect(s.gangster!.wanted!.captureRound).toBeUndefined();
    expect(gangsterDemandTarget(gangsterTurn(s,2),8)).toBeUndefined();
    expect(gangsterDemandTarget(gangsterTurn(s,3),8)).toBe("c");
  });

  it("makes AI pay a credible demand on a developed deed and decline an overpriced one", () => {
    const owner = cash(deed(deed(wanted(),39,"c",5),6,"c"), "c", { bot: true, botLevel: "pro" });
    expect(nextBotAction(demand(owner,39,150))).toMatchObject({type:"GANGSTER_REPLY", pay:true});
    expect(nextBotAction(demand(owner,6,150))).toMatchObject({type:"GANGSTER_REPLY", pay:false});
  });

  it("lets an arrested Gangster return once released if the comeback conditions still apply", () => {
    let s = cash(deed(wanted(),1,"b"), "b", { cash: 2500 });
    s = act(s, { type:"MORTGAGE", playerId:"b", propertyId:1, mortgage:true });
    s = act(s, arrest(s,6));
    expect(canBecomeGangster(turn(s,"b"),"b")).toBe(false);
    s = act(turn(s,"b"), { type:"PAY", playerId:"b", kind:"jailFine" });
    expect(canBecomeGangster(s,"b")).toBe(true);
    const redeemed = act(s, { type:"MORTGAGE", playerId:"b", propertyId:1, mortgage:false });
    expect(canBecomeGangster(redeemed,"b")).toBe(false);
    s = act(s, { type:"GANGSTER_ACTIVATE", playerId:"b" });
    expect(s.gangster!.wanted).toMatchObject({playerId:"b", captures:{}, refused:[]});
    expect(s.gangster!.used).toEqual(["b"]);
    expect(nextMayor(s,"a")).toBe("c");
  });

  it("enforces the warrant, limits a ruling Mayor to 1 attempt per term and arrests only on a six",()=>{
    let s=turn(refuse(demand(deed(wanted(),39,"a",5),39)),"a");
    s=act(s,{type:"GANGSTER_WARRANT",playerId:"c",wantedId:"b"});
    expect(mustAttemptArrest(s,"a")).toBe(true);
    expect(reduceGame(s,{type:"ROLL",playerId:"a",dice:[1,2]}).notice).toBeTruthy();
    const before=p(s,"a").cash;
    s=act(s,arrest(s,5));
    expect(p(s,"a").cash).toBe(before-100);
    expect(s.gangster?.wanted?.playerId).toBe("b");
    expect(s.gangster?.lastArrest).toMatchObject({die:5,caught:false});
    expect(canAttemptArrest(s,"a")).toBe(false);
    expect(reduceGame(s,arrest(s,6)).notice).toBeTruthy();
    // Even in Round 2 of the SAME Mayor term, Mayor 'a' cannot roll again.
    s=round(s,2);
    expect(canAttemptArrest(s,"a")).toBe(false);
    expect(reduceGame(s,arrest(s,6)).notice).toBeTruthy();
    // A new Mayor gets a fresh attempt.
    s={...s,mayor:{...s.mayor!,mayorId:"c",term:2,round:3,termStart:3}};
    s=land(cash(s,"c",{cash:4000,position:36}),"c",[1,2]);
    expect(s.rentClaim?.ownerId).toBe("b");
    s=cash(s,"b",{cash:800});
    expect(canAttemptArrest(s,"c")).toBe(true);
    s=act(s,{type:"GANGSTER_ARREST",playerId:"c",wantedId:"b",term:2,round:3,die:6});
    expect(s.activePlayerId).toBe("c");
    expect(s.phase).toBe("awaitingEndTurn");
    expect(s.rentClaim?.ownerId).toBe("a");
    expect(s.gangster?.wanted).toBeUndefined();
    expect(s.gangster?.used).toContain("b");
    expect(s.gangster?.lastArrest).toMatchObject({die:6,caught:true,fine:300});
    expect(p(s,"b")).toMatchObject({cash:500,inJail:true,position:10});
    expect(gangsterJailFee(p(s,"b"))).toBe(100);
    s=act(turn(s,"b"),{type:"PAY",playerId:"b",kind:"jailFine"});
    expect(p(s,"b")).toMatchObject({cash:400,inJail:false});
  });

  it("cannot arrest a Wanted Gangster while they are in Jail, and does not stall a warrant vote", () => {
    let s = turn(refuse(demand(deed(wanted(), 39, "a", 5), 39)), "a");
    s = act(s, { type: "GANGSTER_WARRANT", playerId: "c", wantedId: "b" });
    expect(mustAttemptArrest(s, "a")).toBe(true);
    // Put the Wanted Gangster into regular Jail (e.g., landed on Go To Jail / card / 3 doubles).
    const jailed = cash(s, "b", { inJail: true, position: 10 });
    expect(canAttemptArrest(jailed, "a")).toBe(false);
    expect(mustAttemptArrest(jailed, "a")).toBe(false);
    expect(reduceGame(jailed, arrest(jailed, 6)).notice).toBeTruthy();
    // Mayor 'a' is NOT soft-locked from rolling while the Gangster is in Jail.
    expect(act(jailed, { type: "ROLL", playerId: "a", dice: [1, 2] }).phase).toBe("awaitingMove");
    // Once the Gangster leaves Jail, the Mayor can arrest again.
    const released = cash(jailed, "b", { inJail: false });
    expect(canAttemptArrest(released, "a")).toBe(true);
    expect(act(released, arrest(released, 6)).gangster?.wanted).toBeUndefined();
  });

  it("turns a fine the Gangster cannot afford into ordinary debt and prevents jail re-activation",()=>{
    let s=turn(wanted(),"a");
    s=act(s,arrest(s,6));
    expect(s.phase).toBe("awaitingDebt");
    expect(s.debts?.[0]).toMatchObject({playerId:"b",amount:90,city:true});
    expect(s.gangster?.wanted).toBeUndefined();
    // Still in Jail -> cannot re-activate Gangster while in Jail even with negative balance.
    expect(canBecomeGangster(s,"b")).toBe(false);
  });

  it("evaluates Gangster qualification after crediting the incoming Mayor's ₹100 stipend at term rotation",()=>{
    let s=cash(cash(room(),"b",{cash:250}),"c",{cash:280});
    s={...s,mayor:{...s.mayor!,round:2,termStart:1}};
    for(const id of ["a","b","c"]) {
      s=act({...turn(s,id),phase:"awaitingEndTurn"},{type:"END_TURN",playerId:id});
    }
    expect(s.mayor?.mayorId).toBe("b");
    expect(p(s,"b").cash).toBe(350);
    expect(s.gangster?.qualifying.c).toBe(1);
    expect(canBecomeGangster(turn(s,"c"),"c")).toBe(true);
  });
});
