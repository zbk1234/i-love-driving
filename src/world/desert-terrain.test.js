import test from 'node:test';
import assert from 'node:assert/strict';
import { ROAD, setRoadScene } from '../config.js';
import {
  DESERT_CHUNK, DESERT_GROUND_Y, DESERT_ROW_STEP, DESERT_COLUMNS,
  desertHeight, desertSurface, desertHabitat, desertPopulation,
} from './desert-terrain.js';

const close = (actual, expected, tolerance = 1e-10) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
};

const KINDS = { cactus: 3, shrub: 3, rock: 4, grass: 1, bones: 1, tumbleweed: 1 };
const CHUNKS = [-12, -3, -2, -1, 0, 1, 2, 11];

test('terrain exports the agreed symmetric, immutable mesh grid', () => {
  assert.equal(DESERT_CHUNK, 200);
  assert.equal(DESERT_GROUND_Y, -0.06);
  assert.equal(DESERT_ROW_STEP, 5);
  assert.equal(DESERT_CHUNK % DESERT_ROW_STEP, 0);
  assert.ok(Object.isFrozen(DESERT_COLUMNS));
  assert.deepEqual(DESERT_COLUMNS.filter((u) => u >= 0), [
    0, 15.3, 18, 21, 24, 28, 32, 38, 45, 54, 64, 76, 90, 108, 130, 156,
    188, 224, 268, 320, 384, 460, 550, 660, 800, 960, 1160, 1400, 1680,
    2020, 2420, 2900, 3500, 4200, 5100, 6400,
  ]);
  for (let i = 0; i < DESERT_COLUMNS.length; i++) {
    close(DESERT_COLUMNS[i], -DESERT_COLUMNS[DESERT_COLUMNS.length - 1 - i], 0);
    if (i > 0) assert.ok(DESERT_COLUMNS[i] > DESERT_COLUMNS[i - 1]);
  }
});

test('road and shoulders stay flat for positive and negative absolute z', () => {
  for (const z of [-1e7, -2400, -200.01, -5, -0.01, 0, 5.13, 200, 2400, 1e7]) {
    for (const u of [-18, -15.3, -10, -1, 0, 1, 10, 15.3, 18]) {
      assert.equal(desertHeight(u, z), DESERT_GROUND_Y);
      close(desertSurface(u, z), DESERT_GROUND_Y);
    }
    assert.equal(desertHeight(-20, z), DESERT_GROUND_Y);
    assert.equal(desertHeight(20, z), DESERT_GROUND_Y);
  }
});

test('height, surface and habitats are finite, deterministic and never excavate deep pits', () => {
  for (let i = 0; i < 240; i++) {
    const u = ((i * 137.17) % 12800) - 6400;
    const z = ((i * 397.39) % 30000) - 15000;
    const height = desertHeight(u, z);
    const surface = desertSurface(u, z);
    const habitat = desertHabitat(u, z);
    assert.ok(Number.isFinite(height) && Number.isFinite(surface));
    assert.ok(height >= DESERT_GROUND_Y && height <= 260);
    assert.ok(surface >= DESERT_GROUND_Y - 1e-12 && surface <= 260);
    assert.equal(height, desertHeight(u, z));
    assert.equal(surface, desertSurface(u, z));
    assert.deepEqual(habitat, desertHabitat(u, z));
    assert.deepEqual(Object.keys(habitat).sort(), ['rock', 'sand', 'scrub', 'slope']);
    for (const key of ['scrub', 'rock', 'sand']) assert.ok(habitat[key] >= 0 && habitat[key] <= 1);
    assert.ok(Number.isFinite(habitat.slope) && habitat.slope >= 0);
    close(habitat.scrub + habitat.rock + habitat.sand, 1);
  }
  for (const z of [-1e7, 1e7]) {
    for (const u of [-6400, -18, 0, 18, 6400]) {
      assert.ok(Number.isFinite(desertHeight(u, z)));
      assert.ok(Number.isFinite(desertSurface(u, z)));
      assert.ok(Number.isFinite(desertHabitat(u, z).slope));
    }
  }
});

test('left and right sides share distance bands but are not mirrored', () => {
  let differences = 0;
  for (const z of [-4307, -811, -203, 0, 509, 1643]) {
    for (const u of [45, 90, 156, 350, 750, 1400]) {
      if (Math.abs(desertHeight(u, z) - desertHeight(-u, z)) > 0.01) differences++;
    }
  }
  assert.ok(differences > 30);
});

test('relief remains low near the road and develops broad distant ranges', () => {
  const bands = [[21, 45, 0.6], [45, 180, 10], [180, 600, 45], [1050, 6400, 260]];
  for (const [min, max, ceiling] of bands) {
    let lowest = Infinity;
    let highest = -Infinity;
    for (let z = -6000; z <= 6000; z += 317) {
      for (let column = 0; column <= 10; column++) {
        for (const side of [-1, 1]) {
          const u = side * (min + (max - min) * column / 10);
          const height = desertHeight(u, z);
          lowest = Math.min(lowest, height);
          highest = Math.max(highest, height);
          assert.ok(height <= ceiling);
        }
      }
    }
    if (min === 1050) {
      assert.ok(lowest >= 79.9 && lowest < 100);
      assert.ok(highest > 220);
    }
  }
});

test('height is continuous across earthwork and distance-band transitions', () => {
  for (const z of [-2893, -204, 0, 617, 4091]) {
    for (const boundary of [18, 20, 40, 45, 180, 600, 1050]) {
      for (const side of [-1, 1]) {
        const u = side * boundary;
        close(desertHeight(u - 1e-5, z), desertHeight(u + 1e-5, z), 2e-4);
      }
    }
  }
});

test('surface exactly matches height at all mesh columns and signed grid rows', () => {
  for (const z of [-2405, -205, -200, -5, 0, 5, 200, 605, 2410]) {
    for (const u of DESERT_COLUMNS) assert.equal(desertSurface(u, z), desertHeight(u, z));
  }
});

test('surface interpolates a-b-c and a-c-d, including negative z and the diagonal', () => {
  let differsFromBilinear = false;
  for (const column of [0, 12, 23, 26, 40, 44, 55, 69]) {
    const left = DESERT_COLUMNS[column];
    const right = DESERT_COLUMNS[column + 1];
    for (const z0 of [-205, -5, 0, 200, 745]) {
      const a = desertHeight(left, z0);
      const b = desertHeight(right, z0);
      const c = desertHeight(right, z0 + DESERT_ROW_STEP);
      const d = desertHeight(left, z0 + DESERT_ROW_STEP);
      for (const [tx, tz] of [[0.8, 0.2], [0.2, 0.8], [0.37, 0.37], [0, 0.6], [1, 0.3]]) {
        const u = left + (right - left) * tx;
        const z = z0 + DESERT_ROW_STEP * tz;
        const expected = tz <= tx
          ? a * (1 - tx) + b * (tx - tz) + c * tz
          : a * (1 - tz) + c * tx + d * (tz - tx);
        close(desertSurface(u, z), expected);
        const bilinear = a * (1 - tx) * (1 - tz) + b * tx * (1 - tz)
          + c * tx * tz + d * (1 - tx) * tz;
        if (Math.abs(expected - bilinear) > 1e-5) differsFromBilinear = true;
      }
    }
  }
  assert.ok(differsFromBilinear);
});

test('surface clamps lateral samples outside the mesh to its boundary', () => {
  for (const z of [-17.3, 0, 603.8]) {
    assert.equal(desertSurface(-7000, z), desertSurface(-6400, z));
    assert.equal(desertSurface(7000, z), desertSurface(6400, z));
  }
});

test('habitat weights form distinct coherent scrub, rock and sand patches', () => {
  const maxima = { scrub: 0, rock: 0, sand: 0 };
  let nearbyChange = 0;
  let distantChange = 0;
  for (let z = -6000; z < 6000; z += 131) {
    for (const u of [-300, -90, 90, 300]) {
      const here = desertHabitat(u, z);
      const nearby = desertHabitat(u + 0.5, z + 0.5);
      const distant = desertHabitat(u, z + 800);
      for (const key of Object.keys(maxima)) {
        maxima[key] = Math.max(maxima[key], here[key]);
        nearbyChange += Math.abs(here[key] - nearby[key]);
        distantChange += Math.abs(here[key] - distant[key]);
      }
    }
  }
  for (const weight of Object.values(maxima)) assert.ok(weight > 0.65);
  assert.ok(nearbyChange < distantChange * 0.05);
});

test('population is deterministic, bounded, non-overlapping and rooted on the mesh', (t) => {
  const seen = new Set();
  const seenCells = new Set();
  const variants = Object.fromEntries(Object.keys(KINDS).map((kind) => [kind, new Set()]));
  let gravel = 0;
  let boulders = 0;
  for (const chunk of CHUNKS) {
    const start = performance.now();
    const population = desertPopulation(chunk);
    const elapsed = performance.now() - start;
    assert.deepEqual(population, desertPopulation(chunk));
    assert.ok(population.length >= 400 && population.length <= 900, `chunk ${chunk}: ${population.length}`);
    const counts = Object.fromEntries(Object.keys(KINDS).map((kind) => [kind, 0]));
    for (const item of population) {
      assert.deepEqual(Object.keys(item).sort(), ['kind', 'phase', 'scale', 'tint', 'u', 'variant', 'y', 'yaw', 'z']);
      assert.ok(Object.hasOwn(KINDS, item.kind));
      counts[item.kind]++;
      for (const key of ['variant', 'u', 'z', 'y', 'scale', 'yaw', 'tint', 'phase']) assert.ok(Number.isFinite(item[key]));
      assert.ok(Number.isInteger(item.variant) && item.variant >= 0 && item.variant < KINDS[item.kind]);
      variants[item.kind].add(item.variant);
      assert.ok(Math.abs(item.u) > 20 && Math.abs(item.u) < 750);
      assert.ok(item.z >= chunk * DESERT_CHUNK && item.z < (chunk + 1) * DESERT_CHUNK);
      assert.equal(Math.floor(item.z / DESERT_CHUNK), chunk);
      if (item.kind === 'grass' || item.kind === 'bones' || item.kind === 'tumbleweed') assert.ok(Math.abs(item.u) < 85);
      const burial = desertSurface(item.u, item.z) - item.y;
      assert.ok(burial > 0 && burial <= 0.080000001);
      close(burial, Math.min(0.08, 0.015 + 0.025 * item.scale));
      assert.ok(item.yaw >= 0 && item.yaw < Math.PI * 2);
      assert.ok(item.phase >= 0 && item.phase < Math.PI * 2);
      assert.ok(item.tint >= 0.78 && item.tint <= 1.12);
      if (item.kind === 'rock') {
        assert.ok((item.scale >= 0.1 && item.scale <= 0.4) || (item.scale >= 1 && item.scale <= 3));
        if (item.scale <= 0.4) gravel++;
        else boulders++;
      } else assert.ok(item.scale >= 0.6 && item.scale <= 1.3);
      const position = `${item.u},${item.z}`;
      const cell = `${Math.floor(item.u / 4)},${Math.floor(item.z / 4)}`;
      assert.ok(!seen.has(position));
      assert.ok(!seenCells.has(cell));
      seen.add(position);
      seenCells.add(cell);
    }
    assert.ok(counts.cactus > 0 && counts.cactus < 60);
    assert.ok(counts.bones <= 2 && counts.tumbleweed <= 3);
    t.diagnostic(JSON.stringify({ chunk, total: population.length, ms: Number(elapsed.toFixed(2)), counts }));
  }
  for (const [kind, count] of Object.entries(KINDS)) assert.equal(variants[kind].size, count);
  assert.ok(gravel > 0 && boulders > 0);
});

test('distant dry and scrub-heavy chunks stay within the population budget', () => {
  for (const chunk of [-9700, -6596, -5529, -1940, -80, 27, 80, 1940, 5529, 6596, 9700]) {
    const population = desertPopulation(chunk);
    assert.ok(population.length >= 400 && population.length <= 900, `chunk ${chunk}: ${population.length}`);
  }
});

test('chunk generation is stateless', () => {
  const first = desertPopulation(-1);
  const original = structuredClone(first);
  desertPopulation(20);
  first[0].y = 123456;
  first.length = 0;
  assert.deepEqual(desertPopulation(-1), original);
});

test('switching to anji cannot alter desert height, habitat, surface or population', () => {
  const previous = { ...ROAD };
  const coordinates = [[-1400, -2403.1], [-75, -200], [0, 0], [54.3, 135.7], [680, 811.3]];
  const sample = () => coordinates.map(([u, z]) => [desertHeight(u, z), desertSurface(u, z), desertHabitat(u, z)]);
  const before = sample();
  const population = desertPopulation(-2);
  try {
    setRoadScene('anji');
    assert.notDeepEqual(ROAD.CURVE, previous.CURVE);
    assert.deepEqual(sample(), before);
    assert.deepEqual(desertPopulation(-2), population);
  } finally {
    setRoadScene('desert');
    Object.assign(ROAD, previous);
  }
  assert.deepEqual(ROAD, previous);
  assert.deepEqual(sample(), before);
});

test('neighboring chunks share identical edge vertices and continuous triangle surfaces', () => {
  for (const chunk of [-13, -2, -1, 0, 1, 11]) {
    const leftEnd = chunk * DESERT_CHUNK + (DESERT_CHUNK / DESERT_ROW_STEP) * DESERT_ROW_STEP;
    const rightStart = (chunk + 1) * DESERT_CHUNK;
    assert.equal(leftEnd, rightStart);
    for (const u of DESERT_COLUMNS) {
      assert.equal(desertHeight(u, leftEnd), desertHeight(u, rightStart));
      close(desertHeight(u, leftEnd - 1e-5), desertHeight(u, rightStart + 1e-5), 1e-4);
    }
    for (let column = 0; column < DESERT_COLUMNS.length - 1; column++) {
      const u = DESERT_COLUMNS[column] * 0.63 + DESERT_COLUMNS[column + 1] * 0.37;
      const edge = desertHeight(DESERT_COLUMNS[column], leftEnd) * 0.63
        + desertHeight(DESERT_COLUMNS[column + 1], rightStart) * 0.37;
      close(desertSurface(u, leftEnd), edge);
      close(desertSurface(u, leftEnd - 1e-5), edge, 1e-4);
      close(desertSurface(u, rightStart + 1e-5), edge, 1e-4);
    }
  }
});
