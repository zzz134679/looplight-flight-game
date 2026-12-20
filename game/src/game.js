// LOOPLIGHT 画圈收星 — draw a loop, harvest the stars.
//
// The aircraft trails a glowing ribbon in its flight plane. Fly a full
// circle so the ribbon closes on itself and every star inside the loop is
// harvested at once: bigger loops take more, chained loops multiply, storm
// clouds snap the ribbon, harvested stars refill the fuel. Six 90-second
// sorties across three skies, each ending on a lit runway.
//
// Opens already flying, first star ring dead ahead: no menu in the way.

import { SKIES, SORTIES, TROPHIES, CLUSTER_SHAPES } from './data.js';
import {
  PLANE_BOUNDS, clamp, makeCluster, tutorialCluster,
  polygonArea, pointInPolygon,
} from './world.js';
import { Renderer } from './render.js';
import { FlightAudio } from './audio.js';

const canvas = document.getElementById('sky');
const bannerEl = document.getElementById('banner');
const toastEl = document.getElementById('toast');
const overlayEl = document.getElementById('overlay');
const overlayContent = document.getElementById('overlay-content');
const renderer = new Renderer(canvas);
const audio = new FlightAudio();

const SAVE_KEY = 'looplight-save-v1';
function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* private mode: play without saving */ }
  return { unlocked: 1, missionStars: {}, trophies: [], totalStars: 0, skiesFlown: [] };
}
const save = loadSave();
function persist() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* ignore */ }
}

const state = {
  time: 0,
  phase: 'fly', // fly | landing | settlement
  paused: false,
  staged: false,
  camera: 'chase',
  mission: SORTIES[0],
  sky: SKIES.coast,
  plane: null,
  trail: [],
  clusters: [],
  storms: [],
  particles: [],
  floaters: [],
  loopFx: [],
  flyingStars: [],
  guide: null,
  closureHint: null,
  stars: 0,
  score: 0,
  combo: 0,
  comboTimer: 0,
  bestLoop: 0,
  loops: 0,
  timer: 90,
  distance: 0,
  windGust: 0,
  shake: 0,
  specialDone: false,
  stormHits: 0,
  landing: { t: 14, total: 14 },
  result: null,
};
let clusterSeq = 1;
let clusterTimer = 0;
let stormTimer = 0;
let trailTimer = 0;
let lastLoopAt = -99;
let loopCooldownUntil = 0;
let invulnerableUntil = 0;
let bannerUntil = 0;
let toastUntil = 0;
let firstLoopDone = false;
let warnedFuel = false;
let settleAt = 0;
let pendingGrade = null;

function banner(html, seconds = 3.6) {
  bannerEl.innerHTML = html;
  bannerEl.classList.remove('hidden');
  bannerUntil = state.time + seconds;
}
function hideBanner() { bannerEl.classList.add('hidden'); }

function toast(title, body) {
  toastEl.innerHTML = `<b>${title}</b><span>${body}</span>`;
  toastEl.classList.remove('hidden');
  toastUntil = state.time + 4.2;
}

function earn(id) {
  if (save.trophies.includes(id)) return;
  const trophy = TROPHIES.find((t) => t.id === id);
  if (!trophy) return;
  save.trophies.push(id);
  persist();
  toast('TROPHY EARNED', `${trophy.name} — ${trophy.hint}`);
}

function freshPlane() {
  return {
    x: -0.42, y: -0.3, vx: 0.24, vy: 0.1,
    bank: 0, throttle: 0.55, speedKt: 112, altFt: 1700,
    heading: state.sky.heading, fuel: 100, hull: 100,
  };
}

function startSortie(missionId) {
  const mission = SORTIES.find((m) => m.id === missionId) || SORTIES[0];
  state.mission = mission;
  state.sky = SKIES[mission.sky];
  state.phase = 'fly';
  state.paused = false;
  state.staged = false;
  state.camera = 'chase';
  state.plane = freshPlane();
  state.trail = [];
  state.clusters = [];
  state.storms = [];
  state.particles = [];
  state.floaters = [];
  state.loopFx = [];
  state.flyingStars = [];
  state.stars = 0;
  state.score = 0;
  state.combo = 0;
  state.comboTimer = 0;
  state.bestLoop = 0;
  state.loops = 0;
  state.timer = mission.seconds;
  state.windGust = 0;
  state.shake = 0;
  state.specialDone = false;
  state.stormHits = 0;
  state.result = null;
  state.guide = null;
  state.closureHint = null;
  clusterSeq = 1;
  clusterTimer = mission.id === 1 ? 9 : 2.2;
  stormTimer = mission.id === 1 ? 20 : 5;
  lastLoopAt = -99;
  loopCooldownUntil = 0;
  invulnerableUntil = 0;
  warnedFuel = false;
  pendingGrade = null;
  if (!save.skiesFlown.includes(mission.sky)) {
    save.skiesFlown.push(mission.sky);
    if (save.skiesFlown.length >= 3) earn('three-skies');
    persist();
  }
  hideOverlay();
  if (mission.id === 1 && !firstLoopDone) {
    const tutorial = tutorialCluster(state.time);
    state.clusters.push(tutorial);
    state.guide = tutorial;
    banner('绕一圈，把星星圈进来<small>DRAW A LOOP AROUND THE STARS · ARROWS / WASD / DRAG TO STEER</small>', 7);
  } else {
    spawnCluster();
    spawnCluster();
    banner(`Sortie ${mission.id}: ${mission.title}<small>${mission.brief}</small>`, 5);
  }
}

// ---------- spawning ----------
function spawnCluster() {
  const mission = state.mission;
  const shape = CLUSTER_SHAPES[Math.floor(Math.random() * CLUSTER_SHAPES.length)];
  const cx = (Math.random() * 2 - 1) * 0.58;
  const cy = -0.18 + Math.random() * 0.62;
  const radius = 0.24 + Math.random() * 0.1 + mission.id * 0.012;
  state.clusters.push(makeCluster(shape, cx, cy, radius, clusterSeq++, state.time));
}

function spawnStorm() {
  const fromLeft = Math.random() < 0.5;
  state.storms.push({
    x: fromLeft ? -1.25 : 1.25,
    y: -0.25 + Math.random() * 0.85,
    vx: (fromLeft ? 1 : -1) * (0.045 + Math.random() * 0.035),
    vy: (Math.random() - 0.5) * 0.02,
    r: 0.17 + Math.random() * 0.07,
    phase: Math.random() * Math.PI * 2,
  });
}

function burst(x, y, color, count = 22, speed = 0.55) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.35 + Math.random() * 0.85);
    state.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      r: 2 + Math.random() * 3.4, color,
      bornAt: state.time, life: 0.55 + Math.random() * 0.6,
    });
  }
}

function floater(x, y, text, color = '#ffe29a', size = 30) {
  state.floaters.push({ x, y, text, color, size, bornAt: state.time, life: 1.7 });
}

// ---------- input: keyboard, mouse target, touch drag ----------
const keys = new Set();
let pointerTarget = null;
let pointerSeenAt = -99;
let tookControl = false;

function takeControl() {
  if (!tookControl) {
    tookControl = true;
    audio.ensure();
  }
}
window.addEventListener('keydown', (event) => {
  const code = event.code;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(code)) {
    event.preventDefault();
  }
  takeControl();
  audio.ensure();
  if (code === 'KeyC') {
    state.camera = state.camera === 'chase' ? 'cockpit' : 'chase';
    banner(state.camera === 'cockpit' ? 'COCKPIT VIEW<small>C FOR CHASE VIEW</small>' : 'CHASE VIEW<small>C FOR COCKPIT VIEW</small>', 1.6);
  } else if (code === 'KeyM') {
    banner(audio.toggleMute() ? 'SOUND OFF' : 'SOUND ON', 1.4);
  } else if (code === 'KeyR') {
    startSortie(state.mission.id);
  } else if (code === 'Escape') {
    if (overlayEl.classList.contains('hidden')) showBoard();
    else hideOverlay();
  } else if (code === 'Enter' && state.phase === 'settlement') {
    const next = Math.min(state.mission.id + 1, SORTIES.length);
    startSortie(state.result && state.result.passed ? next : state.mission.id);
  }
  keys.add(code);
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => keys.clear());
window.addEventListener('resize', () => renderer.resize());

function screenToPlane(clientX, clientY) {
  const scaleX = Math.min(window.innerWidth * 0.345, window.innerHeight * 0.6);
  const scaleY = window.innerHeight * 0.42;
  return {
    x: state.plane.x * 0.34 + (clientX - window.innerWidth / 2) / scaleX,
    y: state.plane.y * 0.28 - (clientY - window.innerHeight * 0.455) / scaleY,
  };
}
canvas.addEventListener('pointermove', (event) => {
  if (event.pointerType === 'mouse' && event.buttons === 0 && !tookControl) return;
  takeControl();
  audio.ensure();
  pointerTarget = screenToPlane(event.clientX, event.clientY);
  pointerSeenAt = state.time;
});
canvas.addEventListener('pointerdown', (event) => {
  takeControl();
  audio.ensure();
  pointerTarget = screenToPlane(event.clientX, event.clientY);
  pointerSeenAt = state.time;
});
for (const [id, code] of [['touch-throttle-up', 'ShiftLeft'], ['touch-throttle-down', 'ControlLeft'], ['touch-brake', 'Space']]) {
  const el = document.getElementById(id);
  if (!el) continue;
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); takeControl(); audio.ensure(); keys.add(code); });
  el.addEventListener('pointerup', () => keys.delete(code));
  el.addEventListener('pointerleave', () => keys.delete(code));
}

function readInput() {
  let ix = 0;
  let iy = 0;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) ix -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) ix += 1;
  if (keys.has('ArrowUp') || keys.has('KeyW')) iy += 1;
  if (keys.has('ArrowDown') || keys.has('KeyS')) iy -= 1;
  if (ix === 0 && iy === 0 && pointerTarget && state.time - pointerSeenAt < 2.6) {
    const dx = pointerTarget.x - state.plane.x;
    const dy = pointerTarget.y - state.plane.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.045) {
      ix = clamp(dx * 2.6, -1, 1);
      iy = clamp(dy * 2.6, -1, 1);
    }
  }
  if (!tookControl && state.phase === 'fly') {
    // Opening glide: a gentle S-curve toward the first ring until the
    // pilot touches anything. The loop itself is theirs to close.
    ix = 0.36;
    iy = Math.sin(state.time * 0.9) * 0.2 + 0.1;
  }
  return { ix, iy, brake: keys.has('Space') };
}

// ---------- the loop: closure detection and harvest ----------
function segmentsCross(a, b, c, d) {
  const cross = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}

function checkLoopClosure(prevX, prevY) {
  state.closureHint = null;
  const trail = state.trail;
  const plane = state.plane;
  if (trail.length < 22 || state.time < loopCooldownUntil) return;
  let best = null;
  // Proximity closure: the aircraft returns to its own older ribbon.
  // Generous radius plus a lit join point makes the first loop forgiving.
  for (let i = 0; i < trail.length - 16; i++) {
    const p = trail[i];
    if (state.time - p.t < 1.25) continue;
    const dist = Math.hypot(plane.x - p.x, plane.y - p.y);
    if (dist < 0.3 && (!state.closureHint || dist < state.closureHint.dist)) {
      state.closureHint = { x: p.x, y: p.y, dist };
    }
    if (dist > 0.155) continue;
    const polygon = trail.slice(i).concat([{ x: plane.x, y: plane.y }]);
    const area = polygonArea(polygon);
    if (area > 0.065 && (!best || area > best.area)) best = { polygon, area };
  }
  // Crossing closure: the newest ribbon segment cuts an older one.
  if (!best) {
    const a = { x: prevX, y: prevY };
    const b = { x: plane.x, y: plane.y };
    for (let j = 0; j < trail.length - 18; j++) {
      if (state.time - trail[j].t < 1.25) continue;
      if (!segmentsCross(a, b, trail[j], trail[j + 1])) continue;
      const polygon = trail.slice(j + 1).concat([b]);
      const area = polygonArea(polygon);
      if (area > 0.065) { best = { polygon, area }; break; }
    }
  }
  if (best) closeLoop(best.polygon, best.area);
}

function closeLoop(polygon, area) {
  const plane = state.plane;
  let cx = 0;
  let cy = 0;
  for (const p of polygon) { cx += p.x; cy += p.y; }
  cx /= polygon.length;
  cy /= polygon.length;
  const harvested = [];
  for (const cluster of state.clusters) {
    for (const star of cluster.stars) {
      if (!star.taken && pointInPolygon(star.x, star.y, polygon)) {
        star.taken = true;
        harvested.push(star);
        state.flyingStars.push({ x: star.x, y: star.y, phase: star.phase });
      }
    }
  }
  const count = harvested.length;
  state.loops += 1;
  state.bestLoop = Math.max(state.bestLoop, count);
  if (count > 0) {
    state.combo = state.time - lastLoopAt < 6 ? state.combo + 1 : 1;
    state.comboTimer = 6;
    lastLoopAt = state.time;
    state.stars += count;
    plane.fuel = clamp(plane.fuel + count * 2.4, 0, 100);
  }
  const gained = Math.round(count * 100 * Math.max(state.combo, 1) + area * 850 * Math.max(state.combo, 1));
  state.score += gained;
  state.loopFx.push({ points: polygon, cx, cy, bornAt: state.time, life: 0.85 });
  burst(cx, cy, '#ffd166', 16 + count * 3, 0.5);
  burst(plane.x, plane.y, '#fff3cf', 14, 0.4);
  audio.loopClosed(state.combo, count);
  if (count > 0) {
    floater(cx, cy + 0.08, `+${count} ★${state.combo > 1 ? `  x${state.combo}` : ''}`, '#ffe29a', count >= 8 ? 42 : 33);
    if (!firstLoopDone) {
      firstLoopDone = true;
      state.guide = null;
      earn('first-loop');
      banner('圈住了！环越大，收得越多<small>BIGGER LOOP, BIGGER HARVEST · CHAIN LOOPS FOR COMBO</small>', 4.2);
    }
  } else {
    floater(cx, cy, 'LOOP!', '#bfe6ff', 26);
  }
  if (count >= 8) earn('loop-8');
  if (count >= 12) earn('loop-12');
  if (state.combo >= 3) earn('combo-3');
  if (state.combo >= 5) earn('combo-5');
  checkSpecial(count);
  // Keep a short tail of ribbon so the next circle can start at once.
  state.trail = state.trail.slice(-7);
  loopCooldownUntil = state.time + 0.85;
  state.closureHint = null;
  if (state.phase === 'fly' && state.stars >= state.mission.quota) {
    banner('QUOTA HARVESTED — BRING HER HOME<small>LINE UP ON THE LIT RUNWAY</small>', 3.6);
    beginLanding();
  }
}

function checkSpecial(loopCount = 0) {
  if (state.specialDone) return;
  const special = state.mission.special;
  if (special.kind === 'loop' && loopCount >= special.need) state.specialDone = true;
  if (special.kind === 'combo' && state.combo >= special.need) state.specialDone = true;
  if (state.specialDone) {
    state.score += 750;
    toast('SPECIAL GOAL', `${special.label} · +750`);
  }
}

// ---------- storms: ribbon snap and hull strikes ----------
function updateStorms(dt) {
  const plane = state.plane;
  stormTimer -= dt;
  if (stormTimer <= 0 && state.storms.length < state.mission.storms && state.phase === 'fly') {
    spawnStorm();
    stormTimer = 7;
  }
  for (const storm of state.storms) {
    storm.x += storm.vx * dt;
    storm.y += storm.vy * dt + Math.sin(state.time * 0.7 + storm.phase) * 0.008 * dt;
    if (storm.x > 1.45 || storm.x < -1.45) {
      storm.x = storm.vx > 0 ? -1.3 : 1.3;
      storm.y = -0.25 + Math.random() * 0.85;
    }
    // A storm through the ribbon cuts it: only the part after the cloud
    // survives, so a half-drawn circle must be drawn again.
    if (state.trail.length > 14 && state.time >= loopCooldownUntil) {
      let cutAt = -1;
      for (let i = 0; i < state.trail.length - 8; i++) {
        const p = state.trail[i];
        if (Math.hypot(p.x - storm.x, p.y - storm.y) < storm.r * 0.78) cutAt = i;
      }
      if (cutAt > state.trail.length * 0.35) {
        state.trail = state.trail.slice(cutAt + 1);
        state.combo = 0;
        state.comboTimer = 0;
        loopCooldownUntil = state.time + 0.7;
        floater(storm.x, storm.y + 0.16, 'RIBBON SNAPPED', '#ff9a80', 24);
        burst(storm.x, storm.y, '#9fb6ff', 16, 0.45);
        audio.ribbonSnap();
      }
    }
    // A storm through the aircraft costs hull.
    const dist = Math.hypot(plane.x - storm.x, plane.y - storm.y);
    if (dist < storm.r * 0.7 && state.time > invulnerableUntil && state.phase === 'fly') {
      invulnerableUntil = state.time + 2.6;
      state.stormHits += 1;
      plane.hull = clamp(plane.hull - 14, 0, 100);
      state.trail = [];
      state.combo = 0;
      state.comboTimer = 0;
      state.shake = 1;
      burst(plane.x, plane.y, '#c8d6ff', 30, 0.7);
      floater(plane.x, plane.y + 0.18, 'STORM STRIKE −14 HULL', '#ff8a70', 25);
      audio.thunder();
      banner('STORM STRIKE<small>KEEP THE RIBBON AND THE AIRCRAFT CLEAR OF THE CELLS</small>', 2.6);
      if (plane.hull <= 0) finishSortie('crash');
    }
  }
}

// ---------- landing and settlement ----------
function beginLanding() {
  if (state.phase !== 'fly') return;
  state.phase = 'landing';
  state.landing = { t: 14, total: 14 };
  state.guide = null;
  banner('FINAL APPROACH<small>PUT THE AIRCRAFT IN THE GREEN TOUCHDOWN RING</small>', 4);
}

function gradeLanding() {
  const plane = state.plane;
  const offset = Math.hypot(plane.x - 0, plane.y + 0.36);
  let grade;
  if (offset < 0.17) grade = 'greaser';
  else if (offset < 0.34) grade = 'firm';
  else if (offset < 0.55) grade = 'hard';
  else grade = 'crash';
  if (grade === 'hard') plane.hull = clamp(plane.hull - 22, 0, 100);
  if (grade === 'crash') plane.hull = clamp(plane.hull - 55, 0, 100);
  if (plane.hull <= 0) grade = 'crash';
  state.shake = grade === 'greaser' ? 0.25 : grade === 'firm' ? 0.5 : 1.2;
  burst(plane.x, plane.y - 0.12, grade === 'crash' ? '#ff8a70' : '#ffe9a8', 34, 0.6);
  audio.touchdown(grade);
  pendingGrade = grade;
  settleAt = state.time + 1.5;
  const words = {
    greaser: 'GREASER — DEAD CENTRE',
    firm: 'FIRM TOUCHDOWN',
    hard: 'HARD LANDING — HULL DAMAGE',
    crash: 'CRASHED SHORT OF THE RUNWAY',
  };
  banner(words[grade], 2.4);
}

function finishSortie(forcedGrade = null) {
  if (state.phase === 'settlement') return;
  const grade = forcedGrade || pendingGrade || 'firm';
  const quotaMet = state.stars >= state.mission.quota;
  if (state.mission.special.kind === 'clean' && state.stormHits === 0 && quotaMet) {
    state.specialDone = true;
  }
  const landed = grade === 'greaser' || grade === 'firm' || grade === 'hard';
  const passed = quotaMet && landed;
  let rating = 0;
  if (quotaMet) rating += 1;
  if (state.specialDone && landed) rating += 1;
  if (grade === 'greaser' || grade === 'firm') rating += 1;
  if (!landed) rating = 0;
  state.score += rating * 500 + (grade === 'greaser' ? 600 : 0);
  state.phase = 'settlement';
  state.result = { grade, quotaMet, passed, rating };
  save.totalStars += state.stars;
  if (save.totalStars >= 100) earn('stars-100');
  if (grade === 'greaser') earn('greaser');
  if (state.stormHits === 0 && landed && quotaMet) earn('clean');
  if (landed && state.plane.fuel >= 40) earn('fuel');
  if (passed && state.mission.id === SORTIES.length) earn('finale');
  if (quotaMet && state.specialDone && grade === 'greaser') earn('perfect');
  if (passed) {
    save.unlocked = Math.max(save.unlocked, Math.min(state.mission.id + 1, SORTIES.length));
    const prev = save.missionStars[state.mission.id] || 0;
    save.missionStars[state.mission.id] = Math.max(prev, rating);
  }
  persist();
  showSettlement();
}

// ---------- per-frame update ----------
function update(dt) {
  const plane = state.plane;
  const mission = state.mission;
  state.shake = Math.max(0, state.shake - dt * 2.4);
  if (bannerUntil && state.time > bannerUntil) { hideBanner(); bannerUntil = 0; }
  if (toastUntil && state.time > toastUntil) { toastEl.classList.add('hidden'); toastUntil = 0; }
  if (state.paused || state.staged) return;

  const input = readInput();
  if (keys.has('ShiftLeft') || keys.has('ShiftRight')) plane.throttle = clamp(plane.throttle + dt * 0.55, 0, 1);
  if (keys.has('ControlLeft') || keys.has('ControlRight')) plane.throttle = clamp(plane.throttle - dt * 0.55, 0, 1);

  // Gusting wind, stronger on later sorties, shown on the HUD.
  state.windGust = mission.wind * Math.sin(state.time * 0.45 + mission.id) * 0.6
    + mission.wind * Math.sin(state.time * 1.7) * 0.25;

  const agility = input.brake ? 3.4 : 2.7;
  const maxSpeed = input.brake ? 0.52 : 0.88;
  plane.vx += (input.ix * agility + state.windGust * 0.55) * dt;
  plane.vy += input.iy * agility * dt;
  const damping = Math.exp(-dt * (input.brake ? 3.4 : 2.5));
  plane.vx *= damping;
  plane.vy *= damping;
  const speed = Math.hypot(plane.vx, plane.vy);
  if (speed > maxSpeed) {
    plane.vx *= maxSpeed / speed;
    plane.vy *= maxSpeed / speed;
  }
  const prevX = plane.x;
  const prevY = plane.y;
  plane.x = clamp(plane.x + plane.vx * dt, -PLANE_BOUNDS.x, PLANE_BOUNDS.x);
  plane.y = clamp(plane.y + plane.vy * dt, PLANE_BOUNDS.yBottom, PLANE_BOUNDS.yTop);
  if (Math.abs(plane.x) >= PLANE_BOUNDS.x) plane.vx *= 0.4;
  if (plane.y <= PLANE_BOUNDS.yBottom || plane.y >= PLANE_BOUNDS.yTop) plane.vy *= 0.4;
  plane.bank += (clamp(plane.vx * 0.85, -0.72, 0.72) - plane.bank) * Math.min(1, dt * 7);

  // Instruments: airspeed from throttle, altitude from the flight plane,
  // heading swinging with the bank around the sky's base course.
  plane.speedKt = 56 + plane.throttle * 108 - (input.brake ? 20 : 0) + plane.vy * 9;
  plane.altFt = Math.max(120, 850 + (plane.y - PLANE_BOUNDS.yBottom) * 2350);
  plane.heading = ((state.sky.heading + plane.vx * 46 + Math.sin(state.time * 0.06) * 3) % 360 + 360) % 360;
  state.distance += plane.speedKt * dt * 0.017;
  audio.setEngine(plane.throttle, plane.speedKt);

  if (state.phase === 'fly') {
    state.timer -= dt;
    plane.fuel = clamp(plane.fuel - dt * (0.5 + plane.throttle * 0.42), 0, 100);
    if (plane.fuel < 22 && !warnedFuel) {
      warnedFuel = true;
      audio.warning();
      banner('LOW FUEL<small>HARVESTED STARS REFILL THE TANK</small>', 3);
    }
    if (plane.fuel <= 0) {
      banner('TANK DRY — GLIDING TO THE RUNWAY', 3);
      beginLanding();
    } else if (state.timer <= 0) {
      banner(state.stars >= mission.quota ? 'TIME — BRING HER HOME' : 'TIME UP — LAND WHAT YOU HAVE', 3);
      beginLanding();
    }
    // Ribbon emission and ageing.
    trailTimer -= dt;
    const last = state.trail[state.trail.length - 1];
    if (trailTimer <= 0 || !last || Math.hypot(plane.x - last.x, plane.y - last.y) > 0.035) {
      state.trail.push({ x: plane.x, y: plane.y, t: state.time });
      trailTimer = 0.045;
      if (Math.random() < 0.5) {
        state.particles.push({
          x: plane.x - plane.vx * 0.05, y: plane.y - 0.05,
          vx: -plane.vx * 0.2, vy: -0.08, r: 2.2,
          color: '#ffca7a', bornAt: state.time, life: 0.5,
        });
      }
    }
    state.trail = state.trail.filter((p) => state.time - p.t < 7.5);
    checkLoopClosure(prevX, prevY);
    // Cluster supply: keep two or three rings aloft.
    clusterTimer -= dt;
    const live = state.clusters.filter((c) => c.stars.some((s) => !s.taken)).length;
    if (clusterTimer <= 0 && live < 3) {
      spawnCluster();
      clusterTimer = mission.clusterEvery;
    }
    state.clusters = state.clusters.filter(
      (c) => c.tutorial || state.time - c.bornAt < c.life + 0.5,
    );
  } else if (state.phase === 'landing') {
    state.landing.t -= dt;
    state.trail = state.trail.filter((p) => state.time - p.t < 2.2);
    if (state.landing.t <= 0 && !pendingGrade) gradeLanding();
    if (pendingGrade && state.time >= settleAt) finishSortie();
  }

  if (state.comboTimer > 0) {
    state.comboTimer -= dt;
    if (state.comboTimer <= 0) state.combo = 0;
  }
  updateStorms(dt);

  // Harvested stars stream into the aircraft.
  for (const flyer of state.flyingStars) {
    flyer.x += (plane.x - flyer.x) * Math.min(1, dt * 5.2);
    flyer.y += (plane.y - flyer.y) * Math.min(1, dt * 5.2);
  }
  state.flyingStars = state.flyingStars.filter(
    (f) => Math.hypot(f.x - plane.x, f.y - plane.y) > 0.035,
  );
  for (const p of state.particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy -= dt * 0.24;
  }
  state.particles = state.particles.filter((p) => state.time - p.bornAt < p.life);
  state.floaters = state.floaters.filter((f) => state.time - f.bornAt < f.life);
  state.loopFx = state.loopFx.filter((f) => state.time - f.bornAt < f.life);
}

// ---------- mission board and settlement ----------
function hideOverlay() {
  overlayEl.classList.add('hidden');
  state.paused = false;
}

function showBoard() {
  state.paused = true;
  const cards = SORTIES.map((m) => {
    const locked = m.id > save.unlocked;
    const rating = save.missionStars[m.id] || 0;
    const stars = '★'.repeat(rating) + '☆'.repeat(3 - rating);
    return `<div class="sortie-card ${locked ? 'locked' : ''}" data-sortie="${m.id}">
      <div class="sky-name">${SKIES[m.sky].name} · SORTIE ${m.id}</div>
      <h3>${m.title}</h3>
      <p>${m.brief}</p>
      <div class="meta">★ ${m.quota} quota · ${m.seconds}s · ${m.storms} storm${m.storms > 1 ? 's' : ''} · ${m.special.label}
      <span class="stars">${locked ? '🔒' : stars}</span></div>
    </div>`;
  }).join('');
  const trophies = TROPHIES.map((t) => save.trophies.includes(t.id)
    ? `<span class="won">🏆 ${t.name}</span>`
    : `<span>○ ${t.name}</span>`).join(' · ');
  overlayContent.innerHTML = `
    <h1><span class="loop-word">LOOP</span>LIGHT 画圈收星</h1>
    <p class="tagline">Draw a loop with your ribbon trail — every star inside it is yours.</p>
    <p class="how">Fly a full circle so the glowing ribbon <b>closes on itself</b> and the whole
    star cluster inside is harvested at once. <b>Bigger loops</b> take more, <b>chained loops</b>
    multiply, <b>storm clouds</b> snap the ribbon and dent the hull, and harvested stars
    <b>refill the fuel</b>. Meet the quota, then land on the lit runway. Six sorties, three skies.</p>
    <div class="board-grid">${cards}</div>
    <div class="board-foot">
      <button class="big-button" data-action="fly">FLY SORTIE ${Math.min(save.unlocked, SORTIES.length)}</button>
      <button class="ghost-button" data-action="resume">BACK TO FLIGHT (ESC)</button>
    </div>
    <p class="trophy-strip" style="margin-top:16px"><b>TROPHIES ${save.trophies.length}/${TROPHIES.length}</b><br>${trophies}</p>
    <p class="controls-line"><b>←→↑↓ / WASD / drag</b> steer · <b>Shift/Ctrl</b> throttle ·
    <b>Space</b> brake for tight circles · <b>C</b> cockpit/chase · <b>R</b> restart · <b>M</b> mute · <b>Esc</b> board</p>`;
  overlayEl.classList.remove('hidden');
}

function showSettlement() {
  const r = state.result;
  const m = state.mission;
  const gradeWords = {
    greaser: 'Greaser — dead centre', firm: 'Firm touchdown',
    hard: 'Hard landing', crash: 'Crashed',
  };
  const ratingStars = '★'.repeat(r.rating) + '☆'.repeat(3 - r.rating);
  const headline = r.passed
    ? (m.id === SORTIES.length ? 'THE GRAND LOOP IS YOURS' : 'SORTIE COMPLETE')
    : (r.grade === 'crash' ? 'THE RIBBON FALLS' : 'SHORT OF THE QUOTA');
  overlayContent.innerHTML = `
    <h1>${headline}</h1>
    <p class="tagline">Sortie ${m.id}: ${m.title} · ${state.sky.name}</p>
    <div class="settlement-stars">${ratingStars}</div>
    <div class="settlement-rows">
      <div class="row"><span>Stars harvested</span><b>★ ${state.stars} / ${m.quota} ${r.quotaMet ? '✓' : ''}</b></div>
      <div class="row"><span>Loops closed · best loop</span><b>${state.loops} · ★ ${state.bestLoop}</b></div>
      <div class="row"><span>Special: ${m.special.label}</span><b>${state.specialDone ? '✓ done' : '—'}</b></div>
      <div class="row"><span>Landing</span><b>${gradeWords[r.grade]}</b></div>
      <div class="row"><span>Fuel · hull remaining</span><b>${Math.round(state.plane.fuel)}% · ${Math.round(state.plane.hull)}%</b></div>
      <div class="row"><span>Score</span><b>${state.score.toLocaleString('en-US')}</b></div>
    </div>
    <div class="board-foot">
      ${r.passed && m.id < SORTIES.length
        ? `<button class="big-button" data-action="next">NEXT SORTIE ${m.id + 1} (ENTER)</button>`
        : `<button class="big-button" data-action="retry">FLY IT AGAIN (ENTER)</button>`}
      <button class="ghost-button" data-action="board">MISSION BOARD</button>
    </div>
    <p class="controls-line">Bigger loops, tighter chains, cleaner landings: the ribbon remembers.</p>`;
  overlayEl.classList.remove('hidden');
}

overlayContent.addEventListener('click', (event) => {
  audio.ensure();
  audio.uiClick();
  const card = event.target.closest('[data-sortie]');
  if (card) {
    const id = Number(card.dataset.sortie);
    if (id <= save.unlocked) startSortie(id);
    return;
  }
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const action = button.dataset.action;
  if (action === 'fly') startSortie(Math.min(save.unlocked, SORTIES.length));
  else if (action === 'resume') hideOverlay();
  else if (action === 'board') showBoard();
  else if (action === 'retry') startSortie(state.mission.id);
  else if (action === 'next') startSortie(Math.min(state.mission.id + 1, SORTIES.length));
});

// ---------- staged scenes for screenshots (real renders of the game) ----------
function stageLoop(cx, cy, radius, planeAngle) {
  const points = [];
  const steps = 64;
  for (let i = 0; i <= steps; i++) {
    const a = planeAngle - (i / steps) * Math.PI * 2;
    points.push({
      x: cx + Math.cos(a) * radius,
      y: cy + Math.sin(a) * radius * 0.8,
      t: state.time - (steps - i) * 0.07,
    });
  }
  state.trail = points;
  state.plane.x = cx + Math.cos(planeAngle) * radius;
  state.plane.y = cy + Math.sin(planeAngle) * radius * 0.8;
  state.plane.bank = 0.52;
  state.plane.vx = 0.5;
  const polygon = points.map((p) => ({ x: p.x, y: p.y }));
  state.loopFx = [{ points: polygon, cx, cy, bornAt: state.time - 0.12, life: 2.6 }];
  return polygon;
}

function stageScene(name) {
  state.staged = true;
  toastEl.classList.add('hidden');
  tookControl = true;
  if (name === 'cover') {
    startSortie(1);
    state.staged = true;
    state.clusters = [];
    state.guide = null;
    const cluster = makeCluster('ring', 0.02, 0.2, 0.23, 90, state.time - 2);
    state.clusters.push(cluster);
    const extra = makeCluster('arc', 0.78, 0.58, 0.16, 91, state.time - 2);
    state.clusters.push(extra);
    stageLoop(0.02, 0.2, 0.46, -0.35);
    state.stars = 8;
    state.score = 2450;
    state.combo = 2;
    state.comboTimer = 4.5;
    state.bestLoop = 8;
    state.loops = 2;
    state.timer = 71;
    state.plane.fuel = 86;
    state.plane.throttle = 0.68;
    state.plane.speedKt = 129;
    state.plane.altFt = 2380;
    state.plane.heading = 58;
    state.distance = 42;
    floater(0.02, 0.34, '+8 ★  x2', '#ffe29a', 40);
    banner('LOOPLIGHT 画圈收星<small>DRAW A LOOP · HARVEST EVERY STAR INSIDE</small>', 999);
  } else if (name === 'storm') {
    startSortie(3);
    state.staged = true;
    state.clusters = [];
    const cluster = makeCluster('spiral', -0.08, 0.22, 0.3, 92, state.time - 2);
    state.clusters.push(cluster);
    const extra = makeCluster('diamond', 0.66, 0.55, 0.19, 93, state.time - 2);
    state.clusters.push(extra);
    stageLoop(-0.08, 0.22, 0.5, 0.5);
    state.storms = [{
      x: 0.72, y: -0.08, vx: -0.05, vy: 0, r: 0.21, phase: 1.4,
    }, {
      x: -0.86, y: 0.58, vx: 0.04, vy: 0, r: 0.17, phase: 3.1,
    }];
    state.stars = 24;
    state.score = 8920;
    state.combo = 3;
    state.comboTimer = 3.8;
    state.bestLoop = 10;
    state.loops = 5;
    state.timer = 38;
    state.plane.fuel = 57;
    state.plane.hull = 86;
    state.plane.throttle = 0.74;
    state.plane.speedKt = 136;
    state.plane.altFt = 2640;
    state.plane.heading = 331;
    state.distance = 96;
    state.windGust = 0.24;
    floater(-0.08, 0.4, '+10 ★  x3', '#ffe29a', 42);
    banner('NIGHT PEAKS — chain the loops<small>DODGE THE STORM CELLS OR THE RIBBON SNAPS</small>', 999);
  } else if (name === 'landing') {
    startSortie(5);
    state.staged = true;
    state.phase = 'landing';
    state.landing = { t: 6, total: 14 };
    state.camera = 'cockpit';
    state.clusters = [];
    state.trail = [];
    state.plane.x = 0.04;
    state.plane.y = -0.3;
    state.plane.bank = 0.08;
    state.plane.throttle = 0.34;
    state.plane.speedKt = 88;
    state.plane.altFt = 940;
    state.plane.heading = 97;
    state.plane.fuel = 44;
    state.plane.hull = 92;
    state.stars = 45;
    state.score = 12480;
    state.bestLoop = 11;
    state.distance = 150;
    banner('FINAL APPROACH — runway lit<small>TWO WHITE, TWO RED: ON THE GLIDEPATH</small>', 999);
  } else if (name === 'board') {
    startSortie(1);
    state.staged = true;
    save.unlocked = Math.max(save.unlocked, 3);
    showBoard();
    state.paused = true;
  }
  toastEl.classList.add('hidden');
  toastUntil = 0;
}

// ---------- main loop ----------
let lastNow = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - lastNow) / 1000);
  lastNow = now;
  state.time += dt;
  update(dt);
  renderer.draw(state);
  requestAnimationFrame(frame);
}

const sceneParam = new URLSearchParams(window.location.search).get('scene');
startSortie(1);
if (sceneParam) stageScene(sceneParam);
requestAnimationFrame(frame);

// Playtest hooks: a read-only snapshot of the live state.
window.__looplight = {
  get state() {
    return {
      phase: state.phase,
      mission: state.mission.id,
      sky: state.sky.id,
      camera: state.camera,
      stars: state.stars,
      quota: state.mission.quota,
      score: state.score,
      combo: state.combo,
      loops: state.loops,
      bestLoop: state.bestLoop,
      timer: Math.round(state.timer),
      fuel: Math.round(state.plane.fuel),
      hull: Math.round(state.plane.hull),
      speedKt: Math.round(state.plane.speedKt),
      altFt: Math.round(state.plane.altFt),
      heading: Math.round(state.plane.heading),
      planeX: Number(state.plane.x.toFixed(3)),
      planeY: Number(state.plane.y.toFixed(3)),
      trailPoints: state.trail.length,
      clusters: state.clusters.length,
      storms: state.storms.length,
      guide: Boolean(state.guide),
      overlay: !overlayEl.classList.contains('hidden'),
      result: state.result,
    };
  },
  startSortie,
};
