export const ANJI_CHUNK = 200;
export const ANJI_ROW_STEP = 4;
export const ANJI_BAMBOO_VARIANTS = 6;
export const ANJI_COLUMNS = Object.freeze([
  -2600, -2100, -1660, -1370, -1130, -935, -775, -640, -530, -440, -365, -305,
  -255, -215, -180, -150, -125, -105, -88, -74, -63, -54, -46, -39, -33, -28,
  -24, -20, -17, -14, -11.5, -9.5, -8, -7, -6.4, -5.8, -4.65, 0,
  4.65, 5.25, 6.4, 7, 8, 9, 10, 11, 12, 13.5, 15, 16.5, 18, 20, 22, 24,
  26, 28, 30, 33, 36, 39, 42, 46, 50, 54, 58, 63, 68, 74, 81, 88, 105, 125,
  150, 180, 215, 255, 305, 365, 440, 530, 640, 775, 935, 1130, 1370, 1660, 2100, 2600,
]);

const TAU = Math.PI * 2;
const mix = (a, b, t) => a + (b - a) * t;
const fade = (t) => t * t * (3 - 2 * t);
const smooth = (a, b, x) => fade(Math.max(0, Math.min(1, (x - a) / (b - a))));

function hash(x, z, seed) {
  let n = Math.imul(x | 0, 0x632be5ab) ^ Math.imul(z | 0, 0x85157af5) ^ seed;
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function noise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const tx = fade(x - ix), tz = fade(z - iz);
  return mix(mix(hash(ix, iz, seed), hash(ix + 1, iz, seed), tx),
    mix(hash(ix, iz + 1, seed), hash(ix + 1, iz + 1, seed), tx), tz);
}

function fbm(x, z, seed) {
  return (noise(x, z, seed) + 0.5 * noise(x * 2.03, z * 2.03, seed + 1013)
    + 0.25 * noise(x * 4.07, z * 4.07, seed + 2026)) / 1.75;
}

export function anjiHeight(u, z) {
  if (Math.abs(u) <= 6.4) return -0.08;
  const along = fbm(z / 650, 19.7, 831);
  if (u < 0) {
    const d = -u - 6.4;
    const shelf = fbm(z / 360, 31.7, 2957);
    // Drop below the cockpit quickly, then ease onto broad, rolling green shelves.
    const fall = (23 + 8 * shelf) * (1 - Math.exp(-((d / 14) ** 1.4)));
    const rolls = (fbm(d / 150 + 5.3, z / 280, 2963) - 0.5) * 14;
    const valley = -fall - smooth(40, 190, d) * (10 + 16 * along)
      + smooth(25, 85, d) * rolls;
    // The opposite bank starts below road level, not as a wall of distant peaks.
    const bank = valley + smooth(300, 810, d) * (52 + 42 * fbm(z / 510, 11.3, 2971));
    const ridge = 1 - Math.abs(2 * fbm(d / 650 + 3.1, z / 850, 6271) - 1);
    const mountain = 100 + 140 * ridge ** 2 + 45 * fbm(d / 210, z / 330, 4999);
    return -0.08 + mix(bank, mountain, smooth(850, 1500, d));
  }
  const d = u - 6.4;
  const landZ = z + 80 * (noise(z / 600, 4.7, 1379) - 0.5);
  // Warped, unequal landform scales alternate projecting spurs, wooded aprons and gullies.
  const spur = smooth(0.24, 0.76, 0.75 * noise(landZ / 230, 72.3, 1381)
    + 0.25 * noise(landZ / 95, 18.1, 1387));
  const gully = smooth(0.58, 0.85, noise(landZ / 170, 3.8, 1399));
  const setback = 7 + 100 * (1 - spur) ** 1.4 + 22 * noise(z / 310, 9.2, 1409) + 32 * gully;
  const width = 34 + 62 * (1 - spur) + 22 * noise(z / 210, 5.6, 1423);
  const inland = Math.max(0, d - setback);
  const rise = 1 - Math.exp(-((inland / width) ** 1.6));
  const height = (24 + 126 * spur) * (1 - 0.6 * gully);
  const ridge = height * rise * Math.exp(-((inland / (190 + 80 * along)) ** 2));
  const apron = (3 + 7 * noise(z / 240, 13.2, 1427))
    * (1 - Math.exp(-((d / 60) ** 1.5))) * Math.exp(-((d / 300) ** 2));
  // The smallest noise octave spans 17 m laterally and 28 m along the 4 m mesh rows.
  const rockZ = z + 40 * (noise(d / 130, z / 260, 5039) - 0.5);
  const rockD = d + 22 * (noise(d / 180, z / 160, 5041) - 0.5);
  const ribs = 1 - (2 * fbm(rockD / 100, rockZ / 155, 7177) - 1) ** 2;
  const erosion = smooth(0.42, 0.78, fbm(rockD / 85 + 7, rockZ / 150, 7187));
  const relief = (fbm(rockD / 70, rockZ / 115, 7193) - 0.5) * 6;
  const near = apron + ridge * (0.8 + 0.3 * ribs - 0.28 * erosion)
    + rise * Math.exp(-((inland / 220) ** 2)) * relief;
  const distant = fbm(d / 470 + 21, z / 710, 2131);
  const crest = 420 + 240 * fbm(z / 830, 8, 2137);
  const range = (110 + distant * 145) * Math.exp(-(((d - crest) / 260) ** 2));
  const skyline = (130 + along * 160) * Math.exp(-(((d - 1250 - distant * 210) / 510) ** 2));
  return -0.08 + Math.max(0, near) + smooth(90, 300, d) * range
    + smooth(430, 850, d) * skyline;
}

function surfaceTriangle(u, z) {
  let left = 0, right = ANJI_COLUMNS.length - 1;
  u = Math.max(ANJI_COLUMNS[left], Math.min(ANJI_COLUMNS[right], u));
  while (right - left > 1) {
    const middle = (left + right) >>> 1;
    if (ANJI_COLUMNS[middle] <= u) left = middle;
    else right = middle;
  }
  const z0 = Math.floor(z / ANJI_ROW_STEP) * ANJI_ROW_STEP;
  const tx = (u - ANJI_COLUMNS[left]) / (ANJI_COLUMNS[right] - ANJI_COLUMNS[left]);
  const tz = (z - z0) / ANJI_ROW_STEP;
  const a = anjiHeight(ANJI_COLUMNS[left], z0);
  const c = anjiHeight(ANJI_COLUMNS[right], z0 + ANJI_ROW_STEP);
  // Roots and planting slopes follow the rendered a-c diagonal.
  const lower = tz <= tx;
  const b = lower ? anjiHeight(ANJI_COLUMNS[right], z0) : anjiHeight(ANJI_COLUMNS[left], z0 + ANJI_ROW_STEP);
  return {
    height: lower ? (1 - tx) * a + (tx - tz) * b + tz * c : (1 - tz) * a + tx * c + (tz - tx) * b,
    du: (lower ? b - a : c - b) / (ANJI_COLUMNS[right] - ANJI_COLUMNS[left]),
    dz: (lower ? c - b : b - a) / ANJI_ROW_STEP,
  };
}

export function anjiSurface(u, z) {
  return surfaceTriangle(u, z).height;
}

function groundSlope(du, dz, z) {
  const roadSlope = 0.44 * Math.cos(z * 0.010 + 0.6) + 0.33 * Math.cos(z * 0.022 + 2.1);
  return Math.hypot(du, dz - roadSlope * du);
}

function woodedSurface(u, z) {
  const { du, dz } = surfaceTriangle(u, z);
  return groundSlope(du, dz, z) < 1.2;
}

export function anjiHabitat(u, z) {
  const du = (anjiHeight(u + 1, z) - anjiHeight(u - 1, z)) / 2;
  const dz = (anjiHeight(u, z + 1) - anjiHeight(u, z - 1)) / 2;
  const slope = groundSlope(du, dz, z);
  const moisture = fbm(u / 110 + 8, z / 180, 9967);
  const grove = smooth(0.22, 0.72, fbm(u / 80, z / 125 + 7, 4813));
  const rock = smooth(0.65, 2.3, slope) * (u > 0 ? 1 : 0.58);
  const bamboo = (0.35 + grove * 0.65) * (0.6 + moisture * 0.4)
    * (u > 0 ? (1 - smooth(0.55, 1.2, slope)) * smooth(12, 22, u)
      : 1 - smooth(1.0, 2.6, slope));
  return { bamboo, rock, moisture, slope, du, dz };
}

export function anjiPopulation(index) {
  const start = index * ANJI_CHUNK, end = start + ANJI_CHUNK;
  const result = [];
  const occupied = new Set();
  const bands = [
    [-45, -13, 3.1, 0x1643], [-150, -45, 4.8, 0x3541],
    [-380, -150, 8, 0x6157], [-680, -380, 11, 0x6163],
    [-1020, -680, 16, 0x6173], [14, 45, 4.5, 0x7163],
    [45, 95, 7, 0x7177], [95, 460, 11, 0x7183],
  ];
  function place(kind, u, z, rnd, habitat) {
    const scale = kind === 'bamboo' ? 0.78 + rnd(5) * 0.52
      : kind === 'rock' ? 0.65 + rnd(5) * 1.25 : 0.65 + rnd(5) * 0.55;
    // Every LOD has at most a 6 m footprint before scaling, on either side of the road.
    if (kind === 'bamboo' && Math.abs(u) - 6 * scale <= 6.4) return;
    const cell = `${Math.floor(u / 2)},${Math.floor(z / 2)}`;
    if (occupied.has(cell)) return;
    occupied.add(cell);
    const variants = kind === 'bamboo' ? ANJI_BAMBOO_VARIANTS : kind === 'shrub' ? 4 : 3;
    result.push({ kind, variant: Math.floor(rnd(6) * variants), u, z,
      y: anjiSurface(u, z) - 0.04, scale, yaw: rnd(7) * TAU,
      tint: 0.8 + rnd(8) * 0.32, phase: rnd(9) * TAU, lodSeed: rnd(10),
      du: habitat.du, dz: habitat.dz,
    });
  }
  for (const [min, max, step, seed] of bands) {
    for (let row = Math.floor(start / step); row < Math.ceil(end / step); row++) {
      for (let col = 0; col < Math.ceil((max - min) / step); col++) {
        const rnd = (channel) => hash(col, row, seed + channel * 1013);
        const z = (row + 0.15 + 0.7 * rnd(0)) * step;
        if (z < start || z >= end) continue;
        const x0 = min + col * step;
        const u = x0 + (0.2 + 0.6 * rnd(1)) * Math.min(step, max - x0);
        const habitat = anjiHabitat(u, z);
        // Absolute-coordinate clearings break up the near-left screen, not the distant groves.
        const opening = u < 0 ? smooth(0.55, 0.72, noise(z / 95, 7.6, 2977))
          * (1 - smooth(45, 95, -u)) : 0;
        const chance = u < 0 ? (0.12 + 0.86 * habitat.bamboo) * (1 - 0.96 * opening)
          : 0.94 * habitat.bamboo;
        if (rnd(2) < chance && (u < 0 || woodedSurface(u, z))) place('bamboo', u, z, rnd, habitat);
      }
    }
  }
  for (const side of [-1, 1]) {
    const min = side < 0 ? 6.9 : 9;
    const max = side < 0 ? 29 : 100;
    const step = side < 0 ? 3.5 : 9;
    for (let row = Math.floor(start / step); row < Math.ceil(end / step); row++) {
      for (let col = 0; col < Math.ceil((max - min) / step); col++) {
        const rnd = (channel) => hash(col, row, 0x2873 + side * 331 + channel * 1013);
        const z = (row + 0.2 + 0.6 * rnd(0)) * step;
        if (z < start || z >= end) continue;
        const x0 = min + col * step;
        const u = side * (x0 + (0.2 + 0.6 * rnd(1)) * Math.min(step, max - x0));
        const habitat = anjiHabitat(u, z);
        if (rnd(2) < 0.025 + habitat.rock * 0.2 && habitat.slope < 2.6) {
          place('rock', u, z, rnd, habitat);
        } else if (rnd(3) < 0.25 + habitat.moisture * 0.3 && habitat.slope < 1.5
          && (side < 0 || woodedSurface(u, z))) {
          place('shrub', u, z, rnd, habitat);
        }
      }
    }
  }
  return result;
}
