import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { nextBotAction } from "./bots";
import { createInitialState, reduceGame } from "./reducer";
import { advanceCityRound, cityAuctionBacking, cityPolicyAvailable, mayorCanGrantLoan, newTerm, projectCityState, reserveLevy } from "./mayor";
import { availableCityFunds, cityPrice, nextMayorFine, nextReportFee, reportableMayors } from "./cityFinance";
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

  it("returns the money plus doubling fines when caught and leaves the reporter's balance intact",()=>{
    let s=draw(room(),100);
    const bBefore=cash(s,"b");
    s=report(s,"b");
    expect(cash(s,"b")).toBe(bBefore);
    expect(s.mayor?.treasury).toBe(500);
    expect(s.mayor?.finance?.diverted).toEqual({});
    expect(nextMayorFine(s.mayor!.finance!,"a")).toBe(200);
    expect(nextReportFee(s.mayor!.finance!,"b")).toBe(350);
    expect(nextReportFee(s.mayor!.finance!,"c")).toBe(200);
    s=advanceCityRound(s);
    s=draw(s,50);
    s=advanceCityRound(s);
    expect(s.mayor?.mayorId).toBe("b");
    const cBefore=cash(s,"c");
    s=report(s,"c");
    expect(cash(s,"c")).toBe(cBefore);
    expect(s.mayor?.treasury).toBe(700);
    expect(nextMayorFine(s.mayor!.finance!,"a")).toBe(400);
    expect(nextReportFee(s.mayor!.finance!,"c")).toBe(350);
    s={...s,mayor:newTerm(s.mayor!,"a")};
    expect(nextMayorFine(s.mayor!.finance!,"a")).toBe(400);
  });

  it("keeps this round’s reserve levy spent after the Mayor switches projects", () => {
    let state = player(player(room(), "b", { cash: 4800 }), "c", { cash: 500 });
    const propose = (policy: "wealth" | "rent-relief") => ({
      type: "CITY_PROPOSE", playerId: "a", term: 1, policy,
      ...(policy === "rent-relief" ? { district: "brown" as const } : {})
    } as const);

    state = apply(state, propose("wealth"));
    expect(cash(state,"b")).toBe(4500);
    // Simulate loading a room that applied its levy before it tracked the spend separately.
    const { reserveLevyRound, ...savedDesk } = state.mayor!;
    state = apply({ ...state, mayor: savedDesk }, propose("rent-relief"));
    expect(state.mayor!.reserveLevyRound).toBe(state.mayor!.round);
    expect(cityPolicyAvailable(projectCityState(state,"a"),"wealth")).toBe(false);
    const repeated = reduceGame(state, propose("wealth"));
    expect(repeated.notice).toContain("available city project");
    expect(cash(repeated,"b")).toBe(4500);

    state = advanceCityRound(state);
    expect(cityPolicyAvailable(projectCityState(state,"a"),"wealth")).toBe(true);
    expect(cash(apply(state, propose("wealth")),"b")).toBe(4200);
  });

  it("raises the reporter's next fee by 75% for either outcome and across Mayor changes", () => {
    let s = room();
    expect(nextReportFee(s.mayor!.finance!, "b", 1)).toBe(350);
    s = report(s, "b", "a");
    expect(cash(s, "b")).toBe(1300);
    expect(nextReportFee(s.mayor!.finance!, "b")).toBe(350);
    expect(nextReportFee(s.mayor!.finance!, "b", 1)).toBe(612.5);
    s = advanceCityRound(s);
    s = draw(s, 50);
    s = report(s, "b", "a");
    expect(cash(s, "b")).toBe(1300);
    expect(nextReportFee(s.mayor!.finance!, "b")).toBe(612.5);
    s = advanceCityRound(s);
    s = { ...s, mayor: newTerm(s.mayor!, "c") };
    s = report(s, "b", "c");
    expect(cash(s, "b")).toBe(687.5);
    expect(s.eventLog[0]?.text).toContain("₹612.50");
    expect(nextReportFee(s.mayor!.finance!, "b")).toBe(1071.88);
    s = advanceCityRound(s);
    s = { ...s, mayor: newTerm(s.mayor!, "a") };
    s = draw(s, 40);
    s = player(player(s, "a", { cash: 10 }), "b", { cash: 3 });
    s = report(s, "b", "a");
    expect(s.phase).toBe("awaitingDebt");
    expect(cash(s, "b")).toBe(3);
    expect(s.debts?.map(d => [d.playerId, d.amount])).toEqual([["a", 230]]);
    expect(s.eventLog[0]?.text).toContain("at no cost");
    expect(nextReportFee(s.mayor!.finance!, "b")).toBe(1875.79);
    expect(nextReportFee(s.mayor!.finance!, "c")).toBe(200);
  });

  it("rejects a simultaneous report filed against a stale audit without charging a fine", () => {
    const dirty=draw(room(),75);
    const checked=apply(dirty,{type:"CITY_REPORT_MAYOR",playerId:"b",targetId:"a",expectedReview:0});
    const stale=reduceGame(checked,{type:"CITY_REPORT_MAYOR",playerId:"c",targetId:"a",expectedReview:0});
    expect(stale.notice).toContain("just reviewed");
    expect(stale.mayor?.finance?.reported.c).toBeUndefined();
    expect(nextReportFee(stale.mayor!.finance!,"c")).toBe(200);
    expect(cash(stale,"c")).toBe(cash(checked,"c"));
  });

  it("puts an unpaid cleared report fee or guilty restitution in the responsible player's debt queue",()=>{
    const initial=room();
    let clean=report(initial,"b");
    expect(cash(clean,"b")).toBe(cash(initial,"b")-200);
    expect(clean.mayor?.treasury).toBe(600);
    const repeated = reduceGame(clean,{type:"CITY_REPORT_MAYOR",playerId:"b",targetId:"a"});
    expect(repeated.notice).toBeTruthy();
    expect(nextReportFee(repeated.mayor!.finance!,"b")).toBe(350);
    expect(cash(repeated,"b")).toBe(cash(clean,"b"));
    const short = report(player(initial,"b",{cash:25}),"b");
    expect(short.phase).toBe("awaitingDebt");
    expect(short.debts).toMatchObject([{playerId:"b",amount:175,city:true}]);
    expect(short.mayor?.treasury).toBe(425);
    clean=report(player(draw(room(),175),"a",{cash:15}),"b");
    expect(clean.phase).toBe("awaitingDebt");
    expect(clean.debts?.[0]).toMatchObject({playerId:"a",amount:260,city:true});
    expect(cash(clean,"b")).toBe(1500);
    expect(clean.mayor?.treasury).toBe(240);
    expect(mayorCanGrantLoan(clean,"a",240)).toBe(false);
    expect(reduceGame(clean,{type:"CITY_GRANT_LOAN",playerId:"a",term:1,targetId:"a",amount:240}).notice).toBeTruthy();
  });

  it("keeps every non-own balance private even during debt while preserving rescue loan eligibility",()=>{
    let s=player(room(),"a",{cash:100});
    s=draw(s,200);
    s={...s,phase:"awaitingDebt",players:s.players.map(p=>p.id==="a"?{...p,cash:-200}:p),
      debts:[{playerId:"a",creditorId:"b",amount:200,reason:"rent",rent:true}]};
    expect(projectCityState(s,"a").players.find(p=>p.id==="a")).toMatchObject({cash:-200});
    expect(projectCityState(s,"a").players.find(p=>p.id==="a")?.cashHidden).toBeUndefined();
    expect(projectCityState(s,"b").players.find(p=>p.id==="a")).toMatchObject({cash:0,cashHidden:true});
    expect(projectCityState(s,undefined).players.find(p=>p.id==="a")).toMatchObject({cash:0,cashHidden:true});
    expect(projectCityState(s,"a").debts?.[0]?.amount).toBe(200);
    expect(projectCityState(s,"b").debts?.[0]).toMatchObject({playerId:"a",amount:200});
    for (const viewer of ["c", undefined]) {
      const wireState = JSON.parse(JSON.stringify(projectCityState(s, viewer)));
      expect(wireState.debts[0]).toMatchObject({ playerId: "a", creditorId: "b" });
      expect(wireState.debts[0]).not.toHaveProperty("amount");
    }
    const cAsMayor={...s,mayor:{...s.mayor!,mayorId:"c"}};
    expect(mayorCanGrantLoan(projectCityState(cAsMayor,"c"),"a",200)).toBe(true);
  });

  it("hides rival balances, auction backing lists, gangster qualification, and levy targets across views",()=>{
    let s=createInitialState("PRIV");
    for(const [id,color] of [["a","red"],["b","blue"],["c","green"]] as const) {
      s=apply(s,{type:"JOIN",player:{id,name:id,color}});
    }
    s=apply(s,{type:"SET_MODE",playerId:"a",mode:"mayor",mayorClassic:true,gangsterEnabled:true,financeEnabled:true});
    s=apply(s,{type:"START",playerId:"a",firstPlayerId:"a",deckOrder:{chance:order,community:order},
      setupRolls:[[{playerId:"a",dice:[6,6]},{playerId:"b",dice:[4,5]},{playerId:"c",dice:[2,3]}]]});
    s=player(player(player(s,"a",{cash:900}),"b",{cash:2600}),"c",{cash:350});
    s={...s,
      gangster:{...s.gangster!,qualifying:{c:1}},
      auction:{id:99,propertyId:6,landingPlayerId:"a",currentBid:0,eligiblePlayerIds:["a","b","c"],passedPlayerIds:[],
        cityBacking:{limit:200,playerIds:["c"]}}};

    const viewA=projectCityState(s,"a");
    const viewB=projectCityState(s,"b");
    const viewC=projectCityState(s,"c");
    const spectator=projectCityState(s,undefined);

    // Every player sees only their own exact cash; rivals and spectators receive cash: 0, cashHidden: true.
    expect(viewA.players.map(p=>[p.id,p.cash,Boolean(p.cashHidden)])).toEqual([["a",900,false],["b",0,true],["c",0,true]]);
    expect(viewB.players.map(p=>[p.id,p.cash,Boolean(p.cashHidden)])).toEqual([["a",0,true],["b",2600,false],["c",0,true]]);
    expect(viewC.players.map(p=>[p.id,p.cash,Boolean(p.cashHidden)])).toEqual([["a",0,true],["b",0,true],["c",350,false]]);
    expect(spectator.players.map(p=>[p.id,p.cash,Boolean(p.cashHidden)])).toEqual([["a",0,true],["b",0,true],["c",0,true]]);

    // Auction cityBacking keeps limit (for treasury math) while hiding eligible playerIds from non-eligible viewers.
    expect(viewC.auction?.cityBacking).toEqual({limit:200,playerIds:["c"]});
    expect(viewA.auction?.cityBacking).toEqual({limit:200,playerIds:[]});
    expect(viewB.auction?.cityBacking).toEqual({limit:200,playerIds:[]});
    expect(spectator.auction?.cityBacking).toEqual({limit:200,playerIds:[]});
    expect(availableCityFunds(viewA)).toBe(200);

    // Gangster qualification is private to the qualifying seat.
    expect(viewC.gangster?.qualifying).toEqual({c:1});
    expect(viewA.gangster?.qualifying).toEqual({});
    expect(viewB.gangster?.qualifying).toEqual({});
    expect(spectator.gangster?.qualifying).toEqual({});

    // Cash Reserve Levy signals readiness only to the sitting Mayor without leaking who qualifies or how much.
    expect(reserveLevy(viewA)).toBeUndefined();
    expect(viewA.mayor?.reserveLevyReady).toBe(true);
    expect(cityPolicyAvailable(viewA,"wealth")).toBe(true);
    expect(viewB.mayor?.reserveLevyReady).toBeUndefined();
    expect(spectator.mayor?.reserveLevyReady).toBeUndefined();

    // Enacting Cash Reserve Levy collects immediately on server and cannot be spammed twice in the same round.
    const clean={...s,auction:undefined};
    const levied=apply(clean,{type:"CITY_PROPOSE",playerId:"a",term:1,policy:"wealth"});
    expect(cash(levied,"b")).toBe(2380);
    expect(projectCityState(levied,"a").mayor?.reserveLevyReady).toBeUndefined();
    expect(cityPolicyAvailable(levied,"wealth")).toBe(false);
    expect(reduceGame(levied,{type:"CITY_PROPOSE",playerId:"a",term:1,policy:"wealth"}).notice).toBeTruthy();
    const nextRound=advanceCityRound(levied);
    expect(cityPolicyAvailable(nextRound,"wealth")).toBe(true);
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
