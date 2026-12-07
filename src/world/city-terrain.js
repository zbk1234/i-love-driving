// Absolute road-relative coordinates keep generation independent of rebasing and scene switches.
export const CITY_CHUNK = 240;
export const CITY_GROUND_Y = -24;
export const CITY_LOT_X = 84;
export const CITY_LOT_Z = 60;
export const CITY_SETBACK = 48;
export const CITY_COLUMNS_COUNT = 9;
export const CITY_LOTS_PER_CHUNK = CITY_COLUMNS_COUNT * 2 * (CITY_CHUNK / CITY_LOT_Z);
export const CITY_PLANTS_PER_CHUNK = CITY_LOTS_PER_CHUNK * 9 + 16;

// The built bench includes every footprint; only the distant outskirts roll.
const HALF_COLUMNS = [0, 15.3, 24, 36, 48];
for (let u = 69; u <= 825; u += 21) HALF_COLUMNS.push(u);
HALF_COLUMNS.push(870, 930, 1020, 1160, 1360, 1600, 1900);
export const CITY_COLUMNS = Object.freeze([
  ...HALF_COLUMNS.slice(1).reverse().map((u) => -u), ...HALF_COLUMNS,
]);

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

export function cityDistrict(u, absoluteZ) {
  const center = smooth(0.35, 0.77, noise(u / 470 + 3.1, absoluteZ / 780 - 1.7, 0x7419));
  const beltCenter = 380 * Math.sin(absoluteZ / 1100 + 0.4)
    + 150 * (noise(u / 900, absoluteZ / 900, 0x8127) - 0.5);
  const belt = 1 - smooth(48, 132, Math.abs(u - beltCenter));
  const gardens = smooth(0.57, 0.79, noise(u / 330 - 2.7, absoluteZ / 510 + 8.3, 0x4513));
  const park = Math.max(belt * 0.97, gardens);
  const outskirts = smooth(550, 840, Math.abs(u));
  const office = center * (1 - park) * (1 - 0.72 * outskirts);
  const residential = 1 - park - office;
  const density = (0.54 + 0.4 * center) * (1 - 0.42 * outskirts) * (1 - park) ** 1.5;
  return { office, residential, park, density };
}

export function cityHeight(u, absoluteZ) {
  const edge = smooth(850, 1450, Math.abs(u));
  const rolling = noise(u / 580 + 9.1, absoluteZ / 730 - 5.3, 0x126d);
  return CITY_GROUND_Y + edge * (-1.5 + 7 * rolling);
}

export function citySlope(u, absoluteZ) {
  const du = (cityHeight(u + 2, absoluteZ) - cityHeight(u - 2, absoluteZ)) / 4;
  const dz = (cityHeight(u, absoluteZ + 2) - cityHeight(u, absoluteZ - 2)) / 4;
  // Include the maximum highway shear rather than depending on active ROAD.
  return Math.hypot(du, dz) + Math.abs(du) * 0.323;
}

// Bounds include highway |dx/dz| <= .3225 and podiums up to 1.12 times the footprint.
export function cityBuildingBounds(building) {
  const halfZ = building.depth * 0.56;
  const halfU = building.width * 0.56 + halfZ * 0.323;
  return {
    minU: building.u - halfU, maxU: building.u + halfU,
    minZ: building.z - halfZ, maxZ: building.z + halfZ,
  };
}

export function cityPopulation(chunkIndex) {
  const plots = [], buildings = [], plants = [];
  const firstRow = chunkIndex * (CITY_CHUNK / CITY_LOT_Z);

  function plant(kind, u, z, random, slot, lotId) {
    if (citySlope(u, z) > 0.12) return;
    const scale = kind === 'tree' ? 0.8 + random(slot + 1) * 0.4 : 0.7 + random(slot + 1) * 0.65;
    plants.push({
      kind, lotId, u, z, y: cityHeight(u, z) - 0.08, scale,
      seed: random(slot + 2), tint: 0.8 + random(slot + 3) * 0.35,
      rank: random(slot + 4),
    });
  }

  for (const side of [-1, 1]) {
    for (let row = firstRow; row < firstRow + CITY_CHUNK / CITY_LOT_Z; row++) {
      for (let column = 0; column < CITY_COLUMNS_COUNT; column++) {
        const random = (channel) => hash(column, row, 0x713b + side * 1619 + channel * 1013);
        const min = CITY_SETBACK + column * CITY_LOT_X;
        const u = side * (min + CITY_LOT_X / 2 + (random(0) - 0.5) * 14);
        const z = (row + 0.5) * CITY_LOT_Z + (random(1) - 0.5) * 10;
        const district = cityDistrict(u, z);
        const plot = {
          id: `${side}:${column}:${row}`, u, z, district,
          minU: side < 0 ? -min - CITY_LOT_X : min,
          maxU: side < 0 ? -min : min + CITY_LOT_X,
          minZ: row * CITY_LOT_Z, maxZ: (row + 1) * CITY_LOT_Z,
          built: district.park < 0.55 && random(2) < district.density,
        };
        plots.push(plot);
        if (plot.built) {
          const office = district.office > district.residential;
          const floorHeight = office ? 3.6 : 3;
          const desired = office ? 48 + 82 * district.office : 24 + 36 * district.density;
          const height = Math.round(desired * (0.88 + random(3) * 0.24) / floorHeight) * floorHeight;
          buildings.push({
            kind: office ? 'office' : 'residential', lotId: plot.id, u, z,
            y: CITY_GROUND_Y - 0.4, height: height + 0.4,
            width: office ? 32 + random(4) * 8 : 22 + random(4) * 12,
            depth: 20 + random(5) * 10,
            seed: random(6), tint: 0.88 + random(7) * 0.24,
          });
        } else {
          // Disjoint garden cells keep canopies clear of buildings and streets.
          for (let iz = 0; iz < 3; iz++) {
            for (let ix = 0; ix < 3; ix++) {
              const slot = 20 + (iz * 3 + ix) * 8;
              if (random(slot) > 0.25 + 0.72 * district.park) continue;
              const pu = side * (min + 18 + ix * 24 + (random(slot + 5) - 0.5) * 4);
              const pz = row * CITY_LOT_Z + 14 + iz * 16 + (random(slot + 6) - 0.5) * 3;
              plant(random(slot + 7) < 0.7 ? 'tree' : 'shrub', pu, pz, random, slot, plot.id);
            }
          }
        }
      }
    }
    // A separate setback between the elevated highway and the first street.
    for (let i = 0; i < 8; i++) {
      const row = chunkIndex * 8 + i;
      const random = (channel) => hash(side, row, 0x394d + channel * 1013);
      plant('tree', side * (33 + (random(0) - 0.5) * 4),
        (row + 0.3 + random(1) * 0.4) * 30, random, 10, null);
    }
  }
  return { plots, buildings, plants };
}
