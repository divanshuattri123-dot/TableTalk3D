import { expect, it } from 'vitest';
import { isPackagedHome, legacyRoomDestination, roomCodeFromSearch, roomShareUrl, PUBLIC_GAME_URL } from './platform';
it('shares public room links from installed apps, never private app origins', () => {
  for (const origin of ['tabletalk://game/?build=old', 'https://localhost/index.html']) expect(roomShareUrl('ABCD', origin, true)).toBe(PUBLIC_GAME_URL + '?room=ABCD');
});
it('retains browser and local-development links outside the app', () => {
  expect(roomShareUrl('WXYZ', 'http://127.0.0.1:5173/?room=OLD&build=old#old', false)).toBe('http://127.0.0.1:5173/?room=WXYZ');
});
it('routes packaged builds and native mobile shells to the packaged home while keeping browser builds on browser home', () => {
  expect(isPackagedHome(true, false)).toBe(true);
  expect(isPackagedHome(false, true)).toBe(true);
  expect(isPackagedHome(false, false)).toBe(false);
});
it('identifies room links that should go straight to the table', () => {
  expect(roomCodeFromSearch('?room=abcd&build=latest')).toBe('ABCD');
  for (const search of ['', '?build=latest', '?room=AS1D', '?room=SHORT']) {
    expect(roomCodeFromSearch(search)).toBe('');
  }
});
it('forwards legacy room URLs under the Pages base path and at the site root', () => {
  for (const base of ['https://example.com/TableTalk3D/', 'https://example.com/']) {
    const query = '?room=abcd&build=old&note=a%20b#seat';
    expect(legacyRoomDestination(base + query)).toBe(base + 'play.html' + query);
    expect(legacyRoomDestination(base + 'index.html' + query)).toBe(base + 'play.html' + query);
    expect(legacyRoomDestination(base + '?room=wrong')).toBe(base + 'play.html?room=wrong');
    expect(legacyRoomDestination(base + '?build=latest')).toBeUndefined();
  }
});
