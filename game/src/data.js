// LOOPLIGHT data: three skies, six sorties, twelve trophies.
// One mode polished deep: every sortie is a 90-second loop-harvest flight
// that ends on a lit runway. Skies change the light, terrain and weather.

export const SKIES = {
  coast: {
    id: 'coast', name: 'DUSK COAST', heading: 42,
    skyTop: '#2b3a7d', skyMid: '#7a5aa8', skyLow: '#ff9e5e', horizonGlow: '#ffd9a0',
    sun: { x: 0.30, y: 0.30, r: 44, color: '#ffe3ae', core: '#fff6dd' },
    farRidge: '#4a4a86', nearRidge: '#37406e',
    ground: ['#477f57', '#558a5c', '#3c7350', '#6f9a55', '#4d8663', '#8aa653'],
    water: ['#2470a8', '#2f86bc', '#1d6196'],
    cloud: 'rgba(255,214,190,0.85)', cloudShade: 'rgba(150,110,160,0.55)',
    starAlpha: 0.55, ambient: 'rgba(255,170,90,0.10)',
  },
  peaks: {
    id: 'peaks', name: 'NIGHT PEAKS', heading: 318,
    skyTop: '#070d2e', skyMid: '#16245e', skyLow: '#33508c', horizonGlow: '#8fb6e8',
    sun: { x: 0.76, y: 0.16, r: 30, color: '#e8f1ff', core: '#ffffff', moon: true },
    farRidge: '#1d2c58', nearRidge: '#141f42',
    ground: ['#33507c', '#3d5f8c', '#2a4470', '#54749c', '#405f88'],
    water: ['#1d3a66', '#27497c', '#18325a'],
    cloud: 'rgba(190,208,244,0.8)', cloudShade: 'rgba(70,92,150,0.6)',
    starAlpha: 1, ambient: 'rgba(120,160,255,0.08)',
  },
  city: {
    id: 'city', name: 'DAWN CITY', heading: 96,
    skyTop: '#3d4a96', skyMid: '#a86a9e', skyLow: '#ffb37a', horizonGlow: '#ffe2b8',
    sun: { x: 0.66, y: 0.34, r: 50, color: '#ffd9a3', core: '#fff3da' },
    farRidge: '#5a548e', nearRidge: '#44406e',
    ground: ['#4a5a7d', '#57688c', '#3f4f70', '#66779c', '#505f80'],
    water: ['#3a6f96', '#4a84ac', '#326386'],
    cloud: 'rgba(255,226,205,0.88)', cloudShade: 'rgba(160,120,165,0.55)',
    starAlpha: 0.3, ambient: 'rgba(255,190,120,0.10)',
  },
};

// goal: stars to harvest before the runway. special: the sortie's second
// objective, shown on the board and the HUD. storms: storm clouds aloft.
// wind: gust strength that pushes the aircraft sideways.
export const SORTIES = [
  {
    id: 1, sky: 'coast', title: 'First Light', quota: 18, seconds: 90,
    storms: 1, wind: 0, clusterEvery: 6.5,
    special: { kind: 'loop', need: 6, label: 'One loop of 6+ stars' },
    brief: 'A calm dusk over the coast. Learn the ribbon: circle a star cluster and close the loop to harvest it whole.',
  },
  {
    id: 2, sky: 'coast', title: 'Wide Circles', quota: 26, seconds: 90,
    storms: 2, wind: 0.12, clusterEvery: 6,
    special: { kind: 'loop', need: 9, label: 'One loop of 9+ stars' },
    brief: 'Bigger clusters drift over the bay. A wide, patient circle beats three small ones — but watch the storm cells.',
  },
  {
    id: 3, sky: 'peaks', title: 'Night Harvest', quota: 30, seconds: 90,
    storms: 3, wind: 0.2, clusterEvery: 5.6,
    special: { kind: 'combo', need: 3, label: 'Chain a x3 combo' },
    brief: 'Snow peaks under a hard moon. Close loops back to back: each chained loop multiplies the harvest.',
  },
  {
    id: 4, sky: 'peaks', title: 'Storm Thread', quota: 36, seconds: 90,
    storms: 4, wind: 0.3, clusterEvery: 5.2,
    special: { kind: 'clean', need: 1, label: 'No storm strike' },
    brief: 'Four storm cells patrol the ridge. A cloud through your ribbon snaps it; a cloud through you costs hull.',
  },
  {
    id: 5, sky: 'city', title: 'Dawn Towers', quota: 42, seconds: 90,
    storms: 4, wind: 0.38, clusterEvery: 4.9,
    special: { kind: 'combo', need: 4, label: 'Chain a x4 combo' },
    brief: 'First light on the towers, gusts between the rooftops. Throttle discipline keeps the ribbon where you drew it.',
  },
  {
    id: 6, sky: 'city', title: 'The Grand Loop', quota: 50, seconds: 90,
    storms: 5, wind: 0.45, clusterEvery: 4.6,
    special: { kind: 'loop', need: 12, label: 'One loop of 12+ stars' },
    brief: 'The finale: fifty stars, five storms, and one grand circle the whole city will see. Then grease the landing.',
  },
];

export const TROPHIES = [
  { id: 'first-loop', name: 'First Loop', hint: 'Close your first ribbon loop' },
  { id: 'loop-8', name: 'Wide Harvest', hint: 'Harvest 8+ stars in one loop' },
  { id: 'loop-12', name: 'Grand Circle', hint: 'Harvest 12+ stars in one loop' },
  { id: 'combo-3', name: 'Chain Light', hint: 'Reach a x3 combo' },
  { id: 'combo-5', name: 'Unbroken Ribbon', hint: 'Reach a x5 combo' },
  { id: 'greaser', name: 'Greaser', hint: 'Land dead centre on the runway' },
  { id: 'clean', name: 'Storm Dodger', hint: 'Finish a sortie with no storm strike' },
  { id: 'fuel', name: 'Light Keeper', hint: 'Land with 40+ fuel left' },
  { id: 'stars-100', name: 'Century of Stars', hint: 'Harvest 100 stars in all' },
  { id: 'three-skies', name: 'Three Skies', hint: 'Fly all three skies' },
  { id: 'finale', name: 'Grand Loop Pilot', hint: 'Complete the final sortie' },
  { id: 'perfect', name: 'Perfect Sortie', hint: 'Quota, special goal and a greaser in one flight' },
];

export const CLUSTER_SHAPES = ['ring', 'ring', 'arc', 'diamond', 'twin', 'spiral', 'arc'];
