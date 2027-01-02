import { ORDER, SPECS, isWing } from './specs.js';
import { ICONS } from './icons.js';

const $ = (id) => document.getElementById(id), N = ORDER.length, STEP = Math.PI * 2 / N, R1 = 99, R0 = 47;

/** The gear wheel. Hold the button and slide to a slot, or tap once to leave it open and tap a slot.
    While it is open the world almost stops; letting go on a slot changes the ride. */
export function createWheel({ choose, sound, setOpen, signal }) {
  const root = $('wheel'), art = $('wheelArt'), slots = []; let open = false, at = -1, now = 'bike', latched = false;
  const polar = (r, a) => `${(Math.sin(a) * r).toFixed(2)} ${(-Math.cos(a) * r).toFixed(2)}`;
  art.innerHTML = ORDER.map((id, i) => {
    const a = i * STEP, gap = 0.9, g1 = STEP / 2 - gap / R1, g0 = STEP / 2 - gap / R0, k = 0.97, r = 74;
    return `<g class="slot" data-id="${id}" style="--x:${(Math.sin(a) * 5).toFixed(2)}px;--y:${(-Math.cos(a) * 5).toFixed(2)}px"><path class="cell" d="M${polar(R0, a - g0)}L${polar(R1, a - g1)}A${R1} ${R1} 0 0 1 ${polar(R1, a + g1)}L${polar(R0, a + g0)}A${R0} ${R0} 0 0 0 ${polar(R0, a - g0)}Z"/><g class="mark" transform="translate(${polar(r, a).replace(' ', ',')}) scale(${k}) translate(-12,-12)">${ICONS[id]}</g></g>`;
  }).join('');
  slots.push(...art.querySelectorAll('.slot'));
  const list = $('wheelList'); list.innerHTML = ORDER.map((id) => `<button type="button" data-id="${id}">${SPECS[id].title}</button>`).join('');       // the same choice for screen readers and switch control

  function mark(i) {
    if (i === at) return; at = i; slots.forEach((s, k) => s.classList.toggle('on', k === i)); const id = i < 0 ? now : ORDER[i], s = SPECS[id];
    $('wheelName').textContent = s.label; $('wheelNote').textContent = i < 0 ? 'Riding now' : s.note; if (i >= 0) { sound('notch'); navigator.vibrate?.(6); }
  }
  /** Which slot lies under a screen point: -1 in the hub or well outside. */
  function hit(x, y, loose = false) {
    const b = art.getBoundingClientRect(), half = b.width / 2, dx = (x - b.left - half) / half * 100, dy = (y - b.top - half) / half * 100, d = Math.hypot(dx, dy);
    if (d < R0 * 0.72 || d > (loose ? 175 : 128)) return -1; return Math.round(((Math.atan2(dx, -dy) + Math.PI * 2) % (Math.PI * 2)) / STEP) % N;
  }
  function show(id) {
    if (open) return false; open = true; latched = false; now = id; at = -2; root.hidden = false; slots.forEach((s) => s.classList.toggle('now', s.dataset.id === id)); mark(-1); void root.offsetWidth; root.classList.add('on'); sound('wheel', true); setOpen(true); return true;
  }
  function close(pick = null) {
    if (!open) return; open = false; root.classList.remove('on'); setTimeout(() => { if (!open) root.hidden = true; }, 180); sound('wheel', false); setOpen(false); if (pick && pick !== now) choose(pick);
  }
  root.addEventListener('pointerdown', (e) => { if (!open || e.target.closest('#wheelList')) return; e.preventDefault(); latched = true; root.setPointerCapture(e.pointerId); mark(hit(e.clientX, e.clientY)); }, { signal });
  root.addEventListener('pointermove', (e) => { if (open && (e.buttons || e.pointerType === 'mouse')) mark(hit(e.clientX, e.clientY, true)); }, { signal });
  root.addEventListener('pointerup', (e) => { if (!open || e.target.closest('#wheelList')) return; const i = hit(e.clientX, e.clientY, true), b = art.getBoundingClientRect(), inside = Math.hypot(e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2) < b.width * 0.5; if (i >= 0) close(ORDER[i]); else if (!inside) close(); }, { signal });
  list.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) close(b.dataset.id); }, { signal });
  return {
    get open() { return open; }, show, close, isWing,
    drag(x, y) { if (open) mark(hit(x, y, true)); },
    /** The button was let go: pick the slot under the thumb, or stay open after a plain tap. */
    release(x, y, moved) { if (!open) return; const i = moved ? hit(x, y, true) : -1; if (i >= 0) close(ORDER[i]); else if (moved) close(); else latched = true; },
    step(d) { if (open) mark((((at < 0 ? ORDER.indexOf(now) : at) + d) % N + N) % N); },
    accept() { close(at >= 0 ? ORDER[at] : null); },
    get latched() { return latched; },
    dispose() { open = false; root.hidden = true; root.classList.remove('on'); art.innerHTML = ''; list.innerHTML = ''; },
  };
}
