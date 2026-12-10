export const PUBLIC_STUDIO_URL = 'https://divanshuattri123-dot.github.io/TableTalk3D/';
export const PUBLIC_GAME_URL = import.meta.env.VITE_PUBLIC_GAME_URL || PUBLIC_STUDIO_URL + 'play.html';
export const CHATGPT_GAME_URL = 'https://tabletalk3d.divanshuattri123.chatgpt.site/';

export function legacyRoomDestination(href: string) {
  const current = new URL(href);
  if (!current.searchParams.has('room')) return undefined;
  const destination = new URL('./play.html', current);
  destination.search = current.search;
  destination.hash = current.hash;
  return destination.href;
}

export function roomCodeFromSearch(search: string) {
  const room = new URLSearchParams(search).get('room')?.toUpperCase() ?? '';
  return /^[A-Z]{4}$/.test(room) ? room : '';
}

export function roomShareUrl(room: string, href: string, packaged = import.meta.env.VITE_PACKAGED_APP === 'true') {
  const url = new URL(packaged ? PUBLIC_GAME_URL : href);
  url.search = new URLSearchParams({ room }).toString(); url.hash = '';
  return url.href;
}
export function nativeMobileShell() {
  if (typeof window === 'undefined') return false;
  const bridge = (window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return bridge?.isNativePlatform?.() === true;
}
export function isPackagedHome(packaged = import.meta.env.VITE_PACKAGED_APP === 'true', nativeShell = nativeMobileShell()) {
  return packaged || nativeShell;
}
