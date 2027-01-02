import { createGame } from './game.js';

const boot = window.PeakShiftBoot, canvas = document.getElementById('stage');
let game = null, starting = false, carried = null, patience = 0;

async function launch(resume = null) {
  if (starting) return;
  starting = true;
  try {
    game = await createGame(canvas, boot.progress, resume);
    window.PeakShift = game; carried = null; game.engine.setPaused(true);      // hold the rider until the curtain lifts
    boot.progress(0.98, 'Checking offline play', 'offline'); await boot.offline();
    boot.progress(1, 'Drop in', 'go'); await new Promise((r) => setTimeout(r, 260)); if (!resume) game.cameras.intro();
    if (game.mode === 'ride') game.engine.setPaused(false);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      boot.done();
      if (resume || document.hidden) game?.actions.pause();      // hand control back when the rider is ready
    }));
  } catch (err) {
    console.error(err);
    boot.fail(/webgl/i.test(String(err)) ? 'This device or browser has no WebGL 2, which the game needs.' : 'The game could not start.');
  } finally { starting = false; }
}

/* Phones reclaim the GPU from apps in the background. Free the old session, then rebuild it and carry the run on. */
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  if (starting) { boot.fail('The graphics driver stopped while loading.'); return; }
  if (!game) return;
  carried = game.snapshot(); game.dispose(); game = window.PeakShift = null;
  boot.show('Restoring the graphics');
  patience = setTimeout(() => boot.fail('The graphics driver stopped the game. Your records are saved.'), 12000);
});
canvas.addEventListener('webglcontextrestored', () => { clearTimeout(patience); if (carried) launch(carried); });

launch();
