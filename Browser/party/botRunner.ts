import {nextBotAction} from '../src/engine/bots';
import type {GameState} from '../src/engine/types';
import {rollDice} from '../src/network/random';
import {prepareMoveCards} from '../src/network/cardDraws';
import {planPresentation} from '../src/presentation/plan';

export const hasBotDecision=(state:GameState)=>Boolean(nextBotAction(state));
export function chooseBotAction(state:GameState){
  const action=nextBotAction(state,rollDice());
  return action?.type==='MOVE_RESULT'?prepareMoveCards(state,{...action,rollId:state.pendingRoll?.id}):action;
}
export function botThinkDelay(previous:GameState|undefined,state:GameState,variation=0){
  const animation=previous?planPresentation(previous,state).reduce((sum,frame)=>sum+frame.duration,0):state.phase==='awaitingMove'?1900:0;
  const humanRentClaim = state.phase === "awaitingRoll" && state.rentClaim &&
    state.players.some(player => player.id === state.activePlayerId && player.bot && !player.bankrupt) &&
    state.players.some(player => player.id === state.rentClaim!.ownerId && !player.bot && !player.bankrupt);
  // An automatic roll can expire a human's claim before they can act on their phone.
  const consideringTrade = state.phase === "awaitingTradeResponse" && state.players.some(player =>
    player.id === state.pendingTrade?.toPlayerId && player.botLevel === "pro");
  const wanted = state.gangster?.wanted, demand = wanted?.demand;
  const humanRansomReply = state.phase === "awaitingDebt" && demand && state.debts?.[0]?.playerId === wanted?.playerId &&
    demand.id !== previous?.gangster?.wanted?.demand?.id &&
    state.players.some(player => player.id === wanted?.playerId && player.bot) &&
    state.players.some(player => player.id === demand.targetId && !player.bot && !player.bankrupt);
  // Give the human a chance to answer before an AI liquidates or declares bankruptcy.
  const minimum = humanRansomReply ? 10000 : humanRentClaim ? 6000 : consideringTrade ? 1650 : 900;
  return Math.min(14000,Math.max(minimum,animation+450))+variation;
}
