// LOOPLIGHT world geometry: the flight plane, star clusters, loop maths.
// The aircraft flies in a vertical plane facing the chase camera (lateral x,
// altitude y, both normalised); the terrain scrolls beneath it. The ribbon
// trail lives in that plane, so a closed loop is a polygon in x/y and every
// star inside the polygon is harvested.

export const PLANE_BOUNDS = { x: 1.02, yTop: 0.82, yBottom: -0.66 };

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
export function lerp(a, b, t) { return a + (b - a) * t; }

// Deterministic hash so terrain cells and scenery never flicker.
export function hash2(ix, iz, seed = 0) {
  let h = (ix * 374761393 + iz * 668265263 + seed * 974634211) | 0;
  h = (h ^ (h >> 13)) | 0;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

// Signed polygon area (shoelace). Loop size drives the area bonus.
export function polygonArea(points) {
  let sum = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    sum += (points[j].x + points[i].x) * (points[j].y - points[i].y);
  }
  return Math.abs(sum / 2);
}

// Even-odd point-in-polygon test: is this star inside the closed loop?
export function pointInPolygon(px, py, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const xi = points[i].x, yi = points[i].y;
    const xj = points[j].x, yj = points[j].y;
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

export function distanceToSegment(px, py, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1e-9;
  const t = clamp(((px - a.x) * dx + (py - a.y) * dy) / len2, 0, 1);
  const cx = a.x + dx * t, cy = a.y + dy * t;
  return Math.hypot(px - cx, py - cy);
}

// One star cluster in a named shape around (cx, cy). Radius grows with the
// sortie so later skies reward wider, braver circles.
export function makeCluster(shape, cx, cy, radius, id, bornAt) {
  const stars = [];
  const add = (x, y) => stars.push({
    x: clamp(x, -0.98, 0.98), y: clamp(y, -0.6, 0.78),
    cluster: id, taken: false, phase: Math.random() * Math.PI * 2,
  });
  if (shape === 'ring') {
    const n = 7;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      add(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius * 0.82);
    }
    add(cx, cy);
  } else if (shape === 'arc') {
    const n = 8;
    for (let i = 0; i < n; i++) {
      const a = Math.PI * (0.08 + (i / (n - 1)) * 0.84);
      add(cx + Math.cos(a) * radius * 1.25, cy + Math.sin(a) * radius * 0.8 - radius * 0.3);
    }
  } else if (shape === 'diamond') {
    const pts = [[0, 1], [0.62, 0.5], [1, 0], [0.62, -0.5], [0, -1], [-0.62, -0.5], [-1, 0], [-0.62, 0.5], [0, 0]];
    for (const [px, py] of pts) add(cx + px * radius, cy + py * radius * 0.85);
  } else if (shape === 'twin') {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        add(cx + side * radius * 0.72 + Math.cos(a) * radius * 0.45,
          cy + Math.sin(a) * radius * 0.4);
      }
    }
  } else { // spiral: rewards one huge circle around the whole coil
    const n = 10;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const a = t * Math.PI * 3.4;
      add(cx + Math.cos(a) * radius * (0.25 + t * 0.85),
        cy + Math.sin(a) * radius * (0.2 + t * 0.7));
    }
  }
  return { id, shape, cx, cy, radius, stars, bornAt, life: 17 };
}

// The tutorial cluster: six stars in a ring dead ahead, sized so the first
// guided circle always closes around all of them.
export function tutorialCluster(bornAt) {
  const cx = 0.08, cy = 0.2, radius = 0.3;
  const stars = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
    stars.push({
      x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius * 0.82,
      cluster: 0, taken: false, phase: i * 1.1,
    });
  }
  return { id: 0, shape: 'ring', cx, cy, radius, stars, bornAt, life: 999, tutorial: true };
}
