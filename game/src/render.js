// LOOPLIGHT renderer: chase and cockpit views over recognisable terrain,
// the glowing ribbon, star clusters, storm cells, a lit runway, and a full
// instrument HUD (compass tape, speed and altitude tapes, attitude ball,
// fuel and hull gauges). Everything is drawn in code; no image assets.

import { clamp, lerp, hash2 } from './world.js';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.W = 1280;
    this.H = 720;
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
    this.W = window.innerWidth;
    this.H = window.innerHeight;
    this.canvas.width = Math.round(this.W * dpr);
    this.canvas.height = Math.round(this.H * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // Flight-plane coordinates to screen. The camera follows part of the
  // aircraft's offset so the world slides against it as it banks.
  project(state, x, y) {
    const camX = state.plane.x * 0.34;
    const camY = state.plane.y * 0.28;
    const scaleX = Math.min(this.W * 0.345, this.H * 0.6);
    const scaleY = this.H * 0.42;
    return {
      x: this.W / 2 + (x - camX) * scaleX,
      y: this.H * 0.455 - (y - camY) * scaleY,
    };
  }

  draw(state) {
    const { ctx, W, H } = this;
    ctx.save();
    if (state.shake > 0) {
      const s = state.shake * 14;
      ctx.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
    }
    this.drawSky(state);
    this.drawTerrain(state);
    if (state.phase === 'landing') this.drawRunway(state);
    this.drawFarClouds(state);
    if (state.guide) this.drawGuide(state);
    this.drawClusters(state);
    this.drawStorms(state);
    this.drawRibbon(state);
    this.drawLoopFx(state);
    this.drawParticles(state);
    if (state.camera === 'cockpit') this.drawCockpit(state);
    else this.drawAircraft(state);
    this.drawFloaters(state);
    ctx.restore();
    this.drawHud(state);
    // Warm ambient wash plus a soft vignette to seat the scene.
    ctx.fillStyle = state.sky.ambient;
    ctx.fillRect(0, 0, W, H);
    const vig = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(4,6,24,0.38)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);
  }

  drawSky(state) {
    const { ctx, W, H } = this;
    const sky = state.sky;
    const horizon = H * 0.455 - state.plane.y * H * 0.05;
    const grad = ctx.createLinearGradient(0, 0, 0, horizon * 1.25);
    grad.addColorStop(0, sky.skyTop);
    grad.addColorStop(0.55, sky.skyMid);
    grad.addColorStop(0.92, sky.skyLow);
    grad.addColorStop(1, sky.horizonGlow);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, horizon + 2);

    // Fixed sky stars, twinkling, denser at night.
    ctx.save();
    for (let i = 0; i < 150; i++) {
      const sx = hash2(i, 7, 3) * W;
      const sy = hash2(i, 11, 5) * horizon * 0.92;
      const tw = 0.55 + 0.45 * Math.sin(state.time * 2 + i * 1.7);
      ctx.globalAlpha = sky.starAlpha * tw * (1 - sy / (horizon * 1.15));
      ctx.fillStyle = '#ffffff';
      const r = hash2(i, 13, 9) > 0.92 ? 1.9 : 1.1;
      ctx.fillRect(sx, sy, r, r);
    }
    ctx.restore();

    // Sun or moon with a layered halo.
    const sun = sky.sun;
    const sx = sun.x * W - state.plane.x * W * 0.02;
    const sy = sun.y * H;
    const halo = ctx.createRadialGradient(sx, sy, 0, sx, sy, sun.r * 4.6);
    halo.addColorStop(0, sun.color + 'cc');
    halo.addColorStop(0.35, sun.color + '44');
    halo.addColorStop(1, sun.color + '00');
    ctx.fillStyle = halo;
    ctx.fillRect(sx - sun.r * 4.6, sy - sun.r * 4.6, sun.r * 9.2, sun.r * 9.2);
    ctx.fillStyle = sun.core;
    ctx.beginPath();
    ctx.arc(sx, sy, sun.r, 0, Math.PI * 2);
    ctx.fill();
    if (sun.moon) {
      ctx.fillStyle = 'rgba(180,198,228,0.55)';
      for (const [ox, oy, orad] of [[-0.3, -0.18, 0.2], [0.24, 0.3, 0.26], [0.4, -0.34, 0.15]]) {
        ctx.beginPath();
        ctx.arc(sx + ox * sun.r, sy + oy * sun.r, orad * sun.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Two ridge layers plus a perspective ground plane of coloured cells:
  // coast water to the left, fields, snow or city blocks to the right.
  drawTerrain(state) {
    const { ctx, W, H } = this;
    const sky = state.sky;
    const horizon = H * 0.455 - state.plane.y * H * 0.05;

    for (const layer of [0, 1]) {
      const base = horizon + layer * H * 0.028;
      const amp = H * (layer === 0 ? 0.085 : 0.055);
      const seed = layer === 0 ? 21 : 37;
      const drift = state.distance * (layer === 0 ? 0.004 : 0.009) + state.plane.x * (layer + 1) * 14;
      ctx.fillStyle = layer === 0 ? sky.farRidge : sky.nearRidge;
      ctx.beginPath();
      ctx.moveTo(-20, base + 4);
      for (let sx = -20; sx <= W + 20; sx += 26) {
        const cell = Math.floor((sx + drift) / 130);
        const peak = hash2(cell, seed, seed);
        const frac = ((sx + drift) % 130) / 130;
        const ridgeY = base - amp * (0.25 + peak * 0.75) * Math.sin(Math.PI * clamp(frac, 0, 1));
        ctx.lineTo(sx, ridgeY);
      }
      ctx.lineTo(W + 20, base + 4);
      ctx.closePath();
      ctx.fill();
      if (sky.id === 'peaks') {
        ctx.fillStyle = 'rgba(235,244,255,0.75)';
        for (let sx = 30; sx < W; sx += 130) {
          const cell = Math.floor((sx + drift) / 130);
          if (hash2(cell, seed, seed) < 0.55) continue;
          const peakY = base - amp * (0.25 + hash2(cell, seed, seed) * 0.75);
          ctx.beginPath();
          ctx.moveTo(sx - 16, peakY + 15);
          ctx.lineTo(sx, peakY);
          ctx.lineTo(sx + 16, peakY + 15);
          ctx.lineTo(sx + 5, peakY + 10);
          ctx.lineTo(sx - 4, peakY + 14);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // Ground plane: rows rush toward the camera with distance flown.
    const rows = 21;
    const rowZ = Math.floor(state.distance * 0.55);
    const frac = (state.distance * 0.55) % 1;
    for (let r = 0; r < rows; r++) {
      const t0 = (r + frac) / rows;
      const t1 = (r + 1 + frac) / rows;
      const y0 = horizon + (H - horizon) * Math.pow(t0, 2.35);
      const y1 = horizon + (H - horizon) * Math.pow(t1, 2.35);
      const spread0 = W * (0.16 + t0 * 1.25);
      const spread1 = W * (0.16 + t1 * 1.25);
      const cols = 17;
      for (let c = 0; c < cols; c++) {
        const f0 = c / cols - 0.5;
        const f1 = (c + 1) / cols - 0.5;
        const worldCol = c - 8 + Math.round(state.plane.x * 2);
        const h = hash2(worldCol, rowZ + r, sky.id.length * 7);
        const coastLine = -3 + Math.round(Math.sin((rowZ + r) * 0.35) * 1.2);
        const isWater = sky.id !== 'peaks' && worldCol <= coastLine;
        const palette = isWater ? sky.water : sky.ground;
        ctx.fillStyle = palette[Math.floor(h * palette.length) % palette.length];
        ctx.beginPath();
        ctx.moveTo(W / 2 + f0 * spread0 * 2, y0);
        ctx.lineTo(W / 2 + f1 * spread0 * 2, y0);
        ctx.lineTo(W / 2 + f1 * spread1 * 2, y1 + 1);
        ctx.lineTo(W / 2 + f0 * spread1 * 2, y1 + 1);
        ctx.closePath();
        ctx.fill();
        // Depth haze: far cells melt into the horizon light.
        ctx.fillStyle = `rgba(255,214,170,${(1 - t1) * 0.34})`;
        ctx.fill();
        if (!isWater && sky.id !== 'city') {
          ctx.strokeStyle = 'rgba(24,52,34,0.35)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(W / 2 + f0 * spread1 * 2, y1);
          ctx.lineTo(W / 2 + f1 * spread1 * 2, y1);
          ctx.stroke();
          if (h > 0.62 && r > 4) {
            ctx.fillStyle = sky.id === 'peaks' ? 'rgba(220,238,255,0.8)' : 'rgba(28,74,44,0.85)';
            const tx = W / 2 + (f0 + f1) * spread0;
            ctx.beginPath();
            ctx.arc(tx, (y0 + y1) / 2, 2 + t1 * 5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        if (isWater && h > 0.55) {
          ctx.fillStyle = 'rgba(255,214,150,0.35)';
          const gx = W / 2 + (f0 + f1) * spread0;
          ctx.fillRect(gx - 8 * t0, (y0 + y1) / 2, 16 * t0 + 2, 1.6);
        }
        if (sky.id === 'city' && !isWater && h > 0.32 && r > 2) {
          this.drawCityBlock(state, W / 2 + (f0 + f1) * spread0, y1, t1, h, worldCol, rowZ + r);
        }
        if (sky.id === 'coast' && !isWater && h > 0.78 && r > 4) {
          ctx.fillStyle = 'rgba(255,240,210,0.9)';
          const hx = W / 2 + (f0 + f1) * spread0;
          ctx.fillRect(hx - 3, y1 - 7 * t1, 6, 6 * t1);
          ctx.fillStyle = '#b5523c';
          ctx.beginPath();
          ctx.moveTo(hx - 4, y1 - 7 * t1);
          ctx.lineTo(hx, y1 - 12 * t1);
          ctx.lineTo(hx + 4, y1 - 7 * t1);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
    // Horizon haze so the plane melts into the sky.
    const haze = ctx.createLinearGradient(0, horizon - 26, 0, horizon + 44);
    haze.addColorStop(0, 'rgba(255,230,200,0)');
    haze.addColorStop(0.5, 'rgba(255,230,200,0.28)');
    haze.addColorStop(1, 'rgba(255,230,200,0)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, horizon - 26, W, 70);
  }

  drawCityBlock(state, cx, baseY, t, h, col, row) {
    const { ctx } = this;
    const bw = 26 + h * 40 * t;
    const bh = (52 + h * 135) * t;
    ctx.fillStyle = h > 0.75 ? '#39466a' : '#2e3a5c';
    ctx.fillRect(cx - bw / 2, baseY - bh, bw, bh);
    ctx.fillStyle = '#232e4e';
    ctx.fillRect(cx - bw / 2, baseY - bh, bw, 3);
    const lit = hash2(col, row, 99);
    ctx.fillStyle = 'rgba(255,205,120,0.95)';
    const winCols = Math.max(2, Math.floor(bw / 11));
    const winRows = Math.max(2, Math.floor(bh / 13));
    for (let i = 0; i < winCols; i++) {
      for (let j = 0; j < winRows; j++) {
        if (hash2(col * 31 + i, row * 17 + j, 55) < 0.45) continue;
        ctx.fillRect(cx - bw / 2 + 4 + i * 11, baseY - bh + 6 + j * 13, 4.5, 6);
      }
    }
    if (lit > 0.8) {
      ctx.fillStyle = Math.sin(state.time * 3 + col) > 0 ? '#ff5a5a' : '#7a2020';
      ctx.beginPath();
      ctx.arc(cx, baseY - bh - 3, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Lit runway for the landing phase: threshold stripes, edge lights,
  // centreline, PAPI lights and the touchdown target box.
  drawRunway(state) {
    const { ctx, W, H } = this;
    const horizon = H * 0.455 - state.plane.y * H * 0.05;
    const grow = 1 - state.landing.t / state.landing.total; // 0 far, 1 at threshold
    const nearW = W * (0.13 + grow * 0.34);
    const farW = W * 0.028;
    const nearY = H * (0.86 + grow * 0.1);
    const farY = horizon + H * 0.035;
    const cx = W / 2 - state.plane.x * W * 0.05;
    ctx.fillStyle = '#2c3140';
    ctx.beginPath();
    ctx.moveTo(cx - farW, farY);
    ctx.lineTo(cx + farW, farY);
    ctx.lineTo(cx + nearW, nearY);
    ctx.lineTo(cx - nearW, nearY);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(240,244,255,0.85)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx - farW, farY);
    ctx.lineTo(cx - nearW, nearY);
    ctx.moveTo(cx + farW, farY);
    ctx.lineTo(cx + nearW, nearY);
    ctx.stroke();
    // Centreline dashes rushing past.
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    for (let i = 0; i < 9; i++) {
      const t = ((i / 9) + (state.distance * 0.06) % (1 / 9)) % 1;
      const y = lerp(farY, nearY, Math.pow(t, 1.7));
      const w = lerp(1.5, 9, t);
      const len = lerp(2, 26, t);
      ctx.fillRect(cx - w / 2, y, w, len);
    }
    // Threshold piano keys.
    const ty = lerp(farY, nearY, 0.82);
    const tw = lerp(farW, nearW, 0.82);
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      ctx.fillRect(cx + i * tw * 0.24 - tw * 0.07, ty, tw * 0.14, 14 + grow * 22);
    }
    // Edge lights.
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const y = lerp(farY, nearY, Math.pow(t, 1.6));
      const w = lerp(farW, nearW, t) + 7;
      ctx.fillStyle = '#ffe9a8';
      ctx.shadowColor = '#ffca55';
      ctx.shadowBlur = 9;
      ctx.beginPath();
      ctx.arc(cx - w, y, 2.6 + t * 2.4, 0, Math.PI * 2);
      ctx.arc(cx + w, y, 2.6 + t * 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
    // PAPI glidepath lights: two white, two red when on the slope.
    const papiX = cx - nearW - 34;
    const papiY = lerp(farY, nearY, 0.78);
    const onSlope = Math.abs(state.plane.y + 0.36) < 0.22;
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = onSlope ? (i < 2 ? '#ffffff' : '#ff4444') : '#ff4444';
      ctx.shadowColor = ctx.fillStyle;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(papiX + i * 15, papiY, 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
    // Touchdown target: where the aircraft must be at the threshold.
    const target = this.project(state, 0, -0.36);
    ctx.strokeStyle = 'rgba(120,255,190,0.95)';
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 7]);
    ctx.beginPath();
    ctx.ellipse(target.x, target.y, 86, 46, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(190,255,220,0.95)';
    ctx.font = '800 14px "Avenir Next", "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('TOUCHDOWN', target.x, target.y - 56);
  }

  drawFarClouds(state) {
    const { ctx, W, H } = this;
    for (let i = 0; i < 9; i++) {
      const speed = 0.008 + hash2(i, 3, 8) * 0.014;
      const cx = ((hash2(i, 5, 8) + state.time * speed + state.distance * 0.0016) % 1.25 - 0.12) * W;
      const cy = H * (0.1 + hash2(i, 9, 8) * 0.3);
      const s = 0.34 + hash2(i, 15, 8) * 0.5;
      ctx.save();
      ctx.globalAlpha = 0.62;
      this.cloudPuff(cx, cy, s, state.sky.cloud, state.sky.cloudShade);
      ctx.restore();
    }
  }

  cloudPuff(cx, cy, s, light, shade) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(s, s * 0.62);
    const blobs = [[-52, 6, 34], [-24, -8, 42], [8, -14, 48], [40, -4, 38], [64, 8, 28], [0, 10, 44]];
    ctx.fillStyle = shade;
    for (const [x, y, r] of blobs) {
      ctx.beginPath();
      ctx.arc(x, y + 9, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = light;
    for (const [x, y, r] of blobs) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Dashed guide circle around the tutorial cluster, breathing gently.
  drawGuide(state) {
    const { ctx } = this;
    const g = state.guide;
    const c = this.project(state, g.cx, g.cy);
    const edge = this.project(state, g.cx + g.radius + 0.13, g.cy);
    const rx = Math.abs(edge.x - c.x);
    const pulse = 1 + Math.sin(state.time * 2.6) * 0.025;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,224,150,0.9)';
    ctx.lineWidth = 3;
    ctx.setLineDash([13, 10]);
    ctx.lineDashOffset = -state.time * 46;
    ctx.shadowColor = 'rgba(255,190,70,0.8)';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, rx * pulse, rx * 0.8 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  drawClusters(state) {
    const { ctx } = this;
    for (const cluster of state.clusters) {
      const age = state.time - cluster.bornAt;
      const fadeIn = clamp(age / 0.8, 0, 1);
      const fadeOut = cluster.tutorial ? 1 : clamp((cluster.life - age) / 2.5, 0, 1);
      const alpha = Math.min(fadeIn, fadeOut);
      if (alpha <= 0) continue;
      for (const star of cluster.stars) {
        if (star.taken) continue;
        const p = this.project(state, star.x, star.y);
        const tw = 0.82 + 0.3 * Math.sin(state.time * 3.4 + star.phase);
        this.drawStar(p.x, p.y, 13 * tw, alpha, state.time + star.phase);
      }
    }
    // Stars in flight to the aircraft after a harvest.
    for (const flyer of state.flyingStars) {
      const p = this.project(state, flyer.x, flyer.y);
      this.drawStar(p.x, p.y, 11, 1, state.time * 6 + flyer.phase);
    }
  }

  drawStar(x, y, r, alpha, spin) {
    const { ctx } = this;
    ctx.save();
    ctx.globalAlpha = alpha;
    const halo = ctx.createRadialGradient(x, y, 0, x, y, r * 2.6);
    halo.addColorStop(0, 'rgba(255,220,130,0.85)');
    halo.addColorStop(0.45, 'rgba(255,190,70,0.32)');
    halo.addColorStop(1, 'rgba(255,190,70,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(x - r * 2.6, y - r * 2.6, r * 5.2, r * 5.2);
    ctx.translate(x, y);
    ctx.rotate(Math.sin(spin) * 0.22);
    ctx.fillStyle = '#ffd166';
    ctx.strokeStyle = '#fff3cf';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? r : r * 0.46;
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff8e2';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawStorms(state) {
    const { ctx } = this;
    for (const storm of state.storms) {
      const p = this.project(state, storm.x, storm.y);
      const s = storm.r * 4.7;
      this.cloudPuff(p.x, p.y, s, 'rgba(58,64,92,0.96)', 'rgba(28,32,54,0.96)');
      this.cloudPuff(p.x - 18 * s, p.y - 14 * s, s * 0.66, 'rgba(84,92,124,0.9)', 'rgba(40,46,72,0.9)');
      // Rain streaks under the cell.
      ctx.strokeStyle = 'rgba(170,200,255,0.4)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < 12; i++) {
        const rx = p.x - 62 * s + i * 11 * s + ((state.time * 130 + i * 37) % 9);
        const ry = p.y + 26 * s + ((state.time * 210 + i * 53) % 44);
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 4, ry + 13);
      }
      ctx.stroke();
      // Lightning flicker inside the cell.
      if (Math.sin(state.time * 7 + storm.phase * 9) > 0.93) {
        ctx.strokeStyle = 'rgba(255,244,180,0.95)';
        ctx.lineWidth = 2.6;
        ctx.shadowColor = '#ffe98a';
        ctx.shadowBlur = 14;
        ctx.beginPath();
        let lx = p.x + 8 * s;
        let ly = p.y + 8 * s;
        ctx.moveTo(lx, ly);
        for (let i = 0; i < 4; i++) {
          lx += (hash2(i, Math.floor(state.time * 9), 4) - 0.5) * 26;
          ly += 17 * s;
          ctx.lineTo(lx, ly);
        }
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
      // Danger rim so the snap radius reads at a glance.
      ctx.strokeStyle = 'rgba(255,110,90,0.5)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 8]);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, storm.r * this.H * 0.6, storm.r * this.H * 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // The ribbon: a tapered glowing trail, gold at the aircraft fading to
  // teal at the tail, with a white-hot core. This is the loop the player
  // is drawing, so it is the brightest thing in the sky.
  drawRibbon(state) {
    const { ctx } = this;
    const trail = state.trail;
    if (trail.length < 2) return;
    const pts = trail.map((p) => this.project(state, p.x, p.y));
    const planeP = this.project(state, state.plane.x, state.plane.y);
    pts.push(planeP);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 1; i < pts.length; i++) {
        const t = i / (pts.length - 1); // 0 tail, 1 aircraft
        const ageFade = clamp(1 - (state.time - trail[Math.min(i - 1, trail.length - 1)].t) / 9, 0.5, 1);
        if (pass === 0) {
          ctx.strokeStyle = `rgba(255,170,60,${0.3 * ageFade})`;
          ctx.lineWidth = 26 * t + 6;
          ctx.shadowColor = 'rgba(255,180,70,0.75)';
          ctx.shadowBlur = 16;
        } else if (pass === 1) {
          const r = Math.round(lerp(70, 255, t));
          const g = Math.round(lerp(210, 196, t));
          const b = Math.round(lerp(220, 84, t));
          ctx.strokeStyle = `rgba(${r},${g},${b},${0.92 * ageFade})`;
          ctx.lineWidth = 11 * t + 2.6;
          ctx.shadowBlur = 0;
        } else {
          ctx.strokeStyle = `rgba(255,250,232,${0.95 * ageFade})`;
          ctx.lineWidth = 4 * t + 1.1;
        }
        ctx.beginPath();
        ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
        ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
    }
    ctx.restore();
    // Closure magnet: when the aircraft nears its older ribbon, the join
    // point lights up so the player feels the loop about to close.
    if (state.closureHint) {
      const p = this.project(state, state.closureHint.x, state.closureHint.y);
      const pulse = 10 + Math.sin(state.time * 10) * 3.5;
      ctx.strokeStyle = 'rgba(255,240,190,0.95)';
      ctx.lineWidth = 3;
      ctx.shadowColor = '#ffca55';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(p.x, p.y, pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
  }

  drawLoopFx(state) {
    const { ctx } = this;
    for (const fx of state.loopFx) {
      const t = (state.time - fx.bornAt) / fx.life;
      if (t < 0 || t > 1) continue;
      const shrink = 1 - t * 0.55;
      const pts = fx.points.map((p) => {
        const cx = fx.cx + (p.x - fx.cx) * shrink;
        const cy = fx.cy + (p.y - fx.cy) * shrink;
        return this.project(state, cx, cy);
      });
      ctx.save();
      ctx.globalAlpha = (1 - t) * 0.95;
      ctx.fillStyle = 'rgba(255,205,100,0.30)';
      ctx.strokeStyle = '#ffe29a';
      ctx.lineWidth = 5 - t * 2.5;
      ctx.shadowColor = '#ffbe4d';
      ctx.shadowBlur = 22;
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  drawParticles(state) {
    const { ctx } = this;
    for (const p of state.particles) {
      const t = (state.time - p.bornAt) / p.life;
      if (t < 0 || t > 1) continue;
      const s = this.project(state, p.x, p.y);
      ctx.save();
      ctx.globalAlpha = (1 - t) * 0.95;
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(s.x, s.y, p.r * (1 - t * 0.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Chase view: the aircraft from behind and slightly above, banking into
  // its turns, propeller disc blurred, nav lights lit, ribbon at its tail.
  drawAircraft(state) {
    const { ctx } = this;
    const plane = state.plane;
    const p = this.project(state, plane.x, plane.y);
    const scale = Math.min(this.W, this.H) / 720;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(plane.bank);
    ctx.scale(scale, scale);
    // Soft shadow blob far below sells the altitude.
    ctx.fillStyle = 'rgba(10,16,40,0.15)';
    ctx.beginPath();
    ctx.ellipse(0, 205 - plane.y * 60, 56, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    // Main wing with aileron lines and gold tips.
    const wing = ctx.createLinearGradient(-118, 0, 118, 0);
    wing.addColorStop(0, '#c94f38');
    wing.addColorStop(0.5, '#e8704f');
    wing.addColorStop(1, '#c94f38');
    ctx.fillStyle = wing;
    ctx.beginPath();
    ctx.moveTo(-118, 16);
    ctx.lineTo(-30, -8);
    ctx.lineTo(30, -8);
    ctx.lineTo(118, 16);
    ctx.lineTo(112, 30);
    ctx.lineTo(28, 14);
    ctx.lineTo(-28, 14);
    ctx.lineTo(-112, 30);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(-118, 13, 17, 15);
    ctx.fillRect(101, 13, 17, 15);
    ctx.strokeStyle = 'rgba(90,30,20,0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-96, 20);
    ctx.lineTo(-38, 6);
    ctx.moveTo(96, 20);
    ctx.lineTo(38, 6);
    ctx.stroke();
    // Fuselage, cream over coral, tapering to the tail.
    const body = ctx.createLinearGradient(0, -52, 0, 58);
    body.addColorStop(0, '#fdf0d5');
    body.addColorStop(0.55, '#f3d9ae');
    body.addColorStop(1, '#d98d5f');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(0, -54);
    ctx.bezierCurveTo(19, -44, 23, -12, 17, 22);
    ctx.bezierCurveTo(13, 44, 6, 58, 0, 60);
    ctx.bezierCurveTo(-6, 58, -13, 44, -17, 22);
    ctx.bezierCurveTo(-23, -12, -19, -44, 0, -54);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#c94f38';
    ctx.fillRect(-17, 16, 34, 7);
    // Canopy glass with a sky reflection.
    const glass = ctx.createLinearGradient(-11, -40, 11, -8);
    glass.addColorStop(0, '#bfe6ff');
    glass.addColorStop(0.5, '#4a7fb8');
    glass.addColorStop(1, '#274a7d');
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.ellipse(0, -24, 11.5, 19, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.ellipse(-4, -33, 3.4, 8, -0.35, 0, Math.PI * 2);
    ctx.fill();
    // Tail fin and stabiliser.
    ctx.fillStyle = '#c94f38';
    ctx.beginPath();
    ctx.moveTo(0, 30);
    ctx.lineTo(0, 62);
    ctx.lineTo(-6, 58);
    ctx.lineTo(-5, 38);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#e8704f';
    ctx.beginPath();
    ctx.moveTo(-46, 52);
    ctx.lineTo(-8, 42);
    ctx.lineTo(8, 42);
    ctx.lineTo(46, 52);
    ctx.lineTo(42, 60);
    ctx.lineTo(-42, 60);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(0, 44, 4.6, 0, Math.PI * 2);
    ctx.fill();
    // Navigation lights: red left, green right, white strobe blinking.
    const strobe = Math.sin(state.time * 6) > 0.86;
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#ff4a4a';
    ctx.shadowColor = '#ff4a4a';
    ctx.beginPath(); ctx.arc(-116, 21, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3aff7a';
    ctx.shadowColor = '#3aff7a';
    ctx.beginPath(); ctx.arc(116, 21, 4, 0, Math.PI * 2); ctx.fill();
    if (strobe) {
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = '#ffffff';
      ctx.beginPath(); ctx.arc(0, 60, 4.4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.shadowBlur = 0;
    ctx.restore();
  }

  // Cockpit view: glareshield, lit instrument cluster, nose and prop arc,
  // canopy frame. The ribbon and stars stay in the same flight plane.
  drawCockpit(state) {
    const { ctx, W, H } = this;
    const plane = state.plane;
    ctx.save();
    ctx.translate(W / 2, H * 0.52);
    ctx.rotate(-plane.bank * 0.55);
    ctx.translate(-W / 2, -H * 0.52);
    // Nose and propeller arc.
    ctx.fillStyle = '#e8704f';
    ctx.beginPath();
    ctx.moveTo(W / 2 - 54, H * 0.78);
    ctx.quadraticCurveTo(W / 2, H * 0.6, W / 2 + 54, H * 0.78);
    ctx.lineTo(W / 2 + 70, H * 0.86);
    ctx.lineTo(W / 2 - 70, H * 0.86);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(245,248,255,0.16)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(W / 2, H * 0.665, 128, 34, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    // Canopy frame pillars.
    ctx.fillStyle = 'rgba(24,26,44,0.92)';
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(W * 0.075, 0); ctx.lineTo(W * 0.16, H * 0.8); ctx.lineTo(0, H * 0.86);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(W, 0); ctx.lineTo(W * 0.925, 0); ctx.lineTo(W * 0.84, H * 0.8); ctx.lineTo(W, H * 0.86);
    ctx.closePath(); ctx.fill();
    // Instrument panel across the bottom, gauges lit amber and cyan.
    const panelY = H * 0.8;
    const panelGrad = ctx.createLinearGradient(0, panelY, 0, H);
    panelGrad.addColorStop(0, '#232842');
    panelGrad.addColorStop(1, '#12162c');
    ctx.fillStyle = panelGrad;
    ctx.beginPath();
    ctx.moveTo(0, H);
    ctx.lineTo(0, panelY + 26);
    ctx.quadraticCurveTo(W / 2, panelY - 34, W, panelY + 26);
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,205,120,0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, panelY + 26);
    ctx.quadraticCurveTo(W / 2, panelY - 34, W, panelY + 26);
    ctx.stroke();
    const gauges = [
      { label: 'AIRSPEED', value: `${Math.round(plane.speedKt)}`, unit: 'KT', frac: plane.speedKt / 180, color: '#7ae0ff' },
      { label: 'ALTITUDE', value: `${Math.round(plane.altFt)}`, unit: 'FT', frac: plane.altFt / 4200, color: '#ffd166' },
      { label: 'FUEL', value: `${Math.round(plane.fuel)}`, unit: '%', frac: plane.fuel / 100, color: plane.fuel < 25 ? '#ff6a5a' : '#ffb84d' },
      { label: 'HULL', value: `${Math.round(plane.hull)}`, unit: '%', frac: plane.hull / 100, color: plane.hull < 35 ? '#ff6a5a' : '#8fd0ff' },
    ];
    gauges.forEach((g, i) => {
      const gx = W * [0.18, 0.33, 0.67, 0.82][i] || W * 0.5;
      const gy = panelY + H * 0.085;
      const r = Math.min(W, H) * 0.052;
      ctx.fillStyle = '#0b0f24';
      ctx.beginPath(); ctx.arc(gx, gy, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(190,205,255,0.5)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.strokeStyle = g.color;
      ctx.lineWidth = 4;
      ctx.shadowColor = g.color;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(gx, gy, r - 5, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * clamp(g.frac, 0, 1)));
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#fff3cf';
      ctx.font = `800 ${Math.round(r * 0.52)}px "Avenir Next", "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(g.value, gx, gy + r * 0.18);
      ctx.fillStyle = '#aebcf2';
      ctx.font = `700 ${Math.max(9, Math.round(r * 0.3))}px "Avenir Next", "Segoe UI", sans-serif`;
      ctx.fillText(g.label + (g.unit ? ` ${g.unit}` : ''), gx, gy + r + 15);
    });
    // Attitude ball in the middle of the panel.
    const ax = W / 2, ay = panelY + H * 0.085, ar = Math.min(W, H) * 0.058;
    ctx.save();
    ctx.beginPath(); ctx.arc(ax, ay, ar, 0, Math.PI * 2); ctx.clip();
    ctx.translate(ax, ay);
    ctx.rotate(-plane.bank);
    ctx.fillStyle = '#3a6fb8';
    ctx.fillRect(-ar, -ar, ar * 2, ar);
    ctx.fillStyle = '#8a5a34';
    ctx.fillRect(-ar, 0, ar * 2, ar);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-ar, 0); ctx.lineTo(ar, 0); ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(ax - ar * 0.62, ay); ctx.lineTo(ax - ar * 0.2, ay); ctx.lineTo(ax, ay + 6);
    ctx.lineTo(ax + ar * 0.2, ay); ctx.lineTo(ax + ar * 0.62, ay);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(190,205,255,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(ax, ay, ar, 0, Math.PI * 2); ctx.stroke();
  }

  drawFloaters(state) {
    const { ctx } = this;
    for (const f of state.floaters) {
      const t = (state.time - f.bornAt) / f.life;
      if (t < 0 || t > 1) continue;
      const p = this.project(state, f.x, f.y + t * 0.16);
      ctx.save();
      ctx.globalAlpha = 1 - t * t;
      ctx.font = `900 ${f.size}px "Avenir Next", "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = f.color;
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = 8;
      ctx.fillText(f.text, p.x, p.y);
      ctx.restore();
    }
  }

  // HUD: compass tape with heading, speed tape, altitude tape, mission and
  // quota top-left, score and combo top-right, instrument strip below.
  drawHud(state) {
    const { ctx, W, H } = this;
    const plane = state.plane;
    const font = '"Avenir Next", "Segoe UI", sans-serif';
    ctx.save();
    ctx.textAlign = 'center';

    // Compass tape.
    const tapeW = Math.min(430, W * 0.42);
    const tapeX = W / 2 - tapeW / 2;
    roundRect(ctx, tapeX, 14, tapeW, 40, 10);
    ctx.fillStyle = 'rgba(10,14,38,0.62)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,216,140,0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.save();
    roundRect(ctx, tapeX, 14, tapeW, 40, 10);
    ctx.clip();
    const pxPerDeg = tapeW / 90;
    for (let d = -60; d <= 60; d += 15) {
      const heading = ((Math.round(plane.heading / 15) * 15 + d) % 360 + 360) % 360;
      const offset = ((heading - plane.heading + 540) % 360) - 180;
      const x = W / 2 + offset * pxPerDeg;
      const label = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[heading]
        || (heading % 30 === 0 ? String(heading / 10).padStart(2, '0') : '');
      if (label) {
        ctx.fillStyle = heading % 90 === 0 ? '#ffd166' : '#dfe7ff';
        ctx.font = `800 ${heading % 90 === 0 ? 17 : 13}px ${font}`;
        ctx.fillText(label, x, 41);
      }
      ctx.fillRect(x - 1, 16, 2, 7);
    }
    ctx.restore();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.moveTo(W / 2 - 8, 56);
    ctx.lineTo(W / 2 + 8, 56);
    ctx.lineTo(W / 2, 66);
    ctx.closePath();
    ctx.fill();
    ctx.font = `800 15px ${font}`;
    ctx.fillStyle = '#fff3cf';
    ctx.fillText(`${String(Math.round(plane.heading) % 360).padStart(3, '0')}°`, W / 2, 84);

    // Mission card, top-left.
    ctx.textAlign = 'left';
    roundRect(ctx, 16, 14, 272, 96, 12);
    ctx.fillStyle = 'rgba(10,14,38,0.62)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(160,190,255,0.4)';
    ctx.stroke();
    ctx.fillStyle = '#9fd8ff';
    ctx.font = `800 11.5px ${font}`;
    ctx.fillText(`LOOPLIGHT · ${state.sky.name}`, 30, 36);
    ctx.fillStyle = '#fff6dc';
    ctx.font = `850 17.5px ${font}`;
    ctx.fillText(`Sortie ${state.mission.id}: ${state.mission.title}`, 30, 60);
    ctx.font = `700 14px ${font}`;
    ctx.fillStyle = state.stars >= state.mission.quota ? '#9fe8b0' : '#ffe6ae';
    ctx.fillText(`★ ${state.stars} / ${state.mission.quota} stars`, 30, 82);
    ctx.fillStyle = '#cfd8ff';
    const clock = state.phase === 'landing'
      ? `LANDING ${Math.ceil(state.landing.t)}s`
      : `${Math.floor(state.timer / 60)}:${String(Math.floor(state.timer % 60)).padStart(2, '0')}`;
    ctx.fillText(clock, 150, 82);
    ctx.font = `650 12px ${font}`;
    ctx.fillStyle = state.specialDone ? '#9fe8b0' : '#aebcf2';
    ctx.fillText(`${state.specialDone ? '✓' : '○'} ${state.mission.special.label}`, 30, 101);

    // Score and combo, top-right.
    ctx.textAlign = 'right';
    roundRect(ctx, W - 232, 14, 216, 96, 12);
    ctx.fillStyle = 'rgba(10,14,38,0.62)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,216,140,0.4)';
    ctx.stroke();
    ctx.fillStyle = '#9fd8ff';
    ctx.font = `800 11.5px ${font}`;
    ctx.fillText('SCORE', W - 30, 36);
    ctx.fillStyle = '#fff6dc';
    ctx.font = `900 27px ${font}`;
    ctx.fillText(state.score.toLocaleString('en-US'), W - 30, 66);
    if (state.combo > 1) {
      ctx.fillStyle = '#ffd166';
      ctx.font = `900 19px ${font}`;
      ctx.fillText(`COMBO x${state.combo}`, W - 30, 92);
      const frac = clamp(state.comboTimer / 6, 0, 1);
      ctx.fillStyle = 'rgba(255,209,102,0.85)';
      ctx.fillRect(W - 30 - 120 * frac, 99, 120 * frac, 4);
    } else {
      ctx.fillStyle = '#aebcf2';
      ctx.font = `700 13px ${font}`;
      ctx.fillText(state.bestLoop > 0 ? `Best loop ★ ${state.bestLoop}` : 'Close a loop to harvest', W - 30, 92);
    }

    // Speed tape (left) and altitude tape (right).
    this.drawTape(26, H * 0.3, H * 0.34, plane.speedKt, 40, 40, 'KT', '#7ae0ff');
    this.drawTape(W - 86, H * 0.3, H * 0.34, plane.altFt, 500, 500, 'FT', '#ffd166');

    // Bottom instrument strip in chase view (cockpit has its own panel).
    if (state.camera === 'chase') {
      const stripH = 74;
      const stripY = H - stripH;
      const grad = ctx.createLinearGradient(0, stripY, 0, H);
      grad.addColorStop(0, 'rgba(16,20,48,0.72)');
      grad.addColorStop(1, 'rgba(8,10,30,0.88)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, stripY, W, stripH);
      ctx.strokeStyle = 'rgba(255,205,120,0.35)';
      ctx.beginPath();
      ctx.moveTo(0, stripY);
      ctx.lineTo(W, stripY);
      ctx.stroke();
      const items = [
        { label: 'AIRSPEED', value: `${Math.round(plane.speedKt)} KT`, frac: plane.speedKt / 180, color: '#7ae0ff' },
        { label: 'ALTITUDE', value: `${Math.round(plane.altFt)} FT`, frac: plane.altFt / 4200, color: '#ffd166' },
        { label: 'HEADING', value: `${String(Math.round(plane.heading) % 360).padStart(3, '0')}°`, frac: (plane.heading % 360) / 360, color: '#9fe8b0' },
        { label: 'FUEL', value: `${Math.round(plane.fuel)}%`, frac: plane.fuel / 100, color: plane.fuel < 25 ? '#ff6a5a' : '#ffb84d' },
        { label: 'HULL', value: `${Math.round(plane.hull)}%`, frac: plane.hull / 100, color: plane.hull < 35 ? '#ff6a5a' : '#8fd0ff' },
        { label: 'THROTTLE', value: `${Math.round(plane.throttle * 100)}%`, frac: plane.throttle, color: '#ff9e7a' },
      ];
      const slotW = Math.min(190, W / items.length);
      const startX = W / 2 - (slotW * items.length) / 2;
      items.forEach((item, i) => {
        const cx = startX + slotW * i + slotW / 2;
        ctx.textAlign = 'center';
        ctx.fillStyle = '#8fa3e8';
        ctx.font = `800 10.5px ${font}`;
        ctx.fillText(item.label, cx, stripY + 20);
        ctx.fillStyle = '#fff3cf';
        ctx.font = `900 21px ${font}`;
        ctx.fillText(item.value, cx, stripY + 45);
        ctx.fillStyle = 'rgba(160,180,240,0.28)';
        roundRect(ctx, cx - slotW * 0.34, stripY + 55, slotW * 0.68, 6, 3);
        ctx.fill();
        ctx.fillStyle = item.color;
        ctx.shadowColor = item.color;
        ctx.shadowBlur = 7;
        roundRect(ctx, cx - slotW * 0.34, stripY + 55, slotW * 0.68 * clamp(item.frac, 0, 1), 6, 3);
        ctx.fill();
        ctx.shadowBlur = 0;
      });
      // Attitude ball at the left end of the strip.
      const ax = 52, ay = stripY + stripH / 2, ar = 27;
      ctx.save();
      ctx.beginPath(); ctx.arc(ax, ay, ar, 0, Math.PI * 2); ctx.clip();
      ctx.translate(ax, ay);
      ctx.rotate(-plane.bank);
      ctx.fillStyle = '#3a6fb8';
      ctx.fillRect(-ar, -ar, ar * 2, ar);
      ctx.fillStyle = '#8a5a34';
      ctx.fillRect(-ar, 0, ar * 2, ar);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(-ar, 0); ctx.lineTo(ar, 0); ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(ax - 17, ay); ctx.lineTo(ax - 6, ay); ctx.lineTo(ax, ay + 5);
      ctx.lineTo(ax + 6, ay); ctx.lineTo(ax + 17, ay);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(190,205,255,0.55)';
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(ax, ay, ar, 0, Math.PI * 2); ctx.stroke();
    }

    // Wind gust indicator and low-fuel warning.
    if (Math.abs(state.windGust) > 0.14 && state.phase !== 'settlement') {
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(190,225,255,0.95)';
      ctx.font = `800 14px ${font}`;
      const arrow = state.windGust > 0 ? 'WIND →→' : '←← WIND';
      ctx.fillText(arrow, W / 2, H - 92);
    }
    if (plane.fuel < 22 && state.phase === 'fly' && Math.sin(state.time * 6) > 0) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff8a70';
      ctx.font = `900 17px ${font}`;
      ctx.fillText('LOW FUEL — HARVEST STARS TO REFILL', W / 2, 118);
    }
    ctx.restore();
  }

  drawTape(x, y, h, value, step, major, unit, color) {
    const { ctx } = this;
    const font = '"Avenir Next", "Segoe UI", sans-serif';
    roundRect(ctx, x, y, 60, h, 10);
    ctx.fillStyle = 'rgba(10,14,38,0.55)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(160,190,255,0.35)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.save();
    roundRect(ctx, x, y, 60, h, 10);
    ctx.clip();
    const pxPerUnit = h / (step * 4.4);
    const first = Math.floor((value - step * 2.4) / step) * step;
    ctx.textAlign = 'center';
    for (let v = first; v <= value + step * 2.6; v += step) {
      if (v < 0) continue;
      const ty = y + h / 2 - (v - value) * pxPerUnit;
      ctx.fillStyle = v % (major * 2) === 0 ? '#fff3cf' : '#aebcf2';
      ctx.font = `750 12.5px ${font}`;
      ctx.fillText(String(Math.round(v)), x + 30, ty + 4);
      ctx.fillRect(x + 4, ty, 9, 1.8);
      ctx.fillRect(x + 47, ty, 9, 1.8);
    }
    ctx.restore();
    // Current-value window in the middle of the tape.
    roundRect(ctx, x - 3, y + h / 2 - 15, 66, 30, 7);
    ctx.fillStyle = 'rgba(12,16,44,0.92)';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 16px ${font}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(value)), x + 30, y + h / 2 + 6);
    ctx.fillStyle = color;
    ctx.font = `800 10.5px ${font}`;
    ctx.fillText(unit, x + 30, y - 8);
  }
}
