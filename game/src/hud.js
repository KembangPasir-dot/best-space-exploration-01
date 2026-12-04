// Far Signal — the DOM heads-up display. One job: every number, bar,
// log line and screen the player reads, kept in sync with the game.
// The world itself is drawn on the canvas; the HUD is DOM so its text
// stays crisp and legible in screenshots.

export class Hud {
  constructor(game) {
    this.game = game;
    const $ = (id) => document.getElementById(id);
    this.el = {
      hud: $('hud'),
      fuelFill: $('fuel-fill'), fuelNum: $('fuel-num'),
      energyFill: $('energy-fill'), energyNum: $('energy-num'),
      hullFill: $('hull-fill'), hullNum: $('hull-num'),
      signalNum: $('signal-num'), signalDot: $('signal-dot'),
      codexNum: $('codex-num'), seedNum: $('seed-num'),
      systemName: $('system-name'),
      log: $('log'), toast: $('toast'), hint: $('hint'),
      title: $('screen-title'), ending: $('screen-ending'),
      lose: $('screen-lose'), pause: $('screen-pause'),
      mapPanel: $('map-panel'),
      mapSysName: $('map-sys-name'), mapSysBlurb: $('map-sys-blurb'),
      mapSysCost: $('map-sys-cost'), btnJump: $('btn-jump'),
      endingBeats: $('ending-beats'), endingStats: $('ending-stats'),
      btnMute: $('btn-mute'), btnMap: $('btn-map'),
    };
    this._lastLogLen = -1;
    this._lastState = '';
    this._toastTimer = null;
    this.mapView = { x: 60, y: 110, w: 800, h: 400 };
  }

  // The galaxy map lives in the middle of the screen, clear of the top
  // bar and the bottom panel. Recomputed on resize.
  layout(width, height) {
    this.mapView = { x: 60, y: 100, w: Math.max(300, width - 120), h: Math.max(200, height - 260) };
  }

  log(codex) {
    if (codex.length === this._lastLogLen) return;
    this._lastLogLen = codex.length;
    const items = codex.slice(0, 6).map((e) => {
      const cls = e.kind === 'scan' ? 'scan' : e.kind === 'clue' ? 'clue' : e.kind === 'good' ? 'good' : e.kind === 'story' ? 'story' : '';
      return `<li class="${cls}"><span class="t">${e.at}</span> ${this._esc(e.text)}</li>`;
    });
    this.el.log.innerHTML = items.join('');
  }

  _esc(text) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  toast(text) {
    this.el.toast.textContent = text;
    this.el.toast.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => this.el.toast.classList.remove('show'), 3200);
  }

  sync(game) {
    const g = this.game;
    const setBar = (fill, num, v) => {
      const pct = Math.max(0, Math.min(100, Math.round(v)));
      fill.style.width = pct + '%';
      num.textContent = pct;
      fill.classList.toggle('low', pct < 25);
    };
    setBar(this.el.fuelFill, this.el.fuelNum, g.fuel);
    setBar(this.el.energyFill, this.el.energyNum, g.energy);
    setBar(this.el.hullFill, this.el.hullNum, g.hull);
    const sig = Math.round(g.signalStrength() * 100);
    this.el.signalNum.textContent = sig + '%';
    this.el.signalDot.style.opacity = 0.35 + g.signalStrength() * 0.65;
    this.el.codexNum.textContent = g.discoveries;
    this.el.seedNum.textContent = 'SEED ' + g.seedText;
    this.el.systemName.textContent = g.system.name.toUpperCase();
    this.log(g.codex);

    const state = g.state;
    if (state !== this._lastState) {
      this._lastState = state;
      this.el.title.classList.toggle('hidden', state !== 'title');
      this.el.ending.classList.toggle('hidden', state !== 'ending');
      this.el.lose.classList.toggle('hidden', state !== 'lose');
      this.el.pause.classList.toggle('hidden', state !== 'paused');
      this.el.mapPanel.classList.toggle('hidden', state !== 'map');
      this.el.hud.classList.toggle('hidden', state === 'title');
      if (state === 'ending') this._fillEnding();
    }
    if (state === 'map') this._syncMap();
    this.el.hint.textContent = this._hintText();
  }

  _hintText() {
    const g = this.game;
    if (g.state === 'system' && g.elapsed < 30) {
      if (g.elapsed < 8) return 'WASD / arrows — fly   •   hold E near a planet — scan   •   M — galaxy map';
      if (g.elapsed < 18) return 'Scan planets for discoveries. ◆ marks a fuel cache. Watch your hull.';
      return 'The signal grows stronger toward its source. Follow it outward.';
    }
    if (g.state === 'map') return 'Click a linked system, then JUMP — or press Enter. Each jump burns fuel.';
    return '';
  }

  _syncMap() {
    const g = this.game;
    const s = g.galaxy.systems[g.selectedSystem];
    this.el.mapSysName.textContent = s.name;
    this.el.mapSysBlurb.textContent = s.blurb;
    const linked = g._linked(g.currentSystem).includes(s.index);
    const isCurrent = s.index === g.currentSystem;
    if (isCurrent) {
      this.el.mapSysCost.textContent = 'You are here.';
      this.el.btnJump.disabled = true;
    } else if (!linked) {
      this.el.mapSysCost.textContent = 'No jump lane from here — fly closer through a linked system.';
      this.el.btnJump.disabled = true;
    } else {
      const cost = this._jumpCost(g.system, s);
      this.el.mapSysCost.textContent = `Jump cost: ${cost} fuel — you have ${Math.floor(g.fuel)}. Signal here: ${Math.round(this._signalAt(s) * 100)}%.`;
      this.el.btnJump.disabled = g.fuel < cost;
    }
    this.el.btnJump.textContent = isCurrent ? 'CURRENT SYSTEM' : 'JUMP  ➜';
  }

  _jumpCost(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return Math.max(6, Math.round(4 + Math.sqrt(dx * dx + dy * dy) / 34));
  }

  _signalAt(s) {
    const src = this.game.source;
    const maxD = Math.hypot(this.game.galaxy.systems[0].x - src.x, this.game.galaxy.systems[0].y - src.y);
    const d = Math.hypot(s.x - src.x, s.y - src.y);
    return Math.max(0.04, 1 - d / maxD);
  }

  _fillEnding() {
    const g = this.game;
    const beats = [
      'The relay opens like an eye. Forty-one years of silence, and then — a voice.',
      '“Colony ship Meridian, still calling home. If you hear this, we made it further than we hoped.”',
      'The signal was never a warning. It was an invitation. You found them.',
    ];
    this.el.endingBeats.innerHTML = beats
      .slice(0, g.endingBeat + 1)
      .map((b) => `<p>${b}</p>`)
      .join('');
    const st = g.endingStats || { time: '00:00', jumps: 0, discoveries: 0, seed: g.seedText };
    this.el.endingStats.textContent =
      `TIME ${st.time}  •  JUMPS ${st.jumps}  •  DISCOVERIES ${st.discoveries}  •  SEED ${st.seed}`;
  }

  setMuted(muted) {
    this.el.btnMute.textContent = muted ? '🔇 MUTED' : '🔊 SOUND';
  }
}
