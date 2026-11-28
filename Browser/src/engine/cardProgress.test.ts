import { describe, expect, it } from "vitest";
import { CHANCE_CARDS } from "./board";
import { CLASSIC_CARDS, jailCardIndex } from "./classicCards";
import { cardChoices, rememberCard } from "./cardProgress";
import { createInitialState, reduceGame } from "./reducer";
import { makeCardDraws, prepareMoveCards } from "../network/cardDraws";
import type { CardDeck, GameAction, GameState } from "./types";

function room(mode: "classic" | "mayor" | "expanding") {
  let state = createInitialState("WEAL");
  state = reduceGame(state, { type: "JOIN", player: { id: "one", name: "One", color: "red" } });
  state = reduceGame(state, { type: "JOIN", player: { id: "two", name: "Two", color: "blue" } });
  if (mode === "expanding") return reduceGame(state, { type: "START", playerId: "one", firstPlayerId: "one" });
  state = reduceGame(state, { type: "SET_MODE", playerId: "one", mode, mayorClassic: mode === "mayor" ? true : undefined });
  const order = Array.from({ length: 16 }, (_, index) => index);
  return reduceGame(state, { type: "START", playerId: "one", firstPlayerId: "one", deckOrder: { chance: order, community: order },
    setupRolls: [[{ playerId: "one", dice: [6,6] }, { playerId: "two", dice: [1,2] }]] });
}

function approach(state: GameState, deck: CardDeck, playerId = "one") {
  const ready = { ...state, phase: "awaitingRoll" as const, activePlayerId: playerId,
    players: state.players.map(p => p.id === playerId ? { ...p, position: 0, inJail: false } : p),
    consecutiveDoubles: 0 };
  return reduceGame(ready, { type: "ROLL", playerId, dice: deck === "chance" ? [3,4] : [1,1] });
}

const move = (state: GameState): Extract<GameAction,{type:"MOVE_RESULT"}> => ({
  type: "MOVE_RESULT", playerId: state.pendingRoll!.playerId, rollId: state.pendingRoll!.id
});

describe("varied card draws", () => {
  it.each(["classic","mayor"] as const)("uses externally supplied randomness in %s and skips its previous fee on reload", mode => {
    let state = approach(room(mode),"chance");
    state.decks!.chance = [12,...state.decks!.chance.filter(i => i !== 12)];
    const first = reduceGame(state,{...move(state),cardEntropy:[0]});
    expect(first.card?.index).toBe(12);
    expect(first.players[0]!.cash).toBe(state.players[0]!.cash - 15);
    expect(reduceGame(state,{...move(state),cardEntropy:[0.5]}).card?.index).not.toBe(12);

    // Older checkpoints can recover the previous fee from the saved event log.
    const restored = JSON.parse(JSON.stringify(first));
    delete restored.cardProgress;
    state = approach(restored,"chance");
    state.decks!.chance = [12,...state.decks!.chance.filter(i => i !== 12)];
    const next = reduceGame(state,{...move(state),cardEntropy:[0]});
    expect(next.card?.index).not.toBe(12);
    const rivalRoll = approach(restored,"chance","two");
    expect(reduceGame(rivalRoll,{...move(rivalRoll),cardEntropy:[0]}).card).toMatchObject({deck:"chance",playerId:"two"});
  });

  it("treats identical railroad cards and identical Community Chest fees as one outcome per player", () => {
    let state = room("classic");
    state.cardProgress = rememberCard(state,"one","chance",CLASSIC_CARDS.chance,4);
    expect(cardChoices(state,"one","chance",CLASSIC_CARDS.chance,state.decks!.chance)).not.toContain(5);
    expect(cardChoices(state,"two","chance",CLASSIC_CARDS.chance,state.decks!.chance)).toContain(5);
    state.cardProgress = rememberCard(state,"one","community",CLASSIC_CARDS.community,2);
    expect(cardChoices(state,"one","community",CLASSIC_CARDS.community,state.decks!.community)).not.toContain(11);
    expect(cardChoices(state,"one","community",CLASSIC_CARDS.community,state.decks!.community)).toContain(10);
  });

  it("does not select a Classic jail card while held and releases it into the available pool", () => {
    let state = room("classic");
    state.decks!.chance = [8,...state.decks!.chance.filter(i => i !== 8)];
    state = approach(state,"chance");
    state = reduceGame(state,move(state));
    const jailCard = jailCardIndex("chance");
    expect(state.decks!.chance).not.toContain(jailCard);
    expect(cardChoices(state,"two","chance",CLASSIC_CARDS.chance,state.decks!.chance)).not.toContain(jailCard);
    state = {...state,phase:"awaitingRoll",players:state.players.map(p => p.id === "one" ? {...p,inJail:true} : p)};
    state = reduceGame(state,{type:"PAY",playerId:"one",kind:"jailCard",deck:"chance"});
    expect(cardChoices(state,"two","chance",CLASSIC_CARDS.chance,state.decks!.chance)).toContain(jailCard);
  });

  it.each([["chance",5],["community",2]] as const)("prepares new Expanding %s cards at the server and avoids the old fee", (deck,index) => {
    let state = approach(room("expanding"),deck);
    state = reduceGame(state,{...move(state),cardDraws:[{deck,index}]});
    const rolled = approach(JSON.parse(JSON.stringify(state)),deck);
    const prepared = prepareMoveCards(rolled,{...move(rolled),cardDraws:[{deck,index}]});
    const next = reduceGame(rolled,prepared);
    expect(next.notice).toBeUndefined();
    expect(next.card?.index).not.toBe(index);
  });

  it("uses the full Expanding Chance pool before a player's old fee can repeat", () => {
    let state = room("expanding");
    const seen = new Set<number>();
    for (let i=0; i<CHANCE_CARDS.length; i++) {
      const rolled = approach(state,"chance");
      const cardDraws = makeCardDraws(rolled,rolled.players[0]!,() => 0);
      expect(seen.has(cardDraws[0]!.index)).toBe(false);
      seen.add(cardDraws[0]!.index);
      state = reduceGame(rolled,{...move(rolled),cardDraws});
      expect(state.notice).toBeUndefined();
    }
    expect(seen.size).toBe(CHANCE_CARDS.length);
  });
});
