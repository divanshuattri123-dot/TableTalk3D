import { usesClassicRules } from "../engine/rules";
import {CHANCE_CARDS,COMMUNITY_CARDS,classicPosition,getTile,railroadPositions} from '../engine/board';
import {cardChoices,rememberCard} from '../engine/cardProgress';
import type {CardDraw,GameAction,GameState,Player} from '../engine/types';
import {randomIndex,randomUnit} from './random';

export function makeCardDraws(state:GameState,player:Player,pick=(size:number)=>randomIndex(size)):CardDraw[]{
  if(usesClassicRules(state)||!state.pendingRoll)return [];
  const draws:CardDraw[]=[];
  let preview = state;
  let position = (player.position + state.pendingRoll.total) % state.boardSize;
  for(let depth=0;depth<4;depth++){
    const tile=getTile(position,state.boardSize);if(tile.kind!=='chance'&&tile.kind!=='community')break;
    const deck = tile.kind, cards = deck === 'chance' ? CHANCE_CARDS : COMMUNITY_CARDS;
    const choices = cardChoices(preview, player.id, deck, cards, cards.map((_, index) => index));
    const index = choices[pick(choices.length)];
    if (index === undefined) break;
    draws.push({deck,index});
    preview = {...preview,cardProgress:rememberCard(preview,player.id,deck,cards,index)};
    const effect = cards[index]!.effect;
    if(effect.kind==='moveTo')position=classicPosition(effect.position,state.boardSize);
    else if(effect.kind==='moveRelative')position=(position+effect.spaces+state.boardSize)%state.boardSize;
    else if(effect.kind==='nearestRailroad')position=railroadPositions(state.boardSize).find(id=>id>position)??railroadPositions(state.boardSize)[0]!;
    else break;
  }
  return draws;
}

export function prepareMoveCards(state: GameState, action: GameAction): GameAction {
  if (action.type !== "MOVE_RESULT" || state.phase !== "awaitingMove" || state.pendingRoll?.playerId !== action.playerId) return action;
  const player = state.players.find(candidate => candidate.id === action.playerId);
  if (!player) return action;
  const destination = getTile((player.position + state.pendingRoll.total) % state.boardSize, state.boardSize);
  if (usesClassicRules(state)) {
    // A move can draw more than once, such as a Chance card moving back to Community Chest.
    const cardEntropy = destination.kind === "chance" || destination.kind === "community"
      ? Array.from({ length: 8 }, () => randomUnit())
      : undefined;
    return { ...action, cardEntropy };
  }
  return { ...action, cardDraws: makeCardDraws(state, player) };
}
