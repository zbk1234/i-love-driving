import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { CAR, setRoadScene } from '../config.js';
import { roadState, setOrigin } from '../core/roadmath.js';
import { ANJI_CHUNK, ANJI_COLUMNS, ANJI_ROW_STEP, ANJI_BAMBOO_VARIANTS, ANJI_TREE_VARIANTS,
  anjiHeight, anjiSurface, anjiHabitat, anjiPopulation } from './anji-terrain.js';

test('Anji terrain has a level driving corridor, a valley and asymmetric mountain ranges', () => {
  assert.ok(Object.isFrozen(ANJI_COLUMNS));
  for (let i = 1; i < ANJI_COLUMNS.length; i++) assert.ok(ANJI_COLUMNS[i] > ANJI_COLUMNS[i - 1]);
  for (const z of [-19200, -1201, -200, -0.01, 0, 913, 18000]) {
    for (const u of [-6.4, -6.1, -4.65, 0, 4.65, 6.4]) assert.equal(anjiHeight(u, z), -0.08);
    assert.ok(anjiHeight(-150, z) < -30);
    assert.ok(anjiHeight(530, z) > 100);
    assert.ok(anjiHeight(1370, z) > 100);
    assert.ok(anjiHeight(-150, z) !== anjiHeight(150, z));
    for (const u of ANJI_COLUMNS) {
      const height = anjiHeight(u, z);
      const habitat = anjiHabitat(u, z);
      assert.ok(Number.isFinite(height) && height > -180 && height < 450);
      assert.ok(Object.values(habitat).every(Number.isFinite));
      for (const key of ['bamboo', 'moisture', 'rock']) assert.ok(habitat[key] >= 0 && habitat[key] <= 1);
    }
  }
});

test('Anji right foothills alternate open slopes, recessed gullies and projecting spurs over 12 km', (t) => {
  const samples = [];
  for (let z = -6000; z <= 6000; z += 20) {
    let setback = Infinity, peak = -Infinity;
    for (let u = 8; u <= 240; u += 2) {
      const height = anjiHeight(u, z);
      if (height >= 12 && !Number.isFinite(setback)) setback = u - 6.4;
      if (u <= 125) peak = Math.max(peak, height);
    }
    samples.push({ z, setback, peak, close: anjiHeight(60, z), height: anjiHeight(100, z) });
  }
  const heights = samples.map((s) => s.height).sort((a, b) => a - b);
  const setbacks = samples.map((s) => s.setback);
  const open = samples.filter((s) => s.close < 8 && s.height < 15);
  const spurs = samples.filter((s) => s.close > 30 && s.height > 60);
  assert.ok(open.length > samples.length * 0.25 && open.length < samples.length * 0.7);
  assert.ok(spurs.length > samples.length * 0.12 && spurs.length < samples.length * 0.4);
  assert.ok(heights.at(-1) - heights[0] > 85);
  assert.ok(heights[Math.floor(heights.length * 0.1)] < 8);
  assert.ok(heights[Math.floor(heights.length * 0.9)] > 75);
  assert.ok(Math.max(...setbacks) > 130 && Math.min(...setbacks) < 35);
  assert.ok(Math.max(...setbacks) - Math.min(...setbacks) > 100);
  assert.ok(open.every((s) => s.setback > 75));
  assert.ok(spurs.every((s) => s.setback < 55));
  for (let i = 1; i < samples.length; i++) {
    assert.ok(Math.abs(setbacks[i] - setbacks[i - 1]) <= 45, `abrupt toe at ${samples[i].z}`);
  }
  for (const selected of [open, spurs]) {
    const runs = [];
    for (const s of selected) {
      const previous = runs.at(-1);
      if (previous && s.z === previous.end + 20) {
        previous.end = s.z;
        previous.length += 20;
      } else runs.push({ end: s.z, length: 20 });
    }
    assert.ok(runs.filter((r) => r.length >= 60).length >= 6);
    assert.ok(runs.some((r) => r.length >= 200));
    assert.ok(new Set(runs.map((r) => r.length)).size >= 5);
  }
  for (const period of [200, 400, 800, 1200, 2400]) {
    const lag = period / 20;
    const difference = samples.slice(lag).reduce((sum, s, i) => sum + Math.abs(s.height - samples[i].height), 0);
    assert.ok(difference / (samples.length - lag) > 20, `repeating landforms at ${period} m`);
  }
  t.diagnostic(`u=100 m height: ${heights[0].toFixed(1)}–${heights.at(-1).toFixed(1)} m; `
    + `median ${heights[Math.floor(heights.length / 2)].toFixed(1)} m; `
    + `near peak ${Math.min(...samples.map((s) => s.peak)).toFixed(1)}–${Math.max(...samples.map((s) => s.peak)).toFixed(1)} m; `
    + `12 m contour setback from road clearance: ${Math.min(...setbacks).toFixed(1)}–${Math.max(...setbacks).toFixed(1)} m; `
    + `open ${open.length}/${samples.length}, spurs ${spurs.length}/${samples.length}`);
});

test('Anji right slopes stay bounded and resolve smoothly at the 4 m mesh scale', (t) => {
  assert.equal(ANJI_CHUNK, 200);
  assert.equal(ANJI_ROW_STEP, 4);
  const columns = ANJI_COLUMNS.filter((u) => u >= 8 && u <= 215);
  let maxSlope = 0, maxSubrowError = 0;
  for (let z = -6000; z <= 6000; z += ANJI_ROW_STEP) {
    for (const u of [-6.4, -6.1, 0, 5.25, 6.4]) {
      assert.equal(anjiHeight(u, z), -0.08);
      assert.ok(Math.abs(anjiSurface(u, z + 1.3) + 0.08) < 1e-12);
    }
    for (const u of columns) {
      const habitat = anjiHabitat(u, z);
      const height = anjiHeight(u, z);
      maxSlope = Math.max(maxSlope, habitat.slope);
      maxSubrowError = Math.max(maxSubrowError,
        Math.abs(anjiHeight(u, z + 2) - (height + anjiHeight(u, z + 4)) / 2));
      assert.ok(height >= -0.08 && height < 220);
      assert.ok(habitat.slope < 4.5, `steep spike at ${u}, ${z}`);
      if (habitat.slope >= 1.2) assert.equal(habitat.bamboo, 0);
      assert.ok(Math.abs(anjiHeight(u - 2, z) + anjiHeight(u + 2, z) - 2 * height) < 2);
    }
  }
  assert.ok(maxSlope > 2, 'retain some exposed steep mountain faces');
  assert.ok(maxSubrowError < 1, `unresolved sub-row relief: ${maxSubrowError}`);
  t.diagnostic(`maximum world-space slope ${maxSlope.toFixed(2)}; sub-row error ${maxSubrowError.toFixed(2)} m`);
});

test('Anji road corridor and right landforms remain stable', () => {
  const digest = createHash('sha256');
  for (let z = -6000; z <= 6000; z += 20) {
    for (const u of ANJI_COLUMNS.filter((u) => u >= -6.4)) {
      digest.update(JSON.stringify([u, z, anjiHeight(u, z)]));
    }
  }
  assert.equal(digest.digest('hex'), 'ed8661df6ec0eaa800bf8c80970f0bfb31abbf08e22169ec368a265c962695df');
});

test('Anji left shelves stay low, varied and gently climb the opposite bank', (t) => {
  let nearMin = Infinity, nearMax = -Infinity, lowMin = Infinity, lowMax = -Infinity;
  let maxSlope = 0, maxSubrowError = 0;
  const profiles = [];
  for (let z = -6000; z <= 6000; z += 20) {
    for (let d = 20; d <= 40; d += 2) {
      const height = anjiHeight(-d, z);
      assert.ok(height > -30 && height < -15, `cockpit-side shelf at ${-d}, ${z}: ${height}`);
      nearMin = Math.min(nearMin, height);
      nearMax = Math.max(nearMax, height);
    }
    for (let d = 100; d <= 850; d += 10) {
      const height = anjiHeight(-d, z);
      const slope = anjiHabitat(-d, z).slope;
      assert.ok(slope < 0.45, `steep lowland or opposite bank at ${-d}, ${z}: ${slope}`);
      maxSlope = Math.max(maxSlope, slope);
      maxSubrowError = Math.max(maxSubrowError,
        Math.abs(anjiHeight(-d, z + 2) - (height + anjiHeight(-d, z + 4)) / 2));
      if (d <= 300) {
        assert.ok(height > -55 && height < -25, `lowland at ${-d}, ${z}: ${height}`);
        lowMin = Math.min(lowMin, height);
        lowMax = Math.max(lowMax, height);
      }
    }
    assert.ok(anjiHeight(-400, z) > -55 && anjiHeight(-400, z) < -25);
    assert.ok(anjiHeight(-850, z) > 10 && anjiHeight(-850, z) < 50);
    assert.ok(anjiHeight(-640, z) - anjiHeight(-400, z) > 30);
    for (const u of [-1370, -1660, -2100, -2600]) {
      assert.ok(anjiHeight(u, z) > 100 && anjiHeight(u, z) < 300, `retain distant mountains at ${u}, ${z}`);
    }
    profiles.push([-100, -200, -300, -530, -850].map((u) => anjiHeight(u, z)));
  }
  assert.ok(maxSubrowError < 0.1, `unresolved lowland relief: ${maxSubrowError}`);
  for (let i = 0; i < profiles[0].length; i++) {
    const heights = profiles.map((p) => p[i]);
    assert.ok(Math.max(...heights) - Math.min(...heights) > 10, 'shelves must not be uniform terraces');
  }
  for (const period of [200, 400, 800, 1200, 2400]) {
    const lag = period / 20;
    const difference = profiles.slice(lag).reduce((sum, p, i) => sum + Math.abs(p[1] - profiles[i][1]), 0);
    assert.ok(difference / (profiles.length - lag) > 2, `repeating left valley at ${period} m`);
  }
  t.diagnostic(`near-left heights ${nearMin.toFixed(1)}–${nearMax.toFixed(1)} m; `
    + `100–300 m lowlands ${lowMin.toFixed(1)}–${lowMax.toFixed(1)} m; `
    + `maximum lowland/bank slope ${maxSlope.toFixed(3)}, sub-row error ${maxSubrowError.toFixed(3)} m`);
});

test('Anji distant lowlands and opposite bank are visible above the guardrail from the cockpit', () => {
  const eyeHeight = CAR.EYE[1];
  const eyeU = 1.9 + CAR.EYE[0];
  for (let row = -6000; row <= 6000; row += 40) {
    // Include both sides of the mesh diagonal, not just the analytic height field.
    for (const offset of [0, 1.3, 2.7]) {
      const z = row + offset, tz = offset / ANJI_ROW_STEP;
      const section = [];
      for (let col = 0; col < ANJI_COLUMNS.length - 1; col++) {
        const left = ANJI_COLUMNS[col], right = ANJI_COLUMNS[col + 1];
        section.push(left, left + (right - left) * tz);
      }
      const visible = [];
      for (const target of [-530, -640, -850]) {
        const targetHeight = anjiSurface(target, z);
        const sightline = (u) => eyeHeight + (targetHeight - eyeHeight) * (u - eyeU) / (target - eyeU);
        if (sightline(-4.6) > 0.84 && section.filter((u) => u > target && u < 0)
          .every((u) => anjiSurface(u, z) < sightline(u))) visible.push({ target, targetHeight });
      }
      assert.ok(visible.length >= 2, `not enough visible green slopes at ${z}`);
      assert.ok(visible.some((s) => s.targetHeight < 0), `no lower green land visible at ${z}`);
      assert.ok(visible.some((s) => s.target <= -640), `no distant green bank visible at ${z}`);
    }
  }
});

test('Anji roots interpolate the actual mesh triangle at positive and negative coordinates', () => {
  for (const z0 of [-204, -4, 0, 196, 2400]) {
    for (let col = 0; col < ANJI_COLUMNS.length - 1; col++) {
      const left = ANJI_COLUMNS[col], right = ANJI_COLUMNS[col + 1];
      assert.equal(anjiSurface(left, z0), anjiHeight(left, z0));
      for (const [tx, tz] of [[0.2, 0.7], [0.8, 0.3], [0.5, 0.5]]) {
        const a = anjiHeight(left, z0), b = anjiHeight(right, z0);
        const c = anjiHeight(right, z0 + ANJI_ROW_STEP), d = anjiHeight(left, z0 + ANJI_ROW_STEP);
        const expected = tz <= tx ? (1 - tx) * a + (tx - tz) * b + tz * c
          : (1 - tz) * a + tx * c + (tz - tx) * d;
        assert.ok(Math.abs(anjiSurface(left + tx * (right - left), z0 + tz * ANJI_ROW_STEP) - expected) < 1e-8);
      }
    }
  }
});

test('Anji chunks produce deterministic habitat-driven plants with road clearance', () => {
  const counts = [];
  for (const index of [-97, -20, -3, -1, 0, 1, 8, 41]) {
    const plants = anjiPopulation(index);
    assert.deepEqual(plants, anjiPopulation(index));
    assert.ok(plants.length > 2200 && plants.length <= 4000);
    const cells = new Set();
    for (const p of plants) {
      assert.ok(p.z >= index * ANJI_CHUNK && p.z < (index + 1) * ANJI_CHUNK);
      assert.ok(Math.abs(p.u) > 6.9);
      assert.ok(p.u >= -1600 && p.u < 1500);
      assert.ok(Math.abs(p.y - anjiSurface(p.u, p.z) + 0.04) < 1e-8);
      assert.ok(p.scale > 0 && Number.isFinite(p.du) && Number.isFinite(p.dz));
      assert.ok(['bamboo', 'tree', 'shrub', 'rock'].includes(p.kind));
      const variants = p.kind === 'bamboo' ? ANJI_BAMBOO_VARIANTS
        : p.kind === 'tree' ? ANJI_TREE_VARIANTS : p.kind === 'shrub' ? 4 : 3;
      assert.ok(Number.isInteger(p.variant) && p.variant >= 0 && p.variant < variants);
      assert.ok(p.phase >= 0 && p.phase < Math.PI * 2);
      assert.ok(p.lodSeed >= 0 && p.lodSeed < 1);
      assert.ok(p.qualitySeed >= 0 && p.qualitySeed < 1);
      const cell = `${Math.floor(p.u / 2)},${Math.floor(p.z / 2)}`;
      assert.ok(!cells.has(cell));
      cells.add(cell);
      const woody = p.kind === 'bamboo' || p.kind === 'tree';
      if (woody) {
        const bamboo = p.kind === 'bamboo';
        assert.ok(p.scale >= (bamboo ? 0.65 : 0.75) && p.scale < (bamboo ? 1.4 : 1.45));
        assert.ok(p.width >= (bamboo ? 0.7 : 0.8) && p.width < (bamboo ? 1.25 : 1.2));
        assert.ok(Math.abs(p.u) - 6 * p.scale * Math.max(1, p.width) > 6.4,
          `${p.kind} canopy over road at ${p.u}, ${p.z}`);
        if (bamboo) {
          assert.ok(p.u < -13 || p.u >= 14);
          assert.ok(p.u >= -1020 && p.u < 460);
        } else if (p.u < 0) {
          assert.ok(p.u <= -190, 'broad crowns must not block the foreground valley');
          assert.ok(anjiHabitat(p.u, p.z).slope < 1.6);
        }
      }
      if (p.u > 0 && p.kind !== 'rock') {
        const du = (anjiSurface(p.u + 1e-4, p.z) - anjiSurface(p.u - 1e-4, p.z)) / 2e-4;
        const dz = (anjiSurface(p.u, p.z + 1e-4) - anjiSurface(p.u, p.z - 1e-4)) / 2e-4;
        const roadSlope = 0.44 * Math.cos(p.z * 0.010 + 0.6) + 0.33 * Math.cos(p.z * 0.022 + 2.1);
        assert.ok(Math.hypot(du, dz - roadSlope * du) < 1.2 + 1e-7, 'no plants on steep mesh faces');
        assert.ok(p.u - (woody ? 6 * Math.max(1, p.width) : 1.2) * p.scale > 6.4);
        if (woody) assert.ok(anjiHabitat(p.u, p.z).slope < 1.2);
      }
    }
    assert.ok(plants.filter((p) => p.kind === 'bamboo' && p.u > 14 && p.u < 95).length >= 10);
    assert.ok(plants.filter((p) => p.kind === 'shrub' && p.u > 9 && p.u < 95).length >= 10);
    counts.push(plants.filter((p) => p.kind === 'bamboo').length);
  }
  assert.ok(Math.max(...counts) - Math.min(...counts) > 80);
});

test('Anji natural mixed groves grow denser near the road and retain cheap distant trees within pool budgets', (t) => {
  assert.equal(ANJI_BAMBOO_VARIANTS, 6);
  assert.equal(ANJI_TREE_VARIANTS, 3);
  const chunks = new Map(), nearByChunk = new Map(), occupied = new Set();
  const totals = [], bambooTotals = [], treeTotals = [], nearRightTotals = [], lowlandTotals = [];
  const variants = { bamboo: Array(ANJI_BAMBOO_VARIANTS).fill(0), tree: Array(ANJI_TREE_VARIANTS).fill(0) };
  let minU = Infinity, maxU = -Infinity, minClearance = Infinity;
  for (let index = -30; index <= 30; index++) {
    const counts = new Map(), plants = anjiPopulation(index);
    const bamboo = plants.filter((p) => p.kind === 'bamboo');
    const trees = plants.filter((p) => p.kind === 'tree');
    const woody = [...bamboo, ...trees];
    totals.push(plants.length);
    bambooTotals.push(bamboo.length);
    treeTotals.push(trees.length);
    nearRightTotals.push(bamboo.filter((p) => p.u >= 14 && p.u < 95).length);
    lowlandTotals.push(woody.filter((p) => p.u >= -150 && p.u < -45).length);
    assert.ok(plants.length > 2200 && plants.length <= 4000, `population budget at chunk ${index}`);
    assert.ok(bamboo.length > 1200 && bamboo.length < 3000);
    assert.ok(trees.length > 700 && trees.length < 1200);
    // Broadleaf crowns replace bamboo on the opposite bank without thinning its green cover.
    assert.ok(woody.filter((p) => p.u >= -680 && p.u < -480).length > 100);
    assert.ok(woody.filter((p) => p.u >= -850 && p.u < -680).length > 50);
    assert.ok(woody.filter((p) => p.u < -850).length > 50);
    assert.ok(woody.some((p) => p.u < -1000));
    assert.equal(new Set(bamboo.filter((p) => p.u > 0).map((p) => p.variant)).size, ANJI_BAMBOO_VARIANTS);
    for (const side of [-1, 1]) {
      const distant = plants.filter((p) => side < 0 ? p.u < -1020 : p.u >= 460);
      assert.ok(distant.length > 50, `retain distant cover on side ${side} at chunk ${index}`);
      assert.ok(distant.every((p) => p.kind === 'tree'), 'far mountains must not spend high-cost bamboo instances');
      assert.equal(new Set(distant.map((p) => p.variant)).size, ANJI_TREE_VARIANTS);
    }
    for (const plant of plants) {
      assert.ok(plant.z >= index * ANJI_CHUNK && plant.z < (index + 1) * ANJI_CHUNK);
      assert.ok(plant.u >= -1600 && plant.u < 1500);
      assert.ok(Math.abs(plant.y - anjiSurface(plant.u, plant.z) + 0.04) < 1e-8);
      assert.ok(plant.qualitySeed >= 0 && plant.qualitySeed < 1);
      const cell = `${Math.floor(plant.u / 2)},${Math.floor(plant.z / 2)}`;
      assert.ok(!occupied.has(cell), `duplicate 2 m cell ${cell}`);
      occupied.add(cell);
      assert.ok(['bamboo', 'tree', 'shrub', 'rock'].includes(plant.kind));
      const variantCount = plant.kind === 'bamboo' ? ANJI_BAMBOO_VARIANTS
        : plant.kind === 'tree' ? ANJI_TREE_VARIANTS : plant.kind === 'shrub' ? 4 : 3;
      assert.ok(Number.isInteger(plant.variant) && plant.variant >= 0 && plant.variant < variantCount);
      const key = `${plant.kind}-${plant.variant}`;
      counts.set(key, (counts.get(key) || 0) + 1);
      if (plant.kind !== 'bamboo' && plant.kind !== 'tree') continue;
      const isBamboo = plant.kind === 'bamboo';
      assert.ok(plant.scale >= (isBamboo ? 0.65 : 0.75) && plant.scale < (isBamboo ? 1.4 : 1.45));
      assert.ok(plant.width >= (isBamboo ? 0.7 : 0.8) && plant.width < (isBamboo ? 1.25 : 1.2));
      const clearance = Math.abs(plant.u) - 6 * plant.scale * Math.max(1, plant.width);
      assert.ok(clearance > 6.4, `${plant.kind} canopy over road at ${plant.u}, ${plant.z}`);
      minClearance = Math.min(minClearance, clearance);
      variants[plant.kind][plant.variant]++;
      if (isBamboo) {
        assert.ok(plant.u < -13 || plant.u >= 14);
        assert.ok(plant.u >= -1020 && plant.u < 460);
        minU = Math.min(minU, plant.u);
        maxU = Math.max(maxU, plant.u);
      } else if (plant.u < 0) {
        assert.ok(plant.u <= -190, 'broad crowns must not block the foreground valley');
        assert.ok(anjiHabitat(plant.u, plant.z).slope < 1.6);
      }
      if (plant.u > 0) {
        assert.ok(anjiHabitat(plant.u, plant.z).slope < 1.2);
        const du = (anjiSurface(plant.u + 1e-4, plant.z) - anjiSurface(plant.u - 1e-4, plant.z)) / 2e-4;
        const dz = (anjiSurface(plant.u, plant.z + 1e-4) - anjiSurface(plant.u, plant.z - 1e-4)) / 2e-4;
        const roadSlope = 0.44 * Math.cos(plant.z * 0.010 + 0.6) + 0.33 * Math.cos(plant.z * 0.022 + 2.1);
        assert.ok(Math.hypot(du, dz - roadSlope * du) < 1.2 + 1e-7, 'no plants on steep mesh faces');
      }
    }
    chunks.set(index, counts);
    nearByChunk.set(index, bamboo.filter((p) => p.u >= -45 && p.u < -13));
  }
  const mean = (values) => values.reduce((sum, n) => sum + n, 0) / values.length;
  const density = mean(totals), nearRightDensity = mean(nearRightTotals);
  assert.ok(density > 2600 && density < 4000, `mean mixed population ${density}`);
  assert.ok(nearRightDensity > 450, `near-right bamboo density ${nearRightDensity}, previously 236/chunk`);
  assert.ok(mean(lowlandTotals) > 400, 'dense lowland groves must survive naturally uneven openings');
  assert.ok(mean(treeTotals) / density > 0.2 && mean(treeTotals) / density < 0.4);
  assert.ok(Math.max(...bambooTotals) - Math.min(...bambooTotals) > 500, 'groves must vary along the route');
  for (const kind of ['bamboo', 'tree']) {
    const total = variants[kind].reduce((sum, n) => sum + n, 0);
    for (const count of variants[kind]) {
      const share = count / total;
      assert.ok(share > (kind === 'bamboo' ? 0.15 : 0.31) && share < (kind === 'bamboo' ? 0.18 : 0.35));
    }
  }
  assert.ok(minClearance > 6.4);
  assert.ok(minU >= -1020 && minU < -1000 && maxU < 460 && maxU > 440);
  let maximum = 0;
  for (const retained of [13, 14, 15]) {
    for (let start = -30; start + retained - 1 <= 30; start++) {
      const pools = new Map();
      for (let index = start; index < start + retained; index++) {
        for (const [key, count] of chunks.get(index)) pools.set(key, (pools.get(key) || 0) + count);
      }
      for (const [key, count] of pools) {
        assert.ok(count < 8192, `${key} overflow retaining ${retained} chunks from ${start}: ${count}`);
        maximum = Math.max(maximum, count);
      }
    }
  }
  // Full canopies, including independent width, must retain the original long left-side sightlines.
  let open = 0, run = 0, longestOpening = 0, samples = 0;
  for (let z = -5800; z <= 5800; z += 4) {
    const index = Math.floor(z / ANJI_CHUNK);
    const near = [index - 1, index, index + 1].flatMap((i) => nearByChunk.get(i));
    samples++;
    if (near.every((p) => Math.abs(p.z - z) > 6 * p.scale * Math.max(1, p.width))) {
      open++;
      run += 4;
      longestOpening = Math.max(longestOpening, run);
    } else run = 0;
  }
  assert.ok(open > samples * 0.03 && open < samples * 0.18, 'balance dense groves and near-left canopy openings');
  assert.ok(longestOpening >= 20, 'clearings should span several mesh rows, not tiny random holes');
  t.diagnostic(`objects/chunk ${Math.min(...totals)}–${Math.max(...totals)}, mean ${density.toFixed(2)}; `
    + `bamboo ${Math.min(...bambooTotals)}–${Math.max(...bambooTotals)}, trees ${Math.min(...treeTotals)}–${Math.max(...treeTotals)}; `
    + `near-right bamboo mean ${nearRightDensity.toFixed(2)} (${(nearRightDensity / 236).toFixed(2)}x prior); `
    + `canopy clearance ${minClearance.toFixed(6)} m; maximum 13–15-chunk per-kind/variant pool ${maximum}/8192; `
    + `near-left canopy openings ${open}/${samples}, longest ${longestOpening} m`);
});

test('Anji foliage has independent size and quality randomness and genuinely uneven spatial density', (t) => {
  const groups = { bamboo: [], tree: [] }, windows = Array(61 * ANJI_CHUNK / 10).fill(0);
  let outsideMiddle = 0, nearRight = 0;
  for (let index = -30; index <= 30; index++) {
    for (const plant of anjiPopulation(index)) {
      if (plant.kind !== 'bamboo' && plant.kind !== 'tree') continue;
      groups[plant.kind].push(plant);
      if (plant.kind !== 'bamboo' || plant.u < 14 || plant.u >= 95) continue;
      windows[Math.floor((plant.z + 30 * ANJI_CHUNK) / 10)]++;
      const step = plant.u < 45 ? 3.1 : 4.5;
      const fraction = plant.z / step - Math.floor(plant.z / step);
      if (fraction < 0.35 || fraction > 0.65) outsideMiddle++;
      nearRight++;
    }
  }
  const correlation = (plants, x, y) => {
    const mx = plants.reduce((sum, p) => sum + x(p), 0) / plants.length;
    const my = plants.reduce((sum, p) => sum + y(p), 0) / plants.length;
    let covariance = 0, vx = 0, vy = 0;
    for (const p of plants) {
      const dx = x(p) - mx, dy = y(p) - my;
      covariance += dx * dy;
      vx += dx * dx;
      vy += dy * dy;
    }
    assert.ok(vx > 0 && vy > 0, 'random channels must not be constant');
    return covariance / Math.sqrt(vx * vy);
  };
  const correlations = [];
  for (const kind of ['bamboo', 'tree']) {
    const plants = groups[kind], bamboo = kind === 'bamboo';
    const sizeCorrelation = correlation(plants, (p) => p.scale, (p) => p.width);
    assert.ok(Math.abs(sizeCorrelation) < 0.04, `${kind} height and width correlation ${sizeCorrelation}`);
    assert.ok(Math.abs(correlation(plants, (p) => p.qualitySeed, (p) => p.phase)) < 0.04,
      `${kind} density selection must not be coupled to animation phase`);
    assert.ok(Math.abs(correlation(plants, (p) => p.qualitySeed, (p) => p.lodSeed)) < 0.04,
      `${kind} quality and LOD seeds must be independent`);
    const minScale = bamboo ? 0.65 : 0.75, scaleRange = bamboo ? 0.75 : 0.7;
    const minWidth = bamboo ? 0.7 : 0.8, widthRange = bamboo ? 0.55 : 0.4;
    for (const [field, min, range] of [['scale', minScale, scaleRange], ['width', minWidth, widthRange]]) {
      const bins = Array(5).fill(0);
      for (const plant of plants) bins[Math.floor((plant[field] - min) / range * bins.length)]++;
      for (const count of bins) assert.ok(count / plants.length > 0.18 && count / plants.length < 0.22);
    }
    correlations.push(`${kind} height/width r=${sizeCorrelation.toFixed(4)}`);
  }
  const mean = windows.reduce((sum, n) => sum + n, 0) / windows.length;
  const variance = windows.reduce((sum, n) => sum + (n - mean) ** 2, 0) / windows.length;
  // A jittered but uniformly stocked grid has much less variation than naturally patchy groves.
  assert.ok(variance / mean > 1.5 && variance / mean < 20, `10 m density variance/mean ${variance / mean}`);
  assert.ok(outsideMiddle / nearRight > 0.55 && outsideMiddle / nearRight < 0.85,
    'positions must not stay confined to the narrow middle of planting rows');
  t.diagnostic(`${correlations.join('; ')}; 10 m density variance/mean ${(variance / mean).toFixed(2)}; `
    + `${(100 * outsideMiddle / nearRight).toFixed(2)}% outside the middle 30% of planting rows`);
});

test('Anji qualitySeed levels retain nested deterministic mixed populations independently of phase', () => {
  const tau = Math.PI * 2;
  const withoutPhase = (items) => items.map(({ phase, ...plant }) => plant);
  for (const index of [-30, -3, 0, 8, 30]) {
    const plants = anjiPopulation(index), regenerated = anjiPopulation(index);
    const foliage = plants.filter((p) => p.kind !== 'rock');
    const rephased = [0, tau - 1e-9].map((phase) => plants.map((p) => ({ ...p, phase })));
    assert.ok(plants.every((p) => p.qualitySeed >= 0 && p.qualitySeed < 1));
    let previous = [];
    for (const detail of [0.68, 0.84, 0.94, 1]) {
      const select = (items) => items.filter((p) => p.kind === 'rock' || p.qualitySeed <= detail);
      const selected = select(plants), selectedSet = new Set(selected);
      assert.deepEqual(selected, select(regenerated));
      for (const items of rephased) assert.deepEqual(withoutPhase(select(items)), withoutPhase(selected));
      assert.ok(previous.every((p) => selectedSet.has(p)), 'higher quality must not replace existing plants');
      assert.ok(plants.filter((p) => p.kind === 'rock').every((p) => selectedSet.has(p)));
      assert.ok(Math.abs(selected.filter((p) => p.kind !== 'rock').length / foliage.length - detail) < 0.035);
      assert.equal(new Set(selected.filter((p) => p.kind === 'bamboo').map((p) => p.variant)).size, ANJI_BAMBOO_VARIANTS);
      for (const group of [selected.filter((p) => p.kind === 'tree'),
        selected.filter((p) => p.kind === 'tree' && (p.u < -1020 || p.u >= 460))]) {
        assert.equal(new Set(group.map((p) => p.variant)).size, ANJI_TREE_VARIANTS);
      }
      previous = selected;
    }
    assert.deepEqual(previous, plants);
  }
});

test('Anji height and rendered triangles join continuously across every sampled chunk seam', () => {
  for (let z = -6000; z <= 6000; z += ANJI_CHUNK) {
    for (let col = 0; col < ANJI_COLUMNS.length - 1; col++) {
      const left = ANJI_COLUMNS[col], right = ANJI_COLUMNS[col + 1];
      assert.equal(anjiSurface(left, z), anjiHeight(left, z));
      for (const fraction of [0, 0.37, 0.81]) {
        const u = left + fraction * (right - left);
        const edge = (1 - fraction) * anjiHeight(left, z) + fraction * anjiHeight(right, z);
        assert.ok(Math.abs(anjiHeight(u, z - 1e-5) - anjiHeight(u, z + 1e-5)) < 0.001);
        assert.ok(Math.abs(anjiSurface(u, z - 1e-5) - edge) < 0.001);
        assert.ok(Math.abs(anjiSurface(u, z + 1e-5) - edge) < 0.001);
      }
    }
  }
});

test('Anji absolute-coordinate terrain and populations ignore scene switches and origin rebasing', (t) => {
  const previousOrigin = roadState.originZ;
  t.after(() => { setRoadScene('city'); setOrigin(previousOrigin); });
  const before = anjiPopulation(-3);
  const sample = () => [-4801.3, -399.2, 0, 213.7, 19203.1].flatMap((absoluteZ) => {
    const localZ = absoluteZ - roadState.originZ;
    return [-2600, -1370, -850, -530, -300, -150, -20, 6.4, 20, 40, 100, 530, 1370].flatMap((u) => [
      anjiHeight(u, localZ + roadState.originZ), anjiSurface(u, localZ + roadState.originZ),
    ]);
  });
  const terrain = sample();
  for (const scene of ['city', 'anji']) {
    setRoadScene(scene);
    for (const origin of [-19200, -2400, 0, 2400, 19200]) {
      setOrigin(origin);
      assert.deepEqual(anjiPopulation(-3), before);
      sample().forEach((height, i) => assert.ok(Math.abs(height - terrain[i]) < 1e-9));
    }
  }
});
