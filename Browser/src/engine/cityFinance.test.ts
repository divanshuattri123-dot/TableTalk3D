import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { nextBotAction } from "./bots";
import { createInitialState, reduceGame } from "./reducer";
import { advanceCityRound, cityAuctionBacking, mayorCanGrantLoan, newTerm, projectCityState } from "./mayor";
import { availableCityFunds, cityPrice, nextMayorFine, reportableMayors } from "./cityFinance";
import { cityTileEffect } from "../view/palette";
import type { GameAction, GameState, Player } from "./types";

const order = Array.from({length:16},(_,index)=>index);
function room(finance = true) {
  let state=createInitialState("FUND");
  for(const [id,color] of [["a","red"],["b","blue"],["c","green"]]) {
    state=apply(state,{type:"JOIN",player:{id:id!,name:id!,color:color!}});
  }
  state=apply(state,{type:"SET_MODE",playerId:"a",mode:"mayor",mayorClassic:true,financeEnabled:finance ? true : undefined});
  return apply(state,{type:"START",playerId:"a",firstPlayerId:"a",deckOrder:{chance:order,community:order},
    setupRolls:[[{playerId:"a",dice:[6,6]},{playerId:"b",dice:[4,5]},{playerId:"c",dice:[2,3]}]]});
}
function apply(state:GameState,action:GameAction) {
  const next=reduceGame(state,action);
  expect(next.notice,action.type).toBeUndefined();
  return next;
}
const cash=(s:GameState,id:string)=>s.players.find(player=>player.id===id)!.cash;
const player=(s:GameState,id:string,patch:Partial<Player>):GameState=>({...s,players:s.players.map(p=>p.id===id?{...p,...patch}:p)});
const budget=(s:GameState,program:"deeds"|"buildings",amount:number)=>apply(s,{
  type:"CITY_FUND_PROGRAM",playerId:s.mayor!.mayorId,term:s.mayor!.term,program,budget:amount
});
const draw=(s:GameState,amount:number)=>apply(s,{
  type:"CITY_FUND_YOURSELF",playerId:s.mayor!.mayorId,term:s.mayor!.term,amount
});
const report=(s:GameState,playerId:string,targetId="a")=>apply(s,{type:"CITY_REPORT_MAYOR",playerId,targetId});
const purchase=(s:GameState,position:number):GameState=>({...s,activePlayerId:"b",phase:"awaitingBuy",pendingPurchase:{playerId:"b",propertyId:position}});
const deed=(s:GameState,position:number,houses:0|4):GameState=>({...s,properties:{...s.properties,[position]:{ownerId:"b",houses,mortgaged:false}}});

describe("City Hall funds",()=>{
  it("enables the new budget only in rooms started with the feature",()=>{
    const oldRoom=room(false);
    expect(oldRoom.mayor?.finance).toBeUndefined();
    expect(projectCityState(oldRoom,"b").mayor?.treasury).toBe(400);
    expect(room().mayor?.finance?.budgets).toEqual({deeds:0,buildings:0});
  });

  it("pays exactly 30% for a bank deed, keeps the programme solvent and rejects a stale low price",()=>{
    const before=budget(room(),"deeds",30);
    expect(before.mayor?.treasury).toBe(370);
    const first=purchase(before,3);
    const result=apply(first,{type:"BUY",playerId:"b",propertyId:3,quotedPrice:42});
    expect(result.properties[3]?.ownerId).toBe("b");
    expect(cash(result,"b")).toBe(cash(first,"b")-42);
    expect(result.mayor?.finance?.budgets.deeds).toBe(12);
    expect(before.mayor?.finance?.budgets.deeds).toBe(30);
    expect(cityPrice(result,"deeds",60)).toEqual({price:60,subsidy:0});
    const next=purchase(result,1);
    const rejected=reduceGame(next,{type:"BUY",playerId:"b",propertyId:1,quotedPrice:42});
    expect(rejected.notice).toContain("price changed");
    expect(cash(rejected,"b")).toBe(cash(next,"b"));
    expect(rejected.properties[1]?.ownerId).toBeUndefined();
  });

  it("covers half of a house and hotel and bases building refunds on cash actually paid",()=>{
    let s=budget(deed(deed(room(),1,0),3,0),"buildings",50);
    const initial=cash(s,"b");
    s=apply(s,{type:"BUILD",playerId:"b",propertyId:1,operation:"build",quotedPrice:25});
    expect(cash(s,"b")).toBe(initial-25);
    expect(s.properties[1]?.buildingCosts).toEqual([25]);
    expect(s.mayor?.finance?.budgets.buildings).toBe(25);
    const sold=apply(s,{type:"BUILD",playerId:"b",propertyId:1,operation:"sell"});
    expect(cash(sold,"b")-cash(s,"b")).toBe(12.5);
    s=deed(deed(s,1,4),3,4);
    s=apply(s,{type:"BUILD",playerId:"b",propertyId:1,operation:"build",quotedPrice:25});
    expect(s.properties[1]?.houses).toBe(5);
    expect(s.properties[1]?.buildingCosts?.at(-1)).toBe(25);
    expect(s.mayor?.finance?.budgets.buildings).toBe(0);
  });

  it("protects funded programmes and auction backing from emergency loans and private withdrawals",()=>{
    let s=budget(budget(room(),"deeds",170),"buildings",110);
    s={...s, auction:{id:1,propertyId:6,landingPlayerId:"b",currentBid:0,eligiblePlayerIds:["b"],passedPlayerIds:[],
      cityBacking:{limit:100,playerIds:["b"]}}};
    expect(availableCityFunds(s)).toBe(20);
    expect(mayorCanGrantLoan(s,"b",21)).toBe(false);
    expect(draw(s,21).mayor?.treasury).toBe(120);
    expect(draw(s,20).mayor?.treasury).toBe(100);
    const refund=budget(s,"deeds",0);
    expect(refund.mayor?.treasury).toBe(290);
    expect(refund.mayor?.finance?.budgets.deeds).toBe(0);
  });

  it("keeps publicly promised auction backing steady through a private withdrawal", () => {
    let s=player(room(),"a",{cash:380});
    s=apply(s,{type:"CITY_PROPOSE",playerId:"a",term:1,policy:"credit"});
    expect(availableCityFunds(s)).toBe(200);
    s=draw(s,200);
    expect(availableCityFunds(s)).toBe(0);
    s={...s,phase:"awaitingAuction",auction:{id:1,propertyId:6,landingPlayerId:"a",currentBid:0,
      eligiblePlayerIds:["a","b"],passedPlayerIds:[]}};
    expect(cityAuctionBacking(s)).toEqual({limit:200,playerIds:["a"]});
  });

  it("keeps the non-actor and spectator snapshots identical after private spending, including the journal index",()=>{
    const initial={...room(),notice:"An earlier public notice."};
    const secret=reduceGame(initial,{type:"CITY_FUND_YOURSELF",playerId:"a",term:1,amount:75});
    expect(cash(secret,"a")).toBe(cash(initial,"a")+75);
    expect(secret.mayor?.treasury).toBe(325);
    expect(secret.nextEventId).toBe(initial.nextEventId);
    for(const id of ["b","c",undefined]) expect(projectCityState(secret,id)).toEqual(projectCityState(initial,id));
    expect(projectCityState(secret,"a").mayor?.finance?.diverted).toEqual({a:75});
    expect(projectCityState(secret,"a").mayor?.finance?.privateFeedback?.a).toMatch(/₹75/);
  });

  it("returns the money plus doubling fines when caught, even after the Mayor rotates",()=>{
    let s=draw(room(),100);
    s=report(s,"b");
    expect(s.mayor?.treasury).toBe(500);
    expect(s.mayor?.finance?.diverted).toEqual({});
    expect(nextMayorFine(s.mayor!.finance!,"a")).toBe(200);
    s=advanceCityRound(s);
    s=draw(s,50);
    s=advanceCityRound(s);
    expect(s.mayor?.mayorId).toBe("b");
    s=report(s,"c");
    expect(s.mayor?.treasury).toBe(700);
    expect(nextMayorFine(s.mayor!.finance!,"a")).toBe(400);
    s={...s,mayor:newTerm(s.mayor!,"a")};
    expect(nextMayorFine(s.mayor!.finance!,"a")).toBe(400);
  });

  it("rejects a simultaneous report filed against a stale audit without charging a fine", () => {
    const dirty=draw(room(),75);
    const checked=apply(dirty,{type:"CITY_REPORT_MAYOR",playerId:"b",targetId:"a",expectedReview:0});
    const stale=reduceGame(checked,{type:"CITY_REPORT_MAYOR",playerId:"c",targetId:"a",expectedReview:0});
    expect(stale.notice).toContain("just reviewed");
    expect(stale.mayor?.finance?.reported.c).toBeUndefined();
    expect(cash(stale,"c")).toBe(cash(checked,"c"));
  });

  it("charges ₹200 for a clean report and keeps unpaid restitution in the debt queue",()=>{
    const initial=room();
    let clean=report(initial,"b");
    expect(cash(clean,"b")).toBe(cash(initial,"b")-200);
    expect(clean.mayor?.treasury).toBe(600);
    expect(reduceGame(clean,{type:"CITY_REPORT_MAYOR",playerId:"b",targetId:"a"}).notice).toBeTruthy();
    clean=report(player(draw(room(),175),"a",{cash:15}),"b");
    expect(clean.phase).toBe("awaitingDebt");
    expect(clean.debts?.[0]).toMatchObject({playerId:"a",amount:260,city:true});
    expect(clean.mayor?.treasury).toBe(240);
    expect(mayorCanGrantLoan(clean,"a",240)).toBe(false);
    expect(reduceGame(clean,{type:"CITY_GRANT_LOAN",playerId:"a",term:1,targetId:"a",amount:240}).notice).toBeTruthy();
  });

  it("keeps negative debt balances aligned with public debt without leaking private withdrawals",()=>{
    let s=player(room(),"a",{cash:100});
    s=draw(s,200);
    s={...s,phase:"awaitingDebt",players:s.players.map(p=>p.id==="a"?{...p,cash:-200}:p),
      debts:[{playerId:"a",creditorId:"b",amount:200,reason:"rent",rent:true}]};
    expect(projectCityState(s,"b").players.find(p=>p.id==="a")?.cash).toBe(-200);
    expect(projectCityState(s,undefined).players.find(p=>p.id==="a")?.cash).toBe(-200);
  });

  it("records rotated Mayors in newTerm and floors paise balances for AI Mayor self-loans",()=>{
    const rotated=newTerm(room().mayor!,"b");
    expect(rotated.finance?.mayors).toEqual(["a","b"]);
    expect(reportableMayors({...room(),mayor:rotated},"c").map(p=>p.id)).toEqual(["a","b"]);
    let ai=player(budget(room(),"buildings",12.5),"a",{bot:true,botLevel:"pro",cash:112.5});
    expect(availableCityFunds(ai)).toBe(387.5);
    const action=nextBotAction(ai);
    expect(action).toMatchObject({type:"CITY_GRANT_LOAN",playerId:"a",targetId:"a"});
    expect(Number.isSafeInteger(action?.type==="CITY_GRANT_LOAN"?action.amount:NaN)).toBe(true);
  });

  it("gives captured deeds visual priority while maintaining purple and black for ordinary permits",()=>{
    expect(cityTileEffect(false,false,true)).toBe("gangster-capture");
    expect(cityTileEffect(false,true,true)).toBe("gangster-rent-relief");
    expect(cityTileEffect(true,true,true)).toBe("gangster-rent-relief");
    expect(cityTileEffect(true,true)).toBe("city-policy-overlap");
    expect(cityTileEffect(true,false)).toBe("permit-pause");
  });

  it("sets explicit dark foreground colors on light City Finance and Gangster cards inside City Hall",()=>{
    const financeCss=readFileSync(new URL("../view/cityFinance.css",import.meta.url),"utf8");
    const gangsterCss=readFileSync(new URL("../view/gangster.css",import.meta.url),"utf8");
    expect(financeCss).toMatch(/\.city-finance-program,\s*\.city-finance-private,\s*\.city-finance-report\s*\{[^}]*color:\s*#1b3a2b/);
    expect(financeCss).toMatch(/\.city-finance-private\s*\{[^}]*color:\s*#4d2027/);
    expect(gangsterCss).toMatch(/\.city-modal\s+\.gangster-heading\s+h3[^{]*\{[^}]*color:\s*#431d25/);
  });
});
