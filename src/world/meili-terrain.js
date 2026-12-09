import * as THREE from 'three';
import { MEILI_SUN_DIR } from '../config.js';

// Coordinates in this module are always absolute, independent of the active road scene.
export const MEILI_CHUNK = 240;
export const MEILI_GROUND_Y = -0.09;
export const MEILI_CLEARANCE = 6.2;
export const MEILI_ROW_STEP = 4;
const HALF_COLUMNS = [
  0, 3.65, 5.6, 6.2, 6.8, 7.8, 9, 10.5, 12.5, 15, 18, 22, 28, 36, 46,
  60, 78, 102, 134, 176, 230, 300, 390, 510, 660, 850, 1100, 1400,
  1800, 2300, 2900, 3700, 4700, 6000,
];
export const MEILI_COLUMNS = Object.freeze([
  ...HALF_COLUMNS.slice(1).reverse().map((u) => -u), ...HALF_COLUMNS,
]);
export const MEILI_QUALITY = Object.freeze(Object.fromEntries(Object.entries({
  low: { nearStep: 12, nearChunks: 3, middleChunks: 7, ahead: 26, behind: 7, mountainStep: 82, density: 0.44, radius: 650 },
  mid: { nearStep: 8, nearChunks: 4, middleChunks: 9, ahead: 28, behind: 8, mountainStep: 55, density: 0.65, radius: 880 },
  high: { nearStep: 6, nearChunks: 5, middleChunks: 10, ahead: 30, behind: 9, mountainStep: 39, density: 0.84, radius: 1120 },
  ultra: { nearStep: 4, nearChunks: 6, middleChunks: 12, ahead: 32, behind: 10, mountainStep: 28, density: 1, radius: 1360 },
}).map(([key, value]) => [key, Object.freeze(value)])));
export const meiliQuality = (key) => Object.hasOwn(MEILI_QUALITY, key) ? MEILI_QUALITY[key] : MEILI_QUALITY.high;
export const meiliTerrainStep = (offset, quality) => Math.abs(offset) <= quality.nearChunks
  ? quality.nearStep : Math.abs(offset) <= quality.middleChunks ? 24 : 60;

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const mix = (a, b, t) => a + (b - a) * t;
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const smooth = (a, b, x) => fade(clamp01((x - a) / (b - a)));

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

// Do not capture mutable ROAD.CURVE: generating this scene before activation is supported.
function absoluteRoadX(z) {
  return 36 * Math.sin(z * 0.003 + 0.6) + 12 * Math.sin(z * 0.008 + 2.1);
}

export function meiliHeight(u, absoluteZ) {
  const d = Math.abs(u);
  if (d <= MEILI_CLEARANCE) return MEILI_GROUND_Y;
  const x = u + absoluteRoadX(absoluteZ);
  const broad = noise(x / 820 + 11.3, absoluteZ / 1060, 0x3867);
  const drift = noise(x / 36, absoluteZ / 48, 0x2579);
  const plough = noise(x / 4.5, absoluteZ / 13, 0x9543);
  const clumps = noise(x / 2.1 + 7.3, absoluteZ / 5.5, 0x6721);
  const bankEdge = 6.5 + 1.25 * plough;
  const bank = smooth(MEILI_CLEARANCE, bankEdge + 1.25, d)
    * (1 - smooth(9 + plough * 1.8, 13 + clumps * 3, d))
    * (0.12 + 0.31 * plough + 0.17 * clumps);
  const floor = smooth(9, 32, d) * (0.35 + 1.6 * drift)
    + smooth(45, 180, d) * (0.8 + 5 * noise(x / 180, absoluteZ / 260, 0x1173));
  const foothills = smooth(160, 1000, d) * (14 + 118 * broad
    + 40 * noise(x / 270, absoluteZ / 430, 0x7891));
  const outer = smooth(850, 2600, d) * (55 + 170 * noise(x / 1450, absoluteZ / 1730, 0x4793));
  return MEILI_GROUND_Y + bank + floor + foothills + outer;
}

function checkStep(step) {
  if (!Number.isFinite(step) || step <= 0 || MEILI_CHUNK % step !== 0) {
    throw new RangeError('Meili row step must divide the chunk length');
  }
}

// Interpolate the actual a-c diagonal used by the mesh; roots do not float on low LODs.
export function meiliSurface(u, absoluteZ, step = MEILI_ROW_STEP) {
  checkStep(step);
  const last = MEILI_COLUMNS.length - 1;
  const x = Math.max(MEILI_COLUMNS[0], Math.min(MEILI_COLUMNS[last], u));
  let lo = 0, hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1;
    if (MEILI_COLUMNS[mid] <= x) lo = mid;
    else hi = mid;
  }
  const z = Math.floor(absoluteZ / step) * step;
  const tx = (x - MEILI_COLUMNS[lo]) / (MEILI_COLUMNS[hi] - MEILI_COLUMNS[lo]);
  const tz = (absoluteZ - z) / step;
  const a = meiliHeight(MEILI_COLUMNS[lo], z);
  const c = meiliHeight(MEILI_COLUMNS[hi], z + step);
  if (tz <= tx) return (1 - tx) * a + (tx - tz) * meiliHeight(MEILI_COLUMNS[hi], z) + tz * c;
  return (1 - tz) * a + tx * c + (tz - tx) * meiliHeight(MEILI_COLUMNS[lo], z + step);
}

export function meiliPopulation(index, step = MEILI_ROW_STEP) {
  checkStep(step);
  const z0 = index * MEILI_CHUNK, z1 = z0 + MEILI_CHUNK;
  const result = [];
  function place(kind, u, z, row, column, seed) {
    const scale = kind === 'tree' ? 0.7 + 0.7 * hash(column, row, seed + 7)
      : kind === 'bank' ? 0.7 + 0.6 * hash(column, row, seed + 7) : 1;
    result.push({
      kind, u, z, scale,
      y: meiliSurface(u, z, step) - (kind === 'bank' ? 0.24 : 0.06),
      variant: kind === 'tree' ? Math.floor(hash(column, row, seed + 13) * 3) : 0,
      yaw: kind === 'post' ? 0 : hash(column, row, seed + 19) * Math.PI * 2,
      tint: 0.84 + 0.2 * hash(column, row, seed + 23),
      lodSeed: hash(column, row, seed + 31),
    });
  }
  for (const side of [-1, 1]) {
    for (const [min, max, spacing] of [[28, 220, 32], [260, 660, 80]]) {
      for (let row = Math.floor(z0 / spacing); row < Math.ceil(z1 / spacing); row++) {
        for (let col = 0; col < Math.ceil((max - min) / spacing); col++) {
          const seed = 0x51c7 + side * 8191 + min * 13;
          const z = (row + 0.15 + 0.7 * hash(col, row, seed)) * spacing;
          if (z < z0 || z >= z1) continue;
          const u = side * (min + (col + 0.15 + 0.7 * hash(col, row, seed + 1)) * spacing);
          const grove = noise(u / 145 + 4.1, z / 230, 0x8539);
          if (hash(col, row, seed + 3) > 0.08 + 0.58 * smooth(0.28, 0.74, grove)) continue;
          place('tree', u, z, row, col, seed);
        }
      }
    }
    for (let row = Math.ceil(z0 / 40); row * 40 < z1; row++) {
      place('post', side * 6.75, row * 40, row, side, 0x3481);
    }
    for (let row = Math.floor(z0 / 18); row < Math.ceil(z1 / 18); row++) {
      const z = (row + 0.1 + 0.8 * hash(side, row, 0x8591)) * 18;
      const coverage = noise(side * 3.7, z / 63, 0x3271);
      if (z < z0 || z >= z1 || hash(side, row, 0x3271) > 0.35 + coverage * 0.6) continue;
      place('bank', side * (9.5 + 4.2 * hash(side, row, 0x9147)), z, row, side, 0x1949);
    }
  }
  return result;
}

function indexedGrid(columns, rows, sample, alternateDiagonals) {
  const count = columns * rows;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const data = new Float32Array(count);
  const emis = new Float32Array(count);
  const indices = new (count > 65535 ? Uint32Array : Uint16Array)((columns - 1) * (rows - 1) * 6);
  let cursor = 0;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const k = row * columns + col;
      sample(col, row, k, positions, normals, colors, data, emis);
      if (row === rows - 1 || col === columns - 1) continue;
      indices.set(alternateDiagonals?.[k]
        ? [k, k + columns, k + 1, k + 1, k + columns, k + columns + 1]
        : [k, k + columns + 1, k + 1, k, k + columns, k + columns + 1], cursor);
      cursor += 6;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aData', new THREE.BufferAttribute(data, 1));
  geometry.setAttribute('aEmis', new THREE.BufferAttribute(emis, 1));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

export function createMeiliTerrainGeometry(index, step = MEILI_ROW_STEP) {
  checkStep(step);
  const rows = MEILI_CHUNK / step + 1;
  const geometry = indexedGrid(MEILI_COLUMNS.length, rows, (col, row, k, p, n, c) => {
    const u = MEILI_COLUMNS[col], z = index * MEILI_CHUNK + row * step;
    const h = meiliHeight(u, z);
    const du = (meiliHeight(u + 0.5, z) - meiliHeight(u - 0.5, z));
    const dz = (meiliHeight(u, z + 0.5) - meiliHeight(u, z - 0.5));
    const length = Math.hypot(du, 1, dz);
    p.set([u, h, row * step], k * 3);
    n.set([-du / length, 1 / length, -dz / length], k * 3);
    const tint = 0.93 + 0.07 * noise(u / 80, z / 90, 0x3991);
    c.set([0.76 * tint, 0.85 * tint, 0.95 * tint], k * 3);
  });
  // The GPU follows roadX; its fixed Meili profile has a maximum 48 m displacement.
  geometry.boundingBox.min.x -= 48;
  geometry.boundingBox.max.x += 48;
  geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new THREE.Sphere());
  geometry.userData = { index, step, columns: MEILI_COLUMNS.length, rows };
  return geometry;
}

export const MEILI_MASSIF_BOUNDS = Object.freeze({ minX: -6200, maxX: 6200, minZ: -7400, maxZ: -2550 });

const CHAINS = [
  // The visible crest landmarks are spaced in perspective, not at one fixed depth.
  { front: 1620, back: 1300, seed: 0x7641, contour: 0.35, nodes: [
    [-5700, 110, -5640], [-4510, 622, -5510], [-3790, 490, -5450], [-3220, 635, -5290],
    [-2673, 441, -5180], [-2485, 617, -5140], [-2216, 651, -5080], [-2015, 612, -5030],
    [-1650, 864, -4930], [-1483, 935, -4920], [-1303, 1112, -4890], [-1207, 1174, -4870],
    [-1132, 1135, -4870], [-1018, 974, -4820], [-834, 998, -4840], [-636, 971, -4860],
    [-497, 982, -4780], [-324, 1215, -4810], [-130, 1422, -4850], [-27, 1608, -4830],
    [47, 1687, -4820], [133, 1746, -4800], [231, 1668, -4743], [304, 1525, -4673],
    [393, 1325, -4609], [495, 1290, -4644], [601, 1272, -4687], [755, 1160, -4720],
    [844, 1186, -4680], [959, 1071, -4630], [1061, 932, -4630], [1133, 895, -4650],
    [1280, 931, -4660], [1498, 813, -4680], [1726, 749, -4730], [1964, 535, -4740],
    [2256, 242, -4820], [2660, 160, -5090], [3380, 500, -5550], [3880, 385, -5790],
    [4420, 560, -5870], [4900, 356, -5810], [5700, 140, -5700],
  ] },
  { front: 1060, back: 1040, seed: 0x3971, contour: 1, nodes: [
    [-5900, 100, -6000], [-4900, 850, -6000], [-4300, 588, -6130], [-3590, 710, -6240],
    [-3040, 435, -6020], [-2330, 710, -6150], [-1560, 610, -6010], [-790, 830, -6230],
    [-130, 760, -6090], [510, 890, -6340], [1180, 685, -6160], [1820, 675, -6200],
    [2600, 331, -6080], [3440, 740, -6250], [4220, 588, -6100], [5010, 850, -6360],
    [5930, 100, -6350],
  ] },
  { front: 430, back: 710, seed: 0x5483, contour: 0.48, nodes: [
    [-5650, 100, -3680], [-4260, 392, -3530], [-3390, 480, -3690], [-2670, 290, -3470],
    [-2110, 372, -3520], [-1590, 176, -3360], [-950, 69, -3320], [-510, 28, -3240],
    [-210, 66, -3170], [64, 206, -3150], [186, 197, -3170], [390, 145, -3200],
    [504, 158, -3170], [617, 214, -3200], [758, 184, -3270], [1100, 85, -3310],
    [1480, 39, -3380], [2310, 121, -3520], [2940, 275, -3670], [3680, 445, -3920],
    [4590, 306, -4130], [5510, 100, -4310],
  ] },
];

// Descending ribs fan out from the crest and leave room for the cirques between them.
const SPURS = [
  [-1470, -4915, -1900, -3590, 905, 138, 180, 510, -98],
  [-1190, -4830, -1480, -3580, 1100, 172, 186, 480, 145],
  [-485, -4750, -1080, -3610, 945, 225, 236, 630, -72],
  [-80, -4660, -480, -3510, 1410, 210, 430, 1110, -16],
  [-85, -4835, -790, -3560, 1368, 190, 214, 618, -106],
  [135, -4775, -325, -3560, 1650, 210, 208, 600, -95],
  [452, -4845, 185, -3800, 1300, 292, 176, 420, 78],
  [1270, -4610, 1370, -4160, 848, 269, 217, 510, -61],
  [1680, -4720, 1810, -4240, 644, 238, 206, 490, 68],
];

const EAST_BUTTRESS = [
  [890, -4790, 1080, 300, 1280],
  [850, -4670, 1150, 480, 1480],
  [715, -4450, 1047, 1100, 1780],
  [554, -4210, 925, 1660, 1880],
  [352, -3970, 771, 1920, 1920],
  [117, -3710, 554, 2010, 1960],
  [-137, -3460, 253, 1910, 1810],
  [-335, -3230, 0, 1660, 1630],
];

function eastButtress(x, z) {
  if (z <= -4790 || z >= -3230) return 0;
  let i = 1;
  while (z > EAST_BUTTRESS[i][1]) i++;
  const a = EAST_BUTTRESS[i - 1], b = EAST_BUTTRESS[i];
  const t = (z - a[1]) / (b[1] - a[1]);
  const lateral = x - mix(a[0], b[0], t);
  const height = mix(a[2], b[2], t);
  const widthIndex = lateral < 0 ? 3 : 4;
  const width = mix(a[widthIndex], b[widthIndex], t);
  const u = ridgeDistance(lateral, 62) / width;
  const cross = lateral < 0 ? Math.max(0, 1 - u) ** 0.82
    : 1 - 0.52 * smooth(0, 0.46, u) - 0.48 * smooth(0.27, 1, u);
  return height * cross * smooth(-4790, -4640, z);
}

function joinRidges(a, b, radius) {
  const overlap = Math.max(0, 1 - Math.abs(a - b) / radius);
  return Math.max(a, b) + Math.min(a, b, radius) * overlap * overlap * 0.25;
}

function ridgeDistance(offset, radius) {
  const distance = Math.abs(offset);
  if (distance >= radius) return distance;
  const t = distance / radius;
  return distance * t * (2 - t);
}

function ridgeHeight(x, z, chain) {
  const nodes = chain.nodes;
  if (x <= nodes[0][0] || x >= nodes[nodes.length - 1][0]) return 0;
  let lo = 0, hi = nodes.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >>> 1;
    if (nodes[m][0] <= x) lo = m;
    else hi = m;
  }
  const a = nodes[lo], b = nodes[hi], t = (x - a[0]) / (b[0] - a[0]);
  const crestZ = mix(a[2], b[2], t) + (noise(x / 270, 9.2, chain.seed + 2) - 0.5) * 118 * chain.contour;
  const delta = z - crestZ;
  const apron = delta > 0 && chain === CHAINS[0] ? smooth(790, 1170, x) * (1 - smooth(1930, 2540, x)) : 0;
  const width = (delta > 0 ? chain.front * (1 - 0.64 * apron) : chain.back)
    * (0.77 + 0.46 * noise(x / 540, 3.8, chain.seed + 3));
  const flank = Math.max(0, 1 - ridgeDistance(delta, 115) / width);
  if (flank === 0) return 0;
  const profile = flank ** (delta > 0 ? 1.48 : 1.23);
  const fractures = (noise((x + delta * 0.34) / 125, 2.8 + delta / 180, chain.seed) - 0.55) * 72
    + (noise((x - delta * 0.24) / 230, 7.4 + delta / 240, chain.seed + 1) - 0.5) * 70;
  const crest = mix(a[1], b[1], t) + fractures * smooth(0.58, 0.96, flank) * chain.contour;
  const drainX = x + delta * (noise(x / 810, 8, chain.seed + 4) - 0.44) * 0.9;
  const basin = noise(drainX / 240, delta / 360, chain.seed + 5);
  const channel = noise(drainX / 115 + basin * 1.75, delta / 230, chain.seed + 6);
  const erosion = (smooth(0.38, 0.87, basin) * 188 + smooth(0.55, 0.91, channel) * 103)
    * smooth(0, 0.34, flank) * (1 - smooth(0.76, 1, flank));
  return Math.max(0, crest * profile - erosion);
}

export function meiliMountainHeight(x, z) {
  const b = MEILI_MASSIF_BOUNDS;
  const rim = smooth(b.minX, b.minX + 480, x) * (1 - smooth(b.maxX - 480, b.maxX, x))
    * smooth(b.minZ, b.minZ + 300, z) * (1 - smooth(b.maxZ - 300, b.maxZ, z));
  if (rim === 0) return -24;
  const crestBand = smooth(-5390, -5080, z) * (1 - smooth(-4620, -4270, z));
  const warp = 1 - 0.72 * crestBand;
  const u = x + (noise(x / 430, z / 380, 0x6a18) - 0.5) * 155 * warp;
  const v = z + (noise(x / 370, z / 390, 0x34f3) - 0.5) * 138 * warp;
  let range = eastButtress(u, v);
  for (const chain of CHAINS) range = joinRidges(range, ridgeHeight(u, v, chain), 125);
  for (const [x0, z0, x1, z1, top, base, narrow, wide, bend] of SPURS) {
    const t = (v - z0) / (z1 - z0);
    if (t <= -0.22 || t >= 1.12) continue;
    const f = clamp01(t);
    const axis = mix(x0, x1, f) + bend * 4 * f * (1 - f);
    const lateral = u - axis;
    const cross = Math.max(0, 1 - ridgeDistance(lateral, 85) * (lateral > 0 ? 0.81 : 1.19) / mix(narrow, wide, f));
    if (cross === 0) continue;
    const spine = base + (top - base) * (1 - f) ** 1.03;
    const taper = smooth(-0.22, -0.025, t) * (1 - smooth(0.79, 1.12, t));
    range = joinRidges(range, spine * cross ** 1.16 * taper, 105);
  }
  const a = x * 0.84 + z * 0.54;
  const b0 = z * 0.84 - x * 0.54;
  const blocks = noise(a / 220, b0 / 163, 0x799b);
  const ledges = noise((b0 * 0.66 + range + blocks * 78) / 82, a / 260, 0x159c);
  const rubble = noise(a / 63 + ledges * 0.61, b0 / 52, 0x91ef);
  const relief = (blocks - 0.5) * 166 + (smooth(0.25, 0.77, ledges) - 0.5) * 65 + (rubble - 0.5) * 34;
  const moraine = 18 + 45 * noise(x / 700, z / 580, 0x5781);
  return -24 + rim * (moraine + Math.max(0, range + relief * (1 - 0.74 * crestBand) * smooth(80, 580, range)));
}

export function meiliSnowCover(x, z, height, normalY, basin = 0) {
  const altitude = smooth(260, 1500, height);
  const drift = noise((x + z * 0.53) / 220, (z - x * 0.31) / 178, 0x3857);
  return clamp01(0.23 + 0.41 * altitude + 0.57 * normalY + (drift - 0.5) * 0.43 + basin * 0.19);
}

function mountainAxis(step, from, bands) {
  const values = [from];
  for (const [to, scale] of bands) {
    const count = Math.ceil((to - from) / (step * scale));
    for (let j = 1; j <= count; j++) values.push(mix(from, to, j / count));
    from = to;
  }
  return values;
}

function interval(axis, value) {
  let lo = 0, hi = axis.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >>> 1;
    if (axis[m] <= value) lo = m;
    else hi = m;
  }
  return lo;
}

export function createMeiliMassifGeometry(key = 'high') {
  const step = meiliQuality(key).mountainStep;
  const { minX, maxX, minZ, maxZ } = MEILI_MASSIF_BOUNDS;
  const xs = mountainAxis(step, minX, [[-3500, 2.3], [-1850, 1.05], [1850, 0.64], [3500, 1.05], [maxX, 2.3]]);
  const zs = mountainAxis(step, minZ, [[-5700, 1.85], [-3100, 0.82], [maxZ, 1.6]]);
  const columns = xs.length, rows = zs.length;
  const heights = new Float32Array(columns * rows);
  const [sx, sy, sz] = MEILI_SUN_DIR;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) heights[row * columns + col] = meiliMountainHeight(xs[col], zs[row]);
  }
  // A fixed diagonal turns oblique cliff crests into a row of teeth.
  const alternateDiagonals = new Uint8Array(heights.length);
  for (let row = 0; row < rows - 1; row++) {
    const z = (zs[row] + zs[row + 1]) * 0.5;
    for (let col = 0; col < columns - 1; col++) {
      const k = row * columns + col;
      const center = 2 * meiliMountainHeight((xs[col] + xs[col + 1]) * 0.5, z);
      alternateDiagonals[k] = Math.abs(heights[k + 1] + heights[k + columns] - center)
        < Math.abs(heights[k] + heights[k + columns + 1] - center);
    }
  }
  function sample(x, z) {
    if (x <= minX || x >= maxX || z <= minZ || z >= maxZ) return -24;
    const i = interval(xs, x), j = interval(zs, z);
    const u = (x - xs[i]) / (xs[i + 1] - xs[i]);
    const v = (z - zs[j]) / (zs[j + 1] - zs[j]);
    const k = j * columns + i;
    const a = heights[k], b = heights[k + 1], c = heights[k + columns + 1], d = heights[k + columns];
    if (alternateDiagonals[k]) return u + v <= 1
      ? a + u * (b - a) + v * (d - a)
      : c + (1 - u) * (d - c) + (1 - v) * (b - c);
    return u >= v ? mix(a, b, u) + v * (c - b) : mix(a, d, v) + u * (c - d);
  }
  const geometry = indexedGrid(columns, rows, (col, row, k, p, n, c, data, sunlight) => {
    const x = xs[col], z = zs[row], y = heights[k];
    const xl = Math.max(0, col - 1), xr = Math.min(columns - 1, col + 1);
    const zl = Math.max(0, row - 1), zr = Math.min(rows - 1, row + 1);
    const dx = (heights[row * columns + xr] - heights[row * columns + xl]) / (xs[xr] - xs[xl]);
    const dz = (heights[zr * columns + col] - heights[zl * columns + col]) / (zs[zr] - zs[zl]);
    const inv = 1 / Math.hypot(dx, 1, dz);
    p.set([x, y, z], k * 3);
    n.set([-dx * inv, inv, -dz * inv], k * 3);
    const mineral = noise((x + z * 0.56) / 235, (z - x * 0.56) / 182, 0x7731);
    c.set([0.116 + mineral * 0.095, 0.115 + mineral * 0.078, 0.121 + mineral * 0.068], k * 3);
    if (y < 0) return;
    const concavity = (sample(x - 72, z) + sample(x + 72, z) + sample(x, z - 72) + sample(x, z + 72)) * 0.25 - y;
    data[k] = meiliSnowCover(x, z, y, inv, Math.max(-1, Math.min(1, concavity / 46)));
    // Sample the same triangles we draw, so the exposed slope and its cast shadow agree.
    let obstruction = 0;
    for (let d = 72; d < 1550; d *= 1.28) {
      obstruction = Math.max(obstruction, sample(x + sx * d, z + sz * d) - y - sy * d - 9 - d * 0.019);
    }
    sunlight[k] = 1 - smooth(0, 68, obstruction);
  }, alternateDiagonals);
  geometry.userData = { columns, rows, step };
  return geometry;
}
