import {botStyle} from '../engine/bots';
import type {GameAction,GameState} from '../engine/types';

const BOT_LANG_OPTIONS: ReadonlyArray<{ value: NonNullable<GameState["botLanguage"]>; label: string; title: string }> = [
  { value: 'auto', label: 'Auto', title: 'Auto (Hindi & English)' },
  { value: 'hi-IN', label: 'Hindi', title: 'Hindi / Hinglish' },
  { value: 'en-IN', label: 'English', title: 'English' },
];

export default function BotLobbyControls({game,localId,sendAction,disabled=false}:{game:GameState;localId:string;disabled?:boolean;sendAction:(action:GameAction)=>void}){
  const host=game.players[0]?.id===localId;
  const botLanguage = game.botLanguage ?? 'auto';
  return <div className="bot-lobby-controls" aria-label="AI players">
    <p>Play with friends, AI, or both. At least 2 players in total.</p>
    <div className="bot-language-picker" role="group" aria-label="AI voice language">
      <span className="bot-language-label">AI language</span>
      <div className="bot-language-options">
        {BOT_LANG_OPTIONS.map(option => (
          <button
            key={option.value}
            type="button"
            className="bot-language-option"
            title={option.title}
            disabled={!host || disabled}
            aria-pressed={botLanguage === option.value}
            onClick={() => sendAction({ type: 'SET_BOT_LANGUAGE', playerId: localId, language: option.value })}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
    {host&&<div className="bot-lobby-buttons">
      <button type="button" disabled={disabled || game.players.length>=6} onClick={()=>sendAction({type:'ADD_BOT',playerId:localId})}>+ Add AI player</button>
      <button type="button" disabled={disabled || game.players.length>=6} onClick={()=>sendAction({type:'ADD_BOT',playerId:localId,level:'pro'})}>+ Add Pro AI</button>
    </div>}
    {game.players.filter(p=>p.bot).map(p=><div className="bot-lobby-row" key={p.id}><span>{p.name} · {botStyle(p).name}</span>{host&&<button type="button" disabled={disabled} onClick={()=>sendAction({type:'REMOVE_BOT',playerId:localId,botId:p.id})} aria-label={`Remove ${p.name}`}>Remove</button>}</div>)}
  </div>;
}
