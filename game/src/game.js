// Far Signal — the game itself. One job: the state machine, the
// physics, the scanning, the jumps, the win and the loss. Rendering
// lives in render.js, sound in audio.js, the galaxy in world.js.

import { buildGalaxy, jumpCost, systemDistance } from './world.js';
import { Renderer } from './render.js';
import { SoundBank } from './audio.js';
import { hashSeed } from './rng.js';

const SHOT_SEED = '7';

export class Game {
  constructor(canvas, hud, opts) {
    this.canvas = canvas;
    this.hud = hud;
    this.opts = opts || {};
    this.renderer = new Renderer(canvas);
    this.sound = new SoundBank();
    this.seedText = this.opts.seed || String(Math.floor(100000 + Math.random() * 900000));
    this.seed = hashSeed(this.seedText);
    this.galaxy = buildGalaxy(this.seed);
    this.renderer.buildBackground(this.seed, 1280, 720);

    this.state = 'title';
    this.prevState = null;
    this.fuel = 100;
    this.energy = 100;
    this.hull = 100;
    this.currentSystem = 0;
    this.codex = [];
    this.discoveries = 0;
    this.jumps = 0;
    this.startedAt = null;
    this.elapsed = 0;
    this.probe = { x: -380, y: 220, vx: 0, vy: 0, angle: 0 };
    this.cam = { x: 0, y: 0, zoom: 1 };
    this.scan = null;
    this.particles = [];
    this.asteroids = [];
    this.selectedSystem = 1;
    this.signalDelta = '';
    this.toast = '';
    this.toastTimer = 0;
    this.shake = 0;
    this.flareTimer = 9;
    this.flareWarn = 0;
    this.endingBeat = 0;
    this.endingTimer = 0;
    this.tutorialStep = 0;
    this.invuln = 0;
    this.mapHover = -1;
    this.shot = this.opts.shot || null;
    this.endingStats = null;
    this.won = false;
    this.dead = false;

    this._enterSystem(0, true);
    // NOTE: _stageShot is NOT called here — it logs through the HUD,
    // which main.js attaches after construction. main.js calls it once
    // the HUD exists. (Calling it here crashed ?shot=map/system/ending
    // with hud=null while ?shot=title silently worked.)
  }

  // ---- derived values -------------------------------------------------

  get system() {
    return this.galaxy.systems[this.currentSystem];
  }

  get source() {
    return this.galaxy.systems[this.galaxy.sourceIndex];
  }

  signalStrength() {
    const here = this.system;
    const maxD = systemDistance(this.galaxy.systems[0], this.source);
    const d = systemDistance(here, this.source);
    return Math.max(0.04, 1 - d / maxD);
  }

  // ---- logging ---------------------------------------------------------

  log(text, kind) {
    this.codex.unshift({ text, kind: kind || 'info', at: this._clock() });
    if (this.codex.length > 40) this.codex.pop();
    if (this.hud) this.hud.log(this.codex);
  }

  _clock() {
    const s = Math.floor(this.elapsed);
    const m = Math.floor(s / 60);
    return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  say(text) {
    this.toast = text;
    this.toastTimer = 3.2;
    if (this.hud) this.hud.toast(text);
  }

  // ---- flow ------------------------------------------------------------

  startGame() {
    this.sound.ensure();
    this.state = 'map';
    this.startedAt = performance.now();
    this.log('Probe away. The signal repeats, patient as a heartbeat.', 'story');
    this.log('Helios Gate mapped. Fuel 100. Follow the signal outward.', 'info');
    this.say('Follow the signal — jump to the next system.');
  }

  _enterSystem(index, first) {
    this.currentSystem = index;
    const sys = this.system;
    this.probe = { x: -380, y: 220, vx: 30, vy: 0, angle: 0 };
    this.cam = { x: this.probe.x, y: this.probe.y, zoom: 1 };
    this.scan = null;
    this.asteroids = [];
    const belt = sys.hazards.find((h) => h.kind === 'asteroids');
    if (belt) {
      for (let i = 0; i < belt.count; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = belt.belt + (Math.random() - 0.5) * 70;
        this.asteroids.push({
          x: Math.cos(a) * r,
          y: Math.sin(a) * r,
          r: 4 + Math.random() * 7,
          rot: Math.random() * Math.PI,
          spin: (Math.random() - 0.5) * 0.6,
          phase: Math.random() * Math.PI * 2,
        });
      }
    }
    if (!first) {
      this.log(`Arrived: ${sys.name}. ${sys.blurb}`, 'info');
    }
  }

  jumpTo(index) {
    const from = this.system;
    const to = this.galaxy.systems[index];
    const cost = jumpCost(from, to);
    if (this.fuel < cost) {
      this.say(`Not enough fuel — jump needs ${cost}, you have ${Math.floor(this.fuel)}. Scan a fuel cache first.`);
      this.sound.blip(180, 0.2, 'sawtooth', 0.15);
      return false;
    }
    const before = systemDistance(from, this.source);
    const after = systemDistance(to, this.source);
    this.fuel -= cost;
    this.jumps += 1;
    this.sound.jump();
    this.signalDelta = after < before ? 'stronger' : 'weaker';
    this._enterSystem(index, false);
    this.state = 'system';
    this.say(`Jump complete. Signal growing ${this.signalDelta}.`);
    this.log(`Jumped to ${to.name} (−${cost} fuel). Signal ${this.signalDelta}.`, 'info');
    return true;
  }

  // ---- scanning --------------------------------------------------------

  nearestScannable() {
    const sys = this.system;
    let best = null;
    let bestD = 1e9;
    for (const p of sys.planets) {
      if (p.scanned) continue;
      const px = Math.cos(p.angle) * p.orbit;
      const py = Math.sin(p.angle) * p.orbit;
      const d = Math.hypot(this.probe.x - px, this.probe.y - py) - p.size;
      if (d < bestD) {
        bestD = d;
        best = { kind: 'planet', planet: p, x: px, y: py, dist: d, key: 'planet:' + p.id };
      }
    }
    if (sys.anomaly && !sys.anomaly.scanned) {
      const d = Math.hypot(this.probe.x - sys.anomaly.x, this.probe.y - sys.anomaly.y) - sys.anomaly.radius;
      if (d < bestD) {
        bestD = d;
        best = { kind: 'anomaly', x: sys.anomaly.x, y: sys.anomaly.y, dist: d, key: 'anomaly' };
      }
    }
    return best && bestD < 90 ? best : null;
  }

  completeScan(target) {
    this.discoveries += 1;
    this.sound.discovery();
    this._burst(target.x, target.y, '#7ef2d8', 26);
    if (target.kind === 'anomaly') {
      this.system.anomaly.scanned = true;
      this._beginEnding();
      return;
    }
    const p = target.planet;
    p.scanned = true;
    this.log(`${p.name} scanned — ${p.discovery}`, 'scan');
    if (p.isCache) {
      this.fuel = Math.min(100, this.fuel + 30);
      this.log(`Fuel cache on ${p.name}: +30 fuel.`, 'good');
      this.say(`Fuel cache found — +30 fuel.`);
    } else {
      this.energy = Math.min(100, this.energy + 25);
    }
    if (p.isClue) {
      this.log(`Signal clue: ${p.clue}`, 'clue');
    }
  }

  _beginEnding() {
    this.state = 'ending';
    this.endingBeat = 0;
    this.endingTimer = 0;
    this.won = true;
    this.endingStats = {
      time: this._clock(),
      jumps: this.jumps,
      discoveries: this.discoveries,
      seed: this.seedText,
    };
    this.log('The Veil Relay answers. The signal was never a warning.', 'story');
  }

  destroyProbe() {
    this.dead = true;
    this.state = 'lose';
    this._burst(this.probe.x, this.probe.y, '#ff6a5e', 40);
    this.sound.damage();
  }

  retry() {
    this.hull = 60;
    this.dead = false;
    this.state = 'system';
    this._enterSystem(this.currentSystem, true);
    this.say('Probe rebuilt. Hull 60. Keep going.');
  }

  // ---- particles -------------------------------------------------------

  _burst(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 30 + Math.random() * 90;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.6 + Math.random() * 0.7,
        max: 1.3,
        color,
        size: 1.5 + Math.random() * 2.5,
      });
    }
  }

  // ---- update ----------------------------------------------------------

  update(dt, input) {
    this.renderer.time += dt;
    if (this.state === 'title' || this.state === 'ending' || this.state === 'lose') {
      this._updateAmbient(dt);
    }
    if (this.toastTimer > 0) this.toastTimer -= dt;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 2.2);
    if (this.invuln > 0) this.invuln -= dt;
    // Staged screenshot mode (?shot=): hold the composed state exactly
    // as _stageShot set it — no physics, no input, no scan clearing.
    // The render loop still runs, so stars twinkle and planets glow.
    if (this.shot) return;
    if (this.state === 'system' || this.state === 'map') this.elapsed += dt;

    if (input.wasPressed('m') && (this.state === 'system' || this.state === 'map')) {
      this.state = this.state === 'system' ? 'map' : 'system';
      this.sound.blip(660, 0.1, 'sine', 0.1);
    }
    if (input.wasPressed('escape') && this.state !== 'title') {
      this.prevState = this.state;
      this.state = this.state === 'paused' ? this.prevState || 'system' : 'paused';
    }
    if (this.state === 'paused' && input.wasPressed('escape')) {
      this.state = this.prevState || 'system';
    }

    if (this.state === 'title') {
      if (input.wasPressed('enter', ' ') || input.mouse.clicked) this.startGame();
      return;
    }
    if (this.state === 'ending') {
      this.endingTimer += dt;
      if (this.endingTimer > 4.5 && this.endingBeat < 2) {
        this.endingBeat += 1;
        this.endingTimer = 0;
      }
      if (input.wasPressed('enter', 'r') && this.endingBeat >= 2) {
        this._resetRun();
      }
      return;
    }
    if (this.state === 'lose') {
      if (input.wasPressed('r', 'enter')) this.retry();
      return;
    }
    if (this.state === 'paused') return;
    if (this.state === 'map') {
      this._updateMap(dt, input);
      return;
    }
    this._updateSystem(dt, input);
  }

  _updateAmbient(dt) {
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  _updateMap(dt, input) {
    const sys = this.galaxy.systems;
    if (input.wasPressed('arrowleft', 'a')) this.selectedSystem = Math.max(0, this.selectedSystem - 1);
    if (input.wasPressed('arrowright', 'd')) this.selectedSystem = Math.min(sys.length - 1, this.selectedSystem + 1);
    if (input.wasPressed('arrowup', 'w')) this.selectedSystem = Math.max(0, this.selectedSystem - 1);
    if (input.wasPressed('arrowdown', 's')) this.selectedSystem = Math.min(sys.length - 1, this.selectedSystem + 1);
    if (input.mouse.clicked) {
      const hit = this._mapHit(input.mouse.x, input.mouse.y);
      if (hit >= 0) this.selectedSystem = hit;
    }
    const linked = this._linked(this.currentSystem);
    if (input.wasPressed('enter', ' ') && linked.includes(this.selectedSystem)) {
      this.jumpTo(this.selectedSystem);
    }
    if (input.mouse.clicked && linked.includes(this.selectedSystem)) {
      const hit = this._mapHit(input.mouse.x, input.mouse.y);
      if (hit === this.selectedSystem) this.jumpTo(this.selectedSystem);
    }
    this.sound.signalPulse(this.signalStrength());
  }

  _mapHit(mx, my) {
    const view = this.hud.mapView;
    if (!view) return -1;
    let best = -1;
    let bestD = 1e9;
    for (const s of this.galaxy.systems) {
      const sx = view.x + (s.x / 920) * view.w;
      const sy = view.y + (s.y / 600) * view.h;
      const d = Math.hypot(mx - sx, my - sy);
      if (d < 30 && d < bestD) {
        bestD = d;
        best = s.index;
      }
    }
    return best;
  }

  _linked(index) {
    const out = [];
    for (const [a, b] of this.galaxy.links) {
      if (a === index) out.push(b);
      if (b === index) out.push(a);
    }
    return out;
  }

  _updateSystem(dt, input) {
    const probe = this.probe;
    const sys = this.system;
    // Planets orbit.
    for (const p of sys.planets) p.angle += p.speed * dt;
    // Thrust.
    let tx = 0;
    let ty = 0;
    if (input.down('w', 'arrowup')) ty -= 1;
    if (input.down('s', 'arrowdown')) ty += 1;
    if (input.down('a', 'arrowleft')) tx -= 1;
    if (input.down('d', 'arrowright')) tx += 1;
    const thrusting = tx !== 0 || ty !== 0;
    this._thrustingNow = thrusting;
    if (thrusting && this.energy > 0) {
      const len = Math.hypot(tx, ty);
      const ax = (tx / len) * 180;
      const ay = (ty / len) * 180;
      probe.vx += ax * dt;
      probe.vy += ay * dt;
      probe.angle = Math.atan2(ay, ax);
      this.energy = Math.max(0, this.energy - 5 * dt);
      if (Math.random() < 0.5) {
        this.particles.push({
          x: probe.x - Math.cos(probe.angle) * 12,
          y: probe.y - Math.sin(probe.angle) * 12,
          vx: -Math.cos(probe.angle) * 40 + (Math.random() - 0.5) * 20,
          vy: -Math.sin(probe.angle) * 40 + (Math.random() - 0.5) * 20,
          life: 0.4, max: 0.4, color: '#ffb347', size: 2,
        });
      }
      if (Math.random() < 0.06) this.sound.thrust(0.25);
    } else {
      this.energy = Math.min(100, this.energy + 9 * dt);
    }
    // Drag + speed cap.
    const damp = Math.exp(-0.55 * dt);
    probe.vx *= damp;
    probe.vy *= damp;
    const speed = Math.hypot(probe.vx, probe.vy);
    if (speed > 250) {
      probe.vx = (probe.vx / speed) * 250;
      probe.vy = (probe.vy / speed) * 250;
    }
    probe.x += probe.vx * dt;
    probe.y += probe.vy * dt;
    // Soft edge: the system fades out past 720 units; nudge back.
    const distC = Math.hypot(probe.x, probe.y);
    if (distC > 720) {
      probe.vx -= (probe.x / distC) * 60 * dt;
      probe.vy -= (probe.y / distC) * 60 * dt;
      if (Math.random() < 0.02) this.say('Edge of the system — turn back toward the star.');
    }
    // Star gravity (gentle) + black hole pull.
    const starPull = 26;
    probe.vx -= (probe.x / Math.max(distC, 60)) * starPull * dt * (distC < 320 ? 1 : 0.2);
    probe.vy -= (probe.y / Math.max(distC, 60)) * starPull * dt * (distC < 320 ? 1 : 0.2);
    const hole = sys.hazards.find((h) => h.kind === 'blackhole');
    if (hole) {
      const hd = Math.hypot(probe.x - hole.x, probe.y - hole.y);
      if (hd < 280) {
        const pull = 150 * (1 - hd / 280);
        probe.vx += ((hole.x - probe.x) / Math.max(hd, 10)) * pull * dt;
        probe.vy += ((hole.y - probe.y) / Math.max(hd, 10)) * pull * dt;
      }
      if (hd < 80 && this.invuln <= 0) this._damage(8 * dt * 10, 'The black hole tears at the hull!');
    }
    // Radiation zones.
    for (const h of sys.hazards) {
      if (h.kind !== 'radiation') continue;
      const d = Math.hypot(probe.x - h.x, probe.y - h.y);
      if (d < h.radius) {
        this.hull -= 3.5 * dt;
        this.energy = Math.max(0, this.energy - 6 * dt);
        if (Math.random() < 0.02) this.say('Radiation storm — hull taking damage. Get out.');
        if (this.hull <= 0) return this.destroyProbe();
      }
    }
    // Solar flare: telegraphed, then a damaging wave from the star.
    this.flareTimer -= dt;
    if (this.flareTimer <= 3 && this.flareTimer > 0 && this.flareWarn <= 0) {
      this.flareWarn = 3;
      this.say('Solar flare building — move away from the star!');
    }
    if (this.flareWarn > 0) this.flareWarn -= dt;
    if (this.flareTimer <= 0) {
      this.flareTimer = 16 + Math.random() * 8;
      if (distC < 200) this._damage(14, 'Solar flare caught the probe!');
      this._burst(0, 0, '#ffb347', 30);
    }
    // Asteroid collisions.
    if (this.invuln <= 0) {
      for (const a of this.asteroids) {
        const d = Math.hypot(probe.x - a.x, probe.y - a.y);
        if (d < a.r + 9) {
          this._damage(12, 'Asteroid impact!');
          break;
        }
      }
    }
    // Scanning. A scan locks onto its target by key (the target object
    // is rebuilt every frame), and while it runs the probe holds station
    // on the target so orbit and drift cannot break it.
    const target = this.nearestScannable();
    if (target && input.down('e', ' ')) {
      if (!this.scan || this.scan.key !== target.key) {
        this.scan = { target, key: target.key, progress: 0 };
      } else {
        this.scan.target = target;
      }
      // Hold station: ease the probe toward a point beside the target.
      const holdX = target.x - (target.kind === 'planet' ? target.planet.size + 46 : 46);
      const holdY = target.y;
      probe.vx += (holdX - probe.x) * 1.4 * dt * 10 - probe.vx * 2.2 * dt;
      probe.vy += (holdY - probe.y) * 1.4 * dt * 10 - probe.vy * 2.2 * dt;
      this.scan.progress += dt / 2.2;
      if (Math.random() < 0.12) this.sound.scanTick(this.scan.progress);
      if (this.scan.progress >= 1) {
        const done = this.scan.target;
        this.scan = null;
        this.completeScan(done);
      }
    } else {
      this.scan = null;
    }
    // Camera follows the probe: the camera holds the world point at
    // screen centre, so it eases toward the probe itself.
    const ctx = this.renderer;
    this.cam.x += (probe.x - this.cam.x) * Math.min(1, dt * 3);
    this.cam.y += (probe.y - this.cam.y) * Math.min(1, dt * 3);
    // Tutorial hints in the first half minute.
    if (this.elapsed < 30 && this.tutorialStep < 3) {
      if (this.elapsed > 2 && this.tutorialStep === 0) {
        this.tutorialStep = 1;
        this.say('WASD or arrows to fly. Hold E near a planet to scan it.');
      } else if (this.elapsed > 14 && this.tutorialStep === 1) {
        this.tutorialStep = 2;
        this.say('M opens the galaxy map. Jump to a linked system when ready.');
      } else if (this.elapsed > 24 && this.tutorialStep === 2) {
        this.tutorialStep = 3;
        this.say('Fuel caches are marked on planets. The signal grows stronger toward the source.');
      }
    }
    this._updateAmbient(dt);
    this.sound.signalPulse(this.signalStrength());
  }

  _damage(amount, message) {
    this.hull -= amount;
    this.shake = 1;
    this.invuln = 1.2;
    this.sound.damage();
    if (message) this.say(message);
    this._burst(this.probe.x, this.probe.y, '#ff6a5e', 14);
    if (this.hull <= 0) {
      this.hull = 0;
      this.destroyProbe();
    }
  }

  _resetRun() {
    this.fuel = 100;
    this.energy = 100;
    this.hull = 100;
    this.codex = [];
    this.discoveries = 0;
    this.jumps = 0;
    this.elapsed = 0;
    this.won = false;
    this.state = 'title';
    this._enterSystem(0, true);
  }

  // ---- screenshot staging ----------------------------------------------
  // ?shot=title|map|system|ending&seed=7 — stages a real render of the
  // game in that state so screenshots are reproducible.

  _stageShot(shot) {
    const sys2 = this.galaxy.systems[2];
    if (shot === 'title') {
      this.state = 'title';
    } else if (shot === 'map') {
      this.state = 'map';
      this.currentSystem = 2;
      this.selectedSystem = 3;
      this.fuel = 82;
      this.energy = 74;
      this.hull = 91;
      this.log('Tidepool mapped. Ocean world below — something large moves beneath the swell.', 'scan');
      this.log('Ember Drift mapped. Asteroid field ahead; fly careful.', 'scan');
      this.log('Probe away. The signal repeats, patient as a heartbeat.', 'story');
      this.discoveries = 2;
      this.jumps = 2;
    } else if (shot === 'system') {
      this.state = 'system';
      this.currentSystem = 2;
      this._enterSystem(2, true);
      const planet = sys2.planets.find((p) => p.type === 'ringed') || sys2.planets[0];
      const px = Math.cos(planet.angle) * planet.orbit;
      const py = Math.sin(planet.angle) * planet.orbit;
      this.probe.x = px - planet.size - 70;
      this.probe.y = py + 30;
      this.probe.angle = 0.2;
      this.cam.x = this.probe.x;
      this.cam.y = this.probe.y;
      this.scan = { target: { kind: 'planet', planet, x: px, y: py, dist: 40, key: 'planet:' + planet.id }, key: 'planet:' + planet.id, progress: 0.55 };
      this.fuel = 78;
      this.energy = 64;
      this.hull = 91;
      this.log('Tidepool mapped. Ocean world below — something large moves beneath the swell.', 'scan');
      this.log('Signal clue: the signal’s rhythm matches a pulse recorded here years ago.', 'clue');
      this.log('Ember Drift mapped. Asteroid field ahead; fly careful.', 'scan');
      this.log('Probe away. The signal repeats, patient as a heartbeat.', 'story');
      this.discoveries = 3;
      this.jumps = 2;
    } else if (shot === 'ending') {
      this.state = 'ending';
      this.endingBeat = 2;
      this.won = true;
      this.endingStats = { time: '11:42', jumps: 7, discoveries: 14, seed: this.seedText };
      this.log('The Veil Relay answers. The signal was never a warning.', 'story');
      this.log('Relay decoded: a colony ship, lost 41 years, still calling home.', 'scan');
      this.discoveries = 14;
      this.jumps = 7;
    }
  }

  // ---- drawing ----------------------------------------------------------

  draw() {
    const r = this.renderer;
    const ctx = r.ctx;
    ctx.save();
    if (this.shake > 0) {
      ctx.translate((Math.random() - 0.5) * this.shake * 8, (Math.random() - 0.5) * this.shake * 8);
    }
    if (this.state === 'map') {
      this._drawMap();
    } else {
      this._drawSystem();
    }
    ctx.restore();
    this.hud.sync(this);
  }

  _drawSystem() {
    const r = this.renderer;
    const ctx = r.ctx;
    const cam = this.cam;
    r.drawBackground(cam.x, cam.y, 1);
    const sys = this.system;
    ctx.save();
    ctx.translate(r.w / 2 - cam.x, r.h / 2 - cam.y);
    // Radiation zones.
    for (const h of sys.hazards) {
      if (h.kind !== 'radiation') continue;
      const g = ctx.createRadialGradient(h.x, h.y, 0, h.x, h.y, h.radius);
      g.addColorStop(0, 'rgba(255,90,31,0.20)');
      g.addColorStop(1, 'rgba(255,90,31,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,150,80,0.5)';
      ctx.setLineDash([6, 8]);
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Black hole.
    const hole = sys.hazards.find((h) => h.kind === 'blackhole');
    if (hole) r.drawBlackHole(ctx, hole.x, hole.y, hole.radius, r.time);
    // Star.
    r.drawStar(ctx, 0, 0, sys.starRadius, sys.starColors, r.time);
    // Orbit rings.
    ctx.strokeStyle = 'rgba(180,200,255,0.14)';
    ctx.lineWidth = 1;
    for (const p of sys.planets) {
      ctx.beginPath();
      ctx.arc(0, 0, p.orbit, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Planets + moons.
    for (const p of sys.planets) {
      const px = Math.cos(p.angle) * p.orbit;
      const py = Math.sin(p.angle) * p.orbit;
      r.drawPlanet(ctx, p, px, py, r.time, p.scanned);
      ctx.font = '11px system-ui, sans-serif';
      ctx.fillStyle = p.scanned ? '#7ef2d8' : '#c8d4f0';
      ctx.textAlign = 'center';
      ctx.fillText(p.name, px, py - p.size - 10);
      if (p.isCache && !p.scanned) {
        // Gold diamond + FUEL tag (drawn text, not emoji — renders in any font).
        const nw = ctx.measureText(p.name).width;
        ctx.fillStyle = '#ffd166';
        ctx.fillText('◆ FUEL', px + nw / 2 + 24, py - p.size - 10);
      }
      if (!p.scanned) {
        ctx.fillStyle = 'rgba(200,212,240,0.75)';
        ctx.beginPath();
        ctx.arc(px + p.size + 8, py - p.size - 8, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Anomaly: the Veil Relay.
    if (sys.anomaly) {
      const a = sys.anomaly;
      ctx.save();
      ctx.translate(a.x, a.y);
      ctx.rotate(Math.sin(r.time * 0.5) * 0.1);
      ctx.strokeStyle = sys.anomaly.scanned ? '#7ef2d8' : '#5fe8cf';
      ctx.lineWidth = 2;
      ctx.strokeRect(-10, -14, 20, 28);
      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.lineTo(0, -26);
      ctx.stroke();
      ctx.fillStyle = '#5fe8cf';
      ctx.beginPath();
      ctx.arc(0, -28, 3 + Math.sin(r.time * 3) * 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.font = '11px system-ui, sans-serif';
      ctx.fillStyle = '#5fe8cf';
      ctx.textAlign = 'center';
      ctx.fillText('THE VEIL RELAY', a.x, a.y - 36);
    }
    // Asteroids.
    r.drawAsteroids(ctx, this.asteroids, r.time);
    // Scan ring.
    if (this.scan) {
      const t = this.scan.target;
      r.drawScanRing(ctx, t.x, t.y, t.kind === 'planet' ? t.planet.size : 18, this.scan.progress, '#7ef2d8');
    }
    // Scan target hint.
    const target = this.state === 'system' ? this.nearestScannable() : null;
    if (target && !this.scan) {
      ctx.font = '12px system-ui, sans-serif';
      ctx.fillStyle = '#e8f4ff';
      ctx.textAlign = 'center';
      ctx.fillText('Hold E to scan', target.x, target.y - (target.kind === 'planet' ? target.planet.size : 18) - 22);
    }
    // Particles.
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Probe (skip on ending/lose — it is gone or docked).
    if (this.state === 'system' || this.state === 'paused') {
      const thrusting = this._thrustingNow;
      r.drawProbe(ctx, this.probe.x, this.probe.y, this.probe.angle, thrusting, r.time);
    }
    // Flare warning ring.
    if (this.flareWarn > 0) {
      ctx.strokeStyle = `rgba(255,150,60,${0.4 + 0.4 * Math.sin(r.time * 8)})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 200, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawMap() {
    const r = this.renderer;
    const ctx = r.ctx;
    r.drawBackground(0, 0, 1);
    const view = this.hud.mapView;
    if (!view) return;
    const X = (gx) => view.x + (gx / 920) * view.w;
    const Y = (gy) => view.y + (gy / 600) * view.h;
    // Links.
    for (const [a, b] of this.galaxy.links) {
      const sa = this.galaxy.systems[a];
      const sb = this.galaxy.systems[b];
      ctx.strokeStyle = 'rgba(140,170,255,0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(X(sa.x), Y(sa.y));
      ctx.lineTo(X(sb.x), Y(sb.y));
      ctx.stroke();
    }
    // Route hint: shortest path from here to the source.
    const route = this._routeToSource();
    if (route.length > 1) {
      ctx.strokeStyle = 'rgba(94,232,207,0.5)';
      ctx.setLineDash([5, 6]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < route.length; i++) {
        const s = this.galaxy.systems[route[i]];
        if (i === 0) ctx.moveTo(X(s.x), Y(s.y));
        else ctx.lineTo(X(s.x), Y(s.y));
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Nodes.
    for (const s of this.galaxy.systems) {
      const x = X(s.x);
      const y = Y(s.y);
      const isCurrent = s.index === this.currentSystem;
      const isSelected = s.index === this.selectedSystem;
      const isSource = s.index === this.galaxy.sourceIndex;
      const linked = this._linked(this.currentSystem).includes(s.index);
      r.drawStar(ctx, x, y, isSource ? 13 : 9, s.starColors, r.time);
      if (isSource) {
        ctx.strokeStyle = `rgba(94,232,207,${0.5 + 0.4 * Math.sin(r.time * 2.5)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, 22 + Math.sin(r.time * 2.5) * 3, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (isCurrent) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, 18, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (isSelected) {
        ctx.strokeStyle = '#ffd76a';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(x, y, 24, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.font = (isSelected ? 'bold ' : '') + '13px system-ui, sans-serif';
      ctx.fillStyle = linked || isCurrent ? '#ffffff' : '#9fb0d8';
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0,0,0,0.95)';
      ctx.shadowBlur = 5;
      ctx.fillText(s.name, x, y + 34);
      ctx.shadowBlur = 0;
      if (s.index !== this.currentSystem && linked) {
        const cost = jumpCost(this.system, s);
        ctx.font = '11px system-ui, sans-serif';
        ctx.fillStyle = cost <= this.fuel ? '#7ef2d8' : '#ff8a7a';
        ctx.shadowColor = 'rgba(0,0,0,0.95)';
        ctx.shadowBlur = 4;
        ctx.fillText(`−${cost} fuel`, x, y + 50);
        ctx.shadowBlur = 0;
      }
    }
  }

  _routeToSource() {
    // Breadth-first route from the current system to the source.
    const prev = new Map();
    const seen = new Set([this.currentSystem]);
    const queue = [this.currentSystem];
    while (queue.length) {
      const cur = queue.shift();
      if (cur === this.galaxy.sourceIndex) break;
      for (const n of this._linked(cur)) {
        if (!seen.has(n)) {
          seen.add(n);
          prev.set(n, cur);
          queue.push(n);
        }
      }
    }
    const path = [this.galaxy.sourceIndex];
    let cur = this.galaxy.sourceIndex;
    while (prev.has(cur)) {
      cur = prev.get(cur);
      path.unshift(cur);
    }
    return path[0] === this.currentSystem ? path : [this.currentSystem];
  }
}
