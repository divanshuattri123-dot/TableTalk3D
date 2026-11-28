import { describe, expect, it } from "vitest";
import { createInitialState, reduceGame } from "./reducer";
import { advanceCityRound, cityPublicCash, nextMayor, recordRent } from "./mayor";
import { canBecomeGangster, capturedBy, gangsterDemandTerms, gangsterJailFee, mustAttemptArrest, updateGangsterQualification } from "./gangster";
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
  s.gangster={...s.gangster!,qualifying:{b:2}};
  return act(s,{type:"GANGSTER_ACTIVATE",playerId:"b"});
}
function demand(s:GameState, propertyId:number, amount=120) {
  return act(s,{type:"GANGSTER_DEMAND",playerId:"b",propertyId,amount});
}
function refuse(s:GameState) {
  const d=s.gangster!.wanted!.demand!;
  return act(s,{type:"GANGSTER_REPLY",playerId:d.targetId,demandId:d.id,pay:false});
}
function take(s:GameState,propertyId:number) {
  const d=s.gangster!.wanted!.refused.find(entry=>entry.propertyId===propertyId)!;
  return act(s,{type:"GANGSTER_CAPTURE",playerId:"b",demandId:d.id});
}
function finalDemand(s: GameState, propertyId: number) {
  const amount = gangsterDemandTerms(s, propertyId)?.finalAmount;
  expect(amount).toBeDefined();
  return demand(s, propertyId, amount);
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

  it("qualifies a seat across two completed rounds and excludes it from future Mayor terms",()=>{
    let s=cash(turn(room(),"c"),"c",{cash:240});
    expect(canBecomeGangster(s,"c")).toBe(false);
    s=advanceCityRound(s);
    expect(s.gangster?.qualifying.c).toBe(1);
    s=advanceCityRound(s);
    expect(canBecomeGangster(s,"c")).toBe(true);
    const before=structuredClone(s);
    const next=act(s,{type:"GANGSTER_ACTIVATE",playerId:"c"});
    expect(s).toEqual(before);
    expect(nextMayor(next,"b")).toBe("a");
    expect(next.gangster?.used).toEqual(["c"]);
    const taxClean=updateGangsterQualification(s,player=>cityPublicCash(s,player));
    expect(taxClean.gangster?.qualifying.c).toBe(2);
    const under500=advanceCityRound(deed(deed(cash(room(),"c",{cash:379}),1,"c"),3,"c"));
    expect(under500.gangster?.qualifying.c).toBe(1);
    const exact500=advanceCityRound(deed(deed(cash(room(),"c",{cash:380}),1,"c"),3,"c"));
    expect(exact500.gangster?.qualifying.c).toBeUndefined();
    let fiveDeeds=cash(room(),"c",{cash:100});
    for(const id of [1,3,6,8,9]) fiveDeeds={...fiveDeeds,properties:{...fiveDeeds.properties,[id]:{ownerId:"c",houses:0,mortgaged:true}}};
    expect(advanceCityRound(fiveDeeds).gangster?.qualifying.c).toBe(1);
    const sixDeeds={...fiveDeeds,properties:{...fiveDeeds.properties,11:{ownerId:"c",houses:0 as const,mortgaged:true}}};
    expect(advanceCityRound(sixDeeds).gangster?.qualifying.c).toBeUndefined();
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
    s=take(refuse(finalDemand(gangsterTurn(s,2),1)),1);
    s=refuse(demand(s,3));
    s=refuse(finalDemand(gangsterTurn(s,3),3));
    const blocked=reduceGame(s,{type:"GANGSTER_CAPTURE",playerId:"b",demandId:s.gangster!.wanted!.refused[0]!.id});
    expect(blocked.notice).toBeTruthy();
    s=take(gangsterTurn(s,4),3);
    s=refuse(demand(s,39));
    s=refuse(finalDemand(gangsterTurn(s,5),39));
    s=take(gangsterTurn(s,6),39);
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
    let s=deed(deed(deed(wanted(),1,"a"),3,"a"),6,"c");
    s=refuse(demand(s,1));
    s=refuse(demand(s,3));
    s=demand(s,6,150);
    const before=p(s,"b").cash;
    s=act(s,{type:"GANGSTER_REPLY",playerId:"c",demandId:s.gangster!.wanted!.demand!.id,pay:true});
    expect(p(s,"b").cash).toBe(before+150);
    expect(reduceGame(round(s,2),{type:"GANGSTER_DEMAND",playerId:"b",propertyId:6,amount:119}).notice).toBeTruthy();
    expect(demand(round(s,3),6).gangster?.wanted?.demandRounds).toEqual([3]);
  });

  it("requires two warnings on different turns and makes an unanswered demand a refusal", () => {
    let s = demand(deed(wanted(), 6, "c"), 6, 120);
    const endOwnerTurn = (state: GameState) =>
      act({ ...turn(state, "c"), phase: "awaitingEndTurn" }, { type: "END_TURN", playerId: "c" });
    s = endOwnerTurn(s);
    expect(s.gangster!.wanted!.demand).toBeUndefined();
    const first = s.gangster!.wanted!.refused[0]!;
    expect(first.final).toBeUndefined();
    expect(reduceGame(turn(s,"b"), { type: "GANGSTER_CAPTURE", playerId: "b", demandId: first.id }).notice).toBeTruthy();
    expect(gangsterDemandTerms(s,6)).toBeUndefined();

    s = gangsterTurn(s,2);
    expect(gangsterDemandTerms(s,6)?.finalAmount).toBe(180);
    expect(reduceGame(s, { type: "GANGSTER_DEMAND", playerId: "b", propertyId: 6, amount: 120 }).notice).toBeTruthy();
    s = endOwnerTurn(finalDemand(s,6));
    expect(s.gangster!.wanted!.refused[0]!).toMatchObject({ final: true, amount: 180 });
    expect(capturedBy(take(gangsterTurn(s,3),6),6)).toBe("b");
  });

  it("protects the payer's whole portfolio and clears earlier refusals after payment", () => {
    let s = refuse(demand(deed(deed(wanted(),6,"c"),8,"c"),6));
    s = finalDemand(gangsterTurn(s,2),6);
    const id = s.gangster!.wanted!.demand!.id;
    const before = p(s,"b").cash;
    s = act(s,{type:"GANGSTER_REPLY",playerId:"c",demandId:id,pay:true});
    expect(p(s,"b").cash).toBe(before+180);
    expect(s.gangster!.wanted!.refused).toEqual([]);
    expect(gangsterDemandTerms(gangsterTurn(s,3),8)).toBeUndefined();
    expect(gangsterDemandTerms(gangsterTurn(s,4),8)).toEqual({targetId:"c"});
  });

  it("makes AI pay a credible demand on a developed deed and decline an overpriced one", () => {
    const owner = cash(deed(deed(wanted(),39,"c",5),6,"c"), "c", { bot: true, botLevel: "pro" });
    expect(nextBotAction(demand(owner,39,150))).toMatchObject({type:"GANGSTER_REPLY", pay:true});
    expect(nextBotAction(demand(owner,6,150))).toMatchObject({type:"GANGSTER_REPLY", pay:false});
  });

  it("lets an arrested Gangster return once released if the comeback conditions still apply", () => {
    let s = cash(deed(wanted(),1,"b"), "b", { cash: 1200 });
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

  it("enforces the warrant, charges the miss once, then arrests without changing the unrelated active turn",()=>{
    let s=refuse(demand(deed(wanted(),39,"a",5),39));
    s=take(refuse(finalDemand(gangsterTurn(s,2),39)),39);
    s=turn(s,"a");
    s=act(s,{type:"GANGSTER_WARRANT",playerId:"c",wantedId:"b"});
    expect(mustAttemptArrest(s,"a")).toBe(true);
    expect(reduceGame(s,{type:"ROLL",playerId:"a",dice:[1,2]}).notice).toBeTruthy();
    const before=p(s,"a").cash;
    s=act(s,arrest(s,3));
    expect(p(s,"a").cash).toBe(before-100);
    expect(reduceGame(s,arrest(s,4)).notice).toBeTruthy();
    s=land(cash(round(s,3),"c",{cash:4000,position:36}),"c",[1,2]);
    expect(s.rentClaim?.ownerId).toBe("b");
    s=cash(s,"b",{cash:800});
    s=act(s,arrest(s,4));
    expect(s.activePlayerId).toBe("c");
    expect(s.phase).toBe("awaitingEndTurn");
    expect(s.rentClaim?.ownerId).toBe("a");
    expect(s.gangster?.wanted).toBeUndefined();
    expect(s.gangster?.used).toContain("b");
    expect(p(s,"b")).toMatchObject({cash:250,inJail:true,position:10});
    expect(gangsterJailFee(p(s,"b"))).toBe(100);
    s=act(turn(s,"b"),{type:"PAY",playerId:"b",kind:"jailFine"});
    expect(p(s,"b")).toMatchObject({cash:150,inJail:false});
  });

  it("turns a fine the Gangster cannot afford into ordinary debt",()=>{
    let s=turn(wanted(),"a");
    s=act(s,arrest(s,6));
    expect(s.phase).toBe("awaitingDebt");
    expect(s.debts?.[0]).toMatchObject({playerId:"b",amount:340,city:true});
    expect(s.gangster?.wanted).toBeUndefined();
  });

  it("evaluates Gangster qualification after crediting the incoming Mayor's ₹100 stipend at term rotation",()=>{
    let s=cash(cash(room(),"b",{cash:250}),"c",{cash:280});
    s={...s,mayor:{...s.mayor!,round:2,termStart:1},gangster:{...s.gangster!,qualifying:{c:1}}};
    for(const id of ["a","b","c"]) {
      s=act({...turn(s,id),phase:"awaitingEndTurn"},{type:"END_TURN",playerId:id});
    }
    expect(s.mayor?.mayorId).toBe("b");
    expect(p(s,"b").cash).toBe(350);
    expect(s.gangster?.qualifying.c).toBe(2);
    expect(canBecomeGangster(turn(s,"c"),"c")).toBe(true);
  });
});
