import assert from 'node:assert/strict';
import test from 'node:test';
import { ROAD, setRoadScene } from '../config.js';
import { setOrigin } from '../core/roadmath.js';
import {
  CITY_CHUNK, CITY_GROUND_Y, CITY_COLUMNS, CITY_LOTS_PER_CHUNK, CITY_PLANTS_PER_CHUNK,
  cityDistrict, cityHeight, citySlope, cityBuildingBounds, cityPopulation,
} from './city-terrain.js';

const CHUNKS = [-91, -12, -3, -2, -1, 0, 1, 2, 13, 90, 417];
const highwayX = (z) => 90 * Math.sin(z * 0.002 + 0.6) + 25 * Math.sin(z * 0.0057 + 2.1);
const overlaps = (a, b) => a.minU < b.maxU && a.maxU > b.minU && a.minZ < b.maxZ && a.maxZ > b.minZ;

test('city uses a symmetric immutable grid and a flat, below-deck built bench', () => {
  assert.equal(CITY_CHUNK, 240);
  assert.equal(CITY_GROUND_Y, -24);
  assert.ok(Object.isFrozen(CITY_COLUMNS));
  for (let i = 0; i < CITY_COLUMNS.length; i++) {
    assert.equal(CITY_COLUMNS[i] || 0, -CITY_COLUMNS[CITY_COLUMNS.length - i - 1] || 0);
    if (i) assert.ok(CITY_COLUMNS[i] > CITY_COLUMNS[i - 1]);
  }
  let lowest = Infinity, highest = -Infinity;
  for (const z of [-1e7, -9745.6, -240.01, -0.01, 0, 15, 243.7, 7856, 1e7]) {
    for (let u = -1900; u <= 1900; u += 10) {
      const h = cityHeight(u, z);
      assert.ok(Number.isFinite(h) && h >= -25.5 && h <= -18.5);
      assert.ok(citySlope(u, z) < 0.12);
      if (Math.abs(u) <= 850) assert.equal(h, CITY_GROUND_Y);
      lowest = Math.min(lowest, h);
      highest = Math.max(highest, h);
    }
  }
  assert.ok(highest - lowest > 2);
});

test('districts form coherent residential, office and park patches, not independent rolls', () => {
  const maxima = { residential: 0, office: 0, park: 0 };
  let nearby = 0, distant = 0;
  for (let z = -12000; z < 12000; z += 173) {
    for (const u of [-600, -300, -90, 90, 300, 600]) {
      const here = cityDistrict(u, z), next = cityDistrict(u + 1, z + 1), far = cityDistrict(u, z + 800);
      assert.ok(Math.abs(here.office + here.residential + here.park - 1) < 1e-12);
      assert.ok(here.density >= 0 && here.density <= 0.94 + 1e-12);
      for (const key of Object.keys(maxima)) {
        assert.ok(here[key] >= 0 && here[key] <= 1);
        maxima[key] = Math.max(maxima[key], here[key]);
        nearby += Math.abs(here[key] - next[key]);
        distant += Math.abs(here[key] - far[key]);
      }
    }
  }
  for (const weight of Object.values(maxima)) assert.ok(weight > 0.9);
  assert.ok(nearby < distant * 0.03);
});

test('positive and negative chunks are deterministic, bounded, stateless and half-open', () => {
  for (const index of [...CHUNKS, -41667, 41667]) {
    const data = cityPopulation(index);
    assert.deepEqual(data, cityPopulation(index));
    assert.equal(data.plots.length, CITY_LOTS_PER_CHUNK);
    assert.ok(data.buildings.length <= CITY_LOTS_PER_CHUNK);
    assert.ok(data.plants.length <= CITY_PLANTS_PER_CHUNK);
    for (const entry of [...data.plots, ...data.buildings, ...data.plants]) {
      assert.ok(entry.z >= index * CITY_CHUNK && entry.z < (index + 1) * CITY_CHUNK);
      assert.ok(Math.abs(entry.u) < 804);
      for (const value of Object.values(entry)) {
        if (typeof value === 'number') assert.ok(Number.isFinite(value));
      }
    }
  }
  const modified = cityPopulation(-1), before = structuredClone(modified);
  cityPopulation(70);
  modified.plots[0].district.park = 42;
  modified.buildings.length = 0;
  assert.deepEqual(cityPopulation(-1), before);
});

test('podiums stay inside their lots and clear the highway even along a bend', () => {
  const kinds = new Set();
  for (const index of CHUNKS) {
    const data = cityPopulation(index);
    const plots = new Map(data.plots.map((plot) => [plot.id, plot]));
    for (const building of data.buildings) {
      const plot = plots.get(building.lotId), bounds = cityBuildingBounds(building);
      kinds.add(building.kind);
      assert.ok(plot.built && plot.district.park < 0.55);
      assert.equal(building.kind === 'office', plot.district.office > plot.district.residential);
      assert.ok(bounds.minU >= plot.minU + 5.5);
      assert.ok(bounds.maxU <= plot.maxU - 5.5);
      assert.ok(bounds.minZ >= plot.minZ + 8);
      assert.ok(bounds.maxZ <= plot.maxZ - 8);
      assert.ok(bounds.minU > 15.3 || bounds.maxU < -15.3);
      for (const dz of [-building.depth * 0.56, 0, building.depth * 0.56]) {
        for (const dx of [-building.width * 0.56, 0, building.width * 0.56]) {
          const z = building.z + dz;
          const u = building.u + dx + highwayX(building.z) - highwayX(z);
          assert.ok(u >= bounds.minU && u <= bounds.maxU);
          assert.ok(Math.abs(u) > 15.3 + 20);
          assert.equal(cityHeight(u, z), CITY_GROUND_Y);
          assert.ok(building.y < cityHeight(u, z)); // Foundation is embedded, never floating.
          assert.ok(building.y + building.height > cityHeight(u, z));
        }
      }
    }
  }
  assert.deepEqual([...kinds].sort(), ['office', 'residential']);
});

test('buildings cannot overlap across lateral lots, rows or signed chunk boundaries', () => {
  for (const index of [-12, -2, -1, 0, 1, 12]) {
    const buildings = [...cityPopulation(index).buildings, ...cityPopulation(index + 1).buildings];
    const envelopes = buildings.map(cityBuildingBounds);
    const physical = buildings.map((b) => ({
      minU: highwayX(b.z) + b.u - b.width * 0.56,
      maxU: highwayX(b.z) + b.u + b.width * 0.56,
      minZ: b.z - b.depth * 0.56, maxZ: b.z + b.depth * 0.56,
    }));
    for (let i = 0; i < buildings.length; i++) {
      for (let j = i + 1; j < buildings.length; j++) {
        assert.ok(!overlaps(envelopes[i], envelopes[j]));
        assert.ok(!overlaps(physical[i], physical[j]));
      }
    }
  }
});

test('vegetation is rooted on cleared park lots or safe below-deck roadside setbacks', () => {
  let parks = 0, shrubs = 0;
  for (const index of CHUNKS) {
    const data = cityPopulation(index);
    const plots = new Map(data.plots.map((p) => [p.id, p]));
    for (const plant of data.plants) {
      const radius = (plant.kind === 'tree' ? 5 : 2.2) * plant.scale;
      const envelope = { minU: plant.u - radius, maxU: plant.u + radius,
        minZ: plant.z - radius, maxZ: plant.z + radius };
      assert.ok(envelope.minU > 15.3 || envelope.maxU < -15.3);
      assert.equal(plant.y, cityHeight(plant.u, plant.z) - 0.08);
      assert.ok(citySlope(plant.u, plant.z) <= 0.12);
      assert.ok(plant.y + 12.4 * plant.scale < 0);
      if (plant.lotId !== null) {
        const plot = plots.get(plant.lotId);
        assert.ok(!plot.built);
        assert.ok(envelope.minU > plot.minU + 4.5 && envelope.maxU < plot.maxU - 4.5);
        assert.ok(envelope.minZ > plot.minZ + 4.5 && envelope.maxZ < plot.maxZ - 4.5);
        if (plot.district.park > 0.7) parks++;
      } else assert.ok(Math.abs(plant.u) >= 31 && Math.abs(plant.u) <= 35);
      for (const building of data.buildings) assert.ok(!overlaps(envelope, cityBuildingBounds(building)));
      if (plant.kind === 'shrub') shrubs++;
    }
  }
  assert.ok(parks > 100 && shrubs > 100);
});

test('architecture height and occupancy follow district centres', () => {
  const heights = { office: [], residential: [] };
  const counts = { dense: [0, 0], sparse: [0, 0] };
  for (let index = -40; index < 40; index++) {
    const data = cityPopulation(index);
    for (const b of data.buildings) heights[b.kind].push(b.height);
    for (const p of data.plots) {
      const bucket = p.district.density > 0.75 ? counts.dense : p.district.density < 0.25 ? counts.sparse : null;
      if (bucket) { bucket[0] += Number(p.built); bucket[1]++; }
    }
  }
  const average = (array) => array.reduce((a, b) => a + b, 0) / array.length;
  assert.ok(average(heights.office) > average(heights.residential) * 1.7);
  assert.ok(counts.dense[0] / counts.dense[1] > counts.sparse[0] / counts.sparse[1] + 0.5);
});

test('terrain edges are continuous, including the transition to gentle outskirts', () => {
  for (const index of [-13, -2, -1, 0, 1, 11]) {
    const boundary = (index + 1) * CITY_CHUNK;
    for (const u of CITY_COLUMNS) {
      assert.ok(Math.abs(cityHeight(u, boundary - 1e-5) - cityHeight(u, boundary + 1e-5)) < 1e-5);
    }
  }
  for (const z of [-984.2, -0.1, 0, 45.8, 4534.6]) {
    for (const u of [-1450, -850, 850, 1450]) {
      assert.ok(Math.abs(cityHeight(u - 1e-5, z) - cityHeight(u + 1e-5, z)) < 1e-5);
    }
  }
});

test('origin rebasing and city/anji/desert switching cannot mutate pure city data', () => {
  const previous = { ...ROAD };
  const original = cityPopulation(-2);
  const sample = () => [-600, 0, 60, 500, 1500].map((u) => [cityDistrict(u, -535.7), cityHeight(u, -535.7)]);
  const before = sample();
  try {
    for (const scene of ['anji', 'desert', 'city']) {
      setRoadScene(scene);
      setOrigin(-7200);
      assert.deepEqual(sample(), before);
      assert.deepEqual(cityPopulation(-2), original);
    }
  } finally {
    Object.assign(ROAD, previous);
    setOrigin(0);
  }
});
