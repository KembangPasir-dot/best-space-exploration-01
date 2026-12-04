// Far Signal — everything the player sees, drawn on one canvas.
// Planets, stars, nebulae, the probe and every effect are drawn in
// code: gradients, arcs and noise. No images, no assets, nothing loaded.

import { mulberry32, range } from './rng.js';

const PLANET_PALETTES = {
  rocky: ['#8a6f5c', '#5d4a3d', '#b59a80', '#3d3129'],
  gas: ['#d8a35d', '#b87a3e', '#e8c88f', '#8a5a2a'],
  ice: ['#cfe8f5', '#9fc6dd', '#eef7ff', '#6f9ab5'],
  lava: ['#2a1a12', '#ff5a1f', '#ffb347', '#7a1f05'],
  ocean: ['#1b5fa8', '#2f8fd0', '#7ec8f2', '#0d3a66'],
  ringed: ['#c9b18a', '#a68d5f', '#e3d3a8', '#7d6a45'],
};

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.stars = [];
    this.nebula = null;
    this.time = 0;
  }

  // Build the background once per seed: three parallax star layers and
  // a nebula painted on an offscreen canvas.
  buildBackground(seed, width, height) {
    const rng = mulberry32(seed ^ 0x9e3779b9);
    this.stars = [];
    for (let layer = 0; layer < 3; layer++) {
      const count = [90, 60, 36][layer];
      for (let i = 0; i < count; i++) {
        this.stars.push({
          x: rng() * width,
          y: rng() * height,
          r: range(rng, 0.4, 1.1 + layer * 0.5),
          a: range(rng, 0.35, 0.95),
          tw: range(rng, 0.4, 1.6),
          layer,
        });
      }
    }
    const off = document.createElement('canvas');
    off.width = width;
    off.height = height;
    const c = off.getContext('2d');
    const blobs = [
      ['#1d2f66', 0.55], ['#3d1d5e', 0.5], ['#0d4a4a', 0.45],
      ['#4a1d3d', 0.4], ['#1d3a66', 0.35],
    ];
    for (let i = 0; i < blobs.length; i++) {
      const [color, alpha] = blobs[i];
      const x = rng() * width;
      const y = rng() * height;
      const r = range(rng, 180, 380);
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, color + Math.round(alpha * 255).toString(16).padStart(2, '0'));
      g.addColorStop(1, color + '00');
      c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    this.nebula = off;
  }

  resize(width, height, dpr) {
    this.canvas.width = Math.floor(width * dpr);
    this.canvas.height = Math.floor(height * dpr);
    this.canvas.style.width = width + 'px';
    this.canvas.style.height = height + 'px';
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = width;
    this.h = height;
  }

  drawBackground(camX, camY, zoom) {
    const ctx = this.ctx;
    ctx.fillStyle = '#04060f';
    ctx.fillRect(0, 0, this.w, this.h);
    if (this.nebula) {
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.drawImage(this.nebula, -camX * 0.08 * zoom, -camY * 0.08 * zoom, this.w * 1.16, this.h * 1.16);
      ctx.restore();
    }
    for (const s of this.stars) {
      const par = 1 - s.layer * 0.22;
      const x = (((s.x - camX * par * zoom) % this.w) + this.w) % this.w;
      const y = (((s.y - camY * par * zoom) % this.h) + this.h) % this.h;
      const twinkle = 0.65 + 0.35 * Math.sin(this.time * s.tw + s.x);
      ctx.globalAlpha = s.a * twinkle;
      ctx.fillStyle = '#dfe9ff';
      ctx.beginPath();
      ctx.arc(x, y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawStar(ctx, x, y, radius, colors, time) {
    const pulse = 1 + 0.05 * Math.sin(time * 0.9);
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius * 4 * pulse);
    g.addColorStop(0, colors[1]);
    g.addColorStop(0.25, colors[0]);
    g.addColorStop(1, colors[0] + '00');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, radius * 4 * pulse, 0, Math.PI * 2);
    ctx.fill();
    const core = ctx.createRadialGradient(x, y, 0, x, y, radius);
    core.addColorStop(0, '#ffffff');
    core.addColorStop(0.6, colors[0]);
    core.addColorStop(1, colors[2]);
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  // One planet, drawn procedurally by type. `rngSeed` keeps craters,
  // bands and cracks stable frame to frame.
  drawPlanet(ctx, planet, x, y, time, scanned) {
    const p = PLANET_PALETTES[planet.type];
    const r = planet.size;
    const rng = mulberry32(planet.id.length * 7919 + planet.orbit);
    ctx.save();
    if (scanned) {
      ctx.shadowColor = '#7ef2d8';
      ctx.shadowBlur = 18;
    }
    const base = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
    base.addColorStop(0, p[2]);
    base.addColorStop(0.55, p[0]);
    base.addColorStop(1, p[3]);
    ctx.fillStyle = base;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.clip();
    if (planet.type === 'gas') {
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = i % 2 ? p[1] : p[2];
        ctx.globalAlpha = 0.35;
        const bandY = y - r + (i + 0.5) * (r * 2) / 5 + Math.sin(time * 0.2 + i) * 2;
        ctx.fillRect(x - r, bandY - r * 0.14, r * 2, r * 0.28);
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = p[3];
      ctx.beginPath();
      ctx.ellipse(x + r * 0.25, y + r * 0.2, r * 0.28, r * 0.16, 0.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (planet.type === 'rocky') {
      ctx.fillStyle = p[3];
      ctx.globalAlpha = 0.5;
      for (let i = 0; i < 7; i++) {
        const cx = x + (rng() - 0.5) * r * 1.4;
        const cy = y + (rng() - 0.5) * r * 1.4;
        ctx.beginPath();
        ctx.arc(cx, cy, 1.5 + rng() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else if (planet.type === 'ice') {
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        const sx = x + (rng() - 0.5) * r * 1.6;
        ctx.moveTo(sx, y - r);
        ctx.lineTo(sx + (rng() - 0.5) * 14, y + r);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (planet.type === 'lava') {
      ctx.strokeStyle = p[1];
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        const sx = x + (rng() - 0.5) * r * 1.2;
        ctx.moveTo(sx, y - r * 0.8);
        ctx.bezierCurveTo(sx + 8, y - r * 0.2, sx - 8, y + r * 0.3, sx + 4, y + r * 0.9);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (planet.type === 'ocean') {
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(x, y + (i - 1) * r * 0.45, r * 0.55, 0.3 + i, 2.4 + i);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (planet.type === 'ringed') {
      ctx.strokeStyle = p[2];
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.9, r * 0.5, -0.35, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 2.2, r * 0.62, -0.35, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // Night side shading.
    const shade = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
    shade.addColorStop(0, 'rgba(255,255,255,0.10)');
    shade.addColorStop(0.5, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,10,0.45)');
    ctx.fillStyle = shade;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.restore();
    // Thin atmosphere rim.
    ctx.strokeStyle = p[2];
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, r + 1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    // Moons.
    for (const m of planet.moons) {
      const ma = m.angle + time * m.speed * 0.2;
      const mx = x + Math.cos(ma) * m.orbit;
      const my = y + Math.sin(ma) * m.orbit;
      ctx.fillStyle = '#c8ccd8';
      ctx.beginPath();
      ctx.arc(mx, my, m.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawProbe(ctx, x, y, angle, thrusting, time) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    if (thrusting) {
      const fl = 12 + Math.sin(time * 40) * 4;
      const g = ctx.createLinearGradient(-8, 0, -8 - fl, 0);
      g.addColorStop(0, '#ffd76a');
      g.addColorStop(1, 'rgba(255,90,31,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-8, -4);
      ctx.lineTo(-8 - fl, 0);
      ctx.lineTo(-8, 4);
      ctx.closePath();
      ctx.fill();
    }
    ctx.shadowColor = '#7ef2d8';
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#e8f4ff';
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-9, -8);
    ctx.lineTo(-5, 0);
    ctx.lineTo(-9, 8);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#2f6fd0';
    ctx.beginPath();
    ctx.arc(2, 0, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawScanRing(ctx, x, y, radius, progress, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, radius + 6 + Math.sin(this.time * 3) * 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, radius + 14, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  drawBlackHole(ctx, x, y, radius, time) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius * 3.2);
    g.addColorStop(0, '#000000');
    g.addColorStop(0.35, '#1a0b2e');
    g.addColorStop(0.6, '#7a3fd0');
    g.addColorStop(1, 'rgba(122,63,208,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, radius * 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#c9a6ff';
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y, radius * 2.4, radius * 0.7, 0.3 + Math.sin(time * 0.4) * 0.05, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.arc(x, y, radius * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  drawAsteroids(ctx, asteroids, time) {
    ctx.fillStyle = '#8d8578';
    for (const a of asteroids) {
      const x = a.x + Math.cos(time * a.spin + a.phase) * 3;
      const y = a.y + Math.sin(time * a.spin + a.phase) * 3;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a.rot + time * a.spin * 0.3);
      ctx.beginPath();
      ctx.moveTo(-a.r, -a.r * 0.5);
      ctx.lineTo(0, -a.r);
      ctx.lineTo(a.r, -a.r * 0.3);
      ctx.lineTo(a.r * 0.7, a.r * 0.7);
      ctx.lineTo(-a.r * 0.6, a.r * 0.8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
}
