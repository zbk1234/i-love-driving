import { ROAD } from '../config.js';

export const DESERT_CHUNK = 200;
export const DESERT_GROUND_Y = -0.06;
export const DESERT_ROW_STEP = 5;

const HALF_COLUMNS = [
  0, 15.3, 18, 21, 24, 28, 32, 38, 45, 54, 64, 76, 90, 108, 130, 156,
  188, 224, 268, 320, 384, 460, 550, 660, 800, 960, 1160, 1400, 1680,
  2020, 2420, 2900, 3500, 4200, 5100, 6400,
];
export const DESERT_COLUMNS = Object.freeze([
  ...HALF_COLUMNS.slice(1).reverse().map((u) => -u), ...HALF_COLUMNS,
]);

const CURVE = ROAD.CURVE.map((curve) => [...curve]);
const TAU = Math.PI * 2;
const clamp01 = (value) => Math.max(0, Math.min(1, value));
const mix = (a, b, t) => a * (1 - t) + b * t;
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const smooth = (a, b, value) => fade(clamp01((value - a) / (b - a)));

function hash(x, z, seed) {
  let word = Math.imul(x | 0, 0x632be5ab) ^ Math.imul(z | 0, 0x85157af5) ^ seed;
  word = Math.imul(word ^ (word >>> 16), 0x7feb352d);
  word = Math.imul(word ^ (word >>> 15), 0x846ca68b);
  return ((word ^ (word >>> 16)) >>> 0) / 4294967296;
}

function noise(x, z, seed) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const tx = fade(x - ix);
  const tz = fade(z - iz);
  return 2 * mix(
    mix(hash(ix, iz, seed), hash(ix + 1, iz, seed), tx),
    mix(hash(ix, iz + 1, seed), hash(ix + 1, iz + 1, seed), tx), tz,
  ) - 1;
}

function fbm(x, z, seed, octaves = 3) {
  let sum = 0;
  let weight = 1;
  let total = 0;
  for (let octave = 0; octave < octaves; octave++) {
    sum += weight * noise(x, z, seed + octave * 1013);
    total += weight;
    weight *= 0.5;
    x *= 2;
    z *= 2;
  }
  return sum / total;
}

function ridged(x, z, seed) {
  let sum = 0;
  let amplitude = 1;
  let feedback = 1;
  let total = 0;
  for (let octave = 0; octave < 3; octave++) {
    const ridge = 1 - Math.abs(noise(x, z, seed + octave * 1013));
    const signal = ridge * ridge * feedback;
    sum += signal * amplitude;
    total += amplitude;
    feedback = clamp01(signal * 2);
    amplitude *= 0.5;
    x *= 2;
    z *= 2;
  }
  return sum / total;
}

function worldX(u, z) {
  let x = u;
  for (const [amplitude, frequency, phase] of CURVE) {
    x += amplitude * Math.sin(z * frequency + phase);
  }
  return x;
}

function roadDerivative(z) {
  let derivative = 0;
  for (const [amplitude, frequency, phase] of CURVE) {
    derivative += amplitude * frequency * Math.cos(z * frequency + phase);
  }
  return derivative;
}

function landform(x, z) {
  const rock = smooth(-0.12, 0.38, fbm(x / 730 + 12.7, z / 970 - 8.3, 0x3e61));
  const sand = (1 - rock) * smooth(-0.3, 0.3, fbm(x / 470 - 4.2, z / 680 + 17.9, 0x7c23, 2));
  return { rock, sand, plain: 1 - rock - sand };
}

export function desertHeight(u, absoluteZ) {
  const distance = Math.abs(u);
  if (distance <= 20) return DESERT_GROUND_Y;

  const x = worldX(u, absoluteZ);
  const patch = landform(x, absoluteZ);
  const rolling = 0.5 + 0.5 * fbm(x / 170 + 5.6, absoluteZ / 220 - 9.1, 0x1d37);
  const warp = fbm(x / 260, absoluteZ / 340, 0x5249, 2);
  const dune = (0.5 + 0.5 * Math.sin(x * 0.043 + absoluteZ * 0.013 + 2.5 * warp)) ** 2;
  const low = 0.12 + 0.38 * rolling + smooth(40, 180, distance) * (
    patch.plain * (0.4 + 2.6 * rolling)
    + patch.sand * (1.2 + 5.8 * dune)
    + patch.rock * (2 + 7 * rolling)
  );
  const upland = 8 + 37 * (
    patch.plain * (0.12 + 0.25 * rolling)
    + patch.sand * (0.2 + 0.45 * dune + 0.1 * rolling)
    + patch.rock * (0.2 + 0.75 * rolling)
  );
  let relief = mix(low, upland, smooth(180, 600, distance));

  if (distance > 600) {
    const broad = 0.5 + 0.5 * fbm(x / 2300 - 3.4, absoluteZ / 2700 + 2.8, 0x6a41);
    const crest = ridged(x / 1550 + 13.1, absoluteZ / 1800 - 6.7, 0x2b59);
    const rounded = 1 - (1 - crest) ** 3;
    const gate = smooth(-0.32, 0.25, noise(x / 1900 + 6.8, absoluteZ / 2500 - 12.5, 0x5f83));
    const range = 80 + 180 * smooth(0.18, 0.88, (0.4 * broad + 0.6 * rounded) * (0.4 + 0.6 * gate));
    relief = mix(relief, range, smooth(600, 1050, distance));
  }

  return DESERT_GROUND_Y + smooth(20, 45, distance) * relief;
}

export function desertSurface(u, absoluteZ) {
  const last = DESERT_COLUMNS.length - 1;
  const boundedU = Math.max(DESERT_COLUMNS[0], Math.min(DESERT_COLUMNS[last], u));
  let left = 0;
  let right = last;
  while (right - left > 1) {
    const middle = (left + right) >>> 1;
    if (DESERT_COLUMNS[middle] <= boundedU) left = middle;
    else right = middle;
  }
  const z0 = Math.floor(absoluteZ / DESERT_ROW_STEP) * DESERT_ROW_STEP;
  const z1 = z0 + DESERT_ROW_STEP;
  const tx = (boundedU - DESERT_COLUMNS[left]) / (DESERT_COLUMNS[right] - DESERT_COLUMNS[left]);
  const tz = (absoluteZ - z0) / DESERT_ROW_STEP;
  const a = desertHeight(DESERT_COLUMNS[left], z0);
  const c = desertHeight(DESERT_COLUMNS[right], z1);
  // Match the mesh's a-b-c / a-c-d diagonal, not bilinear height interpolation.
  if (tz <= tx) {
    const b = desertHeight(DESERT_COLUMNS[right], z0);
    return (1 - tx) * a + (tx - tz) * b + tz * c;
  }
  const d = desertHeight(DESERT_COLUMNS[left], z1);
  return (1 - tz) * a + tx * c + (tz - tx) * d;
}

export function desertHabitat(u, absoluteZ) {
  const x = worldX(u, absoluteZ);
  const patch = landform(x, absoluteZ);
  const height = desertHeight(u, absoluteZ);
  const du = (desertHeight(u + 3, absoluteZ) - desertHeight(u - 3, absoluteZ)) / 6;
  const dz = (desertHeight(u, absoluteZ + 3) - desertHeight(u, absoluteZ - 3)) / 6;
  const slope = Math.hypot(du, dz - du * roadDerivative(absoluteZ));
  const moisture = smooth(-0.4, 0.4, fbm(x / 140 + 2.3, absoluteZ / 230 - 3.7, 0x486d, 2));
  const scrub = (0.08 + 0.92 * patch.plain) * (0.3 + 0.7 * moisture)
    * (1 - smooth(0.18, 0.5, slope)) * (1 - 0.85 * smooth(30, 160, height))
    * smooth(18, 35, Math.abs(u));
  const rock = 0.04 + 0.9 * patch.rock + 0.65 * smooth(0.1, 0.55, slope)
    + 0.3 * smooth(35, 150, height);
  const sand = 0.1 + patch.sand + 0.15 * patch.plain;
  const total = scrub + rock + sand;
  return { scrub: scrub / total, rock: rock / total, sand: sand / total, slope };
}

const BANDS = [
  { min: 20, max: 130, step: 10, seed: 0x61a3 },
  { min: 130, max: 350, step: 22, seed: 0x4b75 },
  { min: 350, max: 750, step: 42, seed: 0x79d1 },
];
const VARIANTS = { cactus: 3, shrub: 3, rock: 4, grass: 1, bones: 1, tumbleweed: 1 };

export function desertPopulation(chunkIndex) {
  const z0 = chunkIndex * DESERT_CHUNK;
  const z1 = z0 + DESERT_CHUNK;
  const population = [];
  const occupied = new Set();

  function place(kind, u, z, random, gravel = false) {
    const cell = `${Math.floor(u / 4)},${Math.floor(z / 4)}`;
    if (occupied.has(cell)) return;
    occupied.add(cell);
    let scale = 0.6 + 0.7 * random(5);
    if (kind === 'rock') scale = gravel || random(6) < 0.32 ? 0.1 + 0.3 * random(5) : 1 + 2 * random(5);
    if (kind === 'grass') scale = 0.6 + 0.45 * random(5);
    population.push({
      kind,
      variant: Math.floor(random(7) * VARIANTS[kind]),
      u,
      z,
      y: desertSurface(u, z) - Math.min(0.08, 0.015 + 0.025 * scale),
      scale,
      yaw: random(8) * TAU,
      tint: kind === 'grass' ? 0.78 + 0.24 * random(9) : 0.82 + 0.3 * random(9),
      phase: random(10) * TAU,
    });
  }

  for (const [kind, seed, minimum] of [['bones', 0x572b, 1], ['tumbleweed', 0x3a97, 2]]) {
    const count = minimum + Math.floor(hash(chunkIndex, 0, seed) * 2);
    for (let i = 0; i < count; i++) {
      const random = (channel) => hash(chunkIndex, i + 1, seed + channel * 1013);
      const side = random(0) < 0.5 ? -1 : 1;
      place(kind, side * (22 + random(1) * 43), z0 + (0.05 + 0.9 * random(2)) * DESERT_CHUNK, random);
    }
  }

  function scatter(min, max, step, seed, detail) {
    for (const side of [-1, 1]) {
      for (let row = Math.floor(z0 / step); row < Math.ceil(z1 / step); row++) {
        for (let column = 0; column < Math.ceil((max - min) / step); column++) {
          const random = (channel) => hash(column, row, seed + side * 1619 + channel * 1013);
          const z = (row + 0.15 + 0.7 * random(0)) * step;
          if (z < z0 || z >= z1) continue;
          const start = min + column * step;
          const u = side * (start + (0.15 + 0.7 * random(1)) * Math.min(step, max - start));
          if (occupied.has(`${Math.floor(u / 4)},${Math.floor(z / 4)}`)) continue;
          const habitat = desertHabitat(u, z);
          const roll = random(2);
          if (detail === 'grass') {
            const density = (0.1 + 0.2 * habitat.scrub + 0.075 * habitat.sand)
              * (1 - smooth(0.2, 0.48, habitat.slope));
            if (roll < density) place('grass', u, z, random);
          } else if (detail === 'gravel') {
            if (roll < 0.2 + 0.3 * habitat.rock) place('rock', u, z, random, true);
          } else {
            const cactus = (0.009 + 0.07 * habitat.scrub) * (1 - smooth(0.12, 0.3, habitat.slope));
            const shrub = (0.04 + 0.45 * habitat.scrub) * (1 - smooth(0.2, 0.48, habitat.slope));
            const rock = 0.05 + 0.42 * habitat.rock;
            if (roll < cactus) place('cactus', u, z, random);
            else if (roll < cactus + shrub) place('shrub', u, z, random);
            else if (roll < cactus + shrub + rock) place('rock', u, z, random);
          }
        }
      }
    }
  }

  for (const band of BANDS) scatter(band.min, band.max, band.step, band.seed);
  scatter(20, 85, 4, 0x24bf, 'grass');
  scatter(20, 85, 8, 0x6e53, 'gravel');
  return population;
}
