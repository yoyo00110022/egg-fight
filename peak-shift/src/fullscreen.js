const root = document.documentElement;
const current = () => document.fullscreenElement || document.webkitFullscreenElement || null;
const standalone = () => matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone === true;
const apple = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Enters or leaves full screen. Call it from a tap. Resolves to a line of help when the browser cannot do it, else null. */
export async function toggleFullscreen() {
  if (current()) { try { await (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch { /* already left */ } return null; }
  const enter = root.requestFullscreen || root.webkitRequestFullscreen;
  if (enter) {
    try { await enter.call(root, { navigationUI: 'hide' }); return null; } catch { /* refused by the browser or the frame it runs in */ }
  }
  if (standalone()) return 'Already running full screen';
  return apple() ? 'For full screen on iPhone: tap Share, then Add to Home Screen' : 'This browser blocked full screen. Install the game to play without bars';
}

export function watchFullscreen(fn, signal) {
  const tell = () => fn(!!current()); for (const type of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(type, tell, { signal }); tell();
}
