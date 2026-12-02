import {it,expect,vi} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import MobileLobby from './MobileLobby';
import BotLobbyControls from './BotLobbyControls';
import {createInitialState,reduceGame} from '../engine/reducer';

const host=()=>reduceGame(createInitialState('BOTS'),{type:'JOIN',player:{id:'h',name:'Human',color:'red'}});
it('offers AI beside invitations on an empty mobile seat',()=>{
  const html=renderToStaticMarkup(createElement(MobileLobby,{game:host(),localId:'h',isHost:true,sendAction:vi.fn(),onCopy:vi.fn(),copied:false,colorPicker:null}));
  expect(html).toContain('Add AI');expect(html).toContain('Invite friend');expect(html).toContain('ADD AI OR INVITE FRIEND');
});
it('labels the AI style, allows starting with one human, and reserves removal for the host',()=>{
  const game=reduceGame(host(),{type:'ADD_BOT',playerId:'h'});game.mode='classic';
  const props={game,localId:'h',isHost:true,sendAction:vi.fn(),onCopy:vi.fn(),copied:false,colorPicker:null};
  const html=renderToStaticMarkup(createElement(MobileLobby,props));expect(html).toContain('AI PLAYER');expect(html).toContain('Balanced');expect(html).toContain('Remove AI Mira');expect(html).toContain('START GAME');
  const peer=renderToStaticMarkup(createElement(MobileLobby,{...props,localId:'friend',isHost:false}));expect(peer).not.toContain('Remove AI Mira');expect(peer).not.toContain('>Add AI<');
});
it('includes an AI option in the desktop lobby and disables adding at six seats',()=>{
  let game=host();for(let i=0;i<5;i++)game=reduceGame(game,{type:'ADD_BOT',playerId:'h'});
  const html=renderToStaticMarkup(createElement(BotLobbyControls,{game,localId:'h',sendAction:vi.fn()}));expect(html).toContain('Add AI player');expect(html).toContain('disabled');expect(html).toContain('Remove AI Zoya');
});

it('enables the Mayor selector only after the new lobby has saved its defaults', () => {
  const state = host();
  const props = { game: state, localId: 'h', isHost: true, sendAction: vi.fn(), onCopy: vi.fn(), copied: false, colorPicker: null };
  const button = (options: typeof props & { configuringMap?: boolean }) =>
    renderToStaticMarkup(createElement(MobileLobby, options)).match(/<button[^>]*>Mayor<\/button>/)?.[0];
  expect(button(props)).toContain('disabled');
  const classic = reduceGame(state, { type: 'SET_MODE', playerId: 'h', mode: 'classic' });
  expect(button({ ...props, game: classic, configuringMap: true })).toContain('disabled');
  expect(button({ ...props, game: classic })).not.toContain('disabled');
});

it('exposes the pre-game AI voice language selector in desktop and mobile lobbies and enforces host-only SET_BOT_LANGUAGE', () => {
  const lobby = host();
  const hindi = reduceGame(lobby, { type: 'SET_BOT_LANGUAGE', playerId: 'h', language: 'hi-IN' });
  expect(hindi.botLanguage).toBe('hi-IN');
  const guestBlocked = reduceGame(hindi, { type: 'SET_BOT_LANGUAGE', playerId: 'other', language: 'en-IN' });
  expect(guestBlocked.botLanguage).toBe('hi-IN');
  expect(guestBlocked.notice).toContain('Only the host');

  const desktopHtml = renderToStaticMarkup(createElement(BotLobbyControls, { game: hindi, localId: 'h', sendAction: vi.fn() }));
  expect(desktopHtml).toContain('AI language');
  expect(desktopHtml).toContain('Hindi / Hinglish');
  expect(desktopHtml).toContain('aria-pressed="true"');

  const mobileHtml = renderToStaticMarkup(createElement(MobileLobby, {
    game: hindi, localId: 'h', isHost: true, sendAction: vi.fn(), onCopy: vi.fn(), copied: false, colorPicker: null
  }));
  expect(mobileHtml).toContain('AI: Hindi');
  expect(mobileHtml).toContain('AI: English');
});
