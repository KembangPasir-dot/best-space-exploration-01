// Far Signal — bootstrap. One job: wire the canvas, the input, the
// HUD and the game together, run the loop, and keep the canvas sized
// to the window (with devicePixelRatio handled).

import { Game } from './game.js';
import { Input } from './input.js';
import { Hud } from './hud.js';

const params = new URLSearchParams(window.location.search);
const seedParam = params.get('seed') || undefined;
const shotParam = params.get('shot') || undefined;

const canvas = document.getElementById('game');
const input = new Input(canvas);
const game = new Game(canvas, null, { seed: seedParam, shot: shotParam });
const hud = new Hud(game);
game.hud = hud;
// Staged screenshot mode (?shot=): compose the scene now that the HUD
// exists — _stageShot logs through the HUD, so it cannot run in the
// constructor before the HUD is attached.
if (game.shot) game._stageShot(game.shot);

input.onFirstGesture = () => game.sound.ensure();

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  game.renderer.resize(w, h, dpr);
  game.renderer.buildBackground(game.seed, w, h);
  hud.layout(w, h);
}

let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(resize, 120);
});
resize();

// Buttons.
document.getElementById('btn-start').addEventListener('click', () => {
  const seedInput = document.getElementById('seed-input');
  if (seedInput && seedInput.value.trim()) {
    game.seedText = seedInput.value.trim().slice(0, 24);
  }
  game.startGame();
});
document.getElementById('btn-retry').addEventListener('click', () => game.retry());
document.getElementById('btn-again').addEventListener('click', () => {
  game._resetRun();
});
document.getElementById('btn-mute').addEventListener('click', () => {
  game.sound.ensure();
  game.sound.setMuted(!game.sound.muted);
  hud.setMuted(game.sound.muted);
});
document.getElementById('btn-map').addEventListener('click', () => {
  if (game.state === 'system' || game.state === 'map') {
    game.state = game.state === 'system' ? 'map' : 'system';
  }
});
document.getElementById('btn-jump').addEventListener('click', () => {
  if (game.state === 'map') game.jumpTo(game.selectedSystem);
});

// Mute key and quick map key are handled in the loop via Input; the
// sound object is also toggled here for the button.
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  game.update(dt, input);
  game.draw();
  input.endFrame();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Test hook: the playtest driver reads state and drives the game
// through this object. It changes nothing about normal play.
window.__farSignal = {
  game,
  state: () => game.state,
  resources: () => ({ fuel: game.fuel, energy: game.energy, hull: game.hull }),
  system: () => game.system.name,
  discoveries: () => game.discoveries,
  codex: () => game.codex.map((e) => e.text),
};
